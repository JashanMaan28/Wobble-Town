# The Eclipse Dragon, boss of the Skyfall Shrine: it takes to the air in phase 2. Built with ../foe.py.
#
# A great dark-violet dragon on four legs: a long neck and horned head with glowing orange eyes and fangs, orange
# belly plates, a ridge of spines down its back, an eclipse on its chest (a dark disc in a ring of fire), bat
# wings with ember-lit webbing, and a long tail ending in a glowing spade. It walks, flies (wings beating, legs
# tucked), and roars when its phase turns, in the air or on the ground.

DRAGON_HIDE = hx('#2a1a3a')
DRAGON_FIRE = hx('#ffb040')


def dragon(c):
    F = Foe('dragon', c)
    A = F.A
    hide = mat('dragon_hide', DRAGON_HIDE, rough=0.5, var=0.12, scale=6)
    scale = mat('dragon_scale', tone(blend(DRAGON_HIDE, (0.55, 0.3, 0.75), 0.3), 1.6), rough=0.45, var=0.1)
    belly = mat('dragon_belly', blend(DRAGON_FIRE, (0.55, 0.3, 0.2), 0.35), rough=0.6, var=0.06)
    fire = mat('dragon_fire', DRAGON_FIRE, var=0, emit=1.6)
    web = mat('dragon_web', blend(DRAGON_HIDE, DRAGON_FIRE, 0.38), rough=0.7, var=0.08, emit=0.25, emit_col=(0.8, 0.35, 0.1))
    ivory = mat('dragon_ivory', (0.92, 0.86, 0.72), var=0.05)
    k = M()

    # ---- the body
    t = F.part('torso', None, (0, 0.2, 1.55))
    ell(A + '_body', (0, 0.25, 1.65), (0.82, 1.55, 0.72), t, hide)
    ell(A + '_chest', (0, -0.85, 1.8), (0.78, 0.72, 0.74), t, hide)
    for i in range(7):   # belly plates
        y = -1.1 + i * 0.38
        ell(f'{A}_plate{i}', (0, y, 1.08 + 0.04 * abs(i - 2)), (0.5 - 0.03 * abs(i - 2), 0.2, 0.08), t, belly, rot=(0.1, 0, 0), seg=12, rings=5)
    for i in range(8):   # the spines
        y = -1.1 + i * 0.4
        z = 2.4 - 0.08 * abs(i - 2.5)
        lock(f'{A}_spine{i}', (0, y, z - 0.1), (0, 0.6, 1), 0.45 - 0.03 * abs(i - 3), 0.14, t, scale, None, seg=5)
    cyl(A + '_eclipse', (0, -1.55, 1.85), 0.34, 0.34, 0.05, t, fire, rot=(math.pi / 2 - 0.35, 0, 0), seg=20)
    cyl(A + '_eclipsedisc', (0, -1.58, 1.85), 0.26, 0.26, 0.06, t, k['black'], rot=(math.pi / 2 - 0.35, 0, 0), seg=20)
    # ---- neck and head
    nk = F.part('neck', 'torso', (0, -1.2, 2.05))
    for i in range(4):
        u = i / 3
        ell(f'{A}_neck{i}', (0, -1.3 - 0.6 * u, 2.1 + 0.65 * u), (0.42 - 0.08 * u, 0.42 - 0.08 * u, 0.42 - 0.08 * u), nk, hide, seg=12, rings=7)
        lock(f'{A}_neckspine{i}', (0, -1.15 - 0.6 * u, 2.45 + 0.65 * u), (0, 0.8, 1), 0.3, 0.1, nk, scale, None, seg=5)
        ell(f'{A}_throat{i}', (0, -1.45 - 0.6 * u, 1.85 + 0.65 * u), (0.28, 0.22, 0.14), nk, belly, rot=(-0.8, 0, 0), seg=10, rings=5)
    h = F.part('head', 'neck', (0, -1.95, 2.8))
    ell(A + '_skull', (0, -2.1, 2.98), (0.46, 0.52, 0.4), h, hide)
    rbox(A + '_snout', (0.56, 0.85, 0.34), (0, -2.65, 2.92), 0.15, h, hide, rot=(0.12, 0, 0))
    rbox(A + '_jaw', (0.5, 0.78, 0.18), (0, -2.58, 2.62), 0.08, h, belly, rot=(-0.12, 0, 0))
    rbox(A + '_mouth', (0.46, 0.7, 0.06), (0, -2.62, 2.75), 0.03, h, k['mouth'], cuts=1)
    for s in (-1, 1):
        for j in range(3):
            lock(f'{A}_tooth{s}{j}', (0.18 * s, -2.95 + j * 0.22, 2.78), (0, 0, -1), 0.14, 0.04, h, ivory, None, seg=4)
        lock(f'{A}_fang{s}', (0.12 * s, -2.68, 2.66), (0, 0, 1), 0.14, 0.045, h, ivory, None, seg=4)
        ell(f'{A}_nostril{s}', (0.12 * s, -3.06, 3.04), (0.05, 0.03, 0.035), h, fire, seg=6, rings=4)
        rbox(f'{A}_eye{s}', (0.12, 0.2, 0.08), (0.36 * s, -2.42, 3.1), 0.03, h, fire, rot=(0, 0.35 * s, -0.5 * s), cuts=1)
        rbox(f'{A}_brow{s}', (0.16, 0.36, 0.1), (0.33 * s, -2.38, 3.2), 0.04, h, scale, rot=(0.2, 0.3 * s, -0.45 * s), cuts=1)
        horn(f'{A}_horn{s}', h, (0.25 * s, -1.95, 3.25), (0.35 * s, 1, 0.55), 1.05, 0.14, ivory, bend=0.12)
        lock(f'{A}_cheek{s}', (0.4 * s, -2.0, 2.85), (0.6 * s, 1, -0.1), 0.4, 0.08, h, scale, None, seg=5)
    lock(A + '_nosehorn', (0, -2.95, 3.08), (0, -0.2, 1), 0.22, 0.07, h, ivory, None, seg=5)
    # ---- legs
    for key, x, y in (('legFR', -0.6, -0.85), ('legFL', 0.6, -0.85), ('legBR', -0.65, 1.0), ('legBL', 0.65, 1.0)):
        l = F.part(key, None, (x, y, 1.35))
        s = 1 if x > 0 else -1
        ell(f'{A}_{key}thigh', (x + 0.12 * s, y, 1.25), (0.34, 0.42, 0.45), l, hide, seg=12, rings=7)
        stick(f'{A}_{key}shin', (x + 0.15 * s, y, 1.0), (x + 0.15 * s, y - 0.05, 0.22), 0.2, 0.16, l, hide, None, seg=10)
        rbox(f'{A}_{key}foot', (0.42, 0.55, 0.22), (x + 0.15 * s, y - 0.12, 0.12), 0.08, l, scale)
        for j in (-1, 0, 1):
            lock(f'{A}_{key}claw{j}', (x + 0.15 * s + 0.13 * j, y - 0.38, 0.1), (0, -1, -0.3), 0.18, 0.05, l, ivory, None, seg=4)
    # ---- wings: a bone arm out to a wrist, four fingers, ember-lit webbing between them
    for key, s in (('wingR', -1), ('wingL', 1)):
        root = Vector((0.55 * s, -0.3, 2.15))
        w = F.part(key, 'torso', tuple(root))
        elbow = Vector((1.35 * s, 0.05, 2.95))
        wrist = Vector((2.4 * s, 0.35, 3.15))
        tips = [Vector((3.1 * s, 0.9, 2.55)), Vector((2.85 * s, 1.5, 1.95)), Vector((2.2 * s, 1.75, 1.6)), Vector((1.4 * s, 1.55, 1.65))]
        stick(f'{A}_{key}bone1', root, elbow, 0.12, 0.09, w, scale, None, seg=8)
        stick(f'{A}_{key}bone2', elbow, wrist, 0.09, 0.07, w, scale, None, seg=8)
        lock(f'{A}_{key}thumb', wrist, (0.3 * s, -0.6, 0.6), 0.25, 0.06, w, ivory, None, seg=4)
        for j, tp in enumerate(tips):
            stick(f'{A}_{key}finger{j}', wrist, tp, 0.05, 0.025, w, scale, None, seg=6)
        bm = bmesh.new()   # the webbing: the outline root, elbow, wrist, the finger tips, back to the body; a fan from the wrist
        outline = [bm.verts.new(p) for p in [root, elbow, wrist] + tips + [root + Vector((0, 0.55, -0.1))]]
        hub = outline[2]
        ring = outline[3:] + outline[:2]
        for p, q in zip(ring, ring[1:]):
            bm.faces.new((hub, p, q))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        bmesh.ops.solidify(bm, geom=bm.faces[:], thickness=0.04)
        _finish(bm, f'{A}_{key}web', w, web, (0, 0, 0), None, smooth=False)
    # ---- the tail, in three joints, a glowing spade at its end
    pts = [Vector((0, 1.6, 1.6)), Vector((0, 2.6, 1.25)), Vector((0, 3.5, 0.95)), Vector((0, 4.3, 0.8))]
    prev = 'torso'
    for i in range(3):
        key = f'tail{i}'
        tl = F.part(key, prev, tuple(pts[i]))
        r0, r1 = 0.42 - 0.12 * i, 0.3 - 0.1 * i
        stick(f'{A}_{key}', pts[i], pts[i + 1], r0, r1, tl, hide, None, seg=10)
        mid = (pts[i] + pts[i + 1]) / 2
        lock(f'{A}_{key}spine', mid + Vector((0, 0, r0 * 0.8)), (0, 0.7, 1), 0.3 - 0.06 * i, 0.1, tl, scale, None, seg=5)
        if i == 2:
            ell(A + '_spade', tuple(pts[3] + Vector((0, 0.25, 0))), (0.35, 0.35, 0.06), tl, fire, seg=4, rings=4)
        prev = key
    return F


