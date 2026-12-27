"""A flat woven rug with a darker border and a bound edge."""
import numpy as np

import forms

LIGHTMAP = 512
X0, X1, Y0, Y1 = -0.52, 1.76, -0.44, 1.17
TOP = 0.0036  # under the desk's feet, which stand 4 mm up, and what the chair stands on
BINDING, BORDER = 0.013, 0.115


def build(kit, scene):
    weave = dict(texture='flatweave', roughness=1, tile=0.44)
    field = kit.material('rug', color=(0.70, 0.66, 0.61), **weave)
    border = kit.material('rug-border', color=(0.46, 0.42, 0.38), **weave)
    binding = kit.material('rug-binding', texture='upholstery', color=(0.42, 0.37, 0.32), roughness=1, tile=0.16)

    # Seen from the side: up the outer face, over the binding, down to the weave.
    edge = [(0, 0.0002), (0.0008, 0.0024), (0.003, 0.0036), (0.0065, 0.0038), (0.010, 0.0037), (0.0125, 0.0031), (BINDING, TOP - 0.0006),
            (0.02, TOP - 0.0004), (BORDER, TOP - 0.0004)]

    def lines(low, high, count):
        near = [low + d for d, _ in edge]
        return np.array(near + list(np.linspace(low + BORDER, high - BORDER, count)[1:-1]) + [high - d for d, _ in edge[::-1]])

    xs, ys = lines(X0, X1, 26), lines(Y0, Y1, 18)
    x, y = np.meshgrid(xs, ys)
    inwards = np.minimum(np.minimum(x - X0, X1 - x), np.minimum(y - Y0, Y1 - y))
    z = np.interp(inwards, *zip(*edge))
    # Nothing woven is quite straight, and the free corners don't lie quite flat.
    wander = np.stack([x + 0.0022 * np.sin(2.9 * y + 1) + 0.0012 * np.sin(7.3 * y), y + 0.0022 * np.sin(2.3 * x) + 0.001 * np.sin(8.1 * x + 2)], -1)
    for cx, cy, lift in ((X0, Y0, 0.0055), (X1, Y0, 0.0035)):
        z = z + lift * np.exp(-((x - cx) ** 2 + (y - cy) ** 2) / 0.09 ** 2)
    form = forms.grid(np.dstack([wander, z]), uv=np.dstack([x, y]))
    rug = forms.place(kit, 'rug', form, field, tile=0.44, sharp=60)

    mesh = rug.data
    mesh.materials.append(border)
    mesh.materials.append(binding)
    uv = mesh.uv_layers['UVMap'].data
    for face in mesh.polygons:
        cx, cy, _ = face.center
        distance = min(cx - X0, X1 - cx, cy - Y0, Y1 - cy)
        face.material_index = 2 if distance < BINDING - 0.0005 else 1 if distance < BORDER - 0.003 else 0
        if face.material_index == 2:
            for loop in face.loop_indices:
                uv[loop].uv *= 0.44 / 0.16
