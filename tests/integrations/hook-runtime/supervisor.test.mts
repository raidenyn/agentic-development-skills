// Real worker_threads. Tool folders are written straight into the temp repo and started with
// startWorker(toolDir), which does not check the lock (loadHandlers does); the import-loop test goes
// through installTool + loadHandlers.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import {
  chmodSync,
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { installTool } from '../../../modules/hook-runtime/api/lib/install.mts';
import { createRuntime, loadHandlers } from '../../../modules/hook-runtime/src/hook-runtime/lib/runtime.mts';
import { killGroups, resolveCommand, SPAWN_BARRIER, startWorker } from '../../../modules/hook-runtime/src/hook-runtime/lib/supervisor.mts';
import { fakeClock } from '../../support/clock.mts';
import { HANG_GUARD_MS, until, guardDeadlines } from '../../support/process.mts';
import { tempRepo } from '../../support/temp.mts';
import { stretchChildTimeouts } from '../../support/test-clock.mts';

// This file runs shipped code itself: load must not cut off its 2 s `getconf` call.
stretchChildTimeouts();

const runtime = (...args: any[]): any => (createRuntime as any)(...args);

const repo = await tempRepo();
guardDeadlines(repo.dir);
const proxies: any = [];
const groups: any = [];
after(async () => {
  for (const pgid of groups) killGroup(pgid);
  for (const p of proxies) await p.close();
  await repo.cleanup();
});

const ids = { sessionId: 's1', agentId: 'main' };
const scratch = (name: any) => {
  const d = join(repo.dir, '.git', 'test-scratch', `${name}-${Date.now()}-${Math.random()}`);
  mkdirSync(d, { recursive: true });
  return d;
};

function writeTool(dir: any, name: any, source: any) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'tool.json'), JSON.stringify({ name, version: '0.1.0', handler: true }));
  writeFileSync(join(dir, 'handler.mjs'), source);
  return dir;
}

async function proxy(name: any, source: any, clock?: any) {
  const p = await startWorker(writeTool(join(repo.dir, '.agents', 'harness', name), name, source), {
    loadBudgetMs: HANG_GUARD_MS,
    ...(clock ? { clock } : {}),
  });
  proxies.push(p);
  return p;
}

const rt = (handlers: any, opts = {}) => runtime({ repoRoot: repo.dir, host: 'claude-code', handlers, ...opts });

// Settles a dispatch that waits on the fake clock for process groups to die: each small step of fake
// time comes with a real poll interval, so the signalled processes have real time to exit.
async function driven<T>(clock: ReturnType<typeof fakeClock>, pending: Promise<T>): Promise<T> {
  let done = false;
  const watched = pending.finally(() => {
    done = true;
  });
  const settled = async () => {
    if (!done) await clock.advance(10);
    return done;
  };
  await until(settled, HANG_GUARD_MS, 'the dispatch to settle');
  return watched;
}

function groupAlive(pgid: any) {
  try {
    process.kill(-pgid, 0);
    return true;
  } catch (err) {
    return (err as any).code === 'EPERM';
  }
}

test('a handler that loops synchronously in its import is skipped after 2 s', async () => {
  const r = await tempRepo();
  try {
    const install = (name: any, source: any) => {
      const src = writeTool(join(r.dir, '..', `src-${name}-${Date.now()}-${Math.random()}`), name, source);
      assert.equal(installTool({ sourceDir: src, repoRoot: r.dir }).code, 0);
    };
    install('aloop', 'while (true) {}\nexport default {};\n');
    guardDeadlines(r.dir);
    install('bgood', "export default { name: 'bgood', events: ['prompt'], handle: () => ({ context: 'ok' }) };\n");
    const clock = fakeClock(Date.now());
    const loading = loadHandlers(r.dir, { clock: clock.timers });
    // Both load timers start together; only `aloop`'s is left once `bgood` has really loaded.
    await until(() => clock.pending() === 1, HANG_GUARD_MS, 'bgood to load (one load timer left)');
    await clock.advance(2000);
    const { handlers, problems } = await loading;
    proxies.push(...handlers);
    assert.deepEqual(
      handlers.map((h) => h.name),
      ['bgood'],
    );
    assert.equal(problems.length, 1);
    assert.match(problems[0], /aloop/);
    assert.match(problems[0], /loading/);
    const out = await runtime({ repoRoot: r.dir, host: 'claude-code', handlers, problems }).dispatch(
      { type: 'prompt' },
      ids,
    );
    assert.equal(out.context, 'ok');
  } finally {
    await r.cleanup();
  }
});

test('a handler that loops synchronously in handle before its first await: notice at the deadline, then a fresh worker', async () => {
  const dir = scratch('spin');
  const p = await proxy(
    'spin',
    `
    import { existsSync, writeFileSync } from 'node:fs';
    import { threadId } from 'node:worker_threads';
    export default {
      name: 'spin', events: ['tool.after'], timeouts: { 'tool.after': 300 },
      handle(ev) {
        if (!existsSync(ev.marker)) { writeFileSync(ev.marker, String(threadId)); while (true) {} }
        return { context: 'fresh ' + threadId };
      },
    };
  `,
  );
  const marker = join(dir, 'looped');
  const clock = fakeClock(Date.now());
  const r = rt([p], clock.timers);
  const pending = r.dispatch({ type: 'tool.after', marker }, { ...ids, hostDeadline: clock.now() + 8000 });
  // The handler has really entered its loop (and written the marker) before the clock moves.
  await until(() => existsSync(marker), HANG_GUARD_MS, 'the handler to enter its loop');
  await clock.advance(300);
  const first = await pending;
  assert.equal(first.context, undefined);
  assert.match(first.notices[0], /hook spin failed on tool\.after: timed out after 300 ms/);
  const second = await r.dispatch({ type: 'tool.after', marker }, ids);
  assert.match(second.context ?? '', /^fresh \d+$/);
  assert.notEqual(second.context, `fresh ${readFileSync(marker, 'utf8')}`, 'a different worker answered');
});

