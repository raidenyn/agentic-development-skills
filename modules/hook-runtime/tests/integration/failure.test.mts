import assert from 'node:assert/strict';
import { after, test, type TestContext } from 'node:test';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ASSETS } from '../../../../tests/support/assets.mts';
import { fakeClock } from '../../../../tests/support/clock.mts';
import { linkedWorktree, tempRepo } from '../../../../tests/support/temp.mts';
import { HANG_GUARD_MS, runNode, until, guardDeadlines } from '../../../../tests/support/process.mts';
import { advance, heldClockEnv, slowClockEnv } from '../../../../tests/support/test-clock.mts';
import { rejectAfterArmEnv } from '../../../../tests/support/reject-after-arm.mts';

const runtimeUrl = pathToFileURL(join(ASSETS.hookRuntime, 'lib', 'runtime.mjs')).href;
const { createRuntime } = await import(runtimeUrl);
const { installTool } = await import(pathToFileURL(join(ASSETS.hookRuntime, 'lib', 'install.mjs')).href);
const { main, closeAll } = await import(pathToFileURL(join(ASSETS.hookRuntime, 'claude.mjs')).href);

const CLAUDE_MJS = join(ASSETS.hookRuntime, 'claude.mjs');
const FIXTURES = join(import.meta.dirname, '..', '..', '..', '..', 'tests', 'support', 'fixtures', 'claude');
const CMD = 'node "$CLAUDE_PROJECT_DIR/.agents/harness/hook-runtime/claude.mjs"';
const fixture = (name: any, root: any) =>
  JSON.parse(readFileSync(join(FIXTURES, `${name}.json`), 'utf8').replaceAll('/REPO', root));
const SLOT = Symbol.for('agent-harness.hook-output');

const created: any = [];
after(async () => {
  for (const cleanup of created.reverse()) await cleanup();
});

function installHandler(dir: any, source: any, name = 'test-handler') {
  const src = join(dir, '.src', `${name}-${Date.now()}-${Math.random()}`);
  mkdirSync(src, { recursive: true });
  writeFileSync(join(src, 'tool.json'), JSON.stringify({ name, version: '0.1.0', handler: true }));
  writeFileSync(join(src, 'handler.mjs'), source);
  assert.equal(installTool({ sourceDir: src, repoRoot: dir }).code, 0);
}

async function handlerRepo(source: any, name = 'test-handler') {
  const r = await tempRepo();
  created.push(r.cleanup);
  installHandler(r.dir, source, name);
  guardDeadlines(r.dir);
  return r;
}

const run = (r: any, payload: any, env = {}, signal?: AbortSignal) =>
  runNode(CLAUDE_MJS, [], {
    signal,
    cwd: r.dir,
    input: JSON.stringify(payload),
    env: { CLAUDE_PROJECT_DIR: r.dir, ...slowClockEnv(), ...env },
  });

const hookEntry = (extra = {}) => ({ hooks: [{ type: 'command', command: CMD, ...extra }] });
// Answers with the absolute work deadline it was given, so a test reads the exact budget.
const DEADLINE_HANDLER = `
  export default {
    name: 'test-handler', events: ['tool.before', 'turn.end'],
    timeouts: { 'tool.before': 1800000, 'turn.end': 1800000 },
    handle: (e, c) =>
      e.type === 'tool.before' ? { deny: 'deadline ' + c.deadline } : { context: 'deadline ' + c.deadline },
  };
`;

// The proof round trip is answered after the main thread read the fail-closed message, so the marker
// means the call is armed.
const STUCK_HANDLER = `
  import { writeFileSync } from 'node:fs';
  import { join } from 'node:path';
  export default {
    name: 'test-handler', events: ['tool.before'], timeouts: { 'tool.before': ${HANG_GUARD_MS} },
    proofs: { sync: () => null },
    async handle(e, c) {
      c.failClosed('R');
      await c.proof('sync');
      writeFileSync(join(c.repoRoot, 'armed.txt'), '1');
      return new Promise(() => {});
    },
  };
`;

// A spawned PreToolUse run on a held clock: once the handler in `checkout` is armed, time moves to
// the work deadline, the 10 s of the settings file minus the 7 s margin.
async function runToDeadline(r: any, checkout: string, signal: AbortSignal) {
  const clockFile = join(r.dir, '.git', 'clock');
  const running = run(r, fixture('PreToolUse-Bash', checkout), heldClockEnv(clockFile), signal);
  await until(() => existsSync(join(checkout, 'armed.txt')), HANG_GUARD_MS, 'the handler to arm');
  advance(clockFile, 3000);
  return running;
}

