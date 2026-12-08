# The six upgrade trees, blocky "garden game" style: stacked studded trunk blocks, slabby leaf canopies,
# hanging leaf drips; fruit from tier 4, purple crystal fruit and glow from tier 5. Run after lib.py.

PLOT_Y = 0.8   # the soil (and the tree on it) sits this far behind its tier's centre


def tree_mats():
    return {
        'bark': mat('bark', (0.52, 0.43, 0.28), var=0.25, scale=10),
        'bark_dk': mat('bark_dark', (0.4, 0.32, 0.2), var=0.2, scale=10),
        'leaf': mat('leaf', (0.3, 0.6, 0.2), var=0.22, scale=6),
        'leaf_lt': mat('leaf_light', (0.42, 0.72, 0.27), var=0.2, scale=6),
        'leaf_dk': mat('leaf_dark', (0.2, 0.45, 0.14), var=0.2, scale=6),
        'soil': mat('soil', (0.27, 0.17, 0.09), var=0.35, scale=12),
        'wood': mat('plank', (0.62, 0.38, 0.2), var=0.25, scale=7),
        'wood_dk': mat('plank_dark', (0.45, 0.26, 0.13), var=0.2, scale=7),
        'grass': mat('grass', (0.36, 0.66, 0.27), var=0.25, scale=5),
        'dirt': mat('dirt', (0.5, 0.33, 0.18), var=0.3, scale=6),
        'stem': mat('stem', (0.35, 0.22, 0.1), var=0.1),
        'core': mat('core', (0.45, 0.2, 0.8), rough=0.5, emit=1.4, emit_col=(0.5, 0.2, 0.95), var=0.3, scale=5),
        'stream': mat('stream', (0.72, 0.5, 1.0), rough=0.3, emit=1.3, emit_col=(0.62, 0.35, 1.0), var=0.0),
        'spark': mat('spark', (1.0, 0.8, 0.25), emit=2.0, var=0.0),
        'gold': mat('gold', (0.95, 0.72, 0.25), rough=0.3, metal=0.8, var=0.1),
    }


def studs(name, c, parent, ctr, size, m, rnd, faces=('-y', 'x', '-x')):
    """the round bumps on the trunk blocks"""
    hx, hy, hz = size[0] / 2, size[1] / 2, size[2] / 2
    for f in faces:
        for k in range(2):
            u = rnd.uniform(-0.25, 0.25) * min(hx, hy) * 2
            zz = ctr[2] + (k - 0.5) * hz
            r = min(hx, hy) * 0.32
            if f == '-y':
                p, rot = (ctr[0] + u, ctr[1] - hy - 0.02, zz), (math.pi / 2, 0, 0)
            elif f == 'x':
                p, rot = (ctr[0] + hx + 0.02, ctr[1] + u, zz), (0, math.pi / 2, 0)
            else:
                p, rot = (ctr[0] - hx - 0.02, ctr[1] + u, zz), (0, math.pi / 2, 0)
            cyl(f'{name}_{f}{k}', p, r, r, 0.07, c, m, rot=rot, parent=parent, seg=14)


def column(name, c, parent, base, w, height, T, rnd, studded=True):
    """a trunk (or branch) of stacked blocks from base going up"""
    z, i = base[2], 0
    top = base[2] + height
    while z < top - 1e-3:
        h = min(w * rnd.uniform(1.0, 1.4), top - z)
        jx, jy = rnd.uniform(-0.05, 0.05) * w, rnd.uniform(-0.05, 0.05) * w
        ctr = (base[0] + jx, base[1] + jy, z + h / 2)
        size = (w * rnd.uniform(0.96, 1.06), w * rnd.uniform(0.96, 1.06), h)
        vox(f'{name}{i}', size, ctr, c, T['bark'] if i % 2 == 0 else T['bark_dk'], rot=(0, 0, rnd.uniform(-0.06, 0.06)), parent=parent, bevel=0.05)
        if studded and h > 0.35:
            studs(f'{name}{i}s', c, parent, ctr, size, T['bark'], rnd)
        z += h
        i += 1
    return top


