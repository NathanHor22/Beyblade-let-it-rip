import * as THREE from "three";
import { MAX_SPIN, type Blade, type Build, type Finish } from "@ripcore/game";
import type { Assets } from "./assets.ts";
import type { Debris } from "./debris.ts";
import { steelMaterial, type Steel } from "./steel.ts";
import { bowl } from "./world.ts";

const RAD = Math.PI / 180;
const UP = new THREE.Vector3(0, 1, 0);
const polar = (r: number, a: number, h = 0) => new THREE.Vector3(Math.cos(a) * r, h, -Math.sin(a) * r);
const ease = (v: number, to: number, dt: number, speed: number) => v + (to - v) * (1 - Math.exp(-dt * speed));

/** A springy value: overshoots and settles, which is what makes metal feel heavy. */
class Spring {
  v = 0;
  s = 0;
  constructor(private stiff: number, private damp: number) {}
  step(target: number, dt: number) {
    const n = Math.ceil(dt / 0.008);
    for (let i = 0; i < n; i++) {
      this.s += ((target - this.v) * this.stiff - this.s * this.damp) * (dt / n);
      this.v += (this.s * dt) / n;
    }
    return this.v;
  }
}

const blurShader = {
  vertexShader: "varying vec2 vP; void main(){ vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
  fragmentShader: /* glsl */ `
    uniform vec3 uPaint; uniform float uAmount, uTurn; varying vec2 vP;
    float h(float n) { return fract(sin(n * 91.7) * 4375.5); }
    float n1(float x) { float i = floor(x); return mix(h(i), h(i + 1.0), smoothstep(0.0, 1.0, fract(x))); }
    void main() {
      float r = length(vP), a = atan(vP.y, vP.x) + uTurn;
      float rim = smoothstep(0.84, 0.90, r) * (1.0 - smoothstep(1.02, 1.17, r));
      float bands = 0.35 + 0.65 * n1(r * 46.0);
      float sweep = pow(0.5 + 0.5 * cos(a * 3.0), 2.0);
      vec3 c = mix(uPaint * 0.85, vec3(0.55, 0.57, 0.60), n1(r * 31.0 + 7.0) * 0.35);
      float al = rim * bands * (0.30 + 0.55 * sweep) * uAmount;
      gl_FragColor = vec4(c * al, al);
    }`,
};

/** Coloured ring on the floor under each blade. It doubles as the spin gauge. */
const gaugeShader = {
  vertexShader: /* glsl */ `
    uniform vec3 uAt; varying vec2 vP;
    void main() {
      vP = position.xz;
      vec3 p = vec3(position.x + uAt.x, 0.0, position.z + uAt.z);
      p.y = 1.1 * dot(p.xz, p.xz) / 72.25 + 0.035;
      gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform vec3 uInk; uniform float uSpin, uShow, uTime, uLow; varying vec2 vP;
    void main() {
      float r = length(vP), t = atan(vP.x, vP.y) / 6.28318 + 0.5;
      float px = fwidth(r) * 1.2;
      float track = smoothstep(px, 0.0, abs(r - 1.42) - 0.135);
      float outer = smoothstep(px, 0.0, abs(r - 1.42) - 0.095);
      float cut = fwidth(t);
      float live = 1.0 - smoothstep(uSpin - cut, uSpin + cut, t);
      float blink = mix(1.0, 0.45 + 0.55 * step(0.0, sin(uTime * 14.0)), uLow);
      // Lost spin stays visible as an empty black track, so a glance is enough.
      vec3 c = uInk * outer * live * blink;
      float a = max(track * 0.72, outer * live) * uShow;
      gl_FragColor = vec4(c * uShow, a);
    }`,
};

export interface Look {
  paint: string;
  ink: string;
  ring: string;
  seed: number;
}

