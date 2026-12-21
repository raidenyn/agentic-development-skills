import assert from 'node:assert/strict';
import * as nodeFs from 'node:fs/promises';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { README } from '../../../../tests/support/conductor/fake-driver.mts';
import { boardState, fakeGitHub, issueKey } from '../../../../tests/support/conductor/fake-github.mts';
import { fakeCaller } from '../../../../tests/support/conductor/fakes.mts';
import { tempDir } from '../../../../tests/support/temp.mts';
import { main } from './cli.mts';
import type { InstallSource } from './lib/conductor.types.mts';
import { CLOSE_TITLE } from './lib/owner.mts';

async function setup(t: TestContext) {
  const tmp = await tempDir({
    files: { 'm/conductor.mjs': 'c\n', 'm/cli.mjs': 'cli\n', 'm/lib/a.mjs': 'a\n', 't/start.md': 's\n' },
  });
  const source: InstallSource = { modulesDir: join(tmp.dir, 'm'), templatesDir: join(tmp.dir, 't') };
  const target = join(tmp.dir, 'out');
  await nodeFs.mkdir(target);
  const t3 = fakeCaller([
    [/^workflow list /, { stdout: '[]' }],
    [/^workflow store list /, { stdout: '[]' }],
    [/^workflow start /, { stdout: STARTED }],
  ]);
  const outs: string[] = [];
  const errs: string[] = [];
  const state = boardState();
  state.repo.nameWithOwner = 'o/r';
  state.item.issue.number = 7;
  state.item.fields.status = { name: 'Ready', updatedAt: '2026-12-13T04:00:00Z' };
  // The files the secret command reads and writes, the standard input it may read, and the failures to raise.
  const files = new Map<string, { data: string; mode: number }>();
  const wrote: { path: string; data: string; mode: number; exclusive: boolean }[] = [];
  const renamed: { from: string; to: string }[] = [];
  const removed: string[] = [];
  const stdin = { text: '' };
  const faults = { stat: null as NodeJS.ErrnoException | null, rename: null as NodeJS.ErrnoException | null };
  const deps = {
    gh: fakeGitHub(state),
    t3,
    env: {},
    home: '/nowhere',
    cwd: '/nowhere',
    source,
    out: (s: string) => outs.push(s),
    err: (s: string) => errs.push(s),
    writeFile: async (path: string, data: string, opts: { mode: number; exclusive?: boolean }) => {
      // A file that appeared between the check and the write is refused, as an exclusive create does.
      if (opts.exclusive === true && files.has(path)) throw fault('EEXIST', path);
      wrote.push({ path, data, mode: opts.mode, exclusive: opts.exclusive === true });
      files.set(path, { data, mode: opts.mode });
    },
    rename: async (from: string, to: string) => {
      if (faults.rename !== null) throw faults.rename;
      renamed.push({ from, to });
      const file = files.get(from);
      if (file === undefined) throw fault('ENOENT', from);
      files.delete(from);
      files.set(to, file);
    },
    remove: async (path: string) => {
      removed.push(path);
      files.delete(path);
    },
    stat: async (path: string) => {
      if (faults.stat !== null) throw faults.stat;
      const file = files.get(path);
      if (file === undefined) throw fault('ENOENT', path);
      return { isFile: true, uid: 1000, mode: file.mode };
    },
    now: () => new Date('2026-12-13T07:00:00Z'),
    random: () => Buffer.from(TEMP_SUFFIX, 'hex'),
    stdin: async () => stdin.text,
    sleep: async () => {},
  };
  t.after(tmp.cleanup);
  return { t3, target, outs, errs, deps, files, wrote, renamed, removed, stdin, faults, tmp, state };
}

const SECRET_PATH = '/nowhere/.t3/userdata/secrets/project-conductor-webhook';
/** The hex this file's fake `random` gives: the secret it generates and the suffix of its replacement's temp file. */
const TEMP_SUFFIX = 'ab'.repeat(32);
const TEMP_PATH = `${SECRET_PATH}.${TEMP_SUFFIX}.tmp`;
/** The JSON `t3 workflow start --json` prints, as T3 0.1.15 does: the run under `run`, its steps beside it. */
const STARTED = JSON.stringify({
  run: {
    runId: 'run-1',
    workflow: 'project-conductor-tick',
    status: 'running',
    title: 'project-conductor-tick hand/o/r',
    detail: null,
  },
  steps: [],
});

/** A file-system failure the fakes raise, with the `code` the command reads. */
function fault(code: string, path: string = SECRET_PATH): NodeJS.ErrnoException {
  return Object.assign(new Error(`${code}: ${path}`), { code, path });
}

test('install copies the source and prints the count, then check passes', async (t) => {
  const s = await setup(t);
  assert.equal(await main(['install', '--dir', s.target], s.deps), 0);
  assert.match(s.outs.join('\n'), /installed \d+ files/);
  assert.doesNotMatch(s.outs.join('\n'), /restart the T3 server/);
  assert.equal(await nodeFs.readFile(join(s.target, 'project-conductor/lib/a.mjs'), 'utf8'), 'a\n');
  assert.equal(await nodeFs.readFile(join(s.target, 'project-conductor/templates/start.md'), 'utf8'), 's\n');
  s.outs.length = 0;
  assert.equal(await main(['check', '--dir', s.target], s.deps), 0);
  assert.doesNotMatch(s.outs.join('\n'), /missing/);
});

test('a second install prints the restart hint', async (t) => {
  const s = await setup(t);
  await main(['install', '--dir', s.target], s.deps);
  s.outs.length = 0;
  await main(['install', '--dir', s.target], s.deps);
  assert.ok(s.outs.includes('If a run does not use the new code, restart the T3 server.'));
});

test('check on an empty folder returns 1 and prints each missing file', async (t) => {
  const s = await setup(t);
  assert.equal(await main(['check', '--dir', s.target], s.deps), 1);
  const text = s.outs.join('\n');
  assert.match(text, /missing project-conductor\/conductor\.mjs/);
  assert.match(text, /missing project-conductor\/templates\/start\.md/);
});

test('remove takes the install away', async (t) => {
  const s = await setup(t);
  await main(['install', '--dir', s.target], s.deps);
  assert.equal(await main(['remove', '--dir', s.target], s.deps), 0);
  assert.deepEqual(await nodeFs.readdir(s.target), []);
});

test('install refused by a run returns 1 and names it on stderr', async (t) => {
  const s = await setup(t);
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
});

/** The `--key` of a `workflow start` command line. */
const keyOf = (call: string): string => /--key (\S+)(?: --json)?$/.exec(call)?.[1] ?? '';

/** A t3 caller whose tick ends at once with `results`, after a start that answers the JSON `run.runId`. */
function finishedTick(results: unknown): ReturnType<typeof fakeCaller> {
  const result = { outcome: 'completed', results };
  return fakeCaller([
    [/^workflow start project-conductor-tick /, { stdout: STARTED }],
    [/^workflow show run-1 --json$/, { stdout: JSON.stringify({ run: { status: 'completed', result }, steps: [] }) }],
    [/^workflow show run-2 --json$/, { stdout: JSON.stringify({ run: { status: 'completed' }, steps: [] }) }],
  ]);
}

/** A finished tick whose replacement run `run-2` answers `replies` on its successive reads. */
function replacingTick(
  replies: (Record<string, unknown> | string)[],
  results: unknown = reportedRestart(),
): ReturnType<typeof fakeCaller> {
  let polled = 0;
  const result = { outcome: 'completed', results };
  return fakeCaller([
    [/^workflow start project-conductor-tick /, { stdout: STARTED }],
    [/^workflow show run-1 --json$/, { stdout: JSON.stringify({ status: 'completed', result }) }],
    [
      /^workflow show run-2 --json$/,
      () => {
        const reply = replies[Math.min(polled++, replies.length - 1)];
        return { stdout: JSON.stringify(typeof reply === 'string' ? { status: reply } : reply) };
      },
    ],
  ]);
}

/** One board result holding the restart report the tick made for the hinted item. */
function reportedRestart(over: Record<string, unknown> = {}) {
  return [
    {
      board: 'https://github.com/users/u/projects/6',
      phases: ['stuck'],
      gaps: [],
      notes: [],
      restart: {
        issue: 'o/r#7',
        attempt: 2,
        outcome: 'restarted',
        runId: 'run-2',
        command: 'cli.mjs restart --board https://github.com/users/u/projects/6 o/r#7 attempt 2',
        ...over,
      },
    },
  ];
}

