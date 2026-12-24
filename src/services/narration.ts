import { blobToBase64, synthesizeVoiceoverHybrid, type HybridAdapters, type VoiceEnginePreference, type VideoLanguageKey } from './hybridMediaEngine';

// Keep punctuation and avoid splitting surrogate pairs or Bengali combining marks.
export function splitNarration(script: string, limit = 3000): string[] {
  if (limit < 8) throw Error('Invalid speech chunk size.');
  const pieces: string[] = [];
  let current = '';
  const flush = () => { if (current.trim()) pieces.push(current.trim()); current = ''; };
  const segments = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('bn', {granularity:'sentence'}) : null;
  const chars = segments ? new Intl.Segmenter('bn', {granularity:'grapheme'}) : null;
  for (const {segment} of segments?.segment(script) ?? [{segment:script}]) {
    if (current.length + segment.length > limit) flush();
    if (segment.length <= limit) { current += segment; continue; }
    for (const token of segment.match(/\S+\s*|\s+/gu) || []) {
      if (current.length + token.length > limit) flush();
      if (token.length <= limit) { current += token; continue; }
      for (const char of chars?.segment(token) ?? Array.from(token,segment=>({segment}))) {
        if (current.length + char.segment.length > limit) flush();
        current += char.segment;
      }
    }
  }
  flush();
  return pieces;
}

// Only repackage the decoded narration. MP3/WAV file headers cannot be joined directly.
export function narrationWave(chunks: Float32Array[], rate: number) {
  const length = chunks.reduce((total, chunk) => total + chunk.length, 0);
  const data = new DataView(new ArrayBuffer(44 + length * 2));
  const put = (offset: number, label: string) => {
    for (let i=0; i<label.length; i++) data.setUint8(offset+i,label.charCodeAt(i));
  };
  put(0, 'RIFF'); data.setUint32(4, 36 + 2 * length, true); put(8,'WAVEfmt ');
  data.setUint32(16,16,true); data.setUint16(20,1,true); data.setUint16(22,1,true);
  data.setUint32(24,rate,true); data.setUint32(28,2*rate,true);
  data.setUint16(32,2,true); data.setUint16(34,16,true);
  put(36,'data'); data.setUint32(40,2*length,true);
  let i=44;
  for (const chunk of chunks) for (const value of chunk) {
    data.setInt16(i, Math.round(Math.max(-1,Math.min(1,value))*32767), true);
    i += 2;
  }
  return data.buffer;
}

export async function narrate(script: string, language: VideoLanguageKey, voice: VoiceEnginePreference | undefined,
  signal: AbortSignal, report: (part: number, total: number) => void, adapters: HybridAdapters) {
  const chunks = splitNarration(script);
  if (!chunks.length) throw Error('No narration received. Please regenerate the script.');
  const decoder = chunks.length > 1 ? new OfflineAudioContext(1,1,24000) : null;
  const pcm: Float32Array[] = [];
  for (const [i, text] of chunks.entries()) {
    signal.throwIfAborted();
    report(i+1,chunks.length);
    const result = await synthesizeVoiceoverHybrid(text, {language, preference:voice, speed:1}, adapters);
    signal.throwIfAborted();
    if (!result.ok || !result.audioUrl) throw Error('Voice ' + (i+1) + '/' + chunks.length + ' · ' + result.note);
    if (!decoder) return result.audioUrl;
    const raw = await (await fetch(result.audioUrl,{signal})).arrayBuffer();
    const decoded = await decoder.decodeAudioData(raw);
    pcm.push(decoded.getChannelData(0));
  }
  signal.throwIfAborted();
  return URL.createObjectURL(new Blob([narrationWave(pcm,24000)],{type:'audio/wav'}));
}

// Use a user-selected performance as the conditioning signal for local Wan.
// The original complete track remains the master in the final export.
export async function recordedParts(url:string, signal:AbortSignal) {
  if (!url.startsWith('blob:')) throw Error('Select an audio file on this PC.');
  const buffer = await (await fetch(url,{signal})).arrayBuffer();
  const decoded = await new OfflineAudioContext(1,1,24000).decodeAudioData(buffer);
  const samples = decoded.getChannelData(0);
  let offset = 0;
  return async (seconds:number)=>{
    signal.throwIfAborted();
    const next = offset + Math.round(seconds*decoded.sampleRate);
    const data = samples.subarray(offset,next);
    offset = next;
    if (!data.length) throw Error('Recording is shorter than the selected duration.');
    const wav = new Blob([narrationWave([data],decoded.sampleRate)],{type:'audio/wav'});
    return blobToBase64(wav);
  };
}