export class BladeModel {
  group = new THREE.Group();
  metal: Steel;
  /** The same wear and light on parts that are painted all over. */
  private body_: Steel;
  /** World position, a little above the floor. */
  at = new THREE.Vector3();
  turn = 0;
  /** Radians per second as drawn. */
  rate = 0;
  heat = 0;
  gauge: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private spinner = new THREE.Group();
  private body = new THREE.Group();
  private sun: THREE.Mesh;
  private planets: THREE.Mesh[] = [];
  private ringgear: THREE.Mesh;
  private rams: THREE.Mesh[] = [];
  private armour: THREE.Mesh[] = [];
  private iris: THREE.Mesh[] = [];
  private cores: THREE.Mesh[] = [];
  private spring: THREE.Mesh;
  private hub: THREE.Mesh;
  private disc: THREE.Mesh;
  private tip: THREE.Mesh;
  private blur: THREE.Mesh<THREE.RingGeometry, THREE.ShaderMaterial>;
  private gears = 0;
  private punch = new Spring(900, 22);
  private squash = new Spring(700, 16);
  private leanX = new Spring(120, 9);
  private leanZ = new Spring(120, 9);
  private deploy = new Spring(260, 17);
  private opening = 14;
  private wobble = 0;
  private flash = 0;
  private frost = 0;
  private jolt = new THREE.Vector2();
  private torn = 0;
  private lastV = new THREE.Vector2();
  private time = 0;
  private gone: { how: Finish; t: number; v: THREE.Vector3; ph: number } | null = null;

