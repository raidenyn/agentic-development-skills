# Park a Device Task Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** In a conductor run, a criterion that needs a device is tried on the home devices, then parked with a marked question; the conductor lists parked tasks in every wake and tells the owner once when nothing else can run.

**Architecture:** Parking is the existing ask handshake of `task-run` with one more line in the question. The wake gets a step Parked after Start: one fence reads the parked items, one reads the set reported last from the newest wake report, and one decides whether to send. The message goes with `send_to_user`, and every wake report carries the line `Parked reported: <ids>.`.

**Tech Stack:** Markdown skills with `bash`, `jq` and `gh` fences; `node:test` integration tests in strict `.mts`.

**Spec:** `openspec/changes/park-device-tasks/design.md` and `openspec/changes/park-device-tasks/specs/`

## Global Constraints

- No new label, board field, Settings key or dependency.
- The question line is exactly `Parked: <reason>.`; the report's line is exactly `Parked reported: <ids>.`, the ids separated by single spaces, or `Parked reported: none.`.
- `wc -l skills/task-run/SKILL.md` prints at most 85. `skills/project-conductor/SKILL.md` stays under 500 lines.
- The Park row is the same in `openspec/decision-policy.md` and `skills/superspec-setup/references/decision-policy.md`; no other row changes, and there are still 17 rows.
- Simple English. Conventional Commits. Commit messages end with the attribution line of the session.
- Do not edit `skills/*/assets/` or `.agents/harness/`.

## Review Focus

Each line is pinned by a test of Task 2.

- A task that was answered and parked again: a new message, not "already reported".
- A `Parked reported:` line in a message that is not a wake report: ignored.
- A comment by another account that looks like a parked question: ignored.
- Comments with CRLF line ends: read the same.
- A comments read that fails for one item: no message with a partial list.

---

### Task 1: Park in the task thread

Covers tasks.md 1.1. Specs: `task-run-thread` › Park a criterion that needs a device or account; Parked question.

**Files:**
- Modify: `skills/task-run/references/ask-owner-github.md` (new section between `## Ask` and `## Answer`)
- Modify: `skills/task-run/SKILL.md` (section Ask the owner)
- Modify: `openspec/decision-policy.md`, `skills/superspec-setup/references/decision-policy.md` (the Park row)
- Test: `tests/integrations/superspec-setup/reminder.test.mts` (the policy phrases)

**Interfaces:**
- Produces: the anchor `ask-owner-github.md#park` and the comment line `Parked: <reason>.`, which Task 2 links to and reads.

- [ ] **Step 1: Write the failing test.** In `reminder.test.mts`, in the phrase list that holds `'parked',`, add after that entry `"ask as `task-run`'s Park says",` (a double-quoted string).
- [ ] **Step 2: Run it:** `node --test tests/integrations/superspec-setup/reminder.test.mts`. Expected: FAIL, "the policy has ask as `task-run`'s Park says".
- [ ] **Step 3: Change the Park row** in both policy files to:

```markdown
| In a conductor run: a criterion needs a real device or account | Try the home devices; if that fails, park the task: ask as `task-run`'s Park says, the question naming why it is parked |
```

- [ ] **Step 4: Run the test again.** Expected: PASS. `diff <(grep '^|' openspec/decision-policy.md) <(grep '^|' skills/superspec-setup/references/decision-policy.md)` prints what it printed before the change.
- [ ] **Step 5: Add the section to `ask-owner-github.md`,** directly before `## Answer`:

```markdown
## Park

For a criterion that needs a real device or account, in a conductor run:

1. **Try the home devices.** Where the host lists a skill named `homepc`, also behind a plugin prefix such as `homepc:homepc`, load it and try to prove the criterion on a device, or with a signed-in app, that it offers. Proved: record the evidence and go on; nothing is parked. The criterion ran and failed because of the work: fix the work; that is not a reason to park. Only a device or account that is not there or cannot be reached goes to step 2. A host without the skill goes to step 2 at once.
2. **Ask,** by the steps of [Ask](#ask), with `<question>` starting with this line, which makes it the comment's fourth, then the question:

   ```text
   Parked: <reason>.
   ```

   `<reason>` is one line with no full stop at its end: what is missing, and what was tried, such as `the T-Watch does not answer on the home PC`, or `the criterion needs an Android phone, and this host has no homepc skill`. The conductor reads this line and lists the task as parked. A pull request number that the question records comes after it.

The label, the mark, the wait and the [Answer](#answer) are those of any question. No later try of the device ends the wait: the owner's answer does.
```

