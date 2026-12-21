// The head-review check (design D0–D4, D11): driven through a fake runner, an ordered list of
// `[RegExp, RunResult]` matched against `argv.join(' ')`. Override entries are used once, in order;
// default entries answer every matching call; anything else exits 0 with no output.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkHeadReview, HEAD_REVIEW, parseRecord, RECOVERY, RECOVERY_NO_PR, repoSlug } from './head-review.mts';
import type { HeadReviewInput, PullRequest, RunResult, Runner } from './head-review.types.mts';
import { HANG_GUARD_MS } from '../../../../../tests/support/process.mts';

type Entry = [RegExp, Partial<RunResult>];

const MARKER = '<!-- superspec:orientation -->';
const H = `c0ffee1${'0'.repeat(33)}`;
const R = `abc1234${'0'.repeat(33)}`;
const C = `c7c7c7c${'1'.repeat(33)}`;
const P1 = `1111111${'2'.repeat(33)}`;
const P2 = `2222222${'3'.repeat(33)}`;
const P3 = `3333333${'4'.repeat(33)}`;
const TREE = `7ree000${'5'.repeat(33)}`;
const RECORD = 'Head review: 2 rounds, reviewer fable, clean, head abc1234';
const GIT =
  'git -c core.quotePath=false -c log.showSignature=false -c log.diffMerges=off -c diff.ignoreSubmodules=none';
const REF = /refs\/agent-harness\/head-review\/5-\d+-[0-9a-f]+/;
const OK: RunResult = { code: 0, stdout: '', stderr: '', timedOut: false, truncated: false };

const body = (...lines: string[]) =>
  ['Intro', MARKER, '## Orientation', ...lines, '## Decided without you', '- none', MARKER, 'Rest'].join('\n');

const pr = (fields: Partial<PullRequest> = {}): PullRequest => ({
  number: 5,
  url: 'https://github.com/a/b/pull/5',
  body: body(RECORD),
  headRefOid: H,
  baseRefName: 'main',
  isDraft: false,
  ...fields,
});

const defaults = (fields: Partial<PullRequest> = {}): Entry[] => [
  [/^gh pr view /, { stdout: JSON.stringify(pr(fields)) }],
  [/ remote get-url origin$/, { stdout: 'git@github.com:a/b.git\n' }],
  [/ rev-parse refs\/agent-harness\/head-review\/\S+\/head$/, { stdout: `${H}\n` }],
  [/ diff --name-only /, { stdout: 'openspec/changes/x/tasks.md\nsrc/a.mts\n' }],
  [/ rev-parse --verify /, { stdout: `${R}\n` }],
];

function fake(overrides: Entry[] = [], fields: Partial<PullRequest> = {}) {
  const calls: string[] = [];
  const once = [...overrides];
  const always = defaults(fields);
  const runner: Runner = async (argv) => {
    const line = argv.join(' ');
    calls.push(line);
    const i = once.findIndex(([re]) => re.test(line));
    if (i !== -1) return { ...OK, ...once.splice(i, 1)[0][1] };
    const hit = always.find(([re]) => re.test(line));
    return { ...OK, ...(hit?.[1] ?? {}) };
  };
  return { runner, calls };
}

const input = (runner: Runner, extra: Partial<HeadReviewInput> = {}): HeadReviewInput => ({
  selector: '5',
  ghRepo: null,
  runner,
  deadline: Date.now() + HANG_GUARD_MS,
  ciDraftPass: false,
  ...extra,
});

async function run(overrides: Entry[] = [], fields: Partial<PullRequest> = {}, extra: Partial<HeadReviewInput> = {}) {
  const { runner, calls } = fake(overrides, fields);
  const result = await checkHeadReview(input(runner, extra));
  return { result, calls };
}

const failed = (text: string, n: number | null = 5) => ({
  ok: false,
  text: `head-review: ${text}\n${n === null ? RECOVERY_NO_PR : RECOVERY(n)}`,
});

const logOf = (...commits: [string, string, string, ...string[]][]) =>
  commits
    .map(([sha, parents, subject, ...files]) => `\0${sha} ${parents}\t${subject}\n\n${files.join('\n')}\n`)
    .join('');

