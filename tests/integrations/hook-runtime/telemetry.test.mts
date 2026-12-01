// `harness.versions` end to end (design D2): a local OTLP receiver records what the installed
// runtime posts for a Claude Code session start and for the OpenCode plugin, and a silent, refusing
// or failing receiver never reaches the hook's result. Integration only: it runs the built runtime.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { CLAUDE_EVENTS } from '../../../src/hook-runtime/lib/claude-adapter.mts';
import { installHookRuntime, installTool } from '../../../src/shared/lib/install.mts';
import { ASSETS } from '../../support/assets.mts';
import { fakeOpencodeServer } from '../../support/opencode.mts';
import { runNode, until } from '../../support/process.mts';
import { linkedWorktree, tempDir, tempRepo } from '../../support/temp.mts';
import type { TempDir, TempRepo } from '../../support/temp.mts';

const FIXTURES = join(import.meta.dirname, '..', '..', 'support', 'fixtures');
const RULE_HANDLER = join(FIXTURES, 'session-start-rule');
const SETTINGS = ['.config', 'agent-harness', 'telemetry.json'];
const { main: assetMain, closeAll } = await import(pathToFileURL(join(ASSETS.hookRuntime, 'claude.mjs')).href);
// The shipped plugin entry, wired as OpenCode loads it: the built adapter, not the source module.
const { default: opencodePlugin } = await import(pathToFileURL(join(ASSETS.hookRuntime, 'opencode', 'index.mjs')).href);

