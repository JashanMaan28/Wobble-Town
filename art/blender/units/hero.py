# The kit for a one-character unit that holds its weapon: the launch roster (Kenji, Aya, Mina ...), which were boxes
# before. Run by run.py after r6.py, into the same namespace. A unit folder using it holds only its look:
#
#   chars.py    <unit>(c, loc, yaw, level=None) -> (body, variants, fx), like sigma(); level=None builds every
#               variant (export), a level only what it wears then (preview). Build it on hero_body().
#               variants: (piece, part key, from, to, objects): a piece of its look for levels from..to, modelled
#               under the body part that carries it (part keys: torso, head, armR, armL, legR, legL)
#               fx: (name, part key or 'root', from, to, empty): an effect (a flash, a slash) hidden at rest that
#               its attack clip pops; its objects are children of the empty, which sits where it bursts from
#   export.py   OUT = '<id>.glb'; def export_unit(path): return export_hero(path, '<id>', <unit>, '<attack style>')
#   build.py    def preview(): preview_hero(<unit>, <top level>)
#
# Nodes: everything rig_actor makes (<id>, <id>_torso, _head, _armL/R, _legL/R), a node per variant
# (<id>_<piece>[L|R]_lv<a>to<b>, shown by the game only at those levels) and per effect (<id>_<fx>_lv<a>to<b>).
# Clips: idle, place, upgrade (a jump and a spin, weapon up) and attack in one of ATTACKS' styles. A unit with no
# attack (a farm, a support) passes attack=None and gets a `cheer` on upgrade only.
# Level 7 is the awakening (Rares): give the top variants a range to 7 if the unit awakens.

HERO_SCALE = (0.8, 0.8, 0.82)   # slimmer than the stock body; heads a little big (anime proportions)
TAU = 2 * math.pi


def hero_body(name, c, P, loc, yaw, scale=HERO_SCALE, head_scale=1.16):
    return body(name, c, P, loc, yaw, scale, head_scale=head_scale)


def lock(name, base, d, length, r, c, m, parent, tip=0.02, seg=8):
    """a lock of hair (or a spike, a horn): a cone from `base` (thick end) running `length` along d"""
    d = Vector(d).normalized()
    ctr = Vector(base) + d * (length / 2)
    return cyl(name, tuple(ctr), r, tip, length, c, m, rot=tuple(d.to_track_quat('Z', 'Y').to_euler('XYZ')), parent=parent, seg=seg)


def stick(name, a, b, r1, r2, c, m, parent, seg=10):
    """a rod from a to b (a shaft, a handle), r1 at a, r2 at b"""
    a, b = Vector(a), Vector(b)
    v = b - a
    return cyl(name, tuple((a + b) / 2), r1, r2, v.length, c, m, rot=tuple(v.to_track_quat('Z', 'Y').to_euler('XYZ')), parent=parent, seg=seg)


def slab(name, a, b, w, d, c, m, parent, r=0.03, cuts=1):
    """a flat bar from a to b, w wide (across) and d deep: a blade, a plank"""
    a, b = Vector(a), Vector(b)
    v = b - a
    return rbox(name, (w, d, v.length), tuple((a + b) / 2), r, c, m, rot=tuple(v.to_track_quat('Z', 'Y').to_euler('XYZ')), parent=parent, cuts=cuts)


def hair_cap(n, c, head, m, back=1.0, sides=0.7, top=0.5, fringe=None):
    """short hair over the scalp: a cap, the back, the sides to `sides` down, and a fringe of locks across the
    brow (fringe: [(x, length, tilt)]). Head space: head centre (0, 0, 0.68), 1.3 across, face at y = -0.65"""
    objs = [
        rbox(n + '_hairtop', (1.44, 1.44, top), (0, 0.04, 1.36 - top / 2 + 0.06), 0.2, c, m, parent=head),
        rbox(n + '_hairback', (1.44, 0.5, back), (0, 0.48, 1.36 - back / 2), 0.2, c, m, parent=head),
    ]
    for s in (-1, 1):
        objs.append(rbox(f'{n}_hairside{s}', (0.14, 1.0, sides), (0.69 * s, 0.12, 1.36 - sides / 2), 0.06, c, m, parent=head))
    for i, (x, length, tilt) in enumerate(fringe or ()):
        objs.append(lock(f'{n}_fringe{i}', (x, -0.66, 1.3), (tilt, -0.25, -1), length, 0.2, c, m, head))
    return objs


