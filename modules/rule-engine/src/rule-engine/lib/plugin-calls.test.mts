import assert from 'node:assert/strict';
import { test } from 'node:test';
import { guardAfter, guardBefore, guardClose } from './plugin-calls.mts';
import type { GuardCall } from './plugin-calls.mts';
import type { Guard } from '../../../api/lib/plugin.types.mts';
import type { EventPayload } from '../../../../hook-runtime/api/lib/handler.types.mts';

const event = { type: 'tool.before', host: 'claude-code' } as EventPayload;
const log: string[] = [];
const guard = (name: string, over: Guard<any> = {}): GuardCall => ({
  tool: name,
  ctx: {} as never,
  guard: {
    before: async () => {
      log.push(`${name}.before`);
      return null;
    },
    undo: async () => {
      log.push(`${name}.undo`);
    },
    denied: async () => {
      log.push(`${name}.denied`);
    },
    ...over,
  },
});
const deny = (name: string) => async () => {
  log.push(`${name}.before`);
  return { deny: name };
};

test('the first deny ends it: undo before it, denied after it', async () => {
  log.length = 0;
  const calls = [guard('a'), guard('b', { before: deny('b') }), guard('c')];
  assert.deepEqual(await guardBefore(calls, event), { deny: 'b' });
  assert.deepEqual(log, ['a.before', 'b.before', 'a.undo', 'c.denied']);
});

test('a guard that throws is no answer and the next still decides', async () => {
  log.length = 0;
  const throwing = guard('a', {
    before: async () => {
      throw new Error('boom');
    },
  });
  assert.deepEqual(await guardBefore([throwing, guard('b', { before: deny('b') })], event), { deny: 'b' });
});

test('after calls every guard for a failed call too and joins the notices', async () => {
  const notice = (text: string) => guard(text, { after: async () => ({ context: text }) });
  const failed = { ...event, type: 'tool.after', ok: false } as EventPayload;
  assert.deepEqual(await guardAfter([notice('one'), notice('two')], failed), { context: 'one\n\ntwo' });
  assert.equal(await guardAfter([guard('a')], failed), null);
});

test('close goes on after a throw', async () => {
  log.length = 0;
  const closing = (name: string, fail: boolean) =>
    guard(name, {
      close: async () => {
        log.push(`${name}.close`);
        if (fail) throw new Error('boom');
      },
    });
  await guardClose([closing('a', true), closing('b', false)], event);
  assert.deepEqual(log, ['a.close', 'b.close']);
});
