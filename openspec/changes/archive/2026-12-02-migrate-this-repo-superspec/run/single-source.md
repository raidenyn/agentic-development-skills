# Single-source check

Run on the migration commit `b1ddea85`. Each search is `git grep -nF '<sentence>' -- . ':!openspec/changes'
':!skills/superspec-setup' ':!openspec/superspec-updates'`: the change folders hold this evidence, the skill's
templates are the source of the installed policy and reminder, and the migration report quotes the dropped diff. Hits
are classified as list F, schema copy, policy or reminder (counted) or outside scope (tests, the shipped tool, other
docs; listed, not counted).

## After apply, verify then finalize (B-finalize-continuation)

Search: `then the finalize artifact`

```text
```

No hit: the old text of `repo-superspec-finalize.md` is gone (Q1 "Keep as a pointer"); its body now only points to `openspec instructions apply`.

## The same rule, as v6 states it

Search: `go on to the `finalize` artifact`

```text
openspec/schemas/superspec/schema.yaml:324:      - PASS → go on to the `finalize` artifact.
openspec/schemas/superspec/schema.yaml:736:       - PASS or PASS_WITH_WARNINGS → go on to the `finalize` artifact.
```

Counted: one file, `openspec/schemas/superspec/schema.yaml` (the verify step, line 324, and the top-level `apply:` block, line 736). One home.

## The finalize rule's new pointer

Search: `openspec instructions apply --change <name>`

```text
.agents/hooked-rules/repo-superspec-finalize.md:8:`openspec instructions apply --change <name>` and follow it.
```

Counted: one file, the rule itself; it names where to look, not what to do.

## Reminder line 1

Search: `Read `openspec/decision-policy.md` in full before you act`

```text
.agents/hooked-rules/superspec-reminder.md:9:Read `openspec/decision-policy.md` in full before you act; it says when to decide, ask or stop.
tests/integrations/superspec-setup/reminder.test.mts:136:    body.includes('Read `openspec/decision-policy.md` in full before you act'),
```

Counted: one file, the reminder. The test hit is outside scope (it asserts the template's text).

## Reminder line 2

Search: `Before each Superspec step, run `openspec instructions <step> --change <name>``

```text
.agents/hooked-rules/superspec-reminder.md:10:Before each Superspec step, run `openspec instructions <step> --change <name>` and follow it.
```

Counted: one file, the reminder.

## Reminder line 3

Search: `After archive, reread `finalize``

```text
.agents/hooked-rules/superspec-reminder.md:11:After archive, reread `finalize` in `openspec/schemas/superspec/schema.yaml`.
```

Counted: one file, the reminder.

## The dropped reminder line (Q4)

Search: `Never offer the next step`

```text
```

No hit: dropped from the template (fix `7d6b030b`) before the migration. Its paraphrase check by reading: the reminder's three lines each name a place (policy, step instructions, finalize in the schema); none states what to do.

## Archive before the draft PR (B-archive-in-pr)

Search: `pending delta specs "Sync now"`

```text
openspec/schemas/superspec/schema.yaml:456:         the session checkout. Its answers: pending delta specs "Sync now";
```

Counted: one file, the schema copy (finalize step 6). Q3 "Schema already holds it (Recommended)": no other file states it.

## Stop line (openspec-stop-reminder:153)

Search: `Run verify if it has not run, then finalize`

```text
.agents/harness/hooked-rules/lib/deliver.mjs:56:  `Change \`${change}\` has an apply receipt and no finalize receipt. Run verify if it has not run, then finalize now. If a rule req
skills/agent-harness-hooked-rules/assets/hooked-rules/lib/deliver.mjs:56:  `Change \`${change}\` has an apply receipt and no finalize receipt. Run verify if it has not run, then fi
src/hooked-rules/handler.test.mts:28:  `Change \`${name}\` has an apply receipt and no finalize receipt. Run verify if it has not run, then finalize now. If a rule requires you to 
src/hooked-rules/lib/deliver.mts:58:  `Change \`${change}\` has an apply receipt and no finalize receipt. Run verify if it has not run, then finalize now. If a rule requires you to
tests/integrations/hooked-rules/worktree.test.mts:24:  `Change \`${name}\` has an apply receipt and no finalize receipt. Run verify if it has not run, then finalize now. If a rule 
```

Outside scope: the shipped hooked-rules tool (`src/hooked-rules/lib/deliver.mts:58`, its build copies under `.agents/harness/` and `skills/agent-harness-hooked-rules/assets/`, and tests). Checked by reading: `openspec/specs/openspec-stop-reminder/spec.md:153` ("The stop line SHALL tell the agent to run verify if it has not run, then finalize") paraphrases it. Owner's ruling Q2 "Stays: tool text (Recommended)": it specifies the shipped tool's fixed text and is not a Superspec rule; listed under "differs from this task" in the PR, with a proposed task to make the tool's line point to the schema.

## Repository rules kept

`repo-commit-types.md`, `repo-function-size.md`, `repo-search-first.md` and `repo-push-verified.md` are not Superspec
rules (migrate's `kept`), so the criterion does not count them; their pointer lines in `AGENTS.md` are the generated
pointer block. The schema's finalize step 7 says the PR title is Conventional Commits, which `repo-commit-types.md`
also enforces for this repository; that is the repository's own rule firing at a Superspec step, not a restated
Superspec rule.

## Result

Every Superspec rule's text is in one file among list F, the schema copy, the policy and the reminder. Every Superspec
hooked rule left (`repo-superspec-finalize.md`, `superspec-reminder.md`) names only when to look again and where. The
one paraphrase in list F, `openspec-stop-reminder/spec.md:153`, stays by the owner's explicit ruling (Q2) and is
listed as a difference in the pull request.
