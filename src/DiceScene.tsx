import { useEffect, useMemo, useRef } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import * as THREE from "three";

export type DieType = "D4" | "D6" | "D8" | "D12" | "D20";
export type PatternKind = "runes" | "metal" | "obsidian" | "ivory" | "circuit" | "carbon" | "holo" | "plasma";

export interface DicePalette {
  base1: string;
  base2: string;
  face: string;
  edge: string;
  ink: string;
  glow: string;
}

export interface SceneDieData {
  id: string;
  type: DieType;
  value: number;
  x: number;
  z: number;
  delay: number;
  duration: number;
  seed: number;
}

interface MatColors {
  floor: string;
  ring: string;
  glow: string;
}

// Créateur : Geoffroy Streit
// ─── Géométries régulières exactes (Three.js polyhedra) ──────────────────────
function makeGeometry(type: DieType): THREE.BufferGeometry {
  switch (type) {
    case "D4":
      return new THREE.TetrahedronGeometry(1.18);
    case "D6":
      return new THREE.BoxGeometry(1.5, 1.5, 1.5);
    case "D8":
      return new THREE.OctahedronGeometry(1.12);
    case "D12":
      return new THREE.DodecahedronGeometry(1.08);
    case "D20":
      return new THREE.IcosahedronGeometry(1.14);
  }
}

const LABEL_SCALE: Record<DieType, number> = { D4: 0.62, D6: 0.8, D8: 0.52, D12: 0.5, D20: 0.36 };
const REST_Y = 1.12;

interface FaceInfo {
  normal: THREE.Vector3;
  center: THREE.Vector3;
}

// Extraction des faces planes : on regroupe les triangles par normale identique
function extractFaces(geometry: THREE.BufferGeometry): FaceInfo[] {
  const geo = geometry.index ? geometry.toNonIndexed() : geometry;
  const pos = geo.getAttribute("position") as THREE.BufferAttribute;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const n = new THREE.Vector3();
  const clusters: { normal: THREE.Vector3; planeDist: number; count: number }[] = [];

  for (let i = 0; i < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i);
    b.fromBufferAttribute(pos, i + 1);
    c.fromBufferAttribute(pos, i + 2);
    ab.subVectors(b, a);
    ac.subVectors(c, a);
    n.crossVectors(ab, ac).normalize();
    const d = a.dot(n);
    let cluster = clusters.find((cl) => cl.normal.dot(n) > 0.999);
    if (!cluster) {
      cluster = { normal: n.clone(), planeDist: 0, count: 0 };
      clusters.push(cluster);
    }
    cluster.planeDist += d;
    cluster.count += 1;
  }

  // Pour un polyèdre régulier centré, le centre de face est sur l'axe normal
  return clusters.map((cl) => {
    const dist = cl.planeDist / cl.count;
    return {
      normal: cl.normal.clone().normalize(),
      center: cl.normal.clone().multiplyScalar(dist),
    };
  });
}

interface DieAssets {
  geometry: THREE.BufferGeometry;
  edges: THREE.EdgesGeometry;
  faces: FaceInfo[];
}

const assetsCache = new Map<DieType, DieAssets>();

function getDieAssets(type: DieType): DieAssets {
  let assets = assetsCache.get(type);
  if (!assets) {
    const geometry = makeGeometry(type);
    assets = {
      geometry,
      edges: new THREE.EdgesGeometry(geometry, 1),
      faces: extractFaces(geometry),
    };
    assetsCache.set(type, assets);
  }
  return assets;
}

// ─── Textures de numéros (canvas) ────────────────────────────────────────────
const numberTexCache = new Map<string, THREE.CanvasTexture>();

function getNumberTexture(value: number, ink: string, edge: string): THREE.CanvasTexture {
  const key = `${value}|${ink}|${edge}`;
  const cached = numberTexCache.get(key);
  if (cached) return cached;

  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, size, size);
  ctx.font = "900 78px Inter, system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineWidth = 10;
  ctx.lineJoin = "round";
  ctx.strokeStyle = edge;
  ctx.strokeText(String(value), size / 2, size / 2 - 4);
  ctx.fillStyle = ink;
  ctx.fillText(String(value), size / 2, size / 2 - 4);
  // Soulignement pour 6 et 9
  if (value === 6 || value === 9) {
    ctx.fillStyle = ink;
    ctx.strokeStyle = edge;
    ctx.lineWidth = 4;
    ctx.strokeRect(size / 2 - 22, size / 2 + 40, 44, 7);
    ctx.fillRect(size / 2 - 22, size / 2 + 40, 44, 7);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  numberTexCache.set(key, texture);
  return texture;
}

