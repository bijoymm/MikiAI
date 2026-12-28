import {AbsoluteFill,Audio,Img,Video,Sequence,useCurrentFrame,useVideoConfig} from 'remotion';
import type {VideoScene,VideoThemeKey} from '../services/videoStudio';
import {shotTimeline,subtitleAt} from '../services/shotTimeline';

export interface MikiVideoCompositionProps {
  title?: string;
  subtitle?: string;
  badgeText?: string;
  theme?: VideoThemeKey;
  scenes?: VideoScene[];
  voiceoverUrl?: string | null;
  musicUrl?: string | null;
  musicVolume?: number;
  enableCaptions?: boolean;
  muteAudio?: boolean;
  [key: string]: unknown;
}

export function MikiVideoComposition({
  scenes=[],voiceoverUrl,musicUrl,musicVolume=.15,enableCaptions=false,muteAudio=false,
}:MikiVideoCompositionProps) {
  const frame=useCurrentFrame();
  const {fps,width,height,durationInFrames}=useVideoConfig();
  const cuts=shotTimeline(scenes,durationInFrames,fps);
  const active=cuts.findIndex(c=>frame<c.start+c.length);
  const shot=scenes[active];
  const cut=cuts[active];
  const text=enableCaptions && shot && (shot.videoUrl || shot.imageUrl)
    ? subtitleAt(shot,(frame-cut.start)/cut.length) : '';
  const cover={width:'100%',height:'100%',objectFit:'cover' as const};
  const speech=scenes.reduce((s,c)=>s+(c.audioDurationSec||0),0);
  return <AbsoluteFill style={{backgroundColor:'black'}}>
    {scenes.map((scene,i)=>{
      const {start,playFrames,fade}=cuts[i];
      const opacity=fade ? Math.min(1,Math.max(0,(frame-start)/fade)) : 1;
      return <Sequence key={scene.id} from={start} durationInFrames={playFrames}>
        <AbsoluteFill style={{opacity}}>
          {scene.videoUrl ? <Video src={scene.videoUrl} style={cover} muted={muteAudio || !scene.clipAudio}
            playbackRate={scene.clipDurationSec ? scene.clipDurationSec*fps/playFrames : 1}/>
            : scene.imageUrl ? <Img src={scene.imageUrl} style={cover}/> : null}
        </AbsoluteFill>
      </Sequence>;
    })}
    {!muteAudio && voiceoverUrl && <Audio src={voiceoverUrl} playbackRate={Math.max(1,speech/(durationInFrames/fps-.18))}/>}
    {!muteAudio && musicUrl && <Audio loop src={musicUrl} volume={musicVolume*Math.max(0,Math.min(1,frame/(fps*.35),(durationInFrames-frame)/(fps*.65)))}/>}
    {text && <div style={{position:'absolute',bottom:'7%',left:'5%',width:'90%',textAlign:'center',fontSize:Math.min(width,height)*.045,
      fontFamily:'sans-serif',color:'white',textShadow:'0 2px 6px black'}}>{text}</div>}
  </AbsoluteFill>;
}
