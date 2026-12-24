'use strict';
const {randomUUID, randomInt} = require('node:crypto');
const endpoint = 'http://127.0.0.1:8188';
const modelFiles = speaking => ({
  diffusion_models: speaking ? 'wan2.2_s2v_14B_fp8_scaled.safetensors' : 'wan2.2_ti2v_5B_fp16.safetensors',
  text_encoders:'umt5_xxl_fp8_e4m3fn_scaled.safetensors',
  vae: speaking ? 'wan_2.1_vae.safetensors' : 'wan2.2_vae.safetensors',
  ...(speaking ? {audio_encoders:'wav2vec2_large_english_fp16.safetensors'} : {}),
});

function makeWorkflow({image,audio,portrait,prompt,seconds}) {
  const files = modelFiles(!!audio);
  const fps = audio ? 16 : 24;
  const node = (class_type,inputs)=>({class_type,inputs});
  const size = {width:portrait?352:640,height:portrait?640:352,length:fps*seconds+1,batch_size:1,vae:['6',0]};
  return {
    1:node('LoadImage',{image}),
    2:node('UNETLoader',{unet_name:files.diffusion_models,weight_dtype:'default'}),
    3:node('CLIPLoader',{clip_name:files.text_encoders,type:'wan',device:'cpu'}),
    4:node('CLIPTextEncode',{text:prompt,clip:['3',0]}),
    5:node('CLIPTextEncode',{text:'static frame, distorted mouth, jitter, extra limbs, low quality, captions, logos, nudity',clip:['3',0]}),
    6:node('VAELoader',{vae_name:files.vae}),
    7:node('ModelSamplingSD3',{model:['2',0],shift:audio?8:5}),
    ...(audio ? {
      8:node('LoadAudio',{audio}),
      9:node('AudioEncoderLoader',{audio_encoder_name:files.audio_encoders}),
      10:node('AudioEncoderEncode',{audio_encoder:['9',0],audio:['8',0]}),
      11:node('WanSoundImageToVideo',{...size,ref_image:['1',0],positive:['4',0],negative:['5',0],audio_encoder_output:['10',0]}),
    } : {11:node('Wan22ImageToVideoLatent',{...size,start_image:['1',0]})}),
    12:node('KSampler',{seed:randomInt(1,2147483640),model:['7',0],positive:audio?['11',0]:['4',0],
      negative:audio?['11',1]:['5',0],latent_image:['11',audio?2:0],steps:20,cfg:5,sampler_name:'uni_pc',scheduler:'simple',denoise:1}),
    13:node('VAEDecodeTiled',{samples:['12',0],vae:['6',0],tile_size:256,overlap:64,temporal_size:16,temporal_overlap:4}),
    14:node('CreateVideo',{images:['13',0],fps,bit_depth:'auto',...(audio?{audio:['8',0]}:{})}),
    15:node('SaveVideo',{video:['14',0],filename_prefix:'video/MIKI',format:'mp4','format.codec':'h264'}),
  };
}

async function request(route,options={}) {
  const res = await fetch(endpoint+route,{...options,redirect:'error',signal:AbortSignal.timeout(60000)});
  if (!res.ok) {
    const err = await res.json().catch(()=>({}));
    throw Error('ComfyUI '+res.status+' '+(err?.error?.message || route.split('?')[0]));
  }
  return res;
}
async function upload(data,mime) {
  const ext = {'image/png':'png','image/jpeg':'jpg','image/webp':'webp','audio/wav':'wav'}[mime];
  if (!ext || typeof data!=='string' || data.length>16000000 || !/^[\w+/]+=*$/.test(data)) throw Error('Invalid input media.');
  const bytes = Buffer.from(data,'base64');
  if (ext==='wav' && bytes.toString('ascii',8,12)!=='WAVE') throw Error('Wan requires WAV speech.');
  const body = new FormData();
  body.append('image', new Blob([bytes],{type:mime}),'miki-'+randomUUID()+'.'+ext);
  const file = await (await request('/upload/image',{method:'POST',body})).json();
  if (!file.name) throw Error('ComfyUI upload failed.');
  return file.name;
}
async function wanStatus() {
  const kinds = ['diffusion_models','text_encoders','vae','audio_encoders'];
  const all = await Promise.all(kinds.map(async kind => (await request('/models/'+kind)).json()));
  const has = speaking => Object.entries(modelFiles(speaking)).every(([kind,file])=>all[kinds.indexOf(kind)].includes(file));
  return {action:has(false), dialogue:has(true)};
}
async function localComfyVideo(payload) {
  try {
    const {prompt,seconds,portrait,imageBase64,mimeType,audioBase64} = payload;
    if (!Number.isInteger(seconds) || seconds<3 || seconds>15 || typeof prompt!=='string' || prompt.length>2400) throw Error('Invalid shot.');
    for (const [kind,name] of Object.entries(modelFiles(!!audioBase64))) {
      const choices = await (await request('/models/'+kind)).json();
      if (!choices.includes(name)) throw Error('ComfyUI missing '+name+'. Finish the Wan downloads and restart ComfyUI.');
    }
    const image = await upload(imageBase64,mimeType);
    const audio = audioBase64 ? await upload(audioBase64,'audio/wav') : undefined;
    const graph = makeWorkflow({prompt,seconds,portrait,image,audio});
    const submit = await request('/prompt',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({prompt:graph})});
    const id = (await submit.json()).prompt_id;
    if (!id) throw Error('Wan job was rejected.');
    const until = Date.now()+3*3600000;
    while (Date.now()<until) {
      await new Promise(resolve=>setTimeout(resolve,3000));
      const history = await (await request('/history/'+encodeURIComponent(id))).json();
      const item = history[id];
      if (!item) continue;
      if (item.status?.status_str==='error') throw Error('Wan failed. Check ComfyUI memory and workflow details.');
      const out = item.outputs?.['15'];
      const file = Object.values(out || {}).flat().find(f=>f?.filename?.endsWith('.mp4'));
      if (!file) throw Error('ComfyUI returned no MP4.');
      const qs = new URLSearchParams({filename:file.filename,subfolder:file.subfolder || '',type:'output'});
      const result = await request('/view?'+qs);
      if (Number(result.headers.get('content-length'))>100000000) throw Error('Wan shot exceeds 100 MB.');
      return {ok:true,videoBase64:Buffer.from(await result.arrayBuffer()).toString('base64')};
    }
    throw Error('Wan timed out. Inspect the queue in ComfyUI.');
  } catch (e) {
    return {ok:false,error:e.message==='fetch failed'?'Start ComfyUI on 127.0.0.1:8188.':e.message};
  }
}
module.exports={makeWorkflow,localComfyVideo,wanStatus};
