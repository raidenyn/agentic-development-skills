// The writable-child guard's state (spec "Denial of a second child", "Deny text", "Open child
// entries", "Closing open children", "Continuing a child", "Undo after a gate deny", "Guard fails
// open"; design D4–D6c, D8): the session entries, the deny, the close rules and the fail-open paths,
// driven with a temp session directory and a fake clock.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fakeRepo } from '../../support/temp.mts';

import type { EventPayload } from '../../../modules/hook-runtime/api/lib/handler.types.mts';
import * as guard from '../../../modules/superspec-guards/src/superspec-guards/lib/children-state.mts';
import {
  denyText,
  formatAge,
  MAX_CHILD_AGE_MS,
} from '../../../modules/superspec-guards/src/superspec-guards/lib/children-state.mts';
import {
  readSession,
  readSlot,
  SESSION_FILE,
  SESSION_LOST,
  sessionDir,
  slotOf,
  withSession,
  writeSession,
} from '../../../modules/rule-engine/src/rule-engine/lib/session.mts';
import {
  emptyGuardState,
  parseGuardState,
  recordGuardState,
} from '../../../modules/superspec-guards/src/superspec-guards/lib/session.mts';
import type {
  ChildEntry,
  GuardState,
} from '../../../modules/superspec-guards/src/superspec-guards/lib/session.types.mts';
import type { UseSession } from '../../../modules/rule-engine/src/rule-engine/lib/session.types.mts';
import { HANG_GUARD_MS } from '../../support/process.mts';

const cleanups: (() => Promise<void>)[] = [];
after(async () => {
  for (const cleanup of cleanups.reverse()) await cleanup();
});

const T0 = 1_700_000_000_000;
let clock = T0;
const now = () => clock;

const WRITER_END = 'before starting another writable child. A search (an Explore agent) may still start.';
const REVIEW_END = 'before starting another review.';
const AMPERSAND =
  "superspec-guards: a child started with a trailing & cannot be tracked; run it in the foreground or with the host's background option (run_in_background on Claude Code).";
const notice = (reason: string) =>
  `superspec-guards: the writable-child guard could not run (${reason}); start one writable child at a time by hand.`;
const NOT_RECORDED = notice('the start was not recorded');
const NO_LAUNCH = notice('the launch result had no launch field');
const NOT_UPDATED = notice('the session file could not be updated');
const REVIEW_CMD = 'claude -p r --permission-mode plan';
const WRITER_CMD = 'claude -p f --permission-mode acceptEdits';

async function repo(): Promise<string> {
  const r = await fakeRepo();
  cleanups.push(r.cleanup);
  clock = T0;
  return r.dir;
}

const dirOf = (root: string, host = 'claude-code') => sessionDir({ repoRoot: root, host, sessionId: 's1' });
const fileOf = (root: string) => join(dirOf(root), SESSION_FILE);
const rawOf = (root: string): string | null => {
  try {
    return readFileSync(fileOf(root), 'utf8');
  } catch {
    return null;
  }
};
const TOOL = 'superspec-guards';
const PART = { empty: emptyGuardState, parse: parseGuardState, record: recordGuardState };
const stateOf = (root: string, host = 'claude-code'): GuardState =>
  readSlot(PART, readSession(dirOf(root, host)).state, TOOL).state;

// The guard over the real session file: each call gets the context the engine would build, with `env`'s
// session lock.
type Env = { useSession: UseSession };
const slotted = (env: Env, c: any) => {
  const live = () => !c.signal.aborted && Date.now() < c.deadline;
  return {
    ...c,
    clock: { now: Date.now, setTimer: setTimeout, clearTimer: clearTimeout },
    live,
    session: slotOf({
      dir: () => sessionDir(c),
      part: PART,
      tool: TOOL,
      useSession: env.useSession,
      lock: { lock: c.lock },
      live,
    }),
  };
};
const childBefore = (env: Env, event: EventPayload, c: any, now?: () => number) =>
  guard.childBefore(event, slotted(env, c), now);
const childAfter = (env: Env, event: EventPayload, c: any, now?: () => number) =>
  guard.childAfter(event, slotted(env, c), now);
const childClose = (env: Env, event: EventPayload, c: any, now?: () => number) =>
  guard.childClose(event, slotted(env, c), now);
const childUndo = (env: Env, c: any, callId: string) => guard.childUndo(slotted(env, c), callId);
const applyFinished = (env: Env, event: EventPayload, c: any) => guard.applyFinished(event, slotted(env, c));
const childrenOf = (root: string): ChildEntry[] => stateOf(root).children ?? [];

function seed(root: string, extra: Partial<GuardState>, host = 'claude-code'): void {
  const dir = dirOf(root, host);
  mkdirSync(dir, { recursive: true });
  writeSession(dir, { version: 1, stops: [], plugins: { [TOOL]: { changes: [], applied: false, ...extra } } });
}

const entry = (over: Partial<ChildEntry> = {}): ChildEntry => ({
  callId: 'c0',
  role: 'writer',
  tool: 'Agent',
  starter: 'main',
  startedAt: T0 - 1000,
  ...over,
});

interface CtxOptions {
  agentId?: string;
  host?: string;
  receivedAt?: number;
}

function ctx(root: string, { agentId = 'main', host = 'claude-code', receivedAt }: CtxOptions = {}): any {
  return {
    repoRoot: root,
    host,
    sessionId: 's1',
    agentId,
    deadline: Date.now() + HANG_GUARD_MS,
    signal: new AbortController().signal,
    stateDir: join(root, '.state', agentId),
    config: {},
    proof: async () => null,
    trace: () => {},
    failClosed: () => {},
    ...(receivedAt === undefined ? {} : { receivedAt }),
  };
}

// The real session lock, with a count of its calls.
function spyEnv(): { env: { useSession: UseSession }; calls: () => number } {
  let count = 0;
  const useSession: UseSession = (dir, fn, options) => {
    count++;
    return withSession(dir, fn, options);
  };
  return { env: { useSession }, calls: () => count };
}
const env = { useSession: withSession as UseSession };
const lostEnv = { useSession: (async () => Promise.reject(new Error(SESSION_LOST))) as UseSession };
const nullEnv = { useSession: (async () => null) as UseSession };

