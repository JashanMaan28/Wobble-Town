# Harry, AJ and AJ's rifle. Run after lib.py (exec'd into the same namespace).


def blobs(name, items, c, m, parent=None, seg=10, rings=7):
    if EXPORT:
        seg, rings = 7, 5
    bm = bmesh.new()
    for ctr, r in items:
        rr = (r, r, r) if isinstance(r, (int, float)) else r
        g = bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=rings, radius=1.0)
        for v in g['verts']:
            v.co = Vector(ctr) + Vector((v.co.x * rr[0], v.co.y * rr[1], v.co.z * rr[2]))
    return _finish(bm, name, c, m, (0, 0, 0), parent)


def body(name, c, P, loc, yaw, scale, head_scale=1.0):
    """the Roblox-style body; returns its parts. Head space: head centre (0, 0, 0.68), face at y = -0.65"""
    root = empty(name, c, loc, rot=(0, 0, yaw), scale=scale)
    root.empty_display_size = 1.5
    torso = rbox(name + '_torso', (2.04, 1.04, 2.0), (0, 0, 0), 0.12, c, P['top'], loc=(0, 0, 3), parent=root, cuts=4)
    head = empty(name + '_head', c, (0, 0, 4), parent=root, scale=head_scale)
    rbox(name + '_headmesh', (1.3, 1.3, 1.3), (0, 0, 0.68), 0.3, c, P['skin'], parent=head, cuts=6)
    arms = {}
    for side, x in (('R', -1.5), ('L', 1.5)):
        a = empty(name + '_arm' + side, c, (x, 0, 3.5), parent=root)
        rbox(name + '_sleeve' + side, (1.0, 1.0, 1.6), (0, 0, -0.3), 0.12, c, P['sleeve'], parent=a)
        rbox(name + '_cuff' + side, (1.06, 1.06, 0.18), (0, 0, -1.03), 0.07, c, P['cuff'], parent=a)
        rbox(name + '_hand' + side, (0.92, 0.92, 0.44), (0, 0, -1.28), 0.14, c, P['skin'], parent=a)
        arms[side] = a
    legs = {}
    for side, x in (('R', -0.5), ('L', 0.5)):
        l = empty(name + '_leg' + side, c, (x, 0, 2), parent=root)
        rbox(name + '_pants' + side, (0.98, 0.98, 1.75), (0, 0, -0.85), 0.1, c, P['pants'], parent=l)
        rbox(name + '_shoe' + side, (1.04, 1.22, 0.4), (0, -0.1, -1.76), 0.14, c, P['shoe'], parent=l)
        rbox(name + '_sole' + side, (1.08, 1.28, 0.14), (0, -0.1, -1.93), 0.05, c, P['sole'], parent=l)
        legs[side] = l
    return {'root': root, 'torso': torso, 'head': head, 'arms': arms, 'legs': legs}


def eyes(name, c, head, iris, w=0.2, h=0.27, z=0.64, brow_tilt=0.0, lid_tilt=0.0):
    k = M()
    for s in (-1, 1):
        x = 0.24 * s
        rbox(f'{name}_eye{s}', (w, 0.04, h), (x, -0.655, z), 0.07, c, k['black'], parent=head)
        rbox(f'{name}_iris{s}', (w * 0.7, 0.04, h * 0.55), (x, -0.668, z - h * 0.16), 0.05, c, iris, parent=head)
        rbox(f'{name}_shine{s}', (0.06, 0.03, 0.065), (x - 0.04 * s, -0.69, z + h * 0.2), 0.02, c, k['eye_white'], parent=head)
        rbox(f'{name}_lid{s}', (w + 0.08, 0.05, 0.055), (x, -0.672, z + h / 2), 0.02, c, k['black'], rot=(0, lid_tilt * s, 0), parent=head)
        rbox(f'{name}_brow{s}', (0.22, 0.04, 0.05), (x + 0.01 * s, -0.66, z + h / 2 + 0.13), 0.02, c, k['black'], rot=(0, brow_tilt * s, 0), parent=head)


# ---------------------------------------------------------------- Harry

