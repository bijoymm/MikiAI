import { useState } from 'react';
import { ArrowUp, ArrowUpRight, AudioLines, ChevronRight, Clapperboard, ListChecks, MessageSquare, Mic, Monitor, Square, type LucideIcon } from 'lucide-react';
import type { IntelligenceLog, NavSection, SystemTelemetry, VoiceState } from '../types/miki';

const designs = ['Bloom','Atlas','Pulse'] as const;
export type Design = typeof designs[number];
export function savedDesign():Design {
  const saved = localStorage.getItem('miki.design');
  return designs.find(d=>d===saved) || 'Bloom';
}

export function DesignBar({design,select,detailed,toggle}:{
  design:Design; select:(d:Design)=>void; detailed:boolean; toggle?():void;
}) {
  return <div className="design-bar">
    <div role="group" aria-label="Workspace design">
      {designs.map(d=><button key={d} data-name={d} aria-pressed={design===d}
        onClick={()=>{localStorage.setItem('miki.design',d);select(d);}}>
        <i/>{d}
      </button>)}
    </div>
    {toggle && <button className="detail-toggle" onClick={toggle}>{detailed?'Home':'Details'} <ChevronRight size={13}/></button>}
  </div>;
}

function Signature({design}:{design:Design}) {
  return <svg className="signature" viewBox="0 0 530 300" aria-hidden="true">
    <defs>
      <linearGradient id="petal" x1="0" x2="1" y1="0" y2="1">
        <stop stopColor="#fccef7"/><stop offset=".44" stopColor="#c7a3ff"/><stop offset="1" stopColor="#797aff"/>
      </linearGradient>
      <radialGradient id="light"><stop stopColor="#d5aaff" stopOpacity=".4"/><stop offset="1" stopColor="#786bea" stopOpacity="0"/></radialGradient>
    </defs>
    {design==='Bloom'?<g transform="translate(304,150)">
      <circle r="210" fill="url(#light)"/>
      {Array.from({length:54},(_,i)=><ellipse key={i} rx={146-i*.85} ry={42+i*.38}
        transform={'rotate('+(i*3.33)+') translate('+(Math.sin(i*.23)*29)+',0)'} fill="none" stroke="url(#petal)" strokeWidth="1.1" opacity={.38+.6*i/54}/>)}
      <circle r="8" fill="#ffe1fd"/><circle r="29" stroke="#ffd9ff" opacity=".52" fill="none"/>
    </g>: design==='Atlas'?<g>
      <circle cx="312" cy="143" r="104" fill="#efaf78"/>
      {Array.from({length:18},(_,i)=><path key={i} stroke="#bb7651" opacity=".27" d={'M210 '+(140+i*6)+'h202'}/>)}
      <path d="M-30 235 Q120 88 230 160 T550 135 V311 H-30Z" fill="#98b8a1"/>
      <path d="M-30 268 C130 262 305 86 550 191 V310 H-30Z" fill="#498371"/>
      <path d="M-30 310 Q84 193 254 239 T550 198 V320 H-30Z" fill="#174e44"/>
      <path d="M340 234q-48-28 1-37q48-14 23-24q78 17-4 38q-25 7 30 31Z" fill="#f9e2b7"/>
      <path d="M108 81q20-7 29 8q12-21 32-20 M176 51q11-4 18 5q9-12 21-11" fill="none" stroke="#235548" strokeWidth="3"/>
    </g>:<g fill="none" stroke="currentColor" transform="translate(315 150)">
      {Array.from({length:8},(_,i)=><circle key={i} r={i*18+14} opacity={i%2?.36:.17} strokeDasharray={i%2?'3 5':'none'}/>)}
      <path d="M-180 0H180 M0-146V146 M-92-92L92 92M-92 92L92-92" opacity=".35"/>
      <circle r="112" strokeDasharray="120 9 30 50 84 30 12 50" strokeWidth="4"/>
      <path d="M-135 0h70l10-9 8 9h13l11-34 12 73 13-107 12 120 9-69 10 35 8-18h18l8-10 10 10h62" strokeWidth="3" strokeLinejoin="round"/>
    </g>}
  </svg>;
}

interface Props {
  design:Design; telemetry:SystemTelemetry; online:boolean; logs:IntelligenceLog[];
  voice:VoiceState; toggleMic:()=>void; send:(message:string)=>void; navigate:(section:NavSection)=>void;
  tasks:number; recent?:string; job?:string;
}
export function WorkspaceHome({design,telemetry,online,logs,voice,toggleMic,send,navigate,tasks,recent,job}:Props) {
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
      <Signature design={design}/>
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
