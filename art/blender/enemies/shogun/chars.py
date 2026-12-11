# The Chrome Shogun, boss of the Neon Undercity: armoured, he raises a new shield at each phase. Built with ../foe.py.
#
# A samurai warlord in chrome armour over a dark suit: a kabuto with a flared neck guard, side flaps and a glowing
# pink crescent crest, a menpo mask with a pink eye slit, a chest plate with a pink mon, layered shoulder plates
# (sode), a skirt of plates (kusazuri), shin guards, and a neon-pink katana held before him. He roars when his
# phase turns, katana raised.

SHOGUN_CHROME = hx('#c8ccd8')
SHOGUN_PINK = hx('#ff2a6a')


def shogun(c):
    F = Foe('shogun', c)
    chrome = mat('shogun_chrome', SHOGUN_CHROME, rough=0.3, metal=0.35, var=0.04)   # the match has no reflections to show more metal
    steel = mat('shogun_steel', tone(SHOGUN_CHROME, 0.75), rough=0.35, metal=0.35, var=0.05)
    suit = mat('shogun_suit', (0.15, 0.15, 0.2), rough=0.6, var=0.06)
    pink = mat('shogun_pink', SHOGUN_PINK, var=0, emit=1.6)
    black = mat('shogun_black', (0.05, 0.05, 0.07), rough=0.4, var=0.03)
    P = {'top': suit, 'pants': suit, 'skin': suit, 'head': suit, 'shoe': steel, 'hand': steel}
    pose = (-0.75, 0.3, 0)
    hum(F, P, leg=1.2, tw=1.8, td=1.1, th=1.45, hd=1.05, aw=0.56, al=1.35, lw=0.62, gap=0.42, r=0.16, head_r=0.26, hand=0.55,
        pose={'R': pose})
    A, hc, hs = F.A, F.at['hc'], F.at['hs']
    head, torso = F['head'], F['torso']
    hip, neck, sh = F.at['hip'], F.at['neck'], F.at['sh']
    fy = hc.y - hs * 0.97

    # ---- the do: chest plate, the lames below it, the mon
    rbox(A + '_do', (1.92, 1.22, 0.92), (0, 0, neck - 0.46), 0.2, torso, chrome)
    for i in range(3):
        rbox(f'{A}_lame{i}', (1.88 - 0.04 * i, 1.18 - 0.03 * i, 0.15), (0, 0, hip + 0.4 - i * 0.16), 0.05, torso, steel if i % 2 else chrome, cuts=1)
        rbox(f'{A}_lameline{i}', (1.9 - 0.04 * i, 1.2 - 0.03 * i, 0.03), (0, 0, hip + 0.33 - i * 0.16), 0.01, torso, pink, cuts=1)
    cyl(A + '_mon', (0, -0.62, neck - 0.45), 0.26, 0.26, 0.05, torso, pink, rot=(math.pi / 2, 0, 0), seg=16)
    cyl(A + '_monin', (0, -0.65, neck - 0.45), 0.16, 0.16, 0.05, torso, black, rot=(math.pi / 2, 0, 0), seg=16)
    for i in range(3):
        a = FOE_TAU * i / 3 + math.pi / 2
        ell(f'{A}_monpetal{i}', (math.cos(a) * 0.08, -0.68, neck - 0.45 + math.sin(a) * 0.08), (0.06, 0.02, 0.06), torso, pink, seg=8, rings=4)
    # ---- the kusazuri: plates hanging round the hips
    for i, (x, y, rz) in enumerate(((-0.5, -0.6, 0), (0.5, -0.6, 0), (-0.5, 0.6, 0), (0.5, 0.6, 0), (-0.95, 0, math.pi / 2), (0.95, 0, math.pi / 2))):
        out = Vector((x, y, 0)).normalized()
        cx, cy = x + out.x * 0.05, y + out.y * 0.05
        tilt = (0.25 * (-1 if y < 0 else 1) if abs(y) > 0 else 0, 0.25 * (1 if x > 0 else -1) if abs(y) == 0 else 0, 0)
        for j in range(2):
            rbox(f'{A}_kusa{i}{j}', (0.62, 0.1, 0.32), (cx + out.x * 0.05 * j, cy + out.y * 0.05 * j, hip - 0.05 - j * 0.3), 0.04, torso,
                 chrome if j == 0 else steel, rot=(tilt[0], tilt[1], rz), cuts=1)
        rbox(f'{A}_kusaline{i}', (0.62, 0.11, 0.04), (cx + out.x * 0.06, cy + out.y * 0.06, hip - 0.48), 0.01, torso, pink, rot=(tilt[0], tilt[1], rz), cuts=1)
    # ---- shin guards and knee plates
    for side, s in (('R', -1), ('L', 1)):
        leg = F['leg' + side]
        x = 0.42 * s
        rbox(f'{A}_sune{side}', (0.7, 0.72, 0.7), (x, -0.02, 0.5), 0.12, leg, chrome)
        rbox(f'{A}_suneline{side}', (0.08, 0.05, 0.6), (x, -0.39, 0.5), 0.02, leg, pink, cuts=1)
        rbox(f'{A}_knee{side}', (0.5, 0.2, 0.3), (x, -0.36, 0.95), 0.06, leg, steel, cuts=1)
    # ---- sode: layered shoulder plates on each arm (posed with the sword arm)
    for side, s in (('R', -1), ('L', 1)):
        arm = F['arm' + side]
        x = s * (0.9 + 0.28 + 0.03)
        objs = []
        for j in range(3):
            objs.append(rbox(f'{A}_sode{side}{j}', (0.72, 0.95 - 0.04 * j, 0.14), (x + 0.12 * s + 0.07 * s * j, 0, sh + 0.25 - j * 0.24), 0.05, arm,
                             chrome if j % 2 == 0 else steel, rot=(0, 0.35 * s, 0), cuts=1))
            objs.append(rbox(f'{A}_sodeline{side}{j}', (0.74, 0.97 - 0.04 * j, 0.03), (x + 0.12 * s + 0.07 * s * j, 0, sh + 0.19 - j * 0.24), 0.01, arm,
                             pink, rot=(0, 0.35 * s, 0), cuts=1))
        objs.append(rbox(f'{A}_kote{side}', (0.62, 0.64, 0.55), (x, 0, sh - 1.0), 0.1, arm, chrome))
        if side == 'R':
            T = Matrix.Translation(Vector((x, 0, sh))) @ Euler(pose).to_matrix().to_4x4() @ Matrix.Translation(-Vector((x, 0, sh)))
            for o in objs:
                o.data.transform(T)
    # ---- the kabuto: dome, flared neck guard, side flaps, the crescent crest
    ell(A + '_dome', (0, hc.y + 0.03, hc.z + 0.12), (hs * 1.12, hs * 1.12, hs * 0.95), head, chrome, zmin=0.0)
    for j in range(3):   # the shikoro, flaring out and down at the back and sides
        w = hs * 2.3 + 0.18 * j
        rbox(f'{A}_shikoro{j}', (w, w * 0.92, 0.14), (0, hc.y + 0.12 + 0.04 * j, hc.z + 0.06 - j * 0.17), 0.06, head, chrome if j % 2 == 0 else steel, cuts=1)
    rbox(A + '_shikorocut', (hs * 1.7, 0.5, 0.6), (0, fy - 0.15, hc.z - 0.15), 0.1, head, suit, cuts=1)
    for s in (-1, 1):
        rbox(f'{A}_fuki{s}', (0.12, 0.38, 0.32), (hs * 1.12 * s, hc.y - hs * 0.75, hc.z + 0.1), 0.04, head, chrome, rot=(0, 0, 0.5 * s), cuts=1)
        rbox(f'{A}_fukiline{s}', (0.13, 0.39, 0.04), (hs * 1.12 * s, hc.y - hs * 0.75, hc.z + 0.24), 0.01, head, pink, rot=(0, 0, 0.5 * s), cuts=1)
    rbox(A + '_peak', (hs * 2.0, 0.35, 0.08), (0, fy - 0.05, hc.z + 0.32), 0.03, head, steel, rot=(-0.25, 0, 0), cuts=1)
    cz = hc.z + hs + 0.12
    for i in range(12):   # the maedate, a crescent of pink light
        a0, a1 = math.radians(15 + 150 * i / 12), math.radians(15 + 150 * (i + 1) / 12)
        p0 = Vector((math.cos(a0) * 0.62, fy - 0.1, cz + math.sin(a0) * 0.5 - 0.05))
        p1 = Vector((math.cos(a1) * 0.62, fy - 0.1, cz + math.sin(a1) * 0.5 - 0.05))
        w = 0.06 + 0.1 * math.sin(math.pi * (i + 0.5) / 12)
        slab(f'{A}_crest{i}', p0, p1, w, 0.05, head, pink, None, r=0.015)
    cyl(A + '_crestbase', (0, fy - 0.08, cz - 0.05), 0.12, 0.12, 0.08, head, black, rot=(math.pi / 2, 0, 0), seg=12)
    # ---- the menpo and the eye slit
    rbox(A + '_slit', (hs * 1.6, 0.08, 0.16), (0, fy - 0.02, hc.z + 0.08), 0.05, head, pink, cuts=1)
    rbox(A + '_menpo', (hs * 1.7, 0.18, 0.45), (0, fy - 0.05, hc.z - 0.27), 0.12, head, chrome)
    for i in range(4):
        rbox(f'{A}_grille{i}', (0.36, 0.05, 0.04), (0, fy - 0.15, hc.z - 0.18 - i * 0.09), 0.015, head, black, cuts=1)
    # ---- the neon katana
    hr = F.at['hand_R']
    d = Vector((0.2, -0.55, 1)).normalized()
    stick(A + '_tsuka', hr - d * 0.38, hr + d * 0.3, 0.075, 0.075, F['armR'], black, None, seg=8)
    cyl(A + '_tsuba', tuple(hr + d * 0.33), 0.2, 0.2, 0.05, F['armR'], chrome, rot=tuple(d.to_track_quat('Z', 'Y').to_euler('XYZ')), seg=12)
    slab(A + '_blade', hr + d * 0.36, hr + d * 2.6, 0.06, 0.2, F['armR'], pink, None, r=0.02)
    lock(A + '_kissaki', hr + d * 2.6, d, 0.3, 0.1, F['armR'], pink, None, seg=4)
    return F


def shogun_clips(F, n):
    # a measured, armoured march, the blade held steady before him; a roar with it raised over his head
    walk_clip(F, n, period=1.1, stride=0.3, arms=0.18, bob=0.08, sway=0.06,
              extra=lambda ph: {F.node('armR'): ((0.05 * math.sin(ph), 0, 0), None)})
    roar_clip(F, n, up={F.node('torso'): ((-0.2, 0, 0), None), F.node('head'): ((-0.35, 0, 0), None),
                        F.node('armR'): ((-1.9, -0.3, 0), None), F.node('armL'): ((-1.0, -0.8, 0), None)})
