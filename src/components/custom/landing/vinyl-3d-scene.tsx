// @polsia:user-owned — scena WebGL del vinile (React Three Fiber), condivisa da due posti:
// - «journey»: la landing pubblica (VinylJourney). Il disco 3D prende il posto di quello in CSS, nella
//   stessa posizione, e segue lo stesso progresso a capitoli (zoom 1× → 2×, luce radente, impulso).
// - «home»: l'hero della Home dell'app, con un vinile color rame inclinato sul lato destro.
// Il disco gira a 33 giri rallentati con il riflesso «a farfalla» fermo rispetto alla luce; nel tempo
// (la «quarta dimensione») un'onda corre nei solchi a ritmo, polvere sonora orbita attorno e anelli
// si allargano dal bordo. Caricata solo nel browser, dopo il resto della pagina (vinyl-3d-host).
'use client';

import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  type Group,
  type Mesh,
  type MeshBasicMaterial,
} from 'three';

/** Ingresso condiviso con chi ospita la scena: scritto fuori da React, letto a ogni fotogramma. */
export interface VinylSceneInput {
  /** Puntatore sul riquadro, -1..1 (0 = centro). */
  pointerX: number;
  pointerY: number;
  /** Quanto il riquadro è uscito dallo schermo scorrendo, 0..1. */
  scroll: number;
  /** Progresso del viaggio a capitoli 0..1 (solo «journey»). */
  progress: number;
  /** Inclinazione della prospettiva in gradi (dal motore del viaggio). */
  tiltXDeg: number;
  tiltYDeg: number;
  /** Angolo della luce radente in gradi, intensità 0..1 e impulso finale 0..1. */
  lightDeg: number;
  lightIntensity: number;
  impulse: number;
  /** Dove sta il disco nel riquadro, in px dal suo angolo in alto a sinistra (solo «journey»). */
  anchor: { cx: number; cy: number; r: number } | null;
}

export function createVinylSceneInput(): VinylSceneInput {
  return {
    pointerX: 0,
    pointerY: 0,
    scroll: 0,
    progress: 0,
    tiltXDeg: 0,
    tiltYDeg: 0,
    lightDeg: -34,
    lightIntensity: 0.5,
    impulse: 0,
    anchor: null,
  };
}

export type VinylSceneVariant = 'journey' | 'home';

interface Palette {
  label: string;
  labelRing: number;
  sheen: string;
  base: string;
  edge: string;
  ring: string;
  dustWarm: [number, number, number];
  dustCool: [number, number, number];
}

const PALETTES: Record<VinylSceneVariant, Palette> = {
  // Argento e nero come la landing pubblica (#080808 … #f5f5f5).
  journey: {
    label: '#d2d2d2',
    labelRing: 0.22,
    sheen: '#f2f2f2',
    base: '#070707',
    edge: '#2a2a2a',
    ring: '#f5f5f5',
    dustWarm: [0.82, 0.82, 0.82],
    dustCool: [1, 1, 1],
  },
  // Rame e arancio come la foto del vinile nella Home dell'app.
  home: {
    label: '#ff5b1a',
    labelRing: 0.18,
    sheen: '#ff9a52',
    base: '#090605',
    edge: '#2a1a10',
    ring: '#ffa871',
    dustWarm: [1, 0.62, 0.32],
    dustCool: [1, 0.93, 0.84],
  },
};

const RECORD_RADIUS = 1.6;
const SPIN_SPEED = ((33.333 / 60) * Math.PI * 2) / 6; // 33 giri rallentati: i solchi si leggono

const discVertex = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

