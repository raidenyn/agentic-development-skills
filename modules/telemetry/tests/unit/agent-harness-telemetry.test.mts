// Inline-fixture tests for the comparison between the harness event reference and the contract.
// The real-files cases read the checked-in contract and the skill's event reference.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import { compareEvents, contractView, parseEvents } from '../support/telemetry-events.mts';

const ROOT = join(import.meta.dirname, '..', '..', '..', '..');
const CONTRACT_FILE = join(ROOT, 'contracts', 'harness-events', 'contract.json');
const EVENTS_FILE = join(ROOT, 'modules', 'telemetry', 'skills', 'agent-harness-telemetry', 'references', 'events.md');

function readRealFiles(): { contract: unknown; markdown: string } {
  return {
    contract: JSON.parse(readFileSync(CONTRACT_FILE, 'utf8')),
    markdown: readFileSync(EVENTS_FILE, 'utf8'),
  };
}

const SKILL = readFileSync(join(ROOT, 'modules', 'telemetry', 'skills', 'agent-harness-telemetry', 'SKILL.md'), 'utf8');

test('the skill has no setup section and names no setup skill', () => {
  for (const line of SKILL.split('\n')) {
    for (const title of ['Onboard', 'Update', 'Remove']) {
      assert.ok(!line.startsWith(`## ${title}`), `still has the section "${line}"`);
    }
  }
  assert.ok(!SKILL.includes('harness-setup'), 'a day-to-day skill must not name harness-setup');
});

test('the description names wiring a machine as its setup trigger and no installing one', () => {
  const frontmatter = /^---\n([\s\S]*?)\n---\n/.exec(SKILL)?.[1] ?? '';
  assert.ok(frontmatter.includes('wiring a machine for harness telemetry'), 'the description names no host wiring');
  assert.doesNotMatch(frontmatter, /setting up|onboarding|installing|updating or removing/);
});

test('the skill names neither the runtime nor the gate skill', () => {
  for (const name of ['agent-harness-hook-runtime', 'agent-harness-verify-gate']) {
    assert.ok(!SKILL.includes(name), `the skill names ${name}`);
  }
});

const CONTRACT = {
  events: {
    'harness.verify_run': {
      attributes: {
        trigger: { type: 'string', presence: 'always', values: ['edit', 'task', 'turn-end'] },
        duration_ms: { type: 'int', presence: 'always', values: null },
      },
      notSent: [{ values: { status: ['skipped', 'contended'] } }],
    },
  },
  phaseReport: { names: ['build', 'other'] },
};

const SAMPLE = [
  '## `harness.verify_run`',
  '',
  '| Field | Type | Presence | Values | Meaning |',
  '| --- | --- | --- | --- | --- |',
  '| `trigger` | string | always | `edit`, `task`, `turn-end` | What started the run. |',
  '| `duration_ms` | int | always | free | Wall time of the run. |',
  '',
  '### Never sent',
  '',
  '| Field | Never sent values |',
  '| --- | --- |',
  '| `status` | `skipped`, `contended` |',
  '',
  '## Phase report',
  '',
  '| Phase |',
  '| --- |',
  '| `build` |',
  '| `other` |',
  '',
].join('\n');

test('equal views have no differences', () => {
  assert.deepEqual(compareEvents(contractView(CONTRACT), parseEvents(SAMPLE)), []);
});

test('a removed trigger row is reported', () => {
  const withoutTrigger = SAMPLE.split('\n')
    .filter((line) => !line.startsWith('| `trigger`'))
    .join('\n');
  assert.deepEqual(compareEvents(contractView(CONTRACT), parseEvents(withoutTrigger)), [
    'missing field harness.verify_run trigger',
  ]);
});

test('an extra field row is reported', () => {
  const withExtra = SAMPLE.replace(
    '\n\n### Never sent',
    '\n| `extra` | string | always | free | x |\n\n### Never sent',
  );
  assert.deepEqual(compareEvents(contractView(CONTRACT), parseEvents(withExtra)), [
    'extra field harness.verify_run extra',
  ]);
});

test('an extra phase name is reported', () => {
  const withDeploy = SAMPLE.replace('| `other` |', '| `other` |\n| `deploy` |');
  assert.deepEqual(compareEvents(contractView(CONTRACT), parseEvents(withDeploy)), ['extra phase deploy']);
});

