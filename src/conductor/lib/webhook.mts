import { createHmac, timingSafeEqual } from 'node:crypto';
import { join } from 'node:path';
import type {
  Deps,
  FileStat,
  SecretFiles,
  SecretRead,
  Store,
  WebhookAccepted,
  WebhookRefusal,
} from './conductor.types.mts';

/** The entry holding the time of the last delivery of one hook that started a tick. */
export const HOOK_PREFIX = 'project-conductor/webhook/hook/';
/** The entry holding the time of the last accepted delivery of one repository. */
export const REPO_PREFIX = 'project-conductor/webhook/repo/';
/** The entries counting the refusals of the secret or the signature, one per time. */
export const REFUSED_PREFIX = 'project-conductor/webhook/refused/';

/** How old a `closed` delivery may be; the payload is only a hint, so an older one is refused. */
const AGE_LIMIT_MS = 10 * 60_000;
/** How soon after the delivery that started a tick the next one of the same hook is coalesced into it. */
const COALESCE_MS = 120_000;
/** The secret file's name under `<T3 home>/userdata/secrets/`. */
const SECRET_FILE = 'project-conductor-webhook';

/** The secret file's path under the T3 home. */
export function secretPath(home: string): string {
  return join(home, 'userdata', 'secrets', SECRET_FILE);
}

/** The file reads `readSecret` makes of the tool's deps, so the tick reads the secret with no extra seam. */
export function secretFiles(deps: Deps): SecretFiles {
  return {
    stat: (path) => deps.stat(path),
    // The secret is hex or a value the owner typed, so its UTF-8 round trip is its bytes; it stays in this module.
    readFile: async (path) => Buffer.from(await deps.readFile(path), 'utf8'),
    uid: deps.uid,
  };
}

/**
 * The secret file's bytes, or why they cannot be used: the file is missing, is not a regular file, belongs to another
 * user, or has any group or other permission bit.
 */
export async function readSecret(files: SecretFiles, home: string): Promise<SecretRead> {
  const path = secretPath(home);
  let stat: FileStat;
  try {
    stat = await files.stat(path);
  } catch {
    return { ok: false, reason: 'the webhook secret file is missing' };
  }
  if (!stat.isFile) return { ok: false, reason: 'the webhook secret file is not a regular file' };
  if (stat.uid !== files.uid) return { ok: false, reason: 'the webhook secret file is not owned by this user' };
  if ((stat.mode & 0o077) !== 0)
    return { ok: false, reason: 'the webhook secret file is open to group or other users' };
  try {
    return { ok: true, secret: await files.readFile(path) };
  } catch {
    return { ok: false, reason: 'the webhook secret file cannot be read' };
  }
}

/** Whether the request is a POST; the gate refuses every other method before it reads anything else. */
export function isPost(method: unknown): boolean {
  return typeof method === 'string' && method.toUpperCase() === 'POST';
}

/**
 * Whether `x-hub-signature-256` is this body's HMAC SHA-256 under the secret. The two are compared in constant time
 * only when they are the same length, so a shorter or longer header is refused without a comparison error.
 */
