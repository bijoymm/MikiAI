import { Activity, Clapperboard, Expand, Mic, Pause, Play, Square, X } from 'lucide-react';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import type { AgentInfo, VoiceState } from '../types/miki';
import type { VideoRenderJob } from '../services/videoStudio';
import { MikiAvatar, useAvatar } from './MikiAvatar';
import { DesignPicker, type Design } from './WorkspaceDesign';

interface CoreProps {
  voiceState: VoiceState;
  primaryModel?: string;
  onActivateVoice: () => void;
  onStopSpeaking?: () => void;
  isMutedByVoice?: boolean;
  voiceGender?: 'female' | 'male';
  preview?: VoiceState;
  agents?: AgentInfo[];
  activeVideoJob?: VideoRenderJob | null;
  activeTaskLabels?: string[];
  onOpenVideoStudio?: () => void;
}
const labels = {idle:'Ready to listen', listening:'Listening', thinking:'Thinking', speaking:'Speaking'};

function VoiceOrb({voiceState, preview, onStopSpeaking, onActivateVoice, isMutedByVoice}:CoreProps) {
  const interrupt = voiceState==='speaking' && !isMutedByVoice && onStopSpeaking;
  const action = interrupt ? 'Interrupt speech' : voiceState==='idle' ? 'Start live voice' : 'Stop live voice';
  return <button type="button" className="voice-orb" onClick={interrupt || onActivateVoice}
    aria-label={action} title={action}><MikiAvatar preview={preview}/></button>;
}

export function AiCoreVisualizer(props:CoreProps) {
  const {open}=useAvatar();
  const {voiceState,primaryModel,agents,activeVideoJob:job,isMutedByVoice}=props;
  return <section className="inline-avatar">
    <div>
      <span>{primaryModel || 'MIKI AI'}</span>
      <button onClick={open} aria-label="Open fullscreen avatar" title="Open fullscreen avatar"><Expand size={17}/></button>
    </div>
    <VoiceOrb {...props}/>
    <strong>{props.preview ? 'Preview · '+labels[props.preview] : isMutedByVoice && voiceState!=='idle'?'Muted':labels[voiceState]}</strong>
    {job && ['rendering','preparing'].includes(job.status) ?
      <button onClick={props.onOpenVideoStudio}>{job.stage} · {job.progress}%</button> :
      agents && <button onClick={open}>{agents.filter(a=>a.status==='active').length} of {agents.length} agents active</button>}
  </section>;
}

// Use a viewport overlay in webviews that do not grant native fullscreen.
export function useAvatarStage() {
  const [visible,setVisible]=useState(false);
  const owned=useRef(false);
  const open=useCallback(()=>{
    setVisible(true);
    if (!document.fullscreenElement && document.fullscreenEnabled) {
      owned.current=true;
      void document.documentElement.requestFullscreen().catch(()=>{owned.current=false;});
    }
  },[]);
  const close=useCallback(()=>{
    setVisible(false);
    if (owned.current && document.fullscreenElement===document.documentElement) {
      void document.exitFullscreen().catch(()=>{});
    }
    owned.current=false;
  },[]);
  useEffect(()=>{
    if (!visible) return;
    const sync=()=>{
      if (owned.current && !document.fullscreenElement) close();
    };
    document.addEventListener('fullscreenchange',sync);
    return ()=>document.removeEventListener('fullscreenchange',sync);
  },[close,visible]);
  return {visible,open,close};
}

const Scenery=memo(function Scenery({design}:{design:Design}) {
  if (design==='Atlas') return <svg className="avatar-horizon" viewBox="0 0 1440 430" preserveAspectRatio="none" aria-hidden="true">
    <path fill="#61948a" opacity=".22" d="M0 24 Q163 178 315 115 T610 211 Q760 275 944 147 T1230 128 Q1330 167 1440 29V430H0Z"/>
    <path fill="#326354" opacity=".64" d="M0 120 Q180 42 349 204 T672 298 Q846 215 996 226 T1440 91V430H0Z"/>
    <path fill="#18443f" d="M0 175 Q200 260 305 247 T539 308 Q787 356 1062 267 T1440 202V430H0Z"/>
    <path fill="#0e302e" d="M0 201 Q210 227 356 313 Q570 414 799 341 T1112 303 Q1270 340 1440 222V430H0Z"/>
  </svg>;
  return <svg className="avatar-tide" viewBox="0 0 1440 520" preserveAspectRatio="none" fill="none" aria-hidden="true">
    {Array.from({length:28},(_,i)=><path key={i} stroke="currentColor" strokeWidth=".8" opacity={.06+.15*(i/28)}
      d={design==='Bloom'
        ? 'M-20 '+(145+i*8)+' C260 '+(70+i*14)+' 360 '+(535-i*10)+' 729 264 S1230 '+(65+i*19)+' 1460 '+(329-i*6)
        : 'M-10 '+(495-i*9)+' Q730 '+(58+i*7)+' 1450 '+(495-i*9)}/>)}
  </svg>;
});

interface StageProps extends CoreProps {
  onSelectVoiceGender: (gender: 'female' | 'male') => void;
  onExitFullscreen: () => void;
  select: (design:Design)=>void;
  protectedDialogOpen:boolean;
  transcript:string;
}

