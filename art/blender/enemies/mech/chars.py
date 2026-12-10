# The Plated Mech: armoured, it takes half from circles and full-range attacks. Built with ../foe.py.
#
# A squat walker: a wide armoured hull with a glowing pink cockpit visor, layered plates and rivets, twin exhaust
# stacks and an antenna; an arm cannon under each shoulder pauldron; chunky legs on piston knees and big feet.

MECH_STEEL = hx('#6a6a78')
MECH_PINK = hx('#ff3a8a')


def mech(c):
    F = Foe('mech', c)
    A = F.A
    steel = mat('mech_steel', MECH_STEEL, rough=0.4, metal=0.45, var=0.06)
    plate = mat('mech_plate', tone(MECH_STEEL, 1.3), rough=0.35, metal=0.5, var=0.05)
    dark = mat('mech_dark', hx('#495057'), rough=0.5, metal=0.4, var=0.06)
    black = mat('mech_black', (0.1, 0.1, 0.12), rough=0.5, var=0.05)
    pink = mat('mech_pink', MECH_PINK, var=0, emit=1.5)
    hip = 1.25
    for side, s in (('R', -1), ('L', 1)):
        l = F.part('leg' + side, None, (0.62 * s, 0, hip))
        cyl(f'{A}_hipjoint{side}', (0.62 * s, 0, hip), 0.22, 0.22, 0.4, l, dark, rot=(0, math.pi / 2, 0), seg=12)
        rbox(f'{A}_thigh{side}', (0.42, 0.5, 0.55), (0.62 * s, 0.05, 0.98), 0.08, l, steel)
        cyl(f'{A}_knee{side}', (0.62 * s, -0.05, 0.68), 0.17, 0.17, 0.48, l, dark, rot=(0, math.pi / 2, 0), seg=12)
        rbox(f'{A}_kneeplate{side}', (0.4, 0.12, 0.3), (0.62 * s, -0.26, 0.7), 0.05, l, plate, cuts=1)
        rbox(f'{A}_shin{side}', (0.44, 0.48, 0.55), (0.62 * s, 0.0, 0.42), 0.08, l, steel)
        stick(f'{A}_piston{side}', (0.62 * s, 0.3, 0.95), (0.62 * s, 0.26, 0.4), 0.06, 0.06, l, plate, None, seg=8)
        rbox(f'{A}_foot{side}', (0.62, 0.95, 0.2), (0.62 * s, -0.12, 0.1), 0.06, l, dark)
        rbox(f'{A}_toe{side}', (0.58, 0.25, 0.16), (0.62 * s, -0.55, 0.1), 0.05, l, plate, cuts=1)
    t = F.part('torso', None, (0, 0, hip))
    rbox(A + '_waist', (1.0, 0.9, 0.4), (0, 0, hip + 0.1), 0.08, t, dark)
    rbox(A + '_hull', (1.95, 1.45, 1.15), (0, 0, hip + 0.8), 0.18, t, steel)
    rbox(A + '_front', (1.7, 0.2, 0.75), (0, -0.76, hip + 0.68), 0.08, t, plate, rot=(0.2, 0, 0))
    rbox(A + '_brow', (1.75, 0.5, 0.22), (0, -0.55, hip + 1.3), 0.08, t, plate)
    rbox(A + '_visorframe', (1.35, 0.12, 0.34), (0, -0.74, hip + 1.07), 0.06, t, black, cuts=1)
    rbox(A + '_visor', (1.2, 0.08, 0.18), (0, -0.8, hip + 1.07), 0.05, t, pink, cuts=1)
    for i in range(4):   # rivets on the front plate
        ell(f'{A}_rivet{i}', (-0.6 + i * 0.4, -0.88, hip + 0.42), (0.05, 0.03, 0.05), t, dark, seg=6, rings=4)
    for s in (-1, 1):   # the stacks and their glow, vents on the sides
        cyl(f'{A}_stack{s}', (0.45 * s, 0.55, hip + 1.55), 0.13, 0.13, 0.65, t, dark, seg=10)
        cyl(f'{A}_stacktop{s}', (0.45 * s, 0.55, hip + 1.88), 0.1, 0.1, 0.03, t, pink, seg=10)
        for j in range(3):
            rbox(f'{A}_vent{s}{j}', (0.04, 0.5, 0.06), (0.99 * s, 0.1, hip + 0.55 + j * 0.15), 0.01, t, black, cuts=1)
    stick(A + '_antenna', (-0.7, 0.3, hip + 1.38), (-0.85, 0.45, hip + 2.0), 0.03, 0.02, t, black, None, seg=5)
    ell(A + '_antennatip', (-0.85, 0.45, hip + 2.02), (0.06, 0.06, 0.06), t, pink, seg=8, rings=5)
    # ---- arm cannons under the shoulder pauldrons, pointing ahead
    for side, s in (('R', -1), ('L', 1)):
        piv = (1.12 * s, 0, hip + 1.0)
        a = F.part('arm' + side, 'torso', piv)
        rbox(f'{A}_pauldron{side}', (0.6, 0.85, 0.32), (1.18 * s, 0, hip + 1.22), 0.12, a, plate, rot=(0, 0.25 * s, 0))
        cyl(f'{A}_shoulder{side}', piv, 0.24, 0.24, 0.3, a, dark, rot=(0, math.pi / 2, 0), seg=12)
        rbox(f'{A}_gunbody{side}', (0.42, 0.75, 0.42), (1.2 * s, -0.25, hip + 0.7), 0.1, a, steel)
        cyl(f'{A}_barrel{side}', (1.2 * s, -0.85, hip + 0.7), 0.13, 0.13, 0.7, a, dark, rot=(math.pi / 2, 0, 0), seg=12)
        cyl(f'{A}_muzzle{side}', (1.2 * s, -1.21, hip + 0.7), 0.1, 0.1, 0.03, a, pink, rot=(math.pi / 2, 0, 0), seg=12)
    return F


def mech_clips(F, n):
    # heavy stomps: the hull rocks side to side, the cannons sway
    walk_clip(F, n, period=1.0, stride=0.32, arms=0.08, bob=0.1, sway=0.05,
              extra=lambda ph: {F.node('torso'): ((0, 0.06 * math.sin(ph), 0), None)})
