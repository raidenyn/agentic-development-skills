## Context

The approach, its evidence and the owner's answers are in `brainstorm.md`; the behaviour is in the specs. This file holds only what they leave to the implementation. The tick judges a claim in three steps: `readFacts` (`thread-facts.mts`) reads, `judgeThread` (`thread-table.mts`) picks the row, `dueAction` (`states.mts`) says what is due for the stored state.

## Goals / Non-Goals

**Goals:**
- One message to a thread that stopped halfway, none to a thread that waits.
- The decision stays one pure function of the facts.

**Non-Goals:**
- A nudge for pending checks, a second timer, a count of nudges.
- The lost watch of #175 beyond the shorter wait.
- A change of the run mark's format, or of when the stop hook blocks: only its text changes.

## Decisions

- **`open-work.mts` reads, the table decides.** `openWork(deps, worktree, launchKey)` answers a `Need` (`{ key, text }`) or null, and `ThreadFacts.open` carries it. It is read only where `quiet` could follow: a live, idle thread that is the item's own, whose newest turn was not stopped, with no open pull request. Alternative: reuse the reader of `conductor-guards`; rejected, because it is synchronous, bundled for another tool, and throws on damage, where the tick wants "no open work".
- **Git finds the folder.** `git -C <worktree> rev-parse --absolute-git-dir HEAD` gives the git folder and the commit in one call; no path is built from the project folder.
- **Row `open` with its own words.** It acts like `needs` (message, then notice) but the notice of `needs` speaks of a pull request, so it is a row of its own.
- **The state names the worktree's commit.** The remote head does not move while a task is implemented locally. With the local commit in the need's key, progress allows a new message and the same standstill does not.
- **`dueAction` takes the wait.** The caller passes `nudgeMs(settings)` of `pace.mts`, which holds the board's other slack: the minutes less 5, but at least half of them; `WAIT_MS` stays the 60 minutes of `quiet`. A null setting (an invalid line) takes the default.
- **Ranges by a table.** `reconcileMinutes` and `nudgeMinutes` share the 1 to 1440 check in `settings.mts` and in the onboarding parser.

- **The stop hook asks for the record.** The tick can trust a `null` only when every text that lets an agent end a turn asks for `waiting`. The stop line and the rule are the two that did not.

## Risks / Trade-offs

- [A thread waits but did not record it] → the message says that it answers no question and to change nothing when the owner stopped the thread; the cost is one turn per commit.
- [An installed `task-run` or `conductor-guards` of an earlier version does not ask for `waiting`] → one message, which the thread answers by saying that it waits, then one notice.
- [The mark is written by an agent] → only `launchKey`, `handoff` and `phase` are read; no text of the mark but the two known phase names reaches a message.
- [Rollback] → an earlier release reports `nudgeMinutes` as an unknown key and starts nothing; the onboarding reference says to remove the line first.
