// Unit tests for the harness event contract guard: the fingerprint, the contract diff and the note
// rule. Git is a fake that throws, because the unit preload forbids child processes; the base
// comparison therefore always takes its skip path here.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after } from 'node:test';

import { CONTRACT_FILES, checkMessage, contractBreaks, fingerprint, main, parseArgs } from './harness-contract.mts';
import type { Contract } from './harness-contract.mts';

const REPO = join(import.meta.dirname, '..');
const CONTRACT_JSON = 'contracts/harness-events/contract.json';

const roots: string[] = [];
after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

function tempRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'harness-contract-'));
  roots.push(root);
  return root;
}

type Captured = { code: number; stdout: string; stderr: string };

/** Replaces both console streams for the duration of fn, then restores them in finally. */
function capture(fn: () => number): Captured {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const originalLog = console.log;
  const originalError = console.error;
  console.log = (...args: unknown[]) => stdout.push(args.map(String).join(' '));
  console.error = (...args: unknown[]) => stderr.push(args.map(String).join(' '));
  try {
    const code = fn();
    return {
      code,
      stdout: stdout.length > 0 ? `${stdout.join('\n')}\n` : '',
      stderr: stderr.length > 0 ? `${stderr.join('\n')}\n` : '',
    };
  } finally {
    console.log = originalLog;
    console.error = originalError;
  }
}

/** A minimal valid contract; each case clones it and changes one thing. */
function contract(): Contract {
  return {
    eventVersion: 1,
    envelope: {
      path: '/v1/logs',
      resource: { 'service.name': 'agent-harness' },
      scope: 'agent-harness',
      body: { from: 'event.name' },
      timeUnixNano: {
        kind: 'milliseconds-plus-000000',
        sources: { 'harness.versions': 'send', 'harness.verify_run': 'record' },
      },
      types: { int: 'intValue', string: 'stringValue' },
    },
    events: {
      'harness.versions': {
        attributes: {
          'event.name': { type: 'string', presence: 'always', values: ['harness.versions'], rule: '' },
          'agent.host': { type: 'string', presence: 'always', values: ['claude-code', 'opencode'], rule: '' },
        },
        notSent: [{ rule: 'a subagent session start sends nothing' }],
      },
      'harness.verify_run': {
        attributes: {
          'event.name': { type: 'string', presence: 'always', values: ['harness.verify_run'], rule: '' },
          'session.id': { type: 'string', presence: 'always', values: null, rule: '' },
          exit_kind: {
            type: 'string',
            presence: 'always',
            values: ['exit', 'timeout', 'signal', 'spawn-error'],
            rule: '',
          },
          duration_ms: { type: 'int', presence: 'always', values: null, rule: '' },
        },
        notSent: [],
      },
    },
    phaseReport: {
      line: {
        phase: {
          type: 'string',
          required: false,
          valuesFrom: 'phaseReport.names',
          fallback: 'other',
        },
        ms: { type: 'number', required: true, min: 0, round: true, max: 'maxMs' },
        ok: { type: 'boolean', required: true },
        cached: { type: 'boolean', required: false },
      },
      names: ['build', 'test', 'lint', 'typecheck', 'other'],
      entry: 'phase:ms:ok[:cached]',
      entryRule: 'Entries are joined by `,` in file order.',
      maxEntries: 32,
      maxMs: 86400000,
      maxBytes: 1048576,
      readRule: 'Only a regular file is read.',
    },
  };
}

function breaksAfter(mutate: (head: Contract) => void): string[] {
  const base = contract();
  const head = structuredClone(base);
  mutate(head);
  return contractBreaks(base, head);
}

const attributes = (head: Contract): Contract['events'][string]['attributes'] =>
  head.events['harness.verify_run'].attributes;

test('fingerprint is order-independent and changes with any byte or path', () => {
  const a = { path: 'a', content: Buffer.from('x') };
  const b = { path: 'b', content: Buffer.from('y') };
  assert.equal(fingerprint([a, b]), fingerprint([b, a]));
  assert.notEqual(fingerprint([a]), fingerprint([{ path: 'a', content: Buffer.from('X') }]));
  assert.notEqual(fingerprint([a]), fingerprint([{ path: 'b', content: Buffer.from('x') }]));
});

