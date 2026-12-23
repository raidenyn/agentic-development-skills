// The tiered config: both levels are validated as a graph before any check starts, and the
// single-command form keeps its defaults and its hash.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { configErrors, configHash, normalizeConfig } from './gate.mts';
import { hookTimeoutSeconds, isTiered, levelErrors, parseLevels, policyHash, select } from './levels.mts';

const APPROVED = {
  base: 'origin/main',
  gates: {
    'turn-end': {
      timeoutSeconds: 10,
      commands: [
        { id: 'lint', command: ['node', 'scripts/lint-pending.mjs'] },
        { id: 'unit', command: ['node', 'scripts/test-related.mjs'] },
      ],
    },
    'task-end': {
      timeoutSeconds: 180,
      commands: [
        { id: 'build', command: ['pnpm', 'build'] },
        { id: 'types', command: ['pnpm', 'typecheck'] },
        { id: 'integration', command: ['pnpm', 'test:integration'], dependsOn: ['build'] },
      ],
    },
  },
};
type Section = Record<string, any>;
const section = (change: (s: Section) => void = () => {}): Section => {
  const copy = structuredClone(APPROVED) as Section;
  change(copy);
  return copy;
};
const fast = (s: Section) => s.gates['turn-end'];
const slow = (s: Section) => s.gates['task-end'];

test('task-end selects both levels once, fast commands first, and turn-end only its own', () => {
  const p = parseLevels(APPROVED);
  assert.deepEqual(
    select(p, 'task-end').map((c) => c.id),
    ['lint', 'unit', 'build', 'types', 'integration'],
  );
  assert.deepEqual(
    select(p, 'turn-end').map((c) => c.id),
    ['lint', 'unit'],
  );
  assert.deepEqual(select(p, 'task-end')[4], {
    id: 'integration',
    command: ['pnpm', 'test:integration'],
    dependsOn: ['build'],
  });
});

test('omitted settings take their defaults', () => {
  const p = parseLevels({
    gates: { 'turn-end': { commands: fast(section()).commands }, 'task-end': { commands: slow(section()).commands } },
  });
  assert.equal(p.gates['turn-end'].timeoutSeconds, 10);
  assert.equal(p.gates['task-end'].timeoutSeconds, 180);
  assert.equal(p.base, 'origin/main');
  assert.deepEqual(p.taskFiles, ['openspec/changes/*/tasks.md']);
  assert.equal(p.maxBlocks, 3);
  assert.deepEqual(p.gates['turn-end'].commands[0]!.dependsOn, []);
});

