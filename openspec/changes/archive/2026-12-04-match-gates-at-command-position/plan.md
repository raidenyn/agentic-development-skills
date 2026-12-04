# Match Gates at Command Position Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Hooked-rule `gates`, `exempt` and `commands` regexes fire only on text that runs, and the shipped patterns match only at a command position (issue #131).

**Architecture:** A new pure module `maskCommand` blanks heredoc bodies, quoted-string contents and comments while keeping length, newlines, quotes, heredoc delimiter words and substitutions that run. `deliver.mts` masks inside every function that tests a rule regex. The shipped rule files get a bounded command-position prefix.

**Tech Stack:** strict TypeScript (erasable syntax) in `src/hooked-rules/`, Node built-in `node:test`, Biome, `pnpm`.

**Spec:** `openspec/changes/match-gates-at-command-position/specs/hooked-rules-delivery/spec.md`, with `design.md` (D1 scanner table and rules, D2 call sites, D3 exact regexes) in the same folder. Read both.

## Global Constraints

- Biome: no function over cognitive complexity 15 or 80 lines; never suppress or raise a limit.
- Source uses erasable syntax only; type-only declarations go in `*.types.mts`.
- Never edit `skills/*/assets/` or `.agents/harness/` by hand; `pnpm run build` / `pnpm run harness:update` write them.
- Integration tests import the built `.mjs` from `skills/agent-harness-hooked-rules/assets/`, so run `pnpm run build` before `pnpm run test:integration`.
- `hooked-rules` version becomes exactly `0.8.0`.
- `.agents/hooked-rules/superspec-reminder.md` and `skills/superspec-setup/references/superspec-reminder.md` stay byte-identical.
- Commits follow Conventional Commits (`feat(hooked-rules): …`, `test: …`, `docs: …`).

## Review Focus

1. A real command after a heredoc (`cat <<'EOF'\nx\nEOF\ngit commit -m y`) must still be gated: the closing-line detection must work, including `<<-` with tabs. Test in Task 1.
2. A command typed with Windows line endings (`\r\n`): a heredoc closing line `EOF\r` must still close. Test in Task 1 (treat a trailing `\r` as part of the line ending).
3. Text after a stray `)` or backtick must not be masked (`echo a) ; git commit`): the scanner must not pop a mode it never pushed. Test in Task 1.
4. Commands of 60 KB or more: `maskCommand` must stay linear (no string concatenation in a loop over characters; build an array and join once). Test in Task 1: 200 KB input under 100 ms.
5. A here-string with a quoted word (`cat <<< "git commit"`) must not open a heredoc and must mask its quoted word. Test in Task 1.

---

### Task 1: `maskCommand` module

**Files:**
- Create: `src/hooked-rules/lib/mask.mts`
- Create (only if a named type is needed): `src/hooked-rules/lib/mask.types.mts`
- Test: `src/hooked-rules/lib/mask.test.mts`

**Interfaces:**
- Produces: `export function maskCommand(command: string): string` — same length; newlines kept; masked characters become `' '`.

