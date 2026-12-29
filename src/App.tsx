import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type MutableRefObject } from "react";
import { DiceScene, type DieType, type PatternKind, type SceneDieData } from "./DiceScene";

type ThemeMode = "fantasy" | "scifi";

interface TexturePreset {
  id: string;
  label: string;
  badge: string;
  description: string;
  theme: ThemeMode;
  pattern: PatternKind;
  palette: {
    base1: string;
    base2: string;
    face: string;
    edge: string;
    ink: string;
    glow: string;
  };
}

interface RollGroup {
  type: DieType;
  count: number;
  values: number[];
}

interface RollEntry {
  id: string;
  timestamp: number;
  theme: ThemeMode;
  textureId: string;
  groups: RollGroup[];
  subtotal: number;
  modifier: number;
  total: number;
  hiddenCount: number;
}

const DIE_ORDER: DieType[] = ["D4", "D6", "D8", "D12", "D20"];
const MAX_VISIBLE_SCENE_DICE = 12;
const STORAGE_KEY = "hylst-dice-roller-v4";

const DIE_META: Record<DieType, { sides: number; flavor: string }> = {
  D4: { sides: 4, flavor: "Tétraèdre" },
  D6: { sides: 6, flavor: "Cube" },
  D8: { sides: 8, flavor: "Octaèdre" },
  D12: { sides: 12, flavor: "Dodécaèdre" },
  D20: { sides: 20, flavor: "Icosaèdre" },
};

const TEXTURES: TexturePreset[] = [
  { id: "bois-runique", label: "Bois runique", badge: "Fantasy", description: "Veines de bois ancien gravées de glyphes dorés.", theme: "fantasy", pattern: "runes", palette: { base1: "#6b4124", base2: "#24120a", face: "#b77d49", edge: "#ffd28d", ink: "#1c0f08", glow: "#f6c56f" } },
  { id: "acier-damasse", label: "Acier damassé", badge: "Fantasy", description: "Métal forgé, reflets froids, bords clairs et nobles.", theme: "fantasy", pattern: "metal", palette: { base1: "#70808d", base2: "#1f2a32", face: "#b8c5cf", edge: "#eff8ff", ink: "#0e1419", glow: "#8fd9ff" } },
  { id: "obsidienne", label: "Obsidienne", badge: "Fantasy", description: "Pierre sombre parcourue de fissures violettes mystiques.", theme: "fantasy", pattern: "obsidian", palette: { base1: "#3a214b", base2: "#08070d", face: "#64409a", edge: "#d7b9ff", ink: "#f6edff", glow: "#b46cff" } },
  { id: "ivoire-enchante", label: "Ivoire enchanté", badge: "Fantasy", description: "Os noble, liserés lumineux et cachet d’artefact sacré.", theme: "fantasy", pattern: "ivory", palette: { base1: "#dfcfaf", base2: "#70583b", face: "#f7edd4", edge: "#fff8e7", ink: "#51381f", glow: "#ffd66b" } },
  { id: "chrome-neon", label: "Chrome lumineux", badge: "Sci‑Fi", description: "Alliage brillant parcouru de circuits cyan luminescents.", theme: "scifi", pattern: "circuit", palette: { base1: "#16324e", base2: "#060c15", face: "#4fd8ff", edge: "#c7fbff", ink: "#031421", glow: "#2ef0ff" } },
  { id: "carbone-tactique", label: "Carbone tactique", badge: "Sci‑Fi", description: "Trame carbone dense, rendu technique militaire.", theme: "scifi", pattern: "carbon", palette: { base1: "#313742", base2: "#090b11", face: "#6d7483", edge: "#e1e8f2", ink: "#f9fbff", glow: "#97adff" } },
  { id: "hologramme", label: "Hologramme", badge: "Sci‑Fi", description: "Surface irisée, halo violet-cyan et reflets synthétiques.", theme: "scifi", pattern: "holo", palette: { base1: "#3a1660", base2: "#071127", face: "#5defff", edge: "#ffb7fd", ink: "#04131f", glow: "#ff51e5" } },
  { id: "plasma-quantique", label: "Plasma quantique", badge: "Sci‑Fi", description: "Énergie verte confinée sous coque technologique.", theme: "scifi", pattern: "plasma", palette: { base1: "#0d2941", base2: "#05080d", face: "#56ffbd", edge: "#e3fff8", ink: "#042015", glow: "#2dffcb" } },
];

const MAT_COLORS: Record<ThemeMode, { floor: string; ring: string; glow: string }> = {
  fantasy: { floor: "#33201275", ring: "#f0bf70", glow: "#f6c56f" },
  scifi: { floor: "#0a182b", ring: "#58eaff", glow: "#2ef0ff" },
};

