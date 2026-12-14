import type { RunInput } from './conductor.types.mts';

const PLAN_ITEM = /^<!-- plan: [a-z0-9-]+\/[a-z0-9-]+ -->$/;
const SLUG_LENGTH = 40;

export function launchKey(repo: string, issue: number, attempt: number): string {
  return `${repo}#${issue} attempt ${attempt}`;
}

export function runKey(i: Pick<RunInput, 'repo' | 'issue' | 'attempt' | 'ready'>): string {
  return `${launchKey(i.repo, i.issue, i.attempt)} ready ${i.ready}`;
}

export function runNaming(i: RunInput): { title: string; subject: string; tags: string[] } {
  return {
    title: launchKey(i.repo, i.issue, i.attempt),
    subject: `https://github.com/${i.repo}/issues/${i.issue}`,
    tags: [i.board],
  };
}

function branchType(phase: string | null, body: string): string | null {
  const firstLine = (body.split('\n')[0] ?? '').replace(/\r$/, '');
  if (PLAN_ITEM.test(firstLine)) return 'chore';
  switch (phase ?? '') {
    case 'Refactor':
      return 'refactor';
    case 'Hardening':
      return 'fix';
    case 'Spike':
    case 'Planning':
      return 'chore';
    case '':
    case 'Feature':
    case 'Foundation':
    case 'Migration':
      return 'feat';
    default:
      return null;
  }
}

function slugOf(title: string): string {
  return title
    .replace(/[A-Z]/g, (c) => c.toLowerCase())
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, SLUG_LENGTH)
    .replace(/^-+|-+$/g, '');
}

export function branchName(item: { number: number; title: string; phase: string | null; body: string }): string | null {
  const type = branchType(item.phase, item.body);
  if (type === null) return null;
  const slug = slugOf(item.title);
  return slug === '' ? `${type}/${item.number}` : `${type}/${item.number}-${slug}`;
}
