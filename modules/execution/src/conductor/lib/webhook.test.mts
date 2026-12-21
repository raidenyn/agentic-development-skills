import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { chmod, rename, symlink, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { fakeKeyStore } from '../../../../../tests/support/conductor/fakes.mts';
import { tempDir } from '../../../../../tests/support/temp.mts';
import type {
  FileStat,
  OpenedFile,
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
  openSecretFile,
  readSecret,
  recordAccepted,
  refuse,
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

/** The open file `readSecret` sees: the identity and the bytes from one handle, as the real adapter gives them. */
function openedFile(stat: FileStat, secret = Buffer.from('t'.repeat(64))): OpenedFile {
  return { stat: async () => stat, read: async () => secret, close: async () => undefined };
}

/** The opens of a fake: one eligible file with `secret`, or the file-system error `error` names. */
function secretFilesOf(stat: FileStat, secret = Buffer.from('t'.repeat(64))): SecretFiles {
  return { open: async () => openedFile(stat, secret), uid: 1000 };
}

/** The file-system error `code` names, as the real calls raise it. */
function errno(code: string): NodeJS.ErrnoException {
  return Object.assign(new Error(`${code}: the secret file`), { code });
}

/** The opens of a fake that fails: every open raises `code`. */
function failingFiles(code: string): SecretFiles {
  return {
    open: async () => {
      throw errno(code);
    },
    uid: 1000,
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

test('Minor 4: a lightly skewed server clock accepts a closing time just ahead, and a far future one stays refused', () => {
  const body = issueBody({}, '2026-12-13T07:05:00Z');
  assert.match(reasonOf(accept(headers(), body, T0)), /future/);
  const justAhead = issueBody({}, '2026-12-13T07:00:00.001Z');
  assert.equal(partsOf(accept(headers(), justAhead, T0)).ok, true);
  const twoSecondsAhead = issueBody({}, '2026-12-13T07:00:02.000Z');
  assert.equal(partsOf(accept(headers(), twoSecondsAhead, T0)).ok, true);
  const pastSkew = issueBody({}, '2026-12-13T07:00:06.000Z');
  assert.match(reasonOf(accept(headers(), pastSkew, T0)), /future/);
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

test('a store that answers its failure value after the update never swallows a delivery', async () => {
  // The updater would coalesce, but the store reports that it did not keep the entry, so the delivery goes on.
  let asked = '';
  const failing: Store = {
    get: async () => null,
    put: async () => null,
    delete: async () => null,
    update: async (key, fn) => {
      asked = key;
      fn({ at: T0.toISOString() });
      return { failed: 'the store is down' };
    },
    entries: async () => [],
  };
  assert.equal(await coalesce(failing, HOOK, T0), 'tick');
  assert.equal(asked, `${HOOK_PREFIX}${HOOK}`);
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

test('a missing file, a symbolic link, a non-regular file, another owner and an unreadable file are refused', async () => {
  const missing = await readSecret(failingFiles('ENOENT'), '/t3');
  assert.match(missing.ok ? '' : missing.reason, /missing/);
  // A link to an otherwise eligible file is refused at the open, so its target never supplies the secret.
  const link = await readSecret(failingFiles('ELOOP'), '/t3');
  assert.match(link.ok ? '' : link.reason, /symbolic link/);
  const unopenable = await readSecret(failingFiles('EACCES'), '/t3');
  assert.match(unopenable.ok ? '' : unopenable.reason, /cannot be opened/);
  const directory = await readSecret(secretFilesOf({ isFile: false, uid: 1000, mode: 0o700 }), '/t3');
  assert.match(directory.ok ? '' : directory.reason, /regular file/);
  const foreign = await readSecret(secretFilesOf({ isFile: true, uid: 0, mode: 0o600 }), '/t3');
  assert.match(foreign.ok ? '' : foreign.reason, /owned/);
  const unreadable = await readSecret(
    {
      open: async () => ({
        ...openedFile({ isFile: true, uid: 1000, mode: 0o600 }),
        read: async () => {
          throw new Error('EIO');
        },
      }),
      uid: 1000,
    },
    '/t3',
  );
  assert.match(unreadable.ok ? '' : unreadable.reason, /cannot be read/);
});

test('the opened file is the one whose bytes are taken, and it is closed after the read', async () => {
  let closed = 0;
  const secret = Buffer.from('k'.repeat(64));
  const files: SecretFiles = {
    open: async () => ({
      stat: async () => ({ isFile: true, uid: 1000, mode: 0o600 }),
      read: async () => secret,
      close: async () => {
        closed += 1;
      },
    }),
    uid: 1000,
  };
  assert.deepEqual(secretOf(await readSecret(files, '/t3')), secret);
  assert.equal(closed, 1);
  const refused = await readSecret({ ...secretFilesOf({ isFile: false, uid: 1000, mode: 0o700 }), uid: 999 }, '/t3');
  assert.equal(refused.ok, false);
});

test('the real opener reads the file it checked even when the path is another file by then', async (t) => {
  const tmp = await tempDir({ files: { secret: 'the file the checks saw', other: 'another secret' } });
  t.after(tmp.cleanup);
  const path = join(tmp.dir, 'secret');
  await chmod(path, 0o600);
  const file = await openSecretFile(path);
  const stat = await file.stat();
  assert.equal(stat.isFile, true);
  assert.equal(stat.mode & 0o077, 0);
  // A rename puts another file at the path; the handle still reads the one the checks saw.
  await rename(join(tmp.dir, 'other'), path);
  assert.deepEqual(await file.read(), Buffer.from('the file the checks saw'));
  await file.close();
});

test('the real opener of the secret path refuses a symbolic link and reads a 0600 file', async (t) => {
  const tmp = await tempDir({ files: { 'userdata/secrets/project-conductor-webhook': 'k'.repeat(64) } });
  t.after(tmp.cleanup);
  const home = tmp.dir;
  const path = secretPath(home);
  await chmod(path, 0o600);
  const real = { open: openSecretFile, uid: process.getuid?.() ?? 0 };
  assert.deepEqual(secretOf(await readSecret(real, home)), Buffer.from('k'.repeat(64)));
  const target = join(home, 'target');
  await writeFile(target, 'another secret', { mode: 0o600 });
  await unlink(path);
  await symlink(target, path);
  const linked = await readSecret(real, home);
  assert.match(linked.ok ? '' : linked.reason, /symbolic link/);
  // The permission bits come from the opened file's own identity, not from the path.
  await unlink(path);
  await rename(target, path);
  await chmod(path, 0o644);
  const open = await readSecret(real, home);
  assert.match(open.ok ? '' : open.reason, /group or other/);
  await chmod(path, 0o600);
  assert.equal((await readSecret(real, home)).ok, true);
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
  // The gate records every accepted delivery before it coalesces, so a coalesced one records too.
  await recordAccepted(store, REPO, T0);
  assert.deepEqual(store.values.get(`${REPO_PREFIX}${REPO}`), { at: T0.toISOString() });
  const first = later(T0, 1_000);
  await recordAccepted(store, REPO, first);
  assert.equal(await coalesce(store, HOOK, first), 'tick');
  const coalescedAt = later(T0, 2_000);
  await recordAccepted(store, REPO, coalescedAt);
  assert.equal(await coalesce(store, HOOK, coalescedAt), 'coalesced');
  assert.deepEqual(store.values.get(`${REPO_PREFIX}${REPO}`), { at: coalescedAt.toISOString() });
  await refuse(store, { kind: 'signature', reason: 'the signature does not match the body' }, later(T0, 3_000));
  assert.deepEqual(store.values.get(`${REPO_PREFIX}${REPO}`), { at: coalescedAt.toISOString() });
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
