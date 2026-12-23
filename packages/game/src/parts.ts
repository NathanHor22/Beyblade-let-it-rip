/** Every selectable part and the numbers behind it. Tuned with `pnpm balance`. */

export type CoreId = "leech" | "overdrive" | "wild";
export type RingId = "fang" | "hammer" | "saw" | "shell";
export type DiscId = "feather" | "balanced" | "heavy";
export type TipId = "flat" | "needle" | "ball" | "rush";
export type ElementId = "fire" | "wind" | "lightning" | "frost";

export interface Build {
  core: CoreId;
  ring: RingId;
  disc: DiscId;
  tip: TipId;
  element: ElementId;
  /** 1 spins anticlockwise seen from above, -1 clockwise. */
  dir: 1 | -1;
}

interface Info {
  name: string;
  line: string;
}

export const CORES: Record<CoreId, Info & { seconds: number }> = {
  leech: { name: "Leech", line: "For 4 seconds your hits steal their spin", seconds: 4 },
  overdrive: { name: "Overdrive", line: "Gain spin and speed, then burn out for 3 seconds", seconds: 4 },
  wild: { name: "Wild", line: "Slam off everything for double damage. Burns your spin", seconds: 5 },
};

export interface RingStats {
  attack: number;
  recoil: number;
  knock: number;
  guard: number;
  meter: number;
  speed: number;
  bounce: number;
}

export const RINGS: Record<RingId, Info & RingStats> = {
  fang: { name: "Fang", line: "Hits hardest, hurts you too", attack: 1.17, recoil: 1.75, knock: 1, guard: 1, meter: 1, speed: 1, bounce: 0.9 },
  hammer: { name: "Hammer", line: "Sends rivals flying, but slow", attack: 1, recoil: 1, knock: 1.4, guard: 0.95, meter: 0.95, speed: 0.94, bounce: 0.85 },
  saw: { name: "Saw", line: "Fast small cuts, charges your special", attack: 1.04, recoil: 0.45, knock: 0.85, guard: 0.96, meter: 1.5, speed: 1.04, bounce: 0.75 },
  shell: { name: "Shell", line: "Shrugs off hits and bounces them away", attack: 0.8, recoil: 0.45, knock: 1.05, guard: 0.79, meter: 1, speed: 0.99, bounce: 1.15 },
};

export const DISCS: Record<DiscId, Info & { mass: number; accel: number }> = {
  feather: { name: "Feather", line: "Quick off the mark, easy to throw out", mass: 0.88, accel: 1.17 },
  balanced: { name: "Balanced", line: "Does everything well", mass: 1, accel: 1 },
  heavy: { name: "Heavy", line: "Hard to move, slow to start", mass: 1.11, accel: 0.88 },
};

export const TIPS: Record<TipId, Info & { speed: number; decay: number; grip: number; dash: number }> = {
  flat: { name: "Flat", line: "Fastest, loses spin sooner", speed: 1.19, decay: 1.1, grip: 1.1, dash: 1.05 },
  needle: { name: "Needle", line: "Lasts longest, turns wide", speed: 0.93, decay: 0.64, grip: 0.92, dash: 0.95 },
  ball: { name: "Ball", line: "Best control", speed: 1, decay: 1, grip: 1.05, dash: 1 },
  rush: { name: "Rush", line: "Biggest dash, slides a lot", speed: 1.05, decay: 0.95, grip: 1.03, dash: 1.4 },
};

export const ELEMENTS: Record<ElementId, Info & { color: string; hot: string }> = {
  fire: { name: "Fire", line: "Big hits leave a burn", color: "#ff6a1c", hot: "#ffd9a0" },
  wind: { name: "Wind", line: "Dashes cost less spin", color: "#9fd6cf", hot: "#f1fffc" },
  lightning: { name: "Lightning", line: "Special charges faster", color: "#9d7bff", hot: "#efe6ff" },
  frost: { name: "Frost", line: "Big hits make rivals sluggish", color: "#7cc6ff", hot: "#eaf7ff" },
};

/**
 * In the pit, colour only ever says who. These four stay apart from each other and from the silver-blue floor,
 * for colour-blind players too. `hex` paints the 3D blade, `ui` is light and text on black, `plate` is painted
 * metal on a page and `mark` is lettering on it.
 */
export const PLAYER_COLORS = [
  { name: "Red", hex: "#d2120a", ui: "#ff4a36", plate: "#c4211a", mark: "#fff3e2" },
  { name: "Yellow", hex: "#ffb400", ui: "#ffcc20", plate: "#f0b41c", mark: "#17120e" },
  { name: "Green", hex: "#0cb060", ui: "#2ee08d", plate: "#22b371", mark: "#06140d" },
  { name: "Purple", hex: "#6a1fd0", ui: "#ad78ff", plate: "#7836c8", mark: "#fbf4ff" },
] as const;

export const STARTERS: { name: string; line: string; build: Build }[] = [
  { name: "Maniac", line: "Wild brawler", build: { core: "wild", ring: "hammer", disc: "heavy", tip: "flat", element: "fire", dir: 1 } },
  { name: "Rocket", line: "Fast striker", build: { core: "overdrive", ring: "fang", disc: "feather", tip: "rush", element: "wind", dir: 1 } },
  { name: "Vampire", line: "Spin thief", build: { core: "leech", ring: "saw", disc: "balanced", tip: "ball", element: "frost", dir: -1 } },
  { name: "Bunker", line: "Tough tank", build: { core: "overdrive", ring: "shell", disc: "heavy", tip: "needle", element: "lightning", dir: -1 } },
];

const pick = <T extends string>(table: Record<T, unknown>, value: unknown, fallback: T): T =>
  typeof value === "string" && Object.hasOwn(table, value) ? (value as T) : fallback;

/** Turns anything a phone sends into a legal build. */
export function parseBuild(raw: unknown): Build {
  const b = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const d = STARTERS[0].build;
  return {
    core: pick(CORES, b.core, d.core),
    ring: pick(RINGS, b.ring, d.ring),
    disc: pick(DISCS, b.disc, d.disc),
    tip: pick(TIPS, b.tip, d.tip),
    element: pick(ELEMENTS, b.element, d.element),
    dir: b.dir === -1 ? -1 : 1,
  };
}

export function randomBuild(rand: () => number): Build {
  const any = <T extends string>(t: Record<T, unknown>) => {
    const k = Object.keys(t) as T[];
    return k[Math.floor(rand() * k.length)];
  };
  return { core: any(CORES), ring: any(RINGS), disc: any(DISCS), tip: any(TIPS), element: any(ELEMENTS), dir: rand() < 0.5 ? 1 : -1 };
}
