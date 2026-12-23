## Context

The conductor (`modules/execution/src/conductor/`) reads the board on every tick, judges items by the Ready rule and starts, repairs, restarts and settles runs. Marker comments in the issue body gate three of these steps (`keyed` in `items.mts`, `TASK_KEY` and `PLAN_KEY` in `claim.mts`) and tell the kind (`runKind`) and the skill (`runLine`) of an item run. `brainstorm.md` holds the decisions, the evidence and the constraints; this file settles what two implementers could read differently.

## Goals / Non-Goals

**Goals:**
- Start by Status, blockers and the existing guards; run by Phase; take the skill from the board settings.
- Never start a milestone close item as a coding task, during the upgrade included.
- Keep repair able to finish every broken-off claim, and away from issues people manage by hand.

**Non-Goals:**
- Removing task keys and plan markers from the planning skills: they recognise published items by them.
- Reading blockers from issue text or custom board columns. The "Blocked by" relation of GitHub stays the one source.
- Changing "Run thread": it stays the thread's plain id.
- Changing which accounts are trusted.

## Decisions

**D1. The kind is told by Phase, with the plan marker as a fallback.** `runKind(phase, body)` keeps its signature and gives `close` for Phase `Close` or a plan marker on the first line, whatever the Phase; then `planning`, `outline`, `task`. The fallback keeps a plan item that runs at the upgrade an item run in the thread table, the switch, repair and restart, and gives it its `chore` branch. Without it a running close would be switched to the implement model.

**D2. A start needs the Phase, a restart does not.** The fallback of D1 never starts anything: an item with a plan marker whose Phase is not exactly `Close` is held at Start with the reason `phase-not-close`, and the look before the claim refuses it. A restart of such an item is allowed, because it is already a run; its skill is `skill.Close`.

**D3. Skills are settings.** The settings block accepts three optional keys, `skill.Planning`, `skill.Outline` and `skill.Close`, named by the Phase option. `Settings.skill` is `{ planning, outline, close }`, each a string or null, indexed by the item kind. A value must match `[a-z0-9-]+(:[a-z0-9-]+)?` and have at most 128 characters. A line that is present and does not is the gap `not-a-skill:<key>` of the whole board, as for any invalid value; `gapMessage` tells the owner to write one skill name or remove the line, and the list of keys in the unknown-key message gains the three. A missing line is no gap: items of that kind are held with the reason `no-skill`. `runLine` is deleted and no run line is read.

The skill comes from the settings read with the look that claims the item (`readLook`), so the claim facts keep their shape: `item` and `skill`. A restart takes it from the tick's settings.

**D4. One place for the hold.** `admission.mts` gets one function that gives, for an item and the settings, the hold of an item run or null: `phase-not-close` first, then `no-skill`. Start, the look and the notices use it, so they cannot disagree. A restart uses only its `no-skill` part. As today, the hold comes after the trust check, takes no slot, and is one notice to the board thread.

**D5. The key gate is deleted, not replaced.** `keyed`, `ITEM_KEY`, `TASK_KEY` and the check in `restart-read.mts` go. `not-task` stays the reason for an archived item. A board with an open `Ready` issue has not ended (`boardEnded` in `triggers.mts`): otherwise an issue without a milestone would never start once the milestones are closed.

**D6. Traces mark a claim.** An item has traces when "Attempt" or "Run phase" holds a value.
- Claim order: assign, "Attempt", Status, "Run phase", branch. Release order: branch, Status, "Run phase", "Run thread", "Attempt", unassign.
- Repair of an item with an empty "Run thread" and no traces searches no thread. With Status `Ready`, no linked branch and no closing pull request of the same repository it takes the agent off the assignees. Otherwise it reports the item and writes nothing, no notice included.
- Repair of any other item is unchanged. The removal is a guarded write like the others: fresh read, still `Ready`, no traces, no branch or pull request.

Every break in the new orders leaves traces, or an item that is only assigned: `Ready`, or in the Status the owner gave it before the release. The second is only reported; once the owner sets it `Ready`, the next repair takes the agent off. A closing-pull-request list that is cut at its page counts as having one.

Alternative: one notice for an untraced item in work. Rejected: with the new orders it is never the conductor's, so the notice would only disturb people who work on an issue by hand.

