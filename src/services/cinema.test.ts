import assert from 'node:assert/strict';
import test from 'node:test';
import {DEFAULT_VIDEO_SPEC, DEFAULT_VIDEO_SCENES} from './videoStudio';
import {readVideoBrief,produceVideo} from './videoProduction';
import {alignNarration} from './cinematicVoice';
import {shotTimeline,subtitleAt} from './shotTimeline';

test('the default Bengali story requests one moving shot per scene and no graphics',async()=>{
  const calls:string[]=[];
  const story={title:'নদী',scenes:[
    {narration:'সকাল হলো।',visualPrompt:'An adult man on a boat at dawn.'},
    {narration:'ঘর দেখা যায়।',visualPrompt:'The boat approaches a village.'},
  ]};
  const result=await produceVideo({...DEFAULT_VIDEO_SPEC,topic:'নদী',durationSec:8},new AbortController().signal,()=>{},{
    defaultMusicUrl:'data:audio/mpeg;base64,AAA',
    fetchImpl:async(url,options)=>{
      const path=new URL(String(url)).pathname;
      const body=JSON.parse(String(options?.body));
      calls.push(path);
      if(path==='/script'){
        assert.match(body.system,/spoken Bengali/);
        assert.match(body.system,/camera movement/);
        assert.doesNotMatch(body.system,/visualKind|accentMetric|badgeText/);
        return Response.json(story);
      }
      if(path==='/tts')return Response.json({audioBase64:'AA'});
      if(path==='/media')return Response.json({imageBase64:'AA'});
      assert.equal(path,'/video');
      assert.match(body.prompt,/live action/i);
      assert.doesNotMatch(body.prompt,/[\u0980-\u09ff]/);
      return Response.json({videoBase64:btoa('0000ftypisom')});
    }
  });
  assert.equal(result.enableCaptions,false);
  assert.equal(result.burnOverlayText,false);
  assert.match(result.musicUrl!,/audio/);
  assert.deepEqual(calls,['/script','/tts','/media','/video','/media','/video']);
  for(const shot of result.scenes!){
    assert.ok(shot.videoUrl && !shot.imageUrl);
    URL.revokeObjectURL(shot.videoUrl);
  }
});

test('actual speech, not word counts, determines cuts and the dissolve preserves frame count',()=>{
  const scenes=DEFAULT_VIDEO_SCENES.slice(0,2).map(s=>({...s}));
  const wav=alignNarration(scenes,[new Float32Array(72000),new Float32Array(144000)],10,30);
  assert.equal(wav.byteLength,44+Math.round(9.82*24000)*2);
  const cuts=shotTimeline(scenes,300,30);
  assert.ok(cuts[0].length<cuts[1].length);
  assert.equal(cuts[0].playFrames,cuts[1].start+cuts[1].fade);
  assert.ok(cuts[1].fade>0);
  assert.equal(cuts[1].start+cuts[1].playFrames,300);
  scenes[1].clipAudio=true;
  assert.equal(shotTimeline(scenes,300,30)[1].fade,0);
});

test('subtitles are opt-in and progress through the spoken line',()=>{
  const scene={...DEFAULT_VIDEO_SCENES[0],caption:'one two three four five six seven'};
  assert.equal(subtitleAt(scene,.9),'seven');
  assert.equal(readVideoBrief('সাবটাইটেল সহ').brief.enableCaptions,true);
  assert.equal(readVideoBrief('no subtitles').brief.enableCaptions,false);
});
