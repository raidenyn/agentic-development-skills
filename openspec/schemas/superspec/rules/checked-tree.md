# Checked tree

Verify records it and finalize's Gate compares it. It names the tree the verify checks ran on, without
this change's receipts and decision log, so committing those after `verify.md` is written does not
change it, and any other change does.

The checked tree of a checkout for `<change-name>` is the hash this prints, run by bash (from another
shell, feed it to `bash` through a quoted heredoc) from any directory of the checkout: its first line
changes to the top level (`git rev-parse --show-toplevel`). It builds a temporary index, so the
checkout's own index and working tree do not change; gitignored files are not included. A non-zero exit
gives no checked tree. Put the change's name in place of `<change-name>` on the second line; a wrong
name gives a wrong hash, which the Gate then refuses.

```bash
cd "$(git rev-parse --show-toplevel)" || exit 1
c="openspec/changes/<change-name>"
idx="$(git rev-parse --git-dir)/superspec-checked-tree.$$.idx"
rm -f "$idx" "$idx.lock"
GIT_INDEX_FILE="$idx" git read-tree HEAD &&
GIT_INDEX_FILE="$idx" git add -A &&
GIT_INDEX_FILE="$idx" git rm -r -q --cached --ignore-unmatch -- \
  "$c/apply.md" "$c/verify.md" "$c/finalize.md" "$c/retrospective.md" "$c/brainstorm.md" &&
GIT_INDEX_FILE="$idx" git write-tree
rc=$?
rm -f "$idx" "$idx.lock"
test "$rc" -eq 0
```

Left out: this change's receipts (`apply.md`, `verify.md`, `finalize.md`, `retrospective.md`) and its
decision log (`brainstorm.md`, where steps note their calls while they run). `tasks.md` stays in: its
ticks are in the working tree when verify runs, so committing them does not change the hash, and new
tasks need a new verify.
