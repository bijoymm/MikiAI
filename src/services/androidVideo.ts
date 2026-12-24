import {Capacitor, registerPlugin} from '@capacitor/core';
import {blobToBase64} from './hybridMediaEngine';

const writer = registerPlugin<{
  begin(options: {title: string; format: 'mp4' | 'webm'}): Promise<{id: string}>;
  append(options: {id: string; data: string}): Promise<void>;
  finish(options: {id: string; publish: boolean}): Promise<{path: string}>;
}>('MikiVideoDownload');

export async function saveAndroidVideo(blob: Blob, title: string, signal: AbortSignal) {
  if (Capacitor.getPlatform() !== 'android') return null;
  const { id } = await writer.begin({title, format: blob.type.startsWith('video/mp4') ? 'mp4' : 'webm'});
  try {
    const step = 512 * 1024;
    for (let offset = 0; offset < blob.size; offset += step) {
      signal.throwIfAborted();
      await writer.append({id, data: await blobToBase64(blob.slice(offset, offset + step))});
    }
    signal.throwIfAborted();
    return (await writer.finish({id, publish:true})).path;
  } catch (error) {
    await writer.finish({id, publish:false}).catch(() => {});
    throw error;
  }
}
