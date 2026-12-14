import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fakeCaller } from '../../../tests/support/conductor/fakes.mts';
import type { CallResult, CareCase, ChecksClass, ClaimFacts, PrView } from './conductor.types.mts';
import { careCases, decodeRequiredChecks, readRound, unacknowledged } from './pr.mts';

const fixture = (name: string): any =>
  JSON.parse(readFileSync(new URL(`../../../tests/support/fixtures/conductor/${name}`, import.meta.url), 'utf8'));

const result = (over: Partial<CallResult>): CallResult => ({
  code: 0,
  stdout: '',
  stderr: '',
  timedOut: false,
  ...over,
});
const captured = (name: string): CallResult => {
  const fx = fixture(name);
  return result({ code: fx.code, stdout: JSON.stringify(fx.stdout) });
};

// ---- the checks decoder ----

test('each captured checks output decodes to its class, the failing one with exit 0', () => {
  assert.equal(fixture('gh-pr-checks-fail.json').code, 0);
  assert.equal(decodeRequiredChecks(captured('gh-pr-checks-pass.json')), 'passed');
  assert.equal(decodeRequiredChecks(captured('gh-pr-checks-fail.json')), 'failed');
  assert.equal(decodeRequiredChecks(captured('gh-pr-checks-pending.json')), 'pending');
  assert.equal(decodeRequiredChecks(captured('gh-pr-checks-skipping.json')), 'passed');
});

test('the two captured diagnostics and an empty list are none', () => {
  const { noChecks, noRequiredChecks } = fixture('gh-pr-checks-diagnostics.json');
  assert.equal(decodeRequiredChecks(result(noChecks)), 'none');
  assert.equal(decodeRequiredChecks(result(noRequiredChecks)), 'none');
  assert.equal(decodeRequiredChecks(result({ stdout: '[]' })), 'none');
});

test('exit 1 with another stderr and a non-array stdout throw', () => {
  assert.throws(() => decodeRequiredChecks(result({ code: 1, stderr: 'HTTP 502' })), /gh pr checks: exit 1: HTTP 502/);
  assert.throws(() => decodeRequiredChecks(result({ stdout: '{"bucket":"pass"}' })), /unexpected output/);
  assert.throws(() => decodeRequiredChecks(result({ stdout: '[{"bucket":7}]' })), /unexpected output/);
});

// ---- the care cases ----

const HEAD = 'abcdef1234567890abcdef1234567890abcdef12';
const OTHER = '0123456789abcdef0123456789abcdef01234567';
const REVIEWED = `Summary\n\nHead review: Claude Opus, clean, head ${HEAD}\n`;

function view(over: Partial<PrView> = {}): PrView {
  return {
    url: 'https://github.com/o/r/pull/3',
    number: 3,
    state: 'OPEN',
    isDraft: false,
    mergeable: 'MERGEABLE',
    headRefOid: HEAD,
    headRefName: 'task/7',
    headRepository: 'o/r',
    isCrossRepository: false,
    mergedAt: null,
    closes: [7],
    autoMergeRequest: null,
    body: REVIEWED,
    ...over,
  };
}

const kinds = (cases: CareCase[]): string[] => cases.map((c) => c.kind);
const cases = (v: Partial<PrView>, checks: ChecksClass = 'passed', comments = 0, reported = HEAD): string[] =>
  kinds(careCases(view(v), checks, comments, reported));

test('a reviewed head with auto-merge off for the reported head and nothing else is no case', () => {
  assert.deepEqual(cases({}), []);
  assert.deepEqual(cases({}, 'pending'), []);
  assert.deepEqual(cases({}, 'none'), []);
});

