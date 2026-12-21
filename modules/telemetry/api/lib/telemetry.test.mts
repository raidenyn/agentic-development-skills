import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { tempDir } from '../../../../tests/support/temp.mts';
import type { HarnessEventRecord } from './telemetry.types.mts';
import {
  ensureTelemetrySettings,
  homeFolder,
  logRecord,
  logRecords,
  postEvent,
  postRecords,
  readEndpoint,
  settingsPath,
} from './telemetry.mts';

const SETTINGS = ['.config', 'agent-harness', 'telemetry.json'];

const event: HarnessEventRecord = {
  name: 'harness.versions',
  sessionId: 's1',
  agentId: 'main',
  host: 'claude-code',
  fields: { 'harness.tools': 'hook-runtime@0.5.0', 'harness.config': undefined },
};

const payload = (nowMs: number) => ({
  resourceLogs: [
    {
      resource: { attributes: [{ key: 'service.name', value: { stringValue: 'agent-harness' } }] },
      scopeLogs: [
        {
          scope: { name: 'agent-harness' },
          logRecords: [
            {
              timeUnixNano: `${nowMs}000000`,
              body: { stringValue: 'harness.versions' },
              attributes: [
                { key: 'event.name', value: { stringValue: 'harness.versions' } },
                { key: 'event.version', value: { intValue: '1' } },
                { key: 'session.id', value: { stringValue: 's1' } },
                { key: 'agent.id', value: { stringValue: 'main' } },
                { key: 'agent.host', value: { stringValue: 'claude-code' } },
                { key: 'harness.tools', value: { stringValue: 'hook-runtime@0.5.0' } },
              ],
            },
          ],
        },
      ],
    },
  ],
});

const fakeSend = (respond: () => Response | Promise<Response> = () => new Response(null)) => {
  const calls: { url: string; init: RequestInit }[] = [];
  const send = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), init: init ?? {} });
    return respond();
  }) as typeof fetch;
  return { calls, send };
};

test('ensure creates {} once and never rewrites', async () => {
  const r = await tempDir();
  const path = join(r.dir, ...SETTINGS);
  assert.equal(settingsPath(r.dir), path);

  assert.equal(ensureTelemetrySettings(r.dir), `created ${path}; set "endpoint" there to send harness events.`);
  assert.equal(readFileSync(path, 'utf8'), '{}\n');

  assert.equal(ensureTelemetrySettings(r.dir), null);

  await r.write(join(...SETTINGS), '{"endpoint":"http://x"}');
  assert.equal(ensureTelemetrySettings(r.dir), null);
  assert.equal(readFileSync(path, 'utf8'), '{"endpoint":"http://x"}');
  await r.cleanup();
});

test('ensure reports an unwritable folder', async () => {
  const r = await tempDir({ files: { '.config': 'not a folder\n' } });
  const message = ensureTelemetrySettings(r.dir);
  assert.ok(message, 'expected a message');
  assert.match(message, /^could not create /);
  assert.ok(message.includes(settingsPath(r.dir)), message);
  await r.cleanup();
});

test('ensure reports a directory at the settings path', async () => {
  const r = await tempDir();
  const path = join(r.dir, ...SETTINGS);
  mkdirSync(path, { recursive: true });
  const message = ensureTelemetrySettings(r.dir);
  assert.ok(message, 'expected a message');
  assert.match(message, /^could not create /);
  assert.ok(message.includes(path), message);
  await r.cleanup();
});

test('homeFolder falls back', () => {
  assert.equal(homeFolder({}), homedir());
  assert.equal(homeFolder({ HOME: '' }), homedir());
  if (process.platform !== 'win32') assert.equal(homeFolder({ HOME: '/x' }), '/x');
});

test('readEndpoint returns null', async () => {
  const r = await tempDir();
  const path = join(r.dir, ...SETTINGS);
  assert.equal(readEndpoint(r.dir), null, 'absent');

  for (const text of [
    'nonsense',
    '[]',
    '{}',
    '{"endpoint": ""}',
    '5',
    '{"endpoint": "localhost:4318"}',
    '{"endpoint": "file:///x"}',
    '{"endpoint": "http://user:pass@127.0.0.1:4318"}',
  ]) {
    await r.write(join(...SETTINGS), text);
    assert.equal(readEndpoint(r.dir), null, text);
  }

  rmSync(path);
  mkdirSync(path, { recursive: true });
  assert.equal(readEndpoint(r.dir), null, 'a directory');
  await r.cleanup();
});

test('readEndpoint trims slashes', async () => {
  const r = await tempDir({ files: { [join(...SETTINGS)]: '{"endpoint":"http://127.0.0.1:4318/"}' } });
  assert.equal(readEndpoint(r.dir), 'http://127.0.0.1:4318');

  await r.write(join(...SETTINGS), '{"endpoint":"https://example.test///"}');
  assert.equal(readEndpoint(r.dir), 'https://example.test');
  await r.cleanup();
});

/** The only log record of a payload, as plain data. */
const firstRecord = (value: object) => JSON.parse(JSON.stringify(value)).resourceLogs[0].scopeLogs[0].logRecords[0];

/** The attribute map of the only log record of a payload. */
const attributesOf = (value: object): Record<string, unknown> => {
  const record = firstRecord(value);
  return Object.fromEntries(record.attributes.map((a: { key: string; value: unknown }) => [a.key, a.value]));
};

test('harness.versions is unchanged', () => {
  assert.deepEqual(logRecord(event, 5), payload(5));
  assert.deepEqual(logRecords([event], 5), payload(5));
});

