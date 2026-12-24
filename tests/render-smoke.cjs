// Exercise the real Canvas exporter and packaged H.264 encoder without a microphone or network.
const { app, BrowserWindow, session } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { buildSync } = require('esbuild');
const out = fs.mkdtempSync(path.resolve('release', 'render-'));
app.setPath('userData', out);
app.disableHardwareAcceleration();
const fail = error => { console.error(error); app.exit(1); };
setTimeout(() => fail(Error('Render timed out')), 60000);

app.whenReady().then(async () => {
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*','https://*/*','ws://*/*','wss://*/*'] },
    (_, done) => done({cancel:true}));
  const js = buildSync({
    stdin: { contents: `
      import {exportBrowserWebmVideo} from './src/components/views/VideoStudioView';
      import {DEFAULT_VIDEO_SPEC, DEFAULT_VIDEO_SCENES} from './src/services/videoStudio';
      window.runTest = async () => {
        const spec = {...DEFAULT_VIDEO_SPEC, outputFormat:'webm', resolution:'720p', durationSec:4, muteAudio:true};
        const {blob} = await exportBrowserWebmVideo(spec,()=>{},new AbortController().signal);
        const url=URL.createObjectURL(blob);
        try {
          const scenes=[0,1].map(id=>({...DEFAULT_VIDEO_SCENES[0],id:String(id),videoUrl:url,durationInFrames:60}));
          const motion=await exportBrowserWebmVideo({...spec,scenes},()=>{},new AbortController().signal);
          return new Uint8Array(await motion.blob.arrayBuffer());
        } finally { URL.revokeObjectURL(url); }
      };`, resolveDir: process.cwd() },
    write: false, bundle: true, format: 'iife', logOverride: {'empty-import-meta':'silent'}, define: {'process.env.NODE_ENV':'"production"','import.meta.env':'{}'},
  }).outputFiles[0].text;
  const win = new BrowserWindow({ show:false, webPreferences:{backgroundThrottling:false, sandbox:true} });
  await win.loadURL('about:blank');
  const bytes = await win.webContents.executeJavaScript(js + '\nwindow.runTest()');
  const api = require(path.resolve('release/win-unpacked/resources/app.asar/electron/videoEngine.cjs'));
  const engine = api.createVideoEngine({app:{getPath:() => out}, getMainWindow:() => null});
  const spec = {resolution:'720p', aspect:'landscape', title:'smoke', durationSec:4, fps:30, muteAudio:true};
  const webm = await engine.saveWebm({...spec,bytes});
  assert.ok(webm.ok, webm.output);
  const result = await engine.convertWebmBufferToMp4({...spec,bytes});
  assert.ok(result.ok, result.output);
  const output = result.data.outputPath;
  assert.equal(path.dirname(output),out);
  const ff = engine.getStatus();
  const info = require('node:child_process').spawnSync(ff.ffmpegPath,
    ['-hide_banner','-i',output,'-f','null','-'], {encoding:'utf8',windowsHide:true,timeout:25000});
  assert.equal(info.status,0,info.stderr);
  assert.match(info.stderr,/Video: h264.*1280x720/);
  assert.match(info.stderr,/Duration: 00:00:0[34]\./);
  console.log('Decoded H.264, 1280x720',info.stderr.match(/Duration: [\d.:]+/)[0],output);
  app.exit(0);
}).catch(fail);
