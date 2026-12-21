import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import {
  README,
  boardWorld,
  driveBoard,
  driveScript,
  type BoardWorld,
} from '../../../../tests/support/conductor/fake-driver.mts';
import { fakeClock } from '../../../../tests/support/conductor/fakes.mts';
import type { BoardResult, OpenedFile, RunEnd, WebhookRequest } from './lib/conductor.types.mts';
import { deliveryKey, tick, webhookGate } from './tick.mts';

const SECRET = 'a'.repeat(64);
const STAMP = '2026-12-13T07:00:00.000Z';
const REPO = 'raidenyn-shadow/conductor-workflow-scratch';
const REFUSED = 'project-conductor/webhook/refused/';
const HOOK = 'project-conductor/webhook/hook/h-1';

/** The secret file every delivery is verified with, as the real one is: a 0600 regular file of this uid. */
function secretFile(): () => Promise<OpenedFile> {
  return async () => ({
    stat: async () => ({ isFile: true, uid: 0, mode: 0o600 }),
    read: async () => Buffer.from(SECRET),
    close: async () => {},
  });
}

/** A world whose board names this server and whose webhook secret exists. */
function world(): BoardWorld {
  const w = boardWorld();
  w.state.readme = README;
  w.deps.open = secretFile();
  return w;
}

const signature = (body: string): string =>
  `sha256=${createHmac('sha256', Buffer.from(SECRET)).update(Buffer.from(body, 'utf8')).digest('hex')}`;

/** The body of an `issues` `closed` delivery whose issue closed a minute before the clock. */
function closedBody(closedAt = '2026-12-13T06:59:00Z', action = 'closed'): Record<string, unknown> {
  return { action, issue: { closed_at: closedAt }, repository: { full_name: REPO } };
}

/** One signed delivery; `over` replaces a header or the body. */
function delivery(
  over: {
    id?: string;
    hook?: string;
    event?: string;
    action?: string;
    closedAt?: string;
    body?: string;
    signature?: string;
    method?: string;
  } = {},
): WebhookRequest {
  const body = over.body ?? JSON.stringify(closedBody(over.closedAt, over.action));
  return {
    method: over.method ?? 'POST',
    headers: {
      'x-github-event': over.event ?? 'issues',
      'x-hub-signature-256': over.signature ?? signature(body),
      'x-github-delivery': over.id ?? 'd-1',
      'x-github-hook-id': over.hook ?? 'h-1',
    },
    query: {},
    body,
  };
}

/** One webhook tick driven as the run it is: its end and the ops it yielded. */
async function driveWebhook(
  w: BoardWorld,
  request: WebhookRequest,
): Promise<{ end: RunEnd; ops: ReturnType<typeof Array.prototype.slice>; journal: Map<string, unknown> }> {
  const driven = await driveBoard(w, [() => tick({ trigger: 'webhook', request }, 'run-1', w.deps)]);
  const script = driven.scripts[0]!;
  return { end: script.end as RunEnd, ops: script.ops, journal: script.journal };
}

const refusals = (w: BoardWorld): string[] => [...w.store.values.keys()].filter((k) => k.startsWith(REFUSED));

test('Wrong signature: the run ends skipped, no board is read, and the refusal is counted', async () => {
  const w = world();
  const { end } = await driveWebhook(w, delivery({ signature: `sha256=${'b'.repeat(64)}` }));
  assert.equal(end.outcome, 'skipped');
  assert.match((end as { reason: string }).reason, /signature does not match/);
  assert.deepEqual(w.gh.calls, []);
  assert.equal(refusals(w).length, 1);
});

test('a signed delivery of another length is refused without a comparison error', async () => {
  const w = world();
  const { end } = await driveWebhook(w, delivery({ signature: 'sha256=abc' }));
  assert.equal(end.outcome, 'skipped');
  assert.equal(refusals(w).length, 1);
});

test('a GET on the hook URL ends skipped before the secret is read or a board is read', async () => {
  const w = world();
  let opened = false;
  w.deps.open = async () => {
    opened = true;
    return secretFile()();
  };
  const { end } = await driveWebhook(w, delivery({ method: 'GET' }));
  assert.equal(end.outcome, 'skipped');
  assert.match((end as { reason: string }).reason, /not a POST/);
  assert.equal(opened, false);
  assert.deepEqual(w.gh.calls, []);
  assert.deepEqual(refusals(w), []);
});

test('a POST without a delivery id ends skipped before the secret and without reading the clock', async () => {
  const w = world();
  let opened = false;
  w.deps.open = async () => {
    opened = true;
    return secretFile()();
  };
  w.deps.now = () => {
    throw new Error('the clock was read');
  };
  const request = delivery();
  const headers = { ...request.headers };
  delete (headers as Record<string, unknown>)['x-github-delivery'];
  const { end } = await driveWebhook(w, { ...request, headers });
  assert.equal(end.outcome, 'skipped');
  assert.match((end as { reason: string }).reason, /no id/);
  assert.equal(opened, false);
  assert.deepEqual(w.gh.calls, []);
  assert.deepEqual(refusals(w), []);
});

