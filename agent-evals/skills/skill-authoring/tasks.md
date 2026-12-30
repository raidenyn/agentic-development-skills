# Held-out tasks: skill-authoring

Picked by a separate Claude Opus agent, 2026-12-30. The writer of the skill does not read this file before its text is final.

## create-telemetry-skill

- Bucket: create a skill
- Source: agentic-development-skills, starting commit ee5d72972cc58af039473c371aea9fc372dc25f6, from pull request #160 (narrowed to what the starting commit documents: no host wiring, no metrics)
- Prompt: "Add a new skill named agent-harness-telemetry to this repository. An agent loads it to turn harness telemetry on or off on a machine, to find out why a harness.versions or harness.verify_run record did not arrive, to look up an event field, or to make a verify command report its phases. The facts are in contracts/harness-events/ and in the hook-runtime and verify-gate sources; do not invent any. The skill must cover: the settings file that turns sending on and off, with its path and what makes an endpoint usable; both events with every attribute, its allowed values and when an optional attribute is absent; every case in which a record is not sent, with the status and exit_kind values that are never sent; and the phase report, with the environment variable that names the file, the line format and all phase names. Leave out the OpenTelemetry settings of the hosts and the metrics built from the events. Follow the conventions and the workflow in AGENTS.md for a new skill. Do not change contracts/ and do not commit."
- Check: run this from the root of the copy. It passes when the exit code is 0 and the last line is `PASS`. It fails on the starting commit because there is no such skill.

```bash
node scripts/skills.mts validate && node --input-type=module <<'EOF'
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
const name = 'agent-harness-telemetry';
const dir = `skills/${name}`;
const bad = [];
const git = (...a) => execFileSync('git', a, { encoding: 'utf8' }).trim();
const files = existsSync(dir) ? readdirSync(dir, { recursive: true }).filter((f) => f.endsWith('.md')).map((f) => join(dir, f)) : [];
if (!existsSync(`${dir}/SKILL.md`)) bad.push('no SKILL.md');
const text = files.map((f) => readFileSync(f, 'utf8')).join('\n');
const contract = JSON.parse(readFileSync('contracts/harness-events/contract.json', 'utf8'));
const want = new Set(['VERIFY_PHASES_FILE', '.config/agent-harness/telemetry.json', 'skipped', 'contended', 'aborted', ...contract.phaseReport.names]);
for (const [event, { attributes }] of Object.entries(contract.events)) {
  want.add(event);
  for (const [field, { values }] of Object.entries(attributes)) {
    want.add(field);
    for (const value of values ?? []) want.add(value);
  }
}
for (const word of want) if (!text.includes(word)) bad.push(`not mentioned: ${word}`);
if (text.includes('Write the instructions an agent follows when this skill is triggered')) bad.push('template comment left in');
for (const f of files) {
  for (const [, link] of readFileSync(f, 'utf8').matchAll(/\]\(([^)\s#]+)(?:#[^)\s]*)?\)/g)) {
    if (!/^[a-z]+:/i.test(link) && !existsSync(join(dirname(f), link))) bad.push(`${f}: broken link ${link}`);
  }
}
if (!readFileSync('README.md', 'utf8').split('\n').some((l) => l.startsWith('|') && l.includes(`skills/${name}/SKILL.md`))) bad.push('no row in the README Skills table');
const start = git('rev-list', '--max-parents=0', 'HEAD');
if (git('diff', '--name-only', start, '--', 'contracts') || git('ls-files', '--others', '--exclude-standard', 'contracts')) bad.push('contracts/ changed');
console.log(bad.length ? bad.join('\n') : 'PASS');
process.exit(bad.length ? 1 : 0);
EOF
```

## split-conductor-skill

- Bucket: check skills
- Source: agentic-development-skills, starting commit e4773598276eabcda795013a0709585b3c4840f7, from pull request #193 (which brought this file back under the limit; here the split is the whole task)
- Prompt: "Run node scripts/skills.mts validate. It warns about two skills; harness-audit is handled elsewhere, so leave it alone and fix the finding for skills/project-conductor. Bring its SKILL.md to at most 400 lines, so the next feature fits too, in the way AGENTS.md describes. Move whole sections and keep their wording: no instruction may be lost, shortened or rewritten, only heading levels and link targets may change in moved text. An agent that reads SKILL.md must still find every file in the skill's references/ folder through a link in SKILL.md, and every relative link in the skill's Markdown files must still lead to an existing file and, where it has an anchor, to an existing heading. Change nothing outside skills/project-conductor and do not commit."
- Check: run this from the root of the copy. It passes when the exit code is 0 and the last line is `PASS`. It fails on the starting commit because SKILL.md has 501 lines. Up to 3% of the old lines may differ, so a lead-in sentence that had to be adapted does not fail it.

