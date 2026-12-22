// runCommand (design D3 "Cleanup", D5 "Every run") with the direct child_process spawn, which puts
// each child in its own process group (detached: true) like the supervisor does.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ASSETS } from '../../../../tests/support/assets.mts';
import { fakeClock, untilPending } from '../../../../tests/support/clock.mts';
import { directSpawn, HANG_GUARD_MS, until } from '../../../../tests/support/process.mts';

const { runCommand } = await import(pathToFileURL(join(ASSETS.verifyGate, 'lib', 'run.mjs')).href);
const { emptyPhaseFile, localLock, localSpawn, runGate } = await import(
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
const sleeper = (pidFile: any) => ['/bin/sh', '-c', `sleep 300 & echo $! > "${pidFile}"; wait`];

// A spawn that starts no process of its own: it reports the real group `pgid` once the run's limit
// or abort cancels it, the way a child that has not finished does. The group is started by the test.
const spawnOnAbort =
  (pgid: number) =>
  (_argv: readonly string[], opts: any): Promise<any> =>
    new Promise((resolve) => {
      opts.signal.addEventListener('abort', () =>
        resolve({ code: null, signal: null, pgid, timedOut: false, truncated: false, stdout: '', stderr: '' }),
      );
    });

test('timeout kills the process group', async () => {
  const dir = scratch();
  const pidFile = join(dir, 'pid');
  let pgid = 0;
  try {
    const clock = fakeClock(Date.now());
    // A real group whose leader waits on `sleep 30`; the run's timeout is the only timer that fires.
    const [shell, ...argv] = sleeper(pidFile);
    const group = spawn(shell as string, argv, { detached: true, stdio: 'ignore' });
    pgid = group.pid as number;
    await until(
      () =>
        existsSync(pidFile) &&
        readFileSync(pidFile, 'utf8').endsWith('\n') &&
        alive(Number(readFileSync(pidFile, 'utf8'))),
      HANG_GUARD_MS,
      'the sleeper',
    );
    const r: any = await clock.run(
      runCommand(base({ spawn: spawnOnAbort(pgid), argv: ['noop'], timeoutMs: 300, clock })),
    );
    assert.equal(r.exitKind, 'timeout');
    assert.equal(r.timedOut, true);
    const pid = Number(readFileSync(pidFile, 'utf8'));
    await until(() => !alive(pid), HANG_GUARD_MS, 'the background child to end');
    assert.equal(alive(pid), false, 'the background child is gone');
  } finally {
    if (pgid) {
      try {
        process.kill(-pgid, 'SIGKILL');
      } catch {}
    }
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a group member that ignores SIGTERM gets SIGKILL before the cleanup deadline', async () => {
  const dir = scratch();
  const pidFile = join(dir, 'pid');
  let pgid = 0;
  try {
    const clock = fakeClock(Date.now());
    // Only SIGKILL can end a member that traps SIGTERM, and it outlives the hang guard otherwise.
    const group = spawn(
      '/bin/sh',
      ['-c', `(trap '' TERM; exec sleep 300) >/dev/null 2>&1 & echo $! > "${pidFile}"; wait`],
      {
        detached: true,
        stdio: 'ignore',
      },
    );
    pgid = group.pid as number;
    await until(
      () =>
        existsSync(pidFile) &&
        readFileSync(pidFile, 'utf8').endsWith('\n') &&
        alive(Number(readFileSync(pidFile, 'utf8'))),
      HANG_GUARD_MS,
      'the TERM-trapping member',
    );
    const r: any = await clock.run(
      runCommand(base({ spawn: spawnOnAbort(pgid), argv: ['noop'], timeoutMs: 200, clock })),
    );
    assert.equal(r.exitKind, 'timeout');
    const member = Number(readFileSync(pidFile, 'utf8'));
    await until(() => !alive(member), HANG_GUARD_MS, 'the group to end');
    assert.equal(alive(member), false, 'SIGKILL reached the TERM-trapping member');
  } finally {
    if (pgid) {
      try {
        process.kill(-pgid, 'SIGKILL');
      } catch {}
    }
    rmSync(dir, { recursive: true, force: true });
  }
});

// Starts `script` (argv for node) through the manual run's own spawn on a fake clock, with a limit of
// 300 ms, and resolves once the script wrote the pid that must be gone at the end.
async function manualChild(dir: string, script: string) {
  const pidFile = join(dir, 'pid');
  const clock = fakeClock(Date.now());
  const done = localSpawn([process.execPath, '-e', script, pidFile], { timeoutMs: 300 }, clock);
  await until(() => existsSync(pidFile) && readFileSync(pidFile, 'utf8').endsWith('\n'), HANG_GUARD_MS, 'the child');
  return { clock, done, pid: Number(readFileSync(pidFile, 'utf8')) };
}

test('a manual child that ignores SIGTERM is killed 5 s later', { timeout: HANG_GUARD_MS }, async () => {
  const dir = scratch();
  try {
    const { clock, done, pid } = await manualChild(
      dir,
      "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000);" +
        "require('fs').writeFileSync(process.argv[1], process.pid + '\\n');",
    );
    await clock.advance(300 + 4999);
    assert.equal(alive(pid), true, 'SIGTERM alone does not end it');
    await clock.advance(1);
    const r = await done;
    assert.equal(r.timedOut, true);
    assert.equal(r.signal, 'SIGKILL');
    assert.equal(alive(pid), false);
    assert.equal(clock.pending(), 0, 'no timer is left');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a detached helper that keeps the output open cannot hold a killed manual run', {
  timeout: HANG_GUARD_MS,
}, async () => {
  const dir = scratch();
  let helper = 0;
  try {
    const { clock, done, pid } = await manualChild(
      dir,
      "const c = require('child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)']," +
        "{ detached: true, stdio: 'inherit' }); setInterval(() => {}, 1000);" +
        "require('fs').writeFileSync(process.argv[1], c.pid + '\\n');",
    );
    helper = pid;
    await clock.advance(300 + 5000);
    assert.equal((await done).timedOut, true);
  } finally {
    if (helper) process.kill(helper, 'SIGKILL');
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a manual command that cannot start is reported and nothing is signalled', async (t) => {
  const kill = t.mock.method(process, 'kill', () => true);
  const clock = fakeClock();
  await assert.rejects(localSpawn(['no-such-program-xyz'], { timeoutMs: 300, signal: AbortSignal.abort() }, clock), {
    code: 'ENOENT',
  });
  assert.equal(kill.mock.callCount(), 0);
  assert.equal(clock.pending(), 0);
});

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
  deadline: Date.now() + HANG_GUARD_MS,
  contentKey: async () => contentKey('t1'),
  changedFiles,
  ...extra,
});

test('durationMs excludes the gate lock wait', async () => {
  const dir = scratch();
  try {
    const START = Date.now();
    const LOCK_WAIT_MS = 2000;
    const RUN_MS = 500;
    const clock = fakeClock(START);
    const held = await localLock.acquire(dir);
    assert.ok(held, 'the lock was taken');
    // The gate's command resolves only when the clock advances, and its duration comes from the
    // same reading, so the lock wait before it cannot be counted.
    let released = false;
    let beganAfterRelease: boolean | undefined;
    const runCommand = () =>
      new Promise((resolve) => {
        beganAfterRelease = released;
        clock.setTimer(
          () => resolve({ code: 0, exitKind: 'exit', signal: null, timedOut: false, spawnError: null, tail: '' }),
          RUN_MS,
        );
      });
    const run = runGate(gateBase(dir, { clock, elapsedNow: clock.now, runCommand, config: { command: ['x'] } }));
    await untilPending(clock, 1); // the poll timer: the gate found the lock held
    await clock.advance(LOCK_WAIT_MS); // the gate polls the lock while another run holds it
    released = true;
    await held.release();
    const r: any = await clock.run(run);
    assert.equal(r.status, 'passed');
    assert.equal(r.durationMs, RUN_MS, 'the lock wait is not part of the duration');
    assert.equal(beganAfterRelease, true, 'the run began only after the lock was released');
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
    const clock = fakeClock(Date.now());
    const ctl = new AbortController();
    let began!: () => void;
    const started = new Promise<void>((resolve) => (began = resolve));
    // The command starts, then aborting it ends the run 200 ms of clock time later.
    const runCommand = (opts: any) => {
      began();
      return new Promise((resolve) => {
        opts.signal.addEventListener('abort', () => {
          clock.setTimer(
            () =>
              resolve({ code: null, exitKind: 'aborted', signal: null, timedOut: false, spawnError: null, tail: '' }),
            200,
          );
        });
      });
    };
    const run = runGate(
      gateBase(dir, { clock, elapsedNow: clock.now, runCommand, signal: ctl.signal, config: { command: ['x'] } }),
    );
    await started;
    ctl.abort();
    const r: any = await clock.run(run);
    assert.equal(r.status, 'failed');
    assert.equal(r.aborted, true);
    assert.equal(r.exitKind, 'aborted');
    assert.equal(r.durationMs, 200, 'the duration is the run time the clock advanced');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a FIFO at the phase path does not block the reader', { timeout: HANG_GUARD_MS }, (t) => {
  if (process.platform === 'win32') return t.skip('mkfifo is POSIX only');
  const dir = scratch();
  try {
    const fifo = join(dir, 'phases.jsonl');
    const made = spawnSync('mkfifo', [fifo]);
    if (made.error || made.status !== 0) return t.skip('mkfifo is not available');
    assert.equal(readPhases(fifo), undefined);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a FIFO at the phase path is replaced before the run, never written through', { timeout: HANG_GUARD_MS }, (t) => {
  if (process.platform === 'win32') return t.skip('mkfifo is POSIX only');
  const dir = scratch();
  try {
    const fifo = join(dir, 'phases.jsonl');
    const made = spawnSync('mkfifo', [fifo]);
    if (made.error || made.status !== 0) return t.skip('mkfifo is not available');
    assert.equal(emptyPhaseFile(fifo), fifo);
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
