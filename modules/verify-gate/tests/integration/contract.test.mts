// The values only a real run produces (contracts/harness-events/contract.json): the built hook entries
// run the gate against a local OTLP receiver, and the verify_run record carries the raw attribute
// values for each exit kind, the task trigger, a subagent's agent id, the phase lines and the retired
// worker that sends nothing. Helpers are local copies of telemetry.test.mts's, so this file stands on
// its own; integration only, it runs the built tools.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { ASSETS } from '../../../../tests/support/assets.mts';
import { HANG_GUARD_MS, until } from '../../../../tests/support/process.mts';
import { tempDir } from '../../../../tests/support/temp.mts';
import { installBoth, verifyRepo } from '../../../../tests/support/verify.mts';
import type { TempDir } from '../../../../tests/support/temp.mts';
import { advance, heldClockEnv, release, slowClockEnv } from '../../../../tests/support/test-clock.mts';

const FIXTURES = join(import.meta.dirname, '..', '..', '..', '..', 'tests', 'support', 'fixtures');
const SETTINGS = ['.config', 'agent-harness', 'telemetry.json'];
const CLAUDE_MJS = join(ASSETS.hookRuntime, 'claude.mjs');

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

async function installed(): Promise<any> {
  const r = await verifyRepo({ files: { 'src/a.js': 'a\n' } });
  cleanups.push(r.cleanup);
  await installBoth(r);
  return r;
}

function stopPayload(r: any): any {
  return { ...fixture('claude', 'Stop', r.dir), background_tasks: [] };
}

