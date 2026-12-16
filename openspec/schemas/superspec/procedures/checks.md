# Verification checks

Run all five checks, recording them with the template:

1. **Structural validation**: run `openspec validate --all --json` at the apply worktree top level; all items `"valid": true`; record summary and failing id/issues; else FAIL.
2. **Task completion**: every `tasks.md` box is `- [x]`; record why any `- [ ]` remains; unchecked blocks finalize.
3. **Delta spec sync state**: compare each `openspec/changes/<name>/specs/` capability with `openspec/specs/<capability>/spec.md`; record ✓ synced, ✗ needs sync (list capabilities), N/A.
4. **Design/specs coherence**: spot-check `design.md` decisions against `specs/` requirements; record drift as a non-blocking warning.
5. **Implementation signal**: all code committed (no unstaged files); `apply.md`, `verify.md`, `tasks.md`, `brainstorm.md` exempt; cite the commit range.

Complete the final checked-tree comparison and Overall Decision before committing `verify.md`, `apply.md`, `tasks.md` and changed `brainstorm.md`; verify commits no code.

If `openspec-verify-change` is unavailable, follow the [missing-skill fallback](verify-fallback.md); stop if missing.
