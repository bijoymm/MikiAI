import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_VIDEO_SPEC, parseVideoCommandIntent } from './videoStudio';
import { readVideoBrief, produceVideo, selectMusic } from './videoProduction';

test('follow-up turns preserve the topic and ask for unset choices only', () => {
  const first = readVideoBrief('সুন্দরবন নিয়ে একটি ভিডিও বানাও');
  assert.equal(first.brief.topic, 'সুন্দরবন');
  assert.match(first.question, /MP4/);
  const next = readVideoBrief('পোর্ট্রেট এমপি৪ ত্রিশ সেকেন্ড', first.brief);
  assert.equal(next.question, 'স্টাইল কার্টুন নাকি রিয়েলিস্টিক?');
  const last = readVideoBrief('কার্টুন', next.brief);
  assert.equal(last.question, '');
  assert.deepEqual(last.brief, {topic:'সুন্দরবন', durationSec:30, aspect:'portrait',outputFormat:'mp4',visualStyle:'pixar-3d'});
  assert.equal(parseVideoCommandIntent('ekta pdf banao').matched, false);
  assert.equal(parseVideoCommandIntent('একটা ছবি বানাও').matched, false);
});

test('short answers, invalid duration and Banglish unit combinations', () => {
  const missing = readVideoBrief('make a video');
  assert.equal(missing.brief.topic, undefined);
  const full = readVideoBrief('river life niye 1 minute 20 seconds realistic video banaw 16:9 WebM');
  assert.equal(full.question, '');
  assert.equal(full.brief.topic, 'river life');
  assert.equal(full.brief.durationSec, 80);
  assert.equal(full.brief.aspect, 'landscape');
  assert.equal(readVideoBrief('20 minutes', full.brief).brief.durationSec, undefined);
  assert.equal(readVideoBrief('আমার কণ্ঠে', full.brief).brief.voiceEngine, 'local-cloned');
});

test('generated scenes retain narration separately from captions, aspect and requested length', async () => {
  const calls: string[] = [];
  const spec = {...DEFAULT_VIDEO_SPEC, topic:'test', motionMode:'slides' as const, aspect:'portrait' as const, durationSec:15,sourcePath:'old.mp4'};
  const prepared = await produceVideo(spec, new AbortController().signal, () => {}, {
    fetchImpl: async (url, init) => {
      const route = new URL(String(url)).pathname;
      calls.push(route);
      const body = JSON.parse(String(init?.body));
      if (route === '/script') return Response.json({text:JSON.stringify({scenes:[
        {headline:'Start', narration:'Hello everybody', caption:'Hi',visualPrompt:'river delta'},
        {headline:'End', narration:'Goodbye', caption:'Bye',visualPrompt:'river bank'},
      ]})});
      if (route === '/media') {
        assert.equal(body.height, 1280);
        assert.equal(body.width, 720);
        assert.match(body.prompt, /river/);
        return Response.json({imageBase64:'TEST'});
      }
      assert.equal(body.text,'Hello everybody Goodbye');
      return Response.json({audioBase64:'TEST'});
    },
  });
  assert.deepEqual(calls,['/script','/tts','/media','/media']);
  assert.equal(prepared.sourcePath,null);
  assert.equal(prepared.scenes?.reduce((n,s) => n + (s.durationInFrames || 0),0),450);
  assert.ok(prepared.scenes?.every(s => s.imageUrl));
  assert.equal(prepared.scenes?.[0].caption,'Hi');
  assert.ok(prepared.voiceoverUrl);
});

test('missing AI and cancellation never export a substitute recording', async () => {
  const ctrl = new AbortController();
  const offline = async () => Response.json({}, {status:503});
  const spec = {...DEFAULT_VIDEO_SPEC, topic: 'Forest'};
  await assert.rejects(produceVideo(spec, ctrl.signal,()=>{}, {fetchImpl: offline}), /503/);
  ctrl.abort();
  await assert.rejects(produceVideo(spec, ctrl.signal,()=>{}, {fetchImpl: offline}), /abort/i);
});

test('music selection is restricted to the local library and respects silence', () => {
  const spec = {...DEFAULT_VIDEO_SPEC, topic:'Forest', musicLibrary:[{name:'day',url:'A'},{name:'forest',url:'B'}]};
  assert.equal(selectMusic(spec), 'B');
  assert.equal(selectMusic({...spec,musicMode:'off'}), null);
  assert.equal(selectMusic({...spec,musicMode:'selected',musicUrl:'A'}),'A');
});

test('remote volume and window commands exclude power operations and arbitrary input', async () => {
  const {isRemoteWindowOrMediaAction: allowed} = await import('./deviceBridge');
  assert.ok(allowed('focus_window', 'Notepad'));
  assert.ok(allowed('pc_control','volume_up'));
  assert.equal(allowed('pc_control','shutdown'),false);
  assert.equal(allowed('pc_control','volume_up extra'),false);
  assert.equal(allowed('run_command','dir'),false);
});
