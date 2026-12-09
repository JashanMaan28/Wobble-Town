# The preview scene: Mr. Sigma at every level (0 placed .. 6 fully upgraded) side by side, each with his board, in
# collections <unit>_Lv{n}. Every unit file shares one namespace, so preview-only names carry a PREVIEW_ prefix.
PREVIEW_SPACING = 7.5


def preview_level(lv, top):
    c = coll(f'{SCN}_Lv{lv}', top)
    clear_coll(c)
    root = empty(f'{SCN}_Lv{lv}', c, (lv * PREVIEW_SPACING, 0, 0))
    b, _, _ = sigma(c, (0, 0, 0), 0.0, level=lv)
    b['root'].parent = root
    board, _ = blackboard(c, BOARD_AT, level=lv)
    board.parent = root
    for o in list(c.objects):   # names unique per level
        if not o.name.startswith(SCN + '_'):
            o.name = f'L{lv}_' + o.name
    return c


def preview():
    """the seven levels side by side, then the first and last up close (renders go to OUTDIR)"""
    cam = setup_stage()
    top = coll(SCN + '_Levels')
    for lv in range(SIGMA_TOP + 1):
        preview_level(lv, top)
    aim(cam, (3 * PREVIEW_SPACING + 1.5, 0, 2.2), 66, yaw=-4, pitch=6)
    render('lineup.png', (2400, 700))
    for lv in (0, 3, SIGMA_TOP):
        aim(cam, (lv * PREVIEW_SPACING + 1.2, 0, 2.6), 13, yaw=-22, pitch=6)
        render(f'lv{lv}.png', (1000, 900))
        aim(cam, (lv * PREVIEW_SPACING, 0, 3.9), 5.5, yaw=-15, pitch=3)
        render(f'face_lv{lv}.png', (800, 800))
