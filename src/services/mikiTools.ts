/**
 * MIKI Concise Gemini Function Calling Tool Schemas (Hybrid Edition)
 * ------------------------------------------------------------------
 * Compact JSON schemas designed to minimize free-tier token usage while
 * exposing all 6 modular JARVIS tool groups consistently across Web,
 * Windows Desktop (.exe), and Android (.apk).
 */

import type { RiskLevel } from '../types/miki';

export interface MikiFunctionToolSchema {
  name:
    | 'control_pc_app_and_terminal'
    | 'control_mouse_keyboard_screen'
    | 'manage_local_files_and_docs'
    | 'manage_email_and_calendar'
    | 'web_search_and_automation'
    | 'schedule_routine_task';
  description: string;
  defaultRisk: RiskLevel;
  parameters: {
    type: 'OBJECT';
    properties: Record<string, { type: string; description: string; enum?: string[] }>;
    required: string[];
  };
}

export const MIKI_GEMINI_FUNCTION_TOOLS: MikiFunctionToolSchema[] = [
  {
    name: 'control_pc_app_and_terminal',
    description: 'Open allowlisted Windows apps or run safe Git/Docker/version commands.',
    defaultRisk: 'low',
    parameters: {
      type: 'OBJECT',
      properties: {
        action: { type: 'STRING', description: 'open_app or run_command', enum: ['open_app', 'run_command'] },
        target: { type: 'STRING', description: 'App key (chrome, vscode, notepad, explorer) or allowlisted command' },
      },
      required: ['action', 'target'],
    },
  },
  {
    name: 'control_mouse_keyboard_screen',
    description: 'Move/click mouse, type text, press hotkeys, or capture screen for vision.',
    defaultRisk: 'medium',
    parameters: {
      type: 'OBJECT',
      properties: {
        action: { type: 'STRING', description: 'GUI action', enum: ['screenshot', 'move', 'click', 'type', 'hotkey'] },
        x: { type: 'NUMBER', description: 'Screen X coordinate' },
        y: { type: 'NUMBER', description: 'Screen Y coordinate' },
        text: { type: 'STRING', description: 'Text or hotkey sequence' },
      },
      required: ['action'],
    },
  },
  {
    name: 'manage_local_files_and_docs',
    description: 'List, read, write text files, or find duplicates in Downloads/Documents/Desktop.',
    defaultRisk: 'medium',
    parameters: {
      type: 'OBJECT',
      properties: {
        action: { type: 'STRING', description: 'File op', enum: ['list', 'read', 'write', 'duplicates'] },
        folder: { type: 'STRING', description: 'Allowed folder', enum: ['downloads', 'documents', 'desktop'] },
        filename: { type: 'STRING', description: 'Relative filename or search filter' },
        content: { type: 'STRING', description: 'Text content when writing a file' },
      },
      required: ['action', 'folder'],
    },
  },
  {
    name: 'manage_email_and_calendar',
    description: 'Schedule calendar events or prepare safe .eml email drafts.',
    defaultRisk: 'low',
    parameters: {
      type: 'OBJECT',
      properties: {
        action: { type: 'STRING', description: 'Calendar/Mail op', enum: ['add_event', 'draft_email'] },
        title: { type: 'STRING', description: 'Event title or email subject' },
        to: { type: 'STRING', description: 'Recipient email (for draft_email)' },
        body: { type: 'STRING', description: 'Event notes or email body' },
      },
      required: ['action', 'title'],
    },
  },
  {
    name: 'web_search_and_automation',
    description: 'Fetch live web/news trends or save scraped results to Downloads card.',
    defaultRisk: 'low',
    parameters: {
      type: 'OBJECT',
      properties: {
        query: { type: 'STRING', description: 'Search query or topic' },
        format: { type: 'STRING', description: 'Optional export format', enum: ['none', 'csv', 'md', 'json'] },
      },
      required: ['query'],
    },
  },
  {
    name: 'schedule_routine_task',
    description: 'Register or toggle a recurring routine briefing or health check.',
    defaultRisk: 'low',
    parameters: {
      type: 'OBJECT',
      properties: {
        name: { type: 'STRING', description: 'Routine name' },
        intervalMinutes: { type: 'NUMBER', description: 'Repeat interval in minutes' },
        action: { type: 'STRING', description: 'Task action', enum: ['live-trends-brief', 'vault-audit', 'bridge-health'] },
      },
      required: ['name', 'intervalMinutes', 'action'],
    },
  },
];

export function isToolAutoApprovable(toolName: string, autoApproveSafe: boolean): boolean {
  if (!autoApproveSafe) return false;
  const spec = MIKI_GEMINI_FUNCTION_TOOLS.find((t) => t.name === toolName);
  return spec?.defaultRisk === 'low';
}

export const TOOL_SCHEMA_TOKEN_ESTIMATE = Math.round(
  JSON.stringify(MIKI_GEMINI_FUNCTION_TOOLS).length / 4
);
