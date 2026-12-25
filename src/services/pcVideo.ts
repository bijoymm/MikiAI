import { DEFAULT_VIDEO_SPEC, type VideoProjectSpec } from './videoStudio';

// This command carries only a topic and generation options. The desktop owns
// its paths, provider settings, voice samples and the decision to start.
export function pcVideoPayload(spec:VideoProjectSpec) {
  if (spec.recordedSpeech || spec.narrationOverride?.trim() || spec.musicMode==='selected' ||
      spec.voiceEngine==='local-cloned' || spec.sourcePath) {
    throw Error('রেকর্ডিং, নিজের কণ্ঠ, নিজস্ব স্ক্রিপ্ট বা ফাইলের জন্য Windows অ্যাপ থেকে শুরু করুন।');
  }
  return {
    topic:(spec.topic || spec.title).trim(),aspect:spec.aspect,resolution:spec.resolution,
    outputFormat:spec.outputFormat || 'mp4',durationSec:spec.durationSec,
    visualStyle:spec.visualStyle || 'realistic',motionMode:spec.motionMode || 'slides',
    language:spec.language || 'bn', muteAudio:!!spec.muteAudio,enableCaptions:spec.enableCaptions!==false,
    musicMode:spec.musicMode==='off' ? 'off' : 'auto',
  };
}

export function readPcVideo(payload:Record<string,unknown>):VideoProjectSpec {
  const choice = <T extends string>(key:string,allowed:readonly T[]) => {
    const value=payload[key];
    if (typeof value!=='string' || !allowed.includes(value as T)) throw Error('Invalid video option '+key);
    return value as T;
  };
  const {topic,durationSec,muteAudio,enableCaptions}=payload;
  if (typeof topic!=='string' || !topic.trim() || topic.length>600 ||
      typeof durationSec!=='number' || !Number.isInteger(durationSec) || durationSec<4 || durationSec>900 ||
      typeof muteAudio!=='boolean' || typeof enableCaptions!=='boolean') throw Error('Invalid video request.');
  return {
    ...DEFAULT_VIDEO_SPEC,title:topic.trim(),topic:topic.trim(),durationSec,muteAudio,enableCaptions,
    aspect:choice('aspect',['portrait','landscape','square']),resolution:choice('resolution',['720p','1080p','2k','4k']),
    outputFormat:choice('outputFormat',['mp4','webm']),visualStyle:choice('visualStyle',['realistic','pixar-3d','motion-graphics']),
    motionMode:choice('motionMode',['action','dialogue','slides']),language:choice('language',['bn','en']),
    musicMode:choice('musicMode',['auto','off']),voiceEngine:'cloud-tts',
  };
}
