# Mr. Sigma, the Function Teacher, and his blackboard: his look on the shared R6 body (../r6.py). Run by ../run.py.
#
# A big, broad teacher: short spiky hair going grey, a round ruddy face and a wide grin, a polo tucked into grey
# slacks and a red lanyard with his ID badge. He changes with his level (each piece is a variant: piece, body
# part, first level, last level, objects; export.py rigs them as `sigma_<piece>_lv<a>to<b>`):
#   beard    none when placed, then every level a bigger one: stubble to a full grey beard
#   polo     light blue (0-1), red (2-3), black (4-5), and at the top his Boise State polo: blue, orange trim
#   shoes    black dress shoes, then blue and orange Boise State sneakers at the top
#   pointer  his chalk-tipped pointer, longer as his range grows (0-2, 3-4, 5-6)
# The blackboard on its easel beside him shows the function of each level (CURVES in core/curve.ts) and a sketch of
# its graph: one variant per level, under the board.

SIGMA_TOP = 6
SIGMA_SKIN = (0.93, 0.72, 0.62)
SIGMA_RUDDY = (0.9, 0.58, 0.52)
SIGMA_HAIR = (0.25, 0.22, 0.21)
SIGMA_HAIR_GREY = (0.47, 0.45, 0.44)
SIGMA_PANTS = (0.47, 0.48, 0.5)
BOISE_BLUE = (0.0, 0.2, 0.63)
BOISE_ORANGE = (0.84, 0.27, 0.05)
# (first level, last level, shirt, trim, Boise logo)
SIGMA_POLOS = (
    (0, 1, (0.66, 0.79, 0.93), (0.58, 0.7, 0.85), False),
    (2, 3, (0.8, 0.1, 0.12), (0.7, 0.08, 0.1), False),
    (4, 5, (0.13, 0.13, 0.14), (0.8, 0.1, 0.12), False),
    (6, 6, BOISE_BLUE, BOISE_ORANGE, True),
)
SIGMA_POINTERS = ((0, 2, 1.7), (3, 4, 2.4), (5, 6, 3.1))   # (from, to, length)
POINTER_DIR = Vector((0, -0.72, -0.69)).normalized()        # arm space: out of his fist, forward and down
POINTER_GRIP = Vector((0, 0.12, -1.3))                       # arm space: inside his fist

# the board's functions and formulas, one per level (core/curve.ts: CURVE_ORDER and CURVES[fn].formula)
BOARD_FNS = (
    ('y = mx', lambda u: u),
    ('y = x²', lambda u: u * u),
    ('y = x³ − x', lambda u: (1.5 * u) ** 3 - 1.5 * u),
    ('y = x⁴ − x', lambda u: (1.35 * u) ** 4 - 1.35 * u),
    ('y = sin x', lambda u: math.sin(u * 2 * math.pi)),
    ('y = x sin x', lambda u: 3 * math.pi * u * math.sin(3 * math.pi * u)),
    ('y = sin x²', lambda u: math.sin((3.6 * u) ** 2)),
)
BOARD_AT = Vector((3.1, 1.3, 0))   # the easel, at his left and a little behind him (modelling units)
BOARD_W, BOARD_H, BOARD_Z = 2.7, 1.9, 2.05   # panel size and the height of its bottom edge


def beam(name, a, b, w, d, c, m, parent=None, r=0.02):
    """a thin box from a to b (in the parent's space): w wide, d deep"""
    a, b = Vector(a), Vector(b)
    v = b - a
    q = v.to_track_quat('Z', 'Y')
    return rbox(name, (w, d, v.length), tuple((a + b) / 2), r, c, m, rot=tuple(q.to_euler('XYZ')), parent=parent, cuts=1)


def strip(name, pts, w, c, m, y=0.0, parent=None):
    """a flat ribbon through points (x, z) in the XZ plane at depth y, facing -Y: a line drawn on a board"""
    bm = bmesh.new()
    n = len(pts)
    rows = []
    for i, (x, z) in enumerate(pts):
        a = pts[max(0, i - 1)]
        b = pts[min(n - 1, i + 1)]
        tx, tz = b[0] - a[0], b[1] - a[1]
        l = math.hypot(tx, tz) or 1.0
        nx, nz = -tz / l * w / 2, tx / l * w / 2
        rows.append((bm.verts.new((x + nx, y, z + nz)), bm.verts.new((x - nx, y, z - nz))))
    for (a0, a1), (b0, b1) in zip(rows, rows[1:]):
        bm.faces.new((a0, b0, b1, a1))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    for f in bm.faces:   # every face towards -Y (the viewer)
        if f.normal.y > 0:
            f.normal_flip()
    return _finish(bm, name, c, m, (0, 0, 0), parent, smooth=False)


