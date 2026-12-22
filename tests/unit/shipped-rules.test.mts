// The rules the modules ship (spec "Shipped rules"): the set, that each parses against the real stop
// predicates, that the two stop-gated ones need their switch, and that the copies of this repository's
// own rules stay byte-identical to them.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { parseRule } from '../../modules/hooked-rules/src/hooked-rules/lib/rules.mts';
import { STOP_PREDICATES } from '../../modules/hooked-rules/src/hooked-rules/lib/stops-config.mts';

const REPO = join(import.meta.dirname, '..', '..');
const MODULES = join(REPO, 'modules');

function shipped(): Map<string, string> {
  const found = new Map<string, string>();
  for (const module of readdirSync(MODULES)) {
    const dir = join(MODULES, module, 'rules');
    let files: string[] = [];
    try {
      files = readdirSync(dir).filter((f) => f.endsWith('.md'));
    } catch {
      continue;
    }
    for (const file of files) {
      const name = file.slice(0, -3);
      const path = join(dir, file);
      assert.ok(!found.has(name), `rule name "${name}" is shipped twice: ${found.get(name)} and ${path}`);
      found.set(name, path);
    }
  }
  return found;
}

const read = (path: string) => readFileSync(path, 'utf8');
const rules = shipped();
const own = (name: string) => read(join(REPO, '.agents', 'hooked-rules', `repo-${name}.md`));
function head(text: string): string {
  const close = text.indexOf('\n---\n', 4);
  assert.ok(close > 0, 'the rule has no closing --- line');
  return text.slice(0, close + 5);
}

test('the modules ship exactly these rules', () => {
  assert.deepEqual([...rules.keys()].sort(), [
    'commit-types',
    'conductor-run',
    'harness-read-only',
    'head-review-ready',
    'push-verified',
    'search-first',
    'superspec-finalize',
  ]);
});

test('every shipped rule parses with the real stop predicates', () => {
  for (const [name, path] of rules) {
    assert.doesNotThrow(() => parseRule(name, read(path), { stops: STOP_PREDICATES }), path);
  }
});

test('the stop-gated rules throw while their predicate is off', () => {
  for (const name of ['conductor-run', 'superspec-finalize']) {
    assert.throws(() => parseRule(name, read(rules.get(name)!), { stops: [] }), rules.get(name));
  }
});

test('the copied rules equal this repository own rules byte for byte', () => {
  for (const name of ['push-verified', 'search-first', 'superspec-finalize', 'conductor-run', 'head-review-ready']) {
    assert.equal(read(rules.get(name)!), own(name), rules.get(name));
  }
});

test('commit-types keeps the frontmatter and drops the repository-specific body', () => {
  const text = read(rules.get('commit-types')!);
  assert.equal(head(text), head(own('commit-types')));
  const body = text.slice(head(text).length);
  assert.doesNotMatch(body, /bump/i);
  assert.doesNotMatch(body, /\b92\b/);
});
