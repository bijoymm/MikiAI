/**
 * MIKI AI Command Center — Electron Main Process (Hardened)
 * ---------------------------------------------------------
 * Runs locally on Windows when packaged via electron-builder (.exe).
 * Security controls:
 *   - contextIsolation: true, nodeIntegration: false, sandbox: true
 *   - IPC calls verified against the main renderer and desktop approval settings
 *   - Workspace tools accept explicit absolute paths and resolve relative paths within the selected workspace
 */
const { app, BrowserWindow, desktopCapturer, dialog, ipcMain, safeStorage, session, shell } = require('electron');
const { once } = require('node:events');
const { pathToFileURL } = require('node:url');
const { execFile, spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createDesktopUpdater } = require('./updater.cjs');
const { createVideoEngine } = require('./videoEngine.cjs');
const { createLocalEngineSupervisor } = require('./localEngines.cjs');
const { searchWeb, readWeb } = require('./liveWeb.cjs');
const { groundSearch, generateAgentText } = require('./agentModels.cjs');
const { readInChromium } = require('./liveBrowser.cjs');
const { createAgentSettings } = require('./agentSettings.cjs');
const { createMcpManager } = require('./mcpManager.cjs');
const { createRedisQueue } = require('./redisQueue.cjs');
const { createAutomationEngines } = require('./automationEngines.cjs');
const { listWorkspace, readWorkspace, writeWorkspace, runWorkspaceCommand } = require('./workspaceTools.cjs');
const { readPdfFile } = require('./pdfReader.cjs');
const { createWindowsVisualControl } = require('./windowsVisualControl.cjs');

const IS_DEV = !app.isPackaged;
const DEV_URL = process.env.MIKI_DEV_URL || 'http://localhost:3000';
let mainWindowRef = null;
let desktopUpdater = null;
let desktopVideoEngine = null;
let localEngineSupervisor = null;
let agentSettings;
let mcpManager;
let mcpReady;
let automationEngines;
let redisQueue;
let customSceneJob;
let devVideoRuntime;

async function loadCustomVideoRuntime(assetUrl) {
  try {
    let runtime;
    if (IS_DEV) {
      devVideoRuntime ??= require('esbuild').build({
        entryPoints: [path.join(__dirname, '..', 'src', 'services', 'customVideoRuntime.tsx')],
        bundle: true, write: false, minify: true, format: 'iife', platform: 'browser',
        define: { 'process.env.NODE_ENV': '"production"' },
      }).then(result => result.outputFiles[0].text).catch(error => {
        devVideoRuntime = undefined;
        throw error;
      });
      runtime = await devVideoRuntime;
    } else {
      const filename = String(assetUrl).match(/(?:^|\/)customVideoRuntime-[\w-]+\.js$/)?.[0].split('/').pop();
      if (!filename) throw Error('Invalid custom video runtime asset.');
      runtime = await fs.promises.readFile(path.join(__dirname, '..', 'dist', 'assets', filename), 'utf8');
    }
    return { ok: true, output: 'Loaded custom video runtime.', data: { runtime } };
  } catch (error) {
    return { ok: false, output: error.message };
  }
}

