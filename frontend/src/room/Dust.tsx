import { useFrame } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { AdditiveBlending, BufferAttribute, BufferGeometry, type ShaderMaterial } from 'three'
import { beam, THROUGH_WINDOW } from './lighting'
import { QUALITY } from './quality'
import scene from './scene.json'

const vertexShader = /* glsl */ `
#include <common>
uniform float time;
uniform float pixels;
varying float vLight;
${THROUGH_WINDOW}
const vec3 sun = vec3(${beam.towards.toArray().map((n) => n.toFixed(5)).join(', ')});
void main() {
  // position.x picks a place along the beam, y and z one across the window; each drifts its own way.
  float seed = position.x * 61.0 + position.y * 17.0;
  float along = 0.4 + 3.4 * position.x;
  vec3 at = vec3(${scene.room.max[0].toFixed(2)}, mix(${scene.window.z.join(', ')}, position.y), -mix(${scene.window.y.join(', ')}, position.z)) - sun * along;
  at += 0.05 * sin(time * vec3(0.11, 0.07, 0.09) * (0.6 + position.z) + seed * vec3(1.0, 2.3, 3.1));
  vec4 seen = viewMatrix * vec4(at, 1.0);
  gl_Position = projectionMatrix * seen;
  float size = 0.0025 * (0.6 + fract(seed) * fract(seed) * 1.4) * pixels * projectionMatrix[1][1] / -seen.z;
  gl_PointSize = max(size, 3.0);
  // Flakes turn and glint. Smaller than a pixel, they only get fainter.
  float glint = 0.35 + 0.65 * pow(0.5 + 0.5 * sin(time * 0.7 * (0.5 + fract(seed * 3.7)) + seed * 9.0), 3.0);
  vLight = glint * min(1.0, size * size / 9.0) * throughWindow(at, sun) * smoothstep(0.25, 0.6, -seen.z);
}
`

const fragmentShader = /* glsl */ `
uniform vec3 color;
varying float vLight;
void main() {
  float soft = max(1.0 - 2.0 * length(gl_PointCoord - 0.5), 0.0);
  gl_FragColor = vec4(color * vLight * soft * soft, 0.0);
}
`

/** There are always this many, so that changing how many are drawn costs nothing. */
const MOST = Math.max(QUALITY.desktop.dust, QUALITY.phone.dust)

/** Specks of dust that drift through the sun. They only move while something else has the room redrawn. */
export function Dust({ count }: { count: number }) {
  const material = useRef<ShaderMaterial>(null)
  // Evenly spread without a pattern, and the same every time.
  const geometry = useMemo(() => {
    const places = new Float32Array(MOST * 3)
    for (let i = 0; i < places.length; i++) {
      places[i] = (0.5 + (Math.floor(i / 3) + 1) * [0.8191725, 0.6710436, 0.5497005][i % 3]) % 1
    }
    return new BufferGeometry().setAttribute('position', new BufferAttribute(places, 3))
  }, [])
  useLayoutEffect(() => geometry.setDrawRange(0, count), [geometry, count])
  // Left to React Three Fiber, its buffer would stay on the graphics card.
  useEffect(() => () => geometry.dispose(), [geometry])
  const uniforms = useMemo(
    () => ({
      time: { value: 0 },
      pixels: { value: 0 },
      color: { value: scene.sun.color.map((c) => c * scene.dust) },
    }),
    [],
  )
  useFrame(({ gl }, delta) => {
    // Not the object above: React Three Fiber makes its own copy of it.
    const { time, pixels } = material.current!.uniforms
    time.value += Math.min(delta, 0.1)
    pixels.value = gl.domElement.height / 2
  })
  return (
    <points geometry={geometry} visible={count > 0} frustumCulled={false}>
      <shaderMaterial
        ref={material}
        uniforms={uniforms}
        vertexShader={vertexShader}
        fragmentShader={fragmentShader}
        blending={AdditiveBlending}
        premultipliedAlpha
        transparent
        depthWrite={false}
      />
    </points>
  )
}