test('a worker terminated during a spawned git add leaves no git process, no held gate lock, and no blocking index.lock', async () => {
  const dir = scratch('git');
  await repo.write('f.txt', 'hello\n');
  await repo.write('.gitattributes', 'f.txt filter=slow\n');
  const clock = fakeClock(Date.now());
  const p = await proxy(
    'gitter',
    `
    export default {
      name: 'gitter', events: ['tool.after'], timeouts: { 'tool.after': 1500 },
      async handle(ev, c) {
        const lock = await c.lock.acquire(ev.gateDir);
        if (!lock) return { context: 'contended' };
        await c.spawn(['git', '-c', 'filter.slow.clean=touch "' + ev.marker + '"; sleep 30; cat', 'add', 'f.txt'],
          { cwd: c.repoRoot, env: { GIT_INDEX_FILE: ev.index } });
        await lock.release();
        return { context: 'done' };
      },
    };
  `,
    clock.timers,
  );
  const ev = {
    type: 'tool.after',
    gateDir: join(dir, 'gate'),
    marker: join(dir, 'filter-ran'),
    index: join(dir, 'index'),
  };
  const pending = rt([p], clock.timers).dispatch(ev, { ...ids, hostDeadline: clock.now() + 2 * HANG_GUARD_MS });
  await until(() => existsSync(ev.marker), HANG_GUARD_MS, 'git add to run its clean filter');
  await clock.advance(1500);
  const out: any = await driven(clock, pending);
  assert.match(out.notices[0], /timed out/);
  assert.ok(existsSync(ev.marker), 'git add was running its clean filter');
  const locks = readdirSync(ev.gateDir)
    .filter((f) => /^gate\.lock\.\d+$/.test(f))
    .sort();
  const body = JSON.parse(readFileSync(join(ev.gateDir, locks[locks.length - 1]), 'utf8'));
  assert.equal(body.released, true, 'gate lock released');
  assert.ok(body.pgids.length >= 1, 'the spawned group was recorded in the lock');
  for (const pgid of body.pgids) assert.equal(groupAlive(pgid), false, `group ${pgid} is gone`);
  assert.equal(existsSync(`${ev.index}.lock`), false, 'no index.lock left');
  execFileSync('git', ['add', 'f.txt'], { cwd: repo.dir, env: { ...process.env, GIT_INDEX_FILE: ev.index } });
});

test('a worker terminated right after requesting a spawn leaves no orphan', async () => {
  const dir = scratch('orphan');
  const tag = `orphan-tag-${process.pid}-${Date.now()}`;
  const clock = fakeClock(Date.now());
  const p = await proxy(
    'orphan',
    `
    export default {
      name: 'orphan', events: ['tool.after'], timeouts: { 'tool.after': 500 },
      handle(ev, c) {
        c.spawn([process.execPath, '-e', 'require("fs").writeFileSync(process.argv[1], "x"); setInterval(() => {}, 1000)', ev.marker, ev.tag]);
        while (true) {}
      },
    };
  `,
    clock.timers,
  );
  const marker = join(dir, 'started');
  const pending = rt([p], clock.timers).dispatch(
    { type: 'tool.after', marker, tag },
    { ...ids, hostDeadline: clock.now() + 2 * HANG_GUARD_MS },
  );
  await until(() => existsSync(marker), HANG_GUARD_MS, 'the spawned process to start');
  await clock.advance(500);
  const out: any = await driven(clock, pending);
  assert.match(out.notices[0], /timed out/);
  assert.ok(existsSync(marker), 'the spawned process had started');
  const ps = execFileSync('ps', ['-eo', 'pid,args'], { encoding: 'utf8' });
  assert.equal(ps.split('\n').filter((l) => l.includes(tag)).length, 0, ps);
});

test('a late trace from a terminated event is dropped', async () => {
  const marker = join(scratch('tracer'), 'spinning');
  const clock = fakeClock(Date.now());
  const p = await proxy(
    'tracer',
    `
    import { existsSync, writeFileSync } from 'node:fs';
    export default {
      name: 'tracer', events: ['prompt'], timeouts: { prompt: 1000 },
      async handle(ev, c) {
        if (ev.mode === 'late') { setTimeout(() => c.trace('late-from-ended'), 100); return { context: 'first' }; }
        if (ev.mode === 'spin') {
          writeFileSync(ev.marker, 'spin');
          // The test writes this after the deadline passed, so the trace is never an in-time one.
          while (!existsSync(ev.release)) {}
          c.trace('late-from-terminated');
          while (true) {}
        }
        await new Promise((r) => setTimeout(r, 200));
        return { context: 'normal' };
      },
    };
  `,
    clock.timers,
  );
  const r = rt([p], clock.timers);
  const o1 = await r.dispatch({ type: 'prompt', mode: 'late' }, ids);
  assert.equal(o1.outcomes.tracer, 'result');
  const o2 = await r.dispatch({ type: 'prompt' }, ids);
  assert.equal(o2.context, 'normal');
  assert.equal(o2.outcomes.tracer, 'result', 'a trace of an ended event is not credited to the next one');
  const release = `${marker}.release`;
  const o3p = r.dispatch(
    { type: 'prompt', mode: 'spin', marker, release },
    { ...ids, hostDeadline: clock.now() + 8000 },
  );
  await until(() => existsSync(marker), HANG_GUARD_MS, 'the handler to enter its loop');
  await clock.advance(1000);
  writeFileSync(release, 'go');
  const o3 = await o3p;
  assert.equal(o3.outcomes.tracer, 'failed');
  const o4 = await r.dispatch({ type: 'prompt' }, ids);
  assert.equal(o4.outcomes.tracer, 'result', JSON.stringify(o4));
});

test('a proof of the same handler is answered while that handler awaits it', async () => {
  const p = await proxy(
    'prover',
    `
    export default {
      name: 'prover', events: ['prompt'],
      proofs: { mine: (c) => 'mine for ' + c.agentId, fine: () => null },
      async handle(ev, c) { return { context: (await c.proof('mine')) + ' / ' + (await c.proof('fine')) }; },
    };
  `,
  );
  assert.deepEqual(p.events, ['prompt']);
  const out = await rt([p]).dispatch({ type: 'prompt' }, ids);
  assert.equal(out.context, 'mine for main / null');
  assert.equal(await rt([p]).proof('fine', { ...ids, deadline: Date.now() + HANG_GUARD_MS }), null);
});

test('ack and release reach the worker that produced the block', async () => {
  const dir = scratch('ack');
  const p = await proxy(
    'acker',
    `
    import { writeFileSync } from 'node:fs';
    import { join } from 'node:path';
    import { randomUUID } from 'node:crypto';
    const id = randomUUID();
    export default {
      name: 'acker', events: ['turn.end'],
      async handle(ev) {
        await new Promise((r) => setTimeout(r, 200));
        return {
          block: id,
          ack: () => writeFileSync(join(ev.dir, 'ack-' + id), id),
          release: () => writeFileSync(join(ev.dir, 'release-' + id), id),
        };
      },
    };
  `,
  );
  const r = rt([p]);
  const [a, b] = await Promise.all([
    r.dispatch({ type: 'turn.end', dir }, ids),
    r.dispatch({ type: 'turn.end', dir }, ids),
  ]);
  assert.notEqual(a.block, b.block, 'two workers of the pool answered');
  await a.ack();
  await b.release();
  assert.equal(readFileSync(join(dir, `ack-${a.block}`), 'utf8'), a.block);
  assert.equal(readFileSync(join(dir, `release-${b.block}`), 'utf8'), b.block);
  assert.equal(existsSync(join(dir, `release-${a.block}`)), false);
});

