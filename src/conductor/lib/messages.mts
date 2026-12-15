import { launchKey } from './run-key.mts';
import type { BriefBase, Phase, Resolved, Settings, TemplateName, TemplateSet } from './conductor.types.mts';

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
] as const;

const DEFAULT_REVIEW_ROUNDS = 5;
const PLACEHOLDER = /\{\{([A-Za-z][A-Za-z0-9]*)\}\}/g;
const GO_ON = 'Then go on with the task.';
const TAKEOVER =
  'The owner took the task over: do no further task work and return the result `stopped` with the reason `taken over`.';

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

export function resultRules(t: TemplateSet, v: { phase: Phase; waitChannel: string }): string {
  const head = '"head":"<the pushed sha, 40 characters>"';
  const doneResult =
    v.phase === 'plan'
      ? `{"kind":"done","phase":"plan",${head}}`
      : `{"kind":"done","phase":"implement",${head},"pullRequest":"<its URL>"}`;
  return render(t.result, { doneResult, waitChannel: v.waitChannel });
}

function common(t: TemplateSet, b: BriefBase, phase: Phase): Record<string, string> {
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

function reviewOf(s: Settings): ReturnType<typeof reviewValues> {
  return reviewValues(s.model.review, s.reviewRounds ?? DEFAULT_REVIEW_ROUNDS);
}

function restartParagraph(t: TemplateSet, name: TemplateName, attempt: number): string {
  return attempt <= 1 ? '' : render(t[name], { attempt: String(attempt) });
}

export function startBrief(t: TemplateSet, b: BriefBase, plan: Resolved, s: Settings): string {
  return render(t.start, {
    ...common(t, b, 'plan'),
    ...reviewOf(s),
    c: plan.c,
    restartParagraph: restartParagraph(t, 'restart-start', b.attempt),
  });
}

export function applyBrief(
  t: TemplateSet,
  b: BriefBase,
  impl: Resolved,
  s: Settings,
  head: string,
  change: string,
  folder = `openspec/changes/${change}/`,
): string {
  return render(t.apply, {
    ...common(t, b, 'implement'),
    ...reviewOf(s),
    c: impl.c,
    head,
    change,
    changeFolder: folder,
  });
}

export function answerBrief(
  t: TemplateSet,
  b: BriefBase,
  phase: Phase,
  a: { question: string; answer: string; answeredBy: string; takeover: boolean },
): string {
  return render(t.answer, {
    ...common(t, b, phase),
    questionQuoted: a.question,
    answerQuoted: a.answer,
    answeredBy: a.answeredBy === '' ? 'the owner' : a.answeredBy,
    nextStep: a.takeover ? TAKEOVER : GO_ON,
  });
}

export function continueBrief(t: TemplateSet, b: BriefBase, phase: Phase, waitedFor: string): string {
  return render(t.continue, { ...common(t, b, phase), waitedForQuoted: waitedFor });
}

export function freshSessionMessage(
  t: TemplateSet,
  b: Pick<BriefBase, 'repo' | 'issue' | 'attempt' | 'runId'>,
  switchId: string,
): string {
  return render(t['fresh-session'], {
    repo: b.repo,
    issue: String(b.issue),
    attempt: String(b.attempt),
    runId: b.runId,
    switchId,
  });
}

export function switcherBrief(t: TemplateSet, threadId: string, impl: Resolved, message: string): string {
  return render(t.switcher, {
    threadId,
    modelSelection: JSON.stringify(impl.configure),
    freshSessionMessage: message,
  });
}