- [ ] **Step 6: Add one paragraph to `skills/task-run/SKILL.md`,** at the end of the section Ask the owner:

```markdown
A criterion that needs a real device or account is tried on the owner's home devices first, then parked by [Park](references/ask-owner-github.md#park): the same ask, with the line `Parked: <reason>.` in the question.
```

- [ ] **Step 7: Check:** `wc -l skills/task-run/SKILL.md` prints at most 85, and `node scripts/skills.mts validate` reports 0 errors.
- [ ] **Step 8: Tick 1.1 in `tasks.md` and commit** the five files and `tasks.md`: `feat(task-run): park a task that needs a device or account`.

### Task 2: Parked in the wake's reference

Covers tasks.md 2.1. Specs: `conductor-wake` › Parked items; Parked message; Parked message: set reported last; Parked message: delivery; Parked fences.

**Files:**
- Create: `tests/integrations/project-conductor/parked.test.mts`
- Modify: `skills/project-conductor/references/run-github.md` (new section directly before `## Stop`)

**Interfaces:**
- Consumes: `DOC`, `fenceStartingWith`, `runFence`, `FenceRun`, `GhAnswer` of `tests/support/doc-fence.mts`; the line `Parked: <reason>.` of Task 1; `<work>/board.json` and `<work>/filter.txt` of the wake.
- Produces: the anchor `run-github.md#parked`, the files `<work>/parked.txt`, `<work>/parked-unreadable.txt`, and the decision lines `hold: <why>`, `none`, `reported` and `send <questions>`, which Task 3 names.

- [ ] **Step 1: Write the failing test** `tests/integrations/project-conductor/parked.test.mts`:

`````ts
import assert from 'node:assert/strict';
import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { DOC, type FenceRun, fenceStartingWith, type GhAnswer, runFence } from '../../support/doc-fence.mts';

const AGENT = 'agent';
const READ = ': > <work>/parked-unreadable.txt';
const LAST = "jq -rs 'add \\| map";
const DECIDE = "if \\[ '<start ran>' != yes \\]";

interface Comment {
  id: number;
  body: string;
  user: { login: string };
  html_url: string;
}

function comment(id: number, body: string, login = AGENT): Comment {
  return { id, body, user: { login }, html_url: `https://github.com/c/${id}` };
}

/** A parked question as `task-run` writes it: the marker line is empty, the reason line follows. */
function parked(id: number, reason: string): Comment {
  return comment(
    id,
    `Question from the task thread.\nResume in phase: implement.\n\nParked: ${reason}.\nWhich device?\n`,
  );
}

/** One board item in the shape of `board.json`; `labels` defaults to `blocked`. */
function item(repo: string, issue: number, over: { labels?: string[]; more?: number; phase?: string | null } = {}) {
  const labels = over.labels ?? ['Blocked'];
  const phase = over.phase === undefined ? 'implement' : over.phase;
  return {
    isArchived: false,
    runPhase: phase === null ? null : { name: phase },
    content: {
      __typename: 'Issue',
      number: issue,
      state: 'OPEN',
      repository: { nameWithOwner: repo },
      labels: { totalCount: labels.length + (over.more ?? 0), nodes: labels.map((name) => ({ name })) },
    },
  };
}

interface Wake {
  items: unknown[];
  /** The answers of `gh`: the comments of each blocked item, in board order. */
  comments: Array<Comment[] | GhAnswer>;
  filter?: string;
  startRan?: string;
  /** `parked-last.txt`: the set reported last. */
  last?: string;
}