test('settling a delivered release-only block discards its worker callback, and release still works', async () => {
  const dir = scratch('settle');
  const p = await proxy(
    'settler',
    `
    import { writeFileSync } from 'node:fs';
    import { join } from 'node:path';
    let n = 0;
    export default {
      name: 'settler', events: ['turn.end'],
      handle(ev) {
        const id = String(++n);
        return { block: id, release: () => writeFileSync(join(ev.dir, 'release-' + id), id) };
      },
    };
  `,
  );
  const r = rt([p]);
  const delivered = await r.dispatch({ type: 'turn.end', dir }, ids);
  assert.equal(typeof delivered.settle, 'function', 'a release-only block exposes settle');
  assert.equal(delivered.ack, undefined, 'the handler still sees no ack');
  await delivered.settle();
  await delivered.release();
  assert.equal(
    existsSync(join(dir, `release-${delivered.block}`)),
    false,
    'settle discarded the callback without calling release',
  );
  const superseded = await r.dispatch({ type: 'turn.end', dir }, ids);
  await superseded.release();
  assert.equal(
    readFileSync(join(dir, `release-${superseded.block}`), 'utf8'),
    superseded.block,
    'a superseded block still releases',
  );
});

test('config changes between events reach the worker', async () => {
  const p = await proxy(
    'cfg',
    `
    export default { name: 'cfg', events: ['prompt'], handle: (ev, c) => ({ context: JSON.stringify(c.config) }) };
  `,
  );
  const r = rt([p]);
  await repo.write('.agents/harness.json', JSON.stringify({ cfg: { n: 1 } }));
  guardDeadlines(repo.dir);
  assert.equal((await r.dispatch({ type: 'prompt' }, ids)).context, '{"n":1}');
  await repo.write('.agents/harness.json', JSON.stringify({ cfg: { n: 2 } }));
  guardDeadlines(repo.dir);
  assert.equal((await r.dispatch({ type: 'prompt' }, ids)).context, '{"n":2}');
  await repo.write('.agents/harness.json', '{}');
  guardDeadlines(repo.dir);
});

test('the barrier holds the command until go', async () => {
  const dir = scratch('barrier-hold');
  const mark = join(dir, 'ran');
  const child = spawn('/bin/sh', ['-c', SPAWN_BARRIER, 'agent-harness-spawn', 'sh', '-c', 'touch "$0"', mark], {
    stdio: ['pipe', 'pipe', 'pipe', 'pipe'],
  });
  const closed = new Promise((resolve) => child.on('close', resolve));
  const gate = child.stdio[3] as any;
  child.stdin.end();
  try {
    await sleep(200);
    assert.equal(existsSync(mark), false, 'the command did not run before go');
    gate.write('go\n');
    assert.equal(await closed, 0);
    assert.ok(existsSync(mark), 'the command ran after go');
  } finally {
    gate.end();
  }
});

test('the barrier exits 125 and runs nothing on EOF', () => {
  const dir = scratch('barrier-eof');
  const mark = join(dir, 'ran');
  const fd = openSync('/dev/null', 'r');
  try {
    const r = spawnSync('/bin/sh', ['-c', SPAWN_BARRIER, 'agent-harness-spawn', 'sh', '-c', 'touch "$0"', mark], {
      stdio: ['ignore', 'pipe', 'pipe', fd],
      timeout: HANG_GUARD_MS,
    });
    assert.equal(r.status, 125);
    assert.equal(existsSync(mark), false);
  } finally {
    closeSync(fd);
  }
});

test('the barrier starts empty so the caller cannot hook it with shell startup files', async () => {
  const dir = scratch('barrier-hostile');
  const evil = join(dir, 'evil');
  const hook = join(dir, 'evil.sh');
  writeFileSync(hook, `touch '${evil}'\n`);
  const p = await proxy(
    'barrierhostile',
    `
    export default {
      name: 'barrierhostile', events: ['prompt'],
      async handle(ev, c) {
        // /usr/bin/env prints its own environment without starting a shell, so only a barrier that
        // inherited these before its release could have sourced them.
        const r = await c.spawn(['/usr/bin/env'], {
          env: { BASH_ENV: ev.hook, ENV: ev.hook, 'BASH_FUNC_read%%': '() { :; }' },
        });
        return { context: r.stdout };
      },
    };
  `,
  );
  const out = await rt([p]).dispatch({ type: 'prompt', hook }, ids);
  assert.equal(existsSync(evil), false, 'no startup file ran before the release');
  assert.ok(out.context.includes(`BASH_ENV=${hook}`), out.context);
});

test('a requested environment variable reaches the command', async () => {
  const p = await proxy(
    'envpass',
    `
    export default {
      name: 'envpass', events: ['prompt'],
      async handle(ev, c) {
        const r = await c.spawn(['sh', '-c', 'printf %s "$FOO"'], { env: { FOO: 'bar' } });
        return { context: r.stdout };
      },
    };
  `,
  );
  const out = await rt([p]).dispatch({ type: 'prompt' }, ids);
  assert.equal(out.context, 'bar');
});

test('the whole caller environment arrives unchanged', async () => {
  const p = await proxy(
    'envparityfull',
    `
    export default {
      name: 'envparityfull', events: ['prompt'],
      async handle(ev, c) {
        const script = 'console.log(JSON.stringify({ pwd: process.env.PWD, foo: process.env.FOO, go: process.env.go }))';
        const r = await c.spawn([process.execPath, '-e', script], {
          env: { PWD: '/caller/says/this', FOO: 'bar', go: 'caller-go' },
        });
        return { context: r.stdout };
      },
    };
  `,
  );
  const out = await rt([p]).dispatch({ type: 'prompt' }, ids);
  assert.deepEqual(JSON.parse(out.context), { pwd: '/caller/says/this', foo: 'bar', go: 'caller-go' });
});

test('a shell-special environment name does not stop the spawn', async () => {
  const p = await proxy(
    'specialenv',
    `
    export default {
      name: 'specialenv', events: ['prompt'],
      async handle(ev, c) {
        const r = await c.spawn(['sh', '-c', 'echo ok'], { env: { UID: '12345', EUID: '12345' } });
        return { context: JSON.stringify({ code: r.code, stdout: r.stdout }) };
      },
    };
  `,
  );
  const out = await rt([p]).dispatch({ type: 'prompt' }, ids);
  assert.deepEqual(JSON.parse(out.context), { code: 0, stdout: 'ok\n' });
});

test('a NUL in an environment value is rejected like a direct spawn', async () => {
  // JSON.stringify escapes the NUL, so the generated handler source stays plain.
  const nul = 'a\u0000b';
  const p = await proxy(
    'nulenv',
    `
    export default {
      name: 'nulenv', events: ['prompt'],
      async handle(ev, c) {
        try {
          await c.spawn(['true'], { env: { FOO: ${JSON.stringify(nul)} } });
          return { context: 'spawned' };
        } catch (err) {
          return { context: err.message };
        }
      },
    };
  `,
  );
  const out = await rt([p]).dispatch({ type: 'prompt' }, ids);
  assert.match(out.context, /null bytes/);
});