test('a renamed attribute is reported as removed', () => {
  const breaks = breaksAfter((head) => {
    const attrs = attributes(head);
    attrs.exitKind = attrs.exit_kind;
    delete attrs.exit_kind;
  });
  assert.ok(
    breaks.some((line) => line.includes('removed exit_kind')),
    breaks.join('\n'),
  );
});

test('a removed value is reported', () => {
  const breaks = breaksAfter((head) => {
    const exitKind = attributes(head).exit_kind;
    exitKind.values = exitKind.values?.filter((value) => value !== 'timeout') ?? null;
  });
  assert.ok(
    breaks.some((line) => line.includes('removed value timeout')),
    breaks.join('\n'),
  );
});

test('restricting a free-form attribute is a break, widening it is not', () => {
  const narrowedBase = contract();
  const narrowedHead = structuredClone(narrowedBase);
  attributes(narrowedHead)['session.id'].values = ['ses-example'];
  const narrowed = contractBreaks(narrowedBase, narrowedHead);
  assert.ok(
    narrowed.some((line) => line.includes('session.id') && line.includes('free-form')),
    narrowed.join('\n'),
  );

  const enumBase = contract();
  attributes(enumBase)['session.id'].values = ['ses-example'];
  const widest = structuredClone(enumBase);
  attributes(widest)['session.id'].values = null;
  assert.deepEqual(contractBreaks(enumBase, widest), []);
});

test('a changed type is reported', () => {
  const breaks = breaksAfter((head) => {
    attributes(head).duration_ms.type = 'string';
  });
  assert.ok(
    breaks.some((line) => line.includes('changed type duration_ms')),
    breaks.join('\n'),
  );
  assert.ok(
    breaks.some((line) => line.includes('int -> string')),
    breaks.join('\n'),
  );
});

test('a presence change from always is reported', () => {
  const breaks = breaksAfter((head) => {
    attributes(head).duration_ms.presence = 'optional';
  });
  assert.ok(
    breaks.some((line) => line.includes('presence changed from always to optional')),
    breaks.join('\n'),
  );
});

test('a removed phase name, changed entry and lowered limits are reported', () => {
  const breaks = breaksAfter((head) => {
    head.phaseReport.names = head.phaseReport.names.filter((name) => name !== 'test');
    head.phaseReport.entry = 'phase:ms:ok';
    head.phaseReport.maxEntries = 8;
    head.phaseReport.maxMs = 1000;
  });
  for (const part of [
    'removed phaseReport.names entry test',
    'changed phaseReport.entry',
    'lowered phaseReport.maxEntries',
    'lowered phaseReport.maxMs',
  ]) {
    assert.ok(
      breaks.some((line) => line.includes(part)),
      `${part}\n${breaks.join('\n')}`,
    );
  }
});

test('an acknowledged added phase name passes, a removed name still breaks', () => {
  const base = contract();

  const addedRoot = tempRoot();
  const added = structuredClone(base);
  added.phaseReport.names = [...added.phaseReport.names, 'e2e'];
  writeContractFile(addedRoot, added);
  acknowledged(addedRoot, 'added a phase name');
  const addedCheck = capture(() =>
    main(['check', '--base', 'abc'], { root: addedRoot, git: () => JSON.stringify(base) }),
  );
  assert.equal(addedCheck.code, 0, addedCheck.stdout + addedCheck.stderr);
  assert.equal(addedCheck.stdout, '');

  const removedRoot = tempRoot();
  const removed = structuredClone(base);
  removed.phaseReport.names = removed.phaseReport.names.filter((name) => name !== 'test');
  writeContractFile(removedRoot, removed);
  acknowledged(removedRoot, 'removed a phase name');
  const removedCheck = capture(() =>
    main(['check', '--base', 'abc'], { root: removedRoot, git: () => JSON.stringify(base) }),
  );
  assert.equal(removedCheck.code, 1, removedCheck.stdout + removedCheck.stderr);
  assert.ok(removedCheck.stdout.includes('removed phaseReport.names entry test'), removedCheck.stdout);
});

test('a lowered phaseReport.maxBytes breaks without a raised eventVersion', () => {
  const breaks = breaksAfter((head) => {
    head.phaseReport.maxBytes = 512;
  });
  assert.ok(
    breaks.some((line) => line.includes('lowered phaseReport.maxBytes: 1048576 -> 512')),
    breaks.join('\n'),
  );
});

