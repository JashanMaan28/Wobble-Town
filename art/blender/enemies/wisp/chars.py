# The Frost Wisp: frostborn (fire does double, everything else less). Built with ../foe.py.
#
# A little ghost of ice floating over the ground: a round, softly glowing head-body with big dark-blue eyes and
# frosty cheeks, a crown of ice shards, a tail of mist curling down behind it, two floating mittens for hands and
# three snowflake crystals circling it.

WISP_ICE = hx('#b0e8ff')
WISP_WHITE = hx('#ffffff')


def wisp(c):
    F = Foe('wisp', c)
    A = F.A
    ice = mat('wisp_ice', WISP_ICE, var=0.05, emit=0.35)
    white = mat('wisp_white', WISP_WHITE, var=0.02, emit=0.3)
    shard = mat('wisp_shard', (0.6, 0.88, 1.0), rough=0.15, metal=0.1, var=0, emit=0.6)
    k = M()
    z = 1.45
    t = F.part('torso', None, (0, 0, z))
    ell(A + '_body', (0, 0, z), (0.62, 0.56, 0.58), t, ice)
    for i, (y, zz, r) in enumerate(((0.12, z - 0.55, 0.42), (0.3, z - 0.88, 0.3), (0.48, z - 1.08, 0.2), (0.66, z - 1.15, 0.12))):
        ell(f'{A}_mist{i}', (0, y, zz), (r, r, r * 0.9), t, ice if i < 2 else white, seg=12, rings=7)
    fy = -0.5
    foe_eyes(A, t, (0, fy, z + 0.05), 0.2, 0.2, 0.26, iris=mat('wisp_iris', hx('#1864ab'), var=0, emit=0.2), angry=0.15, lid=False,
             brow=mat('wisp_brow', (0.3, 0.55, 0.8), var=0))
    for s in (-1, 1):
        ell(f'{A}_cheek{s}', (0.35 * s, -0.46, z - 0.15), (0.1, 0.04, 0.06), t, mat('wisp_blush', (0.55, 0.8, 1.0), var=0, emit=0.4), seg=8, rings=5)
    ell(A + '_mouth', (0, -0.55, z - 0.2), (0.07, 0.04, 0.06), t, mat('wisp_mouth', (0.15, 0.3, 0.55), var=0), seg=8, rings=5)
    for i in range(7):   # the crown of shards
        a = (i - 3) * 0.32
        lock(f'{A}_shard{i}', (math.sin(a) * 0.4, 0.05 + abs(a) * 0.1, z + 0.4 + math.cos(a) * 0.08), (math.sin(a) * 0.8, 0.2, 1), 0.38 + (0.25 if i == 3 else 0.12 * (i % 2)), 0.09, t, shard, None, seg=5)
    for side, s in (('R', -1), ('L', 1)):   # floating mittens
        a = F.part('arm' + side, 'torso', (0.7 * s, -0.1, z - 0.15))
        ell(f'{A}_mitt{side}', (0.85 * s, -0.15, z - 0.25), (0.17, 0.15, 0.2), a, white, seg=10, rings=7)
        ell(f'{A}_thumb{side}', (0.78 * s, -0.27, z - 0.17), (0.07, 0.07, 0.08), a, white, seg=8, rings=5)
    o = F.part('orbit', 'torso', (0, 0, z))
    for i in range(3):   # snowflakes circling it
        a = FOE_TAU * i / 3
        p = Vector((math.cos(a) * 1.05, math.sin(a) * 1.05, z - 0.3 + 0.25 * i))
        for j in range(3):
            rbox(f'{A}_flake{i}{j}', (0.28, 0.03, 0.05), tuple(p), 0.01, o, shard, rot=(0, j * math.pi / 3, a), cuts=1)
    return F


def wisp_clips(F, n):
    # drifting along: it bobs and sways, the mitts bob out of time, the tail trails, the snowflakes circle
    def at(ph):
        return {
            F.A: (None, (0, 0, 0.15 * math.sin(ph))),
            F.node('torso'): ((0.08 + 0.05 * math.sin(ph), 0, 0.1 * math.sin(ph)), None),
            F.node('armL'): (None, (0, 0, 0.1 * math.sin(ph + 1.2))), F.node('armR'): (None, (0, 0, 0.1 * math.sin(ph + 2.8))),
            F.node('orbit'): ((0, 0, ph), None),
        }
    loop_clip(F, n, 'walk', 1.8, at, steps=24)
