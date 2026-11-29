import { execFileSync, spawn } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

export const ASSETS = {
  hookRuntime: join(root, 'skills', 'agent-harness-hook-runtime', 'assets', 'hook-runtime'),
  verifyGate: join(root, 'skills', 'agent-harness-verify-gate', 'assets', 'verify-gate'),
  hookedRules: join(root, 'skills', 'agent-harness-hooked-rules', 'assets', 'hooked-rules'),
};

export async function tempRepo({ commit = true, files = {} } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'agent-harness-'));
  const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const write = async (rel, text) => {
    const file = join(dir, rel);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, text);
  };
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'Test');
  git('config', 'commit.gpgsign', 'false');
  for (const [rel, text] of Object.entries(files)) await write(rel, text);
  if (commit) {
    await write('README.md', '# test\n');
    git('add', '-A');
    git('commit', '-q', '-m', 'init');
  }
  return { dir, git, write, cleanup: () => rm(dir, { recursive: true, force: true }) };
}

// A linked worktree of `r` on a new branch, in its own temp folder. `cleanup` works even when the
// main repo was removed first.
/** @param {{ dir: string }} r @param {{ branch?: string }} [opts] */
export async function linkedWorktree(r, { branch = 'wt' } = {}) {
  const parent = await mkdtemp(join(tmpdir(), 'agent-harness-wt-'));
  const dir = join(realpathSync(parent), 'wt');
  execFileSync('git', ['worktree', 'add', '-q', '-b', branch, dir], { cwd: r.dir, stdio: ['ignore', 'pipe', 'pipe'] });
  const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const write = async (rel, text) => {
    const file = join(dir, rel);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, text);
  };
  const cleanup = async () => {
    try {
      execFileSync('git', ['worktree', 'remove', '--force', dir], { cwd: r.dir, stdio: 'ignore' });
    } catch {}
    await rm(parent, { recursive: true, force: true });
  };
  return { dir, git, write, cleanup };
}

/** @param {string} script @param {string[]} [args] @param {{ cwd?: string, input?: string, env?: Record<string, string | undefined> }} [opts] */
export function runNode(script, args = [], { cwd, input, env } = {}) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(process.execPath, [script, ...args], {
      cwd,
      env: { ...process.env, ...env },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('error', reject);
    child.on('close', (code) => resolvePromise({ code, stdout, stderr }));
    child.stdin.on('error', () => {});
    child.stdin.end(input ?? '');
  });
}

