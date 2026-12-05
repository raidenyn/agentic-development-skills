## Context

The Superspec finalize step 9 reviews the PR head and writes
`Head review: <rounds> rounds, reviewer <model>, <outcome>, head <sha>` into the PR body's orientation
section (the text between two `<!-- superspec:orientation -->` lines; `## Decided without you` follows
inside it). Step 10 then runs `gh pr ready` and arms auto-merge; step 11 keeps fixing checks and merging
the base in while auto-merge stays armed. Nothing reads the line back, so commits after it can merge
unreviewed (#141, #127).

The hooked-rules tool (`src/hooked-rules/`, built to `skills/agent-harness-hooked-rules/assets/` and
installed in `.agents/harness/hooked-rules/`) already gates shell commands: a rule with `gates`,
`exempt` and `requires` denies a matching segment while a named proof fails
(`gatedCommand` → `resolveProofs` → `requiresDenial` in `handler.mts` and `lib/deliver.mts`). Proofs are
resolved through `context.proof(name)`, each distinct name once, raced against a cutoff
`PROOF_RESERVE_MS` (1500 ms) before the 20 s `tool.before` deadline; the gate arms fail-closed first.
The only proof today is the verify gate's `verify-pass`.

Constraints:
- A handler runs in a worker; it may not start processes itself. The supervisor starts them through
  `ctx.spawn(argv, {cwd, env, timeoutMs, signal, maxBytes})` (`WorkerContext`, agent-hook-runtime spec
  "worker ... SHALL NOT spawn processes"), as `src/verify-gate/handler.mts` does. hooked-rules' turn-end
  code reads git's layout from disk for the same reason; that stays.
- Shipped tools are strict TypeScript, erasable syntax, Node built-ins only, run on Node 24; types in
  `*.types.mts`; Biome limits a function to cognitive complexity 15 and 80 lines.
- `main` has a ruleset with required checks `validate`, `harness-node24` and `check` (squash only,
  code-owner review); the owner manages it.

## Goals / Non-Goals

**Goals:**
- One check, `head-review`, used by the session gate and by CI.
- The session gate denies `gh pr ready` and `gh pr merge` on a Superspec PR whose head is not covered by
  its `Head review:` line, and says how to recover.
- A CI job that fails such a PR once it is ready.
- A harness-audit item so onboarding a repository adds both.

**Non-Goals:**
- No new review record; no change to the Superspec schema (it comes from the raidenyn/superspec fork).
- No change to the `main` ruleset or a CODEOWNERS file (owner settings).
- No gate on other merge paths (`gh api …/merge`, the web UI).
- No hook-runtime or harness event contract change.

## Decisions

### D0. Order of the check
1. Read the PR (`gh pr view`, D2) and check it is in this checkout's repository. (The stale-ref
   sweep of D11 runs between this step and the fetch.)
2. Fetch the base and head into private refs; re-check the head (D2).
3. Scope (D3 step 1): not a Superspec PR → pass with notice; nothing below runs.
4. With `--ci` (D8) and a draft PR → pass with notice.
5. Parse the record (D1) and resolve its sha.
6. Ancestry and coverage (D3 steps 2–4).
So a PR outside the scope never needs a `Head review:` line.

### D1. The record is the PR body's single `Head review:` line
Parse the body (CRLF normalised) between the first two `<!-- superspec:orientation -->` lines, up to a
line `## Decided without you` if present. A candidate is a line that starts with `Head review: ` or
`- Head review: ` (an optional list marker). Zero candidates fails (`no Head review line`); two or more
fail (`several Head review lines`). The one candidate must match
`/^(?:- )?Head review: .*, head ([0-9a-f]{7,40})\s*$/`, else it fails
(`the Head review line names no head sha`). Lines starting `Head review stopped` are not candidates,
so a cleared stop next to a newer `Head review:` line is harmless, and an uncleared stop alone is "no
`Head review:` line". The outcome text is not checked (owner's decision: any outcome passes, as in
step 10). The sha is resolved with `git rev-parse --verify <sha>^{commit}` after the fetch (D2); stderr
naming `ambiguous` gives `reviewed commit <sha> is ambiguous; write the full sha`, any other failure
`reviewed commit <sha> not found`.
*Alternative:* the `Head review round N (…, head <sha>)` lines in the archived `brainstorm.md` — rejected:
they are listings, may lag the body, and step 10 reads the body.

