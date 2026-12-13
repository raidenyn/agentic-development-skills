// The fake OpenCode ctx and shared server: buffering and no replay.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fakeOpencodeCtx, fakeOpencodeServer } from './opencode.mts';
import { HANG_GUARD_MS } from './process.mts';

test('fakeOpencodeCtx buffers emits until its first subscriber, while the shared server never replays', {
  timeout: HANG_GUARD_MS,
}, async () => {
  const f = fakeOpencodeCtx('/repo', { sessions: { s1: { id: 's1' } } });
  f.emit('session.created', 's1');
  f.emit('session.execution.started', 's1');
  const controller = new AbortController();
  const stream = f.ctx.event.subscribe({ signal: controller.signal });
  f.emit('session.execution.succeeded', 's1'); // after the first subscribe, it flows through
  const seen = [];
  const iterator = stream[Symbol.asyncIterator]();
  for (let i = 0; i < 3; i++) {
    const r = await iterator.next();
    if (r.done) break;
    seen.push(r.value.type);
  }
  controller.abort();
  assert.deepEqual(seen, ['session.created', 'session.execution.started', 'session.execution.succeeded']);

  const server = fakeOpencodeServer({ sessions: { s1: { id: 's1' } } });
  const c = server.ctx('/repo');
  server.emit('session.created', 's1');
  const lateController = new AbortController();
  const late = c.ctx.event.subscribe({ signal: lateController.signal });
  let first: string | undefined;
  late.next().then(
    (r: any) => {
      first = r.done ? 'none' : r.value.type;
    },
    () => {
      first = 'error';
    },
  );
  // A few setImmediate turns settle a queued event without a real sleep: the shared server replays
  // nothing, so the iterator stays pending and `first` stays undefined.
  for (let i = 0; i < 3; i++) await new Promise((r) => setImmediate(r));
  lateController.abort();
  assert.equal(first, undefined, 'the shared server does not replay');
});

test('emit takes an explicit created value and omits it for null', async () => {
  const server = fakeOpencodeServer({ sessions: { s1: { id: 's1' } } });
  const f = server.ctx('/repo');
  const controller = new AbortController();
  const stream = f.ctx.event.subscribe({ signal: controller.signal });
  const iterator = stream[Symbol.asyncIterator]();
  const next = () => iterator.next();
  server.emit('session.execution.succeeded', 's1', undefined, 111);
  server.emit('session.execution.succeeded', 's1', undefined, null);
  server.emit('session.execution.succeeded', 's1');
  const [first, second, third] = [await next(), await next(), await next()];
  controller.abort();
  assert.equal((first.value as any).created, 111);
  assert.equal(Object.hasOwn(second.value as any, 'created'), false);
  assert.equal(typeof (third.value as any).created, 'number', 'the default is the wall clock');
});
