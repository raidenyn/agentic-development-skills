// The installed verify gate through both hosts: spawned claude.mjs (charges committed by ack across
// processes, simultaneous failures) and the OpenCode plugin with real workers (sessions sharing a
// root, default handler budget), plus the AGENT_HARNESS_TRACE trace lines.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readHarnessConfig } from '../../../hook-runtime/api/lib/config.mts';
import { ASSETS } from '../../../../tests/support/assets.mts';
import { fakeOpencodeCtx, fakeOpencodeServer } from '../../../../tests/support/opencode.mts';
import { HANG_GUARD_MS, runNode, until } from '../../../../tests/support/process.mts';
import { tieredRepo } from '../../../../tests/support/tiered.mts';
import { installBoth, markAgentEdited, toolStateDir, verifyRepo } from '../../../../tests/support/verify.mts';
import { slowClockEnv, withStretchedTimers, stretchChildTimeouts } from '../../../../tests/support/test-clock.mts';

// This file runs shipped code itself: load must not cut off the gate's 2 s git calls.
stretchChildTimeouts();

const { createOpencodePlugin } = await import(
  pathToFileURL(join(ASSETS.hookRuntime, 'lib', 'opencode-adapter.mjs')).href
);
const { installTool } = await import(pathToFileURL(join(ASSETS.hookRuntime, 'lib', 'install.mjs')).href);
const CLAUDE_MJS = join(ASSETS.hookRuntime, 'claude.mjs');
const STOP = JSON.parse(
  readFileSync(new URL('../../../../tests/support/fixtures/claude/Stop.json', import.meta.url), 'utf8'),
);
const SID = STOP.session_id;
const ROOT = 'ses_root0000000000000000000001';
const CH1 = 'ses_child000000000000000000001';
const CH2 = 'ses_child000000000000000000002';
const SESSIONS = { [ROOT]: { id: ROOT }, [CH1]: { id: CH1, parentID: ROOT }, [CH2]: { id: CH2, parentID: ROOT } };

const cleanups: any[] = [];
after(async () => {
  for (const c of cleanups.reverse()) await c();
});

async function installed() {
  const r = await verifyRepo({ files: { 'src/a.js': 'a\n' } });
  cleanups.push(r.cleanup);
  await installBoth(r);
  return r;
}

function stop(r: any, { agent, env = {} }: { agent?: string; env?: Record<string, string> } = {}) {
  const p = { ...STOP, cwd: r.dir, background_tasks: [] };
  if (agent) Object.assign(p, { hook_event_name: 'SubagentStop', agent_id: agent, agent_type: 'general-purpose' });
  return runNode(CLAUDE_MJS, [], {
    cwd: r.dir,
    input: JSON.stringify(p),
    env: { CLAUDE_PROJECT_DIR: r.dir, ...slowClockEnv(), ...env },
  });
}
const out = (res: any) => (res.stdout ? JSON.parse(res.stdout) : null);

test('through spawned claude.mjs, three identical Stop failures leave three committed blocks; the fourth passes with the notice', async () => {
  const r = await installed();
  markAgentEdited(r, { sessionId: SID });
  r.fail();
  for (let i = 1; i <= 3; i++) {
    const res = await stop(r);
    assert.equal(res.code, 0, res.stderr);
    assert.equal(out(res).decision, 'block', res.stdout);
    assert.match(out(res).reason, new RegExp(`attempt ${i} of 3`));
  }
  const ledger = r.blocks('claude-code', SID);
  assert.equal(ledger.version, 1);
  assert.equal(ledger.charges.length, 3);
  assert.ok(
    ledger.charges.every((c: any) => c.confirmed === true),
    'ack was awaited before exit',
  );
  assert.equal(new Set(ledger.charges.map((c: any) => c.key)).size, 1);
  const fourth = await stop(r);
  assert.equal(out(fourth).decision, undefined);
  assert.match(out(fourth).systemMessage, /^verify: still failing after 3 blocks; continuing\./);
  assert.equal(r.log().length, 4);
});

test('two simultaneous failures at count two (two spawned claude.mjs): exactly one block, one notice', async () => {
  const r = await installed();
  for (const agentId of ['main', 'sub-1', 'sub-2']) markAgentEdited(r, { sessionId: SID, agentId });
  r.fail();
  assert.equal(out(await stop(r)).decision, 'block');
  assert.equal(out(await stop(r, { agent: 'sub-1' })).decision, 'block');
  const [a, b] = await Promise.all([stop(r), stop(r, { agent: 'sub-2' })]);
  const results = [out(a), out(b)];
  assert.equal(results.filter((x) => x?.decision === 'block').length, 1, JSON.stringify(results));
  assert.equal(
    results.filter((x) => /still failing after 3 blocks/.test(x?.systemMessage ?? '')).length,
    1,
    JSON.stringify(results),
  );
  assert.equal(r.blocks('claude-code', SID).charges.length, 3);
});

