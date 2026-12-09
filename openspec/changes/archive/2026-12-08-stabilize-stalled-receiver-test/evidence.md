# Evidence

One `##` section per item, each with the command and its real output.

## A single run of the rewritten test

```bash
node --import ./tests/support/isolate-home.mts --test --test-name-pattern 'three-file patch' tests/integrations/verify-gate/telemetry.test.mts
```

```text
✔ opencode: a three-file patch runs all three with a stalled receiver (2212.399903ms)
ℹ tests 1
ℹ suites 0
ℹ pass 1
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 2593.628381
```

## 10 passes with every core busy

`node -p 'os.availableParallelism()'` on this machine prints `6`. The loop is the
second command of the "Timing tests" README section, one busy process per core:

```bash
(
  trap 'kill $(jobs -p)' EXIT
  dir=tests/integrations/verify-gate
  n=$(node -p \
    'os.availableParallelism()')
  echo "availableParallelism=$n"
  for i in $(seq "$n"); do
    node -e 'for(;;);' &
  done
  for i in $(seq 10); do
    node --import \
      ./tests/support/isolate-home.mts \
      --test --test-name-pattern \
      'three-file patch' \
      "$dir/telemetry.test.mts" \
      || exit 1
  done
)
```

Exit status `0`. Result lines:

```text
availableParallelism=6
ℹ tests 1
ℹ pass 1
ℹ fail 0
ℹ tests 1
ℹ pass 1
ℹ fail 0
ℹ tests 1
ℹ pass 1
ℹ fail 0
ℹ tests 1
ℹ pass 1
ℹ fail 0
ℹ tests 1
ℹ pass 1
ℹ fail 0
ℹ tests 1
ℹ pass 1
ℹ fail 0
ℹ tests 1
ℹ pass 1
ℹ fail 0
ℹ tests 1
ℹ pass 1
ℹ fail 0
ℹ tests 1
ℹ pass 1
ℹ fail 0
ℹ tests 1
ℹ pass 1
ℹ fail 0
```

## 10 passes with four busy processes per core

Same loop with `seq "$((n * 4))"`, to show the margin of the 1 s report budget:

```bash
(
  trap 'kill $(jobs -p)' EXIT
  dir=tests/integrations/verify-gate
  n=$(node -p \
    'os.availableParallelism()')
  echo "availableParallelism=$n, busy=$((n * 4))"
  for i in $(seq "$((n * 4))"); do
    node -e 'for(;;);' &
  done
  for i in $(seq 10); do
    node --import \
      ./tests/support/isolate-home.mts \
      --test --test-name-pattern \
      'three-file patch' \
      "$dir/telemetry.test.mts" \
      || exit 1
  done
)
```

Exit status `0`. Result lines:

```text
availableParallelism=6, busy=24
ℹ tests 1
ℹ pass 1
ℹ fail 0
ℹ tests 1
ℹ pass 1
ℹ fail 0
ℹ tests 1
ℹ pass 1
ℹ fail 0
ℹ tests 1
ℹ pass 1
ℹ fail 0
ℹ tests 1
ℹ pass 1
ℹ fail 0
ℹ tests 1
ℹ pass 1
ℹ fail 0
ℹ tests 1
ℹ pass 1
ℹ fail 0
ℹ tests 1
ℹ pass 1
ℹ fail 0
ℹ tests 1
ℹ pass 1
ℹ fail 0
ℹ tests 1
ℹ pass 1
ℹ fail 0
```

After both loops, `pgrep -f '^node -e for'` prints nothing.

## A file that is not run: temporary change and failing output

The temporary change added `editFiles: ['a.txt', 'b.txt']` to the test's `setConfig`
call, so the gate skipped `c.txt`. Run of the single-test command:

```bash
node --import ./tests/support/isolate-home.mts --test --test-name-pattern 'three-file patch' tests/integrations/verify-gate/telemetry.test.mts
```

Exit status `1`. Failing output:

```text
✖ failing tests:

test at tests/integrations/verify-gate/telemetry.test.mts:603:1
✖ opencode: a three-file patch runs all three with a stalled receiver (1410.297633ms)
  AssertionError [ERR_ASSERTION]: all three files were run
  + actual - expected

    [
      'a.txt',
      'b.txt',
  -   'c.txt'
    ]
```

The change was reverted; `git diff` then showed only the test rewrite.

## A different context text: temporary change and failing output

The temporary change rewrote the script before the second patch so that it printed
`other $VERIFY_FILE` instead of `checked $VERIFY_FILE`, still appending to `runs`.
Run of the single-test command:

```bash
node --import ./tests/support/isolate-home.mts --test --test-name-pattern 'three-file patch' tests/integrations/verify-gate/telemetry.test.mts
```

Exit status `1`. Failing output:

```text
✖ failing tests:

test at tests/integrations/verify-gate/telemetry.test.mts:603:1
✖ opencode: a three-file patch runs all three with a stalled receiver (2283.933543ms)
  AssertionError [ERR_ASSERTION]: the context text is unchanged
  + actual - expected

    'verify: sh /tmp/agent-harness-wrt8bS/.git/record.sh passed after the edit of a.txt:\n' +
      '\n' +
  +   'checked a.txt\n' +
  -   'other a.txt\n' +
```

The change was reverted, and the single-test command passed again.