export function AvatarStage(props:StageProps) {
  const {design}=useAvatar();
  const {onExitFullscreen:close,primaryModel,voiceState,agents=[],activeTaskLabels=[],activeVideoJob:job,
    isMutedByVoice,protectedDialogOpen,voiceGender,transcript}=props;
  const [panel,setPanel]=useState(false);
  const [still,setStill]=useState(false);
  const root=useRef<HTMLDivElement>(null);
  const exit=useRef<HTMLButtonElement>(null);
  const active=voiceState!=='idle';
  const status=active && isMutedByVoice?'Muted':labels[voiceState];
  const count=agents.filter(a=>a.status==='active').length;
  const rendering=job && ['preparing','rendering'].includes(job.status);

  useEffect(()=>{
    const from=document.activeElement;
    // Android WebView and mobile browser Back should return to the workspace.
    const mobile=window.matchMedia('(max-width: 1023px), (pointer: coarse)').matches;
    if (mobile) history.pushState({...history.state,mikiView:'avatar'},'');
    window.addEventListener('popstate',close);
    return ()=>{
      window.removeEventListener('popstate',close);
      if (mobile && history.state?.mikiView==='avatar') history.back();
      if(from instanceof HTMLElement) from.focus({preventScroll:true});
    };
  },[close]);
  useEffect(()=>{
    if (protectedDialogOpen) return;
    const focusTarget=panel?root.current?.querySelector<HTMLButtonElement>('.agent-sheet button'):exit.current;
    focusTarget?.focus({preventScroll:true});
    const key=(e:KeyboardEvent)=>{
      if (e.key==='Escape') {
        e.preventDefault();
        if (panel) setPanel(false);
        else close();
      }
      if (e.key!=='Tab' || !root.current) return;
      const items=root.current.querySelectorAll<HTMLButtonElement>('button:not(:disabled)');
      const start=items[0],end=items[items.length-1];
      if (!root.current.contains(document.activeElement) || document.activeElement===(e.shiftKey?start:end)) {
        e.preventDefault();
        (e.shiftKey?end:start)?.focus();
      }
    };
    window.addEventListener('keydown',key);
    return ()=>window.removeEventListener('keydown',key);
  },[close,panel,protectedDialogOpen]);

  return <div className="avatar-stage" ref={root} role="dialog" aria-modal="true" aria-label="MIKI fullscreen avatar"
    data-still={still} aria-hidden={protectedDialogOpen} inert={protectedDialogOpen}>
    <div className="avatar-sky" aria-hidden="true"><Scenery design={design}/></div>
    <header>
      <div className="stage-brand"><img src="./brand/miki-logo-mark.png" alt=""/><div>MIKI <small>{primaryModel || 'AI Assistant'}</small></div></div>
      <DesignPicker design={design} select={props.select}/>
      <div className="stage-actions">
        <button title="Agent activity" aria-label="Agent activity" aria-expanded={panel} onClick={()=>setPanel(!panel)}>
          <Activity size={17}/><span>Agents</span>{count}
        </button>
        <button className="stage-exit" ref={exit} title="Exit fullscreen (Esc)" aria-label="Exit fullscreen" onClick={close}><X size={21}/></button>
      </div>
    </header>
    <div className="stage-center">
      <VoiceOrb {...props}/>
      <div className="stage-caption">
        <strong aria-live="polite">{status}</strong>
        {active && transcript && <p>{transcript}</p>}
        {rendering && <button onClick={props.onOpenVideoStudio}>{job.stage} · {job.progress}%</button>}
        {activeTaskLabels.length>0 && <button onClick={()=>setPanel(true)}>{activeTaskLabels.join(' · ')}</button>}
      </div>
    </div>
    <div className="stage-controls">
      <button title={still?'Resume animation':'Pause animation'} aria-label={still?'Resume animation':'Pause animation'} onClick={()=>setStill(!still)}>
        {still?<Play size={18}/>:<Pause size={18}/>}
      </button>
      <div role="group" aria-label="Voice">
        {(['female','male'] as const).map(g=><button key={g} onClick={()=>props.onSelectVoiceGender(g)}
          aria-label={g+' voice'} aria-pressed={voiceGender===g}>{g[0]}<span>{g.slice(1)}</span></button>)}
      </div>
      <button className="stage-talk" onClick={props.onActivateVoice}>
        {active?<Square size={16}/>:<Mic size={18}/>}{active?'Stop voice':'Start voice'}
      </button>
      <button title="Video Studio" aria-label="Video Studio" onClick={props.onOpenVideoStudio}><Clapperboard size={19}/></button>
    </div>
    {panel && <div className="agent-sheet">
      <div><b>Agent activity</b><button aria-label="Close activity" onClick={()=>setPanel(false)}><X size={18}/></button></div>
      {activeTaskLabels.map((label,i)=><p key={i}>{label}</p>)}
      {agents.map(agent=><article key={agent.id}>
        <div><b>{agent.name}</b><span>{agent.status}</span></div>
        <p>{agent.currentTask || agent.role}</p><small>{agent.latencyMs} ms · {agent.tasksCompleted} done</small>
      </article>)}
      {!agents.length && !activeTaskLabels.length && <p>No agent activity yet.</p>}
    </div>}
  </div>;
}
