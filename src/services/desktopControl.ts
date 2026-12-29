import type { MikiDesktopBridge } from '../types/mikiDesktop';
import type { AgentToolCallArgs, ParsedAgentResultMessage } from './agentDispatcher';
import type { VideoProjectSpec, VideoRenderJob } from './videoStudio';
import type { DownloadProgressSnapshot, UpdateStatus } from './updateSystem';

export interface LiveStatusContext {
  activeVideoJob: VideoRenderJob | null;
  videoSpec: VideoProjectSpec;
  updateStatus: UpdateStatus;
  updateProgress: DownloadProgressSnapshot | null;
  targetUpdateVersion?: string | null;
  localPcOnline: boolean;
  isElectron: boolean;
  cpuPercent: number;
  ramPercent: number;
  diskPercent: number;
}

const KNOWN_WEBSITES: Array<{ match: RegExp; url: string; label: string }> = [
  { match: /\b(youtube|yt)\b|ইউটিউব/i, url: 'https://www.youtube.com', label: 'YouTube' },
  { match: /\b(google)\b|গুগল/i, url: 'https://www.google.com', label: 'Google' },
  { match: /\b(facebook|fb)\b|ফেসবুক/i, url: 'https://www.facebook.com', label: 'Facebook' },
  { match: /\b(github)\b/i, url: 'https://github.com', label: 'GitHub' },
  { match: /\b(gmail|email|mail)\b/i, url: 'https://mail.google.com', label: 'Gmail' },
  { match: /\b(chatgpt)\b/i, url: 'https://chatgpt.com', label: 'ChatGPT' },
  { match: /\b(whatsapp)\b/i, url: 'https://web.whatsapp.com', label: 'WhatsApp Web' },
  { match: /\b(prothom\s*alo)\b|প্রথম\s*আলো/i, url: 'https://www.prothomalo.com', label: 'Prothom Alo' },
  { match: /\b(bbc\s*bangla|bbc)\b/i, url: 'https://www.bbc.com/bengali', label: 'BBC Bangla' },
];

const APP_ALIASES: Array<{ key: 'chrome' | 'edge' | 'vscode' | 'notepad' | 'explorer' | 'calc'; re: RegExp; label: string }> = [
  { key: 'chrome', re: /\b(chrome|google\s*chrome)\b|ক্রোম/i, label: 'Google Chrome' },
  { key: 'edge', re: /\b(edge|microsoft\s*edge|msedge)\b/i, label: 'Microsoft Edge' },
  { key: 'vscode', re: /\b(vs\s*code|vscode|visual\s*studio\s*code)\b/i, label: 'VS Code' },
  { key: 'notepad', re: /\b(notepad)\b|নোটপ্যাড/i, label: 'Notepad' },
  { key: 'explorer', re: /\b(file\s*explorer|explorer|my\s*computer|this\s*pc)\b|ফাইল\s*এক্সপ্লোরার/i, label: 'File Explorer' },
  { key: 'calc', re: /\b(calc|calculator)\b|ক্যালকুলেটর/i, label: 'Calculator' },
];

const SAFE_DEV_CMD_RE =
  /\b((?:git\s+(?:status|log|diff|branch|rev-parse|remote\s+-v)|docker\s+(?:ps|images|info|version)|(?:node|python|python3|npm|npx)\s+(?:--version|-v))(?:\s+[\w./:@\-=]+)*)\b/i;

function pickFolder(text: string): 'downloads' | 'documents' | 'desktop' | 'pictures' | 'videos' | 'music' {
  if (/\bdocuments?\b|ডকুমেন্ট/i.test(text)) return 'documents';
  if (/\bdesktop\b|ডেস্কটপ/i.test(text)) return 'desktop';
  if (/\bpictures?\b|\bphotos?\b|\bimages?\b|ছবি|পিকচার/i.test(text)) return 'pictures';
  if (/\bvideos?\b|ভিডিও/i.test(text)) return 'videos';
  if (/\bmusic\b|\bsongs?\b|\baudio\b|গান|মিউজিক/i.test(text)) return 'music';
  return 'downloads';
}

