## 1. Follow-up Status

- [x] 1.1 Rewrite the Status part of `modules/execution/skills/task-run/references/follow-up-github.md`: step 3 sets Phase and Area only, a last step sets Status Ready after the links and the key check, Backlog only for an unconfirmed condition; the "Order" list matches (evidence: skills validate and check:modules at bc6e6bcc)
- [x] 1.2 Run `node scripts/skills.mts validate`, `pnpm run check:modules` and `pnpm run check`; all pass (evidence: pnpm run check exit 0 at bc6e6bcc)

After the last task: when the apply-completed lifecycle action for `openspec/schemas/superspec/entrypoints/apply-completed.md` is configured, follow it; otherwise follow the `apply:` block of `openspec/schemas/superspec/schema.yaml`, write the receipt as its `artifacts[id=apply].instruction` says, then verify.
