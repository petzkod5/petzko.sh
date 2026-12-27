"""An oak rack for jiu-jitsu belts: a rail on the wall, and a rod in five bays. The belts are a module of their own."""
import math

from curves import tube

LIGHTMAP = 256
CENTER, HEIGHT = -0.12, 1.43  # of the rod
BAYS, BAY = 5, 0.125
ROD, OUT = 0.009, 0.066  # the rod's radius, and how far its middle is off the wall
RAIL = 0.018
ARM = 0.014


def build(kit, scene):
    wall = scene['room']['max'][1]
    oak = kit.material('oak', texture='oak', roughness=0.9, tile=1.1)
    half = BAYS * BAY / 2
    kit.box('rail', (CENTER - half - 0.026, wall - RAIL, HEIGHT - 0.034), (CENTER + half + 0.026, wall, HEIGHT + 0.034), oak,
            open='+y', bevel=0.003, segments=3)
    nose = [(wall - OUT - 0.017 * math.cos(a), HEIGHT + 0.017 * math.sin(a)) for a in (math.radians(d) for d in range(-90, 91, 20))]
    outline = [(wall - RAIL, HEIGHT - 0.024), *nose, (wall - RAIL, HEIGHT + 0.024)]
    for i in range(BAYS + 1):
        x = CENTER - half + i * BAY
        kit.prism(f'arm-{i}', outline, x - ARM / 2, x + ARM / 2, oak, bevel=0.0015, grain='y', density=1.5)
        if i < BAYS:
            # In pieces, since what the arms hide would be baked black.
            ends = x + ARM / 2, x + BAY - ARM / 2
            points, faces, unwrap = tube([(end, wall - OUT, HEIGHT) for end in ends], ROD, 14)
            kit.mesh(f'rod-{i}', points, faces, oak, unwrap=unwrap, smooth=True, density=1.5)
