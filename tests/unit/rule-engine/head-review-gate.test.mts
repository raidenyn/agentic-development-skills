// The built-in head-review proof (spec "Built-in head-review proof", "Proofs bounded inside the handler
// deadline", design D5, D6, D11): the handler checks each distinct PR its gated segments name, through
// an injected runner or the supervisor's `ctx.spawn`, never asks the runtime for `head-review`, and
// joins the failures into the one proof text the denial shows.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { fakeClock, untilPending } from '../../support/clock.mts';
import { HANG_GUARD_MS } from '../../support/process.mts';
import { fakeRepo } from '../../support/temp.mts';
import { EXEMPT, GATE_SOURCE } from '../../support/head-review-gate.mts';
import { createRuleEngineHandler } from '../../../modules/rule-engine/src/rule-engine/handler.mts';
import { createConductorGuards } from '../../../modules/execution/src/conductor-guards/plugin.mts';
import { PROOF_RESERVE_MS } from '../../../modules/rule-engine/src/rule-engine/lib/deliver.mts';
import { RECOVERY, RECOVERY_NO_PR } from '../../../modules/execution/src/conductor-guards/lib/head-review.mts';
import { spawnRunner } from '../../../modules/execution/src/conductor-guards/lib/head-review-proof.mts';
import type { Clock } from '../../../modules/rule-engine/api/lib/clock.types.mts';
import type {
  PullRequest,
  RunResult,
  Runner,
} from '../../../modules/execution/src/conductor-guards/lib/head-review.types.mts';
import type { Rule } from '../../../modules/rule-engine/src/rule-engine/lib/rules.types.mts';

const cleanups: (() => Promise<void>)[] = [];
after(async () => {
  for (const cleanup of cleanups.reverse()) await cleanup();
});

const MARKER = '<!-- superspec:orientation -->';
const H = `c0ffee1${'0'.repeat(33)}`;
const R = `abc1234${'0'.repeat(33)}`;
const C = `c7c7c7c${'1'.repeat(33)}`;
const OK: RunResult = { code: 0, stdout: '', stderr: '', timedOut: false, truncated: false };
const BODY = 'Ready and merge need a Head review line that covers the PR head.';
const VERIFY_TEXT = 'verify-pass: verify failed';

function rule(requires: string[] = ['head-review'], name = 'repo-head-review-ready.md'): Rule {
  return {
    name,
    path: `.agents/hooked-rules/${name}`,
    sha256: '0'.repeat(64),
    pointer: 'see AGENTS.md',
    skills: [],
    commands: [],
    gates: [{ source: GATE_SOURCE, regex: new RegExp(GATE_SOURCE) }],
    stops: [],
    requires,
    exempt: EXEMPT.map((source) => ({ source, regex: new RegExp(source) })),
    protects: [],
    body: `${BODY}\n`,
  };
}

const prBody = (sha = 'abc1234') =>
  ['Intro', MARKER, `Head review: 1 round, clean, head ${sha}`, '## Decided without you', MARKER].join('\n');

const pullRequest = (n: number): PullRequest => ({
  number: n,
  url: `https://github.com/a/b/pull/${n}`,
  body: prBody(),
  headRefOid: H,
  baseRefName: 'main',
  isDraft: false,
});

type Answer = (
  line: string,
  timeoutMs: number,
) => Partial<RunResult> | undefined | Promise<Partial<RunResult> | undefined>;

// A runner that answers a covered Superspec PR for every selector; `answer` may override a call.
function fakeRunner(answer: Answer = () => undefined) {
  const calls: string[] = [];
  const runner: Runner = async (argv, timeoutMs) => {
    const line = argv.join(' ');
    calls.push(line);
    const own = await answer(line, timeoutMs);
    if (own !== undefined) return { ...OK, ...own };
    const view = /^gh pr view (\d+)/.exec(line);
    if (view) return { ...OK, stdout: JSON.stringify(pullRequest(Number(view[1]))) };
    if (/ remote get-url origin$/.test(line)) return { ...OK, stdout: 'git@github.com:a/b.git\n' };
    if (/ rev-parse refs\/agent-harness\/head-review\/\S+\/head$/.test(line)) return { ...OK, stdout: `${H}\n` };
    if (/ diff --name-only /.test(line)) return { ...OK, stdout: 'openspec/changes/x/tasks.md\nsrc/a.mts\n' };
    if (/ rev-parse --verify /.test(line)) return { ...OK, stdout: `${R}\n` };
    return OK;
  };
  return { runner, calls };
}