def branch(name, c, parent, start, d, length, w, T):
    """a sideways arm out of the trunk, then up"""
    sx, sy, sz = start
    vox(name + 'h', (length if d[0] else w, length if d[1] else w, w), (sx + d[0] * length / 2, sy + d[1] * length / 2, sz), c, T['bark_dk'], parent=parent)
    end = (sx + d[0] * length, sy + d[1] * length, sz - w / 2)
    return end


def canopy(name, c, parent, ctr, size, T, rnd, lumps=6, drips=4, drip_len=(0.7, 1.6)):
    """a slab of leaves with lumps sticking out of its sides and leafy drips hanging off its edges"""
    sx, sy, sz = size
    vox(name, size, ctr, c, T['leaf'], parent=parent, bevel=0.1)
    vox(name + 'top', (sx * 0.92, sy * 0.92, 0.12), (ctr[0], ctr[1], ctr[2] + sz / 2 + 0.03), c, T['leaf_lt'], parent=parent, bevel=0.05)
    for i in range(lumps):
        a = i / lumps * 2 * math.pi + rnd.uniform(-0.3, 0.3)
        ex, ey = math.cos(a), math.sin(a)
        k = max(abs(ex), abs(ey))
        lx, ly = ex / k * sx / 2, ey / k * sy / 2
        ls = (sx * rnd.uniform(0.28, 0.42), sy * rnd.uniform(0.28, 0.42), sz * rnd.uniform(0.6, 1.0))
        vox(f'{name}_lump{i}', ls, (ctr[0] + lx * 0.95, ctr[1] + ly * 0.95, ctr[2] + rnd.uniform(-0.35, 0.2) * sz), c,
            T['leaf_dk'] if i % 2 else T['leaf'], parent=parent, bevel=0.08)
    for i in range(drips):
        a = (i + 0.5) / drips * 2 * math.pi + rnd.uniform(-0.25, 0.25)
        ex, ey = math.cos(a), math.sin(a)
        k = max(abs(ex), abs(ey))
        lx, ly = ex / k * (sx / 2 - 0.25), ey / k * (sy / 2 - 0.25)
        L = rnd.uniform(*drip_len)
        wd = rnd.uniform(0.3, 0.45)
        vox(f'{name}_drip{i}', (wd, wd, L), (ctr[0] + lx, ctr[1] + ly, ctr[2] - sz / 2 - L / 2 + 0.1), c, T['leaf_dk'], parent=parent, bevel=0.06)
    return ctr[2] + sz / 2


def under_canopy(ctr, size, rnd, n, inset=0.4):
    """points just under a canopy's bottom face"""
    out = []
    for i in range(n):
        a = (i + rnd.uniform(0, 0.6)) / n * 2 * math.pi
        rr = rnd.uniform(0.45, 0.95)
        out.append((ctr[0] + math.cos(a) * (size[0] / 2 - inset) * rr, ctr[1] + math.sin(a) * (size[1] / 2 - inset) * rr, ctr[2] - size[2] / 2 - 0.25))
    return out


