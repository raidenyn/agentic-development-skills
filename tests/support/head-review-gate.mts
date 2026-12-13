// The gate regex source of the head-review rule (design D7), the exact text Task 5 writes into
// `.agents/hooked-rules/` JSON-escaped. Test-only: outside `src/`, so the build never ships it.
export const GATE_SOURCE =
  '(?:^|[;&|\\n(`])\\s*(?:(?:[A-Za-z_]\\w*=[^\\s;&|()`]*|env|command|sudo|time|nohup|exec|nice(?:\\s+-n\\s*[^-\\s]\\S*|\\s+-\\d+)?|if|elif|while|until|then|do|else|\\{|!|timeout\\s+\\S+)\\s+)*(?:[^\\s;&|()`]*/)?gh(?:\\s+(?:-R|--repo)(?:=|\\s+|(?=[^\\s=]))(?:"[^"]*"|\'[^\']*\'|\\S+))*\\s+pr(?:\\s+(?:-R|--repo)(?:=|\\s+|(?=[^\\s=]))(?:"[^"]*"|\'[^\']*\'|\\S+))*\\s+(?:ready|merge)\\b';

// The rule's exempt regex sources, beside `GATE_SOURCE` so the regex test can import them (design
// D2, D7): a ready or merge that undoes its own change is not gated.
export const EXEMPT: string[] = ['\\bready\\b.*\\s--undo(?=[\\s)`]|$)', '\\bmerge\\b.*\\s--disable-auto(?=[\\s)`]|$)'];
