import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fakeClock } from '../../../../../tests/support/clock.mts';
import { fakeRepo } from '../../../../../tests/support/temp.mts';
import { installTool } from '../../../api/lib/install.mts';
import {
  createRuntime,
  declaredKinds,
  EVENTS,
  failureNotice,
  loadHandlers,
  recordReport,
  REPORT_BUDGET_MS,
  RESULT_KINDS,
} from './runtime.mts';
import type { RunState } from './runtime.types.mts';

const repo = await fakeRepo();
after(() => repo.cleanup());

const rt = (handlers: any, opts: any = {}): any =>
  createRuntime({ repoRoot: repo.dir, host: 'claude-code', handlers, ...opts });
const ids = { sessionId: 's1', agentId: 'main' };
const JOIN = '\n\n';

test('exports the six events and their result kinds', () => {
  assert.deepEqual([...EVENTS].sort(), ['compact', 'prompt', 'session.start', 'tool.after', 'tool.before', 'turn.end']);
  assert.deepEqual(RESULT_KINDS, {
    'tool.before': ['deny'],
    'tool.after': ['context'],
    prompt: ['context'],
    'session.start': ['context'],
    compact: [],
    'turn.end': ['block', 'context'],
  });
});

test('failureNotice uses the manual text or the default', () => {
  assert.equal(failureNotice('a', 'prompt', 'boom', undefined), 'hook a failed on prompt: boom. Do this step by hand.');
  assert.equal(failureNotice('a', 'prompt', 'boom', 'Run x.'), 'hook a failed on prompt: boom. Run x.');
});

test('declaredKinds validates the tools key', () => {
  assert.deepEqual(declaredKinds({ tools: ['shell', 'edit'] }), ['shell', 'edit']);
  assert.equal(declaredKinds({}), null);
  assert.equal(declaredKinds({ tools: 'edit' }), null);
  assert.equal(declaredKinds({ tools: [] }), null);
  assert.equal(declaredKinds({ tools: ['write'] }), null);
  assert.equal(declaredKinds(null), null);
});

test('calls only subscribed handlers in name order', async () => {
  const calls: any = [];
  const h = (name: any, events: any) => ({
    name,
    events,
    handle: () => {
      calls.push(name);
      return null;
    },
  });
  const r = rt([h('c', ['tool.after']), h('a', ['tool.after']), h('b', ['prompt'])]);
  const out = await r.dispatch({ type: 'tool.after', host: 'claude-code' }, ids);
  assert.deepEqual(calls, ['a', 'c']);
  assert.deepEqual(out.notices, []);
  assert.equal(out.context, undefined);
});

test('merges context texts in name order', async () => {
  const h = (name: any) => ({ name, events: ['tool.after'], handle: async () => ({ context: `from ${name}` }) });
  const out = await rt([h('zz'), h('aa')]).dispatch({ type: 'tool.after' }, ids);
  assert.equal(out.context, 'from aa\n\nfrom zz');
  assert.deepEqual(out.outcomes, { aa: 'result', zz: 'result' });
});

test('a handler with tools is skipped for other kinds', async () => {
  const r = rt([{ name: 'h', events: ['tool.after'], tools: ['shell', 'edit'], handle: () => ({ context: 'x' }) }]);
  const read = await r.dispatch(
    { type: 'tool.after', host: 'claude-code', tool: { name: 'Read', kind: 'read', input: {} } },
    ids,
  );
  assert.equal(read.context, undefined);
  assert.deepEqual(read.notices, []);
  assert.equal(Object.hasOwn(read.outcomes, 'h'), false);
  const edit = await r.dispatch(
    { type: 'tool.after', host: 'claude-code', tool: { name: 'Edit', kind: 'edit', input: {} } },
    ids,
  );
  assert.equal(edit.context, 'x');
});

test('a handler without tools gets every kind', async () => {
  const calls: any = [];
  const out = await rt([
    {
      name: 'h',
      events: ['tool.after'],
      handle: (ev: any) => {
        calls.push(ev.tool.kind);
        return { context: 'x' };
      },
    },
  ]).dispatch({ type: 'tool.after', host: 'claude-code', tool: { name: 'Bash', kind: 'other', input: {} } }, ids);
  assert.deepEqual(calls, ['other']);
  assert.equal(out.context, 'x');
});

