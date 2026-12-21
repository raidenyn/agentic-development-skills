// The OpenCode sender (design D3a): it posts from the plugin process, after one timer turn, and
// never starts a process.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { tempDir } from '../../../../../tests/support/temp.mts';
import type { TempDir } from '../../../../../tests/support/temp.mts';
import { sendReports } from './opencode-send.mts';

const SETTINGS = ['.config', 'agent-harness', 'telemetry.json'];
const records = [{ name: 'harness.test', sessionId: 's1', agentId: 'main', host: 'opencode', fields: { n: 1 } }];
const report = (deadlineAt = 5000) => ({ records, deadlineAt });

async function homeWith(endpoint: string | null): Promise<TempDir> {
  const home = await tempDir();
  if (endpoint !== null) await home.write(join(...SETTINGS), JSON.stringify({ endpoint }));
  return home;
}

test('sendReports yields one turn, then posts from this process and never spawns', async (t) => {
  const source = readFileSync(join(import.meta.dirname, 'opencode-send.mts'), 'utf8');
  assert.doesNotMatch(source, /child_process/, 'the plugin process starts no process');
  const home = await homeWith('http://127.0.0.1:4318');
  t.after(home.cleanup);
  const events: string[] = [];
  const calls: any[] = [];
  const send = (async (url: unknown, init: any) => {
    events.push('send');
    calls.push({ url: String(url), init });
    return new Response('', { status: 200 });
  }) as typeof fetch;

  const pending = sendReports([report()], { home: home.dir, send, now: () => 1000 });
  events.push('caller');
  await pending;

  assert.deepEqual(events, ['caller', 'send'], 'the send starts after the caller resumed');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'http://127.0.0.1:4318/v1/logs');
  const body = JSON.parse(calls[0].init.body);
  const attrs = Object.fromEntries(
    body.resourceLogs[0].scopeLogs[0].logRecords[0].attributes.map((a: any) => [a.key, a.value.stringValue]),
  );
  assert.equal(attrs['event.name'], 'harness.test');
  assert.equal(attrs['agent.host'], 'opencode');
});

test('sendReports posts nothing without a report, a closed deadline or an address', async (t) => {
  const home = await homeWith('http://127.0.0.1:4318');
  t.after(home.cleanup);
  let calls = 0;
  const send = (async () => {
    calls++;
    return new Response('', { status: 200 });
  }) as typeof fetch;

  await sendReports(undefined, { home: home.dir, send, now: () => 1000 });
  await sendReports([], { home: home.dir, send, now: () => 1000 });
  await sendReports([report(1000)], { home: home.dir, send, now: () => 1000 });
  await sendReports([report(500)], { home: home.dir, send, now: () => 1000 });
  assert.equal(calls, 0);

  const missing = await tempDir();
  t.after(missing.cleanup);
  await sendReports([report()], { home: missing.dir, send, now: () => 1000 });
  assert.equal(calls, 0);
});

test('sendReports posts only the live reports', async (t) => {
  const home = await homeWith('http://127.0.0.1:4318');
  t.after(home.cleanup);
  const calls: any[] = [];
  const send = (async (url: unknown, init: any) => {
    calls.push({ url: String(url), init });
    return new Response('', { status: 200 });
  }) as typeof fetch;

  await sendReports(
    [
      { records: [{ ...records[0], name: 'expired' }], deadlineAt: 500 },
      { records: [{ ...records[0], name: 'live' }], deadlineAt: 3000 },
    ],
    { home: home.dir, send, now: () => 1000 },
  );

  assert.equal(calls.length, 1, 'the expired report did not lose the live one');
  const body = JSON.parse(calls[0].init.body);
  const logged = body.resourceLogs[0].scopeLogs[0].logRecords;
  assert.equal(logged.length, 1, 'only the live report is sent');
  assert.equal(logged[0].body.stringValue, 'live');
});

test('sendReports posts at most 32 merged live records', async (t) => {
  const home = await homeWith('http://127.0.0.1:4318');
  t.after(home.cleanup);
  const calls: any[] = [];
  const send = (async (url: unknown, init: any) => {
    calls.push({ url: String(url), init });
    return new Response('', { status: 200 });
  }) as typeof fetch;
  const named = (name: string) => ({ ...records[0], name });

  await sendReports(
    [
      { records: Array.from({ length: 20 }, (_, i) => named(`a${i}`)), deadlineAt: 3000 },
      { records: Array.from({ length: 20 }, (_, i) => named(`b${i}`)), deadlineAt: 4000 },
    ],
    { home: home.dir, send, now: () => 1000 },
  );

  assert.equal(calls.length, 1);
  const body = JSON.parse(calls[0].init.body);
  const logged = body.resourceLogs[0].scopeLogs[0].logRecords;
  assert.equal(logged.length, 32);
  assert.equal(logged[0].body.stringValue, 'a0');
  assert.equal(logged[31].body.stringValue, 'b11');
});

test('sendReports swallows a receiver that fails', async (t) => {
  const home = await homeWith('http://127.0.0.1:4318');
  t.after(home.cleanup);
  const send = (async () => {
    throw new Error('refused');
  }) as typeof fetch;
  await assert.doesNotReject(sendReports([report()], { home: home.dir, send, now: () => 1000 }));
});
