# The Glacier Golem: huge, slow, frostborn. Built with ../foe.py.
#
# A walking glacier: an angular chest of blue ice with a glowing core showing through its cracks, snow heaped on
# its shoulders and crown, crystal spikes along its back, a small head sunk in front with deep-blue glowing eyes and
# an icicle beard, huge blocky fists hung with icicles, short legs.

GOLEM_ICE = hx('#80c0e0')
GOLEM_SNOW = hx('#e0f4ff')


def golem(c):
    F = Foe('golem', c)
    A = F.A
    ice = mat('golem_ice', GOLEM_ICE, rough=0.25, metal=0.1, var=0.1, scale=5)
    deep = mat('golem_deep', tone(GOLEM_ICE, 0.72), rough=0.3, metal=0.1, var=0.08)
    snow = mat('golem_snow', GOLEM_SNOW, rough=0.9, var=0.05)
    crystal = mat('golem_crystal', (0.55, 0.85, 1.0), rough=0.1, var=0, emit=0.7)
    core = mat('golem_core', (0.35, 0.75, 1.0), var=0, emit=1.6)
    for side, s in (('R', -1), ('L', 1)):
        l = F.part('leg' + side, None, (0.52 * s, 0, 0.9))
        vox(f'{A}_leg{side}', (0.66, 0.7, 0.8), (0.52 * s, 0, 0.5), l, deep, rot=(0, 0, 0.1 * s))
        vox(f'{A}_foot{side}', (0.8, 0.95, 0.28), (0.54 * s, -0.08, 0.14), l, ice)
    t = F.part('torso', None, (0, 0, 0.9))
    vox(A + '_hips', (1.5, 1.1, 0.5), (0, 0, 1.05), t, deep)
    vox(A + '_chest', (2.05, 1.4, 1.35), (0, 0.05, 1.85), t, ice, rot=(0.08, 0, 0))
    vox(A + '_chestplate', (1.2, 0.3, 0.8), (0, -0.66, 1.9), t, deep, rot=(0.15, 0, 0.1))
    ell(A + '_core', (0, -0.8, 1.9), (0.22, 0.08, 0.22), t, core, seg=10, rings=6)
    for i, (a, b) in enumerate((((0, 2.12), (-0.32, 1.7)), ((0, 2.12), (0.3, 1.72)), ((0, 1.68), (0.02, 1.52)))):
        slab(f'{A}_crack{i}', (a[0], -0.83, a[1]), (b[0], -0.83, b[1]), 0.06, 0.04, t, core, None)
    for s in (-1, 1):
        ell(f'{A}_snow{s}', (0.8 * s, 0.05, 2.55), (0.55, 0.6, 0.2), t, snow, seg=12, rings=6)
    for i, (x, y, zz, d, ln) in enumerate(((0, 0.75, 2.2, (0, 1, 0.8), 0.75), (-0.5, 0.7, 2.0, (-0.4, 1, 0.6), 0.6), (0.5, 0.7, 2.05, (0.4, 1, 0.7), 0.65),
                                          (-0.25, 0.75, 1.55, (-0.2, 1, 0.3), 0.45), (0.3, 0.75, 1.5, (0.3, 1, 0.3), 0.5), (0.95, 0.2, 2.55, (0.5, 0.3, 1), 0.5),
                                          (-0.95, 0.2, 2.55, (-0.5, 0.3, 1), 0.55))):
        lock(f'{A}_spike{i}', (x, y, zz), d, ln, 0.16, t, crystal, None, seg=5)
    h = F.part('head', 'torso', (0, -0.4, 2.5))
    vox(A + '_head', (0.78, 0.7, 0.6), (0, -0.55, 2.68), h, ice)
    ell(A + '_cap', (0, -0.5, 3.0), (0.45, 0.4, 0.14), h, snow, seg=12, rings=6)
    foe_eyes(A, h, (0, -0.91, 2.72), 0.18, 0.16, 0.11, glow=mat('golem_eye', (0.15, 0.4, 1.0), var=0, emit=2.0))
    rbox(A + '_brow', (0.7, 0.12, 0.1), (0, -0.92, 2.86), 0.03, h, deep, cuts=1)
    for i in range(5):
        lock(f'{A}_beard{i}', (-0.24 + 0.12 * i, -0.86, 2.42), (0, -0.1, -1), 0.22 + 0.08 * (i % 2) + (0.1 if i == 2 else 0), 0.06, h, crystal, None, seg=5)
    for side, s in (('R', -1), ('L', 1)):
        a = F.part('arm' + side, 'torso', (1.2 * s, 0.05, 2.35))
        vox(f'{A}_upper{side}', (0.65, 0.65, 0.75), (1.3 * s, 0.05, 2.0), a, ice, rot=(0, 0.1 * s, 0))
        vox(f'{A}_fore{side}', (0.7, 0.7, 0.6), (1.36 * s, -0.02, 1.38), a, deep)
        vox(f'{A}_fist{side}', (0.95, 0.9, 0.75), (1.4 * s, -0.1, 0.8), a, ice)
        ell(f'{A}_fistsnow{side}', (1.4 * s, -0.1, 1.18), (0.4, 0.4, 0.1), a, snow, seg=10, rings=5)
        for j in range(3):
            lock(f'{A}_icicle{side}{j}', (1.4 * s + (j - 1) * 0.25, -0.1 + 0.15 * (j % 2), 0.43), (0, 0, -1), 0.18 + 0.05 * j, 0.06, a, crystal, None, seg=5)
    return F


def golem_clips(F, n):
    # slow, grinding steps: the whole glacier rolls with each one
    walk_clip(F, n, period=1.25, stride=0.28, arms=0.3, bob=0.1, sway=0.1, lean=0.05,
              extra=lambda ph: {F.node('torso'): ((0, 0.07 * math.sin(ph), 0), None)})