def chalk_text(name, text, size, center, c, m, parent=None):
    """text as a mesh, standing in the XZ plane facing -Y, centred on `center` (in the parent's space)"""
    cu = bpy.data.curves.new(name + '_font', 'FONT')
    cu.body = text
    cu.size = size
    cu.align_x, cu.align_y = 'CENTER', 'CENTER'
    cu.extrude = 0.012
    cu.resolution_u = 3 if EXPORT else 6
    tmp = bpy.data.objects.new(name + '_tmp', cu)
    bpy.context.scene.collection.objects.link(tmp)   # evaluated in the open scene: an export scene has no depsgraph yet
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(tmp.evaluated_get(dg))
    bpy.data.objects.remove(tmp, do_unlink=True)
    bpy.data.curves.remove(cu)
    me.transform(Matrix.Translation(Vector(center)) @ Matrix.Rotation(math.pi / 2, 4, 'X'))
    me.materials.append(m)
    o = bpy.data.objects.new(name, me)
    c.objects.link(o)
    if parent:
        o.parent = parent
    return o


# ---------------------------------------------------------------- Mr. Sigma

def _beard(n, c, head, lv, skin):
    """the beard of a level, 1 (stubble) .. 6 (full and grey), on the head. Head space: face at y = -0.65,
    mouth at z 0.27 .. 0.41"""
    f = lv / SIGMA_TOP
    stub, grey = (0.34, 0.3, 0.29), (0.82, 0.8, 0.78)
    col = tuple(a + (b - a) * f ** 1.3 for a, b in zip(stub, grey))
    if lv == 1:
        col = tuple(a * 0.55 + b * 0.45 for a, b in zip(skin, stub))   # a shadow of stubble
    m = mat(f'sigma_beard{lv}', col, rough=0.8, var=0.14, scale=18)
    t = 0.015 + 0.2 * f * f       # how far it stands off his face
    drop = 0.62 * f ** 1.7        # how far it hangs under his chin
    r = 0.04 + 0.16 * f
    front, back = -0.655 - t, 0.25
    top, bot = 0.27, 0.03 - drop
    objs = [rbox(f'{n}_beardchin{lv}', (1.32 + 0.5 * t, back - front, top - bot), (0, (front + back) / 2, (top + bot) / 2), r, c, m, parent=head, cuts=2)]
    for s in (-1, 1):   # cheeks and sideburns, up to his hair; the grin stays clear
        x0, x1 = 0.3, 0.663 + 0.35 * t
        objs.append(rbox(f'{n}_beardcheek{lv}_{s}', (x1 - x0, 0.66 + t * 0.7, 0.36), (s * (x0 + x1) / 2, -0.33 - t * 0.35, 0.33), min(0.14, r + 0.04), c, m, parent=head, cuts=2))
        objs.append(rbox(f'{n}_beardside{lv}_{s}', (0.06 + 0.3 * t, 0.36, 0.46), (s * (0.65 + 0.15 * t), -0.1, 0.66), 0.03, c, m, parent=head, cuts=1))
    if lv >= 2:   # a moustache, darker than the beard (as in the photo)
        mo = mat(f'sigma_moustache{lv}', tuple(x * 0.7 for x in col), rough=0.8, var=0.12, scale=18)
        for s in (-1, 1):   # two lobes from under his nose, drooping at the corners of his grin
            objs.append(ell(f'{n}_moustache{lv}_{s}', (0.14 * s, -0.69 - 0.3 * t, 0.44), (0.17 + 0.04 * f, 0.05 + 0.15 * t, 0.055 + 0.03 * f), c, mo,
                            rot=(0, 0.28 * s, 0), parent=head, seg=12, rings=6))
    if lv >= 5:   # fluff under the chin
        for i, x in enumerate((-0.35, 0.0, 0.35)):
            objs.append(ell(f'{n}_beardfluff{lv}_{i}', (x, front + 0.32, bot + 0.06), (0.32, 0.3, 0.2 + 0.1 * (lv - 5)), c, m, parent=head, seg=10, rings=6))
    return objs


