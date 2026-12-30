import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { tempDir } from '../../../../../tests/support/temp.mts';
import { commandExitCode } from './codex-transcript.mts';

const line = (id: string, exit_code: number, extra: Record<string, unknown> = {}) =>
  JSON.stringify({
    type: 'event_msg',
    payload: { type: 'item_completed', item: { type: 'CommandExecution', id, exit_code, ...extra } },
  });

async function transcript(text: string): Promise<{ file: string; cleanup(): Promise<void> }> {
  const dir = await tempDir();
  const file = join(dir.dir, 't.jsonl');
  await writeFile(file, text);
  return { file, cleanup: dir.cleanup };
}

test('the exit code of a call', async () => {
  const t = await transcript(`${line('call1', 0)}\n${line('call2', 3)}\n`);
  assert.equal(commandExitCode(t.file, 'call1'), 0);
  assert.equal(commandExitCode(t.file, 'call2'), 3);
  await t.cleanup();
});

test('only the item with the call id counts', async () => {
  const t = await transcript(`${line('call1', 3)}\n${line('call2', 0, { aggregated_output: 'call1' })}\n`);
  assert.equal(commandExitCode(t.file, 'call1'), 3);
  assert.equal(commandExitCode(t.file, 'call3'), undefined);
  await t.cleanup();
});

test('a record at the end of a file larger than the window is found', async () => {
  const t = await transcript(`${'x'.repeat(5 * 1024 * 1024)}\n${line('call1', 2)}\n`);
  assert.equal(commandExitCode(t.file, 'call1'), 2);
  await t.cleanup();
});

test('a record cut by the window is not read', async () => {
  const t = await transcript(`${line('call1', 2, { pad: 'y'.repeat(5 * 1024 * 1024) })}\n`);
  assert.equal(commandExitCode(t.file, 'call1'), undefined);
  await t.cleanup();
});

test('a missing file, a folder, a value that is not text and a broken record are unknown', async () => {
  const dir = await tempDir();
  assert.equal(commandExitCode(join(dir.dir, 'none'), 'c'), undefined);
  assert.equal(commandExitCode(dir.dir, 'c'), undefined);
  assert.equal(commandExitCode(12, 'c'), undefined);
  assert.equal(commandExitCode(join(dir.dir, 'none'), 12), undefined);
  await dir.cleanup();
  const t = await transcript('{"type":"event_msg","call1":\n');
  assert.equal(commandExitCode(t.file, 'call1'), undefined);
  await t.cleanup();
});
