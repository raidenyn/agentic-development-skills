// The patch paths an OpenCode `patch` call names before it runs.
import assert from 'node:assert/strict';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { toToolEvent } from './opencode-event.mts';

const before = (patchText: unknown, subPrefix = '', base = '/repo') =>
  toToolEvent('tool.before', { tool: 'patch', id: 'c1', input: { patchText } }, '/repo', subPrefix, base).files;

const patch = (...lines: string[]) => ['*** Begin Patch', ...lines, '*** End Patch', ''].join('\n');

test('a Code Mode call is kind other and carries its source', () => {
  const code = "return (await fetch('opencode:///api/session')).status";
  const event = toToolEvent('tool.before', { tool: 'execute', id: 'c1', input: { code } }, '/repo');
  assert.deepEqual(event.tool, { name: 'execute', kind: 'other', input: { code }, callId: 'c1' });
  assert.equal('command' in event, false);
});

test('a patch names its files before it runs', () => {
  const text = patch(
    '*** Update File: a.ts',
    '@@',
    '-x',
    '+y',
    '*** Update File: b.ts',
    '*** Move to: c.ts',
    '@@',
    '-x',
    '+y',
    '*** Add File: d.ts',
    '+new',
    '*** Delete File: e.ts',
  );
  const files = ['a.ts', 'b.ts', 'c.ts', 'd.ts', 'e.ts'];
  assert.deepEqual(before(text), files);
  assert.deepEqual(before(text.replaceAll('\n', '\r\n')), files);
});

test('a patch path is relative to the session folder', () => {
  const update = (path: string) => before(patch(`*** Update File: ${path}`, '@@', '-x', '+y'), 'sub', '/repo/sub');
  assert.deepEqual(update('x.ts'), ['sub/x.ts']);
  assert.deepEqual(update('../y.ts'), ['y.ts']);
  assert.deepEqual(update('/repo/z.ts'), ['z.ts']);
  assert.deepEqual(update('/elsewhere/q.ts'), []);
});

test('a ~/ path names a file in the home folder, as OpenCode reads it', () => {
  const root = join(homedir(), 'repo');
  const files = (tool: string, input: Record<string, unknown>) =>
    toToolEvent('tool.before', { tool, id: 'c1', input }, root, 'sub', join(root, 'sub')).files;
  assert.deepEqual(files('edit', { path: '~/repo/a.ts' }), ['a.ts']);
  assert.deepEqual(files('patch', { patchText: patch('*** Delete File: ~/repo/b.ts') }), ['b.ts']);
  assert.deepEqual(files('write', { path: '~/elsewhere.ts' }), []);
});

test('header text in file content is no path', () => {
  const inHunk = patch('*** Update File: a.md', '@@', ' *** Delete File: x.ts', '+*** Delete File: x.ts');
  assert.deepEqual(before(inHunk), ['a.md']);
  assert.deepEqual(before(patch('*** Add File: a.md', '+*** Delete File: x.ts')), ['a.md']);
});

test('an indented header outside an update counts', () => {
  assert.deepEqual(before(patch('  *** Delete File: e.ts')), ['e.ts']);
});

test('a path named twice is listed once', () => {
  const section = ['*** Update File: a.ts', '@@', '-x', '+y'];
  assert.deepEqual(before(patch(...section, ...section)), ['a.ts']);
});

test('a patch without readable text has no files', () => {
  for (const text of [undefined, 42, 'no patch']) assert.deepEqual(before(text), []);
});

test('after the call the metadata decides', () => {
  const input = {
    tool: 'patch',
    id: 'c1',
    input: { patchText: patch('*** Update File: a.ts', '@@', '-x', '+y') },
    status: 'completed',
    result: { metadata: { files: [{ file: 'm.ts' }] } },
  };
  assert.deepEqual(toToolEvent('tool.after', input, '/repo', 'sub', '/repo/sub').files, ['m.ts']);
});
