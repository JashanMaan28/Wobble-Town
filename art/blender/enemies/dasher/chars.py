# The Leaf Dasher, Blossom Vale's runner: fast and frail. Built with ../foe.py.
#
# A lean little leaf-ninja: a green hood with a big leaf crest sweeping back, a dark mask over the mouth and sharp
# yellow eyes, a light-green vest over a dark bodysuit, and a long leaf scarf streaming behind him. He runs the
# ninja way, leaning hard forward with both arms swept back.

DASHER_GREEN = hx('#7ac06a')
DASHER_DARK = hx('#3a5a2a')


def _leaf(n, pc, base, d, length, width, m, rib=None, up=(0, 0, 1)):
    """a leaf: a flattened ellipsoid from base along d, its flat side facing `up`, with a midrib"""
    d = Vector(d).normalized()
    ctr = Vector(base) + d * length / 2
    q = d.to_track_quat('Y', 'Z')
    out = [ell(n, tuple(ctr), (width / 2, length / 2, 0.035), pc, m, rot=tuple(q.to_euler('XYZ')), seg=12, rings=6)]
    if rib:
        out.append(stick(n + '_rib', Vector(base) + d * 0.02, Vector(base) + d * length * 0.9, 0.02, 0.008, pc, rib, None, seg=5))
    return out


def dasher(c):
    F = Foe('dasher', c)
    green = mat('dasher_green', DASHER_GREEN, var=0.08)
    dark = mat('dasher_dark', DASHER_DARK, var=0.08)
    leafm = mat('dasher_leaf', tone(DASHER_GREEN, 1.1), var=0.1, scale=12)
    rib = mat('dasher_rib', tone(DASHER_DARK, 1.2), var=0.05)
    P = {'top': dark, 'pants': dark, 'skin': mat('dasher_skin', (0.92, 0.76, 0.6), var=0.04), 'head': green,
         'shoe': mat('dasher_shoe', (0.2, 0.28, 0.16), var=0.06), 'hand': dark}
    hum(F, P, leg=0.85, tw=0.8, td=0.5, th=0.75, hd=0.86, aw=0.26, al=0.74, lw=0.32, gap=0.2, hand=0.5)
    A, hc, hs = F.A, F.at['hc'], F.at['hs']
    head, torso = F['head'], F['torso']
    hip, neck = F.at['hip'], F.at['neck']
    fy = hc.y - hs * 0.96

    # ---- the face: a skin-coloured eye band, a dark mask below, sharp yellow eyes
    rbox(A + '_band', (0.72, 0.06, 0.3), (0, fy, hc.z + 0.04), 0.1, head, P['skin'], cuts=1)
    rbox(A + '_mask', (0.8, 0.07, 0.3), (0, fy - 0.005, hc.z - 0.24), 0.1, head, dark, cuts=1)
    foe_eyes(A, head, (0, fy - 0.03, hc.z + 0.04), 0.17, 0.15, 0.16, iris=mat('dasher_iris', (1.0, 0.8, 0.15), var=0, emit=0.3),
             angry=0.5, brow=dark)
    # ---- the leaf crest on the hood, sweeping back, and two leaves for a tail
    _leaf(A + '_crest', head, (0, hc.y - 0.2, hc.z + hs - 0.05), (0, 0.8, 0.55), 1.0, 0.45, leafm, rib)
    for s in (-1, 1):
        _leaf(f'{A}_tail{s}', head, (0.1 * s, hc.y + hs - 0.05, hc.z + 0.05), (0.35 * s, 1, 0.05), 0.75, 0.3, leafm, rib)
    # ---- the vest, a belt, and the leaf scarf streaming behind
    rbox(A + '_vest', (0.86, 0.56, 0.6), (0, 0, hip + 0.45), 0.1, torso, green)
    rbox(A + '_belt', (0.84, 0.54, 0.12), (0, 0, hip + 0.1), 0.04, torso, mat('dasher_belt', (0.45, 0.32, 0.18), var=0.1), cuts=1)
    rbox(A + '_scarf', (0.7, 0.62, 0.16), (0, 0, neck), 0.07, torso, leafm, cuts=1)
    for s, ln in ((-1, 1.15), (1, 0.9)):
        _leaf(f'{A}_scarf{s}', torso, (0.12 * s, 0.28, neck), (0.25 * s, 1, 0.25), ln, 0.26, leafm, rib)
    for side, s in (('R', -1), ('L', 1)):   # leaf pads on the shoulders, wraps on the shins
        _leaf(f'{A}_pad{side}', F['arm' + side], (0.48 * s, -0.05, F.at['sh'] + 0.12), (0.6 * s, 0, -0.35), 0.4, 0.3, leafm)
        rbox(f'{A}_shin{side}', (0.36, 0.38, 0.12), (0.2 * s, 0, 0.36), 0.04, F['leg' + side], green, cuts=1)
    return F


def dasher_clips(F, n):
    # the ninja run: leaning hard forward, arms swept back, quick long strides; the scarf and crest stream behind
    back = {F.node('armR'): ((0.9, 0, -0.25), None), F.node('armL'): ((0.9, 0, 0.25), None), F.node('head'): ((-0.25, 0, 0), None)}
    walk_clip(F, n, period=0.42, stride=0.85, arms=0.12, bob=0.14, sway=0.08, lean=0.38, base=back)
