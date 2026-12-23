import assert from 'node:assert/strict';
import test from 'node:test';
import type { MikiDesktopBridge } from '../types/mikiDesktop';
import { DEFAULT_VIDEO_SPEC } from './videoStudio';
import {
  buildLiveStatusReply,
  detectDirectDesktopPcCommand,
  detectLiveStatusQuery,
  executeDesktopPcCommand,
} from './desktopControl';

test('detectLiveStatusQuery matches EN, Banglish, and Bengali progress questions', () => {
  assert.equal(detectLiveStatusQuery('render koto percent hoyeche?'), true);
  assert.equal(detectLiveStatusQuery('download koto parsent'), true);
  assert.equal(detectLiveStatusQuery('ভিডিও রেন্ডার কত পার্সেন্ট?'), true);
  assert.equal(detectLiveStatusQuery('pc online ache?'), true);
  assert.equal(detectLiveStatusQuery('write a python function'), false);
});

test('buildLiveStatusReply reports exact render, update download, and PC metrics', () => {
  const reply = buildLiveStatusReply({
    activeVideoJob: {
      id: 'j1',
      engine: 'browser-webm',
      status: 'rendering',
      progress: 64,
      stage: 'Encoding frame 154/240',
      resolution: '2k',
      aspect: 'landscape',
      startedAt: Date.now(),
    },
    videoSpec: DEFAULT_VIDEO_SPEC,
    updateStatus: 'downloading',
    updateProgress: {
      percent: 42,
      transferredBytes: 42 * 1024 * 1024,
      totalBytes: 100 * 1024 * 1024,
      bytesPerSecond: 2 * 1024 * 1024,
    },
    targetUpdateVersion: '1.0.2',
    localPcOnline: true,
    isElectron: true,
    cpuPercent: 18,
    ramPercent: 54,
    diskPercent: 40,
  });

  assert.ok(reply.includes('64%'));
  assert.ok(reply.includes('2K'));
  assert.ok(reply.includes('42%'));
  assert.ok(reply.includes('PC Online'));
  assert.ok(reply.includes('CPU 18%'));
});

test('detectDirectDesktopPcCommand detects apps, websites, screenshots, files, and dev cmds', () => {
  assert.deepEqual(detectDirectDesktopPcCommand('open chrome'), {
    agent: 'system',
    action: 'open_app',
    prompt: 'chrome',
  });
  assert.deepEqual(detectDirectDesktopPcCommand('youtube kholo'), {
    agent: 'browser',
    action: 'open',
    prompt: 'youtube kholo',
    url: 'https://www.youtube.com',
  });
  assert.equal(detectDirectDesktopPcCommand('screenshot nao')?.action, 'screenshot');
  assert.equal(detectDirectDesktopPcCommand('downloads folder file list dekhao')?.action, 'list_files');
  assert.equal(detectDirectDesktopPcCommand('run git status')?.action, 'run_command');
});

test('executeDesktopPcCommand routes natively to window.mikiDesktop methods', async () => {
  const calls: string[] = [];
  const fakeDesktop: MikiDesktopBridge = {
    isElectron: true,
    platform: 'win32',
    getTelemetry: async () => ({
      cpuPercent: 12,
      ramPercent: 48,
      ramUsedGb: 7.7,
      ramTotalGb: 16,
      diskPercent: 50,
      diskUsedGb: 250,
      diskTotalGb: 500,
      uptimeSeconds: 1200,
      hostname: 'MIKI-PC',
      platform: 'win32',
    }),
    openAllowedApp: async (key) => {
      calls.push(`app:${key}`);
      return { ok: true, output: `opened ${key}` };
    },
    openExternal: async (url) => {
      calls.push(`url:${url}`);
      return { ok: true, output: `opened ${url}` };
    },
    runAllowedCommand: async (cmd) => {
      calls.push(`cmd:${cmd}`);
      return { ok: true, output: 'clean' };
    },
    captureScreenBase64: async () => {
      calls.push('screenshot');
      return { ok: true, mimeType: 'image/jpeg', base64: 'AAAA' };
    },
    guiAction: async () => ({ ok: true, output: 'ok' }),
    listUserFiles: async (folder) => {
      calls.push(`list:${folder}`);
      return { ok: true, output: 'Found 1 items', data: { entries: [{ name: 'demo.mp4', type: 'file' }] } };
    },
    readUserTextFile: async () => ({ ok: true, output: 'hi' }),
    writeUserTextFile: async () => ({ ok: true, output: 'ok' }),
    findDuplicateFiles: async (folder) => {
      calls.push(`dup:${folder}`);
      return { ok: true, output: 'No duplicates.' };
    },
    pcControl: async (act) => {
      calls.push(`pc:${act}`);
      return { ok: true, output: `done ${act}` };
    },
    organizeFolder: async (folder) => {
      calls.push(`org:${folder}`);
      return { ok: true, output: `Organized 4 files in ${folder}.` };
    },
    liveSearch: async (q) => {
      calls.push(`search:${q}`);
      return { ok: true, output: `1. Result for ${q}` };
    },
    liveRead: async (url) => {
      calls.push(`read:${url}`);
      return { ok: true, output: `Page content of ${url}` };
    },
  };

  const r1 = await executeDesktopPcCommand(fakeDesktop, { agent: 'system', action: 'open_app', prompt: 'vscode' });
  assert.equal(r1.ok, true);
  const r2 = await executeDesktopPcCommand(fakeDesktop, {
    agent: 'browser',
    action: 'open',
    prompt: 'open youtube',
    url: 'https://www.youtube.com',
  });
  assert.equal(r2.ok, true);
  const r3 = await executeDesktopPcCommand(fakeDesktop, { agent: 'system', action: 'screenshot', prompt: 'screenshot' });
  assert.equal(r3.ok, true);
  const r4 = await executeDesktopPcCommand(fakeDesktop, { agent: 'system', action: 'list_files', prompt: 'downloads' });
  assert.equal(r4.ok, true);
  assert.ok(r4.output.includes('demo.mp4'));

  assert.equal(detectDirectDesktopPcCommand('downloads folder organize koro')?.action, 'organize_folder');
  assert.equal(detectDirectDesktopPcCommand('search Bangladesh tech news')?.action, 'search');
  assert.equal(detectDirectDesktopPcCommand('read https://example.com')?.action, 'read');
  assert.equal(detectDirectDesktopPcCommand('volume up')?.action, 'pc_control');
  assert.equal(detectDirectDesktopPcCommand('type Hello World')?.action, 'type');

  const r5 = await executeDesktopPcCommand(fakeDesktop, { agent: 'system', action: 'organize_folder', prompt: 'downloads' });
  assert.equal(r5.ok, true);
  const r6 = await executeDesktopPcCommand(fakeDesktop, { agent: 'research', action: 'search', prompt: 'Bangladesh tech news' });
  assert.equal(r6.ok, true);
  const r7 = await executeDesktopPcCommand(fakeDesktop, { agent: 'browser', action: 'read', prompt: 'read https://example.com', url: 'https://example.com' });
  assert.equal(r7.ok, true);
  const r8 = await executeDesktopPcCommand(fakeDesktop, { agent: 'system', action: 'pc_control', prompt: 'volume_up' });
  assert.equal(r8.ok, true);

  assert.deepEqual(calls, [
    'app:vscode',
    'url:https://www.youtube.com',
    'screenshot',
    'list:downloads',
    'org:downloads',
    'search:Bangladesh tech news',
    'read:https://example.com',
    'pc:volume_up',
  ]);
});
