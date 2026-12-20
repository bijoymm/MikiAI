import { BookOpen, Play, RefreshCw, Wrench } from 'lucide-react';
import { useState } from 'react';
import type { KnowledgeDoc, ToolSkill, WorkflowPipeline } from '../../types/miki';

interface KnowledgeBaseViewProps {
  docs: KnowledgeDoc[];
  onReindexDoc: (id: string) => void;
}

export function KnowledgeBaseView({ docs, onReindexDoc }: KnowledgeBaseViewProps) {
  const [query, setQuery] = useState('');
  const filtered = docs.filter(
    (d) =>
      d.title.toLowerCase().includes(query.toLowerCase()) ||
      d.source.toLowerCase().includes(query.toLowerCase())
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-slate-100">Knowledge Base</h2>
          <p className="mt-1 text-sm text-slate-400">
            Indexed specifications, playbooks, and Google Drive content drafts.
          </p>
        </div>
        <input
          type="text"
          aria-label="Search knowledge base"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search indexed docs..."
          className="w-full sm:w-64 rounded-xl border border-sky-400/20 bg-[#0A1324] px-3.5 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-400/60 focus:outline-none"
        />
      </div>

      <div className="miki-panel rounded-2xl overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-sky-400/18 text-xs text-slate-400">
            <tr>
              <th className="px-5 py-3 font-medium">Document</th>
              <th className="px-4 py-3 font-medium">Source</th>
              <th className="px-4 py-3 font-medium text-right">Chunks</th>
              <th className="px-4 py-3 font-medium">Last Indexed</th>
              <th className="px-5 py-3 font-medium text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-sky-400/10">
            {filtered.map((doc) => (
              <tr key={doc.id} className="hover:bg-sky-400/5 transition-colors">
                <td className="px-5 py-3.5 font-medium text-slate-100">
                  <div className="flex items-center gap-2.5">
                    <BookOpen className="h-4 w-4 text-sky-300 shrink-0" />
                    <span>{doc.title}</span>
                  </div>
                </td>
                <td className="px-4 py-3.5 text-xs text-slate-300">{doc.source}</td>
                <td className="px-4 py-3.5 text-right font-mono text-xs tabular-nums text-sky-300">
                  {doc.chunks}
                </td>
                <td className="px-4 py-3.5 font-mono text-xs text-slate-400">
                  {doc.lastIndexed}
                </td>
                <td className="px-5 py-3.5 text-right">
                  <button
                    type="button"
                    onClick={() => onReindexDoc(doc.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/25 bg-sky-400/10 px-2.5 py-1 text-xs font-medium text-sky-200 hover:bg-sky-400/20 transition-colors"
                  >
                    <RefreshCw className="h-3 w-3" />
                    Re-index
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

interface ToolsViewProps {
  tools: ToolSkill[];
  onToggleTool: (id: string) => void;
}

export function ToolsSkillsView({ tools, onToggleTool }: ToolsViewProps) {
  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-semibold text-slate-100">Tools & Skills</h2>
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
    </div>
  );
}

interface WorkflowsViewProps {
  workflows: WorkflowPipeline[];
  onToggleWorkflow: (id: string) => void;
  onRunWorkflow: (wf: WorkflowPipeline) => void;
}

export function WorkflowsView({
  workflows,
  onToggleWorkflow,
  onRunWorkflow,
}: WorkflowsViewProps) {
  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-semibold text-slate-100">Automated Workflows</h2>
        <p className="mt-1 text-sm text-slate-400">
          Multi-step automation pipelines with instant manual triggers.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {workflows.map((wf) => (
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
                  onClick={() => onRunWorkflow(wf)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-sky-400 px-3 py-1.5 text-xs font-semibold text-[#060D1A] hover:bg-sky-300 transition-colors"
                >
                  <Play className="h-3 w-3 fill-current" />
                  Run Now
                </button>
              </div>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
