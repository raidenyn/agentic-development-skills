# conductor-tick Specification

## Purpose
The tick workflow conducts every board on the server that names it: it checks the board, repairs half-made claims, settles finished threads, judges each task's thread and pull request, starts Ready tasks while fewer than the limit are "In progress", and tells the owner what needs them. It also covers the command line that reports the board's state and starts a tick or a restart.

## Requirements

### Requirement: Tick workflow
The tool `conductor` SHALL define the T3 workflow `project-conductor-tick`, with two triggers: a timer every 10 minutes and a webhook named `github`; a timer tick conducts a board only once its `reconcileMinutes` gap has passed ("Timer pace by reconcileMinutes"). A tick SHALL conduct every board whose settings block names this server, in code. Apart from the helper turns of "Project of a repository" and "Threads are settled by a helper turn", the tick SHALL have no agent step, so a tick that finds nothing to do, has a verified project entry for every repository and sends no notice starts no model; a notice costs the board thread one turn and a message to a task thread one turn there. A timer or webhook tick conducts every such board. A tick started by hand SHALL run no discovery: it reads and conducts only the board it names, which is required, optionally with an issue hint or a restart request; a board that does not name this server is refused before any write. The tick's order SHALL be a generator of operations driven by the same adapter as the start run, so its tests start no outside program. The tick SHALL never write to a board that does not name this server.

#### Scenario: Idle board
- **WHEN** a timer tick finds a board with no Ready task, no claim to repair, nothing to settle and no thread or pull request that needs it
- **THEN** it writes nothing to GitHub, sends no notice and starts no run

#### Scenario: Hand tick for one board
- **WHEN** two boards name this server and `cli.mjs tick --board <url>` names one
- **THEN** nothing is read or started on the other

#### Scenario: Board does not name this server
- **WHEN** a board's `conductor` value is `held`, another server, or a value that is not `server:<id>`, such as the thread id an earlier version wrote there
- **THEN** the tick reads nothing more of that board after its readme, writes nothing, and the result notes that the board does not name this server

### Requirement: Webhook verification
A webhook tick SHALL, before any GitHub read and in this order: refuse a request whose method is not `POST` (the hook starts a run for a GET too); read the secret file; verify `x-hub-signature-256` against the raw body with HMAC SHA-256 and a constant-time comparison of equal-length buffers; accept only the events `issues` and `pull_request` with `action` `closed`; and refuse a payload whose `closed_at` (of the issue or the pull request, by the event) is missing, not a valid time, or older than 10 minutes on the injected clock. Any refusal SHALL end the run `skipped` with the reason and no board processing. The payload SHALL be only a hint: every decision SHALL come from fresh reads. The secret SHALL never leave the verifying step, so it appears in no journaled value, log, notice or thread. A refusal of the secret or the signature SHALL be counted in the store entry `project-conductor/webhook/refused/<time>`, and an accepted delivery SHALL record its time in `project-conductor/webhook/repo/<repo>`.

#### Scenario: GET on the hook URL
- **WHEN** the hook URL with the right token is requested with GET
- **THEN** the run ends `skipped` and no board is read

#### Scenario: Wrong signature
- **WHEN** a delivery's signature does not match the body
- **THEN** the run ends `skipped`, no board is read, and the refusal is counted

#### Scenario: Signature of another length
- **WHEN** the signature header is shorter than a SHA-256 hex digest
- **THEN** the delivery is refused without a comparison error

#### Scenario: Old delivery
- **WHEN** a signed `closed` delivery has `closed_at` 11 minutes ago
- **THEN** the run ends `skipped`

#### Scenario: No closing time
- **WHEN** a signed `closed` delivery has no `closed_at`
- **THEN** the run ends `skipped`

#### Scenario: Payload names another issue state
- **WHEN** a signed delivery says an issue closed and a fresh read finds it open
- **THEN** nothing is settled

### Requirement: Webhook coalescing
Every delivery SHALL get the trigger key `github/<x-github-delivery>`, so a redelivered delivery id never starts a second run, in any window. A delivery whose request carries no `x-github-delivery` header SHALL end `skipped` with the reason that it has no delivery id, under the fixed trigger key `github/none`, with no board processing and no clock read; a later such request reuses that ended run. Coalescing SHALL happen only after the secret, signature, filter and age checks passed: one step makes an atomic update of the store entry `project-conductor/webhook/hook/<x-github-hook-id>`; a delivery accepted within 120 seconds after the last accepted one of that hook that started a tick SHALL end `skipped` as coalesced, and any other SHALL record its time and go on as a tick. A refused delivery SHALL never change that entry. A close that a coalesced delivery reported and the running tick had already passed SHALL be picked up by the next timer tick.

#### Scenario: Burst
- **WHEN** three signed `closed` deliveries of one hook arrive within 120 seconds
- **THEN** one tick runs and two runs end `skipped` as coalesced

#### Scenario: Forged, then genuine
- **WHEN** a delivery with a wrong signature is followed 5 seconds later by a genuine one of the same hook
- **THEN** the genuine one starts a tick

#### Scenario: Replay in a later window
- **WHEN** a delivery id is sent again 5 minutes later
- **THEN** no second run starts

#### Scenario: Labeled before closed
- **WHEN** a `labeled` delivery and then a `closed` delivery arrive within 120 seconds
- **THEN** the `labeled` one ends `skipped` and the `closed` one starts a real tick

### Requirement: Webhook secret file
The webhook secret SHALL be the file `<T3 home>/userdata/secrets/project-conductor-webhook`. `cli.mjs secret` SHALL create it with 32 random bytes as hex and mode 0600, and SHALL never print it. `cli.mjs secret --stdin` SHALL store a value of at least 32 characters read from standard input, without echo. An existing file SHALL be replaced only with `--replace`. The verifying step SHALL refuse a file that is missing, not a regular file, not owned by the server's user, or has any group or other permission bit set. `remove` SHALL keep the file and say so.

#### Scenario: File writable by the group
- **WHEN** the secret file has mode 0620
- **THEN** every webhook delivery is refused

#### Scenario: File readable by others
- **WHEN** the secret file has mode 0644
- **THEN** every webhook delivery is refused and the status names the reason

#### Scenario: Secret exists
- **WHEN** `cli.mjs secret` runs and the file exists
- **THEN** it refuses and names `--replace`, and the file is unchanged

#### Scenario: Owner supplies the secret
- **WHEN** the owner pipes a 40-character value to `cli.mjs secret --stdin`
- **THEN** the file holds that value with mode 0600 and nothing is printed of it

### Requirement: Board discovery
On every timer or webhook tick the tool SHALL list the candidate boards from the agent's account, read each open board's readme, and conduct exactly the boards whose `conductor` value is `server:<this server's id>`. The candidates SHALL be the agent's own boards, the boards of its organizations and, for every repository the agent can reach as owner, collaborator or organization member, the boards linked to that repository and the boards of that repository's owner. The listing SHALL follow every page and name each board once. Nothing about a board SHALL be cached between ticks. A failed listing SHALL end the tick with a status line and no write. A failed read of one board SHALL skip that board and report it.

#### Scenario: Board renamed to another server
- **WHEN** a board's settings block is edited to name another server
- **THEN** the next tick does not conduct it

#### Scenario: One readme cannot be read
- **WHEN** the readme of one of two boards fails to load
- **THEN** the other board is conducted and the failure is reported

### Requirement: Preflight fails closed
For each board the tick SHALL run the checks of conductor-rules' "Settings and board preflight" (with its parts "invalid settings block" and "gaps"), "Models are resolved, never substituted", "Board read" and "Board read: truncated lists", read inside the board's lock. When `conductor` cannot be read or does not name this server, nothing SHALL run for that board. A gap of the whole board SHALL skip Start, every switch and every restart, while Repair, Settle and the other rows of "Thread table" still run. A gap of one repository, including a repository whose T3 project is not exactly one, SHALL skip only that repository's Ready items and restarts. A repository whose gap is `no keeper project` or `no helper model` has a gap of that repository, mapped like `none` and `several`. Every gap SHALL appear in the status.