def _polo(n, c, torso, arms, a, z, shirt, trim, boise):
    """one polo (for levels a..z): the shirt on the torso, short sleeves on the arms. Returns {part key: objects}"""
    tag = f'{a}{z}'
    m = mat(f'sigma_polo{tag}', shirt, var=0.1, scale=12)
    tm = mat(f'sigma_trim{tag}', trim, var=0.06, scale=12)
    btn = mat('sigma_button', (0.95, 0.95, 0.93), var=0)
    t = [
        rbox(f'{n}_polo{tag}', (2.04, 1.04, 2.0), (0, 0, 0), 0.12, c, m, parent=torso, cuts=4),
        ell(f'{n}_belly{tag}', (0, -0.42, -0.2), (0.94, 0.33, 0.68), c, m, parent=torso, seg=16, rings=10),
        rbox(f'{n}_collarband{tag}', (1.22, 0.95, 0.16), (0, 0.02, 1.02), 0.07, c, tm, parent=torso),
        rbox(f'{n}_placket{tag}', (0.22, 0.03, 0.58), (0, -0.53, 0.66), 0.02, c, tm, parent=torso, cuts=1),
    ]
    for s in (-1, 1):   # collar points lying on his chest
        t.append(rbox(f'{n}_collar{tag}_{s}', (0.42, 0.05, 0.3), (0.26 * s, -0.54, 0.86), 0.04, c, tm, rot=(0, -0.5 * s, 0), parent=torso, cuts=1))
    for i, zb in enumerate((0.78, 0.52)):
        t.append(cyl(f'{n}_button{tag}_{i}', (0, -0.555, zb), 0.045, 0.045, 0.03, c, btn, rot=(math.pi / 2, 0, 0), parent=torso, seg=10))
    if boise:   # a block B over his heart (his left), orange with a blue edge... and an orange stripe round the hem
        t.append(chalk_text(f'{n}_logo', 'B', 0.48, (0.5, -0.555, 0.52), c, tm, parent=torso))
        t.append(rbox(f'{n}_hemstripe', (2.08, 1.08, 0.08), (0, 0, -0.78), 0.03, c, tm, parent=torso))
    out = {'torso': t}
    for side, arm in arms.items():
        out['arm' + side] = [
            rbox(f'{n}_sleeve{tag}{side}', (1.08, 1.08, 0.86), (0, 0, 0.1), 0.12, c, m, parent=arm),
            rbox(f'{n}_sleeveband{tag}{side}', (1.12, 1.12, 0.12), (0, 0, -0.3), 0.05, c, tm, parent=arm),
        ]
    return out


def _pointer(n, c, arm, a, z, length):
    """his pointer for levels a..z: a wooden stick out of his right fist, a chalk tip that glows at the top"""
    wood = mat('sigma_pointer', (0.58, 0.38, 0.2), var=0.15, scale=20)
    grip = mat('sigma_grip', (0.12, 0.11, 0.11), rough=0.5)
    top = a >= 5
    chalk = mat('sigma_chalk_glow' if top else 'sigma_chalk', (0.97, 0.96, 0.9), var=0, emit=1.4 if top else 0.0)
    d, g = POINTER_DIR, POINTER_GRIP
    tip = g + d * length
    rot = tuple(d.to_track_quat('Z', 'Y').to_euler('XYZ'))
    objs = [
        cyl(f'{n}_stick{a}', tuple(g + d * (length / 2)), 0.07, 0.045, length, c, wood, rot=rot, parent=arm, seg=10),
        cyl(f'{n}_grip{a}', tuple(g + d * 0.1), 0.09, 0.09, 0.55, c, grip, rot=rot, parent=arm, seg=10),
        ell(f'{n}_tip{a}', tuple(tip), (0.1, 0.1, 0.13), c, chalk, rot=rot, parent=arm, seg=10, rings=6),
    ]
    return objs, tip


