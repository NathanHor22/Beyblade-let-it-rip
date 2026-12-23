import { DISCS, ELEMENTS, RINGS, TIPS, type Build } from "./parts.ts";

/** Combat only: no drawing, no networking, same result every time for the same inputs. */

export const STEP = 1 / 120;
export const ARENA = 8.5;
export const BLADE = 1;
export const MAX_SPIN = 1000;
export const OVERTIME = 40;
/** How many times faster spin drains once overtime starts. */
export const OVERTIME_DRAIN = 4;
export const GAPS = [Math.PI / 2, Math.PI / 2 + (Math.PI * 2) / 3, Math.PI / 2 + (Math.PI * 4) / 3];
export const GAP_HALF = 0.25;
const TOP_SPEED = 13;
/** Spin removed by a clean hit at top speed. */
const HIT = 11.5;
/** A hit this hard finishes a blade that is nearly out of spin. */
const HEAVY = 10;

export type Finish = "spinout" | "ringout" | "burst";

export type SimEvent =
  | { k: "launch"; id: number; power: number; x: number; y: number }
  | { k: "land"; id: number; x: number; y: number }
  | { k: "hit"; a: number; b: number; x: number; y: number; nx: number; ny: number; power: number; steal: number }
  | { k: "wall"; id: number; x: number; y: number; nx: number; ny: number; power: number }
  | { k: "dash"; id: number; x: number; y: number; dx: number; dy: number }
  | { k: "special"; id: number }
  | { k: "burnout"; id: number }
  | { k: "ready"; id: number }
  | { k: "burn" | "chill"; id: number }
  | { k: "out"; id: number; by: number; how: Finish; x: number; y: number; vx: number; vy: number }
  | { k: "overtime" };

export interface Blade {
  id: number;
  build: Build;
  x: number;
  y: number;
  vx: number;
  vy: number;
  spin: number;
  meter: number;
  /** 0 fresh, 1 wrecked. Only ever goes up. */
  wear: number;
  sx: number;
  sy: number;
  alive: boolean;
  launched: boolean;
  exiting: boolean;
  air: number;
  special: number;
  burnout: number;
  burn: number;
  burnBy: number;
  chill: number;
  dashTime: number;
  dashWait: number;
  foe: number;
  foeTime: number;
  how: Finish | null;
}

export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const angleGap = (a: number, b: number) => {
  let d = (a - b) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
};

/** Index of the wall gap at this angle, or -1 for solid wall. */
export const gapAt = (angle: number, half = GAP_HALF) => GAPS.findIndex((g) => Math.abs(angleGap(angle, g)) < half);

export const seatAngle = (seat: number) => [(-3 * Math.PI) / 4, -Math.PI / 4, (3 * Math.PI) / 4, Math.PI / 4][seat];

export class Sim {
  time = 0;
  blades: Blade[] = [];
  events: SimEvent[] = [];
  overtime = false;
  /** For the lesson: blades keep their spin and cannot be knocked out. */
  safe = false;
  private rand: () => number;
  private contact = new Map<number, number>();

  constructor(entries: { id: number; build: Build }[], seed = 1) {
    this.rand = rng(seed);
    for (const { id, build } of entries) {
      const a = seatAngle(id);
      this.blades.push({
        id, build, x: Math.cos(a) * ARENA * 0.74, y: Math.sin(a) * ARENA * 0.74, vx: 0, vy: 0, spin: 0, meter: 20, wear: 0, sx: 0, sy: 0,
        alive: true, launched: false, exiting: false, air: 0, special: 0, burnout: 0, burn: 0, burnBy: -1, chill: 0,
        dashTime: 0, dashWait: 0, foe: -1, foeTime: 0, how: null,
      });
    }
  }

  get(id: number) {
    return this.blades.find((b) => b.id === id);
  }

  get living() {
    return this.blades.filter((b) => b.alive);
  }

  /** `power` 0..1 from the rip, `aim` radians either side of the centre line. */
  launch(id: number, power: number, aim: number) {
    const b = this.get(id);
    if (!b || b.launched) return;
    const p = Math.min(1, Math.max(0, power));
    const a = Math.atan2(-b.y, -b.x) + Math.min(0.9, Math.max(-0.9, aim));
    b.launched = true;
    b.spin = 600 + 400 * p;
    b.air = 0.34;
    b.vx = Math.cos(a) * (6 + 7 * p);
    b.vy = Math.sin(a) * (6 + 7 * p);
    this.events.push({ k: "launch", id, power: p, x: b.x, y: b.y });
  }

