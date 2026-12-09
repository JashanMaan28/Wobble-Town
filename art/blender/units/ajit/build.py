# The preview scene: Ajit at every level (0 placed .. 6 fully upgraded) side by side, in collections <unit>_Lv{n}.
# Every unit file shares one namespace, so preview-only names carry a PREVIEW_ prefix.
PREVIEW_SPACING = 4.2


def preview_level(lv, top):
    c = coll(f'{SCN}_Lv{lv}', top)
    clear_coll(c)
    root = empty(f'{SCN}_Lv{lv}', c, (lv * PREVIEW_SPACING, 0, 0))
    b, _ = ajit(c, (0, 0, 0), 0.0, level=lv)
    b['root'].parent = root
    for o in list(c.objects):   # names unique per level
        if not o.name.startswith(SCN + '_'):
            o.name = f'L{lv}_' + o.name
    return c


def preview():
    """the seven levels side by side, then the first and last up close (renders go to OUTDIR)"""
    cam = setup_stage()
    top = coll(SCN + '_Levels')
    for lv in range(AJIT_TOP + 1):
        preview_level(lv, top)
    aim(cam, (3 * PREVIEW_SPACING, 0, 2.0), 42, yaw=-4, pitch=6)
    render('lineup.png', (2400, 800))
    for lv in (0, AJIT_TOP):
        aim(cam, (lv * PREVIEW_SPACING, 0, 3.1), 7.5, yaw=-20, pitch=4)
        render(f'face_lv{lv}.png', (800, 800))
