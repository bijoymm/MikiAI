import { getDefaultAdapters, synthesizeVoiceoverHybrid, type HybridAdapters } from './hybridMediaEngine';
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

export async function animateShot(scene: VideoScene, spec: VideoProjectSpec,
  imageBase64: string, mimeType: string, signal: AbortSignal, custom: HybridAdapters, recordedPart?:string) {
  const api = {...getDefaultAdapters(), ...custom};
  const speaking = spec.motionMode==='dialogue';
  const dialogue = speaking ? scene.narration : undefined;
  const localOnly = speaking && (spec.voiceEngine === 'local-cloned' || !!spec.recordedSpeech);
  if (speaking && spec.recordedSpeech && !recordedPart) throw Error('Missing recorded dialogue.');
  const payload = {
    imageBase64, mimeType, portrait:spec.aspect==='portrait',
    prompt: [scene.visualPrompt || scene.headline, scene.body,
      speaking ? 'Medium close-up of one original fictional adult speaking naturally, face visible, expressive eyes.' :
      'Natural human acting, realistic movement and expressive hands. No speech.'].join(' '),
    seconds:Math.round(scene.durationInFrames! / spec.fps),
  };
  signal.throwIfAborted();
  let reason = localOnly ? 'Owner voice requires local Wan S2V.' : 'Cloud unavailable.';
  if (!localOnly) {
    let response: Response | undefined;
    try {
      response = await api.fetchImpl(api.workerBaseUrl.replace(/\/$/,'')+'/video', {
        method:'POST', signal, headers:{'Content-Type':'application/json'},
        body:JSON.stringify({...payload,dialogue,language:spec.language || 'bn',approved:true}),
      });
    } catch { signal.throwIfAborted(); }
    if (response) {
      const data = await response.json().catch(()=>({}));
      signal.throwIfAborted();
      if (response.ok && data.videoBase64) {
        return {videoUrl:toClip(data.videoBase64),clipAudio:speaking,clipProvider:'gemini' as const};
      }
      reason = 'Gemini ' + response.status + ' • ' + (data.error || 'Clip unavailable.');
      if (![404,408,429,500,502,503,504].includes(response.status) ||
          /safety|blocked|policy|prohibited/i.test(reason)) throw Error(reason);
    }
  }
  if (!api.localComfyVideo) throw Error(reason+' Local Wan is available in the Windows app.');
  let audioBase64 = recordedPart;
  if (dialogue && !recordedPart) {
    const audio = await synthesizeVoiceoverHybrid(dialogue, {language:spec.language || 'bn',preference:spec.voiceEngine}, custom);
    if (!audio.ok || !audio.audioBase64) throw Error(reason+' '+audio.note);
    audioBase64=audio.audioBase64;
  }
  signal.throwIfAborted();
  const clip = await api.localComfyVideo({...payload,audioBase64});
  signal.throwIfAborted();
  if (!clip.ok || !clip.videoBase64) throw Error(reason+' '+(clip.error || 'Wan video unavailable.'));
  return {videoUrl:toClip(clip.videoBase64),clipProvider:'comfy' as const,clipAudio:speaking && !recordedPart};
}