interface WakeResult {
  list: string;
  decision: string;
  calls: string[];
}

/** Run the Read fence, then the Decide fence on what it wrote. */
async function wake(input: Wake): Promise<WakeResult> {
  const doc = await readFile(DOC, 'utf8');
  const dirs: string[] = [];
  const keep = (run: FenceRun): FenceRun => {
    dirs.push(run.dir);
    return run;
  };
  try {
    const read = keep(
      await runFence(
        fenceStartingWith(doc, READ),
        { '<agent>': AGENT },
        { 'board.json': JSON.stringify(input.items) },
        { ghAnswers: input.comments.map((c) => (Array.isArray(c) ? JSON.stringify(c) : c)) },
      ),
    );
    assert.equal(read.code, 0);
    const file = (name: string) => readFile(path.join(read.dir, name), 'utf8');
    const decide = keep(
      await runFence(
        fenceStartingWith(doc, DECIDE),
        { '<start ran>': input.startRan ?? 'yes' },
        {
          'parked.json': await file('parked.json'),
          'parked-unreadable.txt': await file('parked-unreadable.txt'),
          'parked-last.txt': `${input.last ?? 'none'}\n`,
          'filter.txt': input.filter ?? 'a/x#1 skip not-ready\nb/y#1 skip not-ready\n',
        },
      ),
    );
    assert.equal(decide.code, 0);
    return { list: read.out, decision: decide.out.trim(), calls: read.ghCalls };
  } finally {
    for (const dir of dirs) await rm(dir, { recursive: true, force: true });
  }
}

const TWO = [item('b/y', 1), item('a/x', 1, { phase: 'care' })];
const Q1 = parked(101, 'no watch is reachable');
const Q2 = parked(102, 'no homepc skill on this host');

test('two parked items and no Ready item: the decision is send, and both are listed', async () => {
  const run = await wake({ items: TWO, comments: [[Q1], [Q2]] });
  assert.equal(
    run.list,
    '- [b/y#1](https://github.com/c/101): no watch is reachable. Resumes in phase: implement.\n' +
      '- [a/x#1](https://github.com/c/102): no homepc skill on this host. Resumes in phase: care.\n',
  );
  assert.equal(run.decision, 'send 101 102');
  assert.deepEqual(run.calls, [
    'api repos/b/y/issues/1/comments --paginate',
    'api repos/a/x/issues/1/comments --paginate',
  ]);
});