const repo = await tempRepo();
after(() => repo.cleanup());

// The work deadline the Claude Code entry gives a handler, in ms after the event was received. The
// entry runs in this process with `now` standing still, so the result is exact: the host timeout
// in force minus the 7 s host margin. `payloadRoot` is the checkout the event happened in.
async function workBudget(
  r: any,
  fixtureName: any,
  opts: { payloadRoot?: string; resolved?: boolean; startedBefore?: number } = {},
) {
  const { payloadRoot = r.dir, resolved = false, startedBefore } = opts;
  const t = Date.now();
  const result = await main({
    stdin: JSON.stringify(fixture(fixtureName, payloadRoot)),
    cwd: r.dir,
    env: { CLAUDE_PROJECT_DIR: r.dir },
    now: () => t,
    resolved,
    processStart: startedBefore === undefined ? undefined : t - startedBefore,
  });
  await closeAll({ cleanupDeadline: Date.now() + 1000 });
  const out = JSON.parse(result.text);
  const text = out.hookSpecificOutput?.permissionDecisionReason ?? out.systemMessage;
  const match = /deadline (\d+)/.exec(text);
  assert.ok(match, `the deadline was reported: ${text}`);
  return Number(match[1]) - t;
}

const ids = { sessionId: 's1', agentId: 'main' };
const farDeadline = () => Date.now() + 2 * HANG_GUARD_MS;
// In-process main() starts real workers against a 2 s load budget and a work budget from the host
// timeout. Holding the main thread's timers lets neither expire; the workers run as usual.
const holdTimers = (t: TestContext) => t.mock.timers.enable({ apis: ['setTimeout'] });
const rt = (handlers: any, opts: any = {}): any =>
  createRuntime({ repoRoot: repo.dir, host: 'claude-code', handlers, ...opts });
const never = () => new Promise(() => {});
// A handler's wait on the fake clock: it ends only when the test moves the clock past it.
const wait = (clock: any, ms: any) => new Promise((r) => clock.setTimer(r, ms));

test('throw at tool.after proceeds with notice', async () => {
  const out = await rt([
    {
      name: 't',
      events: ['tool.after'],
      handle: () => {
        throw new Error('boom');
      },
    },
  ]).dispatch({ type: 'tool.after' }, ids);
  assert.equal(out.context, undefined);
  assert.deepEqual(out.notices, ['hook t failed on tool.after: boom. Do this step by hand.']);
  assert.equal(out.outcomes.t, 'failed');
});

test('rejection at prompt', async () => {
  const out = await rt([
    {
      name: 'r',
      events: ['prompt'],
      handle: async () => {
        throw new Error('nope');
      },
    },
  ]).dispatch({ type: 'prompt' }, ids);
  assert.equal(out.context, undefined);
  assert.deepEqual(out.notices, ['hook r failed on prompt: nope. Do this step by hand.']);
});

test('timeout at tool.before gives no deny', async () => {
  const clock = fakeClock();
  const start = clock.now();
  const out = (await clock.run(
    rt(
      [{ name: 'slow', events: ['tool.before'], timeouts: { 'tool.before': 50 }, handle: never }],
      clock.timers,
    ).dispatch({ type: 'tool.before' }, { ...ids, hostDeadline: start + 1500 }),
  )) as any;
  assert.equal(out.deny, undefined);
  assert.equal(out.notices.length, 1);
  assert.match(out.notices[0], /^hook slow failed on tool\.before: timed out after 50 ms\./);
  assert.ok(clock.now() - start < 1500, 'returns by the cleanup deadline');
});

test('timeout at tool.after gives the notice in a process with no other live handle', async () => {
  const script = join(repo.dir, '.git', 'never-settles.mjs');
  writeFileSync(
    script,
    `
    const { createRuntime } = await import(${JSON.stringify(runtimeUrl)});
    const rt = createRuntime({ repoRoot: process.cwd(), host: 'claude-code', handlers: [
      { name: 'stuck', events: ['tool.after'], timeouts: { 'tool.after': 100 }, handle: () => new Promise(() => {}) },
    ] });
    // Bounds only the wait for the stuck handler's cleanup, which never ends: passing early changes nothing.
    const out = await rt.dispatch({ type: 'tool.after' }, { sessionId: 's', agentId: 'main', hostDeadline: Date.now() + 1500 });
    process.stdout.write(JSON.stringify(out.notices));
  `,
  );
  const res = await runNode(script, [], { cwd: repo.dir });
  assert.equal(res.code, 0, res.stderr);
  const notices = JSON.parse(res.stdout);
  assert.match(notices[0], /hook stuck failed on tool\.after: timed out after 100 ms/);
});

