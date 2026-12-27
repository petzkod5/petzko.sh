"""The floating shelf, two cube shelves, and the few things on them."""
import math

import numpy as np
from mathutils import Matrix

import forms

LIGHTMAP = 1024
LEFT = -1.01  # of the oak cube
SHELF = dict(x0=-0.25, x1=1.15, front=1.648, top=1.58, thick=0.046)

COLOURS = dict(
    black=(0.020, 0.019, 0.018), mat=(0.78, 0.74, 0.67), paper=(0.70, 0.62, 0.48), plaster=(0.80, 0.77, 0.72), red=(0.36, 0.045, 0.030),
    navy=(0.035, 0.055, 0.095), ochre=(0.48, 0.27, 0.075), sage=(0.17, 0.21, 0.15), bone=(0.62, 0.55, 0.44), charcoal=(0.055, 0.052, 0.050),
    sky=(0.74, 0.52, 0.34), sun=(0.72, 0.22, 0.075), hill=(0.42, 0.21, 0.13), dusk=(0.17, 0.10, 0.085), straw=(0.44, 0.30, 0.14),
)


def build(kit, scene):
    wall = scene['room']['max'][1]
    lacquer = kit.material('shelf-white', texture='plaster', color=(0.80, 0.76, 0.70), roughness=0.5, normal=0.08, tile=0.5)
    oak = kit.material('shelf-oak', texture='oak', color=(0.66, 0.53, 0.41), roughness=0.85, tile=0.9)
    things = Things(kit)

    # One plank, cut to fit against the slatted panel.
    s = SHELF
    slats, panel = 0.2996, wall - 0.0205
    plan = [(s['x0'], s['front']), (s['x1'], s['front']), (s['x1'], panel), (slats, panel), (slats, wall), (s['x0'], wall)]
    kit.prism('plank', plan, s['top'] - s['thick'], s['top'], lacquer, along='z', bevel=0.0022, density=1.4)

    cube(kit, 'oak', (LEFT, 1.625, wall - 0.27), (0.375, 0.375), 0.018, wall, oak)
    cube(kit, 'white', (-1.86, 1.335, wall - 0.25), (0.345, 0.345), 0.016, wall, lacquer)

    top = s['top']
    picture(things, (-0.085, 1.765, top), turn=math.radians(-13))
    vase(things, (0.215, 1.765, top))

    # In the oak cube: three books upright, one leaning on them, and the sculpture.
    x, z = LEFT + 0.018, 1.643
    for cover, wide, tall, deep, band in (('charcoal', 0.030, 0.246, 0.172, 'bone'), ('red', 0.038, 0.262, 0.180, 'charcoal'),
                                          ('bone', 0.022, 0.228, 0.160, 'sage')):
        book(things, f'upright-{cover}', cover, band, (wide, tall, deep), Matrix.Translation((x + wide / 2 + 0.003, wall - 0.262, z)))
        x += wide + 0.0015
    lean = math.radians(-11)
    book(things, 'leaning', 'navy', 'ochre', (0.026, 0.236, 0.165),
         Matrix.Translation((x + 0.0465, wall - 0.258, z + 0.0025)) @ Matrix.Rotation(lean, 4, 'Y') @ Matrix.Translation((0.013, 0, 0)))
    sculpture(things, (LEFT + 0.268, wall - 0.150, z))

    # In the white one, a short stack lying flat.
    z = 1.351
    for i, (cover, wide, tall, deep, band, twist) in enumerate((('sage', 0.034, 0.250, 0.180, 'bone', 3), ('ochre', 0.024, 0.225, 0.160, 'charcoal', -5),
                                                                ('charcoal', 0.030, 0.205, 0.140, 'red', 7))):
        lying = Matrix.Rotation(math.radians(90 + twist), 4, 'Z') @ Matrix.Rotation(math.radians(90), 4, 'Y')
        book(things, f'flat-{i}', cover, band, (wide, tall, deep),
             Matrix.Translation((-1.69, wall - 0.215 + 0.004 * i, z + wide / 2)) @ Matrix.Rotation(math.radians(twist), 4, 'Z')
             @ Matrix.Rotation(math.radians(90), 4, 'Y') @ Matrix.Translation((0, 0, -tall / 2)))
        z += wide + 0.0005


