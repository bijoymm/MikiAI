import { clipPlayback } from './clipPlayback';
import type { VideoProjectSpec } from './videoStudio';

// Route both tracks to the recorder only. HTMLMediaElement preserves speech pitch.
export async function prepareVideoAudio(spec: VideoProjectSpec, stream: MediaStream, signal: AbortSignal) {
  const tracks: HTMLAudioElement[] = [];
  const ctx = !spec.muteAudio && (spec.voiceoverUrl || spec.musicUrl || spec.scenes?.some(s=>s.clipAudio)) ? new AudioContext() : null;
  const clips = clipPlayback(spec,ctx,signal);
  const dispose = () => {
    clips.dispose();
    signal.removeEventListener('abort', dispose);
    for (const audio of tracks) {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    }
    if (ctx && ctx.state !== 'closed') void ctx.close();
  };
  try {
    await clips.prepare();
    if (!ctx) return {start: async () => {}, dispose,activate:clips.activate};
    signal.throwIfAborted();
    const out = ctx.createMediaStreamDestination();
    const mix = clips.mix!;
    mix.connect(out);
    const music = ctx.createGain();
    music.connect(mix);
    for (const [url, isMusic] of [[spec.voiceoverUrl, false], [spec.musicUrl, true]] as const) {
      if (!url) continue;
      if (!/^(data:audio\/|blob:)/i.test(url)) throw Error('Choose a local audio track.');
      const audio = new Audio();
      tracks.push(audio);
      audio.preload = 'auto';
      audio.loop = isMusic;
      audio.preservesPitch = true;
      ctx.createMediaElementSource(audio).connect(isMusic ? music : mix);
      await new Promise<void>((resolve, reject) => {
        const done = (error?: Error) => {
          clearTimeout(timeout);
          audio.onloadedmetadata = audio.onerror = null;
          signal.removeEventListener('abort', cancel);
          if (error) reject(error); else resolve();
        };
        const cancel = () => done(Error('Cancelled'));
        const timeout = setTimeout(() => done(Error('Audio loading timed out')), 20000);
        signal.addEventListener('abort', cancel, {once: true});
        audio.onloadedmetadata = () => done();
        audio.onerror = () => done(Error('Could not decode ' + (isMusic ? 'background audio' : 'narration')));
        audio.src = url;
      });
      if (!isMusic && Number.isFinite(audio.duration)) {
        const rate = spec.recordedSpeech?.url === url ? 1 : audio.duration / (spec.durationSec - 0.18);
        if (rate > 1.5) throw Error('Narration is too long. Increase the duration or shorten the script.');
        audio.playbackRate = Math.max(0.9, rate);
      }
    }
    signal.throwIfAborted();
    signal.addEventListener('abort', dispose, { once: true });
    stream.addTrack(out.stream.getAudioTracks()[0]);
    return {
      dispose, activate:clips.activate,
      async start() {
        signal.throwIfAborted();
        if (ctx.state === 'suspended') {
          await Promise.race([ctx.resume(), new Promise((_, reject) =>
            setTimeout(() => reject(Error('Allow audio playback and retry rendering.')), 4000))]);
        }
        const t = ctx.currentTime;
        const level = Math.min(0.6, Math.max(0, spec.musicVolume ?? 0.15));
        music.gain.setValueAtTime(0, t);
        music.gain.linearRampToValueAtTime(level, t + 0.35);
        music.gain.setValueAtTime(level, t + spec.durationSec - 0.65);
        music.gain.linearRampToValueAtTime(0, t + spec.durationSec - 0.04);
        await Promise.all(tracks.map(track => track.play()));
      },
    };
  } catch (err) {
    dispose();
    throw err;
  }
}
