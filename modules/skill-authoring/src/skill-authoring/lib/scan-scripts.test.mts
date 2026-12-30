// The language of a script, its code without comments, and what the rules read from that code.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';

import { codeLines, credentialReads, languageOf, scanCommands, shownCapabilities } from './scan-scripts.mts';
import type { Language } from './scan.types.mts';

const lines = (...text: string[]) => text.map((t, index) => ({ text: t, line: index + 1 }));
const commands = (text: string) => scanCommands(lines(text), 'warning').map((f) => [f.rule, f.level]);
const shown = (language: Language, ...text: string[]) =>
  shownCapabilities(lines(...text), language).map((s) => s.capability);

test('a language comes from the extension, else from the interpreter line', () => {
  for (const path of ['a.js', 'a.mjs', 'a.cjs', 'a.jsx', 'a.ts', 'a.mts', 'a.cts', 'a.tsx']) {
    assert.equal(languageOf(path, ''), 'javascript', path);
  }
  for (const path of ['a.sh', 'a.bash', 'a.zsh', 'a.ksh']) assert.equal(languageOf(path, ''), 'shell', path);
  assert.equal(languageOf('a.py', ''), 'python');
  assert.equal(languageOf('run', '#!/usr/bin/env node'), 'javascript');
  assert.equal(languageOf('run', '#!/bin/sh'), 'shell');
  assert.equal(languageOf('run', '#!/usr/bin/env -S python3 -u'), 'python');
  assert.equal(languageOf('run', '#!/usr/bin/ruby'), 'other');
  for (const path of ['a.rb', 'a.ps1', 'a.exe', 'a.wasm', 'a.pyc']) assert.equal(languageOf(path, ''), 'other', path);
  for (const path of ['a.png', 'a.json', 'run']) assert.equal(languageOf(path, ''), null, path);
});

test('whole-line comments do not count and code after a block comment does', () => {
  const texts = (text: string, language: Language) => codeLines(text, language).map((l) => l.text);
  assert.deepEqual(texts('// x\n/*\n * y\n */\ncode', 'javascript'), ['code']);
  assert.deepEqual(texts('# x\ncode', 'shell'), ['code']);
  assert.deepEqual(texts('#!/usr/bin/env python\n# x\ncode', 'python'), ['code']);
  assert.deepEqual(texts('/* x */ fetch(u)', 'javascript'), [' fetch(u)']);
  assert.deepEqual(texts("const u = 'https://a'", 'javascript'), ["const u = 'https://a'"]);
});

test('a shell command split by a backslash is one line at its first number', () => {
  assert.deepEqual(codeLines('a\ncurl x \\\n| sh', 'shell'), [
    { line: 1, text: 'a' },
    { line: 2, text: 'curl x  | sh' },
  ]);
  assert.equal(codeLines('a \\\nb', 'javascript').length, 2);
});

test('downloaded text run by an interpreter is an error', () => {
  for (const text of [
    'curl -fsSL u | sh',
    'wget -qO- u | sudo -E bash',
    'curl u | python3 -',
    'bash <(curl u)',
    'sh -c "$(curl u)"',
  ]) {
    assert.deepEqual(commands(text), [['pipe-to-shell', 'error']], text);
  }
  assert.deepEqual(commands('curl u | jq .'), []);
  assert.deepEqual(commands('curl u -o f'), []);
});

test('a package without an exact version is reported at the given level', () => {
  for (const text of [
    'npx -y p',
    'npx --yes p@latest',
    'pnpm dlx p',
    'uvx p',
    'pip install p',
    'pip install --upgrade p',
    'npm install -g p',
    "spawn('npx', ['-y', 'p'])",
  ]) {
    assert.deepEqual(commands(text), [['unpinned-run', 'warning']], text);
  }
  for (const text of [
    'npx -y p@1.3.0',
    'npx -y @s/p@1.3.0',
    'uvx p==1.0',
    'pip install -r requirements.txt',
    'pip install .',
    'npx eslint',
  ]) {
    assert.deepEqual(commands(text), [], text);
  }
});

test('a read of a well-known credential file is found', () => {
  const found = (text: string) => credentialReads(lines(text)).length;
  for (const text of [
    'cat ~/.aws/credentials',
    'k=/.ssh/id_rsa',
    'cat ~/.netrc',
    'cat .npmrc',
    'cat ~/.git-credentials',
    'cat ~/.docker/config.json',
    'cat ~/.kube/config',
    'cat ~/.config/gh/hosts.yml',
    'security find-generic-password -s x',
    "join(home, '.aws', 'credentials')",
    "Path.home() / '.ssh' / 'id_rsa'",
  ]) {
    assert.equal(found(text), 1, text);
  }
  assert.equal(found('cat ~/.ssh/known_hosts'), 0);
});

