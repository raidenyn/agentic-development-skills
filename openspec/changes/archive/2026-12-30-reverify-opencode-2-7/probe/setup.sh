#!/usr/bin/env bash
# Builds the scratch probe of spike.md and starts its two servers.
# usage: setup.sh <new empty scratch dir> <opencode 2.7.0 binary> <hook-runtime folder to test>
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); P=$1; OC=$2; RUNTIME=$(realpath "$3")
mkdir -p "$P/home" "$P/repo/.agents/harness/spike-log" "$P/repo/.opencode/plugins/raw" "$P/scripts"
cp "$HERE"/*.mjs "$P/"; cp "$HERE"/scripts/*.json "$P/scripts/"
cd "$P/repo"; git init -q .
cp -r "$RUNTIME" .agents/harness/hook-runtime
cp "$HERE/handler.mjs" .agents/harness/spike-log/handler.mjs
echo '{"name":"spike-log","version":"0.0.1","handler":true}' > .agents/harness/spike-log/tool.json
cp "$HERE/raw-plugin.mjs" .opencode/plugins/raw/index.mjs
cp "$HERE/opencode.json" opencode.json
echo hi > a.txt; echo '*.log' > .gitignore
node "$P/lock.mjs"
MLOG=$P/model.log SDIR=$P/scripts setsid node "$P/model.mjs" > "$P/model.out" 2>&1 &
env -i PATH=/usr/local/bin:/usr/bin:/bin HOME="$P/home" RAWLOG="$P/raw.log" setsid "$OC" serve --port 8792 > "$P/serve.out" 2>&1 &
sleep 5
OCPW=$(sed -n 's/^server password //p' "$P/serve.out")
# The first session sets the plugins up, which takes seconds; the scenarios' waits assume a warm server.
P=$P OCPW=$OCPW node "$P/drive.mjs" warmUp > "$P/warm.out"
echo "export P=$P OCPW=$OCPW"