const cleanups: (() => Promise<void> | void)[] = [];
after(async () => {
  for (const cleanup of cleanups.reverse()) await cleanup();
  await closeAll({ cleanupDeadline: Date.now() + 1000 });
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function fixture(host: string, name: string, root: string) {
  const file = join(FIXTURES, host, `${name}.json`);
  return JSON.parse(readFileSync(file, 'utf8').replaceAll('/REPO', root));
}

async function runtimeRepo(): Promise<TempRepo> {
  const repo = await tempRepo();
  cleanups.push(repo.cleanup);
  const res = installHookRuntime({ sourceDir: ASSETS.hookRuntime, repoRoot: repo.dir, events: CLAUDE_EVENTS });
  assert.equal(res.code, 0, res.messages.join('\n'));
  return repo;
}

async function homeDir(): Promise<TempDir> {
  const home = await tempDir();
  cleanups.push(home.cleanup);
  return home;
}

function withAddress(home: TempDir, endpoint: string) {
  return home.write(join(...SETTINGS), JSON.stringify({ endpoint }));
}

// ---- receivers ----------------------------------------------------------------------------------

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
  server.closeAllConnections(); // a silent receiver holds a request open; end it
  return new Promise((resolve) => server.close(() => resolve()));
}

/** Answers every request with `status` and records `{path, body}`. */
async function recordingReceiver(status = 200) {
  const requests: { path: string; body: any }[] = [];
  const server = createServer((req, res) => {
    let text = '';
    req.setEncoding('utf8');
    req.on('data', (chunk: string) => (text += chunk));
    req.on('end', () => {
      requests.push({ path: req.url ?? '', body: JSON.parse(text) });
      res.statusCode = status;
      res.end();
    });
  });
  const url = await listen(server);
  return { url, requests, close: () => closeServer(server) };
}

/** Accepts the connection, records the request and never answers. */
async function silentReceiver() {
  let seenAt: number | undefined;
  const requests: { path: string; body: any }[] = [];
  const server = createServer((req) => {
    let text = '';
    req.setEncoding('utf8');
    req.on('data', (chunk: string) => (text += chunk));
    req.on('end', () => requests.push({ path: req.url ?? '', body: JSON.parse(text) }));
  });
  server.on('connection', () => {
    seenAt ??= performance.now();
  });
  const url = await listen(server);
  return { url, requests, seen: () => seenAt, close: () => closeServer(server) };
}

// ---- record helpers -----------------------------------------------------------------------------

function attributeMap(attributes: any[]): Record<string, string> {
  return Object.fromEntries(attributes.map((a) => [a.key, a.value.stringValue ?? a.value.intValue]));
}

/** The attributes of the single log record a POST must carry; `event.version` is the format guard. */
function attributes(body: any): Record<string, string> {
  const records = body.resourceLogs.flatMap((resourceLog: any) =>
    resourceLog.scopeLogs.flatMap((scopeLog: any) => scopeLog.logRecords),
  );
  assert.equal(records.length, 1, 'one log record per POST');
  const attrs = attributeMap(records[0].attributes);
  assert.equal(attrs['event.version'], '1');
  return attrs;
}

const resource = (body: any) => attributeMap(body.resourceLogs[0].resource.attributes);

function expectedTools(repo: string): string {
  const lock = JSON.parse(readFileSync(join(repo, '.agents', 'harness', 'lock.json'), 'utf8'));
  return Object.keys(lock.tools)
    .sort()
    .map((name) => `${name}@${lock.tools[name].version}`)
    .join(',');
}

function shortHash(repo: string, file: string): string {
  return createHash('sha256')
    .update(readFileSync(join(repo, file)))
    .digest('hex')
    .slice(0, 12);
}

// ---- running the hooks --------------------------------------------------------------------------

function runClaude(repo: string, home: string, payload: unknown) {
  return assetMain({ stdin: JSON.stringify(payload), cwd: repo, env: { HOME: home, CLAUDE_PROJECT_DIR: repo } });
}

async function runInstalledClaude(repo: string, home: string, payload: unknown): Promise<void> {
  const out = await runNode(join(repo, '.agents', 'harness', 'hook-runtime', 'claude.mjs'), [], {
    cwd: repo,
    input: JSON.stringify(payload),
    env: { HOME: home, CLAUDE_PROJECT_DIR: repo },
  });
  assert.equal(out.code, 0, out.stderr);
}

// A settings path that is a FIFO with no writer blocks readFileSync forever. Run the built entry in
// a child with a kill timer, so a regression fails the test instead of hanging the suite.
function runInstalledClaudeBounded(
  repo: string,
  home: string,
  payload: unknown,
  timeoutMs = 3000,
): Promise<{ code: number | null; stderr: string; timedOut: boolean }> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [join(repo, '.agents', 'harness', 'hook-runtime', 'claude.mjs')], {
      cwd: repo,
      env: { ...process.env, HOME: home, CLAUDE_PROJECT_DIR: repo },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stderr = '';
    let timedOut = false;
    child.stderr.on('data', (d: Buffer) => (stderr += d));
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, timeoutMs);
    child.on('error', () => {
      clearTimeout(timer);
      resolve({ code: null, stderr, timedOut });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, stderr, timedOut });
    });
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify(payload));
  });
}

/** Creates a FIFO at the settings path; false when the platform has no `mkfifo`. */
function fifoSettings(home: TempDir): boolean {
  const path = join(home.dir, ...SETTINGS);
  mkdirSync(dirname(path), { recursive: true });
  try {
    execFileSync('mkfifo', [path]);
    return true;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw err;
  }
}

// The OpenCode plugin reads `HOME` from `process.env`, so a test sets it for the plugin's lifetime.
async function withHome<T>(home: string, fn: () => Promise<T>): Promise<T> {
  const saved = process.env.HOME;
  process.env.HOME = home;
  try {
    return await fn();
  } finally {
    if (saved === undefined) delete process.env.HOME;
    else process.env.HOME = saved;
  }
}

// ---- Claude Code --------------------------------------------------------------------------------

