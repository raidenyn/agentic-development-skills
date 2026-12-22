// `harness.verify_run` end to end (design D3, D4): the built hook entries run the gate against a local
// OTLP receiver, and the records they post carry the documented fields. The host-path cases also use a
// stalled receiver that accepts and never answers. Integration only: it runs the built tools.
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { after, test } from 'node:test';
import { ASSETS } from '../../../../tests/support/assets.mts';
import { fakeOpencodeServer } from '../../../../tests/support/opencode.mts';
import { HANG_GUARD_MS, runNode, until } from '../../../../tests/support/process.mts';
import { tempDir } from '../../../../tests/support/temp.mts';
import { lockSeenEnv } from '../support/lock-seen.mts';
import { tieredRepo } from '../../../../tests/support/tiered.mts';
import { installBoth, markAgentEdited, verifyRepo } from '../../../../tests/support/verify.mts';
import type { TempDir } from '../../../../tests/support/temp.mts';
import {
  advance,
  heldClockEnv,
  release,
  slowClockEnv,
  withStretchedTimers,
  stretchChildTimeouts,
  childLimitsEnv,
} from '../../../../tests/support/test-clock.mts';

// This file runs shipped code itself: load must not cut off the gate's 2 s git calls.
stretchChildTimeouts();

const FIXTURES = join(import.meta.dirname, '..', '..', '..', '..', 'tests', 'support', 'fixtures');
const SETTINGS = ['.config', 'agent-harness', 'telemetry.json'];
const SID = JSON.parse(readFileSync(join(FIXTURES, 'claude', 'Stop.json'), 'utf8')).session_id;
const ROOT = 'ses_verifyroot00000000000001';
const CLAUDE_MJS = join(ASSETS.hookRuntime, 'claude.mjs');
const VG_CLI = join(ASSETS.verifyGate, 'cli.mjs');
const { createOpencodePlugin } = await import(
  pathToFileURL(join(ASSETS.hookRuntime, 'lib', 'opencode-adapter.mjs')).href
);
const { localLock } = await import(pathToFileURL(join(ASSETS.verifyGate, 'lib', 'gate.mjs')).href);

const cleanups: (() => unknown)[] = [];
after(async () => {
  for (const cleanup of cleanups.reverse()) await cleanup();
});

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function fixture(host: string, name: string, root: string): any {
  return JSON.parse(readFileSync(join(FIXTURES, host, `${name}.json`), 'utf8').replaceAll('/REPO', root));
}

async function homeDir(): Promise<TempDir> {
  const home = await tempDir();
  cleanups.push(home.cleanup);
  return home;
}

function withAddress(home: TempDir, endpoint: string) {
  return home.write(join(...SETTINGS), JSON.stringify({ endpoint }));
}

function withoutAddress(home: TempDir): void {
  rmSync(join(home.dir, ...SETTINGS), { force: true });
}

async function installed(): Promise<any> {
  const r = await verifyRepo({ files: { 'src/a.js': 'a\n' } });
  cleanups.push(r.cleanup);
  await installBoth(r);
  return r;
}

function stopPayload(r: any, background: unknown[] = []): any {
  return { ...fixture('claude', 'Stop', r.dir), background_tasks: background };
}

// `clock` is the hook's test clock: slow by default, `childLimitsEnv()` for a run that
// must wait out a real budget.
function claude(
  r: any,
  home: TempDir,
  payload: unknown,
  clock: Record<string, string> = slowClockEnv(),
  signal?: AbortSignal,
) {
  return runNode(CLAUDE_MJS, [], {
    signal,
    cwd: r.dir,
    input: JSON.stringify(payload),
    env: { CLAUDE_PROJECT_DIR: r.dir, HOME: home.dir, ...clock },
  });
}

const out = (res: { stdout: string }) => (res.stdout ? JSON.parse(res.stdout) : null);

// ---- receivers ----------------------------------------------------------------------------------

interface Received {
  path: string;
  body: any;
  at: number;
}

function listen(server: Server): Promise<string> {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (typeof address === 'object' && address) resolve(`http://127.0.0.1:${address.port}`);
      else reject(new Error('the receiver has no port'));
    });
  });
}