function normalizeHotkey(raw: string): string {
  const low = raw.toLowerCase();
  if (/ctrl\s*\+\s*c|\bcopy\b/.test(low)) return '^c';
  if (/ctrl\s*\+\s*v|\bpaste\b/.test(low)) return '^v';
  if (/ctrl\s*\+\s*a|\bselect\s*all\b/.test(low)) return '^a';
  if (/ctrl\s*\+\s*z|\bundo\b/.test(low)) return '^z';
  if (/ctrl\s*\+\s*s|\bsave\b/.test(low)) return '^s';
  if (/ctrl\s*\+\s*w|\bclose\s*tab\b/.test(low)) return '^w';
  if (/ctrl\s*\+\s*t|\bnew\s*tab\b/.test(low)) return '^t';
  if (/alt\s*\+\s*tab/.test(low)) return '%{TAB}';
  if (/alt\s*\+\s*f4/.test(low)) return '%{F4}';
  if (/\benter\b/.test(low)) return '{ENTER}';
  if (/\besc(?:ape)?\b/.test(low)) return '{ESC}';
  if (/\bbackspace\b/.test(low)) return '{BACKSPACE}';
  return raw.slice(0, 24).replace(/[^a-zA-Z0-9+^%{}]/g, '');
}

/**
 * Matches questions about live render progress, download progress,
 * update status, or PC connection state in EN, Banglish, or Bengali.
 */
export function detectLiveStatusQuery(rawText: string): boolean {
  const text = String(rawText ?? '').trim();
  if (!text) return false;
  const asksProgress =
    /\b(koto\s*(?:percent|persent|parsent|%|dur|door|tuku|khon)|how\s*(?:much|far)|progress|percent|persent|parsent|status|eta)\b|কত\s*(?:পার্সেন্ট|শতাংশ|দূর|টুকু|%)|প্রোগ্রেস|স্ট্যাটাস|কতদূর/i.test(
      text
    );
  const topicMatch =
    /\b(render|video|download|downlod|export|update|app|pc|online|offline|connect|bridge|system)\b|রেন্ডার|ভিডিও|ডাউনলোড|আপডেট|পিসি|অনলাইন|অফলাইন|কানেক্ট/i.test(
      text
    );
  if (asksProgress && topicMatch) return true;
  return /\b(is\s+pc\s+online|pc\s+online\s+ache|render\s+sesh|download\s+sesh)\b|পিসি\s*(অনলাইন|অফলাইন|কানেক্ট)|রেন্ডার\s*শেষ|ডাউনলোড\s*শেষ/i.test(
    text
  );
}

/**
 * Builds an honest, real-time Bengali status summary from live refs.
 */
export function buildLiveStatusReply(ctx: LiveStatusContext): string {
  const parts: string[] = [];

  if (ctx.activeVideoJob && ctx.activeVideoJob.status !== 'idle') {
    const job = ctx.activeVideoJob;
    const pct = Math.max(0, Math.min(100, Math.round(job.progress)));
    const label = `${job.resolution.toUpperCase()} ${job.aspect} (${job.engine})`;
    if (job.status === 'rendering' || job.status === 'preparing') {
      parts.push(`ভিডিও রেন্ডার চলছে: ${pct}% — ${label}। ধাপ: ${job.stage}`);
    } else if (job.status === 'completed') {
      parts.push(
        `ভিডিও রেন্ডার ১০০% সম্পন্ন! ${label}${job.filename ? ` — ফাইল: ${job.filename}` : ''} (Downloads ফোল্ডারে সেভ হয়েছে)।`
      );
    } else if (job.status === 'cancelled') {
      parts.push(`সর্বশেষ ভিডিও রেন্ডার (${label}) বাতিল করা হয়েছে।`);
    } else if (job.status === 'error') {
      parts.push(`ভিডিও রেন্ডার সমস্যায় পড়েছে: ${job.error || job.stage}`);
    }
  } else {
    parts.push(
      `এখন কোনো ভিডিও রেন্ডার চলছে না। বর্তমান Video Studio প্রিভিউ: ${ctx.videoSpec.resolution.toUpperCase()} ${ctx.videoSpec.aspect} (${ctx.videoSpec.durationSec}s)।`
    );
  }

  if (ctx.updateStatus === 'downloading' || ctx.updateStatus === 'verifying') {
    const pct = Math.round(ctx.updateProgress?.percent ?? 0);
    const ver = ctx.targetUpdateVersion ? ` v${ctx.targetUpdateVersion}` : '';
    if (ctx.updateProgress && ctx.updateProgress.totalBytes > 0) {
      const doneMb = (ctx.updateProgress.transferredBytes / (1024 * 1024)).toFixed(1);
      const totalMb = (ctx.updateProgress.totalBytes / (1024 * 1024)).toFixed(1);
      parts.push(`অ্যাপ আপডেট${ver} ডাউনলোড হচ্ছে: ${pct}% (${doneMb}/${totalMb} MB)।`);
    } else {
      parts.push(`অ্যাপ আপডেট${ver} ${ctx.updateStatus === 'verifying' ? 'যাচাই' : 'ডাউনলোড'} হচ্ছে: ${pct}%।`);
    }
  } else if (ctx.updateStatus === 'ready-to-install') {
    const ver = ctx.targetUpdateVersion ? ` v${ctx.targetUpdateVersion}` : '';
    parts.push(`অ্যাপ আপডেট${ver} ১০০% ডাউনলোড হয়ে প্রস্তুত! রিস্টার্ট করলেই ইনস্টল হবে।`);
  }

  if (ctx.localPcOnline) {
    parts.push(
      `PC Online (${ctx.isElectron ? 'Windows Native' : 'Bridge'}) — CPU ${ctx.cpuPercent}%, RAM ${ctx.ramPercent}%, Disk ${ctx.diskPercent}%।`
    );
  } else {
    parts.push('PC এখন Offline (Cloud Mode চালু আছে)।');
  }

  return parts.join(' ');
}

