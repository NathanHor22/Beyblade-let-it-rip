import * as THREE from "three";
import { ELEMENTS, type Blade, type ElementId, type SimEvent } from "@ripcore/game";
import type { Assets } from "./assets.ts";
import type { BladeModel } from "./blade.ts";
import { MARK, Marks, Particles, premultiplied } from "./particles.ts";
import { FireTrail } from "./trail.ts";
import { bowl } from "./world.ts";

const R = Math.random;
const spread = (n: number) => (R() - 0.5) * 2 * n;
const floorAt = (x: number, z: number) => bowl(Math.min(9, Math.hypot(x, z)));
type Rgb = [number, number, number];

/** A dust devil: torn streaks of vapour climbing a flared funnel, lit from above. */
const vortexShader = {
  vertexShader: /* glsl */ `
    uniform float uTime, uGrow; varying vec2 vUv2; varying float vFace;
    void main() {
      float h = uv.y, a = uv.x * 6.28318;
      float r = mix(1.02, 1.55 + 0.75 * uGrow, pow(h, 0.8)) + 0.09 * sin(a * 2.0 + uTime * 5.0 + h * 5.0) + 0.05 * sin(a * 5.0 - uTime * 7.0);
      vec3 p = vec3(cos(a) * r, h * (0.55 + 1.75 * uGrow) + 0.06, sin(a) * r);
      p.xz += vec2(sin(uTime * 2.1 + h * 3.0), cos(uTime * 1.7 + h * 2.6)) * 0.16 * h * uGrow;
      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      vec3 n = normalize(normalMatrix * vec3(cos(a), 0.25, sin(a)));
      vFace = abs(dot(n, normalize(-mv.xyz)));
      vUv2 = uv;
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D uTile; uniform float uTime, uAmount, uDir; uniform vec3 uTint; varying vec2 vUv2; varying float vFace;
    void main() {
      float h = vUv2.y;
      vec2 p = vec2(vUv2.x * 2.0 * uDir - uTime * 1.15 + h * 0.45, h * 0.55);
      float big = texture2D(uTile, p * vec2(1.0, 0.8)).g;
      float mid = texture2D(uTile, vec2(p.x - uTime * 0.5, h * 1.5 + 0.3)).b;
      float fine = texture2D(uTile, vec2(p.x * 2.0 - uTime * 0.9, h * 5.0)).g;
      float d = smoothstep(0.46, 0.92, big * 0.42 + mid * 0.33 + fine * 0.25);
      float ends = smoothstep(0.0, 0.14, h) * pow(clamp(1.0 - h, 0.0, 1.0), 1.3);
      float edge = smoothstep(0.04, 0.45, vFace) * (1.0 - 0.35 * vFace);
      float a = d * ends * edge * uAmount;
      vec3 c = uTint * (0.42 + 0.62 * h + 0.35 * fine);
      gl_FragColor = vec4(c * a, a * 0.62);
    }`,
};

interface Bolt {
  t: number;
  life: number;
  pts: THREE.Vector3[];
  width: number;
  gain: number;
}

interface Pulse {
  light: THREE.PointLight;
  t: number;
  life: number;
  peak: number;
}

/** Everything about one blade that its effects need this frame. */
interface Spot {
  i: number;
  m: BladeModel;
  b: Blade;
  x: number;
  y: number;
  z: number;
  v: number;
  active: boolean;
  force: number;
  dt: number;
}

export class Fx {
  group = new THREE.Group();
  parts: Particles;
  marks: Marks;
  /** Fewer sprites on slow machines. */
  detail = 1;
  /** Makes up for missing sprites by drawing each one larger. */
  private get fill() {
    return 1 / Math.sqrt(this.detail);
  }
  /** Softer flashes for people who ask for it. */
  calm = false;
  private glow: THREE.PointLight[] = [];
  private pulses: Pulse[] = [];
  private bolts: Bolt[] = [];
  private vortex: { mesh: THREE.Mesh<THREE.CylinderGeometry, THREE.ShaderMaterial>; amount: number }[] = [];
  private trails: FireTrail[] = [];
  private due = new Map<string, number>();
  private time = 0;