def face(n, c, head, iris, mouth='smile', blush=None, **kw):
    """big anime eyes (r6 eyes) and a small mouth: smile, grin, flat, smirk"""
    k = M()
    eyes(n, c, head, iris, **({'w': 0.21, 'h': 0.3, 'z': 0.62} | kw))
    if mouth == 'flat':
        rbox(n + '_mouth', (0.2, 0.03, 0.04), (0, -0.656, 0.34), 0.015, c, k['black'], parent=head, cuts=1)
    elif mouth == 'smirk':
        rbox(n + '_mouth', (0.2, 0.03, 0.045), (0.04, -0.656, 0.35), 0.015, c, k['black'], rot=(0, -0.25, 0), parent=head, cuts=1)
    else:
        big = mouth == 'grin'
        g = ell(n + '_mouth', (0, -0.65, 0.38), (0.15 if big else 0.1, 0.03, 0.1 if big else 0.06), c, k['mouth'], parent=head, seg=16, rings=8)
        bm = bmesh.new(); bm.from_mesh(g.data)
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z > 0.385], context='VERTS')
        bm.to_mesh(g.data); bm.free()
    if blush:
        for s in (-1, 1):
            ell(f'{n}_blush{s}', (0.38 * s, -0.655, 0.44), (0.11, 0.02, 0.05), c, blush, parent=head, seg=10, rings=6)


def bare_arms(b, c, skin, keep_cuff=False):
    """drop the stock sleeves: bare (or wrapped) forearms below a short sleeve the unit models itself"""
    for a in b['arms'].values():
        for o in list(a.children):
            if '_sleeve' in o.name or ('_cuff' in o.name and not keep_cuff):
                bpy.data.objects.remove(o, do_unlink=True)
        rbox(a.name + '_forearm', (0.94, 0.94, 1.2), (0, 0, -0.5), 0.12, c, skin, parent=a)


def burst(name, c, parent, at, m, size=0.3, n=6, spread=0.35, seed=1):
    """an effect: a puff of blobs round `at` (parent space) under an empty, for fx"""
    e = empty(name, c, tuple(at), parent=parent)
    rnd = random.Random(seed)
    ell(name + '_core', (0, 0, 0), (size, size, size), c, m, parent=e, seg=10, rings=6)
    for i in range(n - 1):
        v = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-1, 1))).normalized() * spread
        r = size * rnd.uniform(0.45, 0.75)
        ell(f'{name}_{i}', tuple(v), (r, r, r), c, m, parent=e, seg=8, rings=5)
    return e


def arc_fx(name, c, parent, at, m, radius=1.6, width=0.25, sweep=2.4, tilt=(0, 0, 0), seed=0):
    """an effect: a flat crescent (a sword's slash, a swipe) centred on `at`, sweeping `sweep` radians, in the
    plane given by `tilt` (an euler; flat in XY when 0)"""
    e = empty(name, c, tuple(at), parent=parent, rot=tilt)
    bm = bmesh.new()
    steps = 18
    rows = []
    for i in range(steps + 1):
        a = -sweep / 2 + sweep * i / steps
        w = width * math.sin(math.pi * i / steps) + 0.02   # thin at both ends
        rows.append((bm.verts.new((math.cos(a) * radius, math.sin(a) * radius, 0)),
                     bm.verts.new((math.cos(a) * (radius - w), math.sin(a) * (radius - w), 0))))
    for (a0, a1), (b0, b1) in zip(rows, rows[1:]):
        bm.faces.new((a0, b0, b1, a1))
    bmesh.ops.solidify(bm, geom=bm.faces[:], thickness=0.04)
    _finish(bm, name + '_arc', c, m, (0, 0, 0), e, smooth=False)
    return e