class Things:
    """Adds small things that differ only in colour. They share one material and carry their colours
    in the mesh, so they draw together."""

    def __init__(self, kit):
        self.kit = kit
        self.material = kit.material('shelf-things', roughness=0.7)
        tint = self.material.node_tree.nodes.new('ShaderNodeVertexColor')
        tint.layer_name = 'Color'
        self.material.node_tree.links.new(tint.outputs[0], self.material.node_tree.nodes['Principled BSDF'].inputs['Base Color'])

    def add(self, name, form, colour, matrix=None, **options):
        """`colour` is a name, or a function that gets a face's index and returns one."""
        obj = forms.place(self.kit, name, forms.move(form, matrix) if matrix else form, self.material, **options)
        mesh = obj.data
        mesh.uv_layers['UVMap'].data.foreach_set('uv', np.zeros(2 * len(mesh.loops), np.float32))
        tint = mesh.color_attributes.new('Color', 'FLOAT_COLOR', 'CORNER')
        pick = colour if callable(colour) else lambda face: colour
        tint.data.foreach_set('color', [v for face in mesh.polygons for _ in face.loop_indices for v in (*COLOURS[pick(face.index)], 1.0)])
        return obj


# ---- things ------------------------------------------------------------------------------------

def cube(kit, name, corner, size, board, wall, material):
    """An open box on the wall: top and bottom run through, sides stand between them."""
    (x, z, front), (w, h) = corner, size
    kit.box(f'{name}-bottom', (x, front, z), (x + w, wall, z + board), material, open='+y', bevel=0.0012, density=1.3)
    kit.box(f'{name}-top', (x, front, z + h - board), (x + w, wall, z + h), material, open='+y', bevel=0.0012, density=1.3)
    for side, a in (('left', x), ('right', x + w - board)):
        kit.box(f'{name}-{side}', (a, front, z + board), (a + board, wall, z + h - board), material, open='+y -z +z', bevel=0.0012,
                grain='z', density=1.3)
    back = wall - 0.012
    kit.quads(f'{name}-back', [[(x + board, back, z + board), (x + w - board, back, z + board), (x + w - board, back, z + h - board),
                                (x + board, back, z + h - board)]], material)


def upright(outline, heights):
    """A flat outline pulled upwards into a solid, with a ring of corners at each height."""
    return forms.grid([[(px, py, z) for px, py in outline] for z in heights], around=True, caps=True)


def book(things, name, cover, band, size, matrix):
    """A closed hardback without a word on it. It stands at the origin, its spine facing -Y."""
    wide, tall, deep = size
    half, board = wide / 2, 0.0024
    # The case from above: two boards joined by a rounded spine, with a groove at each hinge.
    out = [(-half, deep), (-half, 0.010), (-half + 0.0011, 0.0065), (-half, 0.0035)]
    out += [(-half * math.cos(t), 0.0035 - 0.0055 * math.sin(t)) for t in np.linspace(0.35, math.pi - 0.35, 7)]
    out += [(half, 0.0035), (half - 0.0011, 0.0065), (half, 0.010), (half, deep)]
    outline = out + [(half - board, deep), (half - board, 0.004), (-half + board, 0.004), (-half + board, deep)]
    # Plain bands across the spine where a title would be. They are part of the case: laid on top,
    # they would hide it, and hidden parts bake black.
    bands = (0.10, 0.125, 0.558, 0.57, 0.80, 0.812) if wide < 0.028 else (0.10, 0.125, 0.558, 0.57, 0.60, 0.77, 0.80, 0.812)
    heights = [0, *(share * tall for share in bands), tall]
    spine = range(4, 10)  # the faces between the first and last point of the rounded part

    def paint(face):
        row, column = divmod(face, len(outline))
        return band if row % 2 and row < len(heights) - 1 and column in spine else cover

    things.add(f'{name}-case', upright(outline, heights), paint, matrix, sharp=40, density=1.2)
    pages = [(-half + board, 0.003), (half - board, 0.003), (half - board, deep - 0.004), (0, deep - 0.0052), (-half + board, deep - 0.004)]
    things.add(f'{name}-pages', upright(pages, (0.0035, tall - 0.0035)), 'paper', matrix)


