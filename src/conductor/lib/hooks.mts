import { readBoardItems, readHooks, writeHook } from './board.mts';
import type { Caller, Deps, Hook, HookReport, Store, TriggerEntry } from './conductor.types.mts';
import { identityHolds } from './preflight.mts';
import { repositoriesOf } from './projects.mts';
import { canonicalBoard } from './run-key.mts';
import { TICK_WORKFLOW } from './server.mts';
import { isHeld, parseSettings } from './settings.mts';
import { readSecret, REPO_PREFIX } from './webhook.mts';

/** The webhook trigger's name: the hook's path in `t3 workflow hooks --json` names it too. */
export const HOOK_NAME = 'github';
/** The events this server's hook delivers; the filter in `webhook.mts` keeps only their `closed` action. */
export const HOOK_EVENTS = ['issues', 'pull_request'];
/** The content type of this server's hook. */
export const HOOK_CONTENT_TYPE = 'json';
/** The store entry holding the origin last given to `register-hook`. */
export const ORIGIN_KEY = 'project-conductor/webhook/origin';
/** The store prefix of each repository's trigger bounds and its hook's owner-step state. */
export const TRIGGERS_PREFIX = 'project-conductor/triggers/';
/** A repository name, `<owner>/<name>`, as GitHub and the board's items write it. */
const REPO_NAME = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

/** A JSON object, or an empty one: the store's values are caches, so a broken one decides nothing. */
function objectOf(value: unknown): Record<string, any> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, any>) : {};
}

function textOf(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

/**
 * This server's tick hook path, from `t3 workflow hooks --json`: the URL path that starts the tick's runs, with the
 * hook's token in it. Only a `github` hook of the tick workflow counts; another workflow's hook is never this server's.
 * A failed call reads as no path, so a caller reports what the owner must install.
 */
export async function hookPath(t3: Caller): Promise<string | null> {
  try {
    const body = await t3(['workflow', 'hooks', '--json']);
    if (body.code !== 0) return null;
    const rows: unknown = JSON.parse(body.stdout);
    if (!Array.isArray(rows)) return null;
    const found = rows.find((row) => {
      const entry = objectOf(row);
      return entry.name === HOOK_NAME && entry.workflow === TICK_WORKFLOW;
    });
    const path = textOf(objectOf(found).path);
    return path?.startsWith('/') ? path : null;
  } catch {
    return null;
  }
}

/** The path of a hook's URL, or an empty string for a value that is not a URL. */
export function pathOf(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    return '';
  }
}

/** The path up to and including its last slash: the hook's name, without the token the last segment holds. */
export function hookNamePath(path: string): string {
  const cut = path.lastIndexOf('/');
  return cut === -1 ? path : path.slice(0, cut + 1);
}

/** The full URL the owner's hook must post to: the given origin, without its trailing slashes, and this server's path. */
export function intendedUrl(origin: string, path: string): string {
  return `${origin.replace(/\/+$/, '')}${path}`;
}

/** Whether the hook is this server's as the check judges it: active, with the two events and the json content type. */
export function hookIsRight(hook: Hook): boolean {
  const wanted = HOOK_EVENTS.every((event) => hook.events.includes(event));
  return hook.active && wanted && hook.contentType === HOOK_CONTENT_TYPE;
}

/** The origin last given to `register-hook`, or null when none is recorded. */
export async function originOf(store: Store): Promise<string | null> {
  try {
    const value = await store.get(ORIGIN_KEY);
    const origin = textOf(objectOf(value).origin) ?? textOf(value);
    return origin === undefined ? null : origin;
  } catch {
    return null;
  }
}

/** Records the origin `register-hook` was given; a store that does not take it only unverifies a later check. */
export async function recordOrigin(store: Store, origin: string): Promise<void> {
  await store.put(ORIGIN_KEY, { origin }).catch(() => null);
}

/** One repository's trigger bounds and hook state, or an empty entry when none is kept. */
export async function triggerEntry(store: Store, repo: string): Promise<TriggerEntry> {
  try {
    return objectOf(await store.get(`${TRIGGERS_PREFIX}${repo}`)) as TriggerEntry;
  } catch {
    return {};
  }
}