def harry(c, loc, yaw):
    P = {
        'skin': mat('harry_skin', (0.89, 0.71, 0.55), var=0.05, scale=3),
        'top': mat('harry_jacket', (0.94, 0.94, 0.93), var=0.08, scale=10),
        'sleeve': mat('harry_jacket', (0.94, 0.94, 0.93), var=0.08, scale=10),
        'cuff': mat('harry_trim', (0.74, 0.76, 0.79), var=0.08),
        'pants': mat('harry_denim', (0.22, 0.31, 0.5), var=0.25, scale=14),
        'shoe': mat('harry_shoe', (0.1, 0.1, 0.11), rough=0.5),
        'sole': mat('sole_white', (0.95, 0.95, 0.94), var=0.03),
    }
    b = body('Harry', c, P, loc, yaw, 0.72, head_scale=1.22)
    head, torso, n = b['head'], b['torso'], 'Harry'
    k = M()
    hair = mat('harry_hair', (0.05, 0.045, 0.05), rough=0.4, var=0.15)
    white = mat('cap_white', (0.97, 0.97, 0.96), var=0.06, scale=12)
    navy = mat('navy', (0.1, 0.14, 0.33), var=0.05)
    red = mat('red', (0.8, 0.1, 0.12), var=0.05)
    grey = mat('zip_grey', (0.5, 0.52, 0.55), rough=0.4)
    silver = mat('silver', (0.8, 0.8, 0.82), rough=0.25, metal=0.8, var=0.02)

    # face: big anime eyes, a cheeky grin
    eyes(n, c, head, mat('harry_iris', (0.3, 0.17, 0.08), var=0), w=0.21, h=0.29, z=0.62, brow_tilt=-0.12, lid_tilt=-0.1)
    # a wide grin: a half-moon mouth, top row of teeth
    ell(n + '_mouth', (0.03, -0.645, 0.4), (0.19, 0.03, 0.13), c, k['mouth'], parent=head, seg=20, rings=10)
    cut_top = bpy.data.objects[n + '_mouth']
    bm = bmesh.new(); bm.from_mesh(cut_top.data)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z > 0.405], context='VERTS')
    bm.to_mesh(cut_top.data); bm.free()
    rbox(n + '_teeth', (0.3, 0.03, 0.045), (0.03, -0.668, 0.382), 0.015, c, k['teeth'], parent=head)

    # hair: black, straight, bangs under the cap
    rbox(n + '_haircap', (1.42, 1.42, 0.62), (0, 0.04, 1.08), 0.3, c, hair, parent=head)
    rbox(n + '_hairback', (1.42, 0.45, 0.9), (0, 0.5, 0.74), 0.2, c, hair, parent=head)
    for s in (-1, 1):
        rbox(f'{n}_hairside{s}', (0.12, 0.85, 0.62), (0.68 * s, 0.12, 0.86), 0.05, c, hair, parent=head)
        ell(f'{n}_sideburn{s}', (0.69 * s, -0.25, 0.68), (0.06, 0.13, 0.22), c, hair, parent=head)
    for i, x in enumerate((-0.4, -0.2, 0.0, 0.2, 0.4)):
        ell(f'{n}_bang{i}', (x, -0.69, 0.98 - 0.03 * (i % 2)), (0.13, 0.06, 0.23), c, hair, rot=(0, 0.25 * (-1 if i % 2 else 1) + x * 0.4, 0), parent=head)

    # white cap with a colour-block patch
    ell(n + '_crown', (0, 0.05, 1.12), (0.8, 0.82, 0.52), c, white, parent=head, seg=24, rings=14, zmin=0.0)
    ell(n + '_brim', (0, -0.86, 1.13), (0.64, 0.52, 0.04), c, white, rot=(0.12, 0, 0), parent=head, seg=24)
    ell(n + '_brimunder', (0, -0.86, 1.1), (0.63, 0.51, 0.03), c, mat('cap_under', (0.2, 0.22, 0.25), var=0.05), rot=(0.12, 0, 0), parent=head, seg=24)
    cyl(n + '_button', (0, 0.05, 1.64), 0.09, 0.07, 0.05, c, white, parent=head)
    tilt = (-0.73, 0, 0)
    rbox(n + '_patch', (0.36, 0.025, 0.17), (0, -0.68, 1.36), 0.02, c, white, rot=tilt, parent=head)
    for x, m in ((-0.105, navy), (0.0, white), (0.105, red)):
        rbox(f'{n}_patch{x}', (0.1, 0.03, 0.13), (x, -0.69, 1.36), 0.01, c, m, rot=tilt, parent=head)
    rbox(n + '_patchline', (0.3, 0.032, 0.02), (0, -0.692, 1.36), 0.005, c, navy, rot=tilt, parent=head)

    # white jacket details
    rbox(n + '_hem', (2.1, 1.1, 0.22), (0, 0, -0.9), 0.08, c, P['cuff'], parent=torso)
    rbox(n + '_zip', (0.06, 0.03, 1.72), (0, -0.53, 0.05), 0.01, c, grey, parent=torso)
    rbox(n + '_pull', (0.08, 0.03, 0.16), (0.06, -0.55, 0.7), 0.02, c, silver, parent=torso)
    rbox(n + '_collar', (1.36, 1.2, 0.32), (0, 0.02, 1.0), 0.1, c, P['cuff'], parent=torso)
    rbox(n + '_tee', (0.36, 0.02, 0.22), (0, -0.53, 0.74), 0.02, c, navy, parent=torso)
    rbox(n + '_hood', (1.4, 0.36, 0.6), (0, 0.62, 0.8), 0.16, c, P['top'], parent=torso)
    for s in (-1, 1):
        rbox(f'{n}_pocket{s}', (0.46, 0.03, 0.05), (0.55 * s, -0.53, -0.42), 0.01, c, grey, rot=(0, 0.55 * s, 0), parent=torso)

    # pose: tipping the cap with his right hand, left hand relaxed
    b['arms']['R'].rotation_euler = (-2.75, 0.0, 0.7)
    for i, s in enumerate((-1, 1)):   # peace sign
        rbox(f'{n}_finger{i}', (0.2, 0.2, 0.46), (0.17 * s, 0, -1.62), 0.08, c, P['skin'], rot=(0, 0.22 * s, 0), parent=b['arms']['R'])
    b['arms']['L'].rotation_euler = (0.08, -0.12, 0.0)
    head.rotation_euler = (0.06, 0, 0.12)
    return b


