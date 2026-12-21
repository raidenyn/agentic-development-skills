import assert from 'node:assert/strict';
import { test } from 'node:test';
import { README, boardWorld, type BoardWorld } from '../../../../../tests/support/conductor/fake-driver.mts';
import { fakeKeyStore } from '../../../../../tests/support/conductor/fakes.mts';
import type { Hook } from './conductor.types.mts';
import { hookPath, hookReportText, recordTrigger, registerHook, ORIGIN_KEY, TRIGGERS_PREFIX } from './hooks.mts';

const ORIGIN = 'https://conductor.test';
const PATH = '/api/hooks/wf-project-conductor-tick.github/hook-token';
const SECRET = 'ab'.repeat(32);

/** A board that names this server, with the agent as an admin of its repository. */
function world(): BoardWorld {
  const w = boardWorld();
  w.state.readme = README;
  return w;
}

const repo = (w: BoardWorld): string => w.state.repo.nameWithOwner;
const board = (w: BoardWorld): string => `https://github.com/users/${w.state.repo.owner}/projects/1`;

/** The webhook secret file the registration reads, as `cli.mjs secret` leaves it. */
function withSecret(w: BoardWorld, secret = SECRET): void {
  w.deps.open = async () => ({
    stat: async () => ({ isFile: true, uid: 0, mode: 0o600 }),
    read: async () => Buffer.from(secret),
    close: async () => {},
  });
}

/** The repository's one hook, as the fake holds it. */
function hooksOf(w: BoardWorld): Hook[] {
  return (w.state.repoHooks[repo(w)] ?? []).map((hook) => ({
    id: hook.id,
    name: hook.name,
    active: hook.active,
    events: hook.events,
    url: hook.config.url,
    contentType: hook.config.content_type,
  }));
}

const right = (origin = ORIGIN): Hook => ({
  id: null,
  name: 'web',
  active: true,
  events: ['issues', 'pull_request'],
  url: `${origin}${PATH}`,
  contentType: 'json',
});

/** The world with one hook of this repository already, as an earlier registration left it. */
function withHook(w: BoardWorld, hook: Hook, secret?: string): void {
  w.state.repoHooks[repo(w)] = [
    {
      id: hook.id ?? 7,
      name: hook.name,
      active: hook.active,
      events: hook.events,
      config: { url: hook.url, content_type: hook.contentType },
      ...(secret === undefined ? {} : { secret }),
    },
  ];
  w.state.hookAccess[repo(w)] = 'admin';
}

const register = (w: BoardWorld, opts: { origin?: string; replaceHook?: number; confirmed?: boolean } = {}) =>
  registerHook(w.deps, w.store, board(w), repo(w), { origin: ORIGIN, ...opts });

test('Agent is an admin: one hook is created with this server URL, and no output holds the secret', async () => {
  const w = world();
  withSecret(w);
  const report = await register(w);
  assert.equal(report.outcome, 'created');
  const hooks = hooksOf(w);
  assert.equal(hooks.length, 1);
  assert.equal(hooks[0]?.url, `${ORIGIN}${PATH}`);
  assert.deepEqual(hooks[0]?.events, ['issues', 'pull_request']);
  assert.equal(hooks[0]?.contentType, 'json');
  assert.equal(w.state.repoHooks[repo(w)]?.[0]?.secret, SECRET);
  assert.equal(JSON.stringify(report).includes(SECRET), false);
  assert.equal(w.state.repoHooks[repo(w)]?.[0]?.id, 1);
  // The origin is this server's record, and the repository is no longer an owner step.
  assert.deepEqual(w.store.values.get(ORIGIN_KEY), { origin: ORIGIN });
  assert.equal((w.store.values.get(`${TRIGGERS_PREFIX}${repo(w)}`) as { ownerStep?: boolean }).ownerStep, false);
  // The command line prints a line and no owner steps.
  assert.deepEqual(report.steps, undefined);
  assert.match(hookReportText(report), /created the hook 1/);
});

test('Repository of a board that names a conductor thread: no hook is created or changed', async () => {
  const w = world();
  withSecret(w);
  w.state.readme = README.replace('server:env-1', 'thread-1');
  const report = await register(w);
  assert.equal(report.outcome, 'refused');
  assert.match(report.reason ?? '', /does not name this server/);
  assert.deepEqual(w.state.repoHooks, {});
  assert.deepEqual(w.gh.writes(), []);
});

