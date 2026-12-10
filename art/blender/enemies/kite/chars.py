# The Storm Kite of the Skyfall Shrine: it flies. Built with ../foe.py.
#
# A living paper kite: a diamond of cream paper on bamboo spars with a red border, an angry face painted on it and a
# yellow lightning bolt on its brow, red streamers at its sides and a long tail of bows that ripples behind it. Its
# sail leans back so the face is seen from above.

KITE_PAPER = hx('#f0e0a0')
KITE_RED = hx('#c03a3a')


def kite(c):
    F = Foe('kite', c)
    A = F.A
    paper = mat('kite_paper', KITE_PAPER, var=0.08, scale=14)
    red = mat('kite_red', KITE_RED, var=0.06)
    bamboo = mat('kite_bamboo', (0.62, 0.5, 0.28), var=0.12, scale=20)
    bolt = mat('kite_bolt', (1.0, 0.85, 0.2), var=0, emit=1.2)
    k = M()
    z = 1.05
    lean = -0.95   # the sail leans back this far from upright (its face turned up)
    t = F.part('torso', None, (0, 0, z))
    R = Euler((lean, 0, 0)).to_matrix()

    def on(x, zz, d=0.0):
        """a point on the sail: x across, zz up it, d out of its painted face"""
        return Vector((0, 0, z)) + R @ Vector((x, -d, zz))

    def flat(name, size, x, zz, d, m, tilt=0.0, r=0.03):
        """a flat piece lying on the sail (turned `tilt` in its plane)"""
        o = rbox(name, (size[0], 0.03, size[1]), (0, 0, 0), r, t, m, rot=(0, tilt, 0), cuts=1)
        o.data.transform(Matrix.Translation(on(x, zz, d)) @ R.to_4x4())
        return o

    def diamond(name, half, d, th, m):
        """a flat diamond (a plate too thin to round: built from its corners, so the decimator leaves it alone)"""
        bm = bmesh.new()
        vs = [bm.verts.new(on(x * half, y * half, d)) for x, y in ((0, 0.95), (0.85, 0), (0, -1.25), (-0.85, 0))]
        bm.faces.new(vs)
        bmesh.ops.solidify(bm, geom=bm.faces[:], thickness=th)
        return _finish(bm, name, t, m, (0, 0, 0), None, smooth=False)

    # the diamond: the red border behind the paper
    diamond(A + '_border', 0.92, -0.02, 0.03, red)
    diamond(A + '_sail', 0.84, 0.0, 0.03, paper)
    stick(A + '_spar1', on(0, -1.1, -0.06), on(0, 0.85, -0.06), 0.03, 0.03, t, bamboo, None, seg=6)
    stick(A + '_spar2', on(-0.78, 0, -0.06), on(0.78, 0, -0.06), 0.03, 0.03, t, bamboo, None, seg=6)
    # the face, painted on
    ink = k['black']
    for s in (-1, 1):
        flat(f'{A}_eye{s}', (0.24, 0.14), 0.2 * s, 0.12, 0.03, ink, tilt=0.25 * s)
        flat(f'{A}_pupil{s}', (0.08, 0.08), 0.17 * s, 0.1, 0.05, mat('kite_eye', (1, 1, 1), var=0, emit=0.4))
        flat(f'{A}_brow{s}', (0.3, 0.06), 0.2 * s, 0.27, 0.03, ink, tilt=0.45 * s)
        flat(f'{A}_cheek{s}', (0.14, 0.07), 0.33 * s, -0.06, 0.03, red)
    flat(A + '_mouth', (0.38, 0.12), 0, -0.2, 0.03, red, r=0.05)
    for s in (-1, 1):
        flat(f'{A}_fang{s}', (0.06, 0.09), 0.1 * s, -0.17, 0.05, k['teeth'], r=0.02)
    bm = bmesh.new()   # the bolt on its brow
    pts = [(-0.05, 0.62), (0.08, 0.62), (0.02, 0.5), (0.1, 0.5), (-0.06, 0.3), (-0.01, 0.44), (-0.09, 0.44)]
    vs = [bm.verts.new(on(x, y, 0.03)) for x, y in reversed(pts)]
    bm.faces.new(vs)
    bmesh.ops.solidify(bm, geom=bm.faces[:], thickness=0.03)
    _finish(bm, A + '_bolt', t, bolt, (0, 0, 0), None, smooth=False)
    for s in (-1, 1):   # streamers off its side corners
        a, b = on(0.75 * s, 0, 0), on(0.85 * s, -0.25, 0) + Vector((0, 0.45, -0.15))
        slab(f'{A}_streamer{s}', a, b, 0.06, 0.015, t, red, None)
        slab(f'{A}_streamerb{s}', b, b + Vector((0.05 * s, 0.35, -0.12)), 0.06, 0.015, t, bolt, None)
    # the tail: a chain of string with bows, rippling
    base = on(0, -1.1, 0)
    prev = 'torso'
    seg_len = 0.42
    for i in range(4):
        key = f'tail{i}'
        p0 = base + Vector((0, i * seg_len * 0.93, -i * seg_len * 0.35))
        p1 = p0 + Vector((0, seg_len * 0.93, -seg_len * 0.35))
        tl = F.part(key, prev, tuple(p0))
        stick(f'{A}_string{i}', p0, p1, 0.015, 0.015, tl, mat('kite_string', (0.9, 0.88, 0.8), var=0), None, seg=4)
        bow = red if i % 2 == 0 else bolt
        for s in (-1, 1):
            ell(f'{A}_bow{i}{s}', tuple(p1 + Vector((0.1 * s, 0, 0))), (0.12, 0.03, 0.07), tl, bow, rot=(0, 0.3 * s, 0), seg=8, rings=5)
        ell(f'{A}_knot{i}', tuple(p1), (0.04, 0.04, 0.04), tl, bow, seg=6, rings=4)
        prev = key
    return F


def kite_clips(F, n):
    # fluttering on the wind: the sail rocks and dips, each bow of the tail following the one before
    def at(ph):
        out = {F.node('torso'): ((0.1 * math.sin(ph), 0.15 * math.sin(ph + 0.5), 0.1 * math.sin(ph)), None),
               F.A: (None, (0, 0, 0.1 * math.sin(2 * ph)))}
        for i in range(4):
            out[F.node(f'tail{i}')] = ((0.2 * math.sin(ph - i * 0.9), 0, 0.35 * math.sin(ph - i * 0.9 - 0.5)), None)
        return out
    loop_clip(F, n, 'walk', 1.3, at, steps=26)
