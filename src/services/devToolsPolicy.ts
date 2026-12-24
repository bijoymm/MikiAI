/**
 * MIKI Allowlisted Developer Tools Policy (Phase 7)
 * -------------------------------------------------
 * Strictly validates developer commands before dispatching them to the
 * PC Bridge. Blocks shell chaining, redirection, command substitution,
 * and destructive executables.
 */

export interface DevToolPreset {
  id: string;
  label: string;
  group: 'git' | 'docker' | 'system';
  command: string;
  description: string;
}

export const DEV_TOOL_PRESETS: DevToolPreset[] = [
  {
    id: 'git-status',
    label: 'Git Status',
    group: 'git',
    command: 'git status --short',
    description: 'Check modified and untracked repository files.',
  },
  {
    id: 'git-log',
    label: 'Recent Commits',
    group: 'git',
    command: 'git log -n 10 --oneline',
    description: 'List the last 10 commits in compact format.',
  },
  {
    id: 'git-branch',
    label: 'Git Branches',
    group: 'git',
    command: 'git branch -a',
    description: 'Show local and remote branches.',
  },
  {
    id: 'docker-ps',
    label: 'Docker Containers',
    group: 'docker',
    command: 'docker ps --format table',
    description: 'List running Docker containers.',
  },
  {
    id: 'docker-images',
    label: 'Docker Images',
    group: 'docker',
    command: 'docker images',
    description: 'Inspect locally cached Docker images.',
  },
  {
    id: 'node-version',
    label: 'Node Version',
    group: 'system',
    command: 'node --version',
    description: 'Confirm installed Node.js runtime version.',
  },
];

const SHELL_METACHAR_RE = /[;&|`$<>\\\r\n]/;

const ALLOWED_COMMAND_PATTERNS: Array<{ re: RegExp; risk: 'low' | 'medium' }> = [
  { re: /^git\s+(?:status(?:\s+--short)?|log(?:\s+-n\s+\d{1,3})?(?:\s+--oneline)?|diff(?:\s+--stat)?|branch(?:\s+-a)?|rev-parse(?:\s+--show-toplevel|\s+HEAD)?|remote\s+-v)$/i, risk: 'low' },
  { re: /^docker\s+(?:ps(?:\s+-a|\s+--format table)?|images|info|version)$/i, risk: 'low' },
  { re: /^docker\s+logs\s+[\w.\-]+(\s+--tail\s+\d{1,4})?$/i, risk: 'low' },
  { re: /^(node|python|python3|npm|npx)\s+(--version|-v)$/i, risk: 'low' },
  { re: /^docker\s+restart\s+[\w.\-]+$/i, risk: 'medium' },
  { re: /^git\s+(fetch|pull)(\s+[\w./\-]+)*$/i, risk: 'medium' },
];

export type DevToolValidation =
  | { allowed: true; command: string; risk: 'low' | 'medium' }
  | { allowed: false; reason: string };

export function validateDevToolCommand(raw: string): DevToolValidation {
  const cmd = raw.trim();
  if (!cmd) {
    return { allowed: false, reason: 'Command cannot be empty.' };
  }
  if (cmd.length > 160) {
    return { allowed: false, reason: 'Command exceeds 160 character safety limit.' };
  }
  if (SHELL_METACHAR_RE.test(cmd)) {
    return {
      allowed: false,
      reason: 'Blocked: shell operators (;, &, |, $, backticks, redirects) are disallowed.',
    };
  }
  for (const rule of ALLOWED_COMMAND_PATTERNS) {
    if (rule.re.test(cmd)) {
      return { allowed: true, command: cmd, risk: rule.risk };
    }
  }
  return {
    allowed: false,
    reason: 'Blocked: only allowlisted Git, Docker, and runtime version checks are permitted.',
  };
}