async function renderCustomScene({ assetUrl, input }) {
  if (customSceneJob) return { ok: false, output: 'A custom scene is already rendering.' };
  const { width, height, fps, frames, js } = input || {};
  const validInt = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
  if (!validInt(width, 16, 4096) || !validInt(height, 16, 4096) ||
      width % 2 || height % 2 || width * height > 4096 * 2160 ||
      !validInt(fps, 15, 60) || !validInt(frames, 1, 900 * fps) ||
      typeof js !== 'string' || js.length > 512 * 1024) {
    return { ok: false, output: 'Invalid custom scene render settings.' };
  }
  const ffmpeg = require('./videoEngine.cjs').detectFfmpeg();
  if (!ffmpeg.available) return { ok: false, output: 'FFmpeg is required to render custom scenes.' };

  const controller = new AbortController();
  const { signal } = controller;
  customSceneJob = controller;
  const target = path.join(app.getPath('temp'), `miki-scene-${crypto.randomUUID()}.mp4`);
  let win;
  let encoder;
  let completion;
  const interrupt = () => {
    if (win && !win.isDestroyed()) win.destroy();
    encoder?.kill();
  };
  signal.addEventListener('abort', interrupt, { once: true });
  const timeout = setTimeout(() => controller.abort(), Math.max(60000, frames * 2000));
  try {
    const runtimeResult = await loadCustomVideoRuntime(assetUrl);
    if (!runtimeResult.ok) throw Error(runtimeResult.output);
    signal.throwIfAborted();
    const { runtime } = runtimeResult.data;
    const isolated = session.fromPartition('miki-custom-video');
    isolated.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    isolated.setPermissionCheckHandler(() => false);
    isolated.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (details, callback) => {
      callback({ cancel: !/^(data|blob|about):/.test(details.url) });
    });
    win = new BrowserWindow({
      show: false, width, height, useContentSize: true, paintWhenInitiallyHidden: true,
      webPreferences: {
        session: isolated, contextIsolation: true, sandbox: true, nodeIntegration: false,
        backgroundThrottling: false, zoomFactor: 1,
      },
    });
    const contents = win.webContents;
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
    contents.on('will-frame-navigate', event => event.preventDefault());
    const html = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy"
      content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data: blob:">
      <div id="miki-video"></div><style>html,body{margin:0;overflow:hidden;background:black}</style>
      <script>${runtime.replace(/<\/script/gi, '<\\/script')}</script>`;
    await win.loadURL('data:text/html;base64,' + Buffer.from(html).toString('base64'));
    const renderFrame = async (frame, settings) => {
      const deadline = setTimeout(() => controller.abort(), 15000);
      try {
        await contents.executeJavaScript(`window.mikiRenderVideoFrame(${frame}, ${JSON.stringify(settings ?? null)})`);
        return await contents.capturePage({ x: 0, y: 0, width, height }, { stayHidden: true });
      } finally {
        clearTimeout(deadline);
      }
    };
    // Give Chromium a composited paint after the Player and its first scene mount.
    await renderFrame(0, input);
    const firstFrame = await renderFrame(0);
    encoder = spawn(ffmpeg.path, ['-v', 'error', '-nostdin', '-f', 'image2pipe', '-framerate', String(fps),
      '-i', 'pipe:0', '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19',
      '-vf', `scale=${width}:${height}`, '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-n', target],
    { shell: false, windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] });
    // Consume encoder errors even when they occur while Chromium is capturing a frame.
    encoder.stdin.on('error', () => {});
    let stderr = '';
    encoder.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-2000); });
    completion = once(encoder, 'close');
    completion.catch(() => {});
    for (let frame = 0; frame < frames; frame += 1) {
      signal.throwIfAborted();
      const image = frame === 0 ? firstFrame : await renderFrame(frame);
      if (image.isEmpty()) throw Error('Chromium returned an empty scene frame.');
      if (!encoder.stdin.write(image.toPNG())) {
        await Promise.race([
          once(encoder.stdin, 'drain', { signal }),
          completion.then(() => { throw Error(stderr || 'FFmpeg stopped encoding the scene.'); }),
        ]);
      }
    }
    encoder.stdin.end();
    const [status] = await completion;
    if (status !== 0) throw Error(stderr || 'FFmpeg could not encode the custom scene.');
    if ((await fs.promises.stat(target)).size > 64 * 1024 * 1024) throw Error('Custom scene exceeds the 64 MB clip limit.');
    return { ok: true, output: 'Rendered custom scene.', data: { videoBase64: await fs.promises.readFile(target, 'base64') } };
  } catch (error) {
    return { ok: false, output: signal.aborted ? 'Custom scene render cancelled or timed out.' : error.message };
  } finally {
    clearTimeout(timeout);
    interrupt();
    if (completion) await completion.catch(() => {});
    await fs.promises.rm(target, { force: true }).catch(() => {});
    customSceneJob = undefined;
  }
}

async function renderStoryboardAsset({ kind, sourceBase64, width, height, fps, frames, camera, captions, clipAudio }) {
  if (customSceneJob) return { ok: false, output: 'A storyboard clip is already rendering.' };
  if (!['photo', 'video'].includes(kind) || typeof sourceBase64 !== 'string' || sourceBase64.length > 96 * 1024 * 1024 ||
      ![width, height, fps, frames].every(Number.isInteger) || width < 16 || height < 16 || width > 4096 || height > 4096 ||
      width % 2 || height % 2 || width * height > 4096 * 2160 || fps < 15 || fps > 60 || frames < 1 || frames > 900 * fps) {
    return { ok: false, output: 'Invalid storyboard clip settings.' };
  }
  const ffmpeg = require('./videoEngine.cjs').detectFfmpeg();
  if (!ffmpeg.available) return { ok: false, output: 'FFmpeg is required to render the storyboard.' };
  const controller = new AbortController();
  customSceneJob = controller;
  let folder;
  try {
    folder = await fs.promises.mkdtemp(path.join(app.getPath('temp'), 'miki-shot-'));
    const photo = kind === 'photo';
    const input = photo ? 'source.png' : 'source.mp4';
    const bytes = Buffer.from(sourceBase64, 'base64');
    if (photo ? bytes.toString('hex', 0, 8) !== '89504e470d0a1a0a' : bytes.toString('ascii', 4, 8) !== 'ftyp') {
      throw Error('Expected a PNG still or an MP4 video clip.');
    }
    await fs.promises.writeFile(path.join(folder, input), bytes);
    const filters = [`scale=${width}:${height}:force_original_aspect_ratio=increase`, `crop=${width}:${height}`, 'setsar=1'];
    if (photo) {
      const progress = `on/${Math.max(1, frames - 1)}`;
      const zoom = camera === 'push' ? `1+0.18*${progress}` : camera === 'pull' ? `1.18-0.18*${progress}`
        : camera === 'pan' ? '1.18' : '1';
      const x = camera === 'pan' ? `(iw-iw/zoom)*${progress}` : '(iw-iw/zoom)/2';
      filters.push(`zoompan=z='${zoom}':x='${x}':y='(ih-ih/zoom)/2':d=${frames}:s=${width}x${height}:fps=${fps}`);
    } else {
      filters.push(`fps=${fps}`, `tpad=stop_mode=clone:stop_duration=${frames / fps}`);
    }
    if (Array.isArray(captions) && captions.length) {
      const time = frame => {
        const centiseconds = Math.round(frame * 100 / fps);
        return `${Math.floor(centiseconds / 360000)}:${String(Math.floor(centiseconds / 6000) % 60).padStart(2, '0')}:${String(Math.floor(centiseconds / 100) % 60).padStart(2, '0')}.${String(centiseconds % 100).padStart(2, '0')}`;
      };
      const events = captions.slice(0, frames).map(cue => {
        if (!Number.isInteger(cue?.start) || !Number.isInteger(cue?.end) || cue.start < 0 ||
            cue.end <= cue.start || cue.end > frames || typeof cue.text !== 'string') throw Error('Invalid caption cue.');
        const text = cue.text.slice(0, 500).replace(/[{}\\\r\n]/g, ' ');
        return `Dialogue: 0,${time(cue.start)},${time(cue.end)},Default,,0,0,0,,${text}`;
      });
      const ass = [
        '[Script Info]', 'ScriptType: v4.00+', `PlayResX: ${width}`, `PlayResY: ${height}`, '[V4+ Styles]',
        'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
        `Style: Default,Segoe UI,${Math.round(Math.min(width, height) * .045)},&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,2,1,2,${Math.round(width * .05)},${Math.round(width * .05)},${Math.round(height * .07)},1`,
        '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text', ...events,
      ].join('\n');
      await fs.promises.writeFile(path.join(folder, 'captions.ass'), ass, 'utf8');
      filters.push('subtitles=captions.ass');
    }
    const args = ['-v', 'error', '-nostdin', '-protocol_whitelist', 'file', '-f', photo ? 'png_pipe' : 'mov',
      ...(photo ? [] : ['-enable_drefs', '0']), '-i', input, '-vf', filters.join(','),
      '-map', '0:v:0', ...(clipAudio && !photo ? ['-map', '0:a:0?', '-c:a', 'aac'] : ['-an']),
      '-t', String(frames / fps), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19',
      '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-n', 'output.mp4'];
    await new Promise((resolve, reject) => execFile(ffmpeg.path, args, {
      cwd: folder, signal: controller.signal, windowsHide: true, timeout: 600000,
    }, (error, _stdout, stderr) => error ? reject(Error(stderr.trim() || error.message)) : resolve()));
    const target = path.join(folder, 'output.mp4');
    if ((await fs.promises.stat(target)).size > 64 * 1024 * 1024) throw Error('Storyboard asset exceeds the 64 MB clip limit.');
    return { ok: true, output: 'Prepared storyboard clip.', data: { videoBase64: await fs.promises.readFile(target, 'base64') } };
  } catch (error) {
    return { ok: false, output: controller.signal.aborted ? 'Storyboard clip cancelled.' : error.message };
  } finally {
    if (folder) {
      await Promise.all(['source.png', 'source.mp4', 'captions.ass', 'output.mp4'].map(filename =>
        fs.promises.rm(path.join(folder, filename), { force: true }).catch(() => {})));
      await fs.promises.rmdir(folder).catch(() => {});
    }
    customSceneJob = undefined;
  }
}

function isTrustedSender(event) {
  if (!event || !event.senderFrame) return false;
  if (!mainWindowRef || event.sender !== mainWindowRef.webContents || event.senderFrame !== event.sender.mainFrame) return false;
  const senderUrl = event.senderFrame.url || '';
  if (IS_DEV) {
    try {
      return new URL(senderUrl).origin === new URL(DEV_URL).origin;
    } catch {
      return false;
    }
  }
  return senderUrl.split(/[?#]/)[0] === pathToFileURL(path.join(__dirname, '..', 'dist', 'index.html')).href;
}

function isSafeExternalUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || ''));
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

const ALLOWED_APPS = Object.freeze({
  chrome: { cmd: 'cmd.exe', args: ['/c', 'start', '', 'chrome'] },
  edge: { cmd: 'cmd.exe', args: ['/c', 'start', '', 'msedge'] },
  vscode: { cmd: 'cmd.exe', args: ['/c', 'start', '', 'code'] },
  notepad: { cmd: 'notepad.exe', args: [] },
  explorer: { cmd: 'explorer.exe', args: [] },
  calc: { cmd: 'calc.exe', args: [] },
});

const SHELL_METACHAR_RE = /[;&|`$<>\\\r\n]/;
const ALLOWED_CMD_PATTERNS = [
  /^git\s+(?:status(?:\s+--short)?|log(?:\s+-n\s+\d{1,3})?(?:\s+--oneline)?|diff(?:\s+--stat)?|branch(?:\s+-a)?|rev-parse(?:\s+--show-toplevel|\s+HEAD)?|remote\s+-v)$/i,
  /^docker\s+(?:ps(?:\s+-a|\s+--format table)?|images|info|version)$/i,
  /^docker\s+logs\s+[\w.\-]+(\s+--tail\s+\d{1,4})?$/i,
  /^(node|python|python3|npm|npx)\s+(--version|-v)$/i,
];

const profileFolders = ['Desktop', 'Downloads', 'Documents', 'Pictures', 'Videos', 'Music'];

function getAllowedFolderRoot(folderKey) {
  const name = String(folderKey || '').toLowerCase();
  const folder = profileFolders.find((candidate) => candidate.toLowerCase() === name);
  if (!folder) return null;
  const local = path.join(os.homedir(), folder);
  try {
    if (fs.statSync(local, { throwIfNoEntry: false })?.isDirectory()) return local;
    return app.getPath(name);
  } catch {
    return null;
  }
}

