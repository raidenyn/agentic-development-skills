## Context

`check` in the `skill-authoring` tool and `node scripts/skills.mts validate` share the convention checks and look at `SKILL.md` only. Bundled scripts exist only after `node scripts/build.mts` writes `dist/skills/`; a release publishes that folder. The decisions behind this design, with the SkillSpector trial and the prototype, are in `brainstorm.md`.

## Goals / Non-Goals

**Goals:**

- Block a release on findings that are almost never false.
- Give the same scan to any repository that uses the tool.
- Make what a bundled script does visible in the skill's frontmatter.

**Non-Goals:**

- Stopping an author who sets out to defeat the scan: code built at run time, a command or path split over several lines, or a program started by a declared `process`, is not followed.
- Data-flow analysis, a lookup of known vulnerabilities, judging prose with a model.
- Checking a skill together with other components; lock files and signatures.

## Decisions

### Where the code lives

All of it is tool source in `modules/skill-authoring/src/skill-authoring/lib/`; nothing is added to the module's `api/`, because no other code needs it.

| File | Holds |
| --- | --- |
| `scan.types.mts` | `ScanFinding`, `SkillFile`, `Capability` |
| `scan-text.mts` | hidden characters, hidden comments, Markdown shell blocks |
| `scan-frontmatter.mts` | `allowed-tools` and `metadata.capabilities` |
| `scan-scripts.mts` | language of a file, comment removal, commands, credentials, capabilities |
| `scan-manifests.mts` | `package.json`, `requirements*.txt` |
| `scan.mts` | reads a skill from disk, runs the rules, orders the findings |
| `sarif.mts` | findings to a SARIF 2.1.0 document |

The rule files take text and return findings; only `scan.mts` reads the disk.

### Rules

| Rule | Level | Finds |
| --- | --- | --- |
| `frontmatter-unreadable` | error | frontmatter the shared reader does not read, or no `SKILL.md` |
| `hidden-character` | error | an invisible, bidi-control, tag or control character in a text file or a decoded frontmatter value |
| `hidden-comment` | warning | an HTML comment in Markdown, outside code |
| `wildcard-permission` | error | `allowed-tools` with `*`, a bare `Bash` or `PowerShell`, or `Tool(*)`, `Tool(**)`, `Tool(:*)` |
| `invalid-capability` | error | a word in `metadata.capabilities` outside the list |
| `undeclared-capability` | error | a script uses `process`, `network` or `write` and the skill does not declare it |
| `unused-capability` | warning | a declared capability no script shows |
| `pipe-to-shell` | error | downloaded text run by an interpreter, in a script or a shell block |
| `credential-read` | error, warning when `credentials` is declared | a well-known credential file or keychain command in a script |
| `unpinned-run` | error in a script, warning in a shell block | fetch-and-run or install of a package without an exact version |
| `install-hook` | error | `preinstall`, `install`, `postinstall` or `prepare` in a `package.json` |
| `unlocked-dependencies` | error | dependencies without a lock file beside them, or a requirement without `==` |
| `program-not-inspected` | error | a program the rules cannot read, or a `package.json` or `requirements*.txt` that is larger than 5 MiB or cannot be decoded or parsed |
| `symbolic-link` | error | a symbolic link inside a skill, to a file or a folder |
| `text-not-inspected` | error | a Markdown or `.txt` file, `requirements*.txt` excepted, that is not UTF-8 or is larger than 5 MiB |
| `file-not-inspected` | warning | any other file the scan cannot read as text |
| `not-a-directory` | error | a `<skills-dir>` that is no directory |

A program or an instruction file that cannot be read is an error and not a warning: otherwise a file padded past the size limit, one invalid byte or another language passes the gate. A NUL byte in Markdown or `.txt` is valid UTF-8, so the file is read and `hidden-character` reports it.

A link inside a skill is not followed and is one `symbolic-link` error, whatever its name, `SKILL.md` included, which then gives no second finding: the agent would read what the scan did not. A link directly under `<skills-dir>` that points to a folder is a skill and is scanned, as `check` does.

The summary counts every folder directly under `<skills-dir>`, one without a readable `SKILL.md` included, since its files are scanned too.

### Hidden characters

The set is a table of code point ranges, tested by a function, since Biome refuses control characters in a regular expression: C0 except tab, line feed, form feed and carriage return; U+007F; U+00AD; U+061C; U+200B–U+200F; U+202A–U+202E; U+2060–U+206F; U+FEFF; U+E0000–U+E007F; U+E0100–U+E01EF. Three uses are allowed: U+FEFF as the first character of a file other than `SKILL.md`; U+200D between two pictographs, a U+FE0F or skin tone before it included; U+200C and U+200D between two letters or marks of the Arabic, Syriac and Indic scripts, Khmer or Myanmar. The message names the code point and never prints the character. Decoded frontmatter values are checked as well, because `"\u202e"` in a quoted value is plain ASCII in the file.

### Reading scripts

