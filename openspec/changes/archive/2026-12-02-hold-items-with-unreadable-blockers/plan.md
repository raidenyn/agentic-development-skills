# Hold Items With Unreadable Blockers Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `scripts/project-ready.mts` holds an item whose blocker the token cannot read in Backlog, warns about it, and no longer crashes.

**Architecture:** `decide()` stays the single judge of blockers and learns that a `null` blocker means "cannot be cleared". `applyDecisions()` logs an Actions warning for each managed item held by an unreadable blocker.

**Tech Stack:** Node 26 strict TypeScript script run without a build, `node:test`, Biome.

**Spec:** `openspec/changes/hold-items-with-unreadable-blockers/specs/board-ready-sync/spec.md`, design in `design.md` next to it.

## Global Constraints

- Reason text exactly `<n> blocker(s) not readable with this token`.
- Warning exactly `::warning::<owner>/<repo>#<number> has a blocker this token cannot read; it is held in Backlog`.
- No function over a cognitive complexity of 15 or 80 lines; no lint limit raised.
- No new dependency.

## Review Focus

- A Ready item with only an unreadable blocker must go to Backlog, not stay Ready (Task 1 test covers it).
- An item with both an unreadable and an open blocker reports the unreadable reason (follows from check order; Task 1).
- An item in another Status or with a closed issue that has a `null` blocker must stay untouched: `decide()` returns null before reading blockers (existing order; Task 1 keeps it).
- `totalCount` larger than the node count still throws the page-size error; a `null` node is counted in `nodes.length`, so it does not trigger it (`readProject()` is left unchanged).
- A run with unreadable blockers exits 0 when every board has Backlog and Ready options (Task 2 dry run).

---

### Task 1: Decide on unreadable blockers

**Files:**
- Modify: `scripts/project-ready.mts` (`Item`, `decide`, header comment)
- Test: `scripts/project-ready.test.mts`

**Interfaces:**
- Produces: `Item.blockers: (Blocker | null)[]`; `decide(item: Item): Decision | null` unchanged in signature.

- [ ] **Step 1: Write the failing test** `a blocker the token cannot read keeps the item in Backlog`

```ts
const backlog = decided(item({ blockers: [done, null] }));
assert.equal(backlog.status, 'Backlog');
assert.match(backlog.reason, /1 blocker\(s\) not readable/);
assert.equal(decided(item({ status: 'Ready', blockers: [null] })).status, 'Backlog');
```

- [ ] **Step 2: Run** `node --test scripts/project-ready.test.mts`. Expected: that test fails with `TypeError: Cannot read properties of null (reading 'state')`.
- [ ] **Step 3: Implement** in `decide()`, after the managed-item check and before the open-blocker check: count `null` blockers; if any, return `{ status: 'Backlog', reason: '<n> blocker(s) not readable with this token' }`. Type `Item.blockers` as `(Blocker | null)[]`; the later checks work on the non-null list.
- [ ] **Step 4: Run** the same command. Expected: all tests pass.
- [ ] **Step 5: Commit**

```bash
git add scripts/project-ready.mts scripts/project-ready.test.mts
git commit -m "fix: hold board items whose blockers the token cannot read"
```

### Task 2: Warn from the decision loop

**Files:**
- Modify: `scripts/project-ready.mts` (`applyDecisions`, `decide`)
- Test: `scripts/project-ready.test.mts`

**Interfaces:**
- Consumes: `Item` and `decide()` from Task 1.
- Produces: no new export; `applyDecisions()` also passes warning lines to `log`.

- [ ] **Step 1: Write the failing test** `applyDecisions warns about an unreadable blocker only on an item it holds`: items `o/r#1` Ready `[null]`, `o/r#2` Backlog `[done, null]`, `o/r#3` Backlog `[done]`, `o/r#4` closed `[null]`, `o/r#5` In progress `[null]`; expect 2 changes, the warning lines for `#1` and `#2` only (each before that item's `set` line), and updates `#1 -> Backlog`, `#3 -> Ready`. Run it; expect it to fail on the missing warnings.
- [ ] **Step 1b: Implement** in `applyDecisions()`: when `decide()` returns a decision and `item.blockers` includes `null`, `log` the Global Constraints warning before the unchanged-item skip. In `decide()`, narrow the blockers with a type-guard filter `(b): b is Blocker => b !== null` rather than a cast.
- [ ] **Step 2: Run** `pnpm run check`. Expected: build check, `tsc`, Biome and all tests pass.
- [ ] **Step 3: Run** `PROJECT_OWNER=raidenyn PROJECT_NUMBERS=5,6 node scripts/project-ready.mts --dry-run`. Expected: `project 5: … issues read, … to change`, the same for 6, exit 0, and a warning line only for a managed item whose blocker the token cannot read.
- [ ] **Step 4: Commit**

```bash
git add scripts/project-ready.mts scripts/project-ready.test.mts openspec/changes/hold-items-with-unreadable-blockers
git commit -m "fix: warn about unreadable blockers only on items the script manages"
```
