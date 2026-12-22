// superspec-setup's two whole-file templates (design D4/D5/D6): the hooked rule onboard copies
// and the decision policy it installs. Integration only: the real hook runtime and hooked-rules
// are installed in a temp repo and their copied CLIs run there.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ASSETS } from '../../../../tests/support/assets.mts';
import { runNode } from '../../../../tests/support/process.mts';
import { tempRepo } from '../../../../tests/support/temp.mts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const REMINDER = join(
  ROOT,
  'modules',
  'onboarding',
  'skills',
  'superspec-setup',
  'references',
  'superspec-reminder.md',
);
const POLICY = join(ROOT, 'modules', 'onboarding', 'skills', 'superspec-setup', 'references', 'decision-policy.md');
const REPO_POLICY = join(ROOT, 'openspec', 'decision-policy.md');
const INSTALLED = '.agents/harness/rule-engine/cli.mjs';
const CONFIG = '.agents/harness.json';
const RULE = '.agents/hooked-rules/superspec-reminder.md';
const STOP = 'superspec-finalize-pending';

const cleanups: any[] = [];
after(async () => {
  for (const cleanup of cleanups.reverse()) await cleanup();
});

async function repo(files: Record<string, string> = {}) {
  const r = await tempRepo({ files });
  cleanups.push(r.cleanup);
  return r;
}

const read = (r: any, rel: string) => readFileSync(join(r.dir, rel), 'utf8');
const run = (r: any, script: string, ...args: string[]) => runNode(script, args, { cwd: r.dir });

/** Writes the rule-engine config section, keeping the other tools' sections. */
async function setStops(r: any, stops: string[]): Promise<void> {
  const config = JSON.parse(read(r, CONFIG));
  config['rule-engine'] = { ...(config['rule-engine'] ?? {}), stops };
  await r.write(CONFIG, `${JSON.stringify(config, null, 2)}\n`);
}

/** A temp repo with both harness tools installed and the reminder template copied in. */
async function installedRepo() {
  const r = await repo({ 'AGENTS.md': '' });
  for (const tool of [ASSETS.hookRuntime, ASSETS.ruleEngine, ASSETS.superspecGuards]) {
    const out = await run(r, join(tool, 'cli.mjs'), 'install', '--repo', r.dir);
    assert.equal(out.code, 0, out.stderr);
  }
  await r.write(RULE, readFileSync(REMINDER, 'utf8'));
  return r;
}

/** The merge SKILL.md describes: add the predicate to `stops` only when it is absent. */
const mergeStop = (stops: string[]): string[] => (stops.includes(STOP) ? stops : [...stops, STOP]);

const FRONTMATTER = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/;
function splitRule(text: string): { fm: string; body: string } {
  const match = FRONTMATTER.exec(text);
  assert.ok(match !== null, 'the reminder has frontmatter and a body');
  return { fm: match[1] as string, body: match[2] as string };
}

function list(fm: string, key: string): string[] {
  const line = fm.split('\n').find((candidate) => candidate.startsWith(`${key}: `));
  assert.ok(line !== undefined, `${key} is in the frontmatter`);
  return JSON.parse(line.slice(key.length + 2));
}

test('reminder template passes rule-engine check and pointers --check', async () => {
  const r = await installedRepo();
  await setStops(r, [STOP]);

  for (const args of [['pointers'], ['check'], ['pointers', '--check']]) {
    const out = await run(r, join(r.dir, INSTALLED), ...args);
    assert.equal(out.code, 0, `${args.join(' ')}\n${out.stderr}`);
  }
  assert.ok(read(r, 'AGENTS.md').includes(RULE), 'the AGENTS.md block names the rule');
});

test('stop merge adds no duplicate', async () => {
  const r = await installedRepo();
  await setStops(r, [STOP]);

  // Apply the merge twice; the second pass sees the predicate already on.
  for (let pass = 0; pass < 2; pass += 1) {
    const current = JSON.parse(read(r, CONFIG))['rule-engine'].stops;
    await setStops(r, mergeStop(current));
  }

  assert.deepEqual(JSON.parse(read(r, CONFIG))['rule-engine'].stops, [STOP]);
  const check = await run(r, join(r.dir, INSTALLED), 'check');
  assert.equal(check.code, 0, check.stderr);
});

