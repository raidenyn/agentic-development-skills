import { execFile } from 'node:child_process';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { tempDir } from '../../support/temp.mts';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const DOC = path.join(ROOT, 'skills', 'project-conductor', 'references', 'run-github.md');

/** The body of the one bash fence that contains the marker. */
function fenceContaining(doc: string, marker: string): string {
  const fences = [...doc.matchAll(/```bash\n([\s\S]*?)\n```/g)]
    .map((m) => m[1])
    .filter((body) => body.includes(marker));
  if (fences.length !== 1) throw new Error(`${fences.length} bash fences contain ${marker}`);
  return fences[0];
}

/** One board item as text, with the "Attempt" number spliced in literally. */
function itemJson(attempt: string | null): string {
  const field = attempt === null ? 'null' : `{"number": ${attempt}}`;
  return `{
    "id": "item-1",
    "status": {"name": "In progress"},
    "attempt": ${field},
    "runPhase": {"name": "plan"},
    "runThread": {"text": "thread-1"},
    "content": {
      "__typename": "Issue", "number": 1, "state": "OPEN",
      "repository": {"nameWithOwner": "o/r"},
      "assignees": {"nodes": [{"login": "agent-bot"}]},
      "labels": {"totalCount": 0, "nodes": []},
      "linkedBranches": {"totalCount": 1, "nodes": [{"ref": {"name": "fix/1-x"}}]},
      "closedByPullRequestsReferences": {"totalCount": 0, "nodes": []}
    }
  }`;
}

function bash(script: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile('bash', ['-c', script], { env: { ...process.env, LC_ALL: 'C.UTF-8' } }, (error, stdout, stderr) =>
      error ? reject(new Error(`${error.message}\n${stderr}`)) : resolve(stdout),
    );
  });
}

/** Write `[json]` to `file` in a temp dir, fill the placeholders, run the fence, return stdout lines. */
async function run(fence: string, file: string, json: string): Promise<string[]> {
  const tmp = await tempDir();
  try {
    await tmp.write(file.replaceAll('<owner>-<name>-<issue>', 'o-r-1').replaceAll('<f>', 'o-r-1'), `[${json}]`);
    const script = fence
      .replaceAll('<owner>-<name>-<issue>', 'o-r-1')
      .replaceAll('<work>', tmp.dir)
      .replaceAll('<repo>', 'o/r')
      .replaceAll('<issue>', '1')
      .replaceAll('<f>', 'o-r-1')
      .replaceAll('<agent>', 'agent-bot');
    return (await bash(script)).split('\n');
  } finally {
    await tmp.cleanup();
  }
}

async function fence(marker: string): Promise<string> {
  return fenceContaining(await readFile(DOC, 'utf8'), marker);
}

test('item facts print attempt 1 for 1.0', async () => {
  const lines = await run(await fence('"launch-key='), 'board.json', itemJson('1.0'));
  assert.ok(
    lines.some((l) => l.startsWith('item=') && l.includes(' attempt=1 ')),
    lines.join('\n'),
  );
  assert.ok(lines.includes('launch-key=o/r#1 attempt 1'), lines.join('\n'));
});

test('item facts with no attempt', async () => {
  const lines = await run(await fence('"launch-key='), 'board.json', itemJson(null));
  assert.ok(
    lines.some((l) => l.startsWith('item=') && l.includes(' attempt= ')),
    lines.join('\n'),
  );
  assert.ok(lines.includes('launch-key=o/r#1 attempt 1'), lines.join('\n'));
});

const readBack = 'after-<owner>-<name>-<issue>.json';

test('claim read-back prints attempt=1 for 1.0', async () => {
  const lines = await run(await fence('"assignees='), readBack, itemJson('1.0'));
  assert.ok(
    lines.some((l) => l.startsWith('attempt=1 run-phase=')),
    lines.join('\n'),
  );
});

test('claim read-back prints attempt=2 for 2.0', async () => {
  const lines = await run(await fence('"assignees='), readBack, itemJson('2.0'));
  assert.ok(
    lines.some((l) => l.startsWith('attempt=2 run-phase=')),
    lines.join('\n'),
  );
});

test('claim read-back with no attempt', async () => {
  const lines = await run(await fence('"assignees='), readBack, itemJson(null));
  assert.ok(
    lines.some((l) => l.startsWith('attempt=null run-phase=')),
    lines.join('\n'),
  );
});

// The shorter marker `end end)'` matches two fences, so the marker names the restart file too.
const restartMarker = "end end)' <work>/restart-<f>.json";

test('restart facts print attempt=2 for 2.0', async () => {
  const lines = await run(await fence(restartMarker), 'restart-<f>.json', itemJson('2.0'));
  assert.ok(
    lines.some((l) => l.startsWith('attempt=2 run-thread=')),
    lines.join('\n'),
  );
});

test('restart facts with no attempt', async () => {
  const lines = await run(await fence(restartMarker), 'restart-<f>.json', itemJson(null));
  assert.ok(
    lines.some((l) => l.startsWith('attempt= run-thread=')),
    lines.join('\n'),
  );
});

test('switch facts print attempt=1 for 1.0', async () => {
  // The Switch fence ends its one line at `end)"'`; the item facts fence has more lines and holds launch-key=.
  const lines = await run(await fence('end)"\' <work>/board.json'), 'board.json', itemJson('1.0'));
  assert.ok(
    lines.some((l) => l.startsWith('item=') && l.includes(' attempt=1') && !l.includes('1.0')),
    lines.join('\n'),
  );
});