def plot(name, c, parent, T, tier, base=True):
    """the garden plot: a plank frame around soil, on a round grass base (the base is only for previews)"""
    if base:
        cyl(name + '_grass', (0, 0, -0.08), 6.4, 6.4, 0.16, c, T['grass'], parent=parent, seg=48)
        cyl(name + '_dirt', (0, 0, -0.5), 6.4, 6.0, 0.7, c, T['dirt'], parent=parent, seg=48)
    S, w, h = 3.6, 0.32, 0.42
    py = PLOT_Y
    vox(name + '_soil', (S - 0.1, S - 0.1, 0.3), (0, py, 0.15), c, T['soil'], parent=parent, bevel=0.05)
    rnd = random.Random(tier * 31)
    for i in range(10):
        vox(f'{name}_clod{i}', (0.22, 0.22, 0.1), (rnd.uniform(-1.4, 1.4), py + rnd.uniform(-1.4, 1.4), 0.32), c, T['soil'], rot=(0, 0, rnd.uniform(0, 1)), parent=parent, bevel=0.04)
    trim = T['gold'] if tier >= 6 else T['wood']
    for i, (sx, sy, x, y) in enumerate(((S + w, w, 0, -S / 2), (S + w, w, 0, S / 2), (w, S - w, -S / 2, 0), (w, S - w, S / 2, 0))):
        vox(f'{name}_plank{i}', (sx, sy, h), (x, py + y, h / 2), c, T['wood'] if i < 2 else T['wood_dk'], parent=parent, bevel=0.05)
        if tier >= 6:
            vox(f'{name}_trim{i}', (sx + 0.04, sy + 0.04, 0.08), (x, py + y, h + 0.02), c, trim, parent=parent, bevel=0.02)
    return 0.3


def ring_slots(ctr, size, n, rnd, out, phase=0.0):
    """fruit spots around a canopy's sides, pushed out past its lumps"""
    pts = []
    for i in range(n):
        a = (i + 0.5) / n * 2 * math.pi + phase + rnd.uniform(-0.2, 0.2)
        ex, ey = math.cos(a), math.sin(a)
        k = max(abs(ex), abs(ey))
        px, py = ex / k * size[0] / 2, ey / k * size[1] / 2
        nx, ny = (math.copysign(1, ex), 0) if abs(ex) >= abs(ey) else (0, math.copysign(1, ey))
        pts.append((ctr[0] + px + nx * out, ctr[1] + py + ny * out, ctr[2] + rnd.uniform(-0.35, 0.2) * size[2]))
    return pts


def fruit(name, c, parent, p, size, col, stem):
    """a blocky fruit for previews (the game draws its own at the same spots)"""
    m = mat('fruit_%02x%02x%02x' % tuple(int(x * 255) for x in col), col, rough=0.35, var=0.1)
    s = 0.5 * size
    vox(name, (s, s, s * 0.95), p, c, m, parent=parent, bevel=0.12 * size)
    vox(name + 's', (0.07, 0.07, 0.2 * size), (p[0], p[1], p[2] + 0.6 * s), c, stem, parent=parent, bevel=0.02)