test('a number field is an intValue and a string stays stringValue', () => {
  const attrs = attributesOf(logRecord({ ...event, fields: { duration_ms: 1234.7, trigger: 'edit' } }, 5));
  assert.deepEqual(attrs.duration_ms, { intValue: '1234' });
  assert.deepEqual(attrs.trigger, { stringValue: 'edit' });
});

test('a non-finite number field is left out', () => {
  const record = { ...event, fields: { x: Number.NaN, y: Number.POSITIVE_INFINITY, keep: 'yes' } };
  const attrs = attributesOf(logRecord(record, 5));
  assert.equal(attrs.x, undefined);
  assert.equal(attrs.y, undefined);
  assert.deepEqual(attrs.keep, { stringValue: 'yes' });
});

test('an unsafe integer field is left out and the record stays valid', () => {
  const attrs = attributesOf(logRecord({ ...event, fields: { big: 1e21, small: 3.9, keep: 'yes' } }, 5));
  assert.equal(attrs.big, undefined, 'no 1e+21 intValue is emitted');
  assert.deepEqual(attrs.small, { intValue: '3' });
  assert.deepEqual(attrs.keep, { stringValue: 'yes' });
  assert.deepEqual(attrs['session.id'], { stringValue: 's1' }, 'the record itself is still sent');
});

test('an unsafe timeMs falls back to the send time', () => {
  const timeOf = (timeMs?: number) => firstRecord(logRecord({ ...event, timeMs }, 5)).timeUnixNano;
  assert.equal(timeOf(1e21), '5000000');
  assert.equal(timeOf(Number.MAX_SAFE_INTEGER + 1000), '5000000');
  assert.equal(timeOf(1700000000123), '1700000000123000000');
});

test('timeMs is used when it is finite and positive', () => {
  const timeOf = (timeMs?: number) => firstRecord(logRecord({ ...event, timeMs }, 5)).timeUnixNano;
  assert.equal(timeOf(1700000000123.9), '1700000000123000000');
  for (const timeMs of [Number.NaN, Number.POSITIVE_INFINITY, -1, 0]) assert.equal(timeOf(timeMs), '5000000');
  assert.equal(timeOf(), '5000000');
});

test('several records in one request', async () => {
  const other: HarnessEventRecord = { ...event, name: 'harness.verify_run', fields: { duration_ms: 12 } };
  const { calls, send } = fakeSend();
  await postRecords('http://127.0.0.1:4318', [event, other], send);

  assert.equal(calls.length, 1);
  const body = JSON.parse(String(calls[0].init.body));
  assert.equal(calls[0].url, 'http://127.0.0.1:4318/v1/logs');
  assert.equal(body.resourceLogs.length, 1);
  const records = body.resourceLogs[0].scopeLogs[0].logRecords;
  assert.equal(records.length, 2);
  assert.equal(records[0].body.stringValue, 'harness.versions');
  assert.equal(records[1].body.stringValue, 'harness.verify_run');
});

test('readEndpoint and postEvent keep the base path, the query and a clean path', async () => {
  const r = await tempDir();
  const cases = [
    {
      endpoint: 'http://127.0.0.1:4318/base/',
      base: 'http://127.0.0.1:4318/base',
      url: 'http://127.0.0.1:4318/base/v1/logs',
    },
    { endpoint: 'http://127.0.0.1:4318/ ', base: 'http://127.0.0.1:4318', url: 'http://127.0.0.1:4318/v1/logs' },
    {
      endpoint: 'http://127.0.0.1:4318?a=1',
      base: 'http://127.0.0.1:4318?a=1',
      url: 'http://127.0.0.1:4318/v1/logs?a=1',
    },
    {
      endpoint: 'http://127.0.0.1:4318/#frag',
      base: 'http://127.0.0.1:4318',
      url: 'http://127.0.0.1:4318/v1/logs',
    },
  ];
  for (const c of cases) {
    await r.write(join(...SETTINGS), JSON.stringify({ endpoint: c.endpoint }));
    const base = readEndpoint(r.dir);
    assert.equal(base, c.base, c.endpoint);
    assert.ok(base, c.endpoint);
    const { calls, send } = fakeSend();
    await postEvent(base, event, send);
    assert.equal(calls.length, 1, c.endpoint);
    assert.equal(calls[0].url, c.url, c.endpoint);
  }
  await r.cleanup();
});

test('postEvent posts once to /v1/logs', async () => {
  const { calls, send } = fakeSend();
  await postEvent('http://127.0.0.1:4318', event, send);

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'http://127.0.0.1:4318/v1/logs');
  assert.equal(calls[0].init.method, 'POST');
  assert.deepEqual(calls[0].init.headers, { 'content-type': 'application/json' });
  assert.equal(calls[0].init.redirect, 'error');
  assert.ok(calls[0].init.signal instanceof AbortSignal);
  const body = JSON.parse(String(calls[0].init.body));
  assert.equal(body.resourceLogs[0].scopeLogs[0].logRecords[0].body.stringValue, 'harness.versions');
});

test('postEvent never rejects', async () => {
  const syncThrow = (() => {
    throw new Error('sync throw');
  }) as typeof fetch;
  const rejects = (() => Promise.reject(new Error('rejected'))) as typeof fetch;
  const errorStatus = fakeSend(() => new Response(null, { status: 500 })).send;

  for (const send of [syncThrow, rejects, errorStatus]) {
    let calls = 0;
    const counted = ((input: string | URL | Request, init?: RequestInit) => {
      calls++;
      return send(input, init);
    }) as typeof fetch;
    await assert.doesNotReject(postEvent('http://127.0.0.1:4318', event, counted));
    assert.equal(calls, 1);
  }
});
