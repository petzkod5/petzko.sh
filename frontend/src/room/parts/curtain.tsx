import { useEffect, useMemo } from 'react'
import { DoubleSide, Mesh, ShaderMaterial, Vector3, type MeshStandardMaterial } from 'three'
import { beam, direction, THROUGH_WINDOW } from '../lighting'
import type { PartProps } from '../Room'
import scene from '../scene.json'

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
uniform vec3 sun;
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
  // Cloth scatters light mostly forwards, so it takes on what is behind it: a pale sky, a glow
  // around the sun, and orange dusk below the horizon.
  float towards = max(dot(view, glow), 0.0);
  float dusk = (1.0 - smoothstep(-0.2, 0.12, view.y)) * (1.0 - pow(towards, 40.0));
  color *= mix(vec3(1.0), vec3(0.45, 0.24, 0.1), dusk * throughWindow(vPosition, sun));
  float halo = 0.6 * pow(towards, 1500.0) + 0.3 * pow(towards, 160.0) + 0.1 * pow(towards, 18.0);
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
        sun: { value: beam.towards },
        glowColor: { value: new Vector3(6, 3.0, 0.6) },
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