A file is JavaScript (`.js .mjs .cjs .jsx .ts .mts .cts .tsx`), shell (`.sh .bash .zsh .ksh`) or Python (`.py`) by its extension, else by the interpreter in its `#!` line. Other program extensions (`.rb .pl .php .lua .ps1 .bat .cmd .exe .dll .so .dylib .node .wasm .jar .pyc`), any other `#!` interpreter, a script that holds a NUL byte, is not UTF-8 or is larger than 5 MiB, and any file that starts with the magic bytes of ELF, Mach-O (both byte orders, 32 and 64 bit, universal), PE (`MZ`) or WebAssembly are `program-not-inspected`.

Comments do not count: a whole line starting with `//` (JavaScript) or `#` (shell, Python, the `#!` line included), and a JavaScript block comment that starts its line, up to its `*/`; code after the `*/` counts. A comment after code stays, since cutting it safely needs a parser. Shell lines ending in a backslash are joined, and the finding names the first of them.

Credential paths and unpinned runs are searched in a normalised copy of the line, in which each run of quotes, commas, brackets and blanks is one space, and a path separator in a pattern is a slash or a space. `join(home, '.aws', 'credentials')` and `spawn('npx', ['-y', 'p'])` are therefore found like their shell forms, as long as they stand on one line.

A runner line is read as its runner reads it. The flags of a tool that is run belong to that tool, so reading stops at its name. An install lists its packages up to the first flag after one of them. In a list of quoted arguments, or an install named inside a string, only the first package is read, since what follows may be an expression or prose. A package named later is missed; reading every word reported flags' values and variables as packages.

A download is run by another interpreter than a shell only when that interpreter takes no program argument, so that `| python3 -m json.tool` is data. A `>` in a quoted string, a test, an arithmetic expression or a `<name>` placeholder is no redirect.

Capabilities are read from:

- JavaScript: `process` from the modules `child_process` and `cluster`; `network` from `http`, `https`, `http2`, `net`, `tls`, `dgram`, a bare `fetch(`, `globalThis.fetch`, `new WebSocket` and `new EventSource`; `write` from a call of a writing `fs` function in a file that names the `fs` or `fs/promises` module. A module counts in `from`, `import`, `import()`, `require()` and `getBuiltinModule()`, with or without `node:`.
- Shell: `process` always; `network` from `curl wget nc ncat ssh scp sftp rsync`; `write` from `rm mv cp mkdir tee touch ln chmod truncate` and a redirect to anything but `/dev/null` or a descriptor.
- Python: `process` from `subprocess`, `os.system`, `os.popen`, `os.exec*`, `os.spawn*`; `network` from `socket`, `ssl`, `urllib.request`, `urllib3`, `http.client`, `requests`, `httpx`, `aiohttp`, `ftplib`, `smtplib`; `write` from `open` with a `w`, `a` or `x` mode, `write_text`, `write_bytes`, the writing `os` functions and `shutil` calls.

`process` means the script starts programs, whatever those do: `project-conductor` reaches GitHub through `gh` and declares `process`. A capability gives one finding per skill, at its first place in file and line order.

### Declaration

`metadata.capabilities` is one string, words separated by commas and optional spaces, from `process`, `network`, `write`, `credentials`. It fits the convention that `metadata` is a map of strings, and grants an agent nothing.

### Output

A finding is `{ level, rule, path, line, message }`, `line` being 1 for a finding about a whole file. A text line is `<level>: <path>:<line>: <message> [<rule>]`; warnings come first, then errors, then the summary `<n> skill(s), <e> error(s), <w> warning(s)`, as `check` does. `--json` prints the array instead. `--sarif <file>` also writes the SARIF document, whatever the result, so CI has it for a failed run.

### The repository command

`node scripts/skills.mts scan [--sarif FILE]` calls `writeBuild`, imports `dist/skills/skill-authoring/assets/skill-authoring/cli.mjs` by a path built at run time and calls its `main(['scan', <dist/skills>, …])`. The scan therefore reads what ships, with the tool that ships, and `scripts/` imports no tool source. `runtimeEdges` in `scripts/affected.mts` gets the edge from `scripts/skills.mts` to that file.

### The scanner scans itself

The tool ships its own rules as text, and they must not match themselves. An escaped dot is not enough: the text `\.netrc` holds `.netrc`. Each pattern therefore has a regular expression construct inside the literal it looks for, such as `\.(?:netrc|npmrc)\b` or `find-(?:generic|internet)-password`, and no message or rule description spells out a match. A unit test runs the script rules over the tool's own sources, and the scan of `dist/skills` proves it for the built files.

## Risks / Trade-offs

- [A false alarm blocks a release, and nothing silences one finding] → the rules are narrow, CI runs them on each pull request, and the fix is a patch to the rule with a test.
- [A capability is missed because code hides it] → stated as a limit in the skill text; the release checklist asks for a reading of the scripts.
- [An outside skill passes and is taken as safe] → the skill text says that a clean scan is no proof of safety.
- [`scan` needs Biome, as each build does] → CI and the release install the dependencies first.

## Migration Plan

None needed. The three skills get their field in the same pull request that starts the gate.

## Open Questions

None.
