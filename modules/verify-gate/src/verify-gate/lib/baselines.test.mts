// The per-command records on real files in a temp folder, with hand-made inputs: what each command
// is handed next, what a pass, a failure and a reset leave behind, and what the two proofs need.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { begin, evidence, finish, InputError } from './baselines.mts';
import type { TestContext } from 'node:test';
import type { Check, Inputs, Level } from './tier.types.mts';

const check = (id: string): Check => ({ id, command: ['run', id], dependsOn: [] });
const FAST = [check('lint'), check('unit')];
const ALL = [...FAST, check('build')];

function stateDir(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), 'verify-tiers-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const inputs = (files: Record<string, string>, branchPaths: string[], extra: Partial<Inputs> = {}): Inputs => ({
  branch: 'refs/heads/work',
  head: 'h1',
  base: 'b1',
  policy: 'p1',
  tree: JSON.stringify(files),
  stat: 's',
  branchPaths,
  fingerprints: new Map(Object.entries(files)),
  blobs: new Map(),
  ...extra,
});
const run = (dir: string, input: Inputs, passed: string[], level: Level = 'turn-end', clean = false) => {
  const a = begin(dir, input, ALL, level === 'turn-end' ? FAST : ALL);
  finish(a, passed, level, clean);
  return a;
};
const pendingOf = (dir: string, input: Inputs, checks = ALL) => begin(dir, input, ALL, checks).pending;

test('each command is handed the changes since its own last pass', (t) => {
  const dir = stateDir(t);
  const first = run(dir, inputs({ A: '1' }, ['A']), ['lint', 'unit']);
  assert.deepEqual(first.pending.get('unit'), ['A']);
  const second = run(dir, inputs({ A: '1', B: '1' }, ['A', 'B']), ['lint']);
  assert.deepEqual(second.pending.get('lint'), ['B']);
  assert.deepEqual(second.pending.get('unit'), ['B']);
  const a = begin(dir, inputs({ A: '1', B: '1', C: '1' }, ['A', 'B', 'C']), ALL, ALL);
  assert.deepEqual(a.pending.get('unit'), ['B', 'C']);
  assert.deepEqual(a.pending.get('lint'), ['C']);
  assert.deepEqual(a.pending.get('build'), ['A', 'B', 'C'], 'its first use gets the branch diff');
});

test('a fresh checkout that matches the base still runs, with empty lists', (t) => {
  assert.deepEqual(
    [...pendingOf(stateDir(t), inputs({ A: '1' }, []))],
    [
      ['lint', []],
      ['unit', []],
      ['build', []],
    ],
  );
});

test('unchanged content leaves nothing pending', (t) => {
  const dir = stateDir(t);
  const same = inputs({ A: '1' }, ['A']);
  run(dir, same, ['lint', 'unit', 'build'], 'task-end');
  assert.equal(pendingOf(dir, same).size, 0);
});

test('a failure is retried when its list is empty again', (t) => {
  const dir = stateDir(t);
  const passed = inputs({ A: '1' }, []);
  run(dir, passed, ['lint', 'unit']);
  run(dir, inputs({ A: '2' }, ['A']), []);
  const back = pendingOf(dir, passed, FAST);
  assert.deepEqual(back.get('unit'), []);
  assert.deepEqual(back.get('lint'), []);
});

test('an interrupted run leaves its commands outstanding', (t) => {
  const dir = stateDir(t);
  const input = inputs({ A: '1' }, []);
  run(dir, input, ['lint', 'unit']);
  begin(dir, inputs({ A: '2' }, ['A']), ALL, FAST);
  assert.deepEqual([...pendingOf(dir, input, FAST).keys()], ['lint', 'unit']);
});

test('deletions, reversions and stat-only changes are pending', (t) => {
  const dir = stateDir(t);
  run(dir, inputs({ A: '2', B: '1', C: '1' }, ['A']), ['lint', 'unit']);
  assert.deepEqual(pendingOf(dir, inputs({ A: '1', C: '1-touched' }, []), FAST).get('lint'), ['A', 'B', 'C']);
});

for (const [name, change] of [
  ['branch switch', { branch: 'refs/heads/other' }],
  ['merge base change', { base: 'b2' }],
  ['policy change', { policy: 'p2' }],
] as [string, Partial<Inputs>][]) {
  test(`a ${name} makes every command broad until it passes itself`, (t) => {
    const dir = stateDir(t);
    run(dir, inputs({ A: '1' }, ['A']), ['lint', 'unit', 'build'], 'task-end');
    const next = inputs({ A: '1' }, [], change);
    const fast = run(dir, next, ['lint']);
    assert.equal(fast.pending.get('unit'), null);
    const a = begin(dir, next, ALL, ALL);
    assert.equal(a.pending.get('build'), null, 'a fast pass does not clear the deferred command');
    assert.equal(a.pending.get('unit'), null, 'a failed broad check stays broad');
    assert.equal(a.pending.has('lint'), false);
  });
}

