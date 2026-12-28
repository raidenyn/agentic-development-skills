import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mapLimit } from './limit.mts';

/** Runs held open until the test ends them, with the order they started in and how many ran at once. */
function held() {
  const started: number[] = [];
  const open = new Map<number, { resolve: (value: string) => void; reject: (error: Error) => void }>();
  let most = 0;
  const run = (item: number): Promise<string> => {
    started.push(item);
    const { promise, resolve, reject } = Promise.withResolvers<string>();
    open.set(item, { resolve, reject });
    most = Math.max(most, open.size);
    return promise;
  };
  const settled = () => new Promise<void>((resolve) => setImmediate(resolve));
  const end = async (item: number, error?: Error) => {
    const one = open.get(item)!;
    open.delete(item);
    if (error === undefined) one.resolve(`r${item}`);
    else one.reject(error);
    await settled();
  };
  return { run, end, started, open, most: () => most };
}

test('the results keep the order of the items, whichever ends first', async () => {
  const h = held();
  const all = mapLimit([1, 2, 3], 3, h.run);
  await h.end(3);
  await h.end(1);
  await h.end(2);
  assert.deepEqual(await all, ['r1', 'r2', 'r3']);
});

test('never more than the limit run at once, and every item runs', async () => {
  const h = held();
  const items = Array.from({ length: 12 }, (_, i) => i);
  const all = mapLimit(items, 4, h.run);
  assert.equal(h.open.size, 4);
  while (h.open.size > 0) await h.end([...h.open.keys()][0]!);
  assert.deepEqual(
    await all,
    items.map((i) => `r${i}`),
  );
  assert.equal(h.most(), 4);
});

test('no item gives an empty list', async () => {
  assert.deepEqual(await mapLimit([], 4, held().run), []);
});

test('a failure is the result, and no item starts after it', async () => {
  const h = held();
  const all = mapLimit([1, 2, 3, 4, 5, 6], 2, h.run);
  const rejected = assert.rejects(all, /broken/);
  await h.end(1, new Error('broken'));
  await h.end(2);
  await rejected;
  assert.deepEqual(h.started, [1, 2]);
});