// Badge flottant (pastille résultat au-dessus du dé)
const badgeTexCache = new Map<string, THREE.CanvasTexture>();

function getBadgeTexture(value: number, edge: string): THREE.CanvasTexture {
  const key = `${value}|${edge}`;
  const cached = badgeTexCache.get(key);
  if (cached) return cached;

  const w = 192;
  const h = 96;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, w, h);
  const r = 34;
  ctx.beginPath();
  ctx.roundRect(8, 8, w - 16, h - 16, r);
  ctx.fillStyle = "rgba(5, 6, 12, 0.82)";
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = edge;
  ctx.stroke();
  ctx.font = "900 52px Inter, system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#ffffff";
  ctx.fillText(String(value), w / 2, h / 2 + 2);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  badgeTexCache.set(key, texture);
  return texture;
}

// Ombre portée douce (texture radiale)
let shadowTexture: THREE.CanvasTexture | null = null;

function getShadowTexture(): THREE.CanvasTexture {
  if (shadowTexture) return shadowTexture;
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 6, size / 2, size / 2, size / 2);
  grad.addColorStop(0, "rgba(0,0,0,0.62)");
  grad.addColorStop(0.55, "rgba(0,0,0,0.28)");
  grad.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  shadowTexture = new THREE.CanvasTexture(canvas);
  return shadowTexture;
}

// ─── Matériaux selon texture choisie ──────────────────────────────────────────
const MATERIAL_PROPS: Record<PatternKind, { metalness: number; roughness: number; emissiveK: number; clearcoat: number }> = {
  runes: { metalness: 0.08, roughness: 0.62, emissiveK: 0.08, clearcoat: 0.25 },
  metal: { metalness: 0.88, roughness: 0.28, emissiveK: 0.05, clearcoat: 0.4 },
  obsidian: { metalness: 0.32, roughness: 0.3, emissiveK: 0.22, clearcoat: 0.7 },
  ivory: { metalness: 0.05, roughness: 0.42, emissiveK: 0.07, clearcoat: 0.6 },
  circuit: { metalness: 0.7, roughness: 0.32, emissiveK: 0.4, clearcoat: 0.5 },
  carbon: { metalness: 0.58, roughness: 0.48, emissiveK: 0.12, clearcoat: 0.35 },
  holo: { metalness: 0.5, roughness: 0.18, emissiveK: 0.45, clearcoat: 0.8 },
  plasma: { metalness: 0.4, roughness: 0.26, emissiveK: 0.5, clearcoat: 0.55 },
};

function makeBaseMaterial(palette: DicePalette, pattern: PatternKind): THREE.MeshPhysicalMaterial {
  const props = MATERIAL_PROPS[pattern];
  const color = new THREE.Color(palette.face).lerp(new THREE.Color(palette.base1), 0.42);
  return new THREE.MeshPhysicalMaterial({
    color,
    metalness: props.metalness,
    roughness: props.roughness,
    emissive: new THREE.Color(palette.glow),
    emissiveIntensity: props.emissiveK,
    clearcoat: props.clearcoat,
    clearcoatRoughness: 0.25,
    flatShading: true,
  });
}

// ─── easing & random ──────────────────────────────────────────────────────────
function bounceOut(x: number): number {
  const n1 = 7.5625;
  const d1 = 2.75;
  if (x < 1 / d1) return n1 * x * x;
  if (x < 2 / d1) return n1 * (x -= 1.5 / d1) * x + 0.75;
  if (x < 2.5 / d1) return n1 * (x -= 2.25 / d1) * x + 0.9375;
  return n1 * (x -= 2.625 / d1) * x + 0.984375;
}

function easeOutCubic(x: number): number {
  return 1 - Math.pow(1 - x, 3);
}

function smoothstep(x: number): number {
  const t = Math.min(Math.max(x, 0), 1);
  return t * t * (3 - 2 * t);
}

