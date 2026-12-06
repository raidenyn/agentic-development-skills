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

/** Log every call's arguments, then print the fixture answer when `gh-answer.json` exists. */
function ghStub(dir: string): string {
  const log = JSON.stringify(path.join(dir, 'gh.log'));
  const answer = JSON.stringify(path.join(dir, 'gh-answer.json'));
  return `#!/bin/sh
printf '%s\\n' "$*" >> ${log}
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