function closeServer(server: Server): Promise<void> {
  server.closeAllConnections();
  return new Promise((resolve) => server.close(() => resolve()));
}

function readBody(req: any, done: (text: string) => void): void {
  let text = '';
  req.setEncoding('utf8');
  req.on('data', (chunk: string) => (text += chunk));
  req.on('end', () => done(text));
}

/** Answers every request with `status` and records its raw body. */
async function recordingReceiver(status = 200) {
  const requests: Received[] = [];
  const server = createServer((req, res) => {
    readBody(req, (text) => {
      requests.push({ path: req.url ?? '', body: JSON.parse(text), at: Date.now() });
      res.statusCode = status;
      res.end();
    });
  });
  const url = await listen(server);
  return { url, requests, close: () => closeServer(server) };
}

/** Accepts each connection, records its body and never answers; `closed` is when the client hung up. */
async function stalledReceiver() {
  let closedAt: number | undefined;
  const requests: Received[] = [];
  const server = createServer((req) => {
    readBody(req, (text) => requests.push({ path: req.url ?? '', body: JSON.parse(text), at: Date.now() }));
    req.socket.on('close', () => {
      closedAt ??= Date.now();
    });
  });
  const url = await listen(server);
  return {
    url,
    requests,
    closed: () => closedAt,
    close: () => closeServer(server),
  };
}

// ---- record helpers -----------------------------------------------------------------------------

const recordsOf = (body: any): any[] =>
  body.resourceLogs.flatMap((resourceLog: any) =>
    resourceLog.scopeLogs.flatMap((scopeLog: any) => scopeLog.logRecords),
  );

const valuesOf = (record: any): Record<string, any> =>
  Object.fromEntries(record.attributes.map((attribute: any) => [attribute.key, attribute.value]));

const valueText = (record: any, key: string): any => {
  const value = valuesOf(record)[key];
  return value?.stringValue ?? value?.intValue;
};

const named = (receiver: { requests: Received[] }, name: string): any[] =>
  receiver.requests.flatMap((request) =>
    recordsOf(request.body).filter((record: any) => valueText(record, 'event.name') === name),
  );

const verifyRecords = (receiver: { requests: Received[] }) => named(receiver, 'harness.verify_run');

async function waitForRecords(receiver: { requests: Received[] }, count: number, ms = HANG_GUARD_MS): Promise<void> {
  await until(() => verifyRecords(receiver).length >= count, ms, `${count} verify_run records`);
}

const resource = (body: any) =>
  Object.fromEntries(body.resourceLogs[0].resource.attributes.map((a: any) => [a.key, a.value]));

// ---- triggers -----------------------------------------------------------------------------------

async function taskTrigger(r: any, home: TempDir): Promise<void> {
  await r.setConfig({ taskFiles: ['tasks.md'] });
  await r.write('tasks.md', '- [ ] 1.1 x\n');
  const pre = { ...fixture('claude', 'PreToolUse-Bash', r.dir), tool_use_id: 'toolu_task' };
  await claude(r, home, pre);
  await r.write('tasks.md', '- [x] 1.1 x\n');
  const post = { ...fixture('claude', 'PostToolUse-Bash', r.dir), tool_use_id: 'toolu_task' };
  const res = await claude(r, home, post);
  assert.equal(res.code, 0, res.stderr);
}

async function editTrigger(r: any, home: TempDir): Promise<void> {
  await claude(r, home, fixture('claude', 'PreToolUse-Edit', r.dir));
  await r.write('README.md', '# test\n\nchanged\n');
  const res = await claude(r, home, fixture('claude', 'PostToolUse-Edit', r.dir));
  assert.equal(res.code, 0, res.stderr);
}

