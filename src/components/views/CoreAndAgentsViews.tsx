import { Activity, Bot, Layers, Plug, Power, RefreshCw, ShieldCheck, Sparkles } from 'lucide-react';
import {
  BRIDGE_CONNECTIONS,
  PC_DEVICE_LABELS,
  type PcDeviceId,
} from '../../services/mikiBridge';
import {
  type MikiVoiceGender,
  VOICE_NAME_BY_GENDER,
} from '../../services/geminiLiveAudio';
import {
  MULTI_MODEL_SPECS,
  type ProviderProbeResult,
  summarizeModelUsage,
} from '../../services/modelHealth';
import {
  DEFAULT_MULTI_AI_ROUTING,
  MULTI_AI_PROVIDERS,
  MULTI_AI_TASK_ROLES,
  type MultiAiProviderId,
  type MultiAiRoutingMap,
  type MultiAiTaskRole,
  getProviderMeta,
} from '../../services/multiAiConfig';
import type { AgentInfo, LlmProvider, ModelUsageEntry, VoiceState } from '../../types/miki';
import { AiCoreVisualizer } from '../AiCoreVisualizer';

interface AiCoreViewProps {
  voiceState: VoiceState;
  onSetVoiceState: (next: VoiceState) => void;
  providers: LlmProvider[];
  onSelectPrimary: (id: string) => void;
  focusMode: boolean;
  onToggleFocusMode: () => void;
  localPcOnline?: boolean;
  activePc?: PcDeviceId;
  activeBridgeUrl?: string;
  voiceGender?: MikiVoiceGender;
  onSelectVoiceGender?: (gender: MikiVoiceGender) => void;
  isMutedByVoice?: boolean;
  onProbeProviders?: () => void;
  isProbingProviders?: boolean;
  probeResults?: ProviderProbeResult[];
  usageEntries?: ModelUsageEntry[];
  outputLevel?: number;
  multiAiRouting?: MultiAiRoutingMap;
  onUpdateMultiAiRoute?: (
    role: MultiAiTaskRole,
    patch: { providerId?: MultiAiProviderId; modelId?: string; proxyEndpoint?: string }
  ) => void;
}

const VOICE_STATES: VoiceState[] = ['idle', 'listening', 'thinking', 'speaking'];

