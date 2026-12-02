// runCommand (design D3 "Cleanup", D5 "Every run") with the direct child_process spawn, which puts
// each child in its own process group (detached: true) like the supervisor does.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ASSETS } from '../../support/assets.mts';
import { directSpawn, until } from '../../support/process.mts';

const { runCommand } = await import(pathToFileURL(join(ASSETS.verifyGate, 'lib', 'run.mjs')).href);
const { emptyPhaseFile, localLock, runGate } = await import(
  pathToFileURL(join(ASSETS.verifyGate, 'lib', 'gate.mjs')).href
);
const { readPhases } = await import(pathToFileURL(join(ASSETS.verifyGate, 'lib', 'phases.mjs')).href);

const alive = (pid: any) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
};

const scratch = () => mkdtempSync(join(tmpdir(), 'agent-harness-run-'));
const far = () => Date.now() + 60_000;
const base = (extra: any) => ({
  spawn: directSpawn,
  cwd: tmpdir(),
  env: {},
  timeoutMs: 30_000,
  deadline: far(),
  cleanupDeadline: far() + 6000,
  ...extra,
});

// A shell that starts `sleep 30` in the background, records its pid, then waits on it.
const sleeper = (pidFile: any) => ['/bin/sh', '-c', `sleep 30 & echo $! > "${pidFile}"; wait`];