test('task, edit and turn end each send one record', async () => {
  const r = await installed();
  await r.setSleep('0.3');
  const home = await homeDir();
  const receiver = await recordingReceiver();
  cleanups.push(receiver.close);
  await withAddress(home, receiver.url);

  await taskTrigger(r, home);
  await editTrigger(r, home);
  const stop = await claude(r, home, stopPayload(r));
  assert.equal(stop.code, 0, stop.stderr);
  await waitForRecords(receiver, 3);

  const records = verifyRecords(receiver);
  assert.deepEqual(records.map((record) => valueText(record, 'trigger')).sort(), ['edit', 'task', 'turn-end']);
  for (const record of records) {
    assert.equal(valueText(record, 'status'), 'passed');
    assert.equal(valueText(record, 'exit_kind'), 'exit');
    const duration = Number(valueText(record, 'duration_ms'));
    assert.ok(Number.isInteger(duration) && duration >= 0, `duration ${duration} ms`);
  }
});

// The record carries the event's receipt time, not the run's start, and the gate runs in a
// supervisor worker the fake clock cannot reach: only the shape of the duration is checked here.
// run.test.mts proves in process that the gate lock wait is not part of it.
test('a run that waited for the gate lock reports a non-negative integer duration', async (t) => {
  const r = await installed();
  const home = await homeDir();
  const receiver = await recordingReceiver();
  cleanups.push(receiver.close);
  await withAddress(home, receiver.url);

  const held = await localLock.acquire(r.toolDir);
  assert.ok(held, 'the gate lock was taken');
  const seen = join(r.gitDir, 'lock.seen');
  const env = lockSeenEnv(slowClockEnv(), join(r.toolDir, 'gate.lock.1'), seen);
  const running = claude(r, home, stopPayload(r), env, t.signal);
  try {
    await until(() => existsSync(seen), HANG_GUARD_MS, 'the hook to find the gate lock held');
  } finally {
    await held.release();
  }
  const res = await running;
  assert.equal(res.code, 0, res.stderr);
  await waitForRecords(receiver, 1);
  const duration = Number(valueText(verifyRecords(receiver)[0], 'duration_ms'));
  assert.ok(Number.isInteger(duration) && duration >= 0, `duration ${duration} ms`);
});

// ---- runs that send nothing ---------------------------------------------------------------------

test('a no-change run sends nothing', async () => {
  const r = await installed();
  const home = await homeDir();
  const receiver = await recordingReceiver();
  cleanups.push(receiver.close);
  await withAddress(home, receiver.url);

  await claude(r, home, stopPayload(r));
  await waitForRecords(receiver, 1);
  const second = await claude(r, home, stopPayload(r));
  assert.equal(second.code, 0, second.stderr);
  await sleep(1500);
  assert.equal(verifyRecords(receiver).length, 1, 'the skipped run sends no record');
});

test('a contended run sends nothing', async () => {
  const r = await installed();
  const home = await homeDir();
  const receiver = await recordingReceiver();
  cleanups.push(receiver.close);
  await withAddress(home, receiver.url);
  await r.write(
    '.claude/settings.json',
    JSON.stringify({
      hooks: {
        Stop: [{ hooks: [{ type: 'command', command: 'node .agents/harness/hook-runtime/claude.mjs', timeout: 10 }] }],
      },
    }),
  );

  const held = await localLock.acquire(r.toolDir);
  assert.ok(held, 'the gate lock was taken');
  let released = false;
  const release = async () => {
    if (released) return;
    released = true;
    await held.release();
  };
  try {
    // The real clock: the run gives up when its work budget ends, and nothing shows from outside that
    // it is waiting, so there is no checkpoint to move a held clock at.
    const res = await claude(r, home, stopPayload(r), childLimitsEnv());
    assert.equal(res.code, 0, res.stderr);
  } finally {
    await release();
  }
  await sleep(1500);
  assert.equal(verifyRecords(receiver).length, 0, 'the contended run sends no record');
});

test('cli.mjs run sends nothing even with an endpoint', async () => {
  const r = await installed();
  const home = await homeDir();
  const receiver = await recordingReceiver();
  cleanups.push(receiver.close);
  await withAddress(home, receiver.url);

  const res = await runNode(VG_CLI, ['run', '--repo', r.dir], { cwd: r.dir, env: { HOME: home.dir } });
  assert.equal(res.code, 0, res.stderr);
  await sleep(1500);
  assert.equal(receiver.requests.length, 0);
});

