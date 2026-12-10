# Bo, the Market Merchant: his look on the shared R6 body (../r6.py), built with ../hero.py. Run by ../run.py.
#
# A round, cheerful merchant: a mustard happi coat over a cream shirt, a brown apron with a coin pouch at his hip,
# a little moustache, and an abacus held out before him. He doesn't fight (a farm), so he has no attack clip.
# What changes with his level:
#   abacus   wooden with red beads (0-5), gold (6-7)
#   hat      a brown cap from level 3; a top hat with a gold band from level 6
#   pouch    a fatter pouch with coins spilling out from level 4
#   ledger   the Golden Ledger under his left arm when awakened, and gold trim on his coat

BO_TOP = 7
BO_SKIN = (0.95, 0.76, 0.6)
BO_GOLD = (0.85, 0.64, 0.23)
BO_BROWN = (0.42, 0.25, 0.12)
BO_REST = 0.75


def _abacus(n, c, arm, a, frame_col, bead_col, metal):
    tag = str(a)
    fm = mat(f'bo_frame{tag}', frame_col, rough=0.35, metal=metal, var=0.1, scale=14)
    bm_ = mat(f'bo_bead{tag}', bead_col, rough=0.3, metal=metal * 0.6, var=0.04)
    rod = mat('bo_rod', (0.7, 0.62, 0.5), var=0.05)
    # held flat-ish in front of him: the board spans X, and the arm's -Y (forward, tipped up at rest)
    ctr = Vector((0.2, -0.6, -1.3))
    w, h = 1.6, 1.0
    objs = []
    for s in (-1, 1):
        objs.append(rbox(f'{n}_abside{tag}{s}', (0.12, h, 0.14), tuple(ctr + Vector((s * w / 2, 0, 0))), 0.03, c, fm, parent=arm, cuts=1))
        objs.append(rbox(f'{n}_abend{tag}{s}', (w + 0.12, 0.12, 0.14), tuple(ctr + Vector((0, s * h / 2, 0))), 0.03, c, fm, parent=arm, cuts=1))
    objs.append(rbox(f'{n}_abbar{tag}', (w, 0.06, 0.1), tuple(ctr + Vector((0, -0.18, 0))), 0.02, c, fm, parent=arm, cuts=1))
    for i in range(6):
        x = -w / 2 + w * (i + 0.5) / 6
        objs.append(stick(f'{n}_abrod{tag}{i}', ctr + Vector((x, -h / 2, 0)), ctr + Vector((x, h / 2, 0)), 0.02, 0.02, c, rod, arm, seg=6))
        for j, y in enumerate((-0.36, 0.0, 0.14, 0.28) if i % 2 else (-0.28, 0.06, 0.2, 0.34)):
            objs.append(ell(f'{n}_abbead{tag}{i}{j}', tuple(ctr + Vector((x, y, 0))), (0.1, 0.06, 0.09), c, bm_, parent=arm, seg=8, rings=5))
    return objs


