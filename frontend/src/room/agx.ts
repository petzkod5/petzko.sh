import { Matrix3 } from 'three'

// The numbers in AgXToneMapping, in three.js's tonemapping_pars_fragment.glsl.js, column by column.
const toRec2020 = new Matrix3().fromArray([0.6274, 0.0691, 0.0164, 0.3293, 0.9195, 0.088, 0.0433, 0.0113, 0.8956])
const fromRec2020 = new Matrix3().fromArray([1.6605, -0.1246, -0.0182, -0.5876, 1.1329, -0.1006, -0.0728, -0.0083, 1.1187])
const inset = new Matrix3().fromArray([
  0.856627153315983, 0.137318972929847, 0.11189821299995, 0.0951212405381588, 0.761241990602591, 0.0767994186031903,
  0.0482516061458583, 0.101439036467562, 0.811302368396859,
])
const outset = new Matrix3().fromArray([
  1.1271005818144368, -0.1413297634984383, -0.14132976349843826, -0.11060664309660323, 1.157823702216272,
  -0.11060664309660294, -0.016493938717834573, -0.016493938717834257, 1.2519364065950405,
])

const mat3 = (m: Matrix3) => `mat3(${m.elements.map((n) => n.toFixed(8)).join(', ')})`

/**
 * GLSL: `vec3 undoAgx(vec3 seen)`, the light that the room's tone mapping turns into a given color,
 * before exposure. AgX washes out strong colors the way film does, which is right for a lamp but
 * not for a picture whose colors are already final. White comes out a little darker, because AgX
 * reaches it only at the brightness of the sun.
 */
export const UNDO_AGX = /* glsl */ `
vec3 undoAgx(vec3 seen) {
  vec3 curve = ${mat3(outset.clone().invert())} * pow(max(${mat3(toRec2020)} * seen, 0.0), vec3(1.0 / 2.2));
  curve = min(curve, 0.96);
  vec3 x = vec3(0.5);
  float size = 0.25;
  for (int i = 0; i < 12; i++) {
    vec3 x2 = x * x;
    vec3 x4 = x2 * x2;
    vec3 y = 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
    x += size * sign(curve - y);
    size *= 0.5;
  }
  vec3 light = exp2(x * (4.026069 + 12.47393) - 12.47393);
  return ${mat3(fromRec2020.clone().multiply(inset.clone().invert()))} * light;
}
`