def ring_fx(name, c, parent, at, m, radius=1.8, width=0.3, height=0.18):
    """an effect: a ring on the ground (a shockwave, a frost circle)"""
    e = empty(name, c, tuple(at), parent=parent)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=False, segments=24, radius1=radius, radius2=radius, depth=height)
    _finish(bm, name + '_out', c, m, (0, 0, 0), e)
    cyl(name + '_in', (0, 0, -height / 2 + 0.02), radius - width, radius - width, 0.04, c, m, parent=e, seg=24)
    return e


def only_level(variants, fx, level):
    """a preview at one level: drop the variants and effects not worn then"""
    if level is None:
        return variants, fx
    for _, _, a, z, objs in variants:
        if not a <= level <= z:
            for o in objs:
                bpy.data.objects.remove(o, do_unlink=True)
    for _, _, a, z, e in fx:
        if not a <= level <= z:
            for o in descendants(e):
                bpy.data.objects.remove(o, do_unlink=True)
    return [v for v in variants if v[2] <= level <= v[3]], [f for f in fx if f[2] <= level <= f[3]]


# ---------------------------------------------------------------- clips

def _attack(style, A, fx):
    """the attack clip of a style as poses(...) frames: A is the actor's name, fx its effect node names. Keys are
    offsets from rest; an arm hangs along -Z, so a turn of -x about X swings it forward and up (-pi/2: straight
    ahead, -pi: straight up), +y about Y swings the right arm out to his right"""
    t, h, aR, aL, root = f'{A}_torso', f'{A}_head', f'{A}_armR', f'{A}_armL', A
    pop = lambda s, d=0.0: {k: (None, (0, -d, 0), s) for k in fx}
    if style == 'slash':     # a blade: up and out over the right shoulder, then a cut down and across
        wind = {aR: ((-2.5, 0.6, 0), None), t: ((0, 0, -0.35), None), h: ((0, 0, 0.15), None), aL: ((-0.4, 0, 0), None)}
        cut = {aR: ((-0.7, -0.7, 0.4), None), t: ((0.08, 0, 0.35), None), h: ((0, 0, -0.1), None), aL: ((0.3, 0, 0), None),
               root: (None, (0, -0.25, 0))}
        return [(0, {}), (0.12, wind), (0.2, plus(cut, pop(0.6))), (0.28, plus(cut, pop(1.0))), (0.36, plus(cut, pop(1.1))), (0.37, cut), (0.6, {})], 0.6
    if style == 'reap':      # a two-handed sweep: right to left across the front, low
        wind = {aR: ((-1.2, 1.0, 0), None), aL: ((-1.2, 0.6, 0), None), t: ((0, 0, -0.6), None)}
        cut = {aR: ((-1.1, -0.7, 0), None), aL: ((-1.1, -1.0, 0), None), t: ((0.1, 0, 0.6), None), root: (None, (0, -0.2, 0))}
        return [(0, {}), (0.16, wind), (0.26, plus(cut, pop(0.7))), (0.36, plus(cut, pop(1.15))), (0.44, plus(cut, pop(1.2))), (0.45, cut), (0.75, {})], 0.75
    if style == 'draw':      # a bow in the left hand, resting raised about 1 rad: up to aim, the string hand pulls
        # back to the cheek, release
        aim = {aL: ((-0.55, 0, -0.1), None), aR: ((-1.6, 0, 0.55), None), t: ((0, 0, 0.3), None), h: ((0, 0, -0.25), None)}
        drawn = plus(aim, {aR: ((0.15, 0, 0.35), (0, 0.25, 0))})
        loose = plus(aim, {aR: ((-0.1, 0.5, 0.2), None)})
        return [(0, {}), (0.14, aim), (0.3, drawn), (0.34, plus(loose, pop(0.9))), (0.42, plus(loose, pop(1.2, 0.3))), (0.43, loose), (0.7, {})], 0.7
    if style == 'cast':      # a staff held upright: drawn back (the arm forward tips its head back), then swept
        # forward so its head points at the target (the arm swings back past rest), a flash at its head
        up = {aR: ((-0.75, 0, 0), None), t: ((-0.1, 0, 0), None), h: ((-0.12, 0, 0), None), aL: ((-0.5, 0, -0.3), None)}
        out = {aR: ((0.65, 0, 0), None), t: ((0.18, 0, 0), None), h: ((0.05, 0, 0), None), aL: ((-0.9, 0, -0.4), None), root: (None, (0, -0.2, 0))}
        return [(0, {}), (0.16, up), (0.26, plus(out, pop(0.8))), (0.36, plus(out, pop(1.2))), (0.44, plus(out, pop(1.25))), (0.45, out), (0.72, {})], 0.72
    if style == 'punch':     # a straight right, the left already up, then a left hook: two impacts
        guard = {aL: ((-1.2, 0, 0), None), aR: ((-1.1, 0, 0), None), t: ((0, 0, -0.2), None)}
        jabR = {aR: ((-1.6, 0, 0), (0, -0.5, 0)), aL: ((-1.2, 0, 0), None), t: ((0.1, 0, 0.35), None), root: (None, (0, -0.2, 0))}
        jabL = {aL: ((-1.6, 0, 0), (0, -0.5, 0)), aR: ((-1.1, 0, 0), None), t: ((0.1, 0, -0.35), None), root: (None, (0, -0.25, 0))}
        return [(0, {}), (0.08, guard), (0.15, plus(jabR, pop(0.9))), (0.22, plus(guard, pop(0.4))), (0.29, plus(jabL, pop(1.1))),
                (0.36, plus(jabL, pop(0.6))), (0.37, jabL), (0.6, {})], 0.6
    if style == 'slam':      # a hammer: both arms up overhead, a crouch and a slam, the ground ring spreading
        up = {aR: ((-2.9, 0, 0), None), aL: ((-2.9, 0, 0), None), t: ((-0.2, 0, 0), None), root: (None, (0, 0, 0.25))}
        down = {aR: ((-0.9, 0, 0), None), aL: ((-0.9, 0, 0), None), t: ((0.35, 0, 0), None), h: ((-0.2, 0, 0), None), root: (None, (0, -0.2, -0.25)),
                f'{A}_legR': ((0.4, 0, 0), None), f'{A}_legL': ((-0.3, 0, 0), None)}
        ring = lambda s: {k: (None, None, s) for k in fx}
        return [(0, {}), (0.2, up), (0.3, plus(down, ring(0.5))), (0.42, plus(down, ring(1.0))), (0.56, plus(down, ring(1.3))), (0.57, down), (0.85, {})], 0.85
    if style == 'thrust':    # a lance: drawn back, then a lunge, the tip flashing
        back = {aR: ((-0.2, 0, 0), (0, 0.5, 0)), t: ((-0.1, 0, -0.3), None), root: (None, (0, 0.2, 0)), f'{A}_legL': ((-0.4, 0, 0), None)}
        lunge = {aR: ((-0.35, 0, 0), (0, -0.7, 0)), t: ((0.25, 0, 0.15), None), root: (None, (0, -0.6, -0.1)),
                 f'{A}_legL': ((-0.7, 0, 0), None), f'{A}_legR': ((0.5, 0, 0), None)}
        return [(0, {}), (0.14, back), (0.22, plus(lunge, pop(0.9))), (0.3, plus(lunge, pop(1.2))), (0.36, plus(lunge, pop(1.25))), (0.37, lunge), (0.62, {})], 0.62
    if style == 'throw':     # thrown blades: back over the shoulder, a flick, then the left hand too
        wind = {aR: ((-2.8, 0.3, 0), None), t: ((0, 0, -0.3), None), aL: ((-0.6, 0, 0), None)}
        flick = {aR: ((-1.0, -0.3, 0), None), t: ((0.1, 0, 0.3), None), aL: ((-1.4, 0, 0.3), None), root: (None, (0, -0.2, 0))}
        return [(0, {}), (0.1, wind), (0.18, plus(flick, pop(0.8))), (0.26, plus(flick, pop(1.1))), (0.32, plus(flick, pop(1.15))), (0.33, flick), (0.5, {})], 0.5
    if style == 'blast':     # a big gun at the hip: braced, a shot (the flash), the kick back
        brace = {aR: ((-0.25, 0, 0), None), aL: ((-0.3, 0, 0), None), t: ((0.08, 0, 0), None), f'{A}_legL': ((-0.3, 0, 0), None)}
        kick = {aR: ((-0.45, 0, 0), (0, 0.2, 0.1)), aL: ((-0.45, 0, 0), (0, 0.2, 0.1)), t: ((-0.15, 0, 0), None), root: (None, (0, 0.3, 0)),
                f'{A}_legL': ((-0.3, 0, 0), None)}
        f = 1 / FPS
        return [(0, {}), (0.08, brace), (0.1, plus(brace, pop(1.0))), (0.1 + 3 * f, plus(kick, pop(1.2, 0.2))), (0.1 + 4 * f, kick), (0.45, {})], 0.45
    raise ValueError(f'hero: no attack style {style!r}')


