import type { RestartInput, RunInput, SchemaApi } from './conductor.types.mts';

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