test('a machine without an endpoint sends nothing', async () => {
  const r = await installed();
  r.fail();
  const home = await homeDir();
  const receiver = await recordingReceiver();
  cleanups.push(receiver.close);

  const res = await claude(r, home, stopPayload(r));
  assert.equal(res.code, 0, res.stderr);
  await sleep(1500);
  assert.equal(receiver.requests.length, 0);
});

// ---- block fields ------------------------------------------------------------------------------

test('block fields: a charged block, then the per-failure limit', async () => {
  const r = await installed();
  markAgentEdited(r, { sessionId: SID });
  r.fail();
  const home = await homeDir();
  const receiver = await recordingReceiver();
  cleanups.push(receiver.close);
  await withAddress(home, receiver.url);

  for (let i = 0; i < 4; i++) {
    const res = await claude(r, home, stopPayload(r));
    assert.equal(res.code, 0, res.stderr);
  }
  await waitForRecords(receiver, 4);
  const records = verifyRecords(receiver);
  const charged = records.slice(0, 3).map((record) => valuesOf(record).block_n?.intValue);
  assert.deepEqual(charged, ['1', '2', '3']);
  const last = valuesOf(records[3] as any);
  assert.deepEqual(last.block_limit, { intValue: '3' });
  assert.equal('block_n' in last, false);
  for (const record of records.slice(0, 3)) assert.equal('block_limit' in valuesOf(record), false);
});

test('block fields: the session cap gives block_limit 10', async () => {
  const r = await installed();
  markAgentEdited(r, { sessionId: SID });
  r.fail();
  const home = await homeDir();
  const receiver = await recordingReceiver();
  cleanups.push(receiver.close);
  await withAddress(home, receiver.url);
  const ledger = join(r.toolDir, 'sessions', `claude-code-${SID}`);
  mkdirSync(ledger, { recursive: true });
  const charges = Array.from({ length: 10 }, (_, i) => ({ id: `id-${i}`, key: `key-${i}`, confirmed: false }));
  writeFileSync(join(ledger, 'blocks.json'), JSON.stringify({ version: 1, charges }));

  const res = await claude(r, home, stopPayload(r));
  assert.equal(res.code, 0, res.stderr);
  await waitForRecords(receiver, 1);
  const values = valuesOf(verifyRecords(receiver)[0]);
  assert.deepEqual(values.block_limit, { intValue: '10' });
  assert.equal('block_n' in values, false);
});

test('block fields: a busy counter gives neither', async () => {
  const r = await installed();
  r.fail();
  const home = await homeDir();
  const receiver = await recordingReceiver();
  cleanups.push(receiver.close);
  await withAddress(home, receiver.url);
  const ledger = join(r.toolDir, 'sessions', `claude-code-${SID}`);
  const held = await localLock.acquire(join(ledger, 'ledger'));
  assert.ok(held, 'the ledger lock was taken');
  try {
    const res = await claude(r, home, stopPayload(r));
    assert.equal(res.code, 0, res.stderr);
  } finally {
    await held.release();
  }
  await waitForRecords(receiver, 1);
  const values = valuesOf(verifyRecords(receiver)[0]);
  assert.equal('block_n' in values, false);
  assert.equal('block_limit' in values, false);
});

test('block fields: a root turn end with running subagents gives neither', async () => {
  const r = await installed();
  r.fail();
  const home = await homeDir();
  const receiver = await recordingReceiver();
  cleanups.push(receiver.close);
  await withAddress(home, receiver.url);

  const res = await claude(r, home, fixture('claude', 'Stop', r.dir));
  assert.equal(res.code, 0, res.stderr);
  assert.match(out(res).systemMessage, /subagent\(s\) still run/);
  await waitForRecords(receiver, 1);
  const values = valuesOf(verifyRecords(receiver)[0]);
  assert.equal('block_n' in values, false);
  assert.equal('block_limit' in values, false);
});

// ---- raw body and phases -----------------------------------------------------------------------

