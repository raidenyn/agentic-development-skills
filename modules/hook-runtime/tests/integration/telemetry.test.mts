// `harness.versions` end to end (design D2): a local OTLP receiver records what the installed
// runtime posts for a Claude Code session start and for the OpenCode plugin, and a silent, refusing
// or failing receiver never reaches the hook's result. Integration only: it runs the built runtime.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  unlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { CLAUDE_EVENTS } from '../../src/hook-runtime/lib/claude-adapter.mts';
import { opencodeSkillRelease } from '../../src/hook-runtime/lib/opencode-release.mts';
import { createOpencodePlugin } from '../../src/hook-runtime/lib/opencode-adapter.mts';
import { createRuntime } from '../../src/hook-runtime/lib/runtime.mts';
import { installHookRuntime, installTool } from '../../api/lib/install.mts';
import { sessionStatePath } from '../../api/lib/state.mts';
import { ASSETS } from '../../../../tests/support/assets.mts';
import { fakeOpencodeServer } from '../../../../tests/support/opencode.mts';
import { HANG_GUARD_MS, runNode, until, guardDeadlines } from '../../../../tests/support/process.mts';
import { linkedWorktree, tempDir, tempRepo } from '../../../../tests/support/temp.mts';
import type { TempDir, TempRepo } from '../../../../tests/support/temp.mts';
import {
  advance,
  heldClockEnv,
  slowClockEnv,
  stretchChildTimeouts,
  withStretchedTimers,
} from '../../../../tests/support/test-clock.mts';

// This file runs shipped code itself: load must not cut off the 2 s repo-root lookup.
stretchChildTimeouts();

const FIXTURES = join(import.meta.dirname, '..', '..', '..', '..', 'tests', 'support', 'fixtures');
const RULE_HANDLER = join(import.meta.dirname, '..', 'support', 'fixtures', 'session-start-rule');
const REPORT_HANDLER = join(import.meta.dirname, '..', 'support', 'fixtures', 'report-handler');
const BAD_REPORT_HANDLER = join(import.meta.dirname, '..', 'support', 'fixtures', 'bad-report-handler');
const SETTINGS = ['.config', 'agent-harness', 'telemetry.json'];
const CACHE_SKILL = ['.cache', 'opencode', 'skills', 'c1', 'demo', 'SKILL.md'];
// A published skill whose frontmatter stamps the release inside `metadata`, as the publisher writes it.
const STAMPED_SKILL =
  '---\nname: demo-skill\ndescription: A demo skill.\nmetadata:\n  agentic-development-skills-release: "0.9.0"\n---\n# Demo\n';
// The shipped plugin entry, wired as OpenCode loads it: the built adapter, not the source module.
const { default: opencodePlugin } = await import(pathToFileURL(join(ASSETS.hookRuntime, 'opencode', 'index.mjs')).href);

