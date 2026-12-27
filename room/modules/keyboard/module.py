"""A full-size 101-key keyboard: one tilted frame, and sculpted caps in two colours.

Built flat, measured in metres from the middle of its top face: X right, Z towards the screen, and
Y down into it; then tilted onto the desk.
"""
import json
import math
import os

from mathutils import Matrix

from hardware import DESK, PRINT, Printing, lamp, plastics
from shapes import BODY, FLOOR, HIDDEN, Shape, facing, hole, layer, loft, outline, sheet as unfold

LIGHTMAP = 1024

with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'keys.json'), encoding='utf8') as file:
    KEYS = json.load(file)['keys']

UNIT = 0.01905
COLUMNS, ROWS = 22.5, 6.5
WIDTH, DEPTH = COLUMNS * UNIT + 0.025, 0.163
SLOPE = math.radians(6.2)
FRONT, FRONT_HEIGHT = 1.056, 0.0145
MIDDLE = (0.5, FRONT + DEPTH / 2, DESK + FRONT_HEIGHT + DEPTH / 2 * math.sin(SLOPE))
PLACE = facing(MIDDLE, (0, -math.sin(SLOPE), math.cos(SLOPE)), (1, 0, 0))

# Per row, from the function keys down: how high the caps stand and how far they lean to the typist.
PROFILE = {0: (0.0088, 7), 1.5: (0.0092, 6), 2.5: (0.0080, 2.5), 3.5: (0.0073, -0.5), 4.5: (0.0073, -4), 5.5: (0.0070, -4)}


def across(u):
    return (u - COLUMNS / 2) * UNIT


def along(v):
    return -DEPTH / 2 + 0.0115 + (ROWS - v) * UNIT


def build(kit, scene):
    look = plastics(kit)
    ink = Printing(kit)
    frame(kit, look, ink)
    caps = {'light': (Shape(), []), 'dark': (Shape(), [])}
    for legend, u, v, width, height, shade in KEYS:
        shape, unwrap, top = cap(width, height, *PROFILE[v], bowed=legend == '')
        x, z = across(u + width / 2), along(v + height / 2)
        body, layout = caps[shade]
        caps[shade] = body + shape.at((x, 0, z)), layout + [(a + 1.5 * x, b + 1.5 * z) for a, b in unwrap]
        if legend:
            legends(ink, top.at((x, 0, z)))
    for shade, plastic in (('light', 'pale'), ('dark', 'grey')):
        shape, layout = caps[shade]
        shape.at(PLACE).add(kit, f'keys-{shade}', look[plastic], crease=60, unwrap=layout)
    ink.finish()


