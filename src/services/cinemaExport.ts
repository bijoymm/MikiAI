import {shotTimeline} from './shotTimeline';
import {narrationWave} from './narration';
import type {VideoProjectSpec} from './videoStudio';

// Small projects can bypass realtime capture. Large projects keep the streaming
// renderer to bound IPC memory and the number of simultaneous FFmpeg decoders.
export async function cinemaInputs(spec:VideoProjectSpec,signal:AbortSignal) {
  const shots=spec.scenes;
  if(spec.motionMode!=='action' || spec.enableCaptions || !shots?.length || shots.length>12 ||
    shots.some(s=>!s.videoUrl?.startsWith('blob:') || !s.clipDurationSec || s.clipAudio)) return null;
  const cuts=shotTimeline(shots,Math.round(spec.durationSec*spec.fps),spec.fps);
  const clips=[];
  let total=0;
  for (const [i,s] of shots.entries()) {
    const blob=await (await fetch(s.videoUrl!,{signal})).blob();
    total+=blob.size;
    if(total>160*1024*1024)return null;
    clips.push({bytes:new Uint8Array(await blob.arrayBuffer()),seconds:s.clipDurationSec!,...cuts[i]});
  }
  async function wav(url?:string|null) {
    if(spec.muteAudio || !url) return;
    if(!/^(blob:|data:audio\/)/i.test(url)) throw Error('Choose local media.');
    const data=await (await fetch(url,{signal})).arrayBuffer();
    const audio=await new OfflineAudioContext(1,1,24000).decodeAudioData(data);
    const samples=audio.getChannelData(0).subarray(0,Math.ceil(spec.durationSec*1.5*24000));
    return new Uint8Array(narrationWave([samples],24000));
  }
  const voice=await wav(spec.voiceoverUrl);
  const music=await wav(spec.musicUrl);
  signal.throwIfAborted();
  return {clips,voice,music,musicVolume:spec.musicVolume ?? .15};
}
