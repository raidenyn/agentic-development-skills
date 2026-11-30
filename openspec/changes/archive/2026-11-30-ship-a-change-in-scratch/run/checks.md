# Required-check history

The required check is the `test` job of `.github/workflows/ci.yml` on `main`. It runs `npm ci`,
`npm test`, the PR-only changelog check and a settle step. The changelog step fails until the pull
request's entry ends with `(#<number>)`.

## PR #2 — the recorded run

| Head | Run | Result | Detail |
|---|---|---|---|
| `66a628c` (archive commit, no changelog entry) | [46453946148](https://github.com/raidenyn-shadow/superspec-ship-proof/actions/runs/46453946148) | **failure** | `CHANGELOG.md: add a line under ## Unreleased ending with (#2) for this pull request.` |
| `f7f452b` (after `1e3b5a2 docs: add changelog entry for #2`) | [46454004295](https://github.com/raidenyn-shadow/superspec-ship-proof/actions/runs/46454004295) | success | `test` passed in 8 s at 15:45:46; ready at 15:45:57 |

Local verify (`npm test`, 12/12) passed both before and after the fix; the failure was only visible in
CI, which is exactly the criterion's point.

## PR #3 — the smaller-library repeat

| Head | Run | Result | Detail |
|---|---|---|---|
| `1383e00` (archive commit, no changelog entry) | [46456592180](https://github.com/raidenyn-shadow/superspec-ship-proof/actions/runs/46456592180) | **failure** | same changelog message, for `(#3)` |
| `d2dc8c2` (after `2c2a4e2 docs: add changelog entry for #3`) | [46456626822](https://github.com/raidenyn-shadow/superspec-ship-proof/actions/runs/46456626822) | success | `test` passed at 16:00:34; ready at 16:02:04 |

The PR #1 rehearsal had the same shape (`5a808cbc` failed, `bdaa39f` passed) before it merged and was
reverted; it is not part of the recorded run.

## The first push, precisely

The schema pushes the feature branch before `gh pr create`, so the first `pull_request` check run
starts at PR creation. Both recorded runs failed that first run and passed the next one after a
changelog-only commit. That is the "first push fails the required check" criterion as the check history
proves it.


## PR #4 — the draft-comment confirmation

| Head | Run | Result | Detail |
|---|---|---|---|
| `c7d7a57` (initial draft) | [46461894414](https://github.com/raidenyn-shadow/superspec-ship-proof/actions/runs/46461894414) | **failure** | the changelog entry lacks `(#4)` |
| `2896b63` (changelog commit) | [46461935274](https://github.com/raidenyn-shadow/superspec-ship-proof/actions/runs/46461935274) | success | check passed at 16:26:38 |
| `df3fba9` (the owner's comment fix) | [46463086109](https://github.com/raidenyn-shadow/superspec-ship-proof/actions/runs/46463086109) | success | passed at 16:37:44, after the 5-minute settle; ready at 16:38:18 |