test('a changed value and type are reported', () => {
  const changed = SAMPLE.replace('`edit`, `task`, `turn-end`', '`edit`, `task`').replace(
    '| `duration_ms` | int |',
    '| `duration_ms` | string |',
  );
  assert.deepEqual(compareEvents(contractView(CONTRACT), parseEvents(changed)), [
    'harness.verify_run duration_ms type: expected int, found string',
    'harness.verify_run trigger values: expected edit,task,turn-end, found edit,task',
  ]);
});

test('value order does not matter', () => {
  const reordered = SAMPLE.replace('`edit`, `task`, `turn-end`', '`turn-end`,`edit`, `task`');
  assert.deepEqual(compareEvents(contractView(CONTRACT), parseEvents(reordered)), []);
});

test('ignores rows outside the event tables', () => {
  const withNotes = [SAMPLE, '## Notes', '', '| Field | x |', '| --- | --- |', '| `bogus` | y |', ''].join('\n');
  assert.deepEqual(compareEvents(contractView(CONTRACT), parseEvents(withNotes)), []);
});

test('a fenced block inside an event section is not read as a table or a heading', () => {
  const withExample = SAMPLE.replace(
    '\n### Never sent',
    [
      '',
      'For example:',
      '',
      '```md',
      '## `harness.other`',
      '| Field | Type | Presence | Values | Meaning |',
      '| --- | --- | --- | --- | --- |',
      '| `bogus` | string | always | free | x |',
      '```',
      '',
      '### Never sent',
    ].join('\n'),
  );
  assert.deepEqual(compareEvents(contractView(CONTRACT), parseEvents(withExample)), []);
});

test('a fenced block inside the phase section is not read as a phase row', () => {
  const withExample = SAMPLE.replace('| `other` |', ['| `other` |', '', '```md', '| `deploy` |', '```'].join('\n'));
  assert.deepEqual(compareEvents(contractView(CONTRACT), parseEvents(withExample)), []);
});

test('never-sent values are compared', () => {
  const withoutContended = SAMPLE.replace('`skipped`, `contended`', '`skipped`');
  assert.deepEqual(compareEvents(contractView(CONTRACT), parseEvents(withoutContended)), [
    'harness.verify_run status never sent: expected contended,skipped, found skipped',
  ]);
});

test('the skill names the events as contract.json has them', () => {
  const { contract, markdown } = readRealFiles();
  assert.deepEqual(compareEvents(contractView(contract), parseEvents(markdown)), []);
});

test('removing trigger from the real reference fails the comparison', () => {
  const { contract, markdown } = readRealFiles();
  const withoutTrigger = markdown
    .split('\n')
    .filter((line) => !line.startsWith('| `trigger`'))
    .join('\n');
  assert.deepEqual(compareEvents(contractView(contract), parseEvents(withoutTrigger)), [
    'missing field harness.verify_run trigger',
  ]);
});

test('the metrics reference defines the rule metrics and their limits', () => {
  const metrics = readFileSync(
    join(ROOT, 'modules', 'telemetry', 'skills', 'agent-harness-telemetry', 'references', 'metrics.md'),
    'utf8',
  );
  const section = metrics.split('\n## ').find((part) => part.startsWith('Rule outcomes\n')) ?? '';
  for (const name of ['harness.rule', 'skill', 'command', 'gate', 'proof', 'protect', 'stop']) {
    assert.ok(section.includes(`\`${name}\``), `the section does not name ${name}`);
  }
  for (const name of ['delivered', 'denied', 'passed', 'blocked']) {
    assert.ok(section.includes(`\`${name}\``), `the section does not name ${name}`);
  }
  assert.ok(section.includes('denied / (denied + passed)'), 'the proof denial rate');
  assert.ok(section.includes('--branch'), 'the per pull request reading');
  assert.ok(section.includes('--section rules'), 'the agent-stats section that shows them');
  assert.ok(section.includes('https://github.com/raidenyn/server-config/pull/20'), 'the receiver version it needs');
  assert.ok(!/not read it yet|shows them yet/.test(metrics), 'no statement that agent-stats does not read the event');
});
