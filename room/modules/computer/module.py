"""The desktop case under the monitor, with its drives. draw.mjs here draws the textures that the
computer, monitor, keyboard and peripherals modules share.

Measured in metres from the middle of the front: X right, Y into the case, Z up.
"""
import math

from mathutils import Matrix

from hardware import CASE_TOP, DESK, Printing, badge, button, button_hole, lamp, plastics
from shapes import BODY, HIDDEN, Shape, disc, facing, hole, layer, loft, outline, plate

LIGHTMAP = 1024

WIDTH, HEIGHT, DEPTH = 0.420, 0.116, 0.430
BEZEL = 0.030
MIDDLE = (0.5, 1.288, CASE_TOP - HEIGHT / 2)

CD, SPARE = (0.113, 0.0285), (0.113, -0.0162)
FLOPPY, SMALL_SPARE = (-0.0300, 0.0366), (-0.0300, 0.0086)
POWER, RESET = (-0.184, 0.006), (-0.1645, -0.0123)
LAMPS = ((-0.1622, 0.0100, 'green'), (-0.1622, 0.0020, 'off'))


def at(x, z, y=0.0):
    return Matrix.Translation(MIDDLE) @ Matrix.Translation((x, y, z))


def build(kit, scene):
    look = plastics(kit)
    ink = Printing(kit)
    bezel(kit, look, ink)
    cover(kit, look)
    cdrom(kit, look, ink)
    floppy(kit, look, ink)
    ink.finish()


def bezel(kit, look, ink):
    face = plate(WIDTH, HEIGHT, 0.008, BEZEL, 0.006, steps=3)
    holes = Shape()
    for (x, z), width, height in ((CD, 0.149, 0.042), (SPARE, 0.149, 0.042), (FLOPPY, 0.102, 0.0258),
                                  (SMALL_SPARE, 0.102, 0.0258)):
        holes += hole(width, height, 0.0015, 0.011).at((x, 0, z))
    holes += button_hole(*POWER, 0.021, 0.0165, 0.003) + button_hole(*RESET, 0.0066, 0.0066, 0.0014)
    for x, z, _ in LAMPS:
        holes += hole(0.0064, 0.0030, 0.0008, 0.0010).at((x, 0, z))
    for i in range(29):
        holes += hole(0.0036, 0.023, 0.0018, 0.008, flare=0.0005, corner=2).at((-0.1935 + 0.0076 * i, 0, -0.0370))
    face.cut(holes).at(at(0, 0)).add(kit, 'bezel', look['beige'], floor=look['gap'])

    badge(kit, 'badge', at(-0.1665, 0.0395), look)
    button(kit, 'power', at(*POWER), 0.021, 0.0165, 0.003, look['button'], proud=0.0022, edge=0.0011)
    button(kit, 'reset', at(*RESET), 0.0066, 0.0066, 0.0014, look['button'], proud=0.0006, edge=0.0005)
    for i, (x, z, lit) in enumerate(LAMPS):
        lamp(kit, f'lamp-{i}', at(x, z), 0.006, 0.0026, lit=lit)
    ink.sheet('case-controls', at(-0.146, 0), 0.110, 0.050)

    blank = plate(0.1478, 0.0408, 0.0012, 0.008, 0.0008)
    lines = Shape()
    for z in (0.0105, -0.0105):
        lines += hole(0.137, 0.0015, 0.0006, 0.0012, flare=0.0004, corner=1).at((0, 0, z))
    blank.cut(lines).at(at(*SPARE, 0.0003)).add(kit, 'spare', look['beige'])
    plate(0.1008, 0.0246, 0.0012, 0.008, 0.0008).at(at(*SMALL_SPARE, 0.0003)).add(kit, 'small-spare', look['beige'])


def cover(kit, look):
    """The painted steel shell that slides on behind the bezel, and the feet."""
    def ring(inset, y):
        return layer(outline(WIDTH - 2 * inset, HEIGHT - 2 * inset, max(0.0045 - inset, 0.001), corner=3), y)
    shell = loft([ring(0.004, 0.02), ring(0.004, BEZEL + 0.0003), ring(0.0016, BEZEL + 0.0014), ring(0.0010, BEZEL + 0.0022),
                  ring(0.0010, DEPTH - 0.003), ring(0.0020, DEPTH)], front=HIDDEN, back=BODY,
                 tags=[HIDDEN] + [BODY] * 4)
    cuts = Shape()
    for side in (-1, 1):
        # The seam where the cover ends above the chassis, and vents beside the power supply.
        seam = Matrix.Translation((side * (WIDTH / 2 - 0.001), 0.233, -0.0465))
        cuts += hole(0.384, 0.0011, 0.0004, 0.0018, corner=1).at(seam @ facing((0, 0, 0), (side, 0, 0), (0, 1, 0)))
        for i in range(12):
            slot = facing((side * (WIDTH / 2 - 0.001), 0.300 + 0.0085 * i, 0.012), (side, 0, 0), (0, 1, 0))
            cuts += hole(0.0040, 0.052, 0.0020, 0.006, corner=2).at(slot)
    shell.cut(cuts).at(at(0, 0)).add(kit, 'cover', look['steel'], floor=look['gap'])
    for i, (x, y) in enumerate((x, y) for x in (-0.175, 0.175) for y in (0.045, 0.385)):
        disc(0.011, CASE_TOP - HEIGHT - DESK + 0.001, 0.001, sides=16, steps=1).at(
            facing((MIDDLE[0] + x, MIDDLE[1] + y, DESK + 0.0002), (0, 0, -1), (1, 0, 0))).add(kit, f'pad-{i}', look['black'])