def tree(tier, c, parent, fruit_col=None):
    """the tree for upgrade `tier` (1..6), standing on the plot centre (0, PLOT_Y). Returns its fruit spots
    [(x, y, z, size)]; with fruit_col, also hangs a preview fruit on each"""
    T = tree_mats()
    rnd = random.Random(1000 + tier)
    n = f'Tree{tier}'
    X, Y, G = 0.0, PLOT_Y, 0.3
    slots = []
    if tier == 1:   # a sprout; its fruit sits on the soil like strawberries
        column(n + '_trunk', c, parent, (X, Y, G), 0.3, 0.75, T, rnd, studded=False)
        for s in (-1, 1):
            vox(f'{n}_leaf{s}', (0.6, 0.32, 0.08), (X + 0.3 * s, Y, G + 0.82 + 0.05), c, T['leaf'], rot=(0, -0.45 * s, 0), parent=parent, bevel=0.03)
            vox(f'{n}_lowleaf{s}', (0.5, 0.3, 0.07), (X + 0.5 * s, Y - 0.1 * s, G + 0.06), c, T['leaf_dk'], rot=(0, 0, 0.6 * s), parent=parent, bevel=0.03)
        vox(n + '_bud', (0.22, 0.22, 0.28), (X, Y, G + 0.95), c, T['leaf_lt'], parent=parent, bevel=0.06)
        slots = [(X + dx, Y + dy, G + 0.17, 0.7) for dx, dy in ((-0.55, -0.45), (0.5, -0.5), (-0.5, 0.5), (0.55, 0.45))]
    elif tier == 2:   # a sapling
        top = column(n + '_trunk', c, parent, (X, Y, G), 0.5, 2.2, T, rnd)
        cz = top + 0.4
        canopy(n + '_can', c, parent, (X, Y, cz), (2.2, 2.2, 1.0), T, rnd, lumps=4, drips=2, drip_len=(0.5, 0.8))
        vox(n + '_cap', (1.3, 1.3, 0.6), (X, Y, cz + 0.75), c, T['leaf_lt'], parent=parent, bevel=0.08)
        slots = [(*p, 0.8) for p in ring_slots((X, Y, cz), (2.2, 2.2, 1.0), 6, rnd, 0.45)]
    elif tier == 3:   # a leafy young tree
        top = column(n + '_trunk', c, parent, (X, Y, G), 0.75, 3.6, T, rnd)
        branch(n + '_br', c, parent, (X, Y, G + 2.4), (1, 0, 0), 1.0, 0.4, T)
        cz = top + 0.5
        canopy(n + '_can', c, parent, (X, Y, cz), (3.2, 3.2, 1.2), T, rnd, lumps=5, drips=4, drip_len=(0.6, 1.1))
        canopy(n + '_can2', c, parent, (X + 0.2, Y - 0.1, cz + 1.05), (2.2, 2.2, 0.9), T, rnd, lumps=3, drips=0)
        vox(n + '_cap', (1.1, 1.1, 0.5), (X, Y, cz + 1.75), c, T['leaf_lt'], parent=parent, bevel=0.08)
        slots = [(*p, 0.9) for p in ring_slots((X, Y, cz), (3.2, 3.2, 1.2), 6, rnd, 0.65)]
        slots += [(*p, 0.9) for p in ring_slots((X + 0.2, Y - 0.1, cz + 1.05), (2.2, 2.2, 0.9), 3, rnd, 0.45, phase=0.5)]
    else:
        slots = big_tree(tier, n, c, parent, T, rnd, X, Y, G)
    if fruit_col:
        for i, (x, y, z, sz) in enumerate(slots):
            fruit(f'{n}_fruit{i}', c, parent, (x, y, z), sz, fruit_col, T['stem'])
    return slots


