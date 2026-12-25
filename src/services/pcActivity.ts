import type { VideoRenderJob } from './videoStudio';
import { isDeviceHeartbeatFresh, type DeviceHeartbeatRow } from './deviceBridge';
import { PC_DEVICE_LABELS, type PcDeviceId } from './mikiBridge';

const pc = /(?:\b(?:pc|computer|laptop|desktop|windows)(?:te|e|r)?\b|পিসি|পি\s*সি|কম্পিউটার|ল্যাপটপ|ডেস্কটপ)/i;
const apps = /(?:\b(?:apps?|programs?|processes|windows|software|tasks?|jobs?)\b|অ্যাপ|প্রোগ্রাম|সফটও[য়য়]+্যার|টাস্ক|উইন্ডো)/i;
const live = /(?:\b(?:running|working|active|currently|doing|chol\w*|calte\w*|calche|chalu|khola|kortes\w*|korch\w*)\b|চলছে|চলতেছে|চলতেসে|চালু|খোলা|করছে|করছো|করছিস|রান হচ্ছে)/i;
const question = /(?:\b(?:what|which|list|show|tell|ki|k[iy]ki|kon|konta|bolo|dekhao)\b|কী|কি|কোন|দেখাও|বলো|জানাও|\?)/i;

export function isPcActivityQuery(text:string) {
  if (/\b(?:stop|close|kill|shutdown|launch|install|make|create|banaw|banao)\b|বন্ধ কর|বানাও|তৈরি কর/i.test(text)) return false;
  if (/^\s*(?:please\s+)?open\s+(?!windows\b)/i.test(text)) return false;
  const target = pc.test(text) || apps.test(text);
  if (target && (live.test(text) || /\bopen\b/i.test(text)) &&
    (question.test(text) || /\brunning apps?\b|list windows|open windows/i.test(text))) return true;
  return pc.test(text) && /(?:\bkaj\b|কাজ|activity|activities|status|স্ট্যাটাস)/i.test(text) && question.test(text);
}

export function wantsPcStatus(text:string, desktop:boolean, localVideo:boolean) {
  return isPcActivityQuery(text) || (!desktop && (pc.test(text) ||
    (!localVideo && /video|render|export|ভিডিও|রেন্ডার|এক্সপোর্ট/i.test(text))));
}

const stageLabels = {
  ollama:'Ollama দিয়ে স্ক্রিপ্ট লেখা', script:'গল্প ও স্ক্রিপ্ট লেখা', voice:'ভয়েসওভার',
  image:'ছবি তৈরি', comfy:'ComfyUI দিয়ে ছবি তৈরি', motion:'AI ভিডিও তৈরি',
  sync:'লিপ সিঙ্ক', render:'ভিডিও রেন্ডার', prep:'ভিডিও প্রস্তুতি',
};
function phase(job:VideoRenderJob):keyof typeof stageLabels {
  const s = job.stage;
  if (job.status==='rendering') return 'render';
  if (/ollama/i.test(s)) return 'ollama';
  if (/voice|ভয়েস|ভয়েস/i.test(s)) return 'voice';
  if (/comfyui/i.test(s)) return 'comfy';
  if (/lip sync/i.test(s)) return 'sync';
  if (/acting|wan|omni/i.test(s)) return 'motion';
  if (/ছবি/i.test(s)) return 'image';
  if (/script|স্ক্রিপ্ট/i.test(s)) return 'script';
  return 'prep';
}

function appNames(input:unknown) {
  if (!Array.isArray(input)) return undefined;
  return Array.from(new Set(input.filter((name):name is string =>
    typeof name === 'string' && /^[\p{L}\p{N}_.+ -]{1,42}$/u.test(name) && !/^miki ai assistant$/i.test(name)
  ))).slice(0,16);
}

