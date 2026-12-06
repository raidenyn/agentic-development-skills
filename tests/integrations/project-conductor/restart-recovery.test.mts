import assert from 'node:assert/strict';
import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { DOC, type FenceRun, fenceStartingWith, runFence } from '../../support/doc-fence.mts';

const F = 'o-n-1';
const BRANCH = 'feat/x';

/** One pull request of `prs-<f>.json`, in the fields the resume phase fence reads. */
function pr(number: number, state: string, isCrossRepository = false): Record<string, unknown> {
  return { number, state, isCrossRepository };
}

/** The resume phase fence, with `restart-<f>.json` naming "Run phase" `phase` and `prs-<f>.json` holding `prs`. */
async function resumePhase(phase: string | null, prs: unknown[], branch = BRANCH): Promise<FenceRun> {
  const script = fenceStartingWith(await readFile(DOC, 'utf8'), "jq -r --arg branch '<branch>'");
  return runFence(
    script,
    { '<f>': F, '<branch>': branch },
    {
      [`restart-${F}.json`]: JSON.stringify([{ runPhase: phase === null ? null : { name: phase } }]),
      [`prs-${F}.json`]: JSON.stringify(prs),
    },
  );
}

interface ResumeCase {
  name: string;
  phase: string | null;
  prs: unknown[];
  branch?: string;
  out: string;
}

const resumeCases: ResumeCase[] = [
  { name: 'a null Run phase plans again', phase: null, prs: [], out: 'plan' },
  { name: 'a plan Run phase plans again', phase: 'plan', prs: [pr(5, 'OPEN')], out: 'plan' },
  { name: 'implement without a pull request', phase: 'implement', prs: [], out: 'implement' },
  { name: 'implement with an open pull request', phase: 'implement', prs: [pr(5, 'OPEN')], out: 'implement' },
  {
    name: 'care with one open and one closed pull request',
    phase: 'care',
    prs: [pr(5, 'OPEN'), pr(6, 'CLOSED')],
    out: 'care',
  },
  {
    name: 'implement with only a closed pull request',
    phase: 'implement',
    prs: [pr(5, 'CLOSED')],
    out: 'stop no pull request of feat/x is open: #5 closed',
  },
  {
    name: 'care with only a merged pull request',
    phase: 'care',
    prs: [pr(5, 'MERGED')],
    out: 'stop no pull request of feat/x is open: #5 merged',
  },
  {
    name: 'care with only a cross-repository open pull request',
    phase: 'care',
    prs: [pr(9, 'OPEN', true)],
    out: 'stop Run phase is care, but feat/x has no pull request',
  },
  {
    name: 'implement without a claimed branch',
    phase: 'implement',
    prs: [],
    branch: '',
    out: 'stop Run phase is implement, but the item has no claimed branch',
  },
  { name: 'closeout cannot be resumed', phase: 'closeout', prs: [], out: 'stop Run phase closeout cannot be resumed' },
];

for (const c of resumeCases) {
  test(`resume phase fence: ${c.name}`, async () => {
    const run = await resumePhase(c.phase, c.prs, c.branch);
    try {
      assert.equal(run.code, 0, run.out);
      assert.equal(run.out.trim(), c.out);
    } finally {
      await rm(run.dir, { recursive: true, force: true });
    }
  });
}

/** A git tree answer's tree paths, one per line. */
function tree(paths: string[]): string {
  return paths.length === 0 ? '' : `${paths.join('\n')}\n`;
}

/** The folders fence, with the two tree lists the head read saves. */
async function folders(base: string[], head: string[]): Promise<FenceRun> {
  const script = fenceStartingWith(await readFile(DOC, 'utf8'), 'for s in base head; do');
  return runFence(script, { '<f>': F }, { [`tree-base-${F}.txt`]: tree(base), [`tree-head-${F}.txt`]: tree(head) });
}

interface FolderCase {
  name: string;
  base: string[];
  head: string[];
  out: string;
}

const folderCases: FolderCase[] = [
  {
    name: 'a folder added at the head, its specs subfolder left out',
    base: [],
    head: ['openspec/changes/add-widget', 'openspec/changes/add-widget/specs'],
    out: 'add-widget',
  },
  {
    name: 'an archived folder added at the head, both trees holding another archived folder',
    base: ['openspec/changes/archive/2026-01-01-old'],
    head: ['openspec/changes/archive/2026-01-01-old', 'openspec/changes/archive/2026-12-06-add-widget'],
    out: 'archive/2026-12-06-add-widget',
  },
  {
    name: 'two folders added at the head, sorted',
    base: [],
    head: ['openspec/changes/fix-gadget', 'openspec/changes/add-widget'],
    out: 'add-widget\nfix-gadget',
  },
  { name: 'no folder added at the head', base: [], head: [], out: '' },
];

