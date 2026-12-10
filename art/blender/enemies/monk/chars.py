# The Cloud Monk of the Skyfall Shrine: heals everything near it. Built with ../foe.py.
#
# A serene little monk in a cream robe with a green sash and collar, a wide straw kasa with a green band, eyes
# closed in calm, a green mark on the brow; a staff topped by a glowing jade orb in his right hand, and a puffy
# cloud floating behind his back like a halo.

MONK_CREAM = hx('#f4f0e0')
MONK_GREEN = hx('#60a060')


def monk(c):
    F = Foe('monk', c)
    cream = mat('monk_cream', MONK_CREAM, var=0.06, scale=10)
    green = mat('monk_green', MONK_GREEN, var=0.06)
    skin = mat('monk_skin', (0.95, 0.8, 0.66), var=0.04)
    P = {'top': cream, 'pants': cream, 'skin': skin, 'shoe': mat('monk_sandal', (0.6, 0.45, 0.28), var=0.1), 'hand': skin}
    hum(F, P, leg=0.72, tw=0.95, td=0.62, th=0.9, hd=0.92, aw=0.32, al=0.72, lw=0.38, gap=0.22, hand=0.5, pose={'R': (-0.45, 0.1, 0)})
    A, hc, hs = F.A, F.at['hc'], F.at['hs']
    head, torso = F['head'], F['torso']
    hip, neck = F.at['hip'], F.at['neck']
    k = M()
    fy = hc.y - hs * 0.96
    # ---- the robe: a skirt over the legs, a crossed green collar, the sash
    cyl(A + '_skirt', (0, 0, hip - 0.22), 0.62, 0.5, 0.62, torso, cream, seg=16)
    for s in (-1, 1):
        slab(f'{A}_collar{s}', (0.3 * s, -0.3, neck), (-0.12 * s, -0.33, hip + 0.3), 0.14, 0.05, torso, green, None)
    rbox(A + '_sash', (1.0, 0.67, 0.16), (0, 0, hip + 0.15), 0.05, torso, green, cuts=1)
    slab(A + '_sashend', (0.25, -0.34, hip + 0.1), (0.3, -0.38, hip - 0.35), 0.13, 0.04, torso, green, None)
    for side, s in (('R', -1), ('L', 1)):   # wide sleeves
        rbox(f'{A}_cuff{side}', (0.42, 0.44, 0.18), (s * 0.66, 0, F.at['sh'] - 0.48), 0.06, F['arm' + side], cream, cuts=1)
    # ---- the face: eyes closed in calm, a little smile, the mark on his brow
    for s in (-1, 1):
        for j, (dx, dz, r) in enumerate(((-0.06, 0.0, 0.3), (0.06, 0.0, -0.3))):
            rbox(f'{A}_lash{s}{j}', (0.1, 0.04, 0.035), (0.2 * s + dx, fy - 0.01, hc.z - 0.02 - abs(dx) * 0.4), 0.015, head, k['black'], rot=(0, r, 0), cuts=1)
        ell(f'{A}_blush{s}', (0.32 * s, fy - 0.005, hc.z - 0.17), (0.09, 0.02, 0.045), head, mat('monk_blush', (0.95, 0.6, 0.55), var=0), seg=8, rings=5)
    rbox(A + '_smile', (0.14, 0.04, 0.035), (0, fy - 0.01, hc.z - 0.25), 0.015, head, k['mouth'], cuts=1)
    ell(A + '_mark', (0, fy - 0.01, hc.z + 0.18), (0.05, 0.02, 0.05), head, mat('monk_jademark', MONK_GREEN, var=0, emit=0.8), seg=8, rings=5)
    # ---- the kasa: a wide straw cone with a green band
    straw = mat('monk_straw', (0.85, 0.74, 0.5), var=0.15, scale=24)
    top = F.at['top']
    cyl(A + '_kasa', (0, hc.y, top - 0.02), 0.95, 0.08, 0.42, head, straw, seg=20)
    cyl(A + '_band', (0, hc.y, top - 0.18), 0.82, 0.78, 0.08, head, green, seg=20)
    ell(A + '_knob', (0, hc.y, top + 0.2), (0.08, 0.08, 0.06), head, green, seg=8, rings=5)
    # ---- the staff and its jade orb
    hr = F.at['hand_R']
    wood = mat('monk_wood', (0.55, 0.38, 0.22), var=0.15, scale=20)
    stick(A + '_staff', Vector((hr.x, hr.y - 0.05, 0.1)), Vector((hr.x, hr.y - 0.05, 2.4)), 0.05, 0.05, F['armR'], wood, None, seg=8)
    jade = mat('monk_jade', (0.45, 0.95, 0.55), var=0, emit=1.3)
    ell(A + '_orb', (hr.x, hr.y - 0.05, 2.55), (0.17, 0.17, 0.17), F['armR'], jade, seg=12, rings=8)
    for s in (-1, 1):
        lock(f'{A}_prong{s}', (hr.x, hr.y - 0.05, 2.36), (0.5 * s, 0, 1), 0.3, 0.04, F['armR'], mat('monk_gold', (0.9, 0.72, 0.3), rough=0.3, metal=0.4, var=0.03), None, seg=5)
    # ---- the cloud behind his back
    cloud = mat('monk_cloud', (1.0, 1.0, 1.0), var=0.02, emit=0.35)
    puffs = [((0, 0.55, neck + 0.2), 0.32), ((-0.32, 0.55, neck + 0.05), 0.25), ((0.32, 0.55, neck + 0.05), 0.25),
             ((-0.55, 0.5, neck - 0.18), 0.2), ((0.55, 0.5, neck - 0.18), 0.2), ((0, 0.62, neck - 0.1), 0.26)]
    blobs(A + '_cloud', puffs, torso, cloud)
    return F


def monk_clips(F, n):
    # an unhurried walk, the staff planted with each step, the cloud bobbing behind
    walk_clip(F, n, period=0.95, stride=0.3, arms=0.25, bob=0.06, sway=0.05,
              extra=lambda ph: {F.node('armR'): ((0.12 * math.sin(ph), 0, 0), (0, 0, 0.05 * math.cos(ph)))})
