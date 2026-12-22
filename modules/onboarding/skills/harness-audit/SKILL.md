---
name: harness-audit
description: Use when auditing a repository's agentic-coding harness (AGENTS.md, specs, verify command, hooks, permissions, sandbox, evals) to produce a prioritized TODO list of harness improvements for that repo.
---

# Harness audit

Audit the current repository against a validated checklist of agentic-coding harness features and produce a prioritized TODO list. The checklist was merged from four AI research reports (Claude, Gemini, DeepSeek, GPT; Nov 2026) and checked against primary sources.

**This is a read-only audit.** Do not change code, config, or git state. Only inspect files and run read-only commands (`ls`, `find`, `rg`, `wc`, `git log`, `--help`, dry runs). Do not run builds or test suites unless the user asks; read CI config instead.

## Procedure

1. **Profile the repo.** Record at the top of the report:
   - **Repo size:** `S` = few packages, full build/test under ~5 min · `M` = ~10–50 packages or several languages · `L` = 50+ packages, multi-language, or full CI over ~10–15 min.
   - **Team:** `Solo` · `Team` (2–5) · `Org` (>5 or multiple teams). Infer from `git shortlog -sn --since=6.months`, CODEOWNERS; ask if unclear.
   - **Languages and build tools** (e.g. Kotlin+Gradle, TS+pnpm, Rust+Cargo, Python+uv), **agent hosts** (look for `.claude/`, `AGENTS.md`, `.codex/`, `.opencode/`, T3 Code, Pi config), **CI system**, **non-Linux targets** (Windows, macOS, iOS, watchOS).
2. **Walk every item below in order (A1 → I7).** For each one:
   - Check `Applies when`. If it does not apply, mark `N/A` with a one-line reason.
   - Run the `Detect` checks. Mark `Present`, `Partial` or `Missing`, and cite evidence (file path, line, command output).
   - If `Partial` or `Missing`, write a TODO from `Add`, using this repo's real paths and commands.
3. **Set priority** = the item's base priority, adjusted by its `Applies when` notes (e.g. "P2 for S, P1 for L"). Do not invent items not grounded in the repo.
4. **Respect confidence.** `High` = confirmed in official docs or the original source. `Med` = sound practice, but the tools for it are young or numbers are vendor-reported. `Low` = unconfirmed; treat as an idea to evaluate, never a requirement. Carry confidence into each TODO.
5. **Research tools for this repository.** No item names a concrete tool. When a TODO needs one, search for the options that fit this repository's languages, build system, hosts and size. For each candidate, check that it is current: its last release, whether it is maintained, and whether something has replaced it. For a `Med`/`Low` candidate, read its current docs before recommending exact config. Drop a candidate that is abandoned or superseded. Put two or three variants in the TODO, each with one line on its trade-off, and mark the one you would pick. The user chooses. A **concrete tool** here is a product or package that a repository would install or adopt to satisfy the item: a linter, type checker, test or build tool, scanner, graph tool, MCP server, sandbox product, environment manager or dependency bot. Agent hosts and their built-in features and settings keys, OpenSpec and its commands, git and the forge's own features, file names such as `AGENTS.md`, and formats and standards stay named, because the item is about them.
6. **Report.** Use this format:

   ```
   # Harness audit: <repo> (<date>)
   Profile: size=<S|M|L>, team=<Solo|Team|Org>, languages=..., hosts=..., CI=..., non-Linux targets=...

   ## TODO
   | ID | Item | Status | Evidence | TODO (concrete) | Priority | Effort (S/M/L) | Confidence |

   ## Phases
   Phase 1 (P0) · Phase 2 (P1) · Phase 3 (P2/P3) — item IDs in suggested order

   ## Already good
   ## Not applicable
   ```

   Sort TODOs by priority, then effort. Show the report in chat. Write it to a file only if the user asks (suggested path `docs/harness-audit-<date>.md`).

**Legend.** Priority: P0 = do first, every repo · P1 = high value soon · P2 = conditional, when scale demands · P3 = advanced, only at large scale or after foundations. "Backed by": C = Claude, G = Gemini, D = DeepSeek, O = GPT report. An item may name its own source instead ("own research"), when the practice is not from one of the four reports.

---

## A. Context and instructions

### A1. Short root instruction file (AGENTS.md) that acts as a map

- **What:** One root `AGENTS.md` (~100–200 lines max) with repo layout, canonical build/test/verify commands, key invariants, and links into deeper docs. Not an encyclopedia.
- **Detect:** `AGENTS.md` and/or `CLAUDE.md` at root; `wc -l`; does it list the real verify command; does it contain style rules a linter could enforce (bad); stale paths (`grep` referenced paths, check they exist).
- **Add:** Trim to a table of contents; move details to `docs/`; list exact commands.
- **CLAUDE.md wiring (important):** Claude Code reads `AGENTS.md` natively **only when no `CLAUDE.md` exists** in the working directory or above (v2.1.277+). If the repo has both, Claude reads only `CLAUDE.md`. So either delete `CLAUDE.md`, or make it a thin file that imports `@AGENTS.md` plus Claude-only notes.
- **Applies when:** all. P0.
- **Backed by:** C, G, D, O · **Confidence:** High (Claude Code memory docs: "target under 200 lines per CLAUDE.md"; OpenAI harness post: AGENTS.md "roughly 100 lines" as table of contents).

