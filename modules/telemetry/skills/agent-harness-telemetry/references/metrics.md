# Harness metrics

`agent-stats` joins its own session records to the harness events by `session.id`: `harness.versions` says which harness a session ran, `harness.verify_run` records a verify run and `harness.rule` records a rule that acted (see [Rule outcomes](#rule-outcomes)). Each report is per repository and over a `--days` window, so a metric can be read over time; the `check` share is not a window, it is the store's current count. The event fields are defined in [Harness events](events.md), which follows `contracts/harness-events/contract.json`; this page does not repeat them.

The `report` command takes `--repo <owner/name>` for one repository and `--days <n>` for the window; `check` takes `--repo` but no `--days`. `report` also takes `--agent {claude,opencode}` to keep one host and `--branch <branch>` for sessions whose latest reported branch it is. Both take the version filters, which keep sessions that ran a value: `--tool <name@version>` (one entry of a tool set, or a whole set), `--skills <release>` and `--config <hash>`.

The labels quoted under **Shows in** below, and the figures beside them, were seen in `agent-stats` on the dev server on 2026-12-06, over the last 7 days of `raidenyn/agentic-development-skills`. The labels of [Rule outcomes](#rule-outcomes) are newer and come from the code of server-config#20. A label is output and may be reworded in server-config; the definition still holds.

## Cohorts

The verify report keeps three kinds of turn apart on its first line, which read `Turns: instrumented 643, older 0, unknown 31.` on that machine and date. A turn is:

- **instrumented**: it has at least one `harness.verify_run` on it (placed or late), or, with no run, its session's `harness.tools` names `verify-gate` at or above the first reporting version, `verify-gate@0.5.0`, the release that first sent verify runs.
- **older**: it has no run, and its session's `harness.tools` names a `verify-gate` below `0.5.0`.
- **unknown**: it has no run, and its session sent no usable `harness.tools` entry: no versions record, no `harness.tools`, or no `verify-gate` entry in it.

The cohort is decided when the turn's summary settles. A late run can move an `older` or `unknown` turn to `instrumented`, and the report writes a correction for it. A turn whose summary has not settled has no cohort yet and is not in the cohort counts.

## Run placement

Runs that are not on a settled turn summary are counted apart on the same line: `Runs not on a turn summary: late 0, unmatched 0, pending 0.`

- **late**: the run reached the store after its turn had already settled. It is placed on that turn, changes its figures through a correction, and is included in the branch and trigger tables.
- **unmatched**: after the horizon, the run fits no turn, or its turn is never settled. It has no turn and so no repository; under `--repo` only late runs are counted, never unmatched ones.
- **pending**: the run's turn has not settled yet: the run may still fall inside an open turn, its turn may be final but not yet due, or its session may still be inside the horizon. It is retried until it is placed, late or unmatched.

## Any existing statistic by harness version

**Counts.** The existing turn statistics (wall seconds and the model, tool, ask, permission and idle split; requests; tokens; cache hit; cost; tool calls; failures) grouped by the harness a session reported: `harness.tools` (the lock's `name@version` entries), `harness.skills` (the skill-set release) and `harness.config` (the config hash). A session with no versions record is grouped under `(none)`: its turns appear, but carry no harness version.

**Shows in.** `agent-stats report --section versions` (tool versions, skill release, config hash tables; filters `--tool`, `--skills`, `--config`). The section is headed `== 6 Versions: ... ==` and holds three tables, `tool versions`, `skill release` and `config hash`, each row a version value with the existing statistics; a versions record that omits one value shows `(not sent)` in that table. The share of sessions with versions is `agent-stats check` ("Harness versions"): `agent-stats check --repo <owner/name>` prints `== Harness versions ==` with `with versions`, `of` and `share` per agent, then `Sessions per agent and version (subagent sessions included)`. It counts the repository's root sessions first seen from its own first versions record onward, plus older sessions that have versions, and is `not restricted by the version filters`.

## Verify runs per turn and per branch

**Counts.** Every `harness.verify_run` that ran the command, per instrumented turn. A turn without a run counts as 0, and edit runs are included. A run the gate skipped or lost to the lock, an aborted run and an untimed run send no record, so only a passed or failed record is counted. Per branch among the instrumented turns: the turns and runs of the sessions whose latest branch it is, or `(none)` when no branch is known, with the same runs divided by those turns.

**Shows in.** `--section verify`: runs per instrumented turn, branch table `runs per turn`. `agent-stats report --repo <owner/name> --section verify --days <n>` prints the line `Verify runs that ran the command, per instrumented turn: 1.53 (987 runs, 643 turns; a turn without a run counts as 0)`, then a table with the columns `branch`, `turns`, `runs`, `runs per turn` and `failed before first pass`, whose `runs per turn` column repeats the ratio per branch.

## First-run pass rate

**Counts.** The share of instrumented turns whose first `task` or `turn-end` run passed. Edit runs do not count for it: the first full run is the earliest `task` or `turn-end` run of the turn in time order, and if it failed the turn counts as failed even when a later run passed. A turn with no full run is not in the denominator; it is counted apart as a turn without a full run.

**Shows in.** `--section verify`: first `task` or `turn-end` run of a turn; turns without a full run counted apart. The line is `First-run pass rate (first task or turn-end run of a turn): 94.0% (202 of 215 turns); turns without a full run: 428`.

## Failed runs before the first pass

**Counts.** Per branch, the failed full runs (`task` and `turn-end`) before that branch's first passed one, over the full runs in the report window in time order. Edit runs are not counted. A pass before the window is not looked up, so a branch starts counting at the first full run the window holds. A branch with no pass in the window is not given a number in the column; when it has failed runs, it is listed apart under `no pass yet`.

**Shows in.** `--section verify`: branch table `failed before first pass`, "no pass yet" table. The branch table prints the count in `failed before first pass` when the branch saw a pass in the window and `n/a` when it did not; `no pass yet:` follows with the columns `branch` and `failed runs`.

## Blocked turn ends

**Counts.** Turn-end runs whose failure was charged a block: the record carries `block_n`, this block's number, counting earlier charges of the same failure. A charged block is not proof of delivery: the gate charges the block before returning it, and a later refund (a newer turn starting first, or the block becoming a notice) does not show in the record, so the count can be higher than the blocks the agent actually received. Turn ends that were not blocked because a limit was reached are counted apart: the record carries `block_limit`, the `maxBlocks` or session backstop that stopped the block. Only a failed turn-end run can carry either field.

**Shows in.** `--section verify`: "blocked turn ends" (charged blocks) and "turn ends not blocked, limit reached". The line is `blocked turn ends: 37; turn ends not blocked, limit reached: 0`.

## Verify time

**Counts.** The `duration_ms` of every run that ran the command: total seconds and median seconds by trigger (`edit`, `task`, `turn-end`), plus, for each trigger, that trigger's summed run duration divided by the summed wall time of the instrumented turns (verify seconds per turn wall second). `duration_ms` is the command's wall time only: the lock wait, content key, changed-file work, phase reading and block bookkeeping are outside it.

**Shows in.** `--section verify`: trigger table (runs, total s, median s, verify s per turn wall s). The table is headed `trigger`, `runs`, `total s`, `median s` and `verify s per turn wall s`, with one row per trigger.

## Verify time by phase

**Counts.** The `phases` entries of the runs that ran the command, summed by phase: `build`, `test`, `lint`, `typecheck` and `other` (the gate puts an unknown or missing phase name there). A phase may appear more than once in one run: each entry adds its `ms` to the phase's total, while the run counts once in the phase's `runs`. Phases may overlap, so a phase's total, and the whole table's, is not `duration_ms`. `runs with cached part` is the share of a phase's runs with at least one entry whose `cached` flag is true. A run whose command wrote no valid phase line has no `phases` attribute; it is counted in `runs without phases` and adds to no phase.

**Shows in.** `--section verify`: phase table (runs, total s, runs with cached part), "runs without phases". The table is headed `phase`, `runs`, `total s` and `runs with cached part`, with one row per phase seen; after it the report prints `runs without phases: 322`.

## Rule outcomes

These come from `harness.rule` records and are apart from the seven metrics above.

**Shows in.** `agent-stats report --section rules`, headed `== 8 Rules (...) ==`. The first table has one row per rule and moment with the columns `delivered`, `denied`, `passed`, `blocked` and `denial rate`, which is filled only on `proof` rows. A second table, `repeated denials`, lists only the rules denied more than once in one session and agent: the number of such `session-agent pairs` and their `denials`; without any, the line is `repeated denials: none`. The section takes `--days`, `--agent`, `--repo`, `--branch` and the version filters. It needs an `agent-stats` with [server-config#20](https://github.com/raidenyn/server-config/pull/20); an older one stores no rule record, and records sent to it are not recovered.

**Attempts caught.** `denied` at `protect` and `proof`, per rule: an agent tried something the rule forbids and the harness stopped it. For `proof` the rate is `denied / (denied + passed)`. `protect` has no rate, because an edit that touches no protected path is not an event of the rule.

**Repeated denials.** More than one `denied` of one rule in one session and agent.

**Reach.** `delivered` (at `skill` or `command`), and `denied` at `gate`: the rule's text reached the model. `blocked` at `stop` counts the turn ends a rule held up.

**Per pull request.** Take the branch of the pull request (`gh pr view <n> --json headRefName`), then the records of the sessions whose latest reported branch it is, as `report --branch` selects sessions. **Per harness version.** Join by `session.id` to `harness.versions`.

**Limits.**

- A `gate` denial is no sign of a broken rule: a deny-once gate denies the first matching command whatever it holds, so 20 `denied` records of a commit rule do not mean 20 broken commits. A retry that passes is `passed`.
- A delivery does not show that the agent followed the rule.
- A proof that timed out or is not registered also counts as `denied`.
- Work an agent never tried, and writes the engine does not see (a shell write past a protected path), are not counted.
- A block a host superseded is still reported.
- A retry that could not be recorded because the ledger lock was lost can report `passed` again.

## Usage

These come from `harness.usage` records and are apart from the metrics above. `agent-stats` does not show them yet: query the records at the receiver.

**Totals.** Sum the records. A record holds only what was added since the one before it, and `input_tokens`, `cache_read_tokens`, `cache_write_tokens` and `output_tokens` add up to its total. A run is the sum over its sessions.

**Subagent share.** The tokens of the records whose `agent.id` is not `main`, divided by the tokens of all records of that `session.id`.

**Source and cost.** `source` is `transcript` on Claude Code and `events` on OpenCode. OpenCode logs a cost per response, so its records can carry `cost_microusd`. Claude Code logs its cost per session and not per response, so its records have none; the conductor's roll-up reads the session's cost from the transcript.

**Conductor roll-up.** When the project conductor settles a task, it prints the tokens its worktree used, by phase, model and host, with the native cost, in the tick's result. It reads the usage ledger, not the receiver, so it works without one.

**Limits.**

- A Claude Code turn the user interrupted is recorded only at the next turn end; if there is none, it is missing.
- A session of its own that ran in another worktree is not in a task's roll-up.
- Calls no transcript shows, such as Claude Code's internal compaction, are not counted as tokens; they are part of its native cost.
- On OpenCode, a call without a step, such as a compaction, is missed when it is the first one seen of a session that was running before the plugin loaded.
- A lost send is not repeated, so the receiver's sum is then short.

## Unknown calls

These come from `harness.unknown_call` records, one per call. `agent-stats` does not show them yet: query the records at the receiver.

**Counting.** Count records by `session.id` to see how many calls a resumed session found without a recorded result. `reported_by` tells whether the runtime's notice (`runtime`) or the host (`host`) told the agent.

**Limits.**

- A session that is never resumed sends none.
- A call that ended without a result event can be among them, for example a declined permission on Claude Code followed by a quit.

## See also

- [Harness events](events.md): every field with its type, presence and fixed values, the never-sent cases and the phase line format.
- The verify gate's own skill, Telemetry: how a verify command writes phase lines and how the gate reports a run.
