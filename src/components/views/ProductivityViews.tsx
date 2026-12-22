import { Check, CheckCircle2, Circle, Copy, Download, Eye, Mail, Plus, Send, Trash2, X } from 'lucide-react';
import { FormEvent, useState } from 'react';
import { buildEmlDraft } from '../../services/mailDraft';
import type {
  CalendarEvent,
  ConversationMessage,
  MemoryEntry,
  MemoryGrowthPoint,
  TaskItem,
} from '../../types/miki';
import { downloadCodeSnippet, parseMessageSegments } from '../../utils/codeBlocks';
import { filterTasks } from '../../utils/mikiLogic';
import { MemoryInsights } from '../MemoryInsights';

interface TasksViewProps {
  tasks: TaskItem[];
  onToggleTask: (id: string) => void;
  onAddTask: (task: Omit<TaskItem, 'id' | 'completed'>) => void;
  onDeleteTask: (id: string) => void;
}

export function TasksView({
  tasks,
  onToggleTask,
  onAddTask,
  onDeleteTask,
}: TasksViewProps) {
  const [filter, setFilter] = useState<'all' | 'active' | 'completed'>('all');
  const [query, setQuery] = useState('');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Operations');
  const [priority, setPriority] = useState<'high' | 'medium' | 'low'>('medium');
  const [error, setError] = useState('');

  const visible = filterTasks(tasks, filter, query);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError('Enter a task title first.');
      return;
    }
    setError('');
    onAddTask({
      title: title.trim(),
      category,
      priority,
      dueTime: '17:00',
      assignedAgent: 'Task Agent',
    });
    setTitle('');
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-slate-100">Tasks Queue</h2>
          <p className="mt-1 text-sm text-slate-400">
            Track operator and agent tasks across priorities.
          </p>
        </div>
        <span className="font-mono text-xs tabular-nums text-sky-300">
          {tasks.filter((t) => !t.completed).length} open · {tasks.filter((t) => t.completed).length} done
        </span>
      </div>

      {/* Add Task Form */}
      <form
        onSubmit={handleSubmit}
        className="miki-panel rounded-2xl p-4 flex flex-col md:flex-row gap-3 items-stretch md:items-end"
      >
        <div className="flex-1">
          <label htmlFor="new-task-title" className="block text-xs font-medium text-slate-300 mb-1">
            New task
          </label>
          <input
            id="new-task-title"
            type="text"
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              if (error) setError('');
            }}
            placeholder="e.g. Review Gemini Live latency logs"
            className="w-full rounded-xl border border-sky-400/22 bg-[#060D1A]/80 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-400/60 focus:outline-none"
          />
          {error ? <p className="mt-1 text-xs text-amber-300">{error}</p> : null}
        </div>
        <div className="w-full md:w-36">
          <label htmlFor="new-task-category" className="block text-xs font-medium text-slate-300 mb-1">
            Category
          </label>
          <select
            id="new-task-category"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="w-full rounded-xl border border-sky-400/22 bg-[#060D1A]/80 px-3 py-2.5 text-sm text-slate-100 focus:border-sky-400/60 focus:outline-none"
          >
            <option>Operations</option>
            <option>Security</option>
            <option>Engineering</option>
            <option>Content</option>
            <option>Memory</option>
          </select>
        </div>
        <div className="w-full md:w-32">
          <label htmlFor="new-task-priority" className="block text-xs font-medium text-slate-300 mb-1">
            Priority
          </label>
          <select
            id="new-task-priority"
            value={priority}
            onChange={(e) => setPriority(e.target.value as 'high' | 'medium' | 'low')}
            className="w-full rounded-xl border border-sky-400/22 bg-[#060D1A]/80 px-3 py-2.5 text-sm text-slate-100 focus:border-sky-400/60 focus:outline-none"
          >
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
        </div>
        <button
          type="submit"
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-sky-400 px-4 py-2.5 text-sm font-semibold text-[#060D1A] transition-colors hover:bg-sky-300 whitespace-nowrap"
        >
          <Plus className="h-4 w-4" />
          Add Task
        </button>
      </form>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 rounded-xl border border-sky-400/18 bg-[#0A1324] p-1">
          {(['all', 'active', 'completed'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setFilter(tab)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium capitalize transition-colors ${
                filter === tab
                  ? 'bg-sky-400/20 text-sky-200'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
        <input
          type="text"
          aria-label="Filter tasks"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filter tasks..."
          className="w-full sm:w-64 rounded-xl border border-sky-400/20 bg-[#0A1324]/90 px-3.5 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-400/60 focus:outline-none"
        />
      </div>

      {/* Task List */}
      <div className="miki-panel rounded-2xl divide-y divide-sky-400/12">
        {visible.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-400">
            No tasks match your current filter.
          </div>
        ) : (
          visible.map((task) => (
            <div
              key={task.id}
              className="flex items-center justify-between gap-3 p-4 hover:bg-sky-400/5 transition-colors"
            >
              <button
                type="button"
                onClick={() => onToggleTask(task.id)}
                className="flex items-center gap-3 min-w-0 flex-1 text-left"
              >
                {task.completed ? (
                  <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-400" />
                ) : (
                  <Circle className="h-5 w-5 shrink-0 text-slate-500" />
                )}
                <div className="min-w-0">
                  <div
                    className={`text-sm font-medium truncate ${
                      task.completed ? 'text-slate-400 line-through' : 'text-slate-100'
                    }`}
                  >
                    {task.title}
                  </div>
                  <div className="text-xs text-slate-400">
                    {task.category} · {task.assignedAgent} · Due{' '}
                    <span className="font-mono tabular-nums">{task.dueTime}</span>
                  </div>
                </div>
              </button>

              <div className="flex items-center gap-3 shrink-0">
                <span
                  className={`font-mono text-[11px] font-semibold capitalize ${
                    task.priority === 'high'
                      ? 'text-amber-300'
                      : task.priority === 'medium'
                      ? 'text-sky-300'
                      : 'text-slate-400'
                  }`}
                >
                  {task.priority}
                </span>
                <button
                  type="button"
                  aria-label={`Delete task ${task.title}`}
                  onClick={() => onDeleteTask(task.id)}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-rose-300 transition-colors"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

interface CalendarViewProps {
  events: CalendarEvent[];
  onAddEvent: (ev: Omit<CalendarEvent, 'id'>) => void;
  onSaveEmailDraft?: (filename: string, content: string, recipient: string) => void;
}

export function CalendarView({ events, onAddEvent, onSaveEmailDraft }: CalendarViewProps) {
  const [selectedDay, setSelectedDay] = useState<'All' | 'Today' | 'Tomorrow'>('All');
  const [title, setTitle] = useState('');
  const [time, setTime] = useState('17:30');
  const [day, setDay] = useState<'Today' | 'Tomorrow'>('Today');
  const [mailTo, setMailTo] = useState('');
  const [mailSubject, setMailSubject] = useState('');
  const [mailBody, setMailBody] = useState('');
  const [mailStatus, setMailStatus] = useState<string | null>(null);

  const visible = selectedDay === 'All' ? events : events.filter((e) => e.day === selectedDay);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    onAddEvent({
      day,
      time,
      title: title.trim(),
      type: 'meeting',
      notes: 'Added from MIKI Command Center calendar.',
    });
    setTitle('');
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-xl font-semibold text-slate-100">Schedule &amp; Calendar</h2>
            <span className="rounded-full border border-amber-400/35 bg-amber-500/12 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-amber-200">
              Google OAuth: Not Connected
            </span>
          </div>
          <p className="mt-1 text-sm text-slate-400">
            Meetings, deep focus blocks, and recurring automated jobs (saved to Supabase / Local).
          </p>
        </div>
        <div className="flex items-center gap-1 rounded-xl border border-sky-400/18 bg-[#0A1324] p-1">
          {(['All', 'Today', 'Tomorrow'] as const).map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setSelectedDay(d)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                selectedDay === d
                  ? 'bg-sky-400/20 text-sky-200'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              {d}
            </button>
          ))}
        </div>
      </div>

      <form onSubmit={submit} className="miki-panel rounded-2xl p-4 flex flex-col sm:flex-row gap-3">
        <input
          type="text"
          aria-label="New event title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Add meeting or scheduled automation..."
          className="flex-1 rounded-xl border border-sky-400/22 bg-[#060D1A]/80 px-3.5 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-400/60 focus:outline-none"
        />
        <select
          aria-label="Event day"
          value={day}
          onChange={(e) => setDay(e.target.value as 'Today' | 'Tomorrow')}
          className="rounded-xl border border-sky-400/22 bg-[#060D1A]/80 px-3 py-2 text-sm text-slate-100"
        >
          <option value="Today">Today</option>
          <option value="Tomorrow">Tomorrow</option>
        </select>
        <input
          type="time"
          aria-label="Event time"
          value={time}
          onChange={(e) => setTime(e.target.value)}
          className="rounded-xl border border-sky-400/22 bg-[#060D1A]/80 px-3 py-2 font-mono text-sm text-slate-100"
        />
        <button
          type="submit"
          className="rounded-xl bg-sky-400 px-4 py-2 text-sm font-semibold text-[#060D1A] hover:bg-sky-300 transition-colors whitespace-nowrap"
        >
          Schedule
        </button>
      </form>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {visible.map((ev) => (
          <article key={ev.id} className="miki-panel rounded-2xl p-5">
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="font-mono text-xs tabular-nums text-sky-300">
                {ev.day} · {ev.time}
              </span>
              <span className="text-[11px] font-medium capitalize text-emerald-300">
                {ev.type}
              </span>
            </div>
            <h3 className="text-sm font-semibold text-slate-100">{ev.title}</h3>
            <p className="mt-1 text-xs text-slate-400">{ev.notes}</p>
          </article>
        ))}
      </div>

      {/* Gmail Draft Exporter (Honest fallback until Google Workspace OAuth is connected) */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const built = buildEmlDraft({
            to: mailTo,
            subject: mailSubject,
            body: mailBody,
          });
          if (!built.ok) {
            setMailStatus(built.error);
            return;
          }
          const filename = `email-draft-${Date.now()}.eml`;
          onSaveEmailDraft?.(filename, built.content, mailTo.trim());
          setMailStatus(`Saved ${filename} to Downloads card (Gmail OAuth not connected — open to review/send).`);
          setMailSubject('');
          setMailBody('');
        }}
        className="miki-panel rounded-2xl p-5 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Mail className="h-4 w-4 text-sky-300" />
            <h3 className="text-sm font-semibold text-slate-100">
              Email Draft Builder (Approval-Safe .eml)
            </h3>
          </div>
          <span className="font-mono text-[10px] text-amber-300">
            Gmail Send: Requires OAuth
          </span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <input
            type="email"
            aria-label="Draft recipient email"
            value={mailTo}
            onChange={(e) => setMailTo(e.target.value)}
            placeholder="recipient@domain.com"
            className="rounded-xl border border-sky-400/22 bg-[#060D1A]/80 px-3.5 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-400/60 focus:outline-none"
          />
          <input
            type="text"
            aria-label="Draft subject"
            value={mailSubject}
            onChange={(e) => setMailSubject(e.target.value)}
            placeholder="Subject line"
            className="rounded-xl border border-sky-400/22 bg-[#060D1A]/80 px-3.5 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-400/60 focus:outline-none"
          />
        </div>
        <textarea
          aria-label="Draft email body"
          rows={3}
          value={mailBody}
          onChange={(e) => setMailBody(e.target.value)}
          placeholder="Compose draft message — MIKI saves a downloadable .eml file instead of faking send..."
          className="w-full rounded-xl border border-sky-400/22 bg-[#060D1A]/80 px-3.5 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-400/60 focus:outline-none"
        />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs text-slate-400">
            {mailStatus || 'Exports an unsent RFC draft into your Generated Files card.'}
          </span>
          <button
            type="submit"
            disabled={!onSaveEmailDraft}
            className="rounded-xl border border-sky-400/35 bg-sky-500/15 px-4 py-2 text-xs font-semibold text-sky-200 hover:bg-sky-500/25 disabled:opacity-40"
          >
            Save .eml Draft
          </button>
        </div>
      </form>
    </div>
  );
}

interface MemoryViewProps {
  memories: MemoryEntry[];
  totalMemories: number;
  sessionTurns: number;
  openTasks: number;
  growth: MemoryGrowthPoint[];
  onAddMemory: (mem: Omit<MemoryEntry, 'id' | 'updatedAt' | 'relevance'>) => void;
  onDeleteMemory: (id: string) => void;
}

export function MemoryView({
  memories,
  totalMemories,
  sessionTurns,
  openTasks,
  growth,
  onAddMemory,
  onDeleteMemory,
}: MemoryViewProps) {
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [category, setCategory] = useState<MemoryEntry['category']>('Project');

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !content.trim()) return;
    onAddMemory({ title: title.trim(), content: content.trim(), category });
    setTitle('');
    setContent('');
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-5">
          <MemoryInsights
            growth={growth}
            totalMemories={totalMemories}
            sessionTurns={sessionTurns}
            openTasks={openTasks}
            onOpenMemory={() => undefined}
          />
        </div>

        <form onSubmit={submit} className="xl:col-span-7 miki-panel rounded-2xl p-5 space-y-3">
          <h2 className="text-sm font-semibold text-slate-100">Store New Memory</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              aria-label="Memory title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Memory headline"
              className="sm:col-span-2 rounded-xl border border-sky-400/22 bg-[#060D1A]/80 px-3.5 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-400/60 focus:outline-none"
            />
            <select
              aria-label="Memory category"
              value={category}
              onChange={(e) => setCategory(e.target.value as MemoryEntry['category'])}
              className="rounded-xl border border-sky-400/22 bg-[#060D1A]/80 px-3 py-2 text-sm text-slate-100"
            >
              <option>Project</option>
              <option>Preference</option>
              <option>System</option>
              <option>Contact</option>
              <option>Research</option>
            </select>
          </div>
          <textarea
            aria-label="Memory details"
            rows={2}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="Describe context MIKI should retain for future sessions..."
            className="w-full rounded-xl border border-sky-400/22 bg-[#060D1A]/80 px-3.5 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-400/60 focus:outline-none"
          />
          <div className="flex justify-end">
            <button
              type="submit"
              className="rounded-xl bg-sky-400 px-4 py-2 text-xs font-semibold text-[#060D1A] hover:bg-sky-300 transition-colors"
            >
              Save Memory
            </button>
          </div>
        </form>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {memories.map((mem) => (
          <article key={mem.id} className="miki-panel rounded-2xl p-5 flex flex-col justify-between gap-3">
            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <span className="text-xs font-semibold text-sky-300">{mem.category}</span>
                <span className="font-mono text-[11px] tabular-nums text-slate-400">
                  {mem.updatedAt} · {mem.relevance}% match
                </span>
              </div>
              <h3 className="text-sm font-semibold text-slate-100">{mem.title}</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-300/90">
                {mem.content}
              </p>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                aria-label={`Delete memory ${mem.title}`}
                onClick={() => onDeleteMemory(mem.id)}
                className="text-xs text-slate-400 hover:text-rose-300 transition-colors"
              >
                Remove
              </button>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}

interface ConversationsViewProps {
  messages: ConversationMessage[];
  onSendMessage: (text: string) => void;
  primaryModel: string;
}

export function ConversationsView({
  messages,
  onSendMessage,
  primaryModel,
}: ConversationsViewProps) {
  const [draft, setDraft] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [previewHtml, setPreviewHtml] = useState<string | null>(null);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    onSendMessage(draft.trim());
    setDraft('');
  };

  const handleCopy = (key: string, code: string) => {
    void navigator.clipboard?.writeText(code).catch(() => {});
    setCopiedKey(key);
    window.setTimeout(() => {
      setCopiedKey((cur) => (cur === key ? null : cur));
    }, 1500);
  };

  return (
    <section className="miki-panel rounded-2xl flex flex-col h-[calc(100vh-11rem)] min-h-[460px] overflow-hidden relative">
      <div className="flex items-center justify-between border-b border-sky-400/18 px-5 py-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-100">Conversations with MIKI</h2>
          <p className="text-xs text-slate-400">
            Recent chats stay at top · scroll down for past history · exact model shown per reply.
          </p>
        </div>
        <span className="font-mono text-xs text-emerald-300">{primaryModel}</span>
      </div>

      {/* Composer pinned at top alongside newest replies */}
      <form
        onSubmit={handleSubmit}
        className="border-b border-sky-400/15 bg-[#0A1324]/85 px-4 py-3 flex items-center gap-3 shrink-0"
      >
        <label htmlFor="miki-chat-input" className="sr-only">
          Send message to MIKI
        </label>
        <input
          id="miki-chat-input"
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Message MIKI (e.g. 'Give me a daily summary' or 'Build a login page')..."
          className="flex-1 rounded-xl border border-sky-400/22 bg-[#060D1A]/85 px-4 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-400/60 focus:outline-none"
        />
        <button
          type="submit"
          className="inline-flex items-center gap-2 rounded-xl bg-sky-400 px-4 py-2 text-sm font-semibold text-[#060D1A] hover:bg-sky-300 transition-colors"
        >
          <Send className="h-4 w-4" />
          Send
        </button>
      </form>

      {/* Newest messages first — zero scrolling to read latest turn */}
      <div className="flex-1 overflow-y-auto p-5 space-y-3.5">
        {[...messages].reverse().map((msg) => {
          const isMiki = msg.sender === 'miki';
          const segments = parseMessageSegments(msg.text);
          const hasCode = segments.some((s) => s.type === 'code');

          return (
            <div
              key={msg.id}
              className={`flex flex-col ${hasCode ? 'max-w-4xl w-full' : 'max-w-2xl'} ${
                isMiki ? 'mr-auto items-start' : 'ml-auto items-end'
              }`}
            >
              <div className="mb-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                <span className="font-semibold text-slate-300">
                  {isMiki ? 'MIKI' : 'Operator'}
                </span>
                <span className="font-mono tabular-nums">{msg.timestamp}</span>
                <span>· {msg.mode}</span>
                {isMiki && msg.modelUsed ? (
                  <span
                    className={`font-mono text-[10.5px] ${
                      msg.modelUsed.includes('Fallback') || msg.modelUsed.includes('Offline')
                        ? 'text-amber-300'
                        : 'text-sky-300'
                    }`}
                  >
                    · {msg.modelUsed}
                  </span>
                ) : null}
              </div>
              <div
                className={`rounded-2xl border px-4 py-3 text-sm leading-relaxed space-y-2.5 ${
                  hasCode ? 'w-full' : ''
                } ${
                  isMiki
                    ? 'border-sky-400/28 bg-[#0A1324] text-slate-100'
                    : 'border-emerald-400/30 bg-emerald-500/14 text-emerald-50'
                }`}
              >
                {segments.map((seg, idx) => {
                  if (seg.type === 'text') {
                    return (
                      <p key={idx} className="whitespace-pre-wrap">
                        {seg.content}
                      </p>
                    );
                  }
                  const lang = seg.lang || 'txt';
                  const copyKey = `${msg.id}-${idx}`;
                  const isHtml = lang === 'html' || lang === 'htm';
                  return (
                    <div
                      key={idx}
                      className="rounded-xl border border-sky-400/25 bg-[#060D1A] overflow-hidden"
                    >
                      <div className="flex items-center justify-between gap-2 border-b border-sky-400/15 bg-[#0B1528] px-3 py-1.5">
                        <span className="font-mono text-[10.5px] uppercase tracking-wider text-sky-300">
                          {lang}
                        </span>
                        <div className="flex items-center gap-1.5">
                          {isHtml ? (
                            <button
                              type="button"
                              onClick={() => setPreviewHtml(seg.content)}
                              className="inline-flex items-center gap-1 rounded-md border border-emerald-400/35 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-200 hover:bg-emerald-500/25 transition-colors"
                            >
                              <Eye className="h-3 w-3" />
                              Preview
                            </button>
                          ) : null}
                          <button
                            type="button"
                            onClick={() => handleCopy(copyKey, seg.content)}
                            className="inline-flex items-center gap-1 rounded-md border border-sky-400/25 bg-sky-500/10 px-2 py-0.5 text-[11px] font-medium text-sky-200 hover:bg-sky-500/20 transition-colors"
                          >
                            {copiedKey === copyKey ? (
                              <>
                                <Check className="h-3 w-3 text-emerald-300" />
                                Copied
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" />
                                Copy
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => downloadCodeSnippet(seg.content, lang, idx)}
                            className="inline-flex items-center gap-1 rounded-md border border-sky-400/25 bg-sky-500/10 px-2 py-0.5 text-[11px] font-medium text-sky-200 hover:bg-sky-500/20 transition-colors"
                          >
                            <Download className="h-3 w-3" />
                            Download
                          </button>
                        </div>
                      </div>
                      <pre className="p-3 overflow-x-auto max-h-72 text-xs font-mono text-slate-200 leading-relaxed">
                        <code>{seg.content}</code>
                      </pre>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {previewHtml !== null ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-4xl h-[80vh] rounded-2xl border border-sky-400/35 bg-[#0A1324] flex flex-col overflow-hidden shadow-2xl">
            <div className="flex items-center justify-between border-b border-sky-400/20 px-4 py-2.5">
              <span className="font-mono text-xs uppercase tracking-wider text-sky-300">
                Live HTML Preview (Sandboxed)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => downloadCodeSnippet(previewHtml, 'html', 0)}
                  className="inline-flex items-center gap-1 rounded-md border border-sky-400/30 bg-sky-500/15 px-2.5 py-1 text-xs font-medium text-sky-200 hover:bg-sky-500/25"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download HTML
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewHtml(null)}
                  aria-label="Close preview"
                  className="rounded-md border border-slate-600/50 p-1 text-slate-300 hover:bg-slate-800"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <iframe
              title="MIKI Generated HTML Preview"
              srcDoc={previewHtml}
              sandbox="allow-forms allow-scripts"
              className="flex-1 w-full bg-white"
            />
          </div>
        </div>
      ) : null}
    </section>
  );
}