def bo(c, loc, yaw, level=None):
    skin = mat('bo_skin', BO_SKIN, var=0.05, scale=3)
    coat = mat('bo_coat', BO_GOLD, var=0.08, scale=10)
    cream = mat('bo_shirt', (0.95, 0.9, 0.8), var=0.05)
    brown = mat('bo_apron', BO_BROWN, var=0.08, scale=10)
    P = {'skin': skin, 'top': coat, 'sleeve': coat, 'cuff': cream, 'pants': mat('bo_pants', (0.3, 0.22, 0.18), var=0.06),
         'shoe': mat('bo_shoe', (0.22, 0.14, 0.08), rough=0.4, var=0.05), 'sole': mat('bo_sole', (0.12, 0.08, 0.05), var=0.04)}
    b = hero_body('Bo', c, P, loc, yaw, scale=(0.94, 0.94, 0.76), head_scale=1.12)
    head, torso, arms, legs, n = b['head'], b['torso'], b['arms'], b['legs'], 'Bo'
    k = M()
    hair = mat('bo_hair', (0.29, 0.19, 0.13), rough=0.6, var=0.15, scale=16)

    # ---- belly, shirt front, apron and its strings; the coat's dark collar band
    ell(n + '_belly', (0, -0.45, -0.25), (0.95, 0.38, 0.75), c, cream, parent=torso, seg=16, rings=10)
    for s in (-1, 1):
        slab(f'{n}_coatcollar{s}', (0.5 * s, -0.52, 1.0), (0.42 * s, -0.75, -0.6), 0.28, 0.06, c, brown, torso)
    rbox(n + '_apron', (1.4, 0.1, 1.25), (0, -0.82, -0.85), 0.05, c, brown, parent=torso, cuts=1)
    rbox(n + '_apronstring', (2.14, 1.2, 0.12), (0, 0.02, -0.4), 0.05, c, brown, parent=torso, cuts=1)
    rbox(n + '_pocket', (0.5, 0.06, 0.35), (0, -0.88, -0.75), 0.04, c, mat('bo_pocket', (0.34, 0.2, 0.1), var=0.06), parent=torso, cuts=1)

    # ---- face: smiling eyes, a grin and a little moustache; hair short and neat, a bit of a bald spot
    face(n, c, head, mat('bo_iris', (0.25, 0.16, 0.1), var=0), mouth='grin', blush=mat('bo_blush', (0.95, 0.58, 0.5), var=0), h=0.18, lid_tilt=-0.15)
    for s in (-1, 1):
        ell(f'{n}_moustache{s}', (0.14 * s, -0.69, 0.5), (0.16, 0.05, 0.05), c, hair, rot=(0, 0.3 * s, 0), parent=head, seg=10, rings=6)
        rbox(f'{n}_hairside{s}', (0.16, 0.9, 0.55), (0.68 * s, 0.12, 0.95), 0.06, c, hair, parent=head)
    rbox(n + '_hairback', (1.44, 0.45, 0.75), (0, 0.5, 0.95), 0.18, c, hair, parent=head)
    rbox(n + '_hairtop', (1.0, 1.0, 0.16), (0, 0.15, 1.38), 0.08, c, hair, parent=head)

    variants, fx = [], []
    variants.append(('abacus', 'armR', 0, 5, _abacus(n, c, arms['R'], 0, (0.5, 0.31, 0.16), (0.75, 0.15, 0.12), 0.0)))
    variants.append(('abacus', 'armR', 6, BO_TOP, _abacus(n, c, arms['R'], 6, (0.95, 0.75, 0.28), (0.98, 0.88, 0.5), 0.6)))
    capm = mat('bo_cap', BO_BROWN, var=0.08)
    variants.append(('hat', 'head', 3, 5, [rbox(n + '_cap', (1.5, 1.5, 0.35), (0, 0.04, 1.42), 0.16, c, capm, parent=head),
                                           rbox(n + '_capbrim', (1.3, 0.55, 0.08), (0, -0.8, 1.3), 0.04, c, capm, parent=head, cuts=1)]))
    silk = mat('bo_tophat', (0.12, 0.1, 0.1), rough=0.3, var=0.04)
    band = mat('bo_band', (0.95, 0.75, 0.28), rough=0.3, metal=0.5, var=0.03)
    variants.append(('hat', 'head', 6, BO_TOP, [cyl(n + '_tophatbrim', (0, 0, 1.38), 0.95, 0.95, 0.08, c, silk, parent=head, seg=20),
                                                cyl(n + '_tophat', (0, 0, 1.85), 0.62, 0.66, 0.9, c, silk, parent=head, seg=20),
                                                cyl(n + '_tophatband', (0, 0, 1.52), 0.68, 0.68, 0.18, c, band, parent=head, seg=20)]))
    pouch = mat('bo_pouch', (0.55, 0.38, 0.2), var=0.1, scale=14)
    coin = mat('bo_coin', (0.98, 0.82, 0.3), rough=0.3, metal=0.6, var=0.03)
    variants.append(('pouch', 'torso', 0, 3, [ell(n + '_pouch', (-1.12, -0.25, -0.85), (0.25, 0.22, 0.3), c, pouch, parent=torso, seg=12, rings=8)]))
    fat = [ell(n + '_pouchfat', (-1.15, -0.3, -0.85), (0.36, 0.32, 0.4), c, pouch, parent=torso, seg=12, rings=8)]
    for i, (x, y, z) in enumerate(((-1.15, -0.55, -0.45), (-1.0, -0.5, -0.5), (-1.3, -0.48, -0.5))):
        fat.append(cyl(f'{n}_coin{i}', (x, y, z), 0.12, 0.12, 0.04, c, coin, rot=(1.2, 0.3 * i, 0), parent=torso, seg=12))
    variants.append(('pouch', 'torso', 4, BO_TOP, fat))
    book = mat('bo_ledger', (0.6, 0.12, 0.12), var=0.06)
    variants.append(('ledger', 'armL', 7, 7, [rbox(n + '_ledger', (0.3, 1.2, 1.5), (0.55, 0.0, -0.6), 0.05, c, book, parent=arms['L']),
                                               rbox(n + '_ledgerpages', (0.26, 1.12, 1.42), (0.5, 0.0, -0.6), 0.03, c, cream, parent=arms['L'], cuts=1),
                                               rbox(n + '_ledgerclasp', (0.34, 0.2, 1.52), (0.56, -0.5, -0.6), 0.03, c, band, parent=arms['L'], cuts=1)]))
    variants.append(('trim', 'torso', 7, 7, [rbox(n + '_trimhem', (2.12, 1.12, 0.12), (0, 0, -0.95), 0.05, c, band, parent=torso, cuts=1)]
                     + [slab(f'{n}_trimcollar{s}', (0.5 * s, -0.56, 1.0), (0.42 * s, -0.79, -0.6), 0.1, 0.05, c, band, torso) for s in (-1, 1)]))
    variants, fx = only_level(variants, fx, level)

    arms['R'].rotation_euler = (-BO_REST, -0.25, 0)
    arms['L'].rotation_euler = (-0.1, -0.12, 0)
    return b, variants, fx
