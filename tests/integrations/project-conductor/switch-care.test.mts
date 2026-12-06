import { execFile } from 'node:child_process';
import assert from 'node:assert/strict';
import { chmod, readFile, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { tempDir } from '../../support/temp.mts';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const DOC = path.join(ROOT, 'skills', 'project-conductor', 'references', 'run-github.md');

/** The body of the bash fence that starts with the given line, unchanged. */
function fenceStartingWith(doc: string, first: string): string {
  const found = new RegExp(`\`\`\`bash\\n(${first}[\\s\\S]*?)\\n\`\`\``).exec(doc);
  if (!found) throw new Error(`block not found: ${first}`);
  return found[1];
}

interface FenceRun {
  code: number;
  out: string;
  ghCalls: string[];
  dir: string;
}

/** A placeholder such as `<work>` or `<item id>`; jq's `$h < $s` never matches. */
const PLACEHOLDER = /<[A-Za-z][A-Za-z0-9 _-]*>/;

/** Log every call's arguments, print the fixture answer when `gh-answer.json` exists, and fail a call whose first two words are `gh-fail`'s. */
function ghStub(dir: string): string {
  const log = JSON.stringify(path.join(dir, 'gh.log'));
  const answer = JSON.stringify(path.join(dir, 'gh-answer.json'));
  const fail = JSON.stringify(path.join(dir, 'gh-fail'));
  return `#!/bin/sh
printf '%s\\n' "$*" >> ${log}
if [ -f ${fail} ] && [ "$1 $2" = "$(cat ${fail})" ]; then exit 1; fi
if [ -f ${answer} ]; then cat ${answer}; fi
`;
}

function bash(script: string, cwd: string, bin: string): Promise<{ code: number; out: string }> {
  return new Promise((resolve, reject) => {
    execFile(
      'bash',
      ['-ec', script],
      { cwd, env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH ?? ''}` } },
      (error, stdout, stderr) => {
        if (error === null) return resolve({ code: 0, out: stdout });
        if (typeof error.code === 'number') return resolve({ code: error.code, out: stdout });
        reject(new Error(`${error.message}\n${stderr}`));
      },
    );
  });
}

/**
 * Run one documented fence in its own temp folder. `files` are written there, `<work>` is that folder,
 * and each other `fill` key is replaced in `script`, literally. A stub `gh` is first on `PATH`. `dir`
 * stays for the caller to remove, also when an unfilled placeholder is thrown with `dir` in the message.
 */
async function runFence(
  script: string,
  fill: Record<string, string>,
  files: Record<string, string>,
): Promise<FenceRun> {
  const tmp = await tempDir();
  const filled = Object.entries({ '<work>': tmp.dir, ...fill }).reduce(
    (text, [key, value]) => text.replaceAll(key, () => value),
    script,
  );
  const left = PLACEHOLDER.exec(filled);
  if (left) throw new Error(`unfilled placeholder ${left[0]} in ${tmp.dir}`);
  for (const [rel, text] of Object.entries(files)) await tmp.write(rel, text);
  const bin = path.join(tmp.dir, 'bin');
  await tmp.write('bin/gh', ghStub(tmp.dir));
  await chmod(path.join(bin, 'gh'), 0o755);
  const { code, out } = await bash(filled, tmp.dir, bin);
  const ghCalls = (await readFile(path.join(tmp.dir, 'gh.log'), 'utf8').catch(() => ''))
    .split('\n')
    .filter((line) => line !== '');
  return { code, out, ghCalls, dir: tmp.dir };
}

const HEAD = 'a'.repeat(40);
const OTHER = 'b'.repeat(40);

/** The apply instruction's lines, as Switch looks them up. */
function applyMessage(head: string): string {
  return [
    '$openspec-apply-change add-widget within $task-run',
    '',
    'Launch key: o/r#1 attempt 1',
    'Phase: implement',
    `Head: ${head}`,
  ].join('\n');
}

/** The start instruction's lines: the same Launch key and no Phase line. */
function startMessage(): string {
  return ['$openspec-ff-change within $task-run', '', 'Launch key: o/r#1 attempt 1', 'Attempt: 1'].join('\n');
}

/** One page of run-thread activity, in the shape Collect writes. */
function threadFile(messages: string[], eol: string): string {
  return JSON.stringify(
    messages.map((text, index) => ({
      type: 'user_message',
      senderThreadId: 'conductor',
      messageId: `m${index + 1}`,
      position: index + 1,
      text: text.replaceAll('\n', eol),
    })),
  );
}

const FILL = {
  '<conductor id>': 'conductor',
  '<repo>': 'o/r',
  '<owner>': 'o',
  '<name>': 'n',
  '<issue>': '1',
  '<attempt>': '1',
  '<head>': HEAD,
};

async function halfDone(phase: string, messages: string[], eol = '\n'): Promise<FenceRun> {
  const script = fenceStartingWith(await readFile(DOC, 'utf8'), "jq -s 'add' <work>/thread-");
  return runFence(script, { ...FILL, '<phase>': phase }, { 'thread-o-n-1-1.json': threadFile(messages, eol) });
}

interface HalfDoneCase {
  name: string;
  phase: string;
  messages: string[];
  eol?: string;
  code: number;
  out: string;
}

const halfDoneCases: HalfDoneCase[] = [
  {
    name: 'an implement report finds an apply message with another head',
    phase: 'implement',
    messages: [applyMessage(OTHER)],
    code: 0,
    out: 'true',
  },
  {
    name: 'the start message alone does not match an implement report',
    phase: 'implement',
    messages: [startMessage()],
    code: 1,
    out: 'false',
  },
  {
    name: 'a plan report does not match another head',
    phase: 'plan',
    messages: [applyMessage(OTHER)],
    code: 1,
    out: 'false',
  },
  {
    name: 'a plan report matches its own head',
    phase: 'plan',
    messages: [applyMessage(HEAD)],
    code: 0,
    out: 'true',
  },
];

const crlfCases: HalfDoneCase[] = halfDoneCases.map((c) => ({
  ...c,
  eol: '\r\n',
  name: `${c.name}, with CRLF line ends`,
}));

for (const c of [...halfDoneCases, ...crlfCases]) {
  test(`half-done matches an implement report by its Phase line: ${c.name}`, async () => {
    const run = await halfDone(c.phase, c.messages, c.eol);
    try {
      assert.equal(run.code, c.code, run.out);
      assert.equal(run.out.trim(), c.out);
    } finally {
      await rm(run.dir, { recursive: true, force: true });
    }
  });
}

test('runFence inserts a fill value literally', async () => {
  const run = await runFence("printf %s '<value>'", { '<value>': '$&' }, {});
  try {
    assert.equal(run.out, '$&');
  } finally {
    await rm(run.dir, { recursive: true, force: true });
  }
});

test('runFence keeps the dir when a placeholder is unfilled', async () => {
  let dir: string | undefined;
  await assert.rejects(runFence("printf %s '<missing>'", {}, {}), (error: Error) => {
    dir = /in (\S+)$/.exec(error.message)?.[1];
    return dir !== undefined;
  });
  try {
    assert.ok(dir, 'the error names the dir');
    await stat(dir);
  } finally {
    if (dir !== undefined) await rm(dir, { recursive: true, force: true });
  }
});

/** The decision fence of Switch steps 2 and 3: the `next.jq` heredoc and the `jq` run it. */
async function decide(fill: Record<string, string>): Promise<FenceRun> {
  const script = fenceStartingWith(await readFile(DOC, 'utf8'), 'cat > <work>/next\\.jq');
  return runFence(script, { ...FILL, '<branch>': 'feat/widget', ...fill }, {});
}

/** An implement report on implement, `seq` 2, before the remote head is read. */
const DECIDE = {
  '<phase>': 'implement',
  '<Run phase>': 'implement',
  '<seq>': '2',
  '<remote head or empty>': '',
};

const planMatch = {
  '<phase>': 'plan',
  '<Run phase>': 'plan',
  '<seq>': '1',
  '<remote head or empty>': HEAD,
};

const movedHead = `stop head ${HEAD} is not the remote head ${OTHER} of feat/widget`;

const firstRunCases: Array<[string, Record<string, string>, string]> = [
  [
    'a wrong seq stops before the head is read',
    { ...DECIDE, '<seq>': '1' },
    'stop seq=1, but phase implement expects seq=2',
  ],
  [
    'a phase later than Run phase stops',
    { ...DECIDE, '<phase>': 'care', '<seq>': '4' },
    'stop phase care is later than Run phase implement',
  ],
  ['an implement report on implement reads the head', DECIDE, 'read-head'],
  [
    'a closeout report on closeout reads the head',
    { ...DECIDE, '<phase>': 'closeout', '<Run phase>': 'closeout', '<seq>': '3' },
    'read-head',
  ],
];

const secondRunCases: Array<[string, Record<string, string>, string]> = [
  ['a moved head stops', { ...DECIDE, '<remote head or empty>': OTHER }, movedHead],
  ['an implement match is care', { ...DECIDE, '<remote head or empty>': HEAD }, 'care'],
  ['a plan match waits', planMatch, 'wait'],
  ['a plan head mismatch stops', { ...planMatch, '<remote head or empty>': OTHER }, movedHead],
  [
    'a closeout match is not handled in M1',
    { ...DECIDE, '<phase>': 'closeout', '<Run phase>': 'closeout', '<seq>': '3', '<remote head or empty>': HEAD },
    'report-only not handled in M1',
  ],
];

for (const [name, fill, out] of firstRunCases) {
  test(`decision fence first run: ${name}`, async () => {
    const run = await decide(fill);
    try {
      assert.equal(run.code, 0, run.out);
      assert.equal(run.out.trim(), out);
    } finally {
      await rm(run.dir, { recursive: true, force: true });
    }
  });
}

for (const [name, fill, out] of secondRunCases) {
  test(`decision fence second run: ${name}`, async () => {
    const run = await decide(fill);
    try {
      assert.equal(run.code, 0, run.out);
      assert.equal(run.out.trim(), out);
    } finally {
      await rm(run.dir, { recursive: true, force: true });
    }
  });
}

/** Stop's report fence, after the two fences of Stop that start with the same `gh issue edit` line. */
const STOP_FIRST = "gh issue edit <issue> --repo <repo> --add-label blocked\nprintf 'Run stopped by the conductor";
const REPORT_LINE = `phase-done o/r#7 attempt=1 phase=implement seq=2 head=${HEAD}`;
const STOP_REASON = 'sent by thread thread-old, not by the Run thread thread-1';

/** Stop's fence for issue 7, with `<Run phase>` filled as the phase the wake last read back. */
async function stopFence(runPhase: string): Promise<FenceRun> {
  const script = fenceStartingWith(await readFile(DOC, 'utf8'), STOP_FIRST);
  return runFence(
    script,
    {
      ...FILL,
      '<issue>': '7',
      '<message id>': 'm1',
      '<sender id>': 'conductor',
      '<report line>': REPORT_LINE,
      '<reason>': STOP_REASON,
      '<Run phase>': runPhase,
    },
    {},
  );
}

/** The comment Stop's fence writes for issue 7. */
function stopComment(runPhase: string): string {
  return [
    'Run stopped by the conductor.',
    'Report: m1 from conductor',
    `> ${REPORT_LINE}`,
    `Reason: ${STOP_REASON}. Resume in phase: ${runPhase}.`,
    '',
  ].join('\n');
}

test('stop records the read-back phase', async () => {
  const cases: Array<[string, string]> = [
    ['the phase read back after finish-switch', 'implement'],
    ['the board read when no phase was read back', 'plan'],
  ];
  for (const [name, runPhase] of cases) {
    const run = await stopFence(runPhase);
    try {
      assert.equal(run.code, 0, run.out);
      assert.deepEqual(run.ghCalls, [
        'issue edit 7 --repo o/r --add-label blocked',
        `issue comment 7 --repo o/r --body-file ${path.join(run.dir, 'stop-o-n-7.md')}`,
      ]);
      assert.equal(await readFile(path.join(run.dir, 'stop-o-n-7.md'), 'utf8'), stopComment(runPhase), name);
    } finally {
      await rm(run.dir, { recursive: true, force: true });
    }
  }
});

/** The Care fence's first line, the fields lookup, and Claim's state print. */
const CARE_FIRST = "field=\\$\\(jq -r '\\.fields\\[\\]";
const STATE_FIRST = 'jq -r \'\\.\\[0\\] \\| "assignees=';
const PHASE_UNKNOWN_FIRST = "grep -qxF '<item id>'";
const RUN_ITEMS_FIRST = 'set -o pipefail\\n: > <work>/unreadable\\.txt';

/** The Care step's fence, with the blocks it uses: fragments, `reread()`, then Claim's state print. */
async function careScript(): Promise<string> {
  const doc = await readFile(DOC, 'utf8');
  return [
    fenceStartingWith(doc, 'cat > <work>/fragments\\.graphql'),
    fenceStartingWith(doc, 'cat > <work>/reread\\.graphql'),
    fenceStartingWith(doc, CARE_FIRST),
    fenceStartingWith(doc, STATE_FIRST),
  ].join('\n');
}

/** The raw `reread` answer of issue 7 of `o/n`, its one item in "Run phase" `phase`. */
function careAnswer(phase: string): string {
  return JSON.stringify({
    data: {
      repository: {
        issue: {
          assignees: { nodes: [] },
          linkedBranches: { nodes: [] },
          projectItems: {
            totalCount: 1,
            nodes: [{ id: 'I1', project: { id: 'P1' }, runPhase: { name: phase } }],
          },
        },
      },
    },
  });
}

const FIELDS = JSON.stringify({
  fields: [{ id: 'F1', name: 'Run phase', options: [{ id: 'OPT_CARE', name: 'care' }] }],
});

const CARE_FILL = {
  '<item id>': 'I1',
  '<project id>': 'P1',
  '<owner>': 'o',
  '<name>': 'n',
  '<issue>': '7',
  '<out>': 'out', // the reread fence's comment documents its fourth argument as <out>
};

/** Run the Care fence for issue 7 with the stub answering "Run phase" `phase`. */
async function careRun(phase: string): Promise<FenceRun> {
  return runFence(await careScript(), CARE_FILL, { 'gh-answer.json': careAnswer(phase), 'fields.json': FIELDS });
}

test('care write sends item-edit and reads care back', async () => {
  const written = await careRun('care');
  try {
    const edits = written.ghCalls.filter((call) => call.startsWith('project item-edit'));
    assert.deepEqual(
      edits,
      ['project item-edit --id I1 --project-id P1 --field-id F1 --single-select-option-id OPT_CARE'],
      written.ghCalls.join('\n'),
    );
    assert.ok(written.out.includes('care-written'), written.out);
    assert.match(written.out, /run-phase=care/);
  } finally {
    await rm(written.dir, { recursive: true, force: true });
  }

  const unknown = await careRun('implement');
  try {
    assert.ok(unknown.out.includes('care-failed'), unknown.out);
    assert.equal(await readFile(path.join(unknown.dir, 'phase-unknown.txt'), 'utf8'), 'I1\n');
  } finally {
    await rm(unknown.dir, { recursive: true, force: true });
  }
});

test('a failed care write answers care-failed', async () => {
  const failed = await runFence(await careScript(), CARE_FILL, {
    'gh-answer.json': careAnswer('care'),
    'fields.json': FIELDS,
    'gh-fail': 'project item-edit',
  });
  try {
    assert.ok(failed.out.includes('care-failed'), failed.out);
    assert.equal(await readFile(path.join(failed.dir, 'phase-unknown.txt'), 'utf8'), 'I1\n');
  } finally {
    await rm(failed.dir, { recursive: true, force: true });
  }
});

test('phase-unknown answers a listed item', async () => {
  const doc = await readFile(DOC, 'utf8');
  const script = fenceStartingWith(doc, PHASE_UNKNOWN_FIRST);
  const cases: Array<[string, Record<string, string>, string, string | null]> = [
    ['an item in the list', { 'phase-unknown.txt': 'I1\n' }, 'phase-unknown', 'I1\n'],
    ['another item', { 'phase-unknown.txt': 'I2\n' }, 'answer', 'I2\n'],
    ['no list', {}, 'answer', null],
  ];
  for (const [name, files, out, kept] of cases) {
    const run = await runFence(script, { '<item id>': 'I1' }, files);
    try {
      assert.equal(run.code, 0, run.out);
      assert.equal(run.out.trim(), out, name);
      // The check only reads the list, so it leaves it as it found it, and an absent file stays absent.
      assert.equal(await readFile(path.join(run.dir, 'phase-unknown.txt'), 'utf8').catch(() => null), kept, name);
    } finally {
      await rm(run.dir, { recursive: true, force: true });
    }
  }

  const items = fenceStartingWith(doc, RUN_ITEMS_FIRST);
  assert.ok(
    items.includes(': > <work>/unreadable.txt\n: > <work>/phase-unknown.txt'),
    'the list is reset right after : > <work>/unreadable.txt',
  );
});