  steer(id: number, x: number, y: number) {
    const b = this.get(id);
    if (!b) return;
    const l = Math.hypot(x, y);
    const s = l > 1 ? 1 / l : 1;
    b.sx = x * s;
    b.sy = y * s;
  }

  dash(id: number, dx: number, dy: number): boolean {
    const b = this.get(id);
    if (!b || !b.alive || !b.launched || b.air > 0 || b.exiting || b.dashWait > 0) return false;
    const cost = b.build.element === "wind" ? 25 : 40;
    if (b.spin < cost + 30) return false;
    let l = Math.hypot(dx, dy);
    if (l < 0.1) {
      dx = b.vx;
      dy = b.vy;
      l = Math.hypot(dx, dy) || 1;
    }
    const kick = 11 * TIPS[b.build.tip].dash;
    b.vx = b.vx * 0.35 + (dx / l) * kick;
    b.vy = b.vy * 0.35 + (dy / l) * kick;
    b.spin -= cost;
    b.dashTime = 0.38;
    b.dashWait = 0.75;
    this.events.push({ k: "dash", id, x: b.x, y: b.y, dx: dx / l, dy: dy / l });
    return true;
  }

  special(id: number): boolean {
    const b = this.get(id);
    if (!b || !b.alive || !b.launched || b.air > 0 || b.exiting || b.meter < 100 || b.special > 0) return false;
    b.meter = 0;
    b.special = b.build.core === "wild" ? 5 : 4;
    if (b.build.core === "overdrive") b.spin = Math.min(MAX_SPIN + 50, b.spin + 50);
    this.events.push({ k: "special", id });
    return true;
  }

  step() {
    const dt = STEP;
    this.time += dt;
    if (this.safe) for (const b of this.blades) if (b.launched) b.spin = Math.max(b.spin, 640);
    if (!this.overtime && !this.safe && this.time > OVERTIME) {
      this.overtime = true;
      this.events.push({ k: "overtime" });
    }
    for (const b of this.blades) if (b.alive && b.launched) this.move(b, dt);
    for (let i = 0; i < this.blades.length; i++) {
      for (let j = i + 1; j < this.blades.length; j++) this.collide(this.blades[i], this.blades[j]);
    }
    for (const b of this.blades) {
      if (!b.alive || !b.launched || b.spin > 0) continue;
      // The last blade standing has already won, so it cannot also run out.
      if (this.blades.length > 1 && this.living.length === 1) b.spin = 1;
      else this.finish(b, "spinout");
    }
  }

  private move(b: Blade, dt: number) {
    const tip = TIPS[b.build.tip];
    const disc = DISCS[b.build.disc];
    const ring = RINGS[b.build.ring];
    const wild = b.special > 0 && b.build.core === "wild";
    const over = b.special > 0 && b.build.core === "overdrive";

    b.foeTime = Math.max(0, b.foeTime - dt);
    b.dashTime = Math.max(0, b.dashTime - dt);
    b.dashWait = Math.max(0, b.dashWait - dt);
    b.burnout = Math.max(0, b.burnout - dt);
    b.chill = Math.max(0, b.chill - dt);

    if (b.air > 0) {
      b.air -= dt;
      b.x += b.vx * dt * 0.7;
      b.y += b.vy * dt * 0.7;
      if (b.air <= 0) this.events.push({ k: "land", id: b.id, x: b.x, y: b.y });
      return;
    }

    if (b.special > 0) {
      b.special = Math.max(0, b.special - dt);
      if (b.special === 0 && b.build.core === "overdrive") {
        b.burnout = 3;
        this.events.push({ k: "burnout", id: b.id });
      }
    } else if (b.meter < 100) {
      b.meter = Math.min(100, b.meter + 5 * dt * (b.build.element === "lightning" ? 1.5 : 1));
      if (b.meter >= 100) this.events.push({ k: "ready", id: b.id });
    }

    const push = Math.hypot(b.sx, b.sy);
    const late = this.overtime ? OVERTIME_DRAIN : 1;
    b.spin -= (6 * tip.decay + 3 * push * push) * late * dt;
    if (wild) b.spin -= 8 * dt;
    if (b.burn > 0) {
      b.burn = Math.max(0, b.burn - dt);
      b.spin -= 3 * dt;
    }

    if (!b.exiting) {
      const spinGrip = 0.6 + 0.4 * Math.min(1, b.spin / MAX_SPIN);
      let steer = 36 * disc.accel * tip.grip * spinGrip;
      if (wild) steer *= 0.4;
      if (b.burnout > 0) steer *= 0.5;
      if (b.chill > 0) steer *= 0.7;
      b.vx += b.sx * steer * dt;
      b.vy += b.sy * steer * dt;
      // The bowl pulls inwards, and spin makes the blade curl around it.
      b.vx += (-b.x * 1.55 - b.y * 0.16 * b.build.dir) * dt;
      b.vy += (-b.y * 1.55 + b.x * 0.16 * b.build.dir) * dt;
      if (b.spin < 260) {
        const w = (1 - b.spin / 260) * 26;
        b.vx += (this.rand() - 0.5) * w * dt * 4;
        b.vy += (this.rand() - 0.5) * w * dt * 4;
      }
      const drag = Math.exp(-0.95 * tip.grip * dt);
      b.vx *= drag;
      b.vy *= drag;
      const top = TOP_SPEED * tip.speed * ring.speed * (over ? 1.28 : 1) * (wild ? 1.45 : 1) * (b.dashTime > 0 ? 1.75 : 1) * (0.72 + 0.28 * Math.min(1, b.spin / 700));
      const speed = Math.hypot(b.vx, b.vy) || 1e-6;
      if (speed > top) {
        const s = (top + (speed - top) * Math.exp(-6 * dt)) / speed;
        b.vx *= s;
        b.vy *= s;
      } else if (wild && speed < 13) {
        const s = Math.min(13, speed + 60 * dt) / speed;
        b.vx *= s;
        b.vy *= s;
      }
    }
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    this.wall(b, wild);
  }

