# Conductor run: wait by ending the turn — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tell a conductor task thread, in `task-run` and in the conductor rule, that it waits for subagents and the pull request by ending its turn, never by polling (issue #152).

**Architecture:** Text only. The conductor rule (`.agents/hooked-rules/repo-conductor-run.md`, carried by the `conductor-phase-open` stop block) and its example copy in `skills/agent-harness-hooked-rules/SKILL.md` get one paragraph; `skills/task-run/SKILL.md` gets one **Waiting.** bullet. An existing integration test pins the rule text and the example copy.

**Tech Stack:** Markdown, Node 26 `node:test` integration test (strict `.mts`).

**Spec:** `openspec/changes/conductor-run-wait-by-ending-turn/` — `design.md`, `specs/task-run-thread/spec.md`, `specs/hooked-rules-delivery/spec.md`.

## Global Constraints

- `skills/task-run/SKILL.md`: `wc -l` prints at most 85 (now 77).
- `repo-conductor-run.md` front matter stays exactly `pointer: "In a conductor run, hand off the phase before you stop; see task-run."` and `stops: ["conductor-phase-open"]`; no `skills` or other trigger; it restates no Superspec step.
- No change under `src/`, `skills/*/assets/` or `.agents/harness/`; no `tool.json` bump.
- Commits follow Conventional Commits.

## Review Focus

- The stop block is capped at 9000 UTF-8 bytes with the conductor line; the new paragraph keeps the rule far under it (check `wc -c` < 1000).
- The example in `agent-harness-hooked-rules` drifting from the repository's file — pinned by the equality assertion in Task 1.
- A background command or a T3 pull request watch is not a host subagent, so `background` is 0 and the phase's one stop comes; the rule and bullet say so and tell the agent to end the turn again.
- A wait whose end the host does not report (a background command on OpenCode) would leave an unattended run asleep for good; the bullet sends it to the foreground.
- An agent reading "end the turn" as permission to skip the hand-off — the rule keeps its first sentence (finish the phase or record the hand-off) first.
- `gh pr checks --watch` right after a push, before checks are reported — the bullet runs it only once the Ready gate's required checks are reported; it returns by itself, so nothing needs to wake the thread.

---

### Task 1: Conductor rule text and its example copy

**Files:**
- Modify: `.agents/hooked-rules/repo-conductor-run.md`
- Modify: `skills/agent-harness-hooked-rules/SKILL.md` (the ```markdown block after "adds a rule such as this one as `.agents/hooked-rules/repo-conductor-run.md`, as this repository does:", around line 276)
- Test: `tests/integrations/hooked-rules/delivery.test.mts` — test "this repository's rules load and its harness command matches build and update" (around line 1824)

**Interfaces:**
- Consumes: `rule.body` from `loadRules`; `readFileSync` and `join`, already imported in the test file.
- Produces: nothing other tasks use.

- [ ] **Step 1: Write the failing assertions** at the end of the test, after `assert.deepEqual(conductor.skills, []);`:

```ts
  assert.match(conductor.body, /Ending the turn is the correct way to wait for work whose end the host reports/);
  assert.ok(conductor.body.includes('a background command on Claude Code'));
  assert.match(conductor.body, /this stop comes once per phase/);
  assert.match(conductor.body, /does not hold a turn while host subagents run/);
  for (const poll of ['`sleep`', '`git log`', '`gh pr checks`']) assert.ok(conductor.body.includes(poll), poll);
  const file = readFileSync(join(repoRoot, '.agents/hooked-rules/repo-conductor-run.md'), 'utf8');
  const skill = readFileSync(join(repoRoot, 'skills/agent-harness-hooked-rules/SKILL.md'), 'utf8');
  const lead = '`.agents/hooked-rules/repo-conductor-run.md`, as this repository does:\n\n```markdown\n';
  const start = skill.indexOf(lead);
  assert.ok(start >= 0, 'the example block is found');
  const example = skill.slice(start + lead.length, skill.indexOf('\n```', start + lead.length));
  assert.equal(example, file.trimEnd());
```

- [ ] **Step 2: Run it and see it fail**

Run: `node --test --test-name-pattern="this repository's rules load" tests/integrations/hooked-rules/delivery.test.mts`.
Expected: FAIL on the first `assert.match`.

- [ ] **Step 3: Write the rule text.** Keep the front matter and first paragraph as they are, then add, after a blank line, exactly:

```markdown
Ending the turn is the correct way to wait for work whose end the host reports to this thread: a subagent, a background command on Claude Code, or a pull request T3 watches. The stop hook does not hold a turn while host subagents run; for other waits this stop comes once per phase, so say what you wait for and end the turn again. Do not poll in a loop with `sleep`, `git log` or `gh pr checks`; the schema's own waits are not polling.
```

Put the identical paragraph in the example block of `skills/agent-harness-hooked-rules/SKILL.md`, so the block equals the file.

- [ ] **Step 4: Run the test and see it pass** — same command as Step 2. Expected: PASS. Also `wc -c .agents/hooked-rules/repo-conductor-run.md` prints less than 1000.

- [ ] **Step 5: Commit**

```bash
git add .agents/hooked-rules/repo-conductor-run.md skills/agent-harness-hooked-rules/SKILL.md tests/integrations/hooked-rules/delivery.test.mts
git commit -m "fix(hooked-rules): say a conductor run waits by ending the turn"
```

### Task 2: task-run Waiting rule

**Files:**
- Modify: `skills/task-run/SKILL.md` — `## Rules`, insert before the **English by default.** bullet.

**Interfaces:** none.

- [ ] **Step 1: Add the bullet**, exactly:

```markdown
- **Waiting.** End the turn to wait for work whose end the host reports to this thread: a subagent, a background command on Claude Code, or a pull request T3's `watch_pull_request` watches; run other work, such as a reviewer command on OpenCode, in the foreground with the host's longest timeout. The stop hook does not hold a turn while host subagents run; for other waits the phase's one conductor stop may come, so say what you wait for and end the turn again. To wait on the pull request's checks, call `watch_pull_request` once per wait with `until: "checks"` and end the turn where the tool exists; where it does not exist, after a wake that leaves a check unfinished, or when no check is required, run `gh pr checks --watch` in the foreground with the host's longest timeout once the Ready gate's required checks are reported, or two minutes after the last push when none is required. Never poll with `sleep`, `git log`, or repeated `gh pr checks` or other status calls; the Ready gate's own waits are not polling: only while it waits for the required checks to be reported, a foreground `sleep 60` between reads is allowed, and with no required check one foreground `sleep 120` after the last push.
```

- [ ] **Step 2: Check the text and length**

Run: `wc -l skills/task-run/SKILL.md && grep -c 'watch_pull_request\|gh pr checks --watch\|does not hold a turn while host subagents run' skills/task-run/SKILL.md`
Expected: at most 85 lines; grep count 1 (one line holds all three).

- [ ] **Step 3: Commit**

```bash
git add skills/task-run/SKILL.md
git commit -m "fix(task-run): wait for subagents and the pull request by ending the turn"
```

### Task 3: Checks

- [ ] **Step 1:** `pnpm install --frozen-lockfile` if `node_modules` is missing.
- [ ] **Step 2:** `node scripts/skills.mts validate` — exits 0.
- [ ] **Step 3:** `claude plugin validate .` — exits 0.
- [ ] **Step 4:** `pnpm run check` — exits 0.
- [ ] **Step 5:** `openspec validate conductor-run-wait-by-ending-turn --strict` — valid.
