import {
  BookOpen,
  Bot,
  CalendarDays,
  CheckSquare,
  ChevronDown,
  Moon,
  PanelLeftClose,
  Check,
  Cpu,
  Database,
  Film,
  FolderOpen,
  GitBranch,
  LayoutDashboard,
  MessageSquareText,
  Mic,
  MicOff,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { MikiAvatar, useAvatar } from './MikiAvatar';
import { QUICK_COMMANDS } from '../data/seedData';
import type { LlmProvider, MikiQuickCommand, NavSection, VoiceState } from '../types/miki';
import { NAV_ITEMS } from '../utils/mikiLogic';

interface SidebarProps {
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  voiceState: VoiceState;
  onToggleVoice: () => void;
  focusMode: boolean;
  onToggleFocusMode: () => void;
  openTaskCount: number;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
  isMutedByVoice?: boolean;
  providers?: LlmProvider[];
  onSelectPrimaryProvider?: (id: string) => void;
  onRunQuickCommand?: (command: MikiQuickCommand) => void;
  lastQuickCommandId?: string | null;
  localPcOnline?: boolean;
}

const SECTION_ICONS: Record<NavSection, typeof LayoutDashboard> = {
  'command-center': LayoutDashboard,
  'ai-core': Cpu,
  agents: Bot,
  tasks: CheckSquare,
  calendar: CalendarDays,
  memory: Database,
  conversations: MessageSquareText,
  'knowledge-base': BookOpen,
  'tools-skills': Wrench,
  workflows: GitBranch,
  'video-studio': Film,
};

const CMD_ICONS: Record<MikiQuickCommand['id'], typeof ShieldCheck> = {
  'security-audit': ShieldCheck,
  'sync-drive': RefreshCw,
  'open-folder': FolderOpen,
  'daily-summary': Sparkles,
};

const groups: [string,NavSection[]][] = [
  ['Workspace',['command-center','conversations','video-studio']],
  ['Organize',['tasks','calendar','memory','knowledge-base']],
  ['Intelligence',['ai-core','agents','workflows','tools-skills']],
];

export function Sidebar({
  activeSection,
  onSelectSection,
  voiceState,
  onToggleVoice,
  focusMode,
  onToggleFocusMode,
  openTaskCount,
  mobileOpen = false,
  onCloseMobile,
  isMutedByVoice = false,
  providers = [],
  onSelectPrimaryProvider,
  onRunQuickCommand,
  lastQuickCommandId = null,
  localPcOnline = false,
}: SidebarProps) {
  const isVoiceActive = voiceState !== 'idle';
  const [submenu,setSubmenu] = useState<'quick'|'models'|null>(null);
  const {open,design} = useAvatar();
  const [compact,setCompact]=useState(()=>localStorage.getItem('miki.rail')==='compact');
  const rail=useRef<HTMLElement>(null);
  const timer=useRef<number | undefined>(undefined);
  const slim=compact && !mobileOpen;
  const cancelHide=()=>window.clearTimeout(timer.current);
  const resizeRail=(next:boolean)=>{
    cancelHide();
    setSubmenu(null);
    setCompact(next);
    localStorage.setItem('miki.rail',next?'compact':'full');
  };
  const close=()=>{
    setSubmenu(null);
    if (mobileOpen) onCloseMobile?.();
    else resizeRail(true);
  };
  const leave=()=>{
    cancelHide();
    if (!mobileOpen && !slim) timer.current=window.setTimeout(()=>{
      if (!rail.current?.matches(':hover') && !rail.current?.querySelector(':focus-visible')) resizeRail(true);
    },450);
  };
  useEffect(()=>{
    setSubmenu(null);
    return cancelHide;
  },[mobileOpen,activeSection]);
  useEffect(()=>{
    if (mobileOpen || slim) return;
    const outside=(event:Event)=>{
      if (!rail.current?.contains(event.target as Node)) resizeRail(true);
    };
    const escape=(event:KeyboardEvent)=>{
      if (event.key==='Escape') {
        resizeRail(true);
        rail.current?.querySelector<HTMLButtonElement>('.rail-brand button')?.focus();
      }
    };
    document.addEventListener('pointerdown',outside);
    document.addEventListener('focusin',outside);
    document.addEventListener('keydown',escape);
    return ()=>{
      cancelHide();
      document.removeEventListener('pointerdown',outside);
      document.removeEventListener('focusin',outside);
      document.removeEventListener('keydown',escape);
    };
  },[slim,mobileOpen]);
  useEffect(()=>{
    if(!mobileOpen) return;
    const from=document.activeElement;
    rail.current?.querySelector<HTMLButtonElement>('.rail-close')?.focus();
    const key=(e:KeyboardEvent)=>{
      if (e.key==='Escape') onCloseMobile?.();
      if (e.key==='Tab' && rail.current) {
        const items=rail.current.querySelectorAll<HTMLButtonElement>('button:not(:disabled)');
        const first=items[0],last=items[items.length-1];
        if(document.activeElement===(e.shiftKey?first:last)){
          e.preventDefault();
          (e.shiftKey?last:first)?.focus();
        }
      }
    };
    const large=window.matchMedia('(min-width:1024px)');
    const resize=()=>{if(large.matches) onCloseMobile?.();};
    large.addEventListener('change',resize);
    window.addEventListener('keydown',key);
    return ()=>{
      window.removeEventListener('keydown',key);
      large.removeEventListener('change',resize);
      if (from instanceof HTMLElement) from.focus({preventScroll:true});
    };
  },[mobileOpen,onCloseMobile]);

  const disclosure=(title:string,Icon:typeof Zap,name:'quick'|'models')=>
    <button className="rail-link" title={title} aria-label={title} aria-expanded={!slim && submenu===name}
      onClick={e=>{
        if (slim) resizeRail(false);
        setSubmenu(submenu===name ? null : name);
        const button=e.currentTarget;
        requestAnimationFrame(()=>{
          if(button.nextElementSibling?.classList.contains('rail-options')) button.nextElementSibling.scrollIntoView({block:'nearest'});
        });
      }}>
      <Icon/><span>{title}</span><ChevronDown className="rail-arrow"/>
    </button>;

  return <>
    {mobileOpen && <div className="rail-backdrop" onClick={close}/>}
    <aside className="app-rail" data-open={mobileOpen} data-slim={slim} ref={rail}
      onMouseEnter={cancelHide} onMouseLeave={leave}
      role={mobileOpen?'dialog':undefined} aria-modal={mobileOpen || undefined} aria-label="MIKI navigation">
      <div className="rail-brand">
        {!slim && <><img src="./brand/miki-logo-mark.png" alt=""/><strong>MIKI <span>AI</span></strong></>}
        {mobileOpen ? <button className="rail-close" aria-label="Close navigation" onClick={close}><X/></button> :
          <button aria-label={slim?'Expand sidebar':'Collapse sidebar'} title={slim?'Expand sidebar':'Collapse sidebar'} onClick={()=>resizeRail(!compact)}>
            {slim?<img src="./brand/miki-logo-mark.png" alt="MIKI"/>:<PanelLeftClose/>}
          </button>}
      </div>
      <nav aria-label="Main navigation">
        {groups.map(([label,items])=><div className="rail-group" key={label}>
          <h2><span>{label}</span></h2>
          {items.map(id=>{
            const Icon=SECTION_ICONS[id];
            const title=NAV_ITEMS.find(item=>item.id===id)!.label;
            return <button key={id} className="rail-link" title={title} aria-label={title}
              aria-current={activeSection===id?'page':undefined}
              onClick={()=>{onSelectSection(id);close();}}>
              <Icon/><span>{title}</span>
              {id==='tasks' && openTaskCount>0 && <b>{openTaskCount}</b>}
            </button>;
          })}
        </div>)}
        <div className="rail-extras">
          {onRunQuickCommand && disclosure('Quick commands',Zap,'quick')}
          {!slim && submenu==='quick' && onRunQuickCommand && <div className="rail-options">
            {QUICK_COMMANDS.map(cmd=>{
              const Icon=CMD_ICONS[cmd.id];
              const disabled=Boolean(cmd.requiresLocalPc && !localPcOnline);
              return <button key={cmd.id} disabled={disabled} title={disabled?'Connect a PC first':cmd.subtitle}
                onClick={()=>{close();onRunQuickCommand(cmd);}}>
                <Icon/><span>{cmd.label}{disabled && <small>PC offline</small>}</span>
                {lastQuickCommandId===cmd.id && <Check/>}
              </button>;
            })}
          </div>}
          {onSelectPrimaryProvider && providers.length>0 && disclosure('AI models',Sparkles,'models')}
          {!slim && submenu==='models' && onSelectPrimaryProvider && <div className="rail-options">
            {providers.map(p=><button key={p.id} aria-pressed={p.isPrimary}
              title={p.name+' · '+(p.roleLabel || p.host)+' · '+p.status}
              onClick={()=>{close();onSelectPrimaryProvider(p.id);}}>
              <i data-status={p.status}/><span>{p.name}<small>{p.roleLabel || p.host}</small></span>
              {p.isPrimary && <Check/>}
            </button>)}
          </div>}
        </div>
      </nav>
      <div className="rail-bottom">
        <button className="rail-link" title="Focus mode" aria-label="Focus mode" aria-pressed={focusMode} onClick={()=>{onToggleFocusMode();close();}}>
          <Moon/><span>Focus mode</span><i/>
        </button>
        <div className="rail-profile">
          <button title="Open fullscreen avatar" aria-label="Open fullscreen avatar" onClick={()=>{close();open();}}>
            <MikiAvatar small/>
            <div><strong>{design}</strong><small>{isVoiceActive ? isMutedByVoice?'Muted':voiceState : 'View fullscreen'}</small></div>
          </button>
          <button aria-label={isVoiceActive?'Stop voice':'Start voice'} title={isVoiceActive?'Stop voice':'Start voice'}
            aria-pressed={isVoiceActive} onClick={()=>{close();onToggleVoice();}}>
            {isVoiceActive ? <MicOff/> : <Mic/>}
          </button>
        </div>
      </div>
    </aside>
  </>;
}
