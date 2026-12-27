"""A white panel radiator under the window, with its valves and pipes."""
import math

import numpy as np

import forms

LIGHTMAP = 1024
Y0, Y1, Z0, Z1 = -0.06, 1.14, 0.125, 0.665
FRONT, BACK = 1.888, 1.962  # the wall is at 2.00
PITCH = 0.0400


def build(kit, scene):
    white = kit.material('radiator-white', texture='plaster', color=(0.80, 0.77, 0.71), roughness=0.42, normal=0.06, tile=0.5)
    chrome = kit.material('radiator-chrome', color=(0.62, 0.60, 0.57), roughness=0.24, metalness=1)
    dark = kit.material('radiator-inside', color=(0.10, 0.095, 0.085), roughness=0.9)

    def add(name, form, material=white, **options):
        return forms.place(kit, name, form, material, tile=0.5, **options)

    panel(add, 'front', FRONT, 1)
    panel(add, 'back', BACK, -1)
    # Side covers with a rolled edge, and the grille on top.
    for name, y, out in (('near', Y0, -1), ('far', Y1, 1)):
        kit.box(f'side-{name}', (FRONT + 0.010, min(y, y - out * 0.006), Z0 + 0.012), (BACK - 0.010, max(y, y - out * 0.006), Z1 - 0.003),
                white, bevel=0.0018)
    kit.quads('inside', [[(FRONT + 0.012, Y0 + 0.006, Z1 - 0.022), (BACK - 0.012, Y0 + 0.006, Z1 - 0.022),
                          (BACK - 0.012, Y1 - 0.006, Z1 - 0.022), (FRONT + 0.012, Y1 - 0.006, Z1 - 0.022)]], dark, density=0.5)
    low, high = Z1 - 0.007, Z1 - 0.002
    for i, x in enumerate((FRONT + 0.0125, (FRONT + BACK) / 2, BACK - 0.0125)):
        kit.box(f'grille-rail-{i}', (x - 0.003, Y0 + 0.006, low - 0.004), (x + 0.003, Y1 - 0.006, high), white, open='-y +y -z', bevel=0.001,
                segments=1)
    count = 46
    for i in range(count + 1):
        y = Y0 + 0.012 + (Y1 - Y0 - 0.024) * i / count
        kit.box(f'grille-{i}', (FRONT + 0.0125, y - 0.0045, low), (BACK - 0.0125, y + 0.0045, high - 0.0006), white, open='-x +x')

    # The thermostat at the near end, the shut-off valve at the far end, each with its pipe.
    x = (FRONT + BACK) / 2 + 0.004
    valve(add, chrome, 'near', x, Y0, Z1 - 0.055, -1, thermostat=True)
    valve(add, chrome, 'far', x, Y1, Z0 + 0.050, 1, thermostat=False)
    for i, y in enumerate((Y0 + 0.2, Y1 - 0.2)):
        kit.box(f'bracket-{i}', (BACK - 0.004, y - 0.015, Z0 + 0.05), (2.0, y + 0.015, Z1 - 0.06), white, open='+x -x')


