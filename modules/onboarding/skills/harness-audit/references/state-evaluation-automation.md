# Harness audit: sections G to I

The rest of the checklist in [SKILL.md](../SKILL.md). Walk these items the same way, after F.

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
