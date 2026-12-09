# Ajit: his look on the shared R6 body (../r6.py). Run by ../run.py.
#
# His outfit changes with his level: every upgrade puts one more piece in white, and his eyes open wider and glow
# brighter. Each piece that changes is modelled in every colour it takes; `ajit()` returns them as variants
# (piece, body part, first level, last level, objects), which export.py rigs as `ajit_<piece>_lv<a>to<b>` nodes
# under that part. The game shows such a node only at levels a..b (setLevelParts in view/models.ts).

AJIT_SKIN = (0.6, 0.4, 0.29)
AJIT_DARK = (0.17, 0.17, 0.19)       # charcoal: what he starts in
AJIT_CREAM = (0.95, 0.93, 0.88)      # the cream-white hoodie of the photo
AJIT_TOP = 6                         # his last level
# (piece, part, level it turns white). Everything before that level is the dark version.
AJIT_WHITENS = (
    ('shoes', 'legs', 1),
    ('strings', 'torso', 2),
    ('pants', 'legs', 3),
    ('sleeves', 'arms', 4),
    ('hoodie', 'torso', 5),
    ('patka', 'head', 6),
)


def _recolour(objs, m, c, tag):
    """copies of objs (same parents and places) in material m"""
    out = []
    for o in objs:
        d = o.copy()
        d.data = o.data.copy()
        d.data.materials.clear()
        d.data.materials.append(m)
        d.name = o.name + tag
        c.objects.link(d)
        out.append(d)
    return out


