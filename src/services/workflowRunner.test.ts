import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { runWorkflowPipeline } from './workflowRunner';

describe('workflowRunner', () => {
  it('executes real handlers in order and captures artifact export', async () => {
    let exportedBody = '';
    const report = await runWorkflowPipeline(
      {
        id: 'wf-1',
        name: 'Morning Brief',
        trigger: 'Manual',
        steps: ['Fetch live news trends', 'Check knowledge vault', 'Export markdown report'],
        active: true,
        lastRun: 'Never',
        runsToday: 0,
      },
      {
        fetchTrendsBrief: async () => '5 live headlines loaded',
        summarizeVault: async () => '4 vault docs ready',
        exportSummaryArtifact: async (_title, content) => {
          exportedBody = content;
          return 'Saved morning-brief.md';
        },
      }
    );

    assert.equal(report.ok, true);
    assert.equal(report.steps.length, 3);
    assert.equal(report.steps.every((s) => s.status === 'done'), true);
    assert.equal(exportedBody.includes('5 live headlines loaded'), true);
    assert.equal(exportedBody.includes('4 vault docs ready'), true);
  });

  it('blocks sensitive steps when operator approval is denied or missing', async () => {
    const report = await runWorkflowPipeline(
      {
        id: 'wf-2',
        name: 'Outbound Mail',
        trigger: 'Manual',
        steps: ['Send email digest'],
        active: true,
        lastRun: 'Never',
        runsToday: 0,
      },
      {
        requestStepApproval: async () => false,
      }
    );

    assert.equal(report.ok, false);
    assert.equal(report.steps[0].status, 'blocked');
  });
});