function mulberry32(seed: number) {
  let s = seed >>> 0;
  return () => {
    s |= 0;
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Direction d'affichage : la face gagnante pointe vers la caméra
const DISPLAY_DIR = new THREE.Vector3(0, 0.58, 0.81).normalize();

// ─── Un dé 3D animé ───────────────────────────────────────────────────────────
function DieMesh({
  die,
  palette,
  pattern,
  rolling,
  rollId,
}: {
  die: SceneDieData;
  palette: DicePalette;
  pattern: PatternKind;
  rolling: boolean;
  rollId: number;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const shadowRef = useRef<THREE.Mesh>(null);
  const spriteMatRef = useRef<THREE.SpriteMaterial>(null);
  const startRef = useRef<number | null>(null);
  const lastRollId = useRef(rollId);

  if (lastRollId.current !== rollId) {
    lastRollId.current = rollId;
    startRef.current = null;
  }

  const assets = getDieAssets(die.type);

  const material = useMemo(() => makeBaseMaterial(palette, pattern), [palette, pattern]);
  useEffect(() => () => material.dispose(), [material]);

  const edgeMaterial = useMemo(
    () => new THREE.LineBasicMaterial({ color: new THREE.Color(palette.edge), transparent: true, opacity: 0.55 }),
    [palette.edge],
  );
  useEffect(() => () => edgeMaterial.dispose(), [edgeMaterial]);

  // Quaternion final : normale de la face gagnante → direction caméra
  const targetQuat = useMemo(() => {
    const face = assets.faces[(die.value - 1) % assets.faces.length];
    return new THREE.Quaternion().setFromUnitVectors(face.normal, DISPLAY_DIR);
  }, [assets, die.value]);

  // Paramètres aléatoires déterministes du lancer
  const throwParams = useMemo(() => {
    const rnd = mulberry32(die.seed);
    const axis = new THREE.Vector3(rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1).normalize();
    return {
      axis,
      totalSpin: 14 + rnd() * 12,
      startX: die.x * 0.25 + (rnd() * 2 - 1) * 4,
      startY: 5.2 + rnd() * 1.8,
      startZ: die.z - 8.5 - rnd() * 2,
      startQuat: new THREE.Quaternion().setFromEuler(new THREE.Euler(rnd() * 6, rnd() * 6, rnd() * 6)),
      bobPhase: rnd() * Math.PI * 2,
    };
  }, [die.seed, die.x, die.z]);

  const tmpQuat = useMemo(() => new THREE.Quaternion(), []);
  const idleQuat = useMemo(() => new THREE.Quaternion(), []);
  const idleEuler = useMemo(() => new THREE.Euler(), []);

  useFrame(({ clock }) => {
    const group = groupRef.current;
    if (!group) return;
    if (startRef.current === null) startRef.current = clock.elapsedTime;

    const tRaw = (clock.elapsedTime - startRef.current - die.delay) / die.duration;
    const t = Math.min(Math.max(tRaw, 0), 1);
    const settled = !rolling || t >= 1;

    if (!settled) {
      // Trajectoire de vol : interpolation horizontale + chute avec rebonds
      const th = easeOutCubic(t);
      const x = THREE.MathUtils.lerp(throwParams.startX, die.x, th);
      const z = THREE.MathUtils.lerp(throwParams.startZ, die.z, th);
      const y = THREE.MathUtils.lerp(throwParams.startY, REST_Y, bounceOut(t));
      group.position.set(x, y, z);

      // Culbute : rotation chaotique qui décélère puis convergence vers la face cible
      const spinAngle = throwParams.totalSpin * easeOutCubic(t);
      tmpQuat.setFromAxisAngle(throwParams.axis, spinAngle);
      tmpQuat.premultiply(throwParams.startQuat);
      const blend = smoothstep((t - 0.62) / 0.38);
      group.quaternion.slerpQuaternions(tmpQuat, targetQuat, blend);

      // Ombre au sol qui suit le vol
      if (shadowRef.current) {
        const height = Math.max(y - REST_Y, 0);
        const k = Math.max(0.25, 1 - height * 0.14);
        shadowRef.current.position.set(x, 0.02, z);
        shadowRef.current.scale.setScalar(2.1 * (2 - k));
        (shadowRef.current.material as THREE.MeshBasicMaterial).opacity = 0.52 * k;
      }
      if (spriteMatRef.current) {
        spriteMatRef.current.opacity = Math.max(0, spriteMatRef.current.opacity - 0.08);
      }
    } else {
      // Repos : léger flottement + micro-oscillation
      const time = clock.elapsedTime + throwParams.bobPhase;
      const bobY = Math.sin(time * 1.1) * 0.07;
      group.position.set(die.x, REST_Y + bobY, die.z);
      idleEuler.set(Math.sin(time * 0.9) * 0.04, Math.sin(time * 0.7) * 0.06, 0);
      idleQuat.setFromEuler(idleEuler);
      group.quaternion.copy(targetQuat).premultiply(idleQuat);

      if (shadowRef.current) {
        shadowRef.current.position.set(die.x, 0.02, die.z);
        shadowRef.current.scale.setScalar(2.15 + bobY * 0.6);
        (shadowRef.current.material as THREE.MeshBasicMaterial).opacity = 0.46 - bobY * 0.5;
      }
      if (spriteMatRef.current) {
        spriteMatRef.current.opacity = Math.min(1, spriteMatRef.current.opacity + 0.05);
      }
    }
  });

  const labelScale = LABEL_SCALE[die.type];
  const numberPlanes = useMemo(
    () =>
      assets.faces.map((face, index) => {
        const value = index + 1;
        const quaternion = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), face.normal);
        const position = face.center.clone().add(face.normal.clone().multiplyScalar(0.012));
        return { value, quaternion, position };
      }),
    [assets],
  );

  return (
    <>
      <group ref={groupRef} position={[die.x, REST_Y, die.z]}>
        <mesh geometry={assets.geometry} material={material} />
        <lineSegments geometry={assets.edges} material={edgeMaterial} />
        {numberPlanes.map((plane) => (
          <mesh key={plane.value} position={plane.position} quaternion={plane.quaternion}>
            <planeGeometry args={[labelScale, labelScale]} />
            <meshBasicMaterial
              map={getNumberTexture(plane.value, palette.ink, palette.edge)}
              transparent
              polygonOffset
              polygonOffsetFactor={-2}
            />
          </mesh>
        ))}
      </group>

      {/* Ombre portée */}
      <mesh ref={shadowRef} rotation-x={-Math.PI / 2} position={[die.x, 0.02, die.z]}>
        <planeGeometry args={[1, 1]} />
        <meshBasicMaterial map={getShadowTexture()} transparent opacity={0.45} depthWrite={false} />
      </mesh>

      {/* Pastille résultat flottante */}
      <sprite position={[die.x, 2.75, die.z]} scale={[1.15, 0.58, 1]}>
        <spriteMaterial
          ref={spriteMatRef}
          map={getBadgeTexture(die.value, palette.edge)}
          transparent
          opacity={0}
          depthTest={false}
        />
      </sprite>
    </>
  );
}

// ─── Tapis (sol 3D) ───────────────────────────────────────────────────────────
function MatFloor({ colors }: { colors: MatColors }) {
  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} position-y={0}>
        <circleGeometry args={[11, 72]} />
        <meshStandardMaterial color={colors.floor} roughness={0.95} metalness={0.05} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position-y={0.012}>
        <ringGeometry args={[9.4, 9.7, 72]} />
        <meshBasicMaterial color={colors.ring} transparent opacity={0.5} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position-y={0.011}>
        <ringGeometry args={[5.6, 5.72, 72]} />
        <meshBasicMaterial color={colors.ring} transparent opacity={0.22} />
      </mesh>
    </group>
  );
}