test('a new HEAD on the same branch and base keeps every pass', (t) => {
  const dir = stateDir(t);
  run(dir, inputs({ A: '1' }, ['A']), ['lint', 'unit', 'build'], 'task-end');
  assert.equal(pendingOf(dir, inputs({ A: '1' }, ['A'], { head: 'h2' })).size, 0);
});

const RECORD = { version: 1, context: { branch: 'refs/heads/work', base: 'b1', policy: 'p1' }, commands: {} };
for (const [name, text] of [
  ['truncated', '{"version":1,'],
  ['of another version', JSON.stringify({ ...RECORD, version: 2, snapshots: {}, taskEnd: null })],
  ['without its snapshots', JSON.stringify(RECORD)],
  [
    'pointing at a missing snapshot',
    JSON.stringify({
      ...RECORD,
      commands: { lint: { snapshot: 'gone', retry: false, broad: false } },
      snapshots: {},
      taskEnd: null,
    }),
  ],
] as [string, string][]) {
  test(`a record ${name} falls back to broad checks`, (t) => {
    const dir = stateDir(t);
    writeFileSync(join(dir, 'tiers.json'), text);
    const input = inputs({ A: '1' }, ['A']);
    const a = begin(dir, input, ALL, FAST);
    assert.equal(a.pending.get('lint'), null);
    finish(a, ['lint', 'unit'], 'turn-end', false);
    assert.equal(pendingOf(dir, input).get('build'), null);
  });
}

test('state that cannot be read or replaced is unusable input', (t) => {
  const dir = stateDir(t);
  mkdirSync(join(dir, 'tiers.json'));
  assert.throws(
    () => begin(dir, inputs({}, []), ALL, FAST),
    (err: InputError) => err instanceof InputError && err.input === 'state',
  );
});

test('a pending path the list cannot carry is refused', (t) => {
  for (const path of ['a\nb', 'a\uFFFDb']) {
    const dir = stateDir(t);
    run(dir, inputs({ [path]: '1' }, []), ['lint', 'unit']);
    assert.throws(
      () => pendingOf(dir, inputs({ [path]: '2' }, []), FAST),
      (err: InputError) => err.input === 'path',
    );
  }
});

test('only maps a command still refers to are kept', (t) => {
  const dir = stateDir(t);
  const kept = () => Object.keys(JSON.parse(readFileSync(join(dir, 'tiers.json'), 'utf8')).snapshots).length;
  run(dir, inputs({ A: '1' }, ['A']), ['lint', 'unit', 'build'], 'task-end');
  assert.equal(kept(), 1);
  run(dir, inputs({ A: '2' }, ['A']), ['lint']);
  assert.equal(kept(), 2);
  run(dir, inputs({ A: '3' }, ['A']), ['lint', 'unit', 'build'], 'task-end');
  assert.equal(kept(), 1);
});

test('evidence follows the current content, each level by its own commands', (t) => {
  const dir = stateDir(t);
  const input = inputs({ A: '1' }, ['A']);
  const at = (level: Level, i = input) => evidence(dir, i, level === 'turn-end' ? FAST : ALL, level);
  assert.equal(at('turn-end'), 'none');
  run(dir, input, ['lint', 'unit']);
  assert.equal(at('turn-end'), null);
  assert.equal(at('task-end'), 'none');
  run(dir, input, ['build'], 'task-end', false);
  assert.equal(at('task-end'), 'none', 'a dirty task-end binds nothing');
  run(dir, input, [], 'task-end', true);
  assert.equal(at('task-end'), null, 'a cached clean task-end binds HEAD');
  assert.equal(at('task-end', { ...input, head: 'h2' }), 'head');
  assert.equal(at('turn-end', { ...input, head: 'h2' }), null);
  assert.equal(at('turn-end', inputs({ A: '2' }, ['A'])), 'inputs');
  assert.equal(at('task-end', inputs({ A: '2' }, ['A'])), 'inputs');
  assert.equal(at('turn-end', { ...input, policy: 'p2' }), 'inputs');
  run(dir, inputs({ A: '2' }, ['A']), ['lint']);
  assert.equal(at('turn-end', inputs({ A: '2' }, ['A'])), 'none');
  assert.equal(at('task-end'), 'none', 'a new attempt revokes the task-end evidence');
});