test('claude: one record', async () => {
  const repo = await runtimeRepo();
  const home = await homeDir();
  const receiver = await recordingReceiver();
  cleanups.push(receiver.close);
  await withAddress(home, receiver.url);
  const payload = fixture('claude', 'SessionStart-startup', repo.dir);
  await runInstalledClaude(repo.dir, home.dir, payload);

  assert.equal(receiver.requests.length, 1);
  const [request] = receiver.requests;
  assert.ok(request);
  assert.equal(request.path, '/v1/logs');
  assert.equal(resource(request.body)['service.name'], 'agent-harness');
  const attrs = attributes(request.body);
  assert.equal(attrs['event.name'], 'harness.versions');
  assert.equal(attrs['session.id'], payload.session_id);
  assert.equal(attrs['agent.id'], 'main');
  assert.equal(attrs['agent.host'], 'claude-code');
  assert.equal(attrs['harness.tools'], expectedTools(repo.dir));
});

test('claude: a worktree delegation sends one record built from the worktree', async () => {
  const repo = await runtimeRepo();
  repo.git('add', '-A');
  repo.git('commit', '-q', '-m', 'install the runtime');
  const worktree = await linkedWorktree(repo);
  cleanups.push(worktree.cleanup);
  await worktree.write('.agents/harness.json', '{"hook-runtime":{}}\n');
  const home = await homeDir();
  const receiver = await recordingReceiver();
  cleanups.push(receiver.close);
  await withAddress(home, receiver.url);
  const payload = fixture('claude', 'SessionStart-startup', worktree.dir);
  await runInstalledClaude(repo.dir, home.dir, payload);

  assert.equal(receiver.requests.length, 1);
  const [request] = receiver.requests;
  assert.ok(request);
  const attrs = attributes(request.body);
  assert.equal(attrs['session.id'], payload.session_id);
  assert.equal(attrs['agent.host'], 'claude-code');
  assert.equal(attrs['harness.config'], shortHash(worktree.dir, '.agents/harness.json'));
});

// ---- OpenCode ------------------------------------------------------------------------------------

test('opencode: one record', async () => {
  const repo = await runtimeRepo();
  const home = await homeDir();
  const receiver = await recordingReceiver();
  cleanups.push(receiver.close);
  await withAddress(home, receiver.url);
  const prompt = fixture('opencode', 'session.prompt', repo.dir);
  const root = prompt.sessionID;
  const server = fakeOpencodeServer({ sessions: { [root]: { id: root } } });
  const f = server.ctx(repo.dir);

  await withHome(home.dir, async () => {
    const dispose = await opencodePlugin.setup(f.ctx);
    try {
      await f.hooks['session.prompt']({ ...prompt });
      await f.hooks['session.prompt']({ ...prompt });
      await until(() => receiver.requests.length === 1, 4000, 'the record');
      await sleep(100);
      assert.equal(receiver.requests.length, 1, 'the later event of the session sends nothing');
    } finally {
      await dispose();
    }
  });

  const [request] = receiver.requests;
  assert.ok(request);
  assert.equal(request.path, '/v1/logs');
  assert.equal(resource(request.body)['service.name'], 'agent-harness');
  const attrs = attributes(request.body);
  assert.equal(attrs['event.name'], 'harness.versions');
  assert.equal(attrs['session.id'], root);
  assert.equal(attrs['agent.id'], 'main');
  assert.equal(attrs['agent.host'], 'opencode');
  assert.equal(attrs['harness.tools'], expectedTools(repo.dir));
  assert.equal(attrs['harness.skills'], undefined);
});

test('opencode: a child session sends nothing', async () => {
  const repo = await runtimeRepo();
  const home = await homeDir();
  const receiver = await recordingReceiver();
  cleanups.push(receiver.close);
  await withAddress(home, receiver.url);
  const prompt = fixture('opencode', 'session.prompt', repo.dir);
  const root = prompt.sessionID;
  const child = 'ses_child5ffe7X3k5Q6cF7eOyd00';
  const server = fakeOpencodeServer({
    sessions: { [root]: { id: root }, [child]: { id: child, parentID: root } },
  });
  const f = server.ctx(repo.dir);

  await withHome(home.dir, async () => {
    const dispose = await opencodePlugin.setup(f.ctx);
    try {
      await f.hooks['session.prompt']({ ...prompt, sessionID: child });
      await sleep(300);
    } finally {
      await dispose();
    }
  });
  assert.deepEqual(receiver.requests, []);
});

