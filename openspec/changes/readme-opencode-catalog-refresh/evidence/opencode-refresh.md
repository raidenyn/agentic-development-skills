# What refreshes the cached OpenCode skill catalog

Recorded on 2026-12-09 with OpenCode v2.4.6 on Linux, against an isolated scratch cache and a
private `opencode serve` server (never the shared background service).

## Finding

- server start with no folder open: does not refresh (1.4.0 -> 1.4.0, private serve, rewritten marker)
- config reload with no folder open: does not refresh (1.4.0 -> 1.4.0, private serve, rewritten marker)
- first open of a project folder (`p1`): refreshes (1.4.0 -> 1.5.0, private serve, rewritten marker)
- config reload with a folder open (`p1`): refreshes (1.4.0 -> 1.5.0, private serve, rewritten marker)
- first open of another project folder (`p2`): refreshes (1.4.0 -> 1.5.0, private serve, rewritten marker)
- repeated open of an already-booted folder (`p1`): does not refresh (1.4.0 -> 1.4.0, private serve, rewritten marker)
- server restart with no folder open: does not refresh (1.4.0 -> 1.4.0, private serve, rewritten marker)
- first open of `p1` after that restart: refreshes (1.4.0 -> 1.5.0, private serve, rewritten marker)

In one sentence: OpenCode 2.4.6 checks and refreshes the catalog whenever a project folder is
booted, which happens the first time it opens each folder on a server and when the config is
reloaded with a folder open. A config reload with no folder open, a server start with no folder,
and reopening an already-open folder do not refetch.

## Baseline

Commands and output on 2026-12-09 12:04 UTC, before the experiment:

```text
$ opencode --version
opencode v2.4.6

$ opencode service status
http://127.0.0.1:49374

$ jq -r .version ~/.local/state/opencode/service.json
2.4.5

$ opencode debug paths
home       /home/dev
data       /home/dev/.local/share/opencode
cache      /home/dev/.cache/opencode
config     /home/dev/.config/opencode
state      /home/dev/.local/state/opencode
tmp        /tmp/opencode
bin        /home/dev/.cache/opencode/bin
log        /home/dev/.local/share/opencode/log
repos      /home/dev/.local/share/opencode/repos
db         /home/dev/.local/share/opencode/opencode.db

$ for f in ~/.cache/opencode/skills/*/*/.opencode-version; do echo "$(cat "$f") $(stat -c %y "$f") $f"; done
1.5.0 2026-12-09 11:37:40.119020299 +0000 .../agent-harness-hook-runtime/.opencode-version
1.5.0 2026-12-09 11:37:39.813019767 +0000 .../agent-harness-hooked-rules/.opencode-version
1.5.0 2026-12-09 11:37:39.430019100 +0000 .../agent-harness-telemetry/.opencode-version
1.5.0 2026-12-09 11:37:39.767019686 +0000 .../agent-harness-verify-gate/.opencode-version
1.5.0 2026-12-09 11:37:39.551019310 +0000 .../feature-rfc/.opencode-version
1.5.0 2026-12-09 11:37:39.661019502 +0000 .../harness-audit/.opencode-version
1.5.0 2026-12-09 11:37:39.872019869 +0000 .../milestone-breakdown/.opencode-version
1.5.0 2026-12-09 11:37:39.940019987 +0000 .../project-conductor/.opencode-version
1.5.0 2026-12-09 11:37:40.020020127 +0000 .../rfc-breakdown/.opencode-version
1.5.0 2026-12-09 11:37:40.026020137 +0000 .../superspec-setup/.opencode-version
1.5.0 2026-12-09 11:37:40.083020236 +0000 .../task-publishing/.opencode-version
1.5.0 2026-12-09 11:37:40.163020376 +0000 .../task-run/.opencode-version

$ ls -la ~/.config/opencode
drwxr-xr-x 6 dev dev 4096 Dec  5 03:52 .
-rw-r--r-- 1 dev dev   74 Nov 10 16:41 .gitignore
-rw-r--r-- 1 dev dev 2944 Dec  5 03:52 AGENTS.md
drwxrwxr-x 2 dev dev 4096 Nov 10 17:49 agent
drwxr-xr-x 30 dev dev 4096 Aug   9 13:24 node_modules
-rw-r--r-- 1 dev dev 2982 Nov 25 05:40 opencode.jsonc
-rw-rw-r-- 1 dev dev 14855 Aug  9 13:24 package-lock.json
-rw-rw-r-- 1 dev dev  111 Aug  9 13:24 package.json
drwxr-xr-x 2 dev dev 4096 Nov 22 07:47 plugin
-rw------- 1 dev dev   64 Nov  5 11:44 service.json
drwxr-xr-x 5 dev dev 4096 Nov 30 08:52 skills

$ curl -s https://raidenyn.github.io/agentic-development-skills/opencode/index.json \
    | jq -r '.skills[] | select(.name=="task-run") | .version'
1.5.0
```

