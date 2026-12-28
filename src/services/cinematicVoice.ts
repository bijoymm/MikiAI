import {narrate,narrationWave} from './narration';
import type {VideoProjectSpec,VideoScene} from './videoStudio';
import type {HybridAdapters} from './hybridMediaEngine';

export function alignNarration(scenes:VideoScene[], takes:Float32Array[], seconds:number, fps:number) {
  const rate=24000;
  const spoken=takes.reduce((n,t)=>n+t.length,0);
  if (!spoken) throw Error('No audible narration returned.');
  const target=Math.round((seconds-.18)*rate);
  if(spoken>target*1.5) throw Error('ভয়েসওভারের জন্য ভিডিওর দৈর্ঘ্য বাড়ান অথবা স্ক্রিপ্ট ছোট করুন।');
  // Distribute breathing space between shots. The master is pitch-preserving
  // time-compressed at playback only when the speech exceeds the target.
  const extra=Math.max(0,target-spoken);
  const samples=spoken+extra;
  const track=new Float32Array(samples);
  let offset=0, frame=0;
  takes.forEach((take,i)=>{
    track.set(take,offset);
    const end=offset+take.length+Math.floor(extra*(i+1)/takes.length)-Math.floor(extra*i/takes.length);
    const next=i===takes.length-1 ? Math.round(seconds*fps) : Math.round(end/samples*(seconds-.18)*fps);
    if(next<=frame) throw Error('Choose more time for each shot.');
    scenes[i].durationInFrames=next-frame;
    scenes[i].audioDurationSec=take.length/rate;
    frame=next;
    offset=end;
  });
  return narrationWave([track],rate);
}

export async function cinematicVoice(scenes:VideoScene[],spec:VideoProjectSpec,signal:AbortSignal,
  report:(part:number,total:number)=>void,api:HybridAdapters) {
  const decoder=new OfflineAudioContext(1,1,24000);
  const takes:Float32Array[]=[];
  for(const [i,s] of scenes.entries()){
    signal.throwIfAborted();
    report(i+1,scenes.length);
    const line=s.narration?.trim();
    if(!line){ takes.push(new Float32Array(12000));continue; }
    const url=await narrate(line,spec.language || 'bn',spec.voiceEngine,signal,()=>{},api);
    try {
      const bytes=await (await fetch(url,{signal})).arrayBuffer();
      const decoded=await decoder.decodeAudioData(bytes);
      takes.push(decoded.getChannelData(0));
    } finally { if(url.startsWith('blob:')) URL.revokeObjectURL(url); }
  }
  signal.throwIfAborted();
  const wav=alignNarration(scenes,takes,spec.durationSec,spec.fps);
  return URL.createObjectURL(new Blob([wav],{type:'audio/wav'}));
}
