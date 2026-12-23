import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TEMPLATE_NAMES } from './messages.mts';
import { RUN_KINDS, runKind, runLine } from './run-kind.mts';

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

test('runLine reads the skill from the whole second line only', () => {
  const body = (second: string): string => `<!-- task: rfc/m1/1 -->\n${second}\nText.`;
  const line = (skill: string): string => `<!-- run: ${skill} -->`;
  assert.equal(runLine(body(line('my-skill'))), 'my-skill');
  assert.equal(runLine(body(line('my-plugin:my-skill'))), 'my-plugin:my-skill');
  assert.equal(runLine(body(`${line('my-skill')}\r`)), 'my-skill');
  assert.equal(runLine(body(line('a'.repeat(128)))), 'a'.repeat(128));
  for (const second of [
    `${line('my-skill')} `,
    line('My-Skill'),
    '<!-- run: one two -->',
    '<!-- run: rm -rf / -->',
    line('a:b:c'),
    line('a'.repeat(129)),
    '',
  ]) {
    assert.equal(runLine(body(second)), null, second);
  }
  assert.equal(runLine(body(`text\n${line('my-skill')}`)), null);
  assert.equal(runLine(''), null);
});