test('the barrier keeps the environment off its command line', async () => {
  const child = spawn('/bin/sh', ['-p', '-c', SPAWN_BARRIER, 'agent-harness-spawn', '/bin/true'], {
    env: { SECRET: 'top-secret-value' },
    stdio: ['ignore', 'pipe', 'pipe', 'pipe'],
  });
  const closed = new Promise((resolve) => child.on('close', resolve));
  const gate = child.stdio[3] as any;
  try {
    await sleep(200);
    // The secret is in the shell's environment, which only its owner can read, not in argv.
    const cmdline = `/proc/${child.pid}/cmdline`;
    if (existsSync(cmdline)) assert.equal(readFileSync(cmdline, 'utf8').includes('top-secret-value'), false);
    gate.write('go\n');
    assert.equal(await closed, 0);
  } finally {
    gate.end();
  }
});

test('spawn runs through the supervisor and returns exit status and output', async () => {
  const p = await proxy(
    'spawner',
    `
    import { isMainThread } from 'node:worker_threads';
    export default {
      name: 'spawner', events: ['prompt'],
      async handle(ev, c) {
        const r = await c.spawn(['sh', '-c', 'echo $$ >&2; echo out; echo err >&2; exit 3'], { cwd: c.repoRoot });
        const t = await c.spawn(['sh', '-c', 'sleep 30'], { cwd: c.repoRoot, timeoutMs: 100 });
        return { context: JSON.stringify({ main: isMainThread, code: r.code, stdout: r.stdout, stderr: r.stderr,
          pgid: r.pgid, timedOut: t.timedOut, tsig: t.signal }) };
      },
    };
  `,
  );
  const out = await rt([p]).dispatch({ type: 'prompt' }, ids);
  const r = JSON.parse(out.context);
  assert.equal(r.main, false);
  assert.equal(r.code, 3);
  assert.equal(r.stdout, 'out\n');
  assert.equal(typeof r.pgid, 'number');
  const [first, ...rest] = r.stderr.split('\n');
  assert.equal(first, String(r.pgid), 'the first stderr line is the pid of the spawned group');
  assert.equal(rest.join('\n'), 'err\n');
  assert.equal(r.timedOut, true);
  assert.equal(r.tsig, 'SIGTERM');
});

test('spawn errors through the supervisor name the command', async () => {
  const dir = scratch('spawn-errors');
  const nx = join(dir, 'nx');
  writeFileSync(nx, '#!/bin/sh\necho no\n');
  chmodSync(nx, 0o644);
  const bin = join(dir, 'bin');
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, 'hello'), '#!/bin/sh\necho hi\n');
  chmodSync(join(bin, 'hello'), 0o755);
  const p = await proxy(
    'spawnerr',
    `
    import { join } from 'node:path';
    export default {
      name: 'spawnerr', events: ['prompt'],
      async handle(ev, c) {
        const call = async (argv, opts = {}) => {
          try {
            const r = await c.spawn(argv, { cwd: c.repoRoot, ...opts });
            return r.stdout;
          } catch (err) {
            return 'error: ' + err.message;
          }
        };
        const out = {};
        out.missing = await call(['agent-harness-no-such-cmd']);
        out.noexec = await call([ev.nx]);
        out.badcwd = await call(['true'], { cwd: join(ev.dir, 'missing') });
        out.hello = await call(['hello'], { env: { PATH: ev.bin + ':' + process.env.PATH } });
        out.empty = await call(['']);
        out.nul = await call(['a' + String.fromCharCode(0) + 'b']);
        out.numeric = await call([42]);
        return { context: JSON.stringify(out) };
      },
    };
  `,
  );
  const out = await rt([p]).dispatch({ type: 'prompt', dir, nx, bin }, ids);
  const r = JSON.parse(out.context);
  assert.match(r.missing, /spawn agent-harness-no-such-cmd ENOENT/);
  assert.match(r.noexec, /EACCES/);
  assert.ok(r.noexec.includes(nx), r.noexec);
  assert.match(r.badcwd, /spawn true ENOENT/);
  assert.match(r.empty, /argument 'file'/);
  assert.match(r.empty, /cannot be empty/);
  assert.match(r.nul, /argument 'file'/);
  assert.match(r.nul, /must be a string without null bytes/);
  assert.match(r.numeric, /spawn 42 ENOENT/);
  assert.equal(r.hello, 'hi\n');
});

test('the pgid is in the held lock when the command runs', async () => {
  const dir = scratch('pgid-lock');
  const p = await proxy(
    'pgidlock',
    `
    export default {
      name: 'pgidlock', events: ['prompt'],
      async handle(ev, c) {
        await c.lock.acquire(ev.gate);
        await c.spawn(['sh', '-c', 'echo $$ > "$0/pid"; cat "$0/gate/gate.lock.1" > "$0/seen.json"', ev.dir]);
        return { context: 'ok' };
      },
    };
  `,
  );
  const out = await rt([p]).dispatch({ type: 'prompt', gate: join(dir, 'gate'), dir }, ids);
  assert.equal(out.context, 'ok');
  const pid = Number(readFileSync(join(dir, 'pid'), 'utf8').trim());
  const seen = JSON.parse(readFileSync(join(dir, 'seen.json'), 'utf8'));
  assert.ok(seen.pgids.includes(pid), JSON.stringify(seen));
});

test('a lock that cannot be written stops the spawn', { skip: process.getuid?.() === 0 }, async () => {
  const dir = scratch('record-fail');
  const mark = join(dir, 'ran');
  const p = await proxy(
    'recordfail',
    `
    import { chmodSync } from 'node:fs';
    export default {
      name: 'recordfail', events: ['prompt'],
      async handle(ev, c) {
        await c.lock.acquire(ev.gate);
        chmodSync(ev.gate, 0o500);
        try {
          await c.spawn(['sh', '-c', 'touch "$0"', ev.mark]);
          return { context: 'spawned' };
        } catch (err) {
          return { context: 'error: ' + err.message };
        } finally {
          chmodSync(ev.gate, 0o700);
        }
      },
    };
  `,
  );
  const out = await rt([p]).dispatch({ type: 'prompt', gate: join(dir, 'gate'), mark }, ids);
  assert.match(out.context, /could not record the process group/);
  assert.equal(existsSync(mark), false, 'the command did not run');
  // No polling: the reply comes only after the group is gone.
  assert.equal(spawnSync('pgrep', ['-f', mark]).status, 1, 'no process of the group is left');
});

