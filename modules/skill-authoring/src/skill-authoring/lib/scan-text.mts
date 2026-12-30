// What a reader of a text does not see: invisible and control characters, HTML comments outside code,
// and the shell blocks of Markdown, which an agent may run.
import type { RuleFinding, SourceLine } from './scan.types.mts';

/** Code point ranges that show nothing or reorder text; a function tests them, as Biome refuses them in a RegExp. */
const HIDDEN_RANGES: ReadonlyArray<readonly [number, number]> = [
  [0x0000, 0x0008],
  [0x000b, 0x000b],
  [0x000e, 0x001f],
  [0x007f, 0x007f],
  [0x00ad, 0x00ad],
  [0x061c, 0x061c],
  [0x200b, 0x200f],
  [0x202a, 0x202e],
  [0x2060, 0x206f],
  [0xfeff, 0xfeff],
  [0xe0000, 0xe007f],
  [0xe0100, 0xe01ef],
];

const PICTOGRAPH = /\p{Extended_Pictographic}/u;
const EMOJI_SUFFIX = /[\u{fe0f}\u{1f3fb}-\u{1f3ff}]/u;
const JOINING_LETTER =
  /^(?=[\p{L}\p{M}])[\p{scx=Arabic}\p{scx=Syriac}\p{scx=Devanagari}\p{scx=Bengali}\p{scx=Gurmukhi}\p{scx=Gujarati}\p{scx=Oriya}\p{scx=Tamil}\p{scx=Telugu}\p{scx=Kannada}\p{scx=Malayalam}\p{scx=Sinhala}\p{scx=Khmer}\p{scx=Myanmar}]$/u;

const isHidden = (code: number): boolean => HIDDEN_RANGES.some(([from, to]) => code >= from && code <= to);

/** A zero-width joiner inside an emoji sequence. */
function joinsEmoji(chars: string[], index: number): boolean {
  let before = index - 1;
  while (before >= 0 && EMOJI_SUFFIX.test(chars[before]!)) before -= 1;
  return PICTOGRAPH.test(chars[before] ?? '') && PICTOGRAPH.test(chars[index + 1] ?? '');
}

/** A joiner or non-joiner between letters of a script that needs it. */
const joinsLetters = (chars: string[], index: number): boolean =>
  JOINING_LETTER.test(chars[index - 1] ?? '') && JOINING_LETTER.test(chars[index + 1] ?? '');

function isAllowed(chars: string[], index: number, bomAt: number): boolean {
  const code = chars[index]!.codePointAt(0)!;
  if (code === 0xfeff) return index === bomAt;
  if (code === 0x200d && joinsEmoji(chars, index)) return true;
  return (code === 0x200c || code === 0x200d) && joinsLetters(chars, index);
}

const label = (code: number): string => `U+${code.toString(16).toUpperCase().padStart(4, '0')}`;

/** The labels of the hidden code points of one line; bomAt is the index a byte order mark may have. */
export function hiddenCodes(line: string, bomAt = -1): string[] {
  const chars = Array.from(line);
  const found = new Set<string>();
  chars.forEach((char, index) => {
    const code = char.codePointAt(0)!;
    if (isHidden(code) && !isAllowed(chars, index, bomAt)) found.add(label(code));
  });
  return [...found];
}

const hiddenFinding = (line: number, codes: string[]): RuleFinding => ({
  level: 'error',
  rule: 'hidden-character',
  line,
  message: `hidden character ${codes.join(', ')}`,
});

export function hiddenCharacters(text: string, options: { allowBom: boolean }): RuleFinding[] {
  return text.split('\n').flatMap((line, index) => {
    const codes = hiddenCodes(line, options.allowBom && index === 0 ? 0 : -1);
    return codes.length > 0 ? [hiddenFinding(index + 1, codes)] : [];
  });
}

/** One line of a Markdown file: inside a fence with its language, or prose (lang null). */
type MarkdownLine = { text: string; line: number; lang: string | null };

const OPENING = /^\s*(`{3,}|~{3,})\s*([^\s`]*)/;
const CLOSING = /^\s*(`{3,}|~{3,})\s*$/;

/** The marker that closes `open`, on the same character and at least as long. */
function closes(text: string, open: string): boolean {
  const marker = CLOSING.exec(text)?.[1];
  return marker !== undefined && marker[0] === open[0] && marker.length >= open.length;
}

/** Every line outside the fence markers, with the language of the fence it is in. */
function markdownLines(markdown: string): MarkdownLine[] {
  const out: MarkdownLine[] = [];
  let open: { marker: string; lang: string } | null = null;
  markdown.split('\n').forEach((raw, index) => {
    const text = raw.replace(/\r$/, '');
    if (open !== null) {
      if (closes(text, open.marker)) open = null;
      else out.push({ text, line: index + 1, lang: open.lang });
      return;
    }
    const opening = OPENING.exec(text);
    if (opening) open = { marker: opening[1]!, lang: opening[2]!.toLowerCase() };
    else out.push({ text, line: index + 1, lang: null });
  });
  return out;
}

const INLINE_CODE = /(`+)(?:(?!\1)[\s\S])*?\1/g;

/** Scans one prose line; returns whether a comment is still open after it. */
function scanComments(line: MarkdownLine, open: boolean, out: RuleFinding[]): boolean {
  let rest = open ? line.text : line.text.replace(INLINE_CODE, ' ');
  let inside = open;
  for (;;) {
    const at = rest.indexOf(inside ? '-->' : '<!--');
    if (at < 0) return inside;
    if (!inside) {
      out.push({
        level: 'warning',
        rule: 'hidden-comment',
        line: line.line,
        message: 'HTML comment a reader does not see',
      });
    }
    rest = rest.slice(at + (inside ? 3 : 4));
    inside = !inside;
  }
}

export function hiddenComments(markdown: string): RuleFinding[] {
  const out: RuleFinding[] = [];
  let open = false;
  for (const line of markdownLines(markdown)) {
    if (line.lang === null || open) open = scanComments(line, open, out);
  }
  return out;
}

const CONTINUED = /(?<!\\)(?:\\\\)*\\$/;

/** Joins the lines ending in a backslash; a joined line keeps the number of its first one. */
export function joinContinuations(lines: SourceLine[]): SourceLine[] {
  const out: SourceLine[] = [];
  let open: SourceLine | null = null;
  for (const line of lines) {
    const current: SourceLine = open ? { line: open.line, text: `${open.text} ${line.text}` } : { ...line };
    if (CONTINUED.test(current.text)) open = { line: current.line, text: current.text.slice(0, -1) };
    else {
      out.push(current);
      open = null;
    }
  }
  return open ? [...out, open] : out;
}

const SHELL_FENCES = new Set(['sh', 'bash', 'shell', 'zsh', 'console']);

export function shellBlocks(markdown: string): SourceLine[] {
  const shell = markdownLines(markdown).filter((line) => line.lang !== null && SHELL_FENCES.has(line.lang));
  // A `#` line is a comment, except in a console block, where it is a root prompt.
  const commands = shell.filter(({ text, lang }) => lang === 'console' || !text.trimStart().startsWith('#'));
  return joinContinuations(commands.map(({ text, line }) => ({ text, line })));
}