test('opencode: a lookup miss corrected to a child sends nothing', async () => {
  const repo = await runtimeRepo();
  const home = await homeDir();
  const receiver = await recordingReceiver();
  cleanups.push(receiver.close);
  await withAddress(home, receiver.url);
  const prompt = fixture('opencode', 'session.prompt', repo.dir);
  const child = 'ses_misschild5ffe7X3k5Q6cF7eOyd';
  const parent = 'ses_missparent5ffe7X3k5Q6cF7eOy';
  let confirmed = false;
  const server = fakeOpencodeServer({ sessions: {} });
  const f = server.ctx(repo.dir, {
    get: async (sessionID: string) => {
      if (sessionID !== child) return { id: sessionID };
      if (!confirmed) throw new Error('the child lookup missed');
      return { id: child, parentID: parent };
    },
  });

  await withHome(home.dir, async () => {
    const dispose = await opencodePlugin.setup(f.ctx);
    try {
      // The first event walks the miss: the provisional (child, main), which must not report.
      await f.hooks['session.prompt']({ ...prompt, sessionID: child });
      // The correction arrives as a seed: the same session is a child now.
      server.emit('session.created', child, { parentID: parent });
      confirmed = true;
      await sleep(300);
    } finally {
      await dispose();
    }
  });
  assert.deepEqual(receiver.requests, []);
});

// ---- a settings path that would block -----------------------------------------------------------

test('claude: a FIFO at the settings path does not block the hook', async (t) => {
  const repo = await runtimeRepo();
  const home = await homeDir();
  if (!fifoSettings(home)) return t.skip('mkfifo is not available');
  const payload = fixture('claude', 'SessionStart-startup', repo.dir);
  const started = performance.now();
  const out = await runInstalledClaudeBounded(repo.dir, home.dir, payload);
  const elapsed = performance.now() - started;
  assert.equal(out.timedOut, false, 'the hook returned instead of blocking on the FIFO');
  assert.equal(out.code, 0, out.stderr);
  assert.ok(elapsed < 3000, `the hook returned in ${Math.round(elapsed)} ms`);
});

test('opencode: a FIFO at the settings path lets the prompt hook finish', async (t) => {
  const repo = await runtimeRepo();
  const home = await homeDir();
  if (!fifoSettings(home)) return t.skip('mkfifo is not available');
  const prompt = fixture('opencode', 'session.prompt', repo.dir);
  const root = prompt.sessionID;
  const server = fakeOpencodeServer({ sessions: { [root]: { id: root } } });
  const f = server.ctx(repo.dir);

  await withHome(home.dir, async () => {
    const dispose = await opencodePlugin.setup(f.ctx);
    try {
      const started = performance.now();
      await f.hooks['session.prompt']({ ...prompt });
      // Let the one-turn-deferred report run too: it must not block on the FIFO either.
      await sleep(100);
      const elapsed = performance.now() - started;
      assert.ok(elapsed < 3000, `the prompt hook and report took ${Math.round(elapsed)} ms`);
    } finally {
      await dispose();
    }
  });
});

// ---- a receiver that never answers --------------------------------------------------------------

test('silent receiver: the hook returns within 1 s of the connection', async () => {
  const repo = await runtimeRepo();
  const bare = await homeDir();
  const home = await homeDir();
  const payload = fixture('claude', 'SessionStart-startup', repo.dir);
  const baseline = await runClaude(repo.dir, bare.dir, payload);
  const silent = await silentReceiver();
  cleanups.push(silent.close);
  await withAddress(home, silent.url);

  const result = await runClaude(repo.dir, home.dir, payload);
  const finished = performance.now();
  const seen = silent.seen();
  assert.ok(seen !== undefined, 'the receiver saw the connection');
  assert.ok(finished - seen < 1000, `the hook returned ${Math.round(finished - seen)} ms after the connection`);
  assert.equal(result.text, baseline.text);
  // The connection above is the send; it reached the receiver with the ordinary record.
  await until(() => silent.requests.length === 1, 4000, 'the silent request');
  const [request] = silent.requests;
  assert.ok(request);
  assert.equal(request.path, '/v1/logs');
  assert.equal(attributes(request.body)['agent.host'], 'claude-code');
});

