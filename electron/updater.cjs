/**
 * MIKI AI Command Center — Electron Auto-Updater (Hardened)
 * ---------------------------------------------------------
 * Powered by `electron-updater` with GitHub Releases provider.
 * Security controls:
 *  - Only runs inside packaged Electron builds (app.isPackaged === true)
 *  - autoInstallOnAppQuit = false (never silently installs without confirmation)
 *  - Never executes arbitrary downloaded scripts; delegates solely to
 *    electron-updater's verified NSIS installer pipeline
 *  - Persists channel & interval preferences in app.getPath('userData')
 *  - Emits real progress & status events over IPC to the renderer
 */
const fs = require('node:fs');
const path = require('node:path');

let autoUpdaterPkg = null;
try {
  autoUpdaterPkg = require('electron-updater');
} catch {
  autoUpdaterPkg = null;
}

const VALID_CHANNELS = new Set(['stable', 'beta']);
const VALID_INTERVALS = new Set([0, 1, 6, 12, 24]);

function readAppUpdateYml() {
  try {
    if (!process.resourcesPath) return null;
    const ymlPath = path.join(process.resourcesPath, 'app-update.yml');
    if (!fs.existsSync(ymlPath)) return null;
    const text = fs.readFileSync(ymlPath, 'utf8');
    const provider = (text.match(/^provider:\s*(.+)$/m)?.[1] || '').trim().replace(/^['"]|['"]$/g, '');
    const owner = (text.match(/^owner:\s*(.+)$/m)?.[1] || '').trim().replace(/^['"]|['"]$/g, '');
    const repo = (text.match(/^repo:\s*(.+)$/m)?.[1] || '').trim().replace(/^['"]|['"]$/g, '');
    if (provider !== 'github') return null;
    const configured =
      Boolean(owner) &&
      Boolean(repo) &&
      !owner.startsWith('REPLACE_WITH_') &&
      !repo.startsWith('REPLACE_WITH_');
    let verifySig = false;
    try {
      const cfgPath = path.join(__dirname, '..', 'electron-builder.json');
      if (fs.existsSync(cfgPath)) {
        const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
        verifySig = Boolean(raw.win && raw.win.verifyUpdateCodeSignature === true);
      }
    } catch {
      verifySig = false;
    }
    return { provider: 'github', owner, repo, configured, verifyUpdateCodeSignature: verifySig };
  } catch {
    return null;
  }
}

function readBuilderPublishConfig() {
  const fromYml = readAppUpdateYml();
  if (fromYml) return fromYml;
  try {
    const cfgPath = path.join(__dirname, '..', 'electron-builder.json');
    if (!fs.existsSync(cfgPath)) return null;
    const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    const pub = Array.isArray(raw.publish) ? raw.publish[0] : raw.publish;
    if (!pub || pub.provider !== 'github') return null;
    const owner = String(pub.owner || '').trim();
    const repo = String(pub.repo || '').trim();
    const configured =
      Boolean(owner) &&
      Boolean(repo) &&
      !owner.startsWith('REPLACE_WITH_') &&
      !repo.startsWith('REPLACE_WITH_');
    const verifySig = Boolean(raw.win && raw.win.verifyUpdateCodeSignature !== false);
    return {
      provider: 'github',
      owner,
      repo,
      configured,
      verifyUpdateCodeSignature: verifySig,
    };
  } catch {
    return null;
  }
}

function normalizeReleaseNotes(notes) {
  if (typeof notes === 'string') return notes.slice(0, 8000);
  if (Array.isArray(notes)) {
    return notes
      .map((entry) => {
        if (!entry || typeof entry !== 'object') return '';
        const ver = entry.version ? `v${entry.version}` : '';
        const body = typeof entry.note === 'string' ? entry.note : '';
        return `${ver}\n${body}`.trim();
      })
      .filter(Boolean)
      .join('\n\n')
      .slice(0, 8000);
  }
  return '';
}

function createDesktopUpdater({ app, getMainWindow }) {
  const configPath = path.join(app.getPath('userData'), 'update-config.json');
  const publishMeta = readBuilderPublishConfig();

  const defaultConfig = {
    channel: 'stable',
    autoCheckOnStartup: true,
    autoDownload: true,
    checkIntervalHours: 6,
  };

  function loadConfig() {
    try {
      if (!fs.existsSync(configPath)) return { ...defaultConfig };
      const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      return {
        channel: VALID_CHANNELS.has(parsed.channel) ? parsed.channel : 'stable',
        autoCheckOnStartup:
          typeof parsed.autoCheckOnStartup === 'boolean' ? parsed.autoCheckOnStartup : true,
        autoDownload:
          typeof parsed.autoDownload === 'boolean' ? parsed.autoDownload : true,
        checkIntervalHours: VALID_INTERVALS.has(parsed.checkIntervalHours)
          ? parsed.checkIntervalHours
          : 6,
      };
    } catch {
      return { ...defaultConfig };
    }
  }

  function saveConfig(next) {
    try {
      fs.mkdirSync(path.dirname(configPath), { recursive: true });
      fs.writeFileSync(configPath, JSON.stringify(next, null, 2), 'utf8');
    } catch {
      // Ignore disk write errors on read-only paths
    }
  }

  let config = loadConfig();
  let intervalTimer = null;
  let activeCancellationToken = null;

  const isPackaged = Boolean(app.isPackaged);
  const autoUpdater = autoUpdaterPkg && autoUpdaterPkg.autoUpdater ? autoUpdaterPkg.autoUpdater : null;
  const CancellationToken =
    autoUpdaterPkg && autoUpdaterPkg.CancellationToken ? autoUpdaterPkg.CancellationToken : null;

  const state = {
    status: !autoUpdater ? 'unsupported' : !isPackaged ? 'idle' : 'idle',
    currentVersion: app.getVersion(),
    availableVersion: null,
    releaseNotes: '',
    channel: config.channel,
    autoCheckOnStartup: config.autoCheckOnStartup,
    autoDownload: config.autoDownload,
    checkIntervalHours: config.checkIntervalHours,
    progress: null,
    lastCheckedAt: null,
    error: null,
    isPackaged,
    updaterReady: Boolean(autoUpdater && isPackaged && publishMeta && publishMeta.configured),
    provider: publishMeta ? `github:${publishMeta.owner}/${publishMeta.repo}` : 'unconfigured',
    verifyUpdateCodeSignature: Boolean(publishMeta ? publishMeta.verifyUpdateCodeSignature : false),
  };

  function emit(eventName, extra = {}) {
    const payload = { event: eventName, state: getState(), ...extra };
    const win = getMainWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send('miki:update-event', payload);
    }
  }

  function getState() {
    return {
      ...state,
      progress: state.progress ? { ...state.progress } : null,
    };
  }

  function applyChannelToUpdater() {
    if (!autoUpdater) return;
    autoUpdater.channel = config.channel === 'beta' ? 'beta' : 'latest';
    autoUpdater.allowPrerelease = config.channel === 'beta';
    autoUpdater.allowDowngrade = false;
    autoUpdater.autoDownload = Boolean(config.autoDownload);
    autoUpdater.autoInstallOnAppQuit = false; // Never kill an active render or install without user confirmation
  }

  function clearPeriodicTimer() {
    if (intervalTimer) {
      clearInterval(intervalTimer);
      intervalTimer = null;
    }
  }

  function schedulePeriodicChecks() {
    clearPeriodicTimer();
    if (!state.updaterReady || config.checkIntervalHours <= 0) return;
    const ms = config.checkIntervalHours * 60 * 60 * 1000;
    intervalTimer = setInterval(() => {
      void checkForUpdates();
    }, ms);
    if (typeof intervalTimer.unref === 'function') intervalTimer.unref();
  }

  if (autoUpdater && isPackaged) {
    applyChannelToUpdater();

    autoUpdater.on('checking-for-update', () => {
      state.status = 'checking';
      state.error = null;
      emit('checking');
    });

    autoUpdater.on('update-available', (info) => {
      state.status = 'available';
      state.availableVersion = info && info.version ? String(info.version) : null;
      state.releaseNotes = normalizeReleaseNotes(info && info.releaseNotes);
      state.lastCheckedAt = new Date().toISOString();
      state.progress = null;
      state.error = null;
      emit('available');
    });

    autoUpdater.on('update-not-available', () => {
      state.status = 'up-to-date';
      state.availableVersion = null;
      state.releaseNotes = '';
      state.lastCheckedAt = new Date().toISOString();
      state.progress = null;
      state.error = null;
      emit('not-available');
    });

    autoUpdater.on('download-progress', (p) => {
      state.status = 'downloading';
      state.progress = {
        percent: Math.min(100, Math.max(0, Math.round(Number(p && p.percent) || 0))),
        transferredBytes: Math.max(0, Math.round(Number(p && p.transferred) || 0)),
        totalBytes: Math.max(0, Math.round(Number(p && p.total) || 0)),
        bytesPerSecond: Math.max(0, Math.round(Number(p && p.bytesPerSecond) || 0)),
      };
      emit('download-progress');
    });

    autoUpdater.on('update-downloaded', (info) => {
      activeCancellationToken = null;
      state.status = 'ready-to-install';
      state.availableVersion = info && info.version ? String(info.version) : state.availableVersion;
      state.releaseNotes = normalizeReleaseNotes(info && info.releaseNotes) || state.releaseNotes;
      state.progress = {
        percent: 100,
        transferredBytes: state.progress ? state.progress.totalBytes : 0,
        totalBytes: state.progress ? state.progress.totalBytes : 0,
        bytesPerSecond: 0,
      };
      state.error = null;
      emit('downloaded');
    });

    autoUpdater.on('update-cancelled', () => {
      activeCancellationToken = null;
      state.status = 'cancelled';
      state.progress = null;
      emit('cancelled');
    });

    autoUpdater.on('error', (err) => {
      activeCancellationToken = null;
      state.status = 'error';
      state.error = err instanceof Error ? err.message : String(err || 'Update check failed.');
      emit('error');
    });
  }

  async function checkForUpdates() {
    if (!autoUpdater) {
      return { ok: false, error: 'electron-updater package is not available.', state: getState() };
    }
    if (!isPackaged) {
      state.status = 'idle';
      state.error = 'Auto-update checks only run in a packaged Windows (.exe) build.';
      return { ok: false, error: state.error, state: getState() };
    }
    if (!publishMeta || !publishMeta.configured) {
      state.status = 'error';
      state.error =
        'GitHub Releases owner/repo is not configured yet in electron-builder.json.';
      return { ok: false, error: state.error, state: getState() };
    }

    try {
      applyChannelToUpdater();
      state.status = 'checking';
      state.error = null;
      emit('checking');
      await autoUpdater.checkForUpdates();
      return { ok: true, state: getState() };
    } catch (err) {
      state.status = 'error';
      state.error = err instanceof Error ? err.message : 'Unable to check GitHub Releases.';
      emit('error');
      return { ok: false, error: state.error, state: getState() };
    }
  }

  async function downloadUpdate() {
    if (!autoUpdater || !isPackaged || !state.updaterReady) {
      return { ok: false, error: 'Desktop updater is not ready in this runtime.', state: getState() };
    }
    if (state.status !== 'available' && state.status !== 'cancelled' && state.status !== 'error') {
      return { ok: false, error: 'No pending update is ready to download.', state: getState() };
    }
    try {
      activeCancellationToken = CancellationToken ? new CancellationToken() : undefined;
      state.status = 'downloading';
      state.error = null;
      state.progress = { percent: 0, transferredBytes: 0, totalBytes: 0, bytesPerSecond: 0 };
      emit('download-progress');
      await autoUpdater.downloadUpdate(activeCancellationToken);
      return { ok: true, state: getState() };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err || 'Download failed.');
      if (/cancel/i.test(msg)) {
        state.status = 'cancelled';
        state.progress = null;
        emit('cancelled');
        return { ok: false, error: 'Download cancelled.', state: getState() };
      }
      state.status = 'error';
      state.error = msg;
      emit('error');
      return { ok: false, error: msg, state: getState() };
    }
  }

  function cancelDownload() {
    if (activeCancellationToken && typeof activeCancellationToken.cancel === 'function') {
      activeCancellationToken.cancel();
      activeCancellationToken = null;
      state.status = 'cancelled';
      state.progress = null;
      emit('cancelled');
      return { ok: true, state: getState() };
    }
    return { ok: false, error: 'No active download to cancel.', state: getState() };
  }

  function installAndRestart() {
    if (!autoUpdater || !isPackaged) {
      return { ok: false, error: 'Install requires a packaged Windows (.exe) build.' };
    }
    if (state.status !== 'ready-to-install') {
      return { ok: false, error: 'Update has not finished downloading and verifying yet.' };
    }
    state.status = 'installing';
    emit('installing');
    // isSilent=false so user sees installer progress; forceRunAfter=true restarts MIKI
    setImmediate(() => {
      autoUpdater.quitAndInstall(false, true);
    });
    return { ok: true, state: getState() };
  }

  function setConfig(patch) {
    if (!patch || typeof patch !== 'object') {
      return { ok: false, error: 'Invalid update config.', state: getState() };
    }
    const next = { ...config };
    if (patch.channel !== undefined) {
      if (!VALID_CHANNELS.has(patch.channel)) {
        return { ok: false, error: 'Unsupported release channel.', state: getState() };
      }
      next.channel = patch.channel;
    }
    if (patch.autoCheckOnStartup !== undefined) {
      next.autoCheckOnStartup = Boolean(patch.autoCheckOnStartup);
    }
    if (patch.autoDownload !== undefined) {
      next.autoDownload = Boolean(patch.autoDownload);
    }
    if (patch.checkIntervalHours !== undefined) {
      const hours = Number(patch.checkIntervalHours);
      if (!VALID_INTERVALS.has(hours)) {
        return { ok: false, error: 'Invalid check interval.', state: getState() };
      }
      next.checkIntervalHours = hours;
    }
    config = next;
    state.channel = next.channel;
    state.autoCheckOnStartup = next.autoCheckOnStartup;
    state.autoDownload = next.autoDownload;
    state.checkIntervalHours = next.checkIntervalHours;
    saveConfig(next);
    applyChannelToUpdater();
    schedulePeriodicChecks();
    return { ok: true, state: getState() };
  }

  function startAutoChecks() {
    if (!state.updaterReady) return;
    if (config.autoCheckOnStartup) {
      setTimeout(() => {
        void checkForUpdates();
      }, 4500);
    }
    schedulePeriodicChecks();
  }

  return {
    getState,
    checkForUpdates,
    downloadUpdate,
    cancelDownload,
    installAndRestart,
    setConfig,
    startAutoChecks,
  };
}

module.exports = { createDesktopUpdater };