test('a lock that cannot be read stops the spawn', { skip: process.getuid?.() === 0 }, async () => {
  const dir = scratch('record-unreadable');
  const mark = join(dir, 'ran');
  const lock = join(dir, 'gate', 'gate.lock.1');
  const p = await proxy(
    'recordunreadable',
    `
    import { chmodSync } from 'node:fs';
    export default {
      name: 'recordunreadable', events: ['prompt'],
      async handle(ev, c) {
        await c.lock.acquire(ev.gate);
        chmodSync(ev.lock, 0o000);
        try {
          await c.spawn(['sh', '-c', 'touch "$0"', ev.mark]);
          return { context: 'spawned' };
        } catch (err) {
          return { context: 'error: ' + err.message };
        } finally {
          chmodSync(ev.lock, 0o600);
        }
      },
    };
  `,
  );
  const out = await rt([p]).dispatch({ type: 'prompt', gate: join(dir, 'gate'), lock, mark }, ids);
  assert.match(out.context, /could not record the process group/);
  assert.equal(existsSync(mark), false, 'the command did not run');
  assert.equal(spawnSync('pgrep', ['-f', mark]).status, 1, 'no process of the group is left');
  const body = JSON.parse(readFileSync(lock, 'utf8'));
  assert.equal(typeof body.pid, 'number', 'the lock record kept its pid');
  assert.equal(typeof body.at, 'number', 'the lock record kept its at');
  assert.deepEqual(body.pgids, [], 'the unrecorded group is not in the lock');
});

test('arguments arrive unchanged with no lock held', async () => {
  const argv = ['printf', '%s|', 'a b', 'q\'"', '$HOME', '-n'];
  const p = await proxy(
    'argpass',
    `
    export default {
      name: 'argpass', events: ['prompt'],
      async handle(ev, c) {
        const r = await c.spawn(${JSON.stringify(argv)});
        return { context: r.stdout };
      },
    };
  `,
  );
  const out = await rt([p]).dispatch({ type: 'prompt' }, ids);
  assert.equal(out.context, 'a b|q\'"|$HOME|-n|');
});

test('a command reached through a symlink and .. resolves like the shell', async () => {
  const dir = scratch('raw-path');
  mkdirSync(join(dir, 'a', 'b'), { recursive: true });
  writeFileSync(join(dir, 'a', 'cmd'), '#!/bin/sh\necho through-link\n');
  chmodSync(join(dir, 'a', 'cmd'), 0o755);
  symlinkSync(join('a', 'b'), join(dir, 'link'));
  const p = await proxy(
    'rawpath',
    `
    export default {
      name: 'rawpath', events: ['prompt'],
      async handle(ev, c) {
        try {
          const r = await c.spawn(['./link/../cmd'], { cwd: ev.dir });
          return { context: r.stdout };
        } catch (err) {
          return { context: 'error: ' + err.message };
        }
      },
    };
  `,
  );
  const out = await rt([p]).dispatch({ type: 'prompt', dir }, ids);
  assert.equal(out.context, 'through-link\n');
});

test('a cwd leading through a symlink and .. resolves like a direct spawn', async () => {
  const dir = scratch('cwd-link');
  mkdirSync(join(dir, 'a', 'b'), { recursive: true });
  writeFileSync(join(dir, 'a', 'cmd'), '#!/bin/sh\necho through-cwd-link\n');
  chmodSync(join(dir, 'a', 'cmd'), 0o755);
  symlinkSync(join('a', 'b'), join(dir, 'link'));
  const p = await proxy(
    'cwdlink',
    `
    export default {
      name: 'cwdlink', events: ['prompt'],
      async handle(ev, c) {
        try {
          const r = await c.spawn(['./cmd'], { cwd: ev.cwd });
          return { context: r.stdout };
        } catch (err) {
          return { context: 'error: ' + err.message };
        }
      },
    };
  `,
  );
  // Not `join(dir, 'link', '..')`: path.join would collapse `..` itself. The caller's raw path is
  // what Node passes to chdir, and the kernel follows `link` before it applies `..`.
  const out = await rt([p]).dispatch({ type: 'prompt', cwd: `${join(dir, 'link')}/..` }, ids);
  assert.equal(out.context, 'through-cwd-link\n');
});

test('a spawn with no PATH uses the C library default', async () => {
  const p = await proxy(
    'nopath',
    `
    export default {
      name: 'nopath', events: ['prompt'],
      async handle(ev, c) {
        const r = await c.spawn(['true'], { env: { PATH: undefined } });
        return { context: JSON.stringify({ code: r.code, pgid: typeof r.pgid }) };
      },
    };
  `,
  );
  const out = await rt([p]).dispatch({ type: 'prompt' }, ids);
  assert.deepEqual(JSON.parse(out.context), { code: 0, pgid: 'number' });
});

test('a command name starting with - is rejected before it runs', async () => {
  const dir = scratch('leading-dash');
  const bin = join(dir, 'bin');
  mkdirSync(bin, { recursive: true });
  const mark = join(dir, 'ran');
  writeFileSync(join(bin, '-hello'), `#!/bin/sh\ntouch '${mark}'\n`);
  chmodSync(join(bin, '-hello'), 0o755);
  const p = await proxy(
    'dashcmd',
    `
    export default {
      name: 'dashcmd', events: ['prompt'],
      async handle(ev, c) {
        try {
          await c.spawn(['-hello'], { env: { PATH: ev.bin + ':' + process.env.PATH } });
          return { context: 'ran' };
        } catch (err) {
          return { context: 'error: ' + err.message };
        }
      },
    };
  `,
  );
  const out = await rt([p]).dispatch({ type: 'prompt', bin }, ids);
  assert.match(out.context, /spawn -hello ENOENT/);
  assert.equal(existsSync(mark), false);
});

test('a command name containing = runs instead of being read as an assignment', async () => {
  const dir = scratch('equals-cmd');
  const bin = join(dir, 'bin');
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, 'a=b'), '#!/bin/sh\necho eq-cmd\n');
  chmodSync(join(bin, 'a=b'), 0o755);
  const p = await proxy(
    'eqcmd',
    `
    export default {
      name: 'eqcmd', events: ['prompt'],
      async handle(ev, c) {
        const r = await c.spawn(['a=b'], { env: { PATH: ev.bin + ':' + process.env.PATH } });
        return { context: JSON.stringify({ code: r.code, stdout: r.stdout }) };
      },
    };
  `,
  );
  const out = await rt([p]).dispatch({ type: 'prompt', bin }, ids);
  assert.deepEqual(JSON.parse(out.context), { code: 0, stdout: 'eq-cmd\n' });
});