test('restart starts a tick for the board under a fresh hand key', async (t) => {
  const s = await setup(t);
  const board = 'https://github.com/users/u/projects/6';
  // Each command passes a value of its own, so two commands are never one run.
  let n = 0;
  s.deps.random = () => Buffer.from(`${(++n).toString(16).padStart(2, '0')}`.repeat(32), 'hex');
  s.deps.t3 = finishedTick(reportedRestart());
  assert.equal(await main(['restart', '--board', board, 'O/R#7', 'attempt', '2'], s.deps), 0);
  assert.equal(await main(['restart', '--board', board, 'o/r#7', 'attempt', '2'], s.deps), 0);
  const starts = s.deps.t3.calls.filter((call) => call.startsWith('workflow start project-conductor-tick'));
  assert.equal(starts.length, 2, s.deps.t3.calls.join('\n'));
  const payload = { manual: true, board, restart: { repo: 'O/R', issue: 7, attempt: 2 } };
  const prefix = `workflow start project-conductor-tick --input ${JSON.stringify(payload)} --key hand/${board}/2026-12-13T07:00:00.000Z/`;
  assert.ok(starts[0]!.startsWith(prefix), starts[0]);
  // Only the key's value differs: the two commands are two runs.
  assert.notEqual(keyOf(starts[0]!), keyOf(starts[1]!));
});

