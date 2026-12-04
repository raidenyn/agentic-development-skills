# Stop check

Steps after brainstorm name this file at their top, after the question boundary. Run it before anything
else in the step, the Review guard of `openspec/schemas/superspec/rules/review.md` included. When a stop
made in this session is cleared mid-step, run it at that point.

Before anything else, read this change's `brainstorm.md` (the archived one once archived): an entry
under "Decided without you" starting `Stopped:` without `, cleared` means report it and stop; one ending
in `, cleared` means check the fix it names once against its `<artifact>`, replace the entry with the
finding, the fix (none if the owner reverted it), the stray files and the owner's call, and go on.

When its `<artifact>` starts `batched review of` or `catch-up review of`, the stopped review was the
Batched or a catch-up review of `rules/review.md`, which stopped without a result line. Before you
replace the entry, so that an interrupted clear does not run the review again, replace
`Catch-up review: pending` with `Catch-up review: <rounds> rounds, <outcome>`, or add the
`Batched review: <rounds> rounds, <outcome>` line, as its Recording section says, and replace or add its
copy under "Decided without you"; leave a line that is already there.
`<rounds>` is the cap that review used, since a fix only runs after the cap (the run mark's
`reviewRounds`, else 5, as the Review rule takes it; the current cap if a changed run mark hides it).
`<outcome>` is `fixed after cap`, or `owner cleared` when no fix was kept (the owner reverted it, or a
`fix failed` stop left none). The Review guard then does not run that review again.
