import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import { fakeKeyStore } from '../../../tests/support/conductor/fakes.mts';
import type {
  Deps,
  FileStat,
  SecretFiles,
  SecretRead,
  Store,
  WebhookAccepted,
  WebhookRefusal,
} from './conductor.types.mts';
import {
  HOOK_PREFIX,
  REFUSED_PREFIX,
  REPO_PREFIX,
  accept,
  coalesce,
  countRefusal,
  isPost,
  readSecret,
  recordAccepted,
  refuse,
  secretFiles,
  secretPath,
  verify,
} from './webhook.mts';

const T0 = new Date('2026-12-13T07:00:00Z');
const SECRET = Buffer.from('s'.repeat(64));
const DELIVERY = 'delivery-1';
const HOOK = 'hook-1';
const REPO = 'o/r';

/** `base` moved on by `ms`, as the injected clock would report it. */
function later(base: Date, ms: number): Date {
  return new Date(base.getTime() + ms);
}

/** The signature GitHub sends for `body` with the secret. */
function signed(body: string, secret: Buffer = SECRET): string {
  return `sha256=${createHmac('sha256', secret).update(Buffer.from(body)).digest('hex')}`;
}

/** The headers of a delivery; every name lowercase, as the engine hands them over. */
function headers(over: Record<string, string | undefined> = {}): Record<string, unknown> {
  return {
    'x-github-event': 'issues',
    'x-github-delivery': DELIVERY,
    'x-github-hook-id': HOOK,
    'x-hub-signature-256': undefined,
    ...over,
  };
}

/** An `issues` payload closing `o/r#7` at `closedAt`. */
function issueBody(over: Record<string, unknown> = {}, closedAt: string | null = '2026-12-13T06:55:00Z'): string {
  return JSON.stringify({
    action: 'closed',
    issue: { number: 7, state: 'closed', closed_at: closedAt },
    repository: { full_name: REPO },
    ...over,
  });
}

/** A `pull_request` payload closing `o/r#9`. */
function pullRequestBody(): string {
  return JSON.stringify({
    action: 'closed',
    issue: { number: 7, state: 'closed', closed_at: '2026-12-13T06:55:00Z' },
    pull_request: { number: 9, state: 'closed', closed_at: '2026-12-13T06:55:00Z' },
    repository: { full_name: REPO },
  });
}

/** The refusal's reason, and a failure when the delivery was accepted. */
function reasonOf(verdict: WebhookAccepted): string {
  if (verdict.ok) throw new Error('the delivery was accepted');
  return verdict.reason;
}

/** The accepted delivery's parts, and a failure when it was refused. */
function partsOf(verdict: WebhookAccepted): Extract<WebhookAccepted, { ok: true }> {
  if (!verdict.ok) throw new Error(`the delivery was refused: ${verdict.reason}`);
  return verdict;
}

/** The secret's bytes, and a failure when the file was refused. */
function secretOf(read: SecretRead): Buffer {
  if (!read.ok) throw new Error(`the secret was refused: ${read.reason}`);
  return read.secret;
}

/** The secret file's read of `stat` over one regular file with `secret`. */
function secretFilesOf(stat: FileStat, secret = Buffer.from('t'.repeat(64))): SecretFiles {
  return { stat: async () => stat, readFile: async () => secret, uid: 1000 };
}

/** The deps of `readSecret`'s bridge: only the secret file is reached. */
function depsOf(over: { stat?: Deps['stat']; readFile?: Deps['readFile']; uid?: number } = {}): Deps {
  const call = { code: 0, stdout: '', stderr: '', timedOut: false };
  const caller = async () => call;
  return {
    gh: caller,
    git: caller,
    t3: caller,
    readFile: async () => '',
    now: () => T0,
    nonce: () => 'nonce-1',
    stat: async () => ({ isFile: true, uid: 1000, mode: 0o600 }),
    uid: 1000,
    t3Home: '/t3',
    templatesDir: '',
    ...over,
  };
}

/** A store whose every call fails the way the command-line store does: by throwing. */
function downStore(): Store {
  const down = async (): Promise<never> => {
    throw new Error('the store is down');
  };
  return { get: down, put: down, delete: down, update: down, entries: down };
}

// ---- Webhook verification ----

test('GET on the hook URL: a method other than POST is refused first', () => {
  assert.equal(isPost('POST'), true);
  assert.equal(isPost('post'), true);
  assert.equal(isPost('GET'), false);
  assert.equal(isPost(undefined), false);
  assert.equal(isPost(null), false);
});