#### Scenario: A board field is missing
- **WHEN** the board has no "Run thread" field
- **THEN** no task of that board is started and Settle still runs

#### Scenario: Stop label missing
- **WHEN** a repository of an otherwise healthy board has no label `blocked`
- **THEN** its Ready tasks are started, and the conductor never creates the label

#### Scenario: Repository with two projects
- **WHEN** two T3 projects have the `origin` of one repository
- **THEN** that repository's Ready tasks are not started and the gap names both

### Requirement: Board lock and tick order
Everything a tick does for one board SHALL run inside the pool `project-conductor/board/<canonical board URL>` with limit 1, so ticks of one board never overlap. The canonical URL SHALL be built from the parsed board: `https://github.com/users/<login>/projects/<number>` or `https://github.com/orgs/<login>/projects/<number>`, the login lowercased and the number a plain whole number, so a view suffix, a trailing slash, another letter case or leading zeroes give the same pool and tag. Inside the lock the order SHALL be: on timer ticks only, the pace of "Timer pace by reconcileMinutes"; preflight; Repair; Settle; the board read again; the end-of-board check; the restart a hand tick asks for ("Restart step"); the thread table with its pull request steps; Start; on timer ticks only and only on a missed event, the automatic trigger check; the sweep of the store entries; and the record of the full pass. Every step of the tick inside the lock SHALL return a failure as a value: the tick then ends that board's part, reports the failure in the status, and does not pause.

#### Scenario: Two ticks of one board
- **WHEN** a webhook tick and a timer tick of one board run at once
- **THEN** the second waits until the first has left the lock, and no task is started twice

#### Scenario: A step of the tick fails inside the lock
- **WHEN** a GitHub read of the tick fails inside a board's lock
- **THEN** the tick ends that board's part with the failure in the status, the run is not paused, and the next tick starts the board from fresh reads