const agentBefore = (callId: unknown, type = 'general-purpose', extra: Partial<EventPayload> = {}): EventPayload => ({
  type: 'tool.before',
  host: 'claude-code',
  tool: { name: 'Agent', kind: 'other', input: { subagent_type: type, prompt: 'p' }, callId },
  ...extra,
});
const agentAfter = (callId: unknown, extra: Partial<EventPayload> = {}, type = 'general-purpose'): EventPayload => ({
  ...agentBefore(callId, type),
  type: 'tool.after',
  ok: true,
  ...extra,
});
const shellBefore = (callId: unknown, command: string, extra: Partial<EventPayload> = {}): EventPayload => ({
  type: 'tool.before',
  host: 'claude-code',
  tool: { name: 'Bash', kind: 'shell', input: { command }, callId },
  command,
  ...extra,
});
const shellAfter = (callId: unknown, command: string, extra: Partial<EventPayload> = {}): EventPayload => ({
  ...shellBefore(callId, command),
  type: 'tool.after',
  ok: true,
  ...extra,
});
const sendMessage = (callId: string, to: string, type: 'tool.before' | 'tool.after' = 'tool.before'): EventPayload => ({
  type,
  host: 'claude-code',
  tool: { name: 'SendMessage', kind: 'other', input: { to, message: 'more' }, callId },
  ...(type === 'tool.after' ? { ok: true } : {}),
});
const taskStop = (taskId: string, ok = true): EventPayload => ({
  type: 'tool.after',
  host: 'claude-code',
  tool: { name: 'TaskStop', kind: 'other', input: { task_id: taskId }, callId: 'ts' },
  ok,
});
const turnEnd = (extra: Partial<EventPayload> = {}): EventPayload => ({
  type: 'turn.end',
  host: 'claude-code',
  ...extra,
});
const prompt = (extra: Partial<EventPayload> = {}): EventPayload => ({
  type: 'prompt',
  host: 'claude-code',
  prompt: '<task-notification>',
  ...extra,
});

const denyOf = (result: any): string => {
  assert.ok(result !== null && typeof result.deny === 'string', `expected a deny, got ${JSON.stringify(result)}`);
  return result.deny;
};

describe('Denial of a second child', () => {
  test('second implementer while one runs is denied', async () => {
    const root = await repo();
    seed(root, { children: [entry()] });
    const text = denyOf(await childBefore(env, agentBefore('c1'), ctx(root), now));
    assert.ok(text.startsWith('superspec-guards: writer Agent started '), text);
    assert.ok(text.endsWith(WRITER_END), text);
    assert.equal(childrenOf(root).length, 1);
  });

  test('implementer while a review runs is denied, naming the shell review', async () => {
    const root = await repo();
    seed(root, { children: [entry({ role: 'review', tool: 'Bash', shell: true })] });
    const text = denyOf(await childBefore(env, agentBefore('c1'), ctx(root), now));
    assert.ok(text.startsWith('superspec-guards: review Bash started '), text);
    assert.ok(text.endsWith(WRITER_END), text);
  });

  test('review while an implementer runs is denied with the age and no search sentence', async () => {
    const root = await repo();
    seed(root, { children: [entry({ startedAt: T0 - 252_000 })] });
    const text = denyOf(await childBefore(env, shellBefore('c1', REVIEW_CMD), ctx(root), now));
    assert.ok(text.includes('writer Agent'), text);
    assert.ok(text.includes('(4m12s ago)'), text);
    assert.ok(text.endsWith(REVIEW_END), text);
    assert.ok(!text.includes('A search'), text);
  });

  test('two reviews are allowed and both recorded', async () => {
    const root = await repo();
    seed(root, { children: [entry({ role: 'review', tool: 'Bash', shell: true })] });
    assert.equal(await childBefore(env, shellBefore('c1', REVIEW_CMD), ctx(root), now), null);
    const children = childrenOf(root);
    assert.equal(children.length, 2);
    assert.deepEqual(children[1], {
      callId: 'c1',
      role: 'review',
      tool: 'Bash',
      starter: 'main',
      startedAt: T0,
      shell: true,
    });
  });

  test('a search while an implementer runs is allowed and nothing is recorded', async () => {
    const root = await repo();
    seed(root, { children: [entry()] });
    const before = rawOf(root);
    const spy = spyEnv();
    assert.equal(await childBefore(spy.env, agentBefore('c1', 'Explore'), ctx(root), now), null);
    assert.equal(rawOf(root), before);
    assert.equal(spy.calls(), 0);
  });

  test("a writer's own helper is allowed and recorded with that context as starter", async () => {
    const root = await repo();
    seed(root, { children: [entry()] });
    assert.equal(await childBefore(env, agentBefore('c1'), ctx(root, { agentId: 'w1' }), now), null);
    const helper = childrenOf(root).find((child) => child.callId === 'c1');
    assert.equal(helper?.starter, 'w1');
  });

  test("a subagent's second writer is denied by its own open writer", async () => {
    const root = await repo();
    seed(root, { children: [entry({ starter: 'w1' })] });
    denyOf(await childBefore(env, agentBefore('c1'), ctx(root, { agentId: 'w1' }), now));
  });

  test('a search start takes no lock and reads no session', async () => {
    const root = await repo();
    const spy = spyEnv();
    assert.equal(await childBefore(spy.env, agentBefore('c1', 'Plan'), ctx(root), now), null);
    assert.equal(spy.calls(), 0);
    assert.equal(rawOf(root), null);
  });
});

describe('Denial of a second child: recording', () => {
  test('two writer starts in sequence before any close: first allowed, second denied', async () => {
    const root = await repo();
    assert.equal(await childBefore(env, agentBefore('c1'), ctx(root), now), null);
    denyOf(await childBefore(env, agentBefore('c2'), ctx(root), now));
    assert.deepEqual(
      childrenOf(root).map((child) => child.callId),
      ['c1'],
    );
  });

  test('a start without a call id is allowed, unrecorded, and its tool.after gives the notice', async () => {
    const root = await repo();
    const spy = spyEnv();
    assert.equal(await childBefore(spy.env, agentBefore(undefined), ctx(root), now), null);
    assert.equal(spy.calls(), 0);
    assert.equal(childrenOf(root).length, 0);
    const result = await childAfter(env, agentAfter(undefined, { launch: { background: false } }), ctx(root), now);
    assert.deepEqual(result, { context: NOT_RECORDED });
  });

  test('an empty call id is treated as missing', async () => {
    const root = await repo();
    assert.equal(await childBefore(env, agentBefore(''), ctx(root), now), null);
    assert.equal(childrenOf(root).length, 0);
  });
});