**D7. The board sync asks for a blocker.** In `decide`, a Backlog item with an empty blocker list stays in Backlog with the reason `no blocker: a person sets it Ready`. A Ready item without blockers stays Ready. `task-publishing` sets Ready on items it creates, as today, and, when run by hand, on a Backlog item whose last blocker its update removes, by its usual rule: a "Ready to start when" condition still needs a person. In unattended mode it moves no Status of an existing item, as today, and names such an item in its last message.

The follow-up of a close run has no blocker, so the sync would never move it. The owner has just asked for it, so the close run gives it Status Ready instead of Backlog and says so. That is its last write, after every link and the key check, and only on an item that is new, has no Status or is still in Backlog: a conductor may claim it at once. Follow-ups of `task-run` are blocked by the current task and stay as they are.

**D8. The planning side.** `task-publishing` creates the Phase option `Close` and sets it on plan items when it publishes them and when Replace outlines updates them. It writes no run lines and the templates hold none. A leftover run line is no difference. The follow-up of a close run copies no Phase, now because the plan item's Phase would make it a close item. For a person setting up the conductor, `task-publishing` names the three settings lines with its skills; the conductor's side names none.

**D9. The contract.** `contract.json` becomes version 2: each kind names its `phase` (null for a task) and its settings key, `skillPattern` replaces `runLine`, and `taskKey` and `planMarker` stay as lines the planning side writes; `runs` keeps the planning side's skill for each kind. The test runs the conductor's `runKind` on the examples, checks the settings parser accepts the three keys, that the planning templates hold no run line, and that `task-publishing` names the option and the three lines.

**D10. Onboarding.** The keying steps, their commands and their report lines are deleted. Added to the survey, for open items of the board:
- plan items (first line a plan marker) whose Phase is not `Close`. The plan adds the missing option to the Phase field and sets it on them. The option is added with the complete list of existing options and their ids, since GitHub drops options that are left out. A board without a Phase field gets an owner step.
- the skills: for each of the three kinds without a settings line, the skill that the run lines of its open, trusted items name when they all agree, as a proposal the owner must confirm; else a question. A kind the owner names no skill for is left out and reported.
- the items that will start: `Ready`, trusted, not blocked, and not taken or taken only by the agent's assignment, which repair removes. The plan lists them before the owner agrees, in three cases: on an active board, the held items that a new Phase or skill line releases; for the board itself when it is held or new, since activation starts them; and, when the workflow files differ, for every board this server conducts, since one install changes the rules of all of them at once. A list for another board that is not empty needs the owner's answer also when they said to proceed without asking.
- items in work, assigned to the agent, with no traces and no "Run thread": the owner sets them back to `Ready` or takes the agent off.

An active board needs no hold for the upgrade, so "a difference is planned and written without a hold" stays. After the install its tasks go on, its item runs are held with `no-skill` until onboarding writes the skill lines in the next step, and other boards get theirs when they are onboarded. The skill lines are written only after the install, since the earlier version takes them for unknown keys.

**D11. Follow-up of a task without a key.** `task-run` reads the first line of the current task. With a key it numbers the follow-up as today. Without one the follow-up's body starts with the task format, the key steps and the duplicate check are skipped, and the milestone is copied only when the task has one. The plan item to block is looked for only with a key; without one, only the issues that the task already blocks are blocked by the follow-up.

## Risks / Trade-offs

- [Trusted issues in `Ready` start without a key] → the plan lists them for every board of the server before the install, and the owner moves away what should not start.
- [Phase can be changed by anyone who may write to the board, and is not in the issue's edit history] → it only chooses among the skills the owner configured, and Status already has the same exposure; the body stays under the trust check.
- [A new settings key stops an older installed version] → onboarding installs before it writes the settings block, as its steps already do.
- [An item can no longer name its own skill] → accepted by the owner; a board that needs it can use another board.
- [A `Ready` issue a person assigned to the agent is unassigned and then started] → `Ready` asks for that; before, a keyed issue behaved the same.

## Migration Plan

1. Run onboarding of the new release on one board. Its plan lists what will start on every board of the server.
2. After the owner agrees it adds the Phase option and values, installs the files, waits for the restart of the T3 server and writes the skill lines.
3. Run onboarding on each other board of the server for its Phase values and skill lines.

Rollback: remove the three `skill.` lines on every board, then install the earlier release. Items published meanwhile without a run line are held by the earlier version, which says which line to add; hand-written issues are ignored by it again.

The Purpose texts of `board-onboarding` and `board-task-contract` name task keys and the run line; a delta cannot change them, so they are edited by hand when the specs are synced.

## Open Questions

None.
