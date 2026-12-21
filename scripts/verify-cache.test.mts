// Unit tests for the verify command's pass record: snapshot diffs, check units, narrowing, the
// store and the filter. Snapshots that list files through git are covered by
// tests/integrations/scripts/verify.test.mts.
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after } from 'node:test';

import { BIOME, MODULES_CHECK, TYPECHECK } from './affected.mts';
import type { Planner } from './affected.mts';
import { pack } from './unit-tests.mts';
import type { Snapshot } from './verify-cache.mts';
import { changedPaths, fileArgs, narrow, PassFilter, PassStore, unitsOf } from './verify-cache.mts';
import verifyReporter from './verify-reporter.mts';

const dirs: string[] = [];
after(async () => {
  for (const dir of dirs) await rm(dir, { recursive: true, force: true });
});

async function store(): Promise<PassStore> {
  const dir = await mkdtemp(join(tmpdir(), 'verify-cache-'));
  dirs.push(dir);
  return new PassStore(dir);
}

const UNIT = ['node', 'scripts/unit-tests.mts'];
const INTEGRATION = ['node', '--import', './tests/support/isolate-home.mts', '--test'];
const snap = (id: string, files: Record<string, string>): Snapshot => ({ id, files });

/** A planner that selects `<name>.test.mts` for `<name>.mts`, and typecheck for any .mts. */
function fakePlanner(calls: string[][] = []): Planner {
  return {
    plan(files) {
      calls.push([...files]);
      if (files.includes('package.json')) return null;
      const tests = files.filter((f) => f.endsWith('.mts')).map((f) => f.replace(/\.mts$/, '.test.mts'));
      return tests.length === 0 ? [] : [TYPECHECK, [...UNIT, ...tests]];
    },
    unitTests: () => [],
    integrationTests: () => [],
  };
}

test('changedPaths lists changed, added and removed paths', () => {
  assert.deepEqual(changedPaths({ a: '1', b: '2', c: '3' }, { a: '1', b: '9', d: '4' }), ['b', 'c', 'd']);
  assert.deepEqual(changedPaths({ a: '1' }, { a: '1' }), []);
});

test('a test run and a file lint have one unit per file; other checks are one unit', () => {
  assert.deepEqual(
    unitsOf([...UNIT, 'a.test.mts', 'b.test.mts']).map((u) => u.key),
    ['test:a.test.mts', 'test:b.test.mts'],
  );
  assert.deepEqual(
    unitsOf([...INTEGRATION, 'tests/integrations/x.test.mts']).map((u) => u.key),
    ['test:tests/integrations/x.test.mts'],
  );
  assert.deepEqual(
    unitsOf([...INTEGRATION, 'modules/m/tests/integration/x.test.mts']).map((u) => u.key),
    ['test:modules/m/tests/integration/x.test.mts'],
  );
  assert.deepEqual(
    unitsOf([BIOME, 'check', 'a.mts']).map((u) => u.key),
    ['lint:a.mts'],
  );
  assert.deepEqual(
    unitsOf([BIOME, 'check', '--error-on-warnings', 'modules', 'scripts']).map((u) => u.key),
    [`check:${BIOME} check --error-on-warnings modules scripts`],
  );
  assert.deepEqual(
    unitsOf(TYPECHECK).map((u) => u.key),
    ['check:pnpm run typecheck'],
  );
});

test('the boundary check unit names the base it compared against; other units ignore the base', () => {
  assert.deepEqual(
    unitsOf(MODULES_CHECK, 'abc123').map((u) => u.key),
    ['check:node scripts/modules.mts check@abc123'],
  );
  assert.deepEqual(
    unitsOf(MODULES_CHECK).map((u) => u.key),
    ['check:node scripts/modules.mts check@'],
  );
  assert.deepEqual(
    unitsOf(TYPECHECK, 'abc123').map((u) => u.key),
    ['check:pnpm run typecheck'],
  );
  assert.deepEqual(
    unitsOf([...UNIT, 'a.test.mts'], 'abc123').map((u) => u.key),
    ['test:a.test.mts'],
  );
  const [unit] = unitsOf(MODULES_CHECK, 'abc123');
  assert.equal(unit?.selectedBy([TYPECHECK, [...MODULES_CHECK]]), true, 'selection compares the original argv');
  assert.equal(unit?.selectedBy([TYPECHECK]), false);
});