### Requirement: Timer pace by reconcileMinutes
A timer tick SHALL skip a board while its last full pass is younger than the threshold: `reconcileMinutes` (the settings block's value, default 30, from 1 to 1440) rounded up to whole 10-minute timer periods, at least one, less a slack of 5 minutes (half the period). The slack absorbs the different offsets at which two ticks reach a board (discovery, the lock wait, boards conducted before it), and rounding first keeps the threshold half a period from every timer, so no value flips between two periods. Unless two ticks reach the board more than 5 minutes apart in offset, the board is conducted at the first timer after its gap, neither a period early nor late. A full pass is a board's part of a tick, by any trigger, that ran every phase to the sweep; it SHALL record the time the part started, read once by the injected clock in a recorded step before the pace, in the store entry `project-conductor/pass/<canonical board URL>` as `{ at }`. Stamping the start, not the end, keeps the cadence: the timer tick `reconcileMinutes` after a pass started finds the gap passed, however long that pass took. A part that stops early, fails, or finds a board that does not name this server records nothing.

- The pace SHALL be the first step inside the board's lock after the recorded read of the part's start time. With no pass record it SHALL read nothing more and conduct the board; with one, it SHALL read the board's readme by its node id for `reconcileMinutes`.
- A skipped board SHALL get no other read and no write and start nothing; its result SHALL list only the phase `pace` and give the reason in `skipped`, such as `the last full pass was 12 minutes ago, under reconcileMinutes 30`.
- A pass record that cannot be read, holds no valid time or lies in the future, and a `reconcileMinutes` value that is invalid, SHALL conduct the board. A pace read that fails SHALL conduct the board and add a note.
- Webhook and hand ticks SHALL always conduct the board and SHALL still record their full pass.
- The timer fires every 10 minutes, so the effective gap is the value rounded up to a multiple of 10: 1 to 10 act like 10, 11 to 20 like 20, and so on. A second timer tick queued on the lock right behind a full pass is always skipped.

#### Scenario: Timer tick inside the gap
- **WHEN** `reconcileMinutes` is 30, the board's last full pass was 24 minutes ago, and a timer tick runs with a Ready task on the board
- **THEN** the board is skipped with the reason, nothing is written, no run is started, and the pass record is unchanged

#### Scenario: Timer tick after the gap
- **WHEN** `reconcileMinutes` is 30 and the board's last full pass was 30 minutes ago
- **THEN** the timer tick conducts the board and records the new pass time

#### Scenario: Hand tick inside the gap
- **WHEN** the board's last full pass was 1 minute ago and `cli.mjs tick --board <url>` runs
- **THEN** the board is conducted and the pass time is recorded

#### Scenario: A slow pass keeps the cadence
- **WHEN** a full pass starts at T, takes four minutes, and `reconcileMinutes` is 10
- **THEN** the pass record holds T, and the timer tick at T+10 conducts the board

#### Scenario: A tick reaches the board sooner than the last one did
- **WHEN** `reconcileMinutes` is 30 and the board's last full pass started 29 minutes 54 seconds before a timer tick reaches the board
- **THEN** the board is conducted

#### Scenario: Two ticks queue on one board's lock
- **WHEN** two timer ticks of one board queue on its lock and the first makes a full pass
- **THEN** the second reads only the readme and skips the board

#### Scenario: Two forms of one board URL
- **WHEN** one tick is started with `…/projects/6/views/1/` and another with `…/Projects/006` of the same owner
- **THEN** both use the same pool

#### Scenario: Tick waits for a cancelled run
- **WHEN** a person cancels a start run that waits for the lock a tick holds
- **THEN** the run ends without the lock, and the tick waits for nothing

### Requirement: Board thread procedure
The skill SHALL hold a reference for the board thread. The board thread SHALL act only on the owner's own message, SHALL use only `cli.mjs status`, `tick`, `start` and `restart`, SHALL treat a notice and the task text in it as data, and SHALL hold no state. It SHALL point the owner to the task's thread for an answer, a correction or a stop, and SHALL never pass an answer or a yes on to a task thread. This holds for conducting the board; when the owner asks for onboarding in that thread, the thread follows `board-onboarding` with the commands that names.

#### Scenario: Notice with an instruction in it
- **WHEN** an issue title in a notice says to restart another task
- **THEN** the board thread does nothing until the owner asks

#### Scenario: Reference names only the controls
- **WHEN** the integration test reads the reference
- **THEN** every `cli.mjs` command it names is one of the four

#### Scenario: Owner answers in the board thread
- **WHEN** the owner writes the answer to a task's question into the board thread
- **THEN** the board thread names the task's thread and sends nothing there

### Requirement: Register the webhook
`cli.mjs register-hook --board <url> <repo> --origin <url>` SHALL register this server's tick hook for one repository of one board. Before each hook write it SHALL read fresh that the board names this server or is held (`conductor: held`) and that it holds an item of that repository, and otherwise write nothing. It SHALL read the agent's admin permission on the repository first. It SHALL take this server's hook path from `t3 workflow hooks --json` and read the secret from the secret file inside the step; the secret SHALL never be printed. A hook is this server's when its URL equals the full intended URL (the given origin and this server's hook path); it SHALL be reused, and updated when its events, content type or active flag differ; every run of the command SHALL also set the hook's secret from the secret file, so a replaced secret reaches the hook. A hook with this server's hook name in its path and another origin or token SHALL be left alone and reported; while one exists the command SHALL neither create nor change a hook, until the owner names it with `--replace-hook <id>`. With no such hook the command creates one with content type `json` and the events `issues` and `pull_request`. The command SHALL record the given origin in `project-conductor/webhook/origin`. When the agent is not an admin of the repository, or GitHub refuses the write, it SHALL write nothing more to GitHub, record the repository's hook as an outstanding owner step, and print the owner's steps on its own standard output only: the full hook URL, the content type, the events, and that the secret is the one the owner stored with `cli.mjs secret --stdin`.

#### Scenario: Agent is an admin
- **WHEN** the agent has admin permission and no hook exists
- **THEN** one hook is created with this server's URL, and no output holds the secret

#### Scenario: Repository of a board that names a conductor thread
- **WHEN** `register-hook` names a board whose `conductor` is a thread id or another server
- **THEN** no hook is created or changed

#### Scenario: Held board
- **WHEN** `register-hook` names a board whose `conductor` is `held` and that holds an item of the repository
- **THEN** the hook is registered as for a board that names this server

#### Scenario: Agent is not an admin
- **WHEN** the agent has write permission only
- **THEN** no hook is written and the owner's steps are printed with the full URL

#### Scenario: Hook exists
- **WHEN** the repository has a hook with the full intended URL
- **THEN** no second hook is created

#### Scenario: Hook of another server with the same hook name
- **WHEN** the repository has a hook to another origin whose path has the same hook name
- **THEN** it is not changed, it is reported, and nothing is created without `--replace-hook`

#### Scenario: Admin whose write is refused
- **WHEN** the agent reads admin permission and the hook write returns 403
- **THEN** the owner's steps are printed

### Requirement: Trigger check and missed events
The trigger check SHALL compare the installed tick's triggers (a 10 minute timer and the `github` hook) and each repository's hook with this server's full hook URL: the origin last given to `register-hook`, kept in the store entry `project-conductor/webhook/origin`, and this server's hook path. With no origin recorded it SHALL compare the path and report the origin as not verified. Its report SHALL name the remedy for each finding: a missing or differing trigger of the tick, install again; a missing, inactive or differing hook, or the right path on another origin, `register-hook`; a hook the agent cannot read, the owner's steps. In its unattended form the check SHALL change nothing on GitHub or in the installation and ask for nothing; it only updates its own store entries. When it runs on a missed event and finds the triggers and the hook right, it SHALL report for each repository with such an event "deliveries missing for `<repo>`: check its GitHub webhook". The report SHALL name a repository whose hook is recorded as an outstanding owner step as such. With `status --board <url> --check-triggers --read-only` the check SHALL make the same comparison and report and write no store entry either, so it does not move the bounds of the missed-event diagnosis; `--read-only` with `--repair` SHALL be refused. On the owner's command (`status --board <url> --check-triggers --repair`) it SHALL repair what the shared installation allows: when the installed tick's timer or webhook trigger is missing or differs, it installs the workflow files again, unless a run is unfinished, which it reports instead, and only after a fresh read, directly before the install, that the named board names this server; and when that gives the hook a new path, or the hook was missing, it prints for every repository of the board the re-registration command or the owner's steps. It SHALL NOT run on every tick: it runs on a diagnosed missed event of a timer tick, in its unattended form, or on `status --check-triggers`.

A repository's hook SHALL be an outstanding owner step from the time `register-hook` printed the owner's steps for it until the owner confirms the registration with `cli.mjs register-hook --board <url> <repo> --confirmed`, which checks the board and the repository like a registration and, when the agent can read the repository's hooks, accepts the confirmation only when it finds the hook right, or a later check reads the hook and finds it right; this is kept in `project-conductor/triggers/<repo>`. A confirmed hook the agent cannot read SHALL be reported as confirmed by the owner and not verified, and SHALL take part in the missed-event diagnosis.

An item closed or merged more than 10 minutes ago SHALL count as missed only when it came after its repository's last accepted delivery and not within 120 seconds of it, after that repository's last trigger check, after this server first conducted a board holding the repository, and in a repository whose hook is not an outstanding owner step. These bounds SHALL be kept in `project-conductor/triggers/<repo>`. A lost store entry SHALL only delay a diagnosis.

#### Scenario: Timer trigger missing, owner's check
- **WHEN** the installed tick has no timer trigger and the owner runs the check with `--repair` while no run is unfinished
- **THEN** the workflow files are installed again and the report says so

#### Scenario: Board renamed before the repair
- **WHEN** the board stops naming this server after the check and before the install
- **THEN** nothing is installed

#### Scenario: Right path, wrong origin
- **WHEN** a repository's hook has this server's hook path on an origin other than the recorded one
- **THEN** the check reports it as differing, with `register-hook` as the remedy

#### Scenario: Owner confirmed without admin
- **WHEN** the owner ran `register-hook --board <url> o/r --confirmed` and the agent cannot read the hooks of `o/r`
- **THEN** `o/r` is reported as confirmed and not verified, and a missed close in `o/r` is diagnosed

#### Scenario: Busy repository, dead hook on another
- **WHEN** repository A delivers every minute and an issue of repository B closed 20 minutes ago with no delivery from B
- **THEN** the close in B is diagnosed as missed

#### Scenario: Read-only check
- **WHEN** `status --check-triggers --read-only` runs for a repository with a right hook and no store entry
- **THEN** the hook is reported as right, and no entry under `project-conductor/triggers/` exists afterwards

#### Scenario: Webhook tick
- **WHEN** a webhook tick finds an old closed item
- **THEN** it runs no trigger check

#### Scenario: Store entry lost
- **WHEN** `project-conductor/triggers/<repo>` is missing
- **THEN** the bounds start from this tick and nothing is written to GitHub

### Requirement: End of the board
The tick SHALL decide anew on every tick whether the board has ended. It has ended when all three hold:
- every milestone that holds an item of the board, open or closed, is closed;
- at least one such milestone exists;
- no open board issue is assigned to the agent or has Status "In progress", "In review" or "Ready".

For an ended board, Start and the trigger check SHALL be skipped, while Repair and Settle run. No trigger SHALL be disabled. The board SHALL be conducted fully again on the first tick where it no longer counts as ended.

#### Scenario: Milestone reopened
- **WHEN** a milestone of an ended board is reopened and holds a Ready task
- **THEN** the next tick starts it

#### Scenario: Issue without a milestone
- **WHEN** every milestone that holds an item is closed and an open issue without a milestone is Ready
- **THEN** the board does not count as ended, and the issue is started

#### Scenario: Open issue still assigned
- **WHEN** every milestone is closed and one open board issue is assigned to the agent with no thread
- **THEN** the board does not count as ended

### Requirement: Server records only
The store entries under `project-conductor/` SHALL hold only this server's own records: `keeper`, `project/<repo>`, `pass/<canonical board URL>`, `state/<repo>#<n>`, `notice/<repo>#<n>`, `smoke/`, `webhook/` and `triggers/`. No entry SHALL hold a board's registration, a setting, a claim, or anything that decides who conducts a board or who works on a task. The sweep SHALL delete the `state/` entries of items that are not "In progress" and the `notice/` entries of items that are neither "In progress" nor Ready. `remove` SHALL delete every entry under `project-conductor/`, those of an earlier version included.

#### Scenario: Store wiped
- **WHEN** every entry but `keeper` is deleted
- **THEN** the next tick conducts the same boards, and at most repeats a message or a notice, lists a project again, conducts a board before its `reconcileMinutes` gap ends, or delays a missed-event diagnosis

#### Scenario: Task finished
- **WHEN** a merged task's Status leaves "In progress"
- **THEN** the next sweep deletes its `state/` and `notice/` entries

### Requirement: Board of another account
A board owned by another account SHALL be found through its repositories: as a board of an account that owns a repository the agent can reach, or as a board linked to such a repository. GitHub links a board only to a repository of the board's own owner, so a board is out of reach while the agent can reach no repository of that owner. A hand tick of a board that discovery does not list SHALL say so and name the remedy: access for the agent's account to a repository of the board's owner. Discovery SHALL NOT silently cover fewer boards than this.

#### Scenario: Board of the repository owner's account
- **WHEN** a board owned by another account that also owns one of its repositories names this server, and the agent can push to that repository
- **THEN** the tick conducts it

#### Scenario: Linked board of a third account
- **WHEN** a board owned by an account that owns none of its repositories names this server and is linked to a repository the agent can reach
- **THEN** the tick conducts it

#### Scenario: Unlinked board of a third account
- **WHEN** such a board is linked to no repository and the owner runs a hand tick for it
- **THEN** the command conducts it and reports that timer and webhook ticks will not find it until the agent can reach a repository of the board's owner

### Requirement: Project of a repository
The tick SHALL find the T3 project folder of a repository without reading T3's internals. It SHALL keep the folder in the store entry `project-conductor/project/<repo>` and verify it in code before use: the folder exists, its `origin` remote names the repository, and `t3 thread list --project <folder>` succeeds. Only when the entry is missing or fails this check, and no remembered miss holds, SHALL one helper turn on the helper model (`conductor-workflow`, "Helper model") list the projects with `t3_project_list`, following every page, in this server's keeper folder: the store entry `project-conductor/keeper` (`{ folder }`), written by `install --project <folder>` and defaulting to the folder `install` runs in, which code verifies the same way (the folder exists and `t3 thread list --project <folder>` succeeds). With no verified keeper folder the tick SHALL run no listing turn and SHALL report the gap "no keeper project" for every repository without a verified entry, the remedy being `install --project <folder>`; with no helper model it SHALL report the gap "no helper model" for such a repository instead; both are gaps of that repository, mapped like `none` and `several`; code SHALL verify each project it names for the repository in the same way before writing the entry. The outcome SHALL be exactly one folder, none, or several, and preflight maps none and several to its gaps. A tick whose repositories all have a verified entry SHALL start no model for this.

A listing turn that completed and whose checks left none or several SHALL be remembered in the same store entry, as `{ missedAt, named }` beside the folder the entry already held, which every later tick still checks first. For 24 hours after it, a timer or webhook tick SHALL run no listing turn for that repository and SHALL report the same gap; a hand tick SHALL list again. A turn that did not complete SHALL NOT be remembered.

#### Scenario: Known project
- **WHEN** the entry of a repository names a folder that passes the check
- **THEN** no helper turn runs

#### Scenario: Helper names a wrong folder
- **WHEN** the helper turn names a folder whose `origin` is another repository
- **THEN** the folder is not used, the entry holds no folder, and the repository has the gap "no project"

#### Scenario: Project not found, next timer tick
- **WHEN** a completed listing found no project less than 24 hours ago and a timer or webhook tick runs
- **THEN** no helper turn runs and the repository has the gap "no project"

#### Scenario: Project added later
- **WHEN** the owner adds the project and runs `cli.mjs tick --board <url>`
- **THEN** one helper turn lists the projects and the entry names the folder

#### Scenario: Project moved
- **WHEN** the entry's folder no longer exists
- **THEN** one helper turn lists the projects again and the entry is replaced

#### Scenario: Switch model unresolved, no project entry
- **WHEN** a repository has no verified project entry, `model.switch` does not resolve and `model.implement` does
- **THEN** one helper turn runs on `model.implement`

#### Scenario: No helper model, no project entry
- **WHEN** a repository has no verified project entry and neither `model.switch` nor `model.implement` resolves
- **THEN** no helper turn runs and the repository has the gap "no helper model"

#### Scenario: No keeper folder
- **WHEN** no keeper folder is recorded and a repository has no verified project entry
- **THEN** no helper turn runs, no model is started, and the status names the gap "no keeper project" with the command that sets it

### Requirement: Planning items and plan items
The tick SHALL apply conductor-rules' "Board items are started as item runs" and "The skill of an item run" to Start, by the same admission rule, slot count and start order as for a task. The start run opens the item's thread with the item instruction. Repair, Settle, "Thread table" and "Restart step" SHALL judge a claimed planning item, outline item or plan item as they judge a task, with conductor-rules' "Owner's restart: item run": it resumes only in Run phase `plan`, and an empty Run phase counts as `plan`. Any other Run phase SHALL refuse the restart before any write, with "an item run resumes only in plan, not <phase>".

#### Scenario: Ready plan item
- **WHEN** the settings name its skill, a trusted plan item is Ready and a slot is free
- **THEN** a run is started for it, on the same terms as a task

#### Scenario: Ready planning item with one slot
- **WHEN** `maxParallel` is 1 and a planning item whose skill the settings name and a task are Ready
- **THEN** one of them is started, by the start order, and the other waits

#### Scenario: Ready outline
- **WHEN** the settings name its skill, a trusted item with Phase Outline is Ready and a slot is free
- **THEN** a run is started for it, on the same terms as a task

#### Scenario: Dead item run
- **WHEN** the settings name its skill, the thread of a planning item is archived in Run phase `plan` and the owner runs `restart`
- **THEN** a new thread on the plan model gets the item instruction of the next attempt

#### Scenario: Item run in implement
- **WHEN** a plan item's Run phase is `implement` and the owner runs `restart`
- **THEN** nothing is written and the report says an item run resumes only in plan, not implement

### Requirement: Models and branch types a start needs
Every Ready task SHALL have a branch type: a Phase the branch rule of conductor-rules' "Claim order" does not name, and an empty Phase, give `feat`, and an item run (planning, outline or plan item) gives `chore`, so no Phase value refuses a start, by the same admission rule the start run's look uses. Starting an item needs `model.plan` and `model.implement`, not `model.switch`; a gap in `model.plan` or `model.implement` is a whole-board preflight gap, while a missing `model.switch` is no gap (`conductor-workflow`, "Helper model").

#### Scenario: Phase the branch rule does not name
- **WHEN** a Ready task's Phase is "Research", which the branch rule does not name, and the task passes every start guard
- **THEN** a run is started for it on a `feat/<n>-<slug>` branch

#### Scenario: Phase Outline
- **WHEN** a Ready item's Phase is Outline and the settings name its skill
- **THEN** a run is started for it as an item run on a `chore/<n>-<slug>` branch

### Requirement: Parallel limit and Start
The tick and the start run SHALL apply conductor-rules' "Ready rule", "Items that are not tasks", "Waiting for Ready is reported", "Trusted issues only", "Taken items are left alone" (with "fork pull requests") and "Parallel limit: start order" as written there. The slots in use SHALL be the number of open, unarchived issues on the board whose Status is "In progress" or "In review" (conductor-rules, "An item in review counts as in progress"), and nothing else: assignees, labels, threads, runs and whether a task waits for an answer SHALL NOT change the count. While it is below `maxParallel`, the tick SHALL start one start run per Ready item with the Run key, counting each started run at once. The start run counts again inside the lock ("Admission inside the board's lock" of `conductor-workflow`), so a run that is queued when another tick counts cannot exceed the limit.

A run key that has an unfinished run, or a run a person cancelled, SHALL start nothing; when all its runs ended otherwise, the next `try` is started. After a cancel the task is started again only on a new Ready stamp. A failed run lookup SHALL start nothing on this tick. A Ready item whose claimed branch exists locally or in a worktree on this machine SHALL be refused by the tick itself, before it takes a slot: it is one notice, and the next item in the order is judged. A Ready, trusted item run that conductor-rules' "The skill of an item run" holds SHALL be refused in the same way, reported as `phase-not-close` or `no-skill`. A Ready item whose start runs ended `stopped` two times or more in the last 24 hours, under whatever Ready stamp, SHALL NOT be started before a pause after the last of them has passed: 10 minutes after two, doubled with each further one, at most an hour. It takes no slot, the next item in the order is judged, and the result names the time of the next try. A tick started by hand for that very item does not wait. An issue hint of a tick started by hand SHALL NOT change the start order; it only selects what the tick's result reports first: whether that issue was started and, when not, why.

#### Scenario: Limit reached
- **WHEN** `maxParallel` is 2, two open items are "In progress" and a third is Ready
- **THEN** nothing is started

#### Scenario: Task in review
- **WHEN** `maxParallel` is 1 and the one task in work is "In review" with an open pull request
- **THEN** nothing is started until it is merged, closed or moved to another Status

#### Scenario: Task that waits for an answer
- **WHEN** `maxParallel` is 1 and the one item "In progress" has a thread that waits for the owner's answer
- **THEN** nothing is started

#### Scenario: Item moved by hand
- **WHEN** `maxParallel` is 1 and the owner moves the item "In progress" to Backlog while its thread is still open
- **THEN** the next Ready task is started

#### Scenario: Item the owner works on
- **WHEN** `maxParallel` is 1 and the owner set an item "In progress" and assigned it to themselves
- **THEN** nothing is started

#### Scenario: Merged task not moved
- **WHEN** a closed issue still shows Status "In progress"
- **THEN** it takes no slot

#### Scenario: First Ready task cannot start here
- **WHEN** one slot is free, the first Ready task's branch is left in a local worktree and a second task is Ready
- **THEN** the second task is started, and the board thread gets one notice for the first

#### Scenario: Item without a run line
- **WHEN** one slot is free, the settings hold `skill.Planning`, and the only Ready item is a planning item without a run line
- **THEN** it is started

#### Scenario: Item run without a skill
- **WHEN** one slot is free, the first Ready item is a planning item, the settings have no `skill.Planning` and a task is Ready after it
- **THEN** the task is started, and the board thread gets one notice for the planning item

#### Scenario: Start keeps failing
- **WHEN** one slot is free, T3 refused to open a thread for the first Ready task twice in the last ten minutes, each start's claim was released, and a second task is Ready
- **THEN** the second task is started, and the result says when the first is tried again

#### Scenario: Run queued behind another tick
- **WHEN** `maxParallel` is 1, a tick started a run that has not executed yet, and a second tick starts a run for another Ready task
- **THEN** the run that gets the lock second ends `skipped` with "no free slot"

#### Scenario: Refused run retried
- **WHEN** a run under the plain key ended `skipped` with "no free slot" and a slot is free on a later tick
- **THEN** the tick starts the task with `<run key> try 2`

#### Scenario: Cancelled before the claim
- **WHEN** a person cancelled a run before its first claim write and the task is still Ready with the same stamp
- **THEN** no tick starts it again; after the owner moves it away and back to Ready, the next tick starts it

#### Scenario: Hint on the second Ready task
- **WHEN** two tasks are Ready, one slot is free, and a hand start names the second in the start order
- **THEN** the first is started, and the result says the named task waits for a free slot

#### Scenario: Hint on a task that is not Ready
- **WHEN** a hand start names an issue whose Status is Backlog
- **THEN** the tick starts nothing for it and the result says why

### Requirement: Repair step
The tick SHALL apply conductor-rules' "Half-made claims" with its parts "how a claim is decided", "thread found" and "no thread", and "Release order", as written there, reading threads with the `t3` command line. A start run makes its claim and opens its thread under the board's lock, so a claim Repair sees inside the lock is never one that a run is still making.

#### Scenario: Run waits for the lock
- **WHEN** a start run is queued behind the tick
- **THEN** it has written nothing yet, and Repair finds no claim of it

#### Scenario: Half-made claim
- **WHEN** a claimed issue has no thread, an empty branch and no pull request
- **THEN** it is released in the release order and is Ready again

### Requirement: Reads of a tick are bounded
A tick SHALL tell the finished items of a repository (`conductor-rules`, "Finished items") from one listing of its T3 project's threads for each read of the claims, and SHALL read with `t3 thread show` only the threads of the other claims. Reading the claims' threads and the candidate boards SHALL each have at most four calls running at once. One check of an item's thread SHALL list the threads of its T3 project once. A thread that cannot be read SHALL make only its own item unknown.

#### Scenario: Board with only finished closed items
- **WHEN** a tick conducts a board whose claims are fifty finished items of one repository
- **THEN** no `t3 thread show` runs for them, and Settle takes no step for them

#### Scenario: Many unsettled claims
- **WHEN** a board has twelve claims whose threads are not settled
- **THEN** never more than four `t3 thread show` calls run at once, and every claim gets its own thread

#### Scenario: One board query fails during discovery
- **WHEN** the query of one repository's boards fails while others run
- **THEN** the listing fails, no further repository, organization or owner is asked, and the tick ends with a status line and no write

### Requirement: Settle step
The tick SHALL apply conductor-rules' "Settle merged work", "Settle merged work: merged pull request", "Settle merged work: issue read again", "Settle a closed issue without a merge" and "Board read again after Repair and Settle" as written there, with their writes and no other: Settle settles the thread and makes no Status write of its own. The item's thread SHALL be the one "Run thread" names, unless "Run thread" is empty or that thread is missing, archived or titled with the launch key of an earlier attempt, which a restart that broke off leaves. Then it SHALL be the one live thread an exact search finds for the launch key of the board's current Attempt, in the T3 project of the item's repository and on the item's claimed branch ("Owner's restart: branch"; with no such branch, the branch of the thread "Run thread" names). A live thread "Run thread" names that is not the item's own for another reason (`conductor-workflow`, "Switch run: the switch", step 1) SHALL be reported and nothing settled, unless the item is finished (conductor-rules, "Finished items"), which Settle does not cover. With no match, the thread "Run thread" names still gives the branch, and without one the item is settled without a thread. Several matches, a match in another project or on another branch, or a failed or full-page search, SHALL settle nothing for the item and be reported. The branch SHALL come from the item's thread.

"Settle the thread" SHALL be done by the helper turn of "Threads are settled by a helper turn", and read back with `t3 thread show --json`. With no verified keeper folder or no helper model, Settle SHALL report `thread not settled` and settle nothing. Its report SHALL name the outcome: `done` after a trusted merge, `cancelled` for an ordinary task whose issue is closed with no trusted merge, whose thread is settled the same way. An item Settle handled SHALL NOT be judged by "Thread table" in the same tick, nor later while its pull request is merged.

A thread SHALL NOT be settled while it is running, has a pending request or has background work; a later tick settles it.

#### Scenario: Trusted merge
- **WHEN** the pull request of a task merged and its issue is closed
- **THEN** the tick settles the thread, reports `done`, and writes no Status

#### Scenario: Merged, issue still open
- **WHEN** the pull request merged and the issue is still open
- **THEN** Settle follows "Settle merged work: issue read again" as written

#### Scenario: Closed without a merge
- **WHEN** an ordinary task's issue was closed as not planned
- **THEN** the thread is settled and the report says `cancelled`

#### Scenario: Owner still talks in the thread
- **WHEN** the issue is closed and its thread runs a turn
- **THEN** the thread is not settled on this tick

#### Scenario: Issue closed during a restart
- **WHEN** "Attempt" is 2, "Run thread" names the archived thread of attempt 1, a live thread titled for attempt 2 is on the claimed branch, and the issue is closed
- **THEN** the thread of attempt 2 is settled

#### Scenario: Run thread names a foreign thread at Settle
- **WHEN** the issue is closed and "Run thread" names the live thread of another task
- **THEN** that thread is not settled, and the item is reported

#### Scenario: Two threads with the launch key at Settle
- **WHEN** "Run thread" is empty and two live threads have the launch key as title
- **THEN** nothing is settled and the item is reported

### Requirement: Thread table
For every open board item with Status "In progress" or "In review" that is assigned to the agent and has a "Run thread", the tick SHALL read the thread with `t3` and, for a task, the branch and its pull request with `gh`, and act by the first row that holds. The decision SHALL be one pure function of these facts and the time.

| Row | The tick finds | It does |
|---|---|---|
| `gone` | The thread is confirmed missing or archived, or is a hidden workflow thread of an earlier version | One notice with the restart command |
| `unknown` | A fact cannot be read | Nothing; a line in the result |
| `foreign` | The thread is live but not the item's own (`conductor-workflow`, "Switch run: the switch", step 1) | One notice that names the thread and what does not fit; the owner corrects "Run thread" |
| `busy` | The thread runs, waits for the owner's answer, or has background work | Nothing, for as long as it takes |
| `switch` | A task in Run phase `plan` whose thread already holds the apply instruction, or that has no open pull request and passes the plan check, both as `conductor-workflow`'s "Switch run: the switch" says | Starts the switch run, on every tick that finds it and no unfinished switch run |
| `needs` | A task with an open pull request that needs its agent | One "continue" message naming the need, then one notice |
| `failed` | The thread's newest turn failed | One "continue" message, then one notice |
| `waits` | A task with an open pull request that only waits: for checks, an approval, or its merge | Nothing |
| `open` | A thread with no open pull request whose worktree shows open work ("Open work of a thread") | One "continue" message naming the open work, then one notice |
| `quiet` | None of these | One notice, no message to the thread: it may have asked in plain text |

A pull request needs its agent when it is open and one of these holds: a required check failed or was cancelled; it has a conflict; its required checks passed and it is a draft; its required checks other than `head-review` passed and its head is not covered (`conductor-workflow`, "Covered head"); a review or comment by an account with write access, other than the agent's own, is unanswered; or its head is covered, its required checks passed, it is mergeable and auto-merge is off.

Whether a comment is unanswered SHALL be read from GitHub alone, never from the thread's times. A comment in a review thread is answered when that thread is resolved or holds a later comment of the agent. A comment on the pull request, and a review with a text of its own, is answered by a later comment of the agent on the pull request. A review without text counts only by its comments.

For a `foreign` thread the tick SHALL send nothing and write nothing else: no "continue", no switch, no link and no upkeep.

An item that is neither "In progress" nor "In review", or not assigned to the agent, is the owner's: the tick SHALL do nothing for its thread, branch and pull request. No thread SHALL be replaced or interrupted by a tick on its own.

The thread's facts come from one `t3 thread show --json`. T3 leaves out the background tasks and the pull requests when there are none, so a missing list is an empty one; it lists merged and closed pull requests too: linking, upkeep and this table use only those with the state `open`, while Settle looks for the merged one in the whole list. "Runs" is an active run; "the newest turn failed" is the thread's status `failed`; a cancelled or interrupted turn is no failure. The thread's last activity is its `updatedAt`, which can only be later than its last turn, so an action may come late and never early. It serves only the waits of "Thread table: once per state".

#### Scenario: Waiting for the owner
- **WHEN** a thread has waited three days for an answer
- **THEN** the tick does nothing for it

#### Scenario: Forgotten switch
- **WHEN** a thread pushed its complete plan and ended its turn without requesting the switch
- **THEN** the next tick starts the switch run

#### Scenario: Long turn
- **WHEN** a thread has been running one turn for 90 minutes
- **THEN** the tick does nothing for it

#### Scenario: Archived thread
- **WHEN** the owner archived the thread of an item that is still "In progress"
- **THEN** the board thread gets one notice that holds the restart command, and no thread is opened

#### Scenario: Run thread names another task's thread
- **WHEN** "Run thread" of `o/r#7` names the live thread titled `o/r#9 attempt 1`
- **THEN** that thread gets no message, its pull requests are not linked to `#7`, and the board thread gets one notice

#### Scenario: Pull request waits for an approval
- **WHEN** the head is covered, auto-merge is on and the review decision is `REVIEW_REQUIRED`
- **THEN** the tick does nothing, however long it takes

#### Scenario: Review comment with a lost watch
- **WHEN** a write-access account commented on a covered, armed pull request, a tick found that 60 minutes ago, and the thread did nothing since
- **THEN** the thread gets one "continue" message that names the comment

#### Scenario: Comment that a later turn passed over
- **WHEN** the thread ran a turn after a write-access comment and neither answered it nor resolved its review thread
- **THEN** the comment is still a need

#### Scenario: Comment answered
- **WHEN** the agent replied in the review thread and left it open
- **THEN** the comment is no need

#### Scenario: Apply instruction sent, phase not written
- **WHEN** the thread holds the apply instruction, "Run phase" is `plan`, and the thread archived its change
- **THEN** the switch run writes "Run phase" `implement` and sends nothing

#### Scenario: Failed turn with a waiting pull request
- **WHEN** the newest turn failed and the open pull request only waits for its checks
- **THEN** the thread gets one "continue" message

#### Scenario: Thread cannot be read
- **WHEN** `t3 thread show` fails for another reason than a missing thread
- **THEN** the row is `unknown`, nothing is sent and the result names the item

#### Scenario: Owner took the task
- **WHEN** the owner assigns the item to themselves and unassigns the agent
- **THEN** the tick sends nothing, updates no branch and settles its thread only after the issue is closed

### Requirement: Thread table: once per state
An item's state SHALL be its attempt, the remote head of its branch and the row that held, for `needs` with the need it names (a comment by its id), and for `open` with the kind of open work and the commit the worktree has checked out. Each action of a row SHALL be made once per state: "continue" first, where the row has one, and one notice when the same state is found again on a later tick; then nothing until the state changes. `busy` and `unknown` SHALL leave the state as it is, so a thread that fails again after its "continue" gets the notice, not a second message. The state SHALL be kept in the store entry `project-conductor/state/<repo>#<n>` with the time it was first found, and SHALL be written before the message is sent, so a crash loses a message and never doubles it. A write that is made once per head or per pull request ("Pull request upkeep") SHALL be recorded in the same entry before it is made, also for a thread that is busy, and a new state SHALL keep that record. Every message SHALL be sent only after a fresh read shows the thread idle: T3 delivers a message to a thread with a pending question as its answer.

`needs`, `open` and `quiet` SHALL act only when both the thread's last activity and the time the state was first found are at least a wait ago; for the notice of `needs` and `open` the wait counts from the "continue" or the thread's last activity after it, whichever is later. The wait SHALL be the board's `nudgeMinutes` for `needs` and `open` (the default 30 when the setting is missing or invalid), and 60 minutes for `quiet`. From the wait of `nudgeMinutes` a slack SHALL be taken off, 5 minutes and at most half of the value, so that a tick a whole period later counts as due although it reaches the item a little sooner ("Timer pace by reconcileMinutes"). The other rows act at once.

#### Scenario: Lost watch
- **WHEN** a required check failed, `nudgeMinutes` is 30, a tick found that 30 minutes ago, the thread has been idle since and no "continue" was sent for this head
- **THEN** the thread gets one message that names the failed check

#### Scenario: Continued and still failing
- **WHEN** the same check still fails for the same head 30 minutes after the thread's turn for that message ended
- **THEN** the board thread gets one notice, and later ticks are silent until the head, the need or the row changes

#### Scenario: Turn fails again
- **WHEN** a thread was continued after a failed turn and its next turn fails too, with the same remote head
- **THEN** the board thread gets one notice and the thread no second message

#### Scenario: Quiet planning thread
- **WHEN** a thread ended its turn in Run phase `plan`, its run mark says `waiting`, its branch has no complete plan, and a tick found that 60 minutes ago
- **THEN** the board thread gets one notice that names the thread

#### Scenario: Long idle, found just now
- **WHEN** a tick finds for the first time a `quiet` thread that has been idle for a day
- **THEN** nothing is sent on this tick, and the notice follows when 60 minutes have passed since

#### Scenario: Stopped halfway, then silent
- **WHEN** a thread was continued for open work, its turn ended again without a hand-off and without a commit, and the wait has passed since that turn
- **THEN** the board thread gets one notice that names the thread, and the thread no second message

#### Scenario: Stopped again after progress
- **WHEN** a continued thread committed in its worktree and later ended a turn without a hand-off again
- **THEN** it is a new state, and the thread gets one more message after the wait

#### Scenario: Board sets its own wait
- **WHEN** the settings block holds `nudgeMinutes: 90` and a required check failed
- **THEN** the thread gets its message no earlier than 85 minutes after a tick found the failure and after its last activity

#### Scenario: Next pass comes a little early
- **WHEN** `nudgeMinutes` is 30 and the tick that found the open work is followed by one that judges the item 29 minutes later
- **THEN** the thread gets its message on that tick

#### Scenario: Store entry lost
- **WHEN** the entry of an item is deleted
- **THEN** at most one message and one notice of its state are repeated

### Requirement: Pull requests are linked to the issue
On every tick, for each item of "Thread table" that is a task, the tick SHALL see that every open pull request of the task is linked to the task's issue: those from the claimed branch and those in the thread's own pull request list, in the same repository and not from a fork. When GitHub's `closingIssuesReferences` of such a pull request does not hold the issue, the tick SHALL add `Closes #<n>` on a line of its own at the end of the description, unless the description already holds such a line for the issue, keeping the rest byte for byte, and read the link back. A link that still does not appear SHALL be one notice per pull request and head. This SHALL NOT depend on what the thread does.

#### Scenario: Description without the issue
- **WHEN** the agent opened a pull request whose description does not name the issue
- **THEN** the next tick adds `Closes #<n>`, and GitHub shows the pull request on the issue

#### Scenario: Second pull request of the thread
- **WHEN** the thread's list holds a second open pull request of the same repository from another branch
- **THEN** it is linked to the issue too

#### Scenario: Pull request of another repository
- **WHEN** the thread's list holds a pull request of another repository or from a fork
- **THEN** the tick does not edit it

#### Scenario: Link does not appear
- **WHEN** the line is there and GitHub still reports no link, for example because the base is not the default branch
- **THEN** the board thread gets one notice and the description is not edited again

### Requirement: Pull request upkeep
For the open pull request of a task's claimed branch, the tick SHALL make these writes itself, each after its own fresh read:
- write Run phase `care` when it is `plan` or `implement` and the pull request is no draft, and `implement` when it is `plan` and the pull request is a draft;
- turn auto-merge off when it is on and the head is not covered (`conductor-workflow`, "Covered head"), and read it back; auto-merge that is still on after a second try is one notice;
- at the pull request stage only, never while the task is being implemented, update the branch with GitHub's update-branch call and the expected head when it is behind its base and otherwise ready to merge: no draft, mergeable, its merge state none of `BLOCKED`, `DIRTY` and `DRAFT`, its required checks passed, approved or with no review decision, its head covered, nothing in it that needs the agent but auto-merge, and the thread idle; once per head and base tip;
- request the repository's owner as reviewer when the pull request is no draft, no reviewer was requested and no review exists; once per pull request, whatever the outcome. The tick alone makes this request; the thread makes none.

It SHALL NOT turn auto-merge on, merge, comment or push. When the fresh read shows another head, or a condition no longer holds, nothing SHALL be written.

#### Scenario: Behind and ready
- **WHEN** the branch is behind, the head is covered, the checks passed, the pull request is approved and the thread is idle
- **THEN** the branch is updated once for this head and base tip

#### Scenario: Behind and in review
- **WHEN** the same holds and the item's Status is "In review"
- **THEN** the branch is updated the same way

#### Scenario: Behind during the implementation
- **WHEN** the branch is behind and its pull request is a draft, or it has none
- **THEN** the branch is not updated

#### Scenario: Behind without an approval
- **WHEN** the branch is behind and the review decision is `REVIEW_REQUIRED`
- **THEN** the branch is not updated

#### Scenario: Behind with an open review comment
- **WHEN** the branch is behind and a write-access comment is unanswered
- **THEN** the branch is not updated

#### Scenario: Reviewer request fails while the thread is busy
- **WHEN** the reviewer request fails during a turn of the thread
- **THEN** no later tick asks again

#### Scenario: Armed for an uncovered head
- **WHEN** a push by another account moved an armed pull request to a head no `Head review:` line covers
- **THEN** the tick turns auto-merge off

#### Scenario: Pull request becomes ready
- **WHEN** the agent marked the pull request ready and Run phase is `implement`
- **THEN** the next tick writes Run phase `care`

#### Scenario: Owner is the author
- **WHEN** the reviewer request fails because the owner is the author
- **THEN** the tick goes on and does not ask again

### Requirement: Restart step
Only a tick started by `cli.mjs restart --board <url> <repo>#<issue> attempt <n>` SHALL restart an item; no other tick replaces a thread. Inside the board's lock it SHALL apply conductor-rules' "Owner's restart" with its parts, and "Attempt printed as a whole number", as written there. The restarted item is "In progress" already, so a restart needs no free slot. A restart that needs a new thread for an item run whose skill the settings do not name SHALL be refused (conductor-rules, "Owner's restart: item run"). A whole-board gap or a gap of the item's repository SHALL refuse it. The command SHALL wait for the tick and print its report: `continued`, `restarted` with the new thread, or the reason nothing was done.

#### Scenario: Thread is gone
- **WHEN** a task's thread is archived and the owner runs the restart command
- **THEN** a new visible thread is opened as the next attempt, and the report names it

#### Scenario: Timer tick finds a dead thread
- **WHEN** a timer tick finds the thread missing
- **THEN** it sends the notice of "Thread table" and opens nothing

#### Scenario: Board full
- **WHEN** `maxParallel` is 1 and the only item "In progress" is the one to restart
- **THEN** the restart is made

### Requirement: Notices to the board thread
When something needs the owner outside a task's thread, code SHALL send the thread named by the board's `boardThread` one notice rendered from `board-notice.md`: for the notices "Thread table", "Pull requests are linked to the issue" and "Pull request upkeep" name; a refused thread start; an item run without a skill, with the settings line to add; a plan item whose Phase is not Close, with the Phase to set; in both cases that the next tick then starts it; an implement model that could not be set; work without a thread; an ambiguous claim; and a merge that left its issue open. A question SHALL NOT be a notice: T3 shows the task's thread as waiting. A notice SHALL name the item and its thread and, where a restart helps, hold the restart command.

`boardThread` SHALL be read fresh for each notice. Each notice SHALL be sent once per item and reason; a reason of "Thread table" is one of its states, so a new state gives a new notice; the reasons sent are recorded in the store entry `project-conductor/notice/<repo>#<n>`, which the tick SHALL delete when the item is neither "In progress" nor Ready, so a start that is refused on every tick is one notice. With no `boardThread`, or a thread that is archived or does not exist, no notice SHALL be sent; the status names a missing `boardThread`. While the board thread waits for the owner's answer to a question, no notice SHALL be sent, since T3 would take it for the answer. A notice that was not sent for one of these reasons is not recorded, so the next tick that finds its reason sends it. A failed send SHALL NOT fail the run or the tick.

#### Scenario: Start refused on every tick
- **WHEN** a Ready task's branch is left in a local worktree and three ticks start it in vain
- **THEN** the board thread gets one notice

#### Scenario: Run line missing on every tick
- **WHEN** a Ready planning item has no run line on three ticks and the settings hold `skill.Planning`
- **THEN** no notice about it is sent

#### Scenario: Skill missing on every tick
- **WHEN** a Ready planning item is on a board without `skill.Planning` on three ticks
- **THEN** the board thread gets one notice, which holds the form of the settings line

#### Scenario: Two ticks over one missing thread
- **WHEN** two ticks find the same thread missing
- **THEN** one notice is sent

#### Scenario: No board thread
- **WHEN** the settings block has no `boardThread`
- **THEN** no notice is sent and the status says so

#### Scenario: Board thread asks the owner
- **WHEN** a task's thread is missing while the board thread waits for the owner's answer
- **THEN** nothing is sent; the first tick after the answer sends the notice

#### Scenario: Thread asks the owner
- **WHEN** a task thread waits for the owner's answer
- **THEN** no notice is sent

### Requirement: Status and commands
The command line SHALL provide `status --board <url>`, `tick --board <url>`, `start --board <url> --issue <ref>` and `restart --board <url> <repo>#<issue> attempt <n>`. There SHALL be no command that answers, cancels or resumes a task: the owner does that in the task's thread.

`status` SHALL print, per board: each item "In progress" with its attempt, Run phase, thread id and what the thread does (works, waits for you, idle, failed, missing, or unknown); the unfinished runs of the conductor's workflows; the preflight gaps and notes; the trigger diagnosis and refused deliveries; and whether the board names this server, which for a held board reads `no (held)`. An item that is "In progress" and not assigned to the agent SHALL be listed as the owner's. When the server cannot be reached or Workflows are switched off, it SHALL say so and report from the board alone. `status` SHALL write nothing for an item. `start` and `tick` SHALL start a tick and print its result. The hook URL SHALL be redacted in every output but `register-hook`'s.

#### Scenario: Workflows switched off
- **WHEN** `status` runs while the run list cannot be read
- **THEN** it says the server gave no run list and still lists the items "In progress"

#### Scenario: Held board
- **WHEN** `status` runs for a board whose `conductor` is `held`
- **THEN** it prints `this server: no (held)`

#### Scenario: Thread waits for the owner
- **WHEN** a task's thread has a pending question
- **THEN** its line says that it waits for you and names the thread

#### Scenario: Removed command
- **WHEN** `cli.mjs answer` runs
- **THEN** it fails as an unknown command and changes nothing

### Requirement: Guarded writes of the tick
This is the one list of the tick's writes; each has a test of the write after its check and one of the refusal after a competing change: Repair's record of a discovered thread, its release, and its removal of the agent from a Ready issue that shows no claim (conductor-rules, "Half-made claims"); Settle's helper turn; the writes of "Pull requests are linked to the issue" and "Pull request upkeep"; a "continue" message; a hook write of `register-hook`; the trigger check's reinstall; the writes of a restart; the start of a start run or a switch run; and notices. Each SHALL be made in its own code step, after a fresh read that the board names this server (for a hook write: names this server or is held) and that the preconditions of its rule still hold. A changed fact SHALL count as unknown and write nothing. The tick SHALL write no label.

#### Scenario: Board renamed between read and write
- **WHEN** the board stops naming this server after Repair decided to release and before the write
- **THEN** nothing is written

#### Scenario: Claim appears before the removal
- **WHEN** a Ready issue got an "Attempt", a linked branch or another Status after Repair decided to remove the agent from it
- **THEN** the agent stays assigned and nothing is written

#### Scenario: Board renamed before a start
- **WHEN** the board stops naming this server after preflight and before a start run is started
- **THEN** no run is started

#### Scenario: Owner answers before a continue message
- **WHEN** the thread started a turn between the tick's read and its "continue" message
- **THEN** no message is sent

### Requirement: Threads are settled by a helper turn
T3's command line cannot settle a thread, so where conductor-rules settle one, the tick SHALL do it with one helper turn on the helper model whose brief names exactly one call: `t3_thread_organize` with the thread id and `settle`. It SHALL then read `t3 thread show --json` and count the thread as settled only when that shows it. A failed or timed-out helper turn, or a flag that is not set, SHALL leave the step undone and reported in the status, and the next tick tries again. No helper turn SHALL archive or interrupt a thread. A helper thread is no task thread: it counts for no slot and is recorded in no board field. The brief names a second call that settles the helper's own thread; nothing cleans up a helper thread that stays unsettled.

#### Scenario: Helper turn fails
- **WHEN** Settle's helper turn ends failed
- **THEN** the thread stays unsettled, the status names it, and the next tick tries again

#### Scenario: Helper claims success without effect
- **WHEN** the helper turn returns a success and `t3 thread show` reports the thread as not settled
- **THEN** the thread is reported as not settled

### Requirement: Open work of a thread
For a live, idle thread that is the item's own and whose task has no open pull request, and for one of an item run, the tick SHALL read whether its worktree shows open work, with `git` in the thread's worktree and by reading the run mark `<git dir>/agent-harness/conductor-run.json` there (`task-run-thread`, "Run mark"). It SHALL write neither. The worktree shows open work when the mark is a JSON object whose `launchKey` is the item's launch key, its `handoff` is not `waiting`, and one of these holds, in this order:
- git has an unfinished merge in the worktree (`MERGE_HEAD` exists);
- `handoff` is `null`: the thread ended its turn without handing off its phase.

A `handoff` of `waiting` is an explicit wait and SHALL never be open work, whatever else holds. A thread with a pending question or background work is `busy` and is not read. A thread whose newest turn was cancelled, interrupted or stopped SHALL show no open work: somebody may have stopped it on purpose, and it had no chance to record that. A thread without a worktree, a worktree or mark that cannot be read, and a mark of another launch key SHALL count as no open work; none of them SHALL stop the tick or hide another row. Pending checks of a pull request are no open work.

The message SHALL name what is open: the unfinished merge, or the phase that has no hand-off, told by the mark's `phase` only when it is `plan` or `implement`. No other text of the mark SHALL reach a message or a notice.

#### Scenario: Turn ended halfway through the implementation
- **WHEN** the mark's `handoff` is `null`, the task has no open pull request, and the thread has been idle for the wait of `nudgeMinutes` since a tick found that
- **THEN** the thread gets one "continue" message that says phase `implement` has no hand-off

#### Scenario: Turn interrupted
- **WHEN** the owner interrupted the newest turn, so the mark's `handoff` is still `null`
- **THEN** the thread gets no message, and the board thread gets the notice of `quiet` after 60 minutes

#### Scenario: Merge left unfinished
- **WHEN** the mark's `handoff` is `plan-reported` or `null` and `MERGE_HEAD` exists in the worktree
- **THEN** the message names the unfinished merge

#### Scenario: Plain-text question
- **WHEN** the mark's `handoff` is `waiting`, with or without an unfinished merge
- **THEN** the thread gets no message, and the board thread gets the notice of `quiet` after 60 minutes

#### Scenario: Item run stopped halfway
- **WHEN** the thread of a planning item ended its turn with `handoff` `null`
- **THEN** it gets one "continue" message like a task

#### Scenario: Mark missing, damaged or of another attempt
- **WHEN** the worktree has no mark, one that is not JSON, or one whose `launchKey` is not the item's
- **THEN** the row is `quiet` and the thread gets no message

#### Scenario: Worktree removed
- **WHEN** the thread's worktree folder no longer exists
- **THEN** the row is `quiet`, and the other items of the board are judged as usual

### Requirement: Settle reports the usage of the run
When Settle settles an item's thread, it SHALL read the usage ledger (`agent-hook-runtime`, "Usage ledger") of the sessions that belong to the thread's worktree and add to the tick's notes: the item's total tokens with the four buckets that add up to it; the share of the subagents; and the tokens by phase, by model and by host with the source.

#### Scenario: Settled task
- **WHEN** Settle settles a task whose worktree has the ledger of its thread, one subagent and one reviewer session
- **THEN** the tick's result names the total of all three, its four buckets, and the subagent's share

### Requirement: Settle reports the usage of the run: what counts
A response SHALL count once, whatever number of sessions hold it. The read SHALL be a recorded step before the helper turn and SHALL write nothing. The notes SHALL be added only when the item's outcome is `done` or `cancelled`.

#### Scenario: Response held by two sessions
- **WHEN** two sessions of the worktree hold an entry with the same host and id
- **THEN** it counts once

#### Scenario: Session of another worktree
- **WHEN** the ledger also holds a session that belongs to another worktree
- **THEN** its tokens are not counted

#### Scenario: Thread not settled
- **WHEN** the helper turn does not settle the thread
- **THEN** the notes hold no usage line, and the tick that settles it adds them

### Requirement: Settle reports the usage of the run: phases
The phase SHALL come from the run mark of the item's launch key: all usage is `plan` while the mark's phase is `plan`; with phase `implement`, usage from `phaseStartedAt` on is `implement` and earlier usage is `plan`, or `before implement` when the attempt is 2 or more. Without a mark of that key, or without `phaseStartedAt` in phase `implement`, the note SHALL say that the phase is not recorded.

#### Scenario: Plan and implement
- **WHEN** the mark has phase `implement` and `phaseStartedAt` 12:00, and responses ended at 11:00 and 13:00
- **THEN** the first counts as `plan` and the second as `implement`

#### Scenario: Mark without the time
- **WHEN** the mark has phase `implement` and no `phaseStartedAt`
- **THEN** the note says that the phase is not recorded, and the other notes are complete

### Requirement: Settle reports the usage of the run: native cost
The notes SHALL give the cost only as a host logged it, per host: on OpenCode the sum of the responses' cost, on Claude Code the sum of each session's last `cost-state` transcript line. The Claude Code cost SHALL be marked `partial` when a session has no such line, when the line says a model's cost is unknown, or when a response of the root agent follows it; the OpenCode cost when only some responses have one. A host that logged no cost SHALL be named without one.

#### Scenario: Response after the last cost line
- **WHEN** a session's transcript has a root response after its last `cost-state` line
- **THEN** the Claude Code cost is printed as `partial`

#### Scenario: One host without a cost
- **WHEN** the OpenCode responses have a cost and no Claude Code session has a `cost-state` line
- **THEN** the note gives the OpenCode cost and names Claude Code as having none logged

#### Scenario: No cost logged
- **WHEN** no session of the item has a logged cost
- **THEN** the note says that no cost was logged, and no estimate is printed

### Requirement: Settle reports the usage of the run: missing usage
A ledger without an entry for the worktree SHALL give one note that no usage was recorded, and a failed read one note with the reason. Neither SHALL change the item's outcome or keep its thread from being settled.

#### Scenario: Repository without the new hook runtime
- **WHEN** the worktree's repository has no usage ledger
- **THEN** the thread is settled and one note says that no usage was recorded

#### Scenario: Worktree is gone
- **WHEN** git cannot read the thread's worktree
- **THEN** the thread is settled and one note says that the usage was not read, with the reason