const cleanups: (() => Promise<void> | void)[] = [];
after(async () => {
  for (const cleanup of cleanups.reverse()) await cleanup();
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
  guardDeadlines(repo.dir);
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

/** Accepts the connection, records the request and never answers; `closed` is when the client hung up. */
async function silentReceiver() {
  let seenAt: number | undefined;
  let closedAt: number | undefined;
  const requests: { path: string; body: any }[] = [];
  const server = createServer((req) => {
    let text = '';
    req.setEncoding('utf8');
    req.on('data', (chunk: string) => (text += chunk));
    req.on('end', () => requests.push({ path: req.url ?? '', body: JSON.parse(text) }));
    req.socket.on('close', () => {
      closedAt ??= Date.now();
    });
  });
  server.on('connection', () => {
    seenAt ??= performance.now();
  });
  const url = await listen(server);
  return {
    url,
    requests,
    seen: () => seenAt,
    closed: () => closedAt,
    close: () => closeServer(server),
  };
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

// The built entry as the host runs it, on the slow clock unless the test gives another.
async function runClaude(
  repo: string,
  home: string,
  payload: unknown,
  clock: Record<string, string> = slowClockEnv(),
): Promise<{ text: string }> {
  const out = await runNode(join(ASSETS.hookRuntime, 'claude.mjs'), [], {
    cwd: repo,
    input: JSON.stringify(payload),
    env: {
      HOME: home,
      CLAUDE_PROJECT_DIR: repo,
      ...clock,
    },
  });
  assert.equal(out.code, 0, out.stderr);
  return { text: out.stdout };
}

async function runInstalledClaude(repo: string, home: string, payload: unknown): Promise<void> {
  const out = await runNode(join(repo, '.agents', 'harness', 'hook-runtime', 'claude.mjs'), [], {
    cwd: repo,
    input: JSON.stringify(payload),
    env: { HOME: home, CLAUDE_PROJECT_DIR: repo, ...slowClockEnv() },
  });
  assert.equal(out.code, 0, out.stderr);
}

// A child with a parent-enforced kill timer: a regression that blocks the child fails the test
// instead of hanging the suite.
function runBounded(
  argv: string[],
  {
    cwd,
    env,
    input,
    timeoutMs = HANG_GUARD_MS,
  }: { cwd?: string; env?: NodeJS.ProcessEnv; input?: string; timeoutMs?: number } = {},
): Promise<{ code: number | null; stderr: string; timedOut: boolean }> {
  return new Promise((resolve) => {
    const child = spawn(argv[0] as string, argv.slice(1), { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] });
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
    child.stdin.end(input ?? '');
  });
}

// A settings path that is a FIFO with no writer blocks readFileSync forever: run the built entry in
// a child so the kill timer above catches it.
function runInstalledClaudeBounded(
  repo: string,
  home: string,
  payload: unknown,
  timeoutMs = HANG_GUARD_MS,
): Promise<{ code: number | null; stderr: string; timedOut: boolean }> {
  return runBounded([process.execPath, join(repo, '.agents', 'harness', 'hook-runtime', 'claude.mjs')], {
    cwd: repo,
    env: { ...process.env, HOME: home, CLAUDE_PROJECT_DIR: repo, ...slowClockEnv() },
    input: JSON.stringify(payload),
    timeoutMs,
  });
}

// A source adapter over one in-process handler, for tests that must hold a startup handler pending.
function sourcePlugin(handler: any) {
  return createOpencodePlugin({
    runtimeFactory: async ({ repoRoot, host }) => createRuntime({ repoRoot, host, handlers: [handler] }),
  });
}

/** Creates a FIFO at `path`, and its folder; false when the platform has no `mkfifo`. */
function mkfifo(path: string): boolean {
  mkdirSync(dirname(path), { recursive: true });
  try {
    execFileSync('mkfifo', [path]);
    return true;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw err;
  }
}

/** Creates a FIFO at the settings path; false when the platform has no `mkfifo`. */
function fifoSettings(home: TempDir): boolean {
  return mkfifo(join(home.dir, ...SETTINGS));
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

// The report reads `process.env` after a yield, so a test keeps these set for the whole case,
// including the wait for the posted record; restoring one early would read the developer's folder.
async function withEnv<T>(vars: Record<string, string>, fn: () => Promise<T>): Promise<T> {
  const saved = Object.keys(vars).map((key): [string, string | undefined] => [key, process.env[key]]);
  Object.assign(process.env, vars);
  try {
    return await fn();
  } finally {
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

// An in-process OpenCode case with its own home and an empty-ish cache of its own: the report must
// never fall through to the developer's real cache at `$XDG_CACHE_HOME` from the test preload.
function withOpencodeHome<T>(home: string, fn: () => Promise<T>): Promise<T> {
  return withHome(home, () => withEnv({ XDG_CACHE_HOME: join(home, '.cache') }, fn));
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

// ---- handler reports after delivery (design D3a) -------------------------------------------------

/** The one request carrying a `harness.test` record, once it arrived. */
function reportRequest(requests: { path: string; body: any }[]) {
  return requests.find((r) => attributes(r.body)['event.name'] === 'harness.test');
}

test('claude: a handler report reaches the receiver after the hook exits', async () => {
  const repo = await runtimeRepo();
  const installed = installTool({ sourceDir: REPORT_HANDLER, repoRoot: repo.dir });
  assert.equal(installed.code, 0, installed.messages.join('\n'));
  const home = await homeDir();
  const receiver = await recordingReceiver();
  cleanups.push(receiver.close);
  await withAddress(home, receiver.url);

  // A turn end leaves the handler its whole 30 min host window, unlike SessionStart's ~3 s.
  const payload = fixture('claude', 'Stop', repo.dir);
  await runInstalledClaude(repo.dir, home.dir, payload);
  await until(() => reportRequest(receiver.requests) !== undefined, HANG_GUARD_MS, 'the handler report');

  const request = reportRequest(receiver.requests);
  assert.ok(request);
  assert.equal(request.path, '/v1/logs');
  const attrs = attributes(request.body);
  assert.equal(attrs['session.id'], payload.session_id);
  assert.equal(attrs['agent.id'], 'main');
  assert.equal(attrs['agent.host'], 'claude-code');
  assert.equal(attrs.trigger, 'turn.end');
});

test('claude: a malformed record does not lose another handler’s record', async () => {
  const repo = await runtimeRepo();
  for (const sourceDir of [REPORT_HANDLER, BAD_REPORT_HANDLER]) {
    const installed = installTool({ sourceDir, repoRoot: repo.dir });
    assert.equal(installed.code, 0, installed.messages.join('\n'));
  }
  const home = await homeDir();
  const receiver = await recordingReceiver();
  cleanups.push(receiver.close);
  await withAddress(home, receiver.url);

  const payload = fixture('claude', 'Stop', repo.dir);
  await runInstalledClaude(repo.dir, home.dir, payload);
  await until(() => reportRequest(receiver.requests) !== undefined, HANG_GUARD_MS, 'the good report');

  // The malformed record was dropped instead of poisoning the batch: no request carries it, and the
  // other handler's record still arrives.
  assert.equal(
    receiver.requests.some((r) => attributes(r.body)['event.name'] === 'harness.bad'),
    false,
    'the malformed record was dropped',
  );
  const badRan = join(
    sessionStatePath({
      repoRoot: repo.dir,
      tool: 'bad-report-fixture',
      host: 'claude-code',
      sessionId: payload.session_id,
    }),
    'ran',
  );
  assert.equal(existsSync(badRan), true, 'the bad handler ran and wrote its marker');
  const request = reportRequest(receiver.requests);
  assert.ok(request);
  const attrs = attributes(request.body);
  assert.equal(attrs['event.name'], 'harness.test');
  assert.equal(attrs.trigger, 'turn.end');
});

test('claude: a delegated handler report is sent by the delegating entry', async () => {
  const repo = await runtimeRepo();
  const installed = installTool({ sourceDir: REPORT_HANDLER, repoRoot: repo.dir });
  assert.equal(installed.code, 0, installed.messages.join('\n'));
  repo.git('add', '-A');
  repo.git('commit', '-q', '-m', 'install the runtime and the reporter');
  const worktree = await linkedWorktree(repo);
  cleanups.push(worktree.cleanup);
  const home = await homeDir();
  const receiver = await recordingReceiver();
  cleanups.push(receiver.close);
  await withAddress(home, receiver.url);

  const payload = fixture('claude', 'Stop', worktree.dir);
  await runInstalledClaude(repo.dir, home.dir, payload);
  await until(() => reportRequest(receiver.requests) !== undefined, HANG_GUARD_MS, 'the delegated report');

  const request = reportRequest(receiver.requests);
  assert.ok(request);
  const attrs = attributes(request.body);
  assert.equal(attrs['session.id'], payload.session_id);
  assert.equal(attrs['agent.host'], 'claude-code');
});

test('claude: a directory at the settings path makes no request and no hang', async () => {
  const repo = await runtimeRepo();
  const installed = installTool({ sourceDir: REPORT_HANDLER, repoRoot: repo.dir });
  assert.equal(installed.code, 0, installed.messages.join('\n'));
  const home = await homeDir();
  // A directory where the settings file belongs: readEndpoint must answer null, not block or throw.
  mkdirSync(join(home.dir, ...SETTINGS), { recursive: true });
  const payload = fixture('claude', 'SessionStart-startup', repo.dir);
  const out = await runInstalledClaudeBounded(repo.dir, home.dir, payload);
  assert.equal(out.timedOut, false, 'the hook returned instead of blocking on the settings path');
  assert.equal(out.code, 0, out.stderr);
});

test('claude: a FIFO at the settings path makes no request and no hang', async (t) => {
  if (process.platform === 'win32') return t.skip('mkfifo is not available');
  const repo = await runtimeRepo();
  const installed = installTool({ sourceDir: REPORT_HANDLER, repoRoot: repo.dir });
  assert.equal(installed.code, 0, installed.messages.join('\n'));
  const home = await homeDir();
  if (!fifoSettings(home)) return t.skip('mkfifo is not available');
  const payload = fixture('claude', 'SessionStart-startup', repo.dir);
  // A blocking read here would hang the hook after it wrote its output; the kill timer catches it.
  const out = await runInstalledClaudeBounded(repo.dir, home.dir, payload);
  assert.equal(out.timedOut, false, 'the hook returned instead of blocking on the FIFO');
  assert.equal(out.code, 0, out.stderr);
});

// ---- Claude Code usage ---------------------------------------------------------------------------

const usageLine = (id: string): string =>
  `${JSON.stringify({
    type: 'assistant',
    timestamp: '2026-12-30T10:00:00.000Z',
    message: { id, model: 'example-model', usage: { input_tokens: 1, output_tokens: 2 } },
  })}\n`;

async function transcriptFile(...ids: string[]): Promise<string> {
  const dir = await homeDir();
  await dir.write('transcript.jsonl', ids.map(usageLine).join(''));
  return join(dir.dir, 'transcript.jsonl');
}

async function usageSetup(receiving = true) {
  const repo = await runtimeRepo();
  const home = await homeDir();
  const receiver = await recordingReceiver();
  cleanups.push(receiver.close);
  if (receiving) await withAddress(home, receiver.url);
  return { repo, home, receiver };
}

const usageRequest = (requests: { path: string; body: any }[]) =>
  requests.find((r) => attributes(r.body)['event.name'] === 'harness.usage');

const ledgerFile = (repo: string, session: string, file: string) =>
  join(repo, '.git', 'agent-harness', 'usage', `claude-code-${session}`, file);

const ledgerLines = (file: string) => readFileSync(file, 'utf8').trim().split('\n');

test('claude: usage of a root turn reaches the ledger and the receiver', async () => {
  const { repo, home, receiver } = await usageSetup();
  const payload = { ...fixture('claude', 'Stop', repo.dir), transcript_path: await transcriptFile('m1', 'm2') };
  await runInstalledClaude(repo.dir, home.dir, payload);
  await until(() => usageRequest(receiver.requests) !== undefined, HANG_GUARD_MS, 'the usage record');

  const attrs = attributes(usageRequest(receiver.requests)?.body);
  assert.equal(attrs.responses, '2');
  assert.equal(attrs['session.id'], payload.session_id);
  assert.equal(attrs['agent.id'], 'main');
  assert.equal(ledgerLines(ledgerFile(repo.dir, payload.session_id, 'main.jsonl')).length, 2);
});

test('claude: more usage records than one send holds all reach the receiver', async () => {
  const { repo, home, receiver } = await usageSetup();
  const dir = await homeDir();
  await dir.write('S.jsonl', usageLine('m0'));
  for (let i = 0; i < 40; i++) await dir.write(`S/subagents/agent-s${i}.jsonl`, usageLine(`n${i}`));
  const payload = { ...fixture('claude', 'Stop', repo.dir), transcript_path: join(dir.dir, 'S.jsonl') };
  const sent = () => receiver.requests.flatMap((r) => r.body.resourceLogs[0].scopeLogs[0].logRecords).length;
  await runInstalledClaude(repo.dir, home.dir, payload);
  await until(() => sent() === 41, HANG_GUARD_MS, 'every usage record');
});

test('claude: a subagent’s usage names the root session', async () => {
  const { repo, home, receiver } = await usageSetup();
  const transcript = await transcriptFile('m3');
  const payload = { ...fixture('claude', 'SubagentStop-agent', repo.dir), agent_transcript_path: transcript };
  await runInstalledClaude(repo.dir, home.dir, payload);
  await until(() => usageRequest(receiver.requests) !== undefined, HANG_GUARD_MS, 'the usage record');

  const attrs = attributes(usageRequest(receiver.requests)?.body);
  assert.equal(attrs['session.id'], payload.session_id);
  assert.equal(attrs['agent.id'], payload.agent_id);
  assert.equal(ledgerLines(ledgerFile(repo.dir, payload.session_id, `${payload.agent_id}.jsonl`)).length, 1);
});

test('claude: an unwritable ledger sends nothing and keeps the output', async () => {
  const { repo, home, receiver } = await usageSetup();
  const installed = installTool({ sourceDir: REPORT_HANDLER, repoRoot: repo.dir });
  assert.equal(installed.code, 0, installed.messages.join('\n'));
  const plain = fixture('claude', 'Stop', repo.dir);
  const before = await runClaude(repo.dir, home.dir, plain);
  await until(() => reportRequest(receiver.requests) !== undefined, HANG_GUARD_MS, 'the first report');
  receiver.requests.length = 0;
  await repo.write('.git/agent-harness/usage', 'a file');

  const out = await runClaude(repo.dir, home.dir, { ...plain, transcript_path: await transcriptFile('m1') });
  await until(() => reportRequest(receiver.requests) !== undefined, HANG_GUARD_MS, 'the handler report');

  assert.equal(out.text, before.text);
  assert.equal(usageRequest(receiver.requests), undefined);
});

test('claude: no endpoint still writes the ledger', async () => {
  const { repo, home, receiver } = await usageSetup(false);
  const payload = { ...fixture('claude', 'Stop', repo.dir), transcript_path: await transcriptFile('m1') };
  await runInstalledClaude(repo.dir, home.dir, payload);
  assert.equal(ledgerLines(ledgerFile(repo.dir, payload.session_id, 'main.jsonl')).length, 1);
  assert.equal(receiver.requests.length, 0);
});

test('claude: a worktree delegation records in the common git dir', async () => {
  const { repo, home } = await usageSetup();
  repo.git('add', '-A');
  repo.git('commit', '-q', '-m', 'install the runtime');
  const worktree = await linkedWorktree(repo);
  cleanups.push(worktree.cleanup);
  const payload = { ...fixture('claude', 'Stop', worktree.dir), transcript_path: await transcriptFile('m1') };
  await runInstalledClaude(repo.dir, home.dir, payload);

  const session = JSON.parse(readFileSync(ledgerFile(repo.dir, payload.session_id, 'session.json'), 'utf8'));
  assert.equal(session.worktree, realpathSync(worktree.dir));
});

// ---- old usage ledgers ---------------------------------------------------------------------------

async function oldLedger(repo: string, session: string): Promise<string> {
  const folder = join(repo, '.git', 'agent-harness', 'usage', `claude-code-${session}`);
  mkdirSync(folder, { recursive: true });
  const file = join(folder, 'main.jsonl');
  writeFileSync(file, '');
  const at = new Date(Date.now() - 200 * 24 * 3600 * 1000);
  utimesSync(file, at, at);
  return folder;
}

test('claude: a root session start deletes old usage ledgers, but not after a compaction or for a subagent', async () => {
  const { repo, home } = await usageSetup();
  const old = await oldLedger(repo.dir, 'long-ago');
  const startup = fixture('claude', 'SessionStart-startup', repo.dir);
  const own = await oldLedger(repo.dir, startup.session_id);

  await runInstalledClaude(repo.dir, home.dir, fixture('claude', 'SessionStart-compact', repo.dir));
  assert.equal(existsSync(old), true);
  await runInstalledClaude(repo.dir, home.dir, { ...startup, agent_id: 'a1' });
  assert.equal(existsSync(old), true);
  await runInstalledClaude(repo.dir, home.dir, startup);
  assert.equal(existsSync(old), false);
  assert.equal(existsSync(own), true);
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

  await withOpencodeHome(home.dir, async () => {
    const dispose = await withStretchedTimers(() => opencodePlugin.setup(f.ctx));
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

test('opencode: a stamped cache sends harness.skills', async () => {
  const repo = await runtimeRepo();
  const home = await homeDir();
  const receiver = await recordingReceiver();
  cleanups.push(receiver.close);
  await withAddress(home, receiver.url);
  await home.write(join(...CACHE_SKILL), STAMPED_SKILL);
  const prompt = fixture('opencode', 'session.prompt', repo.dir);
  const root = prompt.sessionID;
  const server = fakeOpencodeServer({ sessions: { [root]: { id: root } } });
  const f = server.ctx(repo.dir);

  await withOpencodeHome(home.dir, async () => {
    const dispose = await withStretchedTimers(() => opencodePlugin.setup(f.ctx));
    try {
      await f.hooks['session.prompt']({ ...prompt });
      await until(() => receiver.requests.length === 1, 4000, 'the record');
    } finally {
      await dispose();
    }
  });

  const [request] = receiver.requests;
  assert.ok(request);
  const attrs = attributes(request.body);
  assert.equal(attrs['agent.host'], 'opencode');
  assert.equal(attrs['harness.skills'], '0.9.0');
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

  await withOpencodeHome(home.dir, async () => {
    const dispose = await withStretchedTimers(() => opencodePlugin.setup(f.ctx));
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
  const parent = 'ses_missparent5ffe7X3k5Q6cF7eOJy';
  let confirmed = false;
  const seen: { type: string; sessionId: string; agentId: string }[] = [];
  const handler = {
    name: 'record',
    events: ['session.start', 'prompt'],
    handle: (e: any, c: any) => {
      seen.push({ type: e.type, sessionId: c.sessionId, agentId: c.agentId });
      return null;
    },
  };
  const server = fakeOpencodeServer({ sessions: {} });
  const f = server.ctx(repo.dir, {
    get: async (sessionID: string) => {
      if (sessionID !== child) return { id: sessionID };
      if (!confirmed) throw new Error('the child lookup missed');
      return { id: child, parentID: parent };
    },
  });

  await withOpencodeHome(home.dir, async () => {
    const dispose = await sourcePlugin(handler).setup(f.ctx);
    try {
      // The prompt resolves on the provisional identity: the lookup is still a miss and the startup
      // handler ran as (child, main). The correction only arrives afterwards.
      await f.hooks['session.prompt']({ ...prompt, sessionID: child });
      assert.equal(confirmed, false, 'the prompt resolved while the lookup was still a miss');
      assert.deepEqual(
        seen.map((s) => [s.type, s.sessionId, s.agentId]),
        [
          ['session.start', child, 'main'],
          ['prompt', child, 'main'],
        ],
        'the provisional startup ran before the correction',
      );
      // The seed confirms the same session as a child and drops the provisional identity.
      server.emit('session.created', child, { parentID: parent, location: { directory: repo.dir } });
      confirmed = true;
      await sleep(100);
      assert.deepEqual(receiver.requests, [], 'the correction sends nothing');
    } finally {
      await dispose();
    }
  });
});

test('opencode: a seed confirming a root during startup sends one record', async () => {
  const repo = await runtimeRepo();
  const home = await homeDir();
  const receiver = await recordingReceiver();
  cleanups.push(receiver.close);
  await withAddress(home, receiver.url);
  const prompt = fixture('opencode', 'session.prompt', repo.dir);
  const root = 'ses_seedroot5ffe7X3k5Q6cF7eOyd0';
  let confirmed = false;
  let started!: () => void;
  const startup = new Promise<void>((resolve) => (started = resolve));
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const handler = {
    name: 'hold',
    events: ['session.start'],
    handle: async () => {
      started();
      await gate;
      return null;
    },
  };
  const server = fakeOpencodeServer({ sessions: {} });
  const f = server.ctx(repo.dir, {
    get: async (sessionID: string) => {
      if (sessionID !== root) return { id: sessionID };
      if (!confirmed) throw new Error('the root lookup missed');
      return { id: root };
    },
  });

  await withOpencodeHome(home.dir, async () => {
    const dispose = await sourcePlugin(handler).setup(f.ctx);
    try {
      const call = f.hooks['session.prompt']({ ...prompt, sessionID: root });
      await startup; // the startup handler is pending on the provisional miss
      assert.equal(confirmed, false, 'the startup runs while the lookup is still a miss');
      // The folder-bearing seed settles the record as a root and drops the provisional identity.
      confirmed = true;
      server.emit('session.created', root, { location: { directory: repo.dir } });
      await sleep(50);
      release();
      await call;
      await until(() => receiver.requests.length === 1, 4000, 'one record');
      await sleep(100);
      assert.equal(receiver.requests.length, 1, 'the root reports exactly once');
    } finally {
      await dispose();
    }
  });

  const [request] = receiver.requests;
  assert.ok(request);
  const attrs = attributes(request.body);
  assert.equal(attrs['session.id'], root);
  assert.equal(attrs['agent.id'], 'main');
  assert.equal(attrs['agent.host'], 'opencode');
});

// ---- a settings path that would block -----------------------------------------------------------

test('claude: a FIFO at the settings path does not block the hook', async (t) => {
  const repo = await runtimeRepo();
  const home = await homeDir();
  if (!fifoSettings(home)) return t.skip('mkfifo is not available');
  const payload = fixture('claude', 'SessionStart-startup', repo.dir);
  const out = await runInstalledClaudeBounded(repo.dir, home.dir, payload);
  assert.equal(out.timedOut, false, 'the hook returned instead of blocking on the FIFO');
  assert.equal(out.code, 0, out.stderr);
});

test('opencode: a FIFO at the settings path lets the prompt hook finish', async (t) => {
  const repo = await runtimeRepo();
  const home = await homeDir();
  if (!fifoSettings(home)) return t.skip('mkfifo is not available');
  const marker = join(home.dir, 'opencode-fifo-done');
  const script = join(home.dir, 'opencode-fifo-child.mts');
  const sid = 'ses_fifochild5ffe7X3k5Q6cF7eOyd';
  const support = pathToFileURL(
    join(import.meta.dirname, '..', '..', '..', '..', 'tests', 'support', 'opencode.mts'),
  ).href;
  const plugin = pathToFileURL(join(ASSETS.hookRuntime, 'opencode', 'index.mjs')).href;
  await home.write(
    'opencode-fifo-child.mts',
    [
      "import { writeFileSync } from 'node:fs';",
      "import { pathToFileURL } from 'node:url';",
      `import { fakeOpencodeServer } from ${JSON.stringify(support)};`,
      `const { default: plugin } = await import(${JSON.stringify(plugin)});`,
      `const sid = ${JSON.stringify(sid)};`,
      `const server = fakeOpencodeServer({ sessions: { [sid]: { id: sid } } });`,
      `const f = server.ctx(${JSON.stringify(repo.dir)});`,
      'const dispose = await plugin.setup(f.ctx);',
      "await f.hooks['session.prompt']({ sessionID: sid, prompt: { text: 'x' } });",
      'await new Promise((resolve) => setTimeout(resolve, 100));',
      'await dispose();',
      `writeFileSync(${JSON.stringify(marker)}, 'ok');`,
      '',
    ].join('\n'),
  );

  const out = await runBounded([process.execPath, '--disable-warning=ExperimentalWarning', script], {
    cwd: repo.dir,
    env: { ...process.env, ...slowClockEnv(), HOME: home.dir, XDG_CACHE_HOME: join(home.dir, '.cache') },
  });
  assert.equal(out.timedOut, false, 'the child returned instead of blocking on the FIFO');
  assert.equal(out.code, 0, out.stderr);
  assert.equal(existsSync(marker), true, 'the prompt hook resolved and wrote the marker');
});

// A skill file that is a FIFO would block the report's read forever: run it in a child so the kill
// timer above catches a regression. On the slow clock the send keeps the child alive until the record lands.
test('opencode: a FIFO SKILL.md does not block the report', async (t) => {
  const repo = await runtimeRepo();
  const home = await homeDir();
  const receiver = await recordingReceiver();
  cleanups.push(receiver.close);
  await withAddress(home, receiver.url);
  await home.write(join(...CACHE_SKILL), STAMPED_SKILL);
  if (!mkfifo(join(home.dir, '.cache', 'opencode', 'skills', 'c1', 'fifo', 'SKILL.md'))) {
    return t.skip('mkfifo is not available');
  }
  const script = join(home.dir, 'opencode-skill-fifo-child.mts');
  const sid = 'ses_skillfifo5ffe7X3k5Q6cF7eOyd';
  const support = pathToFileURL(
    join(import.meta.dirname, '..', '..', '..', '..', 'tests', 'support', 'opencode.mts'),
  ).href;
  const plugin = pathToFileURL(join(ASSETS.hookRuntime, 'opencode', 'index.mjs')).href;
  await home.write(
    'opencode-skill-fifo-child.mts',
    [
      `import { fakeOpencodeServer } from ${JSON.stringify(support)};`,
      `const { default: plugin } = await import(${JSON.stringify(plugin)});`,
      `const sid = ${JSON.stringify(sid)};`,
      `const server = fakeOpencodeServer({ sessions: { [sid]: { id: sid } } });`,
      `const f = server.ctx(${JSON.stringify(repo.dir)});`,
      'const dispose = await plugin.setup(f.ctx);',
      "await f.hooks['session.prompt']({ sessionID: sid, prompt: { text: 'x' } });",
      'await dispose();',
      '',
    ].join('\n'),
  );

  const out = await runBounded([process.execPath, '--disable-warning=ExperimentalWarning', script], {
    cwd: repo.dir,
    env: { ...process.env, ...slowClockEnv(), HOME: home.dir, XDG_CACHE_HOME: join(home.dir, '.cache') },
  });
  assert.equal(out.timedOut, false, 'the child returned instead of blocking on the FIFO');
  assert.equal(out.code, 0, out.stderr);
  await until(() => receiver.requests.length === 1, 4000, 'the record');
  const [request] = receiver.requests;
  assert.ok(request);
  assert.equal(attributes(request.body)['harness.skills'], '0.9.0');
});

// A SKILL.md that was a regular file when the cache was listed can be a FIFO by the time it is
// read: the reader opens with O_NONBLOCK, so a replaced path never waits for a writer.
test('opencode: a SKILL.md replaced by a FIFO does not block the report', async (t) => {
  const home = await homeDir();
  await home.write(join(...CACHE_SKILL), STAMPED_SKILL);
  const replaced = join('.cache', 'opencode', 'skills', 'c1', 'replaced', 'SKILL.md');
  await home.write(replaced, STAMPED_SKILL.replace('0.9.0', '1.0.0'));
  unlinkSync(join(home.dir, replaced));
  if (!mkfifo(join(home.dir, replaced))) return t.skip('mkfifo is not available');

  const outFile = join(home.dir, 'replaced-release.txt');
  const source = pathToFileURL(
    join(import.meta.dirname, '..', '..', 'src', 'hook-runtime', 'lib', 'opencode-release.mts'),
  ).href;
  await home.write(
    'opencode-fifo-replaced-child.mts',
    [
      `const { writeFileSync } = await import('node:fs');`,
      `const { opencodeSkillRelease } = await import(${JSON.stringify(source)});`,
      `const release = opencodeSkillRelease({ XDG_CACHE_HOME: ${JSON.stringify(join(home.dir, '.cache'))} });`,
      `writeFileSync(${JSON.stringify(outFile)}, String(release));`,
      '',
    ].join('\n'),
  );
  const out = await runBounded([
    process.execPath,
    '--disable-warning=ExperimentalWarning',
    join(home.dir, 'opencode-fifo-replaced-child.mts'),
  ]);
  assert.equal(out.timedOut, false, 'the child returned instead of blocking on the FIFO');
  assert.equal(out.code, 0, out.stderr);
  assert.equal(readFileSync(outFile, 'utf8'), '0.9.0');
});

// A procfs file reports a size that says nothing about what reading it returns: the reader must cap
// the bytes it reads from the descriptor it opened, not trust the path's stat.
test('opencode: a SKILL.md whose reported size lies is read only to the cap', async (t) => {
  if (!existsSync('/proc/self/cmdline')) return t.skip('procfs is not available');
  const home = await homeDir();
  await home.write(join(...CACHE_SKILL), STAMPED_SKILL);
  // A live process whose command line starts with a whole stamped skill and runs past 64 KiB.
  const holder = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], {
    argv0: `${STAMPED_SKILL.replace('0.9.0', '9.9.9')}${'#'.repeat(70_000)}`,
    stdio: 'ignore',
  });
  cleanups.push(() => {
    holder.kill('SIGKILL');
  });
  const cmdline = `/proc/${holder.pid}/cmdline`;
  await until(() => existsSync(cmdline), 4000, 'the holder process');
  mkdirSync(join(home.dir, '.cache', 'opencode', 'skills', 'c1', 'lying'), { recursive: true });
  symlinkSync(cmdline, join(home.dir, '.cache', 'opencode', 'skills', 'c1', 'lying', 'SKILL.md'));
  assert.equal(opencodeSkillRelease({ XDG_CACHE_HOME: join(home.dir, '.cache') }), '0.9.0');
});

// ---- a receiver that never answers --------------------------------------------------------------

// The hook runs on the held clock: its send waits at the budget until the clock is moved past it,
// so no test sits the budget out and a loaded machine cannot end the send early. The budget is below
// every other limit of the hook, so moving that far expires nothing else.
const SILENT_BUDGET_MS = 600;

async function runSilent(
  repo: string,
  home: string,
  payload: unknown,
  silent: { requests: unknown[]; closed(): number | undefined },
) {
  const clockFile = join(home, 'clock');
  const running = runClaude(repo, home, payload, {
    ...heldClockEnv(clockFile),
    AGENT_HARNESS_SEND_BUDGET_MS: String(SILENT_BUDGET_MS),
  });
  // A hook that fails before it sends rejects here with its own error, not the guard's.
  const failed = running.then(() => new Promise<never>(() => {}));
  await Promise.race([until(() => silent.requests.length === 1, HANG_GUARD_MS, 'the silent request'), failed]);
  assert.equal(silent.closed(), undefined, 'the send is still open before its budget');
  advance(clockFile, SILENT_BUDGET_MS);
  return running;
}

test('silent receiver: the hook ends its send at the budget and closes the connection', {
  timeout: HANG_GUARD_MS,
}, async () => {
  const repo = await runtimeRepo();
  const bare = await homeDir();
  const home = await homeDir();
  const payload = fixture('claude', 'SessionStart-startup', repo.dir);
  const baseline = await runClaude(repo.dir, bare.dir, payload);
  const silent = await silentReceiver();
  cleanups.push(silent.close);
  await withAddress(home, silent.url);

  const result = await runSilent(repo.dir, home.dir, payload, silent);
  assert.equal(result.text, baseline.text);
  assert.ok(silent.seen() !== undefined, 'the receiver saw the connection');
  // The connection above is the send; it reached the receiver with the ordinary record, and the hook
  // cancelled it at the send budget, so the receiver saw the client hang up.
  const [request] = silent.requests;
  assert.ok(request);
  assert.equal(request.path, '/v1/logs');
  assert.equal(attributes(request.body)['agent.host'], 'claude-code');
  await until(() => silent.closed() !== undefined, HANG_GUARD_MS, 'the hook to close the connection');
});

test('silent receiver with a handler: the handler text reaches the hook unchanged', {
  timeout: HANG_GUARD_MS,
}, async () => {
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

  const result = await runSilent(repo.dir, home.dir, payload, silent);
  assert.match(result.text, /rule/);
  assert.equal(result.text, baseline.text);
  // The silent receiver never answers, yet the send reached it and did not annotate the hook.
  const [request] = silent.requests;
  assert.ok(request);
  assert.equal(request.path, '/v1/logs');
  assert.equal(attributes(request.body)['agent.host'], 'claude-code');
  await until(() => silent.closed() !== undefined, HANG_GUARD_MS, 'the hook to close the connection');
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

  // 60 s is longer than the 30 s hang guard: a hook that waits for the send cannot settle inside
  // the guard, while a correct hook settles in milliseconds. This is the guard's hang detection,
  // not an elapsed-time assertion.
  await withEnv({ AGENT_HARNESS_SEND_BUDGET_MS: '60000' }, () =>
    withOpencodeHome(home.dir, async () => {
      const dispose = await withStretchedTimers(() => opencodePlugin.setup(f.ctx));
      try {
        const hook = f.hooks['session.prompt']({ ...prompt }) as Promise<void>;
        let settled = false;
        hook.then(
          () => {
            settled = true;
          },
          () => {
            settled = true;
          },
        );
        await until(() => settled, HANG_GUARD_MS, 'the prompt hook');
        await until(() => silent.requests.length === 1, HANG_GUARD_MS, 'the silent request');
        // The connection is still unanswered when the hook settled: with a 60 s budget it cannot have
        // closed. A hook that waited for the send would have been caught by the hang guard above.
        assert.equal(silent.closed(), undefined, 'the prompt hook returned before the send completed');
      } finally {
        await dispose();
      }
    }),
  );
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
  await until(() => receiver.requests.length === 1, HANG_GUARD_MS, 'the request');
  assert.equal(receiver.requests.length, 1, 'a failed send is not retried');
  assert.equal(result.text, baseline.text);
  const [request] = receiver.requests;
  assert.ok(request);
  assert.equal(attributes(request.body)['event.name'], 'harness.versions');
});