test('each care case alone, keyed by kind and head', () => {
  assert.deepEqual(careCases(view(), 'failed', 0, HEAD), [{ kind: 'check', head: HEAD, key: `check@${HEAD}` }]);
  assert.deepEqual(cases({ mergeable: 'CONFLICTING' }), ['conflict']);
  assert.deepEqual(cases({}, 'passed', 1), ['comment']);
  assert.deepEqual(cases({ isDraft: true }), ['draft']);
  assert.deepEqual(cases({ body: 'no review line' }), ['unreviewed-head']);
  assert.deepEqual(cases({ body: 'no review line', autoMergeRequest: { enabledAt: 'x' } }), [
    'unreviewed-head',
    'auto-on-unreviewed',
  ]);
  assert.deepEqual(cases({}, 'passed', 0, OTHER), ['auto-off-reviewed']);
});

test('the reported head is unreviewed too when no line names it', () => {
  assert.deepEqual(cases({ body: `Head review: x, head ${OTHER}` }), ['unreviewed-head']);
});

test('a bulleted line with an 8-character prefix names the head; a value sharing only 7 characters does not', () => {
  assert.deepEqual(cases({ body: `- Head review: GPT, clean, head ${HEAD.slice(0, 8).toUpperCase()}` }), []);
  const near = `${HEAD.slice(0, 7)}0`;
  assert.deepEqual(cases({ body: `- Head review: GPT, clean, head ${near}` }), ['unreviewed-head']);
  assert.deepEqual(cases({ body: `Notes. Head review: GPT, head ${HEAD}` }), ['unreviewed-head']);
});

test('unacknowledged drops an acknowledged key and keeps the same kind on a new head', () => {
  const old = careCases(view({ isDraft: true }), 'passed', 0, HEAD);
  const now = careCases(
    view({ isDraft: true, headRefOid: OTHER, body: `Head review: x, head ${OTHER}` }),
    'passed',
    0,
    OTHER,
  );
  const acked = old.map((c) => c.key);
  assert.deepEqual(unacknowledged(old, acked), []);
  assert.deepEqual(unacknowledged(now, acked), now);
  assert.equal(now[0]!.key, `draft@${OTHER}`);
});

// ---- the round's reads ----

const REPO = 'raidenyn-shadow/conductor-workflow-scratch';
const URL_ = `https://github.com/${REPO}/pull/2`;
const CAPTURED_HEAD = fixture('gh-pr-view.json').headRefOid as string;
const facts = (agent = 'agent-bot'): ClaimFacts => ({ repo: REPO, agent }) as ClaimFacts;

function gh(over: { view?: object; permission?: string; checks?: string } = {}) {
  const shown = { ...fixture('gh-pr-view.json'), ...over.view };
  return fakeCaller([
    [/^pr view /, { stdout: JSON.stringify(shown) }],
    [/^pr checks /, captured(over.checks ?? 'gh-pr-checks-pass.json')],
    [/^api --paginate .*\/comments$/, { stdout: JSON.stringify(fixture('gh-pr-comments.json')) }],
    [/\/permission$/, { stdout: JSON.stringify({ permission: over.permission ?? 'admin' }) }],
  ]);
}

test('an open pull request is read with the required checks, inline comments and each new author once', async () => {
  const caller = gh();
  const round = await readRound(caller, facts(), URL_, '2026-12-13T16:00:00Z', CAPTURED_HEAD);
  assert.deepEqual(round, {
    state: 'open',
    cases: [
      { kind: 'comment', head: CAPTURED_HEAD, key: `comment@${CAPTURED_HEAD}` },
      { kind: 'unreviewed-head', head: CAPTURED_HEAD, key: `unreviewed-head@${CAPTURED_HEAD}` },
    ],
  });
  assert.deepEqual(caller.calls, [
    `pr view ${URL_} --json state,isDraft,mergeable,headRefOid,autoMergeRequest,body,comments,reviews`,
    `pr checks ${URL_} --required --json name,state,bucket`,
    `api --paginate repos/${REPO}/pulls/2/comments`,
    `api repos/${REPO}/collaborators/raidenyn-shadow/permission`,
  ]);
});

