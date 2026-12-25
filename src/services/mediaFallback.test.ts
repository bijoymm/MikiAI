import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_VIDEO_SPEC } from './videoStudio';
import { produceVideo } from './videoProduction';
import { MediaPolicyError, type HybridAdapters } from './hybridMediaEngine';

const spec = {...DEFAULT_VIDEO_SPEC, topic:'After the rain', durationSec:10, visualStyle:'realistic' as const,
  language:'en' as const, musicMode:'off' as const, motionMode:'dialogue' as const};
const board = {title:'After the rain',scenes:[
  {narration:'Hello sunshine',visualPrompt:'An adult in a park'},
  {narration:'It is so bright',visualPrompt:'The same adult in sunlight'},
]};
const clip = btoa('0000ftypisom');
const run = (adapters:HybridAdapters,signal=new AbortController().signal) =>
  produceVideo(spec,signal,()=>{},adapters);
const local:HybridAdapters = {
  localOllamaGenerate:async()=>({ok:true,text:JSON.stringify(board)}),
  localComfyImage:async()=>({ok:true,imageBase64:'local'}),
  localComfyVideo:async()=>({ok:true,videoBase64:clip}),
  offlineNarration:async()=>({ok:true,audioBase64:'offline'}),
};

test('an outage during dialogue switches each failed stage once per job and supplies local audio to Wan',async()=>{
  const stages:string[]=[], voices:string[]=[], engines:string[]=[];
  const adapters:HybridAdapters = {...local,
    fetchImpl:async url=>{
      const stage=String(url).split('/').pop()!;
      stages.push(stage);
      if(stage==='media') throw new DOMException('timeout','TimeoutError');
      if(stage==='script') return new Response('{bad json');
      return new Response('',{status:stage==='video'?400:503});
    },
    localComfyVideo:async p=>{voices.push(p.audioBase64!);return {ok:true,videoBase64:clip};},
    localVoiceTts:async()=>assert.fail('ordinary narration must never request a voice clone'),
    onFallback:engine=>engines.push(engine),
  };
  for(let n=1;n<=2;n++){
    const output=await run(adapters);
    assert.deepEqual(output.scenes?.map(s=>s.clipProvider),['comfy','comfy']);
    assert.deepEqual(stages.slice((n-1)*4),['script','media','video','tts']);
    assert.deepEqual(voices.slice((n-1)*2),['offline','offline']);
    output.scenes?.forEach(s=>URL.revokeObjectURL(s.videoUrl!));
  }
  assert.deepEqual(new Set(engines),new Set(['Ollama','ComfyUI','Wan Lip Sync','Offline voice']));
});

test('a bad image and invalid MP4 on the second shot preserve the completed first shot',async()=>{
  let images=0, videos=0, wan=0;
  const output=await run({...local,fetchImpl:async url=>{
    switch(String(url).split('/').pop()){
      case 'script': return Response.json(board);
      case 'media': return Response.json(++images===1 ? {imageBase64:'first'} : {});
      case 'video': return Response.json({videoBase64:++videos===1 ? clip : 'corrupt'});
      default: return Response.json({audioBase64:'speech'});
    }
  },localOllamaGenerate:async()=>assert.fail('should not restart script'),
  localComfyVideo:async payload=>{
    wan++;
    assert.equal(payload.imageBase64,'local');
    assert.equal(payload.audioBase64,'speech');
    return {ok:true,videoBase64:clip};
  }});
  assert.equal(wan,1);
  assert.deepEqual(output.scenes?.map(s=>s.clipProvider),['gemini','comfy']);
  output.scenes?.forEach(s=>URL.revokeObjectURL(s.videoUrl!));
});

test('cancel and explicit safety refusals never trigger local generation',async()=>{
  let attempts=0;
  const failover=()=>{attempts++;};
  const controller=new AbortController();
  await assert.rejects(run({...local,onFallback:failover,fetchImpl:async()=>{
    controller.abort(); throw Error('offline');
  }},controller.signal),{name:'AbortError'});
  await assert.rejects(run({...local,onFallback:failover,fetchImpl:async()=>
    Response.json({error:{message:'safety block'}},{status:400})}),MediaPolicyError);
  assert.equal(attempts,0);
});

test('if local script generation also fails the operator sees both failures',async()=>{
  await assert.rejects(run({fetchImpl:async()=>new Response('',{status:429}),
    localOllamaGenerate:async()=>({ok:false,error:'Start Ollama'})}),/429.*Start Ollama/);
});
