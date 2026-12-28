import { shotTimeline } from './shotTimeline';
import type {VideoProjectSpec} from './videoStudio';

// Retain only two decoders. Audio is connected exclusively to the recording stream.
export function clipPlayback(spec: VideoProjectSpec, ctx: AudioContext | null, signal: AbortSignal) {
  const timeline=shotTimeline(spec.scenes || [],Math.round(spec.durationSec*spec.fps),spec.fps);
  const clips = new Map<number, HTMLVideoElement>();
  const mix = ctx?.createDynamicsCompressor();
  let current = -1;
  let problem: Error | null = null;
  function release(index: number) {
    const el = clips.get(index);
    if (!el) return;
    clips.delete(index);
    el.onerror = null;
    el.pause();
    el.removeAttribute('src');
    el.load();
  }
  function load(index:number) {
    const scene = spec.scenes?.[index];
    if (!scene?.videoUrl) return;
    if (!scene.videoUrl.startsWith('blob:')) throw Error('Use a locally generated video clip.');
    const el = document.createElement('video');
    clips.set(index, el);
    el.preload='auto';
    el.playsInline=true;
    el.muted=!scene.clipAudio || !!spec.muteAudio;
    el.preservesPitch=true;
    if (ctx && mix && !el.muted) ctx.createMediaElementSource(el).connect(mix);
    el.onerror=()=>{ problem=Error('MP4 decoding failed at shot '+(index+1)); };
    el.onloadedmetadata=()=>{
      if (scene.durationInFrames && Number.isFinite(el.duration)) {
        el.playbackRate=Math.max(.1, Math.min(8,el.duration*spec.fps/timeline[index].playFrames));
      }
    };
    el.src=scene.videoUrl;
    return el;
  }
  function activate(index:number,blending=false) {
    signal.throwIfAborted();
    if (problem) throw problem;
    for(const id of clips.keys()) if(id<index-(blending?1:0) || id>index+1) release(id);
    const el=clips.get(index) || load(index);
    if(current!==index){
      current=index;
      if(el) void el.play().catch(()=>{ if(current===index) problem=Error('Cannot play shot '+(index+1)); });
    }
    if(!blending && !clips.has(index+1)) load(index+1);
    return {video:el,previous:blending ? clips.get(index-1) : undefined};
  }
  async function prepare() {
    const first = load(0);
    if (!first) return;
    const start=performance.now();
    while (first.readyState<2) {
      signal.throwIfAborted();
      if (problem) throw problem;
      if (performance.now()-start>20000) throw Error('MP4 decoding timed out.');
      await new Promise(resolve=>setTimeout(resolve,30));
    }
  }
  return {activate,prepare,mix,dispose(){for (const key of clips.keys()) release(key);}};
}