def picture(things, at, turn):
    """A small framed print leaning on its strut. The print is flat shapes: a low sun over hills."""
    w, h, face, deep, lean = 0.172, 0.226, 0.0125, 0.015, math.radians(-13)
    matrix = Matrix.Translation(at) @ Matrix.Rotation(turn, 4, 'Z') @ Matrix.Rotation(lean, 4, 'X')
    profile = [(0, 0), (0, deep), (face, deep), (face, 0.004), (face - 0.0022, 0.0008), (face - 0.004, 0), (0.001, 0)]
    corners = [(-1, 0), (1, 0), (1, 1), (-1, 1)]
    for i in range(4):  # four mitred lengths
        a, b = corners[i], corners[(i + 1) % 4]
        rows = []
        for cx, cy in (a, b):
            sx, sy = -cx, 1 - 2 * cy
            rows.append([(cx * w / 2 + sx * p, d, cy * h + sy * p) for p, d in profile])
        things.add(f'frame-{i}', forms.grid(rows, around=True, caps=True), 'black', matrix, sharp=30, density=1.5)

    x0, x1, z0, z1 = -w / 2 + face, w / 2 - face, face, h - face
    a, b, low, high, bevel = -0.050, 0.050, 0.046, 0.180, 0.0012
    # Mat and print are one sheet, cut along the shapes' outlines: layers would hide each other and
    # bake black at the edges. Columns run left to right, bands from the bottom up.
    sun_x, sun_z, sun_r = 0.013, 0.128, 0.0205
    inside = np.unique(np.concatenate([np.linspace(a, b, 27), sun_x + sun_r * np.cos(np.linspace(0, math.pi, 17))]))
    columns = np.concatenate([[x0, a - bevel], inside, [b + bevel, x1]])
    inked = np.clip(columns, a, b)
    ridges = [low]
    for base, wave, shift in ((0.066, 0.0080, 4.4), (0.090, 0.0110, 2.6), (0.108, 0.0095, 0.4)):
        ridges.append(np.maximum(ridges[-1], base + wave * np.sin(38 * inked + shift) + 0.35 * wave * np.sin(83 * inked + 2 * shift)))
    reach = np.sqrt(np.maximum(sun_r ** 2 - (inked - sun_x) ** 2, 0))
    ridges += [np.maximum(ridges[-1], sun_z - reach), np.maximum(ridges[-1], sun_z + reach)]
    lines = np.array([np.broadcast_to(v, len(columns)) for v in (z0, low - bevel, *ridges, high, high + bevel, z1)])
    deep_in = (columns >= a) & (columns <= b) & (np.arange(len(lines))[:, None] > 1) & (np.arange(len(lines))[:, None] < len(lines) - 2)
    sheet = np.dstack([np.broadcast_to(columns, lines.shape), 0.0045 + 0.0014 * deep_in, lines])

    def ink(face):
        row, column = divmod(face, len(columns) - 1)
        framed = 2 <= column <= len(columns) - 4 and 2 <= row <= len(lines) - 4
        return ('dusk', 'hill', 'ochre', 'sky', 'sun', 'sky')[row - 2] if framed else 'mat'

    things.add('print', forms.grid(sheet, uv=sheet[..., ::2]), ink, matrix, sharp=20, density=1.5)
    # The back board and the strut that holds it up.
    things.add('frame-back', forms.grid([[(px, d, pz) for px, pz in ((x0, z0), (x1, z0), (x1, z1), (x0, z1))] for d in (0.010, 0.013)],
                                        around=True, caps=True), 'charcoal', matrix, sharp=30)
    foot = Matrix.Translation(at) @ Matrix.Rotation(turn, 4, 'Z')
    strut = [(0, 0.052, 0.150), (0, 0.112, 0.0015)]
    things.add('strut', forms.sweep(strut, forms.slab(0.046, 0.0028, 0.001, 1), up=(0, 1, 0.3)), 'charcoal', foot)