/**
 * Changes one repository's entry, keeping its other fields; a failed or refused read writes nothing, so an owner-step
 * state or time bound is never erased by merging into an empty entry, and a lost write only delays a diagnosis.
 */
export async function recordTrigger(store: Store, repo: string, patch: Partial<TriggerEntry>): Promise<void> {
  try {
    const raw = await store.get(`${TRIGGERS_PREFIX}${repo}`);
    if (typeof raw === 'object' && raw !== null && typeof (raw as { failed?: unknown }).failed === 'string') return;
    await store.put(`${TRIGGERS_PREFIX}${repo}`, { ...objectOf(raw), ...patch });
  } catch {
    return;
  }
}

/** The time of the last accepted delivery of `repo`, or undefined when none was recorded. */
export async function lastDelivery(store: Store, repo: string): Promise<string | undefined> {
  try {
    return textOf(objectOf(await store.get(`${REPO_PREFIX}${repo}`)).at);
  } catch {
    return undefined;
  }
}

/** The owner's steps, printed on the command's own standard output only: the full URL lives here and nowhere else. */
export function ownerStepLines(board: string, repo: string, url: string, why: string): string[] {
  return [
    `Webhook owner steps for ${repo}: ${why}`,
    `1. Open https://github.com/${repo}/settings/hooks and add a webhook.`,
    `2. Payload URL: ${url}`,
    '3. Content type: application/json',
    '4. Secret: the one you stored with `cli.mjs secret --stdin`.',
    '5. Events: Issues and Pull requests.',
    `6. Then confirm it: cli.mjs register-hook --board ${board} ${repo} --confirmed`,
  ];
}

/** One line for the command and the status, naming what the registration came to. */
export function hookReportText(report: HookReport): string {
  const id = report.hookId === undefined ? '' : ` ${report.hookId}`;
  const said = report.reason === undefined ? '' : `: ${report.reason}`;
  if (report.outcome === 'created') return `register-hook ${report.repo}: created the hook${id}`;
  if (report.outcome === 'updated') return `register-hook ${report.repo}: updated the hook${id}`;
  if (report.outcome === 'reused') return `register-hook ${report.repo}: reused the hook${id}`;
  if (report.outcome === 'owner-steps') return `register-hook ${report.repo}: the owner must add the webhook`;
  if (report.outcome === 'confirmed') return `register-hook ${report.repo}: confirmed${said}`;
  return `register-hook ${report.repo}: refused${said}`;
}

/**
 * The board, read fresh, must name this server or be held, and hold an item of the repository, else nothing is
 * written. A held board is being prepared: its hooks are registered before the board is handed to this server.
 */
async function freshBoard(
  deps: Deps,
  url: string,
  repo: string,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const read = await readBoardItems(deps, url);
  if (!isHeld(parseSettings(read.readme).settings) && !(await identityHolds(deps, read.readme))) {
    return { ok: false, reason: `the board ${url} does not name this server` };
  }
  if (!repositoriesOf(read.items).includes(repo)) {
    return { ok: false, reason: `the board ${url} holds no item of ${repo}` };
  }
  return { ok: true };
}

/** The owner's steps for a repository this server may not write, with the repository kept as an owner step. */
async function ownerSteps(
  store: Store,
  board: string,
  repo: string,
  path: string,
  origin: string | null,
  why: string,
): Promise<HookReport> {
  await recordTrigger(store, repo, { ownerStep: true, confirmed: false });
  const url = origin === null ? `<origin>${path}` : intendedUrl(origin, path);
  return { repo, outcome: 'owner-steps', reason: why, steps: ownerStepLines(board, repo, url, why) };
}

