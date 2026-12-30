// The recorded Codex CLI hook payloads, with `/REPO` replaced by the test repo root.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const CODEX_FIXTURES = join(import.meta.dirname, 'fixtures', 'codex');

export function codexPayload(name: string, root = '/tmp/agent-harness-fixture-repo'): Record<string, any> {
  const text = readFileSync(join(CODEX_FIXTURES, `${name}.json`), 'utf8').replaceAll('/REPO', root);
  return JSON.parse(text) as Record<string, any>;
}
