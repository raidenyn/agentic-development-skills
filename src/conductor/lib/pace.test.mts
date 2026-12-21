import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PASS_PREFIX, paceReason, passKey } from './pace.mts';

const NOW = new Date('2026-12-13T07:00:00.000Z');
const ago = (minutes: number): { at: string } => ({ at: new Date(NOW.getTime() - minutes * 60_000).toISOString() });

test('passKey names the canonical board under the pass prefix', () => {
  assert.equal(PASS_PREFIX, 'project-conductor/pass/');
  assert.equal(
    passKey('https://github.com/Users/Owner/Projects/001/views/2/'),
    'project-conductor/pass/https://github.com/users/owner/projects/1',
  );
});

test('paceReason skips a board inside the gap and names the minutes', () => {
  assert.equal(paceReason(ago(0), 30, NOW), 'the last full pass was 0 minutes ago, under reconcileMinutes 30');
  assert.equal(paceReason(ago(24.9), 30, NOW), 'the last full pass was 24 minutes ago, under reconcileMinutes 30');
});

test('paceReason counts a pass due within half a timer period as due, so jitter between ticks never costs a period', () => {
  // The next timer tick can reach the board seconds sooner after its timer than the pass did.
  assert.equal(paceReason(ago(29.95), 30, NOW), null);
  assert.equal(paceReason(ago(25), 30, NOW), null);
  assert.equal(paceReason(ago(9.9), 10, NOW), null);
  // One timer period short of the gap is still skipped.
  assert.equal(paceReason(ago(20.1), 30, NOW), 'the last full pass was 20 minutes ago, under reconcileMinutes 30');
});

test('paceReason conducts the board once the gap has passed', () => {
  assert.equal(paceReason(ago(30), 30, NOW), null);
  assert.equal(paceReason(ago(1441), 1440, NOW), null);
});

test('paceReason conducts on no record, an unreadable record, a record in the future or an invalid value', () => {
  assert.equal(paceReason(null, 30, NOW), null);
  assert.equal(paceReason({ failed: 'store down' }, 30, NOW), null);
  assert.equal(paceReason({ at: 'not a time' }, 30, NOW), null);
  assert.equal(paceReason({ at: 7 }, 30, NOW), null);
  assert.equal(paceReason(ago(-5), 30, NOW), null);
  assert.equal(paceReason(ago(1), null, NOW), null);
});