// Il vinile è disegnato nel frammento: etichetta, solchi fini, pause tra le tracce, riflesso
// anisotropo a due lobi calcolato nell'angolo «del mondo» (uSpin) — così resta fermo mentre il disco
// gira — e un'onda di luce che corre dal centro al bordo nel tempo, più forte sul battito.
const discFragment = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  uniform float uTime;
  uniform float uSpin;
  uniform float uLight;
  uniform float uIntensity;
  uniform float uPulse;
  uniform float uImpulse;
  uniform float uLabelRing;
  uniform vec3 uLabel;
  uniform vec3 uSheen;
  uniform vec3 uBase;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }

  void main() {
    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(p);
    float aa = max(fwidth(r), 1e-4);
    float edge = 1.0 - smoothstep(1.0 - aa, 1.0, r);
    if (edge <= 0.0) discard;
    float theta = atan(p.y, p.x);
    float world = theta + uSpin;
    float lobe = abs(cos(world - uLight));

    // Etichetta.
    float labelRing = (1.0 - smoothstep(0.0, 0.004 + aa, abs(r - 0.255))) * uLabelRing;
    float grain = (hash(floor(p * 420.0)) - 0.5) * 0.05;
    float lit = 0.84 + 0.16 * cos(world - uLight);
    vec3 label = uLabel * (lit + grain) - labelRing;
    label *= mix(0.8, 1.0, smoothstep(0.33, 0.3, r));

    // Solchi: righe finissime che, quando sono più fitte dei pixel, sfumano nel loro valore medio
    // (niente moiré sugli schermi piccoli) + pause più scure tra le tracce.
    float phase = r * 1150.0;
    float fine = fwidth(phase);
    float grooves = mix(0.5 + 0.5 * sin(phase), 0.5, smoothstep(0.6, 2.2, fine));
    float gw = 0.006 + aa;
    float gaps = smoothstep(0.335, 0.37, r);
    gaps *= 1.0 - 0.75 * (1.0 - smoothstep(0.0, gw, abs(r - 0.47)));
    gaps *= 1.0 - 0.75 * (1.0 - smoothstep(0.0, gw, abs(r - 0.61)));
    gaps *= 1.0 - 0.75 * (1.0 - smoothstep(0.0, gw, abs(r - 0.74)));
    gaps *= 1.0 - 0.75 * (1.0 - smoothstep(0.0, gw, abs(r - 0.88)));

    float sheen = (pow(lobe, 18.0) * 0.95 + pow(lobe, 3.0) * 0.2) * (0.45 + uIntensity);
    float travel = fract(uTime * 0.18);
    float wave = exp(-pow((r - mix(0.36, 1.0, travel)) * 14.0, 2.0)) * (0.3 + 0.7 * uPulse);
    // Impulso finale del viaggio: un'onda forte che parte dall'etichetta.
    float burst = exp(-pow((r - mix(0.34, 1.05, uImpulse)) * 9.0, 2.0)) * uImpulse;

    vec3 vinyl = uBase + uSheen * (sheen * (0.45 + 0.55 * grooves) + (wave * 0.45 + burst) * grooves) * gaps;
    vinyl += uSheen * 0.045 * grooves * gaps;
    vinyl += uSheen * smoothstep(0.985, 1.0, r) * (0.3 + 0.7 * lobe);

    vec3 col = mix(label, vinyl, smoothstep(0.33 - aa, 0.33 + aa, r));
    // Foro centrale.
    col = mix(vec3(0.02), col, smoothstep(0.022 - aa, 0.022 + aa, r));
    gl_FragColor = vec4(col * edge, 1.0);
  }
`;

const dustVertex = /* glsl */ `
  attribute float aSeed;
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uPulse;
  varying float vAlpha;
  varying float vMix;
  void main() {
    vec3 p = position;
    float radius = length(p.xz);
    float speed = 0.18 + 0.5 / (radius + 0.4);
    float a = atan(p.z, p.x) + uTime * speed * (0.6 + aSeed * 0.6);
    float breathe = 1.0 + 0.05 * sin(uTime * 1.6 + aSeed * 12.0) + 0.05 * uPulse;
    vec3 q = vec3(cos(a) * radius * breathe, p.y + sin(uTime * 0.9 + aSeed * 30.0) * 0.12, sin(a) * radius * breathe);
    vec4 mv = modelViewMatrix * vec4(q, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = (2.0 + aSeed * 4.0) * (1.0 + 0.35 * uPulse) * uPixelRatio * (6.0 / -mv.z);
    vAlpha = 0.22 + 0.5 * fract(aSeed * 7.13);
    vMix = fract(aSeed * 3.7);
  }
`;

const dustFragment = /* glsl */ `
  precision mediump float;
  varying float vAlpha;
  varying float vMix;
  uniform vec3 uWarm;
  uniform vec3 uCool;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5) discard;
    float glow = pow(1.0 - d * 2.0, 2.2);
    gl_FragColor = vec4(mix(uWarm, uCool, vMix), glow * vAlpha);
  }
