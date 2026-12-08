# Stable Three-File Patch Test Implementation Plan

> **For agentic workers:** Use superpowers:subagent-driven-development
> to implement this plan task-by-task. Task 3 is done by the controlling session, not a subagent.

**Goal:** The stalled-receiver patch test no longer depends on the machine's speed, and the README says what to do with a timing test.

**Architecture:** One integration test is rewritten without sleeps and asserts order, files and text directly. One README section is added. Nothing under `src/` changes.

**Tech Stack:** Node's test runner, strict `.mts`, bash, Markdown.

**Spec:** `design.md` and `specs/verify-run-events/spec.md` in this change's folder, `openspec/changes/stabilize-stalled-receiver-test/`.

## Global Constraints

- Do not change `src/`, `skills/*/assets/`, `.agents/harness/`, other tests or dependencies. Add no retry and no skip.
- Task 1 is committed before Task 2 starts.
- Conventional Commits; end each commit message with the session's attribution line.
- The shipped tools' tests use only Node built-ins and run on Node 24.0.0.
- Evidence goes to `openspec/changes/stabilize-stalled-receiver-test/evidence.md`, one `##` section per item, each with the command and its real output.

## Review Focus

- A machine with every core busy: the test passes (Task 1, Step 3).
- The session-start report must not count as the patch's report: the test counts `harness.verify_run` records only (Task 1, Step 1).
- A failed or interrupted load loop must leave no busy process (Task 2, Step 2).

---

## Task 1: The three-file patch test

**Files:**
- Modify: `tests/integrations/verify-gate/telemetry.test.mts` (the `node:fs` import and the test in the section "several files, a timeout and a retired worker")
- Create: `openspec/changes/stabilize-stalled-receiver-test/evidence.md`

**Interfaces:**
- Consumes from the same file, unchanged: `installed`, `homeDir`, `withAddress`, `withoutAddress`, `stalledReceiver`, `verifyRecords`, `opencodeSession`, `withOpencodeHome`, `patchInput`, `contextText`, `until`.
- Produces: a test whose name contains `three-file patch`; Task 2 uses that pattern.

The product already behaves correctly, so the failing proof is Step 4's two temporary changes, not a red first run.

- [ ] **Step 1:** Add `existsSync` to the `node:fs` import, and replace the whole test "opencode: a three-file patch runs all three close to the deadline with a stalled receiver" with:

```ts
test('opencode: a three-file patch runs all three with a stalled receiver', async () => {
  const r = await installed();
  const runs = join(r.gitDir, 'runs.txt');
  const script = join(r.gitDir, 'record.sh');
  writeFileSync(script, `#!/bin/sh\necho "$VERIFY_FILE" >> "${runs}"\necho "checked $VERIFY_FILE"\n`);
  chmodSync(script, 0o755);
  // Far above what the runs need: the three share one hook deadline, and a loaded machine must not reach it.
  await r.setConfig({ command: ['sh', script], timeoutSeconds: 60 });
  const filesRun = () => (existsSync(runs) ? readFileSync(runs, 'utf8').trim().split('\n') : []);
  const home = await homeDir();
  const stalled = await stalledReceiver();
  cleanups.push(stalled.close);
  await withAddress(home, stalled.url);

  await withOpencodeHome(home.dir, async () => {
    const { f, dispose } = await opencodeSession(r);
    try {
      const first = patchInput(r);
      await f.hooks['execute.after'](first);
      // The session start reports too, so count only verify records. A hook that waited for its send
      // would return after the receiver had them.
      assert.equal(verifyRecords(stalled).length, 0, 'the result came before the report');
      assert.deepEqual(filesRun(), ['a.txt', 'b.txt', 'c.txt'], 'all three files were run');
      // Positive control: the first patch really reported before the address is removed. The runtime
      // drops a report that takes over 1 s, so a longer wait here would not help.
      await until(() => verifyRecords(stalled).length === 3, 4000, 'the first patch to report');

      withoutAddress(home);
      rmSync(runs, { force: true });
      const second = patchInput(r);
      await f.hooks['execute.after'](second);
      assert.deepEqual(filesRun(), ['a.txt', 'b.txt', 'c.txt'], 'all three files were run again');
      assert.match(contextText(first), /passed after the edit of c\.txt/);
      assert.equal(contextText(first), contextText(second), 'the context text is unchanged');
    } finally {
      await dispose();
    }
  });
});
```

- [ ] **Step 2:** Run it once, then `pnpm run typecheck` and `pnpm run lint` (after `pnpm install --frozen-lockfile` when `node_modules` is missing):

```bash
node --import ./tests/support/isolate-home.mts --test --test-name-pattern 'three-file patch' tests/integrations/verify-gate/telemetry.test.mts
```

Expected: 1 pass, 0 fail, in a few seconds; both checks exit 0.

- [ ] **Step 3:** Run it 10 times with every core busy, using the second command of Task 2's README section (run it with `bash`). Expected: exit 0 and 10 passes. Repeat it with four busy processes per core (`seq "$((n * 4))"` in a copy), to show the margin of the 1 s report budget; expected: 10 passes again. Record both commands, `node -p 'os.availableParallelism()'` and the result lines in `evidence.md`.

- [ ] **Step 4:** Make each temporary change alone, run the command of Step 2, record the change and the failing output in `evidence.md`, then revert it:
  1. A file that is not run: add `editFiles: ['a.txt', 'b.txt']` to the test's `setConfig` call, so the gate skips one file of the three-file patch. Expected: fails with `all three files were run`, the diff missing `'c.txt'`.
  2. A different context text: before `const second = patchInput(r);` rewrite `script` so that it prints `other $VERIFY_FILE` instead of `checked $VERIFY_FILE` and still appends to `runs`. Expected: fails with `the context text is unchanged`.

  Afterwards `git diff` shows only Step 1's change, and the command of Step 2 passes again.

- [ ] **Step 5:** Tick 1.1 and 1.2 in `tasks.md` and commit the test, `evidence.md` and `tasks.md` as `test(verify-gate): make the three-file patch test independent of load`.

## Task 2: The README section

**Files:**
- Modify: `README.md`, a new section between "Adding a skill" and "Releasing"
- Modify: `openspec/changes/stabilize-stalled-receiver-test/evidence.md`

**Interfaces:**
- Consumes: the test name pattern `three-file patch` of Task 1.

- [ ] **Step 1:** Insert this section before `## Releasing`:

````markdown
## Timing tests

Some integration tests wait for real time, so a slow or loaded machine can fail them. Run the commands in bash, from the repository root. Run one test file alone:

```bash
dir=tests/integrations/verify-gate
node --import \
  ./tests/support/isolate-home.mts \
  --test "$dir/telemetry.test.mts"
```

Repeat one test of that file 10 times with every core busy. It stops at the first failure:

```bash
(
  trap 'kill $(jobs -p)' EXIT
  dir=tests/integrations/verify-gate
  n=$(node -p \
    'os.availableParallelism()')
  for i in $(seq "$n"); do
    node -e 'for(;;);' &
  done
  for i in $(seq 10); do
    node --import \
      ./tests/support/isolate-home.mts \
      --test --test-name-pattern \
      'three-file patch' \
      "$dir/telemetry.test.mts" \
      || exit 1
  done
)
```

Change `dir`, the file name and the pattern for another test. Without `--test-name-pattern` and its value, the whole file repeats.

| Failing check | Do |
| --- | --- |
| Your change broke it | Fix it, no retry |
| Unrelated | Retry, at most twice |
| Still fails after that | Fix it or report it in the PR |
| Fails in the loop above | Fix the test |

Fix a timing test by removing its dependence on the clock. Never skip it or add a blanket retry. The rule for an unrelated failing check is in the [decision policy](openspec/decision-policy.md).
````

- [ ] **Step 2:** Extract each `bash` block from the README, not from this plan, and run it unchanged with `bash` from the repository root. Expected: the first exits 0 with `fail 0` for the whole file (about a minute); the second exits 0 with 10 passes. After the second, `pgrep -f '^node -e for'` prints nothing. Then run a copy of the second block with `exit 1` in place of the `node --import …` command: it exits 1, and `pgrep` again prints nothing. Then interrupt the second block with `timeout -s INT 10 bash <file>`: `pgrep` again prints nothing. Record the commands and output in `evidence.md`.

- [ ] **Step 3:** Check that no line of the two blocks is over 40 characters, and that the link to `openspec/decision-policy.md` resolves. The table must agree with that file's row "An unrelated failing check".

- [ ] **Step 4:** Tick 2.1 and 2.2 and commit `README.md`, `evidence.md` and `tasks.md` as `docs(readme): say how to run, repeat and retry a timing test`.

## Task 3: Checks before the pull request

Done by the controlling session.

- [ ] **Step 1:** Run `pnpm run check`, `node scripts/skills.mts validate` and `claude plugin validate .`. Expected: each exits 0. Record the last lines in `evidence.md`, tick 3.1 and commit.

- [ ] **Step 2:** Push the branch without opening a pull request: `git push -u origin HEAD`.

- [ ] **Step 3 (gate):** On a physical iPhone, open the README of the pushed branch in the GitHub app and go to "Timing tests". The table and both commands must show without cut-off text. Look for the device by `task-run`'s Park section: load the `homepc` skill and list the devices. A simulator, an emulator, an Android phone or a narrow browser window does not count.
  - Text is cut off: narrow the lines or cells, repeat Task 2's Steps 2 and 3, push and check again.
  - It shows in full: save the screenshots as `iphone-readme-1.png`, `iphone-readme-2.png` and so on in the change's folder (the section is longer than one screen), with no private data in view, link them in `evidence.md`, tick 3.2, commit and push.
  - No iPhone can be reached: park by `task-run`'s Park section and end the turn. The question gives the URL `https://github.com/raidenyn/agentic-development-skills/blob/<branch>/README.md#timing-tests`, and asks the owner to open it in the GitHub app on an iPhone, to check that the table and both commands show without cut-off text, and to attach the screenshots to this thread or the issue. When they arrive, look at them, save them as above and go on. Open no pull request, and do not tick 3.2, until the owner answers.

- [ ] **Step 4:** If the README section changes after the check, for example in a review, repeat Step 3 before the pull request is opened.