describe('Denial of a second child: trailing ampersand', () => {
  test('a child backgrounded with & is denied even with no entry open', async () => {
    const root = await repo();
    const result = await childBefore(env, shellBefore('c1', 'claude -p a --permission-mode plan &'), ctx(root), now);
    assert.deepEqual(result, { deny: AMPERSAND });
    assert.equal(childrenOf(root).length, 0);
  });

  test('a backgrounded group is denied with the same text', async () => {
    const root = await repo();
    const result = await childBefore(env, shellBefore('c1', `(${REVIEW_CMD}) &`), ctx(root), now);
    assert.deepEqual(result, { deny: AMPERSAND });
  });

  test('a plain shell call is not a child and takes no lock', async () => {
    const root = await repo();
    const spy = spyEnv();
    assert.equal(await childBefore(spy.env, shellBefore('c1', 'git status'), ctx(root), now), null);
    assert.equal(spy.calls(), 0);
  });
});

describe('Deny text', () => {
  test('a review denied by a writer names the writer, its local start time and age', async () => {
    const started = T0 - 252_000;
    const date = new Date(started);
    const hms = [date.getHours(), date.getMinutes(), date.getSeconds()]
      .map((n) => String(n).padStart(2, '0'))
      .join(':');
    assert.equal(
      denyText(entry({ startedAt: started }), 'review', T0),
      `superspec-guards: writer Agent started ${hms} (4m12s ago) is still running in this session; wait until it finishes ${REVIEW_END}`,
    );
  });

  test('the denial names the oldest counting entry, a writer for a denied review', async () => {
    const root = await repo();
    seed(root, {
      children: [
        entry({ callId: 'r0', role: 'review', tool: 'Bash', shell: true, startedAt: T0 - 9000 }),
        entry({ callId: 'w0', tool: 'subagent', startedAt: T0 - 5000 }),
        entry({ callId: 'w9', tool: 'Task', startedAt: T0 - 1000 }),
      ],
    });
    const review = denyOf(await childBefore(env, shellBefore('c1', REVIEW_CMD), ctx(root), now));
    assert.ok(review.startsWith('superspec-guards: writer subagent started '), review);
    const writer = denyOf(await childBefore(env, agentBefore('c2'), ctx(root), now));
    assert.ok(writer.startsWith('superspec-guards: review Bash started '), writer);
  });
});

describe('Deny text: times', () => {
  test('ages under an hour are minutes and seconds, from an hour hours and minutes', () => {
    assert.equal(formatAge(252_000), '4m12s');
    assert.equal(formatAge(5_000), '0m05s');
    assert.equal(formatAge(3_900_000), '1h05m');
    assert.equal(formatAge(3_600_000), '1h00m');
  });

  test('a writer denied by an entry 65 minutes old gives (1h05m ago)', async () => {
    const root = await repo();
    seed(root, { children: [entry({ startedAt: T0 - 3_900_000 })] });
    const text = denyOf(await childBefore(env, agentBefore('c1'), ctx(root), now));
    assert.ok(text.includes('(1h05m ago)'), text);
  });
});

describe('Deny text: added sentences', () => {
  test('a writer denied by a writer adds only the search sentence', () => {
    const text = denyText(entry(), 'writer', T0);
    assert.ok(text.startsWith('superspec-guards: writer Agent started '), text);
    assert.ok(text.includes('wait until it finishes'), text);
    assert.ok(text.endsWith(`still running in this session; wait until it finishes ${WRITER_END}`), text);
  });
});

describe('Open child entries', () => {
  test('an allowed root writer start is recorded with its call id, role, tool, starter and time', async () => {
    const root = await repo();
    assert.equal(await childBefore(env, agentBefore('c1'), ctx(root), now), null);
    assert.deepEqual(childrenOf(root), [
      { callId: 'c1', role: 'writer', tool: 'Agent', starter: 'main', startedAt: T0 },
    ]);
    assert.deepEqual(stateOf(root).known, [{ callId: 'c1', role: 'writer' }]);
  });

  test('the list keeps at most 32 entries, newest last', async () => {
    const root = await repo();
    const reviews = Array.from({ length: 32 }, (_, i) =>
      entry({ callId: `r${i}`, role: 'review', tool: 'Bash', shell: true, startedAt: T0 - 32 + i }),
    );
    seed(root, { children: reviews });
    assert.equal(await childBefore(env, shellBefore('c1', REVIEW_CMD), ctx(root), now), null);
    const children = childrenOf(root);
    assert.equal(children.length, 32);
    assert.equal(children[0]?.callId, 'r1');
    assert.equal(children[31]?.callId, 'c1');
  });

  test('the list is omitted from the file once its last entry closes', async () => {
    const root = await repo();
    seed(root, { children: [entry({ callId: 'c1' })], known: [{ callId: 'c1', role: 'writer' }] });
    assert.equal(await childAfter(env, agentAfter('c1', { launch: { background: false } }), ctx(root), now), null);
    assert.equal(Object.hasOwn(JSON.parse(rawOf(root)!), 'children'), false);
  });
});

describe('Open child entries: validation', () => {
  test('a start keeps the other session keys', async () => {
    const root = await repo();
    seed(root, { changes: ['a-change'], applied: true, children: [entry({ role: 'review', tool: 'Bash' })] });
    assert.equal(await childBefore(env, shellBefore('c1', REVIEW_CMD), ctx(root), now), null);
    const state = stateOf(root);
    assert.deepEqual(state.changes, ['a-change']);
    assert.equal(state.applied, true);
  });
});