def big_tree(tier, n, c, parent, T, rnd, X, Y, G):
    """tiers 4-6: tall trunks with branches, so AJ fits under the canopy"""
    w = {4: 0.95, 5: 1.1, 6: 1.3}[tier]
    hgt = {4: 6.6, 5: 7.0, 6: 7.4}[tier]
    big = {4: 4.6, 5: 5.8, 6: 7.6}[tier]
    top = column(n + '_trunk', c, parent, (X, Y, G), w, hgt, T, rnd)
    for i, (dx, dy) in enumerate(((1, 0), (-1, 0), (0, -1))):   # roots
        vox(f'{n}_root{i}', (0.6 + 0.4 * abs(dx), 0.6 + 0.4 * abs(dy), 0.5), (X + dx * w * 0.6, Y + dy * w * 0.6, G + 0.2), c, T['bark_dk'], parent=parent, bevel=0.06)
    # branches stepping out, like the reference
    for i, (d, zf, L) in enumerate((((-1, 0), 0.55, 1.3), ((0, -1), 0.72, 0.9), ((0, 1), 0.62, 1.0))[: tier - 3]):
        end = branch(f'{n}_br{i}', c, parent, (X, Y, G + hgt * zf), d, L + w / 2, w * 0.55, T)
        column(f'{n}_bru{i}', c, parent, (end[0] - d[0] * w * 0.27, end[1] - d[1] * w * 0.27, end[2]), w * 0.55, hgt * (1 - zf) + 0.3, T, rnd, studded=tier >= 5)
    cz = top + 0.6
    s1 = (big, big, 1.4)
    canopy(n + '_can', c, parent, (X, Y, cz), s1, T, rnd, lumps=6 + tier, drips={4: 6, 5: 8, 6: 12}[tier], drip_len=(0.8, 1.8))
    s2 = (big * 0.72, big * 0.72, 1.2)
    canopy(n + '_can2', c, parent, (X + 0.3, Y - 0.2, cz + 1.25), s2, T, rnd, lumps=5, drips=0)
    s3 = (big * 0.42, big * 0.42, 0.9)
    canopy(n + '_can3', c, parent, (X - 0.2, Y + 0.1, cz + 2.3), s3, T, rnd, lumps=3, drips=0)
    size = {4: 1.15, 5: 1.25, 6: 1.35}[tier]
    slots = [(*p, size) for p in ring_slots((X, Y, cz), s1, 8, rnd, 0.16 * big + 0.25)]
    slots += [(*p, size) for p in ring_slots((X + 0.3, Y - 0.2, cz + 1.25), s2, 4, rnd, 0.16 * big, phase=0.4)]
    if tier >= 5:   # a glowing purple core with light dripping out of it
        vox(n + '_core', (big * 0.55, big * 0.55, 1.2), (X, Y, cz - 1.0), c, T['core'], parent=parent, bevel=0.1)
        n_streams = 4 if tier == 5 else 10
        for i, p in enumerate(under_canopy((X, Y, cz - 0.95), (big * 0.55, big * 0.55, 1.0), rnd, n_streams, inset=0.15)):
            L = rnd.uniform(1.2, 2.6)
            vox(f'{n}_stream{i}', (0.14, 0.14, L), (p[0], p[1], p[2] - L / 2 + 0.2), c, T['stream'], parent=parent, bevel=0.04)
    if tier == 6:   # mythic: sparkles, a rune ring round the plot, purple leaves, a purple light inside
        for i in range(18):
            a = rnd.uniform(0, 2 * math.pi)
            r = rnd.uniform(big * 0.45, big * 0.7)
            p = (X + math.cos(a) * r, Y + math.sin(a) * r, rnd.uniform(G + 1.5, cz + 3.5))
            s = rnd.uniform(0.2, 0.34)
            vox(f'{n}_spark{i}', (s, s, s), p, c, T['spark'], rot=(rnd.uniform(0, 1), rnd.uniform(0, 1), rnd.uniform(0, 1)), parent=parent, bevel=0.02)
        ring = mat('ring', (0.7, 0.4, 1.0), emit=2.0, emit_col=(0.6, 0.3, 1.0), var=0)
        R = 2.9
        for i in range(32):
            a = i / 32 * 2 * math.pi
            vox(f'{n}_rune{i}', (0.42 if i % 4 else 0.26, 0.12, 0.05 if i % 4 else 0.16), (X + math.cos(a) * R, Y + math.sin(a) * R, 0.03), c, ring,
                rot=(0, 0, a + math.pi / 2), parent=parent, bevel=0.02)
        purp = mat('leaf_purple', (0.5, 0.35, 0.75), var=0.25, scale=6)
        for i in range(6):   # leaves turning purple near the core
            a = i / 6 * 2 * math.pi + 0.4
            vox(f'{n}_purpleleaf{i}', (1.2, 1.2, 0.7), (X + math.cos(a) * big * 0.3, Y + math.sin(a) * big * 0.3, cz - 0.55), c, purp, parent=parent, bevel=0.08)
        if not EXPORT:
            lt = bpy.data.lights.new(n + '_glow', 'POINT')
            lt.energy = 900
            lt.color = (0.75, 0.45, 1.0)
            lt.shadow_soft_size = 1.5
            lo = bpy.data.objects.new(n + '_glow', lt)
            c.objects.link(lo)
            lo.parent = parent
            lo.location = (X, Y, cz - 1.8)
    return slots