test('Wrong signature: a delivery whose signature does not match the body is refused', () => {
  const body = issueBody();
  assert.equal(verify(SECRET, Buffer.from(body), signed(body)), true);
  assert.equal(verify(SECRET, Buffer.from(`${body} `), signed(body)), false);
  assert.equal(verify(SECRET, Buffer.from(body), `sha256=${'0'.repeat(64)}`), false);
  assert.equal(verify(SECRET, Buffer.from(body), signed(body, Buffer.from('x'.repeat(64)))), false);
});

test('Signature of another length: a short signature is refused without a comparison error', () => {
  const body = issueBody();
  assert.equal(verify(SECRET, Buffer.from(body), 'sha256=abc'), false);
  assert.equal(verify(SECRET, Buffer.from(body), 'sha256='), false);
  assert.equal(verify(SECRET, Buffer.from(body), undefined), false);
  assert.equal(verify(SECRET, Buffer.from(body), signed(body).slice(0, -2)), false);
});

test('Old delivery: a signed closed delivery 11 minutes old is refused', () => {
  const body = issueBody({}, '2026-12-13T06:49:00Z');
  const verdict = accept(headers({ 'x-hub-signature-256': signed(body) }), body, T0);
  assert.match(reasonOf(verdict), /older than 10 minutes/);
});

test('a delivery exactly 10 minutes old is still accepted', () => {
  const body = issueBody({}, '2026-12-13T06:50:00Z');
  assert.deepEqual(partsOf(accept(headers(), body, T0)), {
    ok: true,
    repo: REPO,
    hookId: HOOK,
    delivery: DELIVERY,
  });
});

test('No closing time: a signed closed delivery with no closed_at is refused', () => {
  const body = issueBody({}, null);
  assert.match(reasonOf(accept(headers(), body, T0)), /closing time/);
  const missing = JSON.stringify({ action: 'closed', issue: { number: 7 }, repository: { full_name: REPO } });
  assert.match(reasonOf(accept(headers(), missing, T0)), /closing time/);
  const invalid = issueBody({}, 'yesterday');
  assert.match(reasonOf(accept(headers(), invalid, T0)), /valid time/);
});

test('Payload names another issue state: the payload is only a hint for the gate', () => {
  // The fresh read that decides the issue is still open belongs to the tick; here the gate takes the payload's
  // filter, its repository and its time and judges nothing of the board.
  const body = issueBody({ issue: { number: 7, state: 'open', closed_at: '2026-12-13T06:55:00Z' } });
  assert.equal(partsOf(accept(headers(), body, T0)).repo, REPO);
});

test('the filter takes only issues and pull_request deliveries whose action is closed', () => {
  assert.match(reasonOf(accept(headers({ 'x-github-event': 'labeled' }), issueBody(), T0)), /issues or pull_request/);
  assert.match(reasonOf(accept(headers(), issueBody({ action: 'opened' }), T0)), /action/);
  assert.equal(partsOf(accept(headers({ 'x-github-event': 'pull_request' }), pullRequestBody(), T0)).repo, REPO);
  assert.match(
    reasonOf(accept(headers({ 'x-github-event': 'push' }), pullRequestBody(), T0)),
    /issues or pull_request/,
  );
});

test('a body that is not JSON, and a delivery without its ids or repository, are refused', () => {
  assert.match(reasonOf(accept(headers(), 'not json', T0)), /JSON/);
  assert.match(reasonOf(accept(headers({ 'x-github-delivery': undefined }), issueBody(), T0)), /no id/);
  assert.match(reasonOf(accept(headers({ 'x-github-hook-id': undefined }), issueBody(), T0)), /hook/);
  const noRepo = JSON.stringify({ action: 'closed', issue: { closed_at: '2026-12-13T06:55:00Z' } });
  assert.match(reasonOf(accept(headers(), noRepo, T0)), /repository/);
});

// ---- Webhook coalescing ----

test('Burst: three deliveries of one hook within 120 seconds start one tick and coalesce two', async () => {
  const store = fakeKeyStore();
  assert.equal(await coalesce(store, HOOK, T0), 'tick');
  assert.equal(await coalesce(store, HOOK, later(T0, 5_000)), 'coalesced');
  assert.equal(await coalesce(store, HOOK, later(T0, 10_000)), 'coalesced');
  assert.deepEqual([...store.values.keys()], [`${HOOK_PREFIX}${HOOK}`]);
  assert.deepEqual(store.values.get(`${HOOK_PREFIX}${HOOK}`), { at: T0.toISOString() });
});

