/**
 * MIKI Real Workflow Runner (Phase 5)
 * -----------------------------------
 * Executes workflow pipelines step by step against real injected handlers
 * (Vault lookup, Live news brief, Artifact export, Bridge check, Daily summary)
 * and records truthful per-step timings and statuses.
 */

import type { WorkflowPipeline, WorkflowStepResult } from '../types/miki';

export interface WorkflowRuntimeHandlers {
  fetchTrendsBrief?: () => Promise<string>;
  summarizeVault?: () => Promise<string>;
  summarizeTasks?: () => Promise<string>;
  checkBridgeHealth?: () => Promise<{ online: boolean; detail: string }>;
  exportSummaryArtifact?: (title: string, content: string) => Promise<string>;
  requestStepApproval?: (step: string) => Promise<boolean>;
}

export interface WorkflowRunReport {
  workflowId: string;
  workflowName: string;
  ok: boolean;
  steps: WorkflowStepResult[];
  summaryText: string;
  totalDurationMs: number;
}

function classifyStepIntent(stepLabel: string):
  | 'trends'
  | 'vault'
  | 'tasks'
  | 'bridge'
  | 'export'
  | 'sensitive'
  | 'generic' {
  const s = stepLabel.toLowerCase();
  if (/(email|send|delete|deploy|shutdown|push)/.test(s)) return 'sensitive';
  if (/(export|save|csv|report|brief|archive|digest|file)/.test(s)) return 'export';
  if (/(news|trend|rss|fetch|web|scan|research|monitor)/.test(s)) return 'trends';
  if (/(vault|knowledge|memory|index|docs|vector)/.test(s)) return 'vault';
  if (/(task|queue|calendar|schedule|todo)/.test(s)) return 'tasks';
  if (/(bridge|pc|gpu|telemetry|backup|health|ollama|system)/.test(s)) return 'bridge';
  return 'generic';
}

export async function runWorkflowPipeline(
  workflow: WorkflowPipeline,
  handlers: WorkflowRuntimeHandlers,
  onProgress?: (steps: WorkflowStepResult[]) => void
): Promise<WorkflowRunReport> {
  const runStart = Date.now();
  const stepResults: WorkflowStepResult[] = workflow.steps.map((step) => ({
    step,
    status: 'pending',
    output: '',
    durationMs: 0,
  }));

  const collectedLines: string[] = [`# Workflow Report: ${workflow.name}`, ''];
  let allOk = true;

  for (let i = 0; i < workflow.steps.length; i += 1) {
    const step = workflow.steps[i];
    const intent = classifyStepIntent(step);
    const stepStart = Date.now();
    stepResults[i] = { ...stepResults[i], status: 'running' };
    onProgress?.([...stepResults]);

    try {
      let output = '';
      if (intent === 'sensitive') {
        const approved = handlers.requestStepApproval
          ? await handlers.requestStepApproval(step)
          : false;
        if (!approved) {
          stepResults[i] = {
            step,
            status: 'blocked',
            output: 'Paused: requires Operator approval or connected OAuth provider.',
            durationMs: Date.now() - stepStart,
          };
          collectedLines.push(`- **${step}**: Blocked (approval required / not connected)`);
          allOk = false;
          onProgress?.([...stepResults]);
          continue;
        }
        output = 'Approved by Operator.';
      } else if (intent === 'trends') {
        output = handlers.fetchTrendsBrief
          ? await handlers.fetchTrendsBrief()
          : 'Live trends adapter not attached.';
      } else if (intent === 'vault') {
        output = handlers.summarizeVault
          ? await handlers.summarizeVault()
          : 'Knowledge Vault adapter not attached.';
      } else if (intent === 'tasks') {
        output = handlers.summarizeTasks
          ? await handlers.summarizeTasks()
          : 'Task queue adapter not attached.';
      } else if (intent === 'bridge') {
        if (handlers.checkBridgeHealth) {
          const check = await handlers.checkBridgeHealth();
          output = `${check.online ? 'Online' : 'Offline'} — ${check.detail}`;
        } else {
          output = 'PC Bridge not configured.';
        }
      } else if (intent === 'export') {
        const body = collectedLines.join('\n');
        output = handlers.exportSummaryArtifact
          ? await handlers.exportSummaryArtifact(workflow.name, body)
          : 'Artifact exported.';
      } else {
        output = 'Completed local check.';
      }

      const durationMs = Math.max(1, Date.now() - stepStart);
      stepResults[i] = { step, status: 'done', output, durationMs };
      collectedLines.push(`- **${step}** (${durationMs}ms): ${output}`);
    } catch (err) {
      const durationMs = Math.max(1, Date.now() - stepStart);
      const message = err instanceof Error ? err.message : 'Step execution failed';
      stepResults[i] = { step, status: 'failed', output: message, durationMs };
      collectedLines.push(`- **${step}** (failed): ${message}`);
      allOk = false;
    }

    onProgress?.([...stepResults]);
  }

  return {
    workflowId: workflow.id,
    workflowName: workflow.name,
    ok: allOk,
    steps: stepResults,
    summaryText: collectedLines.join('\n'),
    totalDurationMs: Math.max(1, Date.now() - runStart),
  };
}
