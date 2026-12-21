import type {
  BoardPhase,
  Phase,
  RestartInput,
  RunInput,
  SchemaApi,
  StepResult,
  SwitchResult,
  Validated,
} from './conductor.types.mts';

const HEAD = /^[0-9a-f]{40}$/i;
const DETAIL_LIMIT = 500;
/** The longest question an item run may return, about what a GitHub comment holds. */
export const ITEM_QUESTION_LIMIT = 60_000;

/** The "Run phase" a phase holds: an item run has none of its own and shows `plan`. */
export function boardPhase(phase: Phase): BoardPhase {
  return phase === 'item' ? 'plan' : phase;
}

export function taskResultSchema(S: SchemaApi): unknown {
  const text = S.optional(S.String);
  return S.Struct({
    kind: S.Literals(['done', 'question', 'waiting', 'stopped']),
    phase: S.optional(S.Literals(['plan', 'implement', 'care', 'item'])),
    head: text,
    pullRequest: text,
    text,
    parked: text,
    for: text,
    reason: text,
  });
}

export function switchResultSchema(S: SchemaApi): unknown {
  return S.Struct({
    configured: S.Boolean,
    readBack: S.NullOr(S.Struct({ instanceId: S.String, model: S.String, options: S.Unknown })),
    sent: S.Boolean,
    ended: S.Boolean,
    detail: S.String,
  });
}

/** The keeper turn's answer: whether the one call succeeded, and the projects a `t3_project_list` named. */
export function keeperResultSchema(S: SchemaApi): unknown {
  const project = S.Struct({ id: S.optional(S.String), folder: S.String, repository: S.String });
  return S.Struct({
    done: S.Boolean,
    detail: S.optional(S.String),
    projects: S.optional(S.Array(project)),
  });
}

/** The smoke turn's answer: the word it was given, unchanged. */
export function smokeResultSchema(S: SchemaApi): unknown {
  return S.Struct({ word: S.String });
}

/** The run's payload: the union of the two variants, `project` in both, `admittedBy` optional in both. */
export function payloadSchema(S: SchemaApi): unknown {
  const text = S.optional(S.String);
  const base = { board: S.String, repo: S.String, issue: S.Number };
  const ordinary = S.Struct({
    ...base,
    attempt: S.Literals([1]),
    ready: S.String,
    project: S.String,
    admittedBy: text,
  });
  const restart = S.Struct({
    ...base,
    attempt: S.Number,
    project: S.String,
    resume: S.Literals(['plan', 'implement', 'care']),
    restart: S.Number,
    branch: S.String,
    worktree: text,
    takeoversSeen: S.optional(S.Array(S.Number)),
    admittedBy: text,
  });
  return S.Union([ordinary, restart]);
}

/** Whether the payload is a restart's; its `resume` field is the one the ordinary variant does not have. */
export function isRestart(input: RunInput): input is RestartInput {
  return 'resume' in input;
}

/** Agent text cut to 500 characters, as it goes into a stop reason, a question or the journal. */
export function clip(text: string): string {
  return text.length > DETAIL_LIMIT ? text.slice(0, DETAIL_LIMIT) : text;
}

function fail(reason: string): { ok: false; reason: string } {
  return { ok: false, reason };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nonEmpty(value: unknown): value is string {
  return typeof value === 'string' && value !== '';
}

function headNeeded(phase: Exclude<Phase, 'item'>): string {
  return phase === 'implement'
    ? 'an implement done needs a 40-character head'
    : `a ${phase} done needs a 40-character head`;
}

function validateDone(r: Record<string, unknown>, phase: Phase): Validated<StepResult> {
  if (r.phase !== phase) return fail(`a done names the ${phase} phase`);
  if (phase === 'item') return { ok: true, value: { kind: 'done', phase } };
  const head = typeof r.head === 'string' && HEAD.test(r.head) ? r.head.toLowerCase() : null;
  if (head === null) return fail(headNeeded(phase));
  if (phase === 'implement') {
    if (!nonEmpty(r.pullRequest)) return fail('an implement done needs the pull request');
    return { ok: true, value: { kind: 'done', phase, head, pullRequest: r.pullRequest } };
  }
  return { ok: true, value: { kind: 'done', phase, head } };
}

function validateQuestion(r: Record<string, unknown>, phase: Phase): Validated<StepResult> {
  if (!nonEmpty(r.text)) return fail('a question needs text');
  if (phase === 'item' && r.text.length > ITEM_QUESTION_LIMIT) {
    return fail(`a question of an item run is at most ${ITEM_QUESTION_LIMIT} characters`);
  }
  if (r.parked !== undefined && typeof r.parked !== 'string') return fail('parked must be a string');
  const value: StepResult = { kind: 'question', text: r.text };
  if (r.parked !== undefined) value.parked = r.parked as string;
  return { ok: true, value };
}

export function validateResult(value: unknown, phase: Phase): Validated<StepResult> {
  if (!isRecord(value)) return fail('no step result');
  switch (value.kind) {
    case 'done':
      return validateDone(value, phase);
    case 'question':
      return validateQuestion(value, phase);
    case 'waiting':
      return nonEmpty(value.for)
        ? { ok: true, value: { kind: 'waiting', for: value.for } }
        : fail('a waiting needs what it waits for');
    case 'stopped':
      return nonEmpty(value.reason)
        ? { ok: true, value: { kind: 'stopped', reason: value.reason } }
        : fail('a stopped needs a reason');
    default:
      return fail('unknown step result kind');
  }
}

function validReadBack(value: unknown): boolean {
  return value === null || (isRecord(value) && typeof value.instanceId === 'string' && typeof value.model === 'string');
}

export function validateSwitchResult(value: unknown): Validated<SwitchResult> {
  if (!isRecord(value)) return fail('no switch result');
  const { configured, readBack, sent, ended, detail } = value;
  if (typeof configured !== 'boolean' || typeof sent !== 'boolean' || typeof ended !== 'boolean') {
    return fail('a switch result needs configured, sent and ended booleans');
  }
  if (!validReadBack(readBack)) return fail('readBack must be a model selection or null');
  if (typeof detail !== 'string' || detail.length > DETAIL_LIMIT)
    return fail(`detail must be a string of at most ${DETAIL_LIMIT} characters`);
  return { ok: true, value: { configured, readBack: readBack as SwitchResult['readBack'], sent, ended, detail } };
}
