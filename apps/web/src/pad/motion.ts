/** Turns raw phone sensors into steering, jabs, twists and rips. No browser objects, so it can be tested. */

export type V3 = [number, number, number];

export interface Sample {
  /** Milliseconds. */
  t: number;
  /** Acceleration with gravity, as the browser gives it. */
  g: V3;
  /** Acceleration without gravity, when the phone provides it. */
  a: V3 | null;
  /** Rotation in degrees per second: alpha, beta, gamma as the browser gives them. */
  r: V3 | null;
}

export type Gesture = { k: "jab"; x: number; y: number } | { k: "twist" } | { k: "yank"; force: number };

const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const scale = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const len = (a: V3) => Math.hypot(...a);
const unit = (a: V3): V3 => scale(a, 1 / (len(a) || 1));
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const DEG = Math.PI / 180;
const DEAD = 4 * DEG;
const FULL = 25 * DEG;
const YANK = 11;
const FREEZE = 180;
const REST = 500;

export class MotionReader {
  /** -1..1, right and up on the big screen. */
  x = 0;
  y = 0;
  /** Which way is up, seen from the phone. */
  up: V3 = [0, 0.5, 0.86];
  /** Hardest yank this player has managed, in m/s². Makes strong and gentle players equal. */
  best = 26;
  private sign: 1 | -1;
  /** iPhones report rotation about x, y, z. The standard says z, x, y. */
  private xyz: boolean;
  private flipped = 0;
  private doubt = [0, 0];
  private neutral: V3 = [0, 0.5, 0.86];
  private right: V3 = [1, 0, 0];
  private ahead: V3 = [0, 1, 0];
  private last = 0;
  private hold = 0;
  private rest = 0;
  private turned = 0;
  private turnRest = 0;
  private peak = 0;
  private peakUntil = 0;
  private fresh = true;
  private prev: V3 = [0, 0, 1];
  /** While true, a hard pull in any direction is a rip instead of a dash. */
  ripping = false;

  constructor(iPhone = false) {
    this.sign = iPhone ? -1 : 1;
    this.xyz = iPhone;
  }

  /**
   * Takes however the phone is being held right now as "level". `angle` is the screen's rotation, kept
   * until the next call, so a screen that flips mid-fight does not swap the controls around.
   */
  centre(angle = 0) {
    this.neutral = this.up;
    const edge: V3 = [Math.cos(angle * DEG), -Math.sin(angle * DEG), 0];
    // Right is the edge at the player's right hand, flattened. Ahead is away from the player.
    this.right = unit(add(edge, scale(this.up, -dot(edge, this.up))));
    this.ahead = cross(this.up, this.right);
    this.x = this.y = 0;
  }

  feed(s: Sample): Gesture | null {
    const dt = clamp((s.t - this.last) / 1000, 0.001, 0.1);
    this.last = s.t;
    const total = scale(s.g, this.sign);
    this.checkSign(total, dt);

    let moved: V3;
    let up: V3;
    if (s.a) {
      moved = scale(s.a, this.sign);
      up = unit(add(total, scale(moved, -1)));
    } else {
      // No split from the phone: treat the slow part as gravity.
      const k = this.fresh ? 1 : 1 - Math.exp(-dt / (Math.abs(len(total) - 9.81) > 3 ? 0.9 : 0.08));
      up = unit(add(scale(this.up, 1 - k), scale(unit(total), k)));
      moved = add(total, scale(up, -9.81));
    }

    let yaw = 0;
    if (s.r) {
      const [p, q, w] = s.r;
      const asXyz: V3 = [p, q, w];
      const asSpec: V3 = [q, w, p];
      if (s.a && !this.fresh) this.checkAxes(asXyz, asSpec, up, dt);
      yaw = dot(this.xyz ? asXyz : asSpec, up);
    }
    // Without help from the phone, `up` has already been smoothed above.
    const smooth = this.fresh || !s.a ? 1 : 1 - Math.exp(-dt / 0.035);
    this.up = unit(add(scale(this.up, 1 - smooth), scale(up, smooth)));
    if (this.fresh) this.centre();
    this.fresh = false;

    if (s.t > this.hold) {
      this.x = this.curve(-Math.asin(clamp(dot(this.up, this.right), -1, 1)));
      this.y = this.curve(-Math.asin(clamp(dot(this.up, this.ahead) - dot(this.neutral, this.ahead), -1, 1)));
      const l = Math.hypot(this.x, this.y);
      if (l > 1) {
        this.x /= l;
        this.y /= l;
      }
    }
    return this.gesture(s.t, moved, yaw, dt);
  }

