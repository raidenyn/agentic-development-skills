// Generated from src/conductor/lib/result.mts by scripts/build.mts. Do not edit.
const HEAD = /^[0-9a-f]{40}$/i;
const DETAIL_LIMIT = 500;

export function taskResultSchema(S) {
  const text = S.optional(S.String);
  return S.Struct({
    kind: S.Literals(['done', 'question', 'waiting', 'stopped']),
    phase: S.optional(S.Literals(['plan', 'implement', 'item'])),
    head: text,
    pullRequest: text,
    text,
    parked: text,
    for: text,
    reason: text,
  });
}

export function switchResultSchema(S) {
  return S.Struct({
    configured: S.Boolean,
    readBack: S.NullOr(S.Struct({ instanceId: S.String, model: S.String, options: S.Unknown })),
    sent: S.Boolean,
    ended: S.Boolean,
    detail: S.String,
  });
}

/** The run's payload: the six fields of `RunInput`. */
export function payloadSchema(S) {
  return S.Struct({
    board: S.String,
    repo: S.String,
    issue: S.Number,
    attempt: S.Number,
    ready: S.String,
    project: S.String,
  });
}

/** Agent text cut to 500 characters, as it goes into a stop reason, a question or the journal. */
export function clip(text) {
  return text.length > DETAIL_LIMIT ? text.slice(0, DETAIL_LIMIT) : text;
}

function fail(reason) {
  return { ok: false, reason };
}

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nonEmpty(value) {
  return typeof value === 'string' && value !== '';
}

function validateDone(r, phase) {
  if (r.phase !== phase) return fail(`a done names the ${phase} phase`);
  const head = typeof r.head === 'string' && HEAD.test(r.head) ? r.head.toLowerCase() : null;
  if (head === null) {
    return fail(
      phase === 'plan' ? 'a plan done needs a 40-character head' : 'an implement done needs a 40-character head',
    );
  }
  if (phase === 'plan') return { ok: true, value: { kind: 'done', phase, head } };
  if (!nonEmpty(r.pullRequest)) return fail('an implement done needs the pull request');
  return { ok: true, value: { kind: 'done', phase, head, pullRequest: r.pullRequest } };
}

function validateQuestion(r) {
  if (!nonEmpty(r.text)) return fail('a question needs text');
  if (r.parked !== undefined && typeof r.parked !== 'string') return fail('parked must be a string');
  const value = { kind: 'question', text: r.text };
  if (r.parked !== undefined) value.parked = r.parked;
  return { ok: true, value };
}

export function validateResult(value, phase) {
  if (!isRecord(value)) return fail('no step result');
  switch (value.kind) {
    case 'done':
      return validateDone(value, phase);
    case 'question':
      return validateQuestion(value);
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

function validReadBack(value) {
  return value === null || (isRecord(value) && typeof value.instanceId === 'string' && typeof value.model === 'string');
}

export function validateSwitchResult(value) {
  if (!isRecord(value)) return fail('no switch result');
  const { configured, readBack, sent, ended, detail } = value;
  if (typeof configured !== 'boolean' || typeof sent !== 'boolean' || typeof ended !== 'boolean') {
    return fail('a switch result needs configured, sent and ended booleans');
  }
  if (!validReadBack(readBack)) return fail('readBack must be a model selection or null');
  if (typeof detail !== 'string' || detail.length > DETAIL_LIMIT)
    return fail(`detail must be a string of at most ${DETAIL_LIMIT} characters`);
  return { ok: true, value: { configured, readBack: readBack, sent, ended, detail } };
}
