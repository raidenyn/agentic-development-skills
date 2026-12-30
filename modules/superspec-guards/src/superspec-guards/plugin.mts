// The `superspec-guards` plug-in: the writable-child guard, the stop that holds a session with an
// applied change until it has finalized, and the reminder that a test changed without its scenario.
import { shellChildRole } from './lib/children.mts';
import { applyFinished, childAfter, childBefore, childClose, childUndo } from './lib/children-state.mts';
import { changeRoots } from '../../../rule-engine/api/lib/git-layout.mts';
import { finalizePending, STOP_LINE } from './lib/finalize.mts';
import type { RulePlugin, Stop } from '../../../rule-engine/api/lib/plugin.types.mts';
import { SCENARIO_STOP, scenarioAfter, scenarioClose, scenarioStop } from './lib/scenario-guard.mts';
import { emptyGuardState, parseGuardState, recordGuardState } from './lib/session.mts';
import type { GuardState } from './lib/session.types.mts';

const FINALIZE = 'superspec-finalize-pending';

// A stop record's key: the change name, the newest apply iteration and the verify state, NUL-separated
// so no name and number pair can spell another pair.
const finalizeStop: Stop<GuardState, true> = {
  peek: (ctx) => (ctx.session.read().applied ? true : null),
  next(ctx, _peeked, state, seen) {
    if (!state.applied) return null;
    for (const change of finalizePending(changeRoots(ctx.repoRoot), state.changes)) {
      const key = `${change.name}\0${change.iteration}\0${change.verify}`;
      if (!seen.has(key)) return { key, line: STOP_LINE(change.name) };
    }
    return null;
  },
};

export function createSuperspecGuards(): RulePlugin<GuardState> {
  return {
    session: { empty: emptyGuardState, parse: parseGuardState, record: recordGuardState },
    stops: { [FINALIZE]: finalizeStop, [SCENARIO_STOP]: scenarioStop },
    guard: {
      before: async (ctx, event) => {
        const result = await childBefore(event, ctx);
        return result !== null && 'deny' in result ? { deny: result.deny } : null;
      },
      denied: (ctx, event) => applyFinished(event, ctx),
      undo: async (ctx, event) => {
        const callId = event.tool?.callId;
        if (typeof callId === 'string' && shellChildRole(event.command ?? '') !== null) await childUndo(ctx, callId);
      },
      after: async (ctx, event) => {
        const child = await childAfter(event, ctx);
        const scenario = await scenarioAfter(ctx, event);
        const notices = [child !== null && 'context' in child ? child.context : null, scenario?.context ?? null];
        const text = notices.filter((notice) => notice !== null).join('\n\n');
        return text === '' ? null : { context: text };
      },
      close: async (ctx, event) => {
        await childClose(event, ctx);
        await scenarioClose(ctx, event);
      },
    },
  };
}

export default createSuperspecGuards();