describe('Open child entries: known and ended', () => {
  test("a child's turn end is remembered while an id-less entry is open", async () => {
    const root = await repo();
    seed(root, { children: [entry({ starter: 'w1' })] });
    assert.equal(await childClose(env, turnEnd(), ctx(root, { agentId: 'a1' }), now), null);
    assert.deepEqual(stateOf(root).ended, [{ id: 'a1', by: 'turn' }]);
  });

  test('a later turn end keeps a notice in ended', async () => {
    const root = await repo();
    seed(root, { children: [entry({ callId: 'c1' })], ended: [{ id: 'a1', by: 'notice' }] });
    await childClose(env, turnEnd(), ctx(root, { agentId: 'a1' }), now);
    assert.deepEqual(stateOf(root).ended, [{ id: 'a1', by: 'notice' }]);
    await childClose(env, turnEnd(), ctx(root, { agentId: 'a2' }), now);
    assert.deepEqual(stateOf(root).ended, [
      { id: 'a1', by: 'notice' },
      { id: 'a2', by: 'turn' },
    ]);
  });

  test('a foreground result with an id closes the entry and fills known', async () => {
    const root = await repo();
    assert.equal(await childBefore(env, agentBefore('c1'), ctx(root), now), null);
    const after = agentAfter('c1', { launch: { background: false, id: 'a1' } });
    assert.equal(await childAfter(env, after, ctx(root), now), null);
    assert.equal(childrenOf(root).length, 0);
    assert.deepEqual(stateOf(root).known, [{ callId: 'c1', role: 'writer', id: 'a1' }]);
  });
});

describe('Closing open children', () => {
  test('a foreground child closes at its own tool.after without launch.background', async () => {
    const root = await repo();
    seed(root, { children: [entry({ callId: 'c1' })] });
    await childAfter(env, agentAfter('c1', { launch: { background: false } }), ctx(root), now);
    assert.equal(childrenOf(root).length, 0);
  });

  test('a failed start closes at its own tool.after', async () => {
    const root = await repo();
    seed(root, { children: [entry({ callId: 'c1' })] });
    const result = await childAfter(
      env,
      agentAfter('c1', { ok: false, launch: { background: false } }),
      ctx(root),
      now,
    );
    assert.equal(result, null);
    assert.equal(childrenOf(root).length, 0);
  });

  test('a foreground shell review closes at its tool.after', async () => {
    const root = await repo();
    seed(root, { children: [entry({ callId: 'c1', role: 'review', tool: 'Bash', shell: true })] });
    assert.equal(await childAfter(env, shellAfter('c1', REVIEW_CMD), ctx(root), now), null);
    assert.equal(childrenOf(root).length, 0);
  });
});

describe('Closing open children: launch results', () => {
  test('a background launch records background and id and keeps the entry', async () => {
    const root = await repo();
    seed(root, { children: [entry({ callId: 'c1' })], known: [{ callId: 'c1', role: 'writer' }] });
    const result = await childAfter(env, agentAfter('c1', { launch: { background: true, id: 'a1' } }), ctx(root), now);
    assert.equal(result, null);
    assert.deepEqual(childrenOf(root), [entry({ callId: 'c1', background: true, id: 'a1' })]);
    assert.deepEqual(stateOf(root).known, [{ callId: 'c1', role: 'writer', id: 'a1' }]);
  });

  test('a backgrounded shell review records its task id', async () => {
    const root = await repo();
    seed(root, { children: [entry({ callId: 'c1', role: 'review', tool: 'Bash', shell: true })] });
    const after = shellAfter('c1', REVIEW_CMD, { launch: { background: true, id: 'b1' } });
    assert.equal(await childAfter(env, after, ctx(root), now), null);
    assert.equal(childrenOf(root)[0]?.id, 'b1');
  });

  test('a subagent-started child that ended before its launch result closes at that result', async () => {
    const root = await repo();
    seed(root, { children: [entry({ callId: 'c1', starter: 'w1' })] });
    await childClose(env, turnEnd(), ctx(root, { agentId: 'a1' }), now);
    assert.equal(childrenOf(root).length, 1);
    const after = agentAfter('c1', { launch: { background: true, id: 'a1' } });
    assert.equal(await childAfter(env, after, ctx(root, { agentId: 'w1' }), now), null);
    assert.equal(childrenOf(root).length, 0);
  });

  test('a root-started child whose turn end came before its launch result stays open', async () => {
    const root = await repo();
    seed(root, { children: [entry({ callId: 'c1' })] });
    await childClose(env, turnEnd(), ctx(root, { agentId: 'a1' }), now);
    await childAfter(env, agentAfter('c1', { launch: { background: true, id: 'a1' } }), ctx(root), now);
    assert.deepEqual(childrenOf(root), [entry({ callId: 'c1', background: true, id: 'a1' })]);
  });

  test('an id already ended by a notice closes a root-started entry at its launch result', async () => {
    const root = await repo();
    seed(root, { children: [entry({ callId: 'c1' })], ended: [{ id: 'a1', by: 'notice' }] });
    await childAfter(env, agentAfter('c1', { launch: { background: true, id: 'a1' } }), ctx(root), now);
    assert.equal(childrenOf(root).length, 0);
  });

  test('an id ended by a turn keeps a root-started entry at its launch result', async () => {
    const root = await repo();
    seed(root, { children: [entry({ callId: 'c1' })], ended: [{ id: 'a1', by: 'turn' }] });
    await childAfter(env, agentAfter('c1', { launch: { background: true, id: 'a1' } }), ctx(root), now);
    assert.equal(childrenOf(root).length, 1);
  });

  test('an older runtime without launch keeps the entry as an id-less background entry with the notice', async () => {
    const root = await repo();
    seed(root, { children: [entry({ callId: 'c1' })] });
    const result = await childAfter(env, agentAfter('c1'), ctx(root), now);
    assert.deepEqual(result, { context: NO_LAUNCH });
    assert.deepEqual(childrenOf(root), [entry({ callId: 'c1', background: true })]);
  });

  test('a backgrounded Bash without launch keeps the entry with the notice', async () => {
    const root = await repo();
    seed(root, { children: [entry({ callId: 'c1', role: 'review', tool: 'Bash', shell: true })] });
    const after = shellAfter('c1', REVIEW_CMD);
    (after.tool as any).input.run_in_background = true;
    assert.deepEqual(await childAfter(env, after, ctx(root), now), { context: NO_LAUNCH });
    assert.equal(childrenOf(root)[0]?.background, true);
  });

  test('a continued entry stays open at its own tool.after', async () => {
    const root = await repo();
    seed(root, {
      children: [entry({ callId: 'm1', tool: 'SendMessage', background: true, id: 'a1', continued: true })],
    });
    const spy = spyEnv();
    assert.equal(await childAfter(spy.env, sendMessage('m1', 'a1', 'tool.after'), ctx(root), now), null);
    assert.equal(childrenOf(root).length, 1);
    assert.equal(spy.calls(), 0);
  });
});

