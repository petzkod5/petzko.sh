"""A framed movie poster. The picture isn't part of the model: the browser puts frontend/src/room/poster.avif in it."""
from curves import set_uv

LIGHTMAP = 256
CENTER, BOTTOM = -1.06, 0.90
WIDTH = 0.42
HEIGHT = WIDTH * 40 / 27  # a one-sheet is 27 by 40 inches
FRAME, DEPTH = 0.011, 0.020


def build(kit, scene):
    wall = scene['room']['max'][1]
    x0, x1, z0, z1 = CENTER - WIDTH / 2, CENTER + WIDTH / 2, BOTTOM, BOTTOM + HEIGHT
    front, glass = wall - DEPTH, wall - DEPTH + 0.005
    # A neutral stand-in: whatever is in the picture must not colour the wall around it.
    picture = kit.material('poster', color=(0.22, 0.21, 0.20), roughness=0.09)
    picture['picture'] = 'poster.avif'
    black = kit.material('poster-frame', color=(0.022, 0.020, 0.018), roughness=0.34)

    sheet = kit.quads('sheet', [[(x0, glass, z0), (x1, glass, z0), (x1, glass, z1), (x0, glass, z1)]], picture)
    # Images start at the top, and Blender turns V around when it exports.
    corners = [vertex.co.copy() for vertex in sheet.data.vertices]
    set_uv(sheet, lambda i: ((corners[i].x - x0) / WIDTH, (corners[i].z - z0) / HEIGHT))

    # Mitred: each side is one strip from the lip over the front to the wall.
    ax0, ax1, az0, az1 = x0 - FRAME, x1 + FRAME, z0 - FRAME, z1 + FRAME
    e = 0.0015
    loops = [(x0, x1, z0, z1, glass), (x0, x1, z0, z1, front + e), (x0 - e, x1 + e, z0 - e, z1 + e, front),
             (ax0 + e, ax1 - e, az0 + e, az1 - e, front), (ax0, ax1, az0, az1, front + e), (ax0, ax1, az0, az1, wall)]
    rings = [[(a, y, c), (b, y, c), (b, y, d), (a, y, d)] for a, b, c, d, y in loops]
    for side in range(4):
        i, j = side, (side + 1) % 4
        points = [p for ring in rings for p in (ring[i], ring[j])]
        faces = [(2 * k, 2 * k + 2, 2 * k + 3, 2 * k + 1) for k in range(len(rings) - 1)]
        length, across = (WIDTH if side % 2 == 0 else HEIGHT), [0, 0.004, 0.006, 0.014, 0.016, 0.034]
        unwrap = [(end * length, v) for v in across for end in (0, 1)]
        kit.mesh(f'frame-{side}', points, faces, black, unwrap=unwrap, density=2)