for (const c of folderCases) {
  test(`folders fence: ${c.name}`, async () => {
    const run = await folders(c.base, c.head);
    try {
      assert.equal(run.code, 0, run.out);
      assert.equal(run.out.trim(), c.out);
    } finally {
      await rm(run.dir, { recursive: true, force: true });
    }
  });
}

/** The names fence: `<change>` and `<change folder>` of one folder line. */
async function names(folderLine: string): Promise<FenceRun> {
  const script = fenceStartingWith(await readFile(DOC, 'utf8'), "printf '%s\\\\n' '<folder line>'");
  return runFence(script, { '<folder line>': folderLine, '<change>': 'x', '<change folder>': 'x' }, {});
}

const nameCases: Array<[string, string[]]> = [
  ['add-widget', ['add-widget', 'openspec/changes/add-widget/']],
  ['archive/2026-12-06-add-widget', ['add-widget', 'openspec/changes/archive/2026-12-06-add-widget/']],
];

for (const [folderLine, out] of nameCases) {
  test(`names fence: ${folderLine}`, async () => {
    const run = await names(folderLine);
    try {
      assert.equal(run.code, 0, run.out);
      assert.deepEqual(run.out.trim().split('\n'), out);
    } finally {
      await rm(run.dir, { recursive: true, force: true });
    }
  });
}

test('the apply instruction names the change folder', async () => {
  const fence = fenceStartingWith(await readFile(DOC, 'utf8'), '<c>openspec-apply-change', 'text');
  assert.ok(fence.split('\n').includes('Change folder: <change folder>'), fence);
});

/** The restart comment of attempt 2, old thread `thread-1`, reason `stuck`, with its fourth line. */
const RESTART_BODY = 'Run restarted by the conductor.\nAttempt: 2\nPrevious thread: thread-1\nReason: stuck\n';

/** The restart comment fence, filled for `<f>`, attempt 2, old thread `thread-1` and reason `stuck`. */
async function restartComment(): Promise<FenceRun> {
  const script = fenceStartingWith(await readFile(DOC, 'utf8'), "printf 'Run restarted by the conductor.");
  return runFence(
    script,
    {
      '<f>': F,
      '<n>': '2',
      '<old thread, or none>': 'thread-1',
      '<reason>': 'stuck',
      '<repo>': 'o/r',
      '<issue>': '1',
    },
    {},
  );
}

test('the restart comment holds its reason', async () => {
  const run = await restartComment();
  try {
    assert.equal(run.code, 0, run.out);
    assert.equal(await readFile(path.join(run.dir, `restart-${F}.md`), 'utf8'), RESTART_BODY);
    assert.deepEqual(run.ghCalls, [`issue comment 1 --repo o/r --body-file ${path.join(run.dir, `restart-${F}.md`)}`]);
  } finally {
    await rm(run.dir, { recursive: true, force: true });
  }
});

test('the old thread fence reads the restart comment with its reason', async () => {
  const script = fenceStartingWith(await readFile(DOC, 'utf8'), `jq -r --arg n "<n>" 'first`);
  const run = await runFence(
    script,
    { '<n>': '2', '<old thread>': 'thread-1' },
    { 'restart-comments.json': JSON.stringify([{ body: RESTART_BODY }]) },
  );
  try {
    assert.equal(run.code, 0, run.out);
    assert.equal(run.out.trim(), 'thread-1');
  } finally {
    await rm(run.dir, { recursive: true, force: true });
  }
});

/** The text of one numbered write, from its line to the line of the next write. */
function writeSection(doc: string, first: string, next: string): string {
  const start = doc.indexOf(first);
  const end = doc.indexOf(next, start + first.length);
  assert.ok(start >= 0 && end > start, `missing ${first} or ${next}`);
  return doc.slice(start, end);
}

test('write 10 decides reuse before it reads the branch head', async () => {
  const section = writeSection(await readFile(DOC, 'utf8'), '10. **Branch.**', '11. **Thread.**');
  const reuse = section.indexOf('write 11 reuses it');
  const head = section.indexOf('gh api repos/<repo>/git/ref/heads/<branch>');
  assert.ok(reuse >= 0, section);
  assert.ok(head > reuse, `the reuse check comes before the head read:\n${section}`);
});

test('write 11 checks the existing worktree holds the launch head', async () => {
  const section = writeSection(await readFile(DOC, 'utf8'), '11. **Thread.**', '12. **"Run thread"**');
  assert.match(section, /git -C <worktree path> merge-base --is-ancestor <head> HEAD/);
  assert.ok(section.includes('git -C <worktree path> pull --ff-only origin <branch>'), section);
});
