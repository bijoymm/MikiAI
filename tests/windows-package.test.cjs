const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { tmpdir } = require('node:os');
const config = require('../electron-builder.json');
const checkPackage = require('../scripts/check-windows-package.cjs');

test('Windows packaging rejects Android Gradle output and long NSIS staging paths', t => {
  const appOutDir = fs.mkdtempSync(path.join(tmpdir(), 'miki-package-'));
  t.after(() => fs.rmSync(appOutDir, { recursive: true, force: true }));
  const win = { appOutDir, electronPlatformName: 'win32' };
  const modules = path.join(appOutDir, 'resources', 'app.asar.unpacked', 'node_modules');
  fs.mkdirSync(path.join(modules, '@ffmpeg-installer', 'win32-x64'), { recursive: true });
  assert.doesNotThrow(() => checkPackage(win));
  const android = path.join(modules, '@capacitor', 'android');
  fs.mkdirSync(path.join(android, 'capacitor', 'build'), { recursive: true });
  assert.throws(() => checkPackage(win), /@capacitor\/android/);
  fs.rmSync(android, { recursive: true });
  fs.mkdirSync(path.join(appOutDir, 'a'.repeat(90), 'b'.repeat(91)), { recursive: true });
  assert.throws(() => checkPackage(win), /Unsafe Windows installer path/);
  assert.doesNotThrow(() => checkPackage({ ...win, electronPlatformName: 'darwin' }));
});

test('NSIS builds include the migration and retain user data', () => {
  assert.equal(config.nsis.deleteAppDataOnUninstall, false);
  assert.equal(config.nsis.include, 'scripts/windows-update.nsh');
  assert.equal(config.afterPack, './scripts/check-windows-package.cjs');
  assert.ok(config.files.includes('!node_modules/@capacitor/android{,/**/*}'));
});
