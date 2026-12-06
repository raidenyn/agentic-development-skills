import { execFile } from 'node:child_process';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { type TempDir, tempDir } from '../../support/temp.mts';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const DOC = path.join(ROOT, 'skills', 'project-conductor', 'references', 'run-github.md');

interface Case {
  sender: string;
  attempt: number;
  board?: number;
  blocked: boolean;
  at?: string;
  runPhase?: string;
  phase?: string;
  seq?: number;
}

/** The body of the bash fence that starts with the given line, unchanged. */
function fenceStartingWith(doc: string, first: string): string {
  const found = new RegExp(`\`\`\`bash\\n(${first}[\\s\\S]*?)\\n\`\`\``).exec(doc);
  if (!found) throw new Error(`block not found: ${first}`);
  return found[1];
}

/** The whole Judge fence: the `judge.jq` heredoc and the `jq` command that writes `judged.tsv`. */
function judgeBlock(doc: string): string {
  return fenceStartingWith(doc, 'cat > <work>/judge\\.jq');
}

/** The whole Collect fence: the `reports.jq` heredoc, the inbox merge and the `jq` that writes `reports.json`. */
function reportsJq(doc: string): string {
  return fenceStartingWith(doc, 'cat > <work>/reports\\.jq');
}

function item(c: Case) {
  return {
    id: 'item-1',
    isArchived: false,
    status: { name: 'In progress' },
    attempt: { number: c.board ?? 2 },
    runThread: { text: 'thread-new' },
    runPhase: { name: c.runPhase ?? 'plan' },
    content: {
      __typename: 'Issue',
      number: 1,
      repository: { nameWithOwner: 'o/r' },
      assignees: { nodes: [{ login: 'agent-bot' }] },
      labels: { totalCount: c.blocked ? 1 : 0, nodes: c.blocked ? [{ name: 'blocked' }] : [] },
      linkedBranches: { totalCount: 1, nodes: [{ ref: { name: 'fix/1-x' } }] },
      closedByPullRequestsReferences: { totalCount: 0, nodes: [] },
    },
  };
}

function inbox(c: Case) {
  return [
    {
      type: 'user_message',
      senderThreadId: c.sender,
      messageId: 'm1',
      position: 1,
      updatedAt: c.at ?? '2026-12-02T00:00:00Z',
      text: `phase-done o/r#1 attempt=${c.attempt} phase=${c.phase ?? 'plan'} seq=${c.seq ?? 1} head=${'a'.repeat(40)}`,
    },
  ];
}

async function writeFixtures(tmp: TempDir, c: Case): Promise<void> {
  await tmp.write('board.json', JSON.stringify([item(c)]));
  await tmp.write('claims.json', JSON.stringify({ 'o/r#1': '2026-12-01T00:00:00Z' }));
  await tmp.write('filter.txt', 'o/r#1 skip taken:assignee\n');
  await tmp.write('stops.json', '[]');
  await tmp.write('unreadable.txt', '');
  await tmp.write('inbox-1.json', JSON.stringify(inbox(c)));
}

function bash(script: string): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile('bash', ['-c', script], { env: { ...process.env, LC_ALL: 'C.UTF-8' } }, (error) =>
      error ? reject(error) : resolve(),
    );
  });
}

function fill(script: string, dir: string): string {
  return script
    .replaceAll('<work>', dir)
    .replaceAll('<agent>', 'agent-bot')
    .replaceAll('<conductor id>', 'conductor')
    .replaceAll('<trigger>', 'm0');
}

/** Run the documented Collect and Judge blocks on one report and return the route (first column). */
async function route(c: Case): Promise<string> {
  const doc = await readFile(DOC, 'utf8');
  const tmp = await tempDir();
  try {
    await writeFixtures(tmp, c);
    await bash(fill(reportsJq(doc), tmp.dir));
    await bash(fill(judgeBlock(doc), tmp.dir));
    const tsv = await readFile(path.join(tmp.dir, 'judged.tsv'), 'utf8');
    return tsv.split('\n')[0].split('\t')[0];
  } finally {
    await tmp.cleanup();
  }
}

test('documented judge block is found', async () => {
  const block = judgeBlock(await readFile(DOC, 'utf8'));
  assert.ok(block.includes('judge.jq'));
  assert.ok(block.includes('judged.tsv'));
});

const cases: Array<[string, Case, string]> = [
  ['earlier attempt from the old thread', { sender: 'thread-old', attempt: 1, blocked: false }, 'earlier-attempt'],
  ['earlier attempt while blocked', { sender: 'thread-old', attempt: 1, blocked: true }, 'earlier-attempt'],
  ['earlier attempt from the Run thread', { sender: 'thread-new', attempt: 1, blocked: false }, 'earlier-attempt'],
  ['first attempt from the Run thread', { sender: 'thread-new', attempt: 1, board: 1, blocked: false }, 'check'],
  ['later attempt', { sender: 'thread-new', attempt: 3, blocked: false }, 'stop wrong-attempt'],
  ['current attempt from another thread', { sender: 'thread-old', attempt: 2, blocked: false }, 'stop foreign-sender'],
  ['current attempt from the Run thread', { sender: 'thread-new', attempt: 2, blocked: false }, 'check'],
  ['report older than a restart', { sender: 'thread-old', attempt: 1, blocked: false, at: '2026-11-30T00:00:00Z' }, ''],
  [
    'implement report at Run phase implement, seq 2',
    { sender: 'thread-new', attempt: 2, blocked: false, runPhase: 'implement', phase: 'implement', seq: 2 },
    'check',
  ],
  [
    'implement report at Run phase care, seq 2',
    { sender: 'thread-new', attempt: 2, blocked: false, runPhase: 'care', phase: 'implement', seq: 2 },
    'handled',
  ],
  [
    'implement report at Run phase implement, seq 1',
    { sender: 'thread-new', attempt: 2, blocked: false, runPhase: 'implement', phase: 'implement', seq: 1 },
    'check',
  ],
];

for (const [name, c, expected] of cases) {
  test(`judge: ${name}`, async () => {
    assert.equal(await route(c), expected);
  });
}
