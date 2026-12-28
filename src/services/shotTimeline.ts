import type {VideoScene} from './videoStudio';

// Frame boundaries are cumulative so rounding cannot change the final duration.
export function shotTimeline(scenes:VideoScene[], frames:number, fps:number) {
  const weights=scenes.map(s=>Math.max(1,s.durationInFrames || frames/scenes.length));
  const total=weights.reduce((a,b)=>a+b,0);
  let cursor=0, sum=0;
  const cuts=weights.map(w=>{
    const start=cursor;
    sum+=w;
    cursor=Math.round(frames*sum/total);
    return {start,length:cursor-start};
  });
  return cuts.map(({start,length},i)=>{
    const dissolve=(j:number)=> j<0 || j+1>=cuts.length || scenes[j].clipAudio || scenes[j+1].clipAudio
      ? 0 : Math.floor(Math.min(fps*0.32,cuts[j].length/4,cuts[j+1].length/4));
    return {start,length,fade:dissolve(i-1),playFrames:length+dissolve(i)};
  });
}

export function subtitleAt(scene:VideoScene, ratio:number) {
  const words=(scene.caption || scene.narration || '').trim().split(/\s+/);
  const size=6;
  const part=Math.floor(Math.min(.999999,Math.max(0,ratio))*Math.ceil(words.length/size));
  return words.slice(part*size,(part+1)*size).join(' ');
}