test('Agent is not an admin: no hook is written and the owner steps hold the full URL', async () => {
  const w = world();
  withSecret(w);
  w.state.hookAccess[repo(w)] = 'none';
  const report = await register(w);
  assert.equal(report.outcome, 'owner-steps');
  const steps = (report.steps ?? []).join('\n');
  assert.match(steps, new RegExp(`${ORIGIN}${PATH}`));
  assert.match(steps, /application\/json/);
  assert.match(steps, /Issues/);
  assert.match(steps, /Pull requests/);
  assert.match(steps, /cli\.mjs secret --stdin/);
  assert.deepEqual(w.state.repoHooks, {});
  assert.deepEqual(w.gh.writes(), []);
  // The repository's hook is an outstanding owner step until the owner confirms it.
  const entry = w.store.values.get(`${TRIGGERS_PREFIX}${repo(w)}`) as { ownerStep?: boolean };
  assert.equal(entry.ownerStep, true);
});

test('Hook exists: no second hook is created, and the secret is set on every run', async () => {
  const w = world();
  withSecret(w);
  withHook(w, right(), 'old');
  const first = await register(w);
  assert.equal(first.outcome, 'reused');
  assert.equal(hooksOf(w).length, 1);
  assert.equal(w.state.repoHooks[repo(w)]?.[0]?.secret, SECRET);
  // A replaced secret reaches the same hook on the next run, and still no second hook appears.
  withSecret(w, 'cd'.repeat(32));
  await register(w);
  assert.equal(hooksOf(w).length, 1);
  assert.equal(w.state.repoHooks[repo(w)]?.[0]?.secret, 'cd'.repeat(32));
  assert.equal(w.gh.writes().filter((call) => call.includes('hooks')).length, 2);
});

test('an existing hook whose fields differ is updated', async () => {
  const w = world();
  withSecret(w);
  withHook(w, { ...right(), active: false, events: ['issues'], contentType: 'form' });
  const report = await register(w);
  assert.equal(report.outcome, 'updated');
  assert.equal(hooksOf(w)[0]?.active, true);
  assert.deepEqual(hooksOf(w)[0]?.events, ['issues', 'pull_request']);
  assert.equal(hooksOf(w)[0]?.contentType, 'json');
});

test('Hook of another server with the same hook name: left alone, reported, and replaced only on request', async () => {
  const w = world();
  withSecret(w);
  withHook(w, right('https://other.test'));
  const report = await register(w);
  assert.equal(report.outcome, 'refused');
  assert.equal(report.leftAlone, 7);
  assert.match(report.reason ?? '', /--replace-hook 7/);
  assert.equal(hooksOf(w).length, 1);
  assert.equal(hooksOf(w)[0]?.url, `https://other.test${PATH}`);
  assert.deepEqual(w.gh.writes(), []);
  // The owner names the hook: it is updated in place and no second one is created.
  const replaced = await register(w, { replaceHook: 7 });
  assert.equal(replaced.outcome, 'updated');
  assert.equal(hooksOf(w).length, 1);
  assert.equal(hooksOf(w)[0]?.url, `${ORIGIN}${PATH}`);
});

test('a hook of the same name on another token is left alone, and the named id is replaced', async () => {
  const w = world();
  withSecret(w);
  withHook(w, { ...right(), url: `${ORIGIN}${PATH.replace('hook-token', 'old-token')}` });
  const report = await register(w);
  assert.equal(report.outcome, 'refused');
  assert.equal(report.leftAlone, 7);
  assert.match(report.reason ?? '', /--replace-hook 7/);
  assert.equal(hooksOf(w).length, 1);
  assert.deepEqual(w.gh.writes(), []);
  // The owner names the old hook: it is updated in place into this server's hook, and no second one appears.
  const replaced = await register(w, { replaceHook: 7 });
  assert.equal(replaced.outcome, 'updated');
  assert.equal(hooksOf(w).length, 1);
  assert.equal(hooksOf(w)[0]?.url, `${ORIGIN}${PATH}`);
  assert.equal(hooksOf(w)[0]?.id, 7);
});