describe('Closing open children: matching at tool.after', () => {
  test('a plain shell call without finishedIds takes no lock', async () => {
    const root = await repo();
    seed(root, { children: [entry()] });
    const spy = spyEnv();
    assert.equal(await childAfter(spy.env, shellAfter('c0', 'git status'), ctx(root), now), null);
    assert.equal(spy.calls(), 0);
    assert.equal(childrenOf(root).length, 1);
  });

  test('another call id never closes an entry', async () => {
    const root = await repo();
    seed(root, { children: [entry({ callId: 'c1' })] });
    await childAfter(env, agentAfter('c2', { launch: { background: false } }, 'Explore'), ctx(root), now);
    assert.equal(childrenOf(root).length, 1);
  });
});

describe('Closing open children: subagent turn ends', () => {
  test('a background helper closes at the turn end of its id', async () => {
    const root = await repo();
    seed(root, { children: [entry({ starter: 'w1', background: true, id: 'a1' })] });
    await childClose(env, turnEnd(), ctx(root, { agentId: 'a1' }), now);
    assert.equal(childrenOf(root).length, 0);
  });

  test("a search's turn end leaves an id-less background writer open", async () => {
    const root = await repo();
    seed(root, { children: [entry({ background: true })] });
    await childClose(env, turnEnd(), ctx(root, { agentId: 's9' }), now);
    assert.equal(childrenOf(root).length, 1);
  });

  test("a writer's background shell review closes at its turn end, then a root writer is allowed", async () => {
    const root = await repo();
    seed(root, {
      children: [entry({ starter: 'w1', role: 'review', tool: 'Bash', shell: true, background: true, id: 'b1' })],
    });
    await childClose(env, turnEnd(), ctx(root, { agentId: 'w1' }), now);
    assert.equal(childrenOf(root).length, 0);
    assert.equal(await childBefore(env, agentBefore('c1'), ctx(root), now), null);
  });

  test("a writer's background agent with an id outlives the writer's turn end", async () => {
    const root = await repo();
    seed(root, { children: [entry({ starter: 'w1', background: true, id: 'h1' })] });
    await childClose(env, turnEnd(), ctx(root, { agentId: 'w1' }), now);
    assert.equal(childrenOf(root).length, 1);
    await childClose(env, turnEnd(), ctx(root, { agentId: 'h1' }), now);
    assert.equal(childrenOf(root).length, 0);
  });

  test("a writer's id-less helper closes with the writer", async () => {
    const root = await repo();
    seed(root, { children: [entry({ starter: 'w1', background: true })] });
    await childClose(env, turnEnd(), ctx(root, { agentId: 'w1' }), now);
    assert.equal(childrenOf(root).length, 0);
  });

  test("another context's turn end never closes an id-less entry it did not start", async () => {
    const root = await repo();
    seed(root, { children: [entry({ starter: 'w1' })] });
    await childClose(env, turnEnd(), ctx(root, { agentId: 'w2' }), now);
    assert.equal(childrenOf(root).length, 1);
  });
});

describe('Closing open children: blocked turn ends', () => {
  test("a root-started background entry stays open at its child's own turn end", async () => {
    const root = await repo();
    seed(root, { children: [entry({ background: true, id: 'a1' })] });
    await childClose(env, turnEnd(), ctx(root, { agentId: 'a1' }), now);
    assert.equal(childrenOf(root).length, 1);
  });
});

describe('Closing open children: host reports', () => {
  for (const ok of [true, false]) {
    test(`a TaskStop of a background shell review closes it (ok ${ok})`, async () => {
      const root = await repo();
      seed(root, { children: [entry({ role: 'review', tool: 'Bash', shell: true, background: true, id: 't1' })] });
      assert.equal(await childAfter(env, taskStop('t1', ok), ctx(root), now), null);
      assert.equal(childrenOf(root).length, 0);
      assert.deepEqual(stateOf(root).ended, [{ id: 't1', by: 'notice' }]);
    });
  }

  test('a finished child seen on an unrelated shell call closes, and a later writer is allowed', async () => {
    const root = await repo();
    seed(root, { children: [entry({ background: true, id: 'c1' })] });
    assert.equal(await childAfter(env, shellAfter('g', 'git status', { finishedIds: ['c1'] }), ctx(root), now), null);
    assert.equal(childrenOf(root).length, 0);
    assert.equal(await childBefore(env, agentBefore('c2'), ctx(root), now), null);
  });

  test('a finished child seen on a git status tool.before closes too', async () => {
    const root = await repo();
    seed(root, { children: [entry({ background: true, id: 'c1' })] });
    assert.equal(await childBefore(env, shellBefore('g', 'git status', { finishedIds: ['c1'] }), ctx(root), now), null);
    assert.equal(childrenOf(root).length, 0);
    assert.equal(await childBefore(env, agentBefore('c2'), ctx(root), now), null);
  });

  test('a finished child seen at the next start closes first and the start is allowed', async () => {
    const root = await repo();
    seed(root, { children: [entry({ background: true, id: 'c1' })] });
    assert.equal(
      await childBefore(env, agentBefore('c2', 'general-purpose', { finishedIds: ['c1'] }), ctx(root), now),
      null,
    );
    assert.deepEqual(
      childrenOf(root).map((child) => child.callId),
      ['c2'],
    );
  });

  test('a background review finishing mid-session closes at the prompt, and a writer is allowed', async () => {
    const root = await repo();
    seed(root, { children: [entry({ role: 'review', tool: 'Bash', shell: true, background: true, id: 't1' })] });
    assert.equal(await childClose(env, prompt({ finishedIds: ['t1'] }), ctx(root), now), null);
    assert.equal(childrenOf(root).length, 0);
    assert.equal(await childBefore(env, agentBefore('c2'), ctx(root), now), null);
  });

  test('a killed notice closes a background agent', async () => {
    const root = await repo();
    seed(root, { children: [entry({ background: true, id: 'a1' })] });
    await applyFinished(env, prompt({ finishedIds: ['a1'] }), ctx(root));
    assert.equal(childrenOf(root).length, 0);
  });

  test('a TaskStop of a background agent closes it', async () => {
    const root = await repo();
    seed(root, { children: [entry({ background: true, id: 'a1' })] });
    await childAfter(env, taskStop('a1', false), ctx(root), now);
    assert.equal(childrenOf(root).length, 0);
  });

  test('finishedIds of a subagent event or a compact are not applied', async () => {
    const root = await repo();
    seed(root, { children: [entry({ background: true, id: 'a1' })] });
    await applyFinished(env, prompt({ finishedIds: ['a1'] }), ctx(root, { agentId: 'w1' }));
    await applyFinished(env, { type: 'compact', host: 'claude-code', finishedIds: ['a1'] }, ctx(root));
    assert.equal(childrenOf(root).length, 1);
  });

  test('a repeated finishedIds writes nothing the second time', async () => {
    const root = await repo();
    seed(root, {
      children: [entry({ background: true, id: 'a1' }), entry({ callId: 'c2', background: true, id: 'a2' })],
    });
    await applyFinished(env, prompt({ finishedIds: ['a1'] }), ctx(root));
    const once = rawOf(root);
    await applyFinished(env, prompt({ finishedIds: ['a1'] }), ctx(root));
    assert.equal(rawOf(root), once);
  });
});