test('Forged, then genuine: a wrong signature five seconds before a genuine delivery leaves the genuine one a tick', async () => {
  const store = fakeKeyStore();
  const body = issueBody();
  assert.equal(verify(SECRET, Buffer.from(body), `sha256=${'0'.repeat(64)}`), false);
  await refuse(store, { kind: 'signature', reason: 'the signature does not match the body' }, T0);
  assert.equal(await coalesce(store, HOOK, later(T0, 5_000)), 'tick');
  assert.equal(store.values.has(`${REFUSED_PREFIX}${T0.toISOString()}`), true);
});

test('Replay in a later window: a delivery id five minutes later is a new window', async () => {
  // The same delivery id never starts a second run: the trigger key `github/<x-github-delivery>` sees to that.
  // Coalescing only decides whether this window's first delivery starts a tick.
  const store = fakeKeyStore();
  assert.equal(await coalesce(store, HOOK, T0), 'tick');
  assert.equal(await coalesce(store, HOOK, later(T0, 5 * 60_000)), 'tick');
  assert.deepEqual(store.values.get(`${HOOK_PREFIX}${HOOK}`), { at: later(T0, 5 * 60_000).toISOString() });
});

test('Labeled before closed: the labeled delivery is filtered and the closed one starts a real tick', async () => {
  const store = fakeKeyStore();
  const labeled = accept(headers({ 'x-github-event': 'labeled' }), issueBody({ action: 'labeled' }), T0);
  assert.match(reasonOf(labeled), /issues or pull_request/);
  await refuse(store, { kind: 'filter', reason: reasonOf(labeled) }, T0);
  assert.equal(store.values.size, 0);
  assert.equal(partsOf(accept(headers(), issueBody(), later(T0, 5_000))).repo, REPO);
  assert.equal(await coalesce(store, HOOK, later(T0, 5_000)), 'tick');
});

test('two hooks coalesce apart from each other, and a refused hook id never shares a window', async () => {
  const store = fakeKeyStore();
  assert.equal(await coalesce(store, HOOK, T0), 'tick');
  assert.equal(await coalesce(store, 'hook-2', later(T0, 5_000)), 'tick');
  assert.deepEqual([...store.values.keys()].sort(), [`${HOOK_PREFIX}hook-1`, `${HOOK_PREFIX}hook-2`]);
});

test('a store that does not take the update never swallows a delivery', async () => {
  assert.equal(await coalesce(downStore(), HOOK, T0), 'tick');
});

test('an entry that is not a time counts as no window', async () => {
  const store = fakeKeyStore({ [`${HOOK_PREFIX}${HOOK}`]: { at: 'not a time' } });
  assert.equal(await coalesce(store, HOOK, T0), 'tick');
  assert.deepEqual(store.values.get(`${HOOK_PREFIX}${HOOK}`), { at: T0.toISOString() });
});

// ---- Webhook secret file ----

test('the secret path is <T3 home>/userdata/secrets/project-conductor-webhook', () => {
  assert.equal(secretPath('/t3'), '/t3/userdata/secrets/project-conductor-webhook');
});

test('File writable by the group: mode 0620 is refused', async () => {
  const read = await readSecret(secretFilesOf({ isFile: true, uid: 1000, mode: 0o620 }), '/t3');
  assert.match(read.ok ? '' : read.reason, /group or other/);
});

test('File readable by others: mode 0644 is refused', async () => {
  const read = await readSecret(secretFilesOf({ isFile: true, uid: 1000, mode: 0o644 }), '/t3');
  assert.match(read.ok ? '' : read.reason, /group or other/);
});

test('Owner supplies the secret: a 0600 file owned by this user is read', async () => {
  const secret = Buffer.from('k'.repeat(64));
  const read = await readSecret(secretFilesOf({ isFile: true, uid: 1000, mode: 0o600 }, secret), '/t3');
  assert.deepEqual(secretOf(read), secret);
  const ownerOnly = await readSecret(secretFilesOf({ isFile: true, uid: 1000, mode: 0o400 }), '/t3');
  assert.equal(ownerOnly.ok, true);
});

