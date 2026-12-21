// The gate regex source of the head-review rule (design D7), the exact text Task 5 writes into
// `.agents/hooked-rules/` JSON-escaped. Test-only: outside `modules/*/src/`, so the build never ships it.
export const GATE_SOURCE =
  '(?:^|[;&|\\n(`])[^\\S\\n]*(?:(?:[A-Za-z_]\\w*=(?:[^\\s;&|()`]|\\$\\([^;&|\\n()`]*\\))*|env|command|sudo|time|nohup|exec|nice(?:[^\\S\\n]+-n[^\\S\\n]*(?:[^-\\s;&|()`]|\\$\\([^;&|\\n()`]*\\))(?:[^\\s;&|()`]|\\$\\([^;&|\\n()`]*\\))*|[^\\S\\n]+-\\d+)?|if|elif|while|until|then|do|else|\\{|!|timeout[^\\S\\n]+(?:[^\\s;&|()`]|\\$\\([^;&|\\n()`]*\\))+)[^\\S\\n]+)*(?:(?:(?:[^\\s;&|()`]|\\$\\([^;&|\\n()`]*\\)))*/)?gh(?:[^\\S\\n]+(?:-R|--repo)(?:(?:=|[^\\S\\n]+)(?:"(?:[^"\\n;&|()`]|\\$\\([^;&|\\n()`]*\\))*"|\'[^\'\\n;&|()`]*\'|(?:[^\\s;&|()`]|\\$\\([^;&|\\n()`]*\\))+)|"(?:[^"\\n;&|()`]|\\$\\([^;&|\\n()`]*\\))*"|\'[^\'\\n;&|()`]*\'|(?:[^\\s=;&|()`]|\\$\\([^;&|\\n()`]*\\))(?:[^\\s;&|()`]|\\$\\([^;&|\\n()`]*\\))*))*[^\\S\\n]+pr(?:[^\\S\\n]+(?:-R|--repo)(?:(?:=|[^\\S\\n]+)(?:"(?:[^"\\n;&|()`]|\\$\\([^;&|\\n()`]*\\))*"|\'[^\'\\n;&|()`]*\'|(?:[^\\s;&|()`]|\\$\\([^;&|\\n()`]*\\))+)|"(?:[^"\\n;&|()`]|\\$\\([^;&|\\n()`]*\\))*"|\'[^\'\\n;&|()`]*\'|(?:[^\\s=;&|()`]|\\$\\([^;&|\\n()`]*\\))(?:[^\\s;&|()`]|\\$\\([^;&|\\n()`]*\\))*))*[^\\S\\n]+(?:ready|merge)\\b';

// The rule's exempt regex sources, beside `GATE_SOURCE` so the regex test can import them (design
// D2, D7): a ready or merge that undoes its own change is not gated.
export const EXEMPT: string[] = ['\\bready\\b.*\\s--undo(?:[\\s)`]|$)', '\\bmerge\\b.*\\s--disable-auto(?:[\\s)`]|$)'];
