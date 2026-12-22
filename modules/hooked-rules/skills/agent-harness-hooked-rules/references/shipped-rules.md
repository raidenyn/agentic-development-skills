# Shipped rules

The `hooked-rules` tool ships ready-made rules, so a repository does not copy them. A repository enables the ones it
wants with the `rules` key of `hooked-rules` in `.agents/harness.json` (names without `.md`):

```json
"hooked-rules": {"rules": ["push-verified", "conductor-run"], "stops": ["conductor-phase-open"]}
```

A shipped rule is parsed like a repository rule, and the installed tool delivers it from its own files, so
`update` brings a changed rule along. A repository file `.agents/hooked-rules/<name>.md` with the same file
name wins over the shipped rule, which is how a repository gives its own text. A name the installed tool
does not ship is an error, and so is a rule that names a stop the settings do not switch on in `stops`.
`pointers` lists a shipped rule with its installed path.

| Rule                 | What it does                                                                                                                            | What it needs                                         |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| `commit-types`       | Brings the Conventional Commits form and types to the model at `openspec-apply-change` and before `git commit` or `gh pr create`/`edit` | the `commits` tool, which checks the message          |
| `push-verified`      | Denies `git push` until verify passed for the current tree                                                                              | the verify gate                                       |
| `search-first`       | Points to `repo-search` before `grep`/`rg` for where/why questions, and is delivered at the planning and apply skills                   | a `repo-search` command                               |
| `harness-read-only`  | Denies an edit of `.agents/harness/` and says how the folder may change                                                                 | nothing; on OpenCode, hook-runtime 0.11.0 for `patch` |
| `superspec-finalize` | Reminds the model to reread the apply instruction after the last task and blocks a turn end before finalize                             | Superspec; stop `superspec-finalize-pending`          |
| `conductor-run`      | Asks for the phase hand-off before a conductor run's turn ends                                                                          | the project conductor; stop `conductor-phase-open`    |
| `head-review-ready`  | Denies marking a pull request ready or merging it without a `Head review:` line that covers the head                                    | the `head-review` proof                               |
