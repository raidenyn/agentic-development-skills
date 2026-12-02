// The Claude Code sender starter (design D3a): it spawns one detached sender after delivery, only
// when reports remain, their deadline is open and the settings give a receiver.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { tempDir } from '../../../tests/support/temp.mts';
import type { TempDir } from '../../../tests/support/temp.mts';
import { startSender } from './send-start.mts';

const SETTINGS = ['.config', 'agent-harness', 'telemetry.json'];
const records = [{ name: 'harness.test', sessionId: 's1', agentId: 'main', host: 'claude-code', fields: { n: 1 } }];
const report = (deadlineAt = 5000) => ({ records, deadlineAt });

async function homeWith(endpoint: string | null): Promise<TempDir> {
  const home = await tempDir();
  if (endpoint !== null) await home.write(join(...SETTINGS), JSON.stringify({ endpoint }));
  return home;
}

test('spawns the sender next to the entry with the payload and no endpoint', async (t) => {
  const home = await homeWith('http://127.0.0.1:9/base');
  t.after(home.cleanup);
  const calls: any[] = [];
  let unreffed = false;
  const spawn = (command: any, argv: any, opts: any) => {
    calls.push({ command, argv, opts });
    return {
      unref: () => {
        unreffed = true;
      },
    };
  };
  startSender([report()], { home: home.dir, now: () => 1000, spawn: spawn as any });

  assert.equal(calls.length, 1);
  const [call] = calls;
  assert.equal(call.command, process.execPath);
  assert.match(call.argv[0], /send\.mts$/, 'from source the sender sits beside the entry');
  assert.deepEqual(call.opts, { detached: true, stdio: 'ignore', windowsHide: true });
  assert.equal(unreffed, true);
  assert.deepEqual(JSON.parse(call.argv[1]), { records, deadlineAt: 5000 });
  assert.equal(call.argv.join(' ').includes('127.0.0.1:9'), false, 'the endpoint is not on the command line');
});

test('spawns nothing without a report, with a closed deadline or without an address', async (t) => {
  const home = await homeWith('http://127.0.0.1:9');
  t.after(home.cleanup);
  const noSpawn = () => {
    throw new Error('spawned');
  };
  assert.doesNotThrow(() => startSender(undefined, { home: home.dir, now: () => 1000, spawn: noSpawn as any }));
  assert.doesNotThrow(() => startSender([], { home: home.dir, now: () => 1000, spawn: noSpawn as any }));
  assert.doesNotThrow(() => startSender([report(1000)], { home: home.dir, now: () => 1000, spawn: noSpawn as any }));
  assert.doesNotThrow(() => startSender([report(500)], { home: home.dir, now: () => 1000, spawn: noSpawn as any }));

  const missing = await tempDir();
  t.after(missing.cleanup);
  assert.doesNotThrow(() => startSender([report()], { home: missing.dir, now: () => 1000, spawn: noSpawn as any }));

  const empty = await homeWith(null);
  t.after(empty.cleanup);
  await empty.write(join(...SETTINGS), '{}');
  assert.doesNotThrow(() => startSender([report()], { home: empty.dir, now: () => 1000, spawn: noSpawn as any }));

  const blocked = await tempDir();
  t.after(blocked.cleanup);
  mkdirSync(join(blocked.dir, ...SETTINGS), { recursive: true });
  assert.doesNotThrow(() => startSender([report()], { home: blocked.dir, now: () => 1000, spawn: noSpawn as any }));
});

test('takes only live reports', async (t) => {
  const home = await homeWith('http://127.0.0.1:9');
  t.after(home.cleanup);
  const calls: any[] = [];
  const spawn = (command: any, argv: any, opts: any) => {
    calls.push({ command, argv, opts });
    return { unref() {} };
  };
  const named = (name: string) => ({ ...records[0], name });
  startSender(
    [
      { records: [named('expired')], deadlineAt: 500 },
      { records: [named('live')], deadlineAt: 3000 },
    ],
    { home: home.dir, now: () => 1000, spawn: spawn as any },
  );
  assert.equal(calls.length, 1, 'the expired report did not lose the live one');
  const payload = JSON.parse(calls[0].argv[1]);
  assert.equal(payload.deadlineAt, 3000, 'the earliest live deadline');
  assert.deepEqual(
    payload.records.map((r: any) => r.name),
    ['live'],
    'the expired report is not sent',
  );
});

test('caps the serialized payload at 24 KiB, keeping the earliest records', async (t) => {
  const home = await homeWith('http://127.0.0.1:9');
  t.after(home.cleanup);
  const calls: any[] = [];
  const spawn = (command: any, argv: any, opts: any) => {
    calls.push({ command, argv, opts });
    return { unref() {} };
  };
  const big = (i: number) => ({
    ...records[0],
    name: `r${i}`,
    fields: { blob: `${i}-`.padEnd(2000, 'x') },
  });
  startSender([{ records: Array.from({ length: 30 }, (_, i) => big(i)), deadlineAt: 3000 }], {
    home: home.dir,
    now: () => 1000,
    spawn: spawn as any,
  });
  assert.equal(calls.length, 1);
  const json = calls[0].argv[1];
  assert.ok(Buffer.byteLength(json) <= 24 * 1024, `the payload was ${Buffer.byteLength(json)} bytes`);
  const payload = JSON.parse(json);
  const names = payload.records.map((r: any) => r.name);
  assert.deepEqual(
    names,
    Array.from({ length: names.length }, (_, i) => `r${i}`),
    'the earliest records survive, dropped from the end',
  );
  assert.ok(payload.records.length < 30, 'some records were dropped');
});

test('a single record over the payload bound sends nothing', async (t) => {
  const home = await homeWith('http://127.0.0.1:9');
  t.after(home.cleanup);
  const noSpawn = () => {
    throw new Error('spawned');
  };
  const huge = { ...records[0], fields: { blob: 'x'.repeat(30_000) } };
  assert.doesNotThrow(() =>
    startSender([{ records: [huge], deadlineAt: 3000 }], {
      home: home.dir,
      now: () => 1000,
      spawn: noSpawn as any,
    }),
  );
});

test('a throwing spawn is swallowed', async (t) => {
  const home = await homeWith('http://127.0.0.1:9');
  t.after(home.cleanup);
  assert.doesNotThrow(() =>
    startSender([report()], {
      home: home.dir,
      now: () => 1000,
      spawn: (() => {
        throw new Error('boom');
      }) as any,
    }),
  );
});
