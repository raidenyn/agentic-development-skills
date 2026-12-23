// Generated from modules/execution/src/conductor/lib/messages.mts by scripts/build.mts. Do not edit.
import { RUN_KINDS } from './run-kind.mjs';
import { launchKey, switchKey } from './run-key.mjs';
import { SWITCH_WORKFLOW } from './server.mjs';

export const TEMPLATE_NAMES = [
  'apply',
  'board-notice',
  'continue',
  'item',
  'keeper',
  'plan-check',
  'restart-comment',
  'restart-item',
  'restart-start',
  'smoke',
  'smoke-again',
  'start',
];

const DEFAULT_REVIEW_ROUNDS = 5;
const PLACEHOLDER = /\{\{([A-Za-z][A-Za-z0-9]*)\}\}/g;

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

const keyOf = (b) => launchKey(b.repo, b.issue, b.attempt);

/** The field lines the first instructions and the apply instruction share. */
function fields(b, s) {
  return {
    repo: b.repo,
    issue: String(b.issue),
    attempt: String(b.attempt),
    branch: b.branch,
    boardUrl: b.board,
    runId: b.runId,
    launchKey: keyOf(b),
    ...reviewValues(s.model.review, s.reviewRounds ?? DEFAULT_REVIEW_ROUNDS),
  };
}

/** The command a thread runs to ask for the switch, with the literal `<head>` where the pushed commit goes. */
export function switchCommand(b) {
  const input = JSON.stringify({ board: b.board, repo: b.repo, issue: b.issue, attempt: b.attempt, head: '<head>' });
  return `t3 workflow start ${SWITCH_WORKFLOW} --key '${switchKey(b.repo, b.issue, b.attempt, '<head>')}' --input '${input}' --json`;
}

/** The first instruction of an attempt, by the run kind table; from attempt 2 it holds the kind's restart paragraph. */
function firstBrief(t, b, plan, s, item, oldWorktree) {
  const row = RUN_KINDS[item?.kind ?? 'task'];
  const values = {
    ...fields(b, s),
    c: plan.c,
    skill: item?.skill,
    switchCommand: switchCommand(b),
    worktree: oldWorktree ?? 'none',
  };
  const restartParagraph = b.attempt <= 1 ? '' : render(t[row.restart], values);
  return render(t[row.template], { ...values, restartParagraph });
}

/** The start instruction of a task. */
export function startBrief(t, b, plan, s, oldWorktree = null) {
  return firstBrief(t, b, plan, s, null, oldWorktree);
}

/** The first instruction of an item run: it starts the skill the board's settings name for the item. */
export function itemBrief(t, b, plan, s, item, oldWorktree = null) {
  return firstBrief(t, b, plan, s, item, oldWorktree);
}

/** The instruction to implement the change folder at `head`. */
export function applyBrief(t, b, impl, s, target) {
  return render(t.apply, {
    ...fields(b, s),
    c: impl.c,
    head: target.head,
    change: target.change,
    changeFolder: target.folder,
  });
}

const APPLY_LINE = /^[/$]openspec-apply-change \S+ within [/$]task-run/;

/** Whether the messages hold an apply instruction of this launch key; one an owner quotes below their own words does not count. */
export function applyIn(messages, key) {
  return messages.some(({ role, text }) => {
    const [first = '', ...rest] = text.split('\n');
    return (
      role === 'user' &&
      APPLY_LINE.test(first) &&
      rest.includes('Phase: implement') &&
      rest.includes(`Launch key: ${key}`)
    );
  });
}

/** The message that wakes an idle or failed thread, naming what it should look at. */
export function continueMessage(t, key, look) {
  return render(t.continue, { launchKey: key, look });
}

/** The message of a plan that failed the check before the switch. */
export function planCheckMessage(t, b, head, reason) {
  return render(t['plan-check'], { launchKey: keyOf(b), head, reason });
}
