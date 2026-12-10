# The Sky Drone of the Neon Undercity: it flies behind a 3-point shield. Built with ../foe.py.
#
# A quadcopter: a round armoured hull with a dark dome, one big glowing green eye in front, four arms out to rotor
# rings with spinning blades, a glowing shield emitter underneath and an antenna. Modelled at the height the game
# flies it from (the game lifts flyers).

DRONE_STEEL = hx('#a0a8b8')
DRONE_GREEN = hx('#40ff90')


def drone(c):
    F = Foe('drone', c)
    A = F.A
    steel = mat('drone_steel', DRONE_STEEL, rough=0.35, metal=0.5, var=0.05)
    dark = mat('drone_dark', hx('#343a40'), rough=0.4, metal=0.4, var=0.05)
    green = mat('drone_green', DRONE_GREEN, var=0, emit=1.6)
    k = M()
    z = 0.95
    t = F.part('torso', None, (0, 0, z))
    ell(A + '_hull', (0, 0, z), (0.62, 0.62, 0.3), t, steel)
    ell(A + '_dome', (0, 0.05, z + 0.22), (0.4, 0.4, 0.2), t, dark, zmin=-0.1)
    rbox(A + '_band', (1.3, 1.3, 0.1), (0, 0, z - 0.02), 0.5, t, dark, cuts=2)
    # the eye
    cyl(A + '_eyerim', (0, -0.6, z + 0.02), 0.22, 0.22, 0.12, t, dark, rot=(math.pi / 2, 0, 0), seg=14)
    ell(A + '_eye', (0, -0.65, z + 0.02), (0.15, 0.06, 0.15), t, green, seg=12, rings=6)
    ell(A + '_pupil', (0, -0.71, z + 0.02), (0.06, 0.02, 0.06), t, k['black'], seg=8, rings=4)
    # the shield emitter and antenna
    cyl(A + '_emitter', (0, 0, z - 0.3), 0.2, 0.12, 0.15, t, dark, seg=12)
    cyl(A + '_emitglow', (0, 0, z - 0.39), 0.14, 0.14, 0.04, t, green, seg=12)
    stick(A + '_antenna', (0.15, 0.3, z + 0.35), (0.25, 0.45, z + 0.75), 0.025, 0.015, t, dark, None, seg=5)
    ell(A + '_antennatip', (0.25, 0.45, z + 0.77), (0.05, 0.05, 0.05), t, green, seg=6, rings=4)
    for i, (sx, sy) in enumerate(((-1, -1), (1, -1), (1, 1), (-1, 1))):
        hub = Vector((0.85 * sx, 0.85 * sy, z + 0.12))
        stick(f'{A}_arm{i}', (0.35 * sx, 0.35 * sy, z), hub, 0.07, 0.05, t, steel, None, seg=8)
        bm = bmesh.new()   # the rotor's guard ring
        bmesh.ops.create_cone(bm, cap_ends=False, segments=16, radius1=0.38, radius2=0.38, depth=0.1)
        for v in bm.verts:
            v.co += hub
        _finish(bm, f'{A}_ring{i}', t, dark, (0, 0, 0), None)
        cyl(f'{A}_motor{i}', tuple(hub), 0.09, 0.09, 0.12, t, dark, seg=10)
        cyl(f'{A}_light{i}', tuple(hub - Vector((0, 0, 0.08))), 0.05, 0.05, 0.04, t, green, seg=8)
        r = F.part(f'rotor{i}', 'torso', tuple(hub))
        for j in (0, 1):
            rbox(f'{A}_blade{i}{j}', (0.66, 0.09, 0.02), tuple(hub + Vector((0, 0, 0.08))), 0.01, r, k['black'], rot=(0.12, 0, j * math.pi / 2), cuts=1)
        cyl(f'{A}_cap{i}', tuple(hub + Vector((0, 0, 0.1))), 0.05, 0.03, 0.05, r, steel, seg=8)
    return F


def drone_clips(F, n):
    # hovering: the rotors spin, the hull bobs and tips
    def at(ph):
        out = {F.node('torso'): ((0.08 * math.sin(ph), 0.06 * math.cos(ph), 0), None), F.A: (None, (0, 0, 0.08 * math.sin(ph)))}
        for i in range(4):
            out[F.node(f'rotor{i}')] = ((0, 0, ph * (3 if i % 2 else -3)), None)
        return out
    loop_clip(F, n, 'walk', 1.2, at, steps=36)