test('the right hook beside another hook of this name: neither is created or changed', async () => {
  const w = world();
  withSecret(w);
  w.state.repoHooks[repo(w)] = [
    {
      id: 3,
      name: 'web',
      active: true,
      events: ['issues', 'pull_request'],
      config: { url: `${ORIGIN}${PATH}`, content_type: 'json' },
    },
    {
      id: 7,
      name: 'web',
      active: true,
      events: ['issues', 'pull_request'],
      config: { url: `${ORIGIN}${PATH.replace('hook-token', 'old-token')}`, content_type: 'json' },
    },
  ];
  const report = await register(w);
  assert.equal(report.outcome, 'refused');
  assert.equal(report.leftAlone, 7);
  assert.match(report.reason ?? '', /remove that hook on GitHub/);
  assert.deepEqual(w.gh.writes(), []);
  assert.equal(w.state.repoHooks[repo(w)]?.[0]?.secret, undefined);
  // Naming the stray hook does not make a duplicate of this server's hook either.
  const named = await register(w, { replaceHook: 7 });
  assert.equal(named.outcome, 'refused');
  assert.deepEqual(w.gh.writes(), []);
  assert.deepEqual(
    hooksOf(w).map((hook) => hook.id),
    [3, 7],
  );
});

test('Admin whose write is refused: the owner steps are printed', async () => {
  const w = world();
  withSecret(w);
  w.state.hooks = {
    'hook-write': (state) => {
      state.hookAccess[repo(w)] = 'none';
    },
  };
  const report = await register(w);
  assert.equal(report.outcome, 'owner-steps');
  assert.match((report.steps ?? []).join('\n'), new RegExp(`${ORIGIN}${PATH}`));
  assert.deepEqual(w.state.repoHooks, {});
});

test('--confirmed is refused when the agent can read the hooks and finds the hook wrong', async () => {
  const w = world();
  withHook(w, { ...right(), url: 'https://other.test/api/hooks/wf-project-conductor-tick.github/other-token' });
  const report = await register(w, { origin: undefined, confirmed: true });
  assert.equal(report.outcome, 'refused');
  assert.match(report.reason ?? '', /not right/);
  assert.equal(w.store.values.get(`${TRIGGERS_PREFIX}${repo(w)}`), undefined);
});

for (const { name, over } of [
  { name: 'inactive', over: { active: false } },
  { name: 'wrong events', over: { events: ['push'] } },
  { name: 'wrong content type', over: { contentType: 'form' } },
]) {
  test(`--confirmed is refused when the readable hook has ${name}`, async () => {
    const w = world();
    withHook(w, { ...right(), ...over });
    const report = await register(w, { origin: undefined, confirmed: true });
    assert.equal(report.outcome, 'refused');
    assert.match(report.reason ?? '', /not right/);
    // Nothing is confirmed and no owner step is cleared.
    assert.equal(w.store.values.get(`${TRIGGERS_PREFIX}${repo(w)}`), undefined);
  });
}

test('--confirmed without admin is accepted as the owner confirmation, not verified', async () => {
  const w = world();
  w.state.hookAccess[repo(w)] = 'none';
  const report = await register(w, { origin: undefined, confirmed: true });
  assert.equal(report.outcome, 'confirmed');
  assert.match(report.reason ?? '', /not verified/);
  const entry = w.store.values.get(`${TRIGGERS_PREFIX}${repo(w)}`) as { ownerStep?: boolean; confirmed?: boolean };
  assert.equal(entry.ownerStep, false);
  assert.equal(entry.confirmed, true);
});

test('--confirmed with a right hook clears the owner step', async () => {
  const w = world();
  w.store.values.set(`${TRIGGERS_PREFIX}${repo(w)}`, { ownerStep: true });
  withHook(w, right());
  const report = await register(w, { origin: undefined, confirmed: true });
  assert.equal(report.outcome, 'confirmed');
  const entry = w.store.values.get(`${TRIGGERS_PREFIX}${repo(w)}`) as { ownerStep?: boolean; confirmed?: boolean };
  assert.equal(entry.ownerStep, false);
  assert.equal(entry.confirmed, false);
});

test('a missing secret file refuses the registration before any hook write', async () => {
  const w = world();
  const report = await register(w);
  assert.equal(report.outcome, 'refused');
  assert.match(report.reason ?? '', /secret file/);
  assert.deepEqual(w.gh.writes(), []);
});