  private wall(b: Blade, wild: boolean) {
    const r = Math.hypot(b.x, b.y);
    if (r < ARENA - BLADE) {
      b.exiting = false;
      return;
    }
    const nx = b.x / r;
    const ny = b.y / r;
    const vr = b.vx * nx + b.vy * ny;
    if (b.exiting) {
      if (vr < 9) {
        b.vx += nx * (9 - vr);
        b.vy += ny * (9 - vr);
      }
      if (r > ARENA + 1.3) this.finish(b, "ringout");
      return;
    }
    if (vr <= 0) return;
    const gap = gapAt(Math.atan2(b.y, b.x), GAP_HALF - 0.05);
    // Healthy blades hold the edge. Weak ones get thrown clean through.
    if (gap >= 0 && !wild && !this.safe && vr > 5.5 + 12.5 * Math.min(1, b.spin / MAX_SPIN)) {
      b.exiting = true;
      return;
    }
    const lip = gap >= 0;
    const bounce = wild ? 1.12 : lip ? 0.4 : 0.72;
    b.vx -= nx * vr * (1 + bounce);
    b.vy -= ny * vr * (1 + bounce);
    b.x = nx * (ARENA - BLADE);
    b.y = ny * (ARENA - BLADE);
    if (!wild && !lip) b.spin -= Math.max(0, vr - 6) * 0.7;
    if (vr > 2.5) this.events.push({ k: "wall", id: b.id, x: nx * ARENA, y: ny * ARENA, nx: -nx, ny: -ny, power: Math.min(1, vr / 18) });
  }

