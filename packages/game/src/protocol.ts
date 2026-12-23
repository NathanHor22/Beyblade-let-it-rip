import { parseBuild, type Build } from "./parts.ts";

/**
 * Wire format. The room server never looks inside messages.
 * Phone to screen arrives as `<seat digit><json>`, so a phone cannot pretend to be another seat.
 * Screen to phone is sent as `<seat digit or *><json>`.
 */

export const GAME_NAME = "Let It Rip";
export const SEATS = 4;
export const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ";
export const CODE_RE = /^[A-HJ-NP-Z]{4}$/;

export type PadMsg =
  | { t: "hello"; name: string; build: Build; ready: boolean; taught: boolean }
  | { t: "build"; build: Build }
  | { t: "ready"; v: boolean }
  | { t: "start" }
  | { t: "skip" }
  | { t: "aim"; a: number }
  | { t: "rip"; p: number }
  | { t: "i"; x: number; y: number; n: number }
  | { t: "dash"; x: number; y: number }
  | { t: "sp" }
  | { t: "sig"; d: unknown };

export type Phase = "lobby" | "countdown" | "fight" | "roundEnd" | "matchEnd";

export type LessonStep = "rip" | "steer" | "dash" | "special" | "points";
/** The lesson in order: how often each move has to be done, the longest anyone waits, and the pause afterwards. */
export const LESSON: Record<LessonStep, { need: number; secs: number; rest: number }> = {
  rip: { need: 1, secs: 10, rest: 1.6 },
  steer: { need: 3, secs: 30, rest: 1.2 },
  dash: { need: 2, secs: 20, rest: 1.4 },
  special: { need: 1, secs: 20, rest: 3.4 },
  points: { need: 0, secs: 12, rest: 0 },
};

export interface SeatView {
  name: string;
  score: number;
  ready: boolean;
  bot: boolean;
  out: boolean;
  /** Points won in the round being played, or the one just finished. */
  gain: number;
}

export type HostMsg =
  | { t: "state"; phase: Phase; round: number; rounds: number; lesson: { step: LessonStep; got: number[] } | null; seats: (SeatView | null)[]; leader: number; calm: boolean }
  | { t: "go"; ms: number }
  /** Ten times a second: spin 0..1, meter 0..1, active special, echoed input number. */
  | { t: "fb"; s: number[]; m: number[]; a: number[]; n: number[] }
  | { t: "ev"; k: "hit" | "hurt" | "wall" | "dash" | "ready" | "special" | "out" | "win" | "good"; p?: number }
  | { t: "sig"; d: unknown };

/** Messages the room server itself sends. */
export type RoomMsg =
  | { t: "joined"; seat: number }
  | { t: "full" }
  | { t: "noroom" }
  | { t: "host"; on: boolean }
  | { t: "pad"; seat: number; on: boolean };

const num = (v: unknown, lo: number, hi: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : 0);

export const cleanName = (v: unknown) =>
  (typeof v === "string" ? v : "").replace(/[^\p{L}\p{N} '._-]/gu, "").replace(/\s+/g, " ").trim().slice(0, 14);

/** Phones are untrusted: anything malformed becomes null, anything out of range is clamped. */
export function parsePad(text: string): PadMsg | null {
  let m: Record<string, unknown>;
  try {
    m = JSON.parse(text);
  } catch {
    return null;
  }
  if (!m || typeof m !== "object") return null;
  switch (m.t) {
    case "hello":
      return { t: "hello", name: cleanName(m.name), build: parseBuild(m.build), ready: m.ready === true, taught: m.taught === true };
    case "build":
      return { t: "build", build: parseBuild(m.build) };
    case "ready":
      return { t: "ready", v: m.v === true };
    case "start":
      return { t: "start" };
    case "skip":
      return { t: "skip" };
    case "aim":
      return { t: "aim", a: num(m.a, -0.9, 0.9) };
    case "rip":
      return { t: "rip", p: num(m.p, 0, 1) };
    case "i":
      return { t: "i", x: num(m.x, -1, 1), y: num(m.y, -1, 1), n: num(m.n, 0, 1e9) };
    case "dash":
      return { t: "dash", x: num(m.x, -1, 1), y: num(m.y, -1, 1) };
    case "sp":
      return { t: "sp" };
    case "sig":
      return { t: "sig", d: m.d };
    default:
      return null;
  }
}

export const NAMES = ["Rust Bucket", "Gravel", "Anvil", "Scrapyard", "Iron Mike", "Dynamo", "Knuckles", "Diesel", "Old Smoke", "Sledge", "Bolts", "Grinder", "Tin Tooth", "Wrecker", "Hex Nut", "Pistonne", "Crankcase", "Slag", "Big End"];