const updateRefs = (calls: string[]) => calls.filter((c) => c.includes(' update-ref -d '));

test('the exported name and recovery lines', () => {
  assert.equal(HEAD_REVIEW, 'head-review');
  assert.equal(
    RECOVERY(5),
    'Recover: run the finalize head review (step 9) on the current head (first gh pr ready 5 --undo if the PR is ready), then gh pr ready 5 and gh pr merge 5 --auto again. The owner can run the command by hand.',
  );
  assert.equal(
    RECOVERY_NO_PR,
    'Fix the problem above and run the command again. The owner can run the command by hand.',
  );
});

test('parseRecord: a valid line gives its sha', () => {
  assert.deepEqual(parseRecord(body(RECORD)), { sha: 'abc1234' });
  assert.deepEqual(parseRecord(body(`- Head review: 1 round, reviewer fable, clean, head ${R}`)), { sha: R });
});

test('parseRecord: an upper-case sha parses, lower-cased for git', () => {
  assert.deepEqual(parseRecord(body('Head review: 1 round, clean, head ABC1234')), { sha: 'abc1234' });
});

test('parseRecord: no line, several lines, no sha', () => {
  assert.deepEqual(parseRecord(body('nothing')), { error: 'no Head review line' });
  assert.deepEqual(parseRecord(body(RECORD, `- ${RECORD}`)), { error: 'several Head review lines' });
  assert.deepEqual(parseRecord(body('Head review: 2 rounds')), { error: 'the Head review line names no head sha' });
});

test('parseRecord: a stopped review alone is no line; a cleared stop next to a record is harmless', () => {
  const stopped = 'Head review stopped: 5 rounds, reviewer fable, open after check x, head abc1234';
  assert.deepEqual(parseRecord(body(stopped)), { error: 'no Head review line' });
  assert.deepEqual(parseRecord(body(stopped, RECORD)), { sha: 'abc1234' });
});

test('record below Decided without you', () => {
  const text = ['Intro', MARKER, '## Decided without you', RECORD, MARKER].join('\n');
  assert.deepEqual(parseRecord(text), { error: 'no Head review line' });
});

test('parseRecord: a CRLF body parses', () => {
  assert.deepEqual(parseRecord(body(RECORD).replaceAll('\n', '\r\n')), { sha: 'abc1234' });
});

test('parseRecord: a line outside the markers or a body with one marker is no line', () => {
  assert.deepEqual(parseRecord(`${RECORD}\n${MARKER}\nnothing\n${MARKER}\n`), { error: 'no Head review line' });
  assert.deepEqual(parseRecord(`${MARKER}\n${RECORD}\n`), { error: 'no Head review line' });
});

test('repoSlug: https, ssh and scp forms and a local path', () => {
  assert.equal(repoSlug('https://github.com/A/B/pull/5'), 'a/b');
  assert.equal(repoSlug('https://github.com/a/b.git'), 'a/b');
  assert.equal(repoSlug('git@github.com:a/b.git'), 'a/b');
  assert.equal(repoSlug('ssh://git@github.com/a/b'), 'a/b');
  assert.equal(repoSlug('/tmp/x/a/b.git'), 'a/b');
  assert.equal(repoSlug('b'), null);
});

test('ssh origin matches https PR', async () => {
  const { result } = await run();
  assert.deepEqual(result, { ok: true });
});

test('a covered head runs the exact command lines and removes its refs', async () => {
  const { result, calls } = await run([], {}, { ghRepo: 'a/b' });
  assert.deepEqual(result, { ok: true });
  const p = calls.find((c) => c.includes(' fetch '))!.match(REF)![0];
  assert.deepEqual(calls, [
    `${GIT} for-each-ref --format=%(refname) refs/agent-harness/head-review/`,
    'gh pr view 5 -R a/b --json number,url,body,headRefOid,baseRefName,isDraft',
    `${GIT} remote get-url origin`,
    `${GIT} fetch --no-tags --no-write-fetch-head --no-recurse-submodules --refmap= --quiet origin +refs/heads/main:${p}/base +refs/pull/5/head:${p}/head`,
    `${GIT} rev-parse ${p}/head`,
    `${GIT} diff --name-only ${p}/base...${p}/head`,
    `${GIT} rev-parse --verify abc1234^{commit}`,
    `${GIT} merge-base --is-ancestor ${R} ${p}/head`,
    `${GIT} log --reverse --topo-order --no-renames --name-only --format=%x00%H %P%x09%s ${p}/head ^${R} ^${p}/base`,
    `${GIT} update-ref -d ${p}/base`,
    `${GIT} update-ref -d ${p}/head`,
  ]);
});