function isValidLocalName(part) {
  return Boolean(part) && !/[<>:"|?*\x00-\x1f\\/]|[. ]$/.test(part) &&
    !/^(con|prn|aux|nul|conin\$|conout\$|com[1-9¹²³]|lpt[1-9¹²³])(?: *\.|$)/iu.test(part);
}

async function findLocalEntry(directory, name) {
  const entries = await fs.promises.readdir(directory);
  if (entries.includes(name)) return name;
  const matches = entries.filter((entry) => entry.toLowerCase() === name.toLowerCase());
  if (matches.length > 1) throw new Error('Several local entries match "' + name + '". Use the exact name.');
  return matches[0];
}

async function resolveLocalDirectory(rawPath, relativeTo) {
  if (typeof rawPath !== 'string' || !rawPath.trim()) throw new Error('Provide a local folder path.');
  const [head, ...children] = rawPath.trim().replace(/[\\/]+$/, '').split(/[\\/]+/);
  const drive = process.platform === 'win32' && /^[c-z]:$/i.test(head);
  let directory = relativeTo || (drive ? head.toUpperCase() + '\\' : getAllowedFolderRoot(head));
  if (!directory) throw new Error('Use a user folder name or a local drive path (C: through Z:).');
  const components = relativeTo ? [head, ...children] : children;
  const windowsPath = process.platform === 'win32' ? path.win32 : path;
  for (const component of components) {
    if (!isValidLocalName(component)) throw new Error('Invalid local folder name: ' + component);
    // A direct lookup also works for ancestors that permit traversal but deny directory listing.
    const direct = windowsPath.join(directory, component);
    if (fs.existsSync(direct)) {
      directory = direct;
      continue;
    }
    const match = await findLocalEntry(directory, component);
    if (!match) throw new Error('Folder not found: ' + direct);
    directory = windowsPath.join(directory, match);
  }
  if (!(await fs.promises.stat(directory)).isDirectory()) {
    throw new Error('Folder not found: ' + directory);
  }
  return windowsPath.normalize(directory);
}

function resolveConfinedPath(folderKey, filename) {
  const base = getAllowedFolderRoot(folderKey);
  if (!base || typeof filename !== 'string') return null;
  const parts = filename.trim().split(/[\\/]/);
  let target = base;
  for (const part of parts) {
    // Windows normalizes trailing dots/spaces, device names and alternate streams.
    if (!part || /[<>:"|?*\x00-\x1f]|[. ]$/.test(part) ||
        /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(part)) return null;
    target = path.join(target, part);
    try {
      const stat = fs.lstatSync(target, { throwIfNoEntry: false });
      if (stat?.isSymbolicLink() || (stat?.isFile() && stat.nlink > 1)) return null;
    } catch {
      return null;
    }
  }
  return target;
}

function execFilePromise(file, args, timeoutMs = 15000, outputLimit = 8000) {
  if (file === 'powershell.exe' && args.at(-2) === '-Command') {
    args = [...args.slice(0, -1), "$ErrorActionPreference = 'Stop'; " + args.at(-1)];
  }
  return new Promise((resolve) => {
    execFile(file, args, { timeout: timeoutMs, windowsHide: true, maxBuffer: 1024 * 512 }, (err, stdout, stderr) => {
      if (err) {
        resolve({ ok: false, output: (stderr || err.message || 'Command failed').trim().slice(0, 4000) });
        return;
      }
      resolve({ ok: true, output: (stdout || stderr || 'Done.').trim().slice(0, outputLimit) });
    });
  });
}

function getCpuUsageSample() {
  const cpus = os.cpus();
  let idle = 0;
  let total = 0;
  for (const cpu of cpus) {
    idle += cpu.times.idle;
    total += cpu.times.user + cpu.times.nice + cpu.times.sys + cpu.times.idle + cpu.times.irq;
  }
  return { idle, total };
}

let prevCpu = getCpuUsageSample();
let cachedStaticGpuName = null;
let staticGpuChecked = false;

async function collectGpuTelemetry() {
  // 1. Try nvidia-smi for real GPU name + utilization % + temperature °C
  const smi = await execFilePromise(
    'nvidia-smi',
    ['--query-gpu=name,utilization.gpu,temperature.gpu', '--format=csv,noheader,nounits'],
    2500
  );
  if (smi.ok && smi.output) {
    const firstLine = smi.output.split(/\r?\n/)[0] || '';
    const parts = firstLine.split(',').map((s) => s.trim());
    if (parts[0]) {
      return {
        gpuName: parts[0],
        gpuUtilPercent: Math.min(100, Math.max(0, Math.round(Number(parts[1]) || 0))),
        gpuTempC: Math.max(0, Math.round(Number(parts[2]) || 0)),
      };
    }
  }

  // 2. Fallback once to Windows CIM VideoController name (AMD/Intel/Integrated)
  if (!staticGpuChecked) {
    staticGpuChecked = true;
    if (process.platform === 'win32') {
      const cim = await execFilePromise(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          '(Get-CimInstance Win32_VideoController | Where-Object { $_.Name -notmatch "Microsoft Basic" } | Select-Object -First 1 -ExpandProperty Name)',
        ],
        3500
      );
      if (cim.ok && cim.output) {
        const cleaned = cim.output.split(/\r?\n/).map((s) => s.trim()).find(Boolean);
        if (cleaned) cachedStaticGpuName = cleaned;
      }
    }
  }

  return {
    gpuName: cachedStaticGpuName || '',
    gpuUtilPercent: 0,
    gpuTempC: 0,
  };
}

async function collectHardwareTelemetry() {
  const curCpu = getCpuUsageSample();
  const idleDiff = Math.max(0, curCpu.idle - prevCpu.idle);
  const totalDiff = Math.max(1, curCpu.total - prevCpu.total);
  prevCpu = curCpu;
  const cpuPercent = Math.min(100, Math.max(0, Math.round((1 - idleDiff / totalDiff) * 100)));

  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const usedMem = Math.max(0, totalMem - freeMem);
  const ramTotalGb = Math.round((totalMem / 1e9) * 10) / 10;
  const ramUsedGb = Math.round((usedMem / 1e9) * 10) / 10;
  const ramPercent = Math.round((usedMem / Math.max(1, totalMem)) * 100);

  let diskTotalGb = 0;
  let diskUsedGb = 0;
  let diskPercent = 0;
  if (typeof fs.statfsSync === 'function') {
    try {
      const targetDrive = process.platform === 'win32' ? 'C:\\' : '/';
      const st = fs.statfsSync(targetDrive);
      const totalBytes = st.blocks * st.bsize;
      const availBytes = st.bavail * st.bsize;
      const usedBytes = Math.max(0, totalBytes - availBytes);
      diskTotalGb = Math.round((totalBytes / 1e9) * 10) / 10;
      diskUsedGb = Math.round((usedBytes / 1e9) * 10) / 10;
      diskPercent = totalBytes > 0 ? Math.round((usedBytes / totalBytes) * 100) : 0;
    } catch {
      // Leave disk stats at 0 when unavailable
    }
  }

  const gpu = await collectGpuTelemetry();

  return {
    cpuPercent,
    ramPercent,
    ramUsedGb,
    ramTotalGb,
    diskPercent,
    diskUsedGb,
    diskTotalGb,
    gpuName: gpu.gpuName,
    gpuUtilPercent: gpu.gpuUtilPercent,
    gpuTempC: gpu.gpuTempC,
    uptimeSeconds: Math.round(os.uptime()),
    hostname: os.hostname(),
    platform: process.platform,
  };
}

function registerIpcHandlers() {
  const windows = createWindowsVisualControl(execFilePromise);
  const approvalCategories = {
    read: ['list-files', 'read-file', 'read-pdf', 'find-duplicates', 'capture-screen', 'workspace-list', 'workspace-read'],
    edit: ['organize-folder', 'write-file', 'delete-item', 'move-item', 'copy-item', 'rename-item', 'create-folder', 'workspace-write'],
    commands: ['run-allowed-command', 'gui-action', 'workspace-command', 'open-folder'],
    web: ['live-search', 'live-read'],
  };
  const channelCategories = new Map(Object.entries(approvalCategories).flatMap(([category, channels]) =>
    channels.map((channel) => ['miki:' + channel, category])));
  let consentQueue = Promise.resolve();
  let visualQueue = Promise.resolve();
  let renameQueue = Promise.resolve();
  function queueVisualAction(action) {
    const task = visualQueue.then(action);
    visualQueue = task.catch(() => {});
    return task;
  }
  function askConsent(event, message, detail, signal) {
    const question = consentQueue.then(async () => {
      if (signal?.aborted || !isTrustedSender(event)) return false;
      const { response } = await dialog.showMessageBox(mainWindowRef, {
        type: 'warning', title: 'MIKI AI Assistant', message, detail, ...(signal ? { signal } : {}),
        buttons: ['Cancel', 'Allow'], defaultId: 0, cancelId: 0,
      });
      return response === 1 && !signal?.aborted && isTrustedSender(event);
    });
    consentQueue = question.then(() => {}, () => {});
    return question;
  }

  const guardedHandle = (channel, handler) => {
    ipcMain.handle(channel, async (event, ...args) => {
      if (!isTrustedSender(event)) return { ok: false, output: 'Blocked: untrusted IPC sender.' };
      const category = channel === 'miki:browser-control'
        ? { open_url: 'web', list_tabs: 'read', close_tab: 'commands' }[args[0]?.action]
        : channelCategories.get(channel);
      const settings = agentSettings.get();
      const powerAction = channel === 'miki:pc-control' &&
        ['shutdown', 'restart', 'sleep', 'lock_screen'].includes(String(args[0]).trim().toLowerCase());
      const voiceAction = ['miki:voice-save-sample', 'miki:local-voice-tts'].includes(channel);
      if (powerAction || voiceAction || (category && settings.autoApprove[category] !== true)) {
        let detail;
        if (channel === 'miki:voice-save-sample') {
          detail = 'Allow MIKI to store or replace your voice sample on this PC for voice cloning?';
        } else if (channel === 'miki:local-voice-tts') {
          detail = 'Use your saved voice to narrate this script once?\n' + String(args[0]?.text || '').slice(0, 4000);
        } else if (channel === 'miki:workspace-command') {
          detail = String(args[0] ?? '').slice(0, 8000) + '\n\nWorking directory: ' + (args[1] || settings.workspace || '(none)');
        } else {
          const preview = channel === 'miki:write-file' ? args.slice(0, 2) : channel === 'miki:workspace-write' ? args.slice(0, 1) : args;
          detail = JSON.stringify(preview).slice(0, 1600);
          if (channel.startsWith('miki:workspace-')) detail += '\nWorkspace: ' + (settings.workspace || '(none)');
        }
        if (!await askConsent(event, 'Allow ' + channel.slice(5).replaceAll('-', ' ') + ' once?', detail)) {
          return { ok: false, output: 'Desktop action cancelled.', error: 'Desktop action cancelled.' };
        }
      }
      if (category && channel.startsWith('miki:workspace-') && settings.workspace !== agentSettings.get().workspace) {
        return { ok: false, output: 'The workspace changed. Retry the action against the new selection.' };
      }
      return handler(event, ...args);
    });
  };
  guardedHandle('miki:get-telemetry', async () => collectHardwareTelemetry());

  guardedHandle('miki:open-folder', async (_event, folderPath) => {
    try {
      const target = await resolveLocalDirectory(folderPath);
      const error = await queueVisualAction(() => shell.openPath(target));
      return error ? { ok: false, output: error } : { ok: true, output: 'Opened folder ' + target, data: { path: target } };
    } catch (error) {
      return { ok: false, output: error.message };
    }
  });

  guardedHandle('miki:control-window', async (event, payload) => {
    if (process.platform !== 'win32') return { ok: false, output: 'Window control requires Windows.' };
    const titleQuery = typeof payload?.titleQuery === 'string' ? payload.titleQuery.trim() : '';
    const action = payload?.action;
    if (!titleQuery || titleQuery.length > 1024 || !['minimize', 'maximize', 'restore', 'focus', 'close'].includes(action)) {
      return { ok: false, output: 'Provide a window title and a supported window action.' };
    }
    let current;
    if (titleQuery.toLowerCase() === 'current') {
      const foreground = await windows.foregroundWindow();
      if (!foreground.ok) return foreground;
      current = foreground.target;
    }
    if (agentSettings.get().autoApprove.commands !== true &&
        !await askConsent(event, 'Allow window control once?', JSON.stringify({ titleQuery, action }))) {
      return { ok: false, output: 'Desktop action cancelled.' };
    }
    return queueVisualAction(() => isTrustedSender(event)
      ? windows.controlWindow(titleQuery, action, current)
      : { ok: false, output: 'Blocked: untrusted IPC sender.' });
  });

  guardedHandle('miki:browser-control', async (_event, payload) => {
    if (process.platform !== 'win32') return { ok: false, output: 'Chrome control requires Windows.' };
    if (payload?.action === 'open_url') {
      if (typeof payload.url !== 'string' || !isSafeExternalUrl(payload.url)) {
        return { ok: false, output: 'Provide an HTTP or HTTPS URL.' };
      }
      return queueVisualAction(() => windows.openChrome(new URL(payload.url).href));
    }
    const tabQuery = typeof payload?.tabQuery === 'string' ? payload.tabQuery.trim() : '';
    if (payload?.action === 'list_tabs' || (payload?.action === 'close_tab' && tabQuery && tabQuery.length <= 1024)) {
      return queueVisualAction(() => windows.chromeTabs(payload.action, tabQuery));
    }
    return { ok: false, output: 'Provide a supported Chrome action and a tab title when closing a tab.' };
  });

  guardedHandle('miki:open-app', async (_event, appKey) => {
    if (process.platform !== 'win32') {
      return { ok: false, output: 'App launcher currently targets Windows (.exe) mode.' };
    }
    const key = String(appKey || '').trim().toLowerCase();
    const spec = Object.hasOwn(ALLOWED_APPS, key) && ALLOWED_APPS[key];
    if (!spec) {
      return { ok: false, output: `Blocked: "${key}" is not in the allowed app list.` };
    }
    if (spec.cmd === 'cmd.exe') return execFilePromise(spec.cmd, spec.args, 8000);
    // A GUI app should survive beyond the command timeout.
    return new Promise((resolve) => {
      const child = spawn(spec.cmd, spec.args, { detached: true, stdio: 'ignore' });
      child.once('error', (err) => resolve({ ok: false, output: err.message }));
      child.once('spawn', () => {
        child.unref();
        resolve({ ok: true, output: 'Started ' + key });
      });
    });
  });

  guardedHandle('miki:open-external', async (_event, rawUrl) => {
    if (!isSafeExternalUrl(rawUrl)) {
      return { ok: false, output: 'Blocked: only http/https URLs can be opened.' };
    }
    try {
      await shell.openExternal(String(rawUrl));
      return { ok: true, output: `Opened ${rawUrl} in default browser.` };
    } catch (err) {
      return { ok: false, output: err instanceof Error ? err.message : 'Failed to open URL.' };
    }
  });

  guardedHandle('miki:run-allowed-command', async (_event, rawCommand) => {
    const cmd = String(rawCommand || '').trim();
    if (!cmd || cmd.length > 160 || SHELL_METACHAR_RE.test(cmd)) {
      return { ok: false, output: 'Blocked: unsafe or malformed command.' };
    }
    const allowed = ALLOWED_CMD_PATTERNS.some((re) => re.test(cmd));
    if (!allowed) {
      return { ok: false, output: 'Blocked: command is outside the safe developer allowlist.' };
    }
    const parts = cmd.split(/\s+/);
    const executable = parts[0];
    const args = parts.slice(1);
    // npm/npx are .cmd shims on Windows. Only constant version checks may use cmd.
    if (process.platform === 'win32' && /^(npm|npx)$/i.test(executable)) {
      return execFilePromise('cmd.exe', ['/d', '/c', executable.toLowerCase() + '.cmd', '--version']);
    }
    return execFilePromise(executable, args, 15000);
  });

  guardedHandle('miki:capture-screen', async () => {
    try {
      const sources = await desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: { width: 1280, height: 720 },
      });
      if (!sources.length) {
        return { ok: false, error: 'No display source available.' };
      }
      const jpeg = sources[0].thumbnail.toJPEG(70);
      return { ok: true, mimeType: 'image/jpeg', base64: jpeg.toString('base64') };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Screen capture failed.' };
    }
  });

  guardedHandle('miki:gui-action', async (_event, payload) => {
    if (process.platform !== 'win32') {
      return { ok: false, output: 'GUI mouse/keyboard control requires Windows (.exe) mode.' };
    }
    if (!payload || typeof payload !== 'object') {
      return { ok: false, output: 'Invalid GUI action payload.' };
    }
    const action = String(payload.action || '').toLowerCase();
    const x = Number.isFinite(Number(payload.x)) ? Math.max(0, Math.min(7680, Math.round(Number(payload.x)))) : 0;
    const y = Number.isFinite(Number(payload.y)) ? Math.max(0, Math.min(4320, Math.round(Number(payload.y)))) : 0;
    const delta = Number.isFinite(Number(payload.delta)) ? Math.max(-1200, Math.min(1200, Math.round(Number(payload.delta)))) : -360;
    let script = '';

    if (action === 'move') {
      script = `Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.Cursor]::Position = New-Object System.Drawing.Point(${x},${y})`;
    } else if (action === 'click') {
      script = [
        'Add-Type -AssemblyName System.Windows.Forms',
        x || y ? `[System.Windows.Forms.Cursor]::Position = New-Object System.Drawing.Point(${x},${y})` : '',
        'Add-Type -MemberDefinition \'[DllImport("user32.dll")] public static extern void mouse_event(int f,int x,int y,int d,int e);\' -Name U -Namespace W',
        '[W.U]::mouse_event(0x02,0,0,0,0); [W.U]::mouse_event(0x04,0,0,0,0)',
      ].filter(Boolean).join('; ');
    } else if (action === 'right_click') {
      script = [
        'Add-Type -AssemblyName System.Windows.Forms',
        x || y ? `[System.Windows.Forms.Cursor]::Position = New-Object System.Drawing.Point(${x},${y})` : '',
        'Add-Type -MemberDefinition \'[DllImport("user32.dll")] public static extern void mouse_event(int f,int x,int y,int d,int e);\' -Name U -Namespace W',
        '[W.U]::mouse_event(0x08,0,0,0,0); [W.U]::mouse_event(0x10,0,0,0,0)',
      ].filter(Boolean).join('; ');
    } else if (action === 'double_click') {
      script = [
        'Add-Type -AssemblyName System.Windows.Forms',
        x || y ? `[System.Windows.Forms.Cursor]::Position = New-Object System.Drawing.Point(${x},${y})` : '',
        'Add-Type -MemberDefinition \'[DllImport("user32.dll")] public static extern void mouse_event(int f,int x,int y,int d,int e);\' -Name U -Namespace W',
        '[W.U]::mouse_event(0x02,0,0,0,0); [W.U]::mouse_event(0x04,0,0,0,0); Start-Sleep -Milliseconds 60; [W.U]::mouse_event(0x02,0,0,0,0); [W.U]::mouse_event(0x04,0,0,0,0)',
      ].filter(Boolean).join('; ');
    } else if (action === 'scroll') {
      script = [
        'Add-Type -MemberDefinition \'[DllImport("user32.dll")] public static extern void mouse_event(int f,int x,int y,int d,int e);\' -Name U -Namespace W',
        `[W.U]::mouse_event(0x0800,0,0,${delta},0)`,
      ].join('; ');
    } else if (action === 'type') {
      const rawText = String(payload.text || '').slice(0, 500);
      if (!rawText) return { ok: false, output: 'No text provided to type.' };
      // Use base64 -> UTF-8 clipboard -> Ctrl+V so Unicode/Bengali/punctuation type reliably without injection
      const b64 = Buffer.from(rawText, 'utf8').toString('base64');
      script = [
        'Add-Type -AssemblyName System.Windows.Forms',
        `$t = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${b64}'))`,
        '[System.Windows.Forms.Clipboard]::SetText($t)',
        'Start-Sleep -Milliseconds 80',
        "[System.Windows.Forms.SendKeys]::SendWait('^v')",
      ].join('; ');
    } else if (action === 'hotkey') {
      const safeKeys = String(payload.keys || '').slice(0, 32).replace(/[^a-zA-Z0-9+^%{}]/g, '');
      if (!safeKeys) return { ok: false, output: 'No safe hotkey provided.' };
      script = `Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('${safeKeys}')`;
    } else {
      return { ok: false, output: `Unsupported GUI action: ${action}` };
    }

    return queueVisualAction(() => execFilePromise('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-Command', script], 10000));
  });

  guardedHandle('miki:pc-control', async (_event, controlAction) => {
    if (process.platform !== 'win32') {
      return { ok: false, output: 'PC hardware control requires Windows (.exe) mode.' };
    }
    const key = String(controlAction || '').toLowerCase().trim();
    const mediaKeys = { volume_up: 175, volume_down: 174, volume_mute: 173,
      media_play_pause: 179, media_next: 176, media_prev: 177 };
    if (Object.hasOwn(mediaKeys, key)) {
      const vk = mediaKeys[key];
      const script = [
        'Add-Type -MemberDefinition \'[DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);\' -Name Media -Namespace Miki',
        '[Miki.Media]::keybd_event(' + vk + ',0,1,[UIntPtr]::Zero)',
        '[Miki.Media]::keybd_event(' + vk + ',0,3,[UIntPtr]::Zero)',
      ].join('; ');
      return execFilePromise('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], 8000);
    }
    if (key === 'lock_screen') {
      return execFilePromise('rundll32.exe', ['user32.dll,LockWorkStation'], 5000);
    }
    if (key === 'shutdown') {
      const res = await execFilePromise('shutdown.exe', ['/s', '/t', '30'], 5000);
      return res.ok
        ? { ok: true, output: 'PC ৩০ সেকেন্ডের মধ্যে বন্ধ (Shutdown) হবে। বাতিল করতে বলুন "Cancel shutdown"।' }
        : res;
    }
    if (key === 'restart') {
      const res = await execFilePromise('shutdown.exe', ['/r', '/t', '30'], 5000);
      return res.ok
        ? { ok: true, output: 'PC ৩০ সেকেন্ডের মধ্যে রিস্টার্ট হবে। বাতিল করতে বলুন "Cancel shutdown"।' }
        : res;
    }
    if (key === 'cancel_shutdown') {
      const res = await execFilePromise('shutdown.exe', ['/a'], 5000);
      return res.ok
        ? { ok: true, output: 'Shutdown / Restart বাতিল করা হয়েছে।' }
        : { ok: false, output: 'কোনো চলমান shutdown/restart পাওয়া যায়নি।' };
    }
    if (key === 'sleep') {
      const res = await execFilePromise('rundll32.exe', ['powrprof.dll,SetSuspendState', '0,1,0'], 5000);
      return res.ok ? { ok: true, output: 'PC Sleep মোডে যাচ্ছে।' } : res;
    }
    const script = key === 'minimize_all' && '(New-Object -ComObject Shell.Application).MinimizeAll()';
    if (!script) {
      return { ok: false, output: `Unsupported PC control action: ${key}` };
    }
    const res = await execFilePromise('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], 8000);
    return res.ok ? { ok: true, output: `Executed ${key.replace(/_/g, ' ')}.` } : res;
  });

  guardedHandle('miki:list-windows', async () => {
    if (process.platform !== 'win32') {
      return { ok: false, output: 'Window list requires Windows (.exe) mode.' };
    }
    const script =
      '[Console]::OutputEncoding = [Text.Encoding]::UTF8; $windows = @(Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle } | Select-Object -First 25 ProcessName, MainWindowTitle); ConvertTo-Json -InputObject $windows -Compress';
    const res = await execFilePromise('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], 8000);
    if (!res.ok) return res;
    try {
      const raw = JSON.parse(res.output);
      const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
      return {
        ok: true,
        output: list.map((w) => `${w.ProcessName}: ${w.MainWindowTitle}`).join('\n') || 'No open windows found.',
        data: { windows: list },
      };
    } catch {
      return { ok: false, output: 'Unable to read the window list.' };
    }
  });

  guardedHandle('miki:focus-window', async (_event, rawQuery) => {
    if (process.platform !== 'win32') {
      return { ok: false, output: 'App window switching requires Windows (.exe) mode.' };
    }
    const query = String(rawQuery || '').trim().slice(0, 80);
    if (!query) return { ok: false, output: 'No app/window name provided.' };
    const b64 = Buffer.from(query, 'utf8').toString('base64');
    const script = [
      `$q = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${b64}')).ToLower()`,
      '$p = Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and ($_.ProcessName.ToLower().Contains($q) -or $_.MainWindowTitle.ToLower().Contains($q)) } | Select-Object -First 1',
      'if (-not $p) { Write-Output "NOT_FOUND"; exit 0 }',
      'Add-Type -MemberDefinition \'[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h); [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int n);\' -Name Win -Namespace Miki',
      '[Miki.Win]::ShowWindow($p.MainWindowHandle, 9) | Out-Null',
      'if (-not [Miki.Win]::SetForegroundWindow($p.MainWindowHandle)) { throw "Windows refused focus." }',
      'Write-Output ("FOCUSED:" + $p.ProcessName + " — " + $p.MainWindowTitle)',
    ].join('; ');
    const res = await execFilePromise('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], 9000);
    if (!res.ok) return res;
    if (res.output.includes('NOT_FOUND')) {
      return { ok: false, output: `"${query}" নামের কোনো খোলা উইন্ডো পাওয়া যায়নি।` };
    }
    return { ok: true, output: res.output.replace(/^FOCUSED:/, 'Switched to ') };
  });

  guardedHandle('miki:organize-folder', async (_event, folderKey) => {
    const root = getAllowedFolderRoot(folderKey);
    if (!root || !fs.existsSync(root)) {
      return { ok: false, output: 'Requested user folder is unavailable.' };
    }
    const CATEGORY_BY_EXT = {
      Images: new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.bmp', '.ico', '.heic']),
      Videos: new Set(['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v', '.wmv', '.flv']),
      Audio: new Set(['.mp3', '.wav', '.m4a', '.flac', '.aac', '.ogg', '.wma']),
      Documents: new Set(['.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.txt', '.md', '.csv', '.rtf']),
      Archives: new Set(['.zip', '.rar', '.7z', '.tar', '.gz']),
      Installers: new Set(['.exe', '.msi', '.msix', '.dmg', '.apk']),
      Code: new Set(['.js', '.ts', '.tsx', '.jsx', '.py', '.html', '.css', '.json', '.yml', '.yaml', '.sql', '.sh']),
    };
    const pickCategory = (ext) => {
      for (const [cat, set] of Object.entries(CATEGORY_BY_EXT)) {
        if (set.has(ext)) return cat;
      }
      return 'Others';
    };
    try {
      const entries = fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isFile() && !d.isSymbolicLink());
      const counts = {};
      let moved = 0;
      for (const entry of entries) {
        const ext = path.extname(entry.name).toLowerCase();
        if (ext === '.crdownload' || ext === '.part' || ext === '.tmp') continue;
        const cat = pickCategory(ext);
        const destDir = resolveConfinedPath(folderKey, cat);
        if (!destDir) continue;
        if (!destDir.startsWith(path.resolve(root) + path.sep)) continue;
        if (!fs.existsSync(destDir)) fs.mkdirSync(destDir, { recursive: true });
        const srcPath = path.join(root, entry.name);
        let destPath = path.join(destDir, entry.name);
        if (fs.existsSync(destPath)) {
          const base = path.basename(entry.name, ext);
          let idx = 1;
          while (fs.existsSync(destPath) && idx < 500) {
            destPath = path.join(destDir, `${base} (${idx})${ext}`);
            idx += 1;
          }
        }
        if (fs.existsSync(destPath)) continue;
        fs.renameSync(srcPath, destPath);
        counts[cat] = (counts[cat] || 0) + 1;
        moved += 1;
      }
      const breakdown = Object.entries(counts)
        .map(([k, v]) => `${k}: ${v}`)
        .join(', ');
      return {
        ok: true,
        output: moved > 0 ? `Organized ${moved} file(s) in ${folderKey} (${breakdown}).` : `No loose files to organize in ${folderKey}.`,
        data: { moved, counts },
      };
    } catch (err) {
      return { ok: false, output: err instanceof Error ? err.message : 'Folder organize failed.' };
    }
  });

  guardedHandle('miki:live-search', (_event, query) => searchWeb(query,
    agentSettings.publicSettings().hasGeminiKey ? (text) => groundSearch(agentSettings.get(), text) : undefined,
    app.getLocale()));
  guardedHandle('miki:live-read', async (_event, url) => {
    const initial = await readWeb(url);
    if (initial.ok && String(initial.data?.text || '').length >= 350 &&
        !/trends24\.in|trends\.google\.com|enable javascript|just a moment/i.test(String(url) + '\n' + initial.output.slice(0, 300))) {
      return initial;
    }
    try {
      return await readInChromium(url);
    } catch {
      return initial;
    }
  });
  guardedHandle('miki:agent-generate', (_event, prompt, options) => {
    if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 180000) throw new Error('Invalid desktop model prompt.');
    return generateAgentText(agentSettings.get(), prompt, options?.json === true,
      options?.preferred === 'ollama' ? 'ollama' : 'gemini');
  });

  guardedHandle('miki:agent-settings', () => agentSettings.publicSettings());
  guardedHandle('miki:agent-save-settings', async (event, input) => {
    const enabled = Object.keys(approvalCategories).filter((category) =>
      input?.autoApprove?.[category] === true && agentSettings.get().autoApprove[category] !== true);
    const previousMcp = agentSettings.get().mcpAutoApprove;
    for (const risk of ['low', 'medium']) {
      if (input?.mcpAutoApprove?.[risk] === true && previousMcp?.[risk] !== true) enabled.push(risk + ' risk MCP');
    }
    if (enabled.length && !await askConsent(event, 'Enable Auto-Approve?',
      'MIKI will run these actions without prompting:\n' + enabled.join(', '))) {
      throw new Error('Auto-Approve change cancelled.');
    }
    return agentSettings.save(input);
  });
  guardedHandle('miki:workspace-select', async (event) => {
    const result = await dialog.showOpenDialog(mainWindowRef, {
      title: 'Choose an agent workspace',
      properties: ['openDirectory'],
      defaultPath: agentSettings.get().workspace || undefined,
    });
    if (!result.canceled && result.filePaths[0] && isTrustedSender(event)) {
      const updated = agentSettings.setWorkspace(await fs.promises.realpath(result.filePaths[0]));
      await mcpReady;
      await mcpManager.workspaceChanged();
      return updated;
    }
    return agentSettings.publicSettings();
  });
  for (const [channel, action] of [
    ['miki:workspace-list', listWorkspace],
    ['miki:workspace-read', readWorkspace],
    ['miki:workspace-write', writeWorkspace],
    ['miki:workspace-command', runWorkspaceCommand],
  ]) {
    guardedHandle(channel, async (_event, ...args) => {
      try {
        return await action(agentSettings.get().workspace, ...args);
      } catch (err) {
        return { ok: false, output: err instanceof Error ? err.message : 'Workspace operation failed.' };
      }
    });
  }
  guardedHandle('miki:mcp-list', async (_event, options) => {
    await mcpReady;
    return mcpManager.list(options?.refresh === true, options?.includeConfig === true);
  });
  guardedHandle('miki:mcp-save-config', async (event, servers) => {
    await mcpReady;
    mcpManager.validate(servers);
    const enabled = Array.isArray(servers) ? servers.filter((server) => server?.enabled) : [];
    if (enabled.length) {
      const { response } = await dialog.showMessageBox(mainWindowRef, {
        type: 'warning',
        title: 'MCP Server Manager',
        message: 'Save this configuration and allow enabled MCP servers to start now and at app startup?',
        detail: enabled.map((server) => [server.id, server.url || server.command, ...(Array.isArray(server.args) ? server.args : [])].join(' ')).join('\n').slice(0, 2500),
        buttons: ['Cancel', 'Save and start'],
        defaultId: 0,
        cancelId: 0,
      });
      if (response !== 1 || !isTrustedSender(event)) throw new Error('MCP configuration cancelled.');
    }
    await mcpReady;
    return mcpManager.save(servers);
  });
  guardedHandle('miki:mcp-executions', () => mcpManager.executions());
  guardedHandle('miki:mcp-cancel', (_event, id) => mcpManager.cancel(id));
  guardedHandle('miki:mcp-reconnect', async (_event, id) => {
    await mcpReady;
    return mcpManager.reconnect(id);
  });
  guardedHandle('miki:automation-engines', () => automationEngines.status());
  guardedHandle('miki:automation-start', async (event, id) => {
    if (!['n8n', 'node-red'].includes(id) || !await askConsent(event, 'Start ' + id + ' on this PC?', 'The service will listen on localhost.')) {
      return { ok: false, output: 'Local engine launch cancelled.' };
    }
    return automationEngines.start(id);
  });
  async function executeMcp(event, serverId, name, args) {
    try {
      await mcpReady;
      const result = await mcpManager.call(serverId, name, args, async (risk, signal) => {
        if (!isTrustedSender(event)) return false;
        const settings = agentSettings.get();
        if (['low', 'medium'].includes(risk) && (settings.mcpAutoApprove?.[risk] ?? settings.autoApprove.mcp) === true) return 'auto';
        const detail = JSON.stringify({ server: serverId, tool: name, parameters: args }, (key, value) =>
          /token|password|secret|key|credential|authorization/i.test(key) ? '[redacted]' : value).slice(0, 3200);
        return await askConsent(event, 'Allow ' + risk.toUpperCase() + ' risk MCP tool once?', detail, signal) && 'approved';
      });
      const output = result.content?.filter((part) => part.type === 'text').map((part) => part.text).join('\n') ?? '';
      return {
        ok: !result.isError,
        output: output || (result.structuredContent ? JSON.stringify(result.structuredContent) : 'MCP returned no text.'),
      };
    } catch (err) {
      return { ok: false, output: err instanceof Error ? err.message : 'MCP call failed.' };
    }
  }
  guardedHandle('miki:mcp-call', executeMcp);
  guardedHandle('miki:redis-status', () => redisQueue.status());
  guardedHandle('miki:redis-configure', (_event, url) => redisQueue.configure(url));
  guardedHandle('miki:redis-jobs', (_event, userId) => redisQueue.jobs(userId));
  guardedHandle('miki:redis-queue', (_event, userId, serverId, tool, args) => redisQueue.enqueue(userId, serverId, tool, args));
  guardedHandle('miki:redis-run', (event, userId, id) => redisQueue.run(userId, id, async (serverId, name, args) =>
    (await executeMcp(event, serverId, name, args)).ok));

  guardedHandle('miki:list-files', async (_event, folderKey, query) => {
    const root = getAllowedFolderRoot(folderKey);
    if (!root || !fs.existsSync(root)) {
      return { ok: false, output: 'Requested user folder is unavailable.' };
    }
    try {
      const needle = String(query || '').trim().toLowerCase();
      const entries = fs.readdirSync(root, { withFileTypes: true })
        .filter((d) => !needle || d.name.toLowerCase().includes(needle))
        .slice(0, 100)
        .map((d) => ({ name: d.name, type: d.isDirectory() ? 'dir' : 'file' }));
      return {
        ok: true,
        output: `Found ${entries.length} items in ${folderKey}.`,
        data: { entries },
      };
    } catch (err) {
      return { ok: false, output: err instanceof Error ? err.message : 'Folder read error.' };
    }
  });

  guardedHandle('miki:read-file', async (_event, folderKey, filename) => {
    const target = resolveConfinedPath(folderKey, filename);
    if (!target || !fs.existsSync(target)) {
      return { ok: false, output: 'File not found or path outside allowed folder.' };
    }
    try {
      const stat = fs.statSync(target);
      if (!stat.isFile() || stat.size > 512 * 1024) {
        return { ok: false, output: 'Only text files up to 512KB can be read directly.' };
      }
      const content = fs.readFileSync(target, 'utf8');
      return { ok: true, output: content.slice(0, 20000), data: { size: stat.size } };
    } catch (err) {
      return { ok: false, output: err instanceof Error ? err.message : 'File read error.' };
    }
  });

  guardedHandle('miki:write-file', async (_event, folderKey, filename, content) => {
    const target = resolveConfinedPath(folderKey, filename);
    if (!target) {
      return { ok: false, output: 'Blocked: invalid filename or path outside allowed folder.' };
    }
    try {
      return await writeWorkspace('', target, String(content ?? ''));
    } catch (err) {
      return { ok: false, output: err instanceof Error ? err.message : 'File write error.' };
    }
  });

  guardedHandle('miki:read-pdf', async (_event, folderKey, filename) => {
    let target = null;
    if (filename && String(filename).trim()) {
      target = resolveConfinedPath(folderKey, filename);
    } else if (mainWindowRef) {
      const picked = await dialog.showOpenDialog(mainWindowRef, {
        title: 'Select PDF to read',
        properties: ['openFile'],
        filters: [{ name: 'PDF Documents', extensions: ['pdf'] }],
      });
      if (picked.canceled || !picked.filePaths.length) {
        return { ok: false, output: 'PDF selection cancelled.' };
      }
      target = picked.filePaths[0];
    }
    if (!target || !fs.existsSync(target)) {
      return { ok: false, output: 'PDF file not found or path outside allowed folder.' };
    }
    const res = readPdfFile(target, 20000);
    if (!res.ok) return { ok: false, output: res.error || 'Could not extract PDF text.' };
    return {
      ok: true,
      output: res.text,
      data: { filename: path.basename(target), chars: res.text.length },
    };
  });

  guardedHandle('miki:create-folder', async (_event, folderKey, relativeName) => {
    const target = resolveConfinedPath(folderKey, relativeName);
    if (!target) {
      return { ok: false, output: 'Blocked: invalid folder name or path outside allowed folder.' };
    }
    try {
      fs.mkdirSync(target, { recursive: true });
      return { ok: true, output: `Created folder "${relativeName}" in ${folderKey}.` };
    } catch (err) {
      return { ok: false, output: err instanceof Error ? err.message : 'Folder create error.' };
    }
  });

  guardedHandle('miki:delete-item', async (_event, folderKey, relativeName) => {
    const target = resolveConfinedPath(folderKey, relativeName);
    if (!target || !fs.existsSync(target)) {
      return { ok: false, output: 'File or folder not found inside allowed folder.' };
    }
    try {
      // Safe delete: moves to Recycle Bin so accidental voice deletes are recoverable
      await shell.trashItem(target);
      return { ok: true, output: `Moved "${relativeName}" (${folderKey}) to Recycle Bin.` };
    } catch (err) {
      return { ok: false, output: err instanceof Error ? err.message : 'Delete failed.' };
    }
  });

  guardedHandle('miki:rename-item', (event, folderKey, oldName, newName) => {
    const task = renameQueue.then(async () => {
      if (!isTrustedSender(event)) return { ok: false, output: 'Blocked: untrusted IPC sender.' };
      try {
        const folder = await resolveLocalDirectory(folderKey);
        if (typeof oldName !== 'string' || typeof newName !== 'string') throw new Error('Provide both item names.');
        const source = oldName.split(/[\\/]/);
        const destination = newName.split(/[\\/]/);
        const oldLeaf = source.pop();
        const newLeaf = destination.pop();
        if (![oldLeaf, newLeaf, ...source, ...destination].every(isValidLocalName)) {
          throw new Error('Invalid source or destination name.');
        }
        const from = await fs.promises.realpath(source.length ? await resolveLocalDirectory(source.join(path.sep), folder) : folder);
        const to = await fs.promises.realpath(destination.length ? await resolveLocalDirectory(destination.join(path.sep), folder) : folder);
        const actualName = await findLocalEntry(from, oldLeaf);
        if (!actualName) throw new Error('Item not found: ' + path.join(from, oldLeaf));
        const existing = await findLocalEntry(to, newLeaf);
        if (existing && (from !== to || existing !== actualName)) {
          throw new Error('An item already exists at ' + path.join(to, existing));
        }
        const src = path.join(from, actualName);
        const dest = path.join(to, newLeaf);
        if (src !== dest) await fs.promises.rename(src, dest);
        const output = src === dest ? 'Item already has that name: ' + dest : 'Renamed ' + src + ' to ' + dest;
        try {
          await queueVisualAction(() => shell.showItemInFolder(dest));
          return { ok: true, output, data: { path: dest } };
        } catch (error) {
          return { ok: true, output: output + '. Could not highlight the item: ' + error.message, data: { path: dest } };
        }
      } catch (error) {
        return { ok: false, output: error.message };
      }
    });
    renameQueue = task.catch(() => {});
    return task;
  });

  guardedHandle('miki:move-item', async (_event, srcFolder, srcName, destFolder, destName) => {
    const src = resolveConfinedPath(srcFolder, srcName);
    const dest = resolveConfinedPath(destFolder, destName || srcName);
    if (!src || !dest || !fs.existsSync(src)) {
      return { ok: false, output: 'Source not found or destination outside allowed folders.' };
    }
    if (fs.existsSync(dest)) return { ok: false, output: 'Destination already exists.' };
    try {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      try {
        fs.renameSync(src, dest);
      } catch (error) {
        if (error.code !== 'EXDEV') throw error;
        fs.cpSync(src, dest, { recursive: true, force: false, errorOnExist: true });
        fs.rmSync(src, { recursive: true, force: true });
      }
      return {
        ok: true,
        output: `Moved "${srcName}" from ${srcFolder} to ${destFolder}/${destName || srcName}.`,
      };
    } catch (err) {
      return { ok: false, output: err instanceof Error ? err.message : 'Move failed.' };
    }
  });

  guardedHandle('miki:copy-item', async (_event, srcFolder, srcName, destFolder, destName) => {
    const src = resolveConfinedPath(srcFolder, srcName);
    const dest = resolveConfinedPath(destFolder, destName || srcName);
    if (!src || !dest || !fs.existsSync(src)) {
      return { ok: false, output: 'Source not found or destination outside allowed folders.' };
    }
    if (fs.existsSync(dest)) return { ok: false, output: 'Destination already exists.' };
    try {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.cpSync(src, dest, { recursive: true, force: false, errorOnExist: true });
      return {
        ok: true,
        output: `Copied "${srcName}" from ${srcFolder} to ${destFolder}/${destName || srcName}.`,
      };
    } catch (err) {
      return { ok: false, output: err instanceof Error ? err.message : 'Copy failed.' };
    }
  });

  guardedHandle('miki:find-duplicates', async (_event, folderKey) => {
    const root = getAllowedFolderRoot(folderKey);
    if (!root || !fs.existsSync(root)) {
      return { ok: false, output: 'Requested user folder is unavailable.' };
    }
    try {
      const byHash = new Map();
      const files = fs
        .readdirSync(root, { withFileTypes: true })
        .filter((d) => d.isFile() && !d.isSymbolicLink())
        .slice(0, 200);
      for (const entry of files) {
        const full = path.join(root, entry.name);
        const st = fs.statSync(full);
        if (st.size > 20 * 1024 * 1024) continue;
        const hash = crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex');
        const list = byHash.get(hash) || [];
        list.push(entry.name);
        byHash.set(hash, list);
      }
      const duplicates = Array.from(byHash.values()).filter((group) => group.length > 1);
      return {
        ok: true,
        output: duplicates.length > 0
          ? `Found ${duplicates.length} duplicate group(s) in ${folderKey}.`
          : `No duplicate files found in ${folderKey}.`,
        data: { duplicates },
      };
    } catch (err) {
      return { ok: false, output: err instanceof Error ? err.message : 'Duplicate scan error.' };
    }
  });

  // Safe Universal Auto-Update IPC Handlers (strictly verified sender)
  guardedHandle('miki:update-get-state', async () =>
    desktopUpdater ? desktopUpdater.getState() : null
  );
  guardedHandle('miki:update-check', async () =>
    desktopUpdater ? desktopUpdater.checkForUpdates() : { ok: false, error: 'Updater unavailable.' }
  );
  guardedHandle('miki:update-download', async () =>
    desktopUpdater ? desktopUpdater.downloadUpdate() : { ok: false, error: 'Updater unavailable.' }
  );
  guardedHandle('miki:update-cancel', async () =>
    desktopUpdater ? desktopUpdater.cancelDownload() : { ok: false, error: 'Updater unavailable.' }
  );
  guardedHandle('miki:update-install', async () =>
    desktopUpdater ? desktopUpdater.installAndRestart() : { ok: false, error: 'Updater unavailable.' }
  );
  guardedHandle('miki:update-set-config', async (_event, patch) =>
    desktopUpdater ? desktopUpdater.setConfig(patch) : { ok: false, error: 'Updater unavailable.' }
  );

  // Native Video Studio IPC Handlers (FFmpeg + optional Remotion, shell-free & Downloads-confined)
  guardedHandle('miki:video-status', async () =>
    desktopVideoEngine ? desktopVideoEngine.getStatus() : null
  );
  guardedHandle('miki:video-folder', () => desktopVideoEngine?.pickOutputFolder());
  guardedHandle('miki:video-save-webm', (_, payload) => desktopVideoEngine?.saveWebm(payload));
  guardedHandle('miki:video-pick-source', async () =>
    desktopVideoEngine
      ? desktopVideoEngine.pickSourceVideo()
      : { ok: false, output: 'Video engine unavailable.' }
  );
  guardedHandle('miki:video-render-ffmpeg', async (_event, spec) =>
    desktopVideoEngine
      ? desktopVideoEngine.renderFfmpeg(spec)
      : { ok: false, output: 'Video engine unavailable.' }
  );
  guardedHandle('miki:video-render-remotion', async (_event, spec) =>
    spec?.customVideoRuntimeUrl ? loadCustomVideoRuntime(spec.customVideoRuntimeUrl) :
      spec?.storyboardAsset ? renderStoryboardAsset(spec.storyboardAsset) :
      spec?.customScene ? renderCustomScene(spec.customScene) : desktopVideoEngine
      ? desktopVideoEngine.renderRemotionNative(spec)
      : { ok: false, output: 'Video engine unavailable.' }
  );
  guardedHandle('miki:video-convert-mp4', async (_event, payload) =>
    desktopVideoEngine
      ? desktopVideoEngine.convertWebmBufferToMp4(payload)
      : { ok: false, output: 'Video engine unavailable.' }
  );
  guardedHandle('miki:video-cancel', async () =>
    customSceneJob ? (customSceneJob.abort(), { ok: true, output: 'Custom scene render cancelled.' }) : desktopVideoEngine
      ? desktopVideoEngine.cancelActiveJob()
      : { ok: false, output: 'Video engine unavailable.' }
  );
  guardedHandle('miki:video-reveal', async (_event, outputPath) =>
    desktopVideoEngine
      ? desktopVideoEngine.revealOutput(outputPath)
      : { ok: false, output: 'Video engine unavailable.' }
  );

  // Local RTX 4060 AI Engine Supervisor IPC Handlers (loopback 127.0.0.1 only)
  guardedHandle('miki:engines-status', async () =>
    localEngineSupervisor ? localEngineSupervisor.getEnginesStatus() : null
  );
  guardedHandle('miki:engines-restart', async () =>
    localEngineSupervisor ? localEngineSupervisor.ensureEnginesStarted() : null
  );
  guardedHandle('miki:voice-sample-status', async () =>
    localEngineSupervisor
      ? localEngineSupervisor.getVoiceSampleStatus()
      : { ok: false, hasOwnerVoice: false, samplePath: '', sizeBytes: 0 }
  );
  guardedHandle('miki:voice-save-sample', async (_event, payload) =>
    localEngineSupervisor
      ? localEngineSupervisor.saveVoiceSample(payload)
      : { ok: false, output: 'Local engine supervisor unavailable.' }
  );
  guardedHandle('miki:local-voice-tts', async (_event, payload) =>
    localEngineSupervisor
      ? localEngineSupervisor.localVoiceTts(payload)
      : { ok: false, reason: 'unavailable', error: 'Local engine supervisor unavailable.' }
  );
  guardedHandle('miki:offline-narration', async (_event, payload) =>
    localEngineSupervisor?.offlineNarration(payload) ?? {ok:false,error:'Offline narration unavailable.'}
  );
  guardedHandle('miki:local-voice-lock', async (_event, payload) =>
    localEngineSupervisor
      ? localEngineSupervisor.localVoiceLock(payload)
      : {
          type: 'voice_result',
          id: String(payload?.id || ''),
          ok: false,
          action: payload?.action || 'status',
          neuralAvailable: false,
          hasProfile: false,
          message: 'Local engine supervisor unavailable.',
        }
  );
  guardedHandle('miki:local-ollama-generate', async (_event, payload) =>
    localEngineSupervisor
      ? localEngineSupervisor.localOllamaGenerate(payload)
      : { ok: false, error: 'Local engine supervisor unavailable.' }
  );
  guardedHandle('miki:local-comfy-video', async (_event,payload) =>
    require('./comfyVideo.cjs').localComfyVideo(payload)
  );
  guardedHandle('miki:local-comfy-image', async (_event, payload) =>
    localEngineSupervisor
      ? localEngineSupervisor.localComfyGenerateImage(payload)
      : { ok: false, error: 'Local engine supervisor unavailable.' }
  );
}

function createMainWindow() {
  const icoPath = path.join(__dirname, 'assets', 'icon.ico');
  const pngPath = path.join(__dirname, 'assets', 'icon.png');
  const windowIcon = fs.existsSync(icoPath)
    ? icoPath
    : fs.existsSync(pngPath)
      ? pngPath
      : undefined;

  const win = new BrowserWindow({
    title: 'MIKI AI Assistant',
    icon: windowIcon,
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 680,
    backgroundColor: '#060D1A',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      backgroundThrottling: false, // Keep recording frames while minimized.
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindowRef = win;
  win.on('closed', () => {
    if (mainWindowRef === win) mainWindowRef = null;
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  win.webContents.on('will-navigate', (event, targetUrl) => {
    const allowedDev = IS_DEV && (() => {
      try {
        return new URL(targetUrl).origin === new URL(DEV_URL).origin;
      } catch {
        return false;
      }
    })();
    if (allowedDev) return;
    event.preventDefault();
    if (isSafeExternalUrl(targetUrl)) {
      void shell.openExternal(targetUrl);
    }
  });

  if (IS_DEV) {
    win.loadURL(DEV_URL);
  } else {
    win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }
}

app.whenReady().then(() => {
  desktopUpdater = createDesktopUpdater({
    app,
    getMainWindow: () => mainWindowRef,
  });
  desktopVideoEngine = createVideoEngine({
    app,
    dialog,
    getMainWindow: () => mainWindowRef,
    shell,
  });
  localEngineSupervisor = createLocalEngineSupervisor();
  agentSettings = createAgentSettings(app.getPath('userData'), safeStorage);
  mcpManager = createMcpManager(app.getPath('userData'), safeStorage, () => agentSettings.get().workspace);
  automationEngines = createAutomationEngines(mcpManager.resolveCommand, app.getPath('userData'));
  redisQueue = createRedisQueue(app.getPath('userData'), safeStorage);
  mcpReady = mcpManager.start();
  registerIpcHandlers();
  createMainWindow();
  desktopUpdater.startAutoChecks();
  // Silently probe & auto-start Ollama (11434), ComfyUI (8188), and miki_local_ai.py (8766)
  void localEngineSupervisor.ensureEnginesStarted();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
  });
});

app.on('before-quit', () => {
  void mcpManager?.stop();
  automationEngines?.stop();
  redisQueue?.stop();
  if (localEngineSupervisor) {
    localEngineSupervisor.shutdownAll();
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
