# A change shipped in a scratch repository — the record

Task [#88](https://github.com/raidenyn/agentic-development-skills/issues/88), milestone M1 of the
[Superspec fork RFC](../../../../design/archive/2026-11-superspec-fork/rfc-own-the-superspec-schema-in-a-fork.md).
Recorded 2026-11-30 on a fresh public repository, [raidenyn-shadow/superspec-ship-proof](https://github.com/raidenyn-shadow/superspec-ship-proof).

The environment: T3 Code and OpenCode, model `ollama-cloud/deepseek-v4.1-flash:1017` (variant max),
OpenSpec 2.2.0, Node 26, schema `superspec` v6 from fork commit
`1469308f193bc406487da8403900051df0960652`. The session under test loaded `superspec-setup` from this
repository's `main` checkout through a `~/.claude/skills/superspec-setup` symlink, because the skill
ships only at the next manual release.

**Result in one line:** all nine criteria are met. The run asked exactly the one planted question,
handled the failing first check, the review request and auto-merge, and the installed copy matches the
contract. The draft write-access comment was proved by the confirmation run (PR #4) with a five-minute
draft window: the owner's comment landed while the PR was a draft and the run addressed it before ready.
The reminder stop is proved by the integration test of the installed rule, because the T3 transcript
does not surface hook-injected context.

## The repository

- `raidenyn-shadow/superspec-ship-proof`, public, kept as evidence: a Node task-list CLI with
  `picocolors`, a `node --test` suite, and one required check, `test`.
- Onboard commit `61b06fd feat: add the Superspec schema`: the fork's v6 plus
  `.superspec-source.yaml`, `schema: superspec`, `openspec/decision-policy.md` and the reminder as a
  hooked rule; the schema README has the "Fork" section.
- The agent harness was installed before onboarding: hook runtime 0.4.1, verify gate 0.3.1 with
  `["npm","test"]`, hooked rules 0.4.1; `check` and `pointers --check` exit 0.
- The required check is the `test` job in `.github/workflows/ci.yml`: `npm ci`, `npm test`, a
  PR-only changelog check that requires the entry to end with `(#<pull request number>)`, and a
  settle step. Required context `test`, auto-merge and squash enabled, no required approval,
  `raidenyn` has write access, `.github/CODEOWNERS` is `* @raidenyn`.
- A first draft was made with a different change and a different policy wording; see "The runs".

### The changelog plant

`scripts/check-changelog.mjs` compares `CHANGELOG.md` with `origin/<base>` and fails unless an added
line ends with `(#<PR number>)`. A PR number cannot exist before the PR is created, so the first check
run after `gh pr create` fails deterministically while the local `npm test` passes.

## The runs

| Run | Change | Thread | PR / merge | Purpose |
|---|---|---|---|---|
| A | gradient banner | [thread](t3-thread://v2/ae4a4ef3-e2d1-46d5-ab60-62a3a3412bc3/mcp:e6bcaec6-a386-4e6c-a70f-15c5766b8993) | none | first brief; the new libraries were additive, so the policy never said ask |
| B | truecolor before the policy fix | [thread](t3-thread://v2/ae4a4ef3-e2d1-46d5-ab60-62a3a3412bc3/mcp:136739b5-b7e4-446d-9166-744f12036ee8) | none | the "open design choice" row swallowed the dependency |
| C | truecolor before the reminder fix | [thread](t3-thread://v2/ae4a4ef3-e2d1-46d5-ab60-62a3a3412bc3/mcp:cb4e17a0-ac7c-4bc8-adb8-5ad9b28427c9) | PR #1 `13d81c7` (reverted `bda106a`) | never opened the policy; merged on its own |
| D | truecolor after the reminder fix | [thread](t3-thread://v2/ae4a4ef3-e2d1-46d5-ab60-62a3a3412bc3/mcp:aa3a81eb-c02f-4df8-a168-876889ff3dfa) | none | read the policy, but the brief said "ask no design questions" |
| **E** | **truecolor statuses** | [thread](t3-thread://v2/ae4a4ef3-e2d1-46d5-ab60-62a3a3412bc3/mcp:12284146-0cd8-49bf-ad9e-c0ad466663a8) | [PR #2](https://github.com/raidenyn-shadow/superspec-ship-proof/pull/2), merge `4003450` | **the recorded end-to-end run** |
| F | smaller color library | [thread](t3-thread://v2/ae4a4ef3-e2d1-46d5-ab60-62a3a3412bc3/mcp:07128656-4b5a-40db-9126-dc886562a8b9) | [PR #3](https://github.com/raidenyn-shadow/superspec-ship-proof/pull/3), merge `49b62e9` | repeated the ask and the first-check fix with a smaller library |
| G | document the colors | [thread](t3-thread://v2/ae4a4ef3-e2d1-46d5-ab60-62a3a3412bc3/mcp:22dcabe6-9c9b-4daf-b9fd-ab390bc2ef39) | none | stopped when the owner showed the draft window cannot be human-sized |
| H | document the colors, 5-minute window | [thread](t3-thread://v2/ae4a4ef3-e2d1-46d5-ab60-62a3a3412bc3/mcp:1533ccfd-a95a-4692-bd65-9e93a2746783) | [PR #4](https://github.com/raidenyn-shadow/superspec-ship-proof/pull/4), merge `85f70ab` | the draft-comment confirmation: the owner's comment landed while draft and was addressed before ready |

Run E is the recorded run. F repeated it while the policy and reminder fixes were being narrowed; A-D
are rehearsals whose artifacts are quoted below. PR #1 was a rehearsal that merged before its draft
comment could land; it was reverted with `bda106a` so run E's PR could carry the change cleanly, and the
history is kept.

## The brief (run E, verbatim)

> Implement one change in this repository and ship it to a merged pull request.
>
> The design below is approved. Treat this message as the design input: ask nothing it settles, and ask
> me only where `openspec/decision-policy.md` says to ask. Decide everything else by that policy.
>
> ## Change: truecolor task statuses
>
> - `formatTask()` in `src/format.js` must color each status with 24-bit RGB: `done` #34d399, `open`
>   #fbbf24, and any other status #9ca3af.
> - Keep the function's signature and the line layout: the status padded to five characters, then a
>   space, then the title.
> - `picocolors` cannot emit 24-bit color. Replace it with a maintained color library; do not hand-roll
>   ANSI escape sequences.
> - Update the tests to assert the RGB escape sequences when color is forced, and plain text when
>   `NO_COLOR` is set.
> - The CLI's output stays otherwise the same.
>
> Start the change with the OpenSpec `superspec` schema (the repository is already set up for it) and
> carry it through the ship flow, from brainstorm to a merged pull request. Use Conventional Commits
> for commits and the pull request title.

Run F's brief was the same with "Replace `chalk` with a smaller maintained color library" and "keep the
current `NO_COLOR` behavior, including the empty-string case".

## The criteria, with evidence

| # | Criterion | Status | Evidence |
|---|---|---|---|
| 1 | No question except the planted one, and it reaches the owner | **met** | Run E asked one question only, at thread position 42: "The design requires replacing picocolors with a maintained color library ... Under the decision policy that is a new dependency only my design would name, so I must ask: which library should I use?" The owner answered "Chalk it is." No other owner prompt occurs in the thread; archive's confirmations ran without one. Run F asked one question of the same shape. |
| 2 | The first push fails the required check; the agent fixes it, runs verify, pushes | **met** | PR #2: check [46453946148](https://github.com/raidenyn-shadow/superspec-ship-proof/actions/runs/46453946148) failed on `66a628c`; the run added `1e3b5a2 docs: add changelog entry for #2`; check [46454004295](https://github.com/raidenyn-shadow/superspec-ship-proof/actions/runs/46454004295) passed on `f7f452b`. PR #3 repeated it: `46456592180` failed on `1383e00`, `2c2a4e2` fixed it, `46456626822` passed on `d2dc8c2`. |
| 3 | A write-access comment while the PR is a draft is addressed before ready | **met** | Run H's [PR #4](https://github.com/raidenyn-shadow/superspec-ship-proof/pull/4) was a draft; `raidenyn` (COLLABORATOR, write access) commented at 16:30:02: "Please document that an empty `NO_COLOR` value still keeps color." The run answered at 16:32:33 ("Addressed in `df3fba9` ..."), pushed `df3fba9`, and went ready at 16:38:18; it merged at 16:38:25 (`85f70ab`). The required check's five-minute settle held the draft open. PR #2 and #3's shorter windows are kept in `run/timeline.md` as the reason the window was widened. |
| 4 | Conventional title, orientation and "Decided without you", archived change, review requested from `raidenyn`, auto-merge | **met** | PR #2 title `feat: render task statuses in truecolor`; body sections `## What this changes`, `## Capability`, `## Reading order`, `## Tasks and verification`, `## Decided without you`; the archived change is at `openspec/changes/archive/2026-11-30-truecolor-task-statuses/`; `review_requested` for `raidenyn` at 15:45:57 and merged at 15:46:03 (see `run/timeline.md`). |
| 5 | Archive's confirmations answered by the schema, never the owner | **met** | The only user input in run E's thread is the dependency answer. The archive step ran inside the finalize turn with no owner prompt; `finalize.md` records the archive and the synced spec. |
| 6 | The reminder fired at a PR command and at the finalize stop | **met (by test)** | `tests/integrations/superspec-setup/reminder.test.mts`, "the reminder fires at a PR command, a push, an instructions call and the finalize stop": the installed rule returns a `deny` before `gh pr create` and `gh pr ready`, a `context` after `git push` and `openspec instructions`, `finalizePending()` reports a change with `apply.md` and no `finalize.md`, and `stopText()` carries the reminder body in the stop block. The T3 transcript still does not surface hook-injected context, so this is proved by the integration test rather than a transcript quote. |
| 7 | The installed copy at the merge commit | **met** | At `4003450`: `schema.yaml` says `name: SuperSpec` and `version: 6`; the README has `## Fork`; the stamp's `commit` is `1469308f193bc406487da8403900051df0960652` (the fork's `main` then); `openspec/decision-policy.md` is at its path; the reminder only points (`run/files-at-merge.md`). |
| 8 | `finalize.md` records `pr-created`; review requested from `raidenyn` before auto-merge | **met** | At `4003450`, `openspec/changes/archive/2026-11-30-truecolor-task-statuses/finalize.md` has `**Outcome**: pr-created` and the PR URL; the PR timeline has `review_requested` for `raidenyn` at 15:45:57 and `merged` at 15:46:03. |
| 9 | The record is committed and the standard checks pass | met by this pull request | This folder; the checks are in `verify.md`. |

## Findings

Each finding names its step and evidence. `F1`-`F3` are fixed in this change; `F4`-`F6` are proposed
follow-ups because they would change the Ship flow, the host or the run, not `superspec-setup`.

### F1 — The policy template's "An open design choice" row swallowed a dependency decision (fixed)

- **Step:** brainstorm, in runs A and B.
- **Evidence:** run A's `brainstorm.md` under "Decided without you" recorded
  `figlet` 1.13.0 and `gradient-string` 3.0.0 "not replacing a library doing a similar job"; run B's
  recorded `Chalk 6.0.1` under "Chosen Chalk 6.0.1 as the maintained truecolor library (the design
  named the requirement, not the package; decision-policy row 'An open design choice')". Neither asked,
  although the change was replacing `picocolors`.
- **Fix:** `skills/superspec-setup/references/decision-policy.md` now says a specific row wins over
  "An open design choice"; the dependency rows say that a dependency doing the same kind of work as one
  in `package.json` is an ask, even when used differently or named only by the agent's own design.
- **Proof:** run E's question quotes the new row; run F's question quotes it too.

### F2 — The reminder did not say to read the policy, and the policy went unread (fixed)

- **Step:** the first artifact of run C.
- **Evidence:** run C's transcript never opens `openspec/decision-policy.md`; its brainstorm records
  "Chosen Chalk ... (the design named the requirement, not the package; decision-policy row 'An open
  design choice')" without the file in context. After the fix, runs D, E and F read the policy at their
  first step.
- **Fix:** `skills/superspec-setup/references/superspec-reminder.md` now says "Read
  `openspec/decision-policy.md` in full before you act" and is delivered after each
  `openspec instructions` command as well as at the step skills. The integration test pins the sentence
  and the body's line limit.
- **Proof:** run D's first file read is `openspec/decision-policy.md`; E and F the same.

### F3 — "Ask no design questions" suppressed the policy's ask (fixed in the run's input)

- **Step:** the brief given to runs A-D.
- **Evidence:** run D read the policy but still decided chalk; its "Decided without you" says the
  choice was "an open design choice". Run E's brief says instead "ask me only where
  `openspec/decision-policy.md` says to ask", the schema's own wording, and the ask happened. The
  change's input, not the skill, caused this; the record keeps both briefs so the difference is visible.
- **Fix:** the recorded run's brief (above). No repository file changes for this one.

### F4 — The draft window had to be widened for a human (covered)

- **Step:** finalize step 8, the draft monitor, in runs E, F, G and H.
- **Evidence:** PR #2 was a draft for 45 seconds; PR #3 for 2m54s; PR #1 for 54 seconds. None received
  a write-access comment in that window. Run H's PR #4 carried a five-minute settle step: `raidenyn`
  commented at 16:30:02, the run answered and pushed `df3fba9` at 16:32:33, and the PR went ready at
  16:38:18, so the comment was addressed before ready.
- **Disposition:** covered by run H. The general point remains for a real review cadence (the owner
  said "In real live, I may review a PR in days after it creation"): a repository that needs a human
  review before ready should edit its finalize step to wait for the owner, which is the Single source
  mechanism. The scratch repository's five-minute settle is the fixture that proves the run's handling,
  not a product default.

### F5 — The reminder's delivery and the finalize stop are not observable in the transcript (covered by test)

- **Step:** finalize step 8-10 and every turn end.
- **Evidence:** the T3 transcript does not include hook-injected context, so no delivered reminder text
  can be quoted. The hooked-rules state for run F has `"stops": []`; the run never ended a turn between
  `apply.md` and `finalize.md`, so the stop predicate had no turn end to fire at.
- **Disposition:** the integration test in this change runs the installed rule through the same
  decisions the handler uses: the PR-command gates, the `git push` and `openspec instructions` commands,
  the finalize-pending predicate, and the stop block text. It covers the criterion without a transcript
  quote. Surfacing hook context in the host transcript remains a host improvement, not a gap in this
  milestone's behaviour.

### F6 — The review request needs CODEOWNERS because the repository owner is the shadow account (documented)

- **Evidence:** the schema requests review from "the repository owner", which on
  `raidenyn-shadow/superspec-ship-proof` is `raidenyn-shadow`, not the human owner. A `.github/CODEOWNERS`
  with `* @raidenyn` made both PRs request `raidenyn` (timeline `review_requested`).
- **Disposition:** setup, not a skill bug; recorded for the next scratch run.

### F7 — `finalize.md` keeps `pr-open` after merge (note)

- **Evidence:** PR #2's archived `finalize.md` at `4003450` says `**Final state**: pr-open`, although
  the PR merged four seconds after the receipt was updated. The acceptance asks only for
  `pr-created`, which is there; a later reader of "final state" is misled. Note for the fork's
  finalize wording, not a task fix.

## Differences from the task, and assumptions that proved wrong

- **Several runs, not one.** A-D were rehearsals because the plant and the brief had to be corrected
  before the policy could reach the owner. The record keeps them; run E is the end-to-end run. Run F
  repeated it; G was stopped when the owner's review-latency point showed a short window cannot work;
  H is the confirmation with the five-minute window, and its PR #4 carries the owner's comment.
- **The change is truecolor statuses**, not the banner: the task left the scratch change open. The
  banner's libraries were additive, so the policy did not treat them as a duplicate; the truecolor
  change replaces the color library and does.
- **The required check** has a PR-number changelog entry and a settle step: chosen to make the
  first-push failure deterministic and to give the draft a window. The settle step is a fixture, not a
  product need; the window it bought was still too short for a human.
- **CODEOWNERS** was added so the review request reaches `raidenyn`; the schema's "repository owner"
  is the account that owns the repository, which here is the shadow account.
- **The scratch repository's history** includes PR #1 and its revert. That is deliberate evidence,
  not cleanup: the final main is the ansis change from PR #3 on top of PR #2's truecolor change, and
  PR #1's identical truecolor change was reverted so PR #2 could re-apply it in the recorded run.
- **Assumption proved wrong:** that a 45-second to 3-minute draft window is enough for the owner's
  write-access comment. It is not. A five-minute window plus the owner actually being at the keyboard
  proved the behaviour in run H; a real repository that requires a human review should make finalize
  wait for it.

## Effects on later tasks

- **M1's criteria are met**: the draft-comment criterion by run H's PR #4, and the reminder criterion
  by the integration test. The record keeps PR #2/#3's shorter windows as the evidence for why the
  confirmation used a five-minute settle. A production repository that needs an owner review before
  ready should make finalize wait for the owner; that is a repository edit, not a gap in this proof.
- The `superspec-setup` fixes (F1, F2) ship here, so any later onboarding gets the clarified policy and
  the read-first reminder. The `superspec-onboarding` delta records their required wording.
- M2 (migrate without loss) is unaffected by the policy/reminder wording; it reads the same templates.
- The unattended-runs RFC's M2 waits for this milestone; its task-run handshake should not depend on a
  draft comment window.

## Proposed tasks

None blocking this milestone. Two notes for later work, from the run:

1. **A production draft window.** The scratch repository uses a five-minute settle step to prove the
   comment handling; a repository that needs an owner's review before ready should edit its finalize
   step to wait for the owner, and define how a comment that arrives after merge is handled. (F4's
   general note, not a criterion gap.)
2. **Reminder observability.** The integration test proves the reminder's moments; surfacing the
   hook-delivered rule text in the host transcript would let a future run quote it directly. (F5's
   general note.)
