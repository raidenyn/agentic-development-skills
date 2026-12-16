# Stop check

Steps after brainstorm name this file at their top, after the question boundary. Run it before anything
else in the step, the Review guard of `openspec/schemas/superspec/rules/review.md` included. When a stop
made in this session is cleared mid-step, run it at that point.

Before anything else, read this change's `brainstorm.md` (the archived one once archived): an entry
under "Decided without you" starting `Stopped:` without `, cleared` means report it and stop; one ending
in `, cleared` means check the fix it names once against its `<artifact>`, replace the entry with the
finding, the fix (none if the owner reverted it), the stray files and the owner's call, and go on.
Its `, cleared` half applies to a stray-write or `fix failed` entry (an uncleared entry of any reason
stops); when the entry has a stop list the check round (step 7 of the Review rule) runs between the
check of the fix and the replacement of the entry, as below.

An uncleared `Stopped:` entry wins over a cleared one: report it and stop, without running the cleared
one's check again. When a check round after a clear has stopped with a newer entry and that one is
cleared too, process only the newer cleared entry; an older cleared entry still there is finished as its
record without running its check again.

For a cleared stray-write or `fix failed` entry with a stop list (the block directly before it, which
names the reviewer in use; step 8 of the Review rule), after the one check of the fix, run that review's
check round (step 7 of the Review rule) from the stop list, on the reviewer the stop list records as in
use, with the Planning inputs of the stopped step (for a batched or catch-up review, those of that
review), the list's findings and fixes, and the owner's call: what of the reviewer's fix the owner kept
and which findings the owner left open. Then:

- With no critical or high finding, in one edit list as step 7 says, put `check round: clean` in place of the stop list's "awaiting the owner" marks and write the batched or catch-up result line when there is
  one; then replace the entry and go on. Listings written here are replaced or added, never added twice,
  so that a re-run after an interruption does not repeat them.
- A cleared stray-write or `fix failed` entry whose stop list already carries `check round: clean` in place of its "awaiting the owner" marks, or whose batched or catch-up result line is already written,
  had a clean check round before an interruption: do not run it again; replace the entry and go on.
- With a critical or high finding, in one edit call replace the entry with its record (the finding, the
  fix, the stray files and the owner's call), put the stop list entries' owner's call in place of their
  "awaiting the owner" mark, and add the new stop's list (the check round's critical and high findings
  and the reviewer in use, awaiting the owner) followed by
  `Stopped: open after check <findings> in <artifact>`, `<artifact>` as the Planning inputs' Stop record
  says (for a batched or catch-up review, `batched review of <files>` or `catch-up review of <files>`,
  `<files>` being the planning files the check round's findings name, else those under review); if one
  call is not possible, add the new list and entry first.
  Write no result line, report the new entry to the owner and stop.
- If the check round fails for good (step 3 of the Review rule), leave the entry as it is; the check
  round runs again on resume.

A cleared `open after check` entry runs no check round: replace the entry with the findings, any change
the owner made and the owner's call, and go on; a batched or catch-up review gets
`<cap> rounds, owner cleared` as its result line (below).

Whenever you resolve a `Stopped:` entry, an `open after check` one included, the same edit replaces the
"awaiting the owner" mark of each entry of that stop's list with the owner's call or the check's result
(after a clean check on a stray-write or `fix failed` clear, the earlier edit of the bullet above does
this, before the entry is replaced).

A stray-write or `fix failed` entry with no stop list, written before this rule, is cleared as before it,
with no check round: check the fix once, write the result line as below, replace the entry, list
`Cleared stop without a stop list: no check round` under "Decided without you", and go on.

When its `<artifact>` starts `batched review of` or `catch-up review of`, the stopped review was the
Batched or a catch-up review of `rules/review.md`, which stopped without a result line. Unless a check
round stopped again, before you replace the entry, so that an interrupted clear does not run the review
again, replace `Catch-up review: pending` with `Catch-up review: <rounds> rounds, <outcome>`, or add the
`Batched review: <rounds> rounds, <outcome>` line, as its Recording section says, and replace or add its
copy under "Decided without you"; leave a line that is already there.
`<rounds>` is `<cap>`, the cap that review used, since it only stops after the cap (the run mark's
`reviewRounds`, else 5, as the Review rule takes it; the current cap if a changed run mark hides it).
`<outcome>` is `fixed after cap`, or `owner cleared` when no fix was kept (the owner reverted it, or a
`fix failed` stop left none), and always `owner cleared` for an `open after check` entry. The Review
guard then does not run that review again.
