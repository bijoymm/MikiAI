const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const vm = require('node:vm');

// Exercise real IPC handlers without launching apps, typing, or changing the host's power state.
function harness(t, platform = 'win32') {
  const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'miki-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const handlers = new Map();
  const calls = [];
  const mainFrame = { url: pathToFileURL(path.resolve('dist/index.html')).href };
  const sender = { mainFrame };
  const event = { sender, senderFrame: mainFrame };
  const state = { root, calls, event, approve: false, autoApprove: {}, opened: [], revealed: [] };
  const mock = {
    electron: {
      app: {
        isPackaged: true, getPath: name => path.join(root, 'OneDrive', name),
        whenReady: () => ({ then() {} }), on() {},
      },
      ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
      dialog: { showMessageBox: async () => ({ response: state.approve ? 1 : 0 }) },
      shell: {
        openPath: async (target) => { state.opened.push(target); return ''; },
        showItemInFolder: (target) => state.revealed.push(target),
      },
    },
    'node:os': { ...require('node:os'), homedir: () => path.join(root, 'profile') },
    'node:child_process': {
      execFile(file, args, options, cb) {
        calls.push({file, args});
        cb(null, 'Done', '');
      },
    },
    './workspaceTools.cjs': require('../electron/workspaceTools.cjs'),
    './windowsVisualControl.cjs': require('../electron/windowsVisualControl.cjs'),
  };
  const dir = path.resolve('electron');
  const source = fs.readFileSync(path.join(dir, 'main.cjs'), 'utf8');
  vm.runInNewContext(source + '\nmainWindowRef = { webContents: sender }; agentSettings = { get: () => ({ workspace: "", autoApprove: state.autoApprove }) }; registerIpcHandlers();', {
    __dirname: dir, sender, state, process: { platform, env: {} }, Buffer, URL,
    require: name => mock[name] || (name.startsWith('node:') ? require(name) : {}),
  });
  state.invoke = (channel, ...args) => handlers.get('miki:' + channel)(event, ...args);
  return state;
}