- [ ] **Step 1: Write the failing tests** in `mask.test.mts` with `node:test` and `node:assert/strict`. Use a helper `check(input, expected)` that also asserts `expected.length === input.length` and `maskCommand(expected) === expected` (idempotence). Cases, each `assert.equal(maskCommand(input), expected)`:
  - `echo 'git commit'` → `echo '          '`
  - `echo "a\"b"` → `echo "    "`; `echo $'a\'b'` → `echo $'    '`
  - `echo "$(git commit)"` → unchanged; `echo "x $(echo 'y') z"` → `echo "  $(echo ' ')  "`
  - `` echo "`git commit`" `` → unchanged
  - `echo "$( (a) ; git commit )"` → unchanged
  - `ls # git commit` → `ls ` followed by 12 spaces; `echo a#b ${#x} $#` → unchanged
  - `cat <<'EOF'\ngit commit\nEOF\ngit push` → `cat <<'EOF'\n          \nEOF\ngit push`
  - `cat <<EOF\n$(git commit) x\nEOF` → `cat <<EOF\n$(git commit)  \nEOF`
  - `cat <<"EOF"\n$(git commit)\nEOF` → body line all spaces
  - `cat <<\EOF\nx\nEOF` → body masked
  - `cat <<-EOF\n\tx\n\tEOF\ngit push` → body masked, `\tEOF` kept, `git push` kept
  - `a <<A; b <<B\n1\nA\n2\nB\ngit push` → lines `1` and `2` masked, `A`, `B`, `git push` kept
  - `cat <<'EOF'\r\nx\r\nEOF\r\ngit push` → `cat <<'EOF'\r\n \r\nEOF\r\ngit push` (the delimiter word ends at whitespace including `\r`; `\r` is kept like `\n`)
  - `` cat <<EOF\n`git commit`\nEOF `` → unchanged; `` cat <<'EOF'\n`git commit`\nEOF `` → the body line all spaces
  - `((x<<2)); git commit` → unchanged
  - `cat <<< "git commit"` → `cat <<< "          "`; `cat <<< git` → unchanged
  - `echo $((1<<2)); git commit` → unchanged; `echo "$((1<<2))"; git commit` → unchanged; `echo $(( (1+2)*3 )); git commit` → unchanged
  - `echo a) ; git commit` → unchanged; `` echo a` ; git commit `` → unchanged (a lone backtick opens a substitution, which is kept text)
  - unterminated: `echo "git commit` → `echo "` + spaces; `cat <<EOF\ngit commit` → body masked to end; `echo $(git commit` → unchanged (substitution is kept text)
  - `''`, `""`, empty string → unchanged
  - performance: `'"a" '.repeat(50000)` masks in under 100 ms

- [ ] **Step 2: Run to verify they fail**

Run: `node --disable-warning=ExperimentalWarning --import ./tests/support/unit-preload.mts --test src/hooked-rules/lib/mask.test.mts`
Expected: FAIL, cannot find module `./mask.mts`.

- [ ] **Step 3: Implement `maskCommand(command: string): string`** in `mask.mts` per design D1: an index-walking scanner over a `string[]` output (copy of the input characters), a mode stack whose entries are `plain` (with a parenthesis depth and the closer it waits for: `)`, `` ` `` or none for the root), `double`, `arith` (with depth), and a queue of pending heredocs `{ delimiter: string; stripTabs: boolean; literal: boolean }` drained at each newline outside quotes. One function per mode (`stepPlain`, `stepDouble`, `stepSingle`, `stepAnsi`, `stepComment`, `readHeredocWord`, `maskHeredocBodies`), each returning the next index. Heredoc bodies with `literal: false` are scanned by the double-mode rules without treating `"` as a closer. `#` opens a comment only when the previous character is absent, whitespace, one of `;&|()<>`, or a newline. A trailing `\r` before `\n` is not part of a heredoc line's text. `((` at word start in plain mode opens arithmetic like `$((`. An unterminated substitution, backtick or arithmetic stays unmasked; an unterminated quote or heredoc masks to the end.

- [ ] **Step 4: Run to verify they pass**

Run: same command as Step 2. Expected: PASS. Then `pnpm exec biome check src/hooked-rules/lib/mask.mts src/hooked-rules/lib/mask.test.mts` — no errors.

- [ ] **Step 5: Build and commit** (`pnpm run build` first, so `build:check` and the verify hook stay green)

```bash
pnpm run build
git add src/hooked-rules/lib/mask.mts src/hooked-rules/lib/mask.test.mts skills/agent-harness-hooked-rules/assets
git commit -m "feat(hooked-rules): add a shell command mask for rule matching"
```

### Task 2: Match rule regexes on the masked command

**Files:**
- Modify: `src/hooked-rules/lib/deliver.mts` (`requiredRules`, `gatePatterns`, `momentMatches`, `gateRules`)
- Test: `tests/integrations/hooked-rules/delivery.test.mts`

**Interfaces:**
- Consumes: `maskCommand` from Task 1 (`import { maskCommand } from './mask.mts'`).
- Produces: no new exports; `requiredRules(rules, command)` and the rest keep their signatures and mask internally.