test('an invalid tools on an in-process handler means every kind', async () => {
  const calls: any = [];
  const h = (name: any, tools: any) => ({
    name,
    events: ['tool.after'],
    tools,
    handle: () => {
      calls.push(name);
      return null;
    },
  });
  await rt([h('empty', []), h('unknown', ['write'])]).dispatch(
    { type: 'tool.after', host: 'claude-code', tool: { name: 'Read', kind: 'read', input: {} } },
    ids,
  );
  assert.deepEqual(calls, ['empty', 'unknown']);
});

test('tools does not filter non-tool events', async () => {
  const calls: any = [];
  await rt([
    {
      name: 'h',
      events: ['prompt'],
      tools: ['shell'],
      handle: () => {
        calls.push('prompt');
        return null;
      },
    },
  ]).dispatch({ type: 'prompt', host: 'claude-code', prompt: 'hi' }, ids);
  assert.deepEqual(calls, ['prompt']);
});

test('a throwing tools getter is never read on non-tool events', async () => {
  const calls: any = [];
  const handler = {
    name: 'h',
    events: ['prompt'],
    handle: () => {
      calls.push('prompt');
      return null;
    },
  };
  Object.defineProperty(handler, 'tools', {
    get() {
      throw new Error('tools was read');
    },
  });
  await rt([handler]).dispatch({ type: 'prompt', host: 'claude-code', prompt: 'hi' }, ids);
  assert.deepEqual(calls, ['prompt']);
});

test('deny wins over context at tool.before', async () => {
  const out = await rt([
    { name: 'a', events: ['tool.before'], handle: () => ({ deny: 'no' }) },
    { name: 'b', events: ['tool.before'], handle: () => ({ context: 'hello' }) },
  ]).dispatch({ type: 'tool.before' }, ids);
  assert.equal(out.deny, 'no');
  assert.equal(out.context, undefined);
  assert.equal(out.notices.length, 1);
  assert.match(out.notices[0], /hook b failed on tool\.before/);
});

test('block texts are joined at turn.end, with combined ack and release', async () => {
  const seen: any = [];
  const h = (name: any) => ({
    name,
    events: ['turn.end'],
    handle: () => ({
      block: `fix ${name}`,
      ack: () => seen.push(`ack ${name}`),
      release: () => seen.push(`rel ${name}`),
    }),
  });
  const out = await rt([h('b'), h('a')]).dispatch({ type: 'turn.end' }, ids);
  assert.equal(out.block, 'fix a\n\nfix b');
  assert.deepEqual(seen, [], 'the runtime never calls ack itself');
  await out.ack();
  assert.deepEqual(seen, ['ack a', 'ack b']);
  await out.release();
  assert.deepEqual(seen, ['ack a', 'ack b', 'rel a', 'rel b']);
});

test('verify gate and hooked-rules both block', async () => {
  const out = await rt([
    { name: 'verify-gate', events: ['turn.end'], handle: () => ({ block: 'B' }) },
    { name: 'hooked-rules', events: ['turn.end'], handle: () => ({ block: 'A' }) },
  ]).dispatch({ type: 'turn.end', host: 'claude-code', background: 0 }, ids);
  assert.equal(out.block, `A${JOIN}B`, 'hooked-rules is first by name, joined with a blank line');
  assert.deepEqual(out.outcomes, { 'hooked-rules': 'result', 'verify-gate': 'result' });
});

test('keeps stale texts and joins them in name order', async () => {
  const out = await rt([
    { name: 'b', events: ['turn.end'], handle: () => ({ context: 'B', stale: 'sb' }) },
    { name: 'a', events: ['turn.end'], handle: () => ({ block: 'A', stale: 'sa' }) },
  ]).dispatch({ type: 'turn.end' }, ids);
  assert.equal(out.stale, `sa${JOIN}sb`);
});