const DECISIONS: Array<Wake & { name: string; decision: string }> = [
  { name: 'same set', items: TWO, comments: [[Q1], [Q2]], last: '101 102', decision: 'reported' },
  {
    name: 'a third parked item',
    items: [...TWO, item('a/x', 9)],
    comments: [[Q1], [Q2], [parked(104, 'needs a test account')]],
    last: '101 102',
    decision: 'send 101 102 104',
  },
  {
    name: 'one answered, its label gone',
    items: [TWO[0], item('a/x', 1, { labels: [] })],
    comments: [[Q1]],
    last: '101 102',
    decision: 'send 101',
  },
  {
    name: 'the same issue parked again with a new question',
    items: [TWO[0]],
    comments: [[Q1, comment(104, 'Answer from the task thread.\n> try now\n'), parked(105, 'offline')]],
    last: '101',
    decision: 'send 105',
  },
  {
    name: 'the set reported last is unreadable',
    items: TWO,
    comments: [[Q1], [Q2]],
    last: 'unknown',
    decision: 'hold: the set reported last is unreadable',
  },
  {
    name: 'the line reported last was cut and not read on',
    items: TWO,
    comments: [[Q1], [Q2]],
    last: 'cut item-2',
    decision: 'hold: the set reported last is unreadable',
  },
  {
    name: 'a Ready item without a free slot',
    items: TWO,
    comments: [[Q1], [Q2]],
    filter: 'a/x#7 start\n',
    decision: 'hold: an item is Ready',
  },
  ...['no-project:a/x', 'gap:projects:a/x', 'overflow:labels', 'taken:assignee', 'untrusted'].map((reason) => ({
    name: `a Ready item skipped as ${reason}`,
    items: TWO,
    comments: [[Q1], [Q2]],
    filter: `a/x#7 skip ${reason}\n`,
    decision: 'hold: an item is Ready',
  })),
  {
    name: 'a label list longer than its page that holds blocked',
    items: [TWO[0], item('a/x', 1, { labels: ['x'], more: 20 })],
    comments: [[Q1], { out: JSON.stringify([{ name: 'x' }, { name: 'Blocked' }]) }, [Q2]],
    decision: 'send 101 102',
  },
  {
    name: 'a label list longer than its page without blocked',
    items: [TWO[0], item('a/x', 1, { labels: ['x'], more: 20 })],
    comments: [[Q1], { out: JSON.stringify([{ name: 'x' }]) }],
    decision: 'send 101',
  },
  {
    name: 'a longer label list that shows blocked but cannot be read whole',
    items: [item('b/y', 1, { more: 20 })],
    comments: [{ code: 1, err: 'HTTP 502' }],
    decision: 'hold: an item is unreadable',
  },
  {
    name: 'a longer label list with a broken answer',
    items: [item('b/y', 1, { more: 20 })],
    comments: [{ out: '[{"name": ' }],
    decision: 'hold: an item is unreadable',
  },
  {
    name: 'a label list that cannot be read whole',
    items: [TWO[0], item('a/x', 1, { labels: ['x'], more: 20 })],
    comments: [[Q1], { code: 1, err: 'HTTP 502' }],
    decision: 'hold: an item is unreadable',
  },
  {
    name: 'Start did not run',
    items: TWO,
    comments: [[Q1], [Q2]],
    startRan: 'no',
    decision: 'hold: Start did not run',
  },
  {
    name: 'unreadable comments',
    items: TWO,
    comments: [[Q1], { code: 1, err: 'HTTP 502' }],
    decision: 'hold: an item is unreadable',
  },
  { name: 'nothing blocked', items: [item('a/x', 1, { labels: [] })], comments: [], decision: 'none' },
];

for (const { name, decision, ...input } of DECISIONS) {
  test(`parked decision: ${name}`, async () => {
    assert.equal((await wake(input)).decision, decision);
  });
}

const NOT_PARKED: Array<{ name: string; comments: Comment[] }> = [
  {
    name: 'a plain question',
    comments: [comment(1, 'Question from the task thread.\nResume in phase: plan.\n\nWhich?\n')],
  },
  {
    name: 'a plain question that quotes a Parked line',
    comments: [
      comment(1, 'Question from the task thread.\nResume in phase: plan.\n\nIs this line right?\nParked: no device.\n'),
    ],
  },
  { name: 'an answered question', comments: [Q1, comment(102, 'Answer from the task thread.\n> go\n')] },
  { name: 'a later conductor stop', comments: [Q1, comment(102, 'Run stopped by the conductor.\nStep: Repair.\n')] },
  { name: 'a later restart', comments: [Q1, comment(102, 'Run restarted by the conductor.\nAttempt: 2\n')] },
  { name: 'a question by another account', comments: [{ ...Q1, user: { login: 'someone' } }] },
  { name: 'no comment', comments: [] },
];

for (const { name, comments } of NOT_PARKED) {
  test(`not parked: ${name}`, async () => {
    const run = await wake({ items: [TWO[0]], comments: [comments] });
    assert.equal(run.list, '');
    assert.equal(run.decision, 'none');
  });
}

test('CRLF comments and an empty Run phase are read', async () => {
  const crlf = { ...Q1, body: Q1.body.replaceAll('\n', '\r\n') };
  const run = await wake({ items: [item('b/y', 1, { phase: null })], comments: [[crlf]] });
  assert.equal(run.list, '- [b/y#1](https://github.com/c/101): no watch is reachable. Resumes in phase: plan.\n');
});

test('a page that fails after the first lists no item', async () => {
  const run = await wake({ items: [TWO[0]], comments: [{ out: JSON.stringify([Q1]), code: 1 }] });
  assert.equal(run.list, '');
  assert.equal(run.decision, 'hold: an item is unreadable');
});

