## Context

`pnpm run lint` runs `biome check --error-on-warnings src scripts tests` with Biome's recommended rules.
`scripts/verify.mts` runs `biome check <file>` on an edit of a linted file, then the build for a file
under `src/` and `pnpm run test:unit`, and `pnpm run check` at a turn end. The verify gate calls that script, so a lint error blocks the agent at the edit that caused it.

Measured on this tree with Biome 2.6.6:

- `noExcessiveCognitiveComplexity` at 15: 51 functions in 23 files under `src/` and `scripts/`, none
  under `tests/`. Unit tests now sit next to source as `*.test.mts`; none of them is over.
- `noExcessiveLinesPerFunction` at 80: 5 functions, in `src/hook-runtime/claude.mts` (127 lines),
  `src/hook-runtime/lib/opencode-adapter.mts` (864), `src/hook-runtime/lib/runtime.mts` (203),
  `src/hooked-rules/handler.mts` (201) and the test helper `fakeOpencodeServer` in
  `tests/support/opencode.mts` (81). None under `scripts/`. At 60, tests and test support have 11.
- A per-file entry under `overrides` in `biome.json` raises a rule's option for that file only. This was
  checked: with an override of 69 and 203 for `runtime.mts`, that file passes and a file at 16 with no
  override fails.

Hooked rules reach the agent through `.agents/hooked-rules/*.md`. A rule triggers on `skills`,
`commands`, `gates` or `stops`; there is no path trigger and no include. The `pointer` of each rule is
generated into the `## Hook-delivered rules` block of `AGENTS.md`, which every session reads.

`skills/harness-audit/SKILL.md` is a read-only checklist of 486 lines. Most items name concrete
third-party tools in `What`, `Detect`, `Add` and `Confidence`.

## Goals / Non-Goals

**Goals:**

- New and clean code in this repository cannot exceed the two limits.
- An agent knows about the limits before it writes code, in any session.
- Another repository can adopt the same limit and notice from the skills, in any language.
- The audit recommends tools that fit the audited repository and are current.

**Non-Goals:**

- Refactoring any of the 51 functions.
- Splitting large files, or any limit on file length.
- A `paths` trigger for hooked rules.
- Linting `scripts/skills.py`.
- A check that stops an override from being raised.

## Decisions

### The limits and their level

Both rules are set to `error`, not `warn`. `pnpm run lint` fails on warnings, but the edit check runs
`biome check <file>` without `--error-on-warnings`, so a warning would pass on an edit and fail only at
the turn end. An error fails in both places.

Limits: cognitive complexity 15, the rule's default and the common default for this metric; 80 lines per
function. `scripts/` needs no override at either 60 or 80; at 60 eleven test functions would need
overrides, at 80 only the `fakeOpencodeServer` helper, one line over.

### Legacy baseline as per-file overrides

Each file over a limit gets one `overrides` entry in `biome.json` that names the file and sets the rule
to that file's current worst score. Twenty-four files need an override: twenty-three for complexity, four
of which also need one for length, and `tests/support/opencode.mts` for length only.

| File | Complexity | Lines |
|---|---|---|
| `scripts/build.mts` | 32 | |
| `scripts/project-ready.mts` | 22 | |
| `scripts/verify.mts` | 21 | |
| `src/hook-runtime/claude.mts` | 52 | 127 |
| `src/hook-runtime/cli.mts` | 16 | |
| `src/hook-runtime/lib/claude-adapter.mts` | 45 | |
| `src/hook-runtime/lib/opencode-adapter.mts` | 45 | 864 |
| `src/hook-runtime/lib/runtime.mts` | 69 | 203 |
| `src/hook-runtime/lib/supervisor.mts` | 44 | |
| `src/hooked-rules/cli.mts` | 19 | |
| `src/hooked-rules/handler.mts` | 19 | 201 |
| `src/hooked-rules/lib/deliver.mts` | 28 | |
| `src/hooked-rules/lib/ledger.mts` | 25 | |
| `src/hooked-rules/lib/pointers.mts` | 23 | |
| `src/hooked-rules/lib/rules.mts` | 46 | |
| `src/hooked-rules/lib/stops-config.mts` | 26 | |
| `src/hooked-rules/lib/stops.mts` | 20 | |
| `src/shared/lib/install.mts` | 29 | |
| `src/verify-gate/handler.mts` | 38 | |
| `src/verify-gate/lib/gate.mts` | 21 | |
| `src/verify-gate/lib/run.mts` | 21 | |
| `src/verify-gate/lib/tree.mts` | 19 | |
| `src/verify-gate/lib/triggers.mts` | 16 | |
| `tests/support/opencode.mts` | | 81 |

