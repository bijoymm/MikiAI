import test from 'node:test';
import assert from 'node:assert/strict';
import {splitNarration} from './narration';
import {animateShot,timeShots} from './motionClips';
import {readVideoBrief,produceVideo} from './videoProduction';
import {DEFAULT_VIDEO_SPEC, DEFAULT_VIDEO_SCENES} from './videoStudio';

const base = {...DEFAULT_VIDEO_SPEC, topic: 'A walk by the river'};

const story = DEFAULT_VIDEO_SCENES.slice(0,2).map((s,i)=>({...s,narration:['হ্যালো।','কেমন আছো?'][i]}));
const signal = new AbortController().signal;
const mp4 = btoa('0000ftypisom');

test('long bilingual narration retains every word, punctuation and grapheme across chunks',()=>{
  const lines = ('আজ আমাদের গল্প শুরু হলো। Test 🌊. ').repeat(400)+'একটি গল্প।';
  const chunks = splitNarration(lines);
  assert.ok(chunks.length>4);
  assert.ok(chunks.every(c=>c.length<=3000));
  assert.equal(chunks.join(' '),lines);
  assert.equal(splitNarration('🌊'.repeat(4500)).join(''),'🌊'.repeat(4500));
});

test('all billable durations are bounded and add up to exactly the time requested',()=>{
  for (const durationSec of [4,5,6,16,27,31,59,61,300,899,900]) {
    const scenes=timeShots(story,{...base,motionMode:'action',durationSec});
    const seconds=scenes.map(s=>s.durationInFrames!/base.fps);
    assert.ok(seconds.every(t=>t>=3 && t<=15 && Number.isInteger(t)));
    assert.equal(seconds.reduce((a,b)=>a+b),durationSec);
    assert.equal(scenes.map(s=>s.narration).filter(Boolean).join(' '),'হ্যালো। কেমন আছো?');
  }
  assert.equal(readVideoBrief('লিপ সিঙ্ক ভিডিও').brief.motionMode,'dialogue');
  assert.equal(readVideoBrief('AI acting video').brief.motionMode,'action');
});
test('a 15-minute script is planned in chapters and returns every scene',async()=>{
  let calls=0;
  const result=await produceVideo({...base,muteAudio:true,motionMode:'slides',durationSec:900,visualStyle:'motion-graphics'},signal,()=>{},{
    fetchImpl:async()=>{calls++;return Response.json({text:JSON.stringify({scenes:story})});},
  });
  assert.equal(calls,15);
  assert.equal(new Set(result.scenes?.map(s=>s.id)).size,30);
  assert.equal(result.scenes?.reduce((total,s)=>total+s.durationInFrames!,0),900*base.fps);
});

test('Gemini native speech gets lines, no separate TTS, and no local job on a policy rejection',async()=>{
  const spec = {...base,motionMode:'dialogue' as const,durationSec:10};
  const seen:string[]=[];
  const result=await produceVideo(spec,signal,()=>{},{
    fetchImpl:async(url,init)=>{
      const path=new URL(String(url)).pathname;
      if (path==='/script') return Response.json({text:JSON.stringify({scenes:story})});
      if (path==='/media') return Response.json({imageBase64:'AAA'});
      assert.equal(path,'/video');
      const body=JSON.parse(String(init?.body));
      seen.push(body.dialogue);
      assert.equal(body.approved,true);
      return Response.json({videoBase64:mp4});
    }
  });
  assert.deepEqual(seen,story.map(s=>s.narration));
  assert.equal(result.voiceoverUrl,null);
  for (const s of result.scenes!) {
    assert.ok(s.clipAudio && s.clipProvider==='gemini');
    URL.revokeObjectURL(s.videoUrl!);
  }
  let local=false;
  await assert.rejects(animateShot(result.scenes![0],spec,'AAA','image/png',signal,{
    fetchImpl:async()=>Response.json({error:'safety'},{status:422}),
    localComfyVideo:async()=>{local=true;return {ok:false};}
  }),/safety/);
  assert.equal(local,false);
});
test('quota falls back to Wan, and owner audio is never sent to Gemini',async()=>{
  let called=0;
  const mocks={
    fetchImpl:async()=>{called++;return Response.json({error:'Quota'},{status:429});},
    localComfyVideo:async({audioBase64}:{audioBase64?:string})=>({ok:true,videoBase64:mp4,audioBase64}),
    localVoiceTts:async()=>({ok:true,audioBase64:'test'}),
  };
  const scene={...story[0],durationInFrames:5*base.fps};
  for (const motionMode of ['action','dialogue'] as const) {
    const result=await animateShot(scene,{...base,motionMode,voiceEngine:'local-cloned'},'AAA','image/png',signal,mocks);
    assert.equal(result.clipProvider,'comfy');
    assert.equal(result.clipAudio,motionMode==='dialogue');
    URL.revokeObjectURL(result.videoUrl);
  }
  assert.equal(called,1);
  await assert.rejects(animateShot(scene,{...base,motionMode:'dialogue',voiceEngine:'local-cloned'},'AAA','image/png',signal,
    {...mocks,localVoiceTts:async()=>({ok:false,error:'Declined'})}),/Declined/);
  assert.equal(called,1);
});

test('a supplied recording stays local, is timed at its true length, and needs neither TTS nor a clone',async()=>{
  const spec={...base,motionMode:'dialogue' as const,recordedSpeech:{url:'blob:owner',name:'line.wav',seconds:32},durationSec:32};
  const scenes=timeShots(story,spec);
  assert.equal(scenes.reduce((sum,s)=>sum+s.durationInFrames!,0),32*base.fps);
  assert.ok(scenes.every(s=>!s.caption && s.durationInFrames!<=5*base.fps));
  let jobs=0;
  const job=await animateShot(scenes[0],spec,'AAA','image/png',signal,{
    fetchImpl:async()=>{assert.fail('Cloud call');},
    localVoiceTts:async()=>{assert.fail('Cloning call');},
    localComfyVideo:async p=>{
      jobs++;
      assert.equal(p.audioBase64,'recorded');
      return {ok:true,videoBase64:mp4};
    }
  },'recorded');
  assert.equal(job.clipAudio,false);
  assert.equal(jobs,1);
  URL.revokeObjectURL(job.videoUrl);
});