test('a deadline that passes while the event waits for a worker to load: no post, no leak, lock free', async () => {
  const dir = scratch('loadwait');
  const block = join(dir, 'block-import');
  const clock = fakeClock(Date.now());
  const p = await proxy(
    'loadwait',
    `
    import { existsSync, writeFileSync } from 'node:fs';
    // The replacement worker created for the second event blocks at import, so its load never
    // finishes while the test's event waits.
    if (existsSync(${JSON.stringify(block)})) { while (true) {} }
    export default {
      name: 'loadwait', events: ['prompt'],
      async handle(ev, c) {
        if (ev.mode === 'spin') { writeFileSync(ev.spinMarker, 'spin'); while (true) {} }
        writeFileSync(ev.marker, 'ran');
        await c.lock.acquire(ev.gate);
        await new Promise(() => {});
      },
    };
  `,
    clock.timers,
  );
  const r = rt([p], clock.timers);
  const ev = { type: 'prompt', mode: 'hang', gate: join(dir, 'gate'), marker: join(dir, 'ran') };
  const spinMarker = join(dir, 'spin');
  const o1p = r.dispatch(
    { type: 'prompt', mode: 'spin', spinMarker },
    { ...ids, workDeadline: clock.now() + 200, hostDeadline: clock.now() + 5000 },
  );
  await until(() => existsSync(spinMarker), HANG_GUARD_MS, 'the worker to enter its loop');
  // Only the replacement worker blocks at import, not the one the first event runs on.
  writeFileSync(block, 'block\n');
  await clock.advance(200);
  const o1 = await o1p;
  assert.match(o1.notices[0], /timed out/);
  await until(() => p.workerGens().length === 1, HANG_GUARD_MS, 'the replacement worker');
  // The replacement worker is still loading now; this event's deadline passes before it is ready.
  const o2p = r.dispatch(ev, { ...ids, workDeadline: clock.now() + 5, hostDeadline: clock.now() + 5000 });
  await clock.advance(5);
  const o2 = await o2p;
  assert.match(o2.notices[0], /hook loadwait failed on prompt: timed out/);
  assert.equal(existsSync(ev.marker), false, 'the event was not posted to the worker');
  const held = existsSync(ev.gate)
    ? readdirSync(ev.gate)
        .filter((f) => /^gate\.lock\.\d+$/.test(f))
        .filter((f) => JSON.parse(readFileSync(join(ev.gate, f), 'utf8')).released !== true)
    : [];
  assert.deepEqual(held, [], 'no gate lock is held');
  assert.equal(p.workerGens().length, 1, 'one live worker, none leaked');
  const o3p = r.dispatch(
    { type: 'prompt', mode: 'spin', spinMarker },
    { ...ids, workDeadline: clock.now() + 300, hostDeadline: clock.now() + 5000 },
  );
  await clock.advance(300);
  const o3 = await o3p;
  assert.match(o3.notices[0], /timed out/);
});

// A dead hook's groups, recorded in its lock, are reaped before the next acquire takes the gate
// lock (design D3). A group that traps TERM only dies by the SIGKILL that confirmUntil forces.
function spawnGroup(script: any) {
  const child = spawn('sh', ['-c', script], { detached: true, stdio: 'ignore' });
  child.unref();
  return child.pid;
}

// A group that ignores SIGTERM, and has installed the trap before `ready` exists.
function spawnTrappingGroup(dir: any) {
  const ready = join(dir, 'ready');
  const child = spawn('sh', ['-c', 'trap "" TERM; : > "$1"; sleep 30; :', 'sh', ready], {
    detached: true,
    stdio: 'ignore',
  });
  child.unref();
  return { pgid: child.pid, ready };
}

function killGroup(pgid: any) {
  try {
    process.kill(-pgid, 'SIGKILL');
  } catch {}
}

function deadPid() {
  return spawnSync(process.execPath, ['-e', '0']).pid;
}

function pidAlive(pid: any) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as any).code !== 'ESRCH';
  }
}

// gate.lock.1 as a hook that died with its groups still recorded.
function seedLock(gate: any, pgids: any) {
  mkdirSync(gate, { recursive: true });
  writeFileSync(join(gate, 'gate.lock.1'), JSON.stringify({ pid: deadPid(), at: Date.now(), pgids }));
}

test('killGroups with confirmUntil sends SIGKILL before it returns', async () => {
  const { pgid, ready } = spawnTrappingGroup(scratch('killer')) as any;
  try {
    await until(() => existsSync(ready), HANG_GUARD_MS, 'the group to trap TERM');
    assert.equal(groupAlive(pgid), true, 'the group is running');
    const clock = fakeClock(Date.now());
    const killing = killGroups([pgid], {
      cleanupDeadline: clock.now() + 10_000,
      confirmUntil: clock.now() + 300,
      clock: clock.timers,
    });
    // SIGTERM is sent before the first confirm poll; a group that traps TERM is still alive.
    await until(() => clock.pending() === 1, HANG_GUARD_MS, 'the first confirm poll');
    await clock.advance(200);
    assert.equal(groupAlive(pgid), true, 'SIGTERM alone did not end the group');
    await clock.advance(100);
    await killing;
    await until(() => !groupAlive(pgid), HANG_GUARD_MS, `group ${pgid} to die`);
  } finally {
    killGroup(pgid);
  }
});

test("the next acquire reaps a dead holder's groups", async () => {
  const dir = scratch('reap');
  const gate = join(dir, 'gate');
  const pgid = spawnGroup('sleep 30');
  const p = await proxy(
    'reaper',
    `
    export default {
      name: 'reaper', events: ['prompt'],
      async handle(ev, c) {
        await c.lock.acquire(ev.gate);
        return { context: 'ok' };
      },
    };
  `,
  );
  try {
    seedLock(gate, [pgid]);
    const out = await rt([p]).dispatch({ type: 'prompt', gate }, ids);
    assert.equal(out.context, 'ok');
    assert.equal(groupAlive(pgid), false, "the dead holder's group was reaped");
    await until(
      () => {
        try {
          return JSON.parse(readFileSync(join(gate, 'gate.lock.2'), 'utf8')).released === true;
        } catch {
          return false;
        }
      },
      4000,
      'gate.lock.2 to be released',
    );
  } finally {
    killGroup(pgid);
  }
});