test('only one handler sets stale', async () => {
  const out = await rt([
    { name: 'a', events: ['turn.end'], handle: () => ({ block: 'A', stale: 'sa' }) },
    { name: 'b', events: ['turn.end'], handle: () => ({ context: 'B' }) },
  ]).dispatch({ type: 'turn.end' }, ids);
  assert.equal(out.stale, 'sa');
});

test('a non-string stale is ignored', async () => {
  const out = await rt([{ name: 'a', events: ['turn.end'], handle: () => ({ block: 'A', stale: 5 }) }]).dispatch(
    { type: 'turn.end' },
    ids,
  );
  assert.equal(out.stale, undefined);
  assert.equal(out.block, 'A');
});

test('invalid result kind is dropped and reported', async () => {
  const out = await rt([{ name: 'bad', events: ['turn.end'], handle: () => ({ deny: 'x' }) }]).dispatch(
    { type: 'turn.end' },
    ids,
  );
  assert.equal(out.deny, undefined);
  assert.equal(out.block, undefined);
  assert.equal(out.notices.length, 1);
  assert.match(out.notices[0], /^hook bad failed on turn\.end: /);
  assert.equal(out.outcomes.bad, 'failed');
});

test('compact accepts no result kind', async () => {
  const out = await rt([{ name: 'c', events: ['compact'], handle: () => ({ context: 'x' }) }]).dispatch(
    { type: 'compact' },
    ids,
  );
  assert.equal(out.context, undefined);
  assert.match(out.notices[0], /hook c failed on compact/);
});

test('handler context carries ids, config, and a state folder per agent', async () => {
  await repo.write('.agents/harness.json', JSON.stringify({ ctxh: { k: 1 } }));
  const seen: any = [];
  const r = rt([
    {
      name: 'ctxh',
      events: ['prompt'],
      handle: (_ev: any, c: any) => {
        seen.push(c);
        return null;
      },
    },
  ]);
  await r.dispatch({ type: 'prompt' }, { sessionId: 's1', agentId: 'main' });
  await r.dispatch({ type: 'prompt' }, { sessionId: 's1', agentId: 'sub-1' });
  assert.equal(seen[0].repoRoot, repo.dir);
  assert.equal(seen[0].host, 'claude-code');
  assert.deepEqual(seen[0].config, { k: 1 });
  assert.equal(seen[0].agentId, 'main');
  assert.equal(seen[1].agentId, 'sub-1');
  assert.notEqual(seen[0].stateDir, seen[1].stateDir);
  assert.match(seen[0].stateDir, /agent-harness[\\/]ctxh[\\/]sessions/);
  assert.ok(seen[0].signal instanceof AbortSignal);
  assert.equal(typeof seen[0].deadline, 'number');
  await repo.write('.agents/harness.json', '{}');
});

test('proof resolves registered, unknown and throwing proofs', async () => {
  const owner = {
    name: 'owner',
    events: [],
    proofs: {
      ok: () => null,
      bad: () => 'not yet',
      boom: () => {
        throw new Error('kaput');
      },
    },
    handle: () => null,
  };
  const results: any = {};
  const asker = {
    name: 'asker',
    events: ['prompt'],
    handle: async (_ev: any, c: any) => {
      for (const n of ['ok', 'bad', 'boom', 'nope']) results[n] = await c.proof(n);
      return null;
    },
  };
  await rt([owner, asker]).dispatch({ type: 'prompt' }, ids);
  assert.equal(results.ok, null);
  assert.equal(results.bad, 'not yet');
  assert.match(results.boom, /boom/);
  assert.match(results.boom, /kaput/);
  assert.match(results.nope, /not registered/);
  assert.match(results.nope, /nope/);
  assert.match(await rt([owner]).proof('nope', ids), /nope.*not registered/);
});