/** The owner's confirmation: accepted as not verified without admin, refused when a readable hook is not right. */
async function confirmHook(
  deps: Deps,
  store: Store,
  repo: string,
  path: string,
  origin: string | null,
): Promise<HookReport> {
  const hooks = await readHooks(deps, repo);
  if (hooks === 'forbidden') {
    await recordTrigger(store, repo, { ownerStep: false, confirmed: true });
    return {
      repo,
      outcome: 'confirmed',
      reason: 'the owner confirmed it and this server cannot read the hooks, so it is not verified',
    };
  }
  const sameName = hooks.filter((hook) => hookNamePath(pathOf(hook.url)) === hookNamePath(path));
  const found =
    origin === null
      ? hooks.find((hook) => pathOf(hook.url) === path)
      : hooks.find((hook) => hook.url === intendedUrl(origin, path));
  if (found === undefined) {
    const why =
      sameName.length > 0
        ? 'its hook posts to another origin or token, not this server'
        : 'no hook posts to this server';
    return { repo, outcome: 'refused', reason: `the hook of ${repo} is not right: ${why}` };
  }
  if (!hookIsRight(found)) {
    return {
      repo,
      outcome: 'refused',
      reason: `the hook of ${repo} is not right: it is not active with the events issues and pull_request and content type json`,
    };
  }
  await recordTrigger(store, repo, { ownerStep: false, confirmed: false });
  return { repo, outcome: 'confirmed', hookId: found.id ?? undefined, reason: 'the hook is right' };
}

/** Writes one hook and records that the repository is no longer an owner step; a refused write is `forbidden`. */
async function writeAndRecord(deps: Deps, store: Store, repo: string, hook: Hook): Promise<'ok' | 'forbidden'> {
  const written = await writeHook(deps, repo, hook);
  if (written === 'ok') await recordTrigger(store, repo, { ownerStep: false, confirmed: false });
  return written;
}

/**
 * One guarded hook write: the board and its item of the repository are read fresh directly before the write, and a
 * competing change writes nothing. The report is the refusal, or null when the write was made.
 */
async function guardedWrite(
  deps: Deps,
  store: Store,
  board: string,
  repo: string,
  origin: string,
  path: string,
  hook: Hook,
): Promise<HookReport | null> {
  const fresh = await freshBoard(deps, board, repo);
  if (!fresh.ok) return { repo, outcome: 'refused', reason: fresh.reason };
  if ((await writeAndRecord(deps, store, repo, hook)) === 'ok') return null;
  return ownerSteps(store, board, repo, path, origin, 'GitHub refused the hook write');
}

/** The id of the hook that now posts to `url`, read after a create; absent when the read cannot name it. */
async function createdHookId(deps: Deps, repo: string, url: string): Promise<number | undefined> {
  const hooks = await readHooks(deps, repo);
  return hooks === 'forbidden' ? undefined : (hooks.find((hook) => hook.url === url)?.id ?? undefined);
}

/** This server's hook with a fresh secret: `reused` when its fields were right, `updated` when they were not. */
async function reuseOrUpdate(
  deps: Deps,
  store: Store,
  board: string,
  repo: string,
  origin: string,
  path: string,
  mine: Hook,
  secret: string,
): Promise<HookReport> {
  const changed = !hookIsRight(mine);
  const hook: Hook = { ...mine, active: true, events: [...HOOK_EVENTS], contentType: HOOK_CONTENT_TYPE, secret };
  const refused = await guardedWrite(deps, store, board, repo, origin, path, hook);
  return refused ?? { repo, outcome: changed ? 'updated' : 'reused', hookId: mine.id ?? undefined };
}

/** Another server's hook with this server's hook name, reported and left alone until the owner names it. */
function leftAlone(repo: string, other: Hook): HookReport {
  return {
    repo,
    outcome: 'refused',
    leftAlone: other.id ?? undefined,
    reason: `another server's hook has this server's hook name; name it with --replace-hook ${other.id}`,
  };
}

/** This server's hook beside another hook with its name: both are left alone, and the owner is told what to remove. */
function besideMine(repo: string, other: Hook): HookReport {
  return {
    repo,
    outcome: 'refused',
    leftAlone: other.id ?? undefined,
    reason: `this server's hook exists beside another hook with its name (${other.id}); remove that hook on GitHub and run again`,
  };
}

/** The create, or the update of the hook the owner named with `--replace-hook`. */
async function createHookFor(
  deps: Deps,
  store: Store,
  board: string,
  repo: string,
  origin: string,
  path: string,
  other: Hook | undefined,
  secret: string,
): Promise<HookReport> {
  const intended = intendedUrl(origin, path);
  const hook: Hook = {
    id: other?.id ?? null,
    name: other?.name !== undefined && other.name !== '' ? other.name : 'web',
    active: true,
    events: [...HOOK_EVENTS],
    url: intended,
    contentType: HOOK_CONTENT_TYPE,
    secret,
  };
  const refused = await guardedWrite(deps, store, board, repo, origin, path, hook);
  if (refused !== null) return refused;
  const id = other === undefined ? await createdHookId(deps, repo, intended) : other.id;
  return { repo, outcome: other === undefined ? 'created' : 'updated', hookId: id ?? undefined };
}