export function verify(secret: Buffer, rawBody: Buffer, header: string | undefined): boolean {
  if (typeof header !== 'string') return false;
  const expected = Buffer.from(`sha256=${createHmac('sha256', secret).update(rawBody).digest('hex')}`);
  const given = Buffer.from(header);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** One header, by its lowercase name; `undefined` when the request carries none. */
function headerOf(headers: Record<string, unknown>, name: string): string | undefined {
  const value = headers[name];
  return typeof value === 'string' ? value : undefined;
}

/** The delivery's JSON body, or null when it is not a JSON object. */
function bodyOf(body: string): Record<string, any> | null {
  try {
    const value = JSON.parse(body);
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

/** The `closed_at` of the issue or the pull request the event names, or null. */
function closingTime(payload: Record<string, any>, event: string): string | null {
  const closedAt = (event === 'pull_request' ? payload.pull_request : payload.issue)?.closed_at;
  return typeof closedAt === 'string' ? closedAt : null;
}

/** The payload's repository, or null when it names none. */
function repoOf(payload: Record<string, any>): string | null {
  const repo = payload.repository?.full_name;
  return typeof repo === 'string' && repo !== '' ? repo : null;
}

/**
 * The gate's filter and age checks: an `issues` or `pull_request` delivery whose action is `closed`, with a valid
 * `closed_at` no older than 10 minutes on the injected clock. The payload is only a hint, so nothing else is judged.
 */
export function accept(headers: Record<string, unknown>, body: string, now: Date): WebhookAccepted {
  const payload = bodyOf(body);
  if (payload === null) return { ok: false, reason: 'the delivery body is not JSON' };
  const event = headerOf(headers, 'x-github-event');
  if (event !== 'issues' && event !== 'pull_request') {
    return { ok: false, reason: 'the delivery is not an issues or pull_request event' };
  }
  if (payload.action !== 'closed') return { ok: false, reason: 'the delivery action is not closed' };
  const closedAt = closingTime(payload, event);
  if (closedAt === null) return { ok: false, reason: 'the delivery has no closing time' };
  const time = Date.parse(closedAt);
  if (Number.isNaN(time)) return { ok: false, reason: 'the delivery closing time is not a valid time' };
  if (now.getTime() - time > AGE_LIMIT_MS) return { ok: false, reason: 'the delivery is older than 10 minutes' };
  const repo = repoOf(payload);
  if (repo === null) return { ok: false, reason: 'the delivery names no repository' };
  const delivery = headerOf(headers, 'x-github-delivery');
  if (delivery === undefined || delivery === '') return { ok: false, reason: 'the delivery has no id' };
  const hookId = headerOf(headers, 'x-github-hook-id');
  if (hookId === undefined || hookId === '') return { ok: false, reason: 'the delivery names no hook' };
  return { ok: true, repo, hookId, delivery };
}

/**
 * Counts one refusal of the secret or the signature with its reason and time. A lost entry only delays a diagnosis,
 * so a store that does not take the write is not a failure of the delivery.
 */
export async function countRefusal(store: Store, reason: string, now: Date): Promise<void> {
  const at = now.toISOString();
  await store.put(`${REFUSED_PREFIX}${at}`, { reason, at }).catch(() => null);
}

/**
 * Ends a refusal of the gate: a refusal of the secret or the signature is counted, while a request, filter or age
 * refusal is not, so a forged or irrelevant delivery leaves no trace but its run.
 */
export async function refuse(store: Store, refusal: WebhookRefusal, now: Date): Promise<void> {
  if (refusal.kind === 'secret' || refusal.kind === 'signature') await countRefusal(store, refusal.reason, now);
}

/** Records the time of an accepted delivery of `repo`; a lost entry only delays a diagnosis. */
export async function recordAccepted(store: Store, repo: string, now: Date): Promise<void> {
  await store.put(`${REPO_PREFIX}${repo}`, { at: now.toISOString() }).catch(() => null);
}

/** The time the hook's last delivery that started a tick was accepted at, or null when the entry holds none. */
function lastTick(prev: unknown): number | null {
  if (typeof prev !== 'object' || prev === null) return null;
  const at = (prev as { at?: unknown }).at;
  if (typeof at !== 'string') return null;
  const time = Date.parse(at);
  return Number.isNaN(time) ? null : time;
}

/**
 * One atomic update of the hook's entry, made only after the secret, the signature, the filter and the age passed: a
 * delivery within 120 seconds after the last one of that hook that started a tick is coalesced, and any other records
 * its time and goes on as a tick. A store that does not take the update never swallows a delivery: it goes on.
 */
export async function coalesce(store: Store, hookId: string, now: Date): Promise<'tick' | 'coalesced'> {
  let verdict: 'tick' | 'coalesced' = 'tick';
  try {
    await store.update(`${HOOK_PREFIX}${hookId}`, (prev) => {
      const last = lastTick(prev);
      if (last !== null && now.getTime() - last <= COALESCE_MS) {
        verdict = 'coalesced';
        return prev;
      }
      verdict = 'tick';
      return { at: now.toISOString() };
    });
  } catch {
    return 'tick';
  }
  return verdict;
}