describe('Closing open children: root turn ends', () => {
  test('a root turn end without backgroundIds keeps a background entry', async () => {
    const root = await repo();
    seed(root, { children: [entry({ background: true, id: 't1' })] });
    await childClose(env, turnEnd(), ctx(root), now);
    assert.equal(childrenOf(root).length, 1);
  });

  test('a root turn end that no longer lists the child closes it', async () => {
    const root = await repo();
    seed(root, { children: [entry({ background: true, id: 't1' })] });
    await childClose(env, turnEnd({ backgroundIds: [] }), ctx(root), now);
    assert.equal(childrenOf(root).length, 0);
  });

  test('a root turn end that still lists the child keeps it', async () => {
    const root = await repo();
    seed(root, { children: [entry({ background: true, id: 't1' })] });
    await childClose(env, turnEnd({ backgroundIds: ['t1'] }), ctx(root), now);
    assert.equal(childrenOf(root).length, 1);
  });

  test('an id-less background entry closes only at an empty backgroundIds', async () => {
    const root = await repo();
    seed(root, { children: [entry({ background: true })] });
    await childClose(env, turnEnd({ backgroundIds: ['x1'] }), ctx(root), now);
    assert.equal(childrenOf(root).length, 1);
    await childClose(env, turnEnd({ backgroundIds: [] }), ctx(root), now);
    assert.equal(childrenOf(root).length, 0);
  });

  test('an interrupted foreground writer closes at a root turn end without backgroundIds', async () => {
    const root = await repo();
    seed(root, { children: [entry()] });
    await childClose(env, turnEnd(), ctx(root), now);
    assert.equal(childrenOf(root).length, 0);
  });

  test("a writer's helper survives a root turn end", async () => {
    const root = await repo();
    seed(root, {
      children: [entry({ starter: 'w1', background: true, id: 'h1' }), entry({ callId: 'c2', starter: 'w1' })],
    });
    await childClose(env, turnEnd({ backgroundIds: [] }), ctx(root), now);
    assert.equal(childrenOf(root).length, 2);
  });
});

describe('Closing open children: root turn end timing', () => {
  test('a late root turn end leaves a newer foreground entry open', async () => {
    const root = await repo();
    seed(root, { children: [entry({ startedAt: 1000 })] });
    await childClose(env, turnEnd(), ctx(root, { receivedAt: 900 }), now);
    assert.equal(childrenOf(root).length, 1);
    await childClose(env, turnEnd(), ctx(root, { receivedAt: 1100 }), now);
    assert.equal(childrenOf(root).length, 0);
  });

  test('a late root turn end leaves a newer background entry open', async () => {
    const root = await repo();
    seed(root, { children: [entry({ startedAt: 1000, background: true, id: 't1' })] });
    await childClose(env, turnEnd({ backgroundIds: [] }), ctx(root, { receivedAt: 1000 }), now);
    assert.equal(childrenOf(root).length, 1);
  });

  test('without receivedAt the current time is the limit', async () => {
    const root = await repo();
    seed(root, { children: [entry({ startedAt: T0 + 5 })] });
    await childClose(env, turnEnd(), ctx(root), now);
    assert.equal(childrenOf(root).length, 1);
  });
});

describe('Closing open children: waiting agents', () => {
  test('an agent waiting on its own background work stays open until its final notice', async () => {
    const root = await repo();
    seed(root, { children: [entry({ background: true, id: 'a1' })] });
    await childClose(env, prompt({ waitingIds: ['a1'] }), ctx(root), now);
    assert.deepEqual(childrenOf(root), [entry({ background: true, id: 'a1', waiting: true })]);
    await childClose(env, turnEnd({ backgroundIds: [] }), ctx(root), now);
    assert.equal(childrenOf(root).length, 1);
    await childClose(env, prompt({ finishedIds: ['a1'] }), ctx(root), now);
    assert.equal(childrenOf(root).length, 0);
  });

  test('a waiting entry closes at a TaskStop', async () => {
    const root = await repo();
    seed(root, { children: [entry({ background: true, id: 'a1', waiting: true })] });
    await childAfter(env, taskStop('a1'), ctx(root), now);
    assert.equal(childrenOf(root).length, 0);
  });

  test('waitingIds naming no open entry write nothing and add nothing to ended', async () => {
    const root = await repo();
    seed(root, { children: [entry({ background: true, id: 'a1' })], ended: [{ id: 'z1', by: 'turn' }] });
    const before = rawOf(root);
    await applyFinished(env, prompt({ waitingIds: ['a9'] }), ctx(root));
    assert.equal(rawOf(root), before);
  });

  test('waitingIds with no open entry take no lock', async () => {
    const root = await repo();
    const spy = spyEnv();
    await applyFinished(spy.env, prompt({ waitingIds: ['a1'], finishedIds: ['a2'] }), ctx(root));
    assert.equal(spy.calls(), 0);
    assert.equal(rawOf(root), null);
  });
});

