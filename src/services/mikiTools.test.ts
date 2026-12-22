import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  isToolAutoApprovable,
  MIKI_GEMINI_FUNCTION_TOOLS,
  TOOL_SCHEMA_TOKEN_ESTIMATE,
} from './mikiTools';

describe('mikiTools', () => {
  it('defines all 6 concise hybrid tool schemas within a tight free-tier token budget', () => {
    const names = MIKI_GEMINI_FUNCTION_TOOLS.map((t) => t.name);
    assert.deepEqual(names, [
      'control_pc_app_and_terminal',
      'control_mouse_keyboard_screen',
      'manage_local_files_and_docs',
      'manage_email_and_calendar',
      'web_search_and_automation',
      'schedule_routine_task',
    ]);
    assert.equal(TOOL_SCHEMA_TOKEN_ESTIMATE < 900, true);
  });

  it('auto-approves only low-risk tools when toggle is enabled', () => {
    assert.equal(isToolAutoApprovable('web_search_and_automation', true), true);
    assert.equal(isToolAutoApprovable('control_mouse_keyboard_screen', true), false);
    assert.equal(isToolAutoApprovable('manage_local_files_and_docs', true), false);
    assert.equal(isToolAutoApprovable('web_search_and_automation', false), false);
  });
});
