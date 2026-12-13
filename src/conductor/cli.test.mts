import assert from 'node:assert/strict';
import * as nodeFs from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { boardState, fakeGitHub } from '../../tests/support/conductor/fake-github.mts';
import { fakeCaller } from '../../tests/support/conductor/fakes.mts';
import { tempDir } from '../../tests/support/temp.mts';
import { main } from './cli.mts';
import type { InstallSource } from './lib/conductor.types.mts';

async function setup() {
  const t = await tempDir({
    files: { 'm/conductor.mjs': 'c\n', 'm/cli.mjs': 'cli\n', 'm/lib/a.mjs': 'a\n', 't/start.md': 's\n' },
  });
  const source: InstallSource = { modulesDir: join(t.dir, 'm'), templatesDir: join(t.dir, 't') };
  const target = join(t.dir, 'out');
  await nodeFs.mkdir(target);
  const t3 = fakeCaller([
    [/^workflow list /, { stdout: '[]' }],
    [/^workflow store list /, { stdout: '[]' }],
    [/^workflow start /, { stdout: ' started run-1\n' }],
  ]);
  const outs: string[] = [];
  const errs: string[] = [];
  const state = boardState();
  state.repo.nameWithOwner = 'o/r';
  state.item.issue.number = 7;
  state.item.fields.status = { name: 'Ready', updatedAt: '2026-12-13T04:00:00Z' };
  const deps = {
    gh: fakeGitHub(state),
    t3,
    env: {},
    home: '/nowhere',
    source,
    out: (s: string) => outs.push(s),
    err: (s: string) => errs.push(s),
  };
  return { t, target, t3, outs, errs, deps };
}

test('install copies the source and prints the count, then check passes', async () => {
  const s = await setup();
  assert.equal(await main(['install', '--dir', s.target], s.deps), 0);
  assert.match(s.outs.join('\n'), /installed \d+ files/);
  assert.doesNotMatch(s.outs.join('\n'), /restart the T3 server/);
  assert.equal(await nodeFs.readFile(join(s.target, 'project-conductor/lib/a.mjs'), 'utf8'), 'a\n');
  s.outs.length = 0;
  assert.equal(await main(['check', '--dir', s.target], s.deps), 0);
  assert.doesNotMatch(s.outs.join('\n'), /missing/);
  await s.t.cleanup();
});

test('a second install prints the restart hint', async () => {
  const s = await setup();
  await main(['install', '--dir', s.target], s.deps);
  s.outs.length = 0;
  await main(['install', '--dir', s.target], s.deps);
  assert.ok(s.outs.includes('If a run does not use the new code, restart the T3 server.'));
  await s.t.cleanup();
});

test('check on an empty folder returns 1 and prints each missing file', async () => {
  const s = await setup();
  assert.equal(await main(['check', '--dir', s.target], s.deps), 1);
  const text = s.outs.join('\n');
  assert.match(text, /missing project-conductor\/conductor\.mjs/);
  assert.match(text, /missing project-conductor\/templates\/start\.md/);
  await s.t.cleanup();
});

test('remove takes the install away', async () => {
  const s = await setup();
  await main(['install', '--dir', s.target], s.deps);
  assert.equal(await main(['remove', '--dir', s.target], s.deps), 0);
  assert.deepEqual(await nodeFs.readdir(s.target), []);
  await s.t.cleanup();
});

test('install refused by a run returns 1 and names it on stderr', async () => {
  const s = await setup();
  s.deps.t3 = fakeCaller([
    [
      /^workflow list --status waiting/,
      { stdout: JSON.stringify([{ workflow: 'project-conductor-task', runId: 'r7' }]) },
    ],
    [/^workflow list /, { stdout: '[]' }],
    [/^workflow store list /, { stdout: '[]' }],
  ]);
  assert.equal(await main(['install', '--dir', s.target], s.deps), 1);
  assert.match(s.errs.join('\n'), /r7/);
  await s.t.cleanup();
});

test('start calls t3 workflow start and passes its text through unchanged', async () => {
  const s = await setup();
  const board = 'https://github.com/users/u/projects/6';
  assert.equal(await main(['start', '--board', board, '--issue', 'O/R#7', '--project', '/p'], s.deps), 0);
  const call = s.t3.calls.find((c) => c.startsWith('workflow start'));
  const input = { board, repo: 'o/r', issue: 7, attempt: 1, ready: '2026-12-13T04:00:00Z', project: '/p' };
  assert.equal(
    call,
    `workflow start project-conductor-task --input ${JSON.stringify(input)} --key o/r#7 attempt 1 ready 2026-12-13T04:00:00Z`,
  );
  assert.deepEqual(s.outs, ['started run-1']);
  await s.t.cleanup();
});

test('start refuses a task that is not Ready', async () => {
  const s = await setup();
  const state = boardState();
  state.repo.nameWithOwner = 'o/r';
  state.item.issue.number = 7;
  s.deps.gh = fakeGitHub(state);
  const board = 'https://github.com/users/u/projects/6';
  assert.equal(await main(['start', '--board', board, '--issue', 'O/R#7', '--project', '/p'], s.deps), 1);
  assert.match(s.errs.join('\n'), /not Ready: Status is Backlog/);
  assert.equal(
    s.t3.calls.some((c) => c.startsWith('workflow start')),
    false,
  );
  await s.t.cleanup();
});

test('an unknown command returns 2 with a usage line', async () => {
  const s = await setup();
  assert.equal(await main(['bogus'], s.deps), 2);
  assert.match(s.errs.join('\n'), /usage:/);
  assert.equal(await main(['start', '--board', 'x'], s.deps), 2);
  await s.t.cleanup();
});

test('importing cli.mts makes no t3 or gh call', async () => {
  const mod = await import('./cli.mts');
  assert.equal(typeof mod.main, 'function');
});
