import sys

class Patcher:
    def __init__(self, text):
        self.s = text
        self.n = 0
    def sub(self, old, new, count=1):
        found = self.s.count(old)
        if found != count:
            raise SystemExit(f"patch #{self.n + 1}: expected {count} match(es), found {found}:\n{old[:300]}")
        self.s = self.s.replace(old, new)
        self.n += 1

def cut(P, start, end, new=''):
    """Replace everything from `start` (inclusive) up to `end` (exclusive) with `new`."""
    a = P.s.count(start); b = P.s.count(end)
    if a != 1 or b != 1:
        raise SystemExit(f"cut #{P.n + 1}: start found {a}x, end found {b}x:\n{start[:200]}\n...\n{end[:200]}")
    i = P.s.index(start); j = P.s.index(end)
    if j <= i: raise SystemExit(f"cut #{P.n + 1}: end before start")
    P.s = P.s[:i] + new + P.s[j:]
    P.n += 1
