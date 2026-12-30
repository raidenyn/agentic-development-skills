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

const BASE_HEADINGS = [
  'A1. Short root instruction file (AGENTS.md) that acts as a map',
  'A2. Nested per-package instruction files',
  'A3. Path-scoped language rules',
  'A4. Repo docs as system of record',
  'A5. Instruction hygiene and periodic audit',
  'A6. Skills for repeatable procedures',
  'A7. Vendored references for fast-moving dependencies',
  'A8. Session-start context pre-hydration',
  'B1. One spec system, validated in CI',
  'B2. Every task carries its own verification command',
  'B3. TDD gate during apply',
  'B4. Archive and sync before merge',
  'B5. Spec→task→PR traceability',
  'B6. Ceremony scaled to risk',
  'B7. Golden principles + scheduled cleanup',
  'C1. One verify entrypoint used everywhere',
  'C2. Fast, strict per-language checks',
  'C3. Compact, machine-readable check output',
  'C4. Error messages that tell the agent how to fix',
  'C5. Progressive verification ladder',
  'C6. Deterministic, model-free merge gate',
  'C7. Affected/change-impact computation (merge-base)',
  'C8. Build caches, read-only for untrusted jobs',
  'C9. Cross-language contracts with breaking-change gates',
  'C10. Architectural boundary sensors',
  'C11. Security sensors',
  'C12. Trustworthy agent-written tests',
  'C13. Independent evaluator in a fresh context',
  'C14. Edit-time diagnostics and read-before-edit guards',
  'C15. Function complexity and length limits',
  'C16. Review covers the merged head',
  'D1. Committed permission rules',
  'D2. Lifecycle hooks as enforced policy',
  'D3. Org-level managed settings',
  'D4. Capability tiers and credential separation',
  'D5. Untrusted-input handling (prompt injection)',
  'E1. One task, one worktree (sparse in big repos)',
  'E2. Worktree bootstrap',
  'E3. Sandbox the agent',
  'E4. Reproducible, CI-identical environment',
  'E5. Bootable app per worktree + runtime visibility',
  'E6. Path for non-Linux builds',
  'E7. Secrets outside the sandbox',
  'F1. Layered code retrieval',
  'F2. Small, curated MCP/tool surface',
  'F3. Context budget and compaction policy',
  'G1. Durable progress and handoff artifacts',
  'G2. Persistent project memory system',
  'H1. Repo-local agent eval suite',
  'H2. Harness change log with expected effect',
  'H3. Agent telemetry',
  'H4. Scaffolding pruning after model upgrades',
  'I1. Dependency automation',
  'I2. Guarded autonomous agent workflows',
  'I3. CI retry cap for agent branches',
  'I4. Small slices: stacked PRs / merge queue',
  'I5. Multi-agent task DAG with ownership leases',
  'I6. Host-neutral harness',
  'I7. Route tasks to models by difficulty',
];

const REFERENCE = join(SKILL_DIR, 'references', 'gate-inventory.md');
const referenceText = (): string => readFileSync(REFERENCE, 'utf8');

test('the gate inventory reference has the table, its parts and no repository path', () => {
  const text = referenceText();
  assert.match(text, /^\| Gate +\| Compares +\| Effect +\| When +\| Goes red in +\| Passes without seeing +\|/m);
  for (const heading of [
    '## The table',
    '## What a gate compares',
    '## Ways to pass without looking',
    '## Negative controls',
    '## Wording',
    '## Meaning audit',
  ])
    assert.ok(text.includes(`\n${heading}\n`), `no heading ${heading}`);
  for (const phrase of [
    'form checked',
    'allow-list',
    'exits 0',
    'weakened test',
    'licence',
    'scenario',
    'about 1%',
    'advisory',
  ])
    assert.ok(text.includes(phrase), `the reference does not say "${phrase}"`);
  assert.ok(!text.includes('modules/') && !text.includes('scripts/'), 'the reference names a repository path');
});

/** The item headings in SKILL.md and the checklist, in file order. */
const itemHeadings = (): string[] =>
  [...`${SKILL}\n${CHECKLIST}`.matchAll(/^### ([A-I]\d+\. .*)$/gm)].map((match) => match[1]!);

test('C17 follows C16, links the reference and is in the report and the procedure', () => {
  const headings = itemHeadings();
  const at = headings.indexOf('C16. Review covers the merged head');
  assert.deepEqual(headings.slice(at, at + 3), [
    'C16. Review covers the merged head',
    'C17. Gates proven on bad input',
    'D1. Committed permission rules',
  ]);
  const item = SKILL.slice(SKILL.indexOf('### C17.'), SKILL.indexOf('### D1.'));
  assert.ok(item.includes('](references/gate-inventory.md)'), 'C17 does not link the reference');
  assert.ok(item.includes('P1'), 'C17 has no priority');
  assert.ok(SKILL.indexOf('## Gate inventory') < SKILL.indexOf('## Already good'), 'no Gate inventory section');
  assert.ok(SKILL.includes('form checked'), 'the Procedure does not word a green run');
  assert.ok(SKILL.slice(SKILL.indexOf('### C13.'), SKILL.indexOf('### C14.')).includes('every gate is green'));
  assert.ok(SKILL.split('\n').length <= 500);
});

test('the item ids and titles before C17 are unchanged', () => {
  assert.deepEqual(
    itemHeadings().filter((heading) => !heading.startsWith('C17.')),
    BASE_HEADINGS,
  );
});