/** The hook write: reuse this server's hook with a fresh secret, replace the one the owner named, or create one. */
async function writeHookFor(
  deps: Deps,
  store: Store,
  board: string,
  repo: string,
  origin: string,
  path: string,
  replaceHook: number | undefined,
): Promise<HookReport> {
  const secret = await readSecret(deps, deps.t3Home);
  if (!secret.ok) return { repo, outcome: 'refused', reason: `${secret.reason}; store one with cli.mjs secret first` };
  const hooks = await readHooks(deps, repo);
  if (hooks === 'forbidden') {
    return ownerSteps(store, board, repo, path, origin, `this server may not read the hooks of ${repo}`);
  }
  const value = secret.secret.toString('utf8');
  const intended = intendedUrl(origin, path);
  const name = hookNamePath(path);
  // A hook of this server's name on another origin or with another token counts as this name's hook: the path's
  // last segment is the token, and a reinstall can change it.
  const sameName = hooks.filter((hook) => hookNamePath(pathOf(hook.url)) === name);
  const mine = sameName.find((hook) => hook.url === intended);
  const others = sameName.filter((hook) => hook.url !== intended);
  if (mine !== undefined && others.length === 0) {
    return reuseOrUpdate(deps, store, board, repo, origin, path, mine, value);
  }
  // While another hook of this name exists, neither this server's hook nor a new one is created or changed.
  if (mine !== undefined && others.length > 0) return besideMine(repo, others[0]!);
  if (replaceHook !== undefined && !others.some((hook) => hook.id === replaceHook)) {
    return {
      repo,
      outcome: 'refused',
      reason: `there is no hook with this server's hook name and id ${replaceHook} to replace`,
    };
  }
  const other = others.find((hook) => hook.id === replaceHook) ?? others[0];
  if (other !== undefined && other.id !== replaceHook) return leftAlone(repo, other);
  return createHookFor(deps, store, board, repo, origin, path, other, value);
}

/**
 * `register-hook`: this server's tick hook for one repository of one board. The board is read fresh first: without a
 * board that names this server (or is held) and holds an item of the repository, nothing is written. A hook is this server's only
 * when its URL equals the full intended URL; it is reused with a fresh secret. Another server's hook with this server's
 * hook name is left alone unless the owner names it with `--replace-hook`. Without admin, or when GitHub refuses the
 * write, the owner's steps are printed and the repository is kept as an outstanding owner step.
 */
export async function registerHook(
  deps: Deps,
  store: Store,
  board: string,
  repo: string,
  opts: { origin?: string; replaceHook?: number; confirmed?: boolean } = {},
): Promise<HookReport> {
  if (!REPO_NAME.test(repo))
    return { repo, outcome: 'refused', reason: `not a repository name: ${repo.slice(0, 100)}` };
  const parsed = canonicalBoard(board);
  if (parsed === null) throw new Error(`not a GitHub Project board URL: ${board.slice(0, 100)}`);
  const fresh = await freshBoard(deps, parsed.url, repo);
  if (!fresh.ok) return { repo, outcome: 'refused', reason: fresh.reason };
  const path = await hookPath(deps.t3);
  if (path === null) {
    return {
      repo,
      outcome: 'refused',
      reason: 'the installed tick has no github hook path; run `cli.mjs install` again',
    };
  }
  const given = opts.origin === undefined ? undefined : opts.origin.trim();
  if (given !== undefined && given !== '') await recordOrigin(store, given);
  const origin = given === undefined || given === '' ? await originOf(store) : given;
  if (opts.confirmed === true) return confirmHook(deps, store, repo, path, origin);
  if (origin === null) return { repo, outcome: 'refused', reason: 'register-hook needs --origin <url>' };
  return writeHookFor(deps, store, parsed.url, repo, origin, path, opts.replaceHook);
}