const BOARD = '## Wake: board https://github.com/users/o/projects/6';

async function lastReported(items: Array<{ text: string; type?: string; textTruncated?: boolean }>): Promise<string> {
  const scan = items.map((message, index) => ({
    type: 'assistant_message',
    textTruncated: false,
    itemId: `item-${index + 1}`,
    position: index + 1,
    ...message,
  }));
  const run = await runFence(
    fenceStartingWith(await readFile(DOC, 'utf8'), LAST),
    {},
    { 'parked-scan-1.json': JSON.stringify(scan.slice(1)), 'parked-scan-2.json': JSON.stringify(scan.slice(0, 1)) },
  );
  await rm(run.dir, { recursive: true, force: true });
  assert.equal(run.code, 0);
  return run.out;
}

test('the set reported last comes from the newest wake report that holds the line', async () => {
  const out = await lastReported([
    { text: `${BOARD}\nParked reported: 101.\n\nTrigger: timer` },
    { text: `${BOARD}\r\nParked reported: 101 102.\r\n\r\nTrigger: timer` },
    { text: `${BOARD}\n\nTrigger: timer` },
    { text: 'Parked reported: 7.', type: 'user_message' },
    { text: 'The line will be\nParked reported: 8.' },
  ]);
  assert.equal(out, '101 102\n');
});

test('none is a set reported last, and no line prints nothing', async () => {
  assert.equal(await lastReported([{ text: `${BOARD}\nParked reported: none.\n` }]), 'none\n');
  assert.equal(await lastReported([{ text: `${BOARD}\n\nTrigger: timer` }]), '');
});

test('a report with a sentence before its heading counts', async () => {
  const text = `All steps are complete. Here is the wake report.\n\n${BOARD}\n\nParked reported: 101.\n\nTrigger: timer`;
  assert.equal(await lastReported([{ text }]), '101\n');
});

test('a line cut off by the read is named, never skipped for an older one', async () => {
  const old = { text: `${BOARD}\n\nParked reported: 101.\n` };
  const cut = { text: `${BOARD}\n\nParked reported: 101 10`, textTruncated: true };
  assert.equal(await lastReported([old, cut]), 'cut item-2\n');
  assert.equal(await lastReported([old, { text: `${cut.text}2.\n\nTrigger: timer` }]), '101 102\n');
});

for (const [name, text] of [
  ['inside the marker', `A sentence first.\n\n${BOARD}\n\nParked rep`],
  ['right after the heading', `${BOARD}\n`],
  ['inside the heading', 'A long text first.\n\n## Wake: bo'],
  ['before the heading', 'A long text first.'],
]) {
  test(`a read cut ${name} is read on, never skipped for an older report`, async () => {
    const old = { text: `${BOARD}\n\nParked reported: 101.\n` };
    assert.equal(await lastReported([old, { text, textTruncated: true }]), 'cut item-2\n');
  });
}

test('a truncated report whose first line is another one is passed over', async () => {
  const old = { text: `${BOARD}\n\nParked reported: 101.\n` };
  const without = { text: `${BOARD}\n\nTrigger: timer\n\n### Repa`, textTruncated: true };
  assert.equal(await lastReported([old, without]), '101\n');
});
`````

- [ ] **Step 2: Run it:** `node --test tests/integrations/project-conductor/parked.test.mts`. Expected: FAIL, "block not found: : > <work>/parked-unreadable.txt".
- [ ] **Step 3: Add this section to `run-github.md`,** directly before `## Stop`. The fences were run against the test above while planning; copy them as they are:

`````markdown
## Parked

A parked task waits for the owner because a criterion needs a real device or account: its thread asked by `task-run`'s [Park](../../task-run/references/ask-owner-github.md#park). The step lists the parked items in every wake, and tells the owner once when nothing else can run. It runs after Start, or where Start would have run, and needs only the board read whole; without it the report says "not read". It writes nothing on GitHub. Anchor: `#parked`.