- [ ] **Step 1: Write the failing tests** in `delivery.test.mts`, using its `ruleOf`, `decide`, `empty`, `shellBefore`, `shellAfter`, `COMMIT_FILE`, `BUILD_FILE`, `gatedHandler`, `call`, `repo` helpers:
  - `a gate in a heredoc body is not denied`: commit rule; `decide` on `python3 - <<'EOF'\nprint("run git log -S X to find the commit")\nEOF` → `result === null`, no ledger entry.
  - `a gate in a quoted argument is not denied`: `echo "git log, then pick a commit"` → `null`, no entry.
  - `a gate in a comment is not denied`: `ls # then git commit` → `null`.
  - `a substitution in double quotes is still gated`: `echo "$(git commit -m x)"` → `{ deny: 'Commit types.' }`.
  - `an unquoted heredoc substitution is still gated`: `cat <<EOF\n$(git commit -m x)\nEOF` → deny.
  - `an arithmetic shift opens no heredoc`: `echo $((1<<2)); git commit -m x` and `echo "$((1<<2))"; git commit -m x` → deny.
  - `an unterminated quote does not throw`: `echo "git commit` → `null`.
  - `a commands pattern in a grep pattern delivers nothing`: rule `commands: ["\\bopenspec\\s+instructions\\b"]`, `shellAfter("grep -n 'openspec instructions' README.md")` → `result === null`.
  - `a quoted build command delivers nothing`: `BUILD_FILE` rule, `shellAfter("echo 'pnpm run build'")` → `null`.
  - `exempt text in a comment does not exempt`: `requiredRules([pushRule with exempt --dry-run], 'git push # --dry-run')` returns the rule; and through the handler, `call(gatedHandler([that rule]), r, shellBefore('git push # --dry-run'), { proof: spy })`, with `spy` returning `null` (a pass), returns `null` and calls the spy once with `'verify-pass'`.
  - `a push only inside a heredoc resolves no proof` (async, handler path): `call(gatedHandler([pushRule()]), r, shellBefore("cat <<'EOF'\ngit push\nEOF"), { failClosed: arm, proof: spy })` → result `null`, proof spy never called, `arm` never called.

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm run build && node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test tests/integrations/hooked-rules/delivery.test.mts`
Expected: the new "not denied"/"delivers nothing"/"no proof" tests FAIL; the "still gated" ones may already pass.

- [ ] **Step 3: Mask in `deliver.mts`**: in `requiredRules` and `gatePatterns`, call `segments(maskCommand(command))`; in `gateRules`, test against `maskCommand(command)`; in `momentMatches`, pass `maskCommand(event.command)` as `command` to `toolMatches` when the event is a shell call. Update the comment above `segments` to say it splits the masked command.

- [ ] **Step 4: Run to verify they pass**

Run: same as Step 2. Expected: all tests PASS, including every pre-existing one. Then `pnpm run test:unit`.

- [ ] **Step 5: Commit**

```bash
git add src/hooked-rules/lib/deliver.mts tests/integrations/hooked-rules/delivery.test.mts skills/agent-harness-hooked-rules/assets
git commit -m "feat(hooked-rules): match gates and commands on the masked command"
```

### Task 3: Command-position patterns in the shipped rules

**Files:**
- Modify: `.agents/hooked-rules/repo-commit-types.md`, `.agents/hooked-rules/superspec-reminder.md`, `.agents/hooked-rules/repo-harness-tools.md` (frontmatter only)
- Modify: `skills/superspec-setup/references/superspec-reminder.md` (copy of the repo reminder)
- Test: `tests/integrations/hooked-rules/delivery.test.mts`, `tests/integrations/superspec-setup/reminder.test.mts`

**Interfaces:**
- Consumes: the masked matching from Task 2.
- Produces: rule patterns built from design D3's prefix `P` and git group `G` (`G` is D3's git regex without its trailing `\s+commit\b`). Copy them verbatim from design.md and convert to file form: double every backslash and write every `"` as `\"`, as `repo-search-first.md` does:
  - commit-types `gates`: `P G\s+commit\b` and `P gh\s+pr\s+(?:create|edit)\b`
  - reminder `gates`: `P gh\s+pr\s+(?:create|ready)\b`; `commands`: `P G\s+push\b` and `P (?:(?:npx|pnpm\s+exec)\s+)?openspec\s+instructions\b`
  - harness-tools `commands`: `P pnpm\s+(?:run\s+)?(?:build|harness:update)(?=\s|$)`

