#!/usr/bin/env python3
import re, pathlib, subprocess

def tsc_errors():
    r = subprocess.run(['node_modules/.bin/tsc', '-p', 'tsconfig.json', '--pretty', 'false'], capture_output=True, text=True)
    out = r.stdout + r.stderr
    errs = []
    for line in out.splitlines():
        m = re.match(r'^(.+?)\((\d+),(\d+)\): error (TS\d+): (.*)$', line)
        if m:
            errs.append((m.group(1), int(m.group(2)), int(m.group(3)), m.group(4), m.group(5)))
    return errs

def annotate(line, name, rest, col):
    pattern = re.compile(rf'\b{re.escape(name)}\b(?!\s*:)')
    for m in pattern.finditer(line):
        if m.start() + 1 < col:
            continue
        suffix = ': any[]' if rest else ': any'
        return line[:m.end()] + suffix + line[m.end():], True
    return line, False

def main():
    root = pathlib.Path('.')
    changed = 0
    for fname, line_no, col, code, msg in tsc_errors():
        p = root / fname
        if not p.exists():
            continue
        if code in ('TS7034', 'TS7005'):
            m = re.search(r"Variable '([^']+)'", msg)
            if not m:
                continue
            name = m.group(1)
            text = p.read_text()
            pat = re.compile(rf'\b(const|let|var)\s+{re.escape(name)}\b(?!\s*:)')
            mm = pat.search(text)
            if mm:
                p.write_text(text[:mm.start()] + f'{mm.group(1)} {name}: any' + text[mm.end():])
                changed += 1
            continue
        if code not in ('TS7006', 'TS7019'):
            continue
        m = re.search(r"[Pp]arameter '([^']+)'", msg)
        if not m:
            continue
        name = m.group(1)
        lines = p.read_text().split('\n')
        if line_no - 1 >= len(lines):
            continue
        new, did = annotate(lines[line_no - 1], name, code == 'TS7019', col)
        if did:
            lines[line_no - 1] = new
            p.write_text('\n'.join(lines))
            changed += 1
    print('annotations added:', changed)

if __name__ == '__main__':
    main()
