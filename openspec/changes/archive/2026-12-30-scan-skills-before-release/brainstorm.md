## Design Summary

A published skill can carry instructions a reader does not see, or scripts that do more than its text says. `validate` and the `skill-authoring` tool's `check` look at frontmatter and size only. This change adds a security scan:

1. The `skill-authoring` tool gets `scan <skills-dir>`: deterministic rules over every file of a skill, text, JSON or SARIF output, exit 1 on an error. It works in any repository and uses only Node built-ins.
2. A skill declares what its bundled scripts do in `metadata.capabilities`. The scan fails when a script does something undeclared.
3. `node scripts/skills.mts scan` builds the skills and runs the built tool over `dist/skills/`, which is what a release publishes. CI and the release run it.
4. The skill's text gets a release checklist that says which findings block and what a person still has to read.

## Outcome

Outcome: ready
Authority: the owner's decisions of 2026-12-30, recorded under Key Decisions
Assumptions:
- Few narrow rules give no blocking finding on our own skills — a prototype of the hidden-character, command, credential and capability rules scanned the 19 built skills in 0.4 s. It found no hidden character, pipe to a shell, credential read or unpinned run.
- The same rules catch real problems — on a planted skill the prototype reported the bidi character in the description, the zero-width character in the body, `curl | sh`, `npx -y`, `uvx` and `pip install` without a version, `~/.aws/credentials` in a shell script and `~/.ssh/id_rsa` in a script.
- Capabilities can be read from our scripts — the prototype gives `harness-setup` process, network and write; `project-conductor` process and write; `skill-authoring` write; no other skill bundles a script.
- The release stamp accepts a skill that has `metadata` already — `stampSkill` in `scripts/skills/pages.mts` inserts into an existing block mapping.
- `scripts/` must not import tool source (comment in `scripts/skills/pages.mts`), so the repository command imports the built tool after a build.
Constraints:
- The tool uses only Node built-ins and runs on Node 24.0.0; strict erasable TypeScript, type-only declarations in `*.types.mts`; `version` in `tool.json` rises once per pull request; `dist/` and `.agents/harness/` are never edited (`AGENTS.md`).
- Functions stay under a complexity of 15 and 80 lines (`AGENTS.md`).
- Unit tests start no outside program and assert on no wall-clock time (`AGENTS.md`).
- The skill's files name no `modules/` or `scripts/` path (`openspec/specs/skill-authoring/spec.md`, Requirement: Skill text).
- Help and usage text of `scripts/skills.mts` follows the fixtures under `tests/support/fixtures/skills-cli/` (`scripts/skills.mts`).

## Approach and alternatives

- Chosen: our own scanner in the `skill-authoring` tool.
- Not chosen: NVIDIA SkillSpector 2.14.0 as the gate. Tried with `--no-llm` on the built skills: about 80 Python packages, 248 MB. 17 of 19 skills finished; `harness-setup` hit a 60 s limit and `project-conductor` had not finished when the run was ended at 100 s. It reported 47 HIGH findings; those read were false alarms: 22 for tool parameters such as `rm -f` on a temporary file, 19 for a file it could only read in part. On the planted skill it found nearly everything.
- Not chosen: SkillSpector as a report beside our own gate. It keeps the Python dependency in CI.

## Key Decisions

- 2026-12-30, the owner, asked which scanner should block a release: "Own scanner (Recommended)". The option said: no new dependency, we maintain the rules, no taint analysis and no known-vulnerability lookup.
- 2026-12-30, the owner, asked how a skill declares what its scripts do: "Metadata field (Recommended)". The option said: a string under `metadata`, for example `capabilities: "process, network"`, that grants nothing to the agent; a wildcard in `allowed-tools` still fails.

## Work decisions

Design: detailed — the rule list, what blocks and how a capability is recognised are contracts two implementers could settle differently.
Planning: detailed — the opt-in row for tasks-only planning is absent.
Execution: direct — the tasks build on each other's types in one tool.

## Review mode

Mode: batch
Source: criteria
- Downstream cost: holds — the owner settled the two choices that shape the change; a wrong rule is a local fix.
- Reversible: holds — no removed or renamed requirement, no migration, no stored state.
- No staged review required: holds — the Ask rows were answered in brainstorm; no Ask or Stop row covers the planned work.
Re-check: holds
Batched review: 3 rounds, clean
Re-check: holds (apply)

## Decided without you

- Review mode: batch, by the criteria.
- Re-check: holds
- Re-check: holds (apply)
- Batched review: 3 rounds, clean. Four high findings, all fixed: rules that matched their own source, unreadable Markdown that only warned, native binaries without an extension, and symbolic links. The low findings are fixed too.
- Reviewer: claudeAgent/claude-opus-5-6#medium for planning reviews (owner instruction: "Use claudeAgent/claude-opus-5-6#medium for review.")
- Issue #240 has no Start section and is no task file of an accepted RFC, so its open choices were asked and not taken as approved.
- "A description that promises one job while the scripts do another" is checked as undeclared capabilities. Whether the prose fits stays a step a person or agent does, named in the release checklist.
- A credential read is an error, and a warning once the skill declares `credentials`: some skills need one, and it stays visible.
- An unpinned `npx -y`, `uvx` or `pip install` blocks in a script and warns in a shell block of a Markdown file.
- There is no way to silence a single finding. A false alarm is fixed in the rule.
- SARIF is uploaded as a workflow artifact, not to GitHub code scanning, which needs a write permission the workflow does not have.
- Left out, from the issue's comments: checking pairs of skills and other components together, and a lock file with hashes and signatures. Both are separate features.
- The scan is not part of the verify gate's run on edits; CI, `pnpm run check` and the release run it.
- The session was in its own worktree, so apply made no second one.
- Reviewer: claude-opus-5-6 (or opus) for apply reviews, head review (owner instruction: "Use claudeAgent/claude-opus-5-6#medium for review.")
- Apply review: 3 rounds. Ten high findings, all false positives or misses of the pattern rules, all fixed. Low findings deferred: in a list of arguments, or behind a flag that follows a package, later packages are not read; an unlisted value flag before a package (`pip install --timeout 60 a==1.0.0`) is a false `unpinned-run`; a one-line code fence hides the next shell block; one unreadable file or an unwritable `--sarif` path loses the report; `--sarif --json` writes a file named `--json`; `scan` of a single skill folder reads as clean; other languages such as Go pass; some patterns are slow on very long lines; a few rare download forms are not reported.

## Open Questions

None.

## Questions to the owner

### 2026-12-30: Which scanner blocks a release

Own scanner in the `skill-authoring` tool (recommended), SkillSpector pinned in CI, or our own gate with SkillSpector as a report.

Answer: "Own scanner (Recommended)"

### 2026-12-30: How a skill declares what its scripts do

A `metadata` field (recommended), `allowed-tools`, or no declaration yet.

Answer: "Metadata field (Recommended)"
