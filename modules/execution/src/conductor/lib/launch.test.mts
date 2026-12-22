import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fakeCaller } from '../../../tests/support/conductor/fakes.mts';
import { leftBranchReason, localBranch, openThread } from './launch.mts';
import type { CallOptions, Deps, Resolved } from './conductor.types.mts';

const KEY = 'o/r#7 attempt 1';
const BRANCH = 'feat/7-widget';
const PROJECT = '/projects/r';
const MODEL: Resolved = {
  cell: 'opencode/openai/gpt-x#high',
  effort: 'high',
  c: '/',
  engine: { instanceId: 'opencode', model: 'openai/gpt-x', options: [] },
  configure: { instanceId: 'opencode', model: 'openai/gpt-x', options: { variant: 'high', agent: 'build' } },
};
const LAUNCH = { project: PROJECT, branch: BRANCH, launchKey: KEY, model: MODEL, message: 'do {{this}} "now"\n' };

const row = (threadId: string, title = KEY) => ({ threadId, title });
const shown = (over: object = {}): string =>
  JSON.stringify({
    thread: { threadId: 'mcp:1', title: KEY, branch: BRANCH, archived: false, status: 'running', ...over },
    messages: [],
  });

interface World {
  listed?: object[];
  listCode?: number;
  show?: string;
  local?: number;
  worktrees?: string;
  fetchCode?: number;
  start?: object;
}

function world(w: World = {}) {
  const startOptions: (CallOptions | undefined)[] = [];
  const t3 = fakeCaller([
    [/^thread list/, { code: w.listCode ?? 0, stdout: JSON.stringify(w.listed ?? []) }],
    [/^thread show/, { stdout: w.show ?? shown() }],
    [
      /^thread start/,
      (_args, opts) => {
        startOptions.push(opts);
        return w.start ?? { stdout: '{"threadId":"mcp:1"}' };
      },
    ],
  ]);
  const git = fakeCaller([
    [/show-ref/, { code: w.local ?? 1 }],
    [/worktree list/, { stdout: w.worktrees ?? `worktree ${PROJECT}\nHEAD aaa\nbranch refs/heads/main\n` }],
    [/ fetch /, { code: w.fetchCode ?? 0, stderr: w.fetchCode ? 'no route' : '' }],
  ]);
  return { t3, git, startOptions, deps: { t3, git } as unknown as Deps };
}
const starts = (calls: string[]): string[] => calls.filter((c) => c.startsWith('thread start'));

test('one live match on the branch is used and nothing is opened', async () => {
  const w = world({ listed: [row('mcp:1'), row('mcp:2', 'o/r#7 attempt 10')] });
  assert.deepEqual(await openThread(w.deps, LAUNCH), { ok: true, thread: 'mcp:1', opened: false });
  assert.deepEqual(starts(w.t3.calls), []);
  assert.deepEqual(w.git.calls, []);
});

test('a match on another branch refuses and names both', async () => {
  const w = world({ listed: [row('mcp:1')], show: shown({ branch: 'main' }) });
  assert.deepEqual(await openThread(w.deps, LAUNCH), {
    ok: false,
    reason: `the thread mcp:1 titled ${KEY} is on main, not ${BRANCH}`,
  });
  assert.deepEqual(starts(w.t3.calls), []);
});

test('an archived match refuses', async () => {
  const w = world({ listed: [row('mcp:1')], show: shown({ archived: true }) });
  assert.deepEqual(await openThread(w.deps, LAUNCH), { ok: false, reason: 'the thread mcp:1 is archived' });
});

test('two matches refuse and name both', async () => {
  const w = world({ listed: [row('mcp:1'), row('mcp:2')] });
  assert.deepEqual(await openThread(w.deps, LAUNCH), {
    ok: false,
    reason: `2 threads are titled ${KEY}: mcp:1, mcp:2`,
  });
  assert.deepEqual(starts(w.t3.calls), []);
});

test('a failed search refuses', async () => {
  const w = world({ listCode: 1 });
  const result = await openThread(w.deps, LAUNCH);
  assert.equal(result.ok, false);
  assert.match(result.ok ? '' : result.reason, /t3 thread list: exit 1/);
  assert.deepEqual(starts(w.t3.calls), []);
});

test('a branch that exists locally refuses, with its worktree when it has one', async () => {
  const bare = world({ local: 0 });
  assert.deepEqual(await openThread(bare.deps, LAUNCH), {
    ok: false,
    reason: `the branch ${BRANCH} exists on this machine already`,
  });
  const used = world({ local: 0, worktrees: `worktree /w/old\nHEAD aaa\nbranch refs/heads/${BRANCH}\n` });
  assert.deepEqual(await openThread(used.deps, LAUNCH), {
    ok: false,
    reason: `the branch ${BRANCH} exists on this machine already, in the worktree /w/old`,
  });
  assert.deepEqual([...starts(bare.t3.calls), ...starts(used.t3.calls)], []);
});

test('localBranch throws when git cannot tell', async () => {
  await assert.rejects(localBranch(world({ local: 128 }).deps, PROJECT, BRANCH), /git show-ref: exit 128/);
});

test('a branch that is not here has no reason', () => {
  assert.equal(leftBranchReason(BRANCH, { exists: false, worktree: null }), null);
});

test('the branch is fetched, then the thread starts with the exact call and the message on standard input', async () => {
  const w = world();
  assert.deepEqual(await openThread(w.deps, LAUNCH), { ok: true, thread: 'mcp:1', opened: true });
  assert.deepEqual(starts(w.t3.calls), [
    `thread start --provider opencode --model openai/gpt-x --option variant=high --option agent=build ` +
      `--worktree origin/${BRANCH} --branch ${BRANCH} --title ${KEY} --json ${PROJECT} -`,
  ]);
  assert.deepEqual(w.startOptions, [{ input: LAUNCH.message, timeoutMs: 120_000 }]);
  assert.equal(w.git.calls.at(-1), `-C ${PROJECT} fetch origin ${BRANCH}`);
});

test('a failed fetch opens nothing', async () => {
  const w = world({ fetchCode: 1 });
  assert.deepEqual(await openThread(w.deps, LAUNCH), { ok: false, reason: 'git fetch: exit 1: no route' });
  assert.deepEqual(starts(w.t3.calls), []);
});

test('a read-back with another title or branch refuses and names the thread', async () => {
  const title = world({ show: shown({ title: 'other' }) });
  assert.deepEqual(await openThread(title.deps, LAUNCH), {
    ok: false,
    reason: `the thread mcp:1 is titled other, not ${KEY}`,
  });
  const branch = world({ show: shown({ branch: null }) });
  assert.deepEqual(await openThread(branch.deps, LAUNCH), {
    ok: false,
    reason: `the thread mcp:1 titled ${KEY} is on no branch, not ${BRANCH}`,
  });
});

test('a start that times out refuses', async () => {
  const w = world({ start: { code: null, timedOut: true } });
  assert.deepEqual(await openThread(w.deps, LAUNCH), {
    ok: false,
    reason: 't3 thread start did not answer in time',
  });
});

test('a start that fails or names no thread refuses', async () => {
  const failed = world({ start: { code: 1, stderr: 'no provider' } });
  assert.deepEqual(await openThread(failed.deps, LAUNCH), {
    ok: false,
    reason: 't3 thread start: exit 1: no provider',
  });
  const nameless = world({ start: { stdout: '{}' } });
  assert.deepEqual(await openThread(nameless.deps, LAUNCH), { ok: false, reason: 't3 thread start: no thread id' });
});
