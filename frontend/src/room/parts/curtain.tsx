import { useEffect, useMemo } from 'react'
import { DoubleSide, Mesh, ShaderMaterial, Vector3, type MeshStandardMaterial } from 'three'
import { direction, THROUGH_WINDOW } from '../lighting'
import type { PartProps } from '../Room'
import scene from '../scene.json'

const { window: opening, room } = scene
const float = (n: number) => n.toFixed(5)

const vertexShader = /* glsl */ `
varying vec2 vWeaveUv;
varying vec2 vLightUv;
varying vec3 vPosition;
varying vec3 vNormalWorld;
attribute vec2 uv1;
void main() {
  vWeaveUv = uv;
  vLightUv = uv1;
  vec4 world = modelMatrix * vec4(position, 1.0);
  vPosition = world.xyz;
  vNormalWorld = mat3(modelMatrix) * normal;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`

const fragmentShader = /* glsl */ `
#include <common>
uniform sampler2D lightMap;
uniform sampler2D weave;
uniform float lightRange;
uniform float through;
uniform vec3 cloth;
uniform vec3 glow;
uniform vec3 glowColor;
varying vec2 vWeaveUv;
varying vec2 vLightUv;
varying vec3 vPosition;
varying vec3 vNormalWorld;
${THROUGH_WINDOW}
void main() {
  vec3 view = normalize(vPosition - cameraPosition);
  // The fine weave blurs away from across the room, so coarser threads carry it there.
  float even = textureLod(weave, vWeaveUv, 16.0).r;
  float threads = mix(texture2D(weave, vWeaveUv).r, texture2D(weave, vWeaveUv * vec2(0.23, 0.31)).r, 0.6) / even;
  float thread = clamp(0.5 + 1.3 * (threads - 1.0), 0.0, 1.5);
  // Looking along a fold means looking through more cloth.
  float facing = max(abs(dot(view, normalize(vNormalWorld))), 0.2);
  float open = pow(through, (0.1 + 1.4 * thread) / facing);

  vec3 light = texture2D(lightMap, vLightUv).rgb * lightRange;
  vec3 color = cloth * (0.86 + 0.28 * thread) * light;
  // Cloth scatters light mostly forwards, so it takes on what the eye would see behind it: a pale
  // sky that turns orange towards hazy treetops, a glow around the sun, and the frame's cool shadow.
  float towards = max(dot(view, glow), 0.0);
  float dusk = (1.0 - smoothstep(-0.2, 0.12, view.y)) * (1.0 - pow(towards, 40.0));
  float trees = -0.09 + 0.012 * sin(9.0 * view.z + 1.0) + 0.007 * sin(23.0 * view.z) + 0.003 * sin(61.0 * view.z);
  float land = 1.0 - smoothstep(trees - 0.05, trees + 0.05, view.y);
  vec3 sky = mix(vec3(1.0, 0.75, 0.46), vec3(0.5, 0.21, 0.06), max(dusk, land)) * (1.0 - 0.2 * land);
  float pane = throughWindow(vPosition, view);
  vec2 at = vPosition.zy + view.zy * (${float(room.max[0])} - vPosition.x) / max(view.x, 0.01);
  float opening = band(-at.x, ${opening.y.map(float).join(', ')}, 0.01) * band(at.y, ${opening.z.map(float).join(', ')}, 0.01);
  color *= mix(mix(vec3(0.8, 0.85, 0.95), vec3(0.42, 0.5, 0.64), opening), sky, pane);
  float halo = 1.4 * pow(towards, 1500.0) + 0.2 * pow(towards, 160.0) + 0.08 * pow(towards, 18.0);
  color += glowColor * halo * (0.55 + 0.9 * thread) * throughWindow(vPosition, glow);

  gl_FragColor = vec4(color * (1.0 - open), 1.0 - open);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

/** The cloth: baked light, the weave, folds, and a glow where the painted sun shines through. */
export default function Curtain({ module }: PartProps) {
  const cloth = useMemo(() => {
    const meshes: Mesh[] = []
    module.object.traverse((node) => {
      if (node instanceof Mesh && node.material.name === 'curtain') meshes.push(node)
    })
    return { meshes, exported: meshes[0].material as MeshStandardMaterial }
  }, [module])

  useEffect(() => {
    const material = new ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: {
        lightMap: { value: module.light!.map },
        lightRange: { value: module.light!.range },
        weave: { value: cloth.exported.map },
        cloth: { value: cloth.exported.color },
        through: { value: scene.sun.throughCurtain },
        glow: { value: direction(scene.glow) },
        glowColor: { value: new Vector3(9, 3.2, 0.1) },
      },
      transparent: true,
      premultipliedAlpha: true,
      depthWrite: false,
      side: DoubleSide,
    })
    for (const mesh of cloth.meshes) {
      mesh.material = material
      mesh.castShadow = false
    }
    return () => {
      for (const mesh of cloth.meshes) mesh.material = cloth.exported
      material.dispose()
    }
  }, [module, cloth])

  return null
}
