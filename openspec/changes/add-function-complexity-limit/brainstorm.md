## Design Summary

The owner rarely reads this repository's TypeScript; agents read and change it. The question was whether
splitting files and enforcing complexity limits pays off for agentic coding, here and in the repositories
that use these skills.

What the research and the measurements showed:

- No controlled study isolates file size. Cyclomatic complexity does not predict whether a model
  succeeds. Cognitive complexity and code health do relate to how safely a model refactors code, and two
  longitudinal studies found that agents left alone raise cognitive complexity by about 40%.
- In this repository, Biome's cognitive complexity rule at its default limit of 15 flags 51 functions in
  23 files under `src/` and `scripts/`, and none under `tests/`. The worst is 69. A function-length limit
  of 80 lines flags 4 functions under `src/`, one test helper at 81 lines, and none under `scripts/`. Only two source
  files are over 550 lines.

So the problem is function-level complexity, not file size, and the benefit of a limit is that code
nobody reads does not decay.

The agreed design has three layers, and no new tool:

1. **Gate.** The limit lives in the repository's linter config. The verify command already runs the
   linter on every edit and at every turn end, so the limit is enforced with no new code.
2. **Notice.** A short rule tells the agent about the limit before it writes code, so a session does not
   loop through "write a long function, fail lint, rewrite". The rule has a generic part, identical in
   every repository, and a repo part that names where each module's limit is configured.
3. **Distribution.** `harness-audit` gets an item that detects a missing limit or a missing notice and
   writes a TODO that is a complete implementation task. `agent-harness-hooked-rules` ships the rule
   template and the guidance for filling it in.

The audit also changes how it recommends tools: it names no concrete tools. For any item that needs a
tool, the audit searches for the options that fit the audited repository, checks that each is current,
and offers two or three variants to the user.

## Alternatives Considered

### Alternative A: Lint limit only, no notice

- **Approach**: Enable the linter rules and let the verify gate report violations.
- **Pros**: Smallest change. Follows the audit's own rule that a linter-enforceable rule does not belong
  in prose.
- **Cons**: The agent learns the limit only by failing. Each session can repeat the write, fail, rewrite
  loop.
- **Why not chosen**: The owner asked for no surprise. A one-line notice costs almost nothing.

### Alternative B: One rule per tool or per language

- **Approach**: Ship a rule for Biome, one for detekt, one for clippy and so on.
- **Pros**: Each rule can state the exact rule name and limit.
- **Cons**: Hooked rules trigger on skills, commands, gates and stops, not on file paths, so every
  language rule would arrive at apply. The rules need upkeep as tools change, and the tools disagree on
  the metric and the default.
- **Why not chosen**: The agent already knows how to write small functions in any language. What it
  lacks is local: that a limit is enforced, where it is set, and the policy on suppressions and legacy
  code. One generic rule carries that.

### Alternative C: A new shipped tool that measures complexity

- **Approach**: A harness tool that computes a complexity metric across languages and gates on it.
- **Pros**: One metric and one limit everywhere.
- **Cons**: It needs a parser per language and duplicates rules every linter already has.
- **Why not chosen**: Out of proportion to the problem.

### Alternative D: Path-scoped rules only

- **Approach**: Deliver a per-module rule when the agent first reads a file in that module, as
  veles-android does with `.agents/rules/`, a `.claude/rules` symlink and a third-party OpenCode plugin.
- **Pros**: Better timing than apply: it reaches quick fixes and subagents, and the agent gets only the
  module it works in.
- **Cons**: A repository without that setup has no path-scoped delivery, and the OpenCode side depends
  on a third-party plugin with known defects.
- **Why not chosen**: As the only form. It is kept as one of the two forms of the template, for
  repositories that already deliver path-scoped rules on every host they use.

## Agreed Approach

The three-layer design in the summary. It combines Alternative A's gate with a notice, and takes
Alternative D as the second form of the notice.

The template has two forms, and the repository chooses by what it already has:

| Repository has | Form | Repo part |
|---|---|---|
| Path-scoped rules on all its hosts | One rule per module, globbed to that module's sources | One line naming that module's linter config |
| Only hooked rules | One hooked rule delivered at `openspec-apply-change` | A table of path and linter config |

This repository is single-language and has no path-scoped rules, so it uses the hooked-rule form with a
one-row table.

## Key Decisions

- **Cognitive complexity, not cyclomatic.** It is the better-supported metric and Biome ships it.
- **Function length, not file length.** A file-length cap pushes agents into arbitrary splits.
- **Limits in this repository: 15 and 80 lines.** New and clean files are held to them from day one.
- **Legacy code gets per-file overrides, not inline suppressions.** Each of the 24 files gets an override
  in `biome.json` at its current worst score. Suppression comments would teach agents that suppressing is
  normal.
- **No bulk refactor.** Legacy functions are simplified one per pull request, when a file is next
  touched. That work is not part of this change.
- **No numbers in the rule text.** The rule points to the config. A single number is wrong for a
  multi-language repository, and with no number there is nothing to drift.
- **The pointer line must carry the instruction.** It is the only part an agent sees in a session that
  never runs apply.
- **One rule file with two marked parts.** A rule file has no include mechanism, and a rule that only
  points to another file loses its timing.
- **The audit names no concrete tools, in any item.** A Procedure rule replaces the lists: search for
  this repository's case, check freshness, offer two or three variants.
- **The audit stays read-only.** Its TODO for the new item is a self-contained task; the research and
  the choice with the user happen when that task is picked up.
- **Fix hint on the edit trigger only** (my call). `scripts/verify.mts` captures a check's output only
  on an edit run, and a violation is caught there first.

## Open Questions

- A `paths` trigger in `agent-harness-hooked-rules` would give path-scoped delivery without a
  third-party plugin. It is a separate later change.
- Nothing stops an agent from raising an override in `biome.json` except the rule text and review of
  the diff. A check that compares overrides with the base branch could be added later if this happens.
- `scripts/skills.py` has no linter, so the limit does not reach the Python code. Adding one is a
  separate step.