// Only send process names and bounded work categories. Never include titles,
// scripts, output paths, user prompts, or raw errors in a heartbeat.
export function pcActivity(input:{
  locked:boolean; windows?:unknown; video:VideoRenderJob|null; tasks:{id:string}[];
  update:string; percent?:number;
}) {
  if (input.locked) return {locked:true};
  const {video, tasks, windows} = input;
  return {
    locked:false,
    apps:appNames(Array.isArray(windows) ? windows.map(w=>w?.ProcessName) : undefined),
    video:video && video.status!=='idle' ? {
      status:video.status,percent:Math.round(video.progress),phase:phase(video),
    } : undefined,
    chats:tasks.filter(t=>t.id.startsWith('chat-')).length,
    agents:tasks.filter(t=>t.id.startsWith('voice-')).length,
    download:input.update==='downloading' ? Math.round(input.percent || 0) : undefined,
  };
}

function pct(value:unknown) {
  return typeof value==='number' && Number.isFinite(value) ? Math.min(100,Math.max(0,Math.round(value)))+'%' : '—';
}

export function pcActivityReply(device:PcDeviceId, hb?:DeviceHeartbeatRow, now=Date.now()) {
  const name = PC_DEVICE_LABELS[device];
  if (hb?.deviceId!==device || !isDeviceHeartbeatFresh(hb.lastSeenAt,now)) {
    return name+' থেকে সাম্প্রতিক তথ্য পাইনি। Windows অ্যাপে একই অ্যাকাউন্ট দিয়ে লগইন করে সংযোগ দেখুন।';
  }
  const data = hb.telemetry;
  const info = data?.activity as ReturnType<typeof pcActivity> | undefined;
  const age = Math.max(0,Math.round((now-Date.parse(hb.lastSeenAt))/1000));
  const lines = [name+' অনলাইন। '+age+' সেকেন্ড আগের তথ্য।'];
  if (!info || typeof info.locked!=='boolean') {
    lines.push('চলমান কাজের তথ্য আসেনি। Windows অ্যাপটি আপডেট করুন।');
  } else if (info.locked) {
    return name+' অনলাইন। কাজ দেখতে PC-তে MIKI-এর কমান্ড PIN আনলক করুন।';
  } else {
    const job = info.video;
    if (job?.status==='preparing' || job?.status==='rendering') {
      const label = Object.hasOwn(stageLabels,job.phase) ? stageLabels[job.phase] : 'ভিডিও';
      lines.push(label+' চলছে, '+pct(job.percent)+'।');
    } else if (job?.status==='completed') lines.push('সর্বশেষ ভিডিও তৈরি ও সেভ হয়েছে।');
    else if (job?.status==='error') lines.push('সর্বশেষ ভিডিওর কাজ ব্যর্থ হয়েছে।');
    else if (job?.status==='cancelled') lines.push('ভিডিওর কাজ বাতিল হয়েছে।');
    else lines.push('এখন MIKI-তে ভিডিও তৈরি চলছে না।');
    if (typeof info.download==='number') lines.push('অ্যাপ আপডেট ডাউনলোড '+pct(info.download)+'।');
    if (Number.isInteger(info.chats) && info.chats) lines.push(info.chats+'টি চ্যাটের উত্তর তৈরি হচ্ছে।');
    if (Number.isInteger(info.agents) && info.agents) lines.push(info.agents+'টি এজেন্টের কাজ চলছে।');
    const names = appNames(info.apps);
    lines.push(names?.length ? 'খোলা অ্যাপের মধ্যে আছে '+names.join(', ')+'।' :
      names ? 'অন্য কোনো খোলা অ্যাপ পাওয়া যায়নি।' : 'খোলা অ্যাপের তালিকা পাওয়া যায়নি।');
  }
  lines.push('CPU '+pct(data?.cpuPercent)+', RAM '+pct(data?.ramPercent)+', GPU '+pct(data?.gpuUtilPercent)+'।');
  return lines.join(' ');
}