### D2. Which PR, which head
- PR selector from the matched segment. The unmasked text of the call (below) is split into words with
  shell quoting (`'…'`, `"…"`, backslash). `-R`/`--repo` may stand between `gh` and `pr`
  (`gh -R a/b pr merge 5` works), between `pr` and the subcommand, or after the subcommand; after `ready`/`merge` the words are read by this
  table:

  | Subcommand | Options that take a value | Options without a value |
  |---|---|---|
  | both | `-R`, `--repo` | — |
  | `ready` | — | `--undo` |
  | `merge` | `-t`, `--subject`, `-b`, `--body`, `-F`, `--body-file`, `-A`, `--author-email`, `--match-head-commit` | `--auto`, `--admin`, `-d`, `--delete-branch`, `--disable-auto`, `-m`, `--merge`, `-r`, `--rebase`, `-s`, `--squash` |

  `--opt=value` is one word; a word after `--` is an argument. The first argument is the selector
  (number, URL or branch); a second argument fails, and so does a selector starting with `-`. An unknown option, a missing value, or a selector
  or `-R` value holding `$`, `(`, `)`, a backtick, `*`, `?` or `[` fails closed
  (`cannot tell which PR <segment> names`). `-h`/`--help` count as options without a value for both
  subcommands. Checks are deduplicated by the selector and `-R` text, so one PR named two ways is
  checked twice, which is harmless.

  Where the call starts and ends: the gate pattern that matched is run on the masked segment; its match
  ends right after `ready` or `merge`, and its matched text holds any `-R`/`--repo` between `pr` and the
  subcommand (read from the same span of the unmasked text). The words after the match end are the
  subcommand's words. Shell keywords need no stop, since a segment is already split at `;`, `&`, `|`
  and newline (`gh pr merge done --auto` reads `done` as the selector). A redirection word (starting
  `<` or `>`, or digits followed by `<` or `>`) ends the read when no selector is still expected, and
  fails closed before the selector (`gh pr merge >log 5`). The read stops at a word that is `)` or
  holds `)` or a backtick: such a word is cut before that character and the read stops after it, so
  `$(gh pr ready 5)` and `` `gh pr ready 5` `` read `5`. Tests cover `if gh pr ready 5; then`,
  `x=$(gh pr merge 5 --auto)`, `` `gh pr ready` ``, `gh pr ready 5 2>&1`,
  `/usr/bin/gh pr -R a/b ready 5`, `gh pr ready 5 --repo a/b` and
  `gh pr merge --subject fix 12 --squash`. No selector: the current branch's PR (`gh pr view` with no
  argument, run in `repoRoot`). A `cd` earlier in the command is not followed: the hook's checkout is
  the one checked, on purpose; the failure text names the PR it checked.
- `gh pr view [<sel>] [-R <repo>] --json number,url,body,headRefOid,baseRefName,isDraft`. The PR's
  repository (`owner/name` from its URL) must equal the checkout's
  `origin` (from `git remote get-url origin`, normalised to `owner/name` for https and ssh forms);
  otherwise fail (`PR <url> is not in this checkout's repository`). A fork PR (head in another repo) is
  fine: its head comes from `refs/pull/<n>/head`.
