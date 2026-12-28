/**
 * MIKI AI Assistant — Local Background Engine Supervisor
 * ------------------------------------------------------
 * Silently checks and auto-starts local RTX 4060 services when the .exe launches:
 *   - Ollama (127.0.0.1:11434)          -> qwen2.5:14b fallback for script/coding
 *   - ComfyUI (127.0.0.1:8188)          -> Flux.1 Schnell FP8 fallback for visuals
 *   - electron/miki_local_ai.py (8766)  -> local owner voice cloning (XTTS-v2)
 *
 * Security & Honesty:
 *   - Strictly loopback-only URLs (127.0.0.1)
 *   - Spawns with windowsHide: true and shell: false (explicit arg arrays)
 *   - Cleans up only child processes spawned by this supervisor on app quit
 *   - Never fabricates online status or outputs
 */
const { spawn, execFileSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const OLLAMA_URL = 'http://127.0.0.1:11434';
const COMFY_URL = 'http://127.0.0.1:8188';
const voiceToken = crypto.randomBytes(32).toString('hex');
const VOICE_URL = 'http://127.0.0.1:8766';

const MIKI_HOME = path.join(os.homedir(), '.miki-ai');
const OWNER_VOICE_PATH = path.join(MIKI_HOME, 'owner_voice.wav');
const MAX_SAMPLE_BYTES = 20 * 1024 * 1024;

function fetchWithTimeout(url, options = {}, timeoutMs = 2500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  if (url.startsWith(VOICE_URL + '/')) {
    options = { ...options, redirect: 'error', headers: { ...options.headers, 'X-Miki-Voice': voiceToken } };
  }
  return fetch(url, { ...options, redirect: 'error', signal: controller.signal }).finally(() => clearTimeout(timer));
}

function resolveUnpackedScriptPath(name = 'miki_local_ai.py') {
  const raw = path.join(__dirname, name);
  const unpacked = raw.includes('app.asar') ? raw.replace('app.asar', 'app.asar.unpacked') : raw;
  if (fs.existsSync(unpacked)) return unpacked;
  if (fs.existsSync(raw)) return raw;
  return null;
}

function commandExists(cmd) {
  try {
    const checker = process.platform === 'win32' ? 'where.exe' : 'which';
    const out = execFileSync(checker, [cmd], {
      timeout: 2500,
      windowsHide: true,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const first = String(out || '')
      .split(/\r?\n/)
      .map((s) => s.trim())
      .find(Boolean);
    return first || null;
  } catch {
    return null;
  }
}

function findPythonExecutable() {
  const candidates = [
    path.join(MIKI_HOME, 'venv', 'Scripts', 'python.exe'),
    path.join(MIKI_HOME, 'venv', 'bin', 'python'),
    commandExists('python'),
    commandExists('python3'),
    commandExists('py'),
  ];
  for (const cand of candidates) {
    if (cand && fs.existsSync(cand)) return cand;
  }
  return null;
}

function findComfyLauncher() {
  const home = os.homedir();
  const sourceFolders = [process.env.MIKI_COMFYUI_HOME, 'D:/Comfy/Comfy/ComfyUI',
    path.join(home, 'ComfyUI'), 'C:/ComfyUI', 'D:/ComfyUI'].filter(Boolean);
  for (const root of sourceFolders) {
    if (!path.isAbsolute(root) || !fs.existsSync(path.join(root, 'main.py'))) continue;
    const python = ['.venv', 'venv'].map(folder => path.join(root, folder, 'Scripts', 'python.exe'))
      .find(candidate => fs.existsSync(candidate));
    if (python) return { cmd: python, cwd: root,
      args: ['main.py', '--listen', '127.0.0.1', '--port', '8188', '--lowvram', '--disable-auto-launch'] };
  }
  const localAppData = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
  const desktopExe = path.join(localAppData, 'Programs', 'ComfyUI', 'ComfyUI.exe');
  if (fs.existsSync(desktopExe)) {
    return { kind: 'exe', cmd: desktopExe, args: [], cwd: path.dirname(desktopExe) };
  }

  const batCandidates = [
    'C:\\ComfyUI_windows_portable\\run_nvidia_gpu.bat',
    'D:\\ComfyUI_windows_portable\\run_nvidia_gpu.bat',
    path.join(home, 'ComfyUI_windows_portable', 'run_nvidia_gpu.bat'),
  ];
  for (const bat of batCandidates) {
    if (fs.existsSync(bat)) {
      return {
        kind: 'bat',
        cmd: 'cmd.exe',
        args: ['/c', bat],
        cwd: path.dirname(bat),
      };
    }
  }

  for (const root of sourceFolders) {
    if (!path.isAbsolute(root)) continue;
    const mainPy = path.join(root, 'main.py');
    if (fs.existsSync(mainPy)) {
      const venvPy = path.join(path.dirname(mainPy), 'venv', 'Scripts', 'python.exe');
      const pythonBin = fs.existsSync(venvPy) ? venvPy : findPythonExecutable();
      if (pythonBin) {
        return {
          kind: 'py',
          cmd: pythonBin,
          args: [mainPy, '--listen', '127.0.0.1', '--port', '8188'],
          cwd: path.dirname(mainPy),
        };
      }
    }
  }
  return null;
}

function buildImageWorkflow(checkpoint,prompt, width = 1024, height = 576, steps = 4) {
  width = Number.isFinite(width) && width > 0 ? width : 1024;
  height = Number.isFinite(height) && height > 0 ? height : 576;
  const scale = Math.min(1, 1536 / Math.max(width, height));
  const safeW = Math.max(512, Math.round(width * scale / 16) * 16);
  const safeH = Math.max(512, Math.round(height * scale / 16) * 16);
  const seed = crypto.randomInt(1, 2147483640);
  return {
    '1': {
      class_type: 'CheckpointLoaderSimple',
      inputs: { ckpt_name: checkpoint },
    },
    '2': {
      class_type: 'CLIPTextEncode',
      inputs: { text: String(prompt || '').slice(0, 800), clip: ['1', 1] },
    },
    '3': {
      class_type: 'CLIPTextEncode',
      inputs: { text: 'blurry, watermark, titles, letters, text, captions, diagrams, infographics, interface, charts, logos, low quality, artifacts', clip: ['1', 1] },
    },
    '4': {
      class_type: 'EmptyLatentImage',
      inputs: { width: safeW, height: safeH, batch_size: 1 },
    },
    '5': {
      class_type: 'KSampler',
      inputs: {
        seed,
        steps: /flux/i.test(checkpoint) ? Math.min(12, Math.max(1, Math.round(steps))) : 22,
        cfg: /flux/i.test(checkpoint) ? 1.0 : 5.5,
        sampler_name: 'euler',
        scheduler: 'simple',
        denoise: 1.0,
        model: ['1', 0],
        positive: ['2', 0],
        negative: ['3', 0],
        latent_image: ['4', 0],
      },
    },
    '6': {
      class_type: 'VAEDecode',
      inputs: { samples: ['5', 0], vae: ['1', 2] },
    },
    '7': {
      class_type: 'SaveImage',
      inputs: { filename_prefix: 'miki_scene', images: ['6', 0] },
    },
  };
}

function createLocalEngineSupervisor() {
  /** @type {Map<string, import('node:child_process').ChildProcess>} */
  const spawned = new Map();
  let lastSpawnNotes = {
    ollama: null,
    comfyui: null,
    voice: null,
  };

  function killProcessTree(proc) {
    if (!proc || !proc.pid) return;
    if (process.platform === 'win32') {
      try {
        execFileSync('taskkill', ['/pid', String(proc.pid), '/t', '/f'], {
          windowsHide: true,
          stdio: 'ignore',
          timeout: 4000,
        });
        return;
      } catch {
        // Fallback below
      }
    }
    try {
      proc.kill('SIGTERM');
    } catch {
      try {
        proc.kill();
      } catch {
        // Already exited
      }
    }
  }

  function safeSpawn(key, cmd, args, cwd) {
    if (spawned.has(key)) {
      const existing = spawned.get(key);
      if (existing && existing.exitCode === null && !existing.killed) return true;
    }
    try {
      const child = spawn(cmd, args, {
        cwd: cwd || undefined,
        env: key === 'voice' ? { ...process.env, MIKI_VOICE_TOKEN: voiceToken } : process.env,
        shell: false,
        windowsHide: true,
        stdio: 'ignore',
        detached: false,
      });
      child.on('exit', () => {
        if (spawned.get(key) === child) spawned.delete(key);
      });
      child.on('error', (err) => {
        lastSpawnNotes[key] = err && err.message ? err.message : 'Spawn error';
        if (spawned.get(key) === child) spawned.delete(key);
      });
      spawned.set(key, child);
      lastSpawnNotes[key] = `Auto-started (${path.basename(cmd)})`;
      return true;
    } catch (err) {
      lastSpawnNotes[key] = err instanceof Error ? err.message : 'Failed to start';
      return false;
    }
  }

  async function probeOllama() {
    try {
      const res = await fetchWithTimeout(`${OLLAMA_URL}/api/tags`, {}, 2000);
      if (!res.ok) return { online: false, models: [], note: lastSpawnNotes.ollama };
      const data = await res.json();
      const models = Array.isArray(data.models) ? data.models.map((m) => String(m.name || '')) : [];
      return {
        online: true,
        url: OLLAMA_URL,
        models,
        hasQwen14b: models.some((m) => /^qwen2[.]5(-coder)?:14b$/i.test(m)),
        note: lastSpawnNotes.ollama,
      };
    } catch {
      return { online: false, url: OLLAMA_URL, models: [], hasQwen14b: false, note: lastSpawnNotes.ollama };
    }
  }

  async function probeComfy() {
    try {
      const res = await fetchWithTimeout(`${COMFY_URL}/system_stats`, {}, 2000);
      const wan = res.ok ? await require('./comfyVideo.cjs').wanStatus().catch(()=>null) : null;
      return { online: res.ok, url: COMFY_URL, note: lastSpawnNotes.comfyui, wan };
    } catch {
      return { online: false, url: COMFY_URL, note: lastSpawnNotes.comfyui };
    }
  }

  async function probeVoice() {
    const sampleExists = fs.existsSync(OWNER_VOICE_PATH) && fs.statSync(OWNER_VOICE_PATH).size > 1000;
    try {
      const res = await fetchWithTimeout(`${VOICE_URL}/health`, {}, 2000);
      if (!res.ok) {
        return {
          online: false,
          url: VOICE_URL,
          ttsBackend: 'none',
          hasOwnerVoice: sampleExists,
          samplePath: OWNER_VOICE_PATH,
          gpuAvailable: false,
          note: lastSpawnNotes.voice,
        };
      }
      const data = await res.json();
      return {
        online: Boolean(data.ok),
        url: VOICE_URL,
        ttsBackend: String(data.ttsBackend || 'none'),
        hasOwnerVoice: Boolean(data.hasOwnerVoice) || sampleExists,
        samplePath: String(data.samplePath || OWNER_VOICE_PATH),
        gpuAvailable: Boolean(data.gpuAvailable),
        gpuName: String(data.gpuName || ''),
        note: lastSpawnNotes.voice,
      };
    } catch {
      return {
        online: false,
        url: VOICE_URL,
        ttsBackend: 'none',
        hasOwnerVoice: sampleExists,
        samplePath: OWNER_VOICE_PATH,
        gpuAvailable: false,
        note: lastSpawnNotes.voice,
      };
    }
  }

  async function getEnginesStatus() {
    const [ollama, comfyui, voice] = await Promise.all([probeOllama(), probeComfy(), probeVoice()]);
    return {
      ollama,
      comfyui,
      voice,
      checkedAt: new Date().toISOString(),
    };
  }

  async function ensureEnginesStarted() {
    const status = await getEnginesStatus();

    if (!status.ollama.online) {
      const ollamaBin = commandExists('ollama');
      if (ollamaBin) {
        safeSpawn('ollama', ollamaBin, ['serve']);
      } else {
        lastSpawnNotes.ollama = 'Ollama not installed on PATH';
      }
    }

    if (!status.comfyui.online) {
      const comfy = findComfyLauncher();
      if (comfy) {
        safeSpawn('comfyui', comfy.cmd, comfy.args, comfy.cwd);
      } else {
        lastSpawnNotes.comfyui = 'ComfyUI folder not found in standard Windows paths';
      }
    }

    if (!status.voice.online) {
      const scriptPath = resolveUnpackedScriptPath();
      const pythonBin = findPythonExecutable();
      if (scriptPath && pythonBin) {
        safeSpawn('voice', pythonBin, [scriptPath], path.dirname(scriptPath));
      } else if (!pythonBin) {
        lastSpawnNotes.voice = 'Python not found on PC';
      } else {
        lastSpawnNotes.voice = 'miki_local_ai.py not found';
      }
    }

    // Give freshly spawned services a brief moment before reporting status
    await new Promise((r) => setTimeout(r, 900));
    return getEnginesStatus();
  }

  function getVoiceSampleStatus() {
    const exists = fs.existsSync(OWNER_VOICE_PATH) && fs.statSync(OWNER_VOICE_PATH).size > 1000;
    return {
      ok: true,
      hasOwnerVoice: exists,
      samplePath: OWNER_VOICE_PATH,
      sizeBytes: exists ? fs.statSync(OWNER_VOICE_PATH).size : 0,
    };
  }

  async function saveVoiceSample(payload) {
    try {
      let b64 = String(payload?.audioBase64 || '').trim();
      if (b64.startsWith('data:') && b64.includes(',')) {
        b64 = b64.split(',', 2)[1];
      }
      if (!b64) return { ok: false, output: 'No audio data received.' };
      const buf = Buffer.from(b64, 'base64');
      if (buf.length < 1000 || buf.length > MAX_SAMPLE_BYTES) {
        return { ok: false, output: 'Voice sample size must be between 1KB and 20MB.' };
      }
      fs.mkdirSync(MIKI_HOME, { recursive: true });
      const ff = require('./videoEngine.cjs').detectFfmpeg();
      if (!ff.available) return { ok: false, output: 'FFmpeg required to normalize your sample.' };
      const temp = path.join(MIKI_HOME, crypto.randomUUID() + '.wav');
      try {
        await new Promise((resolve, reject) => {
          const proc = spawn(ff.path, ['-v', 'error', '-nostdin', '-protocol_whitelist', 'pipe',
            '-i', 'pipe:0', '-vn', '-t', '15', '-ac', '1', '-ar', '24000', '-c:a', 'pcm_s16le', '-n', temp],
            { windowsHide: true, stdio: ['pipe', 'ignore', 'ignore'], timeout: 15000 });
          proc.on('error', reject);
          proc.stdin.on('error', reject);
          proc.on('close', code => code === 0 ? resolve() : reject(Error('Could not decode voice sample.')));
          proc.stdin.end(buf);
        });
        if (fs.statSync(temp).size < 144000) throw Error('Please record at least 3 seconds.');
        fs.renameSync(temp, OWNER_VOICE_PATH);
      } finally {
        if (fs.existsSync(temp)) fs.unlinkSync(temp);
      }

      return {
        ok: true,
        output: 'Saved owner_voice.wav for Local Cloned Voice.',
        data: getVoiceSampleStatus(),
      };
    } catch (err) {
      return { ok: false, output: err instanceof Error ? err.message : 'Failed to save voice sample.' };
    }
  }

  async function localVoiceTts(payload) {
    if (String(payload?.text || '').length>4000) return {ok:false,error:'Split the narration into shorter parts.'};
    try {
      const res = await fetchWithTimeout(
        `${VOICE_URL}/tts`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: String(payload?.text || ''),
            language: String(payload?.language || 'en'),
            speed: Number(payload?.speed || 1),
          }),
        },
        420_000
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok || !data.audioBase64) {
        return {
          ok: false,
          reason: data.reason || `http-${res.status}`,
          error: data.error || `Local voice server returned HTTP ${res.status}`,
        };
      }
      return {
        ok: true,
        audioBase64: String(data.audioBase64),
        mimeType: String(data.mimeType || 'audio/wav'),
        durationSec: Number(data.durationSec || 0),
        engine: String(data.engine || 'local-xtts-v2'),
      };
    } catch (err) {
      return {
        ok: false,
        reason: 'offline',
        error: err instanceof Error ? err.message : 'Local voice engine unreachable.',
      };
    }
  }

  // A separate, stock synthesizer. No sample, voice identity or network access.
  function offlineNarration(payload) {
    const python = findPythonExecutable();
    const file = resolveUnpackedScriptPath('offline_narration.py');
    const text = String(payload?.text || '').trim();
    const language = payload?.language === 'en' ? 'en' : 'bn';
    if (!python || !file || !text || text.length > 4000) {
      return Promise.resolve({ok:false,error:'Offline speech needs Python and 1–4000 characters.'});
    }
    return new Promise(resolve => {
      const child = require('node:child_process').execFile(python, ['-I','-B',file],
        {windowsHide:true, shell:false, encoding:'buffer', maxBuffer:32*1024*1024, timeout:60000},
        (error, wav) => {
          if (error || wav.length <= 44 || wav.toString('ascii',0,4)!=='RIFF') {
            resolve({ok:false,error:'Offline speech unavailable. Install espeakng-loader in the MIKI Python environment.'});
          } else {
            resolve({ok:true,audioBase64:wav.toString('base64'),mimeType:'audio/wav',durationSec:(wav.length-44)/(2*wav.readUInt32LE(24))});
          }
        });
      child.stdin.on('error', () => resolve({ok:false,error:'Offline speech input failed.'}));
      child.stdin.end(JSON.stringify({text, language}));
    });
  }

  async function localOllamaGenerate(payload) {
    try {
      let model = String(payload?.model || process.env.MIKI_OLLAMA_MODEL || 'qwen2.5:14b').trim();
      if (model === 'qwen2.5:14b') {
        const {models} = await probeOllama();
        if (!models.includes(model) && models.includes('qwen2.5-coder:14b')) model='qwen2.5-coder:14b';
      }
      const body = {
        model,
        prompt: String(payload?.prompt || ''),
        system: payload?.system ? String(payload.system) : undefined,
        stream: false,
      };
      if (payload?.json) {
        body.format = 'json';
        body.keep_alive = 0; // release VRAM for ComfyUI
        const count = payload.storyboardScenes;
        if (Number.isInteger(count) && count >= 2 && count <= 8) {
          const line = {type:'string',minLength:1};
          body.format = {
            type:'object', additionalProperties:false, required:['title','scenes'],
            properties:{title:line,scenes:{type:'array',minItems:count,maxItems:count,items:{
              type:'object',additionalProperties:false,required:['narration','visualPrompt'],
              properties:{narration:line,visualPrompt:line},
            }}},
          };
          body.options = {temperature:0.45,num_ctx:4096,num_predict:160+count*180};
        }
      }
      const res = await fetchWithTimeout(
        `${OLLAMA_URL}/api/generate`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        },
        420_000
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.response) {
        return { ok: false, error: data.error || `Ollama returned HTTP ${res.status}` };
      }
      if (data.done_reason === 'length') return { ok:false, error:'Ollama response reached its token limit.' };
      return { ok: true, text: String(data.response), model };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Local Ollama unavailable.' };
    }
  }

  async function localComfyGenerateImage(payload) {
    try {
      const info = await fetchWithTimeout(COMFY_URL+'/object_info/CheckpointLoaderSimple',{},10000);
      if (!info.ok) throw Error(`Cannot list ComfyUI checkpoints (HTTP ${info.status}).`);
      const choices = (await info.json()).CheckpointLoaderSimple?.input?.required?.ckpt_name?.[0] ?? [];
      const configured = process.env.MIKI_COMFYUI_CHECKPOINT;
      const checkpoint = configured
        ? choices.find(name => name === configured)
        : choices.find(name => /juggernaut.*xl/i.test(name)) ||
          choices.find(name => /flux[. _-]?1[. _-]?schnell/i.test(name)) ||
          choices.find(name => /sdxl|stable.diffusion.xl/i.test(name));
      if (!checkpoint) throw Error(configured ? 'The configured ComfyUI checkpoint is unavailable.'
        : 'Install a compatible SDXL or Flux Schnell ComfyUI checkpoint.');
      const workflow = buildImageWorkflow(checkpoint,
        String(payload?.prompt || ''),
        Number(payload?.width || 1024),
        Number(payload?.height || 576),
        Number(payload?.steps || 4)
      );
      const submit = await fetchWithTimeout(
        `${COMFY_URL}/prompt`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ prompt: workflow }),
        },
        15_000
      );
      if (!submit.ok) {
        return { ok: false, error: `ComfyUI returned HTTP ${submit.status}` };
      }
      const queued = await submit.json();
      const promptId = String(queued.prompt_id || '');
      if (!promptId) return { ok: false, error: 'ComfyUI did not return prompt_id.' };

      const deadline = Date.now() + 420_000;
      while (Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 1500));
        const histRes = await fetchWithTimeout(`${COMFY_URL}/history/${encodeURIComponent(promptId)}`, {}, 5000);
        if (!histRes.ok) continue;
        const hist = await histRes.json();
        const entry = hist[promptId];
        if (entry?.status?.status_str === 'error') return {ok:false,error:'ComfyUI image generation failed. Check GPU memory and checkpoint.'};
        const outputs = entry?.outputs;
        if (!outputs) continue;
        for (const nodeOut of Object.values(outputs)) {
          const images = nodeOut && Array.isArray(nodeOut.images) ? nodeOut.images : [];
          if (images.length > 0) {
            const img = images[0];
            const qs = new URLSearchParams({
              filename: String(img.filename || ''),
              subfolder: String(img.subfolder || ''),
              type: String(img.type || 'output'),
            });
            const viewRes = await fetchWithTimeout(`${COMFY_URL}/view?${qs.toString()}`, {}, 15_000);
            if (!viewRes.ok) return { ok: false, error: 'Failed to fetch ComfyUI output image.' };
            const arr = Buffer.from(await viewRes.arrayBuffer());
            return {
              ok: true,
              imageBase64: arr.toString('base64'),
              mimeType: viewRes.headers.get('content-type') || 'image/png',
              engine: 'comfyui-'+checkpoint,
            };
          }
        }
      }
      return { ok: false, error: 'ComfyUI generation timed out.' };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Local ComfyUI unavailable.' };
    }
  }

  async function localVoiceLock(payload) {
    const action =
      payload?.action === 'enroll' || payload?.action === 'verify' || payload?.action === 'clear'
        ? payload.action
        : 'status';
    const id = String(payload?.id || `vl-${Date.now()}`);
    try {
      const endpoint = `${VOICE_URL}/voice-lock/${action}`;
      const res =
        action === 'status'
          ? await fetchWithTimeout(endpoint, {}, 4000)
          : await fetchWithTimeout(
              endpoint,
              {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  audioBase64: payload?.audioBase64 ? String(payload.audioBase64) : undefined,
                  sampleRate: Number(payload?.sampleRate || 16000),
                  threshold:
                    typeof payload?.threshold === 'number' ? payload.threshold : undefined,
                }),
              },
              action === 'enroll' ? 30_000 : 8_000
            );
      const data = await res.json().catch(() => ({}));
      return {
        type: 'voice_result',
        id,
        ok: Boolean(data.ok),
        action,
        neuralAvailable: Boolean(data.neuralAvailable),
        hasProfile: Boolean(data.hasProfile),
        matched: typeof data.matched === 'boolean' ? data.matched : undefined,
        score: typeof data.score === 'number' ? data.score : undefined,
        message: String(data.message || data.error || (res.ok ? 'OK' : `HTTP ${res.status}`)),
      };
    } catch (err) {
      return {
        type: 'voice_result',
        id,
        ok: false,
        action,
        neuralAvailable: false,
        hasProfile: false,
        message: err instanceof Error ? err.message : 'Local voice engine offline.',
      };
    }
  }

  function shutdownAll() {
    for (const [key, proc] of spawned.entries()) {
      killProcessTree(proc);
      spawned.delete(key);
    }
  }

  return {
    getEnginesStatus,
    ensureEnginesStarted,
    getVoiceSampleStatus,
    saveVoiceSample,
    localVoiceTts,
    offlineNarration,
    localVoiceLock,
    localOllamaGenerate,
    localComfyGenerateImage,
    shutdownAll,
  };
}

module.exports = { createLocalEngineSupervisor };