def panel(add, name, x, out):
    """A pressed steel sheet: upright channels that end short of the top and bottom, edges rolled back."""
    flutes = round((Y1 - Y0 - 0.05) / PITCH)
    start = (Y0 + Y1) / 2 - flutes * PITCH / 2
    ys = [Y0, Y0 + 0.0015, Y0 + 0.005]
    for i in range(flutes):
        at = start + i * PITCH
        ys += [at + d for d in (0.0035, 0.0055, 0.0080, 0.0105, 0.0125, 0.0275, 0.0295, 0.0320, 0.0345, 0.0365)] if out > 0 else [at + 0.02]
    ys += [Y1 - 0.005, Y1 - 0.0015, Y1]
    ys = np.array(ys)
    zs = np.array([Z0, Z0 + 0.0015, Z0 + 0.005, Z0 + 0.026, Z0 + 0.031, Z0 + 0.036, Z0 + 0.042, Z0 + 0.048, (Z0 + Z1) / 2,
                   Z1 - 0.048, Z1 - 0.042, Z1 - 0.036, Z1 - 0.031, Z1 - 0.026, Z1 - 0.005, Z1 - 0.0015, Z1])
    y, z = np.meshgrid(ys, zs)
    phase = ((y - start) / PITCH) % 1
    inside = (y > start) & (y < start + flutes * PITCH)
    channel = np.where(inside, smooth((np.abs(phase - 0.5) - 0.18) / 0.24), 0)  # 1 in the grooves
    ends = smooth((z - Z0 - 0.026) / 0.022) * smooth((Z1 - 0.026 - z) / 0.022)
    depth = 0.0085 * channel * ends
    rim = np.minimum(np.minimum(y - Y0, Y1 - y), np.minimum(z - Z0, Z1 - z))
    roll = 0.005 - np.sqrt(np.maximum(0.005 ** 2 - (0.005 - np.minimum(rim, 0.005)) ** 2, 0)) + np.where(rim < 1e-6, 0.004, 0)
    add(f'panel-{name}', forms.grid(np.dstack([x + out * (depth + roll), y, z]), uv=np.dstack([y - Y0, z]), flip=out > 0), sharp=70,
        density=2 if out > 0 else 0.3)


def smooth(t):
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)


def valve(add, chrome, name, x, end, z, out, thermostat):
    def along(profile, sides=20, flutes=0):
        """Turn (radius, distance out from the radiator) pairs around the valve's axis."""
        t = np.arange(sides) * 2 * math.pi / sides
        rings = []
        for r, d in profile:
            q = r * (1 - 0.055 * (np.cos(flutes * t) > 0.2)) if flutes and r > 0.0165 else np.full(sides, r)
            rings.append(np.stack([x + q * np.cos(t), np.full(sides, end + out * d), z + q * np.sin(t)], 1))
        return forms.grid(rings, around=True, caps=True)

    add(f'nut-{name}', along([(0.0085, -0.002), (0.0085, 0.006), (0.0145, 0.007), (0.0145, 0.017), (0.0135, 0.0185), (0.009, 0.019)], 6),
        chrome, sharp=25)
    add(f'body-{name}', along([(0.009, 0.018), (0.0105, 0.020), (0.0125, 0.030), (0.0125, 0.046), (0.0105, 0.052), (0.010, 0.056)]), chrome)
    if thermostat:
        add(f'head-{name}', along([(0.0150, 0.053), (0.0165, 0.054), (0.0170, 0.060), (0.0185, 0.064), (0.0200, 0.069), (0.0208, 0.082),
                                   (0.0205, 0.098), (0.0190, 0.107), (0.0160, 0.1115), (0.0100, 0.113)], 60, flutes=12), sharp=50)
        add(f'collar-{name}', along([(0.0150, 0.0505), (0.0158, 0.0505), (0.0158, 0.0545), (0.0150, 0.0545)]), chrome)
    else:
        add(f'cap-{name}', along([(0.0110, 0.054), (0.0120, 0.055), (0.0120, 0.075), (0.0105, 0.078), (0.004, 0.0785)]))
    pipe = [(x, end + out * 0.037, z - 0.008), (x, end + out * 0.037, 0.002)]
    add(f'pipe-{name}', forms.sweep([(*p,) for p in np.linspace(*pipe, 3)], forms.oval(0.0152, 0.0152, 14), up=(0, 1, 0)), density=1.5)
    at = (x, end + out * 0.037)
    add(f'joint-{name}', forms.turn([(0.0115, z - 0.030), (0.0125, z - 0.029), (0.0125, z - 0.016), (0.0110, z - 0.010)], 6, centre=at), chrome, sharp=25)
    add(f'rose-{name}', forms.turn([(0.024, 0.0002), (0.0235, 0.004), (0.020, 0.0075), (0.0095, 0.0085)], 24, centre=at))