const views = (calls: string[]) => calls.filter((line) => line.startsWith('gh pr view'));

async function setup() {
  const r = await fakeRepo();
  cleanups.push(r.cleanup);
  return r;
}

interface CallOptions {
  rules?: Rule[];
  runner?: Runner;
  deadline?: number;
  clock?: Clock;
  proof?: (name: string) => Promise<string | null>;
  spawn?: (argv: readonly unknown[], opts?: any) => Promise<any>;
}

async function gate(command: string, opts: CallOptions = {}) {
  const r = await setup();
  const asked: string[] = [];
  const armed: string[] = [];
  const handler = createRuleEngineHandler({
    loadRules: () => ({ rules: opts.rules ?? [rule()], errors: [] }),
    plugins: {
      plugins: [{ tool: 'conductor-guards', rules: [], plugin: createConductorGuards({ runner: opts.runner }) }],
      issues: [],
    },
    clock: opts.clock,
  });
  const ctx: any = {
    repoRoot: r.dir,
    host: 'claude-code',
    sessionId: 's1',
    agentId: 'main',
    deadline: opts.deadline ?? Date.now() + HANG_GUARD_MS,
    signal: new AbortController().signal,
    stateDir: `${r.dir}/.state/main`,
    config: {},
    proof: async (name: string) => {
      asked.push(name);
      return opts.proof ? opts.proof(name) : null;
    },
    trace: () => {},
    failClosed: (text: string) => armed.push(text),
  };
  if (opts.spawn) ctx.spawn = opts.spawn;
  const event = { type: 'tool.before', host: 'claude-code', tool: { name: 'Bash', kind: 'shell', input: {} }, command };
  const result: any = await handler.handle(event as any, ctx);
  return { result, asked, armed };
}

test('reserved name not asked of the runtime', async () => {
  const { runner } = fakeRunner();
  const { result, asked } = await gate('gh pr ready 5', { runner, proof: async () => 'other handler said no' });
  assert.equal(result, null);
  assert.ok(!asked.includes('head-review'));
});

test('one check per selector', async () => {
  const first = fakeRunner();
  await gate('gh pr ready 12 && gh pr merge 12 --auto && gh pr ready 34', { runner: first.runner });
  const viewed = views(first.calls);
  assert.equal(viewed.filter((line) => line.startsWith('gh pr view 12 ')).length, 1);
  assert.equal(viewed.filter((line) => line.startsWith('gh pr view 34 ')).length, 1);
  assert.equal(viewed.length, 2);

  const second = fakeRunner();
  await gate('gh pr ready 12 && gh pr ready 12 -R a/b', { runner: second.runner });
  assert.deepEqual(views(second.calls).sort(), [
    'gh pr view 12 --json number,url,body,headRefOid,baseRefName,isDraft',
    'gh pr view 12 -R a/b --json number,url,body,headRefOid,baseRefName,isDraft',
  ]);
});

test('no runner', async () => {
  const { result } = await gate('gh pr ready 5');
  assert.ok(result?.deny?.includes(BODY));
  assert.ok(result.deny.includes(`head-review: no process runner in this host\n${RECOVERY_NO_PR}`));
});

test('injected runner passes', async () => {
  const { runner, calls } = fakeRunner();
  const { result } = await gate('gh pr ready 5', { runner });
  assert.equal(result, null);
  assert.equal(views(calls).length, 1);
});

test('two PRs, one failing', async () => {
  const { runner } = fakeRunner((line) =>
    / log --reverse /.test(line) && line.includes('/34-')
      ? { stdout: `\0${C} ${R}\tfix: change source\nsrc/a.mts\n` }
      : undefined,
  );
  const { result } = await gate('gh pr ready 12 && gh pr ready 34', { runner });
  const deny: string = result?.deny ?? '';
  assert.ok(deny.startsWith(BODY), deny);
  const part = deny.slice(deny.indexOf('head-review: '));
  assert.ok(part.includes('commit c7c7c7c "fix: change source" after the reviewed head is not covered'), part);
  assert.ok(part.endsWith(RECOVERY(34)), part);
  assert.ok(!part.includes('12'), part);
});

