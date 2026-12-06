## Design Summary

Issue #162. GitHub returns the board's "Attempt" number field as `1.0`, and jq 1.7 and later keep the
literal of a number they do not compute on, so string interpolation prints it unchanged. Checked with
jq 1.8.1: `"\(.n)"` on `{"n": 1.0}` prints `1.0`, `.n // 1` keeps `1.0`, and `.n | floor` prints `1`.

`skills/project-conductor/references/run-github.md` prints the number in four places:

- the item facts of Repair (`attempt=\(.attempt.number // "")`) and the launch key on the next line
  (`attempt \(.attempt.number // 1)`);
- the claim read-back (`attempt=\(.attempt.number)`), which claim write 3 expects to print `attempt=1`;
- the restart facts (`attempt=\(.attempt.number // "")`), which restart write 6 expects to print
  `attempt=<n>`.

The #110 run read `attempt=1.0` after a claim write that worked. The fix prints the number as an
integer in each of these jq lines, with an empty value for an unset field, as before, and the launch
key's default of 1 kept.

Comparisons are not affected: the Judge compares numbers with numbers (`1.0 == 1` is true in jq), and
the Repair fact diff compares two raw reads of the same field. Only printed text changes.

## Alternatives Considered

### Alternative A: Normalise once in the board read
- **Approach**: rewrite `.attempt.number` to an integer when `board.json` is built, and in the
  Claim and Restart re-reads.
- **Pros**: one place for the board read; later jq never sees `1.0`.
- **Cons**: the re-reads (`reread`) build their own files, so it needs as many edits; it changes the
  stored shape the Repair fact diff compares, and the test fixtures that feed `board.json` directly
  would no longer show the bug.
- **Why not chosen**: no fewer edits, and the fault is in printing, not in the data.

### Alternative B: Tell the conductor to accept `1.0` as 1
- **Approach**: reword the read-back checks so `attempt=1.0` counts as `attempt=1`.
- **Pros**: no jq change.
- **Cons**: the launch key would still read `attempt 1.0`, which `task-run`'s run mark rejects
  (`attempt (?<n>[0-9]+)$`) and which no thread search for `attempt 1` matches.
- **Why not chosen**: leaves the launch key wrong; the issue rules it out.

## Agreed Approach

The issue's own fix: print the number with `floor` in every jq that prints `.attempt.number`, through
one small expression per line, for example
`(.attempt.number | if . == null then "" else floor end)` for the facts and
`(.attempt.number // 1 | floor)` for the launch key. An integration test runs the doc's fences on
an item whose raw JSON holds `"number": 1.0` and checks `attempt=1` and `… attempt 1`, the way
`tests/integrations/project-conductor/judge.test.mts` already runs the Judge fence.

## Key Decisions

- `floor`, not `tostring` or `tojson`: those keep `1.0` under jq 1.7+. The field only ever holds
  whole numbers the conductor wrote, so `floor` loses nothing.
- The test writes the item JSON as text, since `JSON.stringify` turns `1.0` into `1` and would hide
  the bug.
- The spec states the output, not the jq: the claim read-back, the item facts, the restart facts and
  the launch key print the attempt as a whole number.

## Review mode

Mode: batch
Source: criteria
- Scope (2 or fewer capabilities): holds — only `conductor-wake` is modified.
- No breaking spec change: holds — an added requirement; nothing removed or renamed, and the printed
  value only loses a trailing `.0`.
- No migration: holds — no data, config or install change; the board field is untouched.
- Small work (8 or fewer checkboxes): holds — about five: test, four jq lines, checks.
- No sensitive area: holds — text output of read-only jq; no policy row marks it Ask or Stop.
Re-check: holds
Batched review: 2 rounds, clean

## Decided without you

- The approach is the issue's own fix; with `/openspec-ff-change` asked to fast-forward, the issue is
  taken as the approved design, and nothing was asked.
- "Bump the skill version once" has nothing to edit: skills carry no version in this repository.
  The release version comes from the pull request title, and a `fix(project-conductor):` title gives
  the patch bump. (Decision policy: an assumption contradicted by the code, with an obvious fix inside
  scope; list in the PR.)
- Review mode `batch`, by the criteria above.
- Re-check: holds
- Batched review: 2 rounds, clean
- Batched review round 1 (reviewer: claude-opus-5-5, the session's model, as a separate read-only child; no run mark): high — the Claim read-back fix would break Release write 3's `attempt=null` check; fixed by keeping `null` there (`if . == null then . else floor end`) and adding a spec scenario. Lows fixed: plan Step 2 contradiction, placeholder order, line-position asserts.
- Batched review round 2 low, fixed: restart write 6 reads back through the Claim read-back, not the Restart facts; spec scenario, design and plan corrected, and a `2.0` Claim read-back test added.
- Apply: the whole-branch review found a fifth place that printed the raw Attempt, the Switch step's launch key in the apply message (`attempt 1.0` would break `task-run`'s run mark). Fixed in scope by a Switch facts fence and a spec scenario (decision policy: an assumption contradicted by the code, with an obvious fix inside scope).
- Apply: the restart and Switch fences are found in the test by markers other than the plan's, since the plan's markers matched two fences each.
- Apply, whole-branch review: 3 rounds; round 1 one high (Switch launch key) and lows, round 2 one low (a note inside the Stop reason template), round 3 clean.
- Head review: 1 round, reviewer claude-opus-5-5, clean. Its two lows fixed: the archived tasks.md lists the Switch fence task (2.4), and Stop's `<Attempt>` is taken from the Switch facts jq.

## Open Questions

None.