def hero_clips(A, n, attack, fx, top_arm=-2.9, lift=0.85):
    """idle (breathes, looks round, the weapon arm sways), place (drops in), upgrade (a jump and a spin, weapon up)
    and the attack of its style"""
    t, h, aR, aL = f'{A}_torso', f'{A}_head', f'{A}_armR', f'{A}_armL'
    clip(A, 'idle', n, {
        t: [(0, None, None), (1.3, (0.03, 0, 0), (0, 0, 0.03)), (2.6, None, None)],
        h: [(0, None, None), (0.7, (0.03, 0, 0.18), None), (1.6, (-0.03, 0, -0.15), None), (2.6, None, None)],
        aR: [(0, None, None), (1.3, (-0.07, 0, 0), None), (2.6, None, None)],
        aL: [(0, None, None), (1.3, (-0.05, 0, 0), None), (2.6, None, None)],
    }, 2.6)
    clip(A, 'place', n, {
        A: [(0, None, (0, 0, 2.2)), (0.25, None, None), (0.32, None, (0, 0, -0.12)), (0.42, None, (0, 0, 0.08)), (0.5, None, None)],
        aL: [(0, (-1.0, 0, 0), None), (0.25, (-0.5, 0, 0), None), (0.5, None, None)],
        aR: [(0, (-1.0, 0, 0), None), (0.25, (-0.5, 0, 0), None), (0.5, None, None)],
    }, 0.5)
    up = {aR: ((top_arm, 0, 0), None), aL: ((-0.6, 0, -0.5), None), h: ((-0.2, 0, 0), None)}
    clip(A, 'upgrade', n, poses(
        (0, {}),
        (0.15, {A: (None, (0, 0, -0.12)), t: ((0.12, 0, 0), None)}),
        (0.55, plus(up, {A: ((0, 0, TAU / 2), (0, 0, lift)), f'{A}_legL': ((-0.45, 0, 0), None), f'{A}_legR': ((-0.45, 0, 0), None)})),
        (0.95, plus(up, {A: ((0, 0, TAU), None)})),
        (1.05, plus(up, {A: ((0, 0, TAU), (0, 0, -0.1))})),
        (1.4, plus(up, {A: ((0, 0, TAU), None)})),
        (1.65, {A: ((0, 0, TAU), None)}),
    ), 1.65)
    if attack:
        frames, length = _attack(attack, A, fx)
        clip(A, 'attack', n, poses(*frames), length)