test('silent receiver with a handler: the handler text reaches the hook unchanged', async () => {
  const repo = await runtimeRepo();
  const installed = installTool({ sourceDir: RULE_HANDLER, repoRoot: repo.dir });
  assert.equal(installed.code, 0, installed.messages.join('\n'));
  const bare = await homeDir();
  const home = await homeDir();
  const payload = fixture('claude', 'SessionStart-startup', repo.dir);
  const baseline = await runClaude(repo.dir, bare.dir, payload);
  assert.match(baseline.text, /rule/);
  const silent = await silentReceiver();
  cleanups.push(silent.close);
  await withAddress(home, silent.url);

  const result = await runClaude(repo.dir, home.dir, payload);
  assert.match(result.text, /rule/);
  assert.equal(result.text, baseline.text);
  // The silent receiver never answers, yet the send reached it and did not annotate the hook.
  await until(() => silent.requests.length === 1, 4000, 'the silent request');
  const [request] = silent.requests;
  assert.ok(request);
  assert.equal(request.path, '/v1/logs');
  assert.equal(attributes(request.body)['agent.host'], 'claude-code');
});

test('silent receiver, opencode: the prompt hook does not wait for the send', async () => {
  const repo = await runtimeRepo();
  const home = await homeDir();
  const silent = await silentReceiver();
  cleanups.push(silent.close);
  await withAddress(home, silent.url);
  const prompt = fixture('opencode', 'session.prompt', repo.dir);
  const root = prompt.sessionID;
  const server = fakeOpencodeServer({ sessions: { [root]: { id: root } } });
  const f = server.ctx(repo.dir);

  await withHome(home.dir, async () => {
    const dispose = await opencodePlugin.setup(f.ctx);
    try {
      const started = performance.now();
      await f.hooks['session.prompt']({ ...prompt });
      const elapsed = performance.now() - started;
      assert.ok(elapsed < 500, `the prompt hook took ${Math.round(elapsed)} ms`);
      // The hook did not wait for the send, but the send still started and reached the receiver.
      await until(() => silent.requests.length === 1, 4000, 'the silent request');
    } finally {
      await dispose();
    }
  });
  const [request] = silent.requests;
  assert.ok(request);
  assert.equal(request.path, '/v1/logs');
  assert.equal(attributes(request.body)['agent.host'], 'opencode');
});

// ---- a receiver that cannot be reached or fails -------------------------------------------------

test('refused connection: the hook keeps its text and adds no notice', async () => {
  const repo = await runtimeRepo();
  const bare = await homeDir();
  const home = await homeDir();
  const payload = fixture('claude', 'SessionStart-startup', repo.dir);
  const baseline = await runClaude(repo.dir, bare.dir, payload);
  const dead = await recordingReceiver();
  const endpoint = dead.url;
  await dead.close();
  await withAddress(home, endpoint);

  const result = await runClaude(repo.dir, home.dir, payload);
  assert.equal(result.text, baseline.text);
});

test('a 500 answer: one request, the same text and no notice', async () => {
  const repo = await runtimeRepo();
  const bare = await homeDir();
  const home = await homeDir();
  const payload = fixture('claude', 'SessionStart-startup', repo.dir);
  const baseline = await runClaude(repo.dir, bare.dir, payload);
  const receiver = await recordingReceiver(500);
  cleanups.push(receiver.close);
  await withAddress(home, receiver.url);

  const result = await runClaude(repo.dir, home.dir, payload);
  assert.equal(receiver.requests.length, 1, 'a failed send is not retried');
  assert.equal(result.text, baseline.text);
  const [request] = receiver.requests;
  assert.ok(request);
  assert.equal(attributes(request.body)['event.name'], 'harness.versions');
});