# ---------------------------------------------------------------- AJ

def aj(c, loc, yaw):
    P = {
        'skin': mat('aj_skin', (0.96, 0.8, 0.69), var=0.05, scale=3),
        'top': mat('aj_sweat', (0.46, 0.08, 0.13), var=0.18, scale=16),
        'sleeve': mat('aj_sweat', (0.46, 0.08, 0.13), var=0.18, scale=16),
        'cuff': mat('aj_rib', (0.33, 0.05, 0.09), var=0.15, scale=30),
        'pants': mat('aj_tan', (0.79, 0.66, 0.47), var=0.18, scale=14),
        'shoe': mat('aj_shoe', (0.93, 0.93, 0.92), var=0.05),
        'sole': mat('aj_sole', (0.55, 0.55, 0.57), var=0.05),
    }
    b = body('AJ', c, P, loc, yaw, 1.12, head_scale=0.98)
    head, torso, n = b['head'], b['torso'], 'AJ'
    k = M()
    hair = mat('aj_hair', (0.3, 0.18, 0.09), rough=0.5, var=0.25, scale=20)
    tan_dk = mat('aj_tan_dark', (0.64, 0.52, 0.35), var=0.1)

    # legs a little longer: a tall guy
    for l in b['legs'].values():
        l.scale = (1, 1, 1.12)
        l.location.z = 2.0
    b['root'].location.z = loc[2] + 0.24 * 1.12

    eyes(n, c, head, mat('aj_iris', (0.25, 0.45, 0.68), var=0), w=0.22, h=0.21, z=0.62, brow_tilt=-0.3, lid_tilt=-0.1)
    rbox(n + '_mouth', (0.2, 0.03, 0.045), (0.05, -0.655, 0.34), 0.015, c, k['mouth'], rot=(0, -0.18, 0), parent=head)
    rbox(n + '_nose', (0.08, 0.04, 0.1), (0, -0.66, 0.5), 0.03, c, mat('aj_nose', (0.86, 0.66, 0.55), var=0), parent=head)

    # curly hair: a cap covered in curls
    rbox(n + '_haircap', (1.4, 1.4, 0.58), (0, 0.05, 1.1), 0.28, c, hair, parent=head)
    rnd = random.Random(7)
    curls = []
    N = 170
    for i in range(N):
        zf = 1 - 2 * (i + 0.5) / N
        r = math.sqrt(1 - zf * zf)
        a = i * 2.39996
        p = Vector((math.cos(a) * r * 0.76, math.sin(a) * r * 0.76 + 0.05, 0.92 + zf * 0.62))
        if p.z < 0.62:
            continue
        if p.y < -0.25 and p.z < 1.12:
            continue
        if p.z < 0.8 and abs(p.x) < 0.6 and p.y < 0.2:
            continue
        p += (p - Vector((0, 0.05, 0.85))).normalized() * rnd.uniform(0.0, 0.07)
        curls.append((p, rnd.uniform(0.14, 0.2)))
    for x in (-0.42, -0.2, 0.05, 0.3, 0.48):   # curls falling over the forehead
        curls.append(((x, -0.66, 1.1 + rnd.uniform(-0.04, 0.04)), rnd.uniform(0.13, 0.17)))
    blobs(n + '_curls', curls, c, hair, parent=head)

    # sweatshirt details
    rbox(n + '_waist', (2.1, 1.1, 0.26), (0, 0, -0.9), 0.08, c, P['cuff'], parent=torso)
    rbox(n + '_collar', (1.22, 1.12, 0.16), (0, 0.0, 0.97), 0.06, c, P['cuff'], parent=torso)
    for side, l in b['legs'].items():
        s = -1 if side == 'R' else 1
        rbox(f'{n}_cargo{side}', (0.08, 0.5, 0.42), (0.5 * s, 0.05, -0.85), 0.04, c, tan_dk, parent=l)
        rbox(f'{n}_toe{side}', (1.0, 0.32, 0.22), (0, -0.62, -1.82), 0.08, c, P['sole'], parent=l)

    # pose: low ready (see place_rifle); head turned a little toward the barrel
    head.rotation_euler = (0.08, 0, -0.12)
    return b