/**
 * Extracts explicit Windows desktop commands from plain text chat:
 * apps, websites, screenshots, files, organize, mouse, keyboard, volume/lock,
 * live web search, live webpage read, and safe developer commands.
 */
export function detectDirectDesktopPcCommand(rawText: string): AgentToolCallArgs | null {
  const text = String(rawText ?? '').trim();
  if (!text) return null;

  if (/\b(?:do not|don['’]t|never|no need to)\b|করো না|কোরো না/i.test(text)) return null;

  const folderTarget = text.match(/^(?:open|launch)\s+(?:the\s+)?(?:folder\s+)?["']?([c-z]:(?:[\\/][^"']*)?|(?:desktop|downloads|documents|pictures|videos|music)(?:[\\/][^"']*)?)["']?(?:\s+folder)?$/i);
  if (folderTarget) return { agent: 'system', action: 'open_folder', prompt: folderTarget[1] };

  // 1. Live webpage read
  const readVerb = /\b(read|summarize|fetch|open\s+and\s+read|poro|pore\s*dao)\b|পড়ো|পড়ে\s*দাও/i.test(text);
  const urlMatch = text.match(/https?:\/\/[^\s"'<>]+/i);
  if (readVerb && urlMatch) {
    return { agent: 'browser', action: 'read', prompt: text, url: urlMatch[0] };
  }

  // 2. Live web search
  const searchMatch = text.match(/^(?:search|google|find\s+online|live\s+search|খুঁজো|সার্চ\s*করো)\s+(?:for\s+|online\s+)?(.+)$/i)
    || text.match(/^(.+?)\s+(?:search\s*koro|live\s*search|google\s*koro|সার্চ\s*করো)$/i);
  if (searchMatch && searchMatch[1]?.trim().length >= 2) {
    return { agent: 'research', action: 'search', prompt: searchMatch[1].trim() };
  }

  // 3. Folder organize
  if (/\b(organize|organise|sort|clean\s+up|arrange|gochao|guciye\s*dao)\b|গুছাও|গোছাও|সাজাও/i.test(text) && /\b(downloads?|documents?|desktop|folder|files?)\b|ডাউনলোড|ডকুমেন্ট|ডেস্কটপ|ফোল্ডার|ফাইল/i.test(text)) {
    return { agent: 'system', action: 'organize_folder', prompt: pickFolder(text) };
  }

  // 4. Mouse / keyboard controls
  if (/\b(right\s*click)\b/i.test(text)) {
    return { agent: 'system', action: 'right_click', prompt: text };
  }
  if (/\b(double\s*click)\b/i.test(text)) {
    return { agent: 'system', action: 'double_click', prompt: text };
  }
  if (/\b(move\s+mouse|mouse\s+move)\b/i.test(text)) {
    return { agent: 'system', action: 'move_mouse', prompt: text };
  }
  if (/\b(click\s+at|mouse\s+click|left\s+click)\b/i.test(text)) {
    return { agent: 'system', action: 'click', prompt: text };
  }
  if (/\b(scroll\s+up|scroll\s+down)\b/i.test(text)) {
    return { agent: 'system', action: 'scroll', prompt: text };
  }
  const typeMatch = text.match(/^(?:type|write\s+on\s+screen|টাইপ\s*করো)\s+["'“”]?([^"'“”]{1,300})["'“”]?$/i);
  if (typeMatch) {
    return { agent: 'system', action: 'type', prompt: typeMatch[1].trim() };
  }
  if (/\b(press|hotkey|shortcut)\s+(ctrl\s*\+\s*[a-z]|alt\s*\+\s*(?:tab|f4)|enter|esc(?:ape)?|copy|paste|select\s*all|undo|save)\b/i.test(text)) {
    return { agent: 'system', action: 'hotkey', prompt: text };
  }

  // 5. PC hardware controls (volume, media, lock, minimize)
  if (/\b(volume\s*up|sound\s*barao|louder)\b|ভলিউম\s*বাড়াও/i.test(text)) {
    return { agent: 'system', action: 'pc_control', prompt: 'volume_up' };
  }
  if (/\b(volume\s*down|sound\s*komao|quieter)\b|ভলিউম\s*কমাও/i.test(text)) {
    return { agent: 'system', action: 'pc_control', prompt: 'volume_down' };
  }
  if (/\b(mute\s*pc|mute\s*volume|sound\s*mute|unmute\s*pc)\b|মিউট\s*করো/i.test(text)) {
    return { agent: 'system', action: 'pc_control', prompt: 'volume_mute' };
  }
  if (/\b(lock\s*pc|lock\s*screen|pc\s*lock)\b|পিসি\s*লক/i.test(text)) {
    return { agent: 'system', action: 'pc_control', prompt: 'lock_screen' };
  }
  if (/\b(minimize\s*all|show\s*desktop)\b/i.test(text)) {
    return { agent: 'system', action: 'pc_control', prompt: 'minimize_all' };
  }
  if (/\b(play\s*\/?\s*pause|pause\s*music|play\s*music)\b/i.test(text)) {
    return { agent: 'system', action: 'pc_control', prompt: 'media_play_pause' };
  }
  if (/\b(cancel\s+shutdown|abort\s+shutdown|stop\s+shutdown|shutdown\s+cancel|restart\s+cancel)\b|শাটডাউন\s*বাতিল/i.test(text)) {
    return { agent: 'system', action: 'pc_control', prompt: 'cancel_shutdown' };
  }
  if (/\b(shut\s*down|power\s*off|turn\s*off\s*(?:the\s*)?(?:pc|computer|laptop|system))\b|শাটডাউন|পিসি\s*বন্ধ/i.test(text)) {
    return { agent: 'system', action: 'pc_control', prompt: 'shutdown' };
  }
  if (/\b(restart\s*(?:the\s*)?(?:pc|computer|laptop|system)|reboot\s*(?:the\s*)?(?:pc|computer|laptop|system)|^restart$|^reboot$)\b|রিস্টার্ট/i.test(text)) {
    return { agent: 'system', action: 'pc_control', prompt: 'restart' };
  }
  if (/\b(sleep\s*(?:the\s*)?(?:pc|computer|laptop|system)|put\s+(?:pc|computer|laptop)\s+to\s+sleep)\b|স্লিপ\s*মোড/i.test(text)) {
    return { agent: 'system', action: 'pc_control', prompt: 'sleep' };
  }

  // 5b. Switch / focus open app window by name
  if (/\b(list\s+windows|open\s+windows|running\s+apps)\b/i.test(text)) {
    return { agent: 'system', action: 'list_windows', prompt: text };
  }
  const focusMatch =
    text.match(/\b(?:switch\s+to|focus|go\s+to\s+app|bring\s+up)\s+([a-z0-9 ._-]{2,40})$/i) ||
    text.match(/^([a-z0-9 ._-]{2,30})\s+(?:e\s*jao|te\s*jao|switch\s*koro|focus\s*koro)$/i);
  if (focusMatch && focusMatch[1]?.trim()) {
    return { agent: 'system', action: 'focus_window', prompt: focusMatch[1].trim() };
  }

  // 5c. Read PDF file
  if (/\b(read\s+pdf|open\s+pdf|pdf\s+read|pdf\s+poro)\b|পিডিএফ\s*পড়ো/i.test(text)) {
    const fileMatch = text.match(/(?:read\s+pdf|open\s+pdf|pdf\s+read|pdf\s+poro|পিডিএফ\s*পড়ো)\s+["\x27]?([^"\x27<>|]+?\.pdf)\b/i);
    return {
      agent: 'system',
      action: 'read_pdf',
      prompt: fileMatch ? `${pickFolder(text)}|${fileMatch[1].trim()}` : `${pickFolder(text)}|`,
    };
  }

  // 5d. Folder / File CRUD (create folder, delete, rename, move, copy)
  const createFolderMatch =
    text.match(/\b(?:create|make|new)\s+folder\s+["']?([^"'<>|]+?)["']?(?:\s+in\s+(downloads?|documents?|desktop|pictures?|videos?|music))?$/i) ||
    text.match(/ফোল্ডার\s*(?:বানাও|তৈরি\s*করো)\s+["']?([^"'<>|]+?)["']?$/i);
  if (createFolderMatch && createFolderMatch[1]?.trim()) {
    const targetFolder = pickFolder(createFolderMatch[2] || text);
    return { agent: 'system', action: 'create_folder', prompt: `${targetFolder}|${createFolderMatch[1].trim()}` };
  }

  const deleteMatch = text.match(/\b(?:delete|remove|trash)\s+(?:file|folder)?\s*["']?([^"'<>|]+?)["']?(?:\s+(?:from|in)\s+(downloads?|documents?|desktop|pictures?|videos?|music))?$/i);
  if (deleteMatch && deleteMatch[1]?.trim()) {
    const targetFolder = pickFolder(deleteMatch[2] || text);
    return { agent: 'system', action: 'delete_item', prompt: `${targetFolder}|${deleteMatch[1].trim()}` };
  }

  const renameMatch = text.match(/\brename\s+(?:(?:file|folder)\s+)?["']?([^"'<>|]+?)["']?\s+to\s+["']?([^"'<>|]+?)["']?(?:\s+in\s+["']?(downloads?|documents?|desktop|pictures?|videos?|music|[c-z]:)([\\/][^"'<>|]*)?["']?)?$/i);
  if (renameMatch && renameMatch[1]?.trim() && renameMatch[2]?.trim()) {
    const oldName = renameMatch[1].trim();
    const folder = renameMatch[3];
    const absoluteItem = oldName.match(/^([c-z]:[\\/].*[\\/]|[c-z]:[\\/])([^\\/]+)$/i);
    const targetFolder = absoluteItem ? absoluteItem[1]
      : folder && /^[c-z]:$/i.test(folder) ? folder + (renameMatch[4] || '\\')
      : pickFolder(folder || text) + (renameMatch[4] || '');
    return {
      agent: 'system',
      action: 'rename_item',
      prompt: `${targetFolder}|${absoluteItem?.[2] || oldName}|${renameMatch[2].trim()}`,
    };
  }

  const moveMatch = text.match(/\bmove\s+["']?([^"'<>|]+?)["']?\s+(?:from\s+(downloads?|documents?|desktop|pictures?|videos?|music)\s+)?to\s+(downloads?|documents?|desktop|pictures?|videos?|music)$/i);
  if (moveMatch && moveMatch[1]?.trim()) {
    const srcFolder = pickFolder(moveMatch[2] || 'downloads');
    const destFolder = pickFolder(moveMatch[3]);
    return {
      agent: 'system',
      action: 'move_item',
      prompt: `${srcFolder}|${moveMatch[1].trim()}|${destFolder}`,
    };
  }

  const copyMatch = text.match(/\bcopy\s+["']?([^"'<>|]+?)["']?\s+(?:from\s+(downloads?|documents?|desktop|pictures?|videos?|music)\s+)?to\s+(downloads?|documents?|desktop|pictures?|videos?|music)$/i);
  if (copyMatch && copyMatch[1]?.trim()) {
    const srcFolder = pickFolder(copyMatch[2] || 'downloads');
    const destFolder = pickFolder(copyMatch[3]);
    return {
      agent: 'system',
      action: 'copy_item',
      prompt: `${srcFolder}|${copyMatch[1].trim()}|${destFolder}`,
    };
  }

  // 6. Safe developer commands
  const devMatch = text.match(SAFE_DEV_CMD_RE);
  if (devMatch) {
    return { agent: 'system', action: 'run_command', prompt: devMatch[1].trim() };
  }

  // 7. Screenshot
  if (/\b(screenshot|screen\s*shot|capture\s*screen)\b|স্ক্রিনশট/i.test(text)) {
    return { agent: 'system', action: 'screenshot', prompt: text };
  }

  // 8. List / duplicate check files
  const wantsFolder = /\b(downloads?|documents?|desktop)\b|ডাউনলোড\s*ফোল্ডার|ডেস্কটপ|ডকুমেন্ট/i.exec(text);
  if (
    wantsFolder &&
    /\b(list|show|check|files?|duplicates?|scan)\b|ফাইল|দেখাও|খুঁজো|ডুপ্লিকেট/i.test(text)
  ) {
    const isDup = /\bduplicates?\b|ডুপ্লিকেট/i.test(text);
    return {
      agent: 'system',
      action: isDup ? 'find_duplicates' : 'list_files',
      prompt: pickFolder(wantsFolder[0]),
    };
  }

  // 9. Open apps or websites
  const openVerb = /\b(open|launch|start|run|kholo|khule\s*dao|chalu\s*koro)\b|খোলো|ওপেন|চালু/i.test(text);
  if (openVerb) {
    if (urlMatch) {
      return { agent: 'browser', action: 'open', prompt: text, url: urlMatch[0] };
    }
    const site = /\bgoogle\s+chrome\b/i.test(text) ? undefined : KNOWN_WEBSITES.find((s) => s.match.test(text));
    if (site) {
      return { agent: 'browser', action: 'open', prompt: text, url: site.url };
    }
    const app = APP_ALIASES.find((a) => a.re.test(text));
    if (app) {
      return { agent: 'system', action: 'open_app', prompt: app.key };
    }
  }

  return null;
}

/**
 * Executes Windows native PC, mouse, keyboard, live search, live read, and
 * folder-organize commands directly inside Electron (.exe) without Python.
 */
export async function executeDesktopPcCommand(
  desktop: MikiDesktopBridge,
  args: AgentToolCallArgs
): Promise<ParsedAgentResultMessage> {
  const id = `desktop-${Date.now().toString(36)}`;
  const prompt = String(args.prompt || '').trim();
  const action = String(args.action || '').toLowerCase().trim();
  const combined = `${action} ${prompt}`;

  if (action === 'open_folder' && desktop.openFolder) {
    const result = await desktop.openFolder(prompt);
    return { id, ok: result.ok, agent: 'system', modelUsed: 'Windows File Manager', output: result.output };
  }

  if (args.agent === 'coding') {
    const result = await desktop.engines?.localOllamaGenerate({ model: 'qwen2.5:14b', prompt });
    if (!result?.ok || !result.text) throw new Error('Local coding model unavailable.');
    return { id, ok: true, agent: 'coding', modelUsed: result.model || 'Ollama', output: result.text };
  }

  // 1. Live Web Search (Electron main process fetch — zero CORS!)
  if (
    (args.agent === 'research' || action === 'search' || action === 'live_search') &&
    typeof desktop.liveSearch === 'function'
  ) {
    const query = prompt.replace(/^(search|find|google|live\s+search)\s+(for\s+)?/i, '').trim();
    const res = await desktop.liveSearch(query || prompt);
    return {
      id,
      ok: res.ok,
      agent: args.agent === 'browser' ? 'browser' : 'research',
      modelUsed: 'Windows Live Search',
      output: res.output,
    };
  }

  // 2. Live Webpage Read (SSRF-safe fetch inside Electron main process)
  if (
    (action === 'read' || action === 'live_read') &&
    typeof desktop.liveRead === 'function'
  ) {
    const targetUrl = args.url || prompt.match(/https?:\/\/[^\s"'<>]+/i)?.[0] || '';
    if (targetUrl) {
      const res = await desktop.liveRead(targetUrl);
      return {
        id,
        ok: res.ok,
        agent: 'browser',
        modelUsed: 'Windows Live Reader',
        output: res.output,
      };
    }
  }

  // 3. Browser open external URL or Chrome/Edge
  if (args.agent === 'browser') {
    if (action === 'close' || /\bclose\b|বন্ধ/i.test(combined)) {
      return {
        id,
        ok: false,
        agent: 'browser',
        modelUsed: 'Windows Native (.exe)',
        output: 'নিরাপদ কারণে চালু ব্রাউজার ফোর্স-ক্লোজ করা হয় না। ওয়েবসাইট ওপেন বা live read করতে বলুন।',
      };
    }
    const explicitUrl =
      args.url && /^https?:\/\//i.test(args.url)
        ? args.url
        : prompt.match(/https?:\/\/[^\s"'<>]+/i)?.[0];
    const knownSite = KNOWN_WEBSITES.find((s) => s.match.test(combined));
    const targetUrl = explicitUrl || knownSite?.url;

    const chromeControl = /\bedge\b/i.test(combined) ? undefined : desktop.browserControl;
    if (targetUrl && (chromeControl || desktop.openExternal)) {
      const res = chromeControl
        ? await chromeControl({ action: 'open_url', url: targetUrl })
        : await desktop.openExternal!(targetUrl);
      return {
        id,
        ok: res.ok,
        agent: 'browser',
        modelUsed: 'Windows Native (.exe)',
        output: res.ok
          ? `বস, ${knownSite?.label || targetUrl} আপনার ব্রাউজারে ওপেন করা হয়েছে।`
          : res.output,
      };
    }
    const res = await desktop.openAllowedApp(/\bedge\b/i.test(combined) ? 'edge' : 'chrome');
    return {
      id,
      ok: res.ok,
      agent: 'browser',
      modelUsed: 'Windows Native (.exe)',
      output: res.ok ? 'ব্রাউজার চালু করা হয়েছে।' : res.output,
    };
  }

  // 4. Folder Organize
  if (action === 'organize_folder') {
    if (typeof desktop.organizeFolder === 'function') {
      const folder = pickFolder(combined);
      const res = await desktop.organizeFolder(folder);
      return { id, ok: res.ok, agent: 'system', modelUsed: 'Windows Organizer', output: res.output };
    }
  }

  // 5. Mouse & Keyboard control
  if (action === 'click' || action === 'right_click' || action === 'double_click' || action === 'move_mouse') {
    const coords = prompt.match(/(\d{1,4})\s*[,x\s]\s*(\d{1,4})/);
    const x = coords ? Number(coords[1]) : 0;
    const y = coords ? Number(coords[2]) : 0;
    const guiAct = action === 'move_mouse' ? 'move' : action;
    const res = await desktop.guiAction({ action: guiAct, x, y });
    return {
      id,
      ok: res.ok,
      agent: 'system',
      modelUsed: 'Windows Mouse Control',
      output: res.ok ? `Mouse ${guiAct.replace('_', ' ')}${coords ? ` (${x}, ${y})` : ''} সম্পন্ন।` : res.output,
    };
  }
  if (action === 'scroll') {
    const isUp = /\bup\b|উপরে/i.test(combined);
    const res = await desktop.guiAction({ action: 'scroll', delta: isUp ? 360 : -360 });
    return {
      id,
      ok: res.ok,
      agent: 'system',
      modelUsed: 'Windows Mouse Control',
      output: res.ok ? `Scrolled ${isUp ? 'up' : 'down'}.` : res.output,
    };
  }
  if (action === 'type') {
    const res = await desktop.guiAction({ action: 'type', text: prompt });
    return {
      id,
      ok: res.ok,
      agent: 'system',
      modelUsed: 'Windows Keyboard Control',
      output: res.ok ? `টাইপ করা হয়েছে: "${prompt.slice(0, 60)}"` : res.output,
    };
  }
  if (action === 'hotkey') {
    const keys = normalizeHotkey(prompt);
    const res = await desktop.guiAction({ action: 'hotkey', keys });
    return {
      id,
      ok: res.ok,
      agent: 'system',
      modelUsed: 'Windows Keyboard Control',
      output: res.ok ? `Hotkey পাঠানো হয়েছে (${keys})।` : res.output,
    };
  }

  // 6. PC Hardware Controls (volume, media, lock, minimize)
  if (action === 'pc_control' && typeof desktop.pcControl === 'function') {
    const allowed = [
      'volume_up',
      'volume_down',
      'volume_mute',
      'media_play_pause',
      'media_next',
      'media_prev',
      'lock_screen',
      'minimize_all',
      'shutdown',
      'restart',
      'cancel_shutdown',
      'sleep',
    ] as const;
    const ctrl = allowed.find((k) => k === prompt);
    if (ctrl) {
      const res = await desktop.pcControl(ctrl);
      return { id, ok: res.ok, agent: 'system', modelUsed: 'Windows PC Control', output: res.output };
    }
  }

  // 6b. Window listing & switching by app/title
  if (action === 'list_windows' && typeof desktop.listWindows === 'function') {
    const res = await desktop.listWindows();
    return { id, ok: res.ok, agent: 'system', modelUsed: 'Windows Switcher', output: res.output };
  }
  if (action === 'focus_window' && typeof desktop.focusWindow === 'function') {
    const res = await desktop.focusWindow(prompt);
    return { id, ok: res.ok, agent: 'system', modelUsed: 'Windows Switcher', output: res.output };
  }

  // 6c. PDF Read
  if (action === 'read_pdf' && typeof desktop.readPdfFile === 'function') {
    const [folderRaw, filename] = prompt.split('|');
    const folder = pickFolder(folderRaw || 'downloads');
    const res = await desktop.readPdfFile(folder, filename?.trim() || undefined);
    return { id, ok: res.ok, agent: 'system', modelUsed: 'Windows PDF Reader', output: res.output };
  }

  // 6d. Folder / File CRUD
  if (action === 'create_folder' && typeof desktop.createFolder === 'function') {
    const [folderRaw, rel] = prompt.split('|');
    const res = await desktop.createFolder(pickFolder(folderRaw || 'desktop'), (rel || '').trim());
    return { id, ok: res.ok, agent: 'system', modelUsed: 'Windows File Manager', output: res.output };
  }
  if (action === 'delete_item' && typeof desktop.deleteItem === 'function') {
    const [folderRaw, rel] = prompt.split('|');
    const res = await desktop.deleteItem(pickFolder(folderRaw || 'downloads'), (rel || '').trim());
    return { id, ok: res.ok, agent: 'system', modelUsed: 'Windows File Manager', output: res.output };
  }
  if (action === 'rename_item' && typeof desktop.renameItem === 'function') {
    const [folderRaw, oldName, newName] = prompt.split('|');
    const res = await desktop.renameItem(
      folderRaw?.trim() || 'downloads',
      (oldName || '').trim(),
      (newName || '').trim()
    );
    return { id, ok: res.ok, agent: 'system', modelUsed: 'Windows File Manager', output: res.output };
  }
  if (action === 'move_item' && typeof desktop.moveItem === 'function') {
    const [srcFolderRaw, srcName, destFolderRaw] = prompt.split('|');
    const res = await desktop.moveItem(
      pickFolder(srcFolderRaw || 'downloads'),
      (srcName || '').trim(),
      pickFolder(destFolderRaw || 'documents')
    );
    return { id, ok: res.ok, agent: 'system', modelUsed: 'Windows File Manager', output: res.output };
  }
  if (action === 'copy_item' && typeof desktop.copyItem === 'function') {
    const [srcFolderRaw, srcName, destFolderRaw] = prompt.split('|');
    const res = await desktop.copyItem(
      pickFolder(srcFolderRaw || 'downloads'),
      (srcName || '').trim(),
      pickFolder(destFolderRaw || 'documents')
    );
    return { id, ok: res.ok, agent: 'system', modelUsed: 'Windows File Manager', output: res.output };
  }

  // 7. Screenshot
  if (action === 'screenshot') {
    const shot = await desktop.captureScreenBase64();
    const kb = shot.base64 ? Math.round((shot.base64.length * 3) / 4 / 1024) : 0;
    return {
      id,
      ok: Boolean(shot.ok),
      agent: 'system',
      modelUsed: 'Windows Native (.exe)',
      output: shot.ok
        ? `স্ক্রিনশট নেওয়া হয়েছে (${shot.mimeType || 'image/jpeg'}, ${kb} KB)।`
        : shot.error || 'স্ক্রিনশট নেওয়া যায়নি।',
    };
  }

  // 8. Duplicate scan / list files
  if (action === 'find_duplicates') {
    const res = await desktop.findDuplicateFiles(pickFolder(combined));
    return { id, ok: res.ok, agent: 'system', modelUsed: 'Windows Native (.exe)', output: res.output };
  }
  if (action === 'list_files') {
    const res = await desktop.listUserFiles(pickFolder(combined));
    const entries = Array.isArray(res.data?.entries)
      ? (res.data.entries as Array<{ name: string; type: string }>)
          .slice(0, 12)
          .map((e) => e.name)
          .join(', ')
      : '';
    return {
      id,
      ok: res.ok,
      agent: 'system',
      modelUsed: 'Windows Native (.exe)',
      output: entries ? `${res.output} উদাহরণ: ${entries}` : res.output,
    };
  }

  // 9. Safe dev command
  const devCmd = action === 'run_command' ? prompt : undefined;
  if (devCmd) {
    const res = await desktop.runAllowedCommand(devCmd.trim());
    return { id, ok: res.ok, agent: 'system', modelUsed: 'Windows Native (.exe)', output: res.output };
  }

  // 10. Allowed Windows app launch
  const appAlias = APP_ALIASES.find((a) => a.re.test(combined));
  if (action === 'open_app') {
    const key = appAlias?.key || prompt.toLowerCase();
    const res = await desktop.openAllowedApp(key);
    return {
      id,
      ok: res.ok,
      agent: 'system',
      modelUsed: 'Windows Native (.exe)',
      output: res.ok ? `বস, ${appAlias?.label || key} ওপেন করা হয়েছে।` : res.output,
    };
  }

  if (!['status', 'telemetry', 'monitor', 'get_telemetry'].includes(action)) {
    return { id, ok: false, agent: args.agent, modelUsed: 'Windows Native (.exe)', output: 'Unsupported desktop action: ' + action };
  }
  const snap = await desktop.getTelemetry();
  return {
    id,
    ok: true,
    agent: 'system',
    modelUsed: 'Windows Native (.exe)',
    output: `PC (${snap.hostname}) Online! CPU ${snap.cpuPercent}%, RAM ${snap.ramPercent}%, Disk ${snap.diskPercent}%। সরাসরি চালাতে পারবেন: Apps, Websites, Mouse/Keyboard, Volume/Lock, Live Search, Live Read, Screenshot, File List, Duplicate Scan, Folder Organize, এবং git/docker/node স্ট্যাটাস।`,
  };
}
