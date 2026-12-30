// The session side of the scenario reminder (design D5, D6): the notice after an edit, the comparison
// before a turn end is judged, and the stop. The check itself is in `scenario-check.mts`. A check that
// fails says nothing: a reminder is never worth a notice of its own.
import type { EventPayload } from '../../../../hook-runtime/api/lib/handler.types.mts';
import type { PluginContext, Stop } from '../../../../rule-engine/api/lib/plugin.types.mts';
import { unmatchedScenarios } from './scenario-check.mts';
import type { GitRun } from './scenario-check.types.mts';
import { isTestPath } from './scenario-links.mts';
import type { Unmatched } from './scenario-links.types.mts';
import type { GuardState, ScenarioState } from './session.types.mts';

type Ctx = PluginContext<GuardState>;

export const SCENARIO_STOP = 'superspec-scenario-unchanged';
export const LIST_COMMAND = 'node .agents/harness/superspec-guards/cli.mjs scenarios';

const MAX_BYTES = 8 * 1024 * 1024;
const GIT_MS = 2000;
// Kept free of the event's time for the locked write and the stops that follow.
const RESERVE_MS = 1000;
const SHOWN = 5;
export const STATE_CAP = 200;

function gitOf(ctx: Ctx): GitRun | null {
  const spawn = ctx.spawn;
  if (spawn === undefined) return null;
  return async (args) => {
    const left = ctx.deadline - RESERVE_MS - ctx.clock.now();
    if (left <= 0 || !ctx.live()) throw new Error('no time left');
    const result = await spawn(['git', ...args], {
      cwd: ctx.repoRoot,
      env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' },
      timeoutMs: Math.min(GIT_MS, left),
      signal: ctx.signal,
      maxBytes: MAX_BYTES,
    });
    return { code: result.timedOut ? null : result.code, stdout: result.stdout, truncated: result.truncated };
  };
}

// What the check finds, or null when it could not run.
async function find(ctx: Ctx): Promise<Unmatched[] | null> {
  const git = gitOf(ctx);
  if (git === null) return null;
  try {
    return await unmatchedScenarios({ root: ctx.repoRoot, git });
  } catch {
    return null;
  }
}

const mark = (item: Unmatched): string => `${item.key}:${item.content}`;
const isRoot = (ctx: Ctx): boolean => ctx.agentId === 'main';
const nameOf = (item: Unmatched): string =>
  item.scenarios.map(({ capability, name }) => `\`${capability}\` "${name}"`).join(' or ');

function listed(items: Unmatched[]): string {
  const lines = items.slice(0, SHOWN).map((item) => `- ${nameOf(item)}, tested in ${item.paths.join(', ')}`);
  if (items.length > SHOWN) lines.push(`- and ${items.length - SHOWN} more: ${LIST_COMMAND}`);
  return lines.join('\n');
}

const ASK =
  "If the behaviour changed, update the scenario in the same commit: in the open change's delta spec, else in `openspec/specs/`. If the test may be the wrong one, ask the owner which of the two holds.";

export const EDIT_NOTICE = (items: Unmatched[]): string =>
  `superspec-guards: this edit changed a test that names an OpenSpec scenario, and the scenario is as before:\n${listed(items)}\n${ASK} If the scenario still holds, go on.`;

export const SCENARIO_LINE = (items: Unmatched[]): string =>
  `Tests changed in this session, and the OpenSpec scenarios they name did not:\n${listed(items)}\n${ASK} If a scenario still holds as written, say so and why, then end your turn; the next stop is not blocked for it.`;

// One locked write of the scenario part; nothing is written when it stays the same or the lock is lost.
function save(ctx: Ctx, change: (now: ScenarioState | undefined) => ScenarioState): Promise<unknown> {
  return ctx.session.update(
    (state, owned) => {
      const scenarios = change(state.scenarios);
      if (!owned || JSON.stringify(scenarios) === JSON.stringify(state.scenarios)) return null;
      return { state: { ...state, scenarios }, value: null };
    },
    { live: () => ctx.live() },
  );
}

const fresh = (items: Unmatched[], state: ScenarioState): Unmatched[] =>
  items.filter((item) => !state.base.includes(mark(item)));

// What was already unmatched when the session began is not this session's edit.
async function begin(ctx: Ctx): Promise<void> {
  const found = await find(ctx);
  if (found === null) return;
  await save(ctx, (now) => now ?? { base: found.map(mark), pending: [], told: [] });
}

/** A session start, a prompt and a turn end of the main agent: the starting point, then what the turn left unmatched. */
export async function scenarioClose(ctx: Ctx, event: EventPayload): Promise<void> {
  if (!isRoot(ctx) || !ctx.stopListed(SCENARIO_STOP)) return;
  const state = ctx.session.read().scenarios;
  if (state === undefined) return begin(ctx);
  if (event.type !== 'turn.end' || event.background !== 0) return;
  const pending = fresh((await find(ctx)) ?? [], state).slice(0, STATE_CAP);
  await save(ctx, (now) => ({ ...(now ?? state), pending }));
}

/** After an edit of a test: the scenarios it names that did not change, each named once in a session. */
export async function scenarioAfter(ctx: Ctx, event: EventPayload): Promise<{ context: string } | null> {
  const files = (event.files ?? []).filter(isTestPath);
  if (event.tool?.kind !== 'edit' || event.ok !== true || files.length === 0) return null;
  if (!ctx.stopListed(SCENARIO_STOP)) return null;
  const state = ctx.session.read().scenarios;
  if (state === undefined) return null;
  const items = fresh((await find(ctx)) ?? [], state).filter(
    (item) => !state.told.includes(item.key) && item.paths.some((path) => files.includes(path)),
  );
  if (items.length === 0) return null;
  const told = items.map((item) => item.key);
  await save(ctx, (now = state) => ({ ...now, told: [...new Set([...now.told, ...told])].slice(-STATE_CAP) }));
  return { context: EDIT_NOTICE(items) };
}

// A stop record's key: the keys of all scenarios of the block, the counted ones too, so each blocks once.
export const scenarioStop: Stop<GuardState, true> = {
  peek: (ctx) => ((ctx.session.read().scenarios?.pending.length ?? 0) > 0 ? true : null),
  next(_ctx, _peeked, state, seen) {
    const named = new Set([...seen].flatMap((key) => key.split(' ')));
    const items = (state.scenarios?.pending ?? []).filter((item) => !named.has(item.key));
    return items.length === 0 ? null : { key: items.map((item) => item.key).join(' '), line: SCENARIO_LINE(items) };
  },
};
