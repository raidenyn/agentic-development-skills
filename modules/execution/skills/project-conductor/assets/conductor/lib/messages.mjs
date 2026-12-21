// Generated from modules/execution/src/conductor/lib/messages.mts by scripts/build.mts. Do not edit.
import { RUN_KINDS } from './run-kind.mjs';
import { launchKey } from './run-key.mjs';

export const TEMPLATE_NAMES = [
  'answer',
  'answer-comment',
  'apply',
  'board-notice',
  'care',
  'close',
  'continue',
  'fresh-session',
  'keeper',
  'outline',
  'planning',
  'question',
  'refresh',
  'restart-close',
  'restart-comment',
  'restart-done',
  'restart-outline',
  'restart-planning',
  'restart-start',
  'result',
  'smoke',
  'smoke-again',
  'start',
  'switcher',
  'takeover',
];

const DEFAULT_REVIEW_ROUNDS = 5;
const PLACEHOLDER = /\{\{([A-Za-z][A-Za-z0-9]*)\}\}/g;
const GO_ON = 'Then go on with the task.';
const TAKEOVER =
  'The owner took the task over: do no further task work and return the result `stopped` with the reason `taken over`.';

export async function loadTemplates(readFile, dir) {
  const texts = await Promise.all(TEMPLATE_NAMES.map((name) => readFile(`${dir}/${name}.md`)));
  return Object.fromEntries(TEMPLATE_NAMES.map((name, i) => [name, texts[i]]));
}

export function templateNames(template) {
  return [...new Set([...template.matchAll(PLACEHOLDER)].map((m) => m[1]))];
}

export function render(template, values) {
  const missing = templateNames(template).filter((n) => typeof values[n] !== 'string');
  if (missing.length > 0) throw new Error(`template value missing: ${missing.join(', ')}`);
  return template.replace(PLACEHOLDER, (_, name) => values[name]); // one pass; values never rescanned
}

/** The board's review cell as written, or `none` when the role has none. */
export function cellOf(settings) {
  return settings.model.review ?? 'none';
}

export function reviewValues(cell, rounds) {
  const reviewRounds = String(rounds);
  if (cell === null || cell === 'none') {
    return { reviewModel: 'none', reviewRounds, startReviewSentence: '', applyReviewSentence: '' };
  }
  return {
    reviewModel: cell,
    reviewRounds,
    startReviewSentence: ` Use ${cell} for review.`,
    applyReviewSentence: `. Use ${cell} for review.`,
  };
}

function doneResult(phase) {
  const head = '"head":"<the pushed sha, 40 characters>"';
  switch (phase) {
    case 'plan':
      return `{"kind":"done","phase":"plan",${head}}`;
    case 'implement':
      return `{"kind":"done","phase":"implement",${head},"pullRequest":"<its URL>"}`;
    case 'care':
      return `{"kind":"done","phase":"care",${head}}`;
    case 'item':
      return '{"kind":"done","phase":"item"}';
  }
}

export function resultRules(t, v) {
  return render(t.result, { doneResult: doneResult(v.phase), waitChannel: v.waitChannel });
}

function common(t, b, phase) {
  return {
    repo: b.repo,
    issue: String(b.issue),
    attempt: String(b.attempt),
    branch: b.branch,
    boardUrl: b.boardUrl,
    runId: b.runId,
    launchKey: launchKey(b.repo, b.issue, b.attempt),
    resultRules: resultRules(t, { phase, waitChannel: `${b.runId}/turn-${b.turn}` }),
  };
}

function reviewOf(s) {
  return reviewValues(s.model.review, s.reviewRounds ?? DEFAULT_REVIEW_ROUNDS);
}

function restartParagraph(t, name, attempt) {
  return attempt <= 1 ? '' : render(t[name], { attempt: String(attempt) });
}

/** The first instruction of a run of `kind`, by the run kind table: its template, and from attempt 2 its restart paragraph. */
function firstBrief(t, b, plan, s, kind) {
  const row = RUN_KINDS[kind];
  return render(t[row.template], {
    ...common(t, b, row.run === 'task' ? 'plan' : 'item'),
    ...reviewOf(s),
    c: plan.c,
    restartParagraph: restartParagraph(t, row.restart, b.attempt),
  });
}

export function startBrief(t, b, plan, s) {
  return firstBrief(t, b, plan, s, 'task');
}

/** The first instruction of an item run: the planning, close or outline instruction. */
export function itemBrief(t, b, plan, s, item) {
  return firstBrief(t, b, plan, s, item);
}

export function applyBrief(t, b, impl, s, head, change, folder = `openspec/changes/${change}/`) {
  return render(t.apply, {
    ...common(t, b, 'implement'),
    ...reviewOf(s),
    c: impl.c,
    head,
    change,
    changeFolder: folder,
  });
}

export function careBrief(t, b, impl, v) {
  return render(t.care, {
    ...common(t, b, 'care'),
    c: impl.c,
    head: v.head,
    pullRequestUrl: v.pullRequest,
    reasonQuoted: v.reasons,
  });
}

export function refreshMessage(t, b, cell) {
  const { reviewModel, startReviewSentence } = reviewValues(cell, 0);
  return render(t.refresh, {
    repo: b.repo,
    issue: String(b.issue),
    attempt: String(b.attempt),
    runId: b.runId,
    reviewModel,
    startReviewSentence,
  });
}

export function answerBrief(t, b, phase, a) {
  return render(t.answer, {
    ...common(t, b, phase),
    questionQuoted: a.question,
    answerQuoted: a.answer,
    answeredBy: a.answeredBy === '' ? 'the owner' : a.answeredBy,
    answeredOnPage: a.page ? 'yes' : 'no',
    nextStep: a.takeover ? TAKEOVER : GO_ON,
  });
}

export function continueBrief(t, b, phase, waitedFor) {
  return render(t.continue, { ...common(t, b, phase), waitedForQuoted: waitedFor });
}

export function freshSessionMessage(t, b, switchId) {
  return render(t['fresh-session'], {
    repo: b.repo,
    issue: String(b.issue),
    attempt: String(b.attempt),
    runId: b.runId,
    switchId,
  });
}

export function switcherBrief(t, threadId, impl, message) {
  return render(t.switcher, {
    threadId,
    modelSelection: JSON.stringify(impl.configure),
    freshSessionMessage: message,
  });
}