test('a missing file, a non-regular file, another owner and an unreadable file are refused', async () => {
  const missing = await readSecret(
    {
      stat: async () => {
        throw new Error('ENOENT');
      },
      readFile: async () => Buffer.from(''),
      uid: 1000,
    },
    '/t3',
  );
  assert.match(missing.ok ? '' : missing.reason, /missing/);
  const directory = await readSecret(secretFilesOf({ isFile: false, uid: 1000, mode: 0o700 }), '/t3');
  assert.match(directory.ok ? '' : directory.reason, /regular file/);
  const foreign = await readSecret(secretFilesOf({ isFile: true, uid: 0, mode: 0o600 }), '/t3');
  assert.match(foreign.ok ? '' : foreign.reason, /owned/);
  const unreadable = await readSecret(
    {
      stat: async () => ({ isFile: true, uid: 1000, mode: 0o600 }),
      readFile: async () => {
        throw new Error('EACCES');
      },
      uid: 1000,
    },
    '/t3',
  );
  assert.match(unreadable.ok ? '' : unreadable.reason, /cannot be read/);
});

test('the workflow deps give readSecret the secret file its checks read', async () => {
  const text = `${'z'.repeat(64)}\n`;
  const deps = depsOf({
    stat: async () => ({ isFile: true, uid: 7, mode: 0o600 }),
    readFile: async () => text,
    uid: 7,
  });
  assert.deepEqual(secretOf(await readSecret(secretFiles(deps), deps.t3Home)), Buffer.from(text));
  // The default deps' file belongs to uid 1000, so a server running as 7 refuses it.
  const otherUser = depsOf({ uid: 7 });
  const refused = await readSecret(secretFiles(otherUser), otherUser.t3Home);
  assert.match(refused.ok ? '' : refused.reason, /owned/);
});

// ---- Refusals and accepted deliveries in the store ----

test('refusals of the secret or the signature are counted, filter and age refusals are not', async () => {
  const store = fakeKeyStore();
  const secretRefusal: WebhookRefusal = { kind: 'secret', reason: 'the webhook secret file is missing' };
  await refuse(store, secretRefusal, T0);
  await refuse(store, { kind: 'signature', reason: 'the signature does not match the body' }, later(T0, 1_000));
  const counted = [...store.values.keys()];
  assert.deepEqual(counted, [
    `${REFUSED_PREFIX}${T0.toISOString()}`,
    `${REFUSED_PREFIX}${later(T0, 1_000).toISOString()}`,
  ]);
  assert.deepEqual(store.values.get(`${REFUSED_PREFIX}${T0.toISOString()}`), {
    reason: 'the webhook secret file is missing',
    at: T0.toISOString(),
  });
  await refuse(
    store,
    { kind: 'filter', reason: 'the delivery is not an issues or pull_request event' },
    later(T0, 2_000),
  );
  await refuse(store, { kind: 'age', reason: 'the delivery is older than 10 minutes' }, later(T0, 3_000));
  await refuse(store, { kind: 'other', reason: 'the delivery has no id' }, later(T0, 4_000));
  assert.deepEqual([...store.values.keys()], counted);
});

test('an accepted delivery records its time, a coalesced one too, and a refusal never changes it', async () => {
  const store = fakeKeyStore();
  await recordAccepted(store, REPO, T0);
  assert.deepEqual(store.values.get(`${REPO_PREFIX}${REPO}`), { at: T0.toISOString() });
  // A delivery that is then coalesced was accepted first, so it records too.
  await recordAccepted(store, REPO, later(T0, 1_000));
  assert.equal(await coalesce(store, HOOK, later(T0, 1_000)), 'tick');
  assert.equal(await coalesce(store, HOOK, later(T0, 2_000)), 'coalesced');
  assert.deepEqual(store.values.get(`${REPO_PREFIX}${REPO}`), { at: later(T0, 1_000).toISOString() });
  await refuse(store, { kind: 'signature', reason: 'the signature does not match the body' }, later(T0, 3_000));
  assert.deepEqual(store.values.get(`${REPO_PREFIX}${REPO}`), { at: later(T0, 1_000).toISOString() });
});

test('countRefusal and recordAccepted name the entry by the injected clock and never throw', async () => {
  const store = fakeKeyStore();
  await countRefusal(store, 'the signature does not match the body', T0);
  assert.deepEqual(store.values.get(`${REFUSED_PREFIX}${T0.toISOString()}`), {
    reason: 'the signature does not match the body',
    at: T0.toISOString(),
  });
  await countRefusal(downStore(), 'the signature does not match the body', T0);
  await recordAccepted(downStore(), REPO, T0);
});