def dragon_clips(F, n):
    N = F.node
    # walking: a diagonal gait, the neck and head bobbing against the stride, the tail swinging behind
    def walk(ph):
        s = math.sin(ph)
        out = {N('legFL'): ((-0.35 * s, 0, 0), None), N('legBR'): ((-0.35 * s, 0, 0), None),
               N('legFR'): ((0.35 * s, 0, 0), None), N('legBL'): ((0.35 * s, 0, 0), None),
               N('torso'): ((0, 0.04 * s, 0.05 * s), None), F.A: (None, (0, 0, 0.06 * (1 + math.cos(2 * ph)) / 2)),
               N('neck'): ((0.06 * math.cos(2 * ph), 0, -0.08 * s), None), N('head'): ((-0.05 * math.cos(2 * ph), 0, 0.06 * s), None),
               N('wingL'): ((0, -0.08 * math.sin(2 * ph), 0.25), None), N('wingR'): ((0, 0.08 * math.sin(2 * ph), -0.25), None)}
        for i in range(3):
            out[N(f'tail{i}')] = ((0, 0, 0.22 * math.sin(ph - 0.8 * (i + 1))), None)
        return out
    loop_clip(F, n, 'walk', 1.3, walk, steps=16)

    # flying: wings beating hard, legs tucked back, the body pitching with each beat, the tail rippling
    def fly(ph):
        s, c = math.sin(ph), math.cos(ph)
        out = {N('wingL'): ((0, -0.75 * s, 0.1 * c), None), N('wingR'): ((0, 0.75 * s, -0.1 * c), None),
               N('torso'): ((0.06 * c - 0.1, 0, 0), None), F.A: (None, (0, 0, 0.6 + 0.2 * c)),
               N('neck'): ((-0.15 - 0.05 * c, 0, 0), None), N('head'): ((0.2, 0, 0), None)}
        for key in ('legFL', 'legFR'):
            out[N(key)] = ((-0.7, 0, 0), None)
        for key in ('legBL', 'legBR'):
            out[N(key)] = ((0.9, 0, 0), None)
        for i in range(3):
            out[N(f'tail{i}')] = ((0.15 * math.sin(ph - 0.9 * (i + 1)), 0, 0.12 * math.sin(ph * 0.5 + i)), None)
        return out
    loop_clip(F, n, 'fly', 0.9, fly, steps=18)

    # the roar: it rears up, neck high, wings flung wide, and shakes its head
    def roar(flying):
        base = fly(math.pi / 2) if flying else {}
        rear = plus(base, {N('torso'): ((-0.3, 0, 0), None), N('neck'): ((-0.55, 0, 0), None), N('head'): ((-0.35, 0, 0), None),
                           N('wingL'): ((0, -0.7, 0), None), N('wingR'): ((0, 0.7, 0), None),
                           N('legFL'): ((-0.6, 0, 0), None), N('legFR'): ((-0.5, 0, 0), None)})
        shake = lambda a: plus(rear, {N('head'): ((0, 0, a), None), N('neck'): ((0, 0, a * 0.5), None)})
        crouch = plus(base, {N('torso'): ((0.12, 0, 0), None), N('neck'): ((0.25, 0, 0), None), N('head'): ((0.2, 0, 0), None)})
        clip(F.A, 'fly_roar' if flying else 'roar', n, poses(
            (0, base), (0.25, crouch), (0.5, rear), (0.65, shake(0.25)), (0.8, shake(-0.25)), (0.95, shake(0.2)), (1.1, rear), (1.5, base)), 1.5)
    roar(False)
    roar(True)