`~/.cache/opencode/skills/<hash>/<skill>/.opencode-version` holds the cached release of each
skill, one file per skill.

## Scratch setup

The scratch root was `/tmp/opencode/readme-173/oc` (not the worktree). The real config
(`~/.config/opencode`, including the catalog URL) was read only; `XDG_CACHE_HOME`,
`XDG_STATE_HOME` and `XDG_DATA_HOME` pointed at the scratch folders, so the private server used a
scratch database and scratch logs.

```bash
S=/tmp/opencode/readme-173
mkdir -p "$S/oc"/{cache,state,data,start,p1,p2}
mkdir -p "$S/oc/cache/opencode"
cp -a ~/.cache/opencode/skills "$S/oc/cache/opencode/skills"
cp -a ~/.cache/opencode/npm    "$S/oc/cache/opencode/npm"
cp -a ~/.cache/opencode/bin    "$S/oc/cache/opencode/bin"
(cd "$S/oc/p1" && git init -q)
(cd "$S/oc/p2" && git init -q)
```

`p1` and `p2` are two different project folders; `start` is a third folder, neither of them.
`ver()` prints every scratch `.opencode-version` with its file.
`restale()` writes `1.4.0` into every scratch `.opencode-version`.
`settle()` reads `ver()` once a second for 30 seconds and prints the time of any change.
`start` was the working directory of the server and of every client command, so the server's own
default folder was `start`, not a project.

## Server and client

The server was started from `start`:

```bash
cd "$S/oc/start"
XDG_CACHE_HOME="$S/oc/cache" XDG_STATE_HOME="$S/oc/state" XDG_DATA_HOME="$S/oc/data" \
  opencode serve --hostname=127.0.0.1 --port=35124 --print-logs > "$S/raw/serve.log" 2>&1 &
```

Readiness was a port check only, never a request:

```bash
bash -c "echo > /dev/tcp/127.0.0.1/35124"
```

A request that opens a folder is a GET on the OpenAPI operation `agent.list` (`/api/agent`) with
the query parameter `location[directory]`, run from `start`. `opencode api` sends its working
directory in `x-opencode-directory`, and the query parameter takes precedence, so the request
boots the named folder and not `start`:

```bash
cd "$S/oc/start"
opencode api --server http://127.0.0.1:35124 agent.list --param "location[directory]=$S/oc/p1"
```

## Throwaway run (before measuring)

