// The rules the modules ship (spec "Shipped rules"): the set, that each parses against the real stop
// predicates, that the two stop-gated ones need their switch, and that this repository enables
// shipped rules instead of keeping copies of them.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { parseRule } from '../../modules/rule-engine/src/rule-engine/lib/rules.mts';

const STOPS = ['conductor-phase-open', 'superspec-finalize-pending'];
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
const OWN_RULES = join(REPO, '.agents', 'hooked-rules');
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

test('every shipped rule parses with its stops on', () => {
  for (const [name, path] of rules) {
    assert.doesNotThrow(() => parseRule(name, read(path), { stops: STOPS }), path);
  }
});

test('the stop-gated rules throw while their predicate is off', () => {
  for (const name of ['conductor-run', 'superspec-finalize']) {
    assert.throws(() => parseRule(name, read(rules.get(name)!), { stops: [] }), rules.get(name));
  }
});

test('this repository enables shipped rules and keeps no copy of them', () => {
  const config = JSON.parse(read(join(REPO, '.agents', 'harness.json')));
  const enabled: string[] = config['hooked-rules'].rules;
  assert.deepEqual([...enabled].sort(), [...rules.keys()].sort());
  const own = readdirSync(OWN_RULES);
  for (const name of rules.keys()) {
    assert.ok(!own.includes(`${name}.md`) && !own.includes(`repo-${name}.md`), `${name} is shipped, not copied`);
  }
});

test('harness-read-only is delivered at the nine tool skills, plain and behind the prefix', () => {
  const parsed = parseRule('harness-read-only', read(rules.get('harness-read-only')!), { stops: STOPS });
  const skills = [
    'agent-harness-hook-runtime',
    'agent-harness-verify-gate',
    'agent-harness-rule-engine',
    'agent-harness-hooked-rules',
    'agent-harness-instruction-files',
    'agent-harness-commits',
    'agent-harness-conductor-guards',
    'agent-harness-superspec-guards',
    'harness-setup',
  ];
  assert.deepEqual([...parsed.skills].sort(), skills.flatMap((name) => [name, `${name}:${name}`]).sort());
});

test('harness-read-only protects the installed tools and says how to change them', () => {
  const parsed = parseRule('harness-read-only', read(rules.get('harness-read-only')!), { stops: STOPS });
  assert.deepEqual(parsed.protects, ['.agents/harness']);
  for (const way of ['`install`', '`update`', 'pins a release']) assert.ok(parsed.body.includes(way), way);
});

test('the skill lists what a protected path does not stop', () => {
  const skill = read(join(MODULES, 'rule-engine', 'skills', 'agent-harness-rule-engine', 'SKILL.md'));
  const section = skill.split('\n## Protected paths\n')[1]?.split('\n## ')[0] ?? '';
  for (const open of ['sed -i', 'MCP', 'symlink', 'letter case', 'another checkout', '0.11.0', '`check`']) {
    assert.ok(section.includes(open), open);
  }
});

test('commit-types names no release rule of this repository', () => {
  const text = read(rules.get('commit-types')!);
  const body = text.slice(head(text).length);
  assert.doesNotMatch(body, /bump/i);
  assert.doesNotMatch(body, /\b92\b/);
});
