import { createContext, memo, useContext, useId } from 'react';
import { Expand } from 'lucide-react';
import type { Design } from './WorkspaceDesign';
import type { VoiceState } from '../types/miki';

export const AvatarContext = createContext<{
  design: Design;
  state: VoiceState;
  muted: boolean;
  level: number;
  open: () => void;
}>({design:'Bloom', state:'idle', muted:false, level:0, open:()=>{}});

export function useAvatar() {
  return useContext(AvatarContext);
}

// Static paths stay mounted during voice input. Only their wrapper reacts to audio.
const Artwork = memo(function Artwork({design, small}: {design:Design; small:boolean}) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const ink = (name:string) => 'url(#'+id+name+')';
  const bloom = design === 'Bloom';
  const atlas = design === 'Atlas';
  const light = bloom ? '#ce8dff' : atlas ? '#ffbb78' : '#31ffd1';
  return <svg viewBox="-175 -175 350 350" className="avatar-art" aria-hidden="true">
    <defs>
      <radialGradient id={id+'aura'}>
        <stop stopColor={light} stopOpacity=".48"/><stop offset=".55" stopColor={light} stopOpacity=".13"/>
        <stop offset="1" stopColor={light} stopOpacity="0"/>
      </radialGradient>
      <linearGradient id={id+'silk'} x1="0" x2="1" y1="0" y2="1">
        <stop stopColor="#fff0fc"/><stop offset=".26" stopColor="#fbb8ef"/>
        <stop offset=".57" stopColor="#c6a5ff"/><stop offset="1" stopColor="#777aff"/>
      </linearGradient>
      <linearGradient id={id+'sky'} x1="0" x2="0" y1="0" y2="1">
        <stop stopColor="#7eadaa"/><stop offset=".32" stopColor="#ffe2b4"/><stop offset=".59" stopColor="#ffaf79"/>
        <stop offset=".6" stopColor="#94c0a8"/><stop offset="1" stopColor="#104642"/>
      </linearGradient>
      <clipPath id={id+'disc'}><circle r="147"/></clipPath>
    </defs>
    <circle r="192" fill={ink('aura')}/>
    {bloom ? <>
      <g className="avatar-spin" fill="none" stroke={ink('silk')} strokeWidth={small ? 5 : 1.05}>
        {Array.from({length:small ? 18 : 54}, (_,n)=>{
          const i = small ? n*3 : n;
          return <ellipse key={i} rx={146-i*.85} ry={42+i*.38}
            transform={'rotate('+(i*3.33)+') translate('+(Math.sin(i*.23)*29)+',0)'}
            opacity={small ? .94 : .44+.56*i/54}/>;
        })}
      </g>
      {!small && <g fill="none" stroke="#ffd9ff">
        <circle r="29" opacity=".6" strokeWidth=".7"/><circle r="34" opacity=".34" strokeWidth=".6" strokeDasharray="1 3"/>
      </g>}
      <circle className="avatar-pearl" r={small ? 18 : 8} fill="#fff2ff"/>
    </> : atlas ? <>
      <g clipPath={ink('disc')}>
        <circle r="148" fill={ink('sky')}/>
        <circle cy="-39" r="54" fill="#fff1b7" className="avatar-sun"/>
        <path fill="#bb9671" d="M-155 -23L-99 -46L-50 -15L-25 -27L3 -8L48 -24L74 -13L124 -47L160 -16V32H-155Z"/>
        <path fill="#70937e" d="M-160 -40Q-109 -33 -65 -4T15 8Q64 -28 110 -28T160 -52V35H-160Z"/>
        <path fill="#316c61" d="M-155 -13Q-118 -25 -67 11L-3 34L-155 39ZM155 -31Q105 -14 76 5L16 34H155Z"/>
        <path fill="#185347" d="M-160 2L-62 32L-35 42H-159ZM155 -13L105 17L42 38H155Z"/>
        <g strokeLinecap="round" className="avatar-ripples">
          {Array.from({length:small ? 6 : 24},(_,i)=>{
            const w = 7+Math.cos(i*5)*6+(23-i)*.78;
            return <path key={i} d={'M'+(-w+Math.sin(i*4)*5)+' '+(37+i*4)+'h'+w*2}
              stroke="#ffe3ae" strokeWidth={small ? 4 : 1.9} opacity={.94-i*.033}/>;
          })}
        </g>
        <path fill="#113d37" d="M-160 36Q-121 47 -60 51L-102 59L-51 72L-160 75ZM160 51L60 72L120 77L-10 108L-160 73V155H160Z"/>
        <g stroke="#24423a" strokeWidth="2.2" strokeLinecap="round" fill="none">
          <path d="M-93 -66q10 0 15 7q4 -10 14 -11M-61 -85q7 0 11 5q4 -7 11 -8M58 -60q8 0 11 6q3 -8 10 -9"/>
        </g>
      </g>
      <circle r="149" fill="none" stroke="#ffdb9b" strokeWidth={small ? 7 : 1.4}/>
      {!small && <circle r="156" fill="none" stroke="#fddda9" opacity=".4" strokeDasharray="1 3"/>}
    </> : <>
      <g fill="none" stroke="#53ffd9">
        <circle r="140" strokeOpacity=".5" strokeWidth={small ? 8 : 1}/>
        <circle className="avatar-spin" r="149" strokeDasharray="1 4" strokeWidth="6"/>
        <circle className="avatar-spin" r="124" strokeDasharray="60 40 1 21 6 65" strokeWidth={small ? 7 : 2}/>
        {!small && [38,69,102].map(r=><circle key={r} r={r} strokeOpacity=".24" strokeDasharray="2 3"/>)}
        {!small && <g strokeOpacity=".36" strokeDasharray="2 4"><path d="M-140 0H140M0 -140V140M-99 -99L99 99M-99 99L99 -99"/></g>}
      </g>
      <g fill="#77ffda" className="avatar-signal">
        {Array.from({length:small ? 15 : 41},(_,i)=>{
          const x=(i-(small?7:20))*(small?14:5.5);
          const h=4+69*Math.exp(-x*x/4500)*(.18+.82*Math.cos(x*.084)**4);
          return <rect key={i} x={x-(small?4.5:1.45)} y={-h} width={small?9:2.9} height={h*2} rx="2"/>;
        })}
      </g>
    </>}
  </svg>;
});

export function MikiAvatar({small=false, variant, preview}: {small?:boolean; variant?:Design; preview?:VoiceState}) {
  const {design,state,level,muted}=useAvatar();
  const current=variant || design;
  const playing=!small && !muted && state==='speaking';
  return <span className={'miki-avatar'+(small?' is-mini':'')} data-art={current}
    data-voice={preview ?? (muted?'idle':state)} aria-hidden="true"
    style={playing?{transform:'scale('+(1+Math.min(1,Math.max(0,level))*.1)+')'}:undefined}>
    <Artwork design={current} small={small}/>
  </span>;
}

export function AvatarButton({hero=false}: {hero?:boolean}) {
  const {open,design}=useAvatar();
  return <button type="button" className={hero?'hero-avatar':'mini-avatar-button'} onClick={open}
    aria-label={'Open '+design+' avatar fullscreen'} title="Open fullscreen avatar" aria-haspopup="dialog">
    <MikiAvatar small={!hero}/>
    {hero && <span className="expand-avatar"><Expand size={16}/></span>}
  </button>;
}