test('the signal is aborted at the deadline', async () => {
  const clock = fakeClock();
  const start = clock.now();
  let seen: any;
  const out = (await clock.run(
    rt(
      [
        {
          name: 'sig',
          events: ['prompt'],
          timeouts: { prompt: 80 },
          handle: (_ev: any, c: any) =>
            new Promise((resolve) => {
              c.signal.addEventListener('abort', () => {
                seen = { at: clock.now(), deadline: c.deadline };
                resolve(null);
              });
            }),
        },
      ],
      clock.timers,
    ).dispatch({ type: 'prompt' }, { ...ids, hostDeadline: start + 2000 }),
  )) as any;
  assert.deepEqual(seen, { at: start + 80, deadline: start + 80 }, 'aborted exactly at the deadline');
  assert.match(out.notices[0], /timed out after 80 ms/);
});

test('a {block} returned 500 ms after the deadline is discarded and reported', async () => {
  const clock = fakeClock();
  let released = false;
  const out = (await clock.run(
    rt(
      [
        {
          name: 'late',
          events: ['turn.end'],
          timeouts: { 'turn.end': 100 },
          handle: async () => {
            await wait(clock, 600);
            return {
              block: 'fix it',
              release: () => {
                released = true;
              },
            };
          },
        },
      ],
      clock.timers,
    ).dispatch({ type: 'turn.end' }, { ...ids, hostDeadline: clock.now() + 3000 }),
  )) as any;
  assert.equal(out.block, undefined);
  assert.equal(out.ack, undefined);
  assert.match(out.notices[0], /hook late failed on turn\.end: timed out after 100 ms/);
  assert.equal(released, true, 'a discarded block is released');
});

test('the whole-event budget skips later handlers', async () => {
  const clock = fakeClock();
  const calls: any = [];
  const pending = rt(
    [
      {
        name: 'a',
        events: ['prompt'],
        handle: async () => {
          calls.push('a');
          await wait(clock, 200);
          return { context: 'late a' };
        },
      },
      {
        name: 'b',
        events: ['prompt'],
        handle: () => {
          calls.push('b');
          return { context: 'b' };
        },
      },
    ],
    { budgetMs: 100, ...clock.timers },
  ).dispatch({ type: 'prompt' }, { ...ids, hostDeadline: clock.now() + 3000 });
  const out = await clock.run<any>(pending);
  assert.deepEqual(calls, ['a']);
  assert.equal(out.context, undefined);
  assert.equal(out.notices.length, 2);
  assert.match(out.notices[0], /hook a failed on prompt: timed out/);
  assert.match(out.notices[1], /hook b failed on prompt: skipped/);
  assert.deepEqual(out.outcomes, { a: 'failed', b: 'skipped' });
});