test('PC power and GUI actions fail closed, even with mixed case input', async t => {
  const h = harness(t);
  for (const key of [' SHUTDOWN ', 'restart', 'sleep', 'lock_screen']) {
    assert.equal((await h.invoke('pc-control', key)).ok, false);
  }
  assert.equal((await h.invoke('gui-action', { action: 'click' })).ok, false);
  assert.equal(h.calls.length, 0);
  h.approve = true;
  assert.equal((await h.invoke('gui-action', { action: 'click' })).ok, true);
  assert.match(h.calls[0].args.at(-1), /-MemberDefinition '\[DllImport\("user32.dll"\)\]/);
  assert.equal((await h.invoke('run-allowed-command', 'git branch -D work')).ok, false);
  assert.equal((await h.invoke('run-allowed-command', 'node --version')).ok, true);
  assert.equal(h.calls.length, 2);
});

test('only the packaged main frame can dispatch PC requests', async t => {
  const h = harness(t);
  h.event.senderFrame = { ...h.event.senderFrame };
  assert.equal((await h.invoke('pc-control', 'volume_up')).ok, false);
  h.event.senderFrame = h.event.sender.mainFrame;
  h.event.senderFrame.url = 'file:///other.html';
  assert.equal((await h.invoke('pc-control', 'volume_up')).ok, false);
  assert.equal(h.calls.length, 0);
});

test('redirected Windows folders work and overwrites require native consent', async t => {
  const h = harness(t);
  h.approve = true;
  for (const name of ['../test', 'a/../test', 'file:stream', 'nul.txt', 'dir./x']) {
    assert.equal((await h.invoke('write-file', 'desktop', name, 'no')).ok, false);
  }
  assert.equal((await h.invoke('write-file', 'desktop', 'a.txt', 'first')).ok, true);
  h.approve = false;
  assert.equal((await h.invoke('write-file', 'desktop', 'a.txt', 'rejected')).ok, false);
  assert.equal(fs.readFileSync(path.join(h.root, 'OneDrive/desktop/a.txt'), 'utf8'), 'first');
  h.approve = true;
  assert.equal((await h.invoke('write-file', 'desktop', 'a.txt', 'second')).ok, true);
  assert.equal((await h.invoke('copy-item', 'desktop', 'a.txt', 'downloads')).ok, true);
  assert.equal((await h.invoke('move-item', 'desktop', 'a.txt', 'downloads')).ok, false);
  assert.equal(fs.readFileSync(path.join(h.root, 'OneDrive/desktop/a.txt'), 'utf8'), 'second');
  assert.equal((await h.invoke('move-item', 'desktop', 'a.txt', 'documents')).ok, true);
  assert.equal((await h.invoke('read-file', 'documents', 'a.txt')).output, 'second');
});

test('folder opening prefers the local profile and a permitted rename reveals the item', async t => {
  const h = harness(t, process.platform);
  const local = path.join(h.root, 'profile', 'Desktop', 'Projects');
  const redirected = path.join(h.root, 'OneDrive', 'desktop');
  fs.mkdirSync(local, { recursive: true });
  fs.mkdirSync(redirected, { recursive: true });
  fs.writeFileSync(path.join(local, 'Draft.txt'), 'draft');
  fs.writeFileSync(path.join(local, 'Existing.txt'), 'keep');
  h.autoApprove.commands = true;
  const open = await h.invoke('open-folder', 'dEsKtOp\\pRoJeCtS');
  assert.equal(open.ok, true);
  assert.equal(await fs.promises.realpath(h.opened[0]), await fs.promises.realpath(local));
  if (process.platform === 'win32') {
    assert.equal((await h.invoke('open-folder', local)).ok, true);
  }
  assert.equal((await h.invoke('open-folder', 'Desktop\\Missing')).ok, false);
  assert.equal(h.opened.length, process.platform === 'win32' ? 2 : 1);
  assert.equal((await h.invoke('rename-item', 'Desktop\\Projects', 'Draft.txt', 'draft.txt')).ok, false);
  h.autoApprove.edit = true;
  assert.equal((await h.invoke('rename-item', 'Desktop\\Projects', 'Draft.txt', 'existing.txt')).ok, false);
  assert.equal((await h.invoke('rename-item', 'Desktop\\Projects', 'DRAFT.TXT', 'draft.txt')).ok, true);
  assert.equal(path.basename(h.revealed[0]), 'draft.txt');
  assert.equal(fs.readFileSync(h.revealed[0], 'utf8'), 'draft');
  assert.equal(fs.readFileSync(path.join(local, 'Existing.txt'), 'utf8'), 'keep');
  assert.deepEqual(fs.readdirSync(redirected), []);
});

test('sample storage and cloned narration require separate native approval', async t => {
  const h = harness(t);
  for (const action of ['voice-save-sample', 'local-voice-tts']) {
    assert.equal((await h.invoke(action, {})).output, 'Desktop action cancelled.');
  }
});

test('video folder is selected in the main process and persists across launches', async t => {
  const {createVideoEngine} = require('../electron/videoEngine.cjs');
  const h = harness(t);
  const config = {
    app: {getPath: () => h.root}, getMainWindow: () => null,
    dialog: {showOpenDialog: async () => ({filePaths:[h.root]})},
  };
  const engine = createVideoEngine(config);
  const status = await engine.pickOutputFolder();
  assert.equal(status.downloadsDir,h.root);
  const restarted = createVideoEngine({...config,app:{getPath:key=>key==='userData'?h.root:path.join(h.root,'other')}});
  assert.equal(restarted.getStatus().downloadsDir,h.root);
  const result = await restarted.saveWebm({bytes:new Uint8Array([0x1a,0x45,0xdf,0xa3]),title:'../escape',resolution:'720p',aspect:'portrait'});
  assert.equal(path.dirname(result.data.outputPath),h.root);
  assert.equal(fs.statSync(result.data.outputPath).size,4);
});

test('ComfyUI sends 5B action or audio-conditioned 14B Wan to a fixed H.264 output',()=>{
  const {makeWorkflow}=require('../electron/comfyVideo.cjs');
  const cfg={image:'i.png',portrait:true,prompt:'Wave',seconds:5};
  const action=makeWorkflow(cfg);
  const dialogue=makeWorkflow({...cfg,audio:'a.wav'});
  assert.equal(action[11].class_type,'Wan22ImageToVideoLatent');
  assert.equal(action[11].inputs.length,121);
  assert.equal(action[14].inputs.audio,undefined);
  assert.equal(dialogue[11].class_type,'WanSoundImageToVideo');
  assert.equal(dialogue[11].inputs.length,81);
  assert.equal(dialogue[8].inputs.audio,'a.wav');
  assert.equal(dialogue[15].inputs['format.codec'],'h264');
  assert.deepEqual(dialogue[14].inputs.audio,['8',0]);
});