test('Old delivery: a closing time 11 minutes old ends skipped and is not counted', async () => {
  const w = world();
  const { end } = await driveWebhook(w, delivery({ closedAt: '2026-12-13T06:49:00Z' }));
  assert.equal(end.outcome, 'skipped');
  assert.match((end as { reason: string }).reason, /older than 10 minutes/);
  assert.deepEqual(w.gh.calls, []);
  assert.deepEqual(refusals(w), []);
});

test('No closing time: a closed delivery without closed_at ends skipped', async () => {
  const w = world();
  const body = JSON.stringify({ action: 'closed', issue: {}, repository: { full_name: REPO } });
  const { end } = await driveWebhook(w, delivery({ body }));
  assert.equal(end.outcome, 'skipped');
  assert.match((end as { reason: string }).reason, /no closing time/);
  assert.deepEqual(w.gh.calls, []);
});

test('Burst: three deliveries of one hook within 120 seconds run one tick and two skips', async () => {
  const w = world();
  const first = await driveWebhook(w, delivery({ id: 'd-1' }));
  const second = await driveWebhook(w, delivery({ id: 'd-2' }));
  const third = await driveWebhook(w, delivery({ id: 'd-3' }));
  assert.equal(first.end.outcome, 'completed');
  assert.equal((first.end as Extract<RunEnd, { results: BoardResult[] }>).results.length, 1);
  assert.equal(second.end.outcome, 'skipped');
  assert.equal(third.end.outcome, 'skipped');
  assert.match((second.end as { reason: string }).reason, /120 seconds/);
  assert.deepEqual(w.store.values.get(HOOK), { at: STAMP });
  assert.deepEqual(w.gh.writes(), []);
});

test('Forged, then genuine: a refused delivery leaves the hook entry alone, so the genuine one ticks', async () => {
  const w = world();
  const forged = await driveWebhook(w, delivery({ id: 'd-1', signature: `sha256=${'c'.repeat(64)}` }));
  assert.equal(forged.end.outcome, 'skipped');
  assert.equal(w.store.values.has(HOOK), false);
  const genuine = await driveWebhook(w, delivery({ id: 'd-2' }));
  assert.equal(genuine.end.outcome, 'completed');
  assert.equal(w.store.values.has(HOOK), true);
});

test('Labeled before closed: the filtered delivery leaves no trace and the closed one ticks', async () => {
  const w = world();
  const labeled = await driveWebhook(w, delivery({ id: 'd-1', action: 'labeled' }));
  assert.equal(labeled.end.outcome, 'skipped');
  assert.match((labeled.end as { reason: string }).reason, /action is not closed/);
  assert.equal(w.store.values.has(HOOK), false);
  assert.deepEqual(w.gh.calls, []);
  const closed = await driveWebhook(w, delivery({ id: 'd-2' }));
  assert.equal(closed.end.outcome, 'completed');
});

test('Replay in a later window: one delivery id gives one trigger key, so no second run starts', async () => {
  const w = world();
  const first = delivery({ id: 'd-7' });
  assert.equal(deliveryKey(first), 'github/d-7');
  w.deps.now = fakeClock('2026-12-13T07:05:00.000Z');
  const later = delivery({ id: 'd-7' });
  assert.equal(deliveryKey(later), deliveryKey(first));
  assert.equal(deliveryKey(delivery({ id: '' })), 'github/none');
});

test('Payload names another issue state: the payload is a hint, so nothing is settled', async () => {
  const w = world();
  assert.equal(w.state.item.issue.state, 'OPEN');
  const { end } = await driveWebhook(w, delivery({ id: 'd-1' }));
  assert.equal(end.outcome, 'completed');
  assert.ok(w.gh.calls.length > 0);
  assert.deepEqual(w.gh.writes(), []);
  assert.equal(w.state.item.issue.state, 'OPEN');
});

test('no journaled step value holds the secret', async () => {
  const w = world();
  const request = delivery({ id: 'd-1' });
  const gate = await driveScript(w, webhookGate({ trigger: 'webhook', request }, w.deps));
  assert.equal(gate.value, 'tick');
  assert.ok(gate.journal.has('webhook-gate'));
  const written = JSON.stringify([...gate.journal.values()]);
  assert.ok(!written.includes(SECRET), written.slice(0, 200));
  const { end } = await driveWebhook(w, delivery({ id: 'd-2', hook: 'h-2' }));
  assert.equal(end.outcome, 'completed');
});