def ajit(c, loc, yaw, level=None):
    """Ajit at loc. level=None: every variant (for export); a level: only what he wears then (previews).
    Returns (body, variants): variants are (piece, part key, from, to, objects); part keys are torso, head, armR,
    armL, legR, legL"""
    dark = mat('ajit_dark', AJIT_DARK, var=0.12, scale=12)
    cream = mat('ajit_cream', AJIT_CREAM, var=0.07, scale=12)
    P = {
        'skin': mat('ajit_skin', AJIT_SKIN, var=0.05, scale=3),
        'top': dark, 'sleeve': dark, 'cuff': dark, 'pants': dark, 'shoe': dark,
        'sole': mat('sole_white', (0.95, 0.95, 0.94), var=0.03),
    }
    b = body('Ajit', c, P, loc, yaw, 0.76, head_scale=1.2)
    head, torso, arms, legs, n = b['head'], b['torso'], b['arms'], b['legs'], 'Ajit'
    k = M()
    hair = mat('ajit_beard', (0.06, 0.05, 0.05), rough=0.5, var=0.15)
    black = mat('ajit_patka', (0.05, 0.05, 0.06), rough=0.45, var=0.08)
    white_patka = mat('ajit_patka_white', (0.97, 0.97, 0.96), rough=0.45, var=0.05)
    string_dark = mat('ajit_string_dark', (0.32, 0.32, 0.35), var=0.05)
    string_white = mat('ajit_string', (0.98, 0.98, 0.97), var=0.02)
    bud = mat('ajit_earbud', (0.98, 0.98, 0.98), rough=0.25, var=0)

    # ---- neck (keeps the torso part from being empty once its hoodie is a variant)
    cyl(n + '_neck', (0, 0, 1.02), 0.34, 0.32, 0.18, c, P['skin'], parent=torso)

    # ---- face: thick brows, a short boxed beard and moustache, a small mouth; an earbud in his right ear
    for s in (-1, 1):
        rbox(f'{n}_brow{s}', (0.3, 0.05, 0.09), (0.25 * s, -0.66, 0.9), 0.03, c, hair, rot=(0, 0.08 * s, 0), parent=head, cuts=1)
        rbox(f'{n}_sideburn{s}', (0.1, 0.42, 0.5), (0.655 * s, -0.04, 0.6), 0.04, c, hair, parent=head)
    rbox(n + '_beard', (1.34, 0.98, 0.38), (0, -0.18, 0.2), 0.16, c, hair, parent=head)
    rbox(n + '_moustache', (0.44, 0.07, 0.08), (0, -0.7, 0.475), 0.03, c, hair, parent=head, cuts=1)
    rbox(n + '_mouth', (0.2, 0.03, 0.04), (0, -0.69, 0.415), 0.02, c, k['mouth'], parent=head, cuts=1)
    ell(n + '_nose', (0, -0.69, 0.56), (0.08, 0.07, 0.09), c, P['skin'], parent=head, seg=10, rings=6)
    ell(n + '_earbud', (-0.69, 0.0, 0.62), (0.07, 0.09, 0.09), c, bud, parent=head, seg=10, rings=6)
    rbox(n + '_earstem', (0.05, 0.05, 0.2), (-0.7, -0.03, 0.5), 0.02, c, bud, parent=head, cuts=1)

    # ---- hoodie details that change with the hoodie
    hood = [
        rbox(n + '_hood', (1.5, 0.38, 0.6), (0, 0.64, 0.78), 0.16, c, dark, parent=torso),
        rbox(n + '_hoodrim', (1.3, 0.9, 0.24), (0, 0.05, 1.0), 0.1, c, dark, parent=torso),
        rbox(n + '_pocket', (1.16, 0.04, 0.5), (0, -0.53, -0.55), 0.06, c, dark, parent=torso),
        rbox(n + '_hem', (2.1, 1.1, 0.18), (0, 0, -0.92), 0.07, c, dark, parent=torso),
    ]
    strings = []
    for s in (-1, 1):
        strings.append(rbox(f'{n}_string{s}', (0.06, 0.04, 0.62), (0.2 * s, -0.55, 0.52), 0.02, c, string_dark, parent=torso, cuts=1))
        strings.append(rbox(f'{n}_aglet{s}', (0.08, 0.06, 0.1), (0.2 * s, -0.56, 0.18), 0.02, c, string_dark, parent=torso, cuts=1))

    # ---- the patka: snug over the top and back of his head, folded at the forehead, a knot on top
    patka = [
        rbox(n + '_patkacap', (1.42, 1.42, 0.58), (0, 0.02, 1.11), 0.26, c, black, parent=head),
        rbox(n + '_patkaback', (1.42, 0.52, 0.86), (0, 0.46, 0.83), 0.2, c, black, parent=head),
        rbox(n + '_patkafold', (1.44, 0.08, 0.18), (0, -0.66, 1.1), 0.05, c, black, rot=(0.06, 0, 0), parent=head),
        ell(n + '_patkaknot', (0, 0.12, 1.43), (0.2, 0.2, 0.13), c, black, parent=head, seg=12, rings=8),
    ]

    # ---- the pieces of R6 body() that change colour
    def own(o, part):
        return [x for x in descendants(o) if x.type == 'MESH' and part in x.name]
    shoes = [o for L in legs.values() for o in own(L, '_shoe')]
    pants = [o for L in legs.values() for o in own(L, '_pants')]
    sleeves = [o for a in arms.values() for o in own(a, '_sleeve') + own(a, '_cuff')]
    hoodie = [torso] + hood

    variants = []

    def two_tone(piece, objs, white_m, at, part_of):
        """the dark objs up to level at-1, white copies from at on; per part when objs span two parts"""
        whites = _recolour(objs, white_m, c, '_w')
        for o, w in zip(objs, whites):
            key = part_of(o)
            variants.append((piece, key, 0, at - 1, [o]))
            variants.append((piece, key, at, AJIT_TOP, [w]))

    two_tone('shoes', shoes, cream, 1, lambda o: 'leg' + ('R' if 'shoeR' in o.name else 'L'))
    two_tone('strings', strings, string_white, 2, lambda o: 'torso')
    two_tone('pants', pants, cream, 3, lambda o: 'leg' + ('R' if 'pantsR' in o.name else 'L'))
    two_tone('sleeves', sleeves, cream, 4, lambda o: 'arm' + ('R' if ('sleeveR' in o.name or 'cuffR' in o.name) else 'L'))
    two_tone('patka', patka, white_patka, 6, lambda o: 'head')
    # the hoodie body is the torso mesh itself, which parents everything on it: variants copy it instead
    hoodie_dark = _recolour(hoodie, dark, c, '_d')
    hoodie_white = _recolour(hoodie, cream, c, '_w')
    for o in hoodie_dark + hoodie_white:
        o.parent = torso
        o.matrix_parent_inverse = Matrix.Identity(4)
    # the copies sit in the torso's space: the torso copy at its origin, the rest where they were
    for o, src in zip(hoodie_dark + hoodie_white, hoodie + hoodie):
        o.location = (0, 0, 0) if src is torso else src.location
    variants.append(('hoodie', 'torso', 0, 4, hoodie_dark))
    variants.append(('hoodie', 'torso', 5, AJIT_TOP, hoodie_white))
    hide_mesh(torso)
    for o in hood:
        bpy.data.objects.remove(o, do_unlink=True)

    # ---- eyes, one set per level: heavy lids that lift, irises that glow brighter
    for lv in range(AJIT_TOP + 1):
        f = lv / AJIT_TOP
        iris_col = tuple(a + (b2 - a) * f for a, b2 in zip((0.3, 0.17, 0.08), (1.0, 0.86, 0.45)))
        iris = mat(f'ajit_iris{lv}', iris_col, var=0, emit=0.15 + 2.2 * f * f, emit_col=iris_col)
        objs = []
        for s in (-1, 1):
            x, w, h, z = 0.25 * s, 0.24, 0.27, 0.71
            objs.append(rbox(f'{n}_eye{lv}_{s}', (w, 0.04, h), (x, -0.655, z), 0.07, c, k['black'], parent=head, cuts=1))
            objs.append(rbox(f'{n}_iris{lv}_{s}', (w * 0.75, 0.04, h * 0.66), (x, -0.668, z - h * 0.12), 0.05, c, iris, parent=head, cuts=1))
            objs.append(rbox(f'{n}_shine{lv}_{s}', (0.06, 0.03, 0.06), (x - 0.04 * s, -0.69, z + h * 0.12), 0.02, c, k['eye_white'], parent=head, cuts=1))
            lid = h * (0.6 - 0.55 * f)   # heavy-lidded at first, wide open at the top
            if lid > 0.02:
                objs.append(rbox(f'{n}_lid{lv}_{s}', (w + 0.04, 0.06, lid), (x, -0.674, z + h / 2 - lid / 2 + 0.01), 0.03, c, P['skin'], parent=head, cuts=1))
        variants.append(('eyes', 'head', lv, lv, objs))

    if level is not None:   # a preview: keep only what he wears at that level
        for piece, key, a, b2, objs in variants:
            if not a <= level <= b2:
                for o in objs:
                    bpy.data.objects.remove(o, do_unlink=True)
        variants = [v for v in variants if v[2] <= level <= v[3]]

    # pose: arms hanging loose, a little slumped
    b['arms']['R'].rotation_euler = (-0.12, 0, -0.06)
    b['arms']['L'].rotation_euler = (-0.12, 0, 0.06)
    return b, variants


def hide_mesh(o):
    """empty a mesh object's geometry (it stays as a parent)"""
    me = bpy.data.meshes.new(o.name + '_none')
    o.data = me
