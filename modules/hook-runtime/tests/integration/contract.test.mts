// The `harness.versions` values only a real run produces (contracts/harness-events/contract.json):
// the built Claude hook reports `build.config` and `harness.config` from a repository's own files,
// a compaction sends no versions record, and a subagent's session start sends nothing. Helpers are
// local copies of telemetry.test.mts's, so this file stands on its own; integration only, it runs
// the built hook.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { CLAUDE_EVENTS } from '../../src/hook-runtime/lib/claude-adapter.mts';
import { installHookRuntime } from '../../api/lib/install.mts';
import { ASSETS } from '../../../../tests/support/assets.mts';
import { runNode } from '../../../../tests/support/process.mts';
import { tempDir, tempRepo } from '../../../../tests/support/temp.mts';
import type { TempDir, TempRepo } from '../../../../tests/support/temp.mts';
import { slowClockEnv } from '../../../../tests/support/test-clock.mts';

const FIXTURES = join(import.meta.dirname, '..', '..', '..', '..', 'tests', 'support', 'fixtures');
const SETTINGS = ['.config', 'agent-harness', 'telemetry.json'];

const cleanups: (() => Promise<void> | void)[] = [];
after(async () => {
  for (const cleanup of cleanups.reverse()) await cleanup();
});

function fixture(host: string, name: string, root: string): any {
  return JSON.parse(readFileSync(join(FIXTURES, host, `${name}.json`), 'utf8').replaceAll('/REPO', root));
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

// ---- receiver ------------------------------------------------------------------------------------

interface Received {
  path: string;
  body: any;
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
  server.closeAllConnections(); // a silent receiver holds a request open; end it
  return new Promise((resolve) => server.close(() => resolve()));
}

/** Answers every request with 200 and records `{path, body}`. */
async function recordingReceiver() {
  const requests: Received[] = [];
  const server = createServer((req, res) => {
    let text = '';
    req.setEncoding('utf8');
    req.on('data', (chunk: string) => (text += chunk));
    req.on('end', () => {
      requests.push({ path: req.url ?? '', body: JSON.parse(text) });
      res.statusCode = 200;
      res.end();
    });
  });
  const url = await listen(server);
  return { url, requests, close: () => closeServer(server) };
}

// ---- record helpers ------------------------------------------------------------------------------

/** The raw `value` of each attribute of the single log record a POST must carry. */
function attributeValues(body: any): Record<string, any> {
  const records = body.resourceLogs.flatMap((resourceLog: any) =>
    resourceLog.scopeLogs.flatMap((scopeLog: any) => scopeLog.logRecords),
  );
  assert.equal(records.length, 1, 'one log record per POST');
  const values = Object.fromEntries(records[0].attributes.map((attribute: any) => [attribute.key, attribute.value]));
  assert.deepEqual(values['event.version'], { intValue: '1' });
  return values;
}

const sha = (data: string | Buffer): string => createHash('sha256').update(data).digest('hex');
const short = (data: string | Buffer): string => sha(data).slice(0, 12);

// ---- running the hook ----------------------------------------------------------------------------

async function runInstalledClaude(repo: string, home: string, payload: unknown): Promise<void> {
  const out = await runNode(join(repo, '.agents', 'harness', 'hook-runtime', 'claude.mjs'), [], {
    cwd: repo,
    input: JSON.stringify(payload),
    env: { HOME: home, CLAUDE_PROJECT_DIR: repo, ...slowClockEnv() },
  });
  assert.equal(out.code, 0, out.stderr);
}

// ---- cases ---------------------------------------------------------------------------------------

test('a real SessionStart-startup sends build.config and harness.config', async () => {
  const repo = await runtimeRepo();
  const configText = '{"hook-runtime":{"buildFiles":["build.txt"]}}';
  await repo.write('.agents/harness.json', configText);
  await repo.write('build.txt', 'build\n');
  const home = await homeDir();
  const receiver = await recordingReceiver();
  cleanups.push(receiver.close);
  await withAddress(home, receiver.url);
  const payload = fixture('claude', 'SessionStart-startup', repo.dir);
  await runInstalledClaude(repo.dir, home.dir, payload);

  assert.equal(receiver.requests.length, 1);
  const [request] = receiver.requests;
  assert.ok(request);
  const values = attributeValues(request.body);
  assert.equal(values['event.name']?.stringValue, 'harness.versions');
  // The contract's formula, computed from the same fixed bytes without the sender's code path: one
  // `path\nsha256(file)\n` line, then the hash of that line.
  const buildLine = `build.txt\n${sha('build\n')}\n`;
  assert.deepEqual(values['build.config'], { stringValue: short(buildLine) });
  assert.deepEqual(values['harness.config'], { stringValue: short(configText) });
});

test('a real SessionStart-compact sends no harness.versions record', async () => {
  const repo = await runtimeRepo();
  const home = await homeDir();
  const receiver = await recordingReceiver();
  cleanups.push(receiver.close);
  await withAddress(home, receiver.url);
  const payload = fixture('claude', 'SessionStart-compact', repo.dir);
  await runInstalledClaude(repo.dir, home.dir, payload);
  // The hook awaits the session-start send before it exits, and a compaction starts none, so no
  // request can arrive after the exit.
  assert.deepEqual(receiver.requests, []);
});

test('a SessionStart whose agent is not main sends nothing', async () => {
  const { reportSessionStart } = await import(pathToFileURL(join(ASSETS.hookRuntime, 'lib', 'versions.mjs')).href);
  const repo = await tempDir();
  cleanups.push(repo.cleanup);
  const home = await homeDir();
  await withAddress(home, 'http://127.0.0.1:4318/');
  const calls: unknown[][] = [];
  const send = (async (...args: unknown[]) => {
    calls.push(args);
    return new Response(null);
  }) as unknown as typeof fetch;

  await reportSessionStart({
    repoRoot: repo.dir,
    host: 'claude-code',
    sessionId: 'ses-example',
    agentId: 'agent-example',
    env: { HOME: home.dir },
    send,
  });
  assert.equal(calls.length, 0, 'a subagent session start never invokes the sender');
});