test('undo segment not checked', async () => {
  const { runner, calls } = fakeRunner();
  await gate('gh pr ready 5 --undo && gh pr ready 6', { runner });
  assert.deepEqual(
    views(calls).map((line) => line.split(' ')[3]),
    ['6'],
  );
});

test('not a Superspec PR', async () => {
  const { runner } = fakeRunner((line) => (/ diff --name-only /.test(line) ? { stdout: 'src/a.mts\n' } : undefined));
  const { result } = await gate('gh pr merge 7 --squash', { runner });
  assert.equal(result, null);
});

test('fail-closed text names head-review', async () => {
  const { runner } = fakeRunner();
  const { armed } = await gate('gh pr ready 5', { runner });
  assert.equal(armed.length, 1);
  assert.ok(armed[0].includes('rule-engine could not check head-review; retry the command'), armed[0]);
});

test('slow fetch denies with own text', { timeout: HANG_GUARD_MS }, async () => {
  const clock = fakeClock(Date.now());
  const budgetMs = 3500;
  let fetchTimeout: number | undefined;
  let fetchStarted!: (ms: number) => void;
  const fetching = new Promise<number>((resolve) => (fetchStarted = resolve));
  const { runner } = fakeRunner(async (line, timeoutMs) => {
    if (!/ fetch /.test(line)) return undefined;
    fetchTimeout = timeoutMs;
    const expired = new Promise<void>((resolve) => clock.setTimer(() => resolve(), timeoutMs));
    fetchStarted(timeoutMs);
    await expired;
    return { code: null, timedOut: true };
  });
  const running = gate('gh pr ready 5', { runner, deadline: clock.now() + budgetMs, clock });
  // The gate reads files before it fetches, so wait for the fetch itself, not for a few turns.
  await clock.advance(await fetching);
  const { result } = await running;
  const deny: string = result?.deny ?? '';
  assert.equal(
    fetchTimeout,
    900,
    'the fetch timeout is the exact time left before the check deadline, inside the proof cutoff',
  );
  assert.ok(deny.includes(`head-review: git fetch timed out\n${RECOVERY(5)}`), deny);
  assert.ok(!deny.includes('proof timed out'), deny);
});

test('verify-pass and head-review together', async () => {
  const { runner } = fakeRunner((line) => (/^gh pr view/.test(line) ? { code: 1, stderr: 'no PR\n' } : undefined));
  const { result, asked } = await gate('gh pr ready 5', {
    rules: [rule(['verify-pass', 'head-review'])],
    runner,
    proof: async () => VERIFY_TEXT,
  });
  assert.deepEqual(asked, ['verify-pass']);
  const deny: string = result?.deny ?? '';
  const verify = deny.indexOf(VERIFY_TEXT);
  const review = deny.indexOf('head-review: gh pr view failed: no PR');
  assert.ok(verify > 0 && review > verify, deny);
});

test('reader errors carry the prefix and the no-PR recovery', async () => {
  const { runner, calls } = fakeRunner();
  const { result } = await gate('gh pr ready "$N"', { runner });
  assert.ok(result?.deny?.includes(`head-review: cannot tell which PR gh pr ready "$N" names\n${RECOVERY_NO_PR}`));
  assert.equal(views(calls).length, 0);
});

// ---- the runner made from the supervisor's spawn ------------------------------------------------

const spawnCtx = (spawn: any) => ({ repoRoot: '/repo', signal: new AbortController().signal, spawn });

test('spawn runner settles on its own timer', { timeout: HANG_GUARD_MS }, async () => {
  const clock = fakeClock(Date.now());
  const runner = spawnRunner(
    spawnCtx(() => new Promise(() => {})),
    clock,
  );
  let settled = false;
  const pending = runner(['git', 'status'], 50).then((value) => {
    settled = true;
    return value;
  });
  await untilPending(clock, 1);
  // The runner settles this long after its timeout: the 50 ms timeout plus the 100 ms settle window.
  const settleMs = 150;
  await clock.advance(settleMs - 1);
  assert.equal(settled, false, 'the runner waits out its own timer');
  await clock.advance(1);
  const result = await pending;
  assert.equal(result.timedOut, true);
  assert.equal(result.code, null);
});