- [ ] **Step 1: Write the failing tests.** In `delivery.test.mts`, add `const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')` and `const repoRule = (name: string) => loadRules(ROOT, { stops: installedStops(ROOT) }).rules.find((rule: any) => rule.name === name)` (the pattern the tests near line 1611 use; a bare `parseRule` rejects the reminder's `stops`), and:
  - `the repo commit gate denies at a command position`: for each of `pnpm run check && git commit -m "fix: x"`, `git -C sub commit -m "fix: x"`, `git -c user.name="A B" commit -m "fix: x"`, `if git commit -m "fix: x"; then :; fi`, `(git commit -m x)` → `decide([repoRule('repo-commit-types.md')], empty(), shellBefore(c)).result` has `deny`.
  - `the repo commit gate ignores mentions`: `git log --grep commit`, the #131 heredoc, `echo "git log, then pick a commit"` → `null`.
  - `the repo reminder delivers at a command position only`: `shellAfter('openspec instructions apply --change x')` and `shellAfter('npx openspec instructions apply')` deliver; `shellAfter("grep -n 'openspec instructions' README.md")` and `shellAfter('git log --grep push')` do not.
  - Add `shipped patterns have no backtracking blow-up`: for every `gates` and `commands` pattern of the three repo rule files, call `pattern.regex.test(raw)` directly (not through `requiredRules`, which masks first) on `';a'.repeat(30000)`, `';a='.repeat(20000)`, `'('.repeat(60000)`, and `git ` + `'-c a=b '`, `'-c x=" '`, `"-c x=' "` each repeated 26 times + `status`; each under 100 ms and not matching.
  - In `reminder.test.mts`: `the reminder template matches this repository's copy` — `assert.equal(readFileSync(REMINDER, 'utf8'), readFileSync(join(ROOT, RULE), 'utf8'))`.

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm run build && node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test tests/integrations/hooked-rules/delivery.test.mts tests/integrations/superspec-setup/reminder.test.mts`
Expected: the `git log --grep commit` and `git log --grep push` cases FAIL; the rest may pass.

- [ ] **Step 3: Rewrite the frontmatter patterns** in the three repo rule files as listed under Interfaces, then `cp .agents/hooked-rules/superspec-reminder.md skills/superspec-setup/references/superspec-reminder.md`. Leave the bodies and `pointer` lines unchanged.

- [ ] **Step 4: Run to verify they pass**

Run: same as Step 2, then `node .agents/harness/hooked-rules/cli.mjs check` and `node .agents/harness/hooked-rules/cli.mjs pointers --check`. Expected: all PASS; if `pointers --check` reports a stale block, run `pointers` (without `--check`) and re-check.

- [ ] **Step 5: Commit**

```bash
git add .agents/hooked-rules skills/superspec-setup/references/superspec-reminder.md tests/integrations AGENTS.md
git commit -m "fix(hooked-rules): anchor shipped rule patterns at a command position"
```

### Task 4: Authoring guide in the hooked-rules skill

**Files:**
- Modify: `skills/agent-harness-hooked-rules/SKILL.md`

- [ ] **Step 1: Edit the skill.**
  - Example rule (`gates:` line near line 48): replace it with the commit-types gate from Task 3, in file form.
  - **Command** bullet (near line 101): "A command regex matches anywhere in the masked command (see Match where the command runs), after a successful call only."
  - `exempt` bullet (near line 139): replace the `git push # --dry-run` sentence with: masking removes comments and quoted text first, so `git push # --dry-run` is not exempt.
  - Patterns list (near line 292): "A pattern matches anywhere in the masked command; there is no implicit anchor."
  - New section "Match where the command runs" after the patterns list: what is masked (heredoc bodies, quoted-string contents, `#` comments) and what stays (`$(…)` and backticks in double quotes and unquoted heredocs, heredoc delimiter words); the prefix `P` from design D3 in file form with a one-line explanation; known misses: `bash -c`, `eval` and `ssh` arguments, and `-C` / `-c` values with a quote mid-word.
  - "Paths that open before arming" push list: add "commands inside a quoted argument such as `bash -c`, `eval` or `ssh`".

- [ ] **Step 2: Verify**

Run: `node scripts/skills.mts validate && wc -l skills/agent-harness-hooked-rules/SKILL.md`
Expected: validate passes; the file stays under about 500 lines.

- [ ] **Step 3: Commit**

```bash
git add skills/agent-harness-hooked-rules/SKILL.md
git commit -m "docs(agent-harness-hooked-rules): explain masking and command-position patterns"
```

### Task 5: Version, rebuild and full checks

**Files:**
- Modify: `src/hooked-rules/tool.json` (`"version": "0.8.0"`)
- Modify: `tests/integrations/hooked-rules/cli.test.mts` (every `0.7.1`, quoted or in a test title, → `0.8.0`)
- Generated: `skills/agent-harness-hooked-rules/assets/`, `.agents/harness/`, the harness lock

- [ ] **Step 1: Bump and rebuild**

Run: edit both files, then `pnpm run harness:update`.
Expected: `git status` shows only the version, the rebuilt assets, `.agents/harness/` and the lock changed by this step.

- [ ] **Step 2: Full checks**

Run: `node .agents/harness/hooked-rules/cli.mjs check && node .agents/harness/hooked-rules/cli.mjs pointers --check && node scripts/skills.mts validate && claude plugin validate . && pnpm run check`
Expected: all pass.

- [ ] **Step 3: Commit**

```bash
git add -A src/hooked-rules/tool.json tests/integrations/hooked-rules/cli.test.mts skills/agent-harness-hooked-rules/assets .agents/harness
git commit -m "chore(hooked-rules): release 0.8.0"
```

### Task 6: Receipt and verify

- [ ] **Step 1:** After the last task, write the receipt and verify as the `apply:` block of `openspec/schemas/superspec/schema.yaml` says (run `openspec instructions apply --change match-gates-at-command-position` and follow it).
