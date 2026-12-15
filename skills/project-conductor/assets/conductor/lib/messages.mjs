// Generated from src/conductor/lib/messages.mts by scripts/build.mts. Do not edit.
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
  'planning',
  'question',
  'refresh',
  'restart-close',
  'restart-comment',
  'restart-done',
  'restart-planning',
  'restart-start',
  'result',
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

export function resultRules(t, v) {
  const head = '"head":"<the pushed sha, 40 characters>"';
  const doneResult =
    v.phase === 'plan'
      ? `{"kind":"done","phase":"plan",${head}}`
      : `{"kind":"done","phase":"implement",${head},"pullRequest":"<its URL>"}`;
  return render(t.result, { doneResult, waitChannel: v.waitChannel });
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

export function startBrief(t, b, plan, s) {
  return render(t.start, {
    ...common(t, b, 'plan'),
    ...reviewOf(s),
    c: plan.c,
    restartParagraph: restartParagraph(t, 'restart-start', b.attempt),
  });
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

export function answerBrief(t, b, phase, a) {
  return render(t.answer, {
    ...common(t, b, phase),
    questionQuoted: a.question,
    answerQuoted: a.answer,
    answeredBy: a.answeredBy === '' ? 'the owner' : a.answeredBy,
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
