/**
 * MIKI AI Command Center — Electron Main Process (Hardened)
 * ---------------------------------------------------------
 * Runs locally on Windows when packaged via electron-builder (.exe).
 * Security controls:
 *   - contextIsolation: true, nodeIntegration: false, sandbox: true
 *   - IPC calls verified against allowlisted apps, commands & user folders
 *   - No shell string concatenation (execFile with explicit arg arrays)
 *   - Filesystem paths confined via path.resolve + trailing path.sep boundary check
 */
const { app, BrowserWindow, desktopCapturer, dialog, ipcMain, shell } = require('electron');
const { execFile } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createDesktopUpdater } = require('./updater.cjs');
const { createVideoEngine } = require('./videoEngine.cjs');

const IS_DEV = !app.isPackaged;
const DEV_URL = process.env.MIKI_DEV_URL || 'http://localhost:3000';
let mainWindowRef = null;
let desktopUpdater = null;
let desktopVideoEngine = null;

function isTrustedSender(event) {
  if (!event || !event.senderFrame) return false;
  if (mainWindowRef && event.sender !== mainWindowRef.webContents) return false;
  const senderUrl = event.senderFrame.url || '';
  if (IS_DEV) {
    try {
      return new URL(senderUrl).origin === new URL(DEV_URL).origin;
    } catch {
      return false;
    }
  }
  return senderUrl.startsWith('file://');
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
  /^git\s+(status|log|diff|branch|rev-parse|remote\s+-v)(\s+[\w./:@\-=]+)*$/i,
  /^docker\s+(ps|images|info|version)(\s+[\w./:@\-=]+)*$/i,
  /^docker\s+logs\s+[\w.\-]+(\s+--tail\s+\d{1,4})?$/i,
  /^(node|python|python3|npm|npx)\s+(--version|-v)$/i,
];

function getAllowedFolderRoot(folderKey) {
  const home = os.homedir();
  const map = {
    downloads: path.join(home, 'Downloads'),
    documents: path.join(home, 'Documents'),
    desktop: path.join(home, 'Desktop'),
  };
  return map[folderKey] || null;
}

function resolveConfinedPath(folderKey, filename) {
  const baseDir = getAllowedFolderRoot(folderKey);
  if (!baseDir || typeof filename !== 'string' || !filename.trim()) return null;
  const cleanName = filename.trim();
  if (cleanName.includes('\0') || path.isAbsolute(cleanName)) return null;
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, cleanName);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) return null;
  return resolvedTarget;
}

function execFilePromise(file, args, timeoutMs = 15000) {
  return new Promise((resolve) => {
    execFile(file, args, { timeout: timeoutMs, windowsHide: true, maxBuffer: 1024 * 512 }, (err, stdout, stderr) => {
      if (err) {
        resolve({ ok: false, output: (stderr || err.message || 'Command failed').trim().slice(0, 4000) });
        return;
      }
      resolve({ ok: true, output: (stdout || stderr || 'Done.').trim().slice(0, 8000) });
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

  return {
    cpuPercent,
    ramPercent,
    ramUsedGb,
    ramTotalGb,
    diskPercent,
    diskUsedGb,
    diskTotalGb,
    uptimeSeconds: Math.round(os.uptime()),
    hostname: os.hostname(),
    platform: process.platform,
  };
}

function registerIpcHandlers() {
  const guardedHandle = (channel, handler) => {
    ipcMain.handle(channel, async (event, ...args) => {
      if (!isTrustedSender(event)) {
        return { ok: false, output: 'Blocked: untrusted IPC sender.' };
      }
      return handler(event, ...args);
    });
  };

  guardedHandle('miki:get-telemetry', async () => collectHardwareTelemetry());

  guardedHandle('miki:open-app', async (_event, appKey) => {
    if (process.platform !== 'win32') {
      return { ok: false, output: 'App launcher currently targets Windows (.exe) mode.' };
    }
    const key = String(appKey || '').trim().toLowerCase();
    const spec = ALLOWED_APPS[key];
    if (!spec) {
      return { ok: false, output: `Blocked: "${key}" is not in the allowed app list.` };
    }
    return execFilePromise(spec.cmd, spec.args, 8000);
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
    const action = String(payload.action || '');
    const x = Number.isFinite(Number(payload.x)) ? Math.max(0, Math.min(7680, Math.round(Number(payload.x)))) : 0;
    const y = Number.isFinite(Number(payload.y)) ? Math.max(0, Math.min(4320, Math.round(Number(payload.y)))) : 0;
    let script = '';

    if (action === 'move') {
      script = `Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.Cursor]::Position = New-Object System.Drawing.Point(${x},${y})`;
    } else if (action === 'click') {
      script = [
        'Add-Type -AssemblyName System.Windows.Forms',
        `[System.Windows.Forms.Cursor]::Position = New-Object System.Drawing.Point(${x},${y})`,
        'Add-Type -MemberDefinition "[DllImport(\\"user32.dll\\")] public static extern void mouse_event(int f,int x,int y,int d,int e);" -Name U -Namespace W',
        '[W.U]::mouse_event(0x02,0,0,0,0); [W.U]::mouse_event(0x04,0,0,0,0)',
      ].join('; ');
    } else if (action === 'type') {
      const safeText = String(payload.text || '').slice(0, 200).replace(/[{}[\]()+^%~']/g, '');
      if (!safeText) return { ok: false, output: 'No safe text provided.' };
      script = `Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('${safeText}')`;
    } else if (action === 'hotkey') {
      const safeKeys = String(payload.keys || '').slice(0, 24).replace(/[^a-zA-Z0-9+^%{}]/g, '');
      if (!safeKeys) return { ok: false, output: 'No safe hotkey provided.' };
      script = `Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('${safeKeys}')`;
    } else {
      return { ok: false, output: `Unsupported GUI action: ${action}` };
    }

    return execFilePromise('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], 8000);
  });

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
      const text = String(content || '').slice(0, 250 * 1024);
      fs.writeFileSync(target, text, 'utf8');
      return { ok: true, output: `Saved ${path.basename(target)} in ${folderKey}.` };
    } catch (err) {
      return { ok: false, output: err instanceof Error ? err.message : 'File write error.' };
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
    desktopVideoEngine
      ? desktopVideoEngine.renderRemotionNative(spec)
      : { ok: false, output: 'Video engine unavailable.' }
  );
  guardedHandle('miki:video-cancel', async () =>
    desktopVideoEngine
      ? desktopVideoEngine.cancelActiveJob()
      : { ok: false, output: 'Video engine unavailable.' }
  );
  guardedHandle('miki:video-reveal', async (_event, outputPath) =>
    desktopVideoEngine
      ? desktopVideoEngine.revealOutput(outputPath)
      : { ok: false, output: 'Video engine unavailable.' }
  );
}

function createMainWindow() {
  const icoPath = path.join(__dirname, '..', 'build', 'icon.ico');
  const pngPath = path.join(__dirname, '..', 'build', 'icon.png');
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
  registerIpcHandlers();
  createMainWindow();
  desktopUpdater.startAutoChecks();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