// A fake OpenCode 2.4.1 server (see fixtures/spike/opencode-plugin.mjs): one session table and one
// event stream fanned out to every registered subscriber, and a ctx per plugin instance. Hooks and
// recorded calls stay per ctx, because the host routes hooks to the instance of the session's folder,
// while one server can serve several instances (one per session folder) as on the real host.
/** @param {{ sessions?: Record<string, unknown>, synthetic?: Function }} [opts] */
export function fakeOpencodeServer({ sessions = {}, synthetic } = {}) {
  const log = { get: [], settled: [] };
  const subscribers = new Set();
  let evtCounter = 0;

  // Events go only to subscribers registered now: no buffering and no replay for a later one.
  const emit = (type, sessionID, data = {}) => {
    const evt = { id: `evt_${++evtCounter}`, created: Date.now(), type, data: { sessionID, ...data } };
    for (const subscriber of subscribers) subscriber.push(evt);
  };

  /** @param {string | null} dir @param {{ get?: Function, worktree?: string }} [opts] */
  const ctx = (dir, { get, worktree } = {}) => {
    const hooks = {};
    const calls = { synthetic: [], get: [], settled: [] };
    // A get override replaces the table lookup for this ctx, but its calls are still recorded and
    // settle whether it resolves or rejects.
    const lookup = async ({ sessionID }) => {
      calls.get.push(sessionID);
      log.get.push(sessionID);
      try {
        if (get) return await get(sessionID, dir);
        if (!Object.hasOwn(sessions, sessionID)) {
          const err = new Error(`session ${sessionID} not found`);
          err.name = 'Session.NotFoundError';
          throw err;
        }
        return sessions[sessionID];
      } finally {
        calls.settled.push(sessionID);
        log.settled.push(sessionID);
      }
    };
    const host = {
      tool: {
        hook: async (name, fn) => {
          hooks[name] = fn;
        },
      },
      session: {
        hook: async (name, fn) => {
          hooks[`session.${name}`] = fn;
        },
        get: lookup,
        synthetic: async (args) => {
          if (synthetic) await synthetic(args);
          calls.synthetic.push(args);
          return {};
        },
      },
      event: {
        /** @param {{ signal?: AbortSignal }} [opts] */
        subscribe: ({ signal } = {}) => {
          const queue = [];
          let wake = null;
          const wakeUp = () => {
            const r = wake;
            wake = null;
            r?.();
          };
          const subscriber = {
            push: (evt) => {
              queue.push(evt);
              wakeUp();
            },
            // Waiting for the next event with none queued: the consumer has taken every event.
            idle: () => queue.length === 0 && wake !== null,
          };
          const remove = () => {
            subscribers.delete(subscriber);
            wakeUp();
          };
          // Registered synchronously, before the generator body runs, so an emit right after setup
          // reaches this instance.
          subscribers.add(subscriber);
          signal?.addEventListener('abort', remove, { once: true });
          return (async function* stream() {
            try {
              while (!signal?.aborted) {
                if (queue.length) {
                  yield queue.shift();
                  continue;
                }
                await new Promise((r) => {
                  wake = r;
                });
                wake = null;
              }
            } finally {
              signal?.removeEventListener('abort', remove);
              subscribers.delete(subscriber);
            }
          })();
        },
      },
    };
    if (typeof dir === 'string') host.location = { directory: dir };
    if (typeof worktree === 'string') host.worktree = worktree;
    return { ctx: host, hooks, calls };
  };

  // True once every subscriber waits for its next event: a plugin that handles each event
  // synchronously in its `for await` loop, as the OpenCode adapter does, has then applied them all.
  // False with no subscriber: a plugin that has not subscribed, or has stopped, applied nothing.
  const applied = () => subscribers.size > 0 && [...subscribers].every((s) => s.idle());

  return { ctx, emit, applied, sessions, calls: log };
}

// A fake OpenCode 2.4.1 plugin ctx (see fixtures/spike/opencode-plugin.mjs) that records hook
// registrations, session lookups and synthetic messages. `emit` feeds the event stream. Unlike the
// shared server, this legacy one-ctx wrapper buffers emits until its first subscriber registers, then
// flushes them in order, as it always has.
/** @param {string | null} dir @param {{ sessions?: Record<string, unknown>, synthetic?: Function }} [opts] */
export function fakeOpencodeCtx(dir, { sessions = {}, synthetic } = {}) {
  const server = fakeOpencodeServer({ sessions, synthetic });
  const f = server.ctx(dir);
  const buffered = [];
  let subscribed = false;
  const emit = (type, sessionID, data) => {
    if (subscribed) return server.emit(type, sessionID, data);
    buffered.push([type, sessionID, data]);
  };
  const subscribe = f.ctx.event.subscribe;
  f.ctx.event.subscribe = (opts) => {
    const stream = subscribe(opts);
    if (!subscribed) {
      subscribed = true;
      for (const args of buffered.splice(0)) server.emit(...args);
    }
    return stream;
  };
  return { ...f, emit };
}