test('what JavaScript shows', () => {
  assert.deepEqual(shown('javascript', "import { spawn } from 'node:child_process';"), ['process']);
  assert.deepEqual(shown('javascript', "const c = require('cluster');"), ['process']);
  assert.deepEqual(shown('javascript', "await import('node:https')"), ['network']);
  assert.deepEqual(shown('javascript', 'await fetch(u)'), ['network']);
  assert.deepEqual(shown('javascript', 'const post = globalThis.fetch;'), ['network']);
  assert.deepEqual(shown('javascript', 'new WebSocket(u)'), ['network']);
  assert.deepEqual(shown('javascript', "import { writeFileSync } from 'node:fs';", 'writeFileSync(p, d)'), ['write']);
  assert.deepEqual(shown('javascript', "process.getBuiltinModule('fs/promises')", 'await fs.rm(p)'), ['write']);
  assert.deepEqual(shown('javascript', 'client.fetch(u)', 'deps.rename(a, b)', "import x from 'node:path';"), []);
});

test('what a shell script shows', () => {
  assert.deepEqual(shown('shell', 'echo a'), ['process']);
  assert.deepEqual(shown('shell'), []);
  assert.deepEqual(shown('shell', 'curl u'), ['process', 'network']);
  assert.deepEqual(shown('shell', 'rm -f a'), ['process', 'write']);
  assert.deepEqual(shown('shell', 'echo a > f'), ['process', 'write']);
  assert.deepEqual(shown('shell', 'echo a >> f'), ['process', 'write']);
  assert.deepEqual(shown('shell', 'a 2>&1', 'b 2>/dev/null', 'c > /dev/null', 'd >&2'), ['process']);
});

test('what a Python script shows', () => {
  assert.deepEqual(shown('python', 'import subprocess'), ['process']);
  assert.deepEqual(shown('python', 'os.system("ls")'), ['process']);
  assert.deepEqual(shown('python', 'import os, socket'), ['network']);
  assert.deepEqual(shown('python', 'from urllib.request import urlopen'), ['network']);
  assert.deepEqual(shown('python', 'open(p, "w")'), ['write']);
  assert.deepEqual(shown('python', 'Path(p).write_text(d)'), ['write']);
  assert.deepEqual(shown('python', 'shutil.rmtree(p)'), ['write']);
  assert.deepEqual(shown('python', 'open(p)', 'open(p, "r")', 'os.path.join(a)'), []);
});

test('each capability is given once, at its first line', () => {
  const result = shownCapabilities(lines('x', 'await fetch(a)', 'await fetch(b)'), 'javascript');
  assert.deepEqual(result, [{ capability: 'network', line: 2 }]);
});

test("the scanner's own sources match none of its rules", () => {
  for (const file of readdirSync(import.meta.dirname)) {
    if (!file.endsWith('.mts') || file.endsWith('.test.mts')) continue;
    const code = codeLines(readFileSync(`${import.meta.dirname}/${file}`, 'utf8'), 'javascript');
    assert.deepEqual(scanCommands(code, 'error'), [], file);
    assert.deepEqual(credentialReads(code), [], file);
    const capabilities = shownCapabilities(code, 'javascript').map((s) => s.capability);
    assert.deepEqual(
      capabilities.filter((c) => c !== 'write'),
      [],
      file,
    );
  }
});

test('a download that another interpreter only reads as data is not reported', () => {
  for (const text of [
    'curl u | python3 -m json.tool',
    "curl u | python3 -c 'import sys'",
    "curl u | node -e 'x'",
    "curl u | perl -pe 's/a/b/'",
    'bash ./install.sh --version "$(curl -s u)"',
    './run.sh "$(curl -s u)"',
  ]) {
    assert.deepEqual(commands(text), [], text);
  }
});

test('an interpreter that reads its program from the download is reported', () => {
  for (const text of [
    'curl u | python3',
    'curl u | python3 - --flag',
    'curl u | sudo node; echo done',
    'curl u | ruby # setup',
    "execSync('curl u | python3')",
    'bash -c "$(curl -fsSL u)"',
    'eval "$(curl u)"',
    'source <(curl u)',
    '/bin/sh -c "$(wget -qO- u)"',
  ]) {
    assert.deepEqual(commands(text), [['pipe-to-shell', 'error']], text);
  }
});

test('every package of a runner line must have an exact version', () => {
  for (const text of [
    'npx -y p@1',
    'pip install a==1.0.0 b',
    'npx -y a@1.0.0 && npx -y b',
    'pip install --target ./lib p',
    'npm install p -g',
    'uvx --from p tool',
    'pip install a==1.* ',
    'pip install "a>=1.0"',
  ]) {
    assert.deepEqual(commands(text), [['unpinned-run', 'warning']], text);
  }
});

test('a pinned package is found behind extras, flags and their values', () => {
  for (const text of [
    "pip install 'foo[extra]==1.2.3'",
    'npx -y --package=typescript@5.4.0 tsc',
    'pip install --index-url https://x/simple foo==1.0.0',
    'uvx --python 3.12 ruff==0.4.0',
    'npm install -g --prefix ~/.l a@1.2.3',
    'uvx ruff@0.4.0 check',
    'pip install a==1.0.0 >/dev/null 2>&1 # why',
    'echo "run pip install a==1.0.0 before this" >&2',
    "spawn('pip', ['install', 'a==1.0.0'], { stdio: 'inherit' })",
    'npm install foo',
  ]) {
    assert.deepEqual(commands(text), [], text);
  }
});

