## 1. Parked line

- [x] 1.1 Add tests to `tests/integrations/project-conductor/parked.test.mts` for a line without the final full stop and for a line without a reason; see the first fail
- [x] 1.2 Accept the line with or without the full stop in `parked.jq`, and say so in `run-github.md` › Parked and the conductor's `SKILL.md`
- [x] 1.3 Reword Park in `ask-owner-github.md`: the whole line with its full stop, with two example lines

## 2. Auto-merge in care

- [x] 2.1 Add `tests/integrations/task-run/care-auto-merge.test.mts`, which runs the fence of `care-github.md` with a `gh` stub; see it fail
- [x] 2.2 Replace the "Ready" rule in `care-github.md` with the auto-merge rule of design D2 and D3, make the check come first in the items, in both bullets of route 4 and in `SKILL.md` › Apply (design D2, Resume routes), and add the notes to the ADR

## 3. Checks

- [ ] 3.1 `node scripts/skills.mts validate`, `claude plugin validate .` and `pnpm run check` pass

After the last task: write the receipt and verify as the `apply:` block of `openspec/schemas/superspec/schema.yaml` says.
