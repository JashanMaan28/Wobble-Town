# The imps: the Flare Imp (born of fire), the Twin Imp (splits in two when it falls) and the Imp Sprite (what a
# Twin leaves behind). One body built three ways with ../foe.py: a round little devil that is all head, with
# curling horns, big eyes, a fanged grin, stubby legs, small claws, bat wings and a spade-tipped tail.
#
#   flare    orange, a crown of flame for hair, glowing yellow eyes, an ember in its belly, fiery wing membranes
#   twin     purple, stitched down the middle with mismatched eyes (one gold, one pink) and two tails
#   sprite   pink, big glowing fairy wings, one stubby horn with a glowing bead, huge eyes (drawn at 0.6)


def imp(c, A, col, col2, kind):
    F = Foe(A, c)
    hide = mat(f'{A}_hide', col, var=0.1, scale=8)
    dark = mat(f'{A}_dark', col2, var=0.08)
    belly = mat(f'{A}_belly', blend(col, (1, 0.95, 0.85), 0.35), var=0.06)
    k = M()
    for side, s in (('R', -1), ('L', 1)):   # stubby legs with clawed feet
        l = F.part('leg' + side, None, (0.24 * s, 0, 0.45))
        rbox(f'{A}_leg{side}', (0.26, 0.28, 0.4), (0.25 * s, 0, 0.28), 0.1, l, hide)
        rbox(f'{A}_foot{side}', (0.32, 0.42, 0.14), (0.26 * s, -0.08, 0.07), 0.06, l, dark)
        for j in (-1, 1):
            lock(f'{A}_claw{side}{j}', (0.26 * s + 0.09 * j, -0.28, 0.07), (0, -1, 0.2), 0.12, 0.04, l, k['teeth'], None, seg=5)
    t = F.part('torso', None, (0, 0, 0.45))
    ctr = Vector((0, 0, 1.0))
    ell(A + '_body', tuple(ctr), (0.62, 0.55, 0.58), t, hide)
    ell(A + '_bellypatch', (0, -0.36, 0.66), (0.36, 0.2, 0.24), t, belly, seg=12, rings=7)
    fy = -0.52
    # ---- the face
    if kind == 'flare':
        glow = mat(f'{A}_eye', (1.0, 0.92, 0.35), var=0, emit=1.4)
        foe_eyes(A, t, (0, fy, 1.12), 0.2, 0.18, 0.2, glow=glow)
        for s in (-1, 1):
            rbox(f'{A}_brow{s}', (0.22, 0.08, 0.06), (0.2 * s, fy - 0.02, 1.27), 0.02, t, k['black'], rot=(0, 0.45 * s, 0), cuts=1)
    elif kind == 'twin':
        gold = mat(f'{A}_iris1', (1.0, 0.85, 0.25), var=0, emit=0.3)
        pink = mat(f'{A}_iris2', (1.0, 0.45, 0.75), var=0, emit=0.3)
        foe_eyes(A + 'R', t, (-0.2, fy, 1.12), 0.0, 0.18, 0.21, iris=gold, angry=0.4)
        foe_eyes(A + 'L', t, (0.2, fy, 1.12), 0.0, 0.18, 0.21, iris=pink, angry=-0.2)
        # the stitched seam down its middle, and the lighter half
        for i in range(5):
            z = 1.5 - i * 0.2
            y = -math.sqrt(max(0.0, 1 - ((z - 1.0) / 0.58) ** 2)) * 0.55
            rbox(f'{A}_stitch{i}', (0.16, 0.05, 0.04), (0, y - 0.02, z), 0.015, t, k['black'], rot=(0, 0.5 if i % 2 else -0.5, 0), cuts=1)
    else:
        iris = mat(f'{A}_iris', (0.55, 0.2, 0.7), var=0, emit=0.2)
        foe_eyes(A, t, (0, fy, 1.1), 0.21, 0.22, 0.27, iris=iris, angry=0.15, lid=False)
    foe_mouth(A, t, (0, fy - 0.03, 0.9), 0.34 if kind != 'sprite' else 0.22, 0.09, fangs=2 if kind != 'sprite' else 1)
    # ---- horns, or the flame crown, or the sprite's bead
    if kind == 'flare':
        flame = mat(f'{A}_flame', (1.0, 0.55, 0.1), var=0, emit=1.6)
        core = mat(f'{A}_flamecore', (1.0, 0.85, 0.3), var=0, emit=1.8)
        for i, (x, y, ln, tilt) in enumerate(((0, 0.05, 0.75, 0), (-0.25, 0.1, 0.5, -0.4), (0.25, 0.1, 0.55, 0.4), (-0.1, 0.3, 0.45, -0.2), (0.12, 0.3, 0.5, 0.25))):
            lock(f'{A}_flame{i}', (x, y, 1.45), (tilt, 0.35, 1), ln, 0.2, t, flame, None, seg=7)
            lock(f'{A}_core{i}', (x, y - 0.06, 1.45), (tilt, 0.3, 1), ln * 0.6, 0.12, t, core, None, seg=6)
        for s in (-1, 1):
            horn(f'{A}_horn{s}', t, (0.4 * s, -0.05, 1.42), (0.6 * s, 0, 1), 0.3, 0.08, dark, bend=0.2, segs=2)
        ell(A + '_ember', (0, -0.54, 0.62), (0.12, 0.04, 0.1), t, core, seg=10, rings=6)
    elif kind == 'twin':
        for s in (-1, 1):
            horn(f'{A}_horn{s}', t, (0.32 * s, 0, 1.45), (0.7 * s, 0, 1), 0.55, 0.11, dark, bend=0.35)
    else:
        horn(A + '_horn', t, (0, -0.1, 1.52), (0, -0.2, 1), 0.3, 0.08, dark, bend=0.0, segs=2)
        ell(A + '_bead', (0, -0.16, 1.85), (0.09, 0.09, 0.09), t, mat(f'{A}_bead', (1.0, 0.8, 1.0), var=0, emit=1.5), seg=8, rings=6)
    for s in (-1, 1):   # pointed ears
        lock(f'{A}_ear{s}', (0.55 * s, 0, 1.1), (1 * s, 0.2, 0.35), 0.3, 0.1, t, hide, None, seg=6)

    # ---- little clawed arms
    for side, s in (('R', -1), ('L', 1)):
        a = F.part('arm' + side, 'torso', (0.52 * s, -0.1, 0.95))
        stick(f'{A}_arm{side}', (0.52 * s, -0.1, 0.95), (0.72 * s, -0.2, 0.62), 0.1, 0.09, a, hide, None, seg=8)
        ell(f'{A}_hand{side}', (0.74 * s, -0.22, 0.57), (0.12, 0.12, 0.12), a, hide, seg=8, rings=6)
        for j in (-1, 0, 1):
            lock(f'{A}_fclaw{side}{j}', (0.74 * s + 0.05 * j, -0.3, 0.5), (0, -0.6, -1), 0.1, 0.03, a, k['teeth'], None, seg=4)

    # ---- wings on its back
    big = kind == 'sprite'
    if big:
        memb = mat(f'{A}_memb', blend(col, (1, 1, 1), 0.4), var=0, emit=0.9)
    elif kind == 'flare':
        memb = mat(f'{A}_memb', (1.0, 0.7, 0.2), var=0.05, emit=0.5)
    else:
        memb = mat(f'{A}_memb', tone(col2, 1.3), var=0.05)
    for side, s in (('R', -1), ('L', 1)):
        w = F.part('wing' + side, 'torso', (0.25 * s, 0.45, 1.2))
        span = 0.95 if big else 0.6
        if big:   # fairy wings: two rounded panes a side
            ell(f'{A}_upper{side}', (0.62 * s, 0.6, 1.5), (0.5, 0.04, 0.38), w, memb, rot=(0, -0.5 * s, 0), seg=12, rings=6)
            ell(f'{A}_lower{side}', (0.5 * s, 0.6, 1.02), (0.32, 0.04, 0.24), w, memb, rot=(0, 0.4 * s, 0), seg=12, rings=6)
        else:     # bat wings: a bone with three fingers and webbing between them
            tip = Vector((span * s + 0.25 * s, 0.55, 1.55))
            stick(f'{A}_bone{side}', (0.25 * s, 0.45, 1.2), tip, 0.05, 0.03, w, dark, None, seg=6)
            for j, (dx, dz) in enumerate(((0.0, -0.35), (-0.25, -0.5), (-0.5, -0.42))):
                end = Vector((tip.x + dx * s, 0.55, tip.z + dz))
                stick(f'{A}_finger{side}{j}', tip, end, 0.03, 0.015, w, dark, None, seg=5)
            bm = bmesh.new()
            pts = [Vector((0.25 * s, 0.5, 1.2)), tip] + [Vector((tip.x + dx * s, 0.55, tip.z + dz)) for dx, dz in ((0.0, -0.35), (-0.25, -0.5), (-0.5, -0.42))] + [Vector((0.25 * s, 0.5, 0.95))]
            vs = [bm.verts.new(p) for p in pts]
            for j in range(1, len(vs) - 1):
                bm.faces.new((vs[0], vs[j], vs[j + 1]) if s > 0 else (vs[0], vs[j + 1], vs[j]))
            bmesh.ops.solidify(bm, geom=bm.faces[:], thickness=0.03)
            _finish(bm, f'{A}_web{side}', w, memb, (0, 0, 0), None, smooth=False)
    # ---- the tail (two for the twin)
    tails = ((-0.15, 'tailR'), (0.15, 'tailL')) if kind == 'twin' else ((0.0, 'tail'),)
    for x, key in tails:
        tl = F.part(key, 'torso', (x, 0.5, 0.7))
        p0, p1, p2 = Vector((x, 0.5, 0.7)), Vector((x * 2, 0.95, 0.55)), Vector((x * 2.5, 1.2, 0.85))
        stick(f'{A}_{key}0', p0, p1, 0.07, 0.05, tl, hide, None, seg=6)
        stick(f'{A}_{key}1', p1, p2, 0.05, 0.035, tl, hide, None, seg=6)
        lock(f'{A}_{key}spade', p2 - Vector((0, 0, 0.05)), (0, 0.4, 1), 0.28, 0.14, tl, dark, None, seg=4)
    return F


def flare(c):
    return imp(c, 'flare', hx('#ff6a20'), hx('#ffd040'), 'flare')


def twin(c):
    return imp(c, 'twin', hx('#c060c0'), hx('#4a2050'), 'twin')


def sprite(c):
    return imp(c, 'sprite', hx('#e090e0'), hx('#6a3070'), 'sprite')


def imp_clips(F, n, period=0.55):
    # a bouncy waddle: a hop each step, wings flapping, the tail whipping side to side
    def extra(ph):
        flap = 0.35 * math.sin(2 * ph)
        out = {F.node('wingL'): ((0, -flap, 0.15 * math.sin(2 * ph)), None), F.node('wingR'): ((0, flap, -0.15 * math.sin(2 * ph)), None)}
        for key in ('tail', 'tailL', 'tailR'):
            out[F.node(key)] = ((0.1 * math.cos(ph), 0, 0.45 * math.sin(ph + (0.8 if key == 'tailR' else 0))), None)
        return out
    walk_clip(F, n, period=period, stride=0.55, arms=0.6, bob=0.16, sway=0.12, extra=extra)


flare_clips = twin_clips = imp_clips


def sprite_clips(F, n):
    imp_clips(F, n, period=0.45)
