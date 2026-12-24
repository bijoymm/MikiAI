// Run with Electron after packaging. No installer, external requests, or engine auto-start.
const { app, session } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const assert = require('node:assert/strict');
const archive = path.resolve('release/win-unpacked/resources/app.asar');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'miki-smoke-'));
app.setPath('userData', profile);
app.disableHardwareAcceleration();
Object.defineProperty(app, 'isPackaged', { value: true });
const fail = error => { console.error(error); app.exit(1); };
process.on('uncaughtException', fail);
process.on('unhandledRejection', fail);
setTimeout(() => fail(Error('Desktop startup timed out')), 30000);

app.whenReady().then(() => {
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] },
    (_, done) => done({ cancel: true }));
  const engines = require(path.join(archive, 'electron/localEngines.cjs'));
  engines.createLocalEngineSupervisor = () => ({
    ensureEnginesStarted() {}, getEnginesStatus: async () => null, shutdownAll() {},
  });
  const updater = require(path.join(archive, 'electron/updater.cjs'));
  const createUpdater = updater.createDesktopUpdater;
  updater.createDesktopUpdater = opts => ({ ...createUpdater(opts), startAutoChecks() {} });
  app.once('browser-window-created', (_, win) => {
    win.hide();
    const contents = win.webContents;
    contents.on('preload-error', (_, filename, error) => fail(error));
    contents.on('did-fail-load', (_, code, message) => fail(Error(code + ' ' + message)));
    contents.once('did-finish-load', async () => {
      const result = await contents.executeJavaScript(`(async () => {
        const snap = await window.mikiDesktop.getTelemetry();
        const windows = await window.mikiDesktop.listWindows();
        return {
          ffmpeg: (await window.mikiDesktop.video.getStatus()).ffmpegSource === 'bundled',
          electron: window.mikiDesktop.isElectron,
          dashboard: document.getElementById('root').innerText.includes('Command Center'),
          telemetry: Number.isFinite(snap.cpuPercent) && snap.ramTotalGb > 0 && Boolean(snap.hostname),
          windows: windows.ok && Array.isArray(windows.data?.windows),
          blocked: !(await window.mikiDesktop.openAllowedApp('unsupported-test-app')).ok
        };
      })()`);
      console.log(JSON.stringify(result));
      assert.ok(Object.values(result).every(Boolean));
      app.exit(0);
    });
  });
  require(path.join(archive, 'electron/main.cjs'));
}).catch(fail);