// ─── helpers ──────────────────────────────────────────────────────────────────
function uid() {
  return Math.random().toString(36).slice(2, 10);
}

function rollValue(sides: number) {
  return Math.floor(Math.random() * sides) + 1;
}

function formatTime(timestamp: number) {
  return new Date(timestamp).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function randomBetween(min: number, max: number) {
  return min + Math.random() * (max - min);
}

function sum(values: number[]) {
  return values.reduce((acc, value) => acc + value, 0);
}

interface AppSettings {
  theme: ThemeMode;
  textureId: string;
  soundEnabled: boolean;
  volume: number;
  animSpeed: number;
}

function readStorage(): AppSettings {
  if (typeof window === "undefined") {
    return { theme: "fantasy", textureId: "bois-runique", soundEnabled: true, volume: 0.7, animSpeed: 1 };
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { theme: "fantasy", textureId: "bois-runique", soundEnabled: true, volume: 0.7, animSpeed: 1 };
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return {
      theme: parsed.theme === "scifi" ? "scifi" : "fantasy",
      textureId: parsed.textureId ?? "bois-runique",
      soundEnabled: parsed.soundEnabled ?? true,
      volume: parsed.volume ?? 0.7,
      animSpeed: parsed.animSpeed ?? 1,
    };
  } catch {
    return { theme: "fantasy", textureId: "bois-runique", soundEnabled: true, volume: 0.7, animSpeed: 1 };
  }
}

interface DicePreset {
  id: string;
  name: string;
  icon: string;
  counts: Record<DieType, number>;
}

const PRESETS: DicePreset[] = [
  { id: "standard", name: "Standard", icon: "🎲", counts: { D4: 0, D6: 0, D8: 0, D12: 0, D20: 1 } },
  { id: "advantage", name: "Avantage", icon: "✨", counts: { D4: 0, D6: 0, D8: 0, D12: 0, D20: 2 } },
  { id: "fireball", name: "Fireball", icon: "🔥", counts: { D4: 0, D6: 8, D8: 0, D12: 0, D20: 0 } },
  { id: "ability", name: "Caractéristiques", icon: "📊", counts: { D4: 0, D6: 4, D8: 0, D12: 0, D20: 0 } },
  { id: "rogue", name: "Roublard", icon: "🗡️", counts: { D4: 1, D6: 1, D8: 1, D12: 0, D20: 1 } },
  { id: "wizard", name: "Mage", icon: "🧙", counts: { D4: 2, D6: 0, D8: 2, D12: 0, D20: 1 } },
];

function textureBackground(texture: TexturePreset) {
  const p = texture.palette;
  switch (texture.pattern) {
    case "runes":
      return [
        `radial-gradient(circle at 22% 18%, ${p.edge}55 0, transparent 26%)`,
        `repeating-linear-gradient(135deg, ${p.glow}30 0 2px, transparent 2px 14px)`,
        `linear-gradient(145deg, ${p.face}, ${p.base1} 55%, ${p.base2})`,
      ].join(",");
    case "metal":
      return [
        `linear-gradient(160deg, ${p.edge}70, transparent 18%)`,
        `repeating-linear-gradient(120deg, ${p.edge}22 0 2px, transparent 2px 8px)`,
        `linear-gradient(150deg, ${p.face}, ${p.base1} 55%, ${p.base2})`,
      ].join(",");
    case "obsidian":
      return [
        `radial-gradient(circle at 28% 26%, ${p.glow}55 0 6%, transparent 24%)`,
        `repeating-linear-gradient(125deg, transparent 0 8px, ${p.edge}18 8px 10px, transparent 10px 18px)`,
        `linear-gradient(150deg, ${p.face}, ${p.base1} 45%, ${p.base2})`,
      ].join(",");
    case "ivory":
      return [
        `radial-gradient(circle at 72% 22%, ${p.edge}66 0 8%, transparent 25%)`,
        `repeating-linear-gradient(90deg, ${p.glow}16 0 1px, transparent 1px 12px)`,
        `linear-gradient(145deg, ${p.face}, ${p.base1} 55%, ${p.base2})`,
      ].join(",");
    case "circuit":
      return [
        `radial-gradient(circle at 24% 24%, ${p.glow}88 0 6%, transparent 24%)`,
        `repeating-linear-gradient(90deg, transparent 0 10px, ${p.glow}26 10px 12px, transparent 12px 24px)`,
        `linear-gradient(145deg, ${p.face}, ${p.base1} 52%, ${p.base2})`,
      ].join(",");
    case "carbon":
      return [
        `repeating-linear-gradient(45deg, ${p.edge}11 0 6px, transparent 6px 12px)`,
        `repeating-linear-gradient(-45deg, ${p.glow}12 0 6px, transparent 6px 12px)`,
        `linear-gradient(145deg, ${p.face}, ${p.base1} 55%, ${p.base2})`,
      ].join(",");
    case "holo":
      return [
        `radial-gradient(circle at 76% 18%, ${p.edge}88 0 8%, transparent 26%)`,
        `linear-gradient(120deg, ${p.glow}26, transparent 38%, ${p.edge}22 55%, transparent 72%)`,
        `linear-gradient(145deg, ${p.face}, ${p.base1} 50%, ${p.base2})`,
      ].join(",");
    case "plasma":
      return [
        `radial-gradient(circle at 50% 34%, ${p.glow}75 0 12%, transparent 32%)`,
        `repeating-radial-gradient(circle at 50% 50%, ${p.edge}16 0 3px, transparent 3px 11px)`,
        `linear-gradient(145deg, ${p.face}, ${p.base1} 50%, ${p.base2})`,
      ].join(",");
  }
}

function textureOverlay(texture: TexturePreset) {
  return {
    backgroundImage: textureBackground(texture),
    color: texture.palette.ink,
    boxShadow: `0 0 18px ${texture.palette.glow}55, inset 0 1px 0 ${texture.palette.edge}88`,
  } as CSSProperties;
}

function buildRollGroups(counts: Record<DieType, number>) {
  return DIE_ORDER.filter((type) => counts[type] > 0).map((type) => ({
    type,
    count: counts[type],
    values: Array.from({ length: counts[type] }, () => rollValue(DIE_META[type].sides)),
  }));
}

function summaryFromGroups(groups: RollGroup[]) {
  return groups.map((group) => `${group.count}${group.type}`).join(" + ");
}

function summaryFromCounts(counts: Record<DieType, number>) {
  return DIE_ORDER.filter((type) => counts[type] > 0).map((type) => `${counts[type]}${type}`).join(" + ");
}

// Disposition des dés sur le tapis 3D (coordonnées monde)
function buildSceneDice(groups: RollGroup[]): SceneDieData[] {
  const flat: Array<{ type: DieType; value: number }> = groups.flatMap((group) =>
    group.values.map((value) => ({ type: group.type, value })),
  );
  const visible = flat.slice(0, MAX_VISIBLE_SCENE_DICE);
  const count = visible.length;
  const columns = count <= 3 ? count : count <= 8 ? 4 : 4;
  const rows = Math.max(1, Math.ceil(count / columns));

  return visible.map((entry, index) => {
    const col = index % columns;
    const row = Math.floor(index / columns);
    const x = (col - (columns - 1) / 2) * 2.6 + randomBetween(-0.35, 0.35);
    const z = (row - (rows - 1) / 2) * 2.4 + randomBetween(-0.3, 0.3) + 0.4;
    return {
      id: `${entry.type}-${index}-${uid()}`,
      type: entry.type,
      value: entry.value,
      x,
      z,
      delay: randomBetween(0, 0.25),
      duration: randomBetween(1.45, 1.95),
      seed: Math.floor(Math.random() * 0xffffffff),
    } satisfies SceneDieData;
  });
}

// ─── audio ────────────────────────────────────────────────────────────────────
function ensureAudioContext(audioRef: MutableRefObject<AudioContext | null>) {
  if (typeof window === "undefined") return null;
  const AudioCtor = window.AudioContext;
  if (!AudioCtor) return null;
  if (!audioRef.current) audioRef.current = new AudioCtor();
  return audioRef.current;
}

function ensureNoiseBuffer(context: AudioContext, bufferRef: MutableRefObject<AudioBuffer | null>) {
  if (bufferRef.current) return bufferRef.current;
  const buffer = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
  bufferRef.current = buffer;
  return buffer;
}

function playDiceSound(
  audioRef: MutableRefObject<AudioContext | null>,
  noiseBufferRef: MutableRefObject<AudioBuffer | null>,
  totalDice: number,
  theme: ThemeMode,
  volume: number,
) {
  const context = ensureAudioContext(audioRef);
  if (!context) return;
  void context.resume();
  const buffer = ensureNoiseBuffer(context, noiseBufferRef);
  const now = context.currentTime;
  const v = Math.max(0, Math.min(1, volume));

  const whooshSource = context.createBufferSource();
  whooshSource.buffer = buffer;
  const whooshFilter = context.createBiquadFilter();
  whooshFilter.type = theme === "fantasy" ? "lowpass" : "bandpass";
  whooshFilter.frequency.setValueAtTime(theme === "fantasy" ? 820 : 1500, now);
  const whooshGain = context.createGain();
  whooshGain.gain.setValueAtTime(0.0001, now);
  whooshGain.gain.linearRampToValueAtTime(0.06 * v, now + 0.08);
  whooshGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.62);
  whooshSource.connect(whooshFilter);
  whooshFilter.connect(whooshGain);
  whooshGain.connect(context.destination);
  whooshSource.start(now);
  whooshSource.stop(now + 0.7);

  const startTap = context.createOscillator();
  startTap.type = "square";
  startTap.frequency.setValueAtTime(theme === "fantasy" ? 220 : 320, now + 0.04);
  startTap.frequency.exponentialRampToValueAtTime(80, now + 0.18);
  const startTapGain = context.createGain();
  startTapGain.gain.setValueAtTime(0.0001, now + 0.04);
  startTapGain.gain.exponentialRampToValueAtTime(0.07 * v, now + 0.05);
  startTapGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
  startTap.connect(startTapGain);
  startTapGain.connect(context.destination);
  startTap.start(now + 0.04);
  startTap.stop(now + 0.26);

  const impacts = Math.min(totalDice, 9);
  for (let i = 0; i < impacts; i += 1) {
    const impactAt = now + 0.5 + i * 0.08 + Math.random() * 0.06;
    const hitSource = context.createBufferSource();
    hitSource.buffer = buffer;
    const hitFilter = context.createBiquadFilter();
    hitFilter.type = theme === "fantasy" ? "lowpass" : "highpass";
    hitFilter.frequency.setValueAtTime(theme === "fantasy" ? 520 : 1080, impactAt);
    const hitGain = context.createGain();
    hitGain.gain.setValueAtTime(0.0001, impactAt);
    hitGain.gain.exponentialRampToValueAtTime(0.04 * v, impactAt + 0.006);
    hitGain.gain.exponentialRampToValueAtTime(0.0001, impactAt + 0.13);
    hitSource.connect(hitFilter);
    hitFilter.connect(hitGain);
    hitGain.connect(context.destination);
    hitSource.start(impactAt);
    hitSource.stop(impactAt + 0.14);

    const tone = context.createOscillator();
    tone.type = theme === "fantasy" ? "triangle" : "sawtooth";
    tone.frequency.setValueAtTime(theme === "fantasy" ? 170 + i * 18 : 320 + i * 22, impactAt);
    tone.frequency.exponentialRampToValueAtTime(theme === "fantasy" ? 88 : 180, impactAt + 0.18);
    const toneGain = context.createGain();
    toneGain.gain.setValueAtTime(0.0001, impactAt);
    toneGain.gain.exponentialRampToValueAtTime(theme === "fantasy" ? 0.04 : 0.028, impactAt + 0.01);
    toneGain.gain.exponentialRampToValueAtTime(0.0001, impactAt + 0.2);
    tone.connect(toneGain);
    toneGain.connect(context.destination);
    tone.start(impactAt);
    tone.stop(impactAt + 0.24);
  }
}