// ─── Scène complète ───────────────────────────────────────────────────────────
export function DiceScene({
  dice,
  palette,
  pattern,
  rolling,
  rollId,
  matColors,
}: {
  dice: SceneDieData[];
  palette: DicePalette;
  pattern: PatternKind;
  rolling: boolean;
  rollId: number;
  matColors: MatColors;
}) {
  return (
    <Canvas
      camera={{ position: [0, 7.6, 10.4], fov: 42, near: 0.1, far: 60 }}
      gl={{ alpha: true, antialias: true }}
      dpr={[1, 2]}
      onCreated={({ camera }) => {
        camera.lookAt(0, 0.6, 0);
      }}
      style={{ position: "absolute", inset: 0 }}
    >
      <ambientLight intensity={0.65} />
      <directionalLight position={[5, 9, 5]} intensity={1.6} />
      <directionalLight position={[-6, 5, -3]} intensity={0.4} color={matColors.glow} />
      <pointLight position={[0, 5, 2]} intensity={26} color={matColors.glow} distance={16} decay={2} />

      <MatFloor colors={matColors} />

      {dice.map((die) => (
        <DieMesh key={die.id} die={die} palette={palette} pattern={pattern} rolling={rolling} rollId={rollId} />
      ))}
    </Canvas>
  );
}