test('Board renamed between the read and the hook write: nothing is written', async () => {
  const w = world();
  withSecret(w);
  w.state.hooks = {
    hooks: (state) => {
      state.readme = README.replace('server:env-1', 'server:env-2');
    },
  };
  const report = await register(w);
  assert.equal(report.outcome, 'refused');
  assert.match(report.reason ?? '', /does not name this server/);
  assert.deepEqual(w.state.repoHooks, {});
  assert.deepEqual(w.gh.writes(), []);
});

test('Held board: the hook is registered as for a board that names this server', async () => {
  const w = world();
  withSecret(w);
  w.state.readme = README.replace('server:env-1', 'held');
  const report = await register(w);
  assert.equal(report.outcome, 'created');
  assert.equal(hooksOf(w).length, 1);
});

test('a held board without an item of the repository refuses the registration', async () => {
  const w = world();
  withSecret(w);
  w.state.readme = README.replace('server:env-1', 'held');
  const report = await registerHook(w.deps, w.store, board(w), 'other/repo', { origin: ORIGIN });
  assert.equal(report.outcome, 'refused');
  assert.match(report.reason ?? '', /holds no item/);
  assert.deepEqual(w.gh.writes(), []);
});

test('a held board that names another server before the write: nothing is written', async () => {
  const w = world();
  withSecret(w);
  w.state.readme = README.replace('server:env-1', 'held');
  w.state.hooks = {
    hooks: (state) => {
      state.readme = README.replace('server:env-1', 'server:env-2');
    },
  };
  const report = await register(w);
  assert.equal(report.outcome, 'refused');
  assert.match(report.reason ?? '', /does not name this server/);
  assert.deepEqual(w.state.repoHooks, {});
  assert.deepEqual(w.gh.writes(), []);
});

test('a board renamed to another server refuses the registration', async () => {
  const w = world();
  withSecret(w);
  w.state.readme = README.replace('server:env-1', 'server:env-2');
  const report = await register(w);
  assert.equal(report.outcome, 'refused');
  assert.deepEqual(w.gh.writes(), []);
});

test('a board that holds no item of the repository refuses the registration', async () => {
  const w = world();
  withSecret(w);
  const report = await registerHook(w.deps, w.store, board(w), 'other/repo', { origin: ORIGIN });
  assert.equal(report.outcome, 'refused');
  assert.match(report.reason ?? '', /holds no item of other\/repo/);
  assert.deepEqual(w.gh.writes(), []);
});

test('hookPath reads the github path and answers null when the tick has none', async () => {
  const w = world();
  assert.equal(await hookPath(w.deps.t3), PATH);
  w.hookPaths.length = 0;
  assert.equal(await hookPath(w.deps.t3), null);
});

test('Task 17: hookPath ignores another workflow github hook and finds the tick workflow one', async () => {
  const w = world();
  w.hookPaths.splice(0, 1, {
    workflow: 'some-other-workflow',
    name: 'github',
    path: '/api/hooks/wf-some-other-workflow.github/other-token',
  });
  assert.equal(await hookPath(w.deps.t3), null);
  w.hookPaths.push({ workflow: 'project-conductor-tick', name: 'github', path: PATH });
  assert.equal(await hookPath(w.deps.t3), PATH);
});

test('Task 17: an unknown --replace-hook id is refused and creates no hook', async () => {
  const w = world();
  withSecret(w);
  withHook(w, right('https://other.test'));
  const report = await register(w, { replaceHook: 999 });
  assert.equal(report.outcome, 'refused');
  assert.match(report.reason ?? '', /no hook.*999/);
  assert.equal(hooksOf(w).length, 1);
  assert.equal(hooksOf(w)[0]?.id, 7);
  assert.deepEqual(w.gh.writes(), []);
});

test('Task 17: recordTrigger writes nothing when the trigger entry read fails', async () => {
  const initial = { ownerStep: true, confirmed: true, lastCheck: 'old', firstConducted: 'first' };
  const store = fakeKeyStore({ [`${TRIGGERS_PREFIX}o/r`]: initial });
  let puts = 0;
  const put = store.put;
  store.put = async (key, value) => {
    puts += 1;
    return put(key, value);
  };
  store.get = async () => ({ failed: 'the store is down' });
  await recordTrigger(store, 'o/r', { lastCheck: 'new' });
  assert.equal(puts, 0);
  assert.deepEqual(store.values.get(`${TRIGGERS_PREFIX}o/r`), initial);
});