test('narrow hands the base-keyed unit to the filter', () => {
  const keys: string[] = [];
  const keep = (u: { key: string }) => {
    keys.push(u.key);
    return true;
  };
  assert.deepEqual(narrow(MODULES_CHECK, keep, 'abc123'), MODULES_CHECK);
  assert.deepEqual(keys, ['check:node scripts/modules.mts check@abc123']);
});

test('a recorded boundary check is reused with the same base and not with another', async () => {
  const s = await store();
  s.record(
    unitsOf(MODULES_CHECK, 'base-one').map((u) => u.key),
    snap('old', { 'README.md': '1' }),
  );
  // Only a docs file changed since the pass, which does not select the check.
  const filter = new PassFilter(s, snap('now', { 'README.md': '2' }), fakePlanner());
  const [same] = unitsOf(MODULES_CHECK, 'base-one');
  const [moved] = unitsOf(MODULES_CHECK, 'base-two');
  assert.equal(
    filter.mustRun(same!, () => assert.fail('a usable record does not use the fallback')),
    false,
  );
  let asked = false;
  assert.equal(
    filter.mustRun(moved!, () => {
      asked = true;
      return false;
    }),
    false,
    'with nothing selecting it, a moved base does not run the check',
  );
  assert.ok(asked, 'a moved base voids the record, so the fallback decides');
  assert.equal(
    filter.mustRun(moved!, () => true),
    true,
  );
});

test('fileArgs skips flags, including the results flag the verify command adds', () => {
  assert.deepEqual(fileArgs([...UNIT, '--results=/tmp/r', 'a.test.mts']), ['a.test.mts']);
  assert.deepEqual(fileArgs([...INTEGRATION, '--test-reporter=spec', 'b.test.mts']), ['b.test.mts']);
});

test('a folder lint is selected by any lint in a plan', () => {
  const [unit] = unitsOf([BIOME, 'check', '--error-on-warnings', 'modules']);
  assert.equal(unit?.selectedBy([[BIOME, 'check', 'x.mts']]), true);
  assert.equal(unit?.selectedBy([TYPECHECK]), false);
});

test('narrow keeps the files that must run and drops a check with none', () => {
  const argv = [...UNIT, 'a.test.mts', 'b.test.mts'];
  assert.deepEqual(
    narrow(argv, (u) => u.key === 'test:b.test.mts'),
    [...UNIT, 'b.test.mts'],
  );
  assert.equal(
    narrow(argv, () => false),
    null,
  );
  assert.deepEqual(
    narrow(TYPECHECK, () => true),
    TYPECHECK,
  );
  assert.equal(
    narrow(TYPECHECK, () => false),
    null,
  );
});

test('the store merges records and prunes snapshots no record names', async () => {
  const s = await store();
  s.record(['test:a'], snap('one', { a: '1' }));
  s.record(['test:b'], snap('two', { a: '2' }));
  assert.deepEqual(s.passes(), { 'test:a': 'one', 'test:b': 'two' });
  s.record(['test:a', 'test:b'], snap('three', { a: '3' }));
  assert.deepEqual(await readdir(join(s.dir, 'snapshots')), ['three.json']);
  assert.deepEqual(s.snapshot('three'), { a: '3' });
});

test('a unit with no record follows the fallback', async () => {
  const filter = new PassFilter(await store(), snap('now', {}), fakePlanner());
  const [unit] = unitsOf([...UNIT, 'a.test.mts']);
  assert.equal(
    filter.mustRun(unit!, () => true),
    true,
  );
  assert.equal(
    filter.mustRun(unit!, () => false),
    false,
  );
});

