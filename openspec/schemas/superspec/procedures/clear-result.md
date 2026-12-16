# Cleared review result line

When the cleared entry's `<artifact>` starts `batched review of` or `catch-up review of`, replace `Catch-up review: pending` in the Review mode entry with `Catch-up review: <rounds> rounds, <outcome>`, or add the `Batched review: <rounds> rounds, <outcome>` line there, and replace or add its copy under "Decided without you"; leave a line that is already there.

`<rounds>` is the cap that review used: the run mark's `reviewRounds`, else 5, or the current cap if a changed run mark hides it. `<outcome>` is `fixed after cap`, or `owner cleared` when no fix was kept, and always `owner cleared` for an `open after check` entry. The Review guard then does not run that review again.

The [records reference](../references/records.md) gives the line grammar.