def export_hero(path, A, build, attack, budget=9000, **clip_kw):
    """rig, animate and export a unit built by `build` (see the top of this file)"""
    with export_scene() as (scn, work):
        b, variants, fx = build(work, (0, 0, 0), 0.0)   # at the origin, facing -Y (the game's +Z)
        scn.view_layers[0].update()
        own = {o for v in variants for o in v[4]} | {o for f in fx for o in descendants(f[4])}
        parts = [(p, par, piv, [o for o in objs if o not in own]) for p, par, piv, objs in body_parts(A, b)]
        pivot = {p: piv for p, _, piv, _ in parts}
        pivot[None] = Vector((0, 0, 0))   # 'root': the character's own node, at the origin
        groups = {}
        for piece, key, a, z, objs in variants:
            groups.setdefault((piece, key, a, z), []).extend(objs)
        part = lambda key: None if key == 'root' else f'{A}_{key}'
        side = lambda key: '' if key in ('torso', 'head', 'root') else key[-1]
        extra = [(f'{A}_{piece}{side(key)}_lv{a}to{z}', part(key), pivot[part(key)], objs) for (piece, key, a, z), objs in groups.items()]
        names = []
        for name, key, a, z, e in fx:
            node = f'{A}_{name}_lv{a}to{z}'
            names.append(node)
            extra.append((node, part(key), e.matrix_world.translation.copy(), descendants(e)))
        n = rig_actor(A, parts + extra, Vector((0, 0, 0)), scn, budget)
        for node in names:
            hide_at_rest(n[node])
        hero_clips(A, n, attack, names, **clip_kw)
        stats = {A: (tri_count(list(n.values())), len(n)), 'nodes': sorted(n)}
        stats['bytes'] = export_glb(path, scn)
        return stats


