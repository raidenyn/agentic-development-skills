// The check of tests/gate-inventory.md: each kind of problem has a fixture that goes red.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import test from 'node:test';

import { tempDir } from '../tests/support/temp.mts';
import { INVENTORY, installedGates, inventoryProblems, parseInventory } from './gate-inventory.mts';

const ROOT = resolve(import.meta.dirname, '..');
const HEAD = '| Gate | Compares | Effect | When | Goes red in | Passes without seeing |\n|--|--|--|--|--|--|\n';

interface Parts {
  gates?: string;
  notGates?: string;
  faults?: string;
  head?: string;
}

const row = (cells: Partial<Record<'id' | 'compares' | 'effect' | 'when' | 'red' | 'passes', string>> = {}): string => {
  const { id = '`rule:a`', compares = 'a state', effect = 'blocks', when = 'step' } = cells;
  const { red = '`x.test.mts`: `goes red`', passes = 'nothing known' } = cells;
  return `| ${id} | ${compares} | ${effect} | ${when} | ${red} | ${passes} |\n`;
};

function inventory({ gates = row(), notGates, faults, head = HEAD }: Parts = {}): string {
  const rest = notGates ?? '## Not gates\n\n| Id | Why |\n|--|--|\n| `tool:b` | installs only |\n';
  const last = faults ?? '## Faults no gate catches\n\n- a weakened test\n';
  return `# Gates\n\n## Gates\n\n${head}${gates}\n${rest}\n${last}`;
}

// The text of a template literal's placeholder, as a test file's source holds it.
const PLACEHOLDER = '$'.concat('{name}');
const TEST_FILE = [
  "test('goes red', () => {});",
  "test('a; b', () => {});",
  'test("in double quotes", () => {});',
  `test(\`case ${PLACEHOLDER}\`, () => {});`,
  "test.skip('only skipped', () => {});",
].join('\n');

const readTest = (path: string): string | null => (path === 'x.test.mts' ? TEST_FILE : null);

const problems = (text: string, ids = ['rule:a', 'tool:b']): string[] =>
  inventoryProblems(parseInventory(text), ids, readTest);

test('a valid inventory has no problem', () => {
  assert.deepEqual(problems(inventory()), []);
});

test('an installed id without a row is not listed', () => {
  assert.deepEqual(problems(inventory(), ['rule:a', 'tool:b', 'rule:new']), [
    'rule:new: not listed; add a row to tests/gate-inventory.md',
  ]);
});

test('an id in both tables, or in two rows, is listed twice', () => {
  const both = inventory({ notGates: '## Not gates\n\n| Id | Why |\n|--|--|\n| `rule:a` | x |\n| `tool:b` | y |\n' });
  assert.deepEqual(problems(both), ['rule:a: listed twice']);
  assert.deepEqual(problems(inventory({ gates: row() + row() })), ['rule:a: listed twice']);
});

test('a row for an id that is not installed', () => {
  assert.deepEqual(problems(inventory({ gates: row() + row({ id: '`rule:gone`' }) })), ['rule:gone: not installed']);
});

test('a missing section', () => {
  assert.deepEqual(problems('# x\n', []), [
    'missing section: Gates',
    'missing section: Not gates',
    'missing section: Faults no gate catches',
  ]);
});

test('a renamed column', () => {
  const head = HEAD.replace('When', 'Moment');
  assert.ok(
    problems(inventory({ head })).includes(
      'Gates: the columns must be Gate, Compares, Effect, When, Goes red in, Passes without seeing',
    ),
  );
});

test('an empty cell', () => {
  assert.deepEqual(problems(inventory({ gates: row({ compares: '' }) })), ['rule:a: empty cell: Compares']);
});

test('an Effect and a When outside their words', () => {
  assert.deepEqual(problems(inventory({ gates: row({ effect: 'maybe', when: 'later' }) })), [
    'rule:a: Effect must hold blocks, once or advisory',
    'rule:a: When must hold step or end state',
  ]);
});

test('several words in Effect and When are accepted', () => {
  assert.deepEqual(problems(inventory({ gates: row({ effect: 'blocks, advisory', when: 'step, end state' }) })), []);
});

test('a Goes red in that names no test and gives no reason', () => {
  const message = 'rule:a: Goes red in must name a test file and a test, or say unverified: <reason>';
  for (const red of ['some test', 'unverified:', 'unverified:   ']) {
    assert.deepEqual(problems(inventory({ gates: row({ red }) })), [message], red);
  }
  assert.deepEqual(problems(inventory({ gates: row({ red: 'unverified: it needs the network' }) })), []);
});

test('a path that is no test file', () => {
  for (const path of ['y.test.mts', 'x.mts']) {
    assert.deepEqual(problems(inventory({ gates: row({ red: `\`${path}\`: \`goes red\`` }) })), [
      `rule:a: no test file ${path}`,
    ]);
  }
});

test('a name the file does not hold, and one it only skips', () => {
  for (const name of ['other', 'only skipped']) {
    assert.deepEqual(problems(inventory({ gates: row({ red: `\`x.test.mts\`: \`${name}\`` }) })), [
      `rule:a: x.test.mts has no test '${name}'`,
    ]);
  }
});

test('two pairs, a name with a semicolon, double quotes and a template name are read', () => {
  const red = [
    '`x.test.mts`: `a; b`; `x.test.mts`: `in double quotes`;',
    ` \`x.test.mts\`: \`case ${PLACEHOLDER}\``,
  ].join('');
  assert.deepEqual(problems(inventory({ gates: row({ red }) })), []);
});

const workflow = (steps: string): string => `jobs:\n  one:\n    steps:\n${steps}  two:\n    steps:\n${steps}`;

test('a step name in two jobs gives two ids, and an unnamed run step is a problem', async () => {
  const t = await tempDir({
    files: {
      '.github/workflows/w.yml': workflow('      - name: Check\n        run: x\n'),
      '.github/workflows/u.yml': 'jobs:\n  job:\n    steps:\n      - run: y\n      - uses: z\n',
    },
  });
  try {
    assert.deepEqual(installedGates(t.dir), {
      ids: ['ci:w.yml/one/Check', 'ci:w.yml/two/Check'],
      problems: ['ci:u.yml/job: a step with run has no name'],
    });
  } finally {
    await t.cleanup();
  }
});

test('the gates of this repository are found', () => {
  const { ids, problems: found } = installedGates(ROOT);
  assert.deepEqual(found, []);
  for (const id of [
    'ci:validate.yml/validate/Type-check',
    'guard:conductor-guards',
    'guard:superspec-guards',
    'release:verifyReleaseCmd',
    'hook:commit-msg',
    'stop:conductor-phase-open',
    'rule:repo-function-size',
    'tool:verify-gate',
  ]) {
    assert.ok(ids.includes(id), id);
  }
});

test('every gate of this repository has a row whose test exists', () => {
  const read = (path: string): string | null =>
    existsSync(join(ROOT, path)) ? readFileSync(join(ROOT, path), 'utf8') : null;
  const installed = installedGates(ROOT);
  const inventory = parseInventory(readFileSync(join(ROOT, INVENTORY), 'utf8'));
  assert.deepEqual([...installed.problems, ...inventoryProblems(inventory, installed.ids, read)], []);
});