  constructor(assets: Assets, readonly build: Build, look: Look, private debris?: Debris) {
    const p = assets.parts;
    const make = { paint: look.paint, scale: 0.62, seed: look.seed, bump: 0.011, wear: 0.15 };
    this.metal = steelMaterial(assets.tile, make);
    this.body_ = steelMaterial(assets.tile, { ...make, body: true });
    Object.assign(this.body_.u, this.metal.u);
    const e = new THREE.Color(look.ink);
    this.metal.u.uGlow.value.setRGB(e.r ** 1.4, e.g ** 1.4, e.b ** 1.4).multiplyScalar(1.3);
    const painted = /^(chassis|hub|disc_|ram|core_wild)/;
    const add = (name: string, a = 0, at?: THREE.Vector3, into: THREE.Object3D = this.spinner) => {
      const m = new THREE.Mesh(p[name], painted.test(name) ? this.body_ : this.metal);
      m.rotation.y = a;
      if (at) m.position.copy(at);
      m.castShadow = true;
      m.receiveShadow = true;
      into.add(m);
      return m;
    };
    add("chassis");
    this.ringgear = add("ringgear");
    this.sun = add("sun");
    this.sun.castShadow = this.ringgear.castShadow = false;
    for (let k = 0; k < 3; k++) {
      const a = k * 120 * RAD;
      const g = add("planet", a, polar(0.528, a));
      g.castShadow = false;
      this.planets.push(g);
      const b = (60 + k * 120) * RAD;
      this.rams.push(add("ram", b));
      this.armour.push(add(`ring_${build.ring}`, b));
    }
    this.disc = add(`disc_${build.disc}`);
    this.tip = add(`tip_${build.tip}`);
    this.spring = add("spring");
    this.spring.castShadow = this.tip.castShadow = false;
    this.hub = add("hub");
    this.hub.castShadow = false;
    for (let k = 0; k < 7; k++) {
      const a = (k * Math.PI * 2) / 7;
      const m = add("iris", a, polar(0.183, a, 0.524));
      m.castShadow = false;
      this.iris.push(m);
    }
    const spots = build.core === "overdrive" ? [0, 60, 120, 180, 240, 300] : [30, 150, 270];
    for (const d of spots) this.cores.push(add(`core_${build.core}`, d * RAD, build.core === "leech" ? polar(0.27, d * RAD, 0.5) : undefined));

    // Mirrored for the other spin direction, so every hook and tooth still leads into the hit.
    this.spinner.scale.z = build.dir;

    const ring = new THREE.RingGeometry(0.82, 1.2, 72, 1).rotateX(-Math.PI / 2);
    this.blur = new THREE.Mesh(ring, new THREE.ShaderMaterial({
      ...blurShader, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { uPaint: { value: new THREE.Color(look.paint) }, uAmount: { value: 0 }, uTurn: { value: 0 } },
    }));
    this.blur.position.y = 0.49;
    this.body.add(this.spinner, this.blur);
    this.group.add(this.body);

    this.gauge = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 3.2, 14, 14).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
      ...gaugeShader, transparent: true, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { uAt: { value: this.at }, uInk: { value: new THREE.Color(look.ring) }, uSpin: { value: 1 }, uShow: { value: 0 }, uTime: { value: 0 }, uLow: { value: 0 } },
    }));
    this.gauge.frustumCulled = false;
    this.gauge.renderOrder = 1;
  }

  /** A blow from direction (x, z), pointing the way the blade is thrown. */
  hit(power: number, x: number, z: number) {
    this.punch.s += 1.5 + power * 4.5;
    this.squash.s -= power * 2.2;
    this.leanX.s += z * power * 7;
    this.leanZ.s -= x * power * 7;
    this.wobble = Math.min(1, this.wobble + power * 0.75);
    this.flash = Math.max(this.flash, power * 0.5);
    this.jolt.set((Math.random() - 0.5) * power * 0.06, (Math.random() - 0.5) * power * 0.06);
  }

  land() {
    this.squash.s -= 3.4;
    this.wobble = 0.6;
    this.punch.s += 3;
  }

  thrust() {
    this.punch.s += 5.5;
  }

  chill() {
    this.frost = 1;
  }

  /** Places the blade straight from the simulation. */
  follow(b: Blade, dt: number) {
    const r = Math.hypot(b.x, b.y);
    let h = bowl(r);
    if (b.air > 0) h += Math.sin(Math.min(1, (0.34 - b.air) / 0.34) * Math.PI) * 0.9 + (b.air / 0.34) * 1.6;
    if (b.exiting) h += Math.max(0, r - 8.2) * 0.35;
    this.at.set(b.x, h, -b.y);
    const active = b.special > 0;
    this.pose(dt, {
      spin: b.spin / MAX_SPIN, meter: b.meter / 100, wear: b.wear, active, ready: b.meter >= 100 || active,
      vx: b.vx, vz: -b.vy, hot: active ? 1 : b.burn > 0 ? 0.5 : b.burnout > 0 ? 0.35 : 0,
    });
    if (b.chill <= 0) this.frost = ease(this.frost, b.build.element === "frost" ? 0.3 + 0.25 * +active : 0, dt, 1.5);
    this.gauge.material.uniforms.uSpin.value = Math.min(1, b.spin / MAX_SPIN);
    this.gauge.material.uniforms.uLow.value = b.spin < 160 ? 1 : 0;
    this.gauge.material.uniforms.uShow.value = ease(this.gauge.material.uniforms.uShow.value, b.air > 0 || b.exiting ? 0 : 1, dt, 9);
  }

  pose(dt: number, s: { spin: number; meter: number; wear: number; active: boolean; ready: boolean; vx: number; vz: number; hot: number }) {
    this.time += dt;
    const over = s.active && this.build.core === "overdrive";
    this.rate = this.build.dir * (s.spin > 0 ? 3 + 27 * Math.min(1, s.spin) + (over ? 8 : 0) : 0);
    this.turn += this.rate * dt;
    this.spinner.rotation.y = this.turn;

    // Gears run off the hub, faster when the special is charged.
    this.gears += dt * (1.5 + 7 * s.meter + (s.active ? 14 : 0)) * (s.spin > 0 ? 1 : 0.15);
    this.sun.rotation.y = this.gears;
    this.ringgear.rotation.y = (-this.gears * 18) / 42;
    this.planets.forEach((g, k) => (g.rotation.y = (k * 120 + 195) * RAD - this.gears * 1.5));

    const dep = this.deploy.step(s.active ? 1 : 0, dt);
    this.opening = ease(this.opening, s.ready ? 38 : 14 + 5 * Math.sin(this.time * 3) * s.meter, dt, 9);
    this.iris.forEach((m, k) => (m.rotation.y = (k * 360 / 7 - this.opening) * RAD));

    const out = this.punch.step(s.active ? 0.02 : 0, dt);
    const slide = Math.max(-0.01, Math.min(0.075, out));
    this.rams.forEach((m, k) => m.position.copy(polar(slide * 0.9, (60 + k * 120) * RAD)));
    const loose = [s.wear > 0.3 ? (s.wear - 0.3) * 1.2 : 0, s.wear > 0.55 ? (s.wear - 0.55) * 1.3 : 0, s.wear > 0.75 ? (s.wear - 0.75) * 0.8 : 0];
    this.armour.forEach((m, k) => {
      const a = (60 + k * 120) * RAD;
      const rattle = loose[k] * Math.sin(this.time * (47 + k * 9)) * 0.06;
      m.position.copy(polar(slide + loose[k] * 0.045, a, loose[k] * 0.05 + rattle * 0.4));
      m.rotation.set(0, a + loose[k] * 0.12, 0);
      m.rotateX(rattle + loose[k] * 0.16);
      m.rotateZ(loose[k] * 0.13);
    });
    // Two of the three plates tear off for good as a blade nears the end.
    const due = s.wear > 0.93 ? 2 : s.wear > 0.72 ? 1 : 0;
    while (this.torn < due) {
      const plate = this.armour[this.torn++];
      this.debris?.throw(plate, this.metal, new THREE.Vector3(s.vx * 0.4, 5.5, s.vz * 0.4), 4);
      plate.visible = false;
    }

    this.cores.forEach((m, k) => {
      if (this.build.core === "leech") m.rotation.y = (30 + k * 120 + 100 - 92 * dep) * RAD;
      else if (this.build.core === "wild") {
        const a = (30 + k * 120) * RAD + this.gears * 0.7 * dep;
        m.rotation.y = a;
        m.position.copy(polar(0.18 * dep - 0.05 * (1 - dep), a, 0.02 * dep));
      } else m.scale.setScalar(0.92 + 0.16 * dep + (s.active ? Math.sin(this.time * 70 + k) * 0.02 : 0));
    });

    const sq = this.squash.step(0, dt);
    this.body.position.y = 0.02 + Math.max(-0.075, Math.min(0.2, sq));
    this.spring.scale.y = 1 - Math.max(-0.2, Math.min(0.4, -sq * 3));
    this.tip.position.y = this.spring.position.y = Math.min(0.06, Math.max(0, -sq * 0.8));

    // Lean into the slope and the turn, and stagger as the spin runs out.
    const ax = (s.vx - this.lastV.x) / Math.max(dt, 1e-3);
    const az = (s.vz - this.lastV.y) / Math.max(dt, 1e-3);
    this.lastV.set(s.vx, s.vz);
    const cap = (v: number) => Math.max(-0.16, Math.min(0.16, v));
    const lx = this.leanX.step(cap(az * 0.0022 + s.vz * 0.007), dt);
    const lz = this.leanZ.step(cap(-ax * 0.0022 - s.vx * 0.007), dt);
    this.wobble *= Math.exp(-dt * 2.2);
    const weak = s.spin > 0 ? Math.max(0, 1 - s.spin / 0.32) : 0;
    const w = weak * 0.24 + this.wobble * 0.13;
    const ph = this.time * (7 + 9 * (1 - weak)) * this.build.dir;
    const slope = 2.2 / 72.25;
    const n = new THREE.Vector3(-this.at.x * slope + -lz + Math.cos(ph) * w, 1, -this.at.z * slope + lx + Math.sin(ph) * w).normalize();
    this.group.quaternion.setFromUnitVectors(UP, n.normalize());
    this.jolt.multiplyScalar(Math.exp(-dt * 18));
    this.group.position.set(this.at.x + this.jolt.x, this.at.y, this.at.z + this.jolt.y);

    this.heat = ease(this.heat, s.hot, dt, s.hot > this.heat ? 5 : 1.4);
    this.flash *= Math.exp(-dt * 16);
    const u = this.metal.u;
    // Even a fresh blade has been through a few fights.
    u.uWear.value = 0.12 + 0.6 * s.wear;
    u.uSpin.value = s.spin;
    u.uHeat.value = this.build.core === "overdrive" && s.active ? 1 : this.heat * 0.6;
    u.uFrost.value = this.frost * 0.66;
    u.uFlash.value = this.flash;
    u.uCore.value = s.ready ? 2.6 + 1.2 * Math.sin(this.time * 11) : 0.5 + s.meter * 0.9;
    this.blur.material.uniforms.uAmount.value = Math.min(1, Math.max(0, s.spin * 1.35 - 0.2));
    this.blur.material.uniforms.uTurn.value = this.turn;
    this.gauge.material.uniforms.uTime.value = this.time;
  }

  /** Out of the fight: burst apart, get thrown clear, or topple over. */
  end(how: Finish, vx: number, vz: number) {
    this.gone = { how, t: 0, v: new THREE.Vector3(vx, how === "ringout" ? 4.2 : 0, vz), ph: Math.random() * 6 };
    if (how === "burst") this.explode(vx, vz);
  }

  /** Keeps a beaten blade moving: a coin-like wobble to rest, or a tumble down the chute. */
  after(dt: number) {
    const g = this.gone;
    if (!g || g.how === "burst") return;
    g.t += dt;
    this.time += dt;
    this.gauge.material.uniforms.uShow.value *= Math.exp(-dt * 6);
    this.heat = ease(this.heat, 0, dt, 2);
    this.metal.u.uSpin.value *= Math.exp(-dt * 5);
    this.metal.u.uCore.value *= Math.exp(-dt * 4);
    this.metal.u.uHeat.value = this.heat * 0.6;
    this.blur.material.uniforms.uAmount.value *= Math.exp(-dt * 6);
    this.rate *= Math.exp(-dt * (g.how === "spinout" ? 1.6 : 0.4));
    this.turn += this.rate * dt;
    this.spinner.rotation.y = this.turn;
    if (g.how === "ringout") {
      g.v.y -= 20 * dt;
      this.at.addScaledVector(g.v, dt);
      this.group.position.copy(this.at);
      this.group.rotateOnWorldAxis(new THREE.Vector3(g.v.z, 0, -g.v.x).normalize(), dt * 5.5);
      if (this.at.y < -6) this.group.visible = false;
      return;
    }
    g.v.multiplyScalar(Math.exp(-dt * 2.6));
    this.at.addScaledVector(g.v, dt);
    const r = Math.hypot(this.at.x, this.at.z);
    if (r > 7.4) this.at.multiplyScalar(7.4 / r);
    this.at.y = bowl(Math.hypot(this.at.x, this.at.z));
    // The rim touches down and rolls around, faster and flatter, then stops dead.
    const roll = Math.max(0, 1 - g.t / 2.2);
    g.ph += dt * (9 + 16 * (1 - roll)) * this.build.dir * (roll > 0 ? 1 : 0);
    const tilt = Math.min(1, g.t * 5) * (0.17 + 0.17 * roll);
    const slope = 2.2 / 72.25;
    const n = new THREE.Vector3(-this.at.x * slope + Math.cos(g.ph) * tilt, 1, -this.at.z * slope + Math.sin(g.ph) * tilt).normalize();
    this.group.quaternion.setFromUnitVectors(UP, n);
    this.group.position.copy(this.at);
  }

  /** Throws every part across the pit. */
  private explode(vx: number, vz: number) {
    if (!this.debris) return;
    const parts = [...this.armour.filter((m) => m.visible), ...this.planets, this.sun, this.hub, this.disc, this.tip, this.ringgear, ...this.rams, ...this.cores.slice(0, 3)];
    for (const m of parts) {
      const v = new THREE.Vector3().setFromMatrixPosition(m.matrixWorld).sub(this.at);
      m.geometry.boundingSphere ?? m.geometry.computeBoundingSphere();
      v.add(m.geometry.boundingSphere!.center.clone().applyQuaternion(m.getWorldQuaternion(new THREE.Quaternion())));
      v.y = 0;
      v.normalize().multiplyScalar(2.5 + Math.random() * 6);
      v.add(new THREE.Vector3(vx * 0.35, 4 + Math.random() * 7, vz * 0.35));
      this.debris.throw(m, m.material as Steel, v, 9);
    }
    this.group.visible = false;
    this.gauge.visible = false;
  }

  dispose() {
    this.group.removeFromParent();
    this.gauge.removeFromParent();
    this.blur.geometry.dispose();
    this.blur.material.dispose();
    this.gauge.geometry.dispose();
    this.gauge.material.dispose();
    this.metal.dispose();
    this.body_.dispose();
  }
}
