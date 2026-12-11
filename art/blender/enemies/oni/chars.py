# The Oni Warlord, boss of Blossom Vale: he regenerates once he is angry. Built with ../foe.py.
#
# A huge red oni: bare, muscled chest, a wild dark mane, two curving ivory horns, glowing yellow eyes under heavy
# brows and a fanged grin, gold cuffs and earrings, a white sacred rope round his waist over a tiger-striped
# loincloth, and a studded iron kanabo raised in his right hand. He roars when his phase turns.

ONI_RED = hx('#c0302a')
ONI_DARK = hx('#2a1a1a')


def oni(c):
    F = Foe('oni', c)
    red = mat('oni_red', ONI_RED, var=0.1, scale=6)
    deep = mat('oni_deep', tone(ONI_RED, 0.75), var=0.08)
    tiger = mat('oni_tiger', (0.95, 0.68, 0.18), var=0.08)
    dark = mat('oni_dark', ONI_DARK, var=0.1, scale=10)
    gold = mat('oni_gold', (0.95, 0.75, 0.25), rough=0.3, metal=0.4, var=0.03)
    ivory = mat('oni_ivory', (0.95, 0.9, 0.78), var=0.05)
    k = M()
    P = {'top': red, 'pants': tiger, 'skin': red, 'shoe': deep, 'hand': red}
    hum(F, P, leg=1.3, tw=2.0, td=1.2, th=1.55, hd=1.25, aw=0.62, al=1.45, lw=0.72, gap=0.46, r=0.22, head_r=0.32, hand=0.6,
        pose={'R': (-0.85, 0.25, 0)})
    A, hc, hs = F.A, F.at['hc'], F.at['hs']
    head, torso = F['head'], F['torso']
    hip, neck, sh = F.at['hip'], F.at['neck'], F.at['sh']
    fy = hc.y - hs * 0.96
    # ---- the body: pecs, abs, the rope belt over a dark sash
    for s in (-1, 1):
        ell(f'{A}_pec{s}', (0.48 * s, -0.55, neck - 0.42), (0.46, 0.14, 0.34), torso, red, seg=12, rings=7)
    for i in range(3):
        for s in (-1, 1):
            rbox(f'{A}_ab{i}{s}', (0.32, 0.08, 0.22), (0.2 * s, -0.6, hip + 0.75 - i * 0.26), 0.07, torso, deep, cuts=1)
    rbox(A + '_sash', (2.06, 1.26, 0.3), (0, 0, hip + 0.18), 0.1, torso, dark)
    rbox(A + '_rope', (2.14, 1.34, 0.2), (0, 0, hip + 0.38), 0.1, torso, ivory)   # the sacred rope, twisted
    for i in range(6):
        rbox(f'{A}_twist{i}', (0.05, 0.04, 0.24), (-0.75 + 0.3 * i, -0.68, hip + 0.38), 0.02, torso, mat('oni_twist', (0.7, 0.62, 0.48), var=0), rot=(0, 0.6, 0), cuts=1)
    ell(A + '_knot', (0, -0.7, hip + 0.38), (0.2, 0.1, 0.17), torso, ivory, seg=10, rings=6)
    for s in (-1, 1):   # paper streamers hanging from the rope, folded in steps
        for j in range(3):
            rbox(f'{A}_shide{s}{j}', (0.14, 0.03, 0.16), (0.4 * s + 0.05 * s * (j % 2), -0.7, hip + 0.22 - j * 0.15), 0.01, torso, k['teeth'], cuts=1)
    # tiger stripes on the loincloth, bare red shins
    for side, s in (('R', -1), ('L', 1)):
        leg = F['leg' + side]
        x = 0.46 * s
        rbox(f'{A}_shin{side}', (0.76, 0.8, 0.62), (x, 0, 0.42), 0.2, leg, red)
        rbox(f'{A}_ankle{side}', (0.8, 0.84, 0.14), (x, 0, 0.7), 0.05, leg, gold, cuts=1)
        for j in range(3):
            slab(f'{A}_stripe{side}{j}', (x - 0.3, -0.38, 0.95 + j * 0.15), (x + 0.3, -0.38, 0.85 + j * 0.15), 0.07, 0.04, leg, dark, None)
            slab(f'{A}_stripeb{side}{j}', (x - 0.3, 0.38, 0.85 + j * 0.15), (x + 0.3, 0.38, 0.95 + j * 0.15), 0.07, 0.04, leg, dark, None)
        for j in (-1, 0, 1):
            lock(f'{A}_toenail{side}{j}', (x + 0.2 * j, -0.5, 0.08), (0, -1, 0), 0.12, 0.06, leg, ivory, None, seg=5)
    # ---- the head: mane, horns, ears, the face
    for i in range(14):   # the wild mane, sticking out behind and to the sides
        a = math.pi * (i / 13) - math.pi / 2
        base = Vector((math.sin(a) * hs * 0.9, hc.y + hs * 0.3 + math.cos(a) * 0.15, hc.z + 0.25 + math.cos(a) * 0.35))
        lock(f'{A}_mane{i}', base, (math.sin(a) * 1.0, 0.8, 0.3 - abs(math.sin(a)) * 0.6), 0.7 + 0.2 * (i % 3), 0.24, head, dark, None, seg=6)
    rbox(A + '_hairtop', (1.32, 1.2, 0.3), (0, hc.y + 0.05, hc.z + hs - 0.02), 0.14, head, dark)
    for s in (-1, 1):
        horn(f'{A}_horn{s}', head, (0.38 * s, hc.y - 0.1, hc.z + hs + 0.05), (0.45 * s, 0.1, 1), 0.85, 0.16, ivory, bend=0.15)
        lock(f'{A}_ear{s}', (hs * s, hc.y, hc.z + 0.05), (s, 0.25, 0.3), 0.35, 0.12, head, red, None, seg=6)
        ell(f'{A}_earring{s}', (hs * s + 0.12 * s, hc.y - 0.05, hc.z - 0.2), (0.07, 0.07, 0.07), head, gold, seg=8, rings=5)
    foe_eyes(A, head, (0, fy, hc.z + 0.12), 0.27, 0.26, 0.2, iris=mat('oni_iris', (1.0, 0.85, 0.2), var=0, emit=0.9), angry=0.5, brow=dark)
    ell(A + '_nose', (0, fy - 0.08, hc.z - 0.08), (0.14, 0.1, 0.1), head, deep, seg=8, rings=6)
    foe_mouth(A, head, (0, fy, hc.z - 0.33), 0.6, 0.16, fangs=2, upper=2)
    # ---- gold cuffs on both forearms (posed with the arm), and the kanabo
    for side, s in (('R', -1), ('L', 1)):
        x = s * (1.0 + 0.31 + 0.03)
        cuff = rbox(f'{A}_cuff{side}', (0.7, 0.72, 0.22), (x, 0, sh - 1.05), 0.08, F['arm' + side], gold, cuts=1)
        if side == 'R':
            cuff.data.transform(Matrix.Translation(Vector((x, 0, sh))) @ Euler((-0.85, 0.25, 0)).to_matrix().to_4x4() @ Matrix.Translation(-Vector((x, 0, sh))))
    hr = F.at['hand_R']
    iron = mat('oni_iron', (0.25, 0.25, 0.28), rough=0.45, metal=0.35, var=0.08)
    d = Vector((0.1, -0.3, 1)).normalized()
    stick(A + '_grip', hr - d * 0.35, hr + d * 0.35, 0.1, 0.1, F['armR'], mat('oni_wrap', (0.35, 0.15, 0.12), var=0.1), None, seg=8)
    stick(A + '_club', hr + d * 0.3, hr + d * 2.4, 0.18, 0.32, F['armR'], iron, None, seg=10)
    perp = d.orthogonal().normalized()
    for i in range(5):
        for j in range(5):
            a = FOE_TAU * (j + 0.5 * (i % 2)) / 5
            q = Quaternion(d, a) @ perp
            r = 0.2 + 0.11 * i / 4
            lock(f'{A}_stud{i}{j}', hr + d * (0.75 + i * 0.38) + q * (r - 0.03), tuple(q), 0.16, 0.07, F['armR'], gold if i == 4 else iron, None, seg=4)
    return F


def oni_clips(F, n):
    # a heavy, swaggering stride with the kanabo shouldered; a roar with the club raised high
    walk_clip(F, n, period=1.05, stride=0.35, arms=0.3, bob=0.12, sway=0.1, lean=0.04,
              extra=lambda ph: {F.node('armR'): ((0.3 * math.sin(ph), 0, 0), None), F.node('head'): ((0, 0, -0.06 * math.sin(ph)), None)})
    roar_clip(F, n, up={F.node('torso'): ((-0.25, 0, 0), None), F.node('head'): ((-0.5, 0, 0), None),
                        F.node('armR'): ((-1.9, 0.3, 0), None), F.node('armL'): ((-2.2, -0.6, 0), None)})
