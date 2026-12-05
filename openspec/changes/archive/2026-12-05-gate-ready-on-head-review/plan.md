# Head Review Gate Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deny `gh pr ready` / `gh pr merge` in agent sessions, and fail a CI job, while a Superspec PR's `Head review:` line does not cover its head (issue #146).

**Architecture:** One check, `checkHeadReview`, in `src/hooked-rules/lib/head-review.mts`, driven through an injected process runner. The hooked-rules handler resolves the reserved proof `head-review` itself, once per PR a gated segment names, through the supervisor's `ctx.spawn`; the hooked-rules CLI runs the same check with `execFile` for CI.

**Tech Stack:** strict TypeScript (erasable syntax), Node 24 built-ins, `node:test`, `git` ≥ 2.38, `gh`, GitHub Actions.

**Spec:** `openspec/changes/gate-ready-on-head-review/design.md` (decisions D0–D11) and `specs/head-review-coverage/spec.md`, `specs/hooked-rules-delivery/spec.md`, `specs/harness-audit-checklist/spec.md`. Read the design section a task names before starting it.

**Task map:** tasks.md 1.1 → Task 1; 1.2 → Task 2; 2.1 → Task 3; 2.2 → Task 4; 2.3 → Task 5; 3.1 → Task 6; 3.2 → Task 7; 4.1–4.3 → Task 8. Tick a tasks.md box when its plan task is committed.

## Global Constraints

- Shipped code only in `src/hooked-rules/`; never edit `skills/*/assets/` or `.agents/harness/` by hand; `pnpm run harness:update` rebuilds them.
- Types in `*.types.mts`; no non-erasable syntax; Biome: cognitive complexity ≤ 15, ≤ 80 lines per function; no new or raised override.
- The worker never starts a process itself: handler processes go through `ctx.spawn` or the factory's `runner`.
- Every failure text starts `head-review: `; every failure ends with the recovery line of spec "Head-review check: failure texts" (with the PR number) or, before the PR number is known, the no-PR line of the same spec, verbatim.
- Recovery line: a failure after the PR number is known ends with `RECOVERY(n)`; a failure before it (`gh` missing, unauthenticated, `gh pr view failed`, `cannot tell which PR`, `cannot tell which repository`, the line-continuation text, `no process runner`, and a timeout or over-1 MiB output of `gh pr view` or of the stale-ref sweep; `resolveHeadReview` adds the `head-review: ` prefix and `RECOVERY_NO_PR` to the reader's bare texts) ends with `RECOVERY_NO_PR` = `Fix the problem above and run the command again. The owner can run the command by hand.`
- Proof cutoff: `PROOF_RESERVE_MS` = 1500; the check's own end in the gate is `ctx.deadline − 2600` (`PROOF_RESERVE_MS` + 1100). The result text is fixed before cleanup starts. The cleanup is two `git update-ref -d <ref>` calls run in parallel (argv only: the supervisor's `ctx.spawn` has no stdin), called once the fetch has been attempted (never before it, when no refs exist), even after a timeout: each gets `min(500, deadline + 700 − now)`, `deadline` being `HeadReviewInput.deadline`, so with the runner's 100 ms settle it ends by `ctx.deadline − 1800`, 300 ms before the cutoff; it is exempt from the "no time left" rule; in the CLI start + 60000 ms. Output limit 1 MiB (1048576 bytes), truncation fails the step.
- Private refs: `refs/agent-harness/head-review/<n>-<epochms>-<random>/{base,head}`, deleted in `finally`; refs whose `<epochms>` is over 10 minutes old are swept at the start (a pid check would misjudge another container on the same repository).
- Conventional Commits; `hooked-rules` `tool.json` version `0.8.0` → `0.9.0` once.
- Integration tests under `tests/integrations/hooked-rules/` load the built copy (`ASSETS.hookedRules` from `tests/support/assets.mts`), never `src/`: run `pnpm run build` before every integration-test step and before every commit that changes `src/hooked-rules/`, and commit the rebuilt `skills/agent-harness-hooked-rules/assets/` with it, so `build:check` holds on each commit.
- Until Task 8 runs `harness:update`, the installed 0.8.0 handler does not know `head-review`; with Task 5's rule in place it would deny every `gh pr ready`/`merge` in this session. Do not run those before Task 8, in any session on this branch. Nothing else depends on the installed copy matching the assets before then: `scripts/verify.mts` does not compare them, and `build:check` compares only `src/` with `skills/*/assets/`.