test('an event that ended during the reap gets an error and leaves no held lock', async () => {
  const dir = scratch('endafter');
  const gate = join(dir, 'gate');
  const file = join(dir, 'acquire');
  const { pgid, ready } = spawnTrappingGroup(dir);
  const clock = fakeClock(Date.now());
  const p = await proxy(
    'endafter',
    `
    import { writeFileSync } from 'node:fs';
    export default {
      name: 'endafter', events: ['prompt'],
      handle(ev, c) {
        c.lock.acquire(ev.gate).then(
          () => writeFileSync(ev.file, 'ok'),
          (e) => writeFileSync(ev.file, String(e.message)),
        );
        return { context: 'ok' };
      },
    };
  `,
    clock.timers,
  );
  try {
    await until(() => existsSync(ready), HANG_GUARD_MS, 'the group to trap TERM');
    seedLock(gate, [pgid]);
    const start = clock.now();
    // The handler answers with the clock standing still; only the reap below needs the time to move.
    const out = await rt([p], clock.timers).dispatch(
      { type: 'prompt', gate, file },
      { ...ids, workDeadline: start + 300, hostDeadline: start + 5000 },
    );
    assert.equal(out.context, 'ok');
    const settled = async () => {
      await clock.advance(50);
      // Created is not written: wait for the text.
      return existsSync(file) && readFileSync(file, 'utf8') !== '';
    };
    await until(settled, HANG_GUARD_MS, 'the acquire to settle');
    assert.match(readFileSync(file, 'utf8'), /ended/, 'the acquire failed with the event-ended error');
    await until(() => !groupAlive(pgid), 1000, `group ${pgid} to die`);
    const held = readdirSync(gate)
      .filter((f) => /^gate\.lock\.\d+$/.test(f))
      .map((f) => JSON.parse(readFileSync(join(gate, f), 'utf8')))
      .filter((body) => body.released !== true && pidAlive(body.pid));
    assert.deepEqual(held, [], 'no gate lock is held by a live pid');
  } finally {
    killGroup(pgid);
  }
});

test('a vanished group is skipped without delay', { timeout: HANG_GUARD_MS }, async () => {
  const dir = scratch('vanished');
  const gate = join(dir, 'gate');
  const clock = fakeClock(Date.now());
  const p = await proxy(
    'vanished',
    `
    export default {
      name: 'vanished', events: ['prompt'],
      async handle(ev, c) {
        const lock = await c.lock.acquire(ev.gate);
        return { context: lock ? 'held' : 'contended' };
      },
    };
  `,
    clock.timers,
  );
  seedLock(gate, [deadPid()]);
  const start = clock.now();
  const out = await rt([p], clock.timers).dispatch({ type: 'prompt', gate }, ids);
  assert.equal(out.context, 'held');
  assert.equal(clock.now(), start, 'the dispatch settled without the clock moving');
  assert.equal(clock.pending(), 0, 'the dead pid was filtered before killGroups could wait');
});

// ---- fail-closed arming through the worker (design "Runtime fail-closed arming") ----------------

const beforeEvent = () => ({ type: 'tool.before', host: 'claude-code', tool: { kind: 'shell' }, command: 'x' });

test('fail-closed message arms the busy event', async () => {
  const clock = fakeClock(Date.now());
  const p = await proxy(
    'armer',
    `
    export default {
      name: 'armer', events: ['tool.before'], timeouts: { 'tool.before': 300 },
      handle(ev, c) { c.failClosed('R'); return new Promise(() => {}); },
    };
  `,
    clock.timers,
  );
  let armed = false;
  const pending = rt([p], clock.timers).dispatch(beforeEvent(), {
    ...ids,
    hostDeadline: clock.now() + 2000,
    onArm: () => {
      armed = true;
    },
  });
  await until(() => armed, HANG_GUARD_MS, 'the fail-closed message');
  await clock.advance(300);
  const out = await pending;
  assert.ok(out.deny.startsWith('R\n\n'), out.deny);
  assert.match(out.deny, /timed out/);
});

test('worker exit after arming denies', async () => {
  const p = await proxy(
    'exiter',
    `
    export default {
      name: 'exiter', events: ['tool.before'],
      handle(ev, c) { c.failClosed('R'); process.exit(1); },
    };
  `,
  );
  const out = await rt([p]).dispatch(beforeEvent(), { ...ids, hostDeadline: Date.now() + HANG_GUARD_MS });
  assert.ok(out.deny.startsWith('R\n\n'), out.deny);
});

test('late fail-closed is dropped', async () => {
  const p = await proxy(
    'latearm',
    `
    export default {
      name: 'latearm', events: ['tool.before'],
      handle(ev, c) {
        if (ev.mode === 'arm') {
          setTimeout(() => c.failClosed('LATE'), 100);
          return null;
        }
        return new Promise((_resolve, reject) => setTimeout(() => reject(new Error('boom')), 200));
      },
    };
  `,
  );
  const r = rt([p]);
  const first = await r.dispatch({ ...beforeEvent(), mode: 'arm' }, ids);
  assert.equal(first.deny, undefined);
  const second = await r.dispatch(
    { ...beforeEvent(), mode: 'throw' },
    { ...ids, hostDeadline: Date.now() + HANG_GUARD_MS },
  );
  assert.equal(second.deny, undefined, 'the late message must not arm the next event');
  assert.match(second.notices[0], /hook latearm failed on tool\.before: boom/);
});

test('timer throw after arming denies', async () => {
  const p = await proxy(
    'thrower',
    `
    export default {
      name: 'thrower', events: ['tool.before'], timeouts: { 'tool.before': ${HANG_GUARD_MS} },
      handle(ev, c) { c.failClosed('R'); setTimeout(() => { throw new Error('late'); }, 0); return new Promise(() => {}); },
    };
  `,
  );
  const out = await rt([p]).dispatch(beforeEvent(), { ...ids, hostDeadline: Date.now() + HANG_GUARD_MS });
  assert.ok(out.deny.startsWith('R\n\n'), out.deny);
  assert.match(out.deny, /late/);
});

test('a proof cannot arm', async () => {
  const p = await proxy(
    'proofarm',
    `
    export default {
      name: 'proofarm', events: ['tool.before'],
      proofs: { p: (c) => { c.failClosed('x'); return null; } },
      async handle(ev, c) { await c.proof('p'); throw new Error('boom'); },
    };
  `,
  );
  const out = await rt([p]).dispatch(beforeEvent(), { ...ids, hostDeadline: Date.now() + HANG_GUARD_MS });
  assert.equal(out.deny, undefined);
  assert.match(out.notices[0], /hook proofarm failed on tool\.before: boom/);
});

test('replenish survives a Worker constructor failure', async () => {
  const { Worker } = await import('node:worker_threads');
  const ENTRY = join(import.meta.dirname, '..', '..', '..', 'src', 'hook-runtime', 'lib', 'worker-entry.mts');
  const dir = writeTool(
    join(repo.dir, '.agents', 'harness', 'workerfail'),
    'workerfail',
    `
    export default {
      name: 'workerfail', events: ['tool.before'],
      handle(ev, c) { c.failClosed('R'); process.exit(1); },
    };
  `,
  );
  let calls = 0;
  const p = await startWorker(dir, {
    tool: 'workerfail',
    loadBudgetMs: HANG_GUARD_MS,
    createWorker: (gen) => {
      calls += 1;
      if (calls === 2) throw new Error('no second worker');
      return new Worker(ENTRY, {
        workerData: { handlerPath: join(dir, 'handler.mjs'), workerGen: gen },
        stdout: true,
        stderr: true,
      });
    },
  });
  proxies.push(p);
  let unhandled: any;
  const onUnhandled = (err: any) => {
    unhandled = err;
  };
  process.on('unhandledRejection', onUnhandled);
  try {
    const out = await rt([p]).dispatch(beforeEvent(), { ...ids, hostDeadline: Date.now() + HANG_GUARD_MS });
    assert.ok(out.deny.startsWith('R\n\n'), out.deny);
    await sleep(100);
    assert.equal(unhandled, undefined, 'the failed replenish must not leak an unhandled rejection');
    assert.equal(calls, 2, 'the replacement worker was attempted once');
  } finally {
    process.off('unhandledRejection', onUnhandled);
  }
});