def frame(kit, look, ink):
    def ring(inset, y):
        return layer(outline(WIDTH - 2 * inset, DEPTH - 2 * inset, 0.009 - inset, corner=4), y)

    def desk(share, z):  # part of the way down to the desk, which the frame leans against
        return share * (MIDDLE[2] + z * math.sin(SLOPE) - DESK - 0.001) / math.cos(SLOPE)
    edge = 0.0040
    loops = [ring(edge * (1 - math.sin(a)), edge * (1 - math.cos(a))) for a in (0, math.pi / 6, math.pi / 3, math.pi / 2)]
    loops += [ring(-0.0003, lambda x, z: desk(0.60, z)), ring(0.0009, lambda x, z: desk(0.60, z) + 0.0003),  # the seam
              ring(0.0009, lambda x, z: desk(0.60, z) + 0.0013), ring(-0.0001, lambda x, z: desk(0.60, z) + 0.0016),
              ring(0.0022, lambda x, z: desk(1, z))]
    body = loft(loops, front=BODY, back=HIDDEN, tags=[BODY] * 4 + [FLOOR] * 3 + [BODY])
    body.layout = unfold(WIDTH, DEPTH, 0.009)

    def wells(areas, depth=0.0062):
        shape = Shape()
        for u0, v0, u1, v1 in areas:
            shape += hole((u1 - u0) * UNIT + 0.0014, (v1 - v0) * UNIT + 0.0014, 0.0016, depth, flare=0.0005, skin=0.0045).at(
                (across((u0 + u1) / 2), 0, along((v0 + v1) / 2)))
        return shape
    body = body.cut(wells([(0, 0, 1, 1), (2, 0, 6, 1), (6.5, 0, 10.5, 1), (11, 0, 15, 1), (15.25, 0, 18.25, 1),
                           (0, 1.5, 15, 5.5), (15.25, 1.5, 18.25, 3.5), (16.25, 4.5, 17.25, 5.5), (18.5, 1.5, 22.5, 6.5)]))
    body = body.cut(wells([(0, 5.5, 1.5, 6.5), (2.5, 5.5, 12.5, 6.5), (13.5, 5.5, 15, 6.5), (15.25, 5.5, 18.25, 6.5)]))
    # The panel for the lamps is only a shallow step.
    panel = wells([(18.5, 0.02, 22.5, 0.98)], 0.0008)
    panel.tags = [BODY if tag == FLOOR else tag for tag in panel.tags]
    body.cut(panel).at(PLACE).add(kit, 'frame', look['beige'], floor=look['black'])

    def on(u, v, y=0.0):
        return PLACE @ Matrix.Translation((across(u), y, along(v)))
    for i in range(3):
        lamp(kit, f'lamp-{i}', on(18.72 + 1.32 * i + 0.17, 0.74, 0.0008), 0.0058, 0.0024, lit='off' if i else 'green')
    pixels = PRINT['cells']['keys'][2] / COLUMNS
    points = [(18.5, 0.95), (22.5, 0.95), (22.5, 0.05), (18.5, 0.05)]
    ink.patch([on(u, v, 0.0008 - 0.00012).to_translation() for u, v in points], [(0, 1, 2, 3)],
              [sheet(u, v, pixels) for u, v in points])
    ink.sheet('keyboard-brand', on(1.35, -0.72), 0.040, 0.009)


def sheet(u, v, pixels):
    x, y, *_ = PRINT['cells']['keys']
    return (x + u * pixels) / PRINT['size'], 1 - (y + v * pixels) / PRINT['size']


def cap(width, height, stand, lean, *, bowed):
    """One key cap around its own middle: the shape, its lightmap layout, and its top alone."""
    w, d = width * UNIT - 0.0009, height * UNIT - 0.0009
    top_w, top_d, back = w - 0.0056, d - 0.0042, 0.0007
    dish = 0.0009 if width <= 1.5 else 0.0006

    def level(x, z):
        t = max(-1, min(1, x / (top_w / 2)))
        curve = -0.0010 * (2 * (z - back) / top_d) ** 2 if bowed else dish * t * t - dish
        return stand + math.tan(math.radians(lean)) * z + curve

    def ring(grow, drop, radius):
        points = outline(top_w + 2 * grow, top_d + 2 * grow, radius, corner=2, along=(3, 0), centre=(0, back))
        return [(x, -(level(x, z) - drop), z) for x, z in points]
    base = [(x, 0.0045, z) for x, z in outline(w, d, 0.0010, corner=2, along=(3, 0))]
    loops = [ring(-0.0009, 0, 0.0016), ring(-0.0002, 0.0002, 0.0021), ring(0.0004, 0.0011, 0.0024), base]
    shape = loft(loops)
    strips = [(2, 3), (1, 4), (0, 5), (17, 6), (16, 7), (15, 8), (14, 9), (13, 10), (12, 11)]  # front, back
    faces = [(a, b, d_, c) for (a, b), (c, d_) in zip(strips, strips[1:])]
    shape.faces += faces
    shape.tags += [BODY] * len(faces)
    layout = [(x, z) for loop in loops[:-1] for x, _, z in loop]
    layout += [(x * (1 + 0.009 / w), z * (1 + 0.009 / d)) for x, _, z in base]  # the sides fold outwards
    lifted = Shape([(x, y - 0.0001, z) for x, y, z in loops[0]], faces)
    return shape, layout, lifted


def legends(ink, top):
    pixels = PRINT['cells']['keys'][2] / COLUMNS
    ink.patch([PLACE @ v for v in top.vertices], top.faces,
              [sheet(v.x / UNIT + COLUMNS / 2, ROWS - (v.z + DEPTH / 2 - 0.0115) / UNIT, pixels) for v in top.vertices])
