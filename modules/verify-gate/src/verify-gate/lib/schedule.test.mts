// The tiered scheduler with a fake runCommand: what starts together, what waits, what never starts,
// and which files and variables each command is given.
import assert from 'node:assert/strict';
import { appendFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fakeClock } from '../../../../../tests/support/clock.mts';
import { schedule } from './schedule.mts';
import type { TestContext } from 'node:test';
import type { RunOptions, RunResult } from './run.mts';
import type { Attempt, Check, Inputs, RunContext } from './tier.types.mts';

const check = (id: string, dependsOn: string[] = []): Check => ({ id, command: ['run', id], dependsOn });
const GRAPH = [check('build'), check('integration', ['build']), check('lint')];
const result = (code: number, tail = ''): RunResult => ({
  code,
  exitKind: 'exit',
  signal: null,
  timedOut: false,
  spawnError: null,
  tail,
});
const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
};

type Call = { opts: RunOptions; done: (r: RunResult) => void };

// Commands that stay running until the test ends them, by id.
function fixture(t: TestContext, extra: Partial<RunContext> = {}) {
  const stateDir = mkdtempSync(join(tmpdir(), 'verify-schedule-'));
  t.after(() => rmSync(stateDir, { recursive: true, force: true }));
  const clock = fakeClock();
  const started: string[] = [];
  const calls = new Map<string, Call>();
  const runCommand = (opts: RunOptions) =>
    new Promise<RunResult>((done) => {
      const id = opts.argv[1]!;
      started.push(id);
      calls.set(id, { opts, done });
    });
  const ctx: RunContext = {
    repoRoot: '/repo',
    stateDir,
    trigger: 'turn-end',
    hook: true,
    spawn: () => Promise.reject(new Error('the fake runCommand starts no process')),
    clock,
    signal: new AbortController().signal,
    deadline: clock.now() + 10_000,
    runCommand,
    elapsedNow: clock.now,
    ...extra,
  };
  const attempt = (pending: [string, string[] | null][]): Attempt => ({
    dir: stateDir,
    inputs: { base: 'b1', branchPaths: ['A', 'B'] } as Inputs,
    ids: GRAPH.map((c) => c.id),
    pending: new Map(pending),
  });
  const env = (id: string) => calls.get(id)!.opts.env!;
  return {
    stateDir,
    clock,
    started,
    calls,
    ctx,
    attempt,
    env,
    end: (id: string, r = result(0)) => calls.get(id)!.done(r),
  };
}
const everything: [string, string[] | null][] = GRAPH.map((c) => [c.id, ['A']]);

test('ready commands start together, a failed prerequisite blocks, results keep declaration order', async (t) => {
  const f = fixture(t);
  const all = schedule(GRAPH, f.attempt(everything), f.ctx);
  await settle();
  assert.deepEqual(f.started, ['build', 'lint']);
  await f.clock.advance(100);
  f.end('lint');
  await settle();
  await f.clock.advance(50);
  f.end('build', result(2, 'broken\n'));
  const outcomes = await all;
  assert.deepEqual(f.started, ['build', 'lint']);
  assert.deepEqual(
    outcomes.map((o) => [o.id, o.state]),
    [
      ['build', 'failed'],
      ['integration', 'blocked'],
      ['lint', 'passed'],
    ],
  );
  assert.deepEqual(outcomes[0]!.failure, {
    argv: ['run', 'build'],
    exitKind: 'exit',
    code: 2,
    signal: null,
    tail: 'broken\n',
  });
  assert.equal(outcomes[1]!.reason, 'waits for build');
  assert.equal(outcomes[0]!.endedAt! - outcomes[0]!.startedAt!, 150);
  assert.equal(outcomes[2]!.endedAt! - outcomes[2]!.startedAt!, 100);
});

test('a consumer starts only after its prerequisite passed', async (t) => {
  const f = fixture(t);
  const all = schedule(GRAPH, f.attempt(everything), f.ctx);
  await settle();
  f.end('build');
  await settle();
  assert.deepEqual(f.started, ['build', 'lint', 'integration']);
  f.end('integration');
  f.end('lint');
  assert.deepEqual(
    (await all).map((o) => o.state),
    ['passed', 'passed', 'passed'],
  );
});