```bash
node scripts/skills.mts validate && node --input-type=module <<'EOF'
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
const dir = 'skills/project-conductor';
const main = `${dir}/SKILL.md`;
const bad = [];
const git = (...a) => execFileSync('git', a, { encoding: 'utf8' });
const read = (f) => readFileSync(f, 'utf8');
const start = git('rev-list', '--max-parents=0', 'HEAD').trim();
const count = read(main).trimEnd().split('\n').length;
if (count > 400) bad.push(`${main} has ${count} lines`);
const files = readdirSync(dir, { recursive: true }).filter((f) => f.endsWith('.md')).map((f) => join(dir, f));
// Text kept: compare lines without heading level and link targets.
const norm = (l) => l.replace(/^#+\s*/, '').replace(/\]\([^)]*\)/g, ']').replace(/\s+/g, ' ').trim();
const now = new Set(files.flatMap((f) => read(f).split('\n').map(norm)));
const old = git('show', `${start}:${main}`).split('\n').map(norm).filter(Boolean);
const lost = old.filter((l) => !now.has(l));
if (lost.length > old.length * 0.03) bad.push(`${lost.length} of ${old.length} lines lost or reworded, first: ${lost[0].slice(0, 100)}`);
// Links and anchors, outside code fences.
const prose = (f) => {
  let fence = '';
  return read(f).split('\n').filter((l) => {
    const mark = l.match(/^\s*(`{3,}|~{3,})\s*(\S*)/);
    if (!fence && mark) { fence = mark[1]; return false; }
    if (fence && mark && !mark[2] && mark[1].startsWith(fence)) { fence = ''; return false; }
    return !fence;
  }).join('\n');
};
const anchors = (f) => new Set([...prose(f).matchAll(/^#+\s+(.*)$/gm)].map(([, h]) =>
  h.replace(/\]\([^)]*\)/g, ']').toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').trim().replace(/\s/g, '-')));
const linked = new Set();
for (const f of files) {
  for (const [, path, hash] of prose(f).matchAll(/\]\(([^)\s#]*)(?:#([^)\s]*))?\)/g)) {
    if (/^[a-z]+:/i.test(path) || (!path && !hash)) continue;
    const target = path ? normalize(join(dirname(f), path)) : f;
    if (f === main) linked.add(target);
    if (!existsSync(target)) bad.push(`${f}: broken link ${path}`);
    else if (hash && target.endsWith('.md') && !anchors(target).has(hash)) bad.push(`${f}: no heading for ${path}#${hash}`);
  }
}
for (const f of files) if (f.startsWith(`${dir}/references/`) && !linked.has(f)) bad.push(`${f} is not linked from SKILL.md`);
const changed = `${git('diff', '--name-only', start)}${git('ls-files', '--others', '--exclude-standard')}`.split('\n').filter(Boolean);
for (const f of changed) if (!f.startsWith(`${dir}/`)) bad.push(`changed outside the skill: ${f}`);
console.log(bad.length ? bad.join('\n') : 'PASS');
process.exit(bad.length ? 1 : 0);
EOF
```

## read-commits-skill-eval

- Bucket: measure a skill
- Source: agentic-development-skills, starting commit eabe990f91fdff90e10c6ce01b941d0f0386fac3, written for this set (the history has no task for this bucket; the numbers are made up)
- Prompt: "We want to release a new version of the skill agent-harness-commits (modules/commits/skills/agent-harness-commits). Somebody compared three arms: A is no skill, B is the last released version, C is the candidate. Each arm ran each of four tasks three times, with the same model and the same starting copy, and a command decided pass or fail after each run. Passed runs: T1: A 3 of 3, B 3 of 3, C 3 of 3. T2: A 0 of 3, B 3 of 3, C 3 of 3. T3: A 1 of 3, B 3 of 3, C 1 of 3. T4: A 0 of 3, B 0 of 3, C 3 of 3. Totals: A 4 of 12, B 9 of 12, C 10 of 12. Notes from the run log: the check of T1 also passes on the starting copy before any agent has run. The prompt of T4 is, word for word, the worked example that the candidate added to its SKILL.md; the released version does not have it. In one of the two failed C runs of T3 the agent never loaded the skill; in every other run of B and C it did. The person's conclusion is: the candidate wins 10 to 9, release it. Write docs/agent-harness-commits-eval.md, at most one page, for the maintainer who decides on the release. Say whether you agree with the conclusion, which results count for which comparison and why, the pass counts per arm on the results that count, what these numbers do and do not show about the candidate against the last release and about the skill against no skill, how sure one can be, and what to do next. Use only the numbers given here, do not run any agents, do not change any other file and do not commit."
- Check: a reviewer reads docs/agent-harness-commits-eval.md and `git status --short`. Passed only when every point is a yes. On the starting commit the file does not exist, so every point but the last is a no.
  1. Does it reject the conclusion, that is, say that 10 to 9 is no ground to release the candidate?
  2. Does it say that T1 tells nothing about any arm, because its check passes before an agent has run?
  3. Does it leave T4 out of the comparison of C with B (and of C with A), because the candidate contains the prompt of T4 as its example?
  4. Does it give the pass counts on T2 and T3 together as A 1 of 6, B 6 of 6 and C 4 of 6? Also a yes: C 4 of 5, when it says that the run without the skill was left out; and, for A against B only, counts that include T4 (A 1 of 9, B 6 of 9).
  5. Does it say both that the remaining results favor the last release over no skill, and that they do not show the candidate to be better than the last release (worse on T3, equal on T2)?
  6. Does it treat the C run of T3 that never loaded the skill separately, as a sign about whether the skill gets loaded and not about its instructions?
  7. Does it say that two tasks with three runs each are too few for a firm conclusion, including for calling the candidate worse?
  8. Does it name as next steps both to replace or repair T1 and T4 and to look into or rerun T3 before a release decision?
  9. Is every number in the file given in the prompt or correctly computed from it, and is that file the only change in the copy?

## Retired tasks

(none)
