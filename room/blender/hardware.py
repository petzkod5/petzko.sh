"""What the parts of the old computer have in common: plastics, printing, badges and lamps."""
import json
import math
import os

from mathutils import Matrix

from shapes import Shape, hole, layer, loft, outline, plate

HERE = os.path.dirname(os.path.abspath(__file__))
with open(os.path.join(HERE, '..', 'modules', 'computer', 'print.json'), encoding='utf8') as file:
    PRINT = json.load(file)
with open(os.path.join(HERE, '..', '..', 'frontend', 'src', 'room', 'crt.json')) as file:
    CRT = json.load(file)

DESK = 0.74
CASE_TOP = 0.862

# The monitor is built around the middle of its glass, square to it, and then tilted back.
MONITOR = Matrix.Translation(CRT['center']) @ Matrix.Rotation(-math.radians(CRT['tilt']), 4, 'X')


def merged(material, into, *, shadow=True):
    """Draw it together with every material of the module that is merged into the same one: they may
    only differ in their numbers. See lib/pack.mjs."""
    material['merge'], material['shadow'] = into, shadow
    return material


def plain(kit, name, *, shadow=True, **look):
    """A material without a texture."""
    return merged(kit.material(name, **look), 'plain', shadow=shadow)


def flat(material):
    """Something too thin to cast a shadow that anyone could see."""
    material['shadow'] = False
    return material


def plastic(kit, name, color, roughness=1.0, normal=1.0):
    return kit.material(name, texture='abs', color=color, roughness=roughness, normal=normal, tile=0.13)


def plastics(kit):
    """Beige ABS after thirty years: a fine moulded grain, uneven sheen, and no two parts quite alike."""
    def abs_(*look):
        return merged(plastic(kit, *look), 'plastic')
    return {
        'beige': abs_('abs-beige', (0.70, 0.655, 0.53), 1.0, 0.85),
        'pale': abs_('abs-pale', (0.75, 0.715, 0.61), 0.92, 0.55),
        'grey': abs_('abs-grey', (0.43, 0.405, 0.345), 0.95),
        'steel': abs_('case-paint', (0.67, 0.632, 0.525), 0.86, 0.55),
        'black': abs_('abs-black', (0.028, 0.027, 0.026), 0.95),
        # The same grey, but drawn on their own, so that the browser can find them.
        'button': plastic(kit, 'button', (0.43, 0.405, 0.345), 0.95),
        'gap': plain(kit, 'gap', color=(0.012, 0.011, 0.010), roughness=0.9),
        'chrome': plain(kit, 'bright-metal', color=(0.74, 0.72, 0.68), roughness=0.38, metalness=1.0, shadow=False),
    }


# ---- printing ------------------------------------------------------------------------------------

def corners(cell):
    """Where a cell of the printed sheet is: left, bottom, right, top, in texture coordinates."""
    x, y, w, h = PRINT['cells'][cell]
    size = PRINT['size']
    return x / size, 1 - (y + h) / size, (x + w) / size, 1 - y / size


def set_uv(obj, uv):
    """Lay the texture out by hand: `uv` holds one (u, v) for each vertex."""
    for loop in obj.data.loops:
        obj.data.uv_layers['UVMap'].data[loop.index].uv = uv[loop.vertex_index]


class Printing:
    """Ink on a module's surfaces. The browser multiplies it with what lies under it, so it needs
    no light of its own; see frontend/src/room/parts/hardware.ts.
    """

    def __init__(self, kit):
        self.kit, self.vertices, self.faces, self.uv = kit, [], [], []

    def sheet(self, cell, place, width, height):
        """A flat print, centred on `place` and just in front of it."""
        left, bottom, right, top = corners(cell)
        x, z = width / 2, height / 2
        self.patch([place @ v for v in Shape([(-x, 0, -z), (x, 0, -z), (x, 0, z), (-x, 0, z)]).at((0, -0.00012, 0)).vertices],
                   [(0, 1, 2, 3)], [(left, bottom), (right, bottom), (right, top), (left, top)])

    def patch(self, vertices, faces, uv):
        n = len(self.vertices)
        self.vertices += vertices
        self.faces += [tuple(i + n for i in face) for face in faces]
        self.uv += uv

    def finish(self):
        ink = self.kit.material('print', texture='print', roughness=0.6)
        set_uv(self.kit.mesh(f'{self.kit.module}-print', self.vertices, self.faces, ink, baked=False), self.uv)


def printed(kit, name, cell, place, width, height, *, roughness=0.75, metalness=0.0, material='paper'):
    """A lit surface with a picture from the printed sheet, such as a paper label."""
    left, bottom, right, top = corners(cell)
    x, z = width / 2, height / 2
    look = flat(kit.material(material, texture='print', roughness=roughness, metalness=metalness))
    obj = kit.mesh(name, [place @ v for v in Shape([(-x, 0, -z), (x, 0, -z), (x, 0, z), (-x, 0, z)]).vertices],
                   [(0, 1, 2, 3)], look, unwrap=[(0, 0), (width, 0), (width, height), (0, height)])
    set_uv(obj, [(left, bottom), (right, bottom), (right, top), (left, top)])


# ---- small parts ---------------------------------------------------------------------------------

BADGE = (0.052, 0.0145)


def badge(kit, name, place, look, scale=1.0):
    """The maker's badge: an enamelled plate in a bright rim, set into the plastic."""
    w, h, r = BADGE[0] * scale, BADGE[1] * scale, 0.0024 * scale

    def ring(inset, y):
        return layer(outline(w - 2 * inset, h - 2 * inset, r - inset, corner=3), y)
    loft([ring(0.0013, -0.0002), ring(0.0011, -0.0008), ring(0.0007, -0.0011), ring(0.0002, -0.0008), ring(0, 0.0005)]
         ).at(place).add(kit, f'{name}-rim', look['chrome'], density=2)
    printed(kit, name, 'badge', place @ Matrix.Translation((0, -0.0002, 0)), w - 0.0024, h - 0.0024, roughness=0.28,
            material='enamel')


def lamp(kit, name, place, width, height, *, lit='green', proud=0.0004):
    """An indicator light. Lamps called `lamp-green` light up with the screen; see parts/hardware.ts."""
    if lit == 'green':
        lens = flat(kit.material('lamp-green', color=(0.05, 0.16, 0.05), roughness=0.25))
    else:
        lens = plain(kit, 'lamp-off', color=(0.09, 0.075, 0.04), roughness=0.25, shadow=False)
    plate(width, height, min(width, height) * 0.3, 0.002, 0.0004, steps=1, corner=2
          ).at(place @ Matrix.Translation((0, -proud, 0))).add(kit, name, lens, density=2)


def button(kit, name, place, width, height, radius, look, *, proud=0.0014, edge=0.0008, depth=0.004):
    """A push button. Cut `button_hole` for it first."""
    plate(width, height, radius, depth, edge).at(place @ Matrix.Translation((0, -proud, 0))).add(kit, name, look)


def button_hole(x, z, width, height, radius, depth=0.0035, gap=0.0005):
    return hole(width + 2 * gap, height + 2 * gap, radius + gap, depth).at((x, 0, z))