test('raw request body: the OTLP envelope and typed attributes', async () => {
  const r = await installed();
  markAgentEdited(r, { sessionId: SID });
  r.fail();
  const home = await homeDir();
  const receiver = await recordingReceiver();
  cleanups.push(receiver.close);
  await withAddress(home, receiver.url);

  await claude(r, home, stopPayload(r));
  await claude(r, home, fixture('claude', 'SessionStart-startup', r.dir));
  await until(
    () => verifyRecords(receiver).length === 1 && named(receiver, 'harness.versions').length === 1,
    8000,
    'the verify and versions records',
  );

  const request = receiver.requests.find((entry) => named({ requests: [entry] }, 'harness.verify_run').length);
  assert.ok(request);
  assert.equal(request.path, '/v1/logs');
  assert.deepEqual(resource(request.body), { 'service.name': { stringValue: 'agent-harness' } });
  const verify = valuesOf(verifyRecords(receiver)[0]);
  assert.deepEqual(verify['event.version'], { intValue: '1' });
  assert.deepEqual(verify.trigger, { stringValue: 'turn-end' });
  assert.deepEqual(verify.status, { stringValue: 'failed' });
  assert.deepEqual(verify.exit_kind, { stringValue: 'exit' });
  assert.equal(typeof verify.duration_ms.intValue, 'string');
  assert.equal(typeof verify.block_n.intValue, 'string');
  assert.equal('block_limit' in verify, false);
  for (const key of ['event.name', 'session.id', 'agent.id', 'agent.host', 'time_source'])
    assert.equal(typeof verify[key].stringValue, 'string', key);

  const versions = valuesOf(named(receiver, 'harness.versions')[0]);
  assert.deepEqual(versions['event.version'], { intValue: '1' });
  for (const [key, value] of Object.entries(versions)) {
    if (key === 'event.version') continue;
    assert.ok('stringValue' in value, `${key} is a string field`);
  }
});

test('phases end to end: mixed lines become the phases field, none when nothing is written', async () => {
  const r = await installed();
  const flag = join(r.gitDir, 'write-phases');
  const script = join(r.gitDir, 'phases.sh');
  writeFileSync(
    script,
    `#!/bin/sh
if [ -f "${flag}" ]; then
  printf '%s\\n' '{"phase":"lint","ms":12.6,"ok":true}' 'not json' '{"phase":"deploy","ms":3,"ok":false}' '{"phase":"test","ms":0,"ok":true,"cached":true}' >> "$VERIFY_PHASES_FILE"
fi
exit 0
`,
  );
  chmodSync(script, 0o755);
  writeFileSync(flag, '');
  await r.setConfig({ command: ['sh', script] });
  const home = await homeDir();
  const receiver = await recordingReceiver();
  cleanups.push(receiver.close);
  await withAddress(home, receiver.url);

  await claude(r, home, stopPayload(r));
  await waitForRecords(receiver, 1);
  assert.equal(valueText(verifyRecords(receiver)[0], 'phases'), 'lint:13:1,other:3:0,test:0:1:1');

  rmSync(flag);
  await r.write('src/a.js', 'b\n');
  await claude(r, home, stopPayload(r));
  await waitForRecords(receiver, 2);
  assert.equal('phases' in valuesOf(verifyRecords(receiver)[1]), false);
});

// ---- host paths with a stalled receiver ---------------------------------------------------------