test('restart prints the final report of the tick, naming the restart run', async (t) => {
  const s = await setup(t);
  const board = 'https://github.com/users/u/projects/6';
  s.deps.t3 = replacingTick(['completed']);
  assert.equal(await main(['restart', '--board', board, 'o/r#7', 'attempt', '2'], s.deps), 0);
  const text = s.outs.join('\n');
  assert.match(text, /restart o\/r#7 attempt 2: restarted/);
  assert.match(text, /run run-2/);
  assert.match(text, /cli\.mjs restart --board https:\/\/github\.com\/users\/u\/projects\/6 o\/r#7 attempt 2/);
});

test('restart prints a pending report naming the tick run when ten minutes pass', async (t) => {
  const s = await setup(t);
  const board = 'https://github.com/users/u/projects/6';
  s.deps.t3 = fakeCaller([
    [/^workflow start project-conductor-tick /, { stdout: STARTED }],
    [/^workflow show run-1 --json$/, { stdout: JSON.stringify({ status: 'running' }) }],
  ]);
  assert.equal(await main(['restart', '--board', board, 'o/r#7', 'attempt', '2'], s.deps), 0);
  const text = s.outs.join('\n');
  assert.match(text, /pending/);
  assert.match(text, /run-1/);
  assert.equal(s.deps.t3.calls.filter((call) => call === 'workflow show run-1 --json').length, 11);
});

test('restart waits for the replacement run and then prints the final report', async (t) => {
  const s = await setup(t);
  const board = 'https://github.com/users/u/projects/6';
  s.deps.t3 = replacingTick(['running', 'completed']);
  assert.equal(await main(['restart', '--board', board, 'o/r#7', 'attempt', '2'], s.deps), 0);
  const text = s.outs.join('\n');
  assert.match(text, /restart o\/r#7 attempt 2: restarted/);
  assert.match(text, /run run-2/);
  assert.equal(s.deps.t3.calls.filter((call) => call === 'workflow show run-2 --json').length, 2);
});

test('restart prints a pending report when the replacement run asks', async (t) => {
  const s = await setup(t);
  const board = 'https://github.com/users/u/projects/6';
  s.deps.t3 = replacingTick([
    {
      run: { status: 'waiting', detail: null },
      steps: [{ name: 'ask-1', kind: 'ask', status: 'waiting', endedAt: null }],
    },
    'completed',
  ]);
  assert.equal(await main(['restart', '--board', board, 'o/r#7', 'attempt', '2'], s.deps), 0);
  const text = s.outs.join('\n');
  assert.match(text, /pending/);
  assert.match(text, /run-2/);
  assert.equal(s.deps.t3.calls.filter((call) => call === 'workflow show run-2 --json').length, 1);
});

for (const kind of ['checks', 'merge']) {
  test(`restart keeps waiting while the replacement waits for ${kind}`, async (t) => {
    const s = await setup(t);
    const board = 'https://github.com/users/u/projects/6';
    s.deps.t3 = replacingTick([
      {
        status: 'waiting',
        detail: `pull request ${kind}`,
        steps: [
          { name: 'ask-1', kind: 'ask', status: 'completed', endedAt: '2026-12-13T06:00:00Z' },
          { name: `pr-${kind}`, kind: 'pr-wait', status: 'waiting', endedAt: null },
        ],
      },
      'completed',
    ]);

    assert.equal(await main(['restart', '--board', board, 'o/r#7', 'attempt', '2'], s.deps), 0);
    assert.match(s.outs.join('\n'), /restart o\/r#7 attempt 2: restarted/);
    assert.equal(s.deps.t3.calls.filter((call) => call === 'workflow show run-2 --json').length, 2);
  });
}

for (const outcome of ['stopped', 'skipped'] as const) {
  test(`an ended tick whose run is ${outcome} reports its end, never pending`, async (t) => {
    const s = await setup(t);
    const board = 'https://github.com/users/u/projects/6';
    s.deps.t3 = fakeCaller([
      [/^workflow start project-conductor-tick /, { stdout: STARTED }],
      [
        /^workflow show run-1 --json$/,
        {
          stdout: JSON.stringify({
            run: { status: outcome, result: { outcome, reason: 'no free slot' } },
            steps: [],
          }),
        },
      ],
    ]);
    assert.equal(await main(['restart', '--board', board, 'o/r#7', 'attempt', '2'], s.deps), 0);
    const text = s.outs.join('\n');
    assert.doesNotMatch(text, /pending/);
    assert.match(text, new RegExp(`run-1 ended ${outcome}: no free slot`));
    assert.match(text, /cli\.mjs restart --board https:\/\/github\.com\/users\/u\/projects\/6 o\/r#7 attempt 2/);
  });
}

test('an ended tick without any result reports its status, never pending', async (t) => {
  const s = await setup(t);
  const board = 'https://github.com/users/u/projects/6';
  s.deps.t3 = fakeCaller([
    [/^workflow start project-conductor-tick /, { stdout: STARTED }],
    [/^workflow show run-1 --json$/, { stdout: JSON.stringify({ run: { status: 'completed' }, steps: [] }) }],
  ]);
  assert.equal(await main(['restart', '--board', board, 'o/r#7', 'attempt', '2'], s.deps), 0);
  const text = s.outs.join('\n');
  assert.doesNotMatch(text, /pending/);
  assert.match(text, /run-1 ended completed/);
});

test('a start answer without run.runId is an error, not a started run', async (t) => {
  const s = await setup(t);
  const board = 'https://github.com/users/u/projects/6';
  s.deps.t3 = fakeCaller([
    [/^workflow start project-conductor-tick /, { stdout: JSON.stringify({ run: { status: 'running' }, steps: [] }) }],
  ]);
  assert.equal(await main(['tick', '--board', board], s.deps), 1);
  assert.match(s.errs.join('\n'), /run\.runId/);
  assert.doesNotMatch(s.outs.join('\n'), /still running/);
});

test('show reads that keep failing end a tick wait as an error after repeated polls', async (t) => {
  const s = await setup(t);
  const board = 'https://github.com/users/u/projects/6';
  let sleeps = 0;
  s.deps.sleep = async () => {
    sleeps += 1;
  };
  s.deps.t3 = fakeCaller([
    [/^workflow start project-conductor-tick /, { stdout: STARTED }],
    [/^workflow show run-1 --json$/, { code: 1, stderr: 'no such run' }],
  ]);
  assert.equal(await main(['tick', '--board', board], s.deps), 1);
  assert.match(s.errs.join('\n'), /cannot be read/);
  assert.equal(s.deps.t3.calls.filter((call) => call === 'workflow show run-1 --json').length, 3);
  assert.equal(sleeps, 2);
});

test('a transient show failure is retried on the next poll, not treated as the end', async (t) => {
  const s = await setup(t);
  const board = 'https://github.com/users/u/projects/6';
  let reads = 0;
  const result = { outcome: 'completed', results: reportedRestart() };
  s.deps.t3 = fakeCaller([
    [/^workflow start project-conductor-tick /, { stdout: STARTED }],
    [
      /^workflow show run-1 --json$/,
      () => {
        reads += 1;
        if (reads === 1) return { code: 1, stderr: 'no such run' };
        return { stdout: JSON.stringify({ run: { status: 'completed', result }, steps: [] }) };
      },
    ],
    [/^workflow show run-2 --json$/, { stdout: JSON.stringify({ run: { status: 'completed' }, steps: [] }) }],
  ]);
  assert.equal(await main(['tick', '--board', board], s.deps), 0);
  assert.equal(reads, 2);
  assert.deepEqual(s.errs, []);
  assert.match(s.outs.join('\n'), /board https:\/\/github\.com\/users\/u\/projects\/6/);
});

test('restart retries a transient show failure and still reports the started replacement', async (t) => {
  const s = await setup(t);
  const board = 'https://github.com/users/u/projects/6';
  let reads = 0;
  const result = { outcome: 'completed', results: reportedRestart() };
  s.deps.t3 = fakeCaller([
    [/^workflow start project-conductor-tick /, { stdout: STARTED }],
    [/^workflow show run-1 --json$/, { stdout: JSON.stringify({ run: { status: 'completed', result }, steps: [] }) }],
    [
      /^workflow show run-2 --json$/,
      () => {
        reads += 1;
        if (reads === 1) return { code: 1, stderr: 'transient failure' };
        return { stdout: JSON.stringify({ run: { status: 'completed' }, steps: [] }) };
      },
    ],
  ]);
  assert.equal(await main(['restart', '--board', board, 'o/r#7', 'attempt', '2'], s.deps), 0);
  const text = s.outs.join('\n');
  assert.match(text, /restart o\/r#7 attempt 2: restarted/);
  assert.match(text, /run run-2/);
  assert.equal(reads, 2);
  assert.deepEqual(s.errs, []);
});

test('restart reports an error only after the replacement run keeps failing to read', async (t) => {
  const s = await setup(t);
  const board = 'https://github.com/users/u/projects/6';
  let reads = 0;
  let sleeps = 0;
  s.deps.sleep = async () => {
    sleeps += 1;
  };
  const result = { outcome: 'completed', results: reportedRestart() };
  s.deps.t3 = fakeCaller([
    [/^workflow start project-conductor-tick /, { stdout: STARTED }],
    [/^workflow show run-1 --json$/, { stdout: JSON.stringify({ run: { status: 'completed', result }, steps: [] }) }],
    [
      /^workflow show run-2 --json$/,
      () => {
        reads += 1;
        return { code: 1, stderr: 'no such run' };
      },
    ],
  ]);
  assert.equal(await main(['restart', '--board', board, 'o/r#7', 'attempt', '2'], s.deps), 1);
  assert.match(s.errs.join('\n'), /run run-2 cannot be read/);
  assert.equal(reads, 3);
  assert.equal(sleeps, 2);
});

test('restart keeps waiting for a newly started run that waits without a detail', async (t) => {
  const s = await setup(t);
  const board = 'https://github.com/users/u/projects/6';
  // A run that has just started waits for its pool and carries no detail: it is not asking the owner.
  s.deps.t3 = replacingTick(['waiting', 'completed']);
  assert.equal(await main(['restart', '--board', board, 'o/r#7', 'attempt', '2'], s.deps), 0);
  const text = s.outs.join('\n');
  assert.match(text, /restart o\/r#7 attempt 2: restarted/);
  assert.equal(text.includes('pending'), false, text);
  assert.equal(s.deps.t3.calls.filter((call) => call === 'workflow show run-2 --json').length, 2);
});

test('restart waits for a pending replacement and prints the final report', async (t) => {
  const s = await setup(t);
  const board = 'https://github.com/users/u/projects/6';
  s.deps.t3 = replacingTick(['running', 'completed'], reportedRestart({ outcome: 'pending' }));
  assert.equal(await main(['restart', '--board', board, 'o/r#7', 'attempt', '2'], s.deps), 0);
  const text = s.outs.join('\n');
  assert.equal(text.includes('pending'), false, text);
  assert.match(text, /run-2/);
  assert.equal(s.deps.t3.calls.filter((call) => call === 'workflow show run-2 --json').length, 2);
});

test('restart stops waiting once the replacement records step 14, even without a comment id in the report', async (t) => {
  const s = await setup(t);
  const board = 'https://github.com/users/u/projects/6';
  let reads = 0;
  s.deps.t3 = fakeCaller([
    [/^workflow start project-conductor-tick /, { stdout: STARTED }],
    [
      /^workflow show run-1 --json$/,
      { stdout: JSON.stringify({ status: 'completed', result: { outcome: 'completed', results: reportedRestart() } }) },
    ],
    [/^workflow show run-2 --json$/, () => ({ stdout: JSON.stringify({ status: 'running' }) })],
    [
      /^workflow store list project-conductor\/run\/run-2 --json$/,
      () => {
        reads += 1;
        return {
          stdout: JSON.stringify([
            {
              key: 'project-conductor/run/run-2',
              value: {
                board,
                repo: 'o/r',
                issue: 7,
                attempt: 2,
                isRestart: true,
                launchKey: 'o/r#7 attempt 2',
                acquired: ['assign', 'status', 'attempt', 'phase', 'branch'],
                claim: 'complete',
                ...(reads >= 2 ? { labelDecision: 'removed' } : {}),
              },
            },
          ]),
        };
      },
    ],
  ]);
  assert.equal(await main(['restart', '--board', board, 'o/r#7', 'attempt', '2'], s.deps), 0);
  const text = s.outs.join('\n');
  assert.equal(text.includes('pending'), false, text);
  assert.match(text, /restart o\/r#7 attempt 2: restarted/);
  assert.equal(reads, 2);
});

test('restart says so when the tick ended without a report for the item', async (t) => {
  const s = await setup(t);
  const board = 'https://github.com/users/u/projects/6';
  s.deps.t3 = finishedTick([]);
  assert.equal(await main(['restart', '--board', board, 'o/r#7', 'attempt', '2'], s.deps), 0);
  assert.match(s.outs.join('\n'), /the tick reports nothing for this item/);
});

test('restart prints a failed restart’s report and its command', async (t) => {
  const s = await setup(t);
  const board = 'https://github.com/users/u/projects/6';
  s.deps.t3 = finishedTick(reportedRestart({ outcome: 'stopped', runId: undefined, reason: 'no keeper project' }));
  assert.equal(await main(['restart', '--board', board, 'o/r#7', 'attempt', '2'], s.deps), 0);
  assert.match(s.outs.join('\n'), /stopped: no keeper project/);
});

test('restart refuses an issue that is not written owner/name#n and an attempt below 2', async (t) => {
  const s = await setup(t);
  const board = 'https://github.com/users/u/projects/6';
  assert.equal(await main(['restart', '--board', board, 'o/r', 'attempt', '2'], s.deps), 1);
  assert.match(s.errs.join('\n'), /owner\/name#n/);
  assert.equal(await main(['restart', '--board', board, 'o/r#7', 'attempt', '1'], s.deps), 1);
  assert.match(s.errs.join('\n'), /2 or more/);
  assert.equal(await main(['restart', 'o/r#7', 'attempt', '2'], s.deps), 2);
  assert.equal(
    s.t3.calls.some((call) => call.startsWith('workflow start project-conductor-tick')),
    false,
  );
});

test('secret writes 32 random bytes as hex with mode 0600 and prints none of it', async (t) => {
  const s = await setup(t);
  assert.equal(await main(['secret'], s.deps), 0);
  // One exclusive create, so a file that appears after the check is never written over.
  assert.deepEqual(s.wrote, [{ path: SECRET_PATH, data: TEMP_SUFFIX, mode: 0o600, exclusive: true }]);
  assert.deepEqual(s.renamed, []);
  assert.deepEqual(s.files.get(SECRET_PATH), { data: TEMP_SUFFIX, mode: 0o600 });
  assert.deepEqual(s.errs, []);
  assert.doesNotMatch(s.outs.join('\n'), new RegExp(TEMP_SUFFIX));
});

test('secret refuses an existing file and names --replace, leaving the file unchanged', async (t) => {
  const s = await setup(t);
  s.files.set(SECRET_PATH, { data: 'an earlier secret', mode: 0o644 });
  assert.equal(await main(['secret'], s.deps), 1);
  assert.match(s.errs.join('\n'), /--replace/);
  assert.deepEqual(s.wrote, []);
  assert.deepEqual(s.renamed, []);
  assert.deepEqual(s.files.get(SECRET_PATH), { data: 'an earlier secret', mode: 0o644 });
});

test('secret --replace puts a fresh 0600 file over the old one, never writing into it', async (t) => {
  const s = await setup(t);
  s.files.set(SECRET_PATH, { data: 'an earlier secret', mode: 0o644 });
  assert.equal(await main(['secret', '--replace'], s.deps), 0);
  // The secret is created in a new 0600 file and renamed over the permissive one, so it is never open to others.
  assert.deepEqual(s.wrote, [{ path: TEMP_PATH, data: TEMP_SUFFIX, mode: 0o600, exclusive: true }]);
  assert.deepEqual(s.renamed, [{ from: TEMP_PATH, to: SECRET_PATH }]);
  assert.deepEqual(s.files.get(SECRET_PATH), { data: TEMP_SUFFIX, mode: 0o600 });
  assert.equal(s.files.has(TEMP_PATH), false);
});

test('a replacement that fails keeps the old secret and leaves no temporary file', async (t) => {
  const s = await setup(t);
  s.files.set(SECRET_PATH, { data: 'an earlier secret', mode: 0o644 });
  s.faults.rename = fault('EACCES');
  assert.equal(await main(['secret', '--replace'], s.deps), 1);
  assert.match(s.errs.join('\n'), /cannot be replaced/);
  assert.deepEqual(s.files.get(SECRET_PATH), { data: 'an earlier secret', mode: 0o644 });
  assert.deepEqual(s.removed, [TEMP_PATH]);
  assert.equal(s.files.has(TEMP_PATH), false);
});

test('a temporary create that fails leaves the file already at that path alone', async (t) => {
  const s = await setup(t);
  s.files.set(SECRET_PATH, { data: 'an earlier secret', mode: 0o644 });
  // A file this command did not create already holds the temporary path: the exclusive create fails, and nothing of
  // this invocation may remove it.
  const foreign = { data: 'a file this command did not create', mode: 0o600 };
  s.files.set(TEMP_PATH, foreign);
  assert.equal(await main(['secret', '--replace'], s.deps), 1);
  assert.match(s.errs.join('\n'), /cannot be replaced/);
  assert.deepEqual(s.removed, []);
  assert.deepEqual(s.files.get(TEMP_PATH), foreign);
  assert.deepEqual(s.files.get(SECRET_PATH), { data: 'an earlier secret', mode: 0o644 });
});

test('a file that appears after the check is never overwritten without --replace', async (t) => {
  const s = await setup(t);
  // The check sees no file, and the exclusive create then finds one.
  s.files.set(SECRET_PATH, { data: 'appeared meanwhile', mode: 0o644 });
  s.faults.stat = fault('ENOENT');
  assert.equal(await main(['secret'], s.deps), 1);
  assert.match(s.errs.join('\n'), /--replace/);
  assert.deepEqual(s.wrote, []);
  assert.deepEqual(s.files.get(SECRET_PATH), { data: 'appeared meanwhile', mode: 0o644 });
});

test('a check that fails for another reason is reported, never read as absence', async (t) => {
  const s = await setup(t);
  s.faults.stat = fault('EACCES');
  assert.equal(await main(['secret'], s.deps), 1);
  assert.match(s.errs.join('\n'), /cannot be checked/);
  assert.deepEqual(s.wrote, []);
});

test('secret --stdin stores the owner value with mode 0600 and prints none of it', async (t) => {
  const s = await setup(t);
  const value = 'k'.repeat(40);
  s.stdin.text = `${value}\n`;
  assert.equal(await main(['secret', '--stdin'], s.deps), 0);
  assert.deepEqual(s.wrote, [{ path: SECRET_PATH, data: value, mode: 0o600, exclusive: true }]);
  assert.doesNotMatch(`${s.outs.join('\n')}\n${s.errs.join('\n')}`, new RegExp(value));
});

test('secret --stdin refuses a value shorter than 32 characters', async (t) => {
  const s = await setup(t);
  s.stdin.text = 'too short\n';
  assert.equal(await main(['secret', '--stdin'], s.deps), 1);
  assert.match(s.errs.join('\n'), /32 characters/);
  assert.deepEqual(s.wrote, []);
});

test('secret writes under the T3 home the environment names', async (t) => {
  const s = await setup(t);
  s.deps.env = { T3CODE_HOME: '/other' };
  assert.equal(await main(['secret'], s.deps), 0);
  assert.equal(s.wrote[0]?.path, '/other/userdata/secrets/project-conductor-webhook');
});

test('an unknown command returns 2 with a usage line', async (t) => {
  const s = await setup(t);
  assert.equal(await main(['bogus'], s.deps), 2);
  assert.match(s.errs.join('\n'), /usage:/);
  assert.equal(await main(['start', '--board', 'x'], s.deps), 2);
  assert.equal(await main(['install', '--nope'], s.deps), 2);
  s.deps.env = { T3CODE_WORKFLOWS: '/w/one.mjs' };
  assert.equal(await main(['bogus'], s.deps), 2);
});

test('importing cli.mts runs nothing: no output and no call on the fakes', async (t) => {
  const s = await setup(t);
  const mod = await import('./cli.mts');
  assert.equal(typeof mod.main, 'function');
  assert.deepEqual([s.outs, s.errs, s.t3.calls], [[], [], []]);
});

// ---- status and controls (task 16) ----

/** The board of the CLI world: one board named after the repository's owner. */
const BOARD = 'https://github.com/users/raidenyn-shadow/projects/1';
const REPO = 'o/r';
const PARKED_QUESTION = [
  'Question from the task thread.',
  'Resume in phase: implement.',
  '',
  'Parked: no iPhone is reachable.',
  'Which screen?',
  '',
].join('\n');
const TAKEOVER = 'Taken over by the owner.\nAttempt: 1.\nRun: run-1.\n';

/** The store rows a `workflow store list <prefix>` call answers, in key order. */
function rowsOf(store: Map<string, unknown>, prefix: string): { key: string; value: unknown }[] {
  return [...store.entries()]
    .filter(([key]) => key.startsWith(prefix))
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, value]) => ({ key, value }));
}

/**
 * The CLI world a status or control command runs in: the board names this server, the T3 home holds its environment
 * id and models snapshot, and the fake T3 answers the run list, the store, the questions and the controls.
 */
async function conductorWorld(t: TestContext) {
  const s = await setup(t);
  s.deps.home = s.tmp.dir;
  await nodeFs.mkdir(join(s.tmp.dir, '.t3', 'userdata'), { recursive: true });
  await nodeFs.writeFile(join(s.tmp.dir, '.t3', 'userdata', 'environment-id'), 'env-1\n');
  await nodeFs.mkdir(join(s.tmp.dir, '.t3', 'caches'), { recursive: true });
  await nodeFs.copyFile(
    new URL('../../tests/support/fixtures/conductor/snapshot-claudeAgent.json', import.meta.url),
    join(s.tmp.dir, '.t3', 'caches', 'claudeAgent.json'),
  );
  s.state.readme = README;
  s.state.item.issue.number = 7;
  s.state.item.issue.assignees = ['agent-bot'];
  s.state.item.fields.attempt = { number: 1 };
  s.state.item.fields.runPhase = { name: 'implement' };
  const store = new Map<string, unknown>();
  const questions: unknown[] = [];
  const runs: Record<string, unknown>[] = [];
  const shown: Record<string, unknown> = {};
  const world = { ...s, store, questions, runs, shown, failList: false, failShow: false };
  world.deps.t3 = fakeCaller([
    [
      /^workflow list /,
      (args: string[]) => {
        if (world.failList) return { code: 1, stderr: 'Workflows are switched off' };
        const at = args.indexOf('--status');
        const status = at < 0 ? undefined : args[at + 1];
        return { stdout: JSON.stringify(runs.filter((run) => status === undefined || run.status === status)) };
      },
    ],
    [/^workflow store list (\S+) --json$/, (args: string[]) => ({ stdout: JSON.stringify(rowsOf(store, args[3]!)) })],
    [
      /^workflow show (\S+) --json$/,
      (args: string[]) => {
        if (world.failShow) return { code: 1, stderr: 'no such run' };
        const row = shown[args[2]!];
        return row === undefined ? { code: 1, stderr: 'no such run' } : { stdout: JSON.stringify(row) };
      },
    ],
    [/^workflow questions --json$/, () => ({ stdout: JSON.stringify(questions) })],
    [/^workflow signal /, {}],
    [/^workflow cancel /, {}],
    [/^workflow resume /, {}],
    [/^workflow start project-conductor-tick /, { stdout: STARTED }],
  ]);
  return world;
}

/** The run record a control reads its board from. */
function recordOf(board = BOARD): Record<string, unknown> {
  return {
    board,
    repo: REPO,
    issue: 7,
    attempt: 1,
    launchKey: `${REPO}#7 attempt 1`,
    acquired: [],
    isRestart: false,
    claim: 'complete',
  };
}

/** The `workflow show` answer of a run in `status`, asking the owner when `asking`; T3 reports an open ask as running. */
function showOf(status: string, asking = false, askStatus = 'running'): Record<string, unknown> {
  return {
    run: { status },
    steps: asking ? [{ kind: 'ask', status: askStatus }] : [],
  };
}

/** The calls that wrote a cancel entry in the store. */
const cancelWrites = (w: Awaited<ReturnType<typeof conductorWorld>>): string[] =>
  w.deps.t3.calls.filter((call) => call.startsWith('workflow store set project-conductor/cancel/'));

/** The calls that signalled a run's question. */
const signals = (w: Awaited<ReturnType<typeof conductorWorld>>): string[] =>
  w.deps.t3.calls.filter((call) => call.startsWith('workflow signal'));

test('tick starts a tick for the board under a fresh hand key and prints its result', async (t) => {
  const w = await conductorWorld(t);
  w.shown['run-1'] = {
    run: {
      status: 'completed',
      result: {
        outcome: 'completed',
        results: [{ board: BOARD, phases: ['parked'], gaps: [], notes: ['parked: o/r#7 resumes in implement'] }],
      },
    },
  };
  let n = 0;
  w.deps.random = () => Buffer.from(`${(++n).toString(16).padStart(2, '0')}`.repeat(32), 'hex');
  assert.equal(await main(['tick', '--board', BOARD], w.deps), 0);
  assert.equal(await main(['tick', '--board', BOARD], w.deps), 0);
  const starts = w.deps.t3.calls.filter((call) => call.startsWith('workflow start project-conductor-tick'));
  assert.equal(starts.length, 2, w.deps.t3.calls.join('\n'));
  const payload = { manual: true, board: BOARD };
  const prefix = `workflow start project-conductor-tick --input ${JSON.stringify(payload)} --key hand/${BOARD}/2026-12-13T07:00:00.000Z/`;
  assert.ok(starts[0]!.startsWith(prefix), starts[0]);
  assert.notEqual(keyOf(starts[0]!), keyOf(starts[1]!));
  assert.match(w.outs.join('\n'), /parked: o\/r#7 resumes in implement/);
});

test('start starts a tick with the issue as its hint and a fresh hand key', async (t) => {
  const w = await conductorWorld(t);
  w.shown['run-1'] = {
    run: {
      status: 'completed',
      result: { outcome: 'completed', results: [{ board: BOARD, phases: [], gaps: [], notes: [] }] },
    },
  };
  assert.equal(await main(['start', '--board', BOARD, '--issue', 'O/R#7'], w.deps), 0);
  assert.equal(
    w.deps.t3.calls.some((call) => call.includes('project-conductor-task')),
    false,
  );
  const start = w.deps.t3.calls.find((call) => call.startsWith('workflow start project-conductor-tick'))!;
  const payload = { manual: true, board: BOARD, issue: 'O/R#7' };
  assert.ok(
    start.startsWith(`workflow start project-conductor-tick --input ${JSON.stringify(payload)} --key hand/`),
    start,
  );
  // `--project` is gone from `start`: the keeper folder is `install --project`'s.
  assert.equal(await main(['start', '--board', BOARD, '--issue', 'O/R#7', '--project', '/p'], w.deps), 2);
});

const SMOKE_BOARD = 'https://github.com/users/u/projects/6';
const SMOKE_START = JSON.stringify({ run: { runId: 'run-1', workflow: 'project-conductor-smoke', status: 'running' } });
const smokeChecks = [
  { name: 'settings', ok: true, detail: '' },
  { name: 'store', ok: true, detail: '' },
  { name: 'turn', ok: true, detail: '' },
  { name: 'same thread', ok: true, detail: 'thread t-1 is not settled' },
];

/** A fake `t3` that starts the smoke run `run-1` and shows it as `run`. */
function smokeT3(run: unknown): ReturnType<typeof fakeCaller> {
  return fakeCaller([
    [/^workflow start project-conductor-smoke /, { stdout: SMOKE_START }],
    [/^workflow show run-1 --json$/, { stdout: JSON.stringify({ run, steps: [] }) }],
  ]);
}

test('smoke starts the smoke workflow and prints one line per check', async (t) => {
  const s = await setup(t);
  s.deps.t3 = smokeT3({ status: 'completed', result: { ok: true, checks: smokeChecks } });
  assert.equal(await main(['smoke', '--board', SMOKE_BOARD], s.deps), 0);
  assert.deepEqual(s.outs, ['settings: ok', 'store: ok', 'turn: ok', 'same thread: ok - thread t-1 is not settled']);
  const start = s.deps.t3.calls[0]!;
  assert.ok(
    start.startsWith(
      `workflow start project-conductor-smoke --input ${JSON.stringify({ board: SMOKE_BOARD })} --key smoke/${SMOKE_BOARD}/2026-12-13T07:00:00.000Z/`,
    ),
    start,
  );
  assert.ok(start.endsWith(' --json'), start);
});

test('smoke prints the failed check with its detail and exits 1', async (t) => {
  const s = await setup(t);
  const checks = [smokeChecks[0], { name: 'store', ok: false, detail: 'put failed: boom' }];
  s.deps.t3 = smokeT3({ status: 'completed', result: { ok: false, checks } });
  assert.equal(await main(['smoke', '--board', SMOKE_BOARD], s.deps), 1);
  assert.deepEqual(s.outs, ['settings: ok', 'store: failed - put failed: boom']);
});

test('smoke run twice uses two different keys that both start with smoke/', async (t) => {
  const s = await setup(t);
  s.deps.t3 = smokeT3({ status: 'completed', result: { ok: true, checks: smokeChecks } });
  let n = 0;
  s.deps.random = () => Buffer.from(`${(++n).toString(16).padStart(2, '0')}`.repeat(32), 'hex');
  await main(['smoke', '--board', SMOKE_BOARD], s.deps);
  await main(['smoke', '--board', SMOKE_BOARD], s.deps);
  const keys = s.deps.t3.calls
    .filter((call) => call.startsWith('workflow start'))
    .map((call) => call.split(' --key ')[1]);
  assert.equal(keys.length, 2);
  assert.notEqual(keys[0], keys[1]);
  for (const key of keys) assert.ok(key?.startsWith('smoke/'), key);
});

test('smoke that does not finish in 15 minutes names the run and cancels nothing', async (t) => {
  const s = await setup(t);
  let sleeps = 0;
  s.deps.sleep = async () => {
    sleeps += 1;
  };
  s.deps.t3 = smokeT3({ status: 'running' });
  assert.equal(await main(['smoke', '--board', SMOKE_BOARD], s.deps), 1);
  assert.equal(sleeps, 15);
  assert.match(s.outs.concat(s.errs).join('\n'), /run-1 has not finished/);
  assert.equal(
    s.deps.t3.calls.some((call) => call.startsWith('workflow cancel')),
    false,
  );
});

test('smoke on a server without the workflow says to install and enable Workflows', async (t) => {
  const s = await setup(t);
  s.deps.t3 = fakeCaller([[/^workflow start /, { code: 1, stderr: 'unknown workflow project-conductor-smoke' }]]);
  assert.equal(await main(['smoke', '--board', SMOKE_BOARD], s.deps), 1);
  const text = s.errs.join('\n');
  assert.match(text, /unknown workflow project-conductor-smoke/);
  assert.match(text, /cli\.mjs install/);
  assert.match(text, /Workflows/);
});

test('smoke prints the status of a run that ended without a readable result', async (t) => {
  const s = await setup(t);
  s.deps.t3 = smokeT3({ status: 'cancelled' });
  assert.equal(await main(['smoke', '--board', SMOKE_BOARD], s.deps), 1);
  assert.match(s.outs.concat(s.errs).join('\n'), /run-1 ended cancelled/);
});

test('smoke show reads that keep failing end the wait with the run id', async (t) => {
  const s = await setup(t);
  s.deps.t3 = fakeCaller([
    [/^workflow start project-conductor-smoke /, { stdout: SMOKE_START }],
    [/^workflow show run-1 --json$/, { code: 1, stderr: 'no such run' }],
  ]);
  assert.equal(await main(['smoke', '--board', SMOKE_BOARD], s.deps), 1);
  assert.match(s.errs.join('\n'), /run-1/);
  assert.equal(s.deps.t3.calls.filter((call) => call === 'workflow show run-1 --json').length, 3);
});

test('smoke without --board prints the usage and exits 2', async (t) => {
  const s = await setup(t);
  assert.equal(await main(['smoke'], s.deps), 2);
  assert.match(s.errs.join('\n'), /smoke --board <url>/);
});

test('answer --take-over signals the choice and writes no cancel entry', async (t) => {
  const w = await conductorWorld(t);
  w.store.set('project-conductor/run/run-1', recordOf());
  w.shown['run-1'] = showOf('waiting', true);
  w.questions.push({ runId: 'run-1', name: 'ask-1', request: { choices: ['answer', 'take over'] } });
  assert.equal(await main(['answer', 'run-1', '--take-over'], w.deps), 0);
  assert.deepEqual(signals(w), ['workflow signal --run run-1 --wait ask-1 {"choice":"take over"}']);
  assert.deepEqual(cancelWrites(w), []);
  assert.equal(
    w.deps.t3.calls.some((call) => call.startsWith('workflow cancel')),
    false,
  );
});

test('answer --choice "go on waiting" sends the choice a timed-out wait offers', async (t) => {
  const w = await conductorWorld(t);
  w.store.set('project-conductor/run/run-1', recordOf());
  w.shown['run-1'] = showOf('waiting', true);
  w.questions.push({ runId: 'run-1', name: 'ask-2', request: { choices: ['go on waiting', 'stop'] } });
  assert.equal(await main(['answer', 'run-1', '--choice', 'go on waiting'], w.deps), 0);
  assert.deepEqual(signals(w), ['workflow signal --run run-1 --wait ask-2 {"choice":"go on waiting"}']);
});

test('answer refuses a choice the open question does not offer, and signals nothing', async (t) => {
  const w = await conductorWorld(t);
  w.store.set('project-conductor/run/run-1', recordOf());
  w.shown['run-1'] = showOf('waiting', true);
  w.questions.push({ runId: 'run-1', name: 'ask-1', request: { choices: ['answer', 'take over'] } });
  assert.equal(await main(['answer', 'run-1', '--choice', 'stop'], w.deps), 1);
  assert.match(w.errs.join('\n'), /does not offer/);
  assert.deepEqual(signals(w), []);
});

test('answer names the answer on standard input for a plain answer', async (t) => {
  const w = await conductorWorld(t);
  w.store.set('project-conductor/run/run-1', recordOf());
  w.shown['run-1'] = showOf('waiting', true);
  w.questions.push({ runId: 'run-1', name: 'ask-1', request: { choices: ['answer', 'take over'] } });
  w.stdin.text = 'Use the phone.\n';
  assert.equal(await main(['answer', 'run-1'], w.deps), 0);
  assert.deepEqual(signals(w), [
    'workflow signal --run run-1 --wait ask-1 {"choice":"answer","reason":"Use the phone."}',
  ]);
});

test('Answer to a close question exits 1, signals nothing and names the Workflows page', async (t) => {
  const w = await conductorWorld(t);
  w.store.set('project-conductor/run/run-1', recordOf());
  w.shown['run-1'] = showOf('waiting', true);
  w.questions.push({
    runId: 'run-1',
    name: 'ask-1',
    request: {
      title: `Question from o/r#7 attempt 1: ${CLOSE_TITLE}`,
      choices: ['answer', 'take over'],
    },
  });
  w.stdin.text = 'Yes, close it.\n';
  assert.equal(await main(['answer', 'run-1'], w.deps), 1);
  assert.match(w.errs.join('\n'), /Workflows page/);
  assert.deepEqual(signals(w), []);
  assert.deepEqual(cancelWrites(w), []);
  w.errs.length = 0;
  assert.equal(await main(['answer', 'run-1', '--choice', 'stop'], w.deps), 1);
  assert.match(w.errs.join('\n'), /does not offer/);
  assert.deepEqual(signals(w), []);
});

test('Answer to a close question allows --take-over and signals it', async (t) => {
  const w = await conductorWorld(t);
  w.store.set('project-conductor/run/run-1', recordOf());
  w.shown['run-1'] = showOf('waiting', true);
  w.questions.push({
    runId: 'run-1',
    name: 'ask-1',
    request: {
      title: `Question from o/r#7 attempt 1: ${CLOSE_TITLE}`,
      choices: ['answer', 'take over'],
    },
  });
  assert.equal(await main(['answer', 'run-1', '--take-over'], w.deps), 0);
  assert.deepEqual(signals(w), ['workflow signal --run run-1 --wait ask-1 {"choice":"take over"}']);
});

test('answer accepts an ask step that T3 reports running while questions lists the question', async (t) => {
  const w = await conductorWorld(t);
  w.store.set('project-conductor/run/run-1', recordOf());
  w.shown['run-1'] = showOf('waiting', true, 'running');
  w.questions.push({ runId: 'run-1', name: 'ask-1', request: { choices: ['answer', 'take over'] } });
  assert.equal(await main(['answer', 'run-1', '--take-over'], w.deps), 0);
  assert.deepEqual(signals(w), ['workflow signal --run run-1 --wait ask-1 {"choice":"take over"}']);
});

test('answer keeps accepting an ask step reported waiting', async (t) => {
  const w = await conductorWorld(t);
  w.store.set('project-conductor/run/run-1', recordOf());
  w.shown['run-1'] = showOf('waiting', true, 'waiting');
  w.questions.push({ runId: 'run-1', name: 'ask-1', request: { choices: ['answer', 'take over'] } });
  assert.equal(await main(['answer', 'run-1', '--take-over'], w.deps), 0);
  assert.deepEqual(signals(w), ['workflow signal --run run-1 --wait ask-1 {"choice":"take over"}']);
});

test('answer refuses when the ask step is finished, though questions lists one', async (t) => {
  const w = await conductorWorld(t);
  w.store.set('project-conductor/run/run-1', recordOf());
  w.shown['run-1'] = showOf('waiting', true, 'completed');
  w.questions.push({ runId: 'run-1', name: 'ask-1', request: { choices: ['answer', 'take over'] } });
  assert.equal(await main(['answer', 'run-1', '--take-over'], w.deps), 1);
  assert.match(w.errs.join('\n'), /asks nothing/);
  assert.deepEqual(signals(w), []);
});

test('answer fails with a message when the run asks nothing, though questions lists one', async (t) => {
  const w = await conductorWorld(t);
  w.store.set('project-conductor/run/run-1', recordOf());
  w.shown['run-1'] = showOf('waiting');
  w.questions.push({ runId: 'run-1', name: 'ask-1', request: { choices: ['answer', 'take over'] } });
  assert.equal(await main(['answer', 'run-1', '--take-over'], w.deps), 1);
  assert.match(w.errs.join('\n'), /asks nothing/);
  assert.deepEqual(signals(w), []);
});

test('answer fails with a message when the run has no open question', async (t) => {
  const w = await conductorWorld(t);
  w.store.set('project-conductor/run/run-1', recordOf());
  w.shown['run-1'] = showOf('waiting', true);
  assert.equal(await main(['answer', 'run-1', '--take-over'], w.deps), 1);
  assert.match(w.errs.join('\n'), /no open question/);
  assert.deepEqual(signals(w), []);
});

test('cancel cancels the run with no purpose and writes no cancel entry', async (t) => {
  const w = await conductorWorld(t);
  w.store.set('project-conductor/run/run-1', recordOf());
  w.shown['run-1'] = showOf('running');
  assert.equal(await main(['cancel', 'run-1'], w.deps), 0);
  assert.deepEqual(
    w.deps.t3.calls.filter((call) => call.startsWith('workflow cancel')),
    ['workflow cancel run-1'],
  );
  assert.deepEqual(cancelWrites(w), []);
});

test('resume resumes a paused run', async (t) => {
  const w = await conductorWorld(t);
  w.store.set('project-conductor/run/run-1', recordOf());
  w.shown['run-1'] = showOf('paused');
  assert.equal(await main(['resume', 'run-1'], w.deps), 0);
  assert.deepEqual(
    w.deps.t3.calls.filter((call) => call.startsWith('workflow resume')),
    ['workflow resume run-1'],
  );
});

test('Control on a board that moved: the control refuses and the run is untouched', async (t) => {
  const w = await conductorWorld(t);
  w.store.set('project-conductor/run/run-1', recordOf());
  w.shown['run-1'] = showOf('running');
  w.state.readme = README.replace('server:env-1', 'server:env-2');
  assert.equal(await main(['cancel', 'run-1'], w.deps), 1);
  assert.match(w.errs.join('\n'), /does not name this server/);
  assert.equal(
    w.deps.t3.calls.some((call) => call.startsWith('workflow cancel')),
    false,
  );
});

test('a control refuses a run of the tick and a run that has finished', async (t) => {
  const w = await conductorWorld(t);
  w.shown['run-2'] = showOf('running');
  assert.equal(await main(['cancel', 'run-2'], w.deps), 1);
  assert.match(w.errs.join('\n'), /not a project-conductor-task run/);
  w.store.set('project-conductor/run/run-1', recordOf());
  w.shown['run-1'] = showOf('completed');
  assert.equal(await main(['resume', 'run-1'], w.deps), 1);
  assert.match(w.errs.join('\n'), /has finished/);
  assert.equal(
    w.deps.t3.calls.some((call) => call.startsWith('workflow resume')),
    false,
  );
});

test('Important 6: status names the missing boardThread and T3 project gaps without writing', async (t) => {
  const w = await conductorWorld(t);
  w.state.readme = '<!-- project-conductor -->\n```text\nconductor: server:env-1\n```';
  w.state.item.issue.repository = REPO;
  assert.equal(await main(['status', '--board', BOARD], w.deps), 0);
  const text = w.outs.join('\n');
  assert.match(text, /gaps:[\s\S]*- The board has no `boardThread`/);
  assert.match(text, new RegExp(`The repository ${REPO.replace('/', '\\/')} has no T3 project`));
  const writes = w.deps.t3.calls.filter((call) =>
    /^workflow (store set|store delete|start|cancel|resume|signal)/.test(call),
  );
  assert.deepEqual(writes, []);
  assert.deepEqual(w.deps.gh.writes(), []);
});

test('status of a held board says this server: no (held), and of a thread id board only no', async (t) => {
  const w = await conductorWorld(t);
  w.state.readme = README.replace('server:env-1', 'held');
  assert.equal(await main(['status', '--board', BOARD], w.deps), 0);
  assert.match(w.outs.join('\n'), /this server: no \(held\)/);
  const other = await conductorWorld(t);
  other.state.readme = README.replace('server:env-1', 'thread-1');
  assert.equal(await main(['status', '--board', BOARD], other.deps), 0);
  assert.match(other.outs.join('\n'), /this server: no$/m);
});

test('status prints the open runs, the parked tasks and whether the board names this server', async (t) => {
  const w = await conductorWorld(t);
  w.state.item.issue.labels = ['blocked'];
  w.state.issueComments[issueKey(REPO, 7)] = [
    { id: 1, author: 'agent-bot', body: PARKED_QUESTION, createdAt: '2026-12-13T06:59:00Z' },
  ];
  w.runs.push({
    runId: 'run-1',
    workflow: 'project-conductor-task',
    status: 'running',
    key: `${REPO}#7 attempt 1 ready 2026-12-13T04:19:46Z`,
    title: `${REPO}#7 attempt 1`,
    tags: [BOARD],
    startedAt: '2026-12-13T05:00:00Z',
  });
  assert.equal(await main(['status', '--board', BOARD], w.deps), 0);
  const text = w.outs.join('\n');
  assert.match(text, /this server: yes/);
  assert.match(text, /- run-1 running o\/r#7 attempt 1/);
  assert.match(text, /parked:/);
  assert.match(text, /- o\/r#7 attempt 1: no iPhone is reachable; resumes in implement/);
});

test('Workflows switched off: the status says the server gave no run list and still lists the parked tasks', async (t) => {
  const w = await conductorWorld(t);
  w.state.item.issue.labels = ['blocked'];
  w.state.issueComments[issueKey(REPO, 7)] = [
    { id: 1, author: 'agent-bot', body: PARKED_QUESTION, createdAt: '2026-12-13T06:59:00Z' },
  ];
  w.failList = true;
  assert.equal(await main(['status', '--board', BOARD], w.deps), 0);
  const text = w.outs.join('\n');
  assert.match(text, /the server gave no run list/);
  assert.match(text, /- o\/r#7 attempt 1: no iPhone is reachable; resumes in implement/);
});

test('Parked run cancelled by the owner: the status lists the task as taken over, not as parked', async (t) => {
  const w = await conductorWorld(t);
  w.state.item.issue.labels = ['blocked'];
  w.state.issueComments[issueKey(REPO, 7)] = [
    { id: 1, author: 'agent-bot', body: PARKED_QUESTION, createdAt: '2026-12-13T06:59:00Z' },
    { id: 2, author: 'agent-bot', body: TAKEOVER, createdAt: '2026-12-13T07:01:00Z' },
  ];
  assert.equal(await main(['status', '--board', BOARD], w.deps), 0);
  const text = w.outs.join('\n');
  const parkedPart = text.slice(text.indexOf('parked:'), text.indexOf('taken over:'));
  assert.doesNotMatch(parkedPart, /o\/r#7/);
  assert.match(text.slice(text.indexOf('taken over:')), /- o\/r#7 attempt 1/);
});

test('a hook URL in an output is redacted, except for the command that registers it', async (t) => {
  const w = await conductorWorld(t);
  w.store.set('project-conductor/webhook/refused/2026-12-13T07:00:00.000Z', {
    at: '2026-12-13T07:00:00.000Z',
    reason: 'the hook https://h.test/api/hooks/wf-project-conductor-tick.github/secret-token was refused',
  });
  assert.equal(await main(['status', '--board', BOARD], w.deps), 0);
  const text = w.outs.join('\n');
  assert.match(text, /\[redacted\]/);
  assert.doesNotMatch(text, /secret-token/);
});

test('status has no skipped list and lists an open item run like a task run', async (t) => {
  const w = await conductorWorld(t);
  w.state.item.fields.phase = { name: 'Planning' };
  w.state.item.fields.status = { name: 'Ready', updatedAt: '2026-12-13T04:19:46Z' };
  w.state.item.issue.body = '<!-- task: o/rfc/7 -->\nGoal: greet.';
  w.runs.push({
    runId: 'run-item',
    workflow: 'project-conductor-task',
    key: 'o/r#7 attempt 1 ready 2026-12-13T04:19:46Z',
    title: 'o/r#7 attempt 1',
    status: 'waiting',
    tags: [BOARD],
    startedAt: '2026-12-13T05:00:00Z',
  });
  assert.equal(await main(['status', '--board', BOARD], w.deps), 0);
  const text = w.outs.join('\n');
  assert.doesNotMatch(text, /skipped:/);
  assert.doesNotMatch(text, /\(planning item\)/);
  assert.match(text, /- run-item waiting o\/r#7 attempt 1/);
});

test('status reads the trigger records for the diagnosis and writes nothing', async (t) => {
  const w = await conductorWorld(t);
  w.store.set('project-conductor/triggers/o/r', {
    lastCheck: '2026-12-13T06:00:00.000Z',
    firstConducted: '2026-12-01T05:00:00.000Z',
    ownerStep: true,
  });
  assert.equal(await main(['status', '--board', BOARD], w.deps), 0);
  const text = w.outs.join('\n');
  assert.match(text, /trigger check:/);
  assert.match(
    text,
    /- o\/r: last check 2026-12-13T06:00:00\.000Z; the hook is an outstanding owner step; first conducted 2026-12-01T05:00:00\.000Z/,
  );
  assert.match(text, /--check-triggers` for the full diagnosis/);
  // A plain status writes nothing: no store write, no run control and no GitHub write.
  const storeWrites = w.deps.t3.calls.filter((call) =>
    /^workflow (store set|store delete|start|cancel|resume|signal)/.test(call),
  );
  assert.deepEqual(storeWrites, []);
  assert.deepEqual(w.deps.gh.writes(), []);
});

test('a trigger record that cannot be read says so and still names the full check', async (t) => {
  const w = await conductorWorld(t);
  const list = w.deps.t3;
  w.deps.t3 = fakeCaller([
    [/^workflow store list /, { code: 1, stderr: 'the store is down' }],
    [/^workflow list /, { stdout: '[]' }],
  ]) as typeof list;
  assert.equal(await main(['status', '--board', BOARD], w.deps), 0);
  const text = w.outs.join('\n');
  assert.match(text, /the trigger records could not be read/);
  assert.match(text, /--check-triggers/);
});

// ---- Hook registration, the trigger check and the install (tasks.md 8.5 to 8.7) ----

const HOOK_PATH = '/api/hooks/wf-project-conductor-tick.github/hook-token';
const HOOK_ORIGIN = 'https://conductor.test';
const BOARD_URL = 'https://github.com/users/u/projects/1';

/** The t3 fake a register-hook and a trigger check need: the hook path, an empty store and an empty run list. */
function hookCommands(): ReturnType<typeof fakeCaller> {
  return fakeCaller([
    [
      /^workflow hooks --json$/,
      { stdout: JSON.stringify([{ workflow: 'project-conductor-tick', name: 'github', path: HOOK_PATH }]) },
    ],
    [/^workflow store list /, { stdout: '[]' }],
    [/^workflow store set /, { stdout: '' }],
    [/^workflow list /, { stdout: '[]' }],
  ]);
}

/** Writes the webhook secret file and this server's environment id where the command reads them, under the test's home. */
async function writeSecret(home: string): Promise<void> {
  const path = join(home, '.t3/userdata/secrets/project-conductor-webhook');
  await nodeFs.mkdir(join(home, '.t3/userdata/secrets'), { recursive: true });
  await nodeFs.writeFile(path, 'ab'.repeat(32), { mode: 0o600 });
  await nodeFs.writeFile(join(home, '.t3/userdata/environment-id'), 'env-1\n');
}

test('install outside a T3 project writes no keeper and names the remedy', async (t) => {
  const s = await setup(t);
  s.deps.cwd = '/not-a-project';
  s.deps.t3 = fakeCaller([
    [/^thread list --project /, { code: 1, stderr: 'No T3 Code project matches this folder' }],
    [/^workflow list /, { stdout: '[]' }],
    [/^workflow store list /, { stdout: '[]' }],
  ]);
  assert.equal(await main(['install', '--dir', s.target], s.deps), 0);
  assert.match(s.outs.join('\n'), /install --project <folder>/);
  assert.equal(await nodeFs.readFile(join(s.target, 'project-conductor/lib/a.mjs'), 'utf8'), 'a\n');
  assert.equal(
    s.deps.t3.calls.some((call) => call.startsWith('workflow store set project-conductor/keeper')),
    false,
  );
});

test('install --project with a folder t3 does not list refuses and writes nothing', async (t) => {
  const s = await setup(t);
  s.deps.t3 = fakeCaller([
    [/^thread list --project /, { code: 1, stderr: 'No T3 Code project matches this folder' }],
    [/^workflow list /, { stdout: '[]' }],
    [/^workflow store list /, { stdout: '[]' }],
  ]);
  assert.equal(await main(['install', '--dir', s.target, '--project', '/not-a-project'], s.deps), 1);
  assert.match(s.errs.join('\n'), /is not a T3 project/);
  assert.deepEqual(await nodeFs.readdir(s.target), []);
});

test('Keeper folder set while a run is unfinished: only the keeper entry is replaced', async (t) => {
  const s = await setup(t);
  await main(['install', '--dir', s.target], s.deps);
  const before = await nodeFs.readFile(join(s.target, 'project-conductor/lib/a.mjs'), 'utf8');
  s.outs.length = 0;
  s.deps.t3 = fakeCaller([
    [/^thread list --project \/keeper --json$/, { stdout: '[]' }],
    [/^workflow list /, { stdout: '[]' }],
    [/^workflow store list /, { stdout: JSON.stringify([{ key: 'project-conductor/claim/r1' }]) }],
    [/^workflow store set /, { stdout: '' }],
  ]);
  assert.equal(await main(['install', '--dir', s.target, '--project', '/keeper'], s.deps), 0);
  assert.match(s.outs.join('\n'), /keeper project: \/keeper/);
  assert.doesNotMatch(s.outs.join('\n'), /installed \d+ files/);
  assert.deepEqual(
    s.deps.t3.calls.filter((call) => call.startsWith('workflow store set')),
    ['workflow store set project-conductor/keeper {"folder":"/keeper"}'],
  );
  assert.equal(await nodeFs.readFile(join(s.target, 'project-conductor/lib/a.mjs'), 'utf8'), before);
});

test('a busy install with a differing file refuses and leaves the keeper as it was', async (t) => {
  const s = await setup(t);
  await main(['install', '--dir', s.target], s.deps);
  await nodeFs.writeFile(join(s.target, 'project-conductor/templates/start.md'), 'edited\n');
  s.outs.length = 0;
  s.errs.length = 0;
  s.deps.t3 = fakeCaller([
    [/^thread list --project \/keeper --json$/, { stdout: '[]' }],
    [/^workflow list /, { stdout: '[]' }],
    [/^workflow store list /, { stdout: JSON.stringify([{ key: 'project-conductor/claim/r1' }]) }],
    [/^workflow store set /, { stdout: '' }],
  ]);
  assert.equal(await main(['install', '--dir', s.target, '--project', '/keeper'], s.deps), 1);
  assert.match(s.errs.join('\n'), /project-conductor\/claim\/r1/);
  assert.equal(
    s.deps.t3.calls.some((call) => call.startsWith('workflow store set')),
    false,
  );
});

test('remove says the hooks and the secret file were kept, and the run and restart records too', async (t) => {
  const s = await setup(t);
  await main(['install', '--dir', s.target], s.deps);
  s.outs.length = 0;
  assert.equal(await main(['remove', '--dir', s.target], s.deps), 0);
  const out = s.outs.join('\n');
  assert.match(out, /hooks/);
  assert.match(out, /secret/);
  assert.match(out, /kept the run\/ and restart\/ records/);
});

test('register-hook creates this server hook, prints no secret, and records the origin', async (t) => {
  const s = await setup(t);
  s.state.readme = README;
  s.state.repoHooks = {};
  s.state.hookAccess['o/r'] = 'admin';
  await writeSecret(s.tmp.dir);
  s.deps.home = s.tmp.dir;
  s.deps.t3 = hookCommands();
  assert.equal(await main(['register-hook', '--board', BOARD_URL, 'o/r', '--origin', HOOK_ORIGIN], s.deps), 0);
  const [hook] = s.state.repoHooks['o/r'] ?? [];
  assert.equal(hook?.config.url, `${HOOK_ORIGIN}${HOOK_PATH}`);
  assert.deepEqual(hook?.events, ['issues', 'pull_request']);
  assert.equal(hook?.config.content_type, 'json');
  assert.doesNotMatch(s.outs.join('\n'), /abab/);
  assert.match(s.outs.join('\n'), /created the hook/);
  const sets = s.deps.t3.calls.filter((call) => call.startsWith('workflow store set'));
  assert.ok(
    sets.includes('workflow store set project-conductor/webhook/origin {"origin":"https://conductor.test"}'),
    sets.join('\n'),
  );
  assert.ok(sets.some((call) => call.startsWith('workflow store set project-conductor/triggers/o/r ')));
});

test('register-hook without --origin is refused and writes no hook', async (t) => {
  const s = await setup(t);
  s.state.readme = README;
  s.state.hookAccess['o/r'] = 'admin';
  await writeSecret(s.tmp.dir);
  s.deps.home = s.tmp.dir;
  s.deps.t3 = hookCommands();
  assert.equal(await main(['register-hook', '--board', BOARD_URL, 'o/r'], s.deps), 2);
  assert.deepEqual(s.state.repoHooks, {});
});

test('status --check-triggers prints the trigger check with its remedy', async (t) => {
  const s = await setup(t);
  s.state.readme = README;
  s.state.hookAccess['o/r'] = 'none';
  s.deps.t3 = hookCommands();
  assert.equal(await main(['status', '--board', BOARD_URL, '--check-triggers'], s.deps), 0);
  const out = s.outs.join('\n');
  assert.match(out, /trigger check/);
  assert.match(out, /register-hook/);
  // The unattended check installs nothing.
  assert.deepEqual(await nodeFs.readdir(s.target), []);
});

test('status --check-triggers --read-only prints the check and writes nothing to the store', async (t) => {
  const s = await setup(t);
  s.state.readme = README;
  s.state.hookAccess['o/r'] = 'none';
  s.deps.t3 = hookCommands();
  assert.equal(await main(['status', '--board', BOARD_URL, '--check-triggers', '--read-only'], s.deps), 0);
  assert.match(s.outs.join('\n'), /trigger check/);
  assert.deepEqual(
    s.deps.t3.calls.filter((call) => /^workflow store (set|delete)/.test(call)),
    [],
  );
});

test('status --read-only without --check-triggers, or with --repair, is a usage error and calls nothing', async (t) => {
  for (const args of [
    ['status', '--board', BOARD_URL, '--read-only'],
    ['status', '--board', BOARD_URL, '--read-only', '--check-triggers', '--repair'],
  ]) {
    const s = await setup(t);
    s.state.readme = README;
    s.deps.t3 = hookCommands();
    assert.equal(await main(args, s.deps), 2);
    assert.match(s.errs.join('\n'), /usage: cli\.mjs/);
    assert.deepEqual(s.deps.t3.calls, []);
  }
});

test('status --check-triggers --repair installs nothing for a board that does not name this server', async (t) => {
  const s = await setup(t);
  s.state.readme = '';
  s.deps.t3 = hookCommands();
  assert.equal(await main(['status', '--board', BOARD_URL, '--check-triggers', '--repair'], s.deps), 0);
  assert.match(s.outs.join('\n'), /no longer names this server/);
  assert.deepEqual(await nodeFs.readdir(s.target), []);
});