**Read.** An item is parked when its issue is open, not archived on the board and labelled `blocked`, and the newest protocol comment of `<agent>` on it is a question whose fourth line is `Parked: <reason>.`. A `Parked:` line further down is part of the question's text. The protocol comments that count are a question, an answer, a conductor stop and a started restart, so an answered question, or one from before a stop or a restart, no longer parks the item. The labels of an issue with more of them than the board read returned are read whole first:

```bash
: > <work>/parked-unreadable.txt
cat > <work>/parked.jq <<'EOF'
add // [] | map(select(.user.login == $agent) | {id, url: .html_url, body: ((.body // "") | gsub("\r"; ""))}) | sort_by(.id)
| (map(select(.body | test("^(Question from the task thread|Answer from the task thread|Run stopped by the conductor|Run restarted by the conductor)\\.(\n|$)"))) | last) as $q
| select($q != null and ($q.body | startswith("Question from the task thread.")))
| ($q.body | split("\n")[3] // "") as $line | select($line | test("^Parked: .+\\.$"))
| {repo: $r, issue: $i, phase: $p, question: $q.id, url: $q.url, reason: ($line | ltrimstr("Parked: ") | rtrimstr("."))}
EOF
jq -r '.[] | select(.isArchived != true and .content.__typename == "Issue" and .content.state == "OPEN")
  | (.content.labels.totalCount > (.content.labels.nodes | length)) as $more
  | select($more or any(.content.labels.nodes[]; (.name | ascii_downcase) == "blocked"))
  | "\(.content.repository.nameWithOwner) \(.content.number) \(.runPhase.name // "plan") \(if $more then "check" else "blocked" end)"' \
  <work>/board.json > <work>/blocked.txt
while read -r r i p l; do
  if [ "$l" = check ]; then
    gh api "repos/$r/issues/$i/labels" --paginate > <work>/parked-labels.json \
      && l=$(jq -rs 'add // [] | if any(.[]; (.name | ascii_downcase) == "blocked") then "blocked" else "no" end' <work>/parked-labels.json) \
      || { echo "$r#$i" >> <work>/parked-unreadable.txt; continue; }
    [ "$l" = blocked ] || continue
  fi
  gh api "repos/$r/issues/$i/comments" --paginate > <work>/parked-comments.json \
    && jq -cs --arg agent '<agent>' --arg r "$r" --argjson i "$i" --arg p "$p" -f <work>/parked.jq <work>/parked-comments.json \
    || echo "$r#$i" >> <work>/parked-unreadable.txt
done < <work>/blocked.txt | jq -s 'sort_by(.question)' > <work>/parked.json
jq -r '.[] | "- [\(.repo)#\(.issue)](\(.url)): \(.reason). Resumes in phase: \(.phase)."' <work>/parked.json > <work>/parked.txt
cat <work>/parked.txt
```

The lines of `<work>/parked.txt` are the report's Parked list. An issue in `<work>/parked-unreadable.txt` is listed as "unreadable": its labels or comments could not be read to the end.

**The set reported last.** Every wake report carries it in its line `Parked reported: <questions>.`, the ids of the question comments of the last parked message, or `none`. Read this thread's own messages, newest first: call `t3_thread_read` with `threadId` `<conductor id>`, `view` `"messages"`, `limit` 20, `runLimit` 50 and `maxCharsPerItem` 2000, write each answer's `items` to `<work>/parked-scan-<k>.json`, with `<k>` 1, 2, …, and run:

```bash
jq -rs 'add | map(select(.type == "assistant_message") | . as $m | ((.text // "") | gsub("\r"; "") | split("\n")) as $l
    | ($l | map(startswith("## Wake: board ")) | index(true)) as $head
    | (if $head == null then [] else $l[$head + 1:] end) as $body
    | ($body | map(select(test("^Parked reported: (none|[0-9]+( [0-9]+)*)\\.$"))) | first) as $line
    | if $line != null then {at: $m.position, set: ($line | ltrimstr("Parked reported: ") | rtrimstr("."))}
      elif $m.textTruncated and ($body[:-1] | all(. == "")) then {at: $m.position, set: "cut \($m.itemId)"}
      else empty end)
  | max_by(.at) | .set // empty' <work>/parked-scan-*.json > <work>/parked-last.txt
cat <work>/parked-last.txt
```