test('claude, stalled receiver: the same output, and the sender ends within the budget', async () => {
  const r = await installed();
  r.fail();
  const bare = await homeDir();
  const home = await homeDir();
  const stalled = await stalledReceiver();
  cleanups.push(stalled.close);
  await withAddress(home, stalled.url);
  const payload = stopPayload(r);

  const baseline = await claude(r, bare, payload);
  // The baseline's block is charged; start the receiver run on a clean ledger so both say attempt 1.
  rmSync(join(r.toolDir, 'sessions', `claude-code-${SID}`), { recursive: true, force: true });
  // Held: the sender waits at its deadline until the clock passes it, so the test never sits out the
  // 15 s budget that a loaded machine has to deliver the request (design D3).
  const clockFile = join(r.gitDir, 'clock');
  const env = { ...heldClockEnv(clockFile), AGENT_HARNESS_SEND_BUDGET_MS: '15000' };
  const result = await claude(r, home, payload, env);
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.stdout, baseline.stdout);
  assert.equal(stalled.closed(), undefined, 'the hook exited while the request was still open');
  await until(() => stalled.requests.length === 1, HANG_GUARD_MS, 'the send');
  assert.equal(stalled.closed(), undefined, 'the sender waits for its budget');
  advance(clockFile, 15_000);
  await until(() => stalled.closed() !== undefined, HANG_GUARD_MS, 'the sender to end');
  const closed = stalled.closed() as number;
  const bodyAt = (stalled.requests[0] as Received).at;
  assert.ok(closed >= bodyAt, `the sender closed ${closed - bodyAt} ms after the body`);
});

// OpenCode helpers: a plugin on a fake server, with HOME switched for the whole send.
async function opencodeSession(r: any) {
  const server = fakeOpencodeServer({ sessions: { [ROOT]: { id: ROOT } } });
  const f = server.ctx(r.dir);
  const dispose = await withStretchedTimers(() => createOpencodePlugin().setup(f.ctx));
  await f.hooks['session.prompt']({ sessionID: ROOT, prompt: { text: 'x' } });
  await sleep(200); // a session-start report that has no endpoint yet must settle first
  return { server, f, dispose };
}