- Fetch once: `git fetch --no-tags --no-write-fetch-head --refmap= --quiet origin
  +refs/heads/<base>:<p>/base +refs/pull/<n>/head:<p>/head` with
  `<p> = refs/agent-harness/head-review/<n>-<epochms>-<random>`; `--refmap=` (empty) keeps git from also moving
  `origin/<base>`; delete both refs with two `git update-ref -d <ref>` calls in parallel
  (argv only; the supervisor's spawn has no stdin) in a `finally`, after the result text is fixed. If `<p>/head` ≠ `headRefOid`, re-read the PR and fetch once more; still different fails
  (`the PR head moved during the check; run the command again`).
*Alternative:* local `HEAD` as the issue says — rejected: what merges is the PR head, and local `HEAD`
may hold unpushed commits.

### D3. Scope and coverage
1. Scope: `git diff --name-only <p>/base...<p>/head` names no path under `openspec/changes/` → pass with
   notice `not a Superspec PR`.
2. `git merge-base --is-ancestor <reviewed> <p>/head` exits 1 → `reviewed commit <sha7> is not on the
   PR head`; any other non-zero exit is `git merge-base failed: …`.
3. One call lists the commits to cover with their parents and files:
   `git log --reverse --topo-order --no-renames --name-only --format=%x00%H %P%x09%s
   <p>/head ^<reviewed> ^<p>/base` (`git log` prints no files for a merge). Each must be exempt; the
   first that is not is named (`commit <sha7> "<subject>" after the reviewed head is not covered`):
   - one parent: its files are only paths starting `openspec/changes/` (none, e.g. an empty commit,
     counts as exempt);
   - two parents: second parent is an ancestor of `<p>/base` (`--is-ancestor` exit 1: not exempt;
     other non-zero: `git merge-base failed`), and `git merge-tree --write-tree <parent1> <parent2>`
     exits 0 with a first output line equal to `git rev-parse <c>^{tree}`; exit 1 (conflict) or a
     different tree → not exempt; exit 129 → `Git 2.38 or newer is needed (git merge-tree
     --write-tree)`; any other exit → `git merge-tree failed: …`;
   - no parent or three or more → not exempt.
4. Otherwise pass.
Only two-parent commits cost further calls, so a long chain of one-parent fixes stays one call.

### D4. Failure texts and recovery
Every failure starts `head-review: ` and ends with the recovery:
`Recover: run the finalize head review (step 9) on the current head (first gh pr ready <n> --undo if
the PR is ready), then gh pr ready <n> and gh pr merge <n> --auto again. The owner can run the command
by hand.` (Turning a PR back into a draft turns auto-merge off, so it is armed again.) A failure
before the PR number is known (`gh` missing, unauthenticated, `gh pr view failed`, `cannot tell
which PR`, no process runner) ends with `Fix the problem above and run the command again. The owner can
run the command by hand.` instead. Tool problems have their own texts: `gh is
not installed` (the runner's error, from the supervisor or `execFile`, reads `spawn gh ENOENT`;
`git is not installed` likewise for `spawn git ENOENT`; the runner turns a rejected spawn into
`{code: null, error}` so every step sees one shape), `gh is not authenticated (gh auth status)` (a
`gh` exit whose stderr mentions `gh auth login` or `authentication`; other `gh` failures are
`gh pr view failed: <first stderr line>`), `git fetch failed: <first stderr line>`,
`git <x> failed: <first stderr line>`, `Git 2.38 or newer is needed (git merge-tree --write-tree)`,
and `<step> timed out`. A notice (not a Superspec PR; a draft in CI) passes: the proof is `null`, the
CLI prints the notice and exits 0.

### D5. Runner and time budget
`lib/head-review.mts` exports `checkHeadReview({selector, ghRepo, runner, deadline, ciDraftPass})`
(the runner is bound to the checkout and the signal; `ghRepo` is the `owner/name` for `gh -R`) returning `{ok: true, notice?} | {ok: false, text}`. The runner is
`(argv, timeoutMs) => Promise<{code, stdout, stderr, timedOut, truncated, error?}>`, bound to
`cwd: repoRoot` when it is made: in the handler it wraps `ctx.spawn` (with `maxBytes` 1 MiB, `signal`),
in the CLI `child_process.execFile` (`maxBuffer` 1 MiB; its `ERR_CHILD_PROCESS_STDIO_MAXBUFFER` rejection is
mapped to `truncated`). A `truncated`
result, in either runner, fails the step with `<step> output was over 1 MiB` and is never parsed: a cut
`rev-list` would drop the oldest commits. `deadline` is
the check's own end: in the handler `ctx.deadline − PROOF_RESERVE_MS − 1100 ms`, in the CLI now + 60 s. Deleting the
private refs gets its own 500 ms after that end (plus the runner's 100 ms settle), so it runs after a
timeout and still ends 300 ms before the cutoff.
Each call gets the time left until it (no per-call cap); with none left, or a runner `timedOut`, the
step fails as `<step> timed out`, so the text is the step's own and arrives before `resolveProofs`'
cutoff. `Ctx` in `handler.mts` is widened to `Partial<Pick<WorkerContext, 'lock' | 'spawn'>>`, as
`src/verify-gate/handler.mts` has. `tool.json`'s `tools` stays `["shell", "skill"]`. The factory
`createHookedRulesHandler` takes an optional `runner` (as verify-gate's factory takes `runCommand`);
tests inject a fake runner there. Otherwise the runner wraps `ctx.spawn`; if that is absent too, the
proof fails (`head-review: no process runner in this host`).
*Alternative:* `child_process` directly in the worker — rejected: the runtime spec forbids it and its
processes would outlive a killed worker.

### D6. Built-in proof in the handler, once per segment
`head-review` is a reserved built-in name: `gatedCommand` builds `names` (all required names, used
for the fail-closed text, which so names `head-review`) as today, and removes `head-review` only from
the list passed to `resolveProofs`, so `ctx.proof('head-review')` is never called. After `requiredRules`, the handler finds
for each applying rule that requires `head-review` the masked segments that match its gates and not its
exempts; for each distinct (selector, repo) of those segments it runs the check, in parallel with the
`context.proof` calls for the other names and under the same cutoff. The results join, in segment order,
into one failure text for `head-review` (blank-line separated; `null` when all pass), which goes into
the proof map under `head-review`, so `requiresDenial` and the ledger work unchanged. A runtime proof
named `head-review` from another handler is never called. Selector parsing needs the unmasked text of the matched segment: a new `segmentSpans(masked)` in
`lib/deliver.mts` returns each segment's start and end offsets (split at the same characters as
`segments`); masking keeps offsets, so the same span of the original command is the segment's text.
`segments` stays as it is.
*Alternative:* a runtime proof in a new handler — rejected (brainstorm, Alternative A): no command.

### D7. Rule file and patterns
`.agents/hooked-rules/repo-head-review-ready.md`:
- `gates`: one pattern, built on the command-position prefix of `repo-commit-types.md` and the example
  in `skills/agent-harness-hooked-rules/SKILL.md` (start or after `;`, `&`, `|`, newline, `(` or
  backtick; past assignments whose value holds none of `;&|()` or a backtick, and the allowed leading
  words; a path before the program). That prefix, unlike `repo-push-verified.md`'s segment-start one,
  gates `x=$(gh …)` and `` `gh …` ``: the assignment stops before `(`, which then starts the command.
  After it: `gh`, then any `-R`/`--repo` group, then `\s+pr`, then any `-R x`, `-Rx`, `--repo x` or `--repo=x` (a quoted value included, which
  masking turns into quotes and spaces), then `\s+(?:ready|merge)\b`.
- `exempt`: a segment with `--undo` after `ready`, and one with `--disable-auto` after `merge`, as whole
  words. A segment with both `--auto` and `--disable-auto` is exempt (`gh` rejects it).
  A no-value option written `--flag=<value>` (`--undo=false`, `--auto=true`) fails closed in the reader
  and is never exempt.
  `-h`/`--help` are not exempt (`gh pr merge 5 --auto --subject --help` would arm auto-merge): the
  selector table reads them as options without a value, so `gh pr ready --help` is checked too.
- `requires: ["head-review"]`; body: what the gate checks, the recovery, and that the owner may run it.
The `AGENTS.md` pointer block is regenerated with
`node .agents/harness/hooked-rules/cli.mjs pointers` (CI runs `pointers --check`). Tests cover the patterns like the existing shipped ones
(command position, `&&`, `if`, global options, a quoted `-R 'a/b'` value, which masking turns into
quotes and spaces, mention not gated, long-input bound).

### D8. CLI command
`node cli.mjs head-review [--pr <n|url|branch>] [--ci] [--repo DIR]`. `--repo DIR` is the checkout,
the same flag and default as the other commands; the GitHub repository comes from `GH_REPO` (passed to
`gh` as is) or the checkout's `origin`, never from a flag. It runs D0 with `execFile`, prints the notice
to stdout or the failure to stderr, and exits 0 (pass or notice) or 1 (failure). A usage error (an
unknown argument, `--pr` without a value, `--pr` or `--ci` on another command) exits 1 through
`io.fail`; an unknown command still prints USAGE and exits 2, as today. `--ci` makes a draft PR pass with the notice
`draft PR; checked again when marked ready`. The USAGE line becomes
`usage: node cli.mjs install|update|check|pointers [--check]|head-review [--pr X] [--ci] [--repo DIR]`.

### D9. Workflow
`.github/workflows/head-review.yml`, job `head-review`:
- `on: pull_request` types `opened, edited, synchronize, reopened, ready_for_review`;
  `permissions: contents: read, pull-requests: read`; `concurrency:` with `group: head-review-${{ github.event.pull_request.number }}` and
  `cancel-in-progress: true`.
- `actions/checkout` (pinned SHA as in `pr-title.yml`) at `base.sha`, `fetch-depth: 0`,
  `persist-credentials: false`; `actions/setup-node` with `.nvmrc`.
- Step: if `.agents/harness/hooked-rules/lib/head-review.mjs` is missing, print a notice and exit 0.
  Else `gh auth setup-git` and
  `node .agents/harness/hooked-rules/cli.mjs head-review --pr "$PR" --ci` with `GH_TOKEN:
  ${{ github.token }}`, `PR: ${{ github.event.pull_request.number }}`, `GH_REPO:
  ${{ github.repository }}`.
No workflow linter runs today. A unit test, `scripts/head-review-workflow.test.mts` (run by
`test:unit`), reads the file as text and matches its key lines with regexes (Node built-ins only): the
triggers, the permissions, the checkout `ref` and `fetch-depth: 0`, the bootstrap test and the CLI call.
The build picks up `src/hooked-rules/lib/head-review.mts` by itself and writes `lib/head-review.mjs`;
nothing is listed in `src/build.json`.

### D10. Harness-audit item and skill docs
`skills/harness-audit/SKILL.md` gains a new last item of section C, `C16. Review covers the merged head`,
after C15 and before D1, so no ID, title or base priority changes and the walk order A1 → I7 visits it
after C15:
- **What:** an independent review records the commit it covered, and nothing merges a later commit
  without a new review, except commits that touch only OpenSpec change folders (`openspec/changes/`) and clean merges
  of the base branch; enforced at the moment an agent marks a PR ready or arms auto-merge, and in CI.
- **Detect:** a hook that denies the agent's ready/merge commands while the review record does not
  cover the PR head; a CI job doing the same check; whether the forge requires that job.
- **Add:** one task with the missing steps: (1) the agent-side gate, for a repository with the
  hooked-rules handler installed a rule file requiring the `head-review` proof (the
  `agent-harness-hooked-rules` skill, as C15 points to it), else a hook with the same check;
  (2) a CI job that runs the check from the base commit; (3) make that job a required status check in
  the forge's branch rules.
- **Applies when:** agents open and merge PRs after an independent review step. P1.
- **Backed by:** own research, Dec 2026 (unreviewed fixes merged after the last review round) ·
  **Confidence:** Med.
It names no concrete tool: hooks, CI, required checks and branch rules are host and forge features,
and the skill it points to is this repository's own, as C15 does. `skills/agent-harness-hooked-rules/SKILL.md`
documents the built-in `head-review` proof, the CLI command and the workflow.

### D11. Command and runner edge cases
- **Line continuation:** a matched segment whose unmasked text ends in an unescaped `\` fails closed
  with `the command continues on the next line; write gh pr ready/merge on one line` (the segment split
  at newlines cannot see the rest; `gh pr ready 5 \⏎ --undo` is then denied too, with this text).
- **Two calls in one segment:** a second gate match in the same segment after the first match's end
  fails closed (`cannot tell which PR <segment> names`).
- **Comment:** the read stops at the first word whose first character the mask blanked (a `#` comment).
- **Groups:** a `$(…)` (balanced parentheses) or a backtick pair is read as one word; an unterminated
  quote, `$(` or backtick fails closed. Such a word as the selector or `-R` value fails closed; as
  another option's value it is fine (`--match-head-commit $(git rev-parse HEAD)`).
- **Attached short options:** `-Ra/b` and `-tfoo` carry their value; a cluster of no-value short
  options (`-sd`) is read letter by letter by the table; any unknown letter fails closed.
- **Environment:** a `GH_REPO=` or `GH_HOST=` assignment before `gh` fails closed (`cannot tell which repository
  <segment> targets`), as the check would read another repository.
- **Repository comparison:** `owner/name` compared case-insensitively; a renamed repository whose
  `origin` still has the old name fails, and so does a fork clone whose `origin` is the fork while the
  PR is upstream (both listed).
- **Also listed:** a segment that matches an exempt pattern is never read, so a second call in it
  (`gh pr merge 5 --auto $(gh pr ready 5 --undo)`) is not checked; a multi-line quoted value
  (`--body "a⏎b"`) splits the segment and is denied as `cannot tell which PR`; the reference doc tells
  the agent to use `--body-file` instead.
- **Runner:** the runner settles on its own timer at `timeoutMs + 100` even if the child has not closed
  (the supervisor's SIGKILL can come 5 s later), and sets `GIT_TERMINAL_PROMPT=0` and
  `GH_PROMPT_DISABLED=1` so a credential prompt fails fast instead of timing out. Every `git` call
  passes `-c core.quotePath=false -c log.showSignature=false -c log.diffMerges=off -c
  diff.ignoreSubmodules=none`, and the fetch `--no-recurse-submodules`, so user settings cannot change the
  output it parses.
- **Stale refs:** at the start of a check, `git for-each-ref --format=%(refname)
  refs/agent-harness/head-review/` lists them, and those whose `<epochms>` is over 10 minutes old are
  deleted with `git update-ref -d`, within the check's deadline; a failure there is ignored.
- **Precedence:** after the match end, a `$(` or an opening backtick starts a group read as one word;
  a `)` or backtick with no open group stops the read (so `` `gh pr ready 5` `` reads `5`).
- **Not gated (listed):** a continuation before the subcommand (`gh pr \⏎ merge 5`) matches no
  segment; `export GH_REPO=x/y` in an earlier segment is not seen; prefix forms the shared
  `repo-commit-types.md` prefix does not cover (`X=$(cmd) gh …`, a quoted assignment such as
  `GH_REPO="x/y" gh …`, `time -p`, `env -u X`, `sudo -E`, `xargs gh …`, `bash -c "gh …"`) are not
  gated, so the `GH_REPO=` fail-closed rule holds only for unquoted values.
- **Markers:** a marker line is `<!-- superspec:orientation -->` alone on its line after trimming;
  fewer than two marker lines is `no Head review line`.

## Risks / Trade-offs

- [A push after auto-merge is armed merges unreviewed until `head-review` is a required check] → listed
  in the PR for the owner to add to the `main` ruleset.
- [The schema's step 11 never returns to step 9] → the failure text carries the recovery; a follow-up
  for the superspec fork is listed in the PR. The spec names it as an open path.
- [A PR can edit `.github/workflows/head-review.yml` itself] → only the check's code comes from the base;
  guarding workflow files is an owner setting, listed in the PR.
- [Network in a `tool.before` hook: slow or offline denies `gh pr ready`] → bounded calls with their own
  texts; the owner can run the command by hand.
- [An option value that spells `--undo` or `--disable-auto` (`--subject --undo`) makes a segment exempt]
  → named as an open path; the CI check still applies.
- [The record is self-attested: whoever can edit the PR body can write a `Head review:` line] → the
  gate stops accidental merges of an unreviewed head, not a deliberate bypass; named as an open path.
- [An owner PR that touches only `openspec/changes/` (an archive fix) is in scope and fails with
  `no Head review line` once the check is required] → the owner merges it by hand or writes the line;
  listed in the PR.
- [A PR without `openspec/changes/` paths is not checked] → intended (owner's and dependency PRs); a
  Superspec change always adds its folder.
- [`merge-tree` output differs across Git versions for a clean merge] → compare tree ids only, require
  Git ≥ 2.38, test against real repositories in integration tests.

## Migration Plan

Additive. Install: hooked-rules `tool.json` version bump, `pnpm run harness:update`. Other repositories
opt in by adding the rule file and workflow (harness-audit item). Rollback: delete the rule file and
the workflow; the built-in proof is unused without a rule.

## Open Questions

None.
