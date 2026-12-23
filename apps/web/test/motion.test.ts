import { expect, test } from "vitest";
import { MotionReader, ripPower, type Gesture, type Sample, type V3 } from "../src/pad/motion.ts";

const G = 9.81;
const DEG = Math.PI / 180;

/**
 * A pretend phone. It is held tipped back by 40 degrees, then `roll` lowers its right edge and
 * `pitch` lowers its top edge. Platforms differ in sign and axis order, and so does this.
 */
class Phone {
  t = 0;
  roll = 0;
  pitch = 0;
  private was: V3;
  constructor(private reader: MotionReader, private kind: "iphone" | "android" | "basic") {
    this.was = this.up();
  }
  up(): V3 {
    const back = 40 * DEG - this.pitch;
    return [-Math.sin(this.roll), Math.sin(back) * Math.cos(this.roll), Math.cos(back) * Math.cos(this.roll)];
  }
  /** One sensor reading. `push` is hand movement in phone axes, `yaw` a flat turn in deg/s. */
  tick(push: V3 = [0, 0, 0], yaw = 0): Gesture | null {
    const dt = 1 / 60;
    this.t += dt * 1000;
    const u = this.up();
    const d: V3 = [(u[0] - this.was[0]) / dt, (u[1] - this.was[1]) / dt, (u[2] - this.was[2]) / dt];
    this.was = u;
    // Turning rate that explains how "up" moved, plus any turn about up itself.
    const w: V3 = [u[1] * d[2] - u[2] * d[1], u[2] * d[0] - u[0] * d[2], u[0] * d[1] - u[1] * d[0]].map((v, i) => -v / DEG + yaw * u[i]) as V3;
    const s = this.kind === "iphone" ? -1 : 1;
    const sample: Sample = {
      t: this.t,
      g: u.map((v, i) => s * (v * G + push[i])) as V3,
      a: this.kind === "basic" ? null : (push.map((v) => s * v) as V3),
      r: this.kind === "basic" ? null : this.kind === "iphone" ? w : [w[2], w[0], w[1]],
    };
    return this.reader.feed(sample);
  }
  run(n: number, step?: (k: number) => void, push?: V3, yaw?: number) {
    const got: Gesture[] = [];
    for (let k = 0; k < n; k++) {
      step?.((k + 1) / n);
      const g = this.tick(push, yaw);
      if (g) got.push(g);
    }
    return got;
  }
}

const kinds = [["iphone", true], ["iphone", false], ["android", false], ["android", true], ["basic", false]] as const;

for (const [kind, guess] of kinds) {
  const name = `${kind}, first guess ${guess === (kind === "iphone") ? "right" : "wrong"}`;
  const start = () => {
    const r = new MotionReader(guess);
    const p = new Phone(r, kind);
    p.run(90);
    // A little natural wobble teaches the axis order.
    p.run(60, (k) => ((p.roll = Math.sin(k * 12) * 0.25), (p.pitch = Math.sin(k * 9) * 0.2)));
    p.run(30, () => ((p.roll = 0), (p.pitch = 0)));
    r.centre();
    return { r, p };
  };

  test(`${name}: tilting steers the way you tilt`, () => {
    const { r, p } = start();
    p.run(40, (k) => (p.roll = -20 * DEG * k));
    expect(r.x).toBeLessThan(-0.5);
    expect(Math.abs(r.y)).toBeLessThan(0.2);
    p.run(40, (k) => (p.roll = -20 * DEG + 40 * DEG * k));
    p.run(10);
    expect(r.x).toBeGreaterThan(0.5);
    p.run(40, (k) => ((p.roll = 20 * DEG * (1 - k)), (p.pitch = 20 * DEG * k)));
    expect(r.y).toBeGreaterThan(0.5);
    expect(Math.abs(r.x)).toBeLessThan(0.2);
  });

  test(`${name}: a level phone does nothing`, () => {
    const { r, p } = start();
    expect(p.run(120, (k) => (p.roll = Math.sin(k * 40) * 2 * DEG))).toEqual([]);
    expect([r.x, r.y].map((v) => Math.abs(v))).toEqual([0, 0]);
  });

  if (kind !== "basic") {
    test(`${name}: a jab dashes towards the hand, once`, () => {
      const { p } = start();
      const out = [...p.run(4, undefined, [20, 0, 0]), ...p.run(5, undefined, [-22, 0, 0]), ...p.run(20)];
      expect(out).toHaveLength(1);
      expect(out[0]).toMatchObject({ k: "jab" });
      expect((out[0] as { x: number }).x).toBeGreaterThan(0.95);
    });

    test(`${name}: a flat twist fires the special, steering does not`, () => {
      const { p } = start();
      expect(p.run(12, undefined, undefined, 420)).toEqual([{ k: "twist" }]);
      p.run(60);
      expect(p.run(12, (k) => (p.roll = 25 * DEG * k))).toEqual([]);
    });
  }

  test(`${name}: a rip is measured by its peak`, () => {
    const { r, p } = start();
    r.ripping = true;
    const soft = [...p.run(5, undefined, [0, -14, 0]), ...p.run(40)];
    p.run(60);
    const hard = [...p.run(5, undefined, [0, -34, 0]), ...p.run(40)];
    expect(soft).toHaveLength(1);
    expect(hard).toHaveLength(1);
    const f = (g: Gesture) => (g.k === "yank" ? g.force : -1);
    expect(f(soft[0])).toBeGreaterThan(0);
    expect(f(hard[0])).toBeGreaterThan(f(soft[0]) + 0.3);
  });
}

test("held sideways, tilting still follows the player's hands", () => {
  const r = new MotionReader();
  // The phone's top points left: its left edge is down, its right edge is away from the player.
  const feed = (tilt: number, from: number) => {
    for (let k = 0; k < 60; k++) r.feed({ t: from + k * 16, g: [G * Math.sin(35 * DEG), -G * Math.sin(tilt) * 0.82, G * 0.82 * Math.cos(tilt)], a: [0, 0, 0], r: [0, 0, 0] });
  };
  feed(0, 16);
  r.centre(90);
  // Lowering the left hand lifts the right, which here is the phone's bottom edge.
  feed(25 * DEG, 1000);
  expect(r.x).toBeLessThan(-0.4);
  expect(Math.abs(r.y)).toBeLessThan(0.2);
});

test("good timing helps, strength matters more", () => {
  expect(ripPower(1, 0)).toBe(1);
  expect(ripPower(1, 0.6)).toBeCloseTo(0.7);
  expect(ripPower(0.2, 0)).toBeLessThan(ripPower(1, 0.4));
});
