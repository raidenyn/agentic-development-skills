import assert from 'node:assert/strict';
import { test } from 'node:test';
import { boardState, fakeGitHub } from '../../../tests/support/conductor/fake-github.mts';
import { fakeCaller } from '../../../tests/support/conductor/fakes.mts';
import type { PrRef } from './conductor.types.mts';
import { findPullRequest, selectClosing } from './pr.mts';

const REPO = 'o/r';
const BRANCH = 'task/7';
const FACTS = { repo: REPO, branch: BRANCH, issue: 7 };

function raw(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    number: 3,
    url: 'https://github.com/o/r/pull/3',
    state: 'OPEN',
    isCrossRepository: false,
    headRepository: { nameWithOwner: 'o/r' },
    headRefName: BRANCH,
    closingIssuesReferences: [{ number: 7, repository: { name: 'r', owner: { login: 'o' } } }],
    mergedAt: null,
    ...over,
  };
}

const ref = (over: Partial<PrRef> = {}): PrRef => ({
  number: 3,
  url: 'https://github.com/o/r/pull/3',
  state: 'OPEN',
  headRefName: BRANCH,
  headRepository: 'o/r',
  isCrossRepository: false,
  closes: [7],
  mergedAt: null,
  ...over,
});

const gh = (list: unknown[]) => fakeCaller([[/^pr list /, { stdout: JSON.stringify(list) }]]);

test('one matching open pull request is one, and the command line is exact', async () => {
  const caller = gh([raw()]);
  assert.deepEqual(await findPullRequest(caller, FACTS), { kind: 'one', pr: ref() });
  assert.deepEqual(caller.calls, [
    'pr list --repo o/r --head task/7 --state all --json number,url,state,isCrossRepository,headRepository,headRefName,closingIssuesReferences,mergedAt',
  ]);
});

test('no pull request is none', async () => {
  assert.deepEqual(await findPullRequest(gh([]), FACTS), { kind: 'none' });
});

test('two matching pull requests are many', async () => {
  const list = [raw(), raw({ number: 4, url: 'https://github.com/o/r/pull/4' })];
  assert.deepEqual(await findPullRequest(gh(list), FACTS), { kind: 'many', count: 2 });
});

test('a merged and a closed pull request are one with their state', async () => {
  const merged = raw({ state: 'MERGED', mergedAt: '2026-12-13T01:00:00Z' });
  assert.deepEqual(await findPullRequest(gh([merged]), FACTS), {
    kind: 'one',
    pr: ref({ state: 'MERGED', mergedAt: '2026-12-13T01:00:00Z' }),
  });
  assert.deepEqual(await findPullRequest(gh([raw({ state: 'CLOSED' })]), FACTS), {
    kind: 'one',
    pr: ref({ state: 'CLOSED' }),
  });
});

test('a failing gh call throws', async () => {
  const caller = fakeCaller([[/^pr list /, { code: 1, stderr: 'boom' }]]);
  await assert.rejects(findPullRequest(caller, FACTS), /pr list: exit 1: boom/);
});

test('a list that is not an array, or an entry without a number or a known state, throws', async () => {
  const notList = fakeCaller([[/^pr list /, { stdout: '{"number":3}' }]]);
  await assert.rejects(findPullRequest(notList, FACTS), /pr list: exit 0: unexpected answer/);
  await assert.rejects(findPullRequest(gh([raw({ number: '3' })]), FACTS), /pr list: exit 0: unexpected answer/);
  await assert.rejects(findPullRequest(gh([raw({ state: 'DRAFT' })]), FACTS), /pr list: exit 0: unexpected answer/);
});

const dropped: [string, Record<string, unknown>][] = [
  ['a fork', { isCrossRepository: true, headRepository: { nameWithOwner: 'x/r' } }],
  ['a cross-repository flag with the same head repository', { isCrossRepository: true }],
  ['another head repository', { headRepository: { nameWithOwner: 'x/r' } }],
  ['a url of another repository', { url: 'https://github.com/x/r/pull/3' }],
  ['a url of a longer repository name', { url: 'https://github.com/o/r2/pull/3' }],
  ['another branch', { headRefName: 'task/8' }],
  ['one that does not close the issue', { closingIssuesReferences: [] }],
  ['an upper-case url', { url: 'https://github.com/O/R/pull/3' }],
  ['an upper-case head repository', { headRepository: { nameWithOwner: 'O/R' } }],
  [
    'a closing reference of another repository',
    {
      closingIssuesReferences: [{ number: 7, repository: { name: 'repo', owner: { login: 'other' } } }],
    },
  ],
];

for (const [name, over] of dropped) {
  test(`${name} is dropped`, async () => {
    assert.deepEqual(await findPullRequest(gh([raw(over)]), FACTS), { kind: 'none' });
  });
}

test('a matching pull request among dropped ones is the one', async () => {
  const list = [raw({ number: 5, headRefName: 'x' }), raw(), raw({ number: 6, closingIssuesReferences: [] })];
  assert.deepEqual(await findPullRequest(gh(list), FACTS), { kind: 'one', pr: ref() });
});

test('closes keeps only references of the task repository, case-insensitively', async () => {
  const closing = [
    { number: 7, repository: { name: 'R', owner: { login: 'O' } } },
    { number: 9, repository: { name: 'repo', owner: { login: 'other' } } },
  ];
  const found = await findPullRequest(gh([raw({ closingIssuesReferences: closing })]), FACTS);
  assert.deepEqual(found, { kind: 'one', pr: ref({ closes: [7] }) });
});

test('selectClosing filters a list of references', () => {
  const list = [ref(), ref({ number: 4, closes: [8] }), ref({ number: 5, headRefName: 'z' })];
  assert.deepEqual(selectClosing(list, REPO, BRANCH, 7), [ref()]);
});

test('findPullRequest decodes what the GitHub fake prints', async () => {
  const repo = 'raidenyn-shadow/conductor-workflow-scratch';
  const make = (number: number, over: object) => ({
    number,
    state: 'OPEN' as const,
    headRefName: 'feat/1-x',
    headRepository: repo,
    isCrossRepository: false,
    body: '',
    url: `https://github.com/${repo}/pull/${number}`,
    author: { login: 'agent-bot' },
    authorAssociation: 'OWNER',
    mergedAt: null,
    closes: true,
    ...over,
  });
  const prs = [make(5, {}), make(6, { closes: false }), make(7, { headRefName: 'other' })];
  const found = await findPullRequest(fakeGitHub(boardState({ prs })), { repo, branch: 'feat/1-x', issue: 1 });
  assert.deepEqual(found, {
    kind: 'one',
    pr: {
      number: 5,
      url: `https://github.com/${repo}/pull/5`,
      state: 'OPEN',
      headRefName: 'feat/1-x',
      headRepository: repo,
      isCrossRepository: false,
      closes: [1],
      mergedAt: null,
    },
  });
});