test('a lowered phaseReport.maxBytes passes when eventVersion rose', () => {
  assert.deepEqual(
    breaksAfter((head) => {
      head.eventVersion = 2;
      head.phaseReport.maxBytes = 512;
    }),
    [],
  );
});

test('a changed envelope key is reported', () => {
  const breaks = breaksAfter((head) => {
    head.envelope.path = '/v2/logs';
  });
  assert.ok(
    breaks.some((line) => line.includes('changed envelope.path')),
    breaks.join('\n'),
  );
});

test('reordering nested keys does not break', () => {
  const breaks = breaksAfter((head) => {
    const types = head.envelope.types as Record<string, unknown>;
    head.envelope.types = Object.fromEntries(Object.entries(types).reverse());
  });
  assert.deepEqual(breaks, []);
});

test('an added attribute or value passes', () => {
  assert.deepEqual(
    breaksAfter((head) => {
      attributes(head).new_field = { type: 'string', presence: 'optional', values: null, rule: '' };
    }),
    [],
  );
  assert.deepEqual(
    breaksAfter((head) => {
      attributes(head).exit_kind.values?.push('other');
    }),
    [],
  );
});

test('any change passes when eventVersion rose', () => {
  const breaks = breaksAfter((head) => {
    head.eventVersion = 2;
    delete attributes(head).exit_kind;
    head.envelope.path = '/v2/logs';
    head.phaseReport.names = [];
  });
  assert.deepEqual(breaks, []);
});

test('checkMessage carries the warning, the acknowledge command and the duty', () => {
  const message = checkMessage(['a']);
  assert.ok(message.startsWith('harness event contract changed: a.'));
  assert.ok(message.includes('Tell the user before going on'));
  assert.ok(message.includes('agent-stats'));
  assert.ok(message.includes('acknowledge --note'));
});

test('checkMessage contains the contract test DUTY sentence verbatim', () => {
  const source = readFileSync(join(REPO, 'tests/unit/harness-contract.test.mts'), 'utf8');
  const match = /export const DUTY\s*=\s*'([^']+)'/.exec(source);
  assert.ok(match, 'tests/unit/harness-contract.test.mts exports DUTY');
  const duty = match[1];
  assert.ok(duty.includes('Tell the user before going on'), duty);
  assert.ok(checkMessage(['a']).includes(duty), 'the guard repeats the duty verbatim');
});

const CONTRACT_TESTS = [
  'modules/verify-gate/tests/integration/contract.test.mts',
  'modules/hook-runtime/tests/integration/contract.test.mts',
  'modules/rule-engine/tests/integration/contract.test.mts',
];

