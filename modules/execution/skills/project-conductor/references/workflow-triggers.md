# Workflow triggers: the timer and the webhook

For a board whose settings block names this server, the timer and the webhook are the server's, not a thread's: one timer every 10 minutes and one `github` webhook serve every board the server conducts. `secret` and `register-hook` are the owner's, run in their own terminal and never in a thread: the secret and the hook's token must not enter one. The other commands on this page may run in a thread.

Everything below runs as `node <skill>/assets/conductor/cli.mjs <command>`, where `<skill>` is this skill's installed folder as [onboarding-github.md](onboarding-github.md) defines it. The placeholders are `<board URL>`, `<repo>` as `<owner>/<name>`, `<origin>` as `https://…`, and `<dir>` for a workflows folder that is not the default.

## Install

`install` writes this server's workflow definitions and templates into the workflows folder, `<T3 home>/workflows` or the folder `T3CODE_WORKFLOWS` names: the entry file `project-conductor.mjs`, which registers the workflows `project-conductor-task`, `project-conductor-switch`, `project-conductor-tick` and `project-conductor-smoke`, and the `project-conductor/` modules and templates the entry imports. The tick carries the two triggers: a timer of 10 minutes, and the `github` webhook. It prints `installed <n> files`.

- `install --project <folder>` also records the keeper folder, the folder T3 opens for a repository, after checking it is a T3 project. `install --dir <dir>` installs elsewhere.
- It refuses while any run of them is unfinished, paused ones and those of an earlier version included, and names it; it then writes nothing. Only `--project` still records the keeper folder, and only while every installed file matches.
- After an install that replaced another, ask the owner to restart the T3 server: a changed definition is not picked up without it.
- `check` prints each file that is `missing`, `differing` or `extra`, and exits non-zero when there is one.
- `remove` deletes the installed files and every store entry under `project-conductor/`, and keeps the GitHub hooks and the secret file. It refuses like `install`. A board is released by naming another conductor in its settings block; its task threads go on, and the owner merges or restarts them from there.

## The webhook's gate

GitHub calls the tick's hook for every delivery, a `GET` included, so the tick itself refuses before it reads any board. In this order:

1. the request is a `POST`;
2. the secret file, `<T3 home>/userdata/secrets/project-conductor-webhook`, is a regular file, not a symbolic link, owned by the server's user and with no group or other permission bit, and it can be read;
3. `x-hub-signature-256` is the raw body's HMAC SHA-256 under that secret;
4. `x-github-event` is `issues` or `pull_request`, the body's `action` is `closed`, and the `closed_at` of the issue or pull request is a valid time no older than 10 minutes and not in the future;
5. the delivery names its repository, its `x-github-delivery` id and its `x-github-hook-id`.

Any refusal ends that run `skipped` and reads no board. Every delivery is recorded by its id, so a redelivered id never runs twice; a delivery within 120 seconds of the last one that this hook started is skipped as coalesced, and the close it reports is left to the next timer tick. A refused secret or signature is counted with its reason and time, and the status shows it.

## The secret

`secret` creates the secret file: 32 random bytes as hex, mode 0600, and prints only its path. `secret --stdin` stores a value the owner supplies on standard input instead, at least 32 characters, read without echo and never printed, for an owner who wants to register a hook by hand. An existing file is replaced only with `secret --replace`, which writes a fresh 0600 file and renames it over the old one. The secret is never printed, journaled, stored or sent to a thread; code reads it only inside the step that verifies a delivery or registers a hook. `remove` keeps it.

## Register the hook

`register-hook --board <board URL> <repo> --origin <origin>` registers this server's tick hook for one repository of one board. Before each write it reads fresh that the board names this server, or is held (`conductor: held`) while onboarding prepares it, and holds an item of the repository, and otherwise writes nothing.