export function AiCoreView({
  voiceState,
  onSetVoiceState,
  providers,
  onSelectPrimary,
  focusMode,
  onToggleFocusMode,
  localPcOnline = false,
  activePc = 'home',
  activeBridgeUrl,
  voiceGender = 'female',
  onSelectVoiceGender,
  isMutedByVoice = false,
  onProbeProviders,
  isProbingProviders = false,
  probeResults = [],
  usageEntries = [],
  outputLevel = 0,
  multiAiRouting = DEFAULT_MULTI_AI_ROUTING,
  onUpdateMultiAiRoute,
}: AiCoreViewProps) {
  const primary = providers.find((p) => p.isPrimary) ?? providers[0];
  const usageSummary = summarizeModelUsage(usageEntries);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-5">
          <AiCoreVisualizer
            voiceState={voiceState}
            primaryModel={primary.name}
            isMutedByVoice={isMutedByVoice}
            voiceGender={voiceGender}
            onSelectVoiceGender={onSelectVoiceGender}
            outputLevel={outputLevel}
            onActivateVoice={() => {
              const idx = VOICE_STATES.indexOf(voiceState);
              onSetVoiceState(VOICE_STATES[(idx + 1) % VOICE_STATES.length]);
            }}
          />
        </div>

        <section className="xl:col-span-7 miki-panel rounded-2xl p-6 flex flex-col justify-between gap-5">
          <div>
            <h2 className="text-lg font-semibold text-slate-100">
              AI Core Control & Voice State
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              Inspect core routing, preview voice visualizer states, and configure integration endpoints.
            </p>
          </div>

          <div>
            <div className="mb-2 text-xs font-medium text-slate-300">
              Preview Voice State
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {VOICE_STATES.map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => onSetVoiceState(st)}
                  className={`rounded-xl border px-3 py-2 text-xs font-semibold capitalize transition-colors ${
                    voiceState === st
                      ? 'border-sky-400/60 bg-sky-400/18 text-sky-200'
                      : 'border-sky-400/18 bg-[#0A1324]/70 text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          {onSelectVoiceGender ? (
            <div>
              <div className="mb-2 text-xs font-medium text-slate-300">
                Gemini 4 Live Voice Persona
              </div>
              <div
                role="group"
                aria-label="Select Gemini 4 Live voice persona"
                className="inline-flex items-center rounded-full border border-sky-400/25 bg-[#0A1324]/85 p-1"
              >
                {(['male', 'female'] as MikiVoiceGender[]).map((gender) => {
                  const selected = voiceGender === gender;
                  return (
                    <button
                      key={gender}
                      type="button"
                      onClick={() => onSelectVoiceGender(gender)}
                      aria-pressed={selected}
                      className={`rounded-full px-3.5 py-1.5 font-mono text-[11px] font-semibold leading-none capitalize transition-all whitespace-nowrap ${
                        selected
                          ? 'border border-sky-400/50 bg-sky-400/20 text-sky-200 shadow-[0_0_12px_rgba(56,189,248,0.2)]'
                          : 'border border-transparent text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {gender} ({VOICE_NAME_BY_GENDER[gender]})
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          <div>
            <div className="mb-2 text-xs font-medium text-slate-300">
              Primary Reasoning Model
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {providers.map((provider) => (
                <button
                  key={provider.id}
                  type="button"
                  onClick={() => onSelectPrimary(provider.id)}
                  className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-left text-xs transition-colors ${
                    provider.isPrimary
                      ? 'border-emerald-400/50 bg-emerald-500/12 text-emerald-200'
                      : 'border-sky-400/18 bg-[#0A1324]/70 text-slate-300 hover:border-sky-400/40'
                  }`}
                >
                  <span className="font-medium truncate">{provider.name}</span>
                  <span className="font-mono text-[10px] shrink-0">
                    {provider.isPrimary ? 'Active' : provider.host}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between rounded-xl border border-sky-400/18 bg-[#0A1324]/75 px-4 py-3">
            <div>
              <div className="text-xs font-semibold text-slate-100">Quiet Focus Mode</div>
              <div className="text-[11px] text-slate-400">
                Mute proactive audio chimes while keeping visual alerts active.
              </div>
            </div>
            <button
              type="button"
              onClick={onToggleFocusMode}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                focusMode
                  ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200'
                  : 'border-sky-400/25 bg-sky-400/10 text-sky-200'
              }`}
            >
              {focusMode ? 'Enabled' : 'Disabled'}
            </button>
          </div>
        </section>
      </div>

      {/* Multi-AI Task Routing Config (Non-Secret Provider/Model Assignment) */}
      {onUpdateMultiAiRoute ? (
        <section className="miki-panel rounded-2xl p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-sky-300" />
              <div>
                <h3 className="text-sm font-semibold text-slate-100">
                  Multi-AI Task Routing (GPT · Claude · DeepSeek · Gemini · Ollama)
                </h3>
                <p className="text-xs text-slate-400">
                  Assign a provider, model ID, and optional HTTPS proxy URL for each agent role.
                </p>
              </div>
            </div>
            <div className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/25 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-mono text-emerald-200">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
              Keys stay server-side
            </div>
          </div>

          <div className="rounded-xl border border-amber-400/25 bg-amber-500/8 px-4 py-3 text-xs text-amber-100/90 leading-relaxed">
            For security, API keys are never entered in the browser or stored in localStorage.
            Configure secrets such as{' '}
            <code className="font-mono text-amber-200">OPENAI_API_KEY</code>,{' '}
            <code className="font-mono text-amber-200">ANTHROPIC_API_KEY</code>,{' '}
            <code className="font-mono text-amber-200">DEEPSEEK_API_KEY</code>,{' '}
            <code className="font-mono text-amber-200">GROQ_API_KEY</code>, or{' '}
            <code className="font-mono text-amber-200">OPENROUTER_API_KEY</code> on your
            Cloudflare Worker / backend server, then pick the provider &amp; model below.
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
            {MULTI_AI_TASK_ROLES.map((role) => {
              const current = multiAiRouting[role.id];
              const meta = getProviderMeta(current.providerId);
              return (
                <div
                  key={role.id}
                  className="rounded-xl border border-sky-400/16 bg-[#0A1324]/75 p-4 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-xs font-semibold text-slate-100">{role.label}</div>
                      <div className="text-[11px] text-slate-400">{role.description}</div>
                    </div>
                    <span className="font-mono text-[10px] text-sky-300 shrink-0">
                      {meta.serverEnvVar}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <label className="block space-y-1">
                      <span className="font-mono text-[10px] uppercase text-slate-400">
                        Provider
                      </span>
                      <select
                        value={current.providerId}
                        onChange={(e) => {
                          const nextProvider = e.target.value as MultiAiProviderId;
                          onUpdateMultiAiRoute(role.id, {
                            providerId: nextProvider,
                            modelId: getProviderMeta(nextProvider).defaultModels[role.id],
                          });
                        }}
                        className="w-full rounded-lg border border-sky-400/25 bg-[#060D1A] px-2.5 py-1.5 text-xs text-slate-100 focus:border-sky-400/60 focus:outline-none"
                      >
                        {MULTI_AI_PROVIDERS.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block space-y-1">
                      <span className="font-mono text-[10px] uppercase text-slate-400">
                        Model ID
                      </span>
                      <input
                        type="text"
                        value={current.modelId}
                        onChange={(e) =>
                          onUpdateMultiAiRoute(role.id, { modelId: e.target.value })
                        }
                        placeholder={meta.defaultModels[role.id]}
                        className="w-full rounded-lg border border-sky-400/25 bg-[#060D1A] px-2.5 py-1.5 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-400/60 focus:outline-none"
                      />
                    </label>
                  </div>

                  <label className="block space-y-1">
                    <span className="font-mono text-[10px] uppercase text-slate-400">
                      Optional Proxy Endpoint (HTTPS or localhost)
                    </span>
                    <input
                      type="url"
                      value={current.proxyEndpoint ?? ''}
                      onChange={(e) =>
                        onUpdateMultiAiRoute(role.id, { proxyEndpoint: e.target.value })
                      }
                      placeholder="Leave empty to use default MIKI Cloud Worker"
                      className="w-full rounded-lg border border-sky-400/20 bg-[#060D1A] px-2.5 py-1.5 font-mono text-[11px] text-slate-200 placeholder:text-slate-500 focus:border-sky-400/50 focus:outline-none"
                    />
                  </label>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* Future Backend Integration Points */}
      <section className="miki-panel rounded-2xl p-6">
        <div className="mb-4 flex items-center gap-2">
          <Plug className="h-4 w-4 text-sky-300" />
          <h3 className="text-sm font-semibold text-slate-100">
            Service Bridge Endpoints (Ready to Connect)
          </h3>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {BRIDGE_CONNECTIONS.map((conn) => {
            const isWs = conn.id === 'python-ws';
            const badgeText = isWs
              ? localPcOnline
                ? 'PC Online (Live)'
                : 'PC Offline — Cloud Mode Active'
              : conn.status;
            const badgeClass = isWs
              ? localPcOnline
                ? 'text-emerald-300'
                : 'text-amber-300'
              : 'text-sky-300';
            const displayName = isWs
              ? `${conn.name} (${PC_DEVICE_LABELS[activePc]})`
              : conn.name;
            const displayEndpoint = isWs
              ? activeBridgeUrl || 'Not configured — add URL in System Monitor settings'
              : conn.endpoint;
            return (
              <div
                key={conn.id}
                className="rounded-xl border border-sky-400/18 bg-[#0A1324]/75 p-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-100">{displayName}</span>
                  <span className={`font-mono text-[10px] shrink-0 ${badgeClass}`}>
                    {badgeText}
                  </span>
                </div>
                <div className="mt-1 font-mono text-[11px] text-emerald-300/90 break-all">
                  {displayEndpoint}
                </div>
                <p className="mt-1.5 text-xs text-slate-400">{conn.purpose}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Multi-Model Health Probing & Real Usage Stats (Phase 4) */}
      <section className="miki-panel rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-sky-300" />
            <div>
              <h3 className="text-sm font-semibold text-slate-100">
                Multi-Model Router Health &amp; Real Usage
              </h3>
              <p className="text-xs text-slate-400">
                Live HTTP reachability checks only — unconfigured proxy providers remain Standby/Not Connected.
              </p>
            </div>
          </div>
          {onProbeProviders ? (
            <button
              type="button"
              disabled={isProbingProviders}
              onClick={onProbeProviders}
              className="inline-flex items-center gap-1.5 rounded-xl border border-sky-400/35 bg-sky-500/12 px-3.5 py-2 font-mono text-xs font-semibold text-sky-200 hover:bg-sky-500/20 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isProbingProviders ? 'animate-spin' : ''}`} />
              {isProbingProviders ? 'Probing...' : 'Probe Endpoints'}
            </button>
          ) : null}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="rounded-xl border border-sky-400/16 bg-[#0A1324]/75 px-4 py-3">
            <div className="font-mono text-[10px] uppercase text-slate-400">Logged Calls</div>
            <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-100">
              {usageSummary.totalCalls}
            </div>
          </div>
          <div className="rounded-xl border border-sky-400/16 bg-[#0A1324]/75 px-4 py-3">
            <div className="font-mono text-[10px] uppercase text-slate-400">Success Rate</div>
            <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-emerald-300">
              {usageSummary.totalCalls > 0 ? `${usageSummary.successRate}%` : '—'}
            </div>
          </div>
          <div className="rounded-xl border border-sky-400/16 bg-[#0A1324]/75 px-4 py-3">
            <div className="font-mono text-[10px] uppercase text-slate-400">Avg Latency</div>
            <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-sky-300">
              {usageSummary.avgLatencyMs > 0 ? `${usageSummary.avgLatencyMs}ms` : '—'}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {MULTI_MODEL_SPECS.map((spec) => {
            const matchedProbe = probeResults.find((r) =>
              r.providerId.toLowerCase().includes(spec.id.split('-')[0])
            );
            const badge = matchedProbe
              ? `${matchedProbe.status}${matchedProbe.latencyMs > 0 ? ` · ${matchedProbe.latencyMs}ms` : ''}`
              : spec.id === 'groq-llama' || spec.id === 'openrouter'
                ? 'Proxy Not Configured'
                : 'Not Probed';
            return (
              <div
                key={spec.id}
                className="rounded-xl border border-sky-400/14 bg-[#060D1A]/75 p-3.5 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-100">{spec.name}</span>
                  <span className="font-mono text-[10px] text-amber-300 capitalize">{badge}</span>
                </div>
                <div className="mt-1 font-mono text-[10.5px] text-slate-400 break-all">
                  {spec.roleLabel} · {spec.configuredHint}
                </div>
                {matchedProbe ? (
                  <div className="mt-1 font-mono text-[10px] text-sky-300/80">
                    {matchedProbe.detail} ({matchedProbe.probedAt})
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}

interface AgentsViewProps {
  agents: AgentInfo[];
  onToggleAgent: (id: string) => void;
  onDispatchAgent: (agent: AgentInfo) => void;
}

export function AgentsView({
  agents,
  onToggleAgent,
  onDispatchAgent,
}: AgentsViewProps) {
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-slate-100">Autonomous Agents</h2>
          <p className="mt-1 text-sm text-slate-400">
            Toggle active workers or dispatch an immediate status sweep to the Intelligence Feed.
          </p>
        </div>
        <div className="font-mono text-xs tabular-nums text-sky-300">
          {agents.filter((a) => a.status === 'active').length} of {agents.length} running
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {agents.map((agent) => {
          const active = agent.status === 'active';
          return (
            <article
              key={agent.id}
              className="miki-panel rounded-2xl p-5 flex flex-col justify-between gap-4"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div
                      className={`flex h-9 w-9 items-center justify-center rounded-xl border ${
                        active
                          ? 'border-sky-400/40 bg-sky-400/15 text-sky-300'
                          : 'border-slate-700 bg-slate-800/70 text-slate-400'
                      }`}
                    >
                      <Bot className="h-4.5 w-4.5" />
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold text-slate-100">{agent.name}</h3>
                      <p className="text-xs text-slate-400">{agent.role}</p>
                    </div>
                  </div>
                  <span
                    className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold ${
                      active
                        ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-300'
                        : 'border-slate-600 bg-slate-800 text-slate-400'
                    }`}
                  >
                    {active ? 'Working' : 'Inactive'}
                  </span>
                </div>

                <div className="mt-4 rounded-xl border border-sky-400/14 bg-[#0A1324]/70 p-3">
                  <div className="text-[11px] text-slate-400">Current task</div>
                  <div className="mt-0.5 text-xs font-medium text-slate-100">
                    {agent.currentTask}
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                  <div className="text-slate-400">
                    Latency:{' '}
                    <span className="font-mono tabular-nums text-sky-300">
                      {active ? `${agent.latencyMs}ms` : '—'}
                    </span>
                  </div>
                  <div className="text-right text-slate-400">
                    Runs:{' '}
                    <span className="font-mono tabular-nums text-slate-100">
                      {agent.tasksCompleted}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 pt-2 border-t border-sky-400/12">
                <button
                  type="button"
                  onClick={() => onToggleAgent(agent.id)}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-sky-400/25 bg-[#0A1324]/80 py-2 text-xs font-medium text-slate-100 hover:border-sky-400/50 transition-colors"
                >
                  <Power className="h-3.5 w-3.5 text-sky-300" />
                  {active ? 'Set Inactive' : 'Activate'}
                </button>
                <button
                  type="button"
                  onClick={() => onDispatchAgent(agent)}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-emerald-400/35 bg-emerald-500/12 py-2 text-xs font-medium text-emerald-200 hover:bg-emerald-500/20 transition-colors"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Run Check
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