test("reminder template matches this repository's copy", () => {
  assert.equal(readFileSync(REMINDER, 'utf8'), readFileSync(join(ROOT, RULE), 'utf8'));
});

test('reminder only points', () => {
  const { fm, body } = splitRule(readFileSync(REMINDER, 'utf8'));
  const pointer = fm.split('\n').find((line) => line.startsWith('pointer: '));
  assert.ok(pointer !== undefined, 'the frontmatter has a pointer');
  assert.equal(
    JSON.parse(pointer.slice('pointer: '.length)),
    'Superspec: before each step reread its instructions; decide by openspec/decision-policy.md',
  );

  assert.deepEqual(list(fm, 'skills'), [
    'openspec-new-change',
    'openspec-continue-change',
    'openspec-ff-change',
    'openspec-apply-change',
    'openspec-verify-change',
    'openspec-sync-specs',
    'openspec-archive-change',
  ]);
  assert.deepEqual(list(fm, 'stops'), [STOP]);

  const gates = list(fm, 'gates').map((source) => new RegExp(source, 'u'));
  for (const command of ['gh pr create --title x', 'gh pr ready']) {
    assert.ok(
      gates.some((gate) => gate.test(command)),
      `a gate matches ${command}`,
    );
  }
  for (const command of ['gh pr view', 'gh pr createx', 'git status']) {
    assert.ok(!gates.some((gate) => gate.test(command)), `no gate matches ${command}`);
  }
  const commands = list(fm, 'commands').map((source) => new RegExp(source, 'u'));
  assert.ok(
    commands.some((command) => command.test('git push origin main')),
    'a command matches git push',
  );
  assert.ok(
    !commands.some((command) => command.test('git status; echo push')),
    'no command matches a push word after a separator',
  );

  assert.ok(
    body.includes('Read `openspec/decision-policy.md` in full before you act'),
    'the body says to read the policy itself',
  );
  const lines = body.trim().split('\n');
  assert.ok(lines.length <= 6, `the body has ${lines.length} lines, over 6`);
  const places = [
    'openspec instructions <step> --change <name>',
    'finalize',
    'openspec/schemas/superspec/schema.yaml',
    'openspec/decision-policy.md',
  ];
  for (const place of places) {
    assert.ok(body.includes(place), `the body names ${place}`);
  }
  // A line that names no place states what to do, which the schema or the policy already says.
  for (const line of lines) {
    assert.ok(
      places.some((place) => line.includes(place)),
      `the line points to a place: ${line}`,
    );
  }
});

// The cells of each table row, trimmed, without the separator row: one policy is formatted by Biome and
// the other, under openspec/, is not, so only the padding and the separator's dashes may differ.
const rowCells = (rows: readonly string[]): string[][] =>
  rows
    .map((row) =>
      row
        .trim()
        .split('|')
        .slice(1, -1)
        .map((cell) => cell.trim()),
    )
    .filter((cells) => !cells.every((cell) => /^:?-+:?$/.test(cell)));