test('a recorded unit runs only when the paths changed since its pass select it', async () => {
  const s = await store();
  s.record(
    ['test:a.test.mts', 'test:b.test.mts', 'check:pnpm run typecheck'],
    snap('old', { 'a.mts': '1', 'b.mts': '1' }),
  );
  const calls: string[][] = [];
  const filter = new PassFilter(s, snap('now', { 'a.mts': '2', 'b.mts': '1' }), fakePlanner(calls));
  const units = unitsOf([...UNIT, 'a.test.mts', 'b.test.mts']);
  const never = () => assert.fail('a recorded unit does not use the fallback');
  assert.equal(filter.mustRun(units[0]!, never), true);
  assert.equal(filter.mustRun(units[1]!, never), false);
  assert.equal(filter.mustRun(unitsOf(TYPECHECK)[0]!, never), true);
  assert.deepEqual(calls, [['a.mts']], 'one plan per recorded snapshot');
});

test('a recorded unit runs after a change the planner cannot scope, and skips on the same content', async () => {
  const s = await store();
  s.record(['test:a.test.mts'], snap('old', { 'a.mts': '1', 'package.json': '1' }));
  const [unit] = unitsOf([...UNIT, 'a.test.mts']);
  const changed = new PassFilter(s, snap('now', { 'a.mts': '1', 'package.json': '2' }), fakePlanner());
  assert.equal(
    changed.mustRun(unit!, () => false),
    true,
  );
  const same = new PassFilter(s, snap('old', { 'a.mts': '1', 'package.json': '1' }), fakePlanner());
  assert.equal(
    same.mustRun(unit!, () => true),
    false,
  );
});

test('a record whose snapshot is gone follows the fallback', async () => {
  const s = await store();
  s.record(['test:a.test.mts'], snap('old', {}));
  await rm(join(s.dir, 'snapshots'), { recursive: true });
  const [unit] = unitsOf([...UNIT, 'a.test.mts']);
  const filter = new PassFilter(s, snap('now', {}), fakePlanner());
  assert.equal(
    filter.mustRun(unit!, () => false),
    false,
  );
});

test('pack puts the longest files first, each into the lightest process', () => {
  const weights = { a: 2000, b: 1000, c: 900, d: 200 };
  assert.deepEqual(pack(['a', 'b', 'c', 'd'], weights, 2), [['a'], ['b', 'c', 'd']]);
  assert.deepEqual(pack(['a', 'b'], weights, 8), [['a'], ['b']]);
  assert.deepEqual(pack(['x', 'y', 'z'], {}, 1), [['x', 'y', 'z']]);
});

async function* events(list: unknown[]): AsyncGenerator<any> {
  for (const event of list) yield event;
}

test('the reporter marks a file failed when any of its tests failed', async () => {
  const lines: string[] = [];
  const source = events([
    { type: 'test:pass', data: { file: '/r/a.test.mts', nesting: 0, details: { duration_ms: 10.4 } } },
    { type: 'test:pass', data: { file: '/r/a.test.mts', nesting: 1, details: { duration_ms: 3 } } },
    { type: 'test:pass', data: { file: '/r/a.test.mts', nesting: 0, details: { duration_ms: 5 } } },
    { type: 'test:pass', data: { file: '/r/b.test.mts', nesting: 0, details: { duration_ms: 1 } } },
    { type: 'test:fail', data: { file: '/r/b.test.mts', nesting: 0, details: { duration_ms: 2 } } },
    { type: 'test:diagnostic', data: { message: 'x' } },
  ]);
  for await (const line of verifyReporter(source)) lines.push(line);
  assert.deepEqual(lines.sort(), ['fail\t/r/b.test.mts\t3\n', 'pass\t/r/a.test.mts\t15\n']);
});
