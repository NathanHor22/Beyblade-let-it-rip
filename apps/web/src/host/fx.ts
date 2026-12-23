import * as THREE from "three";
import { type Blade, type ElementId, type SimEvent } from "@ripcore/game";
import type { Assets } from "./assets.ts";
import type { BladeModel } from "./blade.ts";
import { MARK, Marks, Particles, premultiplied } from "./particles.ts";
import { FireTrail } from "./trail.ts";
import { bowl } from "./world.ts";

const R = Math.random;
const spread = (n: number) => (R() - 0.5) * 2 * n;
const floorAt = (x: number, z: number) => bowl(Math.min(9, Math.hypot(x, z)));
type Rgb = [number, number, number];

/**
 * Everything a blade gives off is in its owner's colour. The element only decides the shape: flames, a funnel, bolts or mist.
 * `fire` keeps a pale core, so it still reads as something burning.
 */
const TINT: { fire: Rgb; spark: Rgb; bolt: Rgb; mist: Rgb }[] = [
  { fire: [2.9, 0.62, 0.20], spark: [11, 3.6, 1.6], bolt: [2.0, 0.25, 0.16], mist: [0.62, 0.36, 0.34] },
  { fire: [2.6, 2.0, 0.22], spark: [10, 6.4, 0.9], bolt: [1.7, 1.05, 0.08], mist: [0.62, 0.56, 0.36] },
  { fire: [0.08, 2.3, 1.45], spark: [2.6, 10, 5.4], bolt: [0.14, 1.7, 0.75], mist: [0.34, 0.60, 0.48] },
  { fire: [1.55, 0.52, 3.0], spark: [6.2, 3.4, 12], bolt: [0.85, 0.28, 2.1], mist: [0.50, 0.38, 0.68] },
];
const LIGHT = ["#ff2410", "#ffb81e", "#18e07a", "#8a3dff"];
/** Bright paint needs less light. Without this the yellow blade burns out to white and nobody can tell whose it is. */
const LUX = [0.7, 0.32, 0.7, 1];
/** Loose steel that belongs to nobody. */
const HOT: Rgb = [9, 8.2, 7];
const DUST: Rgb = [0.36, 0.40, 0.46];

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
  halo: Rgb;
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
        uniforms: { uTile: { value: a.tile }, uTime: { value: 0 }, uGrow: { value: 0 }, uAmount: { value: 0 }, uDir: { value: 1 }, uTint: { value: new THREE.Color(...TINT[i].mist).multiplyScalar(1.35) } },
      }));
      mesh.frustumCulled = false;
      mesh.renderOrder = 9;
      mesh.visible = false;
      this.vortex.push({ mesh, amount: 0 });
      const trail = new FireTrail(a.tile, TINT[i].fire);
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

  sparks(x: number, y: number, z: number, n: number, dir: Rgb, cone: number, speed: number, hot = 1, tint = HOT) {
    for (let i = 0; i < n * this.detail; i++) {
      const s = speed * (0.25 + R() * 0.95);
      this.parts.add("marks", {
        x, y, z, frame: MARK.glow,
        vx: (dir[0] + spread(cone)) * s, vy: (dir[1] + spread(cone) * 0.8) * s * 0.75 + R() * 2.5, vz: (dir[2] + spread(cone)) * s,
        life: 0.16 + R() * R() * 0.6, lift: -19, drag: 0.9, streak: 0.011 + R() * 0.012, thick: 0.014 + R() * 0.016,
        r: tint[0] * hot, g: tint[1] * hot, b: tint[2] * hot, cover: 0, bounce: true, inn: 0.18, out: 0.6,
      });
    }
  }

  private dust(x: number, z: number, n: number, o: { speed?: number; size?: number; tint?: Rgb; cover?: number; vx?: number; vz?: number; up?: number } = {}) {
    const [r, g, b] = o.tint ?? DUST;
    for (let i = 0; i < n * this.detail; i++) {
      const a = R() * 6.283;
      const s = (o.speed ?? 2) * (0.4 + R());
      const d = 0.2 + R() * 0.5;
      this.parts.add("dust", {
        x: x + Math.cos(a) * d, z: z + Math.sin(a) * d, y: floorAt(x, z) + 0.15 + R() * 0.15,
        vx: Math.cos(a) * s + (o.vx ?? 0), vz: Math.sin(a) * s + (o.vz ?? 0), vy: (o.up ?? 0.7) * (0.5 + R()),
        size: (o.size ?? 0.7) * (0.6 + R() * 0.7), grow: 1.0, life: 0.4 + R() * 0.45, frame: 5 + R() * 4, fps: 26, rot: spread(3), turn: spread(1),
        r, g, b, cover: o.cover ?? 0.28, drag: 3.2, inn: 0.08, out: 0.7,
      });
    }
  }

  /** A loose, torn billow of fire. */
  private flame(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, tint: Rgb, heat = 1) {
    size *= this.fill;
    this.parts.add("blast", {
      x, y, z, vx: vx + spread(0.7), vy: vy + spread(0.4), vz: vz + spread(0.7),
      size: size * 0.86, grow: size * 1.25, life: 0.24 + R() * 0.26, frame: 13 + R() * 7, fps: 24 + R() * 10, rot: spread(3), turn: spread(1.6),
      r: tint[0] * heat, g: tint[1] * heat, b: tint[2] * heat, power: 1.9, cover: 0.85, drag: 3.0, lift: 6.0, inn: 0.16, out: 0.7,
    });
  }

  /** A jet still attached to its nozzle. Left to fly free these look like glowing sausages, so they live very briefly. */
  private jet(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, tint: Rgb, heat = 1) {
    this.parts.add(R() < 0.5 ? "stream" : "stream2", {
      x, y, z, vx, vy, vz, size: size * this.fill, grow: size, life: 0.07 + R() * 0.07, frame: R() * 31, fps: 34,
      r: tint[0] * 0.85 * heat, g: tint[1] * 0.85 * heat, b: tint[2] * 0.85 * heat, power: 2.1, cover: 0.7, align: 0.6, inn: 0.35, out: 0.65,
    });
  }

  private embers(x: number, y: number, z: number, n: number, tint: Rgb, speed = 2) {
    for (let i = 0; i < n * this.detail; i++) {
      this.parts.add("marks", {
        x, y, z, frame: MARK.glow, vx: spread(speed), vz: spread(speed), vy: 1 + R() * 3, life: 0.35 + R() * 0.6, lift: 0.6, drag: 1.1,
        streak: 0.012, thick: 0.02 + R() * 0.014, r: tint[0] * 0.6, g: tint[1] * 0.6, b: tint[2] * 0.6, cover: 0, inn: 0,
      });
    }
  }

  private blast(x: number, y: number, z: number, size: number, tint: Rgb, fps = 40) {
    // Skips the first frames, where the fireball is still a smooth ball. The impact flash covers the jump.
    this.parts.add("blast", { x, y, z, size, grow: size * 0.5, life: 23 / fps, frame: 8, fps, r: tint[0], g: tint[1], b: tint[2], power: 2.0, cover: 1, inn: 0, out: 0.3, rot: spread(3), vy: 0.8 });
  }

  private smoke(x: number, y: number, z: number, size: number, tone: number, cover: number) {
    this.parts.add("dust", { x, y, z, vy: 1.6 + R(), vx: spread(0.5), vz: spread(0.5), size, grow: 1.15, life: 1.05, frame: 8.5, fps: 13, r: tone, g: tone * 0.92, b: tone * 0.88, cover, drag: 0.65, rot: spread(3), turn: spread(0.9), inn: 0.22, out: 0.7 });
  }

  private bolt(a: THREE.Vector3, b: THREE.Vector3, halo: Rgb, width: number, gain: number, life = 0.09, rough = 0.2) {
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
    this.bolts.push({ t: 0, life, pts, width, gain, halo });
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
        // A thin hot core inside a slim halo, both in the owner's colour. Any wider or whiter and a storm hides the blade.
        this.parts.add("marks", { ...m, streak: 0.85, thick: w, r: (1.6 + 5 * b.halo[0]) * k, g: (1.6 + 5 * b.halo[1]) * k, b: (1.6 + 5 * b.halo[2]) * k });
        if (i % 2 === 0) this.parts.add("marks", { ...m, streak: 1.1, thick: w * 5, r: b.halo[0] * k * 0.6, g: b.halo[1] * k * 0.6, b: b.halo[2] * k * 0.6, cover: 0.12 });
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

  /** The element's constant presence: barely there at rest, a storm during the special. */
  aura(i: number, m: BladeModel, b: Blade, dt: number, rivals: Blade[]) {
    const { x, y, z } = m.at;
    const el = b.build.element;
    const v = Math.hypot(b.vx, b.vy);
    const spin = Math.min(1, b.spin / 700);
    const active = b.special > 0;
    const force = active ? 1 : (0.06 + 0.12 * Math.min(1, v / 13) + (b.dashTime > 0 ? 0.45 : 0)) * (0.35 + 0.65 * spin);
    const s: Spot = { i, m, b, x, y, z, v, active, force, dt };

    const light = this.glow[i];
    light.position.set(x, y + 2.1, z);
    light.color.set(LIGHT[b.id]);
    const flick = el === "fire" ? 0.8 + 0.2 * Math.sin(this.time * 31 + i) * Math.sin(this.time * 17) + R() * 0.15 : el === "lightning" ? (R() < 0.25 ? 1.8 : 0.55) : 1;
    light.intensity = flick * (3 + 11 * force) * LUX[b.id] * (this.calm ? 0.6 : 1);

    if (el === "fire") this.fire(s);
    else if (el === "wind") this.wind(s);
    else if (el === "lightning") this.lightning(s, rivals);
    else this.frost(s);
    this.funnel(i, m, b, el === "wind" ? (active ? 1 : 0.12 + force * 0.8) : 0, spin, dt);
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
    const tint = TINT[b.id].fire;
    for (let n = this.tick(`fire${i}`, 16 + 104 * force + 2 * v, dt); n > 0; n--) {
      const p = this.port(s);
      const q = (2.4 + 3.2 * force) * (0.7 + R() * 0.6);
      const out = 1.1 + 2.0 * force;
      if (R() < 0.7) this.flame(p.px, y + 0.3 + R() * 0.12, p.pz, p.tx * q + b.vx * 0.2 + p.cx * out, 1.1 + 2.4 * force * R(), p.tz * q - b.vy * 0.2 + p.cz * out, 0.24 + 0.3 * force + R() * 0.2, tint, 0.85 + 0.3 * force);
      else this.jet(x + p.cx * 1.05, y + 0.34, z + p.cz * 1.05, p.tx * q + b.vx + p.cx * out, 0.9 + 1.4 * R(), p.tz * q - b.vy + p.cz * out, 0.24 + 0.26 * force + R() * 0.12, tint);
    }
    this.trails[i].update(this.time, dt, s.m.at, Math.min(1, Math.max(0, (v - 3.5) / 7)) * (0.42 + 0.58 * force));
    for (let n = this.tick(`ember${i}`, 26 * force, dt); n > 0; n--) this.embers(x + spread(0.9), y + 0.5, z + spread(0.9), 1, tint, 1.6);
    if (active && this.tick(`scorch${i}`, 6, dt)) this.marks.add(R() < 0.5 ? MARK.scorch : MARK.scorch2, x + spread(0.3), z + spread(0.3), 0.8 + R() * 0.5, { a: 0.28, life: 4, fade: 3 });
  }

  private wind(s: Spot) {
    const { i, b, x, y, z, active, force, dt } = s;
    const dir = b.build.dir;
    const mist = TINT[b.id].mist;
    for (let n = this.tick(`wind${i}`, 34 * force, dt); n > 0; n--) {
      const a = R() * 6.283;
      const r = 0.95 + R() * 0.6;
      const q = (3.5 + 5 * force) * dir;
      const pale = 0.6 + R() * 0.5;
      this.parts.add("dust", {
        x: x + Math.cos(a) * r, y: y + 0.08 + R() * 0.3, z: z - Math.sin(a) * r, vx: -Math.sin(a) * q + b.vx * 0.55, vz: -Math.cos(a) * q - b.vy * 0.55, vy: 0.5 + 2.6 * force * R(),
        size: 0.26 + 0.22 * R(), grow: 1.0, life: 0.35 + R() * 0.4, frame: 10 + R() * 6, fps: 22, rot: spread(3), turn: dir * 3, r: pale * mist[0], g: pale * mist[1], b: pale * mist[2], cover: 0.3, drag: 1.4, inn: 0.2, out: 0.7,
        orbit: { x, z }, swirl: 5 * dir,
      });
    }
    // Grit caught in the funnel.
    for (let n = this.tick(`grit${i}`, 70 * force, dt); n > 0; n--) {
      const a = R() * 6.283;
      const r = 1 + R() * 0.7;
      const q = (7 + 7 * force) * dir;
      const c = 0.5 + R();
      this.parts.add("marks", { x: x + Math.cos(a) * r, y: y + R() * 0.7, z: z - Math.sin(a) * r, vx: -Math.sin(a) * q, vz: -Math.cos(a) * q, vy: 1.5 + R() * 3 * force, frame: MARK.glow, streak: 0.014, thick: 0.012 + R() * 0.014, life: 0.3 + R() * 0.4, r: c * mist[0], g: c * mist[1], b: c * mist[2], cover: 0.9, drag: 1.2, lift: -3, orbit: { x, z }, swirl: 7 * dir });
    }
    if ((active || b.dashTime > 0) && this.tick(`sweep${i}`, 2.5, dt)) this.marks.add(MARK.swept, x + spread(0.4), z + spread(0.4), 1.2 + R() * 0.8, { a: 0.09, r: 0.3, g: 0.34, b: 0.4, life: 2, fade: 1.6 });
  }

  private lightning(s: Spot, rivals: Blade[]) {
    const { i, b, x, y, z, active, force, dt } = s;
    const { bolt, spark } = TINT[b.id];
    for (let n = this.tick(`arc${i}`, 3 + 38 * force, dt); n > 0; n--) {
      const p = this.port(s);
      const a = p.a + spread(1.5);
      const far = active ? 1.6 + R() * 1.6 : 1.15 + R() * 0.7;
      const to = new THREE.Vector3(x + Math.cos(a) * far, 0, z - Math.sin(a) * far);
      if (R() < 0.4) to.set(x + Math.cos(a) * 0.35, y + 0.6 + R() * 0.3, z - Math.sin(a) * 0.35);
      else to.y = floorAt(to.x, to.z) + 0.03;
      this.bolt(new THREE.Vector3(p.px, y + 0.42, p.pz), to, bolt, 0.022 + 0.016 * force, 0.8 + 0.5 * force, 0.05 + R() * 0.07, 0.24);
      if (active && R() < 0.2) this.marks.add(MARK.bolt, to.x, to.z, 0.35 + R() * 0.4, { a: 0.4, life: 3, fade: 2 });
    }
    if (active) {
      for (const o of rivals) {
        if (o.id === b.id || !o.alive || Math.hypot(o.x - b.x, o.y - b.y) > 5.5) continue;
        if (this.tick(`leap${i}`, 5, dt)) this.bolt(new THREE.Vector3(x, y + 0.6, z), new THREE.Vector3(o.x, floorAt(o.x, o.y) + 0.5, -o.y), bolt, 0.045, 1.4, 0.12, 0.2);
      }
    }
    for (let n = this.tick(`ion${i}`, 34 * force, dt); n > 0; n--) this.parts.add("marks", { x: x + spread(1.1), y: y + 0.4 + R() * 0.4, z: z + spread(1.1), frame: MARK.glow, vx: spread(5), vy: spread(4), vz: spread(5), streak: 0.01, thick: 0.012, life: 0.14 + R() * 0.15, r: spark[0], g: spark[1], b: spark[2], cover: 0 });
  }

  private frost(s: Spot) {
    const { i, b, x, y, z, v, active, force, dt } = s;
    const { mist } = TINT[b.id];
    for (let n = this.tick(`mist${i}`, 2 + 26 * force, dt); n > 0; n--) {
      const p = this.port(s);
      const q = 1.4 + 2.2 * force;
      this.parts.add("dust", { x: p.px, y: y + 0.12 + R() * 0.12, z: p.pz, vx: p.tx * q + b.vx * 0.18 + p.cx, vz: p.tz * q - b.vy * 0.18 + p.cz, vy: 0.15 + R() * 0.3, size: 0.42 + R() * 0.3, grow: 0.95, life: 0.8 + R() * 0.7, frame: 7 + R() * 5, fps: 15, rot: spread(3), turn: spread(0.7), r: mist[0], g: mist[1], b: mist[2], cover: 0.26, drag: 2.4, lift: -0.25, inn: 0.15, out: 0.75 });
    }
    for (let n = this.tick(`ice${i}`, 48 * force, dt); n > 0; n--) this.parts.add("marks", { x: x + spread(1.2), y: y + 0.2 + R() * 0.7, z: z + spread(1.2), frame: MARK.glow, vx: spread(1.8), vy: 0.4 + R() * 1.3, vz: spread(1.8), size: 0.02 + R() * 0.035, life: 0.25 + R() * 0.55, r: 2.4, g: 3.3, b: 4.4, cover: 0, lift: -3 });
    if (active && this.tick(`rime${i}`, 5 * Math.min(1, v / 5), dt)) this.marks.add(MARK.frost, x + spread(0.5), z + spread(0.5), 0.95 + R() * 0.45, { a: 0.3, r: 0.7, g: 0.78, b: 0.86, life: 3, fade: 2.4 });
  }

  /** Core specials, burning, burnout and tip sparks. */
  private wounds(s: Spot) {
    const { i, m, b, x, y, z, v, active, dt } = s;
    const core = b.build.core;
    const { fire, spark } = TINT[b.id];
    if (active && core === "overdrive") {
      for (let n = this.tick(`pipe${i}`, 90, dt); n > 0; n--) {
        const a = m.turn + Math.floor(R() * 6) * (Math.PI / 3);
        const k = R() * dt;
        const px = x + Math.cos(a) * 0.38;
        const pz = z - Math.sin(a) * 0.38;
        if (R() < 0.5) this.jet(px, y + 0.8, pz, Math.cos(a) * 2.2 + b.vx, 3.4, -Math.sin(a) * 2.2 - b.vy, 0.24 + R() * 0.12, fire, 1.1);
        else this.flame(px - b.vx * k, y + 0.95, pz + b.vy * k, Math.cos(a) * 2.2 + b.vx * 0.5, 3.0, -Math.sin(a) * 2.2 - b.vy * 0.5, 0.2 + R() * 0.12, fire);
      }
    }
    if (active && core === "wild" && v > 4) for (let n = this.tick(`scrape${i}`, 70, dt); n > 0; n--) this.sparks(x, y + 0.05, z, 1, [-b.vx / v, 0.25, b.vy / v], 0.35, 9, 1, spark);
    if (active && core === "leech") {
      for (let n = this.tick(`sip${i}`, 40, dt); n > 0; n--) {
        const a = R() * 6.283;
        const d = 1.6 + R() * 1.3;
        this.parts.add("marks", { x: x + Math.cos(a) * d, y: y + 0.4 + R() * 0.7, z: z + Math.sin(a) * d, vx: -Math.cos(a) * d * 2.6, vz: -Math.sin(a) * d * 2.6, vy: -0.3, frame: MARK.glow, streak: 0.05, thick: 0.02, life: 0.33, r: spark[0] * 0.6, g: spark[1] * 0.6, b: spark[2] * 0.6, cover: 0, inn: 0.3 });
      }
    }
    // Burning in the colour of whoever set you alight.
    if (b.burn > 0 && b.build.element !== "fire") for (let n = this.tick(`burn${i}`, 16, dt); n > 0; n--) this.flame(x + spread(0.8), y + 0.4, z + spread(0.8), b.vx * 0.3 + spread(1), 1.6, -b.vy * 0.3 + spread(1), 0.2 + R() * 0.12, TINT[Math.max(0, b.burnBy)].fire, 0.8);
    if (b.burnout > 0) for (let n = this.tick(`cough${i}`, 14, dt); n > 0; n--) this.smoke(x + spread(0.4), y + 0.7, z + spread(0.4), 0.36, 0.03, 0.55);
    // The tip grinds on bare steel at speed.
    if (v > 10) for (let n = this.tick(`tip${i}`, (v - 9.5) * 5, dt); n > 0; n--) this.sparks(x, y + 0.03, z, 1, [-b.vx / v, 0.18, b.vy / v], 0.25, 5, 0.6, spark);
  }

  noAura(i: number, dt = 0.016) {
    this.glow[i].intensity *= 0.8;
    this.trails[i].update(this.time, dt, null, 0);
    const f = this.vortex[i];
    f.amount *= 0.86;
    f.mesh.material.uniforms.uAmount.value = f.amount;
    if (f.amount < 0.02) f.mesh.visible = false;
  }

  private strike(el: ElementId, id: number, x: number, y: number, z: number, power: number) {
    const { fire, bolt, mist, spark } = TINT[id];
    if (el === "fire") {
      this.blast(x, y + 0.3, z, 0.5 + power * 0.6, fire);
      this.embers(x, y, z, 3 + power * 10, fire, 4);
      this.marks.add(MARK.scorch, x, z, 0.6 + power * 0.8, { a: 0.35, life: 4, fade: 3 });
    } else if (el === "wind") {
      this.dust(x, z, 3 + power * 6, { speed: 7, size: 0.6, tint: mist, cover: 0.3 });
      this.marks.add(MARK.shock, x, z, 0.4, { grow: 9, life: 0.35, fade: 0.35, r: mist[0], g: mist[1], b: mist[2], a: 0.3 });
    } else if (el === "lightning") {
      for (let k = 0; k < 2 + power * 4; k++) {
        const a = R() * 6.283;
        const d = 1 + R() * 2.2 * (0.5 + power);
        const tx = x + Math.cos(a) * d;
        const tz = z + Math.sin(a) * d;
        this.bolt(new THREE.Vector3(x, y, z), new THREE.Vector3(tx, floorAt(tx, tz) + 0.05, tz), bolt, 0.04, 1.4, 0.1 + R() * 0.1);
      }
      this.marks.add(MARK.bolt, x, z, 0.8 + power * 0.7, { a: 0.4, life: 4, fade: 3 });
    } else {
      this.dust(x, z, 3 + power * 6, { speed: 3.5, size: 0.62, tint: mist, cover: 0.28, up: 0.4 });
      for (let k = 0; k < 9 * (0.4 + power); k++) this.parts.add("marks", { x, y, z, frame: MARK.glow, vx: spread(8), vy: 2 + R() * 5, vz: spread(8), streak: 0.012, thick: 0.022, lift: -18, life: 0.3 + R() * 0.5, r: spark[0] * 0.5, g: spark[1] * 0.5, b: spark[2] * 0.5, cover: 0.2, bounce: true });
      this.marks.add(MARK.frost, x, z, 0.8 + power * 0.8, { a: 0.4, r: 0.75, g: 0.82, b: 0.9, life: 4, fade: 3 });
    }
  }

  event(e: SimEvent, blades: Blade[]) {
    const get = (id: number) => blades.find((b) => b.id === id)!;
    if (e.k === "hit") this.hit(e, get(e.a), get(e.b));
    else if (e.k === "wall") {
      const y = bowl(8.5) + 0.35;
      const dir = get(e.id).build.dir;
      this.sparks(e.x * 0.985, y, -e.y * 0.985, 5 + e.power * 26, [e.nx * 0.55 - e.ny * 0.8 * dir, 0.35, -(e.ny * 0.55 + e.nx * 0.8 * dir)], 0.36, 7 + e.power * 9, 1, TINT[e.id].spark);
      this.pulse(e.x * 0.9, y + 0.4, -e.y * 0.9, LIGHT[e.id], 40 * e.power * LUX[e.id], 0.12);
    } else if (e.k === "land") {
      this.sparks(e.x, floorAt(e.x, e.y) + 0.05, -e.y, 20, [0, 0.4, 0], 1, 7, 1, TINT[e.id].spark);
      const c = TINT[e.id].bolt;
      this.marks.add(MARK.shock, e.x, -e.y, 0.5, { grow: 8, life: 0.4, fade: 0.4, r: c[0], g: c[1], b: c[2], a: 0.2 });
    } else if (e.k === "launch") this.dust(e.x, -e.y, 3, { speed: 3 });
    else if (e.k === "dash") {
      const y = floorAt(e.x, e.y);
      this.sparks(e.x, y + 0.05, -e.y, 24, [-e.dx, 0.35, e.dy], 0.42, 11, 1, TINT[e.id].spark);
      this.dust(e.x, -e.y, 4, { speed: 2, vx: -e.dx * 4, vz: e.dy * 4 });
      if (get(e.id).build.element === "fire") for (let k = 0; k < 10; k++) this.flame(e.x + spread(0.5), y + 0.3, -e.y + spread(0.5), -e.dx * (3 + R() * 5) + spread(1.2), 1.2 + R() * 1.5, e.dy * (3 + R() * 5) + spread(1.2), 0.42 + R() * 0.3, TINT[e.id].fire, 1.1);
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
      this.sparks(x, y, z, 6 + p * 34, [-e.ny * k, 0.35, -e.nx * k], 0.34 + p * 0.14, 8 + p * 13, 1, TINT[s.id].spark);
    }
    const size = 0.3 + p * 0.7;
    const calm = this.calm ? 0.4 : 1;
    this.parts.add("marks", { x, y, z, frame: MARK.flash, size, grow: size * 3, rot: R() * 6.28, life: 0.075 + p * 0.04, r: 2.6 * calm, g: 2.4 * calm, b: 2.1 * calm, cover: 0, inn: 0, out: 0.8 });
    this.pulse(x, y + 1.3, z, "#fff0dc", 4 + 9 * p, 0.13 + p * 0.08);
    // Only real blows set the element off. Scrapes stay as sparks, so the pit is quiet between big hits.
    if (p > 0.5) {
      const from = a.special > 0 || b.special <= 0 ? a : b;
      this.strike(from.build.element, from.id, x, y, z, p);
    }
    if (e.steal > 0) {
      const [thief, from] = a.special > 0 && a.build.core === "leech" ? [a, b] : [b, a];
      const c = TINT[from.id].spark;
      for (let k = 0; k < 18; k++) this.parts.add("marks", { x: from.x + spread(0.7), y: y + spread(0.2), z: -from.y + spread(0.7), vx: (thief.x - from.x) * 3.4, vz: -(thief.y - from.y) * 3.4, vy: 2.4 * R(), frame: MARK.glow, streak: 0.05, thick: 0.03, life: 0.24 + R() * 0.16, r: c[0], g: c[1], b: c[2], cover: 0, lift: -7 });
    }
  }

  private unleash(b: Blade) {
    const y = floorAt(b.x, b.y);
    const hex = LIGHT[b.id];
    const c = new THREE.Color(hex);
    this.marks.add(MARK.shock, b.x, -b.y, 0.6, { grow: 15, life: 0.45, fade: 0.45, r: c.r * 2.4, g: c.g * 2.4, b: c.b * 2.4, a: 0.2 });
    this.parts.add("marks", { x: b.x, y: y + 0.6, z: -b.y, frame: MARK.glow, size: 2.6, life: 0.3, r: c.r * 0.9, g: c.g * 0.9, b: c.b * 0.9, cover: 0, inn: 0, out: 1 });
    this.pulse(b.x, y + 1.8, -b.y, hex, 60 * LUX[b.id], 0.4);
    this.strike(b.build.element, b.id, b.x, y + 0.4, -b.y, 1);
  }

  private finish(e: Extract<SimEvent, { k: "out" }>) {
    const x = e.x;
    const z = -e.y;
    const y = floorAt(x, z) + 0.4;
    // Everyone should see whose blade that was.
    const { fire, bolt, spark } = TINT[e.id];
    if (e.how === "burst") {
      this.blast(x, y + 0.5, z, 2.0, fire);
      this.sparks(x, y, z, 110, [0, 0.55, 0], 1.1, 17, 1, spark);
      this.embers(x, y, z, 24, fire, 5);
      this.dust(x, z, 7, { speed: 7, size: 0.9 });
      this.pulse(x, y + 1.9, z, LIGHT[e.id], 90, 0.6);
      this.marks.add(MARK.scorch, x, z, 1.9, { a: 0.5, life: 14, fade: 6 });
      this.marks.add(MARK.shock, x, z, 0.6, { grow: 20, life: 0.4, fade: 0.4, r: bolt[0], g: bolt[1], b: bolt[2], a: 0.2 });
    } else if (e.how === "ringout") {
      this.sparks(x, y, z, 44, [e.vx * 0.05, 0.5, -e.vy * 0.05], 0.6, 11, 1, spark);
      this.dust(x, z, 5, { speed: 3 });
    } else this.dust(x, z, 4, { speed: 1.6 });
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
