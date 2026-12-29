import { BookOpen, ChevronDown, ChevronUp, Clock, Download, FileUp, Mic, Play, Plus, RefreshCw, Smartphone, Terminal, Trash2, Wrench } from 'lucide-react';
import { type ChangeEvent, type FormEvent, useEffect, useRef, useState } from 'react';
import { DEV_TOOL_PRESETS, validateDevToolCommand } from '../../services/devToolsPolicy';
import type { SyncState } from '../../services/supabaseStore';
import type {
  KnowledgeDoc,
  ScheduledJob,
  ToolSkill,
  WorkflowPipeline,
  WorkflowStepResult,
} from '../../types/miki';

interface KnowledgeBaseViewProps {
  docs: KnowledgeDoc[];
  syncState?: SyncState;
  onReindexDoc: (id: string) => void;
  onAddDoc?: (doc: Omit<KnowledgeDoc, 'id' | 'lastIndexed' | 'status'>) => void;
  onDeleteDoc?: (id: string) => void;
}

export function KnowledgeBaseView({
  docs,
  syncState = 'local-only',
  onReindexDoc,
  onAddDoc,
  onDeleteDoc,
}: KnowledgeBaseViewProps) {
  const [query, setQuery] = useState('');
  const [title, setTitle] = useState('');
  const [projectName, setProjectName] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [source, setSource] = useState<KnowledgeDoc['source']>('Project');
  const [content, setContent] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const filtered = docs.filter((d) => {
    const q = query.toLowerCase();
    return (
      d.title.toLowerCase().includes(q) ||
      d.source.toLowerCase().includes(q) ||
      (d.projectName ?? '').toLowerCase().includes(q) ||
      (d.content ?? '').toLowerCase().includes(q) ||
      (d.tags ?? []).some((t) => t.toLowerCase().includes(q))
    );
  });

  const handleImportFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      if (!title.trim()) {
        setTitle(file.name.replace(/\.[^.]+$/, ''));
      }
      setContent(text.slice(0, 60000));
      setFormError(null);
    } catch {
      setFormError('Could not read the selected file.');
    }
    e.target.value = '';
  };

  const handleAdd = (e: FormEvent) => {
    e.preventDefault();
    if (!onAddDoc) return;
    if (!title.trim() || !content.trim()) {
      setFormError('Enter both a title and content for the vault entry.');
      return;
    }
    const tags = tagsText
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 10);
    onAddDoc({
      title: title.trim(),
      projectName: projectName.trim() || undefined,
      source,
      tags,
      content: content.trim(),
      chunks: Math.max(1, Math.ceil(content.trim().length / 450)),
    });
    setTitle('');
    setProjectName('');
    setTagsText('');
    setContent('');
    setFormError(null);
  };

  const syncLabel =
    syncState === 'synced'
      ? 'Supabase Synced'
      : syncState === 'migration-needed'
        ? 'Local only · Run SQL migration'
        : syncState === 'checking'
          ? 'Checking Supabase...'
          : 'Local Browser Vault';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-xl font-semibold text-slate-100">Knowledge Vault</h2>
            <span
              className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold ${
                syncState === 'synced'
                  ? 'border-emerald-400/35 bg-emerald-500/12 text-emerald-300'
                  : 'border-amber-400/35 bg-amber-500/12 text-amber-200'
              }`}
            >
              {syncLabel}
            </span>
          </div>
          <p className="mt-1 text-sm text-slate-400">
            Save agency info, client specs, notes, or files — MIKI reads this vault when answering you.
          </p>
        </div>
        <input
          type="text"
          aria-label="Search knowledge base"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search vault entries..."
          className="w-full sm:w-64 rounded-xl border border-sky-400/20 bg-[#0A1324] px-3.5 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-400/60 focus:outline-none"
        />
      </div>

      {/* Add Agency / Project Vault Entry */}
      {onAddDoc ? (
        <form onSubmit={handleAdd} className="miki-panel rounded-2xl p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-100">Add to Agency / Project Vault</h3>
            <div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".txt,.md,.csv,.json"
                className="hidden"
                onChange={(e) => {
                  void handleImportFile(e);
                }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/25 bg-sky-500/10 px-3 py-1.5 font-mono text-[11px] font-medium text-sky-200 hover:bg-sky-500/20 transition-colors"
              >
                <FileUp className="h-3.5 w-3.5" />
                Import File (.txt/.md/.csv/.json)
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <input
              type="text"
              aria-label="Vault entry title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Title (e.g. Mavxon Pricing & Clients)"
              className="md:col-span-2 rounded-xl border border-sky-400/22 bg-[#060D1A]/80 px-3.5 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-400/60 focus:outline-none"
            />
            <input
              type="text"
              aria-label="Project name"
              value={projectName}
              onChange={(e) => setProjectName(e.target.value)}
              placeholder="Project / Client (optional)"
              className="rounded-xl border border-sky-400/22 bg-[#060D1A]/80 px-3.5 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-400/60 focus:outline-none"
            />
            <select
              aria-label="Entry source type"
              value={source}
              onChange={(e) => setSource(e.target.value as KnowledgeDoc['source'])}
              className="rounded-xl border border-sky-400/22 bg-[#060D1A]/80 px-3 py-2 text-sm text-slate-100"
            >
              <option value="Project">Project</option>
              <option value="Note">Note</option>
              <option value="Local MD">Local MD</option>
              <option value="Drive">Drive</option>
              <option value="PDF">PDF</option>
              <option value="Web">Web</option>
            </select>
          </div>

          <textarea
            aria-label="Vault entry content"
            rows={3}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="Paste project details, SOPs, pricing, agency policies, credentials references (never raw passwords), or imported file text..."
            className="w-full rounded-xl border border-sky-400/22 bg-[#060D1A]/80 px-3.5 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-400/60 focus:outline-none"
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <input
              type="text"
              aria-label="Vault entry tags"
              value={tagsText}
              onChange={(e) => setTagsText(e.target.value)}
              placeholder="Tags (comma-separated, e.g. agency, pricing, web)"
              className="flex-1 min-w-[200px] rounded-xl border border-sky-400/18 bg-[#060D1A]/80 px-3.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-400/60 focus:outline-none"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-xl bg-sky-400 px-4 py-2 text-xs font-semibold text-[#060D1A] hover:bg-sky-300 transition-colors"
            >
              <Plus className="h-3.5 w-3.5" />
              Save to Vault
            </button>
          </div>
          {formError ? <p className="text-xs text-amber-300">{formError}</p> : null}
        </form>
      ) : null}

      <div className="miki-panel rounded-2xl overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-sky-400/18 text-xs text-slate-400">
            <tr>
              <th className="px-5 py-3 font-medium">Document</th>
              <th className="px-4 py-3 font-medium">Project / Source</th>
              <th className="px-4 py-3 font-medium text-right">Chunks</th>
              <th className="px-4 py-3 font-medium">Updated</th>
              <th className="px-5 py-3 font-medium text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-sky-400/10">
            {filtered.map((doc) => {
              const isExpanded = expandedId === doc.id;
              return (
                <tr key={doc.id} className="hover:bg-sky-400/5 transition-colors align-top">
                  <td className="px-5 py-3.5 font-medium text-slate-100">
                    <button
                      type="button"
                      onClick={() => setExpandedId(isExpanded ? null : doc.id)}
                      className="flex items-center gap-2 text-left hover:text-sky-200"
                    >
                      <BookOpen className="h-4 w-4 text-sky-300 shrink-0" />
                      <span>{doc.title}</span>
                      {doc.content ? (
                        isExpanded ? (
                          <ChevronUp className="h-3.5 w-3.5 text-slate-400" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                        )
                      ) : null}
                    </button>
                    {isExpanded && doc.content ? (
                      <div className="mt-2.5 rounded-xl border border-sky-400/15 bg-[#060D1A]/80 p-3 text-xs font-normal text-slate-300 whitespace-pre-wrap leading-relaxed max-h-52 overflow-y-auto">
                        {doc.content}
                      </div>
                    ) : null}
                  </td>
                  <td className="px-4 py-3.5 text-xs text-slate-300">
                    <div>{doc.projectName || doc.source}</div>
                    {doc.tags && doc.tags.length > 0 ? (
                      <div className="mt-1 font-mono text-[10px] text-sky-300/80">
                        {doc.tags.join(', ')}
                      </div>
                    ) : null}
                  </td>
                  <td className="px-4 py-3.5 text-right font-mono text-xs tabular-nums text-sky-300">
                    {doc.chunks}
                  </td>
                  <td className="px-4 py-3.5 font-mono text-xs text-slate-400">
                    {doc.lastIndexed}
                  </td>
                  <td className="px-5 py-3.5 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onReindexDoc(doc.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-sky-400/25 bg-sky-400/10 px-2.5 py-1 text-xs font-medium text-sky-200 hover:bg-sky-400/20 transition-colors"
                      >
                        <RefreshCw className="h-3 w-3" />
                        Re-index
                      </button>
                      {onDeleteDoc ? (
                        <button
                          type="button"
                          onClick={() => onDeleteDoc(doc.id)}
                          aria-label={`Delete ${doc.title}`}
                          className="rounded-lg border border-rose-400/20 p-1.5 text-slate-400 hover:bg-rose-500/15 hover:text-rose-200 transition-colors"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

interface ToolsViewProps {
  tools: ToolSkill[];
  onToggleTool: (id: string) => void;
  onRunDevTool?: (command: string, risk: 'low' | 'medium') => void;
  devToolOutput?: string | null;
  scheduledJobs?: ScheduledJob[];
  onToggleScheduledJob?: (id: string) => void;
  onDownloadSchedulerScript?: () => void;
  onDownloadCompanionSpec?: () => void;
  onDownloadWakeWordConfig?: () => void;
}

export function ToolsSkillsView({
  tools,
  onToggleTool,
  onRunDevTool,
  devToolOutput,
  scheduledJobs = [],
  onToggleScheduledJob,
  onDownloadSchedulerScript,
  onDownloadCompanionSpec,
  onDownloadWakeWordConfig,
}: ToolsViewProps) {
  const [devCmd, setDevCmd] = useState('git status --short');
  const [devError, setDevError] = useState<string | null>(null);

  const handleRunCmd = (e: FormEvent) => {
    e.preventDefault();
    const check = validateDevToolCommand(devCmd);
    if (!check.allowed) {
      setDevError(check.reason);
      return;
    }
    setDevError(null);
    onRunDevTool?.(check.command, check.risk);
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-semibold text-slate-100">Tools &amp; Skills</h2>
        <p className="mt-1 text-sm text-slate-400">
          Enable or disable callable skills exposed to MIKI agents.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {tools.map((tool) => (
          <article key={tool.id} className="miki-panel rounded-2xl p-5 flex flex-col justify-between gap-4">
            <div>
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Wrench className="h-4 w-4 text-sky-300" />
                  <h3 className="text-sm font-semibold text-slate-100">{tool.name}</h3>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={tool.enabled}
                  aria-label={`Toggle ${tool.name}`}
                  onClick={() => onToggleTool(tool.id)}
                  className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition-colors ${
                    tool.enabled
                      ? 'border-emerald-400/60 bg-emerald-500/30'
                      : 'border-slate-600 bg-slate-800'
                  }`}
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 rounded-full transition-transform ${
                      tool.enabled
                        ? 'translate-x-4 bg-emerald-200'
                        : 'translate-x-0.5 bg-slate-400'
                    }`}
                  />
                </button>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-300/90">
                {tool.description}
              </p>
            </div>
            <div className="pt-2 border-t border-sky-400/12 flex items-center justify-between text-[11px]">
              <span className="text-slate-400">{tool.category}</span>
              <span className="font-mono text-sky-300/80 truncate ml-2">
                {tool.endpointHint}
              </span>
            </div>
          </article>
        ))}
      </div>

      {/* Phase 7: Allowlisted Developer Tools Runner */}
      <section className="miki-panel rounded-2xl p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Terminal className="h-4 w-4 text-sky-300" />
            <h3 className="text-sm font-semibold text-slate-100">
              Allowlisted Developer Tools (Git / Docker / Runtime)
            </h3>
          </div>
          <span className="font-mono text-[10px] text-emerald-300">
            Shell operators blocked · Approval Gate enabled
          </span>
        </div>

        <div className="flex flex-wrap gap-2">
          {DEV_TOOL_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => {
                setDevCmd(preset.command);
                setDevError(null);
              }}
              className="rounded-lg border border-sky-400/20 bg-[#0A1324] px-2.5 py-1 font-mono text-[10.5px] text-sky-200 hover:border-sky-400/45"
            >
              {preset.label}
            </button>
          ))}
        </div>

        <form onSubmit={handleRunCmd} className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            aria-label="Allowlisted developer command"
            value={devCmd}
            onChange={(e) => setDevCmd(e.target.value)}
            placeholder="e.g. git status --short"
            className="flex-1 rounded-xl border border-sky-400/22 bg-[#060D1A]/85 px-3.5 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-400/60 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!onRunDevTool}
            className="rounded-xl bg-sky-400 px-4 py-2 text-xs font-semibold text-[#060D1A] hover:bg-sky-300 disabled:opacity-40 whitespace-nowrap"
          >
            Validate &amp; Run
          </button>
        </form>
        {devError ? <p className="text-xs text-rose-300">{devError}</p> : null}
        {devToolOutput ? (
          <pre className="rounded-xl border border-sky-400/18 bg-[#060D1A] p-3 font-mono text-[11px] text-slate-200 whitespace-pre-wrap max-h-40 overflow-y-auto">
            {devToolOutput}
          </pre>
        ) : null}
      </section>

      {/* Phase 7: Session Scheduler + Python APScheduler Starter */}
      {scheduledJobs.length > 0 ? (
        <section className="miki-panel rounded-2xl p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-sky-300" />
              <div>
                <h3 className="text-sm font-semibold text-slate-100">Automation Scheduler</h3>
                <p className="text-[11px] text-slate-400">
                  Browser jobs run while this tab stays open. Export APScheduler script for 24/7 PC execution.
                </p>
              </div>
            </div>
            {onDownloadSchedulerScript ? (
              <button
                type="button"
                onClick={onDownloadSchedulerScript}
                className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/30 bg-sky-500/12 px-3 py-1.5 font-mono text-[11px] text-sky-200 hover:bg-sky-500/20"
              >
                <Download className="h-3.5 w-3.5" />
                Save miki_scheduler.py
              </button>
            ) : null}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {scheduledJobs.map((job) => (
              <div
                key={job.id}
                className="rounded-xl border border-sky-400/16 bg-[#0A1324]/75 p-3.5 flex flex-col justify-between gap-2.5"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-100">{job.name}</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={job.enabled}
                      onClick={() => onToggleScheduledJob?.(job.id)}
                      className={`rounded-full border px-2 py-0.5 font-mono text-[10px] ${
                        job.enabled
                          ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300'
                          : 'border-slate-600 bg-slate-800 text-slate-400'
                      }`}
                    >
                      {job.enabled ? 'On' : 'Off'}
                    </button>
                  </div>
                  <div className="mt-1 font-mono text-[10.5px] text-slate-400">
                    Every {job.intervalMinutes}m · {job.lastRun ? `Last ${job.lastRun}` : 'Not run yet'}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {/* Phase 8: Android Companion API & Offline Wake-Word Kit */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="miki-panel rounded-2xl p-5 flex flex-col justify-between gap-3">
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Smartphone className="h-4 w-4 text-sky-300" />
                <h3 className="text-sm font-semibold text-slate-100">Android Companion API v3</h3>
              </div>
              <span className="font-mono text-[10px] text-amber-300">Not Paired</span>
            </div>
          </div>
          {onDownloadCompanionSpec ? (
            <button
              type="button"
              onClick={onDownloadCompanionSpec}
              className="inline-flex w-fit items-center gap-1.5 rounded-lg border border-sky-400/30 bg-sky-500/12 px-3 py-1.5 font-mono text-[11px] text-sky-200 hover:bg-sky-500/20"
            >
              <Download className="h-3.5 w-3.5" />
              Save Companion API Spec
            </button>
          ) : null}
        </div>

        <div className="miki-panel rounded-2xl p-5 flex flex-col justify-between gap-3">
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Mic className="h-4 w-4 text-sky-300" />
                <h3 className="text-sm font-semibold text-slate-100">Offline Wake-Word Kit</h3>
              </div>
              <span className="font-mono text-[10px] text-amber-300">Local Daemon Required</span>
            </div>
          </div>
          {onDownloadWakeWordConfig ? (
            <button
              type="button"
              onClick={onDownloadWakeWordConfig}
              className="inline-flex w-fit items-center gap-1.5 rounded-lg border border-sky-400/30 bg-sky-500/12 px-3 py-1.5 font-mono text-[11px] text-sky-200 hover:bg-sky-500/20"
            >
              <Download className="h-3.5 w-3.5" />
              Save Wake-Word Config
            </button>
          ) : null}
        </div>
      </section>
    </div>
  );
}

interface WorkflowsViewProps {
  workflows: WorkflowPipeline[];
  onToggleWorkflow: (id: string) => void;
  onRunWorkflow: (wf: WorkflowPipeline, connector?: { serverId: string; tool: string }) => void;
  workflowStepLogs?: Record<string, WorkflowStepResult[]>;
}

export function WorkflowsView({
  workflows,
  onToggleWorkflow,
  onRunWorkflow,
  workflowStepLogs = {},
}: WorkflowsViewProps) {
  const [connectors, setConnectors] = useState<Array<{ serverId: string; tool: string }>>([]);
  const [selection, setSelection] = useState<Record<string, string>>({});
  useEffect(() => {
    let live = true;
    const list = window.mikiDesktop?.listMcp;
    if (!list) return;
    const refresh = () => {
      void list({ includeConfig: true }).then(({ servers }) => {
        if (!live) return;
        setConnectors(servers.filter((server) => server.enabled &&
          (server.transport === 'webhook' || /^(n8n|node-red)([.-]|$)/.test(server.id)))
          .flatMap((server) => server.transport === 'webhook' ?
            [{ serverId: server.id, tool: 'trigger_workflow' }] :
            server.tools.map((tool) => ({ serverId: server.id, tool: tool.name }))));
      }).catch(() => {});
    };
    refresh();
    const timer = window.setInterval(refresh, 3000);
    return () => { live = false; window.clearInterval(timer); };
  }, []);
  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-semibold text-slate-100">Automated Workflows</h2>
        <p className="mt-1 text-sm text-slate-400">
          Multi-step pipelines executed against real Vault, Live Trends, PC Bridge, and Export handlers.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {workflows.map((wf) => {
          const stepLog = workflowStepLogs[wf.id];
          return (
          <article key={wf.id} className="miki-panel rounded-2xl p-5 flex flex-col justify-between gap-4">
            <div>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-100">{wf.name}</h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    {wf.trigger} · Last run {wf.lastRun}
                  </p>
                </div>
                <span
                  className={`font-mono text-[11px] font-semibold ${
                    wf.active ? 'text-emerald-300' : 'text-slate-400'
                  }`}
                >
                  {wf.active ? 'Active' : 'Paused'}
                </span>
              </div>

              {(connectors.length > 0 || selection[wf.id]) && <label className="mt-3 block text-xs text-slate-300">
                Workflow engine
                <select className="ml-2 rounded border border-slate-700 bg-slate-950 px-2 py-1"
                  value={selection[wf.id] ?? ''}
                  onChange={(event) => setSelection((current) => ({ ...current, [wf.id]: event.target.value }))}>
                  <option value="">Built-in</option>
                  {connectors.map(({ serverId, tool }) => <option key={serverId + '/' + tool} value={serverId + '/' + tool}>
                    {serverId} / {tool}
                  </option>)}
                  {selection[wf.id] && !connectors.some(({ serverId, tool }) => serverId + '/' + tool === selection[wf.id]) &&
                    <option value={selection[wf.id]}>{selection[wf.id]} ? Standby</option>}
                </select>
              </label>}
              <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-sky-200">
                {wf.steps.map((step, i) => (
                  <span key={step} className="inline-flex items-center gap-2">
                    <span className="rounded-lg border border-sky-400/20 bg-[#0A1324] px-2.5 py-1 text-[11px]">
                      {step}
                    </span>
                    {i < wf.steps.length - 1 ? (
                      <span className="text-slate-500" aria-hidden="true">→</span>
                    ) : null}
                  </span>
                ))}
              </div>

              {stepLog && stepLog.length > 0 ? (
                <div className="mt-3 space-y-1.5 rounded-xl border border-sky-400/14 bg-[#060D1A]/80 p-3">
                  {stepLog.map((res) => (
                    <div key={res.step} className="flex items-start justify-between gap-2 text-[11px]">
                      <div className="min-w-0">
                        <span className="font-medium text-slate-200">{res.step}</span>
                        {res.output ? (
                          <div className="font-mono text-[10px] text-slate-400 break-words">
                            {res.output}
                          </div>
                        ) : null}
                      </div>
                      <span
                        className={`shrink-0 font-mono text-[10px] uppercase ${
                          res.status === 'done'
                            ? 'text-emerald-300'
                            : res.status === 'blocked'
                              ? 'text-amber-300'
                              : res.status === 'failed'
                                ? 'text-rose-300'
                                : 'text-sky-300'
                        }`}
                      >
                        {res.status}
                      </span>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>

            <div className="flex items-center justify-between gap-3 pt-3 border-t border-sky-400/12">
              <span className="font-mono text-xs tabular-nums text-slate-400">
                {wf.runsToday} runs today
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onToggleWorkflow(wf.id)}
                  className="rounded-xl border border-sky-400/22 bg-[#0A1324] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-sky-400/45 transition-colors"
                >
                  {wf.active ? 'Pause' : 'Resume'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const value = selection[wf.id];
                    const [serverId, tool] = value?.split('/') ?? [];
                    onRunWorkflow(wf, serverId && tool ? { serverId, tool } : undefined);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-sky-400 px-3 py-1.5 text-xs font-semibold text-[#060D1A] hover:bg-sky-300 transition-colors"
                >
                  <Play className="h-3 w-3 fill-current" />
                  Run Now
                </button>
              </div>
            </div>
          </article>
          );
        })}
      </div>
    </div>
  );
}