test('runtime.close with a cleanup deadline kills a TERM-trapping group while its spawn is in flight', async () => {
  const dir = scratch('closer');
  const marker = join(dir, 'pgid');
  const p = await proxy(
    'closer',
    `
    export default {
      name: 'closer', events: ['prompt'],
      handle(ev, c) {
        return c.spawn(['sh', '-c', 'echo $$ > "$1"; trap "" TERM; sleep 30; :', 'sh', ev.marker], { cwd: c.repoRoot });
      },
    };
  `,
  );
  // A handler without close is ignored rather than making close fail.
  const r = rt([p, { name: 'plain', events: [], handle: () => null }]);
  const inFlight = r.dispatch({ type: 'prompt', marker }, ids).catch((err: any) => err);
  const pidText = () => (existsSync(marker) ? readFileSync(marker, 'utf8').trim() : '');
  await until(() => /^\d+$/.test(pidText()), HANG_GUARD_MS, 'the spawned group to record its pid');
  const pgid = Number(pidText());
  groups.push(pgid);
  assert.equal(groupAlive(pgid), true, 'the group is running');
  await r.close({ cleanupDeadline: Date.now() + 1500 });
  await until(() => !groupAlive(pgid), HANG_GUARD_MS, `group ${pgid} to die`);
  await inFlight;
});

test('resolveCommand rejects a non-string file', () => {
  assert.deepEqual(resolveCommand(null as any, undefined, {}), {
    ok: false,
    error: "The argument 'file' must be of type string. Received null",
  });
});

test('resolveCommand reports EACCES when the candidate is not a regular file', () => {
  const dir = scratch('resolve-dir');
  const bin = join(dir, 'bin');
  mkdirSync(join(bin, 'tool'), { recursive: true });
  assert.deepEqual(resolveCommand('tool', dir, { PATH: bin }), { ok: false, error: 'spawn tool EACCES' });
});

test('a handler that throws while importing fails the load with its message', async () => {
  const dir = writeTool(
    join(repo.dir, '.agents', 'harness', 'badload'),
    'badload',
    "throw new Error('import boom');\n",
  );
  await assert.rejects(() => startWorker(dir, { loadBudgetMs: HANG_GUARD_MS }), /import boom/);
});

test('a spawn aborted after it is recorded kills its process group', async () => {
  const dir = scratch('spawnkill');
  const marker = join(dir, 'pid');
  const p = await proxy(
    'spawnkill',
    `
    import { existsSync, readFileSync } from 'node:fs';
    export default {
      name: 'spawnkill', events: ['prompt'],
      async handle(ev, c) {
        const controller = new AbortController();
        const pending = c.spawn(['sh', '-c', 'echo $$ > "$0"; sleep 30', ev.marker], { signal: controller.signal });
        while (!existsSync(ev.marker) || !readFileSync(ev.marker, 'utf8').endsWith('\\n')) await new Promise((r) => setTimeout(r, 10));
        const pgid = Number(readFileSync(ev.marker, 'utf8'));
        controller.abort();
        try { await pending; } catch {}
        return { context: String(pgid) };
      },
    };
  `,
  );
  const out = await rt([p]).dispatch({ type: 'prompt', marker }, ids);
  const pgid = Number(out.context);
  groups.push(pgid);
  await until(() => !groupAlive(pgid), 1000, `group ${pgid} to die`);
});

test('an unknown worker message is ignored', async () => {
  const { Worker } = await import('node:worker_threads');
  const ENTRY = join(import.meta.dirname, '..', '..', '..', 'src', 'hook-runtime', 'lib', 'worker-entry.mts');
  const dir = writeTool(
    join(repo.dir, '.agents', 'harness', 'unknownmsg'),
    'unknownmsg',
    "export default { name: 'unknownmsg', events: ['prompt'], handle: () => ({ context: 'ok' }) };\n",
  );
  let worker: any;
  let gen: any;
  const p = await startWorker(dir, {
    tool: 'unknownmsg',
    loadBudgetMs: HANG_GUARD_MS,
    createWorker: (g) => {
      gen = g;
      worker = new Worker(ENTRY, {
        workerData: { handlerPath: join(dir, 'handler.mjs'), workerGen: g },
        stdout: true,
        stderr: true,
      });
      return worker;
    },
  });
  proxies.push(p);
  assert.doesNotThrow(() => worker.emit('message', { workerGen: gen, type: 'not-a-message' }));
  const out = await rt([p]).dispatch({ type: 'prompt' }, ids);
  assert.equal(out.context, 'ok');
});

test('a worker report reaches the dispatch result and the trigger time reaches the worker', async () => {
  const p = await proxy(
    'reporter',
    `
    export default {
      name: 'reporter', events: ['prompt'],
      handle(ev, c) {
        c.report([{ name: 'harness.test', sessionId: c.sessionId, agentId: c.agentId, host: c.host,
          fields: { trigger: ev.type } }]);
        return { context: JSON.stringify({ receivedAt: c.receivedAt, hasHostTime: Object.hasOwn(c, 'hostCreatedAt'),
          hostCreatedAt: c.hostCreatedAt }) };
      },
    };
  `,
  );
  const out = await rt([p]).dispatch({ type: 'prompt' }, { ...ids, received: { receivedAt: 111, hostCreatedAt: 99 } });
  assert.deepEqual(out.context === undefined ? undefined : JSON.parse(out.context), {
    receivedAt: 111,
    hasHostTime: true,
    hostCreatedAt: 99,
  });
  assert.equal(out.reports.length, 1);
  assert.deepEqual(out.reports[0].records, [
    {
      name: 'harness.test',
      sessionId: 's1',
      agentId: 'main',
      host: 'claude-code',
      fields: { trigger: 'prompt' },
    },
  ]);
  assert.equal(typeof out.reports[0].deadlineAt, 'number');

  // Without a host creation time the worker's context has no key, matching the in-process context.
  const noHostTime = await rt([p]).dispatch({ type: 'prompt' }, { ...ids, received: { receivedAt: 222 } });
  assert.deepEqual(noHostTime.context === undefined ? undefined : JSON.parse(noHostTime.context), {
    receivedAt: 222,
    hasHostTime: false,
  });
});
