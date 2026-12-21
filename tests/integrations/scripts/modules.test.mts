// Integration test for the shrink-only rule against a real git history.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkShrink, gitRun, resolveBase } from '../../../scripts/modules/base.mts';
import { loadModules } from '../../../scripts/modules/manifest.mts';
import { tempRepo } from '../../support/temp.mts';

const manifest = {
  name: 'execution',
  description: 'The execution module.',
  layer: 'workflow',
  uses: [],
  external: [],
  offers: { api: [], contracts: [], extensionPoints: [] },
  specs: [],
  tools: {},
  misplaced: [],
};
const entry = (target: string) => ({
  rule: 'skill-name',
  file: 'modules/execution/skills/task-run/SKILL.md',
  target,
  module: 'planning',
  removedBy: 'later',
});
const list = (...targets: string[]) => `${JSON.stringify({ crossings: targets.map(entry) }, null, 2)}\n`;

test('a crossing added on a branch fails until it is removed', async () => {
  const r = await tempRepo({
    files: {
      'modules/repo.json': '{"specs": []}\n',
      'modules/execution/module.json': JSON.stringify(manifest),
      'modules/crossings.json': list('rfc-breakdown'),
    },
  });
  try {
    const first = r.git('rev-parse', 'HEAD').trim();
    r.git('checkout', '-q', '-b', 'work');
    await r.write('modules/crossings.json', list('rfc-breakdown', 'task-publishing'));
    const check = () =>
      checkShrink(loadModules(r.dir), gitRun(r.dir), resolveBase(gitRun(r.dir), { VERIFY_BASE: first }));
    assert.deepEqual(
      check().map((f) => f.rule),
      ['shrink'],
    );
    await r.write('modules/crossings.json', list('rfc-breakdown'));
    assert.deepEqual(check(), []);
  } finally {
    await r.cleanup();
  }
});