// A fake clock for createRuntime and createOpencodePlugin: `now`, `setTimer` and `clearTimer` share
// one time that moves only when the test moves it, so no result depends on the wall clock.
// `advance(ms)` runs every timer due by then, earliest first, moving `now` to each one's moment.
// `run(promise)` fires the next timer, again and again, until the promise settles, and fails if it
// is still pending with no timer left. Promise callbacks settle before each step: a setImmediate
// callback runs only after the microtask queue is empty.
export function fakeClock(start = 1_000_000) {
  let t = start;
  let seq = 0;
  const timers = new Set();
  const settle = async () => {
    for (let i = 0; i < 3; i++) await new Promise((r) => setImmediate(r));
  };
  const next = () => [...timers].sort((a, b) => a.at - b.at || a.seq - b.seq)[0];
  const fire = (timer) => {
    timers.delete(timer);
    t = Math.max(t, timer.at);
    timer.fn();
  };
  const clock = {
    now: () => t,
    setTimer: (fn, ms) => {
      const timer = { at: t + Math.max(0, ms), seq: ++seq, fn };
      timers.add(timer);
      return timer;
    },
    clearTimer: (timer) => {
      timers.delete(timer);
    },
    pending: () => timers.size,
    async advance(ms) {
      if (!(ms >= 0)) throw new Error(`fake clock: advance(${ms}) would move time backwards`);
      const end = t + ms;
      for (;;) {
        await settle();
        const timer = next();
        if (!timer || timer.at > end) break;
        fire(timer);
      }
      t = end;
      await settle();
    },
    async run(promise) {
      let done = false;
      const watched = promise.finally(() => {
        done = true;
      });
      watched.catch(() => {});
      for (;;) {
        await settle();
        if (done) return watched;
        const timer = next();
        if (!timer) throw new Error('fake clock: the promise is pending and no timer is left');
        fire(timer);
      }
    },
  };
  // Only the time source, for createRuntime and createOpencodePlugin options.
  clock.timers = { now: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer };
  return clock;
}

export async function until(fn, ms = 4000, what = 'condition') {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 5));
  }
  throw new Error(`timed out waiting for ${what}`);
}

// A direct child_process implementation of the supervisor's `context.spawn` (Task 5): same
// arguments and result shape, each child in its own process group (`detached: true`). On abort or
// timeout the group gets SIGTERM, then SIGKILL after 5 s if it is still alive. Rejects on a spawn
// error.
/** @param {string[]} argv @param {{ cwd?: string, env?: Record<string, string | undefined>, timeoutMs?: number, signal?: AbortSignal, maxBytes?: number }} [opts] */
export function directSpawn(argv, { cwd, env, timeoutMs, signal, maxBytes = Infinity } = {}) {
  return new Promise((resolvePromise, reject) => {
    let child;
    try {
      child = spawn(argv[0], argv.slice(1), {
        cwd,
        env: { ...process.env, ...env },
        detached: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (err) {
      reject(err);
      return;
    }
    const out = { stdout: [], stderr: [] };
    const size = { stdout: 0, stderr: 0 };
    let truncated = false;
    const keep = (stream) => (chunk) => {
      out[stream].push(chunk);
      size[stream] += chunk.length;
      while (size[stream] > maxBytes) {
        truncated = true;
        const first = out[stream][0];
        const excess = size[stream] - maxBytes;
        if (first.length <= excess) {
          out[stream].shift();
          size[stream] -= first.length;
        } else {
          out[stream][0] = first.subarray(excess);
          size[stream] -= excess;
        }
      }
    };
    child.stdout.on('data', keep('stdout'));
    child.stderr.on('data', keep('stderr'));
    const pgid = child.pid;
    let timedOut = false;
    let killTimer;
    const kill = () => {
      if (!pgid) return;
      try {
        process.kill(-pgid, 'SIGTERM');
      } catch {}
      killTimer ??= setTimeout(() => {
        try {
          process.kill(-pgid, 'SIGKILL');
        } catch {}
      }, 5000);
      killTimer.unref();
    };
    const timer =
      timeoutMs > 0
        ? setTimeout(() => {
            timedOut = true;
            kill();
          }, timeoutMs)
        : null;
    const onAbort = () => kill();
    if (signal?.aborted) onAbort();
    else signal?.addEventListener('abort', onAbort, { once: true });
    let done = false;
    const finish = () => {
      done = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    };
    child.on('error', (err) => {
      if (done) return;
      finish();
      reject(err);
    });
    child.on('close', (code, sig) => {
      if (done) return;
      finish();
      resolvePromise({
        code,
        signal: sig,
        pgid,
        timedOut,
        truncated,
        stdout: Buffer.concat(out.stdout).toString('utf8'),
        stderr: Buffer.concat(out.stderr).toString('utf8'),
      });
    });
  });
}