def sigma(c, loc, yaw, level=None):
    """Mr. Sigma at loc. level=None: every variant (for export); a level: only what he wears then (previews).
    Returns (body, variants, tips): variants are (piece, part key, from, to, objects) with part keys torso, head,
    armR, armL, legR, legL; tips are (from, to, tip) for each pointer (arm space of armR)"""
    skin = mat('sigma_skin', SIGMA_SKIN, var=0.05, scale=3)
    pants = mat('sigma_slacks', SIGMA_PANTS, var=0.1, scale=14)
    P = {
        'skin': skin, 'top': skin, 'sleeve': skin, 'cuff': skin, 'pants': pants,
        'shoe': mat('sigma_shoe', (0.1, 0.09, 0.09), rough=0.35, var=0.04),
        'sole': mat('sigma_sole', (0.2, 0.17, 0.15), var=0.04),
    }
    # broad and heavy-set: wider and deeper than the stock body, big head
    b = body('Sigma', c, P, loc, yaw, (0.86, 0.84, 0.78), head_scale=1.14)
    head, torso, arms, legs, n = b['head'], b['torso'], b['arms'], b['legs'], 'Sigma'
    k = M()
    ruddy = mat('sigma_ruddy', SIGMA_RUDDY, var=0.04, scale=3)
    hair = mat('sigma_hair', SIGMA_HAIR, rough=0.6, var=0.18, scale=16)
    hair_grey = mat('sigma_hair_grey', SIGMA_HAIR_GREY, rough=0.7, var=0.18, scale=16)
    belt = mat('sigma_belt', (0.1, 0.08, 0.07), rough=0.4)
    buckle = mat('sigma_buckle', (0.78, 0.78, 0.8), rough=0.3, metal=0.8, var=0)
    lanyard = mat('sigma_lanyard', (0.78, 0.1, 0.12), var=0.05)
    badge = mat('sigma_badge', (0.96, 0.96, 0.95), var=0)
    photo = mat('sigma_badge_photo', (0.45, 0.6, 0.85), var=0)

    # ---- the stock sleeves go: his polo has short ones, over bare forearms
    for a in arms.values():
        for o in list(a.children):
            if '_sleeve' in o.name or '_cuff' in o.name:
                bpy.data.objects.remove(o, do_unlink=True)
        rbox(a.name + '_forearm', (0.94, 0.94, 1.0), (0, 0, -0.62), 0.12, c, skin, parent=a)
    # the torso box is replaced by each polo: keep the node, drop its mesh
    torso.data = bpy.data.meshes.new(n + '_torso_none')
    cyl(n + '_neck', (0, 0, 1.0), 0.4, 0.38, 0.2, c, skin, parent=torso)
    rbox(n + '_belt', (2.1, 1.1, 0.2), (0, 0, -0.92), 0.06, c, belt, parent=torso)
    rbox(n + '_buckle', (0.26, 0.04, 0.16), (0, -0.56, -0.92), 0.03, c, buckle, parent=torso, cuts=1)

    # ---- the lanyard and his ID badge, hanging over his belly
    for s in (-1, 1):
        beam(f'{n}_lanyard{s}', (0.32 * s, -0.5, 1.0), (0.04 * s, -0.79, 0.08), 0.09, 0.03, c, lanyard, parent=torso)
    rbox(n + '_badgeclip', (0.12, 0.05, 0.12), (0, -0.8, 0.02), 0.02, c, buckle, parent=torso, cuts=1)
    rbox(n + '_badge', (0.38, 0.04, 0.5), (0, -0.8, -0.25), 0.04, c, badge, parent=torso, cuts=1)
    rbox(n + '_badgephoto', (0.18, 0.02, 0.2), (0, -0.825, -0.18), 0.02, c, photo, parent=torso, cuts=1)
    rbox(n + '_badgeline', (0.26, 0.02, 0.04), (0, -0.825, -0.38), 0.01, c, lanyard, parent=torso, cuts=1)

    # ---- face: friendly eyes, a big nose, red cheeks and a wide grin; ears
    eyes(n, c, head, mat('sigma_iris', (0.34, 0.47, 0.6), var=0), w=0.17, h=0.19, z=0.7, brow_tilt=0.1, lid_tilt=0.12)
    ell(n + '_nose', (0, -0.71, 0.56), (0.13, 0.1, 0.12), c, ruddy, parent=head, seg=12, rings=8)
    for s in (-1, 1):
        ell(f'{n}_cheek{s}', (0.38 * s, -0.655, 0.52), (0.12, 0.02, 0.07), c, ruddy, parent=head, seg=10, rings=6)
        ell(f'{n}_ear{s}', (0.68 * s, 0.02, 0.64), (0.07, 0.13, 0.19), c, skin, parent=head, seg=10, rings=6)
    grin = ell(n + '_mouth', (0, -0.655, 0.41), (0.21, 0.03, 0.14), c, k['mouth'], parent=head, seg=20, rings=10)
    bm = bmesh.new(); bm.from_mesh(grin.data)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z > 0.415], context='VERTS')
    bm.to_mesh(grin.data); bm.free()
    rbox(n + '_teeth', (0.32, 0.03, 0.05), (0, -0.68, 0.39), 0.015, c, k['teeth'], parent=head, cuts=1)

    # ---- hair: short and greying at the sides, receding at the temples, spiked up on top
    rbox(n + '_hairback', (1.4, 0.5, 0.86), (0, 0.46, 0.86), 0.18, c, hair_grey, parent=head)
    for s in (-1, 1):
        rbox(f'{n}_hairside{s}', (0.08, 0.74, 0.5), (0.67 * s, 0.1, 0.92), 0.03, c, hair_grey, parent=head)
    rbox(n + '_hairtop', (1.38, 1.08, 0.36), (0, 0.14, 1.23), 0.16, c, hair, parent=head)
    rbox(n + '_widowspeak', (0.36, 0.3, 0.3), (0, -0.4, 1.25), 0.12, c, hair, parent=head)
    spikes = ((0, -0.46, 0.3), (-0.17, -0.34, 0.26), (0.17, -0.34, 0.26), (0, -0.22, 0.34), (-0.32, -0.16, 0.2), (0.32, -0.16, 0.2),
              (-0.16, -0.04, 0.3), (0.16, -0.04, 0.3), (0, 0.12, 0.3), (-0.34, 0.08, 0.2), (0.34, 0.08, 0.2), (-0.16, 0.26, 0.24),
              (0.16, 0.26, 0.24), (0, 0.42, 0.2))
    for i, (x, y, h) in enumerate(spikes):
        cyl(f'{n}_spike{i}', (x, y, 1.36 + h / 2), 0.12, 0.015, h, c, hair, rot=(0.3 * (y < -0.1), 0.45 * x, 0), parent=head, seg=8)

    # ---- the pieces that change with his level
    variants = []
    for lv in range(1, SIGMA_TOP + 1):
        variants.append(('beard', 'head', lv, lv, _beard(n, c, head, lv, SIGMA_SKIN)))
    for a, z, shirt, trim, boise in SIGMA_POLOS:
        for key, objs in _polo(n, c, torso, arms, a, z, shirt, trim, boise).items():
            variants.append(('polo', key, a, z, objs))
    # shoes: the stock black ones up to 5, Boise State sneakers (blue, orange sole and stripe) at the top
    sneaker = mat('sigma_sneaker', BOISE_BLUE, rough=0.5, var=0.06)
    orange = mat('sigma_sneaker_sole', BOISE_ORANGE, var=0.04)
    white = mat('sole_white', (0.95, 0.95, 0.94), var=0.03)
    for side, leg in legs.items():
        stock = [o for o in leg.children if '_shoe' in o.name or '_sole' in o.name]
        variants.append(('shoes', 'leg' + side, 0, SIGMA_TOP - 1, stock))
        variants.append(('shoes', 'leg' + side, SIGMA_TOP, SIGMA_TOP, [
            rbox(f'{n}_sneaker{side}', (1.06, 1.26, 0.44), (0, -0.12, -1.75), 0.16, c, sneaker, parent=leg),
            rbox(f'{n}_sneakersole{side}', (1.1, 1.32, 0.16), (0, -0.12, -1.94), 0.06, c, orange, parent=leg),
            rbox(f'{n}_sneakertoe{side}', (0.9, 0.3, 0.2), (0, -0.66, -1.84), 0.08, c, white, parent=leg),
            beam(f'{n}_sneakerstripe{side}', (0.54 * (1 if side == 'L' else -1), 0.2, -1.88), (0.54 * (1 if side == 'L' else -1), -0.45, -1.62), 0.04, 0.1, c, orange, parent=leg),
        ]))
    tips = []
    for a, z, length in SIGMA_POINTERS:
        objs, tip = _pointer(n, c, arms['R'], a, z, length)
        variants.append(('pointer', 'armR', a, z, objs))
        tips.append((a, z, tip))

    if level is not None:   # a preview: keep only what he wears at that level
        for piece, key, a, z, objs in variants:
            if not a <= level <= z:
                for o in objs:
                    bpy.data.objects.remove(o, do_unlink=True)
        variants = [v for v in variants if v[2] <= level <= v[3]]

    # pose: pointer hand out in front, left hand relaxed
    arms['R'].rotation_euler = (-0.5, 0, 0)
    arms['L'].rotation_euler = (-0.08, -0.14, 0)
    return b, variants, tips


