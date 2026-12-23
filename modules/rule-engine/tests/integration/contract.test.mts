// The one value only a real run produces (contracts/harness-events/contract.json): the built Claude Code
// hook denies a gated command and posts one `harness.rule` record to a local OTLP receiver.
// Integration only, it runs the built tools.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { installTool } from '../../../hook-runtime/api/lib/install.mts';
import { ASSETS } from '../../../../tests/support/assets.mts';
import { claudePayload } from '../../../../tests/support/claude-payloads.mts';
import { guardDeadlines, HANG_GUARD_MS, runNode, until } from '../../../../tests/support/process.mts';
import { tempDir, tempRepo } from '../../../../tests/support/temp.mts';
import type { TempRepo } from '../../../../tests/support/temp.mts';
import { slowClockEnv } from '../../../../tests/support/test-clock.mts';

const cleanups: (() => unknown)[] = [];
after(async () => {
  for (const cleanup of cleanups.reverse()) await cleanup();
});

const RULE = '---\npointer: "p"\ngates: ["\\\\bnpm\\\\s+publish\\\\b"]\n---\nDo not publish by hand.\n';

/** A repository with the built runtime and engine and one gating rule. */
async function installed(): Promise<TempRepo> {
  const r = await tempRepo({ files: { '.agents/hooked-rules/example.md': RULE } });
  cleanups.push(r.cleanup);
  for (const sourceDir of [ASSETS.hookRuntime, ASSETS.ruleEngine]) {
    const res = installTool({ sourceDir, repoRoot: r.dir, mode: 'install' });
    assert.equal(res.code, 0, res.messages.join('\n'));
  }
  await r.write('.agents/harness.json', JSON.stringify({ 'rule-engine': {} }));
  guardDeadlines(r.dir);
  return r;
}

async function receiver() {
  const bodies: string[] = [];
  const server = createServer((req, res) => {
    let text = '';
    req.setEncoding('utf8');
    req.on('data', (chunk: string) => (text += chunk));
    req.on('end', () => {
      bodies.push(text);
      res.end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  cleanups.push(() => {
    server.closeAllConnections();
    return new Promise((resolve) => server.close(resolve));
  });
  const address = server.address() as { port: number };
  return { url: `http://127.0.0.1:${address.port}`, bodies };
}

/** Runs the built hook on `npm publish` for a machine whose telemetry.json holds `settings`. */
async function denied(settings: Record<string, string>): Promise<string> {
  const r = await installed();
  const home = await tempDir();
  cleanups.push(home.cleanup);
  await home.write(join('.config', 'agent-harness', 'telemetry.json'), JSON.stringify(settings));
  const payload = claudePayload('PreToolUse-Bash', r.dir);
  payload.tool_input.command = 'npm publish';
  const out = await runNode(join(r.dir, '.agents', 'harness', 'hook-runtime', 'claude.mjs'), [], {
    cwd: r.dir,
    input: JSON.stringify(payload),
    env: { CLAUDE_PROJECT_DIR: r.dir, HOME: home.dir, ...slowClockEnv() },
  });
  assert.equal(out.code, 0, out.stderr);
  return JSON.parse(out.stdout).hookSpecificOutput.permissionDecisionReason;
}

const ruleRecords = (bodies: string[]): any[] =>
  bodies
    .flatMap((body) => JSON.parse(body).resourceLogs)
    .flatMap((resource: any) => resource.scopeLogs)
    .flatMap((scope: any) => scope.logRecords)
    .filter((record: any) => record.body.stringValue === 'harness.rule');

test('a denied command posts one harness.rule record', async () => {
  const sink = await receiver();
  assert.match(await denied({ endpoint: sink.url }), /Do not publish by hand\./);
  await until(() => ruleRecords(sink.bodies).length > 0, HANG_GUARD_MS, 'a harness.rule record');
  const records = ruleRecords(sink.bodies);
  assert.equal(records.length, 1);
  const values = Object.fromEntries(records[0].attributes.map((a: any) => [a.key, a.value]));
  assert.deepEqual(values.rule, { stringValue: 'example' });
  assert.deepEqual(values.moment, { stringValue: 'gate' });
  assert.deepEqual(values.outcome, { stringValue: 'denied' });
  const raw = sink.bodies.join('');
  assert.ok(!raw.includes('npm publish'), 'the command is not sent');
  assert.ok(!raw.includes('Do not publish'), "the rule's text is not sent");
});

test('a machine without an endpoint sends nothing and still denies', async () => {
  const sink = await receiver();
  assert.match(await denied({}), /Do not publish by hand\./);
  assert.deepEqual(sink.bodies, []);
});