## Review Focus

- A `Head review:` quoted under `## Decided without you` or in a list must never count — tested in Task 1 (`record below Decided without you`).
- A conflict-resolved merge of `main` must not pass — Task 2 integration (`hand-resolved base merge fails`).
- Unquoted `--subject --help` must not skip the check — Task 3 (`help word as value is checked`).
- `origin` given as `git@github.com:a/b.git` vs PR URL `https://github.com/a/b/pull/5` must match — Task 1 (`ssh origin matches https PR`).
- A slow fetch in the gate must deny with its own text before the 1500 ms cutoff — Task 4 (`slow fetch denies with own text`).

---

### Task 1: The check core (`lib/head-review.mts`)

**Files:**
- Create: `src/hooked-rules/lib/head-review.mts`, `src/hooked-rules/lib/head-review.types.mts`
- Test: `src/hooked-rules/lib/head-review.test.mts`

**Interfaces:**
- Produces (in `head-review.types.mts`):
  - `type RunResult = { code: number | null; stdout: string; stderr: string; timedOut: boolean; truncated: boolean; error?: string }`
  - `type Runner = (argv: readonly string[], timeoutMs: number) => Promise<RunResult>` (already bound to the checkout's cwd; the runners of Tasks 4 and 6 set `GIT_TERMINAL_PROMPT=0` and `GH_PROMPT_DISABLED=1` in its environment and settle on their own timer at `timeoutMs + 100`; design D11)
  - `type HeadReviewInput = { selector: string | null; ghRepo: string | null; runner: Runner; deadline: number; ciDraftPass: boolean }` (`ghRepo`: the `owner/name` for `gh -R`; the CLI passes `null` and `gh` reads `GH_REPO` from the environment)
  - `type HeadReviewResult = { ok: true; notice?: string } | { ok: false; text: string }`
- Produces (in `head-review.mts`): `checkHeadReview(input: HeadReviewInput): Promise<HeadReviewResult>`, `parseRecord(body: string): { sha: string } | { error: string }`, `repoSlug(url: string): string | null`, `RECOVERY(n: number): string`, `RECOVERY_NO_PR: string`, `HEAD_REVIEW = 'head-review'`.

- [ ] **Step 1: Write failing tests** with a fake runner (an ordered list of `[RegExp, RunResult]` matched against `argv.join(' ')`, recording calls; regexes, since the fetch and `update-ref` argv carry the random private-ref path). Tests, each asserting the exact text:
  - `parseRecord`: valid line → sha; `- Head review: …, head abc1234` → sha; none → `no Head review line`; two → `several Head review lines`; `Head review: 2 rounds` → `the Head review line names no head sha`; only a `Head review stopped` line → `no Head review line`; `record below Decided without you` → `no Head review line`; CRLF body parses.
  - `repoSlug` (compared lower-cased; a PR URL first loses its `/pull/<n>` tail, then the last two path segments of any URL or path are taken, `.git` dropped, so a local bare `origin` at `<tmp>/a/b.git` is `a/b`, and the integration tests of Tasks 2 and 6 put their bare `origin` there and the fake `gh` returns `https://github.com/a/b/pull/5`): `https://github.com/A/B/pull/5`, `https://github.com/a/b.git`, `git@github.com:a/b.git`, `ssh://git@github.com/a/b` → `a/b`; test `ssh origin matches https PR`.
  - `checkHeadReview` (D0 order): not a Superspec PR → `{ok:true, notice:'not a Superspec PR'}` and no record read; draft with `ciDraftPass` → notice `draft PR; checked again when marked ready`; another repo → `head-review: PR <url> is not in this checkout's repository`; head moved twice → `head-review: the PR head moved during the check; run the command again`; ambiguous sha; not an ancestor (exit 1) vs `git merge-base failed: …` (exit 128); one-parent commit outside `openspec/changes/` → `commit <sha7> "<subject>" after the reviewed head is not covered`; merge-tree exit 1, exit 129 (`Git 2.38 or newer is needed (git merge-tree --write-tree)`), other exit; three parents; `spawn gh ENOENT` → `gh is not installed`; `spawn git ENOENT` → `git is not installed`; gh stderr `gh auth login` → `gh is not authenticated (gh auth status)`; `truncated` → `git log output was over 1 MiB`; `timedOut` → `git fetch timed out`; deadline already past → `<step> timed out` without calling the runner and with no `update-ref` call; a `gh pr view` failure → no `update-ref` call; every failure after the PR is read ends with `RECOVERY(n)`, and `gh is not installed` ends with `RECOVERY_NO_PR`; the `git update-ref -d` calls for both private refs happen after a failure and after a fetch timeout (`refs removed after a timeout`); a body with one marker line → `no Head review line`; stale refs whose name carries a time over 10 minutes old are deleted at the start; a `Head review:` line outside the orientation markers → `no Head review line`; `git rev-parse` stderr `ambiguous` → `reviewed commit abc1234 is ambiguous; write the full sha`.
- [ ] **Step 2: Run** `node --import ./tests/support/unit-preload.mts --test src/hooked-rules/lib/head-review.test.mts` — Expected: FAIL (module missing).
- [ ] **Step 3: Implement** per design D0–D4 and D11 (markers, stale refs, git `-c` options). Command lines, exactly:
  - `gh pr view [<sel>] [-R <repo>] --json number,url,body,headRefOid,baseRefName,isDraft`
  - `git remote get-url origin`
  - `git fetch --no-tags --no-write-fetch-head --refmap= --quiet origin +refs/heads/<base>:<p>/base +refs/pull/<n>/head:<p>/head`
  - `git rev-parse <p>/head`, `git diff --name-only <p>/base...<p>/head`, `git rev-parse --verify <sha>^{commit}`, `git merge-base --is-ancestor <a> <b>`
  - `git log --reverse --topo-order --no-renames --name-only --format=%x00%H %P%x09%s <p>/head ^<reviewed> ^<p>/base`
  - `git merge-tree --write-tree <p1> <p2>`, `git rev-parse <c>^{tree}`, `git update-ref -d <p>/base` and `git update-ref -d <p>/head` (in parallel), `git for-each-ref --format=%(refname) refs/agent-harness/head-review/` (stale sweep). Every `git` call is prefixed `git -c core.quotePath=false -c log.showSignature=false -c log.diffMerges=off -c diff.ignoreSubmodules=none`, and the fetch also takes `--no-recurse-submodules`.
  Each call's timeout = `deadline − Date.now()`; ≤ 0 fails as timed out. A runner `error` other than ENOENT gives `<command> failed: <error>`; a non-zero exit gives the step's own text as listed above. Split into small functions (one per D0 step) to stay under the Biome limits.
- [ ] **Step 4: Run** the test file with `node --import ./tests/support/unit-preload.mts --test` — Expected: PASS. Run `pnpm run typecheck && pnpm run lint` — PASS.
- [ ] **Step 5: Commit** (after `pnpm run build`, with the rebuilt `skills/agent-harness-hooked-rules/assets/`) `feat(hooked-rules): add the head-review check`.

### Task 2: Integration test against real git

**Files:**
- Create: `tests/integrations/hooked-rules/head-review.test.mts` (fake `gh` script written to a temp dir prepended to `PATH`, printing a JSON fixture)

**Interfaces:**
- Consumes: `checkHeadReview`, `Runner` from Task 1; a local `execFile` runner in the test.

- [ ] **Step 1: Write tests** building a bare `origin` with `main`, a feature branch pushed to `refs/pull/5/head`, and a clone: `covered head passes`; `receipts after the record pass` (commit touching only `openspec/changes/archive/x/finalize.md`); `clean base merge passes`; `hand-resolved base merge fails` (names the merge); `feature-branch merge fails` (the pulled-in commits touch only `openspec/changes/`, so the merge is the one named); `rebased branch fails` (`is not on the PR head`); `two checks at once` (two PRs, `Promise.all`, both correct); `private refs removed` (the test first pushes a new commit to the bare `origin`'s `main` so the clone's `origin/main` is behind; after the check `git for-each-ref refs/agent-harness/head-review` is empty and `origin/main` is unchanged).
- [ ] **Step 2: Run** `pnpm run build`, then `node --import ./tests/support/isolate-home.mts --test tests/integrations/hooked-rules/head-review.test.mts` (the test imports `checkHeadReview` from `ASSETS.hookedRules`'s `lib/head-review.mjs`) — Expected: PASS; fix Task 1 code if any fails.
- [ ] **Step 3: Commit** `test(hooked-rules): cover head-review with real repositories`.

### Task 3: Segment spans and the selector reader

**Files:**
- Modify: `src/hooked-rules/lib/deliver.mts` (add `segmentSpans` next to `segments`, line ~81, and `headReviewSegments`; `requiredRules` shares its per-segment predicate)
- Create: `src/hooked-rules/lib/selector.mts`, `src/hooked-rules/lib/selector.types.mts`
- Test: `src/hooked-rules/lib/selector.test.mts`

**Interfaces:**
- Produces: `segmentSpans(masked: string): { start: number; end: number }[]` (split at `;`, `&`, `|`, `\n`, same as `segments`).
- Produces: `GATE_SOURCE` in `tests/support/head-review-gate.mts` (a test-only module outside `src/`, so the build does not ship it, imported by `selector.test.mts` and Task 5's test), the exact regex source Task 5 writes into the rule (JSON-escaped there):
  `(?:^|[;&|\n(`])\s*(?:(?:[A-Za-z_]\w*=[^\s;&|()`]*|env|command|sudo|time|nohup|exec|nice(?:\s+-n\s*[^-\s]\S*|\s+-\d+)?|if|elif|while|until|then|do|else|\{|!|timeout\s+\S+)\s+)*(?:[^\s;&|()`]*/)?gh(?:\s+(?:-R|--repo)(?:=|\s+|(?=[^\s=]))(?:"[^"]*"|'[^']*'|\S+))*\s+pr(?:\s+(?:-R|--repo)(?:=|\s+|(?=[^\s=]))(?:"[^"]*"|'[^']*'|\S+))*\s+(?:ready|merge)\b`
- Produces: `headReviewSegments(rule: Rule, command: string): { masked: string; original: string }[]` in `lib/deliver.mts`: masks the command once, walks `segmentSpans`, and keeps the segments where some `rule.gates[i].regex` matches and no `rule.exempt[j].regex` does (the same per-segment test `requiredRules` uses; refactor `requiredRules` to share that predicate), returning each segment's masked and original text sliced by the same span.
- Produces: `type Target = { selector: string | null; ghRepo: string | null }`; `readTarget(gates: readonly RegExp[], masked: string, original: string): Target | { error: string }` — `masked` and `original` are one segment's text (from `headReviewSegments`, offsets equal); it runs each `new RegExp(re.source, re.flags.replace(/[gy]/g, ''))` `.exec` on `masked` and uses the first match, takes `-R`/`--repo` from `original.slice(match.index, matchEnd)`, then reads the words of `original.slice(matchEnd)` (to the segment's end) by the D2 table and stop rules. Callers pass `rule.gates.map(p => p.regex)`. Error text: `cannot tell which PR <segment> names`.

- [ ] **Step 1: Write failing tests** (gates = `[new RegExp(GATE_SOURCE)]`): `if gh pr ready 5; then` → `5`; `x=$(gh pr merge 5 --auto)` → `5`; `` `gh pr ready 5` `` → `5`; `gh pr ready 5 2>&1` → `5`; `gh pr merge >log 5 --auto` → error; `gh pr merge done --auto` → `done`; `gh pr ready -- --web` → error (a selector starting with `-`); `/usr/bin/gh pr -R a/b ready 5` → `{selector:'5', ghRepo:'a/b'}`; `gh pr ready 5 --repo a/b` → ghRepo `a/b`; `gh pr merge --subject fix 12 --squash` → `12`; `help word as value is checked`: `gh pr merge 5 --auto --subject --help` → `5`; `gh pr ready` → `{selector:null}`; `gh pr ready "$N"` → error; `gh pr ready 5 6` → error; `gh pr merge --frob 5` → error; `gh pr ready -- 7` → `7`; D11: `gh pr merge 5 --auto \\` (segment ends in `\\`) → the continuation error; `echo $(gh pr ready 5) $(gh pr merge 6 --auto)` → error; `gh pr ready 5 # mark ready` → `5`; `gh pr merge 5 --match-head-commit $(git rev-parse HEAD)` → `5`; `gh pr ready "$(x` → error; `gh pr -Ra/b ready 5` → ghRepo `a/b`; `gh -R a/b pr merge 5 --auto` and `gh --repo=a/b pr ready 5` → ghRepo `a/b`; `gh pr merge 5 -sd` → `5`; `gh pr merge 5 -sz` → error; `gh pr ready 5 --undo=false` → error; `GH_REPO=x/y gh pr merge 5 --auto` → repository error; `segmentSpans('a; b|c')` offsets; `headReviewSegments` skips a `--undo` segment and returns equal-length masked and original texts.
- [ ] **Step 2: Run** `node --import ./tests/support/unit-preload.mts --test src/hooked-rules/lib/selector.test.mts` — FAIL.
- [ ] **Step 3: Implement** with shell-quote word splitting (`'…'`, `"…"`, backslash) over `original.slice(matchEnd)`.
- [ ] **Step 4: Run** — PASS; `pnpm run lint` — PASS.
- [ ] **Step 5: Commit** (after `pnpm run build`, with the rebuilt `skills/agent-harness-hooked-rules/assets/`) `feat(hooked-rules): read the PR a gated gh command names`.

### Task 4: Built-in `head-review` proof in the handler

**Files:**
- Modify: `src/hooked-rules/handler.mts` (`Ctx` at line ~36, `gatedCommand` ~line 236, `createHookedRulesHandler` ~line 510), `src/hooked-rules/handler.types.mts` (`Env` gains `runner?: Runner`)
- Create: `src/hooked-rules/lib/head-review-proof.mts`
- Test: `src/hooked-rules/head-review-gate.test.mts`

**Interfaces:**
- Consumes: `checkHeadReview`, `readTarget`, `headReviewSegments`.
- Produces: `resolveHeadReview(rules: Rule[], command: string, ctx: Ctx, runner: Runner | null): Promise<string | null>` (joined failures in segment order, blank-line separated; `null` when all pass); `createHookedRulesHandler({ runner? })`.
- `Ctx` becomes `HandlerContext & Partial<Pick<WorkerContext, 'lock' | 'spawn'>> & { stateDir: string }`. Runner from `ctx.spawn`: `(argv, t) => ctx.spawn(argv, { cwd: ctx.repoRoot, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GH_PROMPT_DISABLED: '1' }, timeoutMs: t, signal: ctx.signal, maxBytes: 1048576 })` mapped to `RunResult` (rejection → `{code:null, error: message}`), raced against its own timer at `t + 100` (→ `timedOut: true`). Tests: `spawn runner settles on its own timer` (a fake `ctx.spawn` that never resolves), `spawn runner sets no-prompt env`, `cleanup needs no stdin` (fake `ctx.spawn` records two `update-ref -d` argv calls).

- [ ] **Step 1: Write failing tests** with `createHookedRulesHandler({ loadRules, runner })` and a rule requiring `head-review`: `reserved name not asked of the runtime` (`ctx.proof` spy never called with `head-review`); `one check per selector` (`gh pr ready 12 && gh pr merge 12 --auto && gh pr ready 34` → `gh pr view` called for `12` once and `34` once; `gh pr ready 12 && gh pr ready 12 -R a/b` → two calls, the key being selector plus `-R` text); `no runner` → deny containing `head-review: no process runner in this host`; `injected runner passes`; `two PRs, one failing` → the deny's `head-review` part names only PR 34 (the rule body precedes it); `undo segment not checked` (`gh pr ready 5 --undo && gh pr ready 6` → `gh pr view` called only for `6`); `not a Superspec PR` → not denied; `fail-closed text names head-review`; `slow fetch denies with own text` (fake runner whose fetch waits until timeout → deny contains `git fetch timed out`, not `proof timed out`); `verify-pass and head-review together` (both texts in `requires` order).
- [ ] **Step 2: Run** `node --import ./tests/support/unit-preload.mts --test src/hooked-rules/head-review-gate.test.mts` — FAIL.
- [ ] **Step 3: Implement**: the runner from `ctx.spawn` maps any rejection or spawn error whose text holds `ENOENT` to `error: 'spawn <argv[0]> ENOENT'` (test `supervisor ENOENT normalised` with a fake `ctx.spawn` rejecting `spawn gh ENOENT` and another returning an error object). `resolveHeadReview` owns the only race for `head-review`: against `ctx.deadline − PROOF_RESERVE_MS`, a late finish being `head-review: proof timed out` (it normally ends first, by its own deadline `ctx.deadline − PROOF_RESERVE_MS − 1100`). In `gatedCommand` keep `names` for the fail-closed text; pass `names.filter(n => n !== 'head-review')` to `resolveProofs`; await both in parallel; set the map entry `head-review`.
- [ ] **Step 4: Run** the new test and `src/hooked-rules/handler.test.mts` with `node --import ./tests/support/unit-preload.mts --test` — PASS.
- [ ] **Step 5: Commit** (after `pnpm run build`, with the rebuilt `skills/agent-harness-hooked-rules/assets/`) `feat(hooked-rules): resolve the head-review proof per gated PR`.

### Task 5: This repository's rule

**Files:**
- Create: `.agents/hooked-rules/repo-head-review-ready.md`
- Modify: `AGENTS.md` (pointer block, via the CLI), `tests/integrations/hooked-rules/delivery.test.mts` (~lines 462–510)

**Interfaces:**
- Produces: the gate regex (D7): the `repo-commit-types.md` prefix up to `(?:[^\s;&|()`]*/)?`, then `gh(?:\s+(?:-R|--repo)(?:=|\s+|(?=[^\s=]))(?:"[^"]*"|'[^']*'|\S+))*\s+pr(?:\s+(?:-R|--repo)(?:=|\s+|(?=[^\s=]))(?:"[^"]*"|'[^']*'|\S+))*\s+(?:ready|merge)\b` (so `-Ra/b`, and `-R`/`--repo` before `pr`, are gated too; the exact source is `GATE_SOURCE` of Task 3); `exempt: ["\\bready\\b.*\\s--undo(?=[\\s)`]|$)", "\\bmerge\\b.*\\s--disable-auto(?=[\\s)`]|$)"]` (`echo --undo $(gh pr merge 5 --auto)` is then gated); `requires: ["head-review"]`; pointer `"Ready and merge need a Head review line that covers the PR head"`. Body: the check in one sentence, the recovery line, "The owner can run the command by hand."

- [ ] **Step 1: Write failing tests** in `delivery.test.mts` using `repoRule('repo-head-review-ready.md')` (one test asserts its single gate's source equals Task 3's `GATE_SOURCE`, exported from `tests/support/head-review-gate.mts`, and runs `readTarget` with `repoRule(...).gates` on `gh -R a/b pr merge 5 --auto`): applies to `if gh pr ready 5; then :; fi`, `` `gh pr ready 5` ``, `x=$(gh pr merge 5 --auto)`, `gh pr -R 'a/b' merge 5 --auto`, `gh -R a/b pr merge 5 --auto`; not to `gh pr ready 5 --undo`, `$(gh pr ready 5 --undo)`, `gh pr merge 5 --disable-auto`, `git commit -m "gh pr ready"`, `grep "gh pr merge" notes.md`; add the rule to the no-blow-up loop with `';a'.repeat(30000)`, `'('.repeat(60000)`, `'gh pr ' + '-R x '.repeat(26)` and `'gh ' + '-R x '.repeat(26)`.
- [ ] **Step 2: Run** `node --import ./tests/support/isolate-home.mts --test tests/integrations/hooked-rules/delivery.test.mts` — FAIL.
- [ ] **Step 3: Write the rule file**, then `node .agents/harness/hooked-rules/cli.mjs pointers`.
- [ ] **Step 4: Run** `pnpm run build`, the test, and `node .agents/harness/hooked-rules/cli.mjs pointers --check` — PASS.
- [ ] **Step 5: Commit** (after `pnpm run build`, with the rebuilt `skills/agent-harness-hooked-rules/assets/`) `feat(hooked-rules): gate gh pr ready and merge on the head review`.

### Task 6: CLI command

**Files:**
- Modify: `src/hooked-rules/cli.mts` (USAGE line 23; argument loop ~line 229 moved to `parseArgs`)
- Create: `src/hooked-rules/lib/exec-runner.mts`
- Test: `tests/integrations/hooked-rules/cli.test.mts` (update USAGE expectations; add cases)

**Interfaces:**
- Produces: `execRunner(cwd: string): Runner` (`execFile`, `maxBuffer: 1048576`, the no-prompt env and the `timeoutMs + 100` settle as in Task 4, tested here; `ERR_CHILD_PROCESS_STDIO_MAXBUFFER` → `truncated: true`; `ENOENT` → `error: 'spawn <file> ENOENT'`); `parseArgs(command: string, rest: string[]): { dir?: string; checkOnly: boolean; pr: string | null; ci: boolean } | { error: string }`.
- USAGE: `usage: node cli.mjs install|update|check|pointers [--check]|head-review [--pr X] [--ci] [--repo DIR]`.

- [ ] **Step 1: Write failing tests** with a fake `gh` on `PATH` and a real repo: pass → exit 0; `not a Superspec PR` notice on stdout, exit 0; draft with `--ci` → `draft PR; checked again when marked ready`, exit 0; failure on stderr, exit 1; `install --pr 5`, `head-review --pr` (no value), `head-review --check` → exit 1 with the usage text.
- [ ] **Step 2: Run** `node --import ./tests/support/isolate-home.mts --test tests/integrations/hooked-rules/cli.test.mts` — FAIL.
- [ ] **Step 3: Implement** `parseArgs`, `execRunner`, and the `head-review` case, then `pnpm run build` (deadline `Date.now() + 60000`, `repo` from `GH_REPO` passed through the environment).
- [ ] **Step 4: Run** — PASS; `pnpm run lint` — PASS.
- [ ] **Step 5: Commit** (after `pnpm run build`, with the rebuilt `skills/agent-harness-hooked-rules/assets/`) `feat(hooked-rules): add the head-review CLI command`.

### Task 7: CI workflow

**Files:**
- Create: `.github/workflows/head-review.yml`, `scripts/head-review-workflow.test.mts`

**Interfaces:**
- Consumes: the CLI of Task 6.

- [ ] **Step 1: Write the failing test** reading the YAML as text, asserting by regex: `types: [opened, edited, synchronize, reopened, ready_for_review]`; `contents: read`; `pull-requests: read`; `group: head-review-${{ github.event.pull_request.number }}`; `cancel-in-progress: true`; `ref: ${{ github.event.pull_request.base.sha }}`; `fetch-depth: 0`; `persist-credentials: false`; `node-version-file: .nvmrc`; `.agents/harness/hooked-rules/lib/head-review.mjs` existence test; `gh auth setup-git`; `cli.mjs head-review --pr "$PR" --ci`; `GH_TOKEN: ${{ github.token }}`.
- [ ] **Step 2: Run** `node --import ./tests/support/unit-preload.mts --test scripts/head-review-workflow.test.mts` — FAIL.
- [ ] **Step 3: Write the workflow** (job `head-review`, actions pinned to the same SHAs as `pr-title.yml`, design D9).
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `ci: check that the head review covers the PR head`.

### Task 8: Docs, version, install, checks

**Files:**
- Create: `skills/agent-harness-hooked-rules/references/head-review.md`
- Modify: `skills/harness-audit/SKILL.md` (insert C16 after C15, before `---` / `## D.`; about 508 lines afterwards is accepted, other items are not trimmed), `skills/agent-harness-hooked-rules/SKILL.md`, `src/hooked-rules/tool.json`, `tests/integrations/hooked-rules/cli.test.mts` (its `0.8.0` assertions, lines ~69, 119, 122, 134, become `0.9.0`), `openspec/changes/gate-ready-on-head-review/brainstorm.md`

- [ ] **Step 1:** Add C16 with the What / Detect / Add / Applies when (P1) / Backed by (own research, Dec 2026: unreviewed fixes merged after the last review round, as design D10) / Confidence (Med) of design D10; no concrete tool named; diff shows no other heading changed.
- [ ] **Step 2:** Create `skills/agent-harness-hooked-rules/references/head-review.md` (the skill is at 455 lines; keep it under about 500): the built-in `head-review` proof and what it checks, the rule file to copy, the CLI command, the workflow to copy, the owner settings, the open paths (`gh api`, web UI, pushes after auto-merge without a required check, an option value that spells `--undo` or `--disable-auto`, a `GH_REPO`/`GH_HOST` assignment is denied rather than checked, a continuation before the subcommand, an `export GH_REPO` in an earlier segment a fork clone whose `origin` is the fork, a second call inside an exempt segment, a multi-line `--body` (use `--body-file`), and the prefix forms of design D11 (`X=$(cmd) gh`, quoted assignments, `time -p`, `env -u`, `sudo -E`, `xargs`, `bash -c`) are not seen) and that the record is self-attested; add a three-line "Head review gate" section to SKILL.md linking it. Keep C16 to its six fields.
- [ ] **Step 3:** Under "Decided without you" in `brainstorm.md` list: owner settings (add `head-review` to the `main` ruleset's required checks; guard `.github/workflows/`), the open paths (as in Step 2, the exempt-word case included), the superspec fork follow-up (step 11 → step 9 loop), and that after `harness:update` an OpenCode session must be restarted to load the 0.9.0 handler (Claude Code loads the handler per hook call).
- [ ] **Step 4:** Set `src/hooked-rules/tool.json` version `0.9.0`; run `pnpm run harness:update`.
- [ ] **Step 5: Run** `node scripts/skills.mts validate`, `claude plugin validate .`, `pnpm run check` — all PASS.
- [ ] **Step 6: Commit** twice: `docs(harness-audit): add the merged-head review item` with `skills/harness-audit/SKILL.md`, `skills/agent-harness-hooked-rules/SKILL.md`, `skills/agent-harness-hooked-rules/references/head-review.md` and `brainstorm.md`; then `chore(hooked-rules): release 0.9.0` with `src/hooked-rules/tool.json`, `tests/integrations/hooked-rules/cli.test.mts`, `skills/agent-harness-hooked-rules/assets/`, `.agents/harness/` and its lock.

### After the last task

Write the receipt and verify as the `apply:` block of `openspec/schemas/superspec/schema.yaml` says.