test('spawn runner sets no-prompt env', async () => {
  const seen: any[] = [];
  const runner = spawnRunner(
    spawnCtx(async (argv: readonly unknown[], opts: any) => {
      seen.push({ argv, opts });
      return { code: 0, signal: null, timedOut: false, truncated: false, stdout: 'x', stderr: '' };
    }),
  );
  const result = await runner(['gh', 'pr', 'view'], 1000);
  assert.deepEqual(result, { code: 0, stdout: 'x', stderr: '', timedOut: false, truncated: false });
  const { opts } = seen[0];
  assert.equal(opts.cwd, '/repo');
  assert.equal(opts.env.GIT_TERMINAL_PROMPT, '0');
  assert.equal(opts.env.GH_PROMPT_DISABLED, '1');
  assert.equal(opts.timeoutMs, 1000);
  assert.equal(opts.maxBytes, 1048576);
  assert.ok(opts.signal instanceof AbortSignal);
});

test('supervisor ENOENT normalised', async () => {
  const rejecting = spawnRunner(spawnCtx(async () => Promise.reject(new Error('spawn gh ENOENT'))));
  assert.equal((await rejecting(['gh', 'pr', 'view'], 1000)).error, 'spawn gh ENOENT');
  const returning = spawnRunner(spawnCtx(async () => ({ error: 'spawn /usr/bin/gh ENOENT (not found)' })));
  const result = await returning(['gh', 'pr', 'view'], 1000);
  assert.equal(result.error, 'spawn gh ENOENT');
  assert.equal(result.code, null);
  const other = spawnRunner(spawnCtx(async () => Promise.reject(new Error('the event has ended'))));
  assert.equal((await other(['git'], 1000)).error, 'the event has ended');
});

test('cleanup needs no stdin', async () => {
  const seen: { argv: string[]; opts: any }[] = [];
  const spawn = async (argv: readonly unknown[], opts: any) => {
    const line = argv.map(String);
    seen.push({ argv: line, opts });
    const joined = line.join(' ');
    const ok = { code: 0, signal: null, timedOut: false, truncated: false, stdout: '', stderr: '' };
    if (joined.startsWith('gh pr view')) return { ...ok, stdout: JSON.stringify(pullRequest(5)) };
    if (/ remote get-url origin$/.test(joined)) return { ...ok, stdout: 'git@github.com:a/b.git\n' };
    if (/ fetch /.test(joined)) return { ...ok, code: 128, stderr: 'fatal: no network\n' };
    return ok;
  };
  const { result } = await gate('gh pr ready 5', { spawn });
  assert.ok(result?.deny?.includes('head-review: git fetch failed: fatal: no network'));
  const removed = seen.filter(({ argv }) => argv.includes('update-ref') && argv.includes('-d'));
  assert.equal(removed.length, 2);
  for (const { argv, opts } of removed) {
    assert.match(argv[argv.length - 1], /^refs\/agent-harness\/head-review\/5-\d+-[0-9a-f]+\/(?:base|head)$/);
    assert.equal(opts.input, undefined);
    assert.equal(opts.stdin, undefined);
  }
});

test('a check past the cutoff is proof timed out', { timeout: HANG_GUARD_MS }, async () => {
  const runner: Runner = () => new Promise(() => {});
  const clock = fakeClock(Date.now());
  let settled = false;
  const pending = gate('gh pr ready 5', { runner, deadline: clock.now() + 4000, clock }).then((value) => {
    settled = true;
    return value;
  });
  await untilPending(clock, 1);
  // The proof cutoff is the deadline less the 1.5 s reserve.
  await clock.advance(4000 - PROOF_RESERVE_MS - 1);
  assert.equal(settled, false, 'the check runs on until the proof cutoff');
  await clock.advance(1);
  const { result } = await pending;
  assert.ok(result?.deny?.includes(`head-review: proof timed out\n${RECOVERY_NO_PR}`), result?.deny);
});