async function withOpencodeHome<T>(home: string, fn: () => Promise<T>): Promise<T> {
  const saved = { HOME: process.env.HOME, XDG_CACHE_HOME: process.env.XDG_CACHE_HOME };
  process.env.HOME = home;
  process.env.XDG_CACHE_HOME = join(home, '.cache');
  try {
    return await fn();
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

// A stalled in-process receiver keeps the send open until the test send budget (design D3): 15 s is
// below the hang guard, and long enough that a loaded machine still starts and reports the send.
async function withSendBudget<T>(ms: string, fn: () => Promise<T>): Promise<T> {
  const saved = process.env.AGENT_HARNESS_SEND_BUDGET_MS;
  process.env.AGENT_HARNESS_SEND_BUDGET_MS = ms;
  try {
    return await fn();
  } finally {
    if (saved === undefined) delete process.env.AGENT_HARNESS_SEND_BUDGET_MS;
    else process.env.AGENT_HARNESS_SEND_BUDGET_MS = saved;
  }
}

test('opencode, stalled receiver: the turn-end result arrives while the request is open', async () => {
  const r = await installed();
  r.fail();
  const home = await homeDir();
  const stalled = await stalledReceiver();
  cleanups.push(stalled.close);

  await withSendBudget('15000', () =>
    withOpencodeHome(home.dir, async () => {
      const { server, f, dispose } = await opencodeSession(r);
      try {
        await withAddress(home, stalled.url);
        server.emit('session.execution.started', ROOT);
        server.emit('session.execution.succeeded', ROOT, {}, null);
        await until(() => f.calls.synthetic.length === 1, 15000, 'the block');
        assert.equal(stalled.closed(), undefined, 'the result arrived while the request was open');
        await until(() => stalled.requests.length === 1, 4000, 'the send');
      } finally {
        await dispose();
      }
    }),
  );
});

test('opencode: a queued turn end keeps its completion time', async () => {
  const r = await installed();
  r.fail();
  await r.setSleep('0.6');
  const home = await homeDir();
  const receiver = await recordingReceiver();
  cleanups.push(receiver.close);
  await withAddress(home, receiver.url);

  await withOpencodeHome(home.dir, async () => {
    const { server, dispose } = await opencodeSession(r);
    try {
      const first = Date.now() - 5000;
      const second = Date.now() - 4000;
      server.emit('session.execution.started', ROOT);
      server.emit('session.execution.succeeded', ROOT, {}, first);
      server.emit('session.execution.succeeded', ROOT, {}, second);
      await waitForRecords(receiver, 2);
      assert.deepEqual(
        verifyRecords(receiver).map((record) => record.timeUnixNano),
        [first, second].map((created) => `${created}000000`),
      );
      for (const record of verifyRecords(receiver)) assert.equal(valueText(record, 'time_source'), 'host');

      const before = Date.now();
      server.emit('session.execution.succeeded', ROOT, {}, null);
      await waitForRecords(receiver, 3);
      const after = Date.now();
      const late = verifyRecords(receiver)[2];
      assert.equal(valueText(late, 'time_source'), 'receipt-late');
      // BigInt keeps the millisecond exact: the nanosecond value exceeds 2^53.
      const at = Number(BigInt(late.timeUnixNano) / 1_000_000n);
      assert.ok(at >= before && at <= after, `receipt time ${at}, before ${before}, after ${after}`);
    } finally {
      await dispose();
    }
  });
});

// ---- several files, a timeout and a retired worker ----------------------------------------------

function patchInput(r: any): any {
  const input = fixture('opencode', 'execute.after-patch-completed', r.dir);
  input.sessionID = ROOT;
  input.result.metadata.files = [{ file: 'a.txt' }, { file: 'b.txt' }, { file: 'c.txt' }];
  return input;
}

const contextText = (input: any): string =>
  input.result.content
    .map((part: any) => String(part.text ?? ''))
    .filter((text: string) => text.startsWith('verify: '))
    .join('\n\n');

test('opencode: a three-file patch runs all three with a stalled receiver', async () => {
  const r = await installed();
  const runs = join(r.gitDir, 'runs.txt');
  const script = join(r.gitDir, 'record.sh');
  writeFileSync(script, `#!/bin/sh\necho "$VERIFY_FILE" >> "${runs}"\necho "checked $VERIFY_FILE"\n`);
  chmodSync(script, 0o755);
  // Far above what the runs need: the three share one hook deadline, and a loaded machine must not reach it.
  await r.setConfig({ command: ['sh', script], timeoutSeconds: 60 });
  const filesRun = () => (existsSync(runs) ? readFileSync(runs, 'utf8').trim().split('\n') : []);
  const home = await homeDir();
  const stalled = await stalledReceiver();
  cleanups.push(stalled.close);
  await withAddress(home, stalled.url);

  await withSendBudget('15000', () =>
    withOpencodeHome(home.dir, async () => {
      const { f, dispose } = await opencodeSession(r);
      try {
        const first = patchInput(r);
        await f.hooks['execute.after'](first);
        // The session start reports too, so count only verify records. A hook that waited for its send
        // would return after the receiver had them.
        assert.equal(verifyRecords(stalled).length, 0, 'the result came before the report');
        assert.deepEqual(filesRun(), ['a.txt', 'b.txt', 'c.txt'], 'all three files were run');
        // Positive control: the first patch really reported before the address is removed; the test
        // send budget keeps that report live on a loaded machine.
        await until(() => verifyRecords(stalled).length === 3, HANG_GUARD_MS, 'the first patch to report');

        withoutAddress(home);
        rmSync(runs, { force: true });
        const second = patchInput(r);
        await f.hooks['execute.after'](second);
        assert.deepEqual(filesRun(), ['a.txt', 'b.txt', 'c.txt'], 'all three files were run again');
        assert.match(contextText(first), /passed after the edit of c\.txt/);
        assert.equal(contextText(first), contextText(second), 'the context text is unchanged');
      } finally {
        await dispose();
      }
    }),
  );
});

test('a command that outlives its timeout reports exit_kind timeout', { timeout: HANG_GUARD_MS }, async (t) => {
  const r = await installed();
  const script = join(r.gitDir, 'slow.sh');
  const started = join(r.gitDir, 'slow.started');
  writeFileSync(script, `#!/bin/sh\n: > "${started}"\nsleep 30\nexit 0\n`);
  chmodSync(script, 0o755);
  await r.setConfig({ command: ['sh', script], timeoutSeconds: 1 });
  const home = await homeDir();
  const receiver = await recordingReceiver();
  cleanups.push(receiver.close);
  await withAddress(home, receiver.url);

  const clockFile = join(r.gitDir, 'clock');
  const running = claude(r, home, stopPayload(r), heldClockEnv(clockFile), t.signal);
  await until(() => existsSync(started), HANG_GUARD_MS, 'the verify command to start');
  advance(clockFile, 1000); // the run limit, timeoutSeconds: 1; nothing later can expire
  const res = await running;
  assert.equal(res.code, 0, res.stderr);
  await waitForRecords(receiver, 1);
  const record = verifyRecords(receiver)[0];
  assert.equal(valueText(record, 'status'), 'failed');
  assert.equal(valueText(record, 'exit_kind'), 'timeout');
});

function pidsOf(file: string): number[] {
  try {
    return readFileSync(file, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map(Number)
      .filter((pid) => pid > 0);
  } catch {
    return [];
  }
}

test('worker retired at the hook deadline: no record, and the same result as without a receiver', {
  timeout: 2 * HANG_GUARD_MS,
}, async (t) => {
  const r = await installed();
  const pidFile = join(r.gitDir, 'slow.pids');
  const script = join(r.gitDir, 'retire.sh');
  writeFileSync(script, `#!/bin/sh\necho $$ >> "${pidFile}"\ntrap '' TERM\nsleep 30\n`);
  chmodSync(script, 0o755);
  await r.setConfig({ command: ['sh', script] });
  await r.write(
    '.claude/settings.json',
    JSON.stringify({
      hooks: {
        Stop: [{ hooks: [{ type: 'command', command: 'node .agents/harness/hook-runtime/claude.mjs', timeout: 12 }] }],
      },
    }),
  );
  cleanups.push(() => {
    for (const pid of pidsOf(pidFile)) {
      try {
        process.kill(-pid, 'SIGKILL');
      } catch {}
      try {
        process.kill(pid, 'SIGKILL');
      } catch {}
    }
  });
  const bare = await homeDir();
  const home = await homeDir();
  const receiver = await recordingReceiver();
  cleanups.push(receiver.close);
  await withAddress(home, receiver.url);
  const payload = stopPayload(r);

  // Held until this run's command has started, then time jumps 9 s, past the 5 s work budget of a 12 s
  // hook timeout, and runs so the cleanup can escalate. The jump goes that far to leave the script,
  // which ignores SIGTERM, 1 s of grace before SIGKILL instead of 5. The budget is not checked here.
  const retired = async (run: number, homeOf: TempDir) => {
    const clockFile = join(r.gitDir, `clock-${run}`);
    const hook = claude(r, homeOf, payload, heldClockEnv(clockFile), t.signal);
    await until(() => pidsOf(pidFile).length === run, HANG_GUARD_MS, 'the verify command to start');
    release(clockFile, 9000);
    return hook;
  };
  const baseline = await retired(1, bare);
  const result = await retired(2, home);
  assert.equal(result.code, 0, result.stderr);
  const normalize = (text: string) => text.replace(/after \d+ ms/g, 'after N ms');
  assert.equal(normalize(result.stdout), normalize(baseline.stdout));
  await sleep(1500);
  assert.equal(verifyRecords(receiver).length, 0, 'the retired worker sent no record');
});

test('tiered: a turn end sends one record without command ids, and a manual run none', async () => {
  const r = await tieredRepo();
  cleanups.push(r.cleanup);
  await installBoth(r);
  await r.setSection(r.section);
  const home = await homeDir();
  const receiver = await recordingReceiver();
  cleanups.push(receiver.close);
  await withAddress(home, receiver.url);
  const manual = await runNode(VG_CLI, ['run', 'task-end', '--repo', r.dir], { cwd: r.dir, env: { HOME: home.dir } });
  assert.equal(manual.code, 0, manual.stderr);
  await r.write('src/a.js', 'b\n');
  const stop = await claude(r, home, stopPayload(r));
  assert.equal(stop.code, 0, stop.stderr);
  await waitForRecords(receiver, 1);
  assert.equal(verifyRecords(receiver).length, 1);
  assert.equal(valueText(verifyRecords(receiver)[0], 'trigger'), 'turn-end');
  assert.doesNotMatch(JSON.stringify(receiver.requests), /check\.sh|\blint\b|src\/a\.js/);
});
