// `cli.mjs scenarios` of the built tool in a real repository (spec "List command", "Changed tests of a scenario").
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { ASSETS } from '../../../../tests/support/assets.mts';
import { tempRepo } from '../../../../tests/support/temp.mts';

const cleanups: (() => Promise<unknown>)[] = [];
after(async () => {
  for (const cleanup of cleanups.reverse()) await cleanup();
});

const SPEC = (then: string) =>
  `# cart Specification\n\n## Requirements\n\n### Requirement: Clearing\nThe cart SHALL clear.\n\n#### Scenario: Cart is cleared\n- **WHEN** cleared\n- **THEN** ${then}\n`;
const TEST = (body: string) => `test('Cart is cleared', () => {\n  ${body}\n});\n`;
const LINE = 'cart: Cart is cleared (tests/cart.test.js)\n';
const NONE = 'superspec-guards: every changed test that names a scenario has a changed scenario\n';

async function setup() {
  const r = await tempRepo({
    files: { 'openspec/specs/cart/spec.md': SPEC('empty'), 'tests/cart.test.js': TEST('a()') },
  });
  cleanups.push(r.cleanup);
  const git = (...args: string[]) => execFileSync('git', args, { cwd: r.dir, encoding: 'utf8' }).trim();
  const base = git('rev-parse', 'HEAD');
  const run = (...args: string[]) =>
    spawnSync(
      process.execPath,
      [
        join(ASSETS.superspecGuards, 'cli.mjs'),
        'scenarios',
        ...(args.includes('--repo') ? [] : ['--repo', r.dir]),
        ...args,
      ],
      {
        encoding: 'utf8',
      },
    );
  const commit = () => {
    git('add', '-A');
    git('commit', '-q', '-m', 'x');
  };
  return { r, run, commit, base };
}

test('uncommitted, committed and moved tests', async () => {
  const { r, run, commit, base } = await setup();
  assert.equal(run('--base', base).stdout, NONE);
  await r.write('tests/cart.test.js', TEST('b()'));
  const listed = run('--base', base);
  assert.equal(listed.stdout, LINE);
  assert.equal(listed.status, 0);
  commit();
  assert.equal(run('--base', base).stdout, LINE);
  await r.write('tests/moved.test.js', TEST('a()'));
  await rm(join(r.dir, 'tests/cart.test.js'));
  assert.equal(run('--base', base).stdout, NONE);
});

test('a delta of an open change, then its sync and archive', async () => {
  const { r, run, base } = await setup();
  await r.write('tests/cart.test.js', TEST('b()'));
  const delta = `## MODIFIED Requirements\n\n${SPEC('gone').slice(SPEC('').indexOf('### Req'))}`;
  await r.write('openspec/changes/clear/specs/cart/spec.md', delta);
  assert.equal(run('--base', base).stdout, NONE);
  await r.write('openspec/changes/archive/2026-01-01-clear/specs/cart/spec.md', delta);
  await rm(join(r.dir, 'openspec/changes/clear'), { recursive: true });
  assert.equal(run('--base', base).stdout, LINE);
  await r.write('openspec/specs/cart/spec.md', SPEC('gone'));
  assert.equal(run('--base', base).stdout, NONE);
});

test('an unknown base and a wrong argument fail', async () => {
  const { run } = await setup();
  assert.equal(run('--base', 'nope').status, 1);
  assert.match(run('--base', 'nope').stderr, /no merge base with nope/);
  assert.equal(run('--all').status, 1);
});

test('a project in a subfolder of the checkout, with grep settings of the user', async () => {
  const { r, run, commit } = await setup();
  await r.write('app/openspec/specs/cart/spec.md', SPEC('empty'));
  await r.write('app/tests/päth.test.js', TEST('a()'));
  commit();
  r.git('config', 'grep.lineNumber', 'true');
  r.git('config', 'grep.fullName', 'true');
  await r.write('app/tests/päth.test.js', TEST('b()'));
  assert.equal(
    run('--repo', join(r.dir, 'app'), '--base', 'HEAD').stdout,
    'cart: Cart is cleared (tests/päth.test.js)\n',
  );
});