// ─── Mini-aperçus (formes clip-path texturées) ───────────────────────────────
const MINI_CLIP: Record<DieType, string | null> = {
  D4: "polygon(50% 5%, 97% 92%, 3% 92%)",
  D6: null,
  D8: "polygon(50% 2%, 98% 50%, 50% 98%, 2% 50%)",
  D12: "polygon(50% 2%, 97% 36%, 79% 97%, 21% 97%, 3% 36%)",
  D20: "polygon(26% 6%, 74% 6%, 99% 50%, 74% 94%, 26% 94%, 1% 50%)",
};

function MiniDiePreview({ type, texture }: { type: DieType; texture: TexturePreset }) {
  const clip = MINI_CLIP[type];
  return (
    <div
      className="mini-shape"
      style={{
        ...textureOverlay(texture),
        clipPath: clip ?? undefined,
        borderRadius: clip ? undefined : "16px",
      }}
    >
      <span>{DIE_META[type].sides}</span>
    </div>
  );
}

function StatCard({ label, value, tone = "" }: { label: string; value: string | number; tone?: string }) {
  return (
    <div className="stat-card">
      <span className="stat-card__label">{label}</span>
      <span className={`stat-card__value ${tone}`}>{value}</span>
    </div>
  );
}

// ─── App ──────────────────────────────────────────────────────────────────────
export default function App() {
  const stored = readStorage();
  const [theme, setTheme] = useState<ThemeMode>(stored.theme);
  const [textureId, setTextureId] = useState<string>(stored.textureId);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(stored.soundEnabled);
  const [volume, setVolume] = useState<number>(stored.volume);
  const [animSpeed, setAnimSpeed] = useState<number>(stored.animSpeed);
  const [counts, setCounts] = useState<Record<DieType, number>>({ D4: 0, D6: 0, D8: 0, D12: 0, D20: 0 });
  const [modifier, setModifier] = useState(0);
  const [rolling, setRolling] = useState(false);
  const [history, setHistory] = useState<RollEntry[]>([]);
  const [lastRoll, setLastRoll] = useState<RollEntry | null>(null);
  const [sceneDice, setSceneDice] = useState<SceneDieData[]>([]);
  const [warning, setWarning] = useState(false);
  const [rollId, setRollId] = useState(0);
  const [showSettings, setShowSettings] = useState(false);

  const audioRef = useRef<AudioContext | null>(null);
  const noiseBufferRef = useRef<AudioBuffer | null>(null);
  const rollTimeoutRef = useRef<number | null>(null);

  const availableTextures = useMemo(() => TEXTURES.filter((texture) => texture.theme === theme), [theme]);
  const selectedTexture = useMemo(
    () => availableTextures.find((texture) => texture.id === textureId) ?? availableTextures[0],
    [availableTextures, textureId],
  );

  const totalDice = useMemo(() => DIE_ORDER.reduce((acc, type) => acc + counts[type], 0), [counts]);

  const sessionStats = useMemo(() => {
    if (history.length === 0) {
      return { average: 0, highest: 0, lowest: 0, crits: 0, fumbles: 0 };
    }
    const totals = history.map((entry) => entry.total);
    let crits = 0;
    let fumbles = 0;
    history.forEach((entry) => {
      entry.groups.forEach((group) => {
        const max = DIE_META[group.type].sides;
        group.values.forEach((value) => {
          if (value === max) crits += 1;
          if (value === 1) fumbles += 1;
        });
      });
    });
    return {
      average: totals.reduce((acc, value) => acc + value, 0) / totals.length,
      highest: Math.max(...totals),
      lowest: Math.min(...totals),
      crits,
      fumbles,
    };
  }, [history]);

  useEffect(() => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ theme, textureId: selectedTexture.id, soundEnabled, volume, animSpeed }));
  }, [theme, selectedTexture.id, soundEnabled, volume, animSpeed]);

  useEffect(() => {
    document.title = "Le Lanceur de dés : critique sur un 20";
  }, []);

  useEffect(() => {
    if (!availableTextures.some((texture) => texture.id === textureId)) {
      setTextureId(availableTextures[0].id);
    }
  }, [availableTextures, textureId]);

  useEffect(() => {
    return () => {
      if (rollTimeoutRef.current) window.clearTimeout(rollTimeoutRef.current);
    };
  }, []);

  const adjustCount = (type: DieType, delta: number) => {
    setCounts((prev) => ({ ...prev, [type]: Math.max(0, Math.min(12, prev[type] + delta)) }));
  };

  const clearPool = () => {
    setCounts({ D4: 0, D6: 0, D8: 0, D12: 0, D20: 0 });
    setSceneDice([]);
    setLastRoll(null);
  };

  const applyPreset = (preset: DicePreset) => {
    setCounts(preset.counts);
  };

  const exportHistory = () => {
    const data = JSON.stringify(history, null, 2);
    const blob = new Blob([data], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `lancers-des-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const importHistory = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const data = JSON.parse(e.target?.result as string) as RollEntry[];
        if (Array.isArray(data)) {
          setHistory(data.slice(0, 100));
        }
      } catch {
        console.error("Erreur lors de l'import");
      }
    };
    reader.readAsText(file);
    event.target.value = "";
  };

  const performRoll = useCallback(() => {
    if (totalDice === 0 || rolling) {
      setWarning(true);
      window.setTimeout(() => setWarning(false), 420);
      return;
    }
    const groups = buildRollGroups(counts);
    const subtotal = groups.reduce((acc, group) => acc + sum(group.values), 0);
    const total = subtotal + modifier;
    const visibleDice = buildSceneDice(groups);
    const entry: RollEntry = {
      id: uid(),
      timestamp: Date.now(),
      theme,
      textureId: selectedTexture.id,
      groups,
      subtotal,
      modifier,
      total,
      hiddenCount: Math.max(0, groups.reduce((acc, group) => acc + group.values.length, 0) - visibleDice.length),
    };
    setRolling(true);
    setSceneDice(visibleDice);
    setRollId((value) => value + 1);

    if (soundEnabled) {
      playDiceSound(audioRef, noiseBufferRef, totalDice, theme, volume);
    }

    if (rollTimeoutRef.current) window.clearTimeout(rollTimeoutRef.current);
    rollTimeoutRef.current = window.setTimeout(() => {
      setRolling(false);
      setLastRoll(entry);
      setHistory((previous) => [entry, ...previous].slice(0, 24));
    }, 2350);
  }, [counts, modifier, rolling, selectedTexture.id, soundEnabled, theme, totalDice]);

  const handleKey = useCallback(
    (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;
      if (event.code === "Space" || event.code === "Enter" || event.code === "KeyR") {
        event.preventDefault();
        performRoll();
      }
    },
    [performRoll],
  );

  useEffect(() => {
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [handleKey]);

  return (
    <div className={`app-shell theme-${theme}`}>
      <div className="app-shell__ornament" />

      <div className="mx-auto flex min-h-screen w-full max-w-7xl flex-col gap-6 px-4 py-5 lg:px-6 lg:py-6">
        <header className="panel hero-panel">
          <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
            <div className="max-w-3xl">
              <div className="hero-eyebrow">Créateur : Geoffroy Streit (Hylst) · <span className="normal-case">Graphismes générés par IA</span></div>
              <h1 className="hero-title">Lanceur de dés 3D immersif</h1>
              <p className="hero-copy">
                Polyèdres réguliers rendus en WebGL temps réel : tétraèdre, cube, octaèdre, dodécaèdre et icosaèdre,
                avec matériaux physiques, lancers animés, bruitages et deux univers visuels — médiéval fantasy et science-fiction.
              </p>
            </div>

            <div className="flex min-w-[280px] flex-col gap-3">
              <div className="panel panel--inner">
                <div className="panel-label">Univers visuel</div>
                <div className="theme-switch">
                  <button className={`theme-switch__button ${theme === "fantasy" ? "is-active" : ""}`} onClick={() => setTheme("fantasy")}>
                    🛡️ Médiéval fantasy
                  </button>
                  <button className={`theme-switch__button ${theme === "scifi" ? "is-active" : ""}`} onClick={() => setTheme("scifi")}>
                    🚀 Science-fiction
                  </button>
                </div>
              </div>

              <div className="hero-chip-row">
                <div className="hero-chip">🎧 Bruitages {soundEnabled ? "activés" : "coupés"}</div>
                <div className="hero-chip">⚙️ Rendu WebGL · Three.js</div>
              </div>
            </div>
          </div>

          <div className="mt-6">
            <div className="panel-label">Textures des dés</div>
            <div className="texture-grid">
              {availableTextures.map((texture) => (
                <button
                  key={texture.id}
                  className={`texture-card ${selectedTexture.id === texture.id ? "is-selected" : ""}`}
                  onClick={() => setTextureId(texture.id)}
                >
                  <div className="texture-card__swatch" style={textureOverlay(texture)} />
                  <div className="texture-card__meta">
                    <div className="texture-card__title-row">
                      <strong>{texture.label}</strong>
                      <span>{texture.badge}</span>
                    </div>
                    <p>{texture.description}</p>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </header>

        <main className="grid flex-1 gap-6 lg:grid-cols-[1.6fr_1fr]">
          <section className="panel scene-panel">
            <div className="scene-panel__header">
              <div>
                <div className="panel-label">Tapis de dés virtuel 3D</div>
                <h2 className="scene-title">Zone de lancer</h2>
              </div>
              <div className="scene-status-row">
                <span className="scene-badge">Texture : {selectedTexture.label}</span>
                <span className="scene-badge">{theme === "fantasy" ? "Ambiance relique" : "Ambiance techno"}</span>
                <span className="scene-badge scene-badge--hint">Cliquez pour lancer</span>
              </div>
            </div>

            <div
              className={`roll-scene ${rolling ? "is-rolling" : ""} ${warning ? "is-warning" : ""}`}
              onClick={() => performRoll()}
              role="button"
              tabIndex={0}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  performRoll();
                }
              }}
            >
              <div className="mat-ambient" />

              <div className="dice-canvas-wrap">
                <DiceScene
                  dice={sceneDice}
                  palette={selectedTexture.palette}
                  pattern={selectedTexture.pattern}
                  rolling={rolling}
                  rollId={rollId}
                  matColors={MAT_COLORS[theme]}
                />
              </div>

              <div className="mat-center-mark">
                {rolling
                  ? "Lancer en cours…"
                  : sceneDice.length === 0
                  ? "Cliquez ici ou appuyez sur espace pour lancer"
                  : "Résultat stabilisé"}
              </div>

              {sceneDice.length === 0 && !rolling && (
                <div className="scene-empty">
                  <div className="scene-empty__title">Ajoutez des dés puis lancez-les sur le tapis</div>
                  <p>
                    Cliquez sur le tapis, appuyez sur <kbd>Espace</kbd>, <kbd>Entrée</kbd> ou <kbd>R</kbd> pour lancer la partie.
                  </p>
                </div>
              )}

              {rolling && <div className="motion-blur" />}
            </div>

            <div className="mt-5 grid gap-4 xl:grid-cols-[1.2fr_0.8fr]">
              <div className="panel panel--inner min-h-[230px]">
                <div className="panel-label">Dernier lancer</div>
                {lastRoll ? (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center gap-2 text-sm text-[color:var(--text-soft)]">
                      <span className="history-summary-chip">{summaryFromGroups(lastRoll.groups)}</span>
                      <span>·</span>
                      <span>{formatTime(lastRoll.timestamp)}</span>
                      <span>·</span>
                      <span>{lastRoll.theme === "fantasy" ? "Fantasy" : "Sci‑Fi"}</span>
                    </div>

                    {lastRoll.groups.map((group) => (
                      <div key={`${lastRoll.id}-${group.type}`} className="result-group">
                        <div className="result-group__head">
                          <span className="result-group__title">{group.type}</span>
                          <span className="text-xs text-[color:var(--text-soft)]">{group.count} dé(s)</span>
                        </div>
                        <div className="result-values">
                          {group.values.map((value, index) => {
                            const max = DIE_META[group.type].sides;
                            return (
                              <span
                                key={`${group.type}-${index}-${value}`}
                                className={`result-chip ${value === max ? "is-max" : value === 1 ? "is-min" : ""}`}
                              >
                                {value}
                              </span>
                            );
                          })}
                        </div>
                      </div>
                    ))}

                    {lastRoll.hiddenCount > 0 && (
                      <p className="text-sm text-[color:var(--text-soft)]">
                        + {lastRoll.hiddenCount} dé(s) supplémentaires calculés mais non affichés sur le tapis pour garder une scène lisible.
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="empty-card-state">Lancez une première poignée de dés pour afficher le détail des résultats ici.</div>
                )}
              </div>

              <div className="panel panel--inner min-h-[230px]">
                <div className="panel-label">Calcul total</div>
                <div className="total-box">
                  <span className="total-box__label">Sous-total des dés</span>
                  <span className="total-box__value">{lastRoll ? lastRoll.subtotal : 0}</span>
                </div>
                <div className="total-box total-box--small">
                  <span className="total-box__label">Modificateur</span>
                  <span className={`total-box__value ${modifier > 0 ? "text-emerald-300" : modifier < 0 ? "text-rose-300" : ""}`}>
                    {modifier > 0 ? `+${modifier}` : modifier}
                  </span>
                </div>
                <div className="total-box total-box--accent">
                  <span className="total-box__label">Total final</span>
                  <span className="total-box__value">{lastRoll ? lastRoll.total : modifier}</span>
                </div>
              </div>
            </div>
          </section>

          <section className="flex flex-col gap-6">
            <div className="panel">
              <div className="mb-4 flex items-center justify-between gap-3">
                <div>
                  <div className="panel-label">Contrôles</div>
                  <h2 className="section-title">Préparer le lancer</h2>
                </div>
                <div className="flex gap-2">
                  <button type="button" className="subtle-button" aria-label="Paramètres" onClick={() => setShowSettings((s) => !s)} title="Paramètres">
                    ⚙️
                  </button>
                  <button className="subtle-button" onClick={clearPool}>
                    Réinitialiser
                  </button>
                </div>
              </div>

              {showSettings && (
                <div className="mb-4 grid gap-3 rounded-xl border border-gray-700/50 bg-gray-800/40 p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-sm text-gray-300">🔊 Volume</span>
                    <input
                      type="range"
                      min="0"
                      max="1"
                      step="0.05"
                      value={volume}
                      onChange={(e) => setVolume(parseFloat(e.target.value))}
                      className="w-32 accent-purple-500"
                    />
                    <span className="w-10 text-right text-sm text-gray-400">{Math.round(volume * 100)}%</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-sm text-gray-300">⚡ Vitesse animation</span>
                    <input
                      type="range"
                      min="0.5"
                      max="2"
                      step="0.1"
                      value={animSpeed}
                      onChange={(e) => setAnimSpeed(parseFloat(e.target.value))}
                      className="w-32 accent-purple-500"
                    />
                    <span className="w-10 text-right text-sm text-gray-400">x{animSpeed.toFixed(1)}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-gray-700/50">
                    <button className="subtle-button text-xs" onClick={exportHistory}>📤 Exporter historique</button>
                    <label className="subtle-button text-xs cursor-pointer">
                      📥 Importer
                      <input type="file" accept=".json" onChange={importHistory} className="hidden" />
                    </label>
                  </div>
                </div>
              )}

              <div className="mb-4">
                <div className="panel-label">Préréglages</div>
                <div className="flex flex-wrap gap-2">
                  {PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      className="preset-btn"
                      onClick={() => applyPreset(preset)}
                      title={preset.name}
                    >
                      <span>{preset.icon}</span>
                      <span>{preset.name}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="dice-selector-grid">
                {DIE_ORDER.map((type) => (
                  <div key={type} className="die-picker-card">
                    <MiniDiePreview type={type} texture={selectedTexture} />
                    <div className="die-picker-card__meta">
                      <div className="die-picker-card__head">
                        <strong>{type}</strong>
                        <span>{DIE_META[type].flavor}</span>
                      </div>
                      <div className="die-picker-card__controls">
                        <button type="button" className="qty-button" aria-label={`Retirer un dé ${type}`} onClick={() => adjustCount(type, -1)}>−</button>
                        <span className="qty-display">{counts[type]}</span>
                        <button type="button" className="qty-button" aria-label={`Ajouter un dé ${type}`} onClick={() => adjustCount(type, 1)}>+</button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <div className="mt-5 grid gap-4 sm:grid-cols-2">
                <div className="panel panel--inner">
                  <div className="panel-label">Synthèse</div>
                  <div className="space-y-3 text-sm text-[color:var(--text-soft)]">
                    <div className="flex items-center justify-between">
                      <span>Dés en réserve</span>
                      <strong className="text-[color:var(--text-strong)]">{totalDice}</strong>
                    </div>
                    <div className="flex items-center justify-between">
                      <span>Composition</span>
                      <strong className="text-[color:var(--text-strong)]">{totalDice > 0 ? summaryFromCounts(counts) : "Aucun dé"}</strong>
                    </div>
                  </div>
                </div>

                <div className="panel panel--inner">
                  <div className="panel-label">Modificateur</div>
                  <div className="modifier-row">
                    <button type="button" className="qty-button" aria-label="Diminuer le modificateur" onClick={() => setModifier((value) => Math.max(-30, value - 1))}>−</button>
                    <span className="modifier-value">{modifier > 0 ? `+${modifier}` : modifier}</span>
                    <button type="button" className="qty-button" aria-label="Augmenter le modificateur" onClick={() => setModifier((value) => Math.min(30, value + 1))}>+</button>
                  </div>
                </div>
              </div>

              <div className="mt-5 flex flex-col gap-3">
                <button className={`roll-button ${warning ? "is-warning" : ""}`} onClick={() => performRoll()}>
                  {rolling ? "⟳ Les dés tournoient…" : "🎲 Lancer les dés"}
                </button>

                <div className="flex flex-wrap items-center gap-3">
                  <button className="subtle-button" onClick={() => setSoundEnabled((value) => !value)}>
                    {soundEnabled ? "🔊 Couper les bruitages" : "🔈 Activer les bruitages"}
                  </button>
                  <span className="text-sm text-[color:var(--text-soft)]">
                    {theme === "fantasy" ? "Résonance bois / métal / pierre" : "Impacts synthétiques et halo futuriste"}
                  </span>
                </div>

                <div className="quick-tips">
                  <span>Touches :</span>
                  <kbd>Espace</kbd>
                  <kbd>Entrée</kbd>
                  <kbd>R</kbd>
                  <span>ou cliquez sur le tapis</span>
                </div>
              </div>
            </div>

            <div className="panel">
              <div className="mb-4 flex items-start justify-between gap-3">
                <div>
                  <div className="panel-label">Historique</div>
                  <h2 className="section-title">Derniers lancers</h2>
                </div>
                {history.length > 0 && (
                  <button className="subtle-button" onClick={() => setHistory([])}>Vider</button>
                )}
              </div>

              {history.length === 0 ? (
                <div className="empty-card-state">Aucun lancer enregistré pour le moment.</div>
              ) : (
                <div className="history-list">
                  {history.map((entry, index) => (
                    <article key={entry.id} className={`history-card ${index === 0 ? "is-latest" : ""}`}>
                      <div className="history-card__head">
                        <div>
                          <div className="history-card__title">{summaryFromGroups(entry.groups)}</div>
                          <div className="history-card__meta">
                            {formatTime(entry.timestamp)} · {entry.theme === "fantasy" ? "Fantasy" : "Sci‑Fi"}
                          </div>
                        </div>
                        <div className="history-card__score">{entry.total}</div>
                      </div>
                      <div className="history-card__details">
                        {entry.groups.map((group) => (
                          <div key={`${entry.id}-${group.type}`} className="history-line">
                            <span>{group.type}</span>
                            <span>{group.values.join(", ")}</span>
                          </div>
                        ))}
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </div>

            <div className="panel">
              <div className="mb-4">
                <div className="panel-label">Session</div>
                <h2 className="section-title">Statistiques</h2>
              </div>
              <div className="stats-grid">
                <StatCard label="Lancers" value={history.length} />
                <StatCard label="Moyenne" value={history.length ? sessionStats.average.toFixed(1) : "0"} />
                <StatCard label="Plus haut" value={sessionStats.highest} tone="text-amber-300" />
                <StatCard label="Plus bas" value={sessionStats.lowest} tone="text-rose-300" />
                <StatCard label="Critiques" value={sessionStats.crits} tone="text-emerald-300" />
                <StatCard label="Échecs nat." value={sessionStats.fumbles} tone="text-cyan-300" />
              </div>
            </div>
          </section>
        </main>
      </div>
    </div>
  );
}
