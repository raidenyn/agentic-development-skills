// The `run` script of .github/workflows/head-review.yml (spec "Head-review workflow in this
// repository: steps"), run by `bash -e` in a clone of a fixture remote with stub `gh` and stub tools.
import assert from 'node:assert/strict';
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { tempDir, tempRepo } from '../../support/temp.mts';

const workflow = readFileSync(new URL('../../../.github/workflows/head-review.yml', import.meta.url), 'utf8');
const SCRIPT = /^ +run: \|\n((?: {10,}.*\n|\n)+)/m.exec(workflow)![1]!.replace(/^ {10}/gm, '');

const LOCK = '.agents/harness/lock.json';
const lockOf = (...tools: string[]): string =>
  JSON.stringify({ tools: Object.fromEntries(tools.map((tool) => [tool, { version: '0.1.0' }])) });
const check = (tool: string): Record<string, string> => ({
  [`.agents/harness/${tool}/lib/head-review.mjs`]: '',
});
// A stub tool: its argv goes to `$RAN`, and `$FAIL` is its exit code.
const stub = (tool: string): Record<string, string> => ({
  ...check(tool),
  [`.agents/harness/${tool}/cli.mjs`]: `import { writeFileSync } from 'node:fs';
writeFileSync(process.env.RAN, ['${tool}', ...process.argv.slice(2)].join(' '));
process.exitCode = Number(process.env.FAIL ?? 0);
`,
});

const cleanups: (() => Promise<unknown>)[] = [];
after(async () => {
  for (const cleanup of cleanups.reverse()) await cleanup();
});

// The base commit's files are the checkout; `head` adds or replaces files in pull request 7.
async function job(base: Record<string, string>, head: Record<string, string> = {}, env: Record<string, string> = {}) {
  const remote = await tempRepo({ files: { 'README.md': '# t\n', ...base } });
  const out = await tempDir();
  cleanups.push(remote.cleanup, out.cleanup);
  const baseSha = remote.git('rev-parse', 'HEAD').trim();
  remote.git('checkout', '-q', '-b', 'pr');
  for (const [path, text] of Object.entries(head)) await remote.write(path, text);
  await remote.write('src/change.txt', 'x\n');
  remote.git('add', '-A');
  remote.git('commit', '-q', '-m', 'head');
  remote.git('update-ref', 'refs/pull/7/head', 'HEAD');
  const clone = join(out.dir, 'clone');
  remote.git('clone', '-q', remote.dir, clone);
  remote.git('-C', clone, 'checkout', '-q', baseSha);
  const gh = join(out.dir, 'gh');
  writeFileSync(gh, `#!/bin/sh\necho "$@" >>"${join(out.dir, 'gh.log')}"\n`);
  chmodSync(gh, 0o755);
  const ran = join(out.dir, 'ran');
  const result = spawnSync('bash', ['-e', '-c', SCRIPT], {
    cwd: clone,
    encoding: 'utf8',
    env: { ...process.env, PATH: `${out.dir}:${process.env.PATH}`, PR: '7', RAN: ran, ...env },
  });
  return {
    code: result.status,
    output: `${result.stdout}${result.stderr}`,
    ran: existsSync(ran) ? readFileSync(ran, 'utf8') : null,
    ghLog: existsSync(join(out.dir, 'gh.log')) ? readFileSync(join(out.dir, 'gh.log'), 'utf8') : '',
    clone,
    dir: out.dir,
  };
}

test('a base with neither the engine nor the check passes with a notice', async () => {
  const bases: Record<string, string>[] = [{}, { [LOCK]: lockOf('hook-runtime', 'verify-gate') }];
  for (const base of bases) {
    const res = await job(base);
    assert.equal(res.code, 0, res.output);
    assert.match(res.output, /::notice::The base commit has no head-review check yet/);
    assert.equal(res.ran, null);
  }
});

test('before the migration the base copy under hooked-rules runs, after gh auth setup-git', async () => {
  const res = await job({ ...stub('hooked-rules'), [LOCK]: lockOf('hooked-rules') });
  assert.equal(res.code, 0, res.output);
  assert.equal(res.ran, 'hooked-rules head-review --pr 7 --ci');
  assert.equal(res.ghLog, 'auth setup-git\n');
});

test('when both folders have the check, conductor-guards runs', async () => {
  const res = await job({ ...stub('hooked-rules'), ...stub('conductor-guards') });
  assert.equal(res.ran, 'conductor-guards head-review --pr 7 --ci');
});

test('a failing check ends the job with its own code', async () => {
  const res = await job(stub('conductor-guards'), {}, { FAIL: '3' });
  assert.equal(res.code, 3, res.output);
});

test('a migrated base without the check fails and names conductor-guards', async () => {
  const res = await job({ [LOCK]: lockOf('rule-engine') });
  assert.equal(res.code, 1, res.output);
  assert.match(res.output, /::error::.*conductor-guards/);
});

test('the pull request that installs the check passes with a notice and runs none of its code', async () => {
  const head = {
    ...check('conductor-guards'),
    '.agents/harness/conductor-guards/cli.mjs':
      "import { writeFileSync } from 'node:fs';\nwriteFileSync(process.env.RAN, 'head');\n",
    [LOCK]: lockOf('rule-engine', 'conductor-guards'),
  };
  const res = await job({ [LOCK]: lockOf('rule-engine') }, head);
  assert.equal(res.code, 0, res.output);
  assert.match(res.output, /::notice::This pull request brings the head-review check/);
  assert.equal(res.ran, null);
  assert.equal(existsSync(join(res.clone, '.agents/harness/conductor-guards/cli.mjs')), false);
});

test('a lock that is not JSON fails the job', async () => {
  const res = await job({ [LOCK]: '{' });
  assert.notEqual(res.code, 0, res.output);
  assert.equal(res.ran, null);
});