test('a current prerequisite is not run again and lets its consumer start', async (t) => {
  const f = fixture(t);
  const all = schedule(GRAPH, f.attempt([['integration', ['A']]]), f.ctx);
  await settle();
  assert.deepEqual(f.started, ['integration']);
  f.end('integration');
  assert.deepEqual(
    (await all).map((o) => o.state),
    ['cached', 'passed', 'cached'],
  );
});

test('each command has its own pending list and phase file, and the branch list is shared', async (t) => {
  const f = fixture(t);
  const all = schedule(
    GRAPH,
    f.attempt([
      ['build', [' B ']],
      ['lint', []],
    ]),
    f.ctx,
  );
  await settle();
  const [build, lint] = [f.env('build'), f.env('lint')];
  assert.equal(readFileSync(build.VERIFY_PENDING_FILES!, 'utf8'), ' B \n');
  assert.equal(readFileSync(lint.VERIFY_PENDING_FILES!, 'utf8'), '');
  assert.equal(build.VERIFY_CHANGED_FILES, lint.VERIFY_CHANGED_FILES);
  assert.equal(readFileSync(build.VERIFY_CHANGED_FILES!, 'utf8'), 'A\nB\n');
  assert.notEqual(build.VERIFY_PHASES_FILE, lint.VERIFY_PHASES_FILE);
  assert.equal(build.VERIFY_BASE, 'b1');
  assert.equal(build.VERIFY_TRIGGER, 'turn-end');
  appendFileSync(build.VERIFY_PHASES_FILE!, '{"phase":"build","ms":7,"ok":true}\n');
  appendFileSync(lint.VERIFY_PHASES_FILE!, '{"phase":"lint","ms":3,"ok":true}\n');
  f.end('lint');
  f.end('build');
  const outcomes = await all;
  assert.equal(outcomes[0]!.phases, 'build:7:1');
  assert.equal(outcomes[2]!.phases, 'lint:3:1');
  assert.equal(existsSync(build.VERIFY_CHANGED_FILES!), false, 'the lists go with the run');
  assert.deepEqual(readdirSync(f.stateDir), []);
});

test('inherited variables are unset: the edited file, pending on a broad check, phases on a manual run', async (t) => {
  const f = fixture(t, { hook: false });
  const all = schedule([check('lint')], f.attempt([['lint', null]]), f.ctx);
  await settle();
  const env = f.env('lint');
  for (const name of ['VERIFY_FILE', 'VERIFY_PENDING_FILES', 'VERIFY_PHASES_FILE']) {
    assert.ok(Object.hasOwn(env, name), `${name} is named`);
    assert.equal(env[name], undefined);
  }
  assert.ok(env.VERIFY_CHANGED_FILES);
  f.end('lint');
  await all;
});

test('nothing starts after the deadline or an abort', async (t) => {
  const late = fixture(t);
  await late.clock.advance(10_000);
  const expired = await schedule(GRAPH, late.attempt(everything), late.ctx);
  assert.deepEqual(late.started, []);
  assert.deepEqual(
    expired.map((o) => o.state),
    ['blocked', 'blocked', 'blocked'],
  );
  const gone = fixture(t, { signal: AbortSignal.abort() });
  await schedule(GRAPH, gone.attempt(everything), gone.ctx);
  assert.deepEqual(gone.started, []);
});

test('a consumer whose prerequisite used up the time does not start', async (t) => {
  const f = fixture(t);
  const all = schedule(GRAPH, f.attempt(everything), f.ctx);
  await settle();
  await f.clock.advance(10_000);
  f.end('build');
  f.end('lint');
  const outcomes = await all;
  assert.deepEqual(f.started, ['build', 'lint']);
  assert.equal(outcomes[1]!.reason, 'the time ran out');
});

test('every command runs under the shared deadline and signal', async (t) => {
  const f = fixture(t);
  const all = schedule([check('lint')], f.attempt([['lint', []]]), f.ctx);
  await settle();
  const { opts } = f.calls.get('lint')!;
  assert.equal(opts.deadline, f.ctx.deadline);
  assert.equal(opts.signal, f.ctx.signal);
  assert.equal(opts.cwd, '/repo');
  f.end('lint', { ...result(0), code: null, exitKind: 'spawn-error', spawnError: 'could not start run: ENOENT' });
  const [lint] = await all;
  assert.equal(lint!.state, 'failed');
  assert.equal(lint!.tail, 'could not start run: ENOENT');
});