`cut <itemId>`: the text read ends before the first line under the report's heading is complete, or before any heading. Read that item on with `itemId` and `textOffset` set to its `nextTextOffset` and `maxCharsPerItem` 20000, join the text in its scan file with the `textTruncated` and `nextTextOffset` of the new answer, and run it again. No output: read the next page, with `beforePosition` set to the answer's `earlierPosition`, and run it again. When `earlierPosition` is null, or 5 pages were read, and nothing was printed, the set is `none`: `echo none > <work>/parked-last.txt`. `runLimit` does not bound the paging: `beforePosition` reaches the thread's start (checked 2026-12-07); the 5 pages are the bound. A failed read: `echo unknown > <work>/parked-last.txt`. The previous wake's report normally holds the line, so one page is enough; only the first wake with this step reads all 5.

**Decide.** `<start ran>` is `yes` when the Start step ran in this wake, also when it claimed nothing, and `no` when a gap, a failed read or the end of the board skipped it:

```bash
if [ '<start ran>' != yes ]; then echo "hold: Start did not run"
elif grep -qE ' (start$|skip (no-project:|gap:projects:|overflow:|taken:|untrusted$))' <work>/filter.txt; then echo "hold: an item is Ready"
elif [ -s <work>/parked-unreadable.txt ]; then echo "hold: an item is unreadable"
else jq -r --rawfile last <work>/parked-last.txt '(map(.question | tostring) | join(" ")) as $set | ($last | rtrimstr("\n")) as $last
  | if length == 0 then "none"
    elif ($last | test("^(none|[0-9]+( [0-9]+)*)$") | not) then "hold: the set reported last is unreadable"
    elif $set == $last then "reported"
    else "send \($set)" end' <work>/parked.json
fi
```

