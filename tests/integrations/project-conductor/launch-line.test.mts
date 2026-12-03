import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { tempDir } from '../../support/temp.mts';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const DOC = path.join(ROOT, 'skills', 'project-conductor', 'references', 'run-github.md');
const MARKER = 'Take the board from the launch line:';

/** The body of the first bash fence after the marker line, unchanged. */
function extractBlock(doc: string): string {
  const at = doc.indexOf(MARKER);
  const found = at < 0 ? null : /```bash\n([\s\S]*?)\n```/.exec(doc.slice(at));
  if (!found) throw new Error('launch-line block not found');
  return found[1];
}

/** Run the documented block against a first message and return its trimmed stdout. */
async function parse(line: string): Promise<string> {
  const block = extractBlock(await readFile(DOC, 'utf8'));
  const tmp = await tempDir();
  try {
    await tmp.write('first.txt', `${line}\n`);
    const script = block.replaceAll('<work>', tmp.dir);
    return await new Promise<string>((resolve, reject) => {
      execFile('bash', ['-c', script], { env: { ...process.env, LC_ALL: 'C.UTF-8' } }, (error, stdout) =>
        error ? reject(error) : resolve(stdout.trim()),
      );
    });
  } finally {
    await tmp.cleanup();
  }
}

const URL5 = 'https://github.com/users/raidenyn/projects/5';

test('documented launch-line block is found', async () => {
  const block = extractBlock(await readFile(DOC, 'utf8'));
  assert.ok(block.includes('sed -nE'));
  assert.ok(block.includes('<work>/first.txt'));
});

const cases: Array<[string, string, string]> = [
  ['slash', `/project-conductor ${URL5}`, 'user raidenyn 5'],
  ['dollar', `$project-conductor ${URL5}`, 'user raidenyn 5'],
  [
    'dollar plugin form with org and trailing slash',
    '$project-conductor:project-conductor https://github.com/orgs/acme/projects/12/',
    'organization acme 12',
  ],
  ['slash plugin form with trailing text', `/project-conductor:project-conductor ${URL5} dry run`, 'user raidenyn 5'],
  ['bang', `!project-conductor ${URL5}`, 'user raidenyn 5'],
  ['trailing carriage return', `$project-conductor ${URL5}\r`, 'user raidenyn 5'],
  ['letter as command character', `xproject-conductor ${URL5}`, 'user raidenyn 5'],
  [
    'only the first line counts',
    '$project-conductor https://github.com/users/a/projects/1\n/project-conductor https://github.com/users/b/projects/2',
    'user a 1',
  ],
  ['no command character', `project-conductor ${URL5}`, ''],
  ['leading space', ` /project-conductor ${URL5}`, ''],
  ['two command characters', `//project-conductor ${URL5}`, ''],
  ['text before the command', `please run /project-conductor ${URL5}`, ''],
  [
    'repository URL instead of a board',
    '$project-conductor https://github.com/raidenyn/agentic-development-skills',
    '',
  ],
  ['board number with a suffix', `$project-conductor ${URL5}x`, ''],
];

for (const [name, line, expected] of cases) {
  test(`launch line: ${name}`, async () => {
    assert.equal(await parse(line), expected);
  });
}
