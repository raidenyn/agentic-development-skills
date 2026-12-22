import type { SchemaApi } from './conductor.types.mts';

const DETAIL_LIMIT = 500;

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

/** The start run's payload: a first attempt, with the Ready stamp it claims. */
export function payloadSchema(S: SchemaApi): unknown {
  return S.Struct({
    board: S.String,
    repo: S.String,
    issue: S.Number,
    attempt: S.Literals([1]),
    ready: S.String,
    project: S.String,
    admittedBy: S.optional(S.String),
  });
}

/** Agent text cut to 500 characters, as it goes into a stop reason, a question or the journal. */
export function clip(text: string): string {
  return text.length > DETAIL_LIMIT ? text.slice(0, DETAIL_LIMIT) : text;
}
