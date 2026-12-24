/**
 * MIKI AI Command Center — Native Desktop Video Engine (FFmpeg + Optional Remotion)
 * ----------------------------------------------------------------------------------
 * Security controls:
 *   - Uses child_process.spawn with explicit arg arrays and shell: false ONLY
 *   - Sanitizes overlay text and validates all numeric/enum parameters
 *   - Confines rendered output strictly inside app.getPath('downloads')
 *   - Accepts source files only from native open-dialog selection or safe user folders
 *   - Emits real FFmpeg stderr progress (time= / Duration:) with zero fake progress
 */
const { spawn, execFileSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ALLOWED_VIDEO_EXTS = new Set(['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v']);

const RESOLUTION_TABLE = Object.freeze({
  '720p': { short: 720, long: 1280, crf: 23 },
  '1080p': { short: 1080, long: 1920, crf: 20 },
  '2k': { short: 1440, long: 2560, crf: 18 },
  '4k': { short: 2160, long: 3840, crf: 17 },
});

function clampNum(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function sanitizeOverlayText(input, maxLen = 64) {
  return String(input || '')
    .replace(/[\x00-\x1F\x7F]/g, ' ')
    .replace(/[\\':;,%[\]{}|<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function buildSafeFilename(rawBase, resolution, aspect, ext) {
  const safeBase =
    String(rawBase || 'miki-video')
      .replace(/[/\\]+/g, '-')
      .replace(/[^a-zA-Z0-9_-]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) || 'miki-video';
  const safeExt = ext === 'webm' ? 'webm' : 'mp4';
  return `${safeBase.toLowerCase()}-${resolution}-${aspect}-${Date.now().toString(36)}.${safeExt}`;
}

function resolveDimensions(resolutionKey, aspectKey) {
  const cfg = RESOLUTION_TABLE[resolutionKey] || RESOLUTION_TABLE['1080p'];
  let width = cfg.long;
  let height = cfg.short;
  if (aspectKey === 'portrait') {
    width = cfg.short;
    height = cfg.long;
  } else if (aspectKey === 'square') {
    width = cfg.short;
    height = cfg.short;
  }
  width = width % 2 === 0 ? width : width + 1;
  height = height % 2 === 0 ? height : height + 1;
  return { width, height, crf: cfg.crf };
}

function parseTimeSeconds(line, prefixRegex) {
  const match = String(line || '').match(prefixRegex);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  const s = Number(match[3]);
  if (!Number.isFinite(h) || !Number.isFinite(m) || !Number.isFinite(s)) return null;
  return h * 3600 + m * 60 + s;
}

function detectFfmpeg() {
  // 1. Prefer bundled ffmpeg-static (handles Electron asar.unpacked path)
  try {
    const rawPath = require('ffmpeg-static');
    if (typeof rawPath === 'string' && rawPath.length > 0) {
      const unpacked = rawPath.includes('app.asar')
        ? rawPath.replace('app.asar', 'app.asar.unpacked')
        : rawPath;
      if (fs.existsSync(unpacked)) {
        return { available: true, path: unpacked, source: 'bundled' };
      }
      if (fs.existsSync(rawPath)) {
        return { available: true, path: rawPath, source: 'bundled' };
      }
    }
  } catch {
    // Optional dependency not installed — fall back to system PATH
  }

  // 2. Fall back to system ffmpeg on PATH
  try {
    const checker = process.platform === 'win32' ? 'where.exe' : 'which';
    const stdout = execFileSync(checker, ['ffmpeg'], {
      timeout: 3000,
      windowsHide: true,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const first = String(stdout || '')
      .split(/\r?\n/)
      .map((s) => s.trim())
      .find((s) => s && fs.existsSync(s));
    if (first) {
      return { available: true, path: first, source: 'system' };
    }
  } catch {
    // ffmpeg not installed on system PATH
  }

  return { available: false, path: null, source: 'none' };
}

function detectRemotionNative() {
  try {
    require.resolve('@remotion/renderer');
    require.resolve('@remotion/bundler');
    return true;
  } catch {
    return false;
  }
}

function createVideoEngine({ app, dialog, getMainWindow, shell }) {
  let activeProc = null;
  let activeJobId = null;
  const userPickedPaths = new Set();

  function getDownloadsDir() {
    try {
      return path.resolve(app.getPath('downloads'));
    } catch {
      return path.resolve(path.join(os.homedir(), 'Downloads'));
    }
  }

  function resolveOutputInDownloads(filename) {
    const downloadsDir = getDownloadsDir();
    if (!fs.existsSync(downloadsDir)) {
      fs.mkdirSync(downloadsDir, { recursive: true });
    }
    const baseName = path.basename(String(filename || 'miki-video.mp4'));
    const resolved = path.resolve(downloadsDir, baseName);
    if (!resolved.startsWith(downloadsDir + path.sep)) {
      return null;
    }
    return resolved;
  }

  function isAllowedSourceFile(rawPath) {
    if (typeof rawPath !== 'string' || !rawPath.trim() || rawPath.includes('\0')) return null;
    const resolved = path.resolve(rawPath.trim());
    const ext = path.extname(resolved).toLowerCase();
    if (!ALLOWED_VIDEO_EXTS.has(ext)) return null;

    let stat;
    try {
      stat = fs.lstatSync(resolved);
    } catch {
      return null;
    }
    if (!stat.isFile() || stat.isSymbolicLink()) return null;

    // Allow explicit native file-picker selections
    if (userPickedPaths.has(resolved)) return resolved;

    // Otherwise confine strictly to standard user media folders
    const home = os.homedir();
    const safeRoots = ['Downloads', 'Videos', 'Documents', 'Desktop'].map((d) =>
      path.resolve(path.join(home, d))
    );
    const inSafeRoot = safeRoots.some((root) => resolved.startsWith(root + path.sep));
    return inSafeRoot ? resolved : null;
  }

  function emitProgress(payload) {
    const win = getMainWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send('miki:video-progress', payload);
    }
  }

  function getStatus() {
    const ff = detectFfmpeg();
    return {
      platform: 'electron',
      ffmpegAvailable: ff.available,
      ffmpegPath: ff.path,
      ffmpegSource: ff.source,
      remotionAvailable: detectRemotionNative(),
      downloadsDir: getDownloadsDir(),
    };
  }

  async function pickSourceVideo() {
    const win = getMainWindow();
    const res = await dialog.showOpenDialog(win || undefined, {
      title: 'Select video to edit with MIKI',
      properties: ['openFile'],
      filters: [{ name: 'Video Files', extensions: ['mp4', 'mov', 'mkv', 'webm', 'avi', 'm4v'] }],
    });
    if (res.canceled || !res.filePaths.length) {
      return { ok: false, canceled: true, output: 'No video selected.' };
    }
    const chosen = path.resolve(res.filePaths[0]);
    const ext = path.extname(chosen).toLowerCase();
    if (!ALLOWED_VIDEO_EXTS.has(ext)) {
      return { ok: false, output: 'Unsupported video file extension.' };
    }
    userPickedPaths.add(chosen);
    return {
      ok: true,
      output: path.basename(chosen),
      data: {
        sourcePath: chosen,
        sourceName: path.basename(chosen),
      },
    };
  }

  function cancelActiveJob() {
    if (!activeProc) {
      return { ok: false, output: 'No active video render job.' };
    }
    const cancelledId = activeJobId;
    try {
      activeProc.kill('SIGTERM');
    } catch {
      try {
        activeProc.kill();
      } catch {
        // Ignore already exited
      }
    }
    activeProc = null;
    activeJobId = null;
    emitProgress({
      id: cancelledId,
      engine: 'ffmpeg',
      status: 'cancelled',
      progress: 0,
      stage: 'Render cancelled by operator.',
    });
    return { ok: true, output: 'Render cancelled.' };
  }

  async function renderFfmpeg(spec) {
    if (activeProc || activeJobId) {
      return { ok: false, output: 'Another render is already running. Cancel it first.' };
    }
    const ff = detectFfmpeg();
    if (!ff.available || !ff.path) {
      return {
        ok: false,
        output:
          'FFmpeg not found on this PC. Install ffmpeg-static during desktop packaging or add ffmpeg to Windows PATH.',
      };
    }

    const inputPath = isAllowedSourceFile(spec && spec.sourcePath);
    if (!inputPath) {
      return {
        ok: false,
        output: 'Source video is missing or outside allowed user folders. Please pick a video file first.',
      };
    }

    const resolution = Object.prototype.hasOwnProperty.call(RESOLUTION_TABLE, spec.resolution)
      ? spec.resolution
      : '1080p';
    const aspect =
      spec.aspect === 'portrait' || spec.aspect === 'square' ? spec.aspect : 'landscape';
    const dims = resolveDimensions(resolution, aspect);
    const filename = buildSafeFilename(
      spec.outputFilename || spec.title || path.parse(inputPath).name,
      resolution,
      aspect,
      'mp4'
    );
    const outputPath = resolveOutputInDownloads(filename);
    if (!outputPath) {
      return { ok: false, output: 'Blocked: invalid output path outside Downloads.' };
    }

    const fps = Math.round(clampNum(spec.fps, 15, 60, 30));
    const trimStart = clampNum(spec.trimStartSec, 0, 86400, 0);
    const trimEnd =
      spec.trimEndSec !== null && spec.trimEndSec !== undefined && spec.trimEndSec !== ''
        ? clampNum(spec.trimEndSec, trimStart + 0.5, 86400, trimStart + 5)
        : null;
    const speed = clampNum(spec.speed, 0.25, 4, 1);
    const volume = clampNum(spec.volume, 0, 2, 1);
    const fadeIn = clampNum(spec.fadeInSec, 0, 5, 0);
    const fadeOut = clampNum(spec.fadeOutSec, 0, 5, 0);
    const muteAudio = Boolean(spec.muteAudio);

    const args = ['-y', '-hide_banner', '-loglevel', 'info'];
    if (trimStart > 0) args.push('-ss', trimStart.toFixed(2));
    if (trimEnd !== null) args.push('-to', trimEnd.toFixed(2));
    args.push('-i', inputPath);

    const vf = [
      `scale=${dims.width}:${dims.height}:force_original_aspect_ratio=decrease`,
      `pad=${dims.width}:${dims.height}:(ow-iw)/2:(oh-ih)/2:color=#040914`,
      'setsar=1',
      `fps=${fps}`,
    ];
    if (Math.abs(speed - 1) > 0.01) {
      vf.push(`setpts=${(1 / speed).toFixed(4)}*PTS`);
    }
    if (fadeIn > 0.05) {
      vf.push(`fade=t=in:st=0:d=${fadeIn.toFixed(2)}`);
    }
    if (fadeOut > 0.05 && trimEnd !== null) {
      const outDuration = Math.max(0.5, (trimEnd - trimStart) / speed);
      const fadeStart = Math.max(0, outDuration - fadeOut);
      vf.push(`fade=t=out:st=${fadeStart.toFixed(2)}:d=${fadeOut.toFixed(2)}`);
    }
    if (spec.burnOverlayText && spec.title) {
      const safeTitle = sanitizeOverlayText(spec.title, 64);
      if (safeTitle.length > 0) {
        const fontSize = Math.max(24, Math.round(dims.height * 0.045));
        vf.push(
          `drawtext=text='${safeTitle}':fontcolor=white:fontsize=${fontSize}:x=(w-text_w)/2:y=h-text_h-${Math.round(dims.height * 0.08)}:box=1:boxcolor=black@0.45:boxborderw=14`
        );
      }
    }
    args.push('-vf', vf.join(','));

    if (muteAudio) {
      args.push('-an');
    } else {
      const af = [];
      if (Math.abs(speed - 1) > 0.01) {
        let remaining = speed;
        while (remaining > 2.0) {
          af.push('atempo=2.0');
          remaining /= 2.0;
        }
        while (remaining < 0.5) {
          af.push('atempo=0.5');
          remaining /= 0.5;
        }
        af.push(`atempo=${remaining.toFixed(4)}`);
      }
      if (Math.abs(volume - 1) > 0.01) {
        af.push(`volume=${volume.toFixed(2)}`);
      }
      if (af.length > 0) args.push('-af', af.join(','));
      args.push('-c:a', 'aac', '-b:a', '192k');
    }

    args.push(
      '-c:v',
      'libx264',
      '-preset',
      'medium',
      '-crf',
      String(dims.crf),
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      outputPath
    );

    const jobId = `ff-${crypto.randomUUID().slice(0, 8)}`;
    activeJobId = jobId;
    emitProgress({
      id: jobId,
      engine: 'ffmpeg',
      status: 'preparing',
      progress: 2,
      stage: `Starting FFmpeg (${dims.width}×${dims.height})...`,
      resolution,
      aspect,
      filename,
    });

    return new Promise((resolve) => {
      let totalDurationSec =
        trimEnd !== null ? Math.max(0.5, (trimEnd - trimStart) / speed) : null;
      let lastPct = 0;
      let stderrTail = '';

      const proc = spawn(ff.path, args, {
        shell: false,
        windowsHide: true,
        stdio: ['ignore', 'ignore', 'pipe'],
      });
      activeProc = proc;

      proc.stderr.on('data', (chunk) => {
        const text = chunk.toString('utf8');
        stderrTail = (stderrTail + text).slice(-2000);
        if (totalDurationSec === null) {
          const parsedDur = parseTimeSeconds(text, /Duration:\s*(\d{2}):(\d{2}):(\d{2}(?:\.\d+)?)/);
          if (parsedDur && parsedDur > 0) {
            totalDurationSec = Math.max(0.5, (parsedDur - trimStart) / speed);
          }
        }
        const curTime = parseTimeSeconds(text, /time=(\d{2}):(\d{2}):(\d{2}(?:\.\d+)?)/);
        if (curTime !== null && totalDurationSec) {
          const pct = Math.min(99, Math.max(lastPct, Math.round((curTime / totalDurationSec) * 100)));
          if (pct > lastPct) {
            lastPct = pct;
            emitProgress({
              id: jobId,
              engine: 'ffmpeg',
              status: 'rendering',
              progress: pct,
              stage: `Encoding MP4 · ${pct}% (${dims.width}×${dims.height})`,
              resolution,
              aspect,
              filename,
            });
          }
        }
      });

      proc.on('error', (err) => {
        activeProc = null;
        activeJobId = null;
        const msg = err instanceof Error ? err.message : 'Failed to launch FFmpeg.';
        emitProgress({
          id: jobId,
          engine: 'ffmpeg',
          status: 'error',
          progress: lastPct,
          stage: msg,
          error: msg,
          resolution,
          aspect,
        });
        resolve({ ok: false, output: msg });
      });

      proc.on('close', (code, signal) => {
        const wasCancelled = signal === 'SIGTERM' || activeJobId !== jobId;
        activeProc = null;
        activeJobId = null;

        if (wasCancelled) {
          resolve({ ok: false, output: 'Render cancelled.' });
          return;
        }
        if (code === 0 && fs.existsSync(outputPath)) {
          emitProgress({
            id: jobId,
            engine: 'ffmpeg',
            status: 'completed',
            progress: 100,
            stage: `Saved ${filename} to Downloads`,
            resolution,
            aspect,
            filename,
            outputPath,
          });
          resolve({
            ok: true,
            output: `Saved ${filename} to Downloads.`,
            data: { outputPath, filename, jobId },
          });
        } else {
          const detail = stderrTail.trim().split(/\r?\n/).slice(-3).join(' ').slice(0, 280);
          const msg = detail || `FFmpeg exited with code ${code}.`;
          emitProgress({
            id: jobId,
            engine: 'ffmpeg',
            status: 'error',
            progress: lastPct,
            stage: msg,
            error: msg,
            resolution,
            aspect,
          });
          resolve({ ok: false, output: msg });
        }
      });
    });
  }

  async function renderRemotionNative(spec) {
    if (activeProc || activeJobId) {
      return { ok: false, output: 'Another render is already running. Cancel it first.' };
    }
    if (!detectRemotionNative()) {
      return {
        ok: false,
        output:
          'Optional native Remotion renderer (@remotion/renderer + @remotion/bundler) is not installed in this build. Use WebM export or install them before packaging Windows .exe.',
      };
    }

    const resolution = Object.prototype.hasOwnProperty.call(RESOLUTION_TABLE, spec.resolution)
      ? spec.resolution
      : '1080p';
    const aspect =
      spec.aspect === 'portrait' || spec.aspect === 'square' ? spec.aspect : 'landscape';
    const dims = resolveDimensions(resolution, aspect);
    const fps = Math.round(clampNum(spec.fps, 15, 60, 30));
    const durationSec = clampNum(spec.durationSec, 2, 900, 8);
    const filename = buildSafeFilename(spec.outputFilename || spec.title, resolution, aspect, 'mp4');
    const outputPath = resolveOutputInDownloads(filename);
    if (!outputPath) {
      return { ok: false, output: 'Blocked: invalid output path outside Downloads.' };
    }

    const jobId = `rm-${crypto.randomUUID().slice(0, 8)}`;
    activeJobId = jobId;
    try {
      const { bundle } = require('@remotion/bundler');
      const { selectComposition, renderMedia } = require('@remotion/renderer');
      const rawEntry = path.join(__dirname, '..', 'src', 'remotion', 'entry.tsx');
      const unpackedEntry = rawEntry.includes('app.asar')
        ? rawEntry.replace('app.asar', 'app.asar.unpacked')
        : rawEntry;
      const entryPoint = fs.existsSync(unpackedEntry) ? unpackedEntry : rawEntry;
      if (!fs.existsSync(entryPoint)) {
        activeJobId = null;
        return {
          ok: false,
          output: 'Remotion entry bundle source is not packaged inside this binary.',
        };
      }

      emitProgress({
        id: jobId,
        engine: 'remotion',
        status: 'preparing',
        progress: 5,
        stage: 'Bundling Remotion composition...',
        resolution,
        aspect,
        filename,
      });

      const serveUrl = await bundle({ entryPoint });
      const inputProps = {
        title: String(spec.title || 'Video').slice(0, 100),
        subtitle: String(spec.subtitle || '').slice(0, 180),
        badgeText: String(spec.badgeText || 'VIDEO').slice(0, 40),
        theme: String(spec.theme || 'cyber'),
        scenes: Array.isArray(spec.scenes) ? spec.scenes.slice(0, 16) : undefined,
        voiceoverUrl: typeof spec.voiceoverUrl === 'string' ? spec.voiceoverUrl : null,
        musicUrl: typeof spec.musicUrl === 'string' ? spec.musicUrl : null,
        musicVolume: clampNum(spec.musicVolume, 0, 1, 0.15),
        enableCaptions: spec.enableCaptions !== false,
        muteAudio: Boolean(spec.muteAudio),
      };
      const composition = await selectComposition({
        serveUrl,
        id: 'MikiStudioComposition',
        inputProps,
      });

      await renderMedia({
        composition: {
          ...composition,
          width: dims.width,
          height: dims.height,
          fps,
          durationInFrames: Math.round(durationSec * fps),
        },
        serveUrl,
        codec: 'h264',
        outputLocation: outputPath,
        inputProps,
        onProgress: ({ progress }) => {
          const pct = Math.min(99, Math.max(5, Math.round(progress * 100)));
          emitProgress({
            id: jobId,
            engine: 'remotion',
            status: 'rendering',
            progress: pct,
            stage: `Remotion MP4 · ${pct}% (${dims.width}×${dims.height})`,
            resolution,
            aspect,
            filename,
          });
        },
      });

      activeJobId = null;
      emitProgress({
        id: jobId,
        engine: 'remotion',
        status: 'completed',
        progress: 100,
        stage: `Saved ${filename} to Downloads`,
        resolution,
        aspect,
        filename,
        outputPath,
      });
      return {
        ok: true,
        output: `Saved ${filename} to Downloads.`,
        data: { outputPath, filename, jobId },
      };
    } catch (err) {
      activeJobId = null;
      const msg = err instanceof Error ? err.message : 'Remotion render failed.';
      emitProgress({
        id: jobId,
        engine: 'remotion',
        status: 'error',
        progress: 0,
        stage: msg,
        error: msg,
        resolution,
        aspect,
      });
      return { ok: false, output: msg };
    }
  }

  function revealOutput(outputPath) {
    const downloadsDir = getDownloadsDir();
    const resolved = path.resolve(String(outputPath || ''));
    if (!resolved.startsWith(downloadsDir + path.sep) || !fs.existsSync(resolved)) {
      return { ok: false, output: 'File not found inside Downloads folder.' };
    }
    shell.showItemInFolder(resolved);
    return { ok: true, output: 'Opened in Explorer.' };
  }

  async function convertWebmBufferToMp4(payload) {
    if (activeProc || activeJobId) {
      return { ok: false, output: 'Another render is already running. Cancel it first.' };
    }
    const ff = detectFfmpeg();
    if (!ff.available || !ff.path) {
      return { ok: false, output: 'Bundled FFmpeg binary not available for MP4 conversion.' };
    }
    const webmBase64 = typeof payload?.webmBase64 === 'string' ? payload.webmBase64 : '';
    if (!webmBase64) {
      return { ok: false, output: 'Empty video buffer received.' };
    }
    const resolution = Object.prototype.hasOwnProperty.call(RESOLUTION_TABLE, payload.resolution)
      ? payload.resolution
      : '1080p';
    const aspect =
      payload.aspect === 'portrait' || payload.aspect === 'square' ? payload.aspect : 'landscape';
    const dims = resolveDimensions(resolution, aspect);
    const fps = Math.round(clampNum(payload.fps, 15, 60, 30));
    const expectedSec = clampNum(payload.durationSec, 1, 900, 8);
    const musicVolume = clampNum(payload.musicVolume, 0, 1, 0.15);
    const muteAudio = Boolean(payload.muteAudio);
    const filename = buildSafeFilename(payload.outputFilename || payload.title || 'topic-video', resolution, aspect, 'mp4');
    const outputPath = resolveOutputInDownloads(filename);
    if (!outputPath) {
      return { ok: false, output: 'Blocked: invalid output path outside Downloads.' };
    }

    const jobId = `mp4-${crypto.randomUUID().slice(0, 8)}`;
    const tmpWebm = path.join(os.tmpdir(), `miki-src-${jobId}.webm`);
    let tmpVoice = null;
    let tmpMusic = null;
    const tempFiles = [tmpWebm];

    const cleanupTmp = () => {
      for (const file of tempFiles) {
        try {
          if (file && fs.existsSync(file)) fs.unlinkSync(file);
        } catch {
          // Ignore temp cleanup failure
        }
      }
    };

    try {
      const buf = Buffer.from(webmBase64, 'base64');
      if (buf.length < 100) {
        return { ok: false, output: 'Recorded WebM buffer is too small.' };
      }
      fs.writeFileSync(tmpWebm, buf);

      if (!muteAudio && typeof payload.voiceBase64 === 'string' && payload.voiceBase64.length > 200) {
        const ext = String(payload.voiceMimeType || '').includes('mpeg') ? 'mp3' : 'wav';
        tmpVoice = path.join(os.tmpdir(), `miki-voice-${jobId}.${ext}`);
        const cleanVoice = payload.voiceBase64.includes(',') ? payload.voiceBase64.split(',', 2)[1] : payload.voiceBase64;
        fs.writeFileSync(tmpVoice, Buffer.from(cleanVoice, 'base64'));
        tempFiles.push(tmpVoice);
      }

      if (!muteAudio && typeof payload.musicBase64 === 'string' && payload.musicBase64.length > 200) {
        const ext = String(payload.musicMimeType || '').includes('mpeg') ? 'mp3' : 'wav';
        tmpMusic = path.join(os.tmpdir(), `miki-music-${jobId}.${ext}`);
        const cleanMusic = payload.musicBase64.includes(',') ? payload.musicBase64.split(',', 2)[1] : payload.musicBase64;
        fs.writeFileSync(tmpMusic, Buffer.from(cleanMusic, 'base64'));
        tempFiles.push(tmpMusic);
      }
    } catch (err) {
      cleanupTmp();
      return { ok: false, output: err instanceof Error ? err.message : 'Failed to write temp media files.' };
    }

    activeJobId = jobId;
    emitProgress({
      id: jobId,
      engine: 'ffmpeg',
      status: 'rendering',
      progress: 66,
      stage: `Encoding stereo H.264 MP4 (${dims.width}×${dims.height})...`,
      resolution,
      aspect,
      filename,
    });

    const args = ['-y', '-hide_banner', '-loglevel', 'info', '-i', tmpWebm];
    if (tmpVoice) {
      args.push('-i', tmpVoice);
    }
    if (tmpMusic) {
      args.push('-stream_loop', '-1', '-i', tmpMusic);
    }

    const vf = `scale=${dims.width}:${dims.height}:force_original_aspect_ratio=decrease,pad=${dims.width}:${dims.height}:(ow-iw)/2:(oh-ih)/2:color=#040914,setsar=1,fps=${fps}`;

    if (tmpVoice && tmpMusic) {
      args.push(
        '-filter_complex',
        `[0:v]${vf}[v];[1:a]volume=1.0,aformat=channel_layouts=stereo[va];[2:a]volume=${musicVolume.toFixed(2)},aformat=channel_layouts=stereo[ma];[va][ma]amix=inputs=2:duration=first:dropout_transition=2[aout]`,
        '-map',
        '[v]',
        '-map',
        '[aout]',
        '-c:a',
        'aac',
        '-b:a',
        '192k',
        '-ac',
        '2',
        '-shortest'
      );
    } else if (tmpVoice) {
      args.push(
        '-vf',
        vf,
        '-map',
        '0:v:0',
        '-map',
        '1:a:0',
        '-c:a',
        'aac',
        '-b:a',
        '192k',
        '-ac',
        '2'
      );
    } else if (tmpMusic) {
      args.push(
        '-filter_complex',
        `[0:v]${vf}[v];[1:a]volume=${musicVolume.toFixed(2)},aformat=channel_layouts=stereo[aout]`,
        '-map',
        '[v]',
        '-map',
        '[aout]',
        '-c:a',
        'aac',
        '-b:a',
        '192k',
        '-ac',
        '2',
        '-shortest'
      );
    } else if (muteAudio) {
      args.push('-vf', vf, '-an');
    } else {
      // Preserve any audio embedded in the WebM source (no forced -an!)
      args.push('-vf', vf, '-c:a', 'aac', '-b:a', '192k', '-ac', '2');
    }

    args.push(
      '-c:v',
      'libx264',
      '-preset',
      'fast',
      '-crf',
      String(dims.crf),
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      outputPath
    );

    return new Promise((resolve) => {
      let stderrTail = '';
      let durationSec = expectedSec;
      const proc = spawn(ff.path, args, { shell: false, windowsHide: true });
      activeProc = proc;

      proc.stderr.on('data', (chunk) => {
        const text = String(chunk || '');
        stderrTail = (stderrTail + text).slice(-2000);
        const parsedDur = parseTimeSeconds(text, /Duration:\s*(\d{2}):(\d{2}):(\d{2}(?:\.\d+)?)/);
        if (parsedDur && parsedDur > 0.5) durationSec = parsedDur;
        const t = parseTimeSeconds(text, /time=(\d{2}):(\d{2}):(\d{2}(?:\.\d+)?)/);
        if (t !== null && durationSec > 0) {
          const ratio = Math.min(1, Math.max(0, t / durationSec));
          const pct = Math.min(99, Math.round(66 + ratio * 33));
          emitProgress({
            id: jobId,
            engine: 'ffmpeg',
            status: 'rendering',
            progress: pct,
            stage: `Encoding MP4 · ${pct}% (${dims.width}×${dims.height})`,
            resolution,
            aspect,
            filename,
          });
        }
      });

      proc.on('error', (err) => {
        activeProc = null;
        activeJobId = null;
        cleanupTmp();
        const msg = err.message || 'FFmpeg MP4 conversion failed.';
        emitProgress({ id: jobId, engine: 'ffmpeg', status: 'error', progress: 0, stage: msg, error: msg, resolution, aspect });
        resolve({ ok: false, output: msg });
      });

      proc.on('close', (code) => {
        const wasCancelled = activeJobId === null;
        activeProc = null;
        activeJobId = null;
        cleanupTmp();
        if (wasCancelled) {
          resolve({ ok: false, output: 'MP4 conversion cancelled.' });
          return;
        }
        if (code === 0 && fs.existsSync(outputPath)) {
          emitProgress({
            id: jobId,
            engine: 'ffmpeg',
            status: 'completed',
            progress: 100,
            stage: `Saved ${filename} to Downloads`,
            resolution,
            aspect,
            filename,
            outputPath,
          });
          resolve({ ok: true, output: `Saved ${filename} to Downloads.`, data: { outputPath, filename, jobId } });
        } else {
          const msg = `FFmpeg MP4 failed (code ${code}). ${stderrTail.slice(-180).trim()}`;
          emitProgress({ id: jobId, engine: 'ffmpeg', status: 'error', progress: 0, stage: msg, error: msg, resolution, aspect });
          resolve({ ok: false, output: msg });
        }
      });
    });
  }

  return {
    getStatus,
    pickSourceVideo,
    renderFfmpeg,
    renderRemotionNative,
    convertWebmBufferToMp4,
    cancelActiveJob,
    revealOutput,
  };
}

module.exports = { createVideoEngine };
