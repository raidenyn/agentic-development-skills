# Hold Items With Unreadable Blockers Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `scripts/project-ready.mts` holds an item whose blocker the token cannot read in Backlog, warns about it, and no longer crashes.

**Architecture:** `decide()` stays the single judge of blockers and learns that a `null` blocker means "cannot be cleared". Reading the board prints an Actions warning per affected item from a new `toItem()` helper.

**Tech Stack:** Node 26 strict TypeScript script run without a build, `node:test`, Biome.

**Spec:** `openspec/changes/hold-items-with-unreadable-blockers/specs/board-ready-sync/spec.md`, design in `design.md` next to it.

## Global Constraints

- Reason text exactly `<n> blocker(s) not readable with this token`.
- Warning exactly `::warning::<owner>/<repo>#<number> has a blocker this token cannot read; it stays in Backlog`.
- No function over a cognitive complexity of 15 or 80 lines; no lint limit raised.
- No new dependency.

## Review Focus

- A Ready item with only an unreadable blocker must go to Backlog, not stay Ready (Task 1 test covers it).
- An item with both an unreadable and an open blocker reports the unreadable reason (follows from check order; Task 1).
- An item in another Status or with a closed issue that has a `null` blocker must stay untouched: `decide()` returns null before reading blockers (existing order; Task 1 keeps it).
- `totalCount` larger than the node count still throws the page-size error; a `null` node is counted in `nodes.length`, so it does not trigger it (Task 2 keeps the check).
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

### Task 2: Warn while reading the board

**Files:**
- Modify: `scripts/project-ready.mts` (`readProject`, new `toItem`)

**Interfaces:**
- Consumes: `Item` from Task 1.
- Produces: `toItem(node: any): Item | null` (null for a non-issue node); `readProject` pushes its non-null results.

- [ ] **Step 1: Implement** `toItem()` holding the per-node code of `readProject()` (non-issue skip, page-size error, item fields) and print the Global Constraints warning with `console.log` when `issue.blockedBy.nodes` includes `null`.
- [ ] **Step 2: Run** `pnpm run check`. Expected: build check, `tsc`, Biome and all tests pass.
- [ ] **Step 3: Run** `PROJECT_OWNER=raidenyn PROJECT_NUMBERS=5,6 node scripts/project-ready.mts --dry-run`. Expected: `project 5: … issues read, … to change`, the same for 6, exit 0.
- [ ] **Step 4: Commit**

```bash
git add scripts/project-ready.mts scripts/project-ready.test.mts openspec/changes/hold-items-with-unreadable-blockers
git commit -m "fix: hold board items whose blockers the token cannot read"
```