describe('Closing open children: cascade', () => {
  test("a dead writer's helpers close with it", async () => {
    const root = await repo();
    seed(root, {
      children: [
        entry({ background: true, id: 'w1' }),
        entry({ callId: 'h', starter: 'w1', background: true, id: 'h1' }),
        entry({ callId: 'hh', starter: 'h1', role: 'review', tool: 'Bash', shell: true }),
        entry({ callId: 'other', starter: 'x1', background: true, id: 'x2' }),
      ],
    });
    await childClose(env, prompt({ finishedIds: ['w1'] }), ctx(root), now);
    assert.deepEqual(
      childrenOf(root).map((child) => child.callId),
      ['other'],
    );
  });

  test("a failed foreground call's helpers close through known", async () => {
    const root = await repo();
    seed(root, {
      children: [entry({ callId: 'c1' }), entry({ callId: 'h', starter: 'a1', background: true })],
      known: [{ callId: 'c1', role: 'writer', id: 'a1' }],
    });
    await childAfter(env, agentAfter('c1', { ok: false, launch: { background: false } }), ctx(root), now);
    assert.equal(childrenOf(root).length, 0);
  });
});

describe('Closing open children: age and session start', () => {
  test('a stale entry is dropped and the start is allowed', async () => {
    const root = await repo();
    seed(root, { children: [entry({ startedAt: T0 - MAX_CHILD_AGE_MS - 1 })] });
    assert.equal(MAX_CHILD_AGE_MS, 10_800_000);
    assert.equal(await childBefore(env, agentBefore('c1'), ctx(root), now), null);
    assert.deepEqual(
      childrenOf(root).map((child) => child.callId),
      ['c1'],
    );
  });

  test('a fresh Claude Code session start drops every entry', async () => {
    const root = await repo();
    seed(root, { children: [entry(), entry({ callId: 'c2', starter: 'w1', background: true, id: 'a1' })] });
    await childClose(env, { type: 'session.start', host: 'claude-code', afterCompact: false }, ctx(root), now);
    assert.equal(childrenOf(root).length, 0);
  });

  test('a session start after a compaction keeps the entries', async () => {
    const root = await repo();
    seed(root, { children: [entry()] });
    await childClose(env, { type: 'session.start', host: 'claude-code', afterCompact: true }, ctx(root), now);
    assert.equal(childrenOf(root).length, 1);
  });

  test('an OpenCode session start keeps the entries', async () => {
    const root = await repo();
    seed(root, { children: [entry({ tool: 'subagent' })] }, 'opencode');
    await childClose(
      env,
      { type: 'session.start', host: 'opencode', afterCompact: false },
      ctx(root, { host: 'opencode' }),
      now,
    );
    assert.equal(stateOf(root, 'opencode').children?.length, 1);
  });
});

describe('Undo after a gate deny', () => {
  test('childUndo removes the recorded shell start', async () => {
    const root = await repo();
    seed(root, { children: [entry()], known: [{ callId: 'c0', role: 'writer' }] });
    assert.equal(await childBefore(env, shellBefore('c1', REVIEW_CMD), ctx(root, { agentId: 'w1' }), now), null);
    assert.equal(childrenOf(root).length, 2);
    await childUndo(env, ctx(root, { agentId: 'w1' }), 'c1');
    assert.deepEqual(
      childrenOf(root).map((child) => child.callId),
      ['c0'],
    );
    assert.deepEqual(stateOf(root).known, [{ callId: 'c0', role: 'writer' }]);
  });

  test('childUndo ignores failures', async () => {
    const root = await repo();
    await childUndo(lostEnv, ctx(root), 'c1');
    await childUndo(env, ctx(root), 'missing');
  });
});

describe('Continuing a child', () => {
  test('a fix round sent to a finished implementer is denied as a writer while a review runs', async () => {
    const root = await repo();
    seed(root, {
      children: [entry({ role: 'review', tool: 'Bash', shell: true })],
      known: [{ callId: 'c1', id: 'a1', role: 'writer' }],
    });
    const text = denyOf(await childBefore(env, sendMessage('m1', 'a1'), ctx(root), now));
    assert.ok(text.endsWith(WRITER_END), text);
  });

  test('a message to a child still running is not a start', async () => {
    const root = await repo();
    seed(root, {
      children: [entry({ background: true, id: 'a1' })],
      known: [{ callId: 'c0', id: 'a1', role: 'writer' }],
    });
    const before = rawOf(root);
    assert.equal(await childBefore(env, sendMessage('m1', 'a1'), ctx(root), now), null);
    assert.equal(rawOf(root), before);
  });

  test('a message to a target not in known is not a start', async () => {
    const root = await repo();
    seed(root, {
      children: [entry({ role: 'review', tool: 'Bash' })],
      known: [{ callId: 'c1', id: 'a1', role: 'writer' }],
    });
    const spy = spyEnv();
    assert.equal(await childBefore(spy.env, sendMessage('m1', 'someone'), ctx(root), now), null);
    assert.equal(spy.calls(), 0);
  });

  test('an empty known id is never matched', async () => {
    const root = await repo();
    seed(root, {
      children: [entry({ role: 'review', tool: 'Bash' })],
      known: [{ callId: 'c1', id: '', role: 'writer' }],
    });
    assert.equal(await childBefore(env, sendMessage('m1', ''), ctx(root), now), null);
    assert.equal(await childAfter(env, taskStop(''), ctx(root), now), null);
    assert.equal(childrenOf(root).length, 1);
  });
});

