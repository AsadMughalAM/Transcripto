import { ThreeCanvas } from "@remotion/three";
import { useMemo } from "react";
import * as THREE from "three";
import { useStage } from "../theme";

const COLS = 440;
const ROWS = 46;
const vertexShader = `
  uniform float uTime, uFlat, uReveal, uSize;
  attribute vec2 seed;
  varying float vAlpha; varying float vBrand;
  void main() {
    vec3 p = position;
    float d = abs(p.x) / 15.0;
    float voice = 0.55 + 0.45 * sin(uTime * 2.1 + p.x * 0.35);
    float wave = sin(p.x * 1.15 + uTime * 1.5 + p.z * 0.45) * 0.75
      + sin(p.x * 2.7 - uTime * 2.3 + p.z * 0.2) * 0.34 * voice
      + sin(p.x * 0.45 - uTime * 0.7 + p.z * 0.8) * 0.8;
    float wavy = wave * exp(-d * d * 1.7) * (1.0 - uFlat);
    p.y += wavy + (seed.x - 0.5) * 0.05;
    // Settled: every fourth row stays, broken into word-like dashes. Waves have become lines.
    float row = floor((p.z + 9.0) / 0.4 + 0.5);
    float line = step(mod(row, 4.0), 0.5);
    float word = step(0.24, fract(p.x * 0.42 + sin(row * 7.3) * 2.0 + floor(p.x * 0.17 + row) * 0.31));
    float margin = step(-9.0, p.x) * step(p.x, 8.5 + 2.5 * sin(row * 3.1));
    float text = line * word * margin;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = uSize * (0.7 + seed.y * 0.6) / -mv.z;
    float fade = smoothstep(26.0, 9.0, -mv.z);
    float crest = smoothstep(-0.6, 1.7, wavy);
    float shown = smoothstep(0.0, 0.25, uReveal * 1.3 - d);
    vAlpha = fade * shown * mix(0.2 + crest * 0.8, text * 0.95, uFlat);
    vBrand = mix(smoothstep(0.35, 1.5, wavy), step(abs(row - 24.0), 0.5), uFlat);
  }`;
const fragmentShader = `
  varying float vAlpha; varying float vBrand;
  void main() {
    float r = length(gl_PointCoord - 0.5);
    float a = smoothstep(0.5, 0.32, r) * vAlpha;
    if (a < 0.004) discard;
    gl_FragColor = vec4(mix(vec3(0.93), vec3(0.39, 0.79, 0.65), vBrand), a);
  }`;

/** Sound as a surface of points. flat = 1 settles it into lines of text. */
export function ParticleField({ time, flat, reveal }: { time: number; flat: number; reveal: number }) {
  const { width, height, vertical } = useStage();
  const geometry = useMemo(() => {
    const position = new Float32Array(COLS * ROWS * 3);
    const seed = new Float32Array(COLS * ROWS * 2);
    for (let i = 0; i < COLS * ROWS; i++) {
      position[i * 3] = ((i % COLS) / (COLS - 1) - 0.5) * 30;
      position[i * 3 + 2] = Math.floor(i / COLS) * 0.4 - 9;
      const n = Math.sin(i * 127.1) * 43758.5453;
      const m = Math.sin(i * 311.7) * 24634.6345;
      seed[i * 2] = n - Math.floor(n);
      seed[i * 2 + 1] = m - Math.floor(m);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(position, 3));
    g.setAttribute("seed", new THREE.BufferAttribute(seed, 2));
    return g;
  }, []);
  const uniforms = useMemo(
    () => ({ uTime: { value: 0 }, uFlat: { value: 0 }, uReveal: { value: 0 }, uSize: { value: 0 } }),
    [],
  );
  uniforms.uTime.value = time;
  uniforms.uFlat.value = flat;
  uniforms.uReveal.value = reveal;
  uniforms.uSize.value = height * (vertical ? 0.044 : 0.074);
  const distance = (vertical ? 13 : 10.5) - time * 0.12;
  return (
    <ThreeCanvas
      width={width}
      height={height}
      camera={{ fov: 42, position: [0, 4.2, 10] }}
      onCreated={({ camera }) => camera.lookAt(0, 0, 0)}
      style={{ position: "absolute", inset: 0 }}
    >
      <group position={[0, vertical ? -2.6 : -2.5, 10 - distance]} rotation={[0.12 + flat * 0.12, Math.sin(time * 0.25) * 0.05 * (1 - flat), 0]}>
        <points geometry={geometry} frustumCulled={false}>
          <shaderMaterial args={[{ uniforms, vertexShader, fragmentShader, transparent: true, depthWrite: false }]} />
        </points>
      </group>
    </ThreeCanvas>
  );
}
