import { localFallback, requestMedia, getDefaultAdapters, synthesizeVoiceoverHybrid, type HybridAdapters } from './hybridMediaEngine';
import type { VideoScene, VideoProjectSpec } from './videoStudio';

export function divideText(text: string, count: number) {
  const words = text.trim().match(/\S+\s*/gu) || [];
  return Array.from({length:count}, (_,i) =>
    words.slice(Math.ceil(i*words.length/count), Math.ceil((i+1)*words.length/count)).join('').trim());
}

// Preserve complete scenes where possible. Only regroup when the model's shot timing requires it.
export function timeShots(input: VideoScene[], spec: VideoProjectSpec) {
  const seconds = Math.round(spec.durationSec);
  const moving = spec.motionMode === 'action' || spec.motionMode === 'dialogue';
  const recorded = spec.motionMode==='dialogue' && !!spec.recordedSpeech;
  const count = moving ? Math.max(Math.ceil(seconds/(recorded ? 5 : 15)), Math.min(input.length, Math.floor(seconds/3))) : input.length;
  const override = spec.narrationOverride?.trim();
  const source = override || (count>input.length ? input.map(s=>s.narration || s.caption || s.body).join(' ') : '');
  const lines = source ? divideText(source,count) : null;
  let cursor = 0;
  const shots = Array.from({length:count}, (_,i) => {
    const from = Math.floor(i*input.length/count);
    const group = input.slice(from, Math.floor((i+1)*input.length/count));
    const text = group.map(s=>s.narration || s.caption || s.body).join(' ');
    const scene = {...input[from], id:'shot-'+(i+1), narration:lines ? lines[i] : text};
    if (lines || group.length>1) scene.caption = scene.narration;
    if (recorded && !override) scene.caption = undefined;
    return scene;
  });
  const weights = shots.map(s=>recorded ? 1 : Math.max(1,s.narration.split(/\s+/).length));
  const total = weights.reduce((n,w)=>n+w,0);
  let available = total;
  shots.forEach((shot,i)=>{
    const left = seconds-cursor, n=count-i-1;
    const target = Math.round(left*weights[i]/available);
    const duration = moving ? Math.max(3,left-15*n,Math.min(15,left-3*n,target)) :
      Math.max(1/spec.fps, Math.round((seconds*weights[i]/total)*spec.fps)/spec.fps);
    shot.durationInFrames = Math.round((n ? duration : left)*spec.fps);
    cursor += duration;
    available -= weights[i];
    if (!recorded && spec.motionMode === 'dialogue' && (!shot.narration || shot.narration.length>700 ||
        weights[i] > Math.max(6,(n ? duration : left)*3))) {
      throw Error('Lip Sync • Choose a duration that fits the spoken lines, or shorten the dialogue.');
    }
  });
  return shots;
}

function toClip(base64: string) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i=0; i<binary.length; i++) bytes[i]=binary.charCodeAt(i);
  if (binary.slice(4,8) !== 'ftyp') throw Error('Invalid MP4 from video provider.');
  return URL.createObjectURL(new Blob([bytes],{type:'video/mp4'}));
}

async function playableClip(base64:string, signal:AbortSignal) {
  const url = toClip(base64);
  if (typeof document === 'undefined') return {videoUrl:url,clipDurationSec:undefined};
  const video = document.createElement('video');
  try {
    await new Promise<void>((resolve,reject) => {
      const timer = setTimeout(()=>finish(Error('Video decode timed out')),15000);
      const abort = () => finish(signal.reason);
      function finish(error?:unknown) {
        clearTimeout(timer);
        signal.removeEventListener('abort',abort);
        video.onloadeddata = video.onerror = null;
        if (error) reject(error);
        else resolve();
      }
      signal.addEventListener('abort',abort,{once:true});
      video.onloadeddata = () => finish(video.videoWidth && video.videoHeight ? undefined : Error('No video track'));
      video.onerror = () => finish(Error('Cannot decode video'));
      video.muted = true;
      video.preload = 'auto';
      video.src = url;
    });
    if (!Number.isFinite(video.duration) || video.duration<=0) throw Error('Invalid video duration');
    return {videoUrl:url,clipDurationSec:video.duration};
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  } finally {
    video.removeAttribute('src');
    video.load();
  }
}

export async function animateShot(scene: VideoScene, spec: VideoProjectSpec,
  imageBase64: string, mimeType: string, signal: AbortSignal, custom: HybridAdapters, recordedPart?:string) {
  const api = {...getDefaultAdapters(), ...custom, signal};
  const speaking = spec.motionMode==='dialogue';
  const dialogue = speaking ? scene.narration : undefined;
  const localOnly = speaking && (spec.voiceEngine === 'local-cloned' || !!spec.recordedSpeech);
  if (speaking && spec.recordedSpeech && !recordedPart) throw Error('Missing recorded dialogue.');
  const payload = {
    imageBase64, mimeType, portrait:spec.aspect==='portrait',
    prompt: [scene.visualPrompt || scene.headline,
      spec.visualStyle==='pixar-3d' ? 'Cinematic 3D animation.' : 'Photorealistic live action, natural light, continuous deliberate camera movement.',
      'No typography, graphics, UI, logos, captions or watermark.',
      speaking ? 'Medium close-up of one original fictional adult speaking naturally, face visible, expressive eyes.' :
      'Perform only the action described. Preserve character identity. Use realistic body mechanics and natural environmental motion. Silent, no speech.'].join(' '),
    seconds:Math.min(15,Math.max(3,Math.round(scene.durationInFrames! / spec.fps))),
  };
  signal.throwIfAborted();
  let reason = localOnly ? 'Owner voice requires local Wan S2V.' : 'Cloud unavailable.';
  if (!localOnly) {
    try {
      const clip = await requestMedia(api,'video',{...payload,dialogue,language:spec.language || 'bn',approved:true},
        data=>playableClip(String(data.videoBase64 || ''),signal));
      return {...clip,clipAudio:speaking,clipProvider:'gemini' as const};
    } catch (err) {
      reason = localFallback(api,'video',err,api.localComfyVideo && (speaking ? 'Wan Lip Sync' : 'Wan video'));
    }
  }
  if (!api.localComfyVideo) throw Error(reason+' Local Wan is available in the Windows app.');
  let audioBase64 = recordedPart;
  if (dialogue && !recordedPart) {
    const audio = await synthesizeVoiceoverHybrid(dialogue, {language:spec.language || 'bn',preference:spec.voiceEngine}, api);
    if (!audio.ok || !audio.audioBase64) throw Error(reason+' '+audio.note);
    audioBase64=audio.audioBase64;
  }
  signal.throwIfAborted();
  const clip = await api.localComfyVideo({...payload,audioBase64});
  signal.throwIfAborted();
  if (!clip.ok || !clip.videoBase64) throw Error(reason+' '+(clip.error || 'Wan video unavailable.'));
  return {...await playableClip(clip.videoBase64,signal),clipProvider:'comfy' as const,clipAudio:speaking && !recordedPart};
}