describe('Continuing a child: closing', () => {
  test('a recorded continuation is a continued background entry and leaves ended', async () => {
    const root = await repo();
    seed(root, { known: [{ callId: 'c1', id: 'a1', role: 'writer' }], ended: [{ id: 'a1', by: 'notice' }] });
    assert.equal(await childBefore(env, sendMessage('m1', 'a1'), ctx(root), now), null);
    const children = childrenOf(root);
    assert.deepEqual(children, [
      {
        callId: 'm1',
        role: 'writer',
        tool: 'SendMessage',
        starter: 'main',
        startedAt: T0,
        background: true,
        id: 'a1',
        continued: true,
      },
    ]);
    assert.equal(stateOf(root).ended, undefined);
    assert.equal(await childAfter(env, sendMessage('m1', 'a1', 'tool.after'), ctx(root), now), null);
    assert.equal(childrenOf(root).length, 1);
  });

  test('a continued round closes at its notice', async () => {
    const root = await repo();
    seed(root, {
      children: [entry({ callId: 'm1', tool: 'SendMessage', background: true, id: 'a1', continued: true })],
    });
    await childClose(env, prompt({ finishedIds: ['a1'] }), ctx(root), now);
    assert.equal(childrenOf(root).length, 0);
  });
});

describe('Continuing a child: known children', () => {
  test('an OpenCode continuation of a known writer is denied while a review runs', async () => {
    const root = await repo();
    seed(
      root,
      { children: [entry({ role: 'review', tool: 'bash', shell: true })], known: [{ id: 'c1', role: 'writer' }] },
      'opencode',
    );
    const event: EventPayload = {
      type: 'tool.before',
      host: 'opencode',
      tool: { name: 'subagent', kind: 'other', input: { sessionID: 'c1', prompt: 'more' }, callId: 'k1' },
    };
    const text = denyOf(await childBefore(env, event, ctx(root, { host: 'opencode' }), now));
    assert.ok(text.startsWith('superspec-guards: review bash started '), text);
    assert.ok(text.endsWith(WRITER_END), text);
  });
});

describe('Guard fails open', () => {
  test('an unreadable session file at a root turn end adds nothing', async () => {
    const root = await repo();
    mkdirSync(fileOf(root), { recursive: true });
    assert.equal(await childClose(env, turnEnd({ backgroundIds: [], finishedIds: ['a1'] }), ctx(root), now), null);
  });

  test('a session start or turn end with no open entries takes no lock', async () => {
    const root = await repo();
    seed(root, { known: [{ callId: 'c1', role: 'writer' }] });
    const spy = spyEnv();
    assert.equal(await childClose(spy.env, turnEnd({ backgroundIds: [] }), ctx(root), now), null);
    assert.equal(await childClose(spy.env, turnEnd(), ctx(root, { agentId: 'a1' }), now), null);
    assert.equal(await childClose(spy.env, { type: 'session.start', host: 'claude-code' }, ctx(root), now), null);
    assert.equal(spy.calls(), 0);
  });

  test('an unreadable session file at a writer start allows it', async () => {
    const root = await repo();
    mkdirSync(fileOf(root), { recursive: true });
    assert.equal(await childBefore(env, agentBefore('c1'), ctx(root), now), null);
  });
});

describe('Guard fails open: notice', () => {
  for (const [name, failing] of [
    ['a lost session lock', lostEnv],
    ['a useSession that resolves null', nullEnv],
  ] as const) {
    test(`${name} at a writer start allows it, and its tool.after gives the notice`, async () => {
      const root = await repo();
      seed(root, { children: [entry({ role: 'review', tool: 'Bash' })] });
      assert.equal(await childBefore(failing, agentBefore('c1'), ctx(root), now), null);
      const result = await childAfter(env, agentAfter('c1', { launch: { background: false } }), ctx(root), now);
      assert.deepEqual(result, { context: NOT_RECORDED });
    });
  }

  test('a search gets no notice', async () => {
    const root = await repo();
    assert.equal(
      await childAfter(env, agentAfter('c1', { launch: { background: false } }, 'Explore'), ctx(root), now),
      null,
    );
  });

  test('a message to a still-running child gets no notice', async () => {
    const root = await repo();
    seed(root, {
      children: [entry({ background: true, id: 'a1' })],
      known: [{ callId: 'c0', id: 'a1', role: 'writer' }],
    });
    assert.equal(await childAfter(env, sendMessage('m1', 'a1', 'tool.after'), ctx(root), now), null);
  });

  test('a denied call gets no notice', async () => {
    const root = await repo();
    assert.equal(await childAfter(env, agentAfter('c1', { ok: false }), ctx(root), now), null);
    assert.equal(await childAfter(env, shellAfter('c2', WRITER_CMD, { ok: false }), ctx(root), now), null);
  });

  test('an unrecorded successful shell writer gets the notice', async () => {
    const root = await repo();
    assert.deepEqual(await childAfter(env, shellAfter('c2', WRITER_CMD), ctx(root), now), { context: NOT_RECORDED });
  });
});

describe('Guard fails open: tool.after failures', () => {
  test('a lost lock at a recorded launch result gives the notice', async () => {
    const root = await repo();
    seed(root, { children: [entry({ callId: 'c1' })] });
    const result = await childAfter(
      lostEnv,
      agentAfter('c1', { launch: { background: true, id: 'a1' } }),
      ctx(root),
      now,
    );
    assert.deepEqual(result, { context: NOT_UPDATED });
    const expired = await childAfter(nullEnv, agentAfter('c1', { launch: { background: false } }), ctx(root), now);
    assert.deepEqual(expired, { context: NOT_UPDATED });
  });
});

describe('Guard fails open: finished ids', () => {
  test('an unreadable session file on an unrelated call adds nothing', async () => {
    const root = await repo();
    mkdirSync(fileOf(root), { recursive: true });
    assert.equal(await childAfter(env, shellAfter('g', 'git status', { finishedIds: ['c1'] }), ctx(root), now), null);
    assert.equal(await childBefore(env, shellBefore('g', 'git status', { finishedIds: ['c1'] }), ctx(root), now), null);
  });

  test('a lost lock while applying finishedIds is silent', async () => {
    const root = await repo();
    seed(root, { children: [entry({ background: true, id: 'c1' })] });
    assert.equal(
      await childAfter(lostEnv, shellAfter('g', 'git status', { finishedIds: ['c1'] }), ctx(root), now),
      null,
    );
    await applyFinished(lostEnv, prompt({ finishedIds: ['c1'] }), ctx(root));
  });
});