test('merged and closed are returned before the checks are read', async () => {
  for (const [state, want] of [
    ['MERGED', 'merged'],
    ['CLOSED', 'closed'],
  ] as const) {
    const caller = gh({ view: { state } });
    assert.deepEqual(await readRound(caller, facts(), URL_, '2026-12-13T16:00:00Z', CAPTURED_HEAD), { state: want });
    assert.equal(caller.calls.length, 1);
    assert.ok(!caller.calls.some((c) => c.startsWith('pr checks')));
  }
});

test('a failed required check read with exit 0 is a check case', async () => {
  const caller = gh({ checks: 'gh-pr-checks-fail.json' });
  const round = await readRound(caller, facts(), URL_, '2026-12-13T17:00:00Z', CAPTURED_HEAD);
  assert.deepEqual(round.state === 'open' && kinds(round.cases), ['check', 'unreviewed-head']);
});

test('comments by the agent, by a read account or from before the cut-off are no case', async () => {
  const byAgent = gh();
  const agent = await readRound(byAgent, facts('Raidenyn-Shadow'), URL_, '2026-12-13T16:00:00Z', CAPTURED_HEAD);
  assert.deepEqual(agent.state === 'open' && kinds(agent.cases), ['unreviewed-head']);
  assert.ok(!byAgent.calls.some((c) => c.endsWith('/permission')));

  const read = await readRound(gh({ permission: 'read' }), facts(), URL_, '2026-12-13T16:00:00Z', CAPTURED_HEAD);
  assert.deepEqual(read.state === 'open' && kinds(read.cases), ['unreviewed-head']);

  const early = gh();
  const before = await readRound(early, facts(), URL_, '2026-12-13T16:09:13Z', CAPTURED_HEAD);
  assert.deepEqual(before.state === 'open' && kinds(before.cases), ['unreviewed-head']);
  assert.ok(!early.calls.some((c) => c.endsWith('/permission')));
});

test('a cut-off that is not a time throws instead of dropping every comment', async () => {
  await assert.rejects(readRound(gh(), facts(), URL_, 'not a time', CAPTURED_HEAD), /the care cut-off is not a time/);
});

test('a new comment on the second page of the inline comments is counted', async () => {
  const page = fixture('gh-pr-comments.json') as any[];
  const old = page.map((c) => ({ ...c, created_at: '2026-12-13T15:00:00Z' }));
  const later = { ...page[0], id: 9001, created_at: '2026-12-13T17:00:00Z' };
  const merged = [...old, ...Array.from({ length: 30 }, () => old[0]), later];
  const caller = fakeCaller([
    [/^pr view /, { stdout: JSON.stringify(fixture('gh-pr-view.json')) }],
    [/^pr checks /, captured('gh-pr-checks-pass.json')],
    [/^api --paginate .*\/comments$/, { stdout: JSON.stringify(merged) }],
    [/\/permission$/, { stdout: JSON.stringify({ permission: 'write' }) }],
  ]);
  const round = await readRound(caller, facts(), URL_, '2026-12-13T16:30:00Z', CAPTURED_HEAD);
  assert.deepEqual(round.state === 'open' && kinds(round.cases), ['comment', 'unreviewed-head']);
});

test('a comment, review or inline comment whose author is null is no case', async () => {
  const shown = fixture('gh-pr-view.json');
  const ghost = { author: null, createdAt: '2026-12-13T17:00:00Z', submittedAt: '2026-12-13T17:00:00Z' };
  const inline = (fixture('gh-pr-comments.json') as any[]).map((c) => ({ ...c, user: null }));
  const caller = fakeCaller([
    [/^pr view /, { stdout: JSON.stringify({ ...shown, comments: [ghost], reviews: [ghost] }) }],
    [/^pr checks /, captured('gh-pr-checks-pass.json')],
    [/^api --paginate .*\/comments$/, { stdout: JSON.stringify(inline) }],
  ]);
  const round = await readRound(caller, facts(), URL_, '2026-12-13T16:00:00Z', CAPTURED_HEAD);
  assert.deepEqual(round.state === 'open' && kinds(round.cases), ['unreviewed-head']);
  assert.ok(!caller.calls.some((c) => c.endsWith('/permission')));
});