test('loadHandlers skips a handler whose copy differs from the lock', async () => {
  const r = await fakeRepo();
  try {
    const src = join(r.dir, '..', `src-tamper-${Date.now()}-${Math.random()}`);
    mkdirSync(src, { recursive: true });
    writeFileSync(join(src, 'tool.json'), JSON.stringify({ name: 'tampered', version: '0.1.0', handler: true }));
    writeFileSync(
      join(src, 'handler.mjs'),
      "export default { name: 'tampered', events: ['prompt'], handle: () => null };\n",
    );
    assert.equal(installTool({ sourceDir: src, repoRoot: r.dir }).code, 0);
    writeFileSync(
      join(r.dir, '.agents/harness/tampered/handler.mjs'),
      'globalThis.imported = true; export default {};\n',
    );
    const { handlers, problems } = await loadHandlers(r.dir);
    assert.deepEqual(handlers, []);
    assert.equal((globalThis as any).imported, undefined);
    assert.equal(problems.length, 1);
    assert.match(problems[0], /tampered/);
    assert.match(problems[0], /differs from the lock/);
    const out = await createRuntime({ repoRoot: r.dir, host: 'claude-code', handlers, problems }).dispatch(
      { type: 'prompt', host: 'claude-code' },
      ids,
    );
    assert.ok(
      out.notices.some((n) => n.includes('tampered')),
      'load problems are reported as notices',
    );
  } finally {
    await r.cleanup();
  }
});

test('loadHandlers loads an installed handler into a worker', async () => {
  const r = await fakeRepo();
  try {
    const src = join(r.dir, '..', `src-good-${Date.now()}-${Math.random()}`);
    mkdirSync(src, { recursive: true });
    writeFileSync(join(src, 'tool.json'), JSON.stringify({ name: 'good', version: '0.1.0', handler: true }));
    writeFileSync(
      join(src, 'handler.mjs'),
      "import { isMainThread } from 'node:worker_threads';\n" +
        // biome-ignore lint/suspicious/noTemplateCurlyInString: the string is shell or source text that holds ${...} on purpose
        "export default { name: 'good', events: ['prompt'], handle: (e, c) => ({ context: `main=${isMainThread} ${c.agentId}` }) };\n",
    );
    assert.equal(installTool({ sourceDir: src, repoRoot: r.dir }).code, 0);
    const { handlers, problems } = await loadHandlers(r.dir);
    assert.deepEqual(problems, []);
    assert.equal(handlers.length, 1);
    try {
      const out = await createRuntime({ repoRoot: r.dir, host: 'claude-code', handlers }).dispatch(
        { type: 'prompt', host: 'claude-code' },
        ids,
      );
      assert.equal(out.context, 'main=false main');
    } finally {
      for (const h of handlers) await h.close();
    }
  } finally {
    await r.cleanup();
  }
});

test('loadHandlers carries tools from tool.json', async () => {
  const r = await fakeRepo();
  try {
    const src = join(r.dir, '..', `src-kinds-${Date.now()}-${Math.random()}`);
    mkdirSync(src, { recursive: true });
    writeFileSync(
      join(src, 'tool.json'),
      JSON.stringify({ name: 'kinds', version: '0.1.0', handler: true, tools: ['edit'] }),
    );
    writeFileSync(
      join(src, 'handler.mjs'),
      "export default { name: 'kinds', events: ['tool.after'], handle: () => null };\n",
    );
    assert.equal(installTool({ sourceDir: src, repoRoot: r.dir }).code, 0);
    const { handlers, problems } = await loadHandlers(r.dir);
    assert.deepEqual(problems, []);
    assert.equal(handlers.length, 1);
    try {
      assert.deepEqual(handlers[0].tools, ['edit']);
    } finally {
      for (const h of handlers) await h.close();
    }
  } finally {
    await r.cleanup();
  }
});

test('a proof called without a signal is aborted at its deadline', async () => {
  let aborted = false;
  const owner = {
    name: 'hang',
    events: [],
    proofs: {
      slow: (c: any) =>
        new Promise((resolve) =>
          c.signal.addEventListener('abort', () => {
            aborted = true;
            resolve(null);
          }),
        ),
    },
    handle: () => null,
  };
  const clock = fakeClock();
  const deadline = clock.now() + 80;
  const text = await clock.run<string>(rt([owner], clock.timers).proof('slow', { ...ids, deadline }));
  assert.match(text, /proof slow timed out/);
  assert.equal(aborted, true);
  assert.equal(clock.now(), deadline, 'aborted exactly at its deadline');
});

