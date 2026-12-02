// The fake OpenCode ctx and shared server: buffering and no replay.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fakeOpencodeCtx, fakeOpencodeServer } from './opencode.mts';

test('fakeOpencodeCtx buffers emits until its first subscriber, while the shared server never replays', async () => {
  const nextWithin = (iterator: any, what: any) =>
    new Promise<any>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`timed out waiting for ${what}`)), 200);
      iterator.next().then(
        (r: any) => {
          clearTimeout(timer);
          resolve(r);
        },
        (err: any) => {
          clearTimeout(timer);
          reject(err);
        },
      );
    });

  const f = fakeOpencodeCtx('/repo', { sessions: { s1: { id: 's1' } } });
  f.emit('session.created', 's1');
  f.emit('session.execution.started', 's1');
  const controller = new AbortController();
  const stream = f.ctx.event.subscribe({ signal: controller.signal });
  f.emit('session.execution.succeeded', 's1'); // after the first subscribe, it flows through
  const seen = [];
  const iterator = stream[Symbol.asyncIterator]();
  for (let i = 0; i < 3; i++) {
    const r = await nextWithin(iterator, `buffered event ${i + 1}`);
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
  const first = await Promise.race([
    late.next().then((r: any) => (r.done ? 'none' : r.value.type)),
    new Promise((r) => setTimeout(() => r('none'), 20)),
  ]);
  lateController.abort();
  assert.equal(first, 'none', 'the shared server does not replay');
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