### A2. Nested per-package instruction files

- **What:** `AGENTS.md` (or `CLAUDE.md`) inside each package/service with that package's commands and conventions. Nearer file wins.
- **Detect:** `find . -name AGENTS.md -o -name CLAUDE.md -not -path '*/node_modules/*'`; compare against list of top-level packages.
- **Add:** One short file per package that has its own toolchain or non-obvious rules.
- **Applies when:** M/L, or any polyglot repo. P1 (P2 for S single-language).
- **Backed by:** C, G, D, O · **Confidence:** High (Claude Code loads subdirectory files on demand; AGENTS.md spec supports nesting).

### A3. Path-scoped language rules

- **What:** Rules that load only when matching files are touched, selected by path globs (e.g. `**/*.kt`, `crates/**/*.rs`), so language rules stay out of always-loaded instructions and still reach the agent on every host the repository uses.
- **Detect:** For each host in use: where it reads path-scoped rules, and whether the globs cover the repo's languages and directories. Claude Code: `.claude/rules/*.md` with `paths:` frontmatter. Other hosts: a native equivalent or a rule-delivery mechanism.
- **Add:** Move language-specific guidance out of root files into rules per language. A host without native path-scoped rules needs a delivery mechanism, chosen by the research step.
- **Applies when:** ≥2 languages. P1.
- **Backed by:** G · **Confidence:** High that path-scoped rules are the right shape (Claude Code docs); Med for the delivery mechanism on a host that lacks native ones.

### A4. Repo docs as system of record

- **What:** Architecture, decision records (ADRs), runbooks, ownership, quality bar live in versioned `docs/`. Anything only in chat/Docs/heads is invisible to agents.
- **Detect:** `docs/` exists with ARCHITECTURE / ADR / runbook content; AGENTS.md links into it; CI link checker on docs.
- **Add:** `docs/architecture.md`, `docs/adr/`, `docs/runbooks/`; add a markdown link check to CI.
- **Applies when:** M/L or Team/Org. P1 (P2 for S+Solo).
- **Backed by:** G, D, O · **Confidence:** High (OpenAI harness engineering post, Feb 2026).

### A5. Instruction hygiene and periodic audit

