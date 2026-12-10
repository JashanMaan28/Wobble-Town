# The Riot Guard of the Neon Undercity: a 5-point shield takes a point from every hit. Built with ../foe.py.
#
# A riot trooper in navy armour: a helmet with a glowing cyan visor and a ridge, a plated vest with a cyan chest
# light, shoulder pads, knee pads and boots, a tall riot shield held before him in his left arm (cyan-lit rim and
# a dark window) and a shock baton in his right hand.

GUARD_NAVY = hx('#3a4a6a')
GUARD_CYAN = hx('#40e0ff')


def guard(c):
    F = Foe('guard', c)
    navy = mat('guard_navy', GUARD_NAVY, rough=0.5, var=0.08)
    plate = mat('guard_plate', tone(GUARD_NAVY, 1.35), rough=0.4, metal=0.2, var=0.06)
    dark = mat('guard_dark', (0.12, 0.14, 0.2), rough=0.6, var=0.08)
    cyan = mat('guard_cyan', GUARD_CYAN, var=0, emit=1.4)
    P = {'top': navy, 'pants': dark, 'skin': dark, 'head': navy, 'shoe': mat('guard_boot', (0.08, 0.08, 0.1), var=0.05), 'hand': dark}
    hum(F, P, leg=0.78, tw=1.05, th=0.85, hd=0.9, aw=0.32, al=0.76, lw=0.42, gap=0.25, hand=0.5,
        pose={'L': (-1.05, -0.35, -0.3), 'R': (-0.35, 0.1, 0)})
    A, hc, hs = F.A, F.at['hc'], F.at['hs']
    head, torso = F['head'], F['torso']
    hip, neck, sh = F.at['hip'], F.at['neck'], F.at['sh']
    fy = hc.y - hs
    # ---- the helmet: a shell over the head, a ridge, the visor
    rbox(A + '_helmet', (1.0, 0.98, 0.62), (0, hc.y + 0.03, hc.z + 0.2), 0.28, head, plate)
    rbox(A + '_ridge', (0.16, 0.9, 0.12), (0, hc.y + 0.05, hc.z + 0.52), 0.05, head, navy, cuts=1)
    rbox(A + '_visorframe', (0.92, 0.08, 0.34), (0, fy - 0.01, hc.z + 0.02), 0.08, head, dark, cuts=1)
    rbox(A + '_visor', (0.78, 0.06, 0.16), (0, fy - 0.05, hc.z + 0.04), 0.06, head, cyan, cuts=1)
    rbox(A + '_chin', (0.6, 0.12, 0.2), (0, fy, hc.z - 0.32), 0.07, head, plate, cuts=1)
    lock(A + '_antenna', (0.35, hc.y + 0.2, hc.z + 0.45), (0.15, 0.2, 1), 0.35, 0.03, head, dark, None, seg=5)
    ell(A + '_antennatip', (0.4, hc.y + 0.27, hc.z + 0.8), (0.04, 0.04, 0.04), head, cyan, seg=6, rings=4)
    # ---- the vest, belt with pouches, pads
    rbox(A + '_vest', (1.12, 0.68, 0.62), (0, 0, hip + 0.48), 0.12, torso, plate)
    rbox(A + '_light', (0.3, 0.06, 0.08), (0, -0.35, hip + 0.6), 0.03, torso, cyan, cuts=1)
    rbox(A + '_collar', (0.8, 0.6, 0.12), (0, 0, neck), 0.05, torso, dark, cuts=1)
    rbox(A + '_belt', (1.1, 0.66, 0.14), (0, 0, hip + 0.08), 0.04, torso, dark, cuts=1)
    for x in (-0.35, 0.35):
        rbox(f'{A}_pouch{x}', (0.2, 0.12, 0.18), (x, -0.36, hip + 0.06), 0.04, torso, navy, cuts=1)
    for side, s in (('R', -1), ('L', 1)):
        ell(f'{A}_pad{side}', (0.62 * s, 0, sh + 0.08), (0.28, 0.3, 0.18), torso, plate, seg=12, rings=6)
        rbox(f'{A}_knee{side}', (0.36, 0.14, 0.24), (0.25 * s, -0.24, 0.42), 0.06, F['leg' + side], plate, cuts=1)
    # ---- the riot shield in his left arm, out in front
    hl = F.at['hand_L']
    sc = Vector((0.18, hl.y - 0.14, 1.25))
    rbox(A + '_shield', (1.05, 0.08, 1.45), tuple(sc), 0.08, F['armL'], plate, rot=(0.05, 0, 0))
    rbox(A + '_window', (0.75, 0.06, 0.5), (sc.x, sc.y - 0.05, sc.z + 0.38), 0.05, F['armL'], mat('guard_glass', (0.15, 0.25, 0.4), rough=0.15, metal=0.3, var=0), rot=(0.05, 0, 0), cuts=1)
    rbox(A + '_stripe', (0.9, 0.06, 0.08), (sc.x, sc.y - 0.06, sc.z - 0.2), 0.03, F['armL'], cyan, rot=(0.05, 0, 0), cuts=1)
    for s in (-1, 1):
        rbox(f'{A}_rim{s}', (0.06, 0.1, 1.4), (sc.x + 0.52 * s, sc.y - 0.01, sc.z), 0.03, F['armL'], cyan, rot=(0.05, 0, 0), cuts=1)
    # ---- the baton in his right hand
    hr = F.at['hand_R']
    d = Vector((0, -0.6, 1)).normalized()
    stick(A + '_baton', hr - d * 0.15, hr + d * 0.8, 0.05, 0.05, F['armR'], dark, None, seg=8)
    stick(A + '_tip', hr + d * 0.8, hr + d * 0.95, 0.06, 0.05, F['armR'], cyan, None, seg=8)
    return F


def guard_clips(F, n):
    # a steady advance behind the shield: the shield arm barely moves, the baton arm swings
    walk_clip(F, n, period=0.8, stride=0.38, arms=0.0, bob=0.06, sway=0.04, lean=0.04,
              extra=lambda ph: {F.node('armR'): ((-0.3 * math.sin(ph), 0, 0), None), F.node('armL'): ((0.05 * math.sin(ph), 0, 0), None)})
