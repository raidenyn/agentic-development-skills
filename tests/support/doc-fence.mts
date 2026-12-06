// The documented fences of a skill's reference page, run in a temp folder with a stub `gh` first on
// PATH. `DOC` is the conductor's run-github page, `fenceStartingWith` returns a fence body unchanged,
// and `runFence` fills one and reports what it printed and which `gh` calls it made.
import { execFile } from 'node:child_process';
import { chmod, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tempDir } from './temp.mts';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));

/** The absolute path of the conductor's run-github reference page. */
export const DOC = path.join(ROOT, 'skills', 'project-conductor', 'references', 'run-github.md');

/** The body of the fenced block in `lang` that starts with the given line, unchanged. */
export function fenceStartingWith(doc: string, first: string, lang = 'bash'): string {
  const found = new RegExp(`\`\`\`${lang}\\n(${first}[\\s\\S]*?)\\n\`\`\``).exec(doc);
  if (!found) throw new Error(`block not found: ${first}`);
  return found[1];
}

export interface FenceRun {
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
export async function runFence(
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
