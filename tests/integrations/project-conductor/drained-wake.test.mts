// A timer wake that drains after its triggers were deleted: the documented automatic check is what
// makes the timer again. Design D7 of cut-over-to-workflow-conductor asks for this fixture when the
// live window cannot be used; it is retired with the conductor thread's procedure.
import assert from 'node:assert/strict';
import { readFile, rm } from 'node:fs/promises';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { fenceStartingWith, runFence } from '../../support/doc-fence.mts';

const PAGE = fileURLToPath(new URL('../../../skills/project-conductor/references/triggers-github.md', import.meta.url));
const AT_START = '<true when earlierPosition is null, else false>';

const board = [
  {
    content: {
      __typename: 'Issue',
      number: 7,
      state: 'CLOSED',
      closedAt: '2026-01-02T11:00:00Z',
      repository: { nameWithOwner: 'owner/name' },
      closedByPullRequestsReferences: { nodes: [] },
    },
  },
];

/** The messages of a conductor thread that was onboarded and has no timer any more. */
function thread(ownerSteps: string) {
  return [
    {
      position: 1,
      type: 'assistant_message',
      updatedAt: '2026-01-01T10:00:00.000Z',
      text: `## Onboarding: board\n\nWebhook owner steps: ${ownerSteps}`,
    },
    {
      position: 2,
      type: 'user_message',
      updatedAt: '2026-01-02T12:00:00.000Z',
      text: 'Trigger: timer.\nRun one wake of the project-conductor skill for this board.',
    },
  ];
}

async function counted(ownerSteps: string): Promise<string[]> {
  const doc = await readFile(PAGE, 'utf8');
  const events = await runFence(
    `${fenceStartingWith(doc, 'jq --argjson r')}\ncat "<work>/events.json"`,
    {},
    { 'settings.json': JSON.stringify({ reconcileMinutes: 2 }), 'board.json': JSON.stringify(board) },
  );
  const scan = await runFence(
    fenceStartingWith(doc, 'cat > <work>/missed.jq'),
    { [AT_START]: 'true' },
    { 'events.json': events.out, 'scan-1.json': JSON.stringify(thread(ownerSteps)) },
  );
  await rm(events.dir, { recursive: true, force: true });
  await rm(scan.dir, { recursive: true, force: true });
  return JSON.parse(scan.out).counted.map((event: { event: string }) => event.event);
}

test('a timer wake of a thread without a timer finds the missed close', async () => {
  assert.deepEqual(await counted('none'), ['owner/name#7 closed']);
});

test('a repository on the owner-steps line never counts', async () => {
  assert.deepEqual(await counted('owner/name'), []);
});

test('the unattended check that follows creates the missing timer and no webhook trigger', async () => {
  const doc = await readFile(PAGE, 'utf8');
  const form = doc.slice(doc.indexOf('### The unattended form'), doc.indexOf('## End of the board'));
  assert.match(form, /only updates, re-enables or creates the timer/);
  assert.match(form, /never calls `request_secret`, never creates the webhook trigger/);
});
