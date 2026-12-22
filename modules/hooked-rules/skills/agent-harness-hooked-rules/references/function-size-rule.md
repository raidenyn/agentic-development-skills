# The function-size rule

A notice that tells agents about a repository's function limits before they write code, so a session does
not write a long function, fail the check and rewrite it. It has a generic part, identical in every
repository, and a repo part that says where the limits are configured. Only the repo part changes.

## When to use

Use it when a repository wants agents to know its function limits before writing code. The generic part
carries the behaviour; the repo part carries the paths and the configuration that sets the limits.

The precondition is a gate: the limit must already fail the repository's verify command. Enable the
linter rules and the legacy baseline first, and confirm that the verify command fails on a function over
the limit. A notice without a gate is only advice, which an agent can follow or ignore.

## Generic part

This part is identical in every repository. Copy it unchanged, and replace only the placeholder with the
repo part. Neither form has an include, and a rule that only points here would not carry the behaviour,
so copy the text in.

```markdown
Each module's linter fails a function that is too complex or too long. The limits are set here:

<the repo part: the table in the hooked-rule form, or the one line in the path-scoped form>

- Write small functions from the start: one responsibility, early returns, at most about three levels of
  nesting, a named helper for a nested branch.
- Never suppress these checks or raise a limit. A file with its own higher limit is legacy code: lower
  that limit when you simplify the file.
- Do not split a file only to make it shorter.
```

It states no number and names no linter, so it cannot drift from the configuration and it fits a
repository with several languages or several modules.

## Choose the form

Choose by what the repository already delivers.

| Repository has                     | Form                                                  | Repo part                                   |
| ---------------------------------- | ----------------------------------------------------- | ------------------------------------------- |
| Path-scoped rules on all its hosts | One rule per module, globbed to that module's sources | One line naming that module's linter config |
| Only hooked rules                  | One hooked rule delivered at `openspec-apply-change`  | A table of path and linter config           |

If any host the repository uses has no path-scoped delivery, use the hooked-rule form for the whole
repository rather than mixing the forms.

## Hooked-rule form

Use it for a repository that delivers only hooked rules. One rule covers the whole repository, and the
repo part is a table with one row per module.

Write the file in `.agents/hooked-rules/`:

```markdown
---
pointer: "Functions have lint-enforced complexity and length limits: write small single-purpose functions, never suppress or raise a limit"
skills: ["openspec-apply-change"]
---

Each module's linter fails a function that is too complex or too long. The limits are set here:

| Path | Linter config |
|---|---|
| `<path>` | `<linter config file>` |

- Write small functions from the start: one responsibility, early returns, at most about three levels of
  nesting, a named helper for a nested branch.
- Never suppress these checks or raise a limit. A file with its own higher limit is legacy code: lower
  that limit when you simplify the file.
- Do not split a file only to make it shorter.
```

Replace the placeholder row with one row per module: a path or a comma-separated list of paths, and the
linter configuration file that sets that module's limits. Do not put a number in the text.

If the OpenSpec skills come from a plugin, list both `"openspec-apply-change"` and
`"<plugin>:openspec-apply-change"` in `skills`. The plain name matches a project skill and the namespaced
name matches the plugin's, so listing both keeps the rule working whichever way the skill is installed.

Keep the pointer line as written. It carries the instruction and it is the only part an agent sees in a
session that never runs apply. After writing the file, run
`node .agents/harness/hooked-rules/cli.mjs pointers`, then `pointers --check`, and commit the regenerated
block in `AGENTS.md`. The file and frontmatter rules are under "Rule files" in the skill.

## Path-scoped form

Use it for a repository that already delivers path-scoped rules on every host it uses. Write one rule per
module, scoped to that module's source files. The text is the same as the hooked-rule form, except that
the table becomes one line.

```markdown
---
<the scope key this host reads>: <globs for this module's source files>
---

Each module's linter fails a function that is too complex or too long. The limits are set here:

`<linter config file>`.

- Write small functions from the start: one responsibility, early returns, at most about three levels of
  nesting, a named helper for a nested branch.
- Never suppress these checks or raise a limit. A file with its own higher limit is legacy code: lower
  that limit when you simplify the file.
- Do not split a file only to make it shorter.
```

The scope is written in the frontmatter each host reads. The key and its syntax differ between hosts, so
use the form that host documents. If hosts read different keys, give each host's key (or file) its own
globs. Every host the repository uses must deliver the rule: a host without path-scoped delivery needs a
mechanism for it, or the repository uses the hooked-rule form instead. A module's instruction file should
list the rule, so it stays discoverable when the agent has not opened one of the module's files. This
form needs no hooked-rules installation and no pointer block.

## Keeping it true

- **State no number and name no linter.** The configuration is the source of truth. A number would be
  wrong for a module with another linter or another metric, and it would drift the moment a limit
  changes.
- **Update the repo part only.** When a module moves, add, change or remove its row or its rule; when a
  linter configuration moves or is renamed, update the path. Leave the generic part as it is, so every
  copy stays identical to this template.
- **Let the paths follow a reorganisation.** When modules are split or merged, or the configuration is
  reorganised, the rows and the globs follow. The bullets do not change.