# ---------------------------------------------------------------- the blackboard

def board_graph(fn, n=48):
    """the sketch of a function on the board: points (x, z) in -1..1, scaled to fit"""
    us = [-1 + 2 * i / n for i in range(n + 1)]
    ys = [fn(u) for u in us]
    lo, hi = min(ys), max(ys)
    span = (hi - lo) or 1.0
    return [(u, -1 + 2 * (y - lo) / span) for u, y in zip(us, ys)]


def blackboard(c, at, level=None):
    """the easel and board at `at`; returns (its empty, [(level, objects)]: the formula and graph of each level)"""
    root = empty('Sigma_Board', c, tuple(at))
    wood = mat('sigma_easel', (0.55, 0.36, 0.2), var=0.15, scale=14)
    frame = mat('sigma_frame', (0.47, 0.3, 0.17), var=0.12, scale=14)
    slate = mat('sigma_slate', (0.17, 0.3, 0.23), rough=0.9, var=0.1, scale=6)
    chalk = mat('sigma_chalkline', (0.96, 0.96, 0.92), var=0, emit=0.35)
    axis = mat('sigma_axis', (0.7, 0.76, 0.72), var=0)
    eraser = mat('sigma_eraser', (0.2, 0.25, 0.55), var=0.05)
    felt = mat('sigma_felt', (0.85, 0.85, 0.82), var=0.05)
    zb, w, h = BOARD_Z, BOARD_W, BOARD_H
    zc = zb + h / 2
    # easel: two front legs splayed, one behind
    for s in (-1, 1):
        beam(f'Sigma_EaselLeg{s}', (0.95 * s, 0.05, 0), (0.62 * s, 0.05, zb + h + 0.25), 0.16, 0.16, c, wood, parent=root)
    beam('Sigma_EaselBack', (0, 1.2, 0), (0, 0.15, zb + h - 0.1), 0.14, 0.14, c, wood, parent=root)
    rbox('Sigma_Frame', (w + 0.2, 0.14, h + 0.2), (0, -0.06, zc), 0.05, c, frame, parent=root)
    rbox('Sigma_Slate', (w, 0.06, h), (0, -0.12, zc), 0.02, c, slate, parent=root, cuts=1)
    rbox('Sigma_Tray', (w + 0.1, 0.32, 0.08), (0, -0.26, zb - 0.06), 0.02, c, frame, parent=root, cuts=1)
    for i, x in enumerate((-0.9, -0.62)):
        cyl(f'Sigma_Chalk{i}', (x, -0.3, zb + 0.02), 0.05, 0.05, 0.3, c, chalk, rot=(0, math.pi / 2, 0.2 * i), parent=root, seg=8)
    rbox('Sigma_Eraser', (0.5, 0.2, 0.14), (0.8, -0.28, zb + 0.05), 0.03, c, eraser, parent=root, cuts=1)
    rbox('Sigma_EraserFelt', (0.48, 0.18, 0.05), (0.8, -0.28, zb - 0.01), 0.02, c, felt, parent=root, cuts=1)
    # the graph's axes: always there
    gx, gz, gw, gh = 0.0, zb + 0.6, 2.1, 0.9   # the plot's box (centre, half sizes below)
    face = -0.158
    strip('Sigma_AxisX', [(gx - gw / 2 - 0.05, gz), (gx + gw / 2 + 0.05, gz)], 0.025, c, axis, y=face, parent=root)
    strip('Sigma_AxisY', [(gx, gz - gh / 2 - 0.05), (gx, gz + gh / 2 + 0.05)], 0.025, c, axis, y=face, parent=root)
    per = []
    for lv, (formula, fn) in enumerate(BOARD_FNS):
        if level is not None and lv != level:
            continue
        pts = [(gx + x * gw / 2, gz + y * gh / 2) for x, y in board_graph(fn)]
        objs = [
            chalk_text(f'Sigma_Formula{lv}', formula, 0.42, (0, face, zb + h - 0.32), c, chalk, parent=root),
            strip(f'Sigma_Graph{lv}', pts, 0.06, c, chalk, y=face - 0.004, parent=root),
        ]
        per.append((lv, objs))
    return root, per
