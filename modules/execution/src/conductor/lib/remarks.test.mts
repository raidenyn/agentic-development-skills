import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fakeCaller } from '../../../tests/support/conductor/fakes.mts';
import { unansweredRemarks } from './remarks.mts';

const AT = (hour: number): string => `2026-12-22T${String(hour).padStart(2, '0')}:00:00Z`;
const talk = (id: number, login: string, hour: number, body = 'text') => ({
  id,
  user: { login },
  body,
  created_at: AT(hour),
  html_url: `c${id}`,
});
const review = (id: number, login: string, hour: number, body: string, state = 'COMMENTED') => ({
  id,
  user: { login },
  state,
  body,
  submitted_at: AT(hour),
  html_url: `r${id}`,
});
const inline = (databaseId: number, login: string | null, hour: number) => ({
  databaseId,
  author: login === null ? null : { login },
  createdAt: AT(hour),
  url: `i${databaseId}`,
});
const thread = (isResolved: boolean, ...nodes: object[]) => ({ isResolved, comments: { nodes } });

interface Talk {
  comments?: object[];
  reviews?: object[];
  /** The review threads, one list per page. */
  threads?: object[][];
}

function read(t: Talk, answer?: object): Promise<string[]> {
  const pages = t.threads ?? [[]];
  let page = 0;
  const gh = fakeCaller([
    [
      /graphql.*reviewThreads/s,
      () => {
        if (answer !== undefined) return answer;
        const nodes = pages[page++]!;
        const pageInfo = { hasNextPage: page < pages.length, endCursor: `p${page}` };
        const pullRequest = { reviewThreads: { pageInfo, nodes } };
        return { stdout: JSON.stringify({ data: { repository: { pullRequest } } }) };
      },
    ],
    [/collaborators\/(alice|bob)\/permission/, { stdout: '{"permission":"write"}' }],
    [/collaborators\//, { stdout: '{"permission":"read"}' }],
  ]);
  return unansweredRemarks(gh, 'o/r', 3, t.comments ?? [], t.reviews ?? [], 'Agent').then((remarks) =>
    remarks.map((remark) => remark.key),
  );
}

test('a write-access comment in an open review thread is a remark, on every page', async () => {
  const threads = [[thread(false, inline(1, 'alice', 1))], [thread(false, inline(2, 'bob', 1))]];
  assert.deepEqual(await read({ threads }), ['inline/1', 'inline/2']);
});

test('a resolved review thread holds none', async () => {
  assert.deepEqual(await read({ threads: [[thread(true, inline(1, 'alice', 1))]] }), []);
});

test('a later comment of the agent answers its own review thread and no other', async () => {
  const answered = thread(false, inline(1, 'alice', 1), inline(2, 'agent', 2));
  const open = thread(false, inline(3, 'alice', 1));
  assert.deepEqual(await read({ threads: [[answered, open]] }), ['inline/3']);
  const again = thread(false, inline(1, 'alice', 1), inline(2, 'agent', 2), inline(4, 'alice', 3));
  assert.deepEqual(await read({ threads: [[again]] }), ['inline/4']);
});

test('a comment without write access and one of a deleted account are no remarks', async () => {
  assert.deepEqual(await read({ threads: [[thread(false, inline(1, 'carol', 1), inline(2, null, 1))]] }), []);
  assert.deepEqual(await read({ comments: [talk(1, 'carol', 1)] }), []);
});

test('a pull request comment and a review text are answered by a later pull request comment of the agent', async () => {
  const comments = [talk(1, 'alice', 1), talk(2, 'agent', 3), talk(3, 'bob', 4)];
  const reviews = [review(10, 'alice', 2, 'please change'), review(11, 'bob', 5, 'and this')];
  assert.deepEqual(await read({ comments, reviews }), ['comment/3', 'review/11']);
});

test('a reply in a review thread answers no pull request comment', async () => {
  const threads = [[thread(false, inline(1, 'alice', 1), inline(2, 'agent', 9))]];
  assert.deepEqual(await read({ threads, comments: [talk(5, 'alice', 2)] }), ['comment/5']);
});

test('a review without a text counts only by its comments', async () => {
  const reviews = [review(10, 'alice', 2, '  ', 'CHANGES_REQUESTED'), review(11, 'alice', 2, '', 'APPROVED')];
  assert.deepEqual(await read({ reviews }), []);
});

test('a failed or partial read of the review threads throws', async () => {
  await assert.rejects(read({}, { code: 1, stderr: 'HTTP 502' }), /review threads\): exit 1: HTTP 502/);
  const partial = { data: { repository: { pullRequest: null } }, errors: [{ message: 'x' }] };
  await assert.rejects(read({}, { stdout: JSON.stringify(partial) }), /the answer holds errors/);
  await assert.rejects(read({}, { stdout: '{"data":{"repository":null}}' }), /unexpected answer/);
});