Before the measured triggers, four short throwaway servers found the OpenAPI document and the
operation to open a folder. `curl http://127.0.0.1:<port>/doc` returned the web UI HTML, so the document was
fetched with `opencode api --server http://127.0.0.1:<port> GET /openapi.json`; that returned the
OpenAPI JSON. The operation `agent.list` (`GET /api/agent`) accepts `location[directory]`, and one
request with `location[directory]=p1`, run from `start`, logged exactly one
`location services booted directory=.../p1`, not `start`. The measured servers were run `40b8ea00`
(triggers a-f) and `4f00b525` (g). The short-lived servers were run `3b6eb642` (first `serve`
attempt, whose `/doc` returned the web UI), `7033a6db` (path probe; `/openapi.json` answered 401
without the CLI's auth), `6c92d089` (the `p1` boot check) and `e93e260c` (the document fetch). The
private servers loaded the real config's plugins from the scratch `npm` copy; the serve logs list
`agent-stats-session.ts`, `homepc-tools.ts`, `homepc.ts`, `superpowers`, `opencode-gemini-auth`,
`opencode-rules` and `@devtheops/opencode-plugin-otel`.

## Staleness method

Rewritten marker: `restale()` wrote `1.4.0` into every scratch `.opencode-version`; the catalog
folder stayed in place. A control `settle()` followed every `restale()` while the server ran, for
triggers (b) to (f). It never moved, so the re-stale alone never refreshed there. Triggers (a) and
(g) re-staled with the server down and so had no control. The removed-folder fallback was not needed.

## Trigger results

All triggers ran on the same private server (`serve.log`, run `40b8ea00`), except (g), which ran on
a restarted server (`serve-g.log`, run `4f00b525`). "After" means all 12 skills; the listing shows
one skill for brevity and the full reading is in `settle()` output.

### (a) Server start with no folder open: does not refresh

Command: re-stale with the server down, start the server as above, then poll with `settle()` after
the port answered, before any request that carries a folder.

```text
$ restale()                  # server down
$ start server; wait for port
$ settle()                   # read after the port answered, before any folder request

before: 1.4.0 (12 files)
after:  1.4.0 (12 files), 30 s settle, no change
log:    (no location services booted/reloaded lines)
```

### (b) Config reload with no folder open: does not refresh

```text
$ restale(); settle()        # control: 1.4.0, no change for 30 s
$ opencode reload --server http://127.0.0.1:35124
Configuration reloaded

before: 1.4.0 (12 files)
after:  1.4.0 (12 files), 30 s settle, no change
log:    run=40b8ea00 message="location services reloaded" count=0
```

### (c) First open of `p1`: refreshes

```text
$ restale(); settle()        # control: 1.4.0, no change for 30 s
$ opencode api --server http://127.0.0.1:35124 agent.list --param "location[directory]=.../p1"
{"location":{"directory":".../p1"},"data":[]}

before: 1.4.0 (12 files)
after:  1.5.0 (12 files), changed 3 s after the request
log:    run=40b8ea00 message="location services booted" directory=.../p1
```

Exactly one `location services booted` line, for `p1`; no `failed to refresh skill` line.

### (d) Config reload with `p1` open: refreshes

```text
$ restale(); settle()        # control: 1.4.0, no change for 30 s
$ opencode reload --server http://127.0.0.1:35124
Configuration reloaded

before: 1.4.0 (12 files)
after:  1.5.0 (12 files), changed 2 s after the reload
log:    run=40b8ea00 message="location services booted" directory=.../p1
        run=40b8ea00 message="location services reloaded" count=1
```

The reload re-booted the one open folder (`p1`); its `count=1` and its refresh are the trigger's
result. No other folder was booted and there was no `failed to refresh skill` line.

### (e) First open of a second folder `p2`: refreshes

```text
$ restale(); settle()        # control: 1.4.0, no change for 30 s
$ opencode api --server http://127.0.0.1:35124 agent.list --param "location[directory]=.../p2"
{"location":{"directory":".../p2"},"data":[]}

before: 1.4.0 (12 files)
after:  1.5.0 (12 files), changed 1 s after the request
log:    run=40b8ea00 message="location services booted" directory=.../p2
```

Exactly one new `location services booted` line, for `p2`.

### (f) Repeated open of an already-booted folder `p1`: does not refresh

Precondition: before measuring (f), the cache was re-staled and one `p1` request was made. It
showed no new `booted` line: `p1` stayed booted after the (d) reload, so there was no separate
"first open after a reload" refresh to record. A second `p1` request also booted nothing.

```text
$ restale(); settle()        # control: 1.4.0, no change for 30 s
$ opencode api --server http://127.0.0.1:35124 agent.list --param "location[directory]=.../p1"
{"location":{"directory":".../p1"},"data":[{"id":"build","name":"Build", ...

before: 1.4.0 (12 files)
after:  1.4.0 (12 files), 30 s settle, no change
log:    (no location services booted/reloaded lines)
```

`p1` and `p2` were both booted; the repeated `p1` request caused no boot and no refresh.

### (g) Restart with no folder, then first open of `p1`: no refresh on start, refresh on open

The server was stopped, the cache re-staled (control not possible with the server down), and a
new server started on the same port.

```text
$ kill <server>; restale()
$ start server; wait for port
$ settle()                   # read after the port answered, before any folder request
start read: 1.4.0 (12 files), no change for 30 s
log:        (no location services booted/reloaded lines)

$ opencode api --server http://127.0.0.1:35124 agent.list --param "location[directory]=.../p1"
{"location":{"directory":".../p1"},"data":[]}
after:      1.5.0 (12 files), changed 2 s after the request
log:        run=4f00b525 message="location services booted" directory=.../p1
```

The restart did not refresh; the first folder open after it did, with exactly one `booted` line
for `p1`.

## Earlier observations (read-only background service, 2026-12-09)

The shared background service runs v2.4.5. On 2026-12-09, after v1.5.0 was published at
11:31:47Z, six `opencode reload` calls reached it between 11:32:54 and 11:35:19, each run from the
CLI v2.4.6 and each logging `count=0`; the cache stayed at 1.4.0. Quoted from
`~/.local/share/opencode/log/opencode.log`:

```text
timestamp=2026-12-09T11:32:54.290Z level=INFO run=9bd679da message="cli starting" version=2.4.6 ... args="[\"reload\"]" role=cli
timestamp=2026-12-09T11:32:54.359Z level=INFO run=e677621c message="location services reloaded" count=0 http.span=2 role=server
timestamp=2026-12-09T11:33:18.656Z level=INFO run=87259507 ... args="[\"reload\"]" role=cli
timestamp=2026-12-09T11:33:18.686Z level=INFO run=e677621c message="location services reloaded" count=0 http.span=2 role=server
timestamp=2026-12-09T11:33:48.698Z level=INFO run=e677621c message="location services reloaded" count=0 http.span=2 role=server
timestamp=2026-12-09T11:34:19.083Z level=INFO run=e677621c message="location services reloaded" count=0 http.span=2 role=server
timestamp=2026-12-09T11:34:49.361Z level=INFO run=e677621c message="location services reloaded" count=0 http.span=1 role=server
timestamp=2026-12-09T11:35:19.626Z level=INFO run=e677621c message="location services reloaded" count=0 http.span=1 role=server
```

The cache then refreshed in a newly started private server, run `ba0a25e4` (v2.4.6, started
11:37:33 on port 35091), as it booted folders. It logged eight `failed to refresh skill` rename
errors while two folders loaded together; all 12 skills still ended at 1.5.0.

```text
timestamp=2026-12-09T11:37:33.830Z level=INFO run=ba0a25e4 message="cli starting" version=2.4.6 ... args="[\"serve\",\"--hostname=127.0.0.1\",\"--port=35091\"]" role=cli
timestamp=2026-12-09T11:37:35.223Z level=INFO run=ba0a25e4 message="location services booted" directory=/home/dev/repos ... role=server
timestamp=2026-12-09T11:37:37.349Z level=INFO run=ba0a25e4 message="location services booted" directory=/home/dev/.t3/worktrees/agentic-development-skills/t3-fcc0430e-e39f42eae55ee18a ... role=server
timestamp=2026-12-09T11:37:39.663Z level=ERROR run=ba0a25e4 message="failed to refresh skill" skill=harness-audit ...
timestamp=2026-12-09T11:37:39.768Z level=ERROR run=ba0a25e4 message="failed to refresh skill" skill=agent-harness-verify-gate ...
timestamp=2026-12-09T11:37:39.815Z level=ERROR run=ba0a25e4 message="failed to refresh skill" skill=agent-harness-hooked-rules ...
(8 such lines in total)
```

The private-server results above reproduce both observations: a reload with no folder open
logs `count=0` and does not refresh, and a folder boot refreshes (the 11:37 server booted folders
at 11:37:35 and 11:37:37 and the cache was written at 11:37:39-40).

## Shared state after

Repeated at 12:14 UTC after the experiment:

```text
$ for f in ~/.cache/opencode/skills/*/*/.opencode-version; do echo "$(cat "$f") $(stat -c %y "$f") $f"; done
1.5.0 2026-12-09 11:37:40.119020299 +0000 .../agent-harness-hook-runtime/.opencode-version
... (all 12 files, versions and mtimes identical to the baseline) ...

$ ls -la ~/.config/opencode
... (identical listing to the baseline) ...
```

Every real `.opencode-version` kept the same version and mtime, and `~/.config/opencode` is
unchanged. The private server's run ids (`3b6eb642`, `40b8ea00`, `4f00b525`, `6c92d089`,
`7033a6db`, `e93e260c`) do not appear in `~/.local/share/opencode/log/opencode.log`. `/tmp/opencode`
is a shared folder and the baseline capture in this file did not list it, so no full before/after
comparison of it is claimed; the experiment created its scratch folder `/tmp/opencode/readme-173`
there (`XDG_*` does not move `/tmp`). The only real-log lines the experiment added are `cli starting`
lines of read-only calls made without the scratch environment (`opencode --version`,
`opencode service status`, `opencode debug paths`, and the `--help` calls); no `location services`,
`refresh` or session line was added.
