# Builds every tier: collection HarryAJ_Lv{n} under HarryAJ, each with an empty at its centre.
SPACING = 18.0
HARRY_AT, HARRY_YAW = (-3.1, -1.7, 0.0), -0.15
AJ_AT, AJ_YAW = (2.7, 3.0, 0.0), -0.4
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
    c = coll(f'HarryAJ_Lv{tier}', top)
    clear_coll(c)
    root = empty(f'HarryAJ_Lv{tier}', c, ((tier - 1) * SPACING, 0, 0))
    root.empty_display_type = 'CIRCLE'
    root.empty_display_size = 6
    plot(f'Plot{tier}', c, root, tree_mats(), tier)
    tree(tier, c, root, fruit_col=PREVIEW_FRUIT[tier])
    h = harry(c, HARRY_AT, HARRY_YAW)
    a = aj(c, AJ_AT, AJ_YAW)
    gun = rifle('AJ_Rifle', c, a['root'])
    place_rifle(a, gun)
    for o in list(c.objects):   # names unique per tier
        if not o.name.startswith(('HarryAJ_', 'Plot', 'Tree', 'Label')):
            o.name = f'L{tier}_' + o.name
    for b in (h, a):
        b['root'].parent = root
    label(f'Label{tier}', f'LV {tier}', c, root, (0, -6.5, 0.05))
    return c


def build_all(tiers=range(1, 7)):
    top = coll('HarryAJ')
    for t in tiers:
        build_tier(t, top)
    return top
