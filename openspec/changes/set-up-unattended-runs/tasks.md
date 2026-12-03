## 1. Branch and baseline

- [ ] 1.1 Rename the branch to `chore/set-up-unattended-runs`. Confirm that `HEAD` equals `origin/main` apart from this change's planning commit, and that no `<git dir>/agent-harness/conductor-run.json` exists in this worktree.
- [ ] 1.2 Record the baseline: `openspec schemas --json` (superspec, `source: project`), the stamp file's `commit` (`1469308…`), `openspec validate --all` (passes), `openspec validate --all --strict` (17 of 26 failing), and `node .agents/harness/hooked-rules/cli.mjs check`. Save the outputs for the PR.

## 2. Strict specs (spec: unattended-run-setup › Specs pass strict validation)

- [ ] 2.1 For each requirement that `openspec validate --all --strict --json` flags as over 500 characters, except "This repository delivers hooked rules" (which the delta handles), split it into requirements that each state one behaviour. Keep every sentence, list item and scenario, and keep the original name on the first part. Where moving text is not enough, use only the owner-approved techniques: cut a sentence at clause boundaries (each clause word for word, each part repeating the original subject and SHALL/MUST phrase verbatim), or give a part with no scenario one scenario that restates its own SHALL. List each use for the PR.
- [ ] 2.2 Write a real one-sentence Purpose for `node-test-suites`, `skill-distribution-catalogs` and `superspec-ship-proof`, taken from their requirements.
- [ ] 2.3 Check that `openspec validate --all --strict` fails only on `hooked-rules-delivery`'s "This repository delivers hooked rules", and that per spec the sorted fragments (sentences and list items) and scenarios from `openspec show --json` match the baseline, apart from the listed exceptions, and that every baseline requirement name still exists. Commit as `docs(openspec): split long requirements for strict validation`.

## 3. Superspec update (spec: unattended-run-setup › Superspec copy at the fork's main)

- [ ] 3.1 Run `superspec-setup` update mode by `skills/superspec-setup/references/update.md`, §1 to §7 in order. Answer its questions by `openspec/decision-policy.md`: keep each local addition, take each fork change. Send a contradiction, a rule stated twice, or a §4 consistency finding to the owner.
- [ ] 3.2 Show the owner the report and the diff (§8), and wait for approval. Then commit with the `update:commit` block (message `chore: update the Superspec schema to <short>`). Confirm that the stamp names the new commit, that `grep -c "Separate review:" openspec/schemas/superspec/schema.yaml` is greater than 0, and that `openspec validate --all` passes.

## 4. Decision policy (spec: unattended-run-setup › Decision policy with the conductor part)

- [ ] 4.1 Insert the conductor preamble after the "A specific row wins…" sentence, and the four "In a conductor run" rows before "No row fits", copied from `skills/superspec-setup/references/decision-policy.md`.
- [ ] 4.2 Check that `diff skills/superspec-setup/references/decision-policy.md openspec/decision-policy.md` is empty, or shows only rows of this repository's own, and that `git diff` removes no earlier row.

## 5. Conductor stop (spec: hooked-rules-delivery › Stop rules in this repository, Conductor rule text)

- [ ] 5.1 Set `"hooked-rules": {"stops": ["superspec-finalize-pending", "conductor-phase-open"]}` in `.agents/harness.json`.
- [ ] 5.2 Add `.agents/hooked-rules/repo-conductor-run.md`, copied word for word from the example in `skills/agent-harness-hooked-rules/SKILL.md` › Conductor phase stop.
- [ ] 5.3 Regenerate the `AGENTS.md` pointer block with `node .agents/harness/hooked-rules/cli.mjs pointers`. Then run `check` and `pointers --check`; both must pass.
- [ ] 5.4 In `tests/integrations/hooked-rules/delivery.test.mts`, make the two tests that load this repository's rules ("this repository's rules load…", "the repository push rule…") pass the `stops` read from `.agents/harness.json` instead of the hard-coded list. Keep every assertion, add one that `repo-conductor-run.md` loads with `stops: ["conductor-phase-open"]` and no `skills`, and update the comment's requirement name. Run only that file: `node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test tests/integrations/hooked-rules/delivery.test.mts`.
- [ ] 5.5 In `skills/agent-harness-hooked-rules/SKILL.md`, change "this repository does not install it" to say that this repository installs it (owner's answer).

## 6. Proof and contract check

- [ ] 6.1 Show that a hand session is not held: with no run mark in this worktree, a turn end of this session is not blocked by the conductor stop. Record it for the PR.
- [ ] 6.2 Decision policy shape check: list every row of `openspec/design/archive/2026-11-unattended-task-runs/adr-decide-by-policy-and-ask-in-the-thread.md`, with its place in `openspec/decision-policy.md`, or its placement by the SF template rows and the reason. Keep the table for the PR body.
- [ ] 6.3 Prove the post-archive state in a scratch copy: copy `openspec/` to the scratchpad, `git init` it, run `openspec archive set-up-unattended-runs -y` there, then `openspec validate --all --strict`; expect no failed item. Verify records the in-repo strict failure on "This repository delivers hooked rules" as expected until the archive, with this output as evidence.
- [ ] 6.4 Run `node scripts/skills.mts validate`, `claude plugin validate .`, `openspec validate --all --strict` (expected: the one failure "This repository delivers hooked rules", which the archive removes) and `pnpm run check` (after `pnpm install --frozen-lockfile`). Commit as `chore: switch on conductor runs in this repository`, with `Refs #41`.

After the last task: write the receipt and verify as the `apply:` block of `openspec/schemas/superspec/schema.yaml` says.
