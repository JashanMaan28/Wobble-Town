# The preview scene: every tier side by side (collections <unit>_Lv{n}), each with an empty at its centre.
SPACING = 18.0
# every unit file shares one namespace, so preview-only names carry a PREVIEW_ prefix
PREVIEW_HARRY_AT, PREVIEW_HARRY_YAW = (-3.1, -1.7, 0.0), -0.15
PREVIEW_AJ_AT, PREVIEW_AJ_YAW = (2.7, 3.0, 0.0), -0.4
# the fruit each tier first shows in the game (FRUIT_COL in src/client/games/defense/view/models.ts)
PREVIEW_FRUIT = {1: (1.0, 0.23, 0.31), 2: (0.23, 0.42, 1.0), 3: (1.0, 0.35, 0.21), 4: (0.91, 0.15, 0.18), 5: (1.0, 0.69, 0.18), 6: (1.0, 0.31, 0.64)}


def label(name, text, c, parent, loc):
    cu = bpy.data.curves.new(name, 'FONT')
    cu.body = text
    cu.align_x = 'CENTER'
    cu.size = 1.1
    cu.extrude = 0.08
    o = bpy.data.objects.new(name, cu)
    c.objects.link(o)
    o.parent = parent
    o.location = loc
    o.rotation_euler = (math.pi / 2, 0, 0)
    cu.materials.append(mat('label', (1.0, 0.85, 0.2), emit=0.5, var=0))
    return o


def build_tier(tier, top):
    c = coll(f'{SCN}_Lv{tier}', top)
    clear_coll(c)
    root = empty(f'{SCN}_Lv{tier}', c, ((tier - 1) * SPACING, 0, 0))
    root.empty_display_type = 'CIRCLE'
    root.empty_display_size = 6
    plot(f'Plot{tier}', c, root, tree_mats(), tier)
    tree(tier, c, root, fruit_col=PREVIEW_FRUIT[tier])
    h = harry(c, PREVIEW_HARRY_AT, PREVIEW_HARRY_YAW)
    a = aj(c, PREVIEW_AJ_AT, PREVIEW_AJ_YAW)
    gun = rifle('AJ_Rifle', c, a['root'])
    hold_low_ready(a, gun)
    for o in list(c.objects):   # names unique per tier
        if not o.name.startswith((SCN + '_', 'Plot', 'Tree', 'Label')):
            o.name = f'L{tier}_' + o.name
    for b in (h, a):
        b['root'].parent = root
    label(f'Label{tier}', f'LV {tier}', c, root, (0, -6.5, 0.05))
    return c


def build_all(tiers=range(1, 7)):
    top = coll(SCN + '_Tiers')
    for t in tiers:
        build_tier(t, top)
    return top


def preview():
    """the six tiers side by side, then each up close (renders go to OUTDIR)"""
    cam = setup_stage()
    build_all()
    aim(cam, (5 * SPACING / 2, 0, 4), 150, yaw=-10, pitch=9)
    render('lineup.png', (2400, 750))
    for t in range(1, 7):
        aim(cam, ((t - 1) * SPACING, 0.6, {1: 3.2, 2: 3.4, 3: 3.8, 4: 4.6, 5: 4.9, 6: 5.3}[t]), {1: 24, 2: 25, 3: 27, 4: 32, 5: 34, 6: 37}[t], yaw=-24, pitch=8)
        render(f'lv{t}.png', (700, 850))