`;

/** Battito a ~96 bpm: impulso breve che decade (solchi, polvere, anelli). */
function beatPulse(time: number) {
  const phase = (time * 96) / 60;
  return Math.exp(-(phase - Math.floor(phase)) * 5);
}

function damp(current: number, target: number, lambda: number, delta: number) {
  return current + (target - current) * (1 - Math.exp(-lambda * delta));
}

const DEG = Math.PI / 180;

function createDust(count: number) {
  const positions = new Float32Array(count * 3);
  const seeds = new Float32Array(count);
  for (let i = 0; i < count; i += 1) {
    // Distribuzione deterministica (angolo aureo): stessa scena a ogni visita.
    const t = (i + 0.5) / count;
    const angle = i * 2.399963229728653;
    const radius = RECORD_RADIUS * (0.92 + Math.sqrt(t) * 1.2);
    positions[i * 3] = Math.cos(angle) * radius;
    positions[i * 3 + 1] = ((i * 0.618034) % 1) * 0.8 - 0.3;
    positions[i * 3 + 2] = Math.sin(angle) * radius;
    seeds[i] = (i * 0.754877666) % 1;
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setAttribute('aSeed', new BufferAttribute(seeds, 1));
  return geometry;
}

interface RecordProps {
  input: React.RefObject<VinylSceneInput>;
  compact: boolean;
  variant: VinylSceneVariant;
}

function Record({ input, compact, variant }: RecordProps) {
  const rig = useRef<Group>(null);
  const disc = useRef<Group>(null);
  const rings = useRef<Array<Mesh | null>>([]);
  const smooth = useRef({ x: 0, y: 0, scroll: 0, spin: 0.4 });
  const { gl } = useThree();
  const palette = PALETTES[variant];

  const dust = useMemo(() => createDust(compact ? 600 : 1300), [compact]);
  useEffect(() => () => dust.dispose(), [dust]);

  const discUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uSpin: { value: 0 },
      uLight: { value: 0.9 },
      uIntensity: { value: 0.5 },
      uPulse: { value: 0 },
      uImpulse: { value: 0 },
      uLabelRing: { value: palette.labelRing },
      uLabel: { value: new Color(palette.label) },
      uSheen: { value: new Color(palette.sheen) },
      uBase: { value: new Color(palette.base) },
    }),
    [palette],
  );
  const dustUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uPixelRatio: { value: Math.min(gl.getPixelRatio(), 2) },
      uPulse: { value: 0 },
      uWarm: { value: palette.dustWarm },
      uCool: { value: palette.dustCool },
    }),
    [gl, palette],
  );

  useFrame((state, delta) => {
    const t = state.clock.elapsedTime;
    const s = smooth.current;
    const io = input.current;
    const group = rig.current;
    if (!group) return;
    s.x = damp(s.x, io.pointerX, 3.2, delta);
    s.y = damp(s.y, io.pointerY, 3.2, delta);
    s.scroll = damp(s.scroll, io.scroll, 5, delta);
    const pulse = beatPulse(t);
    const { viewport, size } = state;

    let light: number;
    if (variant === 'journey' && io.anchor && size.width > 0) {
      // Stessa posizione e stessa grandezza del disco in CSS, con lo zoom 1× → 2× del viaggio.
      const unit = viewport.width / size.width;
      group.position.set(
        (io.anchor.cx - size.width / 2) * unit,
        -(io.anchor.cy - size.height / 2) * unit + Math.sin(t * 0.8) * 0.03,
        0,
      );
      group.scale.setScalar(((io.anchor.r * unit) / RECORD_RADIUS) * (1 + io.progress));
      // Leggermente coricato (si vede lo spessore) + l'inclinazione della prospettiva del viaggio.
      group.rotation.set(
        Math.PI / 2 - 0.42 - io.tiltXDeg * DEG * 1.6,
        io.tiltYDeg * DEG * 1.6,
        -0.12,
      );
      s.spin += delta * SPIN_SPEED * (1 + io.progress * 1.5);
      light = io.lightDeg * DEG;
      discUniforms.uIntensity.value = io.lightIntensity;
      discUniforms.uImpulse.value = io.impulse;
    } else {
      // Home: a destra e in parte fuori bordo; su telefono in alto. Scorrendo il disco accelera.
      const wide = viewport.aspect > 1.15;
      const baseY = wide ? -0.05 : viewport.height * 0.2;
      group.position.set(
        wide ? viewport.width / 2 - RECORD_RADIUS * 0.72 : viewport.width * 0.2,
        baseY + Math.sin(t * 0.8) * 0.06,
        0,
      );
      group.scale.setScalar(
        wide ? Math.min(1.15, viewport.height / 3.4) : Math.min(0.9, viewport.width / 3.6),
      );
      group.rotation.set(0.95 - s.y * 0.18 - s.scroll * 0.45, s.x * 0.14, -0.32 + s.x * 0.2);
      s.spin += delta * SPIN_SPEED * (1 + s.scroll * 5);
      light = 0.9 + s.x * 0.8 - s.y * 0.3;
      discUniforms.uIntensity.value = 0.55;
      discUniforms.uImpulse.value = 0;
    }

    if (disc.current) disc.current.rotation.y = s.spin;
    discUniforms.uTime.value = t;
    discUniforms.uSpin.value = s.spin;
    discUniforms.uLight.value = light;
    discUniforms.uPulse.value = pulse;
    dustUniforms.uTime.value = t;
    dustUniforms.uPulse.value = pulse;

    rings.current.forEach((ring, index) => {
      if (!ring) return;
      const life = (t * 0.32 + index / 3) % 1;
      const scale = 1.02 + life * 1.1;
      ring.scale.set(scale, scale, scale);
      (ring.material as MeshBasicMaterial).opacity = (1 - life) * (0.22 + pulse * 0.2);
    });
  });

  return (
    <group ref={rig}>
      <group ref={disc}>
        <mesh rotation={[-Math.PI / 2, 0, 0]}>
          <circleGeometry args={[RECORD_RADIUS, 160]} />
          <shaderMaterial
            vertexShader={discVertex}
            fragmentShader={discFragment}
            uniforms={discUniforms}
            side={DoubleSide}
          />
        </mesh>
        {/* Spessore del disco. */}
        <mesh position={[0, -0.03, 0]}>
          <cylinderGeometry args={[RECORD_RADIUS, RECORD_RADIUS, 0.06, 160, 1, true]} />
          <meshBasicMaterial color={palette.edge} side={DoubleSide} />
        </mesh>
      </group>
      {[0, 1, 2].map((index) => (
        <mesh
          key={index}
          ref={(node) => {
            rings.current[index] = node;
          }}
          rotation={[-Math.PI / 2, 0, 0]}
          position={[0, 0.01, 0]}
        >
          <ringGeometry args={[RECORD_RADIUS * 0.995, RECORD_RADIUS * 1.01, 160]} />
          <meshBasicMaterial
            color={palette.ring}
            transparent
            opacity={0}
            depthWrite={false}
            blending={AdditiveBlending}
            side={DoubleSide}
          />
        </mesh>
      ))}
      <points geometry={dust}>
        <shaderMaterial
          vertexShader={dustVertex}
          fragmentShader={dustFragment}
          uniforms={dustUniforms}
          transparent
          depthWrite={false}
          blending={AdditiveBlending}
        />
      </points>
    </group>
  );
}

export interface VinylSceneProps {
  input: React.RefObject<VinylSceneInput>;
  running: boolean;
  compact: boolean;
  variant: VinylSceneVariant;
  onReady: () => void;
}

export default function VinylScene({ input, running, compact, variant, onReady }: VinylSceneProps) {
  return (
    <Canvas
      // Colori esatti come in CSS: gli shader scrivono già valori sRGB, senza tone mapping.
      flat
      linear
      // Niente rendering quando il riquadro non si vede o la scheda è nascosta.
      frameloop={running ? 'always' : 'never'}
      dpr={compact ? [1, 1.5] : [1, 1.75]}
      camera={{ position: [0, 0, 6], fov: 38 }}
      gl={{ antialias: !compact, alpha: true, powerPreference: 'low-power' }}
      onCreated={({ gl }) => {
        gl.setClearColor(0x000000, 0);
        // Mostra la scena dopo il primo fotogramma, così non c'è mai un riquadro vuoto.
        requestAnimationFrame(() => requestAnimationFrame(onReady));
      }}
      aria-hidden="true"
    >
      <Record input={input} compact={compact} variant={variant} />
    </Canvas>
  );
}