# ---------------------------------------------------------------- the rifle (Vandal-inspired, not a copy)

def rifle(name, c, parent):
    """barrel along +X, top +Z, the pistol grip's centre at the origin"""
    root = empty(name, c, parent=parent)
    blk = mat('gun_black', (0.045, 0.045, 0.05), rough=0.45, var=0.2, scale=20)
    dk = mat('gun_dark', (0.1, 0.1, 0.11), rough=0.4, var=0.15)
    gr = mat('gun_grey', (0.2, 0.2, 0.22), rough=0.35, var=0.1)
    org = mat('gun_orange', (0.95, 0.45, 0.12), rough=0.4, var=0.05)
    steel = mat('gun_steel', (0.32, 0.32, 0.34), rough=0.3, metal=0.7, var=0.1)
    p = root
    rbox(name + '_grip', (0.2, 0.19, 0.5), (0, 0, 0), 0.06, c, dk, rot=(0, 0.3, 0), parent=p)
    rbox(name + '_guard', (0.34, 0.06, 0.04), (0.24, 0, 0.1), 0.015, c, blk, parent=p)
    rbox(name + '_trigger', (0.04, 0.04, 0.13), (0.22, 0, 0.17), 0.015, c, steel, rot=(0, 0.3, 0), parent=p)
    rbox(name + '_lower', (1.05, 0.2, 0.2), (0.35, 0, 0.31), 0.04, c, blk, parent=p)
    rbox(name + '_upper', (1.75, 0.25, 0.3), (0.45, 0, 0.55), 0.05, c, blk, parent=p)
    rbox(name + '_cover', (1.0, 0.262, 0.12), (0.45, 0, 0.53), 0.03, c, gr, parent=p)
    rbox(name + '_selector', (0.3, 0.27, 0.04), (0.05, 0, 0.45), 0.015, c, steel, rot=(0, -0.2, 0), parent=p)
    rbox(name + '_rail', (1.35, 0.15, 0.06), (0.55, 0, 0.73), 0.015, c, dk, parent=p)
    for i in range(11):
        rbox(f'{name}_railtooth{i}', (0.06, 0.17, 0.045), (-0.05 + i * 0.12, 0, 0.775), 0.01, c, dk, parent=p)
    rbox(name + '_rsight', (0.14, 0.12, 0.12), (0.0, 0, 0.84), 0.03, c, blk, parent=p)
    # handguard with slanted vents
    rbox(name + '_hand', (1.35, 0.27, 0.34), (2.0, 0, 0.53), 0.08, c, blk, parent=p)
    for i in range(4):
        rbox(f'{name}_vent{i}', (0.09, 0.285, 0.2), (1.6 + i * 0.25, 0, 0.53), 0.03, c, gr, rot=(0, 0.45, 0), parent=p)
    rbox(name + '_handrail', (1.2, 0.14, 0.05), (2.0, 0, 0.72), 0.015, c, dk, parent=p)
    rbox(name + '_gas', (0.8, 0.12, 0.1), (2.2, 0, 0.32), 0.04, c, dk, parent=p)
    rbox(name + '_fsight', (0.1, 0.08, 0.16), (2.6, 0, 0.78), 0.02, c, blk, parent=p)
    # barrel and a muzzle brake
    cyl(name + '_barrel', (2.95, 0, 0.55), 0.055, 0.055, 0.6, c, steel, rot=(0, math.pi / 2, 0), parent=p)
    cyl(name + '_brake', (3.38, 0, 0.55), 0.095, 0.095, 0.38, c, blk, rot=(0, math.pi / 2, 0), parent=p)
    for i in range(3):
        cyl(f'{name}_port{i}', (3.26 + i * 0.11, 0, 0.55), 0.1, 0.1, 0.035, c, gr, rot=(0, math.pi / 2, 0), parent=p)
    # curved magazine
    R, cx, cz = 1.8, 0.62 + 1.8, 0.22
    n = 7
    for i in range(n):
        bta = (i + 0.5) / n * 0.5
        mx, mz = cx - R * math.cos(bta), cz - R * math.sin(bta)
        rbox(f'{name}_mag{i}', (0.34, 0.17, 0.15), (mx, 0, mz), 0.03, c, blk if i % 2 == 0 else dk, rot=(0, -bta, 0), parent=p)
    b = 0.5
    rbox(name + '_magbase', (0.38, 0.19, 0.06), (cx - (R + 0.0) * math.cos(b) + 0.0, 0, cz - R * math.sin(b) - 0.03), 0.02, c, org, rot=(0, -b, 0), parent=p)
    # skeleton stock
    rbox(name + '_tube', (0.5, 0.14, 0.14), (-0.42, 0, 0.52), 0.05, c, dk, parent=p)
    rbox(name + '_stocktop', (1.1, 0.17, 0.15), (-0.95, 0, 0.6), 0.05, c, blk, parent=p)
    rbox(name + '_stockbot', (1.05, 0.17, 0.13), (-0.95, 0, 0.17), 0.05, c, blk, rot=(0, 0.12, 0), parent=p)
    rbox(name + '_stockfront', (0.16, 0.18, 0.5), (-0.45, 0, 0.36), 0.05, c, blk, parent=p)
    rbox(name + '_butt', (0.22, 0.2, 0.72), (-1.5, 0, 0.38), 0.06, c, dk, parent=p)
    rbox(name + '_buttpad', (0.06, 0.205, 0.6), (-1.62, 0, 0.38), 0.02, c, gr, parent=p)
    rbox(name + '_stockline', (0.5, 0.18, 0.03), (-0.95, 0, 0.62), 0.01, c, org, parent=p)
    return root


def aim_arm(arm, target, reach=1.28, stretch=1.3):
    """point an arm (it hangs along -Z from its shoulder) at a point, stretching it a little if it falls short"""
    v = Vector(target) - arm.location
    arm.rotation_mode = 'QUATERNION'
    arm.rotation_quaternion = v.to_track_quat('-Z', 'Y')
    arm.scale = (1, 1, max(1.0, min(stretch, v.length / reach)))


# low ready, like a rifle carried at the chest: grip in the right hand, stock tucked by the right arm,
# barrel pointing down and away to his left, left hand under the handguard
GRIP = Vector((-0.8, -1.05, 3.05))
BARREL = Vector((1.0, -0.12, -0.42)).normalized()


def place_rifle(b, gun, s=1.05):
    aim_arm(b['arms']['R'], GRIP)
    aim_arm(b['arms']['L'], GRIP + BARREL * 1.65 * s)
    x = BARREL
    z = (Vector((0, 0, 1)) - x * x.z).normalized()
    y = z.cross(x)
    m = Matrix((x, y, z)).transposed().to_4x4()
    gun.matrix_basis = Matrix.Translation(GRIP) @ m @ Matrix.Scale(s, 4)
    return gun
