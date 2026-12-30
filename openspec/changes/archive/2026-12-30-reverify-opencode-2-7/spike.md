# Spike: the OpenCode adapter on OpenCode 2.7.0

Run on 2026-12-30 with the released `opencode-linux-x64.tar.gz` of v2.7.0 (checksum checked against the
release), in a scratch home and a scratch repository, never on this machine's own OpenCode (2.6.7). The
model was a scripted local server, so each tool call and its order were chosen by the probe; no real
model and no account took part. The plugin under test was the pinned `.agents/harness/hook-runtime`,
whose OpenCode adapter code is the current source (the mismatch below was reproduced on a build of this
branch's source too), with a handler that logs every event and answers with
a deny, a context or a block, and a second plugin that logs the raw hooks and events.

`probe/` holds the scripts. `probe/setup.sh` builds the scratch repository and starts both servers,
`probe/drive.mjs <scenario>...` runs scenarios and prints one timeline of host events (`E`) and handler
events (`H`), and `probe/api.mjs` writes the Code Mode scripts.

## Requirements the adapter declares

| Requirement | Observed on 2.7.0 |
|---|---|
| `deny-tool-call` | A deny failed the `shell` and the `execute` call with its text; no `execute.after` followed. |
| `identify-tool-calls` | Same call id before and after; `ok` false for `exit 3`, true for `echo ok`. |
| `context-after-tool` | The text reached the model after `read`, `write`, `edit` and others. |
| `context-on-prompt`, `context-at-session-start` | Each text was in the system prompt of the first request. |
| `block-turn-end` | Root and child: the block text resumed the session, which ran a second round. |
| `report-compaction` | `compact` was dispatched at `session.compaction.started`. |
| `redeliver-after-compaction` | `session.start` with `afterCompact: true`, and its text reached the model. |
| `identify-subagents` | A child's events carry the root's session id and the child's id as `agentId`. |
| `track-background-work` | Holds, except for a child that waits for its own background work (below). |

Tool kinds: `shell`, `read`, `write`, `edit`, `glob`, `grep`, `skill` and `patch` (offered to a GPT model
id) keep their names, input fields and kinds. There is no `webfetch` tool; it was kind `other` before.

## Code Mode

- One `execute` call is one `tool.before` and one `tool.after` of kind `other`. `input.code` is the
  script's source. A deny at `tool.before` runs none of it: the denied script's request never reached
  the server it named.
- A `fetch()`, to `http://` or to `opencode:///api/...`, fires no tool hook of its own. After the call the
  raw hook's `result.metadata.toolCalls` lists each one: `{tool: "fetch", status, input: {method, url}}`.
- A catalog tool called in a script does fire its own hooks, as `opencode_worktree_list` did, inside the
  `execute` pair; its kind is `other`.
- With `webfetch: deny` a web fetch fails in the script with `Permission denied: webfetch`, and with
  `opencode_api: deny` an API request fails with `Permission denied: opencode_api`; each leaves the other
  working. With `execute: deny` the tool is not offered, and the catalog tools are offered as direct
  tools instead.
- `opencode:///` exposes a chosen subset of routes. Refused: `POST /api/shell`, `/api/pty`,
  `/api/session/{id}/shell` and `PUT /api/config`. Accepted: listing sessions and jobs, `POST /api/session`,
  `/api/session/{id}/prompt` and `/api/session/{id}/compact`.
- The probe's config set `permission: "allow"`, which also covered the `plan` agent, so the release
  note's default deny for `plan` was not seen and is not claimed here.

## Subagents and background work

`experimental.job.updated` reports each background job. It has no `data.sessionID`. For a subagent:

```json
{"type":"experimental.job.updated","data":{"info":{"kind":"subagent","id":"ses_CHILD","sessionID":"ses_ROOT","status":"running","title":"d","time":{"started":1798601752157},"childSessionID":"ses_CHILD","agent":"General","description":"d"}}}
{"type":"experimental.job.updated","data":{"info":{"kind":"subagent","id":"ses_CHILD","sessionID":"ses_ROOT","status":"completed","title":"d","time":{"started":1798601752157,"completed":1798601752494},"childSessionID":"ses_CHILD","agent":"General","description":"d"}}}
```

`status` is one of `running`, `completed`, `error`, `cancelled` (the server's own OpenAPI document).

**The mismatch.** A child that starts a background shell and ends its round goes idle while the shell
runs. OpenCode sends the root no notice yet; when the shell ends the child runs again, and only then does
the root get one notice. The adapter counted the child as finished in between (ms from the start):

| ms | event |
|---|---|
| 354 | subagent job of the child `running` |
| 678 | child `session.execution.succeeded`; its turn end finishes with no block |
| 2136 | root `session.execution.succeeded` (a second prompt) |
| 2142 | root `turn.end` with `background: 0, backgroundIds: []`, although the child will run again |
| 4552 | the shell's notice reaches the child, which runs again until 4677 |
| 4685 | root notice for the child; 4686 job `completed` |
| 4806 | root `turn.end` with `finishedIds: [child]` |

`writable-child-guard` closes a root's open child at a root `turn.end` that does not list it, so a second
writer could start while the first is still to resume.

The job's status against the other cases:

| Case | Order observed |
|---|---|
| Plain child | `running` before the launch result; notice, then `completed`, usually 1 ms apart, up to about 50 ms under load |
| Child waits on a background shell, or on its own subagent | `running` for the whole wait; notice, then `completed` |
| Child with a `persistent: true` shell | notice and `completed` at the child's first idle; the shell does not hold it |
| Child blocked at its turn end | `completed` at the first idle, no job during the resumed round |
| Resumed child, or a child prompted directly, that starts a background shell | a new `running` just before its `session.execution.succeeded`, then notice and `completed` as above |
| Finished child continued by the root | `running` before the launch result, before the child's `session.execution.started`; the adapter gave `launch.background: false`. The plugin receives that `running` after its `tool.after` hook has run |
| Running child interrupted | `cancelled`, then `session.execution.interrupted`, then the notice |
| Waiting child interrupted (`POST /api/session/{id}/interrupt`) | accepted, but no event followed: the job stayed `running`, the shell ended, and the child ran again and reported as in the second row |
| Waiting child's job cancelled | notice (`state: "cancelled"`), then `cancelled`; no execution event of the child |

A child interrupted while it runs, after it started a background shell, is reported `cancelled` with a
notice; when the shell ends OpenCode runs it once more and sends a second notice, with no new `running`
job in between. The adapter follows the host there: the child is finished at the first notice, and its
restart and second notice are handled as today.

Not observed: a child whose execution fails.

## Compaction

A manual compaction of the root, once with a running and once with a waiting child, ended with
`session.compaction.ended`. The checkpoint in the session's context carries
`metadata.subagents: [{id, agent, title, status: "running"}]`, for the waiting child too. The adapter's
record lives in the plugin and is not touched by a compaction: with a running child the root's turn ends
after it listed the child as before, and in both runs the notice still produced `finishedIds`. The waiting
child was missing from `backgroundIds` before and after the compaction alike, which is the mismatch above.

## After the fix

The same probe on OpenCode 2.7.0 with the built runtime, the scenarios run one at a time. The first run
(ten in parallel after `blockedChildThenBackground`) found that a continued child still launched with
`background: false`: the adapter got the child's `running` job after its `tool.after` hook had run, in 3 of
3 runs. The `tool.before` of a continuing call now drops the child's `idle` mark, and the runs below are
from that build. The parallel run also delayed the server enough that fixed waits ended scenarios early.

Each row lists the root's turn ends in order. "listed" is `backgroundIds: [child]` with no `finishedIds`;
"done" is `finishedIds: [child]` with `backgroundIds: []`; "empty" is `backgroundIds: []` alone.

| Scenario | Launch | Root turn ends |
|---|---|---|
| `blockedChildThenBackground` | `background: true` | listed (child running), listed (child waiting), done |
| `secondTurnWhileWaiting` | `true` | listed, listed (child waiting), done |
| `interruptWaitingChild` | `true` | listed, listed, done |
| `interruptRunningChild` | `true` | listed, done, empty |
| `cancelWaitingJob` | `true` | listed, done, empty |
| `directPromptToFinishedChild` | `true` | done, listed (child prompted directly), done |
| `continueFinishedChildWithBackground` | `true`, continued `true` | done, listed, listed, done |
| `persistentChild` | `true` | listed, done, empty |
| `nested` | `true` | listed, done |
| `compactWhileChildWaits` | `true` | listed, listed, listed, done |
| `compactWhileChildRuns` | `true` | listed, listed, listed, done |
