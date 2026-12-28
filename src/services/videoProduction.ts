import { extractVideoTopic, getVideoDimensions, parseVideoCommandIntent, type VideoProjectSpec } from './videoStudio';
import {
  generateSceneVisualHybrid, generateStoryboardHybrid, type ScriptGenerationResult,
  type HybridAdapters,
} from './hybridMediaEngine';

import { animateShot, divideText, timeShots } from './motionClips';
import { cinematicVoice } from './cinematicVoice';
import { narrate, recordedParts } from './narration';

const lipSync = /lip[ -]?sync|লিপ[ -]?সিঙ্ক|লিপ[ -]?সিংক|ঠোঁট মিলিয়ে/gi;
const action = /cinematic|সিনেম্যাটিক|live[- ]action|ai acting|ai video|অভিনয়|অভিনয়|চলাফেরা|এআই ভিডিও/gi;
export type VideoBrief = Partial<Pick<VideoProjectSpec, 'topic' | 'durationSec' | 'aspect' |
  'visualStyle' | 'outputFormat' | 'resolution' | 'voiceEngine' | 'language' | 'musicMode' | 'muteAudio' | 'enableCaptions' | 'motionMode'>>;
const numbers: Record<string, number> = {
  এক: 1, দুই: 2, তিন: 3, চার: 4, পাঁচ: 5, ছয়: 6, দশ: 10, পনেরো: 15, বিশ: 20, ত্রিশ: 30,
  চল্লিশ: 40, পঁয়তাল্লিশ: 45, ষাট: 60, ek: 1, dui: 2, tin: 3, dosh: 10, bish: 20, trish: 30,
  one: 1, two: 2, three: 3, five: 5, ten: 10, fifteen: 15, twenty: 20, thirty: 30, sixty: 60,
};
const timeUnits = /(\d+(?:\.\d+)?)\s*(minutes?|mins?|মিনিট|seconds?|secs?|s\b|সেকেন্ড)(?:ের| er)?/gi;
const style = /cartoon|কার্টুন|animated|3d animation|realistic|রিয়েলিস্টিক|রিয়েলিস্টিক|বাস্তবধর্মী|বাস্তবসম্মত/gi;
const aspectWords = /ল্যান্ডস্কেপ|ভার্টিক্যাল|পোর্ট্রেট|স্কয়ার|স্কয়ার|আড়াআড়ি|লম্বা|আড়াআড়ি|ওয়াইড|ওয়াইড/g;
const cloneWords = /(?:my|amar|নিজের|আমার)\s*(?:own\s*)?(?:voice|ভয়েস|ভয়েস|কণ্ঠ)(?:ে| diye| দিয়ে)?|(?:voice\s*clone|cloned voice|ভয়েস ক্লোন|ভয়েস ক্লোন)/gi;
const silent = /no (?:audio|sound)|silent video|নিঃশব্দ|অডিও ছাড়া/i;
const noMusic = /(?:without|no|বাদ)\s*(?:background |bg )?music|মিউজিক (?:ছাড়া|ছাড়া|বাদ)|music chara/i;
export function readVideoBrief(raw: string, previous: VideoBrief = {}) {
  const text = raw.trim().replace(/[০-৯]/g, d => String(d.charCodeAt(0) - 0x9e6))
    .replace(/(\S+)(?=\s+(?:minutes?|mins?|মিনিট|seconds?|secs?|সেকেন্ড))/gi,
      word => String(numbers[word.toLowerCase()] ?? word));
  const intent = parseVideoCommandIntent('video ' + text);
  const brief = { ...previous };
  if (intent.outputFormat || /এম\s*পি\s*(?:ফোর|4)|mp\s*4/i.test(text)) brief.outputFormat = intent.outputFormat || 'mp4';
  if (/ওয়েবএম|ওয়েবএম/i.test(text)) brief.outputFormat = 'webm';
  if (intent.resolution) brief.resolution = intent.resolution;
  if (intent.aspect) brief.aspect = intent.aspect;
  if (/লম্বা|ভার্টিক্যাল/.test(text)) brief.aspect = 'portrait';
  if (/স্কয়ার/.test(text)) brief.aspect = 'square';
  if (/আড়াআড়ি|আড়াআড়ি|ওয়াইড|ওয়াইড/.test(text)) brief.aspect = 'landscape';
  const times = Array.from(text.matchAll(timeUnits));
  if (times.length) {
    const sec = Math.round(times.reduce((sum, [, value, unit]) =>
      sum + Number(value) * (/^(?:m|ম)/i.test(unit) ? 60 : 1), 0));
    brief.durationSec = sec >= 4 && sec <= 900 ? sec : undefined;
  }
  const look = text.match(style)?.at(-1);
  if (look) brief.visualStyle = /cartoon|কার্টুন|animated|3d animation/i.test(look) ? 'pixar-3d' : 'realistic';
  if (/no subtitles|without subtitles|সাবটাইটেল ছাড়া|সাবটাইটেল ছাড়া/i.test(text)) brief.enableCaptions=false;
  else if (/subtitles|captions|সাবটাইটেল/i.test(text)) brief.enableCaptions=true;
  if (text.match(lipSync)) brief.motionMode = 'dialogue';
  else if (text.match(action)) brief.motionMode = 'action';
  else if (/slideshow|স্লাইডশো/.test(text)) brief.motionMode = 'slides';
  if (text.match(cloneWords)) brief.voiceEngine = 'local-cloned';
  if (/cloud (?:voice|tts)|ক্লাউড ভয়েস/i.test(text)) brief.voiceEngine = 'cloud-tts';
  if (/in english|ইংরেজিতে/i.test(text)) brief.language = 'en';
  if (/in bangla|বাংলায়|বাংলায়/i.test(text)) brief.language = 'bn';
  if (silent.test(text)) brief.muteAudio = true;
  if (noMusic.test(text)) brief.musicMode = 'off';
  if (/auto (?:bg|music)|অটো মিউজিক/i.test(text)) brief.musicMode = 'auto';
  if (/selected (?:bg|music)|আমার মিউজিক/i.test(text)) brief.musicMode = 'selected';
  if (!brief.topic || /(?:topic|টপিক)\s*[:=]/i.test(text)) {
    const stripped = text.replace(lipSync,' ').replace(action,' ').replace(timeUnits, ' ').replace(style, ' ').replace(aspectWords, ' ')
      .replace(cloneWords, ' ').replace(noMusic, ' ').replace(silent, ' ')
      .replace(/(?:in english|in bangla|ইংরেজিতে|বাংলায়|বাংলায়|আমার মিউজিক|অটো মিউজিক|(?:auto|selected) (?:bg|music)|cloud (?:voice|tts))/gi, ' ')
      .replace(/এম\s*পি\s*(?:ফোর|4)|ওয়েবএম|ওয়েবএম|ফরম্যাটে?|স্টাইলে?|টপিক|তৈরি|নিয়ে|নিয়ে|আমাকে|দিয়ে|বানিয়ে|বানান|উপর|সম্পর্কে|এর\s+জন্য|আরও|\b(?:topic|style|er|upor|korun|toiri|kore|and|for me)\b/gi, ' ');
    const candidate = stripped.match(/["“]([^"”]+)["”]/)?.[1] || extractVideoTopic(stripped);
    if (candidate && !/^(about|on|দিয়ে|নিয়ে|about a)$/i.test(candidate)) brief.topic = candidate.trim();
  }
  const missing = [
    !brief.topic && 'ভিডিওর বিষয় কী?',
    !brief.outputFormat && 'ফাইল MP4 নাকি WebM?',
    !brief.aspect && 'স্ক্রিন ল্যান্ডস্কেপ, পোর্ট্রেট নাকি স্কয়ার?',
    !brief.durationSec && 'দৈর্ঘ্য কত সেকেন্ড বা মিনিট (৪–৯০০ সেকেন্ড)?',
    !brief.visualStyle && 'স্টাইল কার্টুন নাকি রিয়েলিস্টিক?',
  ].filter(Boolean);
  return { brief, question: missing.join(' ') };
}

export function selectMusic(spec: VideoProjectSpec) {
  if (spec.muteAudio || spec.musicMode === 'off') return null;
  if (spec.musicMode === 'selected') {
    if (!spec.musicUrl) throw Error('আগে একটি ব্যাকগ্রাউন্ড অডিও ফাইল বেছে নিন।');
    return spec.musicUrl;
  }
  const tracks = spec.musicLibrary || [];
  if (!tracks.length) return null;
  const terms = (spec.topic || '').toLowerCase().split(/\s+/).filter(w => w.length > 2);
  return (tracks.find(track => terms.some(term => track.name.toLowerCase().includes(term))) || tracks[0]).url;
}

export async function produceVideo(
  spec: VideoProjectSpec, signal: AbortSignal, report: (stage: string, percent: number) => void,
  adapters: HybridAdapters = {},
): Promise<VideoProjectSpec> {
  const topic = (spec.topic || spec.title).trim();
  const language = spec.language || 'bn';
  const visualStyle = spec.visualStyle || 'realistic';
  spec = {...spec,visualStyle,motionMode:spec.motionMode || 'action',burnOverlayText:false,enableCaptions:spec.enableCaptions===true};
  const musicUrl = selectMusic(spec) || (!spec.muteAudio && spec.musicMode!=='off' ? adapters.defaultMusicUrl : null) || null;
  let currentProgress = 0;
  const progress = (stage:string, percent:number) => { currentProgress = percent; report(stage,percent); };
  const previousFallback = adapters.onFallback;
  adapters = {...adapters,signal,localStages:new Set(),onFallback:(engine,reason)=>{
    previousFallback?.(engine,reason);
    progress(engine+' · লোকাল AI কাজ করছে ('+reason+')',currentProgress);
  }};
  const check = () => signal.throwIfAborted();
  check();
  if (!topic) throw Error('ভিডিওর বিষয় দিন।');
  const moving = spec.motionMode === 'action' || spec.motionMode === 'dialogue';
  if (moving && visualStyle === 'motion-graphics') throw Error('For AI motion select Realistic or Cartoon.');
  if (spec.motionMode === 'dialogue' && spec.muteAudio) throw Error('Enable audio for Lip Sync.');
  if (!Number.isFinite(spec.durationSec) || spec.durationSec < 4 || spec.durationSec > 900) throw Error('Choose 4–900 seconds.');
  const recorded = spec.motionMode==='dialogue' ? spec.recordedSpeech : undefined;
  if (recorded && recorded.seconds!==spec.durationSec) throw Error('Set duration to '+recorded.seconds+' seconds to fit the recording.');
  const nextPart = recorded ? await recordedParts(recorded.url,signal) : undefined;
  const count = Math.ceil(spec.durationSec / 60);
  const custom = spec.narrationOverride?.trim();
  const sections = custom ? divideText(custom,count) : [];
  const stories: ScriptGenerationResult[] = [];
  for (let chapter=0;chapter<count;chapter++) {
    check();
    progress('গল্প ও স্ক্রিপ্ট '+(chapter+1)+'/'+count, 2+Math.round(8*chapter/count));
    const previous = stories.at(-1)?.scenes.at(-1);
    const direction = [
      count>1 && 'Write part '+(chapter+1)+' of '+count+'. Continue the same original story. Only conclude in the final part.',
      previous && 'Previous ending: '+previous.narration+' Cast and setting: '+previous.visualPrompt,
      sections[chapter] && 'Plan visuals for this supplied narration: '+sections[chapter],
      visualStyle==='pixar-3d' ? 'Use original stylized 3D animation for the visuals.' : 'Use a continuous live-action visual style.',
      spec.motionMode==='dialogue' && 'Narration must be direct dialogue only, one short line per shot. One visible speaking adult facing camera, no narrator.',
    ].filter(Boolean).join(' ');
    const result = await generateStoryboardHybrid(topic, {language,durationSec:Math.round(spec.durationSec/count),direction},adapters);
    check();
    if (result.engine === 'offline-template') throw Error('AI স্ক্রিপ্ট তৈরি হয়নি। '+result.note);
    progress((result.fallbackUsed ? 'Ollama' : 'Gemini')+' · স্ক্রিপ্ট তৈরি হয়েছে '+(chapter+1)+'/'+count,2+Math.round(8*(chapter+1)/count));
    stories.push(result);
  }
  const story = stories[0];
  const scenes = timeShots(stories.flatMap(s=>s.scenes),spec);
  if (moving && !spec.muteAudio && custom && custom.split(/\s+/).length>spec.durationSec*3) {
    throw Error('Choose more time for this narration before creating AI clips.');
  }
  const dims = getVideoDimensions(spec.resolution, spec.aspect);
  const scale = Math.min(1,1280/Math.max(dims.width,dims.height));
  const narration = custom || stories.map(s=>s.narrationScript).join(' ');
  const onVoice=(part:number,total:number)=>progress('ভয়েসওভার '+part+'/'+total,10+Math.round(10*part/total));
  const voice = spec.muteAudio || spec.motionMode==='dialogue' ? null :
    spec.motionMode==='action' && typeof OfflineAudioContext!=='undefined'
      ? await cinematicVoice(scenes,spec,signal,onVoice,adapters)
      : await narrate(narration,language,spec.voiceEngine,signal,onVoice,adapters);
  try {
    if (visualStyle!=='motion-graphics') for (const [i,scene] of scenes.entries()) {
      check();
      const label = ' '+(i+1)+'/'+scenes.length;
      const pct = 20+Math.round(73*i/scenes.length);
      progress('ছবি তৈরি হচ্ছে'+label,pct);
      const image = await generateSceneVisualHybrid(scene, {
        style:visualStyle,width:Math.round(dims.width*scale),height:Math.round(dims.height*scale),
      },adapters);
      check();
      if (!image.ok || !image.imageUrl) throw Error('ছবি তৈরি হয়নি। '+image.note);
      if (moving) {
        progress((spec.motionMode==='dialogue'?'Lip Sync':'AI acting')+label,pct);
        const part = await nextPart?.(scene.durationInFrames!/spec.fps);
        Object.assign(scene,await animateShot(scene,spec,image.imageBase64!,image.mimeType,signal,adapters,part));
        progress((scene.clipProvider==='gemini'?'Gemini Omni':'Local Wan')+label,pct);
      } else scene.imageUrl=image.imageUrl;
    }
    check();
    progress(musicUrl ? 'ব্যাকগ্রাউন্ড অডিও মিক্স হচ্ছে' : 'রেন্ডার প্রস্তুত',95);
    return {
      ...spec,title:story.title,subtitle:story.subtitle,badgeText:story.badgeText,topic,
      theme:story.theme,sourcePath:null,sourceName:null,scenes,voiceoverUrl:recorded?.url || voice,
      voiceoverBase64:null,voiceoverMimeType:undefined,musicUrl,musicBase64:null,
    };
  } catch (error) {
    for (const url of [voice,...scenes.map(s=>s.videoUrl)]) if (url?.startsWith('blob:')) URL.revokeObjectURL(url);
    throw error;
  }
}