  private gesture(t: number, moved: V3, yaw: number, dt: number): Gesture | null {
    // A twist turns the phone like a dial while it stays level, which steering never does.
    this.turned = Math.abs(yaw) > 170 && Math.sign(yaw) * this.turned >= 0 ? this.turned + yaw * dt : 0;
    if (Math.abs(this.turned) > 32 && Math.abs(yaw) > 230 && t > this.turnRest) {
      this.turnRest = t + 700;
      this.turned = 0;
      this.hold = t + FREEZE;
      this.rest = Math.max(this.rest, t + 350);
      return { k: "twist" };
    }

    const force = len(moved);
    if (this.peakUntil) {
      this.peak = Math.max(this.peak, force);
      if (t < this.peakUntil) return null;
      this.peakUntil = 0;
      this.best = clamp(Math.max(this.best * 0.985, this.peak), 18, 60);
      return { k: "yank", force: clamp((this.peak - YANK * 0.8) / (this.best * 0.92 - YANK * 0.8), 0.1, 1) };
    }
    if (t < this.rest || Math.abs(yaw) > 200) return null;
    const x = dot(moved, this.right);
    const y = dot(moved, this.ahead);
    if (this.ripping) {
      if (force < YANK) return null;
      this.peak = force;
      this.peakUntil = t + 110;
      this.rest = t + REST;
      return null;
    }
    const flat = Math.hypot(x, y);
    if (flat < clamp(this.best * 0.42, 10, 15)) return null;
    // The first spike points where the hand is going. The rebound falls inside the rest time.
    this.rest = t + REST;
    this.hold = t + FREEZE;
    return { k: "jab", x: x / flat, y: y / flat };
  }

  private curve(angle: number) {
    const a = Math.abs(angle);
    return a < DEAD ? 0 : Math.sign(angle) * Math.min(1, (a - DEAD) / (FULL - DEAD)) ** 1.2;
  }

  /** Some browsers report gravity upside down. The screen faces the player, so z must point up. */
  private checkSign(total: V3, dt: number) {
    this.flipped = total[2] < -4 ? this.flipped + dt : 0;
    if (this.flipped > 0.8) {
      this.sign = this.sign === 1 ? -1 : 1;
      this.flipped = 0;
      this.fresh = true;
    }
  }

  /** Learns which axis order this phone uses, from how gravity swings when it turns. */
  private checkAxes(asXyz: V3, asSpec: V3, up: V3, dt: number) {
    const seen = scale(add(up, scale(this.prev, -1)), 1 / dt);
    this.prev = up;
    if (len(seen) < 0.6) return;
    [asXyz, asSpec].forEach((r, i) => {
      const predicted = scale(cross(scale(r, DEG), up), -1);
      this.doubt[i] = this.doubt[i] * 0.98 + len(add(predicted, scale(seen, -1))) * 0.02;
    });
    const [a, b] = this.doubt;
    if (a + b < 0.3) return;
    if (a < b * 0.6) this.xyz = true;
    else if (b < a * 0.6) this.xyz = false;
  }
}

/** Strength and timing of a rip, 0..1. `late` is seconds after GO, negative when early. */
export const ripPower = (force: number, late: number) => 0.7 * force + 0.3 * (1 - clamp(Math.abs(late) / 0.55, 0, 1));