# ---------------------------------------------------------------- previews

PREVIEW_HERO_SPACING = 6.0


def preview_hero(build, top):
    """every level side by side (collections <unit>_Lv{n}), rendered to OUTDIR"""
    cam = setup_stage()
    group = coll(SCN + '_Levels')
    for lv in range(top + 1):
        c = coll(f'{SCN}_Lv{lv}', group)
        clear_coll(c)
        root = empty(f'{SCN}_Lv{lv}', c, (lv * PREVIEW_HERO_SPACING, 0, 0))
        b, _, _ = build(c, (0, 0, 0), 0.0, level=lv)
        b['root'].parent = root
        for o in list(c.objects):
            if not o.name.startswith(SCN + '_'):
                o.name = f'L{lv}_' + o.name
    aim(cam, (top / 2 * PREVIEW_HERO_SPACING, 0, 2.4), 8 + top * 7, yaw=-4, pitch=6)
    render('lineup.png', (2400, 700))
    for lv in (0, top):
        aim(cam, (lv * PREVIEW_HERO_SPACING, 0, 2.6), 11, yaw=-22, pitch=6)
        render(f'lv{lv}.png', (1000, 900))


def upright(rest):
    """arm space: the way out of the fist that points straight up while the arm rests turned `rest` forward
    (its rotation_euler.x is -rest): for a staff held upright"""
    return Vector((0, -math.sin(rest), math.cos(rest)))


def bent(name, mid, along, back, length, depth, r, c, m, parent, steps=8):
    """a bow stave (or any bent rod) through `mid`: along ±`along` for length/2 each way, the ends bending
    `depth` toward `back`. Returns (objects, the two tips)"""
    along, back = Vector(along).normalized(), Vector(back).normalized()
    pts = [Vector(mid) + along * (u * length / 2) + back * (depth * u * u) for u in (-1 + 2 * i / steps for i in range(steps + 1))]
    objs = [stick(f'{name}{i}', a, b, r * (1 - 0.4 * abs(i - steps / 2) / (steps / 2)), r * (1 - 0.4 * abs(i + 1 - steps / 2) / (steps / 2)), c, m, parent, seg=8)
            for i, (a, b) in enumerate(zip(pts, pts[1:]))]
    return objs, (pts[0], pts[-1])