## The first README command: the whole file

Extracted from the README's code block and run unchanged with `bash` from the repository root
(re-run after the review fix; this block did not change):

```bash
dir=tests/integrations/verify-gate
node --import \
  ./tests/support/isolate-home.mts \
  --test "$dir/telemetry.test.mts"
```

Exit status `0`. Summary:

```text
ℹ tests 18
ℹ pass 18
ℹ fail 0
ℹ duration_ms 61287.44102
```

## The second README command: 10 repeats under load

Extracted from the README's code block and run unchanged with `bash` (re-run after the
review fix: the trap no longer uses `jobs -p`, which prints bare pids only in bash; it
sends the pids collected from `$!` through `xargs`, which splits them in bash and zsh
alike):

```bash
(
  pids=
  trap 'echo "$pids" | xargs kill' EXIT
  dir=tests/integrations/verify-gate
  n=$(node -p \
    'os.availableParallelism()')
  for i in $(seq "$n"); do
    node -e 'for(;;);' &
    pids="$pids $!"
  done
  for i in $(seq 10); do
    node --import \
      ./tests/support/isolate-home.mts \
      --test --test-name-pattern \
      'three-file patch' \
      "$dir/telemetry.test.mts" \
      || exit 1
  done
)
```

Exit status `0`, with ten passes:

```text
ℹ tests 1
ℹ pass 1
ℹ fail 0
ℹ duration_ms 3477.930538
ℹ tests 1
ℹ pass 1
ℹ fail 0
ℹ duration_ms 3744.072101
ℹ tests 1
ℹ pass 1
ℹ fail 0
ℹ duration_ms 3127.641593
```

(The complete log has ten `ℹ pass 1` and ten `ℹ fail 0` lines.) After the run,
`pgrep -f '^node -e for'` prints nothing.

## The loop clears busy processes on failure and interrupt

A copy of the second block with `exit 1` in place of the `node --import …` command
exits `1`; `pgrep -f '^node -e for'` prints nothing afterward.

```text
fail-copy EXIT 1
no busy processes left after failure
```

`timeout -s INT 10 bash /tmp/opencode/readme-block-2.sh` exits `124` (interrupted
while a run was in progress); `pgrep -f '^node -e for'` prints nothing afterward.

```text
interrupt EXIT 124
no busy processes left after interrupt
```

`timeout` signals only bash, so that run does not model Ctrl-C. A second interrupt
run models it, by giving the block its own process group with `setsid` and signalling
the group, as a terminal does:

```bash
setsid bash /tmp/opencode/chk170/readme/block2.sh > /tmp/opencode/chk170/pgint.log 2>&1 &
p=$!
sleep 5
ps -o pid=,pgid= -p "$p"
echo "busy before: $(pgrep -fc '^node -e for')"
kill -INT -- -"$p"
wait "$p"; echo "pgint EXIT $?"
pgrep -f '^node -e for' && echo LEFTOVERS || echo "no busy processes left after group interrupt"
```

The group leader's pid and pgid are equal, six busy processes are running when the
signal is sent, and nothing survives it. The block exits `1` because the interrupted
run fails and `|| exit 1` ends the loop:

```text
1101836 1101836
busy before: 6
pgint EXIT 1
no busy processes left after group interrupt
```

## The README section's checks

No line of either code block is over 40 characters:

```text
=== block 1 lines over 40 chars ===
(none above)
=== block 2 lines over 40 chars ===
(none above)
```

The link target exists (`openspec/decision-policy.md`), and the table's "Unrelated"
row agrees with the policy's row `An unrelated failing check`: "Retry twice, then
fix or report in the PR".

## The checks before the pull request

`pnpm run check` (build check, typecheck, lint, unit and integration tests, contract
check) on `281203d`, exit status `0`. Last lines:

```text
✔ verify-pass never holds after only edit runs (348.94331ms)
✔ verify-pass fails after a full failure (437.939053ms)
ℹ tests 1226
ℹ suites 0
ℹ pass 1226
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 145490.623451
$ node scripts/harness-contract.mts check
```

`node scripts/skills.mts validate`, exit status `0`. Last line:

```text
12 skill(s), 0 error(s), 2 warning(s)
```

(The two warnings are the existing `SKILL.md` line-count notes for `harness-audit`
and `project-conductor`; this change does not touch them.)

`claude plugin validate .`, exit status `0`. Last lines:

```text
Validating marketplace manifest: .claude-plugin/marketplace.json
✔ Validation passed
```


## Task 3.2: the iPhone check, waived by the owner

The branch was pushed at `fc2040fe` (`git push -u origin HEAD`, `git ls-remote origin
refs/heads/fix/170-make-the-stalled-receiver-patch-test-sta` printed the same sha). No iPhone
was reachable: `homepc devices` listed two Android phones (`2be02e41` OnePlus 6T and
`864a3db0` OnePlus 10 Pro 5G), `mobile_list_available_devices` listed the same two, and
`homepc --host mac status` showed the Mac awake with no iOS device command offered.

The task was parked twice on issue #170 (`blocked`). The owner's answer to the second
question:

```text
No iPhone is available. I waive the iPhone criterion: record task 3.2 as waived by the owner,
and go on to the pull request.
```

Task 3.2 is ticked with that waiver. It is the only part of the plan without a device check,
and nothing else in the change depends on it.