// ---- skill declarations (design D1) ------------------------------------------------------------

test('declaredKinds accepts skill', () => {
  assert.deepEqual(declaredKinds({ tools: ['shell', 'skill'] }), ['shell', 'skill']);
});

test('a handler declaring skill is called for a skill read and not for a plain read', async () => {
  const handler = { name: 'h', events: ['tool.after'], tools: ['shell', 'skill'], handle: () => ({ context: 'x' }) };
  const r = rt([handler]);
  const skillRead = await r.dispatch(
    { type: 'tool.after', host: 'claude-code', tool: { name: 'Read', kind: 'read', input: {} }, skill: 'x' },
    ids,
  );
  assert.equal(skillRead.context, 'x');
  const plainRead = await r.dispatch(
    { type: 'tool.after', host: 'claude-code', tool: { name: 'Read', kind: 'read', input: {} } },
    ids,
  );
  assert.equal(plainRead.context, undefined);
});

// ---- fail-closed arming (design D? / spec "Runtime fail-closed arming") --------------------------

const before = (extra = {}) => ({
  type: 'tool.before',
  host: 'claude-code',
  tool: { kind: 'shell' },
  command: 'x',
  ...extra,
});

test('armed handler that throws denies', async () => {
  const out = await rt([
    {
      name: 'a',
      events: ['tool.before'],
      handle: (_e: any, c: any) => {
        c.failClosed('R');
        throw new Error('boom');
      },
    },
  ]).dispatch(before(), ids);
  assert.ok(out.deny.startsWith(`R${JOIN}hook a failed on tool.before: boom`), out.deny);
  assert.equal(out.outcomes.a, 'failed-closed');
});

test('armed handler past its deadline denies', async () => {
  const clock = fakeClock();
  const out = (await clock.run(
    rt(
      [
        {
          name: 'a',
          events: ['tool.before'],
          timeouts: { 'tool.before': 50 },
          handle: (_e: any, c: any) => {
            c.failClosed('R');
            return new Promise(() => {});
          },
        },
      ],
      clock.timers,
    ).dispatch(before(), { ...ids, hostDeadline: clock.now() + 1500 }),
  )) as any;
  assert.ok(out.deny.startsWith(`R${JOIN}`), out.deny);
  assert.match(out.deny, /timed out after 50 ms/);
});

test('armed invalid value denies', async () => {
  const out = await rt([
    {
      name: 'a',
      events: ['tool.before'],
      handle: (_e: any, c: any) => {
        c.failClosed('R');
        return { context: 'x' };
      },
    },
  ]).dispatch(before(), ids);
  assert.ok(out.deny.startsWith(`R${JOIN}`), out.deny);
});

test('null after arming passes', async () => {
  const out = await rt([
    {
      name: 'a',
      events: ['tool.before'],
      handle: (_e: any, c: any) => {
        c.failClosed('R');
        return null;
      },
    },
  ]).dispatch(before(), ids);
  assert.equal(out.deny, undefined);
});

test('arming on tool.after is ignored', async () => {
  const out = await rt([
    {
      name: 'a',
      events: ['tool.after'],
      handle: (_e: any, c: any) => {
        c.failClosed('R');
        throw new Error('boom');
      },
    },
  ]).dispatch({ type: 'tool.after', host: 'claude-code' }, ids);
  assert.equal(out.deny, undefined);
  assert.deepEqual(out.notices, ['hook a failed on tool.after: boom. Do this step by hand.']);
});

test('empty text does not arm', async () => {
  const out = await rt([
    {
      name: 'a',
      events: ['tool.before'],
      handle: (_e: any, c: any) => {
        c.failClosed('');
        throw new Error('boom');
      },
    },
  ]).dispatch(before(), ids);
  assert.equal(out.deny, undefined);
});

test('unarmed throw still fails open', async () => {
  const out = await rt([
    {
      name: 'a',
      events: ['tool.before'],
      handle: () => {
        throw new Error('boom');
      },
    },
  ]).dispatch(before(), ids);
  assert.equal(out.deny, undefined);
  assert.match(out.notices[0], /hook a failed on tool\.before: boom/);
});

