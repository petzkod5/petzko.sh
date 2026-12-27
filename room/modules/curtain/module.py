"""A sheer linen curtain on a ceiling track. The browser draws the cloth with frontend/src/room/parts/curtain.tsx."""
import math

LIGHTMAP = 512
NEAR, FAR = -0.95, 1.52
TOP, BOTTOM = 2.515, 0.72
GAP = 0.105  # from the wall to the middle of the cloth
HEM = 0.055


def build(kit, scene):
    wall = scene['room']['max'][0]
    cloth = kit.material('curtain', texture='linen', color=(0.86, 0.80, 0.70), roughness=1, tile=0.5)
    make_sheer(cloth, scene['sun']['throughCurtain'])

    def sheet(name, low, high, rows, offset):
        columns, width = 260, FAR - NEAR
        points, unwrap = [], []
        for j in range(rows + 1):
            z = low + (high - low) * j / rows
            for i in range(columns + 1):
                y = FAR - width * i / columns
                points.append((wall - GAP - fold(y, z) - offset, y, z))
                unwrap.append((width * i / columns, z))
        n = columns + 1
        faces = [(j * n + i, j * n + i + 1, (j + 1) * n + i + 1, (j + 1) * n + i)
                 for j in range(rows) for i in range(columns)]
        kit.mesh(name, points, faces, cloth, unwrap=unwrap, smooth=True)

    sheet('cloth', BOTTOM, TOP, 14, 0)
    sheet('hem', BOTTOM, BOTTOM + HEM, 1, 0.002)

    # The track hides the cloth's top edge.
    paint = kit.material('white-paint', color=(0.76, 0.70, 0.61), roughness=0.5)
    ceiling = scene['room']['max'][2]
    kit.box('track', (wall - GAP - 0.035, NEAR - 0.04, TOP - 0.03), (wall - GAP + 0.035, FAR + 0.04, ceiling), paint,
            open='+z', bevel=0.004)


def fold(y, z):
    """How far the cloth swings towards the room."""
    loose = 1 - 0.45 * (z - BOTTOM) / (TOP - BOTTOM)  # gathered at the track, freer at the hem
    waves = (math.sin(41 * y + 1.6 * math.sin(5.3 * y)) + 0.45 * math.sin(17 * y + 0.5 * math.sin(3 * z))
             + 0.18 * math.sin(97 * y + 2 * math.sin(2 * z + 3 * y)))
    return 0.017 * loose * waves


def make_sheer(material, through):
    """Let `through` of the light pass straight on and scatter the rest evenly to both sides."""
    nodes, links = material.node_tree.nodes, material.node_tree.links
    color = nodes['Principled BSDF'].inputs['Base Color'].default_value[:]
    output = next(node for node in nodes if node.type == 'OUTPUT_MATERIAL')
    clear, diffuse, translucent, scatter, cloth = (nodes.new(f'ShaderNode{kind}') for kind in (
        'BsdfTransparent', 'BsdfDiffuse', 'BsdfTranslucent', 'MixShader', 'MixShader'))
    diffuse.inputs['Color'].default_value = translucent.inputs['Color'].default_value = color
    scatter.inputs[0].default_value = 0.5
    cloth.inputs[0].default_value = 1 - through
    links.new(diffuse.outputs[0], scatter.inputs[1])
    links.new(translucent.outputs[0], scatter.inputs[2])
    links.new(clear.outputs[0], cloth.inputs[1])
    links.new(scatter.outputs[0], cloth.inputs[2])
    links.new(cloth.outputs[0], output.inputs['Surface'])