interface HookRun {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

/**
 * Starts the built hook the way `runNode` does, but kills and reaps it at `timeoutMs` or when
 * `signal` aborts, so a hook that hangs cannot keep `node --test` alive.
 */
function claudeBounded(
  r: any,
  home: TempDir,
  payload: unknown,
  timeoutMs = 60000,
  signal?: AbortSignal,
  clock: Record<string, string> = slowClockEnv(),
): Promise<HookRun> {
  return new Promise<HookRun>((resolve, reject) => {
    const child = spawn(process.execPath, [CLAUDE_MJS], {
      cwd: r.dir,
      env: { ...process.env, CLAUDE_PROJECT_DIR: r.dir, HOME: home.dir, ...clock },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const stop = (): void => {
      timedOut = true;
      child.kill('SIGKILL');
    };
    const timer = setTimeout(stop, timeoutMs);
    if (signal?.aborted) stop();
    else signal?.addEventListener('abort', stop, { once: true });
    child.stdout.on('data', (d: Buffer) => (stdout += d));
    child.stderr.on('data', (d: Buffer) => (stderr += d));
    const finish = (): void => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
    };
    child.on('error', (error) => {
      finish();
      reject(error);
    });
    child.on('close', (code) => {
      finish();
      resolve({ code, stdout, stderr, timedOut });
    });
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify(payload));
  });
}

// ---- receiver ------------------------------------------------------------------------------------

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

// ---- record helpers ------------------------------------------------------------------------------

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

// ---- triggers ------------------------------------------------------------------------------------

async function taskTrigger(r: any, home: TempDir): Promise<void> {
  await r.setConfig({ taskFiles: ['tasks.md'] });
  await r.write('tasks.md', '- [ ] 1.1 x\n');
  const pre = { ...fixture('claude', 'PreToolUse-Bash', r.dir), tool_use_id: 'toolu_task' };
  await claudeBounded(r, home, pre);
  await r.write('tasks.md', '- [x] 1.1 x\n');
  const post = { ...fixture('claude', 'PostToolUse-Bash', r.dir), tool_use_id: 'toolu_task' };
  const res = await claudeBounded(r, home, post);
  assert.equal(res.code, 0, res.stderr);
}

// ---- cases ---------------------------------------------------------------------------------------

test('exit_kind signal: a command killed by a signal reports signal and failed', async () => {
  const r = await installed();
  await r.setConfig({ command: ['sh', '-c', 'kill -KILL $$'] });
  const home = await homeDir();
  const receiver = await recordingReceiver();
  cleanups.push(receiver.close);
  await withAddress(home, receiver.url);

  const res = await claudeBounded(r, home, stopPayload(r));
  assert.equal(res.code, 0, res.stderr);
  await waitForRecords(receiver, 1);
  const values = valuesOf(verifyRecords(receiver)[0]);
  assert.deepEqual(values.exit_kind, { stringValue: 'signal' });
  assert.deepEqual(values.status, { stringValue: 'failed' });
});

test('exit_kind spawn-error: a missing command reports spawn-error and failed', async () => {
  const r = await installed();
  await r.setConfig({ command: [join(r.dir, 'missing-command')] });
  const home = await homeDir();
  const receiver = await recordingReceiver();
  cleanups.push(receiver.close);
  await withAddress(home, receiver.url);

  const res = await claudeBounded(r, home, stopPayload(r));
  assert.equal(res.code, 0, res.stderr);
  await waitForRecords(receiver, 1);
  const values = valuesOf(verifyRecords(receiver)[0]);
  assert.deepEqual(values.exit_kind, { stringValue: 'spawn-error' });
  assert.deepEqual(values.status, { stringValue: 'failed' });
});

test('exit_kind timeout: a command past its timeout reports timeout', { timeout: HANG_GUARD_MS }, async (t) => {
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
  const running = claudeBounded(r, home, stopPayload(r), 60000, t.signal, heldClockEnv(clockFile));
  await until(() => existsSync(started), HANG_GUARD_MS, 'the verify command to start');
  advance(clockFile, 1000); // the run limit, timeoutSeconds: 1; nothing later can expire
  const res = await running;
  assert.equal(res.code, 0, res.stderr);
  await waitForRecords(receiver, 1);
  assert.deepEqual(valuesOf(verifyRecords(receiver)[0]).exit_kind, { stringValue: 'timeout' });
});

test('trigger task: a ticked task reports task and a receipt time', async () => {
  const r = await installed();
  const home = await homeDir();
  const receiver = await recordingReceiver();
  cleanups.push(receiver.close);
  await withAddress(home, receiver.url);

  await taskTrigger(r, home);
  await waitForRecords(receiver, 1);
  const values = valuesOf(verifyRecords(receiver)[0]);
  assert.deepEqual(values.trigger, { stringValue: 'task' });
  assert.deepEqual(values.time_source, { stringValue: 'receipt' });
});

test("subagent agent.id: a subagent's edit reports its own id, not main", async () => {
  const r = await installed();
  const fixtureAgent = fixture('claude', 'PreToolUse-Write-agent', r.dir).agent_id;
  const home = await homeDir();
  const receiver = await recordingReceiver();
  cleanups.push(receiver.close);
  await withAddress(home, receiver.url);

  await claudeBounded(r, home, fixture('claude', 'PreToolUse-Write-agent', r.dir));
  await r.write('notes2.md', 'from-subagent\n');
  const res = await claudeBounded(r, home, fixture('claude', 'PostToolUse-Write-agent', r.dir));
  assert.equal(res.code, 0, res.stderr);
  await waitForRecords(receiver, 1);
  const agentId = valuesOf(verifyRecords(receiver)[0])['agent.id'];
  assert.deepEqual(agentId, { stringValue: fixtureAgent });
  assert.notEqual(agentId?.stringValue, 'main');
});

test('phases: the phase file lines become the normalized phases field', async () => {
  const r = await installed();
  const script = join(r.gitDir, 'phases.sh');
  writeFileSync(
    script,
    `#!/bin/sh
printf '%s\\n' '{"phase":"build","ms":5,"ok":true}' '{"phase":"typecheck","ms":6,"ok":true,"cached":false}' '{"phase":"weird","ms":7,"ok":false}' >> "$VERIFY_PHASES_FILE"
exit 0
`,
  );
  chmodSync(script, 0o755);
  await r.setConfig({ command: ['sh', script] });
  const home = await homeDir();
  const receiver = await recordingReceiver();
  cleanups.push(receiver.close);
  await withAddress(home, receiver.url);

  const res = await claudeBounded(r, home, stopPayload(r));
  assert.equal(res.code, 0, res.stderr);
  await waitForRecords(receiver, 1);
  assert.deepEqual(valuesOf(verifyRecords(receiver)[0]).phases, { stringValue: 'build:5:1,typecheck:6:1:0,other:7:0' });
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

function groupStopped(pid: number): boolean {
  try {
    process.kill(-pid, 0);
    return false;
  } catch (error: any) {
    return error?.code === 'ESRCH';
  }
}

/** Waits until every recorded process group is gone, and returns the ones still alive. */
async function groupsAliveAfter(pids: number[], ms = HANG_GUARD_MS): Promise<number[]> {
  const end = Date.now() + ms;
  let alive = pids.filter((pid) => !groupStopped(pid));
  while (alive.length > 0 && Date.now() < end) {
    await sleep(50);
    alive = alive.filter((pid) => !groupStopped(pid));
  }
  return alive;
}

test('aborted: a worker retired at the hook deadline sends no record', async () => {
  const r = await installed();
  const pidFile = join(r.gitDir, 'retire.pids');
  const doneFile = join(r.gitDir, 'retire.done');
  const script = join(r.gitDir, 'retire.sh');
  writeFileSync(script, `#!/bin/sh\necho $$ >> "${pidFile}"\ntrap '' TERM\nsleep 300\necho done > "${doneFile}"\n`);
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
  const home = await homeDir();
  const receiver = await recordingReceiver();
  cleanups.push(receiver.close);
  await withAddress(home, receiver.url);

  const abort = new AbortController();
  const clockFile = join(r.gitDir, 'clock');
  const run = claudeBounded(r, home, stopPayload(r), 60000, abort.signal, heldClockEnv(clockFile));
  // This handler is attached before the poll starts, so a spawn error surfaces as an outcome
  // instead of an unhandled rejection. Racing the settled hook against the PID wait means no
  // await below can wait forever on a hook that hung before starting the command.
  const settled = run.then(
    (res) => ({ ok: true as const, res }),
    (error: unknown) => ({ ok: false as const, error }),
  );
  const first = await Promise.race([
    until(() => pidsOf(pidFile).length > 0, 8000, 'the verify command to start').then(
      () => ({ kind: 'started' as const }),
      (error: unknown) => ({ kind: 'timeout' as const, error }),
    ),
    settled.then((outcome) => ({ kind: 'settled' as const, outcome })),
  ]);
  if (first.kind === 'timeout') {
    abort.abort(); // SIGKILL the hung hook and await its close, so node --test cannot wait on it
    await run.catch(() => {});
    throw first.error;
  }
  if (first.kind === 'settled') {
    if (!first.outcome.ok) throw first.outcome.error; // a spawn error is reported directly
    assert.ok(pidsOf(pidFile).length > 0, 'the hook returned before the verify command started');
  }
  // The command runs: jump 9 s, past the 5 s work budget of a 12 s hook timeout, and let time run so the
  // cleanup can escalate. That far leaves the script, which ignores SIGTERM, 1 s of grace before SIGKILL
  // instead of 5. The test checks that the retirement stopped the run, not the exact budget.
  release(clockFile, 9000);
  const res = await run; // the hook has started; its own timeout bounds the rest
  assert.equal(res.code, 0, res.stderr);
  assert.equal(existsSync(doneFile), false, 'the hook returned while the 300 s command was still running');
  // The fallback cleanup runs only in `after`, so this proves the deadline retirement stopped the run.
  const alive = await groupsAliveAfter(pidsOf(pidFile));
  assert.deepEqual(alive, [], `verify process groups still running after the hook returned: ${alive.join(', ')}`);
  await sleep(2000);
  assert.equal(verifyRecords(receiver).length, 0, 'the retired worker sent no record');
});