- **Admin first.** It reads the agent's admin permission of the repository. Without it GitHub answers 404 even for a repository the agent owns, and the token then lacks the scope `admin:repo_hook`: give the owner `gh auth refresh -h github.com -s admin:repo_hook` and the owner steps below.
- **With admin,** it reuses the hook whose `config.url` equals the full intended URL, the recorded origin and this server's hook path from `t3 workflow hooks --json`, and updates its events, content type or active flag when they differ. It sets that hook's secret on every run, so a replaced secret reaches the hook. With no such hook it creates one with the secret, content type `json` and the events `issues` and `pull_request`. It reads the hook back.
- **Another server's hook** is left alone and reported: one whose path holds this server's hook name but another origin or token. While one exists the command neither creates nor changes a hook, until the owner names it with `--replace-hook <id>`.
- **`--confirmed`,** when the owner says they added the hook by hand: with admin the hook is found and read back (`reused`), and without admin it is recorded as confirmed and not verified. A `--confirmed` that finds a readable hook that is not right is refused.
- The origin is recorded in `project-conductor/webhook/origin`, and the trigger check compares the full URL against it; with none recorded it compares the path and reports the origin as not verified.
- The full URL holds the hook's token, which is redacted in every output except the owner steps below.

## Owner steps

When the agent is not an admin, or GitHub refuses the write, the command tries nothing else, records the repository as an outstanding owner step, and prints this block and nothing more:

```text
Webhook owner steps for <repo>: <why>
1. Open https://github.com/<repo>/settings/hooks and add a webhook.
2. Payload URL: <the full hook URL>
3. Content type: application/json
4. Secret: the one you stored with `cli.mjs secret --stdin`.
5. Events: Issues and Pull requests.
6. Then confirm it: cli.mjs register-hook --board <board URL> <repo> --confirmed
```

A repository with these steps is an outstanding owner step, which the missed-event diagnosis respects, until the owner confirms or a later check reads the hook and finds it right.

## Smoke run

`smoke --board <board URL>` starts the workflow `project-conductor-smoke` for the board under a fresh key, waits for it up to 15 minutes and prints one line per check: `settings` (the block, `model.plan` and `model.implement` resolve, the keeper folder is verified; a `model.switch` that does not resolve is only noted), `store` (an entry under `project-conductor/smoke/` is written, read back and deleted), `turn` (one agent turn in the keeper folder, on `model.switch` or else `model.implement`, returns a random word) and `same thread` (a second turn in that thread returns the word of the first message). It stops at the first failure and exits 0 only when all four passed. It runs on a held board too, writes nothing on GitHub, and does not prove opening a task thread, the model switch, the pull request watch, the timer or the webhook. When the wait runs out it prints the run id, cancels nothing and exits 1; when the workflow is not installed it starts nothing and names the install. Onboarding runs it before a board is activated.

## Check the triggers

`status --board <board URL> --check-triggers` runs the check the way a timer tick does. It changes nothing on GitHub and nothing in the installation; it only updates its own stored records of each repository: the last check time, a first-conducted time when it has none, and, when it reads a right hook, the end of an outstanding owner step. The missed-event diagnosis counts only closes after a repository's last check, so a check run before that diagnosis hides what was already missed: it re-baselines the diagnosis, and it is not a substitute for it. It compares the installed definition file's triggers with the two the tick must have (the 10 minute timer and the `github` webhook; a missing or differing trigger means installing again) and each repository's hook with the full intended URL (a missing, inactive or differing hook means `register-hook`; a hook the agent cannot read is the owner steps, reported as an owner step and not verified).

With `--read-only`, it makes the same comparison and the same report and writes no store entry at all, so it does not move the bounds of the missed-event diagnosis: onboarding surveys the hooks with it, and a dry run or a repeat run too. It cannot be combined with `--repair`.

With `--repair`, after a fresh read that the board names this server: when a trigger of the tick is missing or differs and no run is unfinished, it installs the workflow files again, and it prints the re-registration command, or the owner steps, for every repository of the board when the hook's path changed or was missing. It never runs as part of every tick.

## Diagnose a missed event

A close or a merge is missed when all of these hold: it happened more than 10 minutes ago; it came after the repository's last accepted webhook delivery, and not within 120 seconds of it; it came after the repository's last check and after this server first conducted a board holding that repository; and the repository is not an outstanding owner step. The diagnosis runs on a timer tick only, never on a webhook tick or a tick started by hand. It is diagnosed once, and the tick's result names the repositories whose deliveries are missing. A plain status then names the stored records behind that: each repository's last check, any outstanding owner step, and when this server first conducted a board holding it, with the full check above as the next step. A refused delivery is counted with its reason and time, and the status shows it.