test('no selector and no repo: gh pr view reads the current branch', async () => {
  const { calls } = await run([], {}, { selector: null });
  assert.equal(calls[1], 'gh pr view --json number,url,body,headRefOid,baseRefName,isDraft');
});

test('not a Superspec PR passes with a notice and reads no record', async () => {
  const { result, calls } = await run([[/ diff --name-only /, { stdout: 'package.json\npnpm-lock.yaml\n' }]], {
    body: 'no record',
  });
  assert.deepEqual(result, { ok: true, notice: 'not a Superspec PR' });
  assert.ok(!calls.some((c) => c.includes('rev-parse --verify') || c.includes(' log ')));
  assert.equal(updateRefs(calls).length, 2);
});

test('a draft passes with a notice only with ciDraftPass', async () => {
  const draft = await run([], { isDraft: true, body: 'no record' }, { ciDraftPass: true });
  assert.deepEqual(draft.result, { ok: true, notice: 'draft PR; checked again when marked ready' });
  const gate = await run([], { isDraft: true, body: 'no record' });
  assert.deepEqual(gate.result, failed('no Head review line'));
});

test('a PR in another repository fails', async () => {
  const { result, calls } = await run([], { number: 3, url: 'https://github.com/x/y/pull/3' });
  assert.deepEqual(result, failed("PR https://github.com/x/y/pull/3 is not in this checkout's repository", 3));
  assert.ok(!calls.some((c) => c.includes(' fetch ')));
  assert.equal(updateRefs(calls).length, 0);
});

test('the head moving twice fails after reading the PR again', async () => {
  const head = / rev-parse refs\/agent-harness\/head-review\/\S+\/head$/;
  const moved: Entry[] = [
    [head, { stdout: `${C}\n` }],
    [head, { stdout: `${P1}\n` }],
  ];
  const { result, calls } = await run(moved);
  assert.deepEqual(result, failed('the PR head moved during the check; run the command again'));
  assert.equal(calls.filter((c) => c.startsWith('gh pr view')).length, 2);
  assert.equal(calls.filter((c) => c.includes(' fetch ')).length, 2);
});

test('the head moving once is fetched again and passes', async () => {
  const head = / rev-parse refs\/agent-harness\/head-review\/\S+\/head$/;
  const { result } = await run([[head, { stdout: `${C}\n` }]]);
  assert.deepEqual(result, { ok: true });
});

test('reviewed commit ambiguous or not found', async () => {
  const ambiguous = await run([
    [/ rev-parse --verify /, { code: 128, stderr: 'error: short object ID abc1234 is ambiguous\nhint: x\n' }],
  ]);
  assert.deepEqual(ambiguous.result, failed('reviewed commit abc1234 is ambiguous; write the full sha'));
  const missing = await run([[/ rev-parse --verify /, { code: 128, stderr: 'fatal: Needed a single revision\n' }]]);
  assert.deepEqual(missing.result, failed('reviewed commit abc1234 not found'));
});

test('reviewed commit not an ancestor (exit 1) vs merge-base failure (exit 128)', async () => {
  const notOn = await run([[/ merge-base --is-ancestor /, { code: 1 }]]);
  assert.deepEqual(notOn.result, failed('reviewed commit abc1234 is not on the PR head'));
  const broken = await run([[/ merge-base --is-ancestor /, { code: 128, stderr: 'fatal: bad object\n' }]]);
  assert.deepEqual(broken.result, failed('git merge-base failed: fatal: bad object'));
});

