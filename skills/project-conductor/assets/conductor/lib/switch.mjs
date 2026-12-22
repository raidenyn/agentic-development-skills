// Generated from modules/execution/src/conductor/lib/switch.mts by scripts/build.mts. Do not edit.
import { readReadmeById } from './board.mjs';
import { guarded, takenOverFor } from './claim.mjs';
import { freshSessionMessage, loadTemplates, switcherBrief } from './messages.mjs';
import { parseSettings } from './settings.mjs';
import { resolveCell } from './models.mjs';
import { sleep, step } from './ops.mjs';
import { validateSwitchResult } from './result.mjs';
import { readRecordRequired } from './run-record.mjs';
import { threadShow } from './server.mjs';

export function switchId(runId, k) {
  return `${runId} switch ${k}`;
}

/** What the run does with the switcher's outcome: a half-done, refused or failed switch is tried again. */
export function afterSwitcher(r) {
  if (r.outcome !== 'done') return 'retry';
  const valid = validateSwitchResult(r.value);
  if (!valid.ok || !valid.value.configured || !valid.value.sent) return 'retry';
  return valid.value.ended ? 'confirm' : 'idle-check';
}

export function isIdle(show) {
  return show.activeRunId === null && show.pendingBackgroundTasks === 0 && show.pendingRequestCount === 0;
}

const REFRESH_LOOKS = 30;

/**
 * `idle-0-<i>` until the record reads `sent` and the thread is idle, up to 30 looks one minute apart; the switch then
 * goes on whether or not the refresh finished.
 */
export function* refreshWait(s) {
  const threadId = s.threadId;
  for (let i = 1; i <= REFRESH_LOOKS; i++) {
    const ready = yield* step(`idle-0-${i}`, async (io) => {
      const record = await readRecordRequired(io.store, s.runId);
      return record?.refreshing === 'sent' && isIdle(await threadShow(s.deps.t3, threadId));
    });
    if (ready) return;
    yield* sleep({ name: `idle-sleep-0-${i}`, duration: '1 minute' });
  }
}

const isPair = (p) => typeof p[0] === 'string' && typeof p[1] === 'string';

/** The string options of the read-back as id and value; an option that is not a string (a boolean toggle) is left out. */
function optionPairs(options) {
  if (Array.isArray(options)) {
    return options.map((o) => (o !== null && typeof o === 'object' ? [o.id, o.value] : [null, null])).filter(isPair);
  }
  if (options !== null && typeof options === 'object') return Object.entries(options).filter(isPair);
  return null;
}

/** Whether the read-back holds the implement provider, model and every option, in array or object form. */
export function readBackMatches(readBack, impl) {
  if (readBack === null) return false;
  if (readBack.instanceId !== impl.configure.instanceId || readBack.model !== impl.configure.model) return false;
  const pairs = optionPairs(readBack.options);
  if (pairs === null) return false;
  const held = new Map(pairs);
  return Object.entries(impl.configure.options).every(([id, value]) => held.get(id) === value);
}

/** The word ready, whatever its case and the punctuation and whitespace around it. */
export function isReady(text) {
  return text.toLowerCase().replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '') === 'ready';
}

function holdsLine(text, line) {
  return text.split('\n').some((l) => l.replace(/\r$/, '') === line);
}

function threadReason(show, impl, id) {
  if (show.providerInstanceId !== impl.configure.instanceId || show.model !== impl.configure.model) {
    return `the thread runs ${show.providerInstanceId}/${show.model}, not the implement model`;
  }
  if (!isIdle(show)) return 'the thread is not idle';
  const newest = show.messages[show.messages.length - 1];
  if (newest === undefined || newest.role !== 'assistant' || !isReady(newest.text)) {
    return 'the newest message is not the reply ready';
  }
  const before = show.messages[show.messages.length - 2];
  return before !== undefined && holdsLine(before.text, `Switch: ${id}`)
    ? null
    : `the reply ready does not answer the message with Switch: ${id}`;
}

/** The confirmation before the apply instruction: the first condition that does not hold is the detail. */
export function confirmSwitch(r, idleEnded, show, impl, id) {
  if (!((r.configured && r.sent && r.ended) || idleEnded)) {
    return {
      ok: false,
      detail: 'the switcher did not report configured, sent and ended, and the thread did not go idle',
    };
  }
  if (!readBackMatches(r.readBack, impl)) return { ok: false, detail: 'the read-back is not the implement model' };
  const reason = threadReason(show, impl, id);
  return reason === null ? { ok: true } : { ok: false, detail: reason };
}

/** Instance, model and effort. */
export function sameModel(a, b) {
  return a.engine.instanceId === b.engine.instanceId && a.engine.model === b.engine.model && a.effort === b.effort;
}

/** The implement model from a fresh read of the board's settings, as an apply turn's guard resolves it. */
export async function implementModelOf(deps, facts) {
  const readme = await readReadmeById(deps.gh, facts.projectId);
  const settings = parseSettings(readme).settings;
  return resolveCell('implement', settings.model.implement, deps.readFile, deps.t3Home);
}

/** Whether a restart run's guard found the model changed since its thread was launched: it ends the run, never switches. */
export function launchModelChanged(launch, found) {
  return launch !== null && !sameModel(launch, found);
}

/** The guard of switch attempt `k`: Run phase `plan`, or `implement` after phase-implement; both models and the brief. */
export async function switchGuard(deps, facts, done, k, threadId, runId, hold, takeover) {
  if (takeover !== undefined && (await takenOverFor(deps, takeover, facts))) return { kind: 'taken-over' };
  const { outcome, read } = await guarded(deps, facts, done, null, hold);
  if (outcome.kind === 'merged') return outcome;
  if (outcome.kind === 'hold') return outcome;
  if (outcome.kind === 'taken-over') return outcome;
  if (outcome.kind === 'fail') return { kind: 'fail', reason: outcome.reason };
  const model = read.settings.settings.model;
  const impl = await resolveCell('implement', model.implement, deps.readFile, deps.t3Home);
  if (!impl.ok) return { kind: 'gap', reason: `implement model: ${impl.gap}` };
  const switcher = await resolveCell('switch', model.switch, deps.readFile, deps.t3Home);
  if (!switcher.ok) return { kind: 'gap', reason: `switch model: ${switcher.gap}` };
  const t = await loadTemplates(deps.readFile, deps.templatesDir);
  const base = { repo: facts.repo, issue: facts.issue, attempt: facts.attempt, runId };
  const message = freshSessionMessage(t, base, switchId(runId, k));
  return {
    kind: 'ready',
    impl: impl.value,
    switcher: switcher.value,
    brief: switcherBrief(t, threadId, impl.value, message),
  };
}
