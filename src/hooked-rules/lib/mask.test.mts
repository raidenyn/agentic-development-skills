// The shell mask a rule regex sees (design D1): every character that does not run becomes a space,
// while newlines, quotes, a heredoc's delimiter word and closing delimiter line keep the layout.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { maskCommand } from './mask.mts';

function check(input: string, expected: string): void {
  assert.equal(expected.length, input.length, `the expected text keeps the length of ${JSON.stringify(input)}`);
  assert.equal(maskCommand(expected), expected, `masking is idempotent for ${JSON.stringify(expected)}`);
  assert.equal(maskCommand(input), expected);
}

test('a single-quoted argument is masked', () => {
  check("echo 'git commit'", "echo '          '");
});

test('double and ansi quoted escapes are masked with their quote', () => {
  check('echo "a\\"b"', 'echo "    "');
  check("echo $'a\\'b'", "echo $'    '");
});

test('substitutions inside double quotes stay unmasked', () => {
  check('echo "$(git commit)"', 'echo "$(git commit)"');
  check('echo "x $(echo \'y\') z"', 'echo "  $(echo \' \')  "');
});

test('a backtick substitution inside double quotes stays unmasked', () => {
  check('echo "`git commit`"', 'echo "`git commit`"');
});

test('a substitution keeps its own parenthesis depth', () => {
  check('echo "$( (a) ; git commit )"', 'echo "$( (a) ; git commit )"');
});

test('a comment is masked but a hash inside a word is not', () => {
  check('ls # git commit', `ls ${' '.repeat(12)}`);
  check('echo a#b $' + '{#x} $#', 'echo a#b $' + '{#x} $#');
});

test('a hash after an escaped space is not a comment', () => {
  check('echo a\\ #b; git commit -m x', 'echo a\\ #b; git commit -m x');
});

test('a hash right after a substitution or arithmetic closer is part of the word', () => {
  check('echo $(git rev-parse HEAD)#; git push', 'echo $(git rev-parse HEAD)#; git push');
  check('echo $((1))#; git push', 'echo $((1))#; git push');
  check('echo $(echo a)#; echo RAN', 'echo $(echo a)#; echo RAN');
});

test('a heredoc body is masked and the delimiter is kept', () => {
  check("cat <<'EOF'\ngit commit\nEOF\ngit push", "cat <<'EOF'\n          \nEOF\ngit push");
  check('cat <<EOF\n$(git commit) x\nEOF', 'cat <<EOF\n$(git commit)  \nEOF');
  check('cat <<"EOF"\n$(git commit)\nEOF', `cat <<"EOF"\n${' '.repeat(13)}\nEOF`);
  check('cat <<\\EOF\nx\nEOF', 'cat <<\\EOF\n \nEOF');
});

test('a line continuation after a heredoc opener does not start the body', () => {
  check("cat <<'EOF' > f \\\n  && git push\nbody\nEOF", "cat <<'EOF' > f \\\n  && git push\n    \nEOF");
});

test('a strip-tabs heredoc keeps the tabbed delimiter', () => {
  check('cat <<-EOF\n\tx\n\tEOF\ngit push', 'cat <<-EOF\n  \n\tEOF\ngit push');
});

test('several heredocs on one line are drained in order', () => {
  check('a <<A; b <<B\n1\nA\n2\nB\ngit push', 'a <<A; b <<B\n \nA\n \nB\ngit push');
});

test('a CRLF heredoc keeps the carriage returns', () => {
  check("cat <<'EOF'\r\nx\r\nEOF\r\ngit push", "cat <<'EOF'\r\n \r\nEOF\r\ngit push");
});

test('an unquoted heredoc body keeps substitutions', () => {
  check('cat <<EOF\n`git commit`\nEOF', 'cat <<EOF\n`git commit`\nEOF');
  check("cat <<'EOF'\n`git commit`\nEOF", `cat <<'EOF'\n${' '.repeat(12)}\nEOF`);
});

test('a substitution in a heredoc body cannot escape the body', () => {
  check("cat <<EOF\nuse ` and don't\nEOF\ngit commit", "cat <<EOF\n    ` and don' \nEOF\ngit commit");
  check('cat <<EOF\n$(echo "\nEOF\ngit commit', 'cat <<EOF\n$(echo "\nEOF\ngit commit');
  check("cat <<EOF\n$(echo 'a\nb')\nEOF\ngit commit", "cat <<EOF\n$(echo ' \n ')\nEOF\ngit commit");
});

