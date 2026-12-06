# Brainstorm: deny-parallel-writable-subagents

Input: issue raidenyn/agentic-development-skills#148 ("Deny a second writable subagent while one is
running"). The issue is not an RFC task file; it states the expected behaviour and leaves one open
point (how the hook tells a writable subagent from a read-only one on each host). That point and the
rest of the how were decided here by `openspec/decision-policy.md` ("An open design choice that adds no
dependency: Decide"); the owner reviews the whole plan before apply.

## Design Summary

Superpowers' `subagent-driven-development` forbids parallel implementation subagents, but nothing
enforces it. In the #108 run (PR #141) and in #134 an implementer started while another task's
implementer, fixer or review was still running; the commits interleaved in the review ranges, and the
verify gate checked the live worktree at the reviewer's turn end (#149).

The hooked-rules handler gains a **writable-child guard** on `tool.before`:

- **What counts as a child.** A call that starts another agent working in this worktree:
  - the in-session subagent tool: Claude Code `Agent` (older name `Task`), OpenCode `subagent` (alias
    `task`). A Claude Code `Agent` call with `isolation: "worktree"` works in another checkout and is
    not a child of this worktree;
  - the review rule's CLI recipes from a shell call (`openspec/schemas/superspec/INTEGRATION.md`):
    `claude -p …` and `opencode run …` as the program of a segment, found with the handler's existing
    command masking and segment split ("Command text a rule sees", "Shipped patterns at a command
    position"), so a command that only mentions them in an argument or a string is not a child.
- **Writable or read-only.** A child is read-only when its start gives it no edit tools, judged from
  the call and the agent definitions on disk; anything unreadable or unknown is writable:
  - Claude Code subagent tool: the agent type `Explore`, `Plan` or `claude-code-guide`; or an agent file
    `<repo root>/.claude/agents/<type>.md`, else `~/.claude/agents/<type>.md`, whose frontmatter `tools`
    list is present and names none of `Edit`, `Write`, `MultiEdit`, `NotebookEdit`, or whose
    `disallowedTools` names all four. A missing `tools` list means every tool (writable). A fork, a
    plugin agent (`<plugin>:<name>`) and a missing type are writable.
  - OpenCode subagent tool: the built-in `explore` agent; or an agent defined in
    `<repo root>/opencode.json[c]` or `<repo root>/.opencode/agent/<name>.md`, else in
    `~/.config/opencode/opencode.json[c]` or `~/.config/opencode/agent/<name>.md` (project first), whose
    `permission.edit` is `"deny"` or whose `tools` sets `edit`, `write` and `patch` to `false`.
  - `claude -p`: read-only with `--permission-mode plan`, writable otherwise.
  - `opencode run`: read-only when the agent its `--agent` names is given `"edit":"deny"` in the
    `OPENCODE_CONFIG_CONTENT` assignment of the same segment; writable otherwise.
  - Bash access does not make a child writable; the review rule already trusts it there.
- **Open children.** Each allowed child start is recorded in the session file the hooked-rules handler
  already shares between a session's agent contexts (Git-common session directory, under its lock):
  call id, role (`writer` or `review`), tool, the starting agent context, start time, and once known
  the child's own agent context or background task id.
- **Roles.** A writable child is a `writer`. A read-only CLI child (`claude -p --permission-mode plan`,
  `opencode run` with edit denied: the review rule's read-only recipes) is a `review`. A read-only
  in-session subagent (`Explore` and the like) is a `search`: it is not recorded and never waits.
- **Deny.** From the root context every open entry counts; from a subagent context only the entries
  that context started, so a writer may start its own helper while the root waits for it. Then:
  - a `writer` start is denied while a `writer` or a `review` is open;
  - a `review` start is denied while a `writer` is open (two reviews may run together);
  - a `search` start is never denied.
  The deny text names the open child (role, tool, start time, age) and says to wait until it finishes;
  a denied writer's text adds that a search (an `Explore` agent) may still start. It applies in every
  session, with or without a conductor run mark.
- **Event fields the guard needs (additive, hook runtime).** The normalized events drop the tool
  result today (`toolFields` in `claude-adapter.mts`, `toolEvent` in `opencode-event.mts`), so the
  adapters gain two optional fields of the handler interface:
  - `launch` on a `tool.after` of the subagent tool or of a shell call the host ran in the background:
    `{ background: boolean, id?: string }` — Claude Code `Agent` result status `async_launched` (id: the
    agent id in the result), `Bash` with `run_in_background` (id: the background task id); OpenCode
    `subagent` (id: the child session id, which is the child's `agentId` in the runtime).
  - `backgroundIds` on a root `turn.end`: the ids of the session's background tasks still running —
    Claude Code every `background_tasks` entry with status `running`, any type; OpenCode the running
    child session ids it already tracks for `background`.
  Exact result field names are confirmed by the spike task; a missing id leaves `id` out.
- **Close.** An entry closes at the first of:
  1. the `tool.after` of its own call without `launch.background` (a foreground child, or a failed
     call);
  2. for a background subagent child, the `turn.end` of the agent context whose id `launch.id` gave;
     with no id, rules 3 and 5 close it (a search's turn end could not be told from the writer's);
  3. for any background child, a root `turn.end` whose `backgroundIds` does not list its id;
  4. for a background shell child, a mid-turn completion signal if the spike finds one (a
     task-notification `prompt`, or the `tool.after` of a call that reads the task's final output);
     without one, rule 3 is its close, and a denial while such a review is open says it closes at the
     next turn end;
  5. a fixed maximum age of 3 hours (a constant: a config key would need a change to the config
     section, which today rejects every key but `stops`);
  6. on Claude Code, a root `session.start` that is not a compaction (`afterCompact` false), which
     clears the session's entries: a fresh start or a resume runs a new host process, whose earlier
     children no longer run. OpenCode clears nothing at a session start.
- **Starter key and cost.** Each entry records the starting context's `agentId` (`main` for the root).
  The child check runs without any lock: an `other` call that is not a subagent tool, and a shell call
  without a `claude -p` / `opencode run` segment, return before the session file is touched.
- **Fail open.** Like the rest of the handler outside a `requires` gate, any failure of the guard
  (unreadable session file, lost lock, parse error) lets the call through with a notice.

## Alternatives Considered

### Alternative A: Start/close ledger in the hooked-rules handler (chosen)
- **Approach**: Classify each child start from the tool call, record it in the session file, deny a
  writable start while an entry is open, close entries at the call's `tool.after` or the host's
  background end signal.
- **Pros**: Reuses the handler's session file, lock, deny path and fail-open rules; no new tool to
  install; works the same with and without a run mark; covers CLI reviewers, which are separate host
  sessions that no subagent identity links back.
- **Cons**: Background children need a per-host end signal; the agent-type tables must follow the
  hosts.
- **Why chosen**: The only option that sees a child before it starts on both hosts and covers the
  review CLI.

### Alternative B: Writable by observed edits
- **Approach**: A subagent context is writable once it made an edit; it is open until its own
  `turn.end`. Deny a start while any such context is open.
- **Pros**: No agent-type tables; background and foreground alike, since the runtime already gives
  each subagent its own identity and turn end.
- **Cons**: Blind in the window between a start and the first edit, which is exactly when the #108
  overlap began; cannot see CLI reviewers (other sessions); cannot tell what the starting call will be.
- **Why not chosen**: Misses the race the issue is about.

### Alternative C: Process liveness scan
- **Approach**: At a writable start, list running `claude -p` / `opencode run` processes whose working
  directory is this worktree.
- **Pros**: Exact for background CLI reviewers.
- **Cons**: Platform-specific (`/proc`, `ps`), cannot tell this session's children from another
  session's, does not see in-session subagents; the handler does not spawn processes.
- **Why not chosen**: Covers only one of the two child kinds, and not portably.

## Agreed Approach

Alternative A. It enforces the rule at the moment of the start, on both hosts, for both child kinds,
inside the handler that already owns session-wide state and denies. Background end signals, the one
host fact not yet confirmed, get a spike as the first implementation task, with the root `turn.end`
reconcile and the maximum age as fallbacks.

## Key Decisions

- The guard lives in the hooked-rules handler (`src/hooked-rules/`), not a new tool; `tool.json` adds
  the `other` tool kind so the subagent tools reach it. Classification reads `event.tool.name`,
  `event.tool.input` and `event.command`; closing needs the additive `launch` and `backgroundIds` fields
  from the hook runtime (`agent-hook-runtime` modified). The telemetry wire contract
  (`contracts/harness-events/`) is not touched.
- Reviews and writers exclude each other both ways: a review reading a tree a writer still changes is
  the #149 failure, so a review also waits for an open writer. The review rule's read-only CLI recipes
  are the reviews; a read-only in-session subagent is a search, unrecorded and never denied, so code
  searches stay free. The review rule's fallback reviewer on the in-session subagent tool is a
  general-purpose (writable) agent and is treated as a writer, which keeps it exclusive too.
- Unknown agent types are writable (conservative); the deny text says how to start a read-only one.
- Shell commands other than the two CLI recipes are not tracked.
- T3 `delegate_task` and other MCP delegation are out of scope (a delegate with `isolation: "worktree"`
  works in another checkout); listed as a follow-up.
- A spec capability `writable-child-guard` holds the new requirements. `hooked-rules-delivery` is not
  modified: "State locations" already places the session file, and its delivery requirements are
  untouched, since rule delivery after a tool matches only shell commands and skills (an `other` call
  triggers nothing in `lib/deliver.mts`).
- The two host facts not yet confirmed (the child id in a background launch result and the end signal of
  a background shell child; whether parallel `Agent` calls in one Claude Code message reach `PreToolUse`
  in order under the session lock) are the first implementation task, a spike with recorded payloads;
  the close rules above name the fallback for each.

## Review mode

Mode: per-artifact
Source: criteria
- Scope (2 or fewer capabilities): holds — new `writable-child-guard`, modified `agent-hook-runtime`
- No breaking spec change: unsure — no requirement is removed, but sessions that start implementers in
  parallel today will be denied, an incompatible change of behaviour by intent
- No migration: holds — new session-file fields are written fresh; no config migration
- Small work (8 or fewer checkboxes): unsure — expected 8 to 10 (spike, classifier, ledger, deny,
  close paths, spec, docs, version bump)
- No sensitive area: fails — it adds a deny on agent tool calls (permissions)

## Decided without you

- Approach A (start/close ledger in hooked-rules) over B and C; the issue's open point decided as the
  per-host read-only tables above.
- Writers and reviews exclude each other; read-only in-session subagents (searches) are untracked.
- Unknown agent types count as writable.
- T3 `delegate_task` left out of scope; Claude Code `Agent` with `isolation: "worktree"` is not a child.
- From a subagent context only that context's own entries count, so a writer may start a helper.
- Agent definition lookup: project before user files; unreadable or unknown means writable.
- Additive handler-interface fields `launch` and `backgroundIds` in the hook runtime (policy: additive
  contract extension, decide and list in the PR); no telemetry wire change.
- Without a mid-turn completion signal, a background review closes at the next root turn end (known
  limit).
- Maximum age of an open entry: a fixed 3 hours, no config key.
- Review mode `per-artifact` by criteria.

- Review of proposal: reviewer claude-opus-5-5 (session's own model, no run mark), 5 rounds, clean.
  Fixed: background close path (additive `launch` and `backgroundIds` event fields), worktree-isolated
  agents not children, agent-definition lookup order, nested starts keyed by starter, spike risks,
  review/writer symmetry, resume clearing, id-less fallback.
- Review of design: reviewer claude-opus-5-5 (session's own model), 4 rounds, clean. Fixed: id-less
  subagent close dropped, maximum age made a constant (no config key), session-start clearing limited
  to Claude Code, OpenCode identity fallback, guard entry points, id match spike item, missing
  `backgroundIds` closes nothing, multi-child shell calls, separator-keeping split, `parseSession`
  keeps `children`.
- Review of specs: reviewer claude-opus-5-5 (session's own model), 4 rounds, clean. Fixed: `&`
  backgrounded children always denied, root-list close limited to root-started entries, OpenCode
  `launch.background` from lifecycle state, subagent-started id-less and shell entries close at the
  starter's turn end, redirection `&`, exact deny texts and time formats. Rejected: "tasks.md missing"
  (written at the next step).
- Review of tasks: reviewer claude-opus-5-5 (session's own model), 2 rounds, clean. Fixed: start
  without a call id allowed unrecorded, root turn end closes root-started foreground entries,
  `backgroundIds` only on `Stop`, fixtures under new names, `childClose` placement, deny `<tool>`.
- Spike scope narrowed from recorded fixtures: Claude Code `async_launched` `agentId` equals the
  `background_tasks` id and the `SubagentStop` `agent_id`; OpenCode tool `subagent`, input `agent`,
  child id `result.metadata.sessionID`.
- Review of plan: reviewer claude-opus-5-5 (session's own model), 2 rounds, clean. Fixed: session
  lock use and `null` results fail open, OpenCode `launch` in the `toolEvent` wrapper with `noteLaunch`
  widened to `task`, `shell` field in D4, `backgroundIds` on root turn ends only, host-missing spike
  path; lows: test commands, a `w2` turn-end test, `childClose` order.
- Reviewer: fable for this review (owner instruction: "Review with Fable. Max 5 times.") — one review
  of all planning artifacts, also asking whether they agree with each other.
- Fable review round 1 (1 critical, 5 high, 5 low): `finishedIds` completion notices on `prompt`
  (additive runtime field; no hook seeing a background completion mid-turn now stops the spike),
  undo after a gate deny, `MIN_RUNTIME` raised and a missing `launch` keeps entries open, a starter's
  turn end closes all its entries, `ended` list for late launch results, gate-pattern command
  positions and heredocs, continuations through `known`, unlocked close peeks, `isolation: "remote"`,
  `web-fetch` a search, maximum age 3 hours. Listed as known limits: a Bash-keeping read-only
  subagent starting a writer, a foreground `Bash` the host backgrounds on timeout.
- Fable review round 2 (0 critical, 3 high, 4 low): root-started background children no longer close
  at their own turn end (the verify gate can block it), only by host reports; task-output read closes
  a background shell review mid-turn (rule 4b); continuations made consistent (foreground ids and
  launch names in `known`, continued entries ignore their own `tool.after`, target leaves `ended`);
  spike covers a review ending while the root is busy and blocked child turn ends; quoted
  assignments as one word; plan updated for `finishedIds` and limits.
- Fable review round 3 (0 critical, 3 high, 4 low): OpenCode children count as running while they
  settle (idle but their turn end not yet dispatched unblocked), for `backgroundIds`, `launch` and
  `finishedIds`; continuations close by the spike's sync/async result or are not recorded; plan types
  synced (`KnownChild` with names, `continued`); messages to a running child are not starts; rule 4b
  covers agents; lock peeks listed; spike covers blocked OpenCode children and continuations.
- Fable review round 4 (0 critical, 3 high, 6 low; first attempt failed on a usage limit and was
  retried): OpenCode withheld completion ids are delivered on the root's next event once the child
  settles, with settling's end defined and an OpenCode stop branch; settling scenarios fixed; root
  turn ends close only entries started before the turn end was received; `ended` records `by`;
  `ChildEntry.name` for id-less continuations; a known continuation target wins; listed limits for
  blockable subagent turn ends and refused starts.
- Fable review round 5 (0 critical, 3 high, 4 low), all fixed by me: settled OpenCode ids repeat on
  every root event until the next root turn end and the guard applies `finishedIds` on any event;
  a resumed child discards its withheld id; `background` stays running-only (settling children only in
  `backgroundIds`); failed launches are not background; stale `finishedIds` wording aligned; docs list
  all six limits.
- Fable review result: 5 rounds (owner's cap), every critical and high finding of the last round fixed
  by me, none open. Check round not run: the owner limited the review to five Fable runs ("Max 5
  times"); the round-5 fixes are unchecked.
- Reviewer: fable for this review, rounds until clean (owner instruction: "Keep reviewing until you
  get an approval") — replaces the five-round cap; the review continues from round 6.
- Fable review round 6 (0 critical, 2 high, 4 low): continued children are not closed by a repeated
  older notice (`ended.at`, delivery dropped on restart or continuation); a launch result built while
  settling queues its own id; settling state placed in `State`; `MIN_RUNTIME` jump documented and
  tested; stale task text aligned; a block without resume stays settling on purpose.
- Fable review round 7 (0 critical, 1 high, 4 low): the guard-side "old notice" rule removed (it
  contradicted clearing `ended`; the adapter's drops already prevent stale repeats), `at` dropped from
  `ended`; withheld ids survive a resume; settling ends in a `finally` of `turnEnd`; top-level-only
  segment split; `compact` skipped on purpose; plan text aligned.
- Fable review round 8 (0 critical, 2 high, 3 low): the reviewer's turn end was blocked by this
  repo's verify gate on flaky tests (#149), so only its summary survived; the minors were lost. Fixed:
  the fail-open notice moves to the start's `tool.after` (only `deny` is accepted at `tool.before`);
  segments split at every depth with a child's words running to its group's end.
- Fable review round 9 (0 critical, 2 high, 5 low): the `tool.after` notice only for a
  reclassified writer or review start that succeeded; a deny names how to clear a background child
  that already finished (task-output read); group backgrounding; known limits for masked `-c`/`eval`
  strings, `case` arms and OpenCode `explore`; the failed-call notice loss accepted; cost wording.
  Rejected: a MODIFIED delta for "Plain read with the rules handler installed" (it still holds).
- Fable review round 10 (0 critical, 2 high, 7 low): rule 4b closes on any terminal status and on the
  task-stop tool; closing an entry cascades to the entries its child started; OpenCode failed or
  interrupted children end settling; MODIFIED delta for "Claude Code skips tool calls no handler
  needs" (hooked-rules tools now include `other`); spike lists synced; `.opencode/agents/` read too;
  fail-closed gate deny added to the refused-start limit; deny way-out text in the plan constants.
- Fable review round 11: 0 critical, 0 high, 7 low — clean. The lows were fixed after it (OpenCode
  failed-child scenario and test, transitive cascade and the id-less failed-call limit,
  `.opencode/agents/` in the spec and tests, `known`/`ended` in "Open child entries", `applyFinished`
  placement, `tasks.md` 4.2 split by function); `openspec validate --strict` length warnings left as
  they are (non-strict validation passes).
- Fable review result: 11 rounds (5 under the first cap, 6 more under "until approval"; round 4
  retried once after a usage limit; round 8's minors lost when the verify gate blocked the reviewer's
  turn end), outcome `clean`.
- Requirement length (owner asked to fix before apply): both spec deltas split into `Requirement: X`
  and `Requirement: X: <part>` requirements, every sentence and scenario kept, a scenario added where a
  part had none; `openspec validate --strict` now passes with no warnings. Tasks and plan name the
  parts.
- Reviewer: fable for a confirming review of everything changed since round 11, rounds until clean
  (owner instruction: "Do 1 and 2").
- Fable review round 12 (confirming, after the round-11 lows and the requirement split): 0 critical,
  0 high, 5 low — clean; the split lost nothing. Lows fixed: restart keeps a withheld id (wording and
  a test), `KnownChild.callId` for the cascade, the deny names the entry that causes the denial,
  `applyFinished` failures silent with the notice's reason texts listed, stale "completed" and extra
  session reads aligned.

- Apply, spike stop (D7): asked the owner after Task 1. Question A: on OpenCode a blocked child's
  resume reached it after the root's next turn end. Owner: "Accept, list limit" — no design change; a
  headless run that exits first leaves the entry unused; listed in design Risks and the docs. Question
  B: Claude Code sends an interim `<task-notification>` (`<status>completed</status>`, summary "is
  waiting on its own background work") for an agent that later resumes. Owner: "Keep entry open" — the
  adapter puts that id in a new additive `waitingIds` field, the guard marks the entry waiting, rule 3
  skips it, it closes at the final notice, `TaskStop`, the cascade or the age limit.
- Apply, spike outcomes folded into the artifacts (decided by the D7 branches; policy: assumption
  contradicted, obvious fix inside scope; additive contract extension for `waitingIds`): Claude Code
  2.1.332 has no task-output tool, so rule 4b is `TaskStop` only and the deny text's way-out sentence
  is dropped; `Agent` has no `name` input and `SendMessage` cannot reach a launch name, so `known`
  keeps no name and continuations match by id; OpenCode continues a child with the `subagent` tool
  and input `sessionID`; continuations are asynchronous on both hosts, so a continued entry is a
  background entry; OpenCode's `<background-result>` never reaches the prompt hook, so the adapter
  reads the root's `session.inbox.enqueued` subagent item; a subagent's background children outlive
  it, so rule 3a closes only its shell and id-less entries (its background shells closing early is a
  listed limit); Claude Code spike fixtures live in `tests/support/fixtures/claude-spike/` until Task 2
  moves the ones it tests.

- Apply reviews: no run mark and no owner reviewer instruction for apply (the Fable instructions were
  limited to their planning reviews), so every task review and the whole-branch review ran on the
  session's model as a separate read-only child: `claude -p --model claude-opus-5-5 --effort low
  --permission-mode plan`. Task reviews 1-7 each approved with 0 critical and 0 high; whole-branch
  review: round 1 0/0/5, one low fixed (cap of OpenCode pending finished ids per root, 965b2f2a), round 2
  0/0/2; loop ended at round 2 of 5.
- Apply, rulings: Task 3 adds `KnownChild` before Task 4 (plan order); a missing `ctx.receivedAt`
  compares rules 3/3b against the current time; implementers ran `pnpm run harness:update` and
  committed generated assets in each task (the verify gate's vendored test needs them in sync);
  merged origin/main once (1da99b40) before the handler tasks, so hooked-rules goes 0.9.0 -> 0.10.0 and
  `MIN_RUNTIME` is hook-runtime 0.8.0; `ended` records every subagent turn end (a turn end before its
  launch result has no id in `known` yet; capped at 32); a corrupt child list still makes the whole
  session file corrupt (spec "Open child entries: validation"); the deny text's local clock time
  stays (spec `<hh:mm:ss>`); an evicted pending id past the cap of 32 is never delivered.
- Apply, parked low findings (not fixed): heredoc `<<EOF`/`<<-EOF` forms untested; `opencode … run`
  matched in any argument position (errs to writer); `disallowedTools` entries with `(…)` not
  normalized (errs to writer); `readKnown` accepts empty ids (never matched); `withNotice` deny/block
  branches untested and unreachable; docs number the close rules 1-6 unlike the spec's 1-6 with
  3a/3b/4b; the outer OpenCode pending map keeps one entry per root session.

- Head review: round 1 by a separate read-only `claude -p --model claude-opus-5-5 --effort low
  --permission-mode plan` child, 0 critical, 0 high, 2 low, outcome clean. Low findings not fixed:
  `applyFinished` returns early with no open entries and so records no `ended` item (safe because a
  start is recorded at `tool.before` before any notice); the interim-notice check matches the host's
  summary wording exactly (pinned by the adapter test on the recorded fixture; a host rewording would
  close a waiting entry early).

## Open Questions

- None: the spike answered both (spike.md); the owner decided A and B (Decided without you).
