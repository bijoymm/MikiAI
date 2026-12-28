'use strict';
// The bundled Windows FFmpeg predates xfade. Fade incoming alpha over a
// continuing outgoing shot. Keep the audio timeline independent of overlaps.
async function cinemaArgs(input, {fps,width,height,duration,mute}, write) {
  const {clips,voice,music,musicVolume}=input;
  const args=['-filter_complex_threads','2'], filters=[];
  if(!Array.isArray(clips)||!clips.length||clips.length>12) throw Error('Invalid shot count');
  let cursor=0, size=0;
  for(const [i,c] of clips.entries()){
    const {start,length,playFrames,fade,seconds,bytes}=c;
    if(![start,length,playFrames,fade].every(Number.isSafeInteger) || start!==cursor || length<1 ||
      playFrames<length || playFrames>length+fps || fade<0 || fade>fps ||
      !Number.isFinite(seconds) || seconds<=0 || seconds>60 || !(bytes instanceof Uint8Array) ||
      Buffer.from(bytes.subarray(4,8)).toString()!=='ftyp' || (size+=bytes.length)>160*1024*1024)
      throw Error('Invalid cinematic shot');
    cursor+=length;
    const file=await write(bytes,i+'.mp4');
    args.push('-threads','2','-protocol_whitelist','file','-f','mov','-i',file);
    const scale='scale='+width+':'+height+':force_original_aspect_ratio=increase,crop='+width+':'+height+',setsar=1';
    const retime='settb=AVTB,setpts=(PTS-STARTPTS)*'+(playFrames/fps/seconds).toFixed(8)+',fps='+fps;
    const pad='tpad=stop_mode=clone:stop_duration='+duration+',trim=end_frame='+(i?playFrames:Math.round(duration*fps));
    const alpha=fade?',format=yuva420p,fade=in:0:'+fade+':alpha=1':'';
    filters.push('['+i+':v]'+retime+','+scale+','+pad+alpha+',setpts=PTS-STARTPTS+'+start+'/'+fps+'/TB[v'+i+']');
    // The incoming PTS already determines the start. An enable expression
    // delays the framesync filter a second time on the bundled FFmpeg.
    if(i)filters.push('[v'+(i-1)+(i===1?'':'mix')+'][v'+i+']overlay=eof_action=repeat[v'+i+'mix]');
  }
  if(cursor!==Math.round(duration*fps))throw Error('Incorrect shot length');
  let audioIndex=clips.length;
  const mix=[];
  for(const [name,data] of [['voice',voice],['music',music]]){
    if(!data||mute)continue;
    if(!(data instanceof Uint8Array)||data.length<=44||data.length>70*1024*1024||
      Buffer.from(data.subarray(0,4)).toString()!=='RIFF')throw Error('Invalid audio');
    const bg=name==='music';
    if(bg)args.push('-stream_loop','-1');
    args.push('-f','wav','-i',await write(data,name+'.wav'));
    const volume=Number.isFinite(musicVolume)?Math.min(.6,Math.max(0,musicVolume)):.15;
    const effects=bg ? 'volume='+volume+',afade=t=in:d=0.35,afade=t=out:st='+(duration-.65)+':d=0.6' :
      'atempo='+Math.min(1.5,Math.max(1,(data.length-44)/48000/(duration-.18))).toFixed(6);
    filters.push('['+(audioIndex++)+':a]'+effects+',apad,atrim=duration='+duration+'['+name+']');
    mix.push('['+name+']');
  }
  if(mix.length===2)filters.push('[voice][music]amix=inputs=2:duration=longest:dropout_transition=0,volume=2,alimiter=limit=0.96[a]');
  args.push('-filter_complex',filters.join(';'),'-map',clips.length===1?'[v0]':'[v'+(clips.length-1)+'mix]','-t',String(duration));
  if(mix.length)args.push('-map',mix.length===2?'[a]':mix[0],'-c:a','aac','-b:a','192k','-ac','2');
  else args.push('-an');
  return args;
}
module.exports={cinemaArgs};
