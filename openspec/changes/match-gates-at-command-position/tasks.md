## 1. Masking module

- [ ] 1.1 Write failing unit tests in `src/hooked-rules/lib/mask.test.mts` for `maskCommand`: single, `$'…'` and double quotes (with `\"`, `\'`), `#` comments (only at word start, not `a#b`), heredocs `<<X`, `<<'X'`, `<<"X"`, `<<\X`, `<<-X` with tab-indented close, two heredocs on one line, a here-string `<<<`, `$(…)` and backticks kept inside double quotes and unquoted-delimiter heredocs and masked inside quoted-delimiter ones, nested `"$(echo 'x')"`, parenthesis counting in `"$( (a) ; git commit )"`, a stray `)` or backtick that pops nothing, `$((1<<2))` and `"$((1<<2))"` not opening a heredoc, `$(( (1+2)*3 ))` closing at its end, a quoted delimiter word kept unmasked, `${#x}` / `$#` / `a#b` not opening a comment, unterminated quote / substitution / heredoc, idempotence, and that output length and newlines always equal the input's
- [ ] 1.2 Implement `src/hooked-rules/lib/mask.mts` (types in `mask.types.mts` if any) as design D1's mode-stack scanner, one small function per mode, within Biome's complexity and length limits; make 1.1 pass

## 2. Matching on masked text

- [ ] 2.1 Add failing scenario tests in `tests/integrations/hooked-rules/delivery.test.mts` (next to the existing `decide`-level ones) for: heredoc and quoted-argument gate text not denied, grep pattern not delivering a `commands` rule, comment not denied, `echo "$(git commit -m x)"`, unquoted-heredoc `$(git commit …)` and `echo $((1<<2)); git commit -m x` denied, `echo 'pnpm run build'` not delivered, unterminated quote returning without error, and `git push # --dry-run` resolving the proof. Add the "Push only inside a heredoc" scenario through the handler path (`gatedHandler`), asserting no proof is resolved and fail-closed is not armed
- [ ] 2.2 In `src/hooked-rules/lib/deliver.mts`, mask the command inside `momentMatches`, `gateRules`, `requiredRules` and `gatePatterns` (design D2), which also covers `gatedCommand` in `handler.mts`; make 2.1 pass with existing tests unchanged

## 3. Shipped patterns and guide

- [ ] 3.1 Rewrite the `gates` in `.agents/hooked-rules/repo-commit-types.md`, the `gates` and `commands` in `.agents/hooked-rules/superspec-reminder.md`, and the `commands` in `.agents/hooked-rules/repo-harness-tools.md` with design D3's bounded command-position prefix (git global options including `-c key="…"` for the `git` patterns, optional `npx` / `pnpm exec` before `openspec`); copy the reminder byte-for-byte to `skills/superspec-setup/references/superspec-reminder.md`
- [ ] 3.2 Add integration tests in `tests/integrations/hooked-rules/delivery.test.mts` against this repository's rule files: `pnpm run check && git commit -m "fix: x"`, `git -C sub commit -m "fix: x"`, `git -c user.name="A B" commit -m "fix: x"` and `if git commit -m "fix: x"; then :; fi` denied, `git log --grep commit` and the #131 heredoc not denied; add every new shipped pattern to the existing no-blow-up test with `";a"` × 30000, `";a="` × 20000, `"("` × 60000 and `git ` plus 26 × `-c a=b`, `-c x="` and `-c x='`; add a byte-equality test of the two reminder copies to `tests/integrations/superspec-setup/reminder.test.mts`
- [ ] 3.3 In `skills/agent-harness-hooked-rules/SKILL.md`, change the example `gates` to the command-position form, add a "Match where the command runs" section (what is masked, the prefix, `bash -c` / `eval` / `ssh` arguments unseen), add commands inside a quoted argument to the "Paths that open before arming" push list, and correct the three statements design D3 names (the **Command** bullet, the `exempt` note on `git push # --dry-run`, and "A pattern matches anywhere in the command")

## 4. Release and checks

- [ ] 4.1 Bump `src/hooked-rules/tool.json` to 0.8.0, update the expected `'0.7.1'` in `tests/integrations/hooked-rules/cli.test.mts`, run `pnpm run harness:update`, and confirm the rebuilt `skills/agent-harness-hooked-rules/assets/` and `.agents/harness/` changed only by that
- [ ] 4.2 Run `node .agents/harness/hooked-rules/cli.mjs check`, `pointers --check`, `node scripts/skills.mts validate`, `claude plugin validate .` and `pnpm run check`; all pass

After the last task: write the receipt and verify as the `apply:` block of `openspec/schemas/superspec/schema.yaml` says.