- **What:** No style rules in prose (delegate to formatters and linters); prefer pointers over pasted snippets; audit instruction files after each model upgrade.
- **Detect:** Prose rules duplicating linter config; last audit date; broken references.
- **Add:** Re-read the instruction files after each model upgrade. Where the host has a prompt-audit command, run it (Claude Code's `/doctor prompt-audit`, v2.1.283+, checks `CLAUDE.md`, `AGENTS.md`, rules, skills, commands and subagents for stale or contradictory instructions); on other hosts do the same pass by hand. Schedule it after model upgrades.
- **Applies when:** all. P1.
- **Backed by:** G, D · **Confidence:** High for the audit pass. Do not cite instruction-count limits (e.g. "~150–200 instructions"); no source confirms them.

### A6. Skills for repeatable procedures

- **What:** Recurring procedures (release, migration, review, verify-change, prepare-PR) as Agent Skills (`.claude/skills/<name>/SKILL.md` + scripts), loaded on demand instead of living in always-loaded instructions.
- **Detect:** `ls .claude/skills/` (or host equivalent); recurring procedures described in AGENTS.md prose.
- **Add:** 2–5 skills for the most common multi-step tasks; keep each self-contained.
- **Applies when:** M/L or Team/Org. P1 (P2 for S+Solo).
- **Backed by:** C, G, D, O · **Confidence:** High.

### A7. Vendored references for fast-moving dependencies

- **What:** Pinned, read-only snapshots of key libraries' docs (under `docs/references/`, or a vendored `.repos/<lib>/`), so agents don't use stale APIs.
- **Detect:** Presence of such a folder; libraries with frequent breaking changes in lockfiles.
- **Add:** Add doc snapshots in a plain-text form the agent can read for the 2–5 most churned dependencies, with a refresh script.
- **Applies when:** fast-moving SDKs in use. P2.
- **Backed by:** G · **Confidence:** Med (pattern cited from the OpenAI post and the T3 Code repo; not independently checked here).

### A8. Session-start context pre-hydration

- **What:** A `SessionStart` (or `UserPromptSubmit`) hook that prints short, useful state: active OpenSpec changes, current branch/diff summary, recent CI status, linked issue.
- **Detect:** `.claude/settings.json` → `hooks.SessionStart`.
- **Add:** Hook script with bounded output (< ~50 lines). No secrets in output.
- **Applies when:** all; most value for M/L. P2.
- **Backed by:** G · **Confidence:** High for the hook; the Stripe "deterministic pre-hydration" pattern is confirmed in Stripe's Minions post (Feb 2026).

---

## B. Specification and process (OpenSpec)

### B1. One spec system, validated in CI

- **What:** OpenSpec (`openspec/specs/`, `openspec/changes/`) as the single source of behavioral truth. If a skill layer runs on top of OpenSpec, it runs over the same `openspec/` tree, not a second spec tree.
- **Detect:** `openspec/` exists; only one spec tree; CI runs `openspec validate`.
- **Add:** CI step `openspec validate --all --strict --json`; optional pre-commit `openspec validate --archived` (checks archived changes have all tasks ticked).
- **Applies when:** any repo doing non-trivial behavior changes with agents. P0 for M/L or Team; P1 for S+Solo.
- **Backed by:** C, G, D, O · **Confidence:** High (OpenSpec CLI docs; Thoughtworks Radar moved OpenSpec to **Trial** on 2026-11-04).

### B2. Every task carries its own verification command

- **What:** Each line in `tasks.md` names how it is verified, e.g. `Verify: ./h test services/payments --case PaymentRetry`.
- **Detect:** `grep -c "Verify:"` vs task count across `openspec/changes/*/tasks.md`.
- **Add:** Repo convention in AGENTS.md + a CI/lint check that open tasks have a `Verify:` line.
- **Applies when:** B1 applies. P0.
- **Backed by:** D, G, O · **Confidence:** Med. OpenSpec itself only uses checkboxes; this is a convention you add, not a built-in rule.

### B3. TDD gate during apply

- **What:** Tasks can't be ticked without a failing-then-passing test tied to the spec scenario (a TDD skill, workflow or equivalent).
- **Detect:** Instructions/skills enforcing red→green; recent changes where code landed without tests (`git log --stat` on archived changes).
- **Add:** Require the TDD skill in `/opsx:apply`; a Stop/TaskCompleted hook that blocks finishing when changed source has no changed tests (heuristic).
- **Applies when:** codebases with unit tests. P1.
- **Backed by:** C, G · **Confidence:** Med (mechanism sound; the "300 lines of logic with zero tests" anecdote is a practitioner blog, not verified).

### B4. Archive and sync before merge

- **What:** Completed changes are synced into `openspec/specs/` and archived before or at merge, so specs match shipped behavior.
- **Detect:** Old unarchived dirs in `openspec/changes/`; CI rule.
- **Add:** PR check: a merged change must be archived (`openspec archive -y <change>` in a post-merge job or required before merge). `/opsx:sync`, `/opsx:verify`, `/opsx:bulk-archive` exist (verify and bulk-archive need the expanded profile: `openspec config profile`).
- **Applies when:** B1 applies; Team/Org especially. P1.
- **Backed by:** G, O · **Confidence:** High (OpenSpec docs).

### B5. Spec→task→PR traceability

- **What:** PR body/trailer names the change (e.g. `OpenSpec-Change: payment-retry`); optional per-change metadata (owners, risk, required checks).
- **Detect:** PR template; recent PR bodies.
- **Add:** PR template field + CI check that behavior-touching PRs reference a change (or declare `skip_specs`).
- **Applies when:** Team/Org. P2 (P1 for Org).
- **Backed by:** O · **Confidence:** Med (custom convention; `skip_specs: true` in `.openspec.yaml` is real).

### B6. Ceremony scaled to risk

- **What:** Quick path for small fixes (`/opsx:propose`), full path (`/opsx:new` → `/opsx:continue`) for cross-language features; documented in AGENTS.md.
- **Detect:** Whether AGENTS.md says when a spec is required.
- **Add:** A 3-row table "change type → required process".
- **Applies when:** B1 applies. P2.
- **Backed by:** G, D · **Confidence:** High for OpenSpec commands. Low for features of a process layer over OpenSpec (intensity tiers, typed blockers, spec-size caps): check the package in use; several unrelated projects share names.

### B7. Golden principles + scheduled cleanup

- **What:** A short list of named invariants (`docs/golden-principles.md`) and recurring "garbage collection" / doc-gardening runs that open small PRs.
- **Detect:** Such a doc; scheduled workflows that run agents for cleanup.
- **Add:** Write 5–10 principles; weekly scheduled agent job (see I2) for dead code, stale docs, duplicate helpers.
- **Applies when:** M/L with high agent PR volume. P2 (P1 for L+Org).
- **Backed by:** D, G, O · **Confidence:** High (OpenAI post: replaced "every Friday (20% of the week)" cleanup with golden-principle background tasks).

---

## C. Verification and feedback loops

### C1. One verify entrypoint used everywhere

- **What:** A single repo command (a script or a task-runner target, e.g. `./h check`) with modes `--changed` (seconds), `--affected` (minutes), `--all` (authoritative). The **same** command is called by agent hooks, pre-commit, and CI.
- **Detect:** Look for such a command; compare what CI runs vs what pre-commit runs vs what hooks run. Any divergence = Partial.
- **Add:** A thin wrapper that maps intents onto the repo's native build and test tools; do not reimplement them. Document it first in AGENTS.md.
- **Applies when:** all. P0.
- **Backed by:** C, G, D, O · **Confidence:** High as a practice. A generator that emits the wrapper plus CI and per-agent adapters exists, but it is young; optional.

### C2. Fast, strict per-language checks

- **What:** Deterministic checkers the agent runs in its inner loop, per language:
  - **Kotlin/JVM:** compile, plus a formatter and a linter with a config; build cache and configuration cache so reruns are fast.
  - **TypeScript:** type-check in strict mode; a linter and a formatter. A faster native compiler may be available; check that the framework tooling the repo uses still works with it.
  - **Rust:** format check, linter warnings as errors across the workspace and all targets, a faster test runner.
  - **Python:** one linter that both lints and formats, plus a type checker.
- **Detect:** Config for a formatter, linter, type checker and test runner per language; strict settings; and whether they run in `--changed` mode.
- **Add:** Missing checkers; narrow to changed files/projects.
- **Applies when:** per language present. P0.
- **Backed by:** C, G, O, D · **Confidence:** High for the practice. Pick a checker by measuring it on your own code, not by a vendor's speed claim.

### C3. Compact, machine-readable check output

- **What:** Checks emit short summaries (failures only, `--json` where possible); full logs saved to disk.
- **Detect:** Inspect the verify script and CI logs: are there quiet/`--json` modes? Do failing runs print hundreds of lines or ANSI noise?
- **Add:** `--json`/quiet flags in the wrapper; or a hook that compresses long command output before the agent reads it.
- **Applies when:** all; most value M/L. P1.
- **Backed by:** G, O · **Confidence:** Med (practice High; output-compression tools are young).

### C4. Error messages that tell the agent how to fix

- **What:** Custom lint/test failures include remediation instructions ("use X instead; see docs/…").
- **Detect:** Custom lint rules/scripts and their messages.
- **Add:** Rewrite messages of custom rules and harness scripts to include the fix and a doc link.
- **Applies when:** repo has custom rules. P2.
- **Backed by:** G, D, O · **Confidence:** High (OpenAI post; Böckeler/Fowler "Harness engineering", Apr 2026).

### C5. Progressive verification ladder

- **What:** Explicit order: format → changed-file lint/types → targeted unit tests → affected tests → contract/integration → security → full CI. AGENTS.md says which rung a task must clear.
- **Detect:** Whether the ladder exists and is documented; time per rung.
- **Add:** Map ladder onto C1 modes; record p50 timings.
- **Applies when:** all. P1.
- **Backed by:** C, D, O · **Confidence:** High.

### C6. Deterministic, model-free merge gate

- **What:** "Done" is decided by tests/lint/types/coverage, not by an LLM. AI review is advisory.
- **Detect:** Branch protection required checks; any LLM-judged required check.
- **Add:** Required status checks = C1 `--all`.
- **Applies when:** all. P0.
- **Backed by:** D, O · **Confidence:** High.

### C7. Affected/change-impact computation (merge-base)

- **What:** Compute affected projects across languages from the diff against the **merge base with main**, not the previous commit.
- **Detect:** A project-graph config or a custom graph script; CI uses it.
- **Add:** S: skip. M: a project-graph tool, or a custom script reading each language's build metadata. L: a graph tool is mandatory; track false negatives as bugs.
- **Applies when:** M/L. P1 (P0 for L; N/A for S).
- **Backed by:** C, G, O · **Confidence:** High for the practice. The CI-speed and compute-saving claims for such tools are **vendor benchmarks** on their own test repos.

### C8. Build caches, read-only for untrusted jobs

- **What:** Shared caches (build, compiler and task-runner caches, or a shared target directory) so fresh worktrees aren't cold. PR/agent jobs get **read-only** remote cache credentials; only main-branch CI writes.
- **Detect:** Cache config; CI secrets scoping for cache write.
- **Add:** Enable caches; split cache credentials by trust level.
- **Applies when:** M/L or parallel worktrees; read-only rule whenever a shared remote cache exists. P1.
- **Backed by:** G, O · **Confidence:** High (cache poisoning by an untrusted writer is documented; read-only for untrusted jobs is standard practice).

### C9. Cross-language contracts with breaking-change gates

- **What:** Contract definitions (OpenAPI, Protobuf, JSON Schema, TypeSpec) at service and package boundaries; generated clients; CI fails on breaking changes.
- **Detect:** `contracts/`, `*.proto`, `openapi.*`; hand-duplicated DTOs across languages; a breaking-change check in CI.
- **Add:** Start with the busiest boundary; add a breaking-change check; expand the affected graph to consumers.
- **Applies when:** ≥2 languages talk over an API/IPC. P1 (P2 for S).
- **Backed by:** G, O · **Confidence:** High (established practice; a breaking-change checker exists for each of these formats).

### C10. Architectural boundary sensors

- **What:** Machine-enforced layering and module boundaries.
  - Python: an import-graph check against a declared layer file, or a lint plugin for import order.
  - TS: a module-dependency check or lint boundary rules.
  - Kotlin/JVM: architecture tests; build module visibility.
  - Rust: crate boundaries; a dependency policy check.
- **Detect:** Such configs; a documented layer order.
- **Add:** Encode the main layering rule (e.g. Types → Config → Repo → Service → Runtime → UI) for the core packages. Don't over-tighten (file-length caps can backfire).
- **Applies when:** M/L or Team/Org. P2 (P1 for L).
- **Backed by:** G, D · **Confidence:** High (layering example confirmed in the OpenAI post).

### C11. Security sensors

- **What:** Secret scanning and static analysis (SAST) in pre-commit and CI; a dependency audit for every ecosystem in use.
- **Detect:** Configs and CI jobs; whether the forge's own secret scanning is enabled.
- **Add:** A secret scan in pre-commit at minimum; SAST in CI.
- **Applies when:** all (secrets scan); SAST for Team/Org. P0 secrets, P1 SAST.
- **Backed by:** G, O · **Confidence:** High.

### C12. Trustworthy agent-written tests

- **What:** Property-based tests for pure logic, fuzzing for parsers/protocols, periodic/incremental mutation testing on core modules; optionally approved-fixture (snapshot) tests that humans can scan.
- **Detect:** A property-testing library per language, a fuzz harness, a mutation-testing runner.
- **Add:** One property-testing library per language; a nightly mutation run on core packages.
- **Applies when:** M/L with core business logic. P2.
- **Backed by:** G, O · **Confidence:** High (established techniques; a tool exists for every mainstream language).

### C13. Independent evaluator in a fresh context

- **What:** Non-trivial diffs get a review by a separate agent/session that sees spec + diff + evidence, not the implementer's narrative. Optionally a different model.
- **Detect:** Review skill/subagent; CI agent review; documented step.
- **Add:** A `review-change` skill/subagent; required step before human review for medium+ risk changes.
- **Applies when:** all except trivial fixes. P1.
- **Backed by:** C, G, O · **Confidence:** High (Anthropic "Harness design for long-running apps", 2026-03-24: agents "reliably skew positive when grading their own work").

### C14. Edit-time diagnostics and read-before-edit guards

- **What:** Run formatter/linter/type diagnostics on each edited file right after the edit; block edits to files the agent hasn't read.
- **Detect:** `PostToolUse` hook on `Edit|Write`; LSP integration; host extension.
- **Add:** Claude Code: a `PostToolUse` hook calling the per-language formatter/linter on `tool_input.file_path`. On a host whose own diagnostics are weak, look for an extension that adds them, and verify before adopting that it reports diagnostics on every edit, an importer cascade and a read-before-edit guard; a commit guard should be opt-in.
- **Applies when:** all. P1.
- **Backed by:** D, G · **Confidence:** High for the hook pattern; Med for third-party extensions outside their own host.

### C15. Function complexity and length limits

- **What:** Each language's linter fails a function over a cognitive-complexity limit and over a length limit, in the verify command; legacy code sits on a baseline that only shrinks; a short rule tells the agent the limits before it writes code.
- **Detect:** Per language module: the rule in the linter config and whether the verify command runs it; the baseline mechanism; the rule file or path-scoped rules that carry the notice.
- **Add:** One implementation task, holding only the steps that are missing:
  1. **Research and choose the check** for each module, by the research step.
  2. **Enable it** as an error with a baseline for legacy code, and confirm the verify command fails on it.
  3. **Create the notice** from the template `references/function-size-rule.md` of the `agent-harness-hooked-rules` skill: choose the form, copy the generic part, fill in the repo part. For the hooked-rule form, regenerate and check the pointer block. For the path-scoped form, list each rule in its module's instruction file; that form needs no hooked-rules installation.
- **Applies when:** any repository where agents write code. P1.
- **Backed by:** own research, Nov 2026; not in the four reports · **Confidence:** Med (longitudinal studies of repositories that adopted agents report rising cognitive complexity and a later loss of velocity; the effect of enforcing a limit is not measured).
- **Not part of this item:** a cap on file length (C10's caution about over-tightening applies).

### C16. Review covers the merged head

- **What:** A review records the commit it covered, and nothing merges a later commit without a new review, except commits that touch only OpenSpec change folders and clean merges of the base branch; enforced when an agent marks a PR ready or arms auto-merge, and in CI.
- **Detect:** A hook that denies the agent's ready and merge commands while the review record does not cover the PR head; a CI job doing the same check; whether the forge requires that job.
- **Add:** One task, holding only the steps that are missing:
  1. **The agent-side gate:** where the hooked-rules handler is installed, the `head-review` proof of the `agent-harness-hooked-rules` skill; else a hook with the same check.
  2. **A CI job** that runs the check from the base commit, so a PR cannot weaken it.
  3. **Make that job a required status check** in the forge's branch rules.
- **Applies when:** agents open and merge PRs after a review step. P1.
- **Backed by:** own research, Dec 2026 (unreviewed fixes merged after the last review round) · **Confidence:** Med.

---

## D. Policy: permissions and hooks

### D1. Committed permission rules

- **What:** `.claude/settings.json` (and equivalent for other hosts) with `allow` for safe check/test commands, `ask` for network/pushes, `deny` for `.env*`, keys, force-push, prod tooling.
- **Detect:** File exists and is committed; `deny` covers secrets; `.claude/settings.local.json` is gitignored.
- **Add:** Baseline policy; personal overrides only in `settings.local.json`.
- **Applies when:** all. P0.
- **Backed by:** C, G, O · **Confidence:** High (Claude Code docs; PreToolUse hook decisions never override deny/ask rules).

### D2. Lifecycle hooks as enforced policy

- **What:** `PreToolUse` guard (block `rm -rf`, force-push to main, pipe-to-shell, writes to `.env`/`.git/`); `PostToolUse` format/lint (C14); `Stop` (or `TaskCompleted`) gate running `verify --changed`. Scripts in `.claude/hooks/`.
- **Detect:** `hooks` section in `.claude/settings.json`; Stop hook checks `stop_hook_active` to avoid loops.
- **Add:** The three hooks above. Exit code 2 blocks and returns stderr to the agent.
- **Applies when:** Claude Code host. P0.
- **Backed by:** C, G · **Confidence:** High (hooks reference lists 33 events incl. WorktreeCreate, CwdChanged, FileChanged, InstructionsLoaded, TaskCompleted). Whether a hook `deny` still holds under `--dangerously-skip-permissions` is not documented; test it before relying on it.

### D3. Org-level managed settings

- **What:** For company machines: `managed-settings.json` with `permissions.disableBypassPermissionsMode`, enforced sandbox (`sandbox.enabled`, `failIfUnavailable`), `allowedHttpHookUrls`, `httpHookAllowedEnvVars`.
- **Detect:** Org IT/MDM config (usually outside the repo; ask).
- **Add:** Recommend to org admins.
- **Applies when:** Org. P1 for Org, N/A for Solo.
- **Backed by:** G · **Confidence:** High (settings reference).

### D4. Capability tiers and credential separation

- **What:** Tiers: read → run checks → edit worktree → network → PR/comment → deploy/secrets. Implementation agents hold **no** production credentials; PR agents hold only scoped tokens.
- **Detect:** Which tokens are in agent environments/CI agent jobs.
- **Add:** Document tiers; scope tokens; remove prod creds from agent envs.
- **Applies when:** Team/Org, or any unattended runs. P1.
- **Backed by:** O, G · **Confidence:** High (OWASP agentic guidance; GitHub Agentic Workflows model).

### D5. Untrusted-input handling (prompt injection)

- **What:** Treat issue/PR text, dependency docs, web and MCP content as data. Use a read-only "quarantined" step to summarize untrusted content before a write-capable agent acts. Avoid tool combos that can read private data **and** publish externally.
- **Detect:** Automations that feed external text straight into a write-capable agent.
- **Add:** Policy line in AGENTS.md; split read-only triage from write jobs.
- **Applies when:** any automation triggered by external input. P1.
- **Backed by:** O · **Confidence:** High (OWASP prompt-injection guidance).

---

## E. Isolation and environment

### E1. One task, one worktree (sparse in big repos)

- **What:** Each agent task runs in its own git worktree/branch (T3 Code "New worktree", `claude --worktree`). In big monorepos, set `worktree.sparsePaths` so only relevant directories are checked out.
- **Detect:** Team practice / T3 Code config; `worktree.sparsePaths` in `.claude/settings.json`.
- **Add:** Default to worktrees for parallel work; sparse paths per area for L.
- **Applies when:** parallel agents or L repos. P1 (P0 if running parallel agents).
- **Backed by:** C, G, D, O · **Confidence:** High (Claude Code settings; T3 Code).

### E2. Worktree bootstrap

- **What:** New worktrees get caches, env, unique ports and ephemeral DB automatically (script or `WorktreeCreate` hook).
- **Detect:** Setup script; hook.
- **Add:** `scripts/worktree-init` called by T3/Claude. Caution: a `WorktreeCreate` hook **replaces** default git worktree creation and any non-zero exit fails it; prefer a post-create script unless you need full control.
- **Applies when:** E1 applies and builds/services need setup. P2.
- **Backed by:** G, O · **Confidence:** High.

### E3. Sandbox the agent

- **What:** Minimum: the host's built-in sandbox (Claude Code: `/sandbox` with `sandbox.failIfUnavailable: true` and `allowUnsandboxedCommands: false`, network allowlist; OS-level enforcement on macOS and Linux/WSL2). The built-in sandbox covers **shell commands only**; file tools, MCP servers and hooks run outside it. For unattended runs use a full-process boundary: a process-level sandbox runtime, a dev container with an egress firewall, a container or microVM, or a VM/cloud sandbox.
- **Detect:** `sandbox` block in settings; devcontainer; how unattended runs are launched.
- **Add:** Interactive: strict sandbox. Unattended: container, microVM or VM; never `--dangerously-skip-permissions` on a host with real credentials. Native Windows has no sandbox; use WSL2.
- **Applies when:** all (interactive P0); unattended runs P0 for that mode.
- **Backed by:** C, G, D, O · **Confidence:** High (Claude Code sandboxing and sandbox-environments docs).

### E4. Reproducible, CI-identical environment

- **What:** Pinned toolchains (JDK, Node, package managers, Rust, Python, linters) from one declarative source — a container image with a lockfile, a declarative environment, or a version manager — and the same environment in CI.
- **Detect:** A dev-environment definition or version-manager config, per-ecosystem toolchain pins; whether CI builds from the same source.
- **Add:** Pick one primitive; don't maintain two dependency truths.
- **Applies when:** Team/Org, or any unattended runs. P0 for Team/Org, P1 Solo.
- **Backed by:** O, G · **Confidence:** High.

### E5. Bootable app per worktree + runtime visibility

- **What:** One command boots the app on isolated ports; agents can drive it through a browser-automation MCP server and, for services, query logs/metrics from an ephemeral per-worktree stack.
- **Detect:** `init.sh`/`dev` script; a browser-automation MCP server configured; a local observability compose file.
- **Add:** Start with a boot script plus browser automation for UI/API repos; add an ephemeral log/metric stack only for multi-service M/L.
- **Applies when:** apps with UI or services. P2 (observability stack P3).
- **Backed by:** G, D, O · **Confidence:** High (OpenAI post; Anthropic effective-harnesses post).

### E6. Path for non-Linux builds

- **What:** Windows, macOS, iOS/watchOS builds can't run in a Linux sandbox. Give agents a command that triggers those builds/tests on CI or a remote runner and returns compact results.
- **Detect:** Non-Linux targets in repo; whether agents can verify them.
- **Add:** `./h ci run <target>` + `./h ci logs --failed` (via the forge CLI or CI API).
- **Applies when:** repo has native desktop/mobile/watch targets. P1.
- **Backed by:** C · **Confidence:** Med (single report; logically sound).

### E7. Secrets outside the sandbox

- **What:** Real API/git credentials held by a proxy or broker outside the agent sandbox; egress allowlist.
- **Detect:** Secrets mounted into agent containers (`-e`, mounted `~/.config`).
- **Add:** Credential proxy or scoped short-lived tokens.
- **Applies when:** unattended/cloud runs, Org. P2 (P1 for Org).
- **Backed by:** G, O · **Confidence:** Med (pattern confirmed in GitHub Agentic Workflows and Anthropic Managed Agents writing; specific vendor products not checked).

---

## F. Code intelligence and tools

### F1. Layered code retrieval

- **What:** Layered code retrieval: text search → structural (syntax-aware) search → symbol-level navigation (a language-server-backed MCP server or a code index) for M/L polyglot repos.
- **Detect:** Structural-search config/rules; MCP servers configured (`.mcp.json`); LSP plugins.
- **Add:** S: text plus structural search is enough. M/L: add symbol-level navigation; document a "search policy" in AGENTS.md.
- **Applies when:** M/L. P2 (P1 for L).
- **Backed by:** G, D, O · **Confidence:** High for symbol-level navigation as a capability; check a candidate's license, since the language-server bundle some ship with is copyleft.

### F2. Small, curated MCP/tool surface

- **What:** Few, typed, bounded tools; a committed registry (`.mcp.json` + notes on owner, version, permissions, network); prefer repo-specific tools over generic shells; lazy-load via tool search/skills.
- **Detect:** `.mcp.json` size; unknown community servers; duplicates.
- **Add:** Prune; document each server; mark read-only tools.
- **Applies when:** any MCP use. P1.
- **Backed by:** G, O · **Confidence:** High (MCP 2026-07-28 spec adds cacheable list results, stronger auth, formal extensions).

### F3. Context budget and compaction policy

- **What:** Deliberate context management: bounded tool output (C3), compaction thresholds, phase resets between planning and execution where the model needs it.
- **Detect:** Host compaction settings; long sessions hitting limits.
- **Add:** Guidance in AGENTS.md; handoff files (G1). Re-check after model upgrades (Anthropic dropped forced resets when Opus 4.5 removed "context anxiety").
- **Applies when:** long tasks. P2.
- **Backed by:** D, G, O · **Confidence:** Med. A research prototype for budget-aware compaction exists, but it is not a drop-in for most hosts.

---

## G. State and memory

### G1. Durable progress and handoff artifacts

- **What:** Task state on disk, not in chat: `tasks.md` checkboxes, a progress/handoff file (JSON with change, task, head commit, verified, remaining, risks), decisions log, frequent clean commits as checkpoints.
- **Detect:** Such files in active changes; commit granularity of agent branches.
- **Add:** Handoff template in `openspec/changes/<id>/`; instruction to update it before ending a session.
- **Applies when:** multi-session tasks. P1.
- **Backed by:** O, G, D · **Confidence:** High (Anthropic "Effective harnesses for long-running agents", 2025-11-26: progress file, feature list JSON, init.sh, one feature at a time, git checkpoints).

### G2. Persistent project memory system

- **What:** Searchable store of decisions and dead-ends across sessions with health checks.
- **Detect:** Memory tooling in use.
- **Add:** Only after G1; start with plain `docs/decisions/` files.
- **Applies when:** L, long-running projects. P3.
- **Backed by:** D · **Confidence:** Low (single report; specific architecture not sourced).

---

## H. Evaluation and observability

### H1. Repo-local agent eval suite

- **What:** 5–100 sanitized historical tasks (bug fixes, features, refactors across your languages) with deterministic graders; re-run on every model, host or harness change; track pass@1, time, cost, diff size. Run each sample more than once.
- **Detect:** `agent-evals/` or similar.
- **Add:** Start with 5–10 tasks from recent PRs.
- **Applies when:** M/L, Team/Org, or choosing between models/hosts. P2 (P1 for Org).
- **Backed by:** C, G, D, O · **Confidence:** High (a benchmark vendor stopped reporting SWE-bench Verified on 2026-02-23 over flawed tests and contamination; a team reported a large Terminal-Bench 2.0 gain from changing only its harness).

### H2. Harness change log with expected effect

- **What:** Version harness config; for each change, write the expected effect and check it later against H1/H3.
- **Detect:** Changelog for `.claude/`, AGENTS.md, hooks.
- **Add:** `docs/harness-changelog.md`.
- **Applies when:** H1 exists. P3.
- **Backed by:** D · **Confidence:** Med (idea from the AHE paper, arXiv 2604.25850: 69.7% → 77.0% pass@1 on Terminal-Bench 2 over 10 harness iterations).

### H3. Agent telemetry

- **What:** Events for task start/end, tool calls, command durations, retries, permission denials, cost, outcome (OpenTelemetry, a standard interchange format, or host analytics). No secrets or full prompts by default.
- **Detect:** Telemetry config; cost dashboards.
- **Add:** Host telemetry export plus a simple dashboard.
- **Applies when:** Team/Org with regular agent use. P2 (optional for Solo).
- **Backed by:** C, D, O · **Confidence:** Med (practice sound; the cited central-ops prototype was not checked).

### H4. Scaffolding pruning after model upgrades

- **What:** After each model upgrade, remove instructions/hooks that compensated for old model weaknesses (use A5 audit + H1 evals).
- **Detect:** Instructions mentioning old model quirks or workarounds; no record of review after the last model change.
- **Add:** A post-upgrade review step in `docs/harness-changelog.md` or the team runbook.
- **Applies when:** all. P2.
- **Backed by:** G · **Confidence:** High (Anthropic dropped context resets and sprints as models improved).

---

## I. Automation and team flow

### I1. Dependency automation

- **What:** Automated dependency updates under one policy across every ecosystem in use (the forge's built-in bot, or a dependency bot), with grouped updates; security updates immediately; auto-merge only for well-verified classes.
- **Detect:** A dependency-bot config file at the repo root; whether grouped and security updates are on.
- **Add:** Grouped weekly updates.
- **Applies when:** all. P1.
- **Backed by:** O · **Confidence:** High.

### I2. Guarded autonomous agent workflows

- **What:** Scheduled/event-driven agent jobs for low-ambiguity work (format drift, docs after schema change, CI failure triage, archiving OpenSpec changes) with read-only tokens, buffered "safe outputs", an egress allowlist, and human merge. Example: GitHub Agentic Workflows (Markdown → Actions lock file; engines include Claude Code; a read-only agent job).
- **Detect:** `.github/workflows/*agent*`, `.github/aw/` or similar.
- **Add:** Only after A–E foundations; start with one job.
- **Applies when:** M/L, Team/Org. P3 (P2 for Org).
- **Backed by:** O, G · **Confidence:** High.

### I3. CI retry cap for agent branches

- **What:** Unattended agent branches get at most ~2 CI fix rounds, then escalate to a human.
- **Detect:** Automation config.
- **Add:** Counter in the agent loop/workflow.
- **Applies when:** unattended CI-fixing agents. P2.
- **Backed by:** G · **Confidence:** High (Stripe Minions: "at most two rounds of CI").

### I4. Small slices: stacked PRs / merge queue

- **What:** Short-lived branches, stacked PRs for big features, merge queue once PR volume is high.
- **Detect:** Merge queue enabled; PR size distribution.
- **Add:** Enable merge queue; PR size guidance.
- **Applies when:** Team/Org with high PR volume. P2.
- **Backed by:** G · **Confidence:** Med (practice standard; OpenAI 3.5 PRs/engineer/day and Stripe ">1,000 PRs merged each week" are confirmed first-party figures, not benchmarks).

### I5. Multi-agent task DAG with ownership leases

- **What:** For big parallel work: tasks with dependencies and path leases; parallelize exploration and independent code, serialize contracts/migrations.
- **Detect:** Orchestration config with task dependencies or path ownership; frequent merge conflicts between agent branches.
- **Add:** Only after E1 and H1; a `tasks.json` DAG generated from `tasks.md` with expiring path leases.
- **Applies when:** L + Org running many parallel agents. P3.
- **Backed by:** O, D · **Confidence:** Med (Anthropic's parallel-Claudes compiler experiment shows both throughput and coordination cost).

### I6. Host-neutral harness

- **What:** Policy, specs, checks and skills live in the repo, not in T3 Code or one vendor's config. T3 Code is the orchestration UI; OpenSpec and any skill layer over it are repo workflows, not T3 providers.
- **Detect:** Critical rules only in host-specific files or app settings.
- **Add:** Move essentials into AGENTS.md / scripts; host files point to them.
- **Applies when:** >1 agent host, or likely to switch. P1.
- **Backed by:** C, G, D, O · **Confidence:** High.

### I7. Route tasks to models by difficulty

- **What:** Frontier model for planning/hard debugging; cheaper/faster for mechanical edits; different model as reviewer (C13).
- **Detect:** Host config with per-task or per-subagent model settings.
- **Add:** Document a model per task type in AGENTS.md or host config; validate the choice with H1.
- **Applies when:** cost matters, multi-provider hosts. P3.
- **Backed by:** G · **Confidence:** Low. Model-tiering savings are vendor-reported (the benchmark behind them is written by the vendor whose agent wins). Decide with your own H1 evals.
