import { Matrix3 } from 'three'
import scene from './scene.json'

const { grade, exposure } = scene
const float = (n: number) => n.toFixed(5)
const vec3 = (numbers: number[]) => `vec3(${numbers.map(float).join(', ')})`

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
 * GLSL: `vec3 undoAgx(vec3 seen, float room)`, the light that effects.ts turns into a given color.
 * Film washes out strong colors, which is right for a lamp but not for a picture whose colors are
 * already final. `room` is the pixel's alpha, which says how much of the grade it gets. This takes
 * back every step of the grade, last one first, so a change there needs one here;
 * e2e/screen.spec.ts compares the two. White stops one step short, because AgX takes endless light
 * to reach it.
 */
export const UNDO_AGX = /* glsl */ `
vec3 beforeContrast(vec3 color, float grey, float deep) {
  color = grey + (color - grey) / mix(${float(grade.saturation)}, ${float(grade.deep.saturation)}, deep);
  return pow(max(color, 0.0), vec3(1.0 / mix(${float(grade.contrast)}, ${float(grade.deep.contrast)}, deep)));
}
vec3 undoAgx(vec3 seen, float room) {
  const vec3 luma = vec3(0.2126, 0.7152, 0.0722);
  vec3 color = ${mat3(outset.clone().invert())} * pow(max(${mat3(toRec2020)} * seen, 0.0), vec3(1.0 / 2.2));
  vec3 lift = ${vec3(grade.lift)} * room;
  color = (color - lift) / (1.0 - lift);
  // The tint depends on the brightness before it, so close in on that.
  vec3 tinted = color;
  for (int i = 0; i < 3; i++) {
    vec3 tint = mix(${vec3(grade.shadows)}, ${vec3(grade.lights)}, smoothstep(0.05, 0.7, dot(color, luma)));
    color = tinted / mix(vec3(1.0), tint, room);
  }
  // So do contrast and saturation.
  float grey = dot(color, luma), deep = 0.0;
  if (room > 0.0) {
    float before = 0.5;
    for (float size = 0.25; size > 0.001; size *= 0.5) {
      deep = room * (1.0 - smoothstep(0.0, ${float(grade.deep.below)}, before));
      before += size * sign(dot(beforeContrast(color, grey, deep), luma) - before);
    }
  }
  color = min(beforeContrast(color, grey, deep), 0.998);
  vec3 x = vec3(0.5);
  for (float size = 0.25; size > 0.0001; size *= 0.5) {
    vec3 x2 = x * x;
    vec3 x4 = x2 * x2;
    vec3 y = 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
    x += size * sign(color - y);
  }
  vec3 light = exp2(x * 16.5 - 12.47393);
  return ${mat3(fromRec2020.clone().multiply(inset.clone().invert()))} * light / ${float(exposure)};
}
`
