## 1. Find what refreshes the cached catalog

- [x] 1.1 Record the baseline in `evidence/opencode-refresh.md`: `opencode --version`, the background service's version, `opencode debug paths`, every real `~/.cache/opencode/skills/*/*/.opencode-version` with its mtime, `ls -la ~/.config/opencode`, and the live `opencode/index.json` version; set up the scratch `XDG_*` folders seeded with a stale copy of the catalog (design Decisions 1-2)
- [x] 1.2 Try each trigger on a private `opencode serve --hostname=127.0.0.1 --port=<free>` server against the scratch cache, re-staling before each: server started from a scratch folder with a port-check readiness probe, clients run from that folder and naming folders by `location[directory]`, then: start with no folder, reload with no folder, first open of `p1`, reload with `p1` open, first open of `p2`, repeated open of `p1` (after confirming `p1` stays booted), restart then first open (re-staled between the two reads if the first moved); a reload with `p1` open may re-boot `p1` only, any other unexpected boot makes the trigger inconclusive; poll each read for 30 s with a control read after each re-stale; every `opencode api`/`reload` carries `--server`; record each command, `.opencode-version` before and after, and the `location services booted`, `location services reloaded` and `failed to refresh skill` log lines (Decision 3; fall back to a removed catalog folder if a rewritten marker is never refetched)
- [x] 1.3 Quote the background-service log lines of the 2026-12-09 reloads and the 11:37 refresh (Decision 4); compare every real `.opencode-version` with its mtime and `ls -la ~/.config/opencode` with the baseline to show nothing shared changed; write the finding (which triggers refresh, which do not, server mode, staleness method) at the top of the evidence file; if no trigger refreshes without changing OpenCode, stop and report as the task's "If it does not fit" says

## 2. Correct the README

- [ ] 2.1 Replace the sentence in "### OpenCode (updates automatically)" of `README.md` with what the evidence shows, and add one check: a sentence that also points to `opencode debug paths` for another cache folder, then the two-line code block `cd ~/.cache/opencode/skills` / `grep . */task-run/.opencode-version` (Decision 5; spec `skill-distribution-catalogs`)

## 3. Checks

- [ ] 3.1 Run `pnpm run check`, `node scripts/skills.mts validate` and `claude plugin validate .`; all pass
- [ ] 3.2 Push the branch and, on a physical iPhone from the home devices, open the README's OpenCode section of the pushed branch in the GitHub app; save a screenshot showing the new text and the check command without cut-off text into the change's `evidence/`, shortening the text and retaking it if anything is cut off, before the pull request is opened (park by `task-run` if no iPhone can be reached)

After the last task: write the receipt and verify as the `apply:` block of `openspec/schemas/superspec/schema.yaml` says.
