import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pluginContext, SESSION_LOST } from './plugin-context.mts';

const part = { empty: () => ({ n: 0 }), parse: (value: any) => value };

test('updates are queued, null writes nothing and the same state is not a write', async () => {
  const c = pluginContext({ part });
  const add = () => c.ctx.session.update((state) => ({ state: { n: state.n + 1 }, value: state.n }));
  assert.deepEqual(await Promise.all([add(), add()]), [0, 1]);
  await c.ctx.session.update(() => null);
  await c.ctx.session.update((state) => ({ state, value: 1 }));
  assert.deepEqual([c.state(), c.writes()], [{ n: 2 }, 2]);
});

test('a lost lock runs fn unowned, rejects a returned state and resolves null otherwise', async () => {
  const c = pluginContext({ part, lost: true });
  let seen: boolean | undefined;
  await assert.rejects(
    c.ctx.session.update((state, owned) => {
      seen = owned;
      return { state, value: 1 };
    }),
    new Error(SESSION_LOST),
  );
  assert.equal(seen, false);
  assert.equal(await c.ctx.session.update(() => null), null);
});

test('stops are listed only when switched on', () => {
  const c = pluginContext({ part, stops: { on: ['a'], listed: ['a', 'b'] } });
  assert.deepEqual([c.ctx.stopListed('a'), c.ctx.stopListed('b'), c.ctx.stopOn('a')], [true, false, true]);
});