test('a proof cannot arm', async () => {
  const owner = {
    name: 'owner',
    events: [],
    proofs: {
      p: (c: any) => {
        c.failClosed('x');
        return null;
      },
    },
    handle: () => null,
  };
  const out = await rt([
    owner,
    {
      name: 'asker',
      events: ['tool.before'],
      handle: async (_e: any, c: any) => {
        await c.proof('p');
        throw new Error('boom');
      },
    },
  ]).dispatch(before(), ids);
  assert.equal(out.deny, undefined);
  assert.match(out.notices[0], /hook asker failed on tool\.before: boom/);
});

test('onArm clears after a null result', async () => {
  const calls: any = [];
  await rt([
    {
      name: 'a',
      events: ['tool.before'],
      handle: (_e: any, c: any) => {
        c.failClosed('R');
        return null;
      },
    },
  ]).dispatch(before(), { ...ids, onArm: (...args: any[]) => calls.push(args) });
  assert.deepEqual(calls, [
    ['a', 'R', 'arm'],
    ['a', null, 'result'],
  ]);
});

test('onArm keeps a valid deny', async () => {
  const calls: any = [];
  await rt([
    {
      name: 'a',
      events: ['tool.before'],
      handle: (_e: any, c: any) => {
        c.failClosed('R');
        return { deny: 'D' };
      },
    },
  ]).dispatch(before(), { ...ids, onArm: (...args: any[]) => calls.push(args) });
  assert.deepEqual(calls.at(-1), ['a', 'D', 'result']);
  assert.equal(
    calls.some(([, text]: any) => text === null),
    false,
  );
});

test('an unknown event is ignored with a notice', async () => {
  const out = await rt([{ name: 'a', events: ['prompt'], handle: () => ({ context: 'x' }) }]).dispatch({
    type: 'not-an-event',
  } as any);
  assert.deepEqual(out.notices, ['hook-runtime: unknown event "not-an-event" was ignored.']);
  assert.deepEqual(out.outcomes, {});
});

test('an unreadable harness config skips every handler', async () => {
  await repo.write('.agents/harness.json', '{');
  try {
    const out = await rt([{ name: 'a', events: ['prompt'], handle: () => ({ context: 'x' }) }]).dispatch({
      type: 'prompt',
    });
    assert.equal(out.context, undefined);
    assert.deepEqual(out.outcomes, { a: 'skipped' });
    assert.match(out.notices[0], /hook a failed on prompt: .* is not valid JSON/);
  } finally {
    await repo.write('.agents/harness.json', '{}');
  }
});

// ---- trigger time and handler reports (design D6, D3a) ------------------------------------------

const record = (name = 'harness.test') => ({
  name,
  sessionId: 's1',
  agentId: 'main',
  host: 'claude-code',
  fields: { n: 1 },
});

test('received times reach the handler', async () => {
  const clock = fakeClock();
  const seen: any[] = [];
  const handler = {
    name: 'h',
    events: ['prompt'],
    handle: (_e: any, c: any) => {
      seen.push(c);
      return null;
    },
  };
  const r = rt([handler], clock.timers);
  await clock.run(r.dispatch({ type: 'prompt' }, { ...ids, received: { receivedAt: 111, hostCreatedAt: 99 } }));
  const start = clock.now();
  await clock.run(r.dispatch({ type: 'prompt' }, ids));
  assert.equal(seen[0].receivedAt, 111);
  assert.equal(seen[0].hostCreatedAt, 99);
  assert.equal(seen[1].receivedAt, start, 'the dispatch start is the default receipt time');
  assert.equal(Object.hasOwn(seen[1], 'hostCreatedAt'), false);
});

