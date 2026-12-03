## Context

The conductor reads its board from the launch line, the first line of its thread's first message. The
only parser is a `sed` in `skills/project-conductor/references/run-github.md` › Identity:

```
^/(project-conductor:)?project-conductor[[:space:]]+https://github\.com/(users|orgs)/([^/ ]+)/projects/([0-9]+)/?([[:space:]].*)?$
```

Onboarding step 3 and SKILL.md use the same read. OpenCode invokes a skill with `$`, so an OpenCode
conductor never passes. No test covers the `sed`.

## Goals / Non-Goals

**Goals:**
- Accept any single non-space command character before `project-conductor`.
- Keep every launch line accepted today.
- Pin the documented `sed` with a test that reads it from the doc.

**Non-Goals:**
- A bare `project-conductor <board URL>` with no command character (no host invokes a skill that way;
  the old conductor title has that form).
- Changing the board URL form, the title rules or the conductor search.

## Decisions

- **Regex.** Replace the leading `^/` with `^[^[:space:]]`. The rest of the expression is unchanged,
  so the capture groups `\2 \3 \4` and the second `sed` stay as they are. Alternative `^[/$]` was
  dropped by the owner's choice of any character; `^[^[:space:]]?` was dropped because it accepts a
  bare line (see Non-Goals).
- **Wording.** Two kinds of sentence, treated differently:
  - *Rule statements* say what a launch line is. Each is rewritten to the `<c>project-conductor <board URL>`
    form, "where `<c>` is the host's command character, such as `/` or `$`":
    `run-github.md` › Identity's opening paragraph ("the launch line, … `/project-conductor <board URL>`");
    the sentence after the `sed`, which becomes "The first line must start with one command character, such
    as `/` in Claude Code or `$` in OpenCode, then `project-conductor` (or the plugin form
    `project-conductor:project-conductor`), then the board URL, which may be followed by a space and more
    text", and whose "without a trailing slash" becomes "with an optional trailing slash";
    `SKILL.md`'s Launch line table row; the first sentence of the Preflight bullet ("A first message that is
    not …"); the "The board" row of the wake table; and Run one wake step 1's "The first line must be …".
    In the report template (`Conductor: …, launch line …`), the launch line placeholder `/project-conductor <board URL>` becomes `<first line as read>`.
  - *Owner messages* tell the owner what to type in a new thread. They keep `/project-conductor <board URL>`
    as the example and add, once per message, "(or the host's command character, such as
    `$project-conductor` in OpenCode)": the identity-failure row of `run-github.md` (whose opening
    "This thread's first message is not `/project-conductor <board URL>`" becomes "This thread's first
    message is not a launch line, `/project-conductor <board URL>` or the same with the host's command
    character"), the messages of `onboarding-github.md` step 3, the Preflight and step 1 owner steps of
    `SKILL.md`, and `SKILL.md`'s opening paragraph.
  - Untouched: places that only name "the launch line", the old title `project-conductor <board URL>`, and
    `<board URL>` definitions.
- **Test.** `tests/integrations/project-conductor/launch-line.test.mts` reads `run-github.md`, takes the
  fenced bash block that follows "Take the board from the launch line:", replaces every `<work>` with a
  temporary folder, writes the case's first message to `<folder>/first.txt` and runs the whole block with
  `bash -c` under `LC_ALL=C.UTF-8`. Nothing is stripped from the block. A missing heading or fence fails
  with "launch-line block not found". Integration, because unit tests may not start `bash`; the existing
  `tests/integrations/**/*.test.mts` glob picks it up. The cases are the table in plan.md › Task 1.

## Risks / Trade-offs

- [A first line that starts with one stray character before `project-conductor` now passes] → it must
  still name a valid board URL right after, and onboarding compares that board with the one being
  onboarded; such a line is the owner's intent in practice.
- [Any character includes letters, so `xproject-conductor <board URL>` passes] → accepted by the owner's
  choice; the board URL check still applies.
- [`[^[:space:]]` matches one byte in a C locale, so a multi-byte command character would fail there] →
  every known host uses an ASCII character; the test pins a UTF-8 locale.
- [The verify gate selects integration tests by imports, so an edit to `run-github.md` alone does not rerun
  the test there] → CI and `pnpm run check` run it.
- [The test depends on the doc's block layout] → it fails loudly with "launch-line block not found",
  which is the drift it exists to catch.

## Migration Plan

Merge, then release. Installed copies pick up the release; a conductor whose thread starts with
`$project-conductor <board URL>` passes its next wake with no new onboarding. Rollback: revert the PR.

## Open Questions

None.