test('one-parent commits: only openspec/changes/ paths or none are exempt', async () => {
  const ok = logOf([C, R, 'receipts', 'openspec/changes/archive/2026-12-05-x/finalize.md'], [P1, C, 'empty']);
  assert.deepEqual((await run([[/ log /, { stdout: ok }]])).result, { ok: true });
  const mixed = logOf([C, R, 'fix the handler', 'openspec/changes/x/tasks.md', 'src/hooked-rules/handler.mts']);
  assert.deepEqual(
    (await run([[/ log /, { stdout: mixed }]])).result,
    failed('commit c7c7c7c "fix the handler" after the reviewed head is not covered'),
  );
});

const merge = logOf([C, `${P1} ${P2}`, "Merge branch 'main'"]);
const mergeFails = failed('commit c7c7c7c "Merge branch \'main\'" after the reviewed head is not covered');

test('a clean merge of the base is exempt', async () => {
  const { result, calls } = await run([
    [/ log /, { stdout: merge }],
    [/ merge-tree /, { stdout: `${TREE}\n` }],
    [/ rev-parse \S+\^\{tree\}$/, { stdout: `${TREE}\n` }],
  ]);
  assert.deepEqual(result, { ok: true });
  assert.ok(calls.includes(`${GIT} merge-tree --write-tree ${P1} ${P2}`));
  assert.ok(calls.includes(`${GIT} rev-parse ${C}^{tree}`));
  assert.ok(calls.some((c) => c.startsWith(`${GIT} merge-base --is-ancestor ${P2} `) && c.endsWith('/base')));
});

test('a merge with another tree, a conflict or a second parent off the base is not exempt', async () => {
  const tree: Entry = [/ rev-parse \S+\^\{tree\}$/, { stdout: `${TREE}\n` }];
  const other = await run([[/ log /, { stdout: merge }], [/ merge-tree /, { stdout: `${P3}\n` }], tree]);
  assert.deepEqual(other.result, mergeFails);
  const conflict = await run([[/ log /, { stdout: merge }], [/ merge-tree /, { code: 1, stdout: `${TREE}\n` }], tree]);
  assert.deepEqual(conflict.result, mergeFails);
  const offBase = await run([
    [/ log /, { stdout: merge }],
    [new RegExp(`is-ancestor ${P2} `), { code: 1 }],
  ]);
  assert.deepEqual(offBase.result, mergeFails);
  const broken = await run([
    [/ log /, { stdout: merge }],
    [new RegExp(`is-ancestor ${P2} `), { code: 128 }],
  ]);
  assert.deepEqual(broken.result, failed('git merge-base failed: exit 128'));
});

test('merge-tree exit 129 needs a newer Git; another exit fails', async () => {
  const old = await run([
    [/ log /, { stdout: merge }],
    [/ merge-tree /, { code: 129, stderr: 'usage: x\n' }],
  ]);
  assert.deepEqual(old.result, failed('Git 2.38 or newer is needed (git merge-tree --write-tree)'));
  const other = await run([
    [/ log /, { stdout: merge }],
    [/ merge-tree /, { code: 128, stderr: 'fatal: boom\n' }],
  ]);
  assert.deepEqual(other.result, failed('git merge-tree failed: fatal: boom'));
});

test('three parents or none are not exempt', async () => {
  const three = logOf([C, `${P1} ${P2} ${P3}`, 'octopus']);
  assert.deepEqual(
    (await run([[/ log /, { stdout: three }]])).result,
    failed('commit c7c7c7c "octopus" after the reviewed head is not covered'),
  );
  const root = `\0${C} \troot\n\na.txt\n`;
  assert.deepEqual(
    (await run([[/ log /, { stdout: root }]])).result,
    failed('commit c7c7c7c "root" after the reviewed head is not covered'),
  );
});

test('gh or git not installed', async () => {
  const gh = await run([[/^gh /, { code: null, error: 'spawn gh ENOENT' }]]);
  assert.deepEqual(gh.result, failed('gh is not installed', null));
  const git = await run([[/ remote get-url /, { code: null, error: 'spawn git ENOENT' }]]);
  assert.deepEqual(git.result, failed('git is not installed'));
});

