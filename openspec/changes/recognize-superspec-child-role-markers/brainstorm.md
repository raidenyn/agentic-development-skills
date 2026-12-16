## Design Summary

GitHub issue #194. Superspec now starts reviewers with the host's in-session subagent tool and marks each
review or post-cap-fixer prompt on its first line (`openspec/schemas/superspec/references/child-role.md`).
The writable-child guard (`src/hooked-rules/lib/children.mts`) does not read the marker, so these calls
classify as `writer`. The guard is to read the marker before its host and agent heuristics:

- `<!-- superspec:child-role=reviewer-docs -->` and `<!-- superspec:child-role=reviewer-implementation -->`
  give `review`.
- `<!-- superspec:child-role=writer -->` gives `writer`.

The issue's text and its clarifying comment are the contract: only the first non-whitespace line of the child
tool input's `prompt` counts; the three roles `search`, `review`, `writer` stay; unmarked calls, shell (CLI
recipe) classification and continuations stay as they are.

## Alternatives Considered

### Alternative A: exact first-line marker lookup before the role heuristics
- **Approach**: a three-entry table from marker line to role, read from `input.prompt` in `classifyChild`.
- **Pros**: matches the contract exactly; a few lines; no config.
- **Cons**: the marker strings are duplicated from the schema reference.
- **Why not chosen**: chosen.

### Alternative B: a pattern `superspec:child-role=(\S+)` anywhere in the prompt
- **Approach**: search the whole prompt and map the captured name.
- **Pros**: tolerant of preambles.
- **Cons**: quoted diffs holding a marker change the role.
- **Why not chosen**: the contract says later text is ignored.

### Alternative C: read the role from agent definitions
- **Approach**: ship reviewer agent files that deny edits.
- **Pros**: uses the existing `search` path.
- **Cons**: needs per-host agent files, gives `search` rather than `review`, and Superspec uses the generic tool.
- **Why not chosen**: does not meet the contract.

## Agreed Approach

Alternative A.

## Key Decisions

- The marker line is compared after dropping leading whitespace of the prompt and trailing whitespace of the line.
- A marker wins over a search agent type and over an agent definition that denies edits.
- A continuation of a known child keeps the role recorded at its start.
- `hooked-rules` goes from 0.14.0 to 0.15.0.

## Review mode

Mode: per-artifact
Source: criteria
- Scope (2 or fewer capabilities): holds — one capability, `writable-child-guard`
- No breaking spec change: holds — unmarked calls behave as before
- No migration: holds — no stored data or config changes
- Small work (8 or fewer checkboxes): holds — about 5
- No sensitive area: unsure — the guard denies child starts to protect a worktree from two writers, which touches permissions and data loss

## Decided without you

- The owner asked to fast forward the issue, so the design was not put up for a separate approval.
- Reviewer: opus for all reviews (owner instruction: "Use Opus for review")
- Review mode: per-artifact.
- The change shares the branch and pull request of the Superspec update to b75471c, which introduced the markers this repository's guard must read.

- The issue holds Superspec's restructuring until this bridge is released. That restructuring is already on the fork's `main` (b75471c), and this branch installs it together with the bridge, so no hold applies to this pull request; say so in the PR body.

## Open Questions

None.