def vase(things, at):
    """A small glazed bottle with a few dried stems."""
    outside = forms.spline([(0.0265, 0.0015, 0), (0.0315, 0.012, 0), (0.0345, 0.029, 0), (0.0325, 0.046, 0), (0.0240, 0.061, 0), (0.0145, 0.0715, 0),
                            (0.0106, 0.083, 0), (0.0112, 0.091, 0), (0.0130, 0.0965, 0)], 22)[:, :2]
    profile = [(0.0, 0.0003), (0.0245, 0.0003), *outside, (0.0127, 0.0976), (0.0118, 0.0978), (0.0095, 0.095), (0.0085, 0.080)]
    matrix = Matrix.Translation(at)
    glaze = things.kit.material('shelf-glaze', color=(0.035, 0.030, 0.028), roughness=0.3)
    forms.place(things.kit, 'vase', forms.move(forms.turn(profile, 44), matrix), glaze, density=1.6)
    rng = np.random.default_rng(11)
    for i in range(11):
        heading, reach, height = rng.uniform(0, 2 * math.pi), rng.uniform(0.012, 0.062), rng.uniform(0.165, 0.262)
        dx, dy = math.cos(heading), 0.6 * math.sin(heading)
        bend = rng.uniform(-0.010, 0.010)
        line = forms.spline([(0, 0, 0.05, 0), (0.004 * dx, 0.004 * dy, 0.098, 0), (0.45 * reach * dx - bend * dy, 0.45 * reach * dy + bend * dx, 0.62 * height, 0),
                             (reach * dx, reach * dy, height, 0)], 8)[:, :3]
        things.add(f'stem-{i}', forms.sweep(line, forms.oval(0.0016, 0.0016, 4), up=(0.3, 1, 0), caps=False), 'straw', matrix, density=0.8)
        # Seed heads up the last third: small husks on both sides.
        count = int(rng.integers(5, 9))
        for j in range(count):
            f = 0.60 + 0.40 * j / (count - 1)
            p = np.array([np.interp(f * 7, range(8), line[:, k]) for k in range(3)])
            side = (1 if j % 2 else -1) * (1 - 0.8 * (j == count - 1))
            tilt = Matrix.Translation(p) @ Matrix.Rotation(heading + rng.uniform(-0.6, 0.6), 4, 'Z') @ Matrix.Rotation(side * rng.uniform(0.5, 0.8), 4, 'Y')
            size = rng.uniform(0.8, 1.25) * (1.15 - 0.4 * (f - 0.6))
            husk = forms.turn([(0.0004, 0), (0.0026 * size, 0.004 * size), (0.0022 * size, 0.0085 * size), (0.0003, 0.0135 * size)], 5)
            things.add(f'husk-{i}-{j}', husk, 'straw' if rng.random() < 0.7 else 'ochre', matrix @ tilt, density=0.5, sharp=80)


def sculpture(things, at):
    """A ribbon that turns once on its way round a leaning loop, on a dark block."""
    matrix = Matrix.Translation(at) @ Matrix.Rotation(math.radians(-24), 4, 'Z') @ Matrix.Scale(0.88, 4)
    things.add('plinth', forms.sweep([(0, 0, 0.0005), (0, 0, 0.022)], forms.slab(0.092, 0.066, 0.002, 2), up=(0, 1, 0), dome=0.0012), 'charcoal',
               matrix, sharp=30)
    count = 96
    t = np.arange(count) * 2 * math.pi / count
    path = np.stack([0.060 * np.sin(t) + 0.016 * np.sin(2 * t), 0.020 * np.sin(2 * t + 0.6), 0.130 - 0.106 * np.cos(t)], 1)
    ahead = np.roll(path, -1, 0) - np.roll(path, 1, 0)
    ahead /= np.linalg.norm(ahead, axis=1, keepdims=True)
    side = np.cross(ahead, np.array([0, 1.0, 0]))
    side /= np.linalg.norm(side, axis=1, keepdims=True)
    up = np.cross(side, ahead)
    twist = t + 0.5 * np.sin(t)
    out = np.cos(twist)[:, None] * up + np.sin(twist)[:, None] * side
    swell = 0.5 - 0.5 * np.cos(t)  # fuller at the top, slender where it stands
    sections = [forms.oval(0.020 + 0.006 * k, 0.030 + 0.022 * k, 22, 2.3) for k in swell]
    things.add('loop', forms.sweep(path, sections, up=out, closed=True), 'plaster', matrix, density=1.3)