test('gh not authenticated, other gh failure, other spawn error', async () => {
  const auth = await run([
    [/^gh /, { code: 4, stderr: 'To get started with GitHub CLI, please run:  gh auth login\n' }],
  ]);
  assert.deepEqual(auth.result, failed('gh is not authenticated (gh auth status)', null));
  const view = await run([[/^gh /, { code: 1, stderr: 'no pull requests found for branch "x"\n' }]]);
  assert.deepEqual(view.result, failed('gh pr view failed: no pull requests found for branch "x"', null));
  assert.equal(updateRefs(view.calls).length, 0);
  const spawn = await run([[/ fetch /, { code: null, error: 'spawn git EACCES' }]]);
  assert.deepEqual(spawn.result, failed('git fetch failed: spawn git EACCES'));
});

test('a git fetch failure names its first stderr line', async () => {
  const { result } = await run([[/ fetch /, { code: 128, stderr: "\nfatal: couldn't find remote ref x\n" }]]);
  assert.deepEqual(result, failed("git fetch failed: fatal: couldn't find remote ref x"));
});

test('truncated git log output fails and judges no commit', async () => {
  const { result, calls } = await run([[/ log /, { truncated: true, stdout: logOf([C, `${P1} ${P2}`, 'm']) }]]);
  assert.deepEqual(result, failed('git log output was over 1 MiB'));
  assert.ok(!calls.some((c) => c.includes('merge-tree')));
  assert.equal(updateRefs(calls).length, 2);
});

test('refs removed after a timeout', async () => {
  const { result, calls } = await run([[/ fetch /, { code: null, timedOut: true }]]);
  assert.deepEqual(result, failed('git fetch timed out'));
  const p = calls.find((c) => c.includes(' fetch '))!.match(REF)![0];
  assert.deepEqual(calls.slice(-2), [`${GIT} update-ref -d ${p}/base`, `${GIT} update-ref -d ${p}/head`]);
});

test('a deadline already past times out without calling the runner', async () => {
  const { result, calls } = await run([], {}, { deadline: Date.now() - 1 });
  assert.deepEqual(result, failed('git for-each-ref timed out', null));
  assert.deepEqual(calls, []);
});

test('a timeout after the PR is read ends with its recovery', async () => {
  const { result } = await run([[/ remote get-url /, { code: null, timedOut: true }]]);
  assert.deepEqual(result, failed('git remote get-url timed out'));
});

test('stale refs over 10 minutes old are deleted at the start', async () => {
  const old = `refs/agent-harness/head-review/7-${Date.now() - 11 * 60000}-aa`;
  const fresh = `refs/agent-harness/head-review/8-${Date.now() - 60000}-bb`;
  const listing = `${old}/base\n${old}/head\n${fresh}/base\n`;
  const { result, calls } = await run([[/ for-each-ref /, { stdout: listing }]]);
  assert.deepEqual(result, { ok: true });
  const view = calls.findIndex((c) => c.startsWith('gh pr view'));
  assert.deepEqual(calls.slice(1, view), [`${GIT} update-ref -d ${old}/base`, `${GIT} update-ref -d ${old}/head`]);
  assert.ok(!calls.some((c) => c.includes(`update-ref -d ${fresh}`)));
});

test('a failing stale-ref sweep is ignored, but its timeout is not', async () => {
  const broken = await run([[/ for-each-ref /, { code: 128, stderr: 'fatal: x\n' }]]);
  assert.deepEqual(broken.result, { ok: true });
  const slow = await run([[/ for-each-ref /, { code: null, timedOut: true }]]);
  assert.deepEqual(slow.result, failed('git for-each-ref timed out', null));
});

test('a body with one marker line or a record outside the markers fails', async () => {
  const one = await run([], { body: `${MARKER}\n${RECORD}\n` });
  assert.deepEqual(one.result, failed('no Head review line'));
  const outside = await run([], { body: `${RECORD}\n${MARKER}\nx\n${MARKER}\n` });
  assert.deepEqual(outside.result, failed('no Head review line'));
});

test('gh pr view printing something other than a PR fails', async () => {
  const { result } = await run([[/^gh /, { stdout: 'not json' }]]);
  assert.deepEqual(result, failed('gh pr view failed: unexpected output', null));
});