test('a deadline timer that fires early still uses up the budget: later handlers are skipped', async () => {
  // Timers may fire a little before now() reaches their moment. Here each fires 1 ms early, so the
  // clock reads 99 ms when the 100 ms budget's timer ends handler a.
  const clock = fakeClock();
  const early = { ...clock.timers, setTimer: (fn: any, ms: any) => clock.setTimer(fn, Math.max(0, ms - 1)) };
  const calls: any = [];
  const start = clock.now();
  const pending = rt(
    [
      {
        name: 'a',
        events: ['prompt'],
        timeouts: { prompt: 100 },
        handle: () => {
          calls.push('a');
          return never();
        },
      },
      {
        name: 'b',
        events: ['prompt'],
        handle: () => {
          calls.push('b');
          return { context: 'b' };
        },
      },
    ],
    { budgetMs: 100, ...early },
  ).dispatch({ type: 'prompt' }, { ...ids, hostDeadline: start + 3000 });
  await clock.advance(99);
  assert.equal(clock.now() - start, 99, 'the budget has 1 ms left by the clock');
  const out = await clock.run<any>(pending);
  assert.deepEqual(calls, ['a']);
  assert.deepEqual(out.outcomes, { a: 'failed', b: 'skipped' });
  assert.match(out.notices[1], /hook b failed on prompt: skipped, the event's time budget was used up/);
});

test('config deadlines override the default', async () => {
  await repo.write('.agents/harness.json', JSON.stringify({ 'hook-runtime': { deadlines: { prompt: 60 } } }));
  try {
    const clock = fakeClock();
    const start = clock.now();
    const pending = rt(
      [
        {
          name: 'cfg',
          events: ['prompt'],
          handle: async () => {
            await wait(clock, 400);
            return { context: 'x' };
          },
        },
      ],
      clock.timers,
    ).dispatch({ type: 'prompt' }, { ...ids, hostDeadline: start + 3000 });
    const out = await clock.run<any>(pending);
    assert.equal(out.context, undefined);
    assert.match(out.notices[0], /timed out after 60 ms/);
    assert.ok(clock.now() - start < 2000);
  } finally {
    await repo.write('.agents/harness.json', '{}');
  }
});

test('the manual text appears in the notice', async () => {
  const out = await rt([
    {
      name: 'm',
      events: ['session.start'],
      manual: 'Run node cli.mjs run by hand.',
      handle: () => {
        throw new Error('bad');
      },
    },
  ]).dispatch({ type: 'session.start' }, ids);
  assert.deepEqual(out.notices, ['hook m failed on session.start: bad. Run node cli.mjs run by hand.']);
});

test('a broken harness.json fails open', async () => {
  await repo.write('.agents/harness.json', '{ not json');
  try {
    let called = false;
    const out = await rt([
      {
        name: 'v',
        events: ['turn.end'],
        handle: () => {
          called = true;
          return { block: 'x' };
        },
      },
    ]).dispatch({ type: 'turn.end' }, ids);
    assert.equal(called, false);
    assert.equal(out.block, undefined);
    assert.match(out.notices[0], /^hook v failed on turn\.end: .*harness\.json/);
  } finally {
    await repo.write('.agents/harness.json', '{}');
  }
});

// ---- fail-closed arming through the Claude Code entry -------------------------------------------

test('an armed throwing handler at PreToolUse denies in the spawned entry', async () => {
  const r = await handlerRepo(`
    export default {
      name: 'test-handler', events: ['tool.before'],
      handle(e, c) { c.failClosed('R'); throw new Error('boom'); },
    };
  `);
  const out = await run(r, fixture('PreToolUse-Bash', r.dir));
  assert.equal(out.code, 0, out.stderr);
  const json = JSON.parse(out.stdout);
  assert.equal(json.hookSpecificOutput.permissionDecision, 'deny');
  assert.match(
    json.hookSpecificOutput.permissionDecisionReason,
    /^R\n\nhook test-handler failed on tool\.before: boom/,
  );
});

test('a stuck armed handler under a stale settings timeout still denies in the spawned entry', {
  timeout: HANG_GUARD_MS,
}, async (t) => {
  const r = await handlerRepo(STUCK_HANDLER);
  await r.write('.claude/settings.json', JSON.stringify({ hooks: { PreToolUse: [hookEntry({ timeout: 10 })] } }));
  const out = await runToDeadline(r, r.dir, t.signal);
  assert.equal(out.code, 0, out.stderr);
  const reason = JSON.parse(out.stdout).hookSpecificOutput.permissionDecisionReason;
  assert.match(reason, /^R\n\n/);
  assert.match(reason, /timed out/);
});

test('a stale settings timeout sets the work deadline: 10 s minus the 7 s margin', async (t) => {
  holdTimers(t);
  const r = await handlerRepo(DEADLINE_HANDLER);
  await r.write('.claude/settings.json', JSON.stringify({ hooks: { PreToolUse: [hookEntry({ timeout: 10 })] } }));
  assert.equal(await workBudget(r, 'PreToolUse-Bash'), 3000);
});

test('the host timeout counts from process start when the process started before the event was read', async (t) => {
  holdTimers(t);
  const r = await handlerRepo(DEADLINE_HANDLER);
  await r.write('.claude/settings.json', JSON.stringify({ hooks: { PreToolUse: [hookEntry({ timeout: 10 })] } }));
  // Node took 500 ms to start: the host's 10 s ran from then, so 500 ms less is left.
  assert.equal(await workBudget(r, 'PreToolUse-Bash', { startedBefore: 500 }), 2500);
});

test('unparsable settings use the mapped timeout', async (t) => {
  holdTimers(t);
  const r = await handlerRepo(DEADLINE_HANDLER);
  await r.write('.claude/settings.json', '{');
  assert.equal(await workBudget(r, 'PreToolUse-Bash'), 30000 - 7000);
});

test('a stuck armed handler in a delegated checkout denies in the spawned entry', {
  timeout: HANG_GUARD_MS,
}, async (t) => {
  const r = await handlerRepo(STUCK_HANDLER);
  const wt = await linkedWorktree(r);
  created.push(wt.cleanup);
  assert.equal(installTool({ sourceDir: ASSETS.hookRuntime, repoRoot: wt.dir }).code, 0);
  installHandler(wt.dir, STUCK_HANDLER);
  await r.write('.claude/settings.json', JSON.stringify({ hooks: { PreToolUse: [hookEntry({ timeout: 10 })] } }));
  const out = await runToDeadline(r, wt.dir, t.signal);
  assert.equal(out.code, 0, out.stderr);
  const reason = JSON.parse(out.stdout).hookSpecificOutput.permissionDecisionReason;
  assert.match(reason, /^R\n\n/);
});

test('delegated checkout uses the session timeout', async (t) => {
  holdTimers(t);
  const r = await handlerRepo(DEADLINE_HANDLER);
  const wt = await linkedWorktree(r);
  created.push(wt.cleanup);
  assert.equal(installTool({ sourceDir: ASSETS.hookRuntime, repoRoot: wt.dir }).code, 0);
  installHandler(wt.dir, DEADLINE_HANDLER);
  await r.write('.claude/settings.json', JSON.stringify({ hooks: { PreToolUse: [hookEntry({ timeout: 10 })] } }));
  await wt.write('.claude/settings.json', JSON.stringify({ hooks: { PreToolUse: [hookEntry({ timeout: 30 })] } }));
  // The session's own project (10 s) decides, not the delegated checkout's settings (30 s).
  assert.equal(await workBudget(r, 'PreToolUse-Bash', { payloadRoot: wt.dir }), 3000);
});

test('missing PreToolUse timeout counts as 10', async (t) => {
  holdTimers(t);
  const r = await handlerRepo(DEADLINE_HANDLER);
  await r.write('.claude/settings.json', JSON.stringify({ hooks: { PreToolUse: [hookEntry()], Stop: [hookEntry()] } }));
  assert.equal(await workBudget(r, 'PreToolUse-Bash'), 3000);
  assert.equal(await workBudget(r, 'Stop'), 1800000 - 7000);
});

test('older delegator at turn end uses the mapped fallback', async (t) => {
  holdTimers(t);
  const r = await handlerRepo(DEADLINE_HANDLER);
  assert.equal(await workBudget(r, 'PreToolUse-Bash', { resolved: true }), 3000);
  assert.equal(await workBudget(r, 'Stop', { resolved: true }), 1800000 - 7000);
});

test('local settings with permissions only use the mapped timeout', async (t) => {
  holdTimers(t);
  const r = await handlerRepo(DEADLINE_HANDLER);
  await r.write('.claude/settings.local.json', JSON.stringify({ permissions: {} }));
  assert.equal(await workBudget(r, 'PreToolUse-Bash'), 30000 - 7000);
});

test('two handlers armed keep only the later armed text', async (t) => {
  holdTimers(t);
  const r = await handlerRepo(
    `
    export default {
      name: 'a', events: ['tool.before'],
      handle(e, c) { c.failClosed('A'); return null; },
    };
  `,
    'a',
  );
  installHandler(
    r.dir,
    `
    export default {
      name: 'b', events: ['tool.before'],
      handle(e, c) { c.failClosed('B'); throw new Error('b fails'); },
    };
  `,
    'b',
  );
  const now = () => {
    const slot = (globalThis as any)[SLOT];
    if (slot?.armed?.b && !slot?.armed?.a) throw new Error('late');
    return Date.now();
  };
  const result = await main({
    stdin: JSON.stringify(fixture('PreToolUse-Bash', r.dir)),
    cwd: r.dir,
    env: { CLAUDE_PROJECT_DIR: r.dir },
    now,
    hostDeadline: farDeadline(),
  });
  await closeAll({ cleanupDeadline: Date.now() + 1000 });
  const reason = JSON.parse(result.text).hookSpecificOutput.permissionDecisionReason;
  assert.ok(reason.startsWith('B\n\n'), reason);
  assert.match(reason, /hook-runtime failed on tool\.before: late$/, 'the armed text came from the crash output');
});

test('main catch returns the armed deny', async (t) => {
  holdTimers(t);
  const r = await handlerRepo(`
    export default {
      name: 'a', events: ['tool.before'],
      handle(e, c) { c.failClosed('R'); return { deny: 'D' }; },
    };
  `);
  const now = () => {
    if ((globalThis as any)[SLOT]?.armed?.a === 'D') throw new Error('late');
    return Date.now();
  };
  const result = await main({
    stdin: JSON.stringify(fixture('PreToolUse-Bash', r.dir)),
    cwd: r.dir,
    env: { CLAUDE_PROJECT_DIR: r.dir },
    now,
    hostDeadline: farDeadline(),
  });
  assert.equal(JSON.parse(result.text).hookSpecificOutput.permissionDecisionReason, 'D');
  await closeAll({ cleanupDeadline: Date.now() + 1000 });
});

test('main catch releases a merged turn-end block', async (t) => {
  holdTimers(t);
  const r = await handlerRepo(`
    import { writeFileSync } from 'node:fs';
    import { join } from 'node:path';
    export default {
      name: 'a', events: ['turn.end'],
      handle(e, c) {
        return { block: 'B', release: () => writeFileSync(join(c.repoRoot, 'released.txt'), 'yes') };
      },
    };
  `);
  const base = { CLAUDE_PROJECT_DIR: r.dir };
  // writeTrace reads AGENT_HARNESS_TRACE outside its try, so this throws after the block was merged.
  const env = new Proxy(base, {
    get(target: any, key) {
      if (key === 'AGENT_HARNESS_TRACE') throw new Error('trace failed');
      return Reflect.get(target, key);
    },
  });
  const result = await main({ stdin: JSON.stringify(fixture('Stop', r.dir)), cwd: r.dir, env });
  assert.equal(existsSync(join(r.dir, 'released.txt')), true, 'the merged block was released');
  const out = JSON.parse(result.text);
  assert.equal(out.decision, undefined, 'no block reaches the host');
  assert.match(out.systemMessage, /hook-runtime failed on turn\.end: trace failed/);
  await closeAll({ cleanupDeadline: Date.now() + 1000 });
});

test('crash after a valid deny before output writes the armed deny once', async () => {
  const r = await handlerRepo(
    `
    export default {
      name: 'a', events: ['tool.before'],
      handle(e, c) { c.failClosed('R'); return { deny: 'D' }; },
    };
  `,
    'a',
  );
  installHandler(
    r.dir,
    `
    export default {
      name: 'b', events: ['tool.before'],
      async handle() { await new Promise((resolve) => setTimeout(resolve, 50)); return null; },
    };
  `,
    'b',
  );
  const out = await run(r, fixture('PreToolUse-Bash', r.dir), rejectAfterArmEnv('result', slowClockEnv()));
  assert.equal(out.code, 0, out.stderr);
  const reason = JSON.parse(out.stdout).hookSpecificOutput.permissionDecisionReason;
  assert.match(reason, /^D\n\nhook-runtime failed on tool\.before: test/);
});

test('slot resets between in-process runs', async (t) => {
  holdTimers(t);
  const r = await handlerRepo(`
    export default {
      name: 'a', events: ['tool.before'],
      handle(e, c) {
        if (e.command === 'ARM') c.failClosed('R');
        throw new Error('boom');
      },
    };
  `);
  const env = { CLAUDE_PROJECT_DIR: r.dir };
  const firstPayload = fixture('PreToolUse-Bash', r.dir);
  firstPayload.tool_input.command = 'ARM';
  const first = await main({ stdin: JSON.stringify(firstPayload), cwd: r.dir, env, hostDeadline: farDeadline() });
  assert.match(JSON.parse(first.text).hookSpecificOutput.permissionDecisionReason, /^R\n\n/);
  await closeAll({ cleanupDeadline: Date.now() + 1000 });
  const secondPayload = fixture('PreToolUse-Bash', r.dir);
  secondPayload.tool_input.command = 'BOOM';
  let calls: any = 0;
  const now = () => {
    calls += 1;
    if (calls >= 2) throw new Error('now');
    return Date.now();
  };
  const second = await main({
    stdin: JSON.stringify(secondPayload),
    cwd: r.dir,
    env,
    now,
    hostDeadline: farDeadline(),
  });
  const json = JSON.parse(second.text);
  assert.equal(json.hookSpecificOutput.permissionDecision, undefined, 'no armed deny survives the first run');
  assert.match(json.hookSpecificOutput.additionalContext, /hook-runtime failed on tool\.before: now/);
  await closeAll({ cleanupDeadline: Date.now() + 1000 });
});
