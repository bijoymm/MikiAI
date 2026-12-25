import { AvatarButton, MikiAvatar } from './MikiAvatar';
import { useState } from 'react';
import { ArrowUp, ArrowUpRight, AudioLines, ChevronRight, Clapperboard, ListChecks, MessageSquare, Mic, Monitor, Square, type LucideIcon } from 'lucide-react';
import type { IntelligenceLog, NavSection, SystemTelemetry, VoiceState } from '../types/miki';

const designs = ['Bloom','Atlas','Pulse'] as const;
export type Design = typeof designs[number];
export function savedDesign():Design {
  const saved = localStorage.getItem('miki.design');
  return designs.find(d=>d===saved) || 'Bloom';
}

export function DesignPicker({design,select}:{design:Design; select:(d:Design)=>void}) {
  return <div className="design-picker" role="group" aria-label="Workspace design">
    {designs.map(d=><button key={d} data-name={d} aria-pressed={design===d}
      onClick={()=>{localStorage.setItem('miki.design',d);select(d);}}>
      <MikiAvatar variant={d} small/>{d}
    </button>)}
  </div>;
}

export function DesignBar({design,select,detailed,toggle}:{
  design:Design; select:(d:Design)=>void; detailed:boolean; toggle?():void;
}) {
  return <div className="design-bar">
    <DesignPicker design={design} select={select}/>
    {toggle ? <button className="detail-toggle" onClick={toggle}>{detailed?'Home':'Details'} <ChevronRight size={13}/></button>
      : <AvatarButton/>}
  </div>;
}

interface Props {
  remoteStatus?:string;
  design:Design; telemetry:SystemTelemetry; online:boolean; logs:IntelligenceLog[];
  voice:VoiceState; toggleMic:()=>void; send:(message:string)=>void; navigate:(section:NavSection)=>void;
  tasks:number; recent?:string; job?:string;
}
export function WorkspaceHome({design,remoteStatus,telemetry,online,logs,voice,toggleMic,send,navigate,tasks,recent,job}:Props) {
  const [input,setInput]=useState('');
  const active=voice!=='idle';
  const links: [NavSection,LucideIcon,string,string][]=[
    ['video-studio',Clapperboard,'Video Studio',job || 'Story, acting & lip sync'],
    ['conversations',MessageSquare,'Conversations','Continue a chat'],
    ['tasks',ListChecks,'Tasks',recent || tasks+' open'],
    ['ai-core',AudioLines,'AI Core','Voice & models'],
  ];
  const hour = new Date().getHours();
  return <div className="work-home">
    <section className="work-hero">
      <AvatarButton hero/>
      <div className="work-intro">
        <span className="work-tag">MIKI AI &nbsp; / &nbsp; Command Center</span>
        <h1>{design==='Bloom'?'What shall we create?':design==='Atlas'?'Good '+(hour<12?'morning':hour<18?'afternoon':'evening')+'.':'System overview'}</h1>
        <button className="voice-trigger" onClick={toggleMic}>
          {active?<Square size={16}/>:<Mic size={18}/>}
          {active?voice+' · Stop':'Start live voice'}
        </button>
      </div>
      <form className="work-ask" onSubmit={e=>{e.preventDefault();if(input.trim()){send(input.trim());setInput('');}}}>
        <input value={input} onChange={e=>setInput(e.target.value)} aria-label="Ask MIKI" placeholder="Ask MIKI or describe a video…"/>
        <button disabled={!input.trim()} aria-label="Send command"><ArrowUp size={19}/></button>
      </form>
    </section>
    <div className="work-shortcuts">{links.map(([id,Icon,label,note])=>
      <button key={id} onClick={()=>navigate(id)}>
        <span><Icon size={20}/></span><div><strong>{label}</strong><small>{note}</small></div><ArrowUpRight size={16}/>
      </button>)}</div>
    <section className="work-machine">
      <h2><Monitor size={17}/> PC status <small>{online?'Connected':'Offline'}</small></h2>
      {remoteStatus && <p role="status" className="pc-link-status">{remoteStatus}</p>}
      {([['CPU',telemetry.cpuPercent],['Memory',telemetry.ramPercent],['GPU',telemetry.gpuUtilPercent]] as const).map(([name,value])=>
        <div key={name}><span>{name}</span><progress value={online?value:0} max={100}/><b>{online?Math.round(value)+'%':'—'}</b></div>)}
    </section>
    <section className="work-recent">
      <h2>Recent activity</h2>
      {logs.slice(0,3).map(log=><p key={log.id}><b>{log.source}</b><span title={log.message}>{log.message}</span><time>{log.timestamp}</time></p>)}
      {!logs.length && <small>Your latest commands will appear here.</small>}
    </section>
  </div>;
}