  constructor(a: Assets) {
    this.parts = new Particles(a.fx, a.marks);
    this.marks = new Marks(a.marks);
    this.group.add(this.parts.mesh, this.marks.mesh);
    for (let i = 0; i < 4; i++) {
      const l = new THREE.PointLight("#ffffff", 0, 7, 1.8);
      this.glow.push(l);
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 48, 10, true), new THREE.ShaderMaterial({
        ...vortexShader, ...premultiplied, side: THREE.DoubleSide,
        uniforms: { uTile: { value: a.tile }, uTime: { value: 0 }, uGrow: { value: 0 }, uAmount: { value: 0 }, uDir: { value: 1 }, uTint: { value: new THREE.Color(0.86, 0.84, 0.78) } },
      }));
      mesh.frustumCulled = false;
      mesh.renderOrder = 9;
      mesh.visible = false;
      this.vortex.push({ mesh, amount: 0 });
      const trail = new FireTrail(a.tile);
      this.trails.push(trail);
      this.group.add(l, mesh, trail.mesh);
    }
    for (let i = 0; i < 2; i++) {
      const light = new THREE.PointLight("#ffd2a0", 0, 9, 1.7);
      this.pulses.push({ light, t: 1, life: 1, peak: 0 });
      this.group.add(light);
    }
  }

  clear() {
    this.parts.clear();
    this.marks.clear();
    this.bolts.length = 0;
    for (const l of this.glow) l.intensity = 0;
    for (const t of this.trails) t.clear();
    for (const v of this.vortex) {
      v.amount = 0;
      v.mesh.visible = false;
    }
  }

  /** How many to spawn this frame for a steady rate per second. */
  private tick(key: string, rate: number, dt: number) {
    const n = (this.due.get(key) ?? R()) + rate * dt * this.detail;
    this.due.set(key, n % 1);
    return Math.floor(n);
  }

  private pulse(x: number, y: number, z: number, color: string, peak: number, life: number) {
    const p = this.pulses.reduce((a, b) => (a.t / a.life > b.t / b.life ? a : b));
    p.light.position.set(x, y, z);
    p.light.color.set(color);
    Object.assign(p, { t: 0, life, peak: this.calm ? peak * 0.35 : peak });
  }

  sparks(x: number, y: number, z: number, n: number, dir: Rgb, cone: number, speed: number, hot = 1) {
    for (let i = 0; i < n * this.detail; i++) {
      const s = speed * (0.25 + R() * 0.95);
      this.parts.add("marks", {
        x, y, z, frame: MARK.glow,
        vx: (dir[0] + spread(cone)) * s, vy: (dir[1] + spread(cone) * 0.8) * s * 0.75 + R() * 2.5, vz: (dir[2] + spread(cone)) * s,
        life: 0.18 + R() * R() * 1.0, lift: -19, drag: 0.9, streak: 0.011 + R() * 0.012, thick: 0.014 + R() * 0.016,
        r: 11 * hot, g: 8 * hot, b: 5 * hot, cover: 0, bounce: true, cool: true, inn: 0,
      });
    }
  }

  private dust(x: number, z: number, n: number, o: { speed?: number; size?: number; tint?: Rgb; cover?: number; vx?: number; vz?: number; up?: number } = {}) {
    const [r, g, b] = o.tint ?? [0.34, 0.29, 0.24];
    for (let i = 0; i < n * this.detail; i++) {
      const a = R() * 6.283;
      const s = (o.speed ?? 2) * (0.4 + R());
      const d = 0.2 + R() * 0.5;
      this.parts.add("dust", {
        x: x + Math.cos(a) * d, z: z + Math.sin(a) * d, y: floorAt(x, z) + 0.15 + R() * 0.15,
        vx: Math.cos(a) * s + (o.vx ?? 0), vz: Math.sin(a) * s + (o.vz ?? 0), vy: (o.up ?? 0.7) * (0.5 + R()),
        size: (o.size ?? 0.7) * (0.6 + R() * 0.7), grow: 1.0, life: 0.7 + R() * 0.7, frame: 5 + R() * 4, fps: 20, rot: spread(3), turn: spread(1),
        r, g, b, cover: o.cover ?? 0.45, drag: 3.2, inn: 0.08, out: 0.7,
      });
    }
  }

  /** A loose, torn billow of fire. */
  private flame(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, heat = 1) {
    size *= this.fill;
    this.parts.add("blast", {
      x, y, z, vx: vx + spread(0.7), vy: vy + spread(0.4), vz: vz + spread(0.7),
      size: size * 0.86, grow: size * 1.25, life: 0.24 + R() * 0.26, frame: 13 + R() * 7, fps: 24 + R() * 10, rot: spread(3), turn: spread(1.6),
      r: 2.7 * heat, g: 1.35 * heat, b: 0.5 * heat, power: 1.9, cover: 0.85, drag: 3.0, lift: 6.0, inn: 0.16, out: 0.7,
    });
  }

  /** A jet still attached to its nozzle. Left to fly free these look like glowing sausages, so they live very briefly. */
  private jet(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, heat = 1) {
    this.parts.add(R() < 0.5 ? "stream" : "stream2", {
      x, y, z, vx, vy, vz, size: size * this.fill, grow: size, life: 0.07 + R() * 0.07, frame: R() * 31, fps: 34,
      r: 2.3 * heat, g: 1.05 * heat, b: 0.36 * heat, power: 2.1, cover: 0.7, align: 0.6, inn: 0.35, out: 0.65,
    });
  }

  private embers(x: number, y: number, z: number, n: number, speed = 2) {
    for (let i = 0; i < n * this.detail; i++) {
      this.parts.add("marks", {
        x, y, z, frame: MARK.glow, vx: spread(speed), vz: spread(speed), vy: 1 + R() * 3, life: 0.6 + R() * 1.2, lift: 0.6, drag: 1.1,
        streak: 0.012, thick: 0.02 + R() * 0.014, r: 7, g: 4.2, b: 1.6, cover: 0, cool: true, inn: 0,
      });
    }
  }

  private blast(x: number, y: number, z: number, size: number, tint: Rgb = [2.9, 1.75, 0.95], fps = 34) {
    // Skips the first frames, where the fireball is still a smooth ball. The impact flash covers the jump.
    this.parts.add("blast", { x, y, z, size, grow: size * 0.5, life: 23 / fps, frame: 8, fps, r: tint[0], g: tint[1], b: tint[2], power: 2.0, cover: 1, inn: 0, out: 0.3, rot: spread(3), vy: 0.8 });
  }

  private smoke(x: number, y: number, z: number, size: number, tone: number, cover: number) {
    this.parts.add("dust", { x, y, z, vy: 1.6 + R(), vx: spread(0.5), vz: spread(0.5), size, grow: 1.15, life: 1.05, frame: 8.5, fps: 13, r: tone, g: tone * 0.92, b: tone * 0.88, cover, drag: 0.65, rot: spread(3), turn: spread(0.9), inn: 0.22, out: 0.7 });
  }

  private bolt(a: THREE.Vector3, b: THREE.Vector3, width: number, gain: number, life = 0.09, rough = 0.2) {
    if (this.bolts.length >= 40) return;
    let pts = [a.clone(), b.clone()];
    let kick = a.distanceTo(b) * rough;
    while (pts.length < 14) {
      const next: THREE.Vector3[] = [];
      for (let i = 0; i < pts.length - 1; i++) {
        const m = pts[i].clone().lerp(pts[i + 1], 0.35 + R() * 0.3);
        m.x += spread(kick);
        m.z += spread(kick);
        m.y = Math.max(m.y + spread(kick) * 0.8, floorAt(m.x, m.z) + 0.04);
        next.push(pts[i], m);
      }
      next.push(pts[pts.length - 1]);
      pts = next;
      kick *= 0.52;
    }
    this.bolts.push({ t: 0, life, pts, width, gain });
  }

  private drawBolts(dt: number) {
    const once = { frame: MARK.glow, life: 1e-4, t: -dt, inn: 0, out: 0, cover: 0 } as const;
    for (const b of this.bolts) {
      b.t += dt;
      const k = Math.max(0, 1 - b.t / b.life) * (0.55 + R() * 0.45) * b.gain;
      for (let i = 0; i < b.pts.length - 1; i++) {
        const p = b.pts[i];
        const q = b.pts[i + 1];
        const w = b.width * (1 - (i / b.pts.length) * 0.55);
        const m = { ...once, x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, z: (p.z + q.z) / 2, vx: q.x - p.x, vy: q.y - p.y, vz: q.z - p.z };
        // A white core inside a violet halo.
        this.parts.add("marks", { ...m, streak: 0.85, thick: w, r: 15 * k, g: 12 * k, b: 20 * k });
        if (i % 2 === 0) this.parts.add("marks", { ...m, streak: 1.1, thick: w * 7, r: 0.55 * k, g: 0.32 * k, b: 1.5 * k });
      }
    }
    this.bolts = this.bolts.filter((b) => b.t < b.life);
  }

  /** A point on the spinning rim where the element vents out, and which way the rim is moving there. */
  private port(s: Spot) {
    const dir = s.b.build.dir;
    const a = s.m.turn + (Math.floor(R() * 3) * 120 + (R() < 0.5 ? -9 : 9)) * (Math.PI / 180) * dir + spread(0.2);
    // Spread along the path since the last frame, so fast blades leave a sheet and not a row of dots.
    const k = R() * s.dt;
    return { a, cx: Math.cos(a), cz: -Math.sin(a), px: s.x + Math.cos(a) - s.b.vx * k, pz: s.z - Math.sin(a) + s.b.vy * k, tx: -Math.sin(a) * dir, tz: -Math.cos(a) * dir };
  }

  /** The element's constant presence: a flicker at rest, a storm during the special. */
  aura(i: number, m: BladeModel, b: Blade, dt: number, rivals: Blade[]) {
    const { x, y, z } = m.at;
    const el = b.build.element;
    const v = Math.hypot(b.vx, b.vy);
    const spin = Math.min(1, b.spin / 700);
    const active = b.special > 0;
    const force = active ? 1 : (0.16 + 0.24 * Math.min(1, v / 13) + (b.dashTime > 0 ? 0.45 : 0)) * (0.35 + 0.65 * spin);
    const s: Spot = { i, m, b, x, y, z, v, active, force, dt };

    const light = this.glow[i];
    light.position.set(x, y + 2.1, z);
    light.color.set(ELEMENTS[el].color);
    const flick = el === "fire" ? 0.8 + 0.2 * Math.sin(this.time * 31 + i) * Math.sin(this.time * 17) + R() * 0.15 : el === "lightning" ? (R() < 0.25 ? 1.8 : 0.55) : 1;
    light.intensity = flick * (4 + 22 * force) * (el === "wind" ? 0.2 : 1) * (this.calm ? 0.6 : 1);

    if (el === "fire") this.fire(s);
    else if (el === "wind") this.wind(s);
    else if (el === "lightning") this.lightning(s, rivals);
    else this.frost(s);
    this.funnel(i, m, b, el === "wind" ? (active ? 1 : 0.28 + force * 0.7) : 0, spin, dt);
    this.wounds(s);
  }

  private funnel(i: number, m: BladeModel, b: Blade, target: number, spin: number, dt: number) {
    const f = this.vortex[i];
    f.amount += (target - f.amount) * Math.min(1, dt * 5);
    f.mesh.visible = f.amount > 0.02;
    if (!f.mesh.visible) return;
    f.mesh.position.copy(m.at);
    const u = f.mesh.material.uniforms;
    u.uTime.value = this.time * (0.8 + spin * 0.6);
    u.uDir.value = -b.build.dir;
    u.uGrow.value = f.amount;
    u.uAmount.value = 0.35 + 0.75 * f.amount;
  }

  private fire(s: Spot) {
    const { i, b, x, y, z, v, active, force, dt } = s;
    for (let n = this.tick(`fire${i}`, 48 + 84 * force + 6 * v, dt); n > 0; n--) {
      const p = this.port(s);
      const q = (2.4 + 3.2 * force) * (0.7 + R() * 0.6);
      const out = 1.1 + 2.0 * force;
      if (R() < 0.7) this.flame(p.px, y + 0.3 + R() * 0.12, p.pz, p.tx * q + b.vx * 0.2 + p.cx * out, 1.1 + 2.4 * force * R(), p.tz * q - b.vy * 0.2 + p.cz * out, 0.34 + 0.2 * force + R() * 0.26, 0.85 + 0.3 * force);
      else this.jet(x + p.cx * 1.05, y + 0.34, z + p.cz * 1.05, p.tx * q + b.vx + p.cx * out, 0.9 + 1.4 * R(), p.tz * q - b.vy + p.cz * out, 0.3 + 0.2 * force + R() * 0.12);
    }
    this.trails[i].update(this.time, dt, s.m.at, Math.min(1, Math.max(0, (v - 2.5) / 6)) * (0.55 + 0.45 * force));
    for (let n = this.tick(`ember${i}`, 5 + 45 * force, dt); n > 0; n--) this.embers(x + spread(0.9), y + 0.5, z + spread(0.9), 1, 1.6);
    if (active || v > 6) for (let n = this.tick(`smoke${i}`, 16, dt); n > 0; n--) this.smoke(x + spread(0.7), y + 0.9, z + spread(0.7), 0.5, 0.045, 0.42);
    if (active && this.tick(`scorch${i}`, 9, dt)) this.marks.add(R() < 0.5 ? MARK.scorch : MARK.scorch2, x + spread(0.3), z + spread(0.3), 0.8 + R() * 0.5, { a: 0.6, life: 14 });
  }

  private wind(s: Spot) {
    const { i, b, x, y, z, active, force, dt } = s;
    const dir = b.build.dir;
    for (let n = this.tick(`wind${i}`, 5 + 42 * force, dt); n > 0; n--) {
      const a = R() * 6.283;
      const r = 0.95 + R() * 0.6;
      const q = (3.5 + 5 * force) * dir;
      const pale = 0.16 + R() * 0.16;
      this.parts.add("dust", {
        x: x + Math.cos(a) * r, y: y + 0.08 + R() * 0.3, z: z - Math.sin(a) * r, vx: -Math.sin(a) * q + b.vx * 0.55, vz: -Math.cos(a) * q - b.vy * 0.55, vy: 0.5 + 2.6 * force * R(),
        size: 0.26 + 0.22 * R(), grow: 1.0, life: 0.35 + R() * 0.4, frame: 10 + R() * 6, fps: 22, rot: spread(3), turn: dir * 3, r: pale, g: pale * 0.93, b: pale * 0.82, cover: 0.3, drag: 1.4, inn: 0.2, out: 0.7,
        orbit: { x, z }, swirl: 5 * dir,
      });
    }
    // Grit and flakes of rust caught in the funnel.
    for (let n = this.tick(`grit${i}`, 14 + 90 * force, dt); n > 0; n--) {
      const a = R() * 6.283;
      const r = 1 + R() * 0.7;
      const q = (7 + 7 * force) * dir;
      const c = 0.1 + R() * 0.25;
      this.parts.add("marks", { x: x + Math.cos(a) * r, y: y + R() * 0.7, z: z - Math.sin(a) * r, vx: -Math.sin(a) * q, vz: -Math.cos(a) * q, vy: 1.5 + R() * 3 * force, frame: MARK.glow, streak: 0.014, thick: 0.012 + R() * 0.014, life: 0.3 + R() * 0.4, r: c, g: c * 0.62, b: c * 0.4, cover: 0.9, drag: 1.2, lift: -3, orbit: { x, z }, swirl: 7 * dir });
    }
    if ((active || b.dashTime > 0) && this.tick(`sweep${i}`, 2.5, dt)) this.marks.add(MARK.swept, x + spread(0.4), z + spread(0.4), 1.2 + R() * 0.8, { a: 0.09, r: 0.2, g: 0.17, b: 0.14, life: 3, fade: 2.5 });
  }

  private lightning(s: Spot, rivals: Blade[]) {
    const { i, b, x, y, z, active, force, dt } = s;
    for (let n = this.tick(`arc${i}`, 7 + 34 * force, dt); n > 0; n--) {
      const p = this.port(s);
      const a = p.a + spread(1.5);
      const far = active ? 1.6 + R() * 1.6 : 1.15 + R() * 0.7;
      const to = new THREE.Vector3(x + Math.cos(a) * far, 0, z - Math.sin(a) * far);
      if (R() < 0.4) to.set(x + Math.cos(a) * 0.35, y + 0.6 + R() * 0.3, z - Math.sin(a) * 0.35);
      else to.y = floorAt(to.x, to.z) + 0.03;
      this.bolt(new THREE.Vector3(p.px, y + 0.42, p.pz), to, 0.022 + 0.016 * force, 0.8 + 0.5 * force, 0.05 + R() * 0.07, 0.24);
      if (active && R() < 0.3) this.marks.add(MARK.bolt, to.x, to.z, 0.35 + R() * 0.4, { a: 0.6, life: 8 });
    }
    if (active) {
      for (const o of rivals) {
        if (o.id === b.id || !o.alive || Math.hypot(o.x - b.x, o.y - b.y) > 5.5) continue;
        if (this.tick(`leap${i}`, 5, dt)) this.bolt(new THREE.Vector3(x, y + 0.6, z), new THREE.Vector3(o.x, floorAt(o.x, o.y) + 0.5, -o.y), 0.045, 1.4, 0.12, 0.2);
      }
    }
    for (let n = this.tick(`ion${i}`, 8 + 40 * force, dt); n > 0; n--) this.parts.add("marks", { x: x + spread(1.1), y: y + 0.4 + R() * 0.4, z: z + spread(1.1), frame: MARK.glow, vx: spread(5), vy: spread(4), vz: spread(5), streak: 0.01, thick: 0.012, life: 0.14 + R() * 0.15, r: 6, g: 4.5, b: 11, cover: 0 });
  }

  private frost(s: Spot) {
    const { i, b, x, y, z, v, active, force, dt } = s;
    for (let n = this.tick(`mist${i}`, 8 + 24 * force, dt); n > 0; n--) {
      const p = this.port(s);
      const q = 1.4 + 2.2 * force;
      this.parts.add("dust", { x: p.px, y: y + 0.12 + R() * 0.12, z: p.pz, vx: p.tx * q + b.vx * 0.18 + p.cx, vz: p.tz * q - b.vy * 0.18 + p.cz, vy: 0.15 + R() * 0.3, size: 0.42 + R() * 0.3, grow: 0.95, life: 0.8 + R() * 0.7, frame: 7 + R() * 5, fps: 15, rot: spread(3), turn: spread(0.7), r: 0.34, g: 0.46, b: 0.58, cover: 0.26, drag: 2.4, lift: -0.25, inn: 0.15, out: 0.75 });
    }
    for (let n = this.tick(`ice${i}`, 8 + 55 * force, dt); n > 0; n--) this.parts.add("marks", { x: x + spread(1.2), y: y + 0.2 + R() * 0.7, z: z + spread(1.2), frame: MARK.glow, vx: spread(1.8), vy: 0.4 + R() * 1.3, vz: spread(1.8), size: 0.02 + R() * 0.035, life: 0.25 + R() * 0.55, r: 2.4, g: 3.3, b: 4.4, cover: 0, lift: -3 });
    if (this.tick(`rime${i}`, (active ? 5 : 2.6) * Math.min(1, v / 5), dt)) this.marks.add(MARK.frost, x + spread(0.5), z + spread(0.5), (active ? 0.95 : 0.55) + R() * 0.45, { a: active ? 0.3 : 0.2, r: 0.34, g: 0.4, b: 0.46, life: active ? 4.5 : 3, fade: 3 });
  }

  /** Core specials, burning, burnout and tip sparks. */
  private wounds(s: Spot) {
    const { i, m, b, x, y, z, v, active, dt } = s;
    const core = b.build.core;
    if (active && core === "overdrive") {
      for (let n = this.tick(`pipe${i}`, 120, dt); n > 0; n--) {
        const a = m.turn + Math.floor(R() * 6) * (Math.PI / 3);
        const k = R() * dt;
        const px = x + Math.cos(a) * 0.38;
        const pz = z - Math.sin(a) * 0.38;
        if (R() < 0.5) this.jet(px, y + 0.8, pz, Math.cos(a) * 2.2 + b.vx, 3.4, -Math.sin(a) * 2.2 - b.vy, 0.24 + R() * 0.12, 1.1);
        else this.flame(px - b.vx * k, y + 0.95, pz + b.vy * k, Math.cos(a) * 2.2 + b.vx * 0.5, 3.0, -Math.sin(a) * 2.2 - b.vy * 0.5, 0.2 + R() * 0.12);
      }
    }
    if (active && core === "wild" && v > 4) for (let n = this.tick(`scrape${i}`, 90, dt); n > 0; n--) this.sparks(x, y + 0.05, z, 1, [-b.vx / v, 0.25, b.vy / v], 0.35, 9);
    if (active && core === "leech") {
      for (let n = this.tick(`sip${i}`, 40, dt); n > 0; n--) {
        const a = R() * 6.283;
        const d = 1.6 + R() * 1.3;
        this.parts.add("marks", { x: x + Math.cos(a) * d, y: y + 0.4 + R() * 0.7, z: z + Math.sin(a) * d, vx: -Math.cos(a) * d * 2.6, vz: -Math.sin(a) * d * 2.6, vy: -0.3, frame: MARK.glow, streak: 0.05, thick: 0.02, life: 0.33, r: 4.5, g: 0.5, b: 0.45, cover: 0, inn: 0.3 });
      }
    }
    if (b.burn > 0 && b.build.element !== "fire") for (let n = this.tick(`burn${i}`, 34, dt); n > 0; n--) this.flame(x + spread(0.8), y + 0.4, z + spread(0.8), b.vx * 0.3 + spread(1), 1.6, -b.vy * 0.3 + spread(1), 0.2 + R() * 0.12, 0.8);
    if (b.burnout > 0) for (let n = this.tick(`cough${i}`, 26, dt); n > 0; n--) this.smoke(x + spread(0.4), y + 0.7, z + spread(0.4), 0.36, 0.03, 0.55);
    // The tip grinds on bare steel at speed.
    if (v > 8.5) for (let n = this.tick(`tip${i}`, (v - 8) * 6, dt); n > 0; n--) this.sparks(x, y + 0.03, z, 1, [-b.vx / v, 0.18, b.vy / v], 0.25, 5, 0.6);
  }

  noAura(i: number, dt = 0.016) {
    this.glow[i].intensity *= 0.8;
    this.trails[i].update(this.time, dt, null, 0);
    const f = this.vortex[i];
    f.amount *= 0.86;
    f.mesh.material.uniforms.uAmount.value = f.amount;
    if (f.amount < 0.02) f.mesh.visible = false;
  }

  private strike(el: ElementId, x: number, y: number, z: number, power: number) {
    if (el === "fire") {
      this.blast(x, y + 0.3, z, 0.55 + power * 0.75);
      this.embers(x, y, z, 6 + power * 22, 4);
      this.marks.add(MARK.scorch, x, z, 0.6 + power * 0.8, { a: 0.75, life: 16 });
    } else if (el === "wind") {
      this.dust(x, z, 5 + power * 8, { speed: 7, size: 0.6, tint: [0.5, 0.47, 0.42], cover: 0.32 });
      this.marks.add(MARK.shock, x, z, 0.4, { grow: 9, life: 0.35, fade: 0.35, r: 0.35, g: 0.35, b: 0.33, a: 0.3 });
    } else if (el === "lightning") {
      for (let k = 0; k < 3 + power * 5; k++) {
        const a = R() * 6.283;
        const d = 1 + R() * 2.2 * (0.5 + power);
        const tx = x + Math.cos(a) * d;
        const tz = z + Math.sin(a) * d;
        this.bolt(new THREE.Vector3(x, y, z), new THREE.Vector3(tx, floorAt(tx, tz) + 0.05, tz), 0.04, 1.4, 0.1 + R() * 0.1);
      }
      this.marks.add(MARK.bolt, x, z, 0.8 + power * 0.7, { a: 0.8, life: 14 });
    } else {
      this.dust(x, z, 5 + power * 8, { speed: 3.5, size: 0.62, tint: [0.36, 0.47, 0.58], cover: 0.28, up: 0.4 });
      for (let k = 0; k < 14 * (0.4 + power); k++) this.parts.add("marks", { x, y, z, frame: MARK.glow, vx: spread(8), vy: 2 + R() * 5, vz: spread(8), streak: 0.012, thick: 0.022, lift: -18, life: 0.3 + R() * 0.5, r: 2.2, g: 3.2, b: 4.6, cover: 0.2, bounce: true });
      this.marks.add(MARK.frost, x, z, 0.8 + power * 0.8, { a: 0.42, r: 0.4, g: 0.46, b: 0.52, life: 7 });
    }
  }

  event(e: SimEvent, blades: Blade[]) {
    const get = (id: number) => blades.find((b) => b.id === id)!;
    if (e.k === "hit") this.hit(e, get(e.a), get(e.b));
    else if (e.k === "wall") {
      const y = bowl(8.5) + 0.35;
      const dir = get(e.id).build.dir;
      this.sparks(e.x * 0.985, y, -e.y * 0.985, 8 + e.power * 44, [e.nx * 0.55 - e.ny * 0.8 * dir, 0.35, -(e.ny * 0.55 + e.nx * 0.8 * dir)], 0.36, 7 + e.power * 9);
      this.pulse(e.x * 0.9, y + 0.4, -e.y * 0.9, "#ffbb80", 90 * e.power, 0.12);
      if (e.power > 0.4) this.dust(e.x * 0.94, -e.y * 0.94, 4, { speed: 2.4 });
    } else if (e.k === "land") {
      this.sparks(e.x, floorAt(e.x, e.y) + 0.05, -e.y, 34, [0, 0.4, 0], 1, 7);
      this.dust(e.x, -e.y, 10, { speed: 4.5, size: 0.8 });
      this.marks.add(MARK.shock, e.x, -e.y, 0.5, { grow: 8, life: 0.4, fade: 0.4, r: 0.5, g: 0.42, b: 0.34, a: 0.2 });
    } else if (e.k === "launch") this.dust(e.x, -e.y, 5, { speed: 3 });
    else if (e.k === "dash") {
      const y = floorAt(e.x, e.y);
      this.sparks(e.x, y + 0.05, -e.y, 30, [-e.dx, 0.35, e.dy], 0.42, 11);
      this.dust(e.x, -e.y, 7, { speed: 2, vx: -e.dx * 4, vz: e.dy * 4 });
      this.marks.add(MARK.scorch2, e.x, -e.y, 0.9, { rot: Math.atan2(-e.dy, e.dx), sx: 1.4, a: 0.5, life: 9 });
      if (get(e.id).build.element === "fire") for (let k = 0; k < 16; k++) this.flame(e.x + spread(0.5), y + 0.3, -e.y + spread(0.5), -e.dx * (3 + R() * 5) + spread(1.2), 1.2 + R() * 1.5, e.dy * (3 + R() * 5) + spread(1.2), 0.5 + R() * 0.35, 1.1);
    } else if (e.k === "special") this.unleash(get(e.id));
    else if (e.k === "out") this.finish(e);
  }

  private hit(e: Extract<SimEvent, { k: "hit" }>, a: Blade, b: Blade) {
    const x = e.x;
    const z = -e.y;
    const y = floorAt(x, z) + 0.45;
    const p = e.power;
    for (const [s, sign] of [[a, 1], [b, -1]] as const) {
      // Sparks leave along the direction the rim was moving, like a grinder.
      const k = sign * s.build.dir;
      this.sparks(x, y, z, 10 + p * 62, [-e.ny * k, 0.35, -e.nx * k], 0.34 + p * 0.14, 8 + p * 13);
    }
    const size = 0.4 + p * 0.95;
    const calm = this.calm ? 0.4 : 1;
    this.parts.add("marks", { x, y, z, frame: MARK.flash, size, grow: size * 3, rot: R() * 6.28, life: 0.075 + p * 0.04, r: 3.0 * calm, g: 2.1 * calm, b: 1.25 * calm, cover: 0, inn: 0, out: 0.8 });
    this.parts.add("marks", { x, y, z, frame: MARK.glow, size: size * 2, life: 0.12, r: 0.5 * calm, g: 0.25 * calm, b: 0.1 * calm, cover: 0, inn: 0, out: 1 });
    this.pulse(x, y + 0.9, z, "#ffb878", 14 + 42 * p, 0.13 + p * 0.08);
    if (p > 0.25) this.dust(x, z, 3 + p * 6, { speed: 3 + p * 4 });
    if (p > 0.4) {
      this.marks.add(MARK.shock, x, z, 0.3, { grow: 8 + p * 9, life: 0.3, fade: 0.3, r: 0.9, g: 0.65, b: 0.45, a: 0.15 });
      this.strike((a.special > 0 || b.special <= 0 ? a : b).build.element, x, y, z, p);
    }
    if (e.steal > 0) {
      const [thief, from] = a.special > 0 && a.build.core === "leech" ? [a, b] : [b, a];
      for (let k = 0; k < 22; k++) this.parts.add("marks", { x: from.x + spread(0.7), y: y + spread(0.2), z: -from.y + spread(0.7), vx: (thief.x - from.x) * 3.4, vz: -(thief.y - from.y) * 3.4, vy: 2.4 * R(), frame: MARK.glow, streak: 0.05, thick: 0.03, life: 0.24 + R() * 0.16, r: 8, g: 0.8, b: 0.7, cover: 0, lift: -7 });
    }
  }

  private unleash(b: Blade) {
    const y = floorAt(b.x, b.y);
    const hex = ELEMENTS[b.build.element].color;
    const c = new THREE.Color(hex);
    this.marks.add(MARK.shock, b.x, -b.y, 0.6, { grow: 15, life: 0.45, fade: 0.45, r: c.r * 2.4, g: c.g * 2.4, b: c.b * 2.4, a: 0.2 });
    this.parts.add("marks", { x: b.x, y: y + 0.6, z: -b.y, frame: MARK.glow, size: 2.6, life: 0.3, r: c.r * 0.9, g: c.g * 0.9, b: c.b * 0.9, cover: 0, inn: 0, out: 1 });
    this.pulse(b.x, y + 1.8, -b.y, hex, 90, 0.4);
    this.strike(b.build.element, b.x, y + 0.4, -b.y, 1);
    this.dust(b.x, -b.y, 10, { speed: 6, size: 0.8 });
  }

  private finish(e: Extract<SimEvent, { k: "out" }>) {
    const x = e.x;
    const z = -e.y;
    const y = floorAt(x, z) + 0.4;
    if (e.how === "burst") {
      this.blast(x, y + 0.5, z, 2.3);
      this.blast(x + spread(0.7), y + 0.8, z + spread(0.7), 1.5, [2.2, 1.3, 0.75], 26);
      this.sparks(x, y, z, 170, [0, 0.55, 0], 1.1, 17);
      this.embers(x, y, z, 50, 5);
      this.dust(x, z, 14, { speed: 7, size: 0.95, tint: [0.2, 0.17, 0.14] });
      this.pulse(x, y + 1.9, z, "#ff8a40", 130, 0.6);
      this.marks.add(MARK.scorch, x, z, 2.1, { a: 0.9, life: 60 });
      this.marks.add(MARK.shock, x, z, 0.6, { grow: 20, life: 0.4, fade: 0.4, r: 1.6, g: 1, b: 0.6, a: 0.2 });
    } else if (e.how === "ringout") {
      this.sparks(x, y, z, 60, [e.vx * 0.05, 0.5, -e.vy * 0.05], 0.6, 11);
      this.dust(x, z, 9, { speed: 3 });
    } else this.dust(x, z, 5, { speed: 1.6 });
  }

  update(dt: number, camera: THREE.Camera) {
    this.time += dt;
    this.drawBolts(dt);
    for (const p of this.pulses) {
      p.t += dt;
      const k = Math.max(0, 1 - p.t / p.life);
      p.light.intensity = p.peak * k * k;
    }
    this.marks.update(dt);
    this.parts.update(dt, camera);
  }
}