test('a heredoc closed by the substitution it opened in leaves the closer to the scanner', () => {
  check(
    'MSG=$(cat <<\'EOF\'\nfeat: x\nEOF)\ngit commit -m "$MSG"',
    'MSG=$(cat <<\'EOF\'\n       \nEOF)\ngit commit -m "    "',
  );
  check("MSG=$(cat <<'EOF'\nfeat: x\nEOF )\ngit commit -m x", "MSG=$(cat <<'EOF'\n       \nEOF )\ngit commit -m x");
  check('BODY="$(cat <<\'EOF\'\nsummary\nEOF)"\ngit push', 'BODY="$(cat <<\'EOF\'\n       \nEOF)"\ngit push');
  check("MSG=`cat <<'EOF'\nsummary\nEOF`\ngit push", "MSG=`cat <<'EOF'\n       \nEOF`\ngit push");
  check('MSG=$(cat <<-EOF\n\tx\n\tEOF)\ngit push', 'MSG=$(cat <<-EOF\n  \n\tEOF)\ngit push');
});

test('a deeply nested heredoc substitution never throws and keeps the length', () => {
  const input = '$(cat <<EOF\n'.repeat(2000);
  const masked = maskCommand(input);
  assert.equal(masked.length, input.length);
  assert.equal(masked.split('\n').length, input.split('\n').length);
});

test('a heredoc body with unclosed substitutions masks quickly', () => {
  const inputs = [`cat <<EOF\n${'$(\n'.repeat(20000)}EOF\n`, `cat <<EOF\n${'$((\n'.repeat(20000)}EOF\n`];
  for (const input of inputs) {
    const started = performance.now();
    const masked = maskCommand(input);
    const elapsed = performance.now() - started;
    assert.equal(masked.length, input.length);
    assert.ok(elapsed < 100, `masking took ${elapsed.toFixed(1)} ms at ${input.length} bytes`);
  }
});

test('arithmetic is not a heredoc', () => {
  check('((x<<2)); git commit', '((x<<2)); git commit');
});

test('a here-string is not a heredoc', () => {
  check('cat <<< "git commit"', 'cat <<< "          "');
  check('cat <<< git', 'cat <<< git');
});

test('arithmetic shifts are kept everywhere', () => {
  check('echo $((1<<2)); git commit', 'echo $((1<<2)); git commit');
  check('echo "$((1<<2))"; git commit', 'echo "$((1<<2))"; git commit');
  check('echo $(( (1+2)*3 )); git commit', 'echo $(( (1+2)*3 )); git commit');
});

test('an unmatched close parenthesis or backtick is plain text', () => {
  check('echo a) ; git commit', 'echo a) ; git commit');
  check('echo a` ; git commit', 'echo a` ; git commit');
});

test('an unterminated quote or heredoc masks to the end', () => {
  check('echo "git commit', `echo "${' '.repeat(10)}`);
  check('cat <<EOF\ngit commit', `cat <<EOF\n${' '.repeat(10)}`);
});

test('an unterminated substitution stays unmasked', () => {
  check('echo $(git commit', 'echo $(git commit');
});

test('empty quotes and an empty command are unchanged', () => {
  check("''", "''");
  check('""', '""');
  check('', '');
});

test('a long command masks quickly', () => {
  const input = '"a" '.repeat(50000);
  const started = performance.now();
  const masked = maskCommand(input);
  const elapsed = performance.now() - started;
  assert.equal(masked.length, input.length);
  assert.ok(elapsed < 100, `masking took ${elapsed.toFixed(1)} ms`);
});

// The masking work is bounded by the input length: one step per character visit plus the span each
// `indexOf` scans, so a scanner that walks the input again per character (quadratic) fails here.
// The inputs below measure 2.0, 3.0 and 3.25 steps per character on the current scanner; 4 is the
// design's ceiling and the smallest bound above that.
const MASK_STEPS_PER_CHAR = 4;

test('masking takes at most four steps per character', () => {
  const inputs = [
    '"a" '.repeat(50000),
    `cat <<EOF\n${'$(\n'.repeat(20000)}EOF\n`,
    `cat <<EOF\n${'$((\n'.repeat(20000)}EOF\n`,
  ];
  for (const input of inputs) {
    const meter = { steps: 0 };
    const masked = maskCommand(input, meter);
    assert.equal(masked, maskCommand(input), `the meter does not change the result at ${input.length} bytes`);
    assert.ok(meter.steps > 0, 'the meter counts the work');
    assert.ok(
      meter.steps <= MASK_STEPS_PER_CHAR * input.length,
      `masking took ${meter.steps} steps at ${input.length} bytes`,
    );
  }
});