test('an Edit outside editFiles prints nothing and traces edit-skipped', async () => {
  const r = await installed();
  await r.setConfig({ editFiles: ['**/*.ts'] });
  await r.write('README.md', 'hello world\n');
  const raw = readFileSync(
    new URL('../../../../tests/support/fixtures/claude/PostToolUse-Edit.json', import.meta.url),
    'utf8',
  );
  const input = raw.replaceAll('/REPO', r.dir);
  const res = await runNode(CLAUDE_MJS, [], {
    cwd: r.dir,
    input,
    env: { CLAUDE_PROJECT_DIR: r.dir, AGENT_HARNESS_TRACE: '1', ...slowClockEnv() },
  });
  assert.equal(res.code, 0, res.stderr);
  assert.equal(res.stdout, '');
  assert.equal(r.log().length, 0);
  const lines = readFileSync(join(r.gitDir, 'agent-harness', 'hook-runtime', 'trace.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l));
  assert.equal(lines.at(-1).outcomes['verify-gate'], 'edit-skipped');
});

test('a no-change Stop prints nothing and its trace line says no-change', async () => {
  const r = await installed();
  // The first Stop must stay untraced whatever the parent environment holds; only the second writes.
  assert.equal(out(await stop(r, { env: { AGENT_HARNESS_TRACE: '' } })), null);
  assert.equal(r.log().length, 1);
  const res = await stop(r, { env: { AGENT_HARNESS_TRACE: '1' } });
  assert.equal(res.stdout, '');
  assert.equal(r.log().length, 1);
  const lines = readFileSync(join(r.gitDir, 'agent-harness', 'hook-runtime', 'trace.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l));
  assert.equal(lines.length, 1);
  const t = lines[0];
  assert.equal(t.event, 'turn.end');
  assert.deepEqual(t.outcomes, { 'verify-gate': 'no-change' });
  for (const k of ['processStart', 'receivedAt', 'handlersLoadedAt', 'settledAt'])
    assert.equal(typeof t[k], 'number', k);
  assert.ok(t.processStart <= t.receivedAt && t.receivedAt <= t.handlersLoadedAt && t.handlersLoadedAt <= t.settledAt);
});

async function opencode(r: any, { synthetic }: { synthetic?: (args: any) => unknown } = {}) {
  const f = fakeOpencodeCtx(r.dir, { sessions: SESSIONS, synthetic });
  const dispose = await withStretchedTimers(() => createOpencodePlugin().setup(f.ctx));
  let done = false;
  const close = async () => {
    if (!done) {
      done = true;
      await dispose();
    }
  };
  cleanups.push(close);
  return { ...f, close };
}
const turn = (emit: any, sid: any) => {
  emit('session.execution.started', sid);
  emit('session.execution.succeeded', sid);
};

// One plugin instance on one folder of a shared fake server, as OpenCode sets up one copy per
// session folder. Each test disposes what it set up in its `finally`.
/**
 * @param {any} server
 * @param {string} dir
 * @param {{ get?: Function, worktree?: string }} [opts]
 * @param {{ setTimer?: Function, clearTimer?: Function, fire?: Function }} [pluginOpts]
 */
async function onServer(server: any, dir: any, opts: any = {}, pluginOpts: any = {}) {
  const f = server.ctx(dir, opts);
  return { ...f, dispose: await withStretchedTimers(() => createOpencodePlugin(pluginOpts).setup(f.ctx)) };
}

// Holds the adapter's 2000 ms lookup budget so a controlled `get` is genuinely the read that drives
// the ownership decision; every other delay goes to the real timer. `fire()` releases leftover
// budgets at teardown so the process exits cleanly.
function lookupClock() {
  const held = new Set<{ fn: () => void }>();
  const setTimer = (fn: any, ms: any) => {
    if (ms !== 2000) return setTimeout(fn, ms);
    const timer = { fn };
    held.add(timer);
    return timer;
  };
  const clearTimer = (timer: any) => {
    if (!held.delete(timer)) clearTimeout(timer);
  };
  const fire = () => {
    const timers = [...held];
    held.clear();
    for (const { fn } of timers) fn();
  };
  return { setTimer, clearTimer, fire };
}

// A per-ctx `get` that holds one session id until the test releases it. A foreign turn end's only
// wait before its ownership branch is this lookup, so releasing it and awaiting the settlement makes
// the decision observable: after that branch a wrong-instance run starts at once, and a correct one
// has nothing left to start.
/** @param {any} server @param {string} sid */
function heldGet(server: any, sid: any) {
  let release!: () => void;
  const gate = new Promise<void>((r) => {
    release = r;
  });
  return {
    release,
    async get(sessionID: any) {
      if (sessionID === sid) await gate;
      if (!Object.hasOwn(server.sessions, sessionID)) {
        const err = new Error(`session ${sessionID} not found`);
        err.name = 'Session.NotFoundError';
        throw err;
      }
      return server.sessions[sessionID];
    },
  };
}

/** A quiet window: waits until `read()` has returned the same value for `ms`, so a second run is counted. */
async function unchanged(read: any, ms = 500) {
  let last = read();
  let since = Date.now();
  while (Date.now() - since < ms) {
    await new Promise((r) => setTimeout(r, 25));
    const now = read();
    if (now !== last) {
      last = now;
      since = Date.now();
    }
  }
}

const opencodeSession = (r: any, tool: any, sid: any) => join(toolStateDir(r.dir, tool), 'sessions', `opencode-${sid}`);

test('two simultaneous failures at count two (two OpenCode sessions sharing a root): exactly one block, one notice', async () => {
  const r = await installed();
  for (const agentId of [CH1, CH2]) markAgentEdited(r, { host: 'opencode', sessionId: ROOT, agentId });
  r.fail();
  const p = await opencode(r);
  turn(p.emit, CH1);
  await until(() => p.calls.synthetic.length === 1, 15000, 'first block');
  turn(p.emit, CH2);
  await until(() => p.calls.synthetic.length === 2, 15000, 'second block');
  assert.deepEqual(
    p.calls.synthetic.map((s) => s.resume),
    [true, true],
  );
  await until(() => r.blocks('opencode', ROOT)?.charges.filter((c: any) => c.confirmed).length === 2, 5000, 'two acks');
  turn(p.emit, CH1);
  turn(p.emit, CH2);
  await until(() => p.calls.synthetic.length === 4, 20000, 'two more results');
  const last = p.calls.synthetic.slice(2);
  assert.equal(last.filter((s) => s.resume === true && /attempt 3 of 3/.test(s.text)).length, 1, JSON.stringify(last));
  assert.equal(
    last.filter((s) => s.resume === false && /still failing after 3 blocks/.test(s.text)).length,
    1,
    JSON.stringify(last),
  );
  await until(() => r.blocks('opencode', ROOT)?.charges.length === 3, 5000, 'three charges');
  await p.close();
});

test("OpenCode: one server, two checkouts: a failing B never blocks A's session", async () => {
  const SA = 'ses_checkoutA0000000000000001';
  const SB = 'ses_checkoutB0000000000000001';
  const a = await installed();
  const b = await installed();
  markAgentEdited(b, { host: 'opencode', sessionId: SB });
  b.fail();
  const server = fakeOpencodeServer({
    sessions: {
      [SA]: { id: SA, location: { directory: a.dir } },
      [SB]: { id: SB, location: { directory: b.dir } },
    },
  });
  // Each instance's lookup of the other's session is held until both own turns are observed, so the
  // foreign turn end waits on the ownership branch instead of racing ahead of the barrier. The clock
  // holds the adapter's 2000 ms budget, so the released read is the one that drives the decision.
  const clock = lookupClock();
  const aGet = heldGet(server, SB);
  const bGet = heldGet(server, SA);
  const aCtx = await onServer(server, a.dir, { get: aGet.get }, clock);
  let bCtx: any;
  try {
    bCtx = await onServer(server, b.dir, { get: bGet.get }, clock);
    // The host routes each session's hooks to the instance of its folder; every instance gets every event.
    await aCtx.hooks['session.prompt']({ sessionID: SA, prompt: { text: 'a' } });
    await bCtx.hooks['session.prompt']({ sessionID: SB, prompt: { text: 'b' } });
    turn(server.emit, SA);
    turn(server.emit, SB);
    await until(
      () => bCtx.calls.synthetic.some((s: any) => s.sessionID === SB && s.resume === true),
      15000,
      "B's block",
    );
    // The synthetic is recorded before the adapter confirms the charge, so wait for B's own committed
    // charge: its own turn end ran for real, not merely delivered a block.
    await until(
      () => b.blocks('opencode', SB)?.charges.filter((c: any) => c.confirmed).length === 1,
      15000,
      "B's charge",
    );
    await until(() => a.passRecord() !== null, 15000, "A's pass");
    // Both own turns are done and both foreign lookups are in flight; release them. Their settlement is
    // each foreign turn end's only await before its ownership branch. The wait below is a hang guard for
    // B's one check; the quiet window only confirms that no second run follows.
    await until(() => bCtx.calls.get.includes(SA) && aCtx.calls.get.includes(SB), 15000, 'both foreign lookups');
    aGet.release();
    bGet.release();
    await until(() => bCtx.calls.settled.includes(SA), 15000, "B's ownership decision for A's session");
    await until(() => aCtx.calls.settled.includes(SB), 15000, "A's ownership decision for B's session");
    await until(() => b.log().length === 1, 15000, "B's check");
    await unchanged(() => `${a.log().length}:${b.log().length}`);
    assert.equal(
      b.log().length,
      1,
      `B ran 1 check, not one per turn end; it answered ${JSON.stringify(bCtx.calls.synthetic.map((s: any) => s.sessionID))}`,
    );
    assert.equal(b.blocks('opencode', SB)?.charges.length, 1, "B's own turn end committed one charge");
    assert.deepEqual(
      bCtx.calls.synthetic.filter((s: any) => s.sessionID === SA),
      [],
      "B never answered A's session",
    );
    assert.deepEqual(
      aCtx.calls.synthetic.filter((s: any) => s.sessionID === SA && s.resume),
      [],
      'A never blocked its own passing session',
    );
    for (const tool of ['verify-gate', 'hook-runtime']) {
      assert.equal(existsSync(opencodeSession(b, tool, SA)), false, `B has no ${tool} state for A's session`);
      assert.equal(existsSync(opencodeSession(a, tool, SB)), false, `A has no ${tool} state for B's session`);
    }
  } finally {
    if (bCtx) await bCtx.dispose!();
    await aCtx.dispose!();
    aGet.release();
    bGet.release();
    clock.fire();
  }
});

test('OpenCode: a checkout used from two folders runs verify once per turn end', async () => {
  const SS = 'ses_subfolder0000000000000001';
  // A root-owned session whose start proves the root's stream advanced past SS's turn end (finding 2).
  const CANARY = 'ses_rootstart0000000000000001';
  const a = await installed();
  markAgentEdited(a, { host: 'opencode', sessionId: SS });
  a.fail();
  const subDir = join(a.dir, 'sub');
  mkdirSync(subDir);
  const server = fakeOpencodeServer({
    sessions: {
      [SS]: { id: SS, location: { directory: subDir } },
      [CANARY]: { id: CANARY, location: { directory: a.dir } },
    },
  });
  // The root is seeded for SS and makes no lookup for it (design D1), so hold the canary's lookup to
  // observe the root's SS decision: the same stream handles SS's turn end first, and its decision
  // microtasks precede the canary lookup this test releases by hand. The clock holds the adapter's
  // 2000 ms budget, so the released read is the one that drives the decision.
  const clock = lookupClock();
  const canaryGet = heldGet(server, CANARY);
  const root = await onServer(server, a.dir, { get: canaryGet.get }, clock);
  let sub: any;
  try {
    // The host publishes session.created before it sets up the subfolder's instance (apply.md).
    server.emit('session.created', SS, { location: { directory: subDir }, subpath: 'sub' });
    sub = await onServer(server, subDir, undefined, clock);
    await sub.hooks['session.prompt']({ sessionID: SS, prompt: { text: 'x' } });
    turn(server.emit, SS);
    // Same event stream: the root's SS turn end is decided before it issues this later lookup.
    server.emit('session.execution.started', CANARY);
    await until(
      () => [...root.calls.synthetic, ...sub.calls.synthetic].some((s) => s.sessionID === SS && s.resume),
      15000,
      'the block',
    );
    // The synthetic precedes the acknowledgement; wait for the committed charge of the one serve.
    await until(
      () => (a.blocks('opencode', SS)?.charges.filter((c: any) => c.confirmed).length ?? 0) >= 1,
      15000,
      'the committed charge',
    );
    // Release after the lookup is issued; its settlement proves the root passed SS's ownership branch.
    // The wait for the one check is a hang guard, and the quiet window only confirms that no second
    // run follows.
    await until(() => root.calls.get.includes(CANARY), 15000, 'the root canary lookup');
    canaryGet.release();
    await until(() => root.calls.settled.includes(CANARY), 15000, "the root's SS decision");
    await until(() => a.log().length === 1, 15000, 'the one check');
    await unchanged(() => a.log().length);
    assert.equal(
      a.log().length,
      1,
      `one check per turn end; root answered ${JSON.stringify(root.calls.synthetic.map((s: any) => s.sessionID))}, ` +
        `sub answered ${JSON.stringify(sub.calls.synthetic.map((s: any) => s.sessionID))}`,
    );
    assert.equal(a.blocks('opencode', SS)?.charges.length, 1, 'one turn end, one charge');
    const resumes = [...root.calls.synthetic, ...sub.calls.synthetic].filter((s) => s.sessionID === SS && s.resume);
    assert.equal(resumes.length, 1, JSON.stringify(resumes));
    assert.equal(sub.calls.synthetic.filter((s: any) => s.sessionID === SS && s.resume).length, 1);
    assert.deepEqual(
      root.calls.synthetic.filter((s: any) => s.sessionID === SS),
      [],
      'the root instance never answers the subfolder session, not even with a contended notice',
    );
  } finally {
    if (sub) await sub.dispose();
    await root.dispose();
    canaryGet.release();
    clock.fire();
  }
});

test('OpenCode: a no-change turn end writes a trace line with hostCreatedAt', async () => {
  const saved = process.env.AGENT_HARNESS_TRACE;
  // The first pass must stay untraced even when the parent environment already turns tracing on.
  delete process.env.AGENT_HARNESS_TRACE;
  try {
    const r = await installed();
    const p = await opencode(r);
    turn(p.emit, ROOT);
    await until(() => r.passRecord() !== null, 15000, 'a first full pass');
    process.env.AGENT_HARNESS_TRACE = '1';
    const file = join(r.gitDir, 'agent-harness', 'hook-runtime', 'trace.jsonl');
    p.emit('session.execution.started', ROOT);
    p.emit('session.execution.succeeded', ROOT, {});
    // The first turn end may still be writing its own line, so wait for the line of the second.
    const traced = () => (existsSync(file) ? readFileSync(file, 'utf8') : '');
    await until(() => traced().includes('"verify-gate":"no-change"'), HANG_GUARD_MS, 'the no-change trace line');
    const t = traced()
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l))
      .find((l) => l.event === 'turn.end' && l.outcomes['verify-gate'] === 'no-change');
    assert.deepEqual(t.outcomes, { 'verify-gate': 'no-change' });
    assert.equal(typeof t.hostCreatedAt, 'number');
    assert.ok(t.receivedAt <= t.settledAt);
    assert.equal(r.log().length, 1);
    await p.close();
  } finally {
    if (saved === undefined) delete process.env.AGENT_HARNESS_TRACE;
    else process.env.AGENT_HARNESS_TRACE = saved;
  }
});

// One OpenCode turn end in a child process on the slow clock, which its worker shares: the handler's
// deadline and its reading of the time come from the same clock. Prints the handler's answer.
function openCodeTurn(root: string): string {
  const url = (path: string) => JSON.stringify(pathToFileURL(path).href);
  return [
    `const { createOpencodePlugin } = await import(${url(join(ASSETS.hookRuntime, 'lib', 'opencode-adapter.mjs'))});`,
    `const { fakeOpencodeCtx } = await import(${url(join(import.meta.dirname, '..', '..', '..', '..', 'tests', 'support', 'opencode.mts'))});`,
    `const root = ${JSON.stringify(ROOT)};`,
    `const f = fakeOpencodeCtx(${JSON.stringify(root)}, { sessions: { [root]: { id: root } } });`,
    'const dispose = await createOpencodePlugin().setup(f.ctx);',
    "f.emit('session.execution.started', root);",
    "f.emit('session.execution.succeeded', root);",
    'const answer = () => f.calls.synthetic.find((s) => /spawner window/.test(s.text));',
    'while (!answer()) await new Promise((resolve) => setTimeout(resolve, 5));',
    'process.stdout.write(answer().text);',
    'await dispose();',
    'process.exit(0);',
  ].join('\n');
}

test('an OpenCode handler that spawns with default settings gets 5 s of work', {
  timeout: HANG_GUARD_MS,
}, async (t) => {
  const r = await installed();
  // This test reads the default window itself, so the repo keeps no deadlines of its own.
  const { 'hook-runtime': _guarded, ...config } = readHarnessConfig(r.dir);
  writeFileSync(join(r.dir, '.agents', 'harness.json'), `${JSON.stringify(config, null, 2)}\n`);
  const src = join(r.gitDir, 'src-spawner');
  mkdirSync(src, { recursive: true });
  writeFileSync(join(src, 'tool.json'), JSON.stringify({ name: 'spawner', version: '0.1.0', handler: true }));
  writeFileSync(
    join(src, 'handler.mjs'),
    "export default { name: 'spawner', events: ['turn.end'],\n" +
      '  async handle(e, c) {\n' +
      '    const left = c.deadline - Date.now();\n' +
      "    const res = await c.spawn([process.execPath, '-e', '0'], { cwd: c.repoRoot });\n" +
      // biome-ignore lint/suspicious/noTemplateCurlyInString: the string is shell or source text that holds ${...} on purpose
      '    return { context: `spawner window ${left} code ${res.code}` }; } };\n',
  );
  assert.equal(installTool({ sourceDir: src, repoRoot: r.dir }).code, 0);
  const script = join(r.gitDir, 'turn.mts');
  writeFileSync(script, openCodeTurn(r.dir));
  const out = await runNode(script, [], { cwd: r.dir, env: slowClockEnv(), signal: t.signal });
  assert.equal(out.code, 0, out.stderr);
  // The turn end's own deadline is the default 5 s window, counted from the event's receipt. On the
  // slow clock the 1 000 ms allowed for the way to the handler is 100 s of real time.
  const [, left, code] = /spawner window (\d+) code (\d+)/.exec(out.stdout)!;
  assert.ok(Number(left) > 4000 && Number(left) <= 5000, out.stdout);
  assert.equal(code, '0');
  assert.doesNotMatch(out.stdout, /timed out/);
});

const fxClaude = (name: any, root: any) =>
  readFileSync(new URL(`../../../../tests/support/fixtures/claude/${name}.json`, import.meta.url), 'utf8').replaceAll(
    '/REPO',
    root,
  );
const fxOpencode = (name: any, root: any) =>
  JSON.parse(
    readFileSync(
      new URL(`../../../../tests/support/fixtures/opencode/${name}.json`, import.meta.url),
      'utf8',
    ).replaceAll('/REPO', root),
  );

test("Claude Code: a passing edit run's output reaches additionalContext", async () => {
  const r = await installed();
  r.setOut('note from lint\n');
  const run = (input: any) =>
    runNode(CLAUDE_MJS, [], { cwd: r.dir, input, env: { CLAUDE_PROJECT_DIR: r.dir, ...slowClockEnv() } });
  await run(fxClaude('PreToolUse-Edit', r.dir));
  writeFileSync(join(r.dir, 'README.md'), 'hello world\n');
  const res = await run(fxClaude('PostToolUse-Edit', r.dir));
  assert.equal(res.code, 0, res.stderr);
  assert.equal(
    JSON.parse(res.stdout).hookSpecificOutput.additionalContext,
    `verify: sh ${r.script} passed after the edit of README.md:\n\nnote from lint\n`,
  );
});

test("OpenCode: a passing edit run's output is appended to result.content", async () => {
  const r = await installed();
  const p = await opencode(r);
  r.setOut('note from lint\n');
  const before = { ...fxOpencode('execute.before-patch', r.dir), sessionID: ROOT };
  const input = { ...fxOpencode('execute.after-patch-completed', r.dir), sessionID: ROOT };
  await p.hooks['execute.before'](before);
  writeFileSync(join(r.dir, 'README.md'), 'hello world\n');
  await p.hooks['execute.after'](input);
  assert.equal(
    input.result.content.find((c: any) => String(c.text ?? '').startsWith('verify: '))?.text,
    `verify: sh ${r.script} passed after the edit of README.md:\n\nnote from lint\n`,
  );
});

// ---- launcher skip: no installed handler wants the call's kind ---------------------------------

const traceLines = (r: any) =>
  readFileSync(join(r.gitDir, 'agent-harness', 'hook-runtime', 'trace.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l));

const claudeRun = (r: any, input: any, env = {}) =>
  runNode(CLAUDE_MJS, [], { cwd: r.dir, input, env: { CLAUDE_PROJECT_DIR: r.dir, ...slowClockEnv(), ...env } });

test('a Read with only the verify gate loads no handler and traces the skip', async () => {
  const r = await installed();
  const post = fxClaude('PostToolUse-Read', r.dir);
  const cases = [
    [post, 'tool.after'],
    [fxClaude('PreToolUse-Read', r.dir), 'tool.before'],
    [JSON.stringify({ ...JSON.parse(post), hook_event_name: 'PostToolUseFailure' }), 'tool.after'],
  ];
  const traceFile = join(r.gitDir, 'agent-harness', 'hook-runtime', 'trace.jsonl');
  for (const [input, event] of cases) {
    const before = existsSync(traceFile) ? traceLines(r).length : 0;
    const res = await claudeRun(r, input, { AGENT_HARNESS_TRACE: '1' });
    assert.equal(res.code, 0, res.stderr);
    assert.equal(res.stdout, '');
    const lines = traceLines(r);
    assert.equal(lines.length, before + 1, 'one new trace record per invocation');
    const t = lines.at(-1);
    assert.equal(t.event, event);
    assert.equal(t.skipped, 'no-subscriber');
    assert.deepEqual(t.outcomes, {});
    assert.equal('handlersLoadedAt' in t, false);
  }
});

test('an Edit still loads the gate', async () => {
  const r = await installed();
  await r.write('README.md', 'hello world\n');
  const res = await claudeRun(r, fxClaude('PostToolUse-Edit', r.dir), { AGENT_HARNESS_TRACE: '1' });
  assert.equal(res.code, 0, res.stderr);
  const t = traceLines(r).at(-1)!;
  assert.equal(typeof t.handlersLoadedAt, 'number');
  assert.ok(t.outcomes['verify-gate'], JSON.stringify(t.outcomes));
});

test('a handler without tools still loads on Read', async () => {
  const r = await installed();
  const src = join(r.gitDir, 'src-notools');
  mkdirSync(src, { recursive: true });
  writeFileSync(join(src, 'tool.json'), JSON.stringify({ name: 'notools', version: '0.1.0', handler: true }));
  writeFileSync(
    join(src, 'handler.mjs'),
    "export default { name: 'notools', events: ['tool.after'], handle() { return null; } };\n",
  );
  const install = installTool({ sourceDir: src, repoRoot: r.dir });
  assert.equal(install.code, 0, install.messages.join('\n'));
  const res = await claudeRun(r, fxClaude('PostToolUse-Read', r.dir), { AGENT_HARNESS_TRACE: '1' });
  assert.equal(res.code, 0, res.stderr);
  assert.equal(typeof traceLines(r).at(-1).handlersLoadedAt, 'number');
});

test('a Bash call that ticks a task still runs the task trigger', async () => {
  const r = await installed();
  await r.setConfig({ taskFiles: ['tasks.md'] });
  await r.write('tasks.md', '- [ ] 1.1 x\n');
  r.git('add', 'tasks.md');
  r.git('commit', '-q', '-m', 'tasks');
  const id = 'toolu_tick_bash';
  const pre = { ...JSON.parse(fxClaude('PreToolUse-Bash', r.dir)), tool_use_id: id };
  const post = { ...JSON.parse(fxClaude('PostToolUse-Bash', r.dir)), tool_use_id: id };
  let res = await claudeRun(r, JSON.stringify(pre), { AGENT_HARNESS_TRACE: '1' });
  assert.equal(res.code, 0, res.stderr);
  await r.write('tasks.md', '- [x] 1.1 x\n');
  res = await claudeRun(r, JSON.stringify(post), { AGENT_HARNESS_TRACE: '1' });
  assert.equal(res.code, 0, res.stderr);
  const t = traceLines(r).at(-1)!;
  assert.equal(t.outcomes['verify-gate'], 'ran');
  assert.equal(r.log().at(-1)!.trigger, 'task');
});

test('an Edit that ticks a task still runs the task trigger', async () => {
  const r = await installed();
  const post = JSON.parse(fxClaude('PostToolUse-Edit-tick', r.dir));
  const tasks = 'openspec/changes/x/tasks.md';
  await r.write(tasks, post.tool_response.originalFile);
  r.git('add', tasks);
  r.git('commit', '-q', '-m', 'tasks');
  const pre = { ...post, hook_event_name: 'PreToolUse' };
  delete pre.tool_response;
  let res = await claudeRun(r, JSON.stringify(pre), { AGENT_HARNESS_TRACE: '1' });
  assert.equal(res.code, 0, res.stderr);
  const { originalFile, oldString, newString } = post.tool_response;
  await r.write(tasks, originalFile.replace(oldString, newString));
  res = await claudeRun(r, JSON.stringify(post), { AGENT_HARNESS_TRACE: '1' });
  assert.equal(res.code, 0, res.stderr);
  const t = traceLines(r).at(-1)!;
  assert.equal(t.outcomes['verify-gate'], 'ran');
  assert.equal(r.log().at(-1)!.trigger, 'task');
});

test('a PreToolUse-Bash writes a before-image and a fingerprint', async () => {
  const r = await installed();
  const pre = JSON.parse(fxClaude('PreToolUse-Bash', r.dir));
  const res = await claudeRun(r, JSON.stringify(pre));
  assert.equal(res.code, 0, res.stderr);
  const calls = join(toolStateDir(r.dir, 'verify-gate'), 'sessions', `claude-code-${pre.session_id}`, 'main', 'calls');
  assert.deepEqual(readdirSync(calls).sort(), [`${pre.tool_use_id}.fp`, `${pre.tool_use_id}.json`]);
});

test('an unreadable tool.json falls back to the full load', async () => {
  const r = await installed();
  writeFileSync(join(r.dir, '.agents', 'harness', 'verify-gate', 'tool.json'), '{');
  const res = await claudeRun(r, fxClaude('PostToolUse-Read', r.dir));
  assert.equal(res.code, 0, res.stderr);
  const text = JSON.parse(res.stdout).hookSpecificOutput.additionalContext;
  assert.match(text, /hook verify-gate was not loaded/);
});

// ---- skill fields: a rules-style declaration and skill-file reads (design D1) -----------------

async function rulesStyleStub(r: any) {
  const src = join(r.gitDir, 'src-skill-stub');
  mkdirSync(src, { recursive: true });
  writeFileSync(
    join(src, 'tool.json'),
    JSON.stringify({ name: 'skill-stub', version: '0.1.0', handler: true, tools: ['shell', 'skill'] }),
  );
  writeFileSync(
    join(src, 'handler.mjs'),
    "export default { name: 'skill-stub', events: ['tool.after'],\n" +
      // biome-ignore lint/suspicious/noTemplateCurlyInString: the string is source text that holds ${...} on purpose
      '  handle: (e) => ({ context: `stub ${e.skill}|${e.skillVia}|${e.tool.kind}|${e.ok}` }) };\n',
  );
  const install = installTool({ sourceDir: src, repoRoot: r.dir });
  assert.equal(install.code, 0, install.messages.join('\n'));
}

const readPayload = (r: any, path: any) => ({
  ...JSON.parse(fxClaude('PostToolUse-Read', r.dir)),
  tool_input: { file_path: join(r.dir, path) },
});

test('a plain Read and a missing SKILL.md with a rules-style handler installed are traced as skipped', async () => {
  const r = await installed();
  await rulesStyleStub(r);
  await r.write('src/a.mts', 'a\n');
  for (const path of ['src/a.mts', 'skills/x/SKILL.md']) {
    const res = await claudeRun(r, JSON.stringify(readPayload(r, path)), { AGENT_HARNESS_TRACE: '1' });
    assert.equal(res.code, 0, res.stderr);
    assert.equal(res.stdout, '', path);
    const t = traceLines(r).at(-1)!;
    assert.equal(t.event, 'tool.after');
    assert.equal(t.skipped, 'no-subscriber', path);
    assert.deepEqual(t.outcomes, {});
  }
});

// The hooked-rules declaration since the writable-child guard: an Agent call reaches the handler.
async function agentStub(r: any) {
  const src = join(r.gitDir, 'src-agent-stub');
  mkdirSync(src, { recursive: true });
  writeFileSync(
    join(src, 'tool.json'),
    JSON.stringify({ name: 'agent-stub', version: '0.1.0', handler: true, tools: ['shell', 'edit', 'skill', 'other'] }),
  );
  writeFileSync(
    join(src, 'handler.mjs'),
    "export default { name: 'agent-stub', events: ['tool.before'],\n" +
      // biome-ignore lint/suspicious/noTemplateCurlyInString: the string is source text that holds ${...} on purpose
      '  handle: (e) => ({ deny: `stub ${e.tool.name}|${e.tool.kind}` }) };\n',
  );
  const install = installTool({ sourceDir: src, repoRoot: r.dir });
  assert.equal(install.code, 0, install.messages.join('\n'));
}

test('an Agent call with the rules handler declaration loads the handlers and reaches it as kind other', async () => {
  const r = await installed();
  await agentStub(r);
  const res = await claudeRun(r, fxClaude('PreToolUse-Agent', r.dir), { AGENT_HARNESS_TRACE: '1' });
  assert.equal(res.code, 0, res.stderr);
  assert.match(res.stdout, /stub Agent\|other/);
  const t = traceLines(r).at(-1)!;
  assert.equal(typeof t.handlersLoadedAt, 'number');
  assert.equal(t.outcomes['agent-stub'], 'result');
});

test('a Read of a skill file loads the handlers and the rules-style stub sees the skill', async () => {
  const r = await installed();
  await rulesStyleStub(r);
  await r.write('skills/agent-harness-verify-gate/SKILL.md', '# gate\n');
  const res = await claudeRun(r, JSON.stringify(readPayload(r, 'skills/agent-harness-verify-gate/SKILL.md')), {
    AGENT_HARNESS_TRACE: '1',
  });
  assert.equal(res.code, 0, res.stderr);
  assert.equal(
    JSON.parse(res.stdout).hookSpecificOutput.additionalContext,
    'stub agent-harness-verify-gate|read|read|true',
  );
  const t = traceLines(r).at(-1)!;
  assert.equal(typeof t.handlersLoadedAt, 'number');
  assert.equal(t.outcomes['skill-stub'], 'result');
});

// ---- the tiered form on both hosts --------------------------------------------------------------

async function installedTiers() {
  const r = await tieredRepo();
  cleanups.push(r.cleanup);
  await installBoth(r);
  await r.setSection(r.section);
  r.git('add', '-A');
  r.git('commit', '-q', '-m', 'harness');
  return r;
}

test('tiered, Claude Code: a failing Stop blocks once for the group, and the fixed one passes', async () => {
  const r = await installedTiers();
  markAgentEdited(r, { sessionId: SID });
  r.on('lint', 'exit 1');
  r.on('unit', 'exit 2');
  const blocked = await stop(r);
  assert.equal(out(blocked).decision, 'block', blocked.stdout + blocked.stderr);
  assert.match(out(blocked).reason, /^verify: lint failed \(attempt 1 of 3\)/);
  assert.match(out(blocked).reason, /unit: exit code 2\./);
  const { charges } = r.blocks('claude-code', SID);
  assert.equal(charges.length, 1);
  assert.equal(charges[0].confirmed, true);
  r.ran();
  r.on('lint', '');
  r.on('unit', '');
  const fixed = await stop(r);
  assert.equal(out(fixed), null, fixed.stdout);
  assert.deepEqual(r.ids(), ['lint', 'unit']);
});

test('tiered, OpenCode: a failing turn end resumes the agent with the block', async () => {
  const r = await installedTiers();
  markAgentEdited(r, { host: 'opencode', sessionId: ROOT });
  r.on('unit', 'exit 2');
  const f = await opencode(r);
  turn(f.emit, ROOT);
  await until(() => f.calls.synthetic.some((s: any) => s.sessionID === ROOT && s.resume), HANG_GUARD_MS, 'the block');
  const { text } = f.calls.synthetic.find((s: any) => s.sessionID === ROOT);
  assert.match(text, /verify: unit failed \(attempt 1 of 3\)/);
  assert.deepEqual(r.ids(), ['lint', 'unit']);
  await f.close();
});
