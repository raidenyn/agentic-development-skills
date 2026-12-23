import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TEMPLATE_NAMES } from './messages.mts';
import { RUN_KINDS, runKind } from './run-kind.mts';

test('runKind maps the plan marker, Planning, Outline and every other Phase', () => {
  const plan = '<!-- plan: rfc/m1 -->\nPlan.';
  assert.equal(runKind('Feature', plan), 'close');
  assert.equal(runKind('Outline', `${plan.replace('\n', '\r\n')}`), 'close');
  assert.equal(runKind(null, plan), 'close');
  assert.equal(runKind('Planning', '<!-- task: rfc/m1/1 -->'), 'planning');
  assert.equal(runKind('Outline', '<!-- task: rfc/m1/2 -->'), 'outline');
  for (const phase of [null, '', 'Feature', 'Spike', 'Refactor', 'Hardening', 'Research']) {
    assert.equal(runKind(phase, '<!-- task: rfc/m1/3 -->'), 'task', String(phase));
  }
  assert.equal(runKind('Feature', 'text\n<!-- plan: rfc/m1 -->'), 'task');
});

test('Phase Close is a close item without a marker, spelled exactly', () => {
  assert.equal(runKind('Close', ''), 'close');
  assert.equal(runKind('Close', '<!-- task: rfc/m1/1 -->'), 'close');
  assert.equal(runKind('Planning', '<!-- plan: rfc/m1 -->'), 'close');
  for (const phase of ['close', 'CLOSE', 'Close ']) assert.equal(runKind(phase, ''), 'task', phase);
});

test('RUN_KINDS names one first template and one restart paragraph per kind, all shipped', () => {
  assert.deepEqual(RUN_KINDS, {
    task: { run: 'task', template: 'start', restart: 'restart-start', branch: 'by-phase' },
    planning: { run: 'item', template: 'item', restart: 'restart-item', branch: 'chore' },
    close: { run: 'item', template: 'item', restart: 'restart-item', branch: 'chore' },
    outline: { run: 'item', template: 'item', restart: 'restart-item', branch: 'chore' },
  });
  const names: readonly string[] = TEMPLATE_NAMES;
  for (const row of Object.values(RUN_KINDS)) {
    assert.ok(names.includes(row.template), row.template);
    assert.ok(names.includes(row.restart), row.restart);
  }
});