def cdrom(kit, look, ink):
    x, z = CD
    low = -0.0115
    jack, wheel, light, eject = -0.0625, -0.0465, 0.0330, 0.0560
    face = plate(0.1478, 0.0408, 0.0012, 0.008, 0.0008)
    holes = hole(0.1302, 0.0158, 0.0010, 0.0030).at((0, 0, 0.0075))
    holes += button_hole(eject, low, 0.0150, 0.0062, 0.0010)
    holes += hole(0.0036, 0.0036, 0.0018, 0.006, corner=3).at((jack, 0, low))
    holes += hole(0.0012, 0.0012, 0.0006, 0.004, flare=0.0001, corner=1).at((0.0425, 0, low))
    holes += hole(0.0118, 0.0044, 0.0006, 0.0040).at((wheel, 0, low))
    holes += hole(0.0040, 0.0020, 0.0005, 0.0010).at((light, 0, low))
    face.cut(holes).at(at(x, z, -0.0002)).add(kit, 'cd', look['pale'], floor=look['gap'])
    tray = plate(0.1288, 0.0144, 0.0008, 0.003, 0.0006)
    tray.cut(hole(0.110, 0.0008, 0.0003, 0.0007, flare=0.0002, corner=1).at((0, 0, -0.0040))
             ).at(at(x, z + 0.0075, -0.0008)).add(kit, 'cd-tray', look['pale'])
    button(kit, 'cd-eject', at(x + eject, z + low, -0.0002), 0.0150, 0.0062, 0.0010, look['pale'])
    lamp(kit, 'cd-lamp', at(x + light, z + low, -0.0002), 0.0036, 0.0016, lit='off')
    thumbwheel(kit, look, at(x + wheel, z + low))
    ink.sheet('cdrom', at(x, z - 0.0105, -0.0002), 0.1488, 0.0209)


def thumbwheel(kit, look, place):
    """The edge of the volume wheel, turning about Z."""
    teeth, radius, points, faces = 22, 0.0062, [], []
    for k in range(teeth * 2 + 1):
        a = math.pi + math.pi * k / (teeth * 2)
        r = radius - 0.00035 * (k % 2)
        points += [(r * math.cos(a), 0.0045 + r * math.sin(a), -0.0018), (r * math.cos(a), 0.0045 + r * math.sin(a), 0.0018)]
    faces += [(2 * k, 2 * k + 2, 2 * k + 3, 2 * k + 1) for k in range(teeth * 2)]
    faces += [tuple(range(1, len(points), 2)), tuple(range(0, len(points), 2))[::-1]]
    Shape(points, faces).at(place).add(kit, 'cd-volume', look['grey'], crease=20, unwrap='sides')


def floppy(kit, look, ink):
    x, z = FLOPPY
    slot, low = 0.0046, -0.0066
    face = plate(0.1008, 0.0246, 0.0012, 0.008, 0.0008)
    face = face.cut(hole(0.0270, 0.0118, 0.0030, 0.0016, flare=0.0008).at((0, 0, slot))
                    + button_hole(0.0360, low, 0.0130, 0.0056, 0.0010)
                    + hole(0.0042, 0.0022, 0.0005, 0.0010).at((-0.0385, 0, low)))
    for i, tag in enumerate(face.tags):  # the bottom of the thumb notch is plastic too
        if tag == 1 and all(abs(face.vertices[v].x) < 0.02 for v in face.faces[i]):
            face.tags[i] = BODY
    face.cut(hole(0.0930, 0.0046, 0.0008, 0.007).at((0, 0, slot))
             ).at(at(x, z, -0.0002)).add(kit, 'fd', look['pale'], floor=look['gap'])
    plate(0.0924, 0.0042, 0.0006, 0.002, 0.0006).at(at(x, z + slot, 0.0026)).add(kit, 'fd-flap', look['black'])
    button(kit, 'fd-eject', at(x + 0.0360, z + low, -0.0002), 0.0130, 0.0056, 0.0010, look['button'], proud=0.0024)
    lamp(kit, 'fd-lamp', at(x - 0.0385, z + low, -0.0002), 0.0038, 0.0018, lit='off')
    ink.sheet('floppy', at(x, z, -0.0002), 0.1017, 0.0218)
