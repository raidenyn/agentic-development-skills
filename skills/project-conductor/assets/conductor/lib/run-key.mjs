// Generated from src/conductor/lib/run-key.mts by scripts/build.mts. Do not edit.
const PLAN_ITEM = /^<!-- plan: [a-z0-9-]+\/[a-z0-9-]+ -->$/;
const SLUG_LENGTH = 40;

export function launchKey(repo, issue, attempt) {
  return `${repo}#${issue} attempt ${attempt}`;
}

export function runKey(i) {
  return `${launchKey(i.repo, i.issue, i.attempt)} ready ${i.ready}`;
}

export function runNaming(i) {
  return {
    title: launchKey(i.repo, i.issue, i.attempt),
    subject: `https://github.com/${i.repo}/issues/${i.issue}`,
    tags: [i.board],
  };
}

function branchType(phase, body) {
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

function slugOf(title) {
  return title
    .replace(/[A-Z]/g, (c) => c.toLowerCase())
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, SLUG_LENGTH)
    .replace(/^-+|-+$/g, '');
}

export function branchName(item) {
  const type = branchType(item.phase, item.body);
  if (type === null) return null;
  const slug = slugOf(item.title);
  return slug === '' ? `${type}/${item.number}` : `${type}/${item.number}-${slug}`;
}