The implementer measures again before writing the entries, because the tree may have moved.

Alternatives: inline `biome-ignore` comments would put 56 suppressions in the source and make
suppressing look normal. A single raised global limit, lowered step by step, would let new code be as
complex as the worst old function until the last step.

An override is per file, so a new function in a legacy file may be as complex as that file's worst
function. That is accepted: the baseline is tight for most files, and the rule tells the agent to stay
under the general limit.

### The fix hint

On an edit run, `scripts/verify.mts` already captures a failing check's output. When that output
contains `lint/complexity/noExcessiveCognitiveComplexity` or
`lint/complexity/noExcessiveLinesPerFunction`, it prints one more line before the `verify: failed` line:

```
verify: split the function by responsibility; do not raise an override in biome.json, add biome-ignore or split the file to pass
```

The test goes in a new helper, not in `run`, because `run` is itself at complexity 21 and its override
must not grow. The helper's matching is a pure function, tested in the unit suite
(`scripts/verify.test.mts`); the printed output is tested by running the script, in
`tests/integrations/scripts/verify.test.mts`.

At a turn end the checks inherit stdio and nothing is captured, so no hint is added there. A violation
is caught at the edit first, and the rule text says the same thing.

### The rule file in this repository

`.agents/hooked-rules/repo-function-size.md`:

```markdown
---
pointer: "Functions have lint-enforced complexity and length limits: write small single-purpose functions, never suppress or raise a limit"
skills: ["openspec-apply-change"]
---

Each module's linter fails a function that is too complex or too long. The limits are set here:

| Path | Linter config |
|---|---|
| `src/`, `scripts/`, `tests/` | `biome.json` |

- Write small functions from the start: one responsibility, early returns, at most about three levels of
  nesting, a named helper for a nested branch.
- Never suppress these checks or raise a limit. A file with its own higher limit is legacy code: lower
  that limit when you simplify the file.
- Do not split a file only to make it shorter.
```

The lines from "Each module's linter" to the table header, and the three bullets, are the generic part.
The table rows are the repo part. The text states no number, so it cannot drift from `biome.json`.

The rule lists only the plain skill name, because this repository's OpenSpec skills are project skills
with no plugin namespace.

### The template in `agent-harness-hooked-rules`

A new `skills/agent-harness-hooked-rules/references/function-size-rule.md`, linked from `SKILL.md`. It
holds:

- The generic part, to copy unchanged.
- **Hooked-rule form:** the file above with an empty table, for a repository that delivers only hooked
  rules. One rule for the whole repository.
- **Path-scoped form:** one rule per module, scoped to that module's source files, with the same three
  bullets and one line naming that module's linter config in place of the table. For a repository that
  already delivers path-scoped rules on every host it uses. The file states the frontmatter each host
  needs in general terms and does not name a plugin.
- How to choose the form, how to fill in the repo part, the note to list both the plain and the
  plugin-namespaced skill name when the OpenSpec skills come from a plugin, and the reminder to run
  `pointers` and `pointers --check` for the hooked-rule form.
- The precondition: the limit must already fail the repository's verify command. A notice without a
  gate is only advice.

It is a reference file because `SKILL.md` is already 346 lines and this is needed only when the rule is
being created.

### `harness-audit`: tool research in the Procedure

A new Procedure step, before the report step:

> **Research tools for this repository.** No item names a concrete tool. When a TODO needs one, search
> for the options that fit this repository's languages, build system, hosts and size. For each
> candidate, check that it is current: its last release, whether it is maintained, and whether
> something has replaced it. Drop a candidate that is abandoned or superseded. Put two or three variants
> in the TODO, each with one line on its trade-off, and mark the one you would pick. The user chooses.

A "concrete tool" here is a product or package that a repository would install or adopt to satisfy the
item: a linter, type checker, test or build tool, scanner, graph tool, MCP server, sandbox product,
environment manager or dependency bot. These stay, because the item is about them and they are not a
choice among alternatives: agent hosts and their built-in features and settings keys, OpenSpec and its
commands, git and the forge's own features, file names such as `AGENTS.md`, and formats and standards.

Every item is rewritten to that rule. `What` describes the capability. `Detect` says what to look for by
kind ("a linter configured for each language"), not by config file name of one product. `Add` says what
to add by kind. A `Confidence` note that was about one tool's figures is dropped; the confidence in the
practice stays. Item IDs and titles do not change, so earlier reports stay comparable.

### `harness-audit`: path-scoped rules item

A3 becomes host-neutral: rules that load only when matching files are touched, delivered on every host
the repository uses. `Detect` checks each host; `Add` says a host without native support needs a
delivery mechanism, to be chosen by the research step. The note that other hosts ignore these files is
removed.

### `harness-audit`: the new item

`C15. Function complexity and length limits`, appended to section C so no ID moves. The Procedure's
range becomes "A1 → I7" unchanged, since C15 is inside it.

- **What:** each language's linter fails a function over a cognitive complexity limit and a length
  limit, in the verify command; legacy code is on a baseline that only shrinks; a short rule tells the
  agent before it writes code.
- **Detect:** per language module, such a rule in the linter config and whether the verify command runs
  it; a baseline mechanism; the rule file or path-scoped rules that carry the notice.
- **Add:** a TODO that is one implementation task with three steps:
  1. Research and choose the check for each module, by the research step.
  2. Enable it with a baseline for legacy code, as an error, and confirm the verify command fails on it.
  3. Create the notice from the template in `agent-harness-hooked-rules`
     (`references/function-size-rule.md`): choose the form, copy the generic part and fill in the repo
     part. For the hooked-rule form, regenerate and check the pointer block. For the path-scoped form,
     list each rule in its module's instruction file; that form needs no hooked-rules installation.
  The TODO holds only the steps that are missing: a repository with the limit and no notice gets step 3
  alone.
- **Applies when:** any repository where agents write code. P1.
- **Backed by:** own research, Nov 2026; not in the four reports. The legend gets one clause saying
  that an item may name its own source this way.
- **Confidence:** Med. Longitudinal studies of repositories that adopted agents report rising cognitive
  complexity and a later loss of velocity; the effect of enforcing a limit is not measured.
- A note that a file-length cap is not part of this item, matching the caution already in C10.

## Risks / Trade-offs

- [An agent raises an override to pass] → The rule and the fix hint forbid it, and the change is visible
  in the `biome.json` diff. A base-branch comparison can be added if it happens.
- [An override covers a whole file, so new complex code can hide in a legacy file] → Accepted; the
  baseline shrinks as files are simplified.
- [A session that never runs apply sees only the pointer] → The pointer states the instruction, and the
  edit check catches the violation at once.
- [Stripping tool names makes the audit less concrete] → The research step puts concrete, current names
  into each report, which is where they are used.
- [The audit rewrite touches most of a 486-line file] → IDs, titles, priorities and structure stay; the
  skills validator and a read-through check the result.
- [A subagent's edit is checked but it never saw the rule body] → Same as the session without apply.

## Migration Plan

One pull request. Order inside it: `biome.json` with overrides, then the verify hint, then the rule file
and pointer block, then the two skills. Rollback is a revert; nothing is released from `src/`, and the
two skills are text.

## Open Questions

None that block this change. The `paths` trigger, the Python linter and an override ratchet are listed
as later work in `brainstorm.md`.
