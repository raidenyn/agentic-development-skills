// The session side of the scenario reminder (spec "Starting point of a session", "Notice after an
// edit", "Block at a turn end"), over a temporary folder and a git that answers from a table.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import type { EventPayload } from '../../../../hook-runtime/api/lib/handler.types.mts';
import { SCENARIO_STOP, scenarioAfter, scenarioClose, scenarioStop } from './scenario-guard.mts';
import { emptyGuardState, parseGuardState } from './session.mts';
import type { GuardState } from './session.types.mts';

const roots: string[] = [];
after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

const SPEC = '#### Scenario: Cart is cleared\n- **WHEN** x\n- **THEN** y\n';
const TEST = (body: string) => `test('Cart is cleared', () => {\n  ${body}\n});\n`;
const PATH = 'a.test.js';

// A checkout whose base has SPEC and TEST('old()').
function setup({ on = true, fails = false } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'scenario-guard-'));
  roots.push(root);
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  write('openspec/specs/cart/spec.md', SPEC);
  write(PATH, TEST('old()'));
  const calls: string[] = [];
  const answer = (args: string[]): string => {
    if (args[0] === 'merge-base') return 'base\n';
    if (args[0] === 'diff') return args.includes('--diff-filter=a') ? `${PATH}\0` : '';
    if (args.includes('grep')) return `base:openspec/specs/cart/spec.md\0#### Scenario: Cart is cleared\n`;
    if (args[0] === 'show') return args[1]!.endsWith(PATH) ? TEST('old()') : SPEC;
    return '';
  };
  let state: GuardState = emptyGuardState();
  const ctx: any = {
    repoRoot: root,
    agentId: 'main',
    deadline: 10_000,
    signal: new AbortController().signal,
    clock: { now: () => 0 },
    live: () => true,
    stopListed: (name: string) => on && name === SCENARIO_STOP,
    spawn: async (argv: string[]) => {
      calls.push(argv[1]!);
      return { code: fails ? 128 : 0, stdout: answer(argv.slice(1)), truncated: false, timedOut: false };
    },
    session: {
      read: () => state,
      update: async (fn: any) => {
        const result = fn(state, true);
        if (result !== null) state = result.state;
        return result?.value ?? null;
      },
    },
  };
  const close = (type: string) => scenarioClose(ctx, { type, host: 'claude-code', background: 0 } as EventPayload);
  const edited = () =>
    scenarioAfter(ctx, {
      type: 'tool.after',
      host: 'claude-code',
      ok: true,
      tool: { name: 'Edit', kind: 'edit', input: {} },
      files: [PATH],
    });
  const stop = (seen: string[] = []) =>
    scenarioStop.peek(ctx) === null ? null : scenarioStop.next(ctx, true, state, new Set(seen));
  return { write, calls, ctx, close, edited, stop, state: () => state };
}

test('A changed test blocks once and names the scenario and the file', async () => {
  const s = setup();
  await s.close('prompt');
  s.write(PATH, TEST('changed()'));
  await s.close('turn.end');
  const block = s.stop();
  assert.match(block!.line, /`cart` "Cart is cleared", tested in a\.test\.js/);
  assert.match(block!.line, /ask the owner/);
  assert.equal(s.stop([block!.key]), null);
});

test('Resolved before the turn ends', async () => {
  const s = setup();
  await s.close('prompt');
  s.write(PATH, TEST('changed()'));
  s.write('openspec/specs/cart/spec.md', SPEC.replace('y', 'z'));
  await s.close('turn.end');
  assert.equal(s.stop(), null);
});

test('Unmatched before the session began, then changed again', async () => {
  const s = setup();
  s.write(PATH, TEST('earlier()'));
  await s.close('prompt');
  await s.close('turn.end');
  assert.equal(s.stop(), null);
  s.write(PATH, TEST('now()'));
  await s.close('turn.end');
  assert.notEqual(s.stop(), null);
});

test('An edit notice comes once per scenario and does not use up the block', async () => {
  const s = setup();
  await s.close('prompt');
  s.write(PATH, TEST('changed()'));
  assert.match((await s.edited())!.context, /Cart is cleared/);
  s.write(PATH, TEST('changed(2)'));
  assert.equal(await s.edited(), null);
  await s.close('turn.end');
  assert.notEqual(s.stop(), null);
});

test('Stop not switched on: no git call and no state', async () => {
  const s = setup({ on: false });
  await s.close('prompt');
  assert.equal(await s.edited(), null);
  await s.close('turn.end');
  assert.deepEqual(s.calls, []);
  assert.deepEqual(s.state(), emptyGuardState());
});

test('A subagent sets no starting point; git that fails says nothing', async () => {
  const sub = setup();
  sub.ctx.agentId = 'sub';
  await sub.close('prompt');
  assert.deepEqual(sub.calls, []);
  const failing = setup({ fails: true });
  await failing.close('prompt');
  await failing.close('turn.end');
  assert.equal(failing.stop(), null);
});

test('More than five scenarios: five are listed, the rest counted, and all are settled', () => {
  const s = setup();
  const pending = Array.from({ length: 7 }, (_, i) => ({
    key: `k${i}`,
    content: 'c',
    scenarios: [{ capability: 'cart', name: `Case number ${i}` }],
    paths: [PATH],
  }));
  s.ctx.session.read = () => ({ ...emptyGuardState(), scenarios: { base: [], pending, told: [] } });
  const next = (seen: string[]) => scenarioStop.next(s.ctx, true, s.ctx.session.read(), new Set(seen));
  const block = next([]);
  assert.match(block!.line, /Case number 4/);
  assert.doesNotMatch(block!.line, /Case number 5/);
  assert.match(block!.line, /and 2 more: node \.agents\/harness\/superspec-guards\/cli\.mjs scenarios/);
  assert.equal(next([block!.key]), null);
});

test('A broken part of the slot is dropped alone', () => {
  const slot = { changes: ['add-x'], applied: true };
  assert.deepEqual(parseGuardState({ ...slot, scenarios: { base: 1 } }), slot);
  const scenarios = { base: ['a:b'], pending: [], told: [] };
  assert.deepEqual(parseGuardState({ ...slot, scenarios }), { ...slot, scenarios });
});
