import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyDecisions, decide, hasStartCondition } from './project-ready.mts';
import type { Decision, Item } from './project-ready.mts';

const done = { state: 'CLOSED', stateReason: 'COMPLETED' };
const open = { state: 'OPEN', stateReason: null };
const dropped = { state: 'CLOSED', stateReason: 'NOT_PLANNED' };
const item = (over: Partial<Item>): Item => ({ status: 'Backlog', state: 'OPEN', body: '', blockers: [], ...over });
// The cases below all expect a decision; a null fails the property access with a clear error.
const decided = (i: Item): Decision => decide(i) as Decision;

test('an item without a blocker stays where a person put it', () => {
  const held = { status: 'Backlog', reason: 'no blocker: a person sets it Ready' };
  assert.deepEqual(decide(item({})), held);
  assert.deepEqual(decide(item({ body: '**Ready to start when:** the owner agrees.' })), held);
  assert.equal(decided(item({ status: 'Ready' })).status, 'Ready');
});

test('an item whose blockers are all completed becomes Ready', () => {
  assert.equal(decided(item({ blockers: [done, done] })).status, 'Ready');
});

test('an open blocker keeps the item in Backlog', () => {
  assert.equal(decided(item({ blockers: [done, open] })).status, 'Backlog');
});

test('a blocker closed as not planned does not unblock', () => {
  assert.equal(decided(item({ blockers: [dropped] })).status, 'Backlog');
});

test('a blocker the token cannot read keeps the item in Backlog', () => {
  const backlog = decided(item({ blockers: [done, null] }));
  assert.equal(backlog.status, 'Backlog');
  assert.match(backlog.reason, /1 blocker\(s\) not readable/);
  assert.equal(decided(item({ status: 'Ready', blockers: [null] })).status, 'Backlog');
});

test('a Ready item with a reopened blocker goes back to Backlog', () => {
  assert.equal(decided(item({ status: 'Ready', blockers: [open] })).status, 'Backlog');
});

test('a start condition keeps the item in Backlog until a person sets it Ready', () => {
  const body = '## Prerequisites\n\n**Ready to start when:**\n- The owner agrees.\n\n## Start';
  assert.equal(decided(item({ body, blockers: [done] })).status, 'Backlog');
  assert.equal(decided(item({ status: 'Ready', body })).status, 'Ready');
  assert.equal(decided(item({ status: 'Ready', body, blockers: [open] })).status, 'Backlog');
});

test("'no conditions' is not a start condition", () => {
  assert.equal(hasStartCondition('**Ready to start when:** no conditions\n\n## Start'), false);
  assert.equal(hasStartCondition('**Ready to start when:** No conditions.\n'), false);
  assert.equal(hasStartCondition('no such field'), false);
  assert.equal(hasStartCondition('**Ready to start when:** harness M2 is onboarded'), true);
});

test('items in another Status and closed issues are not managed', () => {
  assert.equal(decide(item({ status: 'In progress' })), null);
  assert.equal(decide(item({ status: 'Todo' })), null);
  assert.equal(decide(item({ status: null })), null);
  assert.equal(decide(item({ state: 'CLOSED' })), null);
});

test('applyDecisions logs and updates only an item whose Status changes', () => {
  const items = [item({ ref: 'o/r#1', blockers: [done] }), item({ ref: 'o/r#2', blockers: [open] })];
  const lines: string[] = [];
  const updates: [string, string][] = [];
  const changed = applyDecisions(items, {
    dryRun: false,
    log: (line) => lines.push(line),
    update: (i, status) => updates.push([String(i.ref), status]),
  });
  assert.equal(changed, 1);
  assert.deepEqual(lines, ['set o/r#1: Backlog -> Ready (every blocker is completed)']);
  assert.deepEqual(updates, [['o/r#1', 'Ready']]);
});

test('applyDecisions in a dry run logs would set and never updates', () => {
  const items = [item({ ref: 'o/r#1', blockers: [done] }), item({ ref: 'o/r#2', blockers: [open] })];
  const lines: string[] = [];
  let updates = 0;
  const changed = applyDecisions(items, {
    dryRun: true,
    log: (line) => lines.push(line),
    update: () => {
      updates += 1;
    },
  });
  assert.equal(changed, 1);
  assert.deepEqual(lines, ['would set o/r#1: Backlog -> Ready (every blocker is completed)']);
  assert.equal(updates, 0);
});

test('applyDecisions warns about an unreadable blocker only on an item it holds', () => {
  const items = [
    item({ ref: 'o/r#1', status: 'Ready', blockers: [null] }),
    item({ ref: 'o/r#2', blockers: [done, null] }),
    item({ ref: 'o/r#3', blockers: [done] }),
    item({ ref: 'o/r#4', state: 'CLOSED', blockers: [null] }),
    item({ ref: 'o/r#5', status: 'In progress', blockers: [null] }),
  ];
  const lines: string[] = [];
  const updates: [string, string][] = [];
  const changed = applyDecisions(items, {
    dryRun: false,
    log: (line) => lines.push(line),
    update: (i, status) => updates.push([String(i.ref), status]),
  });
  assert.equal(changed, 2);
  assert.deepEqual(lines, [
    '::warning::o/r#1 has a blocker this token cannot read; it is held in Backlog',
    'set o/r#1: Ready -> Backlog (1 blocker(s) not readable with this token)',
    '::warning::o/r#2 has a blocker this token cannot read; it is held in Backlog',
    'set o/r#3: Backlog -> Ready (every blocker is completed)',
  ]);
  assert.deepEqual(updates, [
    ['o/r#1', 'Backlog'],
    ['o/r#3', 'Ready'],
  ]);
});