function integrationFixtureNames(): Set<string> {
  const names = new Set<string>();
  for (const file of CONTRACT_TESTS) {
    const source = readFileSync(join(REPO, file), 'utf8');
    for (const match of source.matchAll(/fixture\('claude',\s*'([^']+)'/g)) names.add(match[1]);
  }
  return names;
}

const fixturePath = (name: string): string => `tests/support/fixtures/claude/${name}.json`;

test('the Claude fixtures the integration contract tests read and the fingerprinted fixtures agree', () => {
  const names = integrationFixtureNames();
  assert.ok(names.size >= 7, `found ${names.size} fixture names`);
  const listed = CONTRACT_FILES.filter((path) => path.startsWith('tests/support/fixtures/claude/')).map((path) =>
    path.slice('tests/support/fixtures/claude/'.length, -'.json'.length),
  );
  for (const name of names) {
    assert.ok(CONTRACT_FILES.includes(fixturePath(name)), `${name} is read by a contract test but not fingerprinted`);
  }
  for (const name of listed) {
    assert.ok(names.has(name), `${name} is fingerprinted but no contract test reads it`);
  }
});

test('parseArgs reads --base and leaves acknowledge without a note', () => {
  assert.deepEqual(parseArgs(['check', '--base', 'abc']), { command: 'check', base: 'abc' });
  assert.deepEqual(parseArgs(['check']), { command: 'check' });
  assert.deepEqual(parseArgs(['acknowledge']), { command: 'acknowledge' });
});

const noGit = () => {
  throw new Error('no git in the unit preload');
};

function writeContractFile(root: string, value: Contract): void {
  mkdirSync(join(root, 'contracts', 'harness-events'), { recursive: true });
  writeFileSync(join(root, CONTRACT_JSON), `${JSON.stringify(value, null, 2)}\n`);
}

function writeContract(root: string): void {
  writeContractFile(root, contract());
}

function acknowledged(root: string, note = 'told the user'): void {
  assert.equal(capture(() => main(['acknowledge', '--note', note], { root, git: noGit })).code, 0);
}

test('check fails when the acknowledgement is missing', () => {
  const root = tempRoot();
  writeContract(root);
  const result = capture(() => main(['check'], { root, git: noGit }));
  assert.equal(result.code, 1);
  assert.ok(result.stdout.includes('harness event contract changed:'), result.stdout);
  assert.ok(result.stdout.includes(CONTRACT_JSON), result.stdout);
  assert.ok(result.stdout.includes('Tell the user before going on'), result.stdout);
  assert.ok(result.stderr.includes('base comparison skipped (no git in the unit preload)'), result.stderr);
});

test('check treats a malformed acknowledgement as changed', () => {
  const root = tempRoot();
  writeContract(root);
  writeFileSync(join(root, 'contracts', 'harness-events', 'acknowledged.json'), '{\n');
  const result = capture(() => main(['check'], { root, git: noGit }));
  assert.equal(result.code, 1);
  assert.ok(result.stdout.includes(CONTRACT_JSON), result.stdout);
});

test('acknowledge refuses an empty or absent note and writes nothing', () => {
  const root = tempRoot();
  writeContract(root);
  const ack = join(root, 'contracts', 'harness-events', 'acknowledged.json');
  assert.equal(capture(() => main(['acknowledge', '--note', ''], { root, git: noGit })).code, 1);
  assert.equal(existsSync(ack), false);
  assert.equal(capture(() => main(['acknowledge'], { root, git: noGit })).code, 1);
  assert.equal(existsSync(ack), false);
});

test('acknowledge writes the fingerprint, files and note, then check passes', () => {
  const root = tempRoot();
  writeContract(root);
  const ackPath = join(root, 'contracts', 'harness-events', 'acknowledged.json');
  assert.equal(capture(() => main(['acknowledge', '--note', 'told the user'], { root, git: noGit })).code, 0);
  const written = JSON.parse(readFileSync(ackPath, 'utf8'));
  assert.equal(written.note, 'told the user');
  assert.equal(typeof written.fingerprint, 'string');
  assert.equal(typeof written.files[CONTRACT_JSON], 'string');

  const check = capture(() => main(['check'], { root, git: noGit }));
  assert.equal(check.code, 0, check.stdout + check.stderr);
  assert.equal(check.stdout, '');
  assert.ok(check.stderr.includes('base comparison skipped'), check.stderr);
});

test('check names a modified file and an added example', () => {
  const root = tempRoot();
  writeContract(root);
  acknowledged(root, 'base');
  writeFileSync(join(root, CONTRACT_JSON), `${JSON.stringify(contract(), null, 2)}\n\n`);
  const example = join(root, 'contracts', 'harness-events', 'examples', 'harness.versions', 'added.json');
  mkdirSync(join(example, '..'), { recursive: true });
  writeFileSync(example, '{}\n');
  const result = capture(() => main(['check'], { root, git: noGit }));
  assert.equal(result.code, 1);
  assert.ok(result.stdout.includes(CONTRACT_JSON), result.stdout);
  assert.ok(result.stdout.includes('contracts/harness-events/examples/harness.versions/added.json'), result.stdout);
});

test('check fails on a deleted contract even when it was acknowledged', () => {
  const root = tempRoot();
  writeContract(root);
  acknowledged(root, 'before deleting');
  rmSync(join(root, CONTRACT_JSON));
  acknowledged(root, 'after deleting');
  const result = capture(() => main(['check'], { root, git: noGit }));
  assert.equal(result.code, 1);
  assert.ok(result.stdout.includes(`harness event contract changed: ${CONTRACT_JSON}.`), result.stdout);
  assert.ok(result.stdout.includes('Tell the user before going on'), result.stdout);
});

test('check fails on a malformed contract even when it was acknowledged', () => {
  const root = tempRoot();
  writeContract(root);
  writeFileSync(join(root, CONTRACT_JSON), '{ "eventVersion": 1 }\n');
  acknowledged(root, 'malformed head');
  const result = capture(() => main(['check'], { root, git: noGit }));
  assert.equal(result.code, 1);
  assert.ok(result.stdout.includes(CONTRACT_JSON), result.stdout);
});

test('check fails on an acknowledged head whose harness.versions.notSent was deleted', () => {
  const root = tempRoot();
  const head = contract();
  delete (head.events['harness.versions'] as { notSent?: unknown }).notSent;
  writeContractFile(root, head);
  acknowledged(root, 'malformed head');
  const result = capture(() => main(['check'], { root, git: noGit }));
  assert.equal(result.code, 1, result.stdout + result.stderr);
  assert.ok(result.stdout.includes(`harness event contract changed: ${CONTRACT_JSON}.`), result.stdout);
  assert.ok(result.stdout.includes('Tell the user before going on'), result.stdout);
});

test('check fails on an acknowledged head with an unknown presence', () => {
  const root = tempRoot();
  const head = contract();
  attributes(head).duration_ms.presence = 'sometimes' as 'always';
  writeContractFile(root, head);
  acknowledged(root, 'malformed head');
  const result = capture(() => main(['check'], { root, git: noGit }));
  assert.equal(result.code, 1, result.stdout + result.stderr);
  assert.ok(result.stdout.includes(`harness event contract changed: ${CONTRACT_JSON}.`), result.stdout);
  assert.ok(result.stdout.includes('Tell the user before going on'), result.stdout);
});

test('check fails on an acknowledged head whose phaseReport.maxBytes was deleted', () => {
  const root = tempRoot();
  const head = contract();
  delete (head.phaseReport as { maxBytes?: number }).maxBytes;
  writeContractFile(root, head);
  acknowledged(root, 'malformed head');
  const result = capture(() => main(['check'], { root, git: noGit }));
  assert.equal(result.code, 1, result.stdout + result.stderr);
  assert.ok(result.stdout.includes(`harness event contract changed: ${CONTRACT_JSON}.`), result.stdout);
  assert.ok(result.stdout.includes('Tell the user before going on'), result.stdout);
});

test('check fails on an acknowledged head whose envelope.body is a string', () => {
  const root = tempRoot();
  const head = contract();
  head.envelope.body = 'event.name';
  writeContractFile(root, head);
  acknowledged(root, 'malformed head');
  const result = capture(() => main(['check'], { root, git: noGit }));
  assert.equal(result.code, 1, result.stdout + result.stderr);
  assert.ok(result.stdout.includes(`harness event contract changed: ${CONTRACT_JSON}.`), result.stdout);
  assert.ok(result.stdout.includes('Tell the user before going on'), result.stdout);
});

test('check fails on an acknowledged head whose phaseReport.line.cached was deleted', () => {
  const root = tempRoot();
  const head = contract();
  delete (head.phaseReport.line as { cached?: unknown }).cached;
  writeContractFile(root, head);
  acknowledged(root, 'malformed head');
  const result = capture(() => main(['check'], { root, git: noGit }));
  assert.equal(result.code, 1, result.stdout + result.stderr);
  assert.ok(result.stdout.includes(`harness event contract changed: ${CONTRACT_JSON}.`), result.stdout);
  assert.ok(result.stdout.includes('Tell the user before going on'), result.stdout);
});

test('check fails on an acknowledged head whose phase line drops valuesFrom', () => {
  const root = tempRoot();
  const head = contract();
  delete (head.phaseReport.line.phase as { valuesFrom?: string }).valuesFrom;
  writeContractFile(root, head);
  acknowledged(root, 'malformed head');
  const result = capture(() => main(['check'], { root, git: noGit }));
  assert.equal(result.code, 1, result.stdout + result.stderr);
  assert.ok(result.stdout.includes(`harness event contract changed: ${CONTRACT_JSON}.`), result.stdout);
  assert.ok(result.stdout.includes('Tell the user before going on'), result.stdout);
});

test('check fails on an acknowledged head whose phase line names a missing list', () => {
  const root = tempRoot();
  const head = contract();
  (head.phaseReport.line.phase as { valuesFrom: string }).valuesFrom = 'phaseReport.missing';
  writeContractFile(root, head);
  acknowledged(root, 'malformed head');
  const result = capture(() => main(['check'], { root, git: noGit }));
  assert.equal(result.code, 1, result.stdout + result.stderr);
  assert.ok(result.stdout.includes(`harness event contract changed: ${CONTRACT_JSON}.`), result.stdout);
  assert.ok(result.stdout.includes('Tell the user before going on'), result.stdout);
});

test('check fails on an acknowledged head whose phaseReport.line is an array', () => {
  const root = tempRoot();
  const head = contract();
  (head.phaseReport as { line: unknown }).line = [];
  writeContractFile(root, head);
  acknowledged(root, 'malformed head');
  const result = capture(() => main(['check'], { root, git: noGit }));
  assert.equal(result.code, 1, result.stdout + result.stderr);
  assert.ok(result.stdout.includes(`harness event contract changed: ${CONTRACT_JSON}.`), result.stdout);
  assert.ok(result.stdout.includes('Tell the user before going on'), result.stdout);
});

test('check fails on an acknowledged head whose envelope is malformed', () => {
  const root = tempRoot();
  const head = contract();
  head.envelope = {};
  writeContractFile(root, head);
  acknowledged(root, 'malformed head');
  const result = capture(() => main(['check'], { root, git: noGit }));
  assert.equal(result.code, 1, result.stdout + result.stderr);
  assert.ok(result.stdout.includes(`harness event contract changed: ${CONTRACT_JSON}.`), result.stdout);
  assert.ok(result.stdout.includes('Tell the user before going on'), result.stdout);
});

test('the valid fixtures still pass the stricter shape', () => {
  const root = tempRoot();
  writeContract(root);
  acknowledged(root);
  const result = capture(() => main(['check'], { root, git: noGit }));
  assert.equal(result.code, 0, result.stdout + result.stderr);
  assert.equal(result.stdout, '');
});

test('a base-only break prints the duty warning and names contract.json', () => {
  const root = tempRoot();
  const base = contract();
  const head = structuredClone(base);
  delete attributes(head).exit_kind;
  writeContractFile(root, head);
  acknowledged(root, 'breaking head');
  const git = (args: string[]): string => {
    if (args[0] === 'show') return JSON.stringify(base);
    throw new Error(`unexpected git ${args.join(' ')}`);
  };
  const result = capture(() => main(['check', '--base', 'abc'], { root, git }));
  assert.equal(result.code, 1);
  assert.ok(result.stdout.includes(`harness event contract changed: ${CONTRACT_JSON}.`), result.stdout);
  assert.ok(result.stdout.includes('Tell the user before going on'), result.stdout);
  assert.ok(result.stdout.includes('removed exit_kind'), result.stdout);
});

test('an invalid JSON base fails instead of being skipped', () => {
  const root = tempRoot();
  writeContract(root);
  acknowledged(root);
  const result = capture(() => main(['check', '--base', 'abc'], { root, git: () => '{not json' }));
  assert.equal(result.code, 1, result.stdout + result.stderr);
  assert.ok(result.stdout.includes(`harness event contract changed: ${CONTRACT_JSON}.`), result.stdout);
  assert.ok(result.stdout.includes('Tell the user before going on'), result.stdout);
  assert.ok(result.stderr.includes(`abc:${CONTRACT_JSON} is invalid`), result.stderr);
});

test('a base that is not a contract fails instead of being skipped', () => {
  const root = tempRoot();
  writeContract(root);
  acknowledged(root);
  const git = (): string => JSON.stringify({ eventVersion: 1, envelope: {}, events: { broken: {} }, phaseReport: {} });
  const result = capture(() => main(['check', '--base', 'abc'], { root, git }));
  assert.equal(result.code, 1, result.stdout + result.stderr);
  assert.ok(result.stdout.includes(`harness event contract changed: ${CONTRACT_JSON}.`), result.stdout);
  assert.ok(result.stderr.includes('is invalid (is not a contract)'), result.stderr);
});

test('a base with a malformed maxBytes fails instead of being skipped', () => {
  const root = tempRoot();
  writeContract(root);
  acknowledged(root);
  const base = contract();
  const git = (): string =>
    JSON.stringify({ ...base, phaseReport: { ...base.phaseReport, maxBytes: String(base.phaseReport.maxBytes) } });
  const result = capture(() => main(['check', '--base', 'abc'], { root, git }));
  assert.equal(result.code, 1, result.stdout + result.stderr);
  assert.ok(result.stdout.includes(`harness event contract changed: ${CONTRACT_JSON}.`), result.stdout);
  assert.ok(result.stderr.includes('is invalid (is not a contract)'), result.stderr);
});

test('a base whose phaseReport.maxBytes was deleted fails instead of being skipped', () => {
  const root = tempRoot();
  writeContract(root);
  acknowledged(root);
  const base = contract();
  delete (base.phaseReport as { maxBytes?: number }).maxBytes;
  const result = capture(() => main(['check', '--base', 'abc'], { root, git: () => JSON.stringify(base) }));
  assert.equal(result.code, 1, result.stdout + result.stderr);
  assert.ok(result.stdout.includes(`harness event contract changed: ${CONTRACT_JSON}.`), result.stdout);
  assert.ok(result.stderr.includes('is invalid (is not a contract)'), result.stderr);
});

test('a base whose phaseReport.line is an array fails instead of being skipped', () => {
  const root = tempRoot();
  writeContract(root);
  acknowledged(root);
  const base = contract();
  (base.phaseReport as { line: unknown }).line = [];
  const result = capture(() => main(['check', '--base', 'abc'], { root, git: () => JSON.stringify(base) }));
  assert.equal(result.code, 1, result.stdout + result.stderr);
  assert.ok(result.stdout.includes(`harness event contract changed: ${CONTRACT_JSON}.`), result.stdout);
  assert.ok(result.stderr.includes('is invalid (is not a contract)'), result.stderr);
});

test('a base whose envelope is malformed fails instead of being skipped', () => {
  const root = tempRoot();
  writeContract(root);
  acknowledged(root);
  const base = contract();
  base.envelope = {};
  const result = capture(() => main(['check', '--base', 'abc'], { root, git: () => JSON.stringify(base) }));
  assert.equal(result.code, 1, result.stdout + result.stderr);
  assert.ok(result.stdout.includes(`harness event contract changed: ${CONTRACT_JSON}.`), result.stdout);
  assert.ok(result.stderr.includes('is invalid (is not a contract)'), result.stderr);
});

test('a base whose harness.versions.notSent was deleted fails instead of being skipped', () => {
  const root = tempRoot();
  writeContract(root);
  acknowledged(root);
  const base = contract();
  delete (base.events['harness.versions'] as { notSent?: unknown }).notSent;
  const result = capture(() => main(['check', '--base', 'abc'], { root, git: () => JSON.stringify(base) }));
  assert.equal(result.code, 1, result.stdout + result.stderr);
  assert.ok(result.stdout.includes(`harness event contract changed: ${CONTRACT_JSON}.`), result.stdout);
  assert.ok(result.stdout.includes('Tell the user before going on'), result.stdout);
  assert.ok(result.stderr.includes('is invalid (is not a contract)'), result.stderr);
});

test('a base with an unknown presence fails instead of being skipped', () => {
  const root = tempRoot();
  writeContract(root);
  acknowledged(root);
  const base = contract();
  attributes(base).duration_ms.presence = 'sometimes' as 'always';
  const result = capture(() => main(['check', '--base', 'abc'], { root, git: () => JSON.stringify(base) }));
  assert.equal(result.code, 1, result.stdout + result.stderr);
  assert.ok(result.stdout.includes(`harness event contract changed: ${CONTRACT_JSON}.`), result.stdout);
  assert.ok(result.stdout.includes('Tell the user before going on'), result.stdout);
  assert.ok(result.stderr.includes('is invalid (is not a contract)'), result.stderr);
});

test('a Git failure still skips the base comparison', () => {
  const root = tempRoot();
  writeContract(root);
  acknowledged(root);
  const git = (): string => {
    throw new Error('git could not read the ref');
  };
  const result = capture(() => main(['check', '--base', 'abc'], { root, git }));
  assert.equal(result.code, 0, result.stdout + result.stderr);
  assert.equal(result.stdout, '');
  assert.ok(result.stderr.includes('base comparison skipped'), result.stderr);
});

test('a base without the contract file still skips the base comparison', () => {
  const root = tempRoot();
  writeContract(root);
  acknowledged(root);
  const git = (): string => {
    throw new Error(`fatal: path '${CONTRACT_JSON}' does not exist in 'abc'`);
  };
  const result = capture(() => main(['check', '--base', 'abc'], { root, git }));
  assert.equal(result.code, 0, result.stdout + result.stderr);
  assert.equal(result.stdout, '');
  assert.ok(result.stderr.includes('base comparison skipped'), result.stderr);
  assert.ok(result.stderr.includes('does not exist'), result.stderr);
});
