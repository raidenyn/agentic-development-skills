// The audit's setup map (design D5): one row per setup target, the onboarding skill that sets it up,
// and the checklist items it covers a part of. It reads the checked-in map, the audit skill and the
// checklist, so a target a module no longer has, a skill that does not exist or an item ID that no
// longer exists in the checklist fails here.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

const SKILL_DIR = join(import.meta.dirname, '..', '..', 'skills', 'harness-audit');
const SKILL = readFileSync(join(SKILL_DIR, 'SKILL.md'), 'utf8');
const MAP = readFileSync(join(SKILL_DIR, 'references', 'setup-modules.md'), 'utf8');
const CHECKLIST = readFileSync(join(SKILL_DIR, 'references', 'state-evaluation-automation.md'), 'utf8');
const ROOT = join(import.meta.dirname, '..', '..', '..', '..');

const TARGETS = [
  'hook-runtime',
  'verify-gate',
  'rule-engine',
  'hooked-rules',
  'conductor-guards',
  'superspec-guards',
  'instruction-files',
  'telemetry',
  'commits',
  'Superspec',
];

/** The tools some module ships with the skill that sets up the harness tools. */
function harnessTools(): string[] {
  return readdirSync(join(ROOT, 'modules')).flatMap((name) => {
    const manifest = join(ROOT, 'modules', name, 'module.json');
    if (!existsSync(manifest)) return [];
    const tools = JSON.parse(readFileSync(manifest, 'utf8')).tools ?? {};
    return Object.keys(tools).filter((tool) => tools[tool].skill === 'harness-setup');
  });
}

interface Row {
  target: string;
  skill: string;
  items: string;
}

/** The rows of the map's table, by its column names, or a failed assertion. */
function rows(): Row[] {
  const lines = MAP.split('\n');
  const head = lines.findIndex((line) => line.startsWith('| Target'));
  assert.ok(head >= 0, 'the map has no table headed "Target"');
  const header = lines[head]!.split('|')
    .slice(1, -1)
    .map((cell) => cell.trim());
  assert.deepEqual(header, ['Target', 'Set up by', 'Items and the part covered']);
  const out: Row[] = [];
  for (const line of lines.slice(head + 2)) {
    if (!line.startsWith('|')) break;
    const [target, skill, items] = line
      .split('|')
      .slice(1, -1)
      .map((cell) => cell.trim());
    assert.ok(target && skill && items !== undefined, `a row is short: ${line}`);
    out.push({ target, skill, items });
  }
  return out;
}

const strip = (cell: string): string => cell.replaceAll('`', '');

test('the map has the setup targets of the audit', () => {
  assert.deepEqual(
    rows().map((row) => strip(row.target)),
    TARGETS,
  );
});

test('each harness-setup target is a shipped tool and each row names an existing onboarding skill', () => {
  const tools = harnessTools();
  for (const row of rows()) {
    const skill = strip(row.skill);
    assert.ok(
      existsSync(join(ROOT, 'modules', 'onboarding', 'skills', skill, 'SKILL.md')),
      `${skill} is not an onboarding skill`,
    );
    const target = strip(row.target);
    if (skill !== 'harness-setup' || target === 'telemetry') continue;
    assert.ok(tools.includes(target), `no module ships a tool ${target} with harness-setup`);
  }
});

test('every item has a part, exists in the checklist and is no range', () => {
  for (const row of rows()) {
    const items = row.items;
    if (items === 'none') {
      assert.equal(strip(row.target), 'commits', `only commits may cover no item: ${row.target}`);
      continue;
    }
    const entries = items.split('; ');
    assert.notEqual(entries.length, 0, `${row.target} has an empty item list`);
    for (const entry of entries) {
      const [id, ...rest] = entry.split(': ');
      assert.match(id ?? '', /^[A-I]\d+$/, `${row.target} names a bad item: ${entry}`);
      assert.ok(rest.join(': ').trim().length > 0, `${row.target} names no part for ${id}`);
      assert.ok(SKILL.includes(`### ${id}. `) || CHECKLIST.includes(`### ${id}. `), `the checklist has no item ${id}`);
    }
  }
});

test('SKILL.md links the map and offers setup after the report', () => {
  assert.ok(SKILL.includes('](references/setup-modules.md)'), 'SKILL.md does not link references/setup-modules.md');
  assert.ok(SKILL.includes('**Offer setup.**'), 'the Procedure has no Offer setup step');
  assert.match(SKILL, /^description: .*set up/m, 'the description does not say that the audit offers setup');
});