test('policy template has the required rows', () => {
  const text = readFileSync(POLICY, 'utf8');
  for (const phrase of [
    'No row fits',
    'a task file from an accepted feature RFC',
    'Any other new dependency',
    'every option completes the change',
    'wins over "An open design choice"',
    'only your own design names',
    'conductor run',
    'conductor-run.json',
    'there is no size stop',
    "task's T3 thread",
    'other than Ask in the PR thread',
    "recorded in the change's brainstorm file",
    "recorded in `conductor-questions.md` beside the milestone's plan",
    'home devices',
    "ask as `task-run`'s Park says",
    'no timeout counts as consent',
    "the task's Start section or a gate in the plan",
    'a child that cannot start counts as failing',
    "whose reviewer is already on the session's own model",
    'is an Ask under this policy',
    'or that fix makes a stray write',
    'Review rule',
    'a required check still fails after 5 fix attempts for the same root cause, counted across pushes for the run',
  ]) {
    assert.ok(text.includes(phrase), `the policy has ${phrase}`);
  }
  const conductor = text.split('\n').filter((line) => line.startsWith('| In a conductor run'));
  for (const old of ['blocked', 'copied to the issue', 'posted to the issue', 'frees its slot']) {
    assert.ok(!conductor.join('\n').includes(old), `no conductor row says "${old}"`);
  }
  for (const schemaText of ['change/<change-name>', 'finalize copies']) {
    assert.ok(!text.includes(schemaText), `the policy does not restate ${schemaText}`);
  }
  const rows = text.split('\n').filter((line) => line.startsWith('|'));
  assert.equal(rows.length - 2, 21, 'the twenty-one decision rows, plus a header and separator');
  assert.ok(rows.at(-1)!.includes('No row fits'), 'the last row is "No row fits"');
  assert.equal(conductor.length, 9, 'nine conductor-run rows');
  const at = (prefix: string) => rows.findIndex((row) => row.startsWith(prefix));
  const reviewerRow = rows.findIndex((row) => row.includes('a child that cannot start counts as failing'));
  assert.equal(
    reviewerRow,
    at('| A procedural question from a framework skill') + 1,
    'the reviewer row follows the procedural row',
  );
  assert.ok(reviewerRow < at('| In a conductor run'), 'the reviewer row comes before the conductor rows');

  const repoRows = readFileSync(REPO_POLICY, 'utf8')
    .split('\n')
    .filter((line) => line.startsWith('|'));
  assert.deepEqual(rowCells(rows), rowCells(repoRows), "the template's rows are this repository's policy rows");
  for (const [name, table] of [
    ['template', rows],
    ['repository copy', repoRows],
  ] as const) {
    assert.ok(!table.join('\n').includes('\\`'), `${name} uses plain backticks, not escaped ones`);
  }
});

// ---- the rule fires at its moments ---------------------------------------------------------------
// The criterion "the reminder fired at a PR command and at the finalize stop" is checked against the
// installed rule with the same functions the handler runs: the gate and command decisions, the
// finalize-pending predicate, and the stop block's text.

const shellEvent = (type: 'tool.before' | 'tool.after', command: string) => ({
  type,
  host: 'claude-code',
  tool: { name: 'Bash', kind: 'shell', input: { command } },
  command,
  ...(type === 'tool.after' ? { ok: true } : {}),
});

test('the reminder fires at a PR command, a push, an instructions call and the finalize stop', async () => {
  const r = await installedRepo();
  await setStops(r, [STOP]);
  const { loadRules } = await import(pathToFileURL(join(ASSETS.ruleEngine, 'lib/rules.mjs')).href);
  const { decide, blockText } = await import(pathToFileURL(join(ASSETS.ruleEngine, 'lib/deliver.mjs')).href);
  const { changeRoots } = await import(pathToFileURL(join(ASSETS.superspecGuards, 'lib/git-layout.mjs')).href);
  const { finalizePending, STOP_LINE } = await import(
    pathToFileURL(join(ASSETS.superspecGuards, 'lib/finalize.mjs')).href
  );
  const { rules, errors } = loadRules(r.dir, { stops: [STOP] });
  assert.deepEqual(errors, []);
  assert.equal(rules.length, 1);
  const rule = rules[0];
  const { body } = splitRule(readFileSync(join(r.dir, RULE), 'utf8'));
  const first = body.trim().split('\n')[0] as string;
  const empty = { version: 1, generation: 0, entries: {}, reported: [] };

  for (const [command, expected] of [
    ['gh pr create --title x', 'deny'],
    ['gh pr ready', 'deny'],
    ['git push origin main', 'context'],
    ['openspec instructions brainstorm --change x', 'context'],
  ] as const) {
    const type = expected === 'deny' ? 'tool.before' : 'tool.after';
    const result = decide(rules, structuredClone(empty), shellEvent(type, command)).result as any;
    assert.equal(typeof result?.[expected], 'string', `${command} returns ${expected}`);
    assert.ok(result[expected].includes(first), `${command} carries the reminder body`);
  }

  await r.write('openspec/changes/x/apply.md', '# Apply\n\n**Iteration**: `1`\n');
  const pending = finalizePending(changeRoots(r.dir), ['x']);
  assert.deepEqual(
    pending.map((change: any) => [change.name, change.iteration]),
    [['x', 1]],
    'a change with an apply receipt and no finalize receipt is pending',
  );
  const block = blockText([rule], STOP_LINE('x'));
  assert.ok(block.includes('no finalize receipt'), 'the stop block names the finalize receipt');
  assert.ok(block.includes(first), 'the stop block carries the reminder body');
});