  private collide(a: Blade, b: Blade) {
    if (!a.alive || !b.alive || !a.launched || !b.launched || a.air > 0 || b.air > 0) return;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const d = Math.hypot(dx, dy) || 1e-6;
    if (d >= BLADE * 2) return;
    const nx = dx / d;
    const ny = dy / d;
    const ma = DISCS[a.build.disc].mass;
    const mb = DISCS[b.build.disc].mass;
    const overlap = BLADE * 2 - d;
    a.x -= nx * overlap * (mb / (ma + mb));
    a.y -= ny * overlap * (mb / (ma + mb));
    b.x += nx * overlap * (ma / (ma + mb));
    b.y += ny * overlap * (ma / (ma + mb));

    const ain = Math.max(0, a.vx * nx + a.vy * ny);
    const bin = Math.max(0, -(b.vx * nx + b.vy * ny));
    const closing = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
    if (closing <= 0) return;

    const ra = RINGS[a.build.ring];
    const rb = RINGS[b.build.ring];
    const j = (closing * (1 + (ra.bounce + rb.bounce) / 2)) / (1 / ma + 1 / mb);
    a.vx -= (nx * j) / ma;
    a.vy -= (ny * j) / ma;
    b.vx += (nx * j) / mb;
    b.vy += (ny * j) / mb;

    const key = a.id * 8 + b.id;
    if ((this.contact.get(key) ?? -1) > this.time) return;
    this.contact.set(key, this.time + 0.12);

    const same = a.build.dir === b.build.dir;
    const strike = (from: Blade, to: Blade, speed: number) => {
      const fr = RINGS[from.build.ring];
      const force = speed / TOP_SPEED;
      let hurt = (HIT * force * (0.85 + 0.15 * DISCS[from.build.disc].mass) + 2) * fr.attack * RINGS[to.build.ring].guard * (same ? 1.12 : 0.88);
      if (from.special > 0 && from.build.core === "wild") hurt *= 2;
      if (from.special > 0 && from.build.core === "overdrive") hurt *= 1.15;
      if (from.dashTime > 0) hurt *= 1.2;
      return hurt;
    };
    const toB = strike(a, b, ain);
    const toA = strike(b, a, bin);
    this.shove(a, b, nx, ny, ain, mb);
    this.shove(b, a, -nx, -ny, bin, ma);
    // Rims grab each other and throw both blades sideways.
    const kick = (same ? 2.6 : 1.1) * Math.min(1, closing / 14);
    a.vx -= -ny * kick * a.build.dir;
    a.vy -= nx * kick * a.build.dir;
    b.vx += -ny * kick * b.build.dir;
    b.vy += nx * kick * b.build.dir;

    const steal = this.wound(a, b, toB, ain) + this.wound(b, a, toA, bin);
    if (!same) {
      const flow = (a.spin - b.spin) * 0.035;
      a.spin -= flow;
      b.spin += flow;
    }
    const power = Math.min(1, Math.max(toA, toB) / 22);
    this.events.push({ k: "hit", a: a.id, b: b.id, x: a.x + nx * BLADE, y: a.y + ny * BLADE, nx, ny, power, steal });
    // The heavier wound resolves first so a trade cannot burst both blades.
    const order: [Blade, Blade, number][] = toB >= toA ? [[a, b, toB], [b, a, toA]] : [[b, a, toA], [a, b, toB]];
    for (const [from, to, hurt] of order) {
      if (from.alive && ((to.spin < 120 && hurt > HEAVY) || to.spin <= 0)) this.finish(to, hurt > HEAVY ? "burst" : "spinout");
    }
    for (const x of [a, b]) if (x.alive && x.spin <= 0 && !(a.alive && b.alive)) x.spin = 12;
  }

  private shove(from: Blade, to: Blade, nx: number, ny: number, speed: number, mass: number) {
    const k = (6.5 * (speed / TOP_SPEED) * RINGS[from.build.ring].knock) / mass;
    to.vx += nx * k;
    to.vy += ny * k;
  }

  private wound(from: Blade, to: Blade, hurt: number, speed: number): number {
    const ring = RINGS[from.build.ring];
    to.spin -= hurt;
    from.spin -= 3 * ring.recoil * (speed / TOP_SPEED);
    to.wear = Math.min(1, to.wear + hurt / 640);
    from.wear = Math.min(1, from.wear + hurt / 2400);
    to.foe = from.id;
    to.foeTime = 3;
    const charge = (b: Blade, n: number) => {
      if (b.special > 0 || b.meter >= 100) return;
      b.meter = Math.min(100, b.meter + n * (b.build.element === "lightning" ? 1.5 : 1));
      if (b.meter >= 100) this.events.push({ k: "ready", id: b.id });
    };
    charge(from, hurt * 0.3 * ring.meter);
    charge(to, hurt * 0.18);
    if (hurt > HEAVY && from.build.element === "fire") {
      if (to.burn <= 0) this.events.push({ k: "burn", id: to.id });
      to.burn = 3;
      to.burnBy = from.id;
    }
    if (hurt > HEAVY && from.build.element === "frost") {
      if (to.chill <= 0) this.events.push({ k: "chill", id: to.id });
      to.chill = 1.3;
    }
    if (from.special > 0 && from.build.core === "leech") {
      const got = Math.max(0, Math.min(hurt * (from.build.dir === to.build.dir ? 0.75 : 0.95), MAX_SPIN - from.spin));
      from.spin += got;
      return got;
    }
    return 0;
  }

  private finish(b: Blade, how: Finish) {
    if (!b.alive || this.safe) return;
    b.alive = false;
    b.how = how;
    b.spin = 0;
    const by = b.foeTime > 0 && this.get(b.foe) ? b.foe : how === "spinout" && b.burn > 0 ? b.burnBy : -1;
    this.events.push({ k: "out", id: b.id, by, how, x: b.x, y: b.y, vx: b.vx, vy: b.vy });
  }
}

export const elementOf = (b: Blade) => ELEMENTS[b.build.element];
