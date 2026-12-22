import { RUN_KINDS } from './run-kind.mts';
import { launchKey, switchKey } from './run-key.mts';
import { SWITCH_WORKFLOW } from './server.mts';
import type { BriefBase, ItemKind, Resolved, Settings, TemplateSet, ThreadShow } from './conductor.types.mts';

export const TEMPLATE_NAMES = [
  'apply',
  'board-notice',
  'close',
  'continue',
  'keeper',
  'outline',
  'plan-check',
  'planning',
  'restart-close',
  'restart-comment',
  'restart-done',
  'restart-outline',
  'restart-planning',
  'restart-start',
  'smoke',
  'smoke-again',
  'start',
  'takeover',
] as const;

const DEFAULT_REVIEW_ROUNDS = 5;
const PLACEHOLDER = /\{\{([A-Za-z][A-Za-z0-9]*)\}\}/g;

export async function loadTemplates(readFile: (p: string) => Promise<string>, dir: string): Promise<TemplateSet> {
  const texts = await Promise.all(TEMPLATE_NAMES.map((name) => readFile(`${dir}/${name}.md`)));
  return Object.fromEntries(TEMPLATE_NAMES.map((name, i) => [name, texts[i]])) as TemplateSet;
}

export function templateNames(template: string): string[] {
  return [...new Set([...template.matchAll(PLACEHOLDER)].map((m) => m[1]!))];
}

export function render(template: string, values: Readonly<Record<string, unknown>>): string {
  const missing = templateNames(template).filter((n) => typeof values[n] !== 'string');
  if (missing.length > 0) throw new Error(`template value missing: ${missing.join(', ')}`);
  return template.replace(PLACEHOLDER, (_, name: string) => values[name] as string); // one pass; values never rescanned
}

export function reviewValues(
  cell: string | null,
  rounds: number,
): { reviewModel: string; reviewRounds: string; startReviewSentence: string; applyReviewSentence: string } {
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

const keyOf = (b: BriefBase): string => launchKey(b.repo, b.issue, b.attempt);

/** The field lines the first instructions and the apply instruction share. */
function fields(b: BriefBase, s: Settings): Record<string, string> {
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
export function switchCommand(b: BriefBase): string {
  const input = JSON.stringify({ board: b.board, repo: b.repo, issue: b.issue, attempt: b.attempt, head: '<head>' });
  return `t3 workflow start ${SWITCH_WORKFLOW} --key '${switchKey(b.repo, b.issue, b.attempt, '<head>')}' --input '${input}' --json`;
}

/** The first instruction of an attempt, by the run kind table; from attempt 2 it holds the kind's restart paragraph. */
function firstBrief(
  t: TemplateSet,
  b: BriefBase,
  plan: Resolved,
  s: Settings,
  kind: ItemKind | 'task',
  oldWorktree: string | null,
): string {
  const row = RUN_KINDS[kind];
  const values = { ...fields(b, s), c: plan.c, switchCommand: switchCommand(b), worktree: oldWorktree ?? 'none' };
  const restartParagraph = b.attempt <= 1 ? '' : render(t[row.restart], values);
  return render(t[row.template], { ...values, restartParagraph });
}

/** The start instruction of a task. */
export function startBrief(
  t: TemplateSet,
  b: BriefBase,
  plan: Resolved,
  s: Settings,
  oldWorktree: string | null = null,
): string {
  return firstBrief(t, b, plan, s, 'task', oldWorktree);
}

/** The first instruction of an item run: the planning, close or outline instruction. */
export function itemBrief(
  t: TemplateSet,
  b: BriefBase,
  plan: Resolved,
  s: Settings,
  item: ItemKind,
  oldWorktree: string | null = null,
): string {
  return firstBrief(t, b, plan, s, item, oldWorktree);
}

/** The instruction to implement the change folder at `head`. */
export function applyBrief(
  t: TemplateSet,
  b: BriefBase,
  impl: Resolved,
  s: Settings,
  target: { head: string; change: string; folder: string },
): string {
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
export function applyIn(messages: ThreadShow['messages'], key: string): boolean {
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
export function continueMessage(t: TemplateSet, key: string, look: string): string {
  return render(t.continue, { launchKey: key, look });
}

/** The message of a plan that failed the check before the switch. */
export function planCheckMessage(t: TemplateSet, b: BriefBase, head: string, reason: string): string {
  return render(t['plan-check'], { launchKey: keyOf(b), head, reason });
}
