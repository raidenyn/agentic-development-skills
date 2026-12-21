import assert from 'node:assert/strict';
import { test } from 'node:test';
import { newestRelease, singleRelease } from './release.mts';

test('the newest release ignores entries that are not releases', () => {
  assert.equal(newestRelease(['0.9.0', '0.10.0-rc.1', '0.10.0', 'main', 7]), '0.10.0');
});

test('no release among the entries yields undefined', () => {
  assert.equal(newestRelease(['main']), undefined);
  assert.equal(newestRelease([]), undefined);
});

test('a release without a suffix beats one with a suffix, then the suffix text decides', () => {
  assert.equal(newestRelease(['0.10.0-rc.1', '0.10.0']), '0.10.0');
  assert.equal(newestRelease(['0.10.0-rc.2', '0.10.0-rc.1']), '0.10.0-rc.2');
  assert.equal(newestRelease(['0.10.0+alpha', '0.10.0+beta']), '0.10.0+beta');
});

test('a component past the safe integer range is compared exactly', () => {
  assert.equal(newestRelease(['9007199254740992.0.0', '9007199254740993.0.0']), '9007199254740993.0.0');
});

test('leading zeros in a component do not change its value', () => {
  assert.equal(newestRelease(['0.09.0', '0.10.0']), '0.10.0');
  assert.equal(newestRelease(['0.010.0', '0.9.0']), '0.010.0');
});

test('a single release is refused when the entries disagree', () => {
  assert.equal(singleRelease(['0.9.0', '0.9.0']), '0.9.0');
  assert.equal(singleRelease(['0.9.0', '0.8.0']), undefined);
});
