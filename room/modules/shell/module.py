"""Floor, walls, ceiling, corner pillar and skirting boards."""
LIGHTMAP = 1024
PILLAR = (1.74, 1.62)  # its near corner; it fills the corner by the window
SKIRTING = 0.085
SLATS = 0.30  # where the slatted panel starts
PANEL = 0.013  # how much of the pillar's side disappears behind it


def build(kit, scene):
    (x0, y0, _), (x1, y1, top) = scene['room']['min'], scene['room']['max']
    (wy0, wy1), (wz0, wz1) = scene['window']['y'], scene['window']['z']
    px, py = PILLAR
    wall = kit.material('wall', texture='plaster', color=(0.71, 0.65, 0.56), normal=0.5, tile=1.6)
    ceiling = kit.material('ceiling', texture='plaster', color=(0.76, 0.71, 0.63), normal=0.3, tile=1.6)
    floor = kit.material('floor', texture='floorboards', color=(0.72, 0.68, 0.64), roughness=0.95, tile=2.0, grain='v')
    paint = kit.material('white-paint', color=(0.76, 0.70, 0.61), roughness=0.5)

    # Surfaces stop where they disappear: hidden parts would be baked too, and bleed into the visible edge.
    tiles = [(x0, px, y0, py), (px, x1, y0, py), (x0, px, py, y1)]
    kit.quads('floor', [[(a, c, 0), (b, c, 0), (b, d, 0), (a, d, 0)] for a, b, c, d in tiles], floor, density=0.9)
    # In one piece, along the pillar's cut-off edge: a hole or a loose sliver there shows as a dark dot.
    outline = [(x0, y0), (x0, y1), (px, y1), (px, py + 0.004), (px + 0.004, py), (x1, py), (x1, y0)]
    kit.quads('ceiling', [[(x, y, top) for x, y in outline]], ceiling, density=0.6)
    low, behind = SKIRTING - 0.003, SLATS + 0.02
    kit.quads('wall-desk', [[(x0, y1, low), (behind, y1, low), (behind, y1, top), (x0, y1, top)]], wall)
    kit.quads('wall-left', [[(x0, y0, low), (x0, y1, low), (x0, y1, top), (x0, y0, top)]], wall, density=0.7)
    kit.quads('wall-back', [[(x1, y0, 0), (x0, y0, 0), (x0, y0, top), (x1, y0, top)]], wall, density=0.4)

    ys, zs = (y0, wy0, wy1, py), (low, wz0, wz1, top)
    around = [(i, j) for i in range(3) for j in range(3) if (i, j) != (1, 1)]  # the middle is the window
    kit.quads('wall-window', [[(x1, ys[i + 1], zs[j]), (x1, ys[i], zs[j]), (x1, ys[i], zs[j + 1]),
                               (x1, ys[i + 1], zs[j + 1])] for i, j in around], wall)
    kit.strip('pillar', [(px, y1 - PANEL), (px, py + 0.004), (px + 0.004, py), (x1, py)], low, top, wall)

    for name, start, end, hidden in (
            ('desk', (x0, y1 - 0.013), (SLATS, y1), '+y'), ('left', (x0, y0), (x0 + 0.013, y1), '-x'),
            ('window', (x1 - 0.013, y0), (x1, py), '+x'), ('pillar-side', (px - 0.013, py), (px, y1 - PANEL), '+x'),
            ('pillar-front', (px - 0.013, py - 0.013), (x1, py), '+y')):
        kit.box(f'skirting-{name}', (*start, 0), (*end, SKIRTING), paint, open=f'{hidden} -z', bevel=0.004,
                density=2)  # thin things need more pixels to come out clean