`hold`, `none` and `reported` send nothing. Every Ready item holds the message: a `start` line, also one that found no free slot or whose claim was skipped, and a `skip` whose reason is a repository finding or a start guard, which the [Ready filter](#ready-filter) applies only to a Ready item. The report names what keeps it from starting. An item still running in another slot does not hold the message.

**Send.** On `send <questions>`, send one message with the T3 tool `send_to_user` in this thread, after the automatic trigger check, right before the wake report:

```markdown
**Parked tasks: nothing else can run.** Each waits for your answer in its task thread.

<the lines of parked.txt>
```

When the tool is missing or refuses the message, put its first line above the list under Parked in the wake report instead; that is the message.

**The report's line.** Directly under the wake report's heading, above the Trigger line, stands `Parked reported: <questions>.`: when the decision is `send`, the new set, also when the message stands in the report; otherwise the content of `parked-last.txt`, unchanged. Write only a complete set or `none`: when `parked-last.txt` holds anything else, or the step did not run, leave the line out, so that the next wake finds the older one.

The set is the question comments, so a later wake sends nothing while the same questions wait, and one new message when a task is parked, answered, or parked again with a new question.
`````

- [ ] **Step 4: Run the test again.** Expected: 39 tests pass.
- [ ] **Step 5: Run** `pnpm run test:integration`. Expected: every test passes.
- [ ] **Step 6: Tick 2.1 and commit** the two files and `tasks.md`: `feat(project-conductor): find parked tasks and decide on the owner's message`.

### Task 3: Parked in the conductor skill

Covers tasks.md 2.2. Specs: `conductor-wake` › Wake procedure exists; Wake order; Wake report; Wake report: parked items; Parked message: set reported last; Parked message: delivery.

**Files:**
- Modify: `skills/project-conductor/SKILL.md` (sections Run one wake, a new 6. Parked, After Start, Wake report)

**Interfaces:**
- Consumes: `references/run-github.md#parked` and the decision lines of Task 2.

- [ ] **Step 1: Run one wake.** Change "One wake runs five steps once." to "One wake runs six steps once." In the order list, insert after item 5 (Advance, Stuck, Start) and renumber the items after it:

```markdown
6. [Parked](#6-parked), in every wake that read the board whole, also when Start was skipped.
```

End the item of the automatic trigger check with "only when its condition holds, then the parked message when it is due ([After Start](#after-start))."

- [ ] **Step 2: The step.** Insert directly before `### After Start`:

```markdown
### 6. Parked

Reference: [Parked](references/run-github.md#parked). Spec: Parked items; Parked message, its set reported last and its delivery.

A parked task waits for the owner because a criterion needs a real device or account. This step lists the parked items in every wake, and tells the owner once when nothing else can run.

1. **Read** the parked items: open, not archived, labelled `blocked`, the agent's newest question unanswered, with `Parked: <reason>.` as its fourth line.
2. **Decide.** A message is due only when Start ran, no item is Ready, every label and comment list was read whole, and the set of parked questions is not the one reported last. A Ready item that found no free slot, or that a start guard skipped, holds the message.

The message itself goes out in [After Start](#after-start), as the last call before the wake report. The step writes nothing on GitHub.
```

- [ ] **Step 3: The message.** In `### After Start`, add "[Parked](references/run-github.md#parked)" to its Reference line, "Parked message: delivery" to its Spec line, and this item after 2. Automatic check:

```markdown
3. **Parked message.** When [Parked](#6-parked) decided `send`: send one message that lists every parked item, in this thread with `send_to_user`, right before the wake report. The report's line `Parked reported:` then holds the new set; in every other wake it is copied from the newest report that has one.
```

- [ ] **Step 4: The report.** In the template of Wake report, insert the line `Parked reported: <questions | none>.` and an empty line between the heading's empty line and `Trigger:`. Then insert after the Report answers list and before `### Half-made claims`:

```markdown
### Parked
- [<repo>#<issue>](<question URL>): <reason>. Resumes in phase: <phase>.
- <repo>#<issue>: unreadable
- Message: <sent | in this report, send_to_user <missing | refused: <error>> | already reported | none parked | not sent, <why>>
```

and to the bullets under the template, after the one about Not started:

```markdown
- Under Parked, list every line of `<work>/parked.txt` in every wake, every issue of `<work>/parked-unreadable.txt`, and what [Parked](references/run-github.md#parked) decided about the message. When the board was not read whole, write "not read".
- The line `Parked reported:` is exactly as [Parked](references/run-github.md#parked) words it, in every wake report: the next wake reads it. Leave it out only when that section says so.
```

- [ ] **Step 5: The bullet about an empty wake.** In the last bullet of Wake report, change "no item was started and no report was answered" to "no item was started, no report was answered and no parked message was sent".
- [ ] **Step 6: Check:** `wc -l skills/project-conductor/SKILL.md` prints less than 500, `grep -n 'five steps' skills/project-conductor/SKILL.md` prints nothing, and `node scripts/skills.mts validate` reports 0 errors.
- [ ] **Step 7: Tick 2.2 and commit** the file and `tasks.md`: `feat(project-conductor): report parked tasks once when nothing else can run`.

### Task 4: README and the standard checks

Covers tasks.md 3.1 and 3.2.

**Files:**
- Modify: `README.md` (the rows `project-conductor` and `task-run` of the Skills table)

- [ ] **Step 1: The rows.** In the `project-conductor` row, change "to the implement model and starts Ready tasks on the plan model, until" to "to the implement model, starts Ready tasks on the plan model and tells the owner once when tasks are parked and none is Ready, until". In the `task-run` row, change "asking the owner," to "asking the owner, parking a task that needs a device,".
- [ ] **Step 2: Run** `pnpm run check`, `node scripts/skills.mts validate` and `claude plugin validate .`. Expected: all pass; the one length warning for `harness-audit` was there before.
- [ ] **Step 3: Run** `openspec validate --all`. Expected: 0 invalid.
- [ ] **Step 4: Tick 3.1 and 3.2 and commit:** `docs: name parked tasks in the skill table`.
