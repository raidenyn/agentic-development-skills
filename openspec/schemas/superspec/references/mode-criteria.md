# Review mode criteria and override

The mode is `batch` only when every criterion below holds. A criterion that fails, or that you cannot settle, makes it `per-artifact`.

1. **Scope**: 2 or fewer capabilities touched, new or modified.
2. **No breaking spec change**: no REMOVED or RENAMED requirement, and no incompatible change of behaviour existing users rely on.
3. **No migration**: no data, config or install migration, and no rollback plan needed.
4. **Small work**: 8 or fewer `- [ ]` checkboxes in `tasks.md`; at brainstorm, the number you expect.
5. **No sensitive area**: nothing touching security, permissions, money, data loss or irreversible actions, and nothing a row of `openspec/decision-policy.md` marks Ask or Stop. Only rows whose situation describes the change's planned work count: rows that start "In a conductor run:", rows about pull request comments and the catch-all row ("No row fits") do not count. Without a readable policy, only the named areas apply.

**Owner override.** When the change's task file, or the owner unprompted during brainstorm, names `batch` or `per-artifact` for review, that mode wins over the criteria in either direction. Record it as `Source: owner (task file)` or `Source: owner (brainstorm)`. The Re-check does not change it. Never set an override yourself.
