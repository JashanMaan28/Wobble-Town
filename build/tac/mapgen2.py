import random, sys
W, H = 32, 26
g = [['#'] * W for _ in range(H)]
def carve(x0, y0, x1, y1, c):
    for y in range(y0, y1 + 1):
        for x in range(x0, x1 + 1): g[y][x] = c
carve(1, 1, 9, 9, 'A'); carve(22, 1, 30, 9, 'B')
carve(12, 1, 19, 2, 'd'); carve(12, 3, 19, 3, '-')
carve(10, 4, 21, 4, '.')            # defender rotate corridor
carve(11, 5, 13, 9, '.')            # mid top (offset west)
carve(10, 8, 10, 9, '.')            # A short (mid top -> A site)
carve(14, 8, 21, 9, '.')            # B link (mid top -> B site)
carve(12, 10, 19, 15, '.')          # mid courtyard
carve(17, 16, 19, 17, '.')          # mid bottom (offset east)
carve(3, 10, 6, 19, '.'); carve(25, 10, 28, 19, '.')   # A main / B main
carve(3, 18, 28, 19, '.')           # lower connector
carve(12, 20, 19, 20, '=')          # attacker barrier
carve(10, 21, 21, 24, 'a')          # attacker spawn
carve(14, 8, 15, 8, '#')            # a wall stub at the B link mouth so mid top isn't a straight hall
crates = [(3, 3, 'k'), (6, 6, 'c'), (2, 8, 'c'), (8, 2, 'c'), (5, 1, 'c'), (26, 3, 'c'), (28, 6, 'k'), (24, 8, 'c'), (29, 2, 'c'), (23, 5, 'c'),
          (15, 12, 'k'), (16, 12, 'k'), (13, 14, 'c'), (18, 11, 'c'), (9, 18, 'c'), (22, 19, 'c'), (4, 14, 'c'), (27, 13, 'c'), (12, 7, 'c'), (19, 9, 'c')]
for x, y, c in crates:
    assert g[y][x] in '.AB', (x, y, g[y][x]); g[y][x] = c
rows = [''.join(r) for r in g]
print('\n'.join(rows))
from collections import deque
op = lambda c: c not in '#ck'
start = (15, 22); seen = {start}; q = deque([start])
while q:
    x, y = q.popleft()
    for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        n = (x + dx, y + dy)
        if 0 <= n[0] < W and 0 <= n[1] < H and n not in seen and op(rows[n[1]][n[0]]): seen.add(n); q.append(n)
print('reachable', len(seen), 'of', sum(op(c) for r in rows for c in r))
# line of sight at eye height: walls and tall crates block, low crates don't
blk = lambda x, y: rows[int(y)][int(x)] in '#k'
def los(a, b):
    n = int(max(abs(b[0] - a[0]), abs(b[1] - a[1])) * 12) + 1
    for i in range(1, n):
        t = i / n; x = a[0] + (b[0] - a[0]) * t; y = a[1] + (b[1] - a[1]) * t
        if blk(x, y): return False
    return True
def cells(ch): return [(x, y) for y in range(H) for x in range(W) if rows[y][x] in ch]
random.seed(1)
def check(A, B, name, tries=40000):
    ca, cb = cells(A), cells(B); bad = []
    for _ in range(tries):
        a = random.choice(ca); b = random.choice(cb)
        pa = (a[0] + random.random(), a[1] + random.random()); pb = (b[0] + random.random(), b[1] + random.random())
        if los(pa, pb): bad.append((a, b))
    print(name, 'sight lines:', len(bad), bad[:5])
check('d-', 'a=', 'def spawn <-> atk spawn')
check('d', '.', 'def spawn -> lower connector rows', 0) if False else None
check('a', 'AB', 'atk spawn <-> sites')
open('map2.txt', 'w').write('\n'.join(rows))