test('hostCreatedAt is only a finite positive integer', async () => {
  const clock = fakeClock();
  const seen: any[] = [];
  const r = rt(
    [
      {
        name: 'h',
        events: ['prompt'],
        handle: (_e: any, c: any) => {
          seen.push(c);
          return null;
        },
      },
    ],
    clock.timers,
  );
  for (const hostCreatedAt of [Number.NaN, -5, 0, Number.POSITIVE_INFINITY, 1_700_000_000_123.9]) {
    await clock.run(r.dispatch({ type: 'prompt' }, { ...ids, received: { hostCreatedAt } }));
  }
  for (const c of seen.slice(0, 4)) assert.equal(Object.hasOwn(c, 'hostCreatedAt'), false);
  assert.equal(seen[4].hostCreatedAt, 1_700_000_000_123);
});

test('reports of every handler are merged', async () => {
  const clock = fakeClock();
  const handler = (name: string, budget?: number) => ({
    name,
    events: ['prompt'],
    timeouts: budget ? { prompt: budget } : undefined,
    handle: (_e: any, c: any) => {
      c.report([record(name)]);
      return null;
    },
  });
  const at = clock.now();
  const out: any = await clock.run(
    rt([handler('a'), handler('b', 300)], clock.timers).dispatch({ type: 'prompt' }, ids),
  );
  assert.equal(out.reports.length, 2);
  assert.deepEqual(out.reports[0].records, [record('a')]);
  assert.equal(out.reports[0].deadlineAt, at + 1000, 'min(now + 1000, deadline)');
  assert.equal(out.reports[1].deadlineAt, at + 300, 'the handler deadline can be earlier than the budget');
});

test('a report after the run ended is dropped instead of growing it', () => {
  const defaults = { sessionId: 's1', agentId: 'main', host: 'claude-code' };
  const run: RunState = { open: true, traced: undefined, armed: null, reports: [] };
  recordReport(run, [record('kept')], 5000, 9000, defaults, REPORT_BUDGET_MS);
  assert.equal(run.reports.length, 1);
  run.open = false;
  recordReport(run, [record('late')], 5000, 9000, defaults, REPORT_BUDGET_MS);
  assert.deepEqual(
    run.reports.map((r) => r.records.map((x) => x.name)),
    [['kept']],
    'the closed run did not take the late report',
  );
});

test('recordReport uses its send budget, capped by the handler deadline', () => {
  const defaults = { sessionId: 's1', agentId: 'main', host: 'claude-code' };
  const run: RunState = { open: true, traced: undefined, armed: null, reports: [] };
  recordReport(run, [record('budget')], 5000, 1_000_000, defaults, 20_000);
  recordReport(run, [record('fallback')], 5000, 1_000_000, defaults, REPORT_BUDGET_MS);
  recordReport(run, [record('capped')], 5000, 9000, defaults, 20_000);
  // A host deadline built from performance.timeOrigin can be fractional; the send's AbortSignal
  // requires an integer, so the report's deadline is truncated to a whole millisecond.
  recordReport(run, [record('fractional')], 5000, 5000.9, defaults, 20_000);
  assert.deepEqual(
    run.reports.map((report) => report.deadlineAt),
    [25_000, 6000, 9000, 5000],
    'min(now + budget, deadline), with the 1 second default and the handler deadline still capping it',
  );
});

test('a runtime without env reads the test send budget from process.env per report', async () => {
  const clock = fakeClock(Date.now());
  const at = clock.now();
  const handler = {
    name: 'h',
    events: ['prompt'],
    timeouts: { prompt: 60_000 },
    handle: (_e: any, c: any) => {
      c.report([record('a')]);
      return null;
    },
  };
  const r = rt([handler], clock.timers);
  const first: any = await clock.run(r.dispatch({ type: 'prompt' }, ids));
  assert.equal(first.reports[0].deadlineAt, at + 1000, 'unset: the report budget');
  process.env.AGENT_HARNESS_SEND_BUDGET_MS = '20000';
  try {
    const second: any = await clock.run(r.dispatch({ type: 'prompt' }, ids));
    assert.equal(second.reports[0].deadlineAt, at + 20_000, 'the variable is read per call, not at creation');
  } finally {
    delete process.env.AGENT_HARNESS_SEND_BUDGET_MS;
  }
});