const INVALID: [string, (s: Section) => void, RegExp][] = [
  ['a legacy command beside gates', (s) => (s.command = ['x']), /"command" cannot be combined with "gates"/],
  ['editFiles beside gates', (s) => (s.editFiles = ['*']), /"editFiles" cannot be combined with "gates"/],
  ['a top-level timeout', (s) => (s.timeoutSeconds = 5), /"timeoutSeconds" cannot be combined with "gates"/],
  ['an unknown top-level key', (s) => (s.bogus = 1), /unknown key "bogus"/],
  ['a bad base', (s) => (s.base = ''), /verify-gate\.base/],
  ['a bad taskFiles', (s) => (s.taskFiles = []), /verify-gate\.taskFiles/],
  ['a bad maxBlocks', (s) => (s.maxBlocks = 4), /verify-gate\.maxBlocks/],
  ['gates that are no object', (s) => (s.gates = []), /"verify-gate\.gates" must be an object/],
  ['a missing level', (s) => delete s.gates['task-end'], /gates\.task-end" is required/],
  ['an unknown level', (s) => (s.gates.push = {}), /unknown level "push"/],
  ['a level that is no object', (s) => (s.gates['turn-end'] = null), /gates\.turn-end" must be an object/],
  ['an unknown level key', (s) => (fast(s).extra = 1), /unknown key "extra"/],
  ['an empty level', (s) => (fast(s).commands = []), /gates\.turn-end\.commands" must be a non-empty list/],
  ['a zero timeout', (s) => (fast(s).timeoutSeconds = 0), /timeoutSeconds" must be a positive number/],
  ['an infinite timeout', (s) => (slow(s).timeoutSeconds = Infinity), /timeoutSeconds" must be a positive number/],
  ['a null timeout', (s) => (slow(s).timeoutSeconds = null), /timeoutSeconds" must be a positive number/],
  ['a command that is no object', (s) => (fast(s).commands[0] = 'lint'), /commands\[0\]" must be an object/],
  ['an unknown command key', (s) => (fast(s).commands[0].env = {}), /unknown key "env"/],
  ['a missing id', (s) => delete fast(s).commands[0].id, /commands\[0\]\.id" must be a non-empty string/],
  ['a shell string', (s) => (fast(s).commands[0].command = 'npm test'), /"lint".*command" must be a non-empty list/],
  ['an empty argv', (s) => (fast(s).commands[0].command = []), /"lint".*command" must be a non-empty list/],
  ['a repeated id in one level', (s) => (fast(s).commands[1].id = 'lint'), /duplicate command id "lint"/],
  ['a repeated id across levels', (s) => (slow(s).commands[0].id = 'lint'), /duplicate command id "lint"/],
  ['dependsOn that is no list', (s) => (slow(s).commands[2].dependsOn = 'build'), /dependsOn" must be a list/],
  ['an unknown dependency', (s) => (slow(s).commands[2].dependsOn = ['nope']), /depends on unknown command "nope"/],
  ['a fast command on a slow one', (s) => (fast(s).commands[0].dependsOn = ['build']), /turn-end command "lint"/],
  ['a self dependency', (s) => (slow(s).commands[0].dependsOn = ['build']), /dependency cycle/],
  ['a longer cycle', (s) => (slow(s).commands[0].dependsOn = ['integration']), /dependency cycle/],
];
for (const [name, change, message] of INVALID) {
  test(`rejects ${name}`, () => {
    const bad = section(change);
    assert.throws(() => parseLevels(bad), message);
    assert.match(levelErrors(bad).join('\n'), message);
  });
}

test('ids that name object members are ordinary ids', () => {
  const p = parseLevels(
    section((s) => {
      fast(s).commands[0].id = 'constructor';
      fast(s).commands[1].dependsOn = ['constructor'];
    }),
  );
  assert.equal(p.gates['turn-end'].commands[0]!.id, 'constructor');
  assert.throws(
    () => parseLevels(section((s) => (fast(s).commands[1].dependsOn = ['toString']))),
    /unknown command "toString"/,
  );
});

test('the presence of gates selects the tiered form, also when it is invalid', () => {
  assert.equal(isTiered({ gates: null }), true);
  assert.equal(isTiered({ command: ['x'], gates: {} }), true);
  assert.equal(isTiered({ command: ['x'] }), false);
  assert.equal(isTiered(undefined), false);
});

test('the policy hash ignores written-out defaults and sees every effective change', () => {
  const plain = policyHash(parseLevels(APPROVED));
  const same = parseLevels(section((s) => Object.assign(s, { maxBlocks: 3 })));
  assert.equal(policyHash(same), plain);
  const changed = parseLevels(section((s) => (slow(s).commands[1].command = ['tsc'])));
  assert.notEqual(policyHash(changed), plain);
});

test('the single-command form keeps its defaults, its hash and its errors', () => {
  assert.deepEqual(normalizeConfig({ command: ['node', 'v.mjs'] }), {
    command: ['node', 'v.mjs'],
    base: 'origin/main',
    taskFiles: ['openspec/changes/*/tasks.md'],
    editFiles: null,
    testFiles: null,
    timeoutSeconds: 900,
    maxBlocks: 3,
  });
  assert.equal(
    configHash({ command: ['node', 'v.mjs'] }),
    'cfa849cc6d676939a7edbfa58a99f44c685f70b62252056455ba2d44980f60b2',
  );
  assert.equal(
    configHash({ command: ['node', 'v.mjs'], editFiles: ['**/*.ts'], timeoutSeconds: 5, maxBlocks: 2, base: 'main' }),
    '899c762b150c69259a0a28b1541fdc8ef44f424571ce3fdebb1800b3c749e4df',
  );
  assert.deepEqual(configErrors({ command: ['x'] }), []);
});

test('hooks budget for the fast level only, and for the one command in the single-command form', () => {
  assert.equal(hookTimeoutSeconds(section((s) => (fast(s).timeoutSeconds = 7))), 7);
  assert.equal(hookTimeoutSeconds(section((s) => delete fast(s).timeoutSeconds)), 10);
  assert.equal(hookTimeoutSeconds({ gates: 'broken' }), 10);
  assert.equal(hookTimeoutSeconds({ command: ['x'], timeoutSeconds: 40 }), 40);
  assert.equal(hookTimeoutSeconds(undefined), 900);
});

const TINY = {
  gates: {
    'turn-end': { commands: [{ id: 'a', command: ['x'] }] },
    'task-end': { commands: [{ id: 'b', command: ['y'] }] },
  },
};

test('testFiles: hash and errors', () => {
  const forms: [(extra: object) => string, string][] = [
    [
      (extra) => configHash({ command: ['x'], ...extra }),
      '4af7534d293897869cc73e3c84170b91d8bd2d6adc2d27f4d3a80b755b2d530e',
    ],
    [
      (extra) => policyHash(parseLevels({ ...TINY, ...extra })),
      '18c4c49496b8ef06ab0367970bfb57252ebe067456f153268474dfc3884caa11',
    ],
  ];
  for (const [hash, before] of forms) {
    assert.equal(hash({}), before, 'a section without the key keeps its hash');
    assert.equal(new Set([before, hash({ testFiles: [] }), hash({ testFiles: ['a/**'] })]).size, 3);
  }
  const message = '"verify-gate.testFiles" must be a list of glob strings';
  for (const testFiles of [[], ['a/**']]) {
    assert.deepEqual(configErrors({ command: ['x'], testFiles }), []);
    assert.deepEqual(levelErrors({ ...TINY, testFiles }), []);
  }
  for (const testFiles of ['x', ['']]) {
    assert.deepEqual(configErrors({ command: ['x'], testFiles }), [message]);
    assert.deepEqual(levelErrors({ ...TINY, testFiles }), [message]);
  }
  assert.deepEqual(normalizeConfig({ command: ['x'], testFiles: [] }).testFiles, []);
  assert.deepEqual(parseLevels({ ...TINY, testFiles: [] }).testFiles, []);
  assert.equal(parseLevels(TINY).testFiles, null);
});
