import assert from 'node:assert/strict';
import { test } from 'node:test';
import { itemHold } from './admission.mts';
import type { BoardItem, Settings } from './conductor.types.mts';

const PLAN = '<!-- plan: rfc/m1 -->\nPlan.';
const NONE = { planning: null, outline: null, close: null };
const ALL = { planning: 'my-planning', outline: 'my-outline', close: 'my-close' };

const hold = (phase: string | null, body: string, skill: Settings['skill']) =>
  itemHold({ phase: phase === null ? null : { name: phase }, content: { body } } as BoardItem, { skill } as Settings);

test('a task is never held for a skill', () => {
  assert.equal(hold(null, '', NONE), null);
  assert.equal(hold('Feature', 'text', NONE), null);
  assert.equal(hold('close', '', NONE), null);
});

test('an item run waits for the skill line of its Phase', () => {
  for (const [phase, kind] of [
    ['Planning', 'planning'],
    ['Outline', 'outline'],
    ['Close', 'close'],
  ] as const) {
    assert.equal(hold(phase, '', { ...ALL, [kind]: null }), 'no-skill', phase);
    assert.equal(hold(phase, '', { ...NONE, [kind]: 'x' }), null, phase);
  }
  assert.equal(hold('Close', PLAN, ALL), null);
});

test('a plan marker without Phase Close is held, whatever the settings hold', () => {
  for (const phase of [null, 'Planning', 'Outline', 'Feature', 'close']) {
    assert.equal(hold(phase, PLAN, ALL), 'phase-not-close', String(phase));
    assert.equal(hold(phase, PLAN, NONE), 'phase-not-close', String(phase));
  }
});