test('abort kills the group and resolves after exit', async () => {
  const dir = scratch();
  try {
    const pidFile = join(dir, 'pid');
    const ctl = new AbortController();
    const p = runCommand(base({ argv: sleeper(pidFile), signal: ctl.signal }));
    let pid = 0;
    await until(() => {
      try {
        pid = Number(readFileSync(pidFile, 'utf8'));
        return pid > 0;
      } catch {
        return false;
      }
    });
    ctl.abort();
    const r = await p;
    assert.equal(r.exitKind, 'aborted');
    assert.equal(r.timedOut, false);
    assert.equal(alive(pid), false, 'the background child is gone');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('passes env through and returns code 0', async () => {
  const r = await runCommand(
    base({ argv: ['/bin/sh', '-c', 'echo "trigger=$VERIFY_TRIGGER"'], env: { VERIFY_TRIGGER: 'edit' } }),
  );
  assert.equal(r.code, 0);
  assert.equal(r.exitKind, 'exit');
  assert.equal(r.signal, null);
  assert.equal(r.spawnError, null);
  assert.equal(r.tail, 'trigger=edit\n');
});

test('nonzero code and tail of the last 60 lines', async () => {
  const r = await runCommand(
    base({ argv: ['/bin/sh', '-c', 'i=1; while [ $i -le 100 ]; do echo "line $i"; i=$((i+1)); done; exit 3'] }),
  );
  assert.equal(r.code, 3);
  assert.equal(r.exitKind, 'exit');
  const lines = r.tail.trimEnd().split('\n');
  assert.equal(lines.length, 60);
  assert.equal(lines[0], 'line 41');
  assert.equal(lines[59], 'line 100');
});

test('stderr is part of the tail', async () => {
  const r = await runCommand(base({ argv: ['/bin/sh', '-c', 'echo out; echo err >&2; exit 1'] }));
  assert.match(r.tail, /out/);
  assert.match(r.tail, /err/);
});

test('a signal exit reports the real signal name', async () => {
  const r = await runCommand(base({ argv: ['/bin/sh', '-c', 'kill -SEGV $$'] }));
  assert.equal(r.exitKind, 'signal');
  assert.equal(r.signal, 'SIGSEGV');
  assert.equal(r.code, null);
});

test('timeout kills the process group', async () => {
  const dir = scratch();
  try {
    const pidFile = join(dir, 'pid');
    const t0 = Date.now();
    const r = await runCommand(base({ argv: sleeper(pidFile), timeoutMs: 300 }));
    assert.equal(r.exitKind, 'timeout');
    assert.equal(r.timedOut, true);
    assert.ok(Date.now() - t0 < 5000);
    const pid = Number(readFileSync(pidFile, 'utf8'));
    assert.equal(alive(pid), false, 'the sleep 30 child is gone');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a group member that ignores SIGTERM gets SIGKILL before the cleanup deadline', async () => {
  const dir = scratch();
  try {
    const pidFile = join(dir, 'pid');
    const argv = ['/bin/sh', '-c', `(trap '' TERM; exec sleep 30) >/dev/null 2>&1 & echo $! > "${pidFile}"; wait`];
    const t0 = Date.now();
    const r = await runCommand(base({ argv, timeoutMs: 200, deadline: t0 + 200, cleanupDeadline: t0 + 2500 }));
    const took = Date.now() - t0;
    assert.equal(r.exitKind, 'timeout');
    const pid = Number(readFileSync(pidFile, 'utf8'));
    assert.equal(alive(pid), false, 'SIGKILL reached it');
    assert.ok(took >= 1000 && took < 2500, `escalated within the cleanup deadline (${took} ms)`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('ENOENT gives spawnError naming the command', async () => {
  const r = await runCommand(base({ argv: ['no-such-command-xyz', 'arg'] }));
  assert.equal(r.exitKind, 'spawn-error');
  assert.equal(r.code, null);
  assert.match(r.spawnError, /no-such-command-xyz/);
  assert.match(r.spawnError, /ENOENT/);
});

test('a spawn reporting timedOut before the timer fires still exits as a timeout', async () => {
  const fakeSpawn = async () => ({
    code: null,
    signal: null,
    timedOut: true,
    truncated: false,
    stdout: 'late',
    stderr: '',
  });
  const r = await runCommand(base({ spawn: fakeSpawn, argv: ['noop'], timeoutMs: 60_000 }));
  assert.equal(r.exitKind, 'timeout');
  assert.equal(r.timedOut, true);
  assert.equal(r.code, null);
  assert.equal(r.tail, 'late');
});

test('output over maxBytes is truncated, not fatal', async () => {
  const r = await runCommand(
    base({
      argv: [process.execPath, '-e', 'for (let i = 1; i <= 50000; i++) console.log("row " + i + " " + "x".repeat(40))'],
      maxBytes: 64 * 1024,
    }),
  );
  assert.equal(r.code, 0);
  const lines = r.tail.trimEnd().split('\n');
  assert.equal(lines.length, 60);
  assert.match(lines[59], /^row 50000 /);
});

// ---- gate timing and the phase file -------------------------------------------------------------

const contentKey = (tree: string) => ({ tree, stat: `s-${tree}`, statMap: new Map() });
const changedFiles = async () => ({ base: 'main', files: [] });
const gateBase = (dir: string, extra: any) => ({
  repoRoot: dir,
  trigger: 'turn-end',
  stateDir: dir,
  deadline: Date.now() + 20_000,
  contentKey: async () => contentKey('t1'),
  changedFiles,
  ...extra,
});

test('durationMs excludes the gate lock wait', async () => {
  const dir = scratch();
  try {
    const held = await localLock.acquire(dir);
    assert.ok(held, 'the lock was taken');
    const released = new Promise<void>((resolve) => {
      setTimeout(() => {
        held.release().then(resolve);
      }, 2000);
    });
    const t0 = Date.now();
    const r = await runGate(
      gateBase(dir, { config: { command: [process.execPath, '-e', 'setTimeout(() => {}, 550)'] } }),
    );
    await released;
    assert.equal(r.status, 'passed');
    assert.ok(Date.now() - t0 >= 2000, 'the run waited for the lock');
    assert.ok(r.durationMs >= 500 && r.durationMs < 2000, `duration ${r.durationMs} ms excludes the wait`);
    assert.equal(r.exitKind, 'exit');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the phase file is empty at each run', async () => {
  const dir = scratch();
  try {
    const stateDir = join(dir, 'state');
    mkdirSync(stateDir);
    const script = join(dir, 'cmd.sh');
    const flag = join(dir, 'write-phases');
    writeFileSync(
      script,
      `#!/bin/sh
if [ -f "${flag}" ]; then
  printf '%s\\n' '{"phase":"lint","ms":1.2,"ok":true}' '{"phase":"test","ms":3,"ok":false}' '{"phase":"build","ms":4,"ok":true,"cached":true}' >> "$VERIFY_PHASES_FILE"
fi
exit 0
`,
    );
    chmodSync(script, 0o755);
    writeFileSync(flag, '');
    let key = 't1';
    const opts = {
      ...gateBase(dir, {}),
      stateDir,
      config: { command: ['sh', script] },
      contentKey: async () => contentKey(key),
      phasesFile: join(stateDir, 'phases.jsonl'),
    };
    const a = await runGate(opts);
    assert.equal(a.status, 'passed');
    assert.equal(a.phases, 'lint:1:1,test:3:0,build:4:1:1');
    assert.equal(typeof a.durationMs, 'number');
    assert.equal(existsSync(join(stateDir, 'phases.jsonl')), false, 'the file is removed after the run');
    key = 't2';
    rmSync(flag);
    const b = await runGate(opts);
    assert.equal(b.status, 'passed');
    assert.equal(b.phases, undefined, 'the next run does not see the previous lines');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a phase file that cannot be created leaves VERIFY_PHASES_FILE unset', async () => {
  const dir = scratch();
  try {
    const seen = join(dir, 'seen.txt');
    const script = join(dir, 'cmd.sh');
    writeFileSync(script, `#!/bin/sh\nprintf '%s' "\${VERIFY_PHASES_FILE-<unset>}" > "${seen}"\nexit 0\n`);
    chmodSync(script, 0o755);
    const r = await runGate(
      gateBase(dir, {
        config: { command: ['sh', script] },
        phasesFile: join(dir, 'missing-dir', 'phases.jsonl'),
      }),
    );
    assert.equal(r.status, 'passed');
    assert.equal(readFileSync(seen, 'utf8'), '<unset>');
    assert.equal(r.phases, undefined);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('an aborted run still reports durationMs and exitKind aborted', async () => {
  const dir = scratch();
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 200);
    const t0 = Date.now();
    const r = await runGate(
      gateBase(dir, {
        signal: ctl.signal,
        config: { command: [process.execPath, '-e', 'setTimeout(() => {}, 5000)'] },
      }),
    );
    clearTimeout(timer);
    assert.equal(r.status, 'failed');
    assert.equal(r.aborted, true);
    assert.equal(r.exitKind, 'aborted');
    assert.ok(r.durationMs >= 100 && r.durationMs < 5000, `duration ${r.durationMs} ms covers the started command`);
    assert.ok(Date.now() - t0 >= 150, 'the abort happened after the command started');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a FIFO at the phase path does not block the reader', (t) => {
  if (process.platform === 'win32') return t.skip('mkfifo is POSIX only');
  const dir = scratch();
  try {
    const fifo = join(dir, 'phases.jsonl');
    const made = spawnSync('mkfifo', [fifo]);
    if (made.error || made.status !== 0) return t.skip('mkfifo is not available');
    const t0 = Date.now();
    assert.equal(readPhases(fifo), undefined);
    assert.ok(Date.now() - t0 < 1000, 'returned without a writer');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a FIFO at the phase path is replaced before the run, never written through', (t) => {
  if (process.platform === 'win32') return t.skip('mkfifo is POSIX only');
  const dir = scratch();
  try {
    const fifo = join(dir, 'phases.jsonl');
    const made = spawnSync('mkfifo', [fifo]);
    if (made.error || made.status !== 0) return t.skip('mkfifo is not available');
    const t0 = Date.now();
    assert.equal(emptyPhaseFile(fifo), fifo);
    assert.ok(Date.now() - t0 < 1000, 'returned without a writer');
    assert.equal(statSync(fifo).isFile(), true, 'the FIFO became a regular file');
    assert.equal(readFileSync(fifo, 'utf8'), '', 'the run starts with an empty file');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a failing run keeps its text and failure while adding exitKind, durationMs and phases', async () => {
  const dir = scratch();
  try {
    const script = join(dir, 'fail.sh');
    writeFileSync(
      script,
      `#!/bin/sh
if [ -n "$VERIFY_PHASES_FILE" ]; then printf '%s\\n' '{"phase":"lint","ms":2,"ok":false}' >> "$VERIFY_PHASES_FILE"; fi
echo boom >&2
exit 3
`,
    );
    chmodSync(script, 0o755);
    const withPhases = await runGate(
      gateBase(dir, { config: { command: ['sh', script] }, phasesFile: join(dir, 'phases.jsonl') }),
    );
    const without = await runGate(gateBase(dir, { config: { command: ['sh', script] } }));
    assert.equal(withPhases.status, 'failed');
    assert.equal(withPhases.exitKind, 'exit');
    assert.equal(typeof withPhases.durationMs, 'number');
    assert.equal(withPhases.phases, 'lint:2:0');
    assert.equal(without.exitKind, 'exit');
    assert.equal(without.phases, undefined);
    assert.equal(withPhases.text, without.text);
    assert.deepEqual(withPhases.failure, without.failure);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('skipped and contended runs have no command timing', async () => {
  const dir = scratch();
  try {
    const opts = gateBase(dir, { config: { command: [process.execPath, '-e', '0'] } });
    assert.equal((await runGate(opts)).status, 'passed');
    const skipped = await runGate(opts);
    assert.equal(skipped.status, 'skipped');
    assert.equal('durationMs' in skipped, false);
    assert.equal('exitKind' in skipped, false);
    const held = await localLock.acquire(dir);
    assert.ok(held, 'the lock was taken');
    try {
      const contended = await runGate({ ...opts, deadline: Date.now() + 300 });
      assert.equal(contended.status, 'contended');
      assert.equal('durationMs' in contended, false);
    } finally {
      await held.release();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
