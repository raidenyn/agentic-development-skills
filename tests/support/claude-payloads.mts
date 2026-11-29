// The recorded Claude Code hook payloads, with `/REPO` replaced by the test repo root.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export const CLAUDE_FIXTURES = join(import.meta.dirname, 'fixtures', 'claude');
export const FIXTURE_REPO = '/tmp/agent-harness-fixture-repo';

export type ClaudePayload = Record<string, any>;

export function claudePayload(name: string, root = FIXTURE_REPO): ClaudePayload {
  const text = readFileSync(join(CLAUDE_FIXTURES, `${name}.json`), 'utf8').replaceAll('/REPO', root);
  return JSON.parse(text) as ClaudePayload;
}

export function claudePayloadNames(): string[] {
  return readdirSync(CLAUDE_FIXTURES)
    .map((f) => f.replace(/\.json$/, ''))
    .sort();
}