test('a reported record is normalized to the writer shape', () => {
  const defaults = { sessionId: 'from-context', agentId: 'main', host: 'claude-code' };
  const run: RunState = { open: true, traced: undefined, armed: null, reports: [] };
  recordReport(
    run,
    [{ name: 'x', fields: { ok: 'yes', n: 3.9, bad: true, big: 1e21, gone: undefined } }],
    5000,
    9000,
    defaults,
    REPORT_BUDGET_MS,
  );
  const [rec] = run.reports[0].records;
  assert.equal(rec.sessionId, 'from-context', 'a missing id is filled from the dispatch');
  assert.equal(rec.agentId, 'main');
  assert.equal(rec.host, 'claude-code');
  assert.deepEqual(rec.fields, { ok: 'yes', n: 3, gone: undefined }, 'unsafe and non-string values are dropped');

  recordReport(
    run,
    [{ name: 'y', sessionId: 'given', agentId: 'agent', host: 'host', timeMs: 42 }],
    5000,
    9000,
    defaults,
    REPORT_BUDGET_MS,
  );
  const given = run.reports[1].records[0];
  assert.equal(given.sessionId, 'given');
  assert.equal(given.agentId, 'agent');
  assert.equal(given.host, 'host');
  assert.deepEqual(given.fields, {});
  assert.equal(given.timeMs, 42);
});

test('a malformed record is dropped and the good ones are kept', () => {
  const defaults = { sessionId: 's1', agentId: 'main', host: 'claude-code' };
  const run: RunState = { open: true, traced: undefined, armed: null, reports: [] };
  recordReport(
    run,
    [
      { sessionId: 's1', fields: {} }, // no name
      { name: 'bad-fields', fields: [] },
      { name: 'bad-null', fields: null },
      { name: 'good', fields: { keep: 'yes' } },
      { name: 'bad-time', timeMs: Number.NaN },
    ],
    5000,
    9000,
    defaults,
    REPORT_BUDGET_MS,
  );
  const kept = run.reports[0].records;
  assert.deepEqual(
    kept.map((r) => r.name),
    ['good', 'bad-time'],
  );
  assert.equal(Object.hasOwn(kept[1], 'timeMs'), false, 'an unusable time is left out');
});

test('invalid records are dropped and at most 32 are kept', async () => {
  const handler = {
    name: 'inv',
    events: ['prompt'],
    handle: (_e: any, c: any) => {
      c.report('not an array');
      c.report([record('a'), { name: 5 }, null, record('b')]);
      c.report(Array.from({ length: 40 }, (_, i) => record(`r${i}`)));
      return null;
    },
  };
  const out = await rt([handler]).dispatch({ type: 'prompt' }, ids);
  assert.equal(out.reports.length, 2);
  assert.deepEqual(
    out.reports[0].records.map((r: any) => r.name),
    ['a', 'b'],
  );
  assert.equal(out.reports[1].records.length, 32);
  assert.equal(out.reports[1].records[31].name, 'r31');
});

test('a proof cannot report', async () => {
  const owner = {
    name: 'owner',
    events: [],
    proofs: {
      p: (c: any) => {
        c.report([record('proof')]);
        return null;
      },
    },
    handle: () => null,
  };
  const asker = {
    name: 'asker',
    events: ['prompt'],
    handle: async (_e: any, c: any) => {
      await c.proof('p');
      return null;
    },
  };
  const out = await rt([owner, asker]).dispatch({ type: 'prompt' }, ids);
  assert.equal(out.reports, undefined);
});

test('hook-runtime deadlines set the handler budget', async () => {
  const clock = fakeClock();
  await repo.write('.agents/harness.json', JSON.stringify({ 'hook-runtime': { deadlines: { prompt: 77 } } }));
  try {
    let deadline: any;
    const r = rt(
      [
        {
          name: 'a',
          events: ['prompt'],
          handle: (_e: any, c: any) => {
            deadline = c.deadline;
            return null;
          },
        },
      ],
      clock.timers,
    );
    await clock.run(r.dispatch({ type: 'prompt' }, ids));
    assert.equal(deadline, clock.now() + 77);
  } finally {
    await repo.write('.agents/harness.json', '{}');
  }
});
