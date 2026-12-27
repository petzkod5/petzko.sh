"""A small homelab for the shelf: a ten-inch rack with two mini PCs and a switch, and a two-disk NAS.

Every status light is in one mesh, 'lights'. Its U says which light a corner belongs to;
frontend/src/room/parts/homelab.tsx decides what each one does, in the order they are added here.
"""
import math

from curves import set_uv, smooth_path, tube

LIGHTMAP = 512
SHELF = 1.58
X0, X1, FRONT, BACK = 0.425, 0.691, 1.692, 1.868
UNIT = 0.04445
NAS = (0.722, 0.828, 1.688, 1.868)


def build(kit, scene):
    black = kit.material('rack-black', color=(0.055, 0.052, 0.050), roughness=0.5)
    metal = kit.material('rack-gray', color=(0.20, 0.19, 0.18), roughness=0.42)
    hole = kit.material('rack-hole', color=(0.004, 0.004, 0.004), roughness=0.9)
    screw = kit.material('rack-screw', color=(0.55, 0.52, 0.48), roughness=0.35, metalness=0.75)
    lights = []

    def light(x, y, z, w=0.0036, h=0.0022):
        lights.append((x - w / 2, y - 0.0007, z - h / 2, x + w / 2, y + 0.0005, z + h / 2))

    def recess(name, x, z, w, h, y, rim=0.0012, material=black):
        """A socket: a raised rim around a dark hole."""
        a, b, c, d = x - w / 2, x + w / 2, z - h / 2, z + h / 2
        loops = [(a - rim, b + rim, c - rim, d + rim, y), (a - rim, b + rim, c - rim, d + rim, y - 0.0008), (a, b, c, d, y - 0.0008)]
        rings = [[(p, q, r), (s, q, r), (s, q, t), (p, q, t)] for p, s, r, t, q in loops]
        quads = [[rings[k][i], rings[k][(i + 1) % 4], rings[k + 1][(i + 1) % 4], rings[k + 1][i]] for k in range(2) for i in range(4)]
        kit.quads(name, quads, material)
        kit.quads(f'{name}-dark', [[(a, y - 0.0002, c), (b, y - 0.0002, c), (b, y - 0.0002, d), (a, y - 0.0002, d)]], hole, density=0.3)

    # ---- the rack: feet, two plates, four posts ----
    base = SHELF + 0.007
    for i, (x, y) in enumerate((x, y) for x in (X0 + 0.022, X1 - 0.022) for y in (FRONT + 0.02, BACK - 0.02)):
        kit.box(f'foot-{i}', (x - 0.009, y - 0.009, SHELF), (x + 0.009, y + 0.009, base), hole, open='-z +z', density=0.4)
    low = base + 0.009
    high = low + 4 * UNIT + 0.002
    kit.box('floor', (X0, FRONT, base), (X1, BACK, low), black, bevel=0.0025)
    kit.box('roof', (X0, FRONT, high), (X1, BACK, high + 0.009), black, bevel=0.0025)
    post = 0.019
    for i, (x, y) in enumerate((x, y) for x in (X0, X1 - post) for y in (FRONT + 0.004, BACK - post - 0.002)):
        kit.box(f'post-{i}', (x, y, low), (x + post, y + post, high), black, open='-z +z', bevel=0.001)

    face = FRONT + 0.0015  # front of the panels, which cover the posts

    def panel(name, unit, material, depth=0.150):
        """A panel with ears and screws, and the box behind it. `unit` counts from the bottom."""
        z = low + 0.001 + unit * UNIT
        kit.box(name, (X0 + 0.001, face, z + 0.0006), (X1 - 0.001, face + 0.0025, z + UNIT - 0.0006), material, bevel=0.0007)
        kit.box(f'{name}-body', (X0 + 0.018, face + 0.0025, z + 0.002), (X1 - 0.018, face + depth, z + UNIT - 0.003),
                material, open='-y', bevel=0.001)
        for i, (x, dz) in enumerate((x, dz) for x in (X0 + 0.0075, X1 - 0.0075) for dz in (0.0085, UNIT - 0.0085)):
            disc(kit, f'{name}-screw-{i}', x, face - 0.0012, z + dz, 0.0031, 0.0012, screw)
        return z

    # ---- top: a patch panel, wired to the switch below ----
    ports = [X0 + 0.040 + i * 0.0265 for i in range(8)]
    patch = panel('patch', 3, black, 0.04) + UNIT / 2
    for i, x in enumerate(ports):
        recess(f'patch-{i}', x, patch, 0.0125, 0.0115, face, material=metal)
    switch = panel('switch', 2, metal) + UNIT / 2 - 0.004
    for i, x in enumerate(ports):
        recess(f'switch-{i}', x, switch, 0.0125, 0.0115, face)
    colors = {'blue': (0.03, 0.10, 0.34), 'white': (0.62, 0.59, 0.54), 'orange': (0.62, 0.17, 0.02)}
    jackets = {name: kit.material(f'cable-{name}', color=color, roughness=0.5) for name, color in colors.items()}
    wired = [(0, 'blue'), (1, 'blue'), (2, 'white'), (4, 'orange'), (5, 'blue'), (7, 'white')]
    for i, (port, color) in enumerate(wired):
        x, jacket = ports[port], jackets[color]
        lean = 0.004 * math.sin(3.1 * i)
        for name, z in (('up', patch), ('down', switch)):
            kit.box(f'plug-{name}-{i}', (x - 0.0052, face - 0.013, z - 0.0045), (x + 0.0052, face + 0.001, z + 0.0045), jacket,
                    open='+y', bevel=0.001)
        bulge = 0.036 + 0.005 * math.sin(2.3 * i + 1)
        path = smooth_path([(x, face - 0.012, patch), (x, face - 0.022, patch - 0.001), (x + lean, face - bulge, patch - 0.013),
                            (x + lean, face - bulge, switch + 0.012), (x, face - 0.022, switch + 0.001), (x, face - 0.012, switch)], 4)
        points, faces, unwrap = tube(path, 0.0027, 8)
        kit.mesh(f'cable-{i}', points, faces, jacket, unwrap=unwrap, smooth=True, density=0.7)
        light(x - 0.0042, face, switch + 0.0125)
        light(x + 0.0042, face, switch + 0.0125)

    # ---- two mini PCs ----
    for unit in (1, 0):
        z = panel(f'pc-{unit}', unit, black, 0.165)
        middle = z + UNIT / 2
        x = X0 + 0.030
        disc(kit, f'power-{unit}', x + 0.004, face - 0.0012, middle, 0.0062, 0.0014, metal)
        light(x + 0.016, face, middle + 0.004, 0.0030, 0.0030)
        light(x + 0.016, face, middle - 0.004, 0.0030, 0.0022)
        for i in range(2):
            recess(f'usb-{unit}-{i}', x + 0.033 + i * 0.019, middle, 0.0130, 0.0052, face, 0.0008, metal)
        recess(f'usbc-{unit}', x + 0.069, middle, 0.0085, 0.0028, face, 0.0008, metal)
        # A perforated grille: rows of short slots.
        slots = []
        for row in range(5):
            for column in range(9):
                a, c = x + 0.086 + column * 0.0135 + (row % 2) * 0.004, z + 0.0085 + row * 0.0062
                slots.append([(a, face - 0.0003, c), (a + 0.0095, face - 0.0003, c), (a + 0.0095, face - 0.0003, c + 0.003),
                              (a, face - 0.0003, c + 0.003)])
        kit.quads(f'grille-{unit}', slots, hole, density=0.3)

    # ---- the NAS ----
    x0, x1, front, back = NAS
    foot, top = SHELF + 0.006, SHELF + 0.168
    shell = kit.material('nas', color=(0.11, 0.105, 0.10), roughness=0.55)
    kit.box('nas', (x0, front + 0.004, foot), (x1, back, top), shell, bevel=0.005, segments=3)
    for i, (x, y) in enumerate((x, y) for x in (x0 + 0.018, x1 - 0.018) for y in (front + 0.025, back - 0.02)):
        kit.box(f'nas-foot-{i}', (x - 0.008, y - 0.008, SHELF), (x + 0.008, y + 0.008, foot), hole, open='-z +z', density=0.4)
    kit.box('nas-bay', (x0 + 0.007, front + 0.0028, foot + 0.030), (x1 - 0.021, front + 0.005, top - 0.008), hole, open='+y')
    width = (x1 - x0 - 0.028 - 0.003) / 2
    for i in range(2):
        a = x0 + 0.008 + i * (width + 0.001)
        kit.box(f'tray-{i}', (a, front, foot + 0.031), (a + width, front + 0.004, top - 0.009), black, open='+y', bevel=0.0012)
        kit.box(f'handle-{i}', (a + 0.006, front - 0.004, foot + 0.040), (a + width - 0.006, front + 0.001, foot + 0.058), shell,
                open='+y', bevel=0.0015)
        vents = [[(a + 0.007, front - 0.0002, z), (a + width - 0.007, front - 0.0002, z), (a + width - 0.007, front - 0.0002, z + 0.0028),
                  (a + 0.007, front - 0.0002, z + 0.0028)] for z in (foot + 0.070 + k * 0.0075 for k in range(9))]
        kit.quads(f'tray-vents-{i}', vents, hole, density=0.3)
    x = x1 - 0.0115
    for z in (top - 0.018, top - 0.034, top - 0.046, top - 0.058):
        light(x, front + 0.004, z, 0.0032, 0.0032)
    disc(kit, 'nas-power', x, front + 0.0028, foot + 0.040, 0.0052, 0.0014, metal)
    recess('nas-usb', x0 + 0.030, foot + 0.016, 0.0130, 0.0052, front + 0.004, 0.0008, metal)

    # ---- the lights ----
    points, faces = [], []
    for x0, y0, z0, x1, y1, z1 in lights:
        n = len(points)
        points += [(x, y, z) for x in (x0, x1) for y in (y0, y1) for z in (z0, z1)]
        faces += [tuple(n + i for i in face) for face in ((0, 4, 5, 1), (0, 1, 3, 2), (4, 6, 7, 5), (0, 2, 6, 4), (1, 5, 7, 3))]
    glow = kit.material('status-light', color=(0.02, 0.02, 0.02), roughness=0.3)
    obj = kit.mesh('lights', points, faces, glow, baked=False)
    set_uv(obj, lambda i: ((i // 8 + 0.5) / 64, 0.5))


def disc(kit, name, x, y, z, r, depth, material, sides=12):
    """A flat round button or screw head on a front panel; its back is at y + depth."""
    around = [(math.cos(2 * math.pi * i / sides), math.sin(2 * math.pi * i / sides)) for i in range(sides)]
    kit.prism(name, [(x + r * c, z + r * s) for c, s in around], y, y + depth, material, along='y', density=0.6)
