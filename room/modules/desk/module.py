"""A standing desk: butcher-block top on a white lifting frame."""
LIGHTMAP = 1024
X0, X1, Y0, Y1 = -0.36, 1.32, 1.03, 1.79
TOP, THICK = 0.74, 0.027
LEGS = (-0.10, 1.06)  # middle of each column


def build(kit, scene):
    wood = kit.material('butcher-block', texture='butcher-block', roughness=0.85, tile=(1.5, 0.75))
    steel = kit.material('white-steel', color=(0.78, 0.74, 0.67), roughness=0.42)
    dark = kit.material('dark-plastic', color=(0.03, 0.028, 0.026), roughness=0.5)

    kit.box('top', (X0, Y0, TOP - THICK), (X1, Y1, TOP), wood, bevel=0.005, segments=3, density=2)

    # The top is so long that the lightmap has room to spare, so the rest gets more of it than it needs.
    under, middle = TOP - THICK, (Y0 + Y1) / 2 + 0.03
    for i, x in enumerate(LEGS):
        foot = [(Y0 + 0.05, 0.004), (Y0 + 0.05, 0.014), (Y0 + 0.13, 0.036), (Y1 - 0.13, 0.036), (Y1 - 0.05, 0.014),
                (Y1 - 0.05, 0.004)]
        kit.prism(f'foot-{i}', foot, x - 0.038, x + 0.038, steel, bevel=0.005, density=3)
        kit.box(f'column-{i}', (x - 0.032, middle - 0.045, 0.036), (x + 0.032, middle + 0.045, 0.40), steel,
                open='-z', bevel=0.006, density=3.5)
        kit.box(f'lift-{i}', (x - 0.027, middle - 0.040, 0.40), (x + 0.027, middle + 0.040, under - 0.03), steel,
                open='-z +z', bevel=0.005, density=3.5)
        kit.box(f'arm-{i}', (x - 0.03, Y0 + 0.08, under - 0.03), (x + 0.03, Y1 - 0.08, under), steel, open='+z',
                bevel=0.004)
    for i, y in enumerate((middle - 0.06, middle + 0.06)):
        kit.box(f'rail-{i}', (LEGS[0], y - 0.012, under - 0.035), (LEGS[1], y + 0.012, under - 0.005), steel, open='-x +x')
    kit.box('controls', (X1 - 0.36, Y0 + 0.004, under - 0.018), (X1 - 0.25, Y0 + 0.05, under), dark, open='+z', bevel=0.004)