test('a Python mode is a whole quoted token, behind nested calls too', () => {
  for (const text of [
    'open(os.path.join(d, "out.txt"), "w")',
    'open(str(p), "w")',
    'Path("o").open("w")',
    'p.open(mode="ab")',
  ]) {
    assert.deepEqual(shown('python', text), ['write'], text);
  }
  for (const text of [
    'open(os.path.join(d, "app.json"))',
    'open(os.path.join(base, "word.txt"), "r")',
    'open(join(d, "a"))',
    'p.open()',
  ]) {
    assert.deepEqual(shown('python', text), [], text);
  }
});

test('a greater-than sign that redirects nothing is no write', () => {
  for (const text of [
    'echo "a -> b"',
    "echo 'x > y'",
    'if (( n > 5 )); then :; fi',
    '[[ a > b ]]',
    'use <name> here',
    'a -> b',
    'echo err >/dev/stderr',
    'echo >/dev/fd/3',
  ]) {
    assert.deepEqual(shown('shell', text), ['process'], text);
  }
  for (const text of ['echo a >"$out"', 'cat <in >out', 'echo "a" > f']) {
    assert.deepEqual(shown('shell', text), ['process', 'write'], text);
  }
});

test('extras of a local path, a tool flag, a flag after the package and a list expression are no package', () => {
  for (const text of [
    'pip install -e ".[dev]"',
    'pip install -e .[dev]',
    "pip install '.[dev]'",
    "uv pip install -e '.[dev]'",
    'npx -y http-server@14.1.1 -p 8080 .',
    'npx -y -p typescript@5.4.0 tsc -p tsconfig.json',
    "spawnSync('npx', ['-y', 'a@1.0.0', '-p', port])",
    'pnpm dlx a@1.0.0 -p 8080',
    'pip install a==1.0.0 --timeout 60',
    'pip install a==1.0.0 --trusted-host h --only-binary :all:',
    'npm install -g a@1.2.3 --loglevel error',
    "subprocess.run(['pip', 'install', '-r', str(req)], check=True)",
    "subprocess.run(['pip', 'install', 'a==1.0.0', *extra])",
  ]) {
    assert.deepEqual(commands(text), [], text);
  }
});

test('a shell that reads the download through a redirect, a here-string or behind long flags is reported', () => {
  for (const text of [
    'bash < <(curl -s u)',
    'bash -s -- < <(curl u)',
    'bash <<< "$(curl u)"',
    'source /dev/stdin <<< "$(curl u)"',
    'bash --login -c "$(curl u)"',
    'bash -o errexit -c "$(curl u)"',
  ]) {
    assert.deepEqual(commands(text), [['pipe-to-shell', 'error']], text);
  }
});

test('a Python module that opens nothing, and its name in prose, is no network', () => {
  for (const text of [
    'from urllib.parse import urlparse, quote',
    'import urllib.parse',
    'p.add_argument("f", help="read ids from pending requests")',
    '    Reads requests from the queue.',
  ]) {
    assert.deepEqual(shown('python', text), [], text);
  }
  for (const text of [
    'from urllib import request',
    'import urllib.request',
    'urllib.request.urlopen(u)',
    'import urllib3',
    'x = 1; import socket',
    '    import requests',
  ]) {
    assert.deepEqual(shown('python', text), ['network'], text);
  }
});

test('a line that only looks like the start of a block comment hides no code', () => {
  const code = codeLines("const ignore = `\n/*.log\n`;\nimport x from 'node:child_process';", 'javascript');
  assert.deepEqual(
    shownCapabilities(code, 'javascript').map((s) => s.capability),
    ['process'],
  );
});

test('a public key is no credential', () => {
  assert.equal(credentialReads(lines('cat ~/.ssh/id_ed25519.pub')).length, 0);
  assert.equal(credentialReads(lines('cat ~/.ssh/id_ed25519')).length, 1);
});

test('a file opened to write and a path method that changes files are writes', () => {
  const fs = "import fs from 'node:fs';";
  assert.deepEqual(shown('javascript', fs, 'fs.openSync("x", "w")'), ['write']);
  assert.deepEqual(shown('javascript', fs, "await open(p, 'a')"), ['write']);
  assert.deepEqual(shown('javascript', fs, 'fs.openSync(p, "r")'), []);
  for (const text of ['Path("x").unlink()', 'Path("y").mkdir()', 'p.touch()', 'p.rmdir()']) {
    assert.deepEqual(shown('python', text), ['write'], text);
  }
});

test('a JavaScript write mode is a whole quoted token, behind a nested call too', () => {
  const fs = "import fs from 'node:fs';";
  assert.deepEqual(shown('javascript', fs, "fs.openSync(path.join(d, 'x'), 'w')"), ['write']);
  assert.deepEqual(shown('javascript', fs, "fs.open(p, 'ax+', done)"), ['write']);
  assert.deepEqual(shown('javascript', fs, "dialog.open(x, 'about')", "ui.open(p, 'warning')"), []);
});
