import * as THREE from "three";
import { PLAYER_COLORS, Sim, seatAngle, type Blade, type Match, type MatchEvent } from "@ripcore/game";
import { loadAssets, type Assets } from "./assets.ts";
import { BladeModel } from "./blade.ts";
import { Debris } from "./debris.ts";
import { Fx } from "./fx.ts";
import { World, bowl, bowlSlope } from "./world.ts";

const PITCH = 0.98;
/** Floor rings, deeper than the page colours, because the film look pales anything bright. */
const RING = ["#f0190a", "#ffb000", "#00c25c", "#7d2cf5"];
const arrowShader = {
  vertexShader: /* glsl */ `
    uniform vec3 uFrom; uniform float uTurn; varying vec2 vP;
    void main() {
      vP = position.xz;
      float c = cos(uTurn), s = sin(uTurn);
      vec2 p = uFrom.xz + vec2(position.x * c + position.z * s, -position.x * s + position.z * c);
      gl_Position = projectionMatrix * viewMatrix * vec4(p.x, 1.1 * dot(p, p) / 72.25 + 0.03, p.y, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform vec3 uInk; uniform float uTime, uShow; varying vec2 vP;
    void main() {
      float w = 0.30 * (1.0 - smoothstep(3.4, 5.0, vP.x));
      float v = vP.x - abs(vP.y) * -1.0;
      float bar = step(0.45, fract(v * 1.35 - uTime * 1.8));
      float a = step(abs(vP.y), w) * bar * smoothstep(1.2, 1.7, vP.x) * uShow;
      gl_FragColor = vec4(uInk * a * 1.5, a * 0.8);
    }`,
};

/** A ring of light on the floor with a beam over it: "roll over this". */
const beaconShader = {
  vertexShader: "varying vec3 vP; void main() { vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
  fragmentShader: /* glsl */ `
    uniform vec3 uInk; uniform float uTime, uShow; varying vec3 vP;
    void main() {
      float r = length(vP.xz), a;
      if (vP.y > 0.001) a = 0.62 * pow(1.0 - vP.y / 2.6, 1.6);
      else {
        float beat = fract(uTime * 0.9);
        a = smoothstep(0.80, 0.86, r) * step(r, 1.12) + 0.30 * step(r, 0.82) + (1.0 - beat) * smoothstep(0.06, 0.0, abs(r - 0.82 * beat));
      }
      a = clamp(a, 0.0, 1.0) * uShow;
      gl_FragColor = vec4(uInk * a * 1.35, a * 0.92);
    }`,
};

/** The 3D show: draws whatever `match` is doing. Owns time, so it can freeze and slow the action. */
export class Stage {
  world: World;
  fx!: Fx;
  match: Match | null = null;
  /** Called for every match event, after the picture has reacted to it. */
  onEvent: (e: MatchEvent) => void = () => {};
  fps = 60;
  private assets!: Assets;
  private debris!: Debris;
  private models = new Map<number, { key: string; model: BladeModel; arrow: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial> }>();
  private beacons: THREE.Group[] = [];
  private shown: Match | null = null;
  private sim: Sim | null = null;
  private idle = new Map<number, Blade>();
  private last = 0;
  private time = 0;
  private hold = 0;
  private slow = 0;
  /** Where the winner parks for its close-up. */
  private podium = { x: 0, y: 0 };
  private focus: { at: THREE.Vector3; t: number } | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.world = new World(canvas);
  }

  async load() {
    this.assets = await loadAssets(this.world.renderer);
    this.world.build(this.assets);
    this.fx = new Fx(this.assets);
    this.debris = new Debris(this.world.scene);
    this.debris.onClank = (at, p) => this.fx.sparks(at.x, at.y, at.z, 3 + p * 9, [0, 0.6, 0], 0.7, 5);
    this.world.scene.add(this.fx.group);
    for (const ink of RING) this.beacons.push(this.beacon(ink));
    this.world.setQuality(3);
    addEventListener("resize", () => this.world.resize());
    this.world.cut(new THREE.Vector3(0, 0.4, 0), 19, 0.6);
    // Compile now so the first hit does not stutter.
    this.world.renderer.compile(this.world.scene, this.world.camera);
  }

  private beacon(ink: string) {
    const mat = new THREE.ShaderMaterial({
      ...beaconShader, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { uInk: { value: new THREE.Color(ink) }, uTime: { value: 0 }, uShow: { value: 0 } },
    });
    const g = new THREE.Group();
    g.add(new THREE.Mesh(new THREE.CircleGeometry(1.15, 48).rotateX(-Math.PI / 2), mat), new THREE.Mesh(new THREE.CylinderGeometry(0.96, 0.96, 2.6, 40, 1, true).translate(0, 1.301, 0), mat));
    for (const o of g.children) o.renderOrder = 3;
    g.visible = false;
    this.world.scene.add(g);
    return g;
  }

  /** The lesson's lights, one for each player who still has some to reach. */
  private light(m: Match, real: number) {
    this.beacons.forEach((g, id) => {
      const at = m.marker(id);
      const u = ((g.children[0] as THREE.Mesh).material as THREE.ShaderMaterial).uniforms;
      if (!at || !m.sim?.get(id)?.launched) {
        g.visible = false;
        u.uShow.value = 0;
        return;
      }
      const r = Math.hypot(at.x, at.y);
      if (Math.hypot(g.position.x - at.x, g.position.z + at.y) > 0.1) u.uShow.value = 0;
      g.visible = true;
      g.position.set(at.x, bowl(r) + 0.05, -at.y);
      g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(-at.x * bowlSlope(r) / r, 1, at.y * bowlSlope(r) / r).normalize());
      u.uShow.value = Math.min(1, u.uShow.value + real * 4);
      u.uTime.value = this.time;
    });
  }

  /** Where a blade is on the page, as fractions of the screen, measured just above its floor ring. */
  spot(id: number): { x: number; y: number } | null {
    const e = this.models.get(id);
    const b = this.sim?.get(id);
    if (!e || (b && !b.alive)) return null;
    const cam = this.world.camera;
    const v = e.model.at.clone().addScaledVector(new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1), 1.62).project(cam);
    return { x: v.x / 2 + 0.5, y: 0.5 - v.y / 2 };
  }

  private model(id: number, m: Match) {
    const seat = m.seats[id]!;
    const key = JSON.stringify(seat.build);
    const old = this.models.get(id);
    if (old?.key === key) return old;
    if (old) this.drop(id);
    const c = PLAYER_COLORS[id];
    const model = new BladeModel(this.assets, seat.build, { paint: c.hex, ink: c.ui, ring: RING[id], seed: id * 1.7 + 0.4 }, this.debris);
    const arrow = new THREE.Mesh(new THREE.PlaneGeometry(6, 1.4, 20, 2).rotateX(-Math.PI / 2).translate(3, 0, 0), new THREE.ShaderMaterial({
      ...arrowShader, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { uFrom: { value: new THREE.Vector3() }, uTurn: { value: 0 }, uInk: { value: new THREE.Color(RING[id]) }, uTime: { value: 0 }, uShow: { value: 0 } },
    }));
    arrow.frustumCulled = false;
    arrow.renderOrder = 2;
    this.world.scene.add(model.group, model.gauge, arrow);
    const entry = { key, model, arrow };
    this.models.set(id, entry);
    return entry;
  }

  private drop(id: number) {
    const e = this.models.get(id);
    if (!e) return;
    e.model.dispose();
    e.arrow.removeFromParent();
    e.arrow.geometry.dispose();
    e.arrow.material.dispose();
    this.models.delete(id);
    this.idle.delete(id);
  }

  private reset() {
    for (const id of [...this.models.keys()]) this.drop(id);
    this.debris.clear();
    this.fx.clear();
    this.focus = null;
    this.hold = this.slow = 0;
  }

  /** One browser frame. */
  frame(now: number) {
    const real = Math.min(0.1, (now - this.last) / 1000 || 0.016);
    this.fps += (1 / Math.max(real, 0.001) - this.fps) * 0.05;
    this.last = now;
    this.time += real;
    this.fx.detail = [0.5, 0.7, 1, 1][this.world.quality];
    const m = this.match;
    if (!m) {
      this.world.render(real, now);
      return;
    }
    if (m !== this.shown || m.sim !== this.sim) {
      this.reset();
      this.shown = m;
      this.sim = m.sim;
    }
    let scale = 1;
    if (this.hold > 0) {
      this.hold -= real;
      scale = 0.04;
    } else if (this.slow > 0) {
      this.slow -= real;
      scale = this.slow > 0.35 ? 0.22 : 0.22 + 0.78 * (1 - this.slow / 0.35);
    }
    const dt = real * scale;
    m.tick(dt, now);
    const events = m.events.splice(0);
    for (const e of events) {
      this.react(e, m);
      this.onEvent(e);
    }
    if (m.sim !== this.sim) return;
    this.light(m, real);
    if (m.sim) this.fight(m, m.sim, dt, real);
    else this.lobby(m, dt, real);
    this.debris.update(dt);
    this.fx.update(dt, this.world.camera);
    this.world.impact *= Math.exp(-real * 30);
    if (this.world.impact < 0.02) this.world.impact = 0;
    this.world.render(real, now);
  }

  private lobby(m: Match, dt: number, real: number) {
    const seen = new Set<number>();
    const blades: Blade[] = [];
    for (const s of m.players) {
      seen.add(s.id);
      const e = this.model(s.id, m);
      let b = this.idle.get(s.id);
      if (!b) {
        b = new Sim([{ id: s.id, build: s.build }]).blades[0];
        const a = seatAngle(s.id);
        Object.assign(b, { x: Math.cos(a) * 3.1, y: Math.sin(a) * 3.3, launched: true, spin: 200 });
        this.idle.set(s.id, b);
        this.fx.event({ k: "land", id: s.id, x: b.x, y: b.y }, [b]);
        e.model.land();
      }
      b.spin += ((s.ready ? 900 : 380) - b.spin) * Math.min(1, dt * 2.5);
      b.meter = s.ready ? 100 : 0;
      blades.push(b);
      e.model.follow(b, dt);
      e.arrow.material.uniforms.uShow.value = 0;
      this.fx.aura(s.id, e.model, b, dt, []);
    }
    for (const id of [...this.models.keys()]) if (!seen.has(id)) this.drop(id);
    for (let i = 0; i < 4; i++) if (!seen.has(i)) this.fx.noAura(i);
    // Leaves room on the left for the join panel.
    this.world.frame(new THREE.Vector3(-1.7 + Math.sin(this.time * 0.22) * 0.5, 0, 1.9), 15.5 + Math.sin(this.time * 0.17) * 0.6, 0.8, real, 1.6);
  }

  private fight(m: Match, sim: Sim, dt: number, real: number) {
    const go = m.phase === "countdown";
    const alive: Blade[] = [];
    for (const b of sim.blades) {
      if (!m.seats[b.id]) continue;
      const e = this.model(b.id, m);
      const u = e.arrow.material.uniforms;
      u.uTime.value = this.time;
      if (!b.launched) {
        this.loaded(b, e.model, m, dt);
        const a = Math.atan2(-b.y, -b.x) + m.seats[b.id]!.aim;
        u.uFrom.value.set(b.x, 0, -b.y);
        u.uTurn.value = a;
        u.uShow.value += ((go || m.phase === "fight" ? 1 : 0) - u.uShow.value) * Math.min(1, real * 6);
        this.fx.noAura(b.id);
        alive.push(b);
        continue;
      }
      u.uShow.value *= 0.8;
      if (b.alive) {
        if (m.phase === "matchEnd") this.crown(b, b.id === m.champion, 820, dt);
        else if (m.phase === "roundEnd") this.crown(b, b.id === m.winner, Math.max(b.spin, 320), dt);
        e.model.follow(b, dt);
        this.fx.aura(b.id, e.model, b, dt, sim.blades);
        alive.push(b);
      } else {
        e.model.after(dt);
        this.fx.noAura(b.id);
      }
    }
    this.camera(m, alive, real);
  }

  /** The fight is over, so the winner can glide to the middle for its close-up, clear of the gate posts. */
  private crown(b: Blade, champion: boolean, spin: number, dt: number) {
    const k = 1 - Math.exp(-dt * 2.6);
    // Anyone else still spinning backs off to the far side.
    b.x += ((champion ? this.podium.x : b.x < 0 ? -4.6 : 4.6) - b.x) * k;
    b.y += ((champion ? this.podium.y : 4) - b.y) * k;
    b.vx = b.vy = b.sx = b.sy = b.special = b.burn = b.burnout = b.chill = 0;
    b.exiting = false;
    b.spin += (spin - b.spin) * k;
    b.meter = 100;
  }

  /** The middle if it is free, otherwise the clearest spot near it, so the winner is never parked inside a wreck. */
  private clearing(sim: Sim) {
    const wrecks = sim.blades.filter((b) => !b.alive && b.how === "spinout");
    const room = (p: { x: number; y: number }) => Math.min(9, ...wrecks.map((w) => Math.hypot(w.x - p.x, w.y - p.y)));
    const middle = { x: 0, y: 0 };
    if (room(middle) > 2.9) return middle;
    const ring = Array.from({ length: 12 }, (_, i) => ({ x: Math.cos((i * Math.PI) / 6) * 3, y: Math.sin((i * Math.PI) / 6) * 3 }));
    return ring.reduce((a, b) => (room(b) > room(a) ? b : a));
  }

  /** Held above the pit in its launcher, waiting for the rip. */
  private loaded(b: Blade, model: BladeModel, m: Match, dt: number) {
    const s = m.seats[b.id]!;
    const wound = s.ripped !== null ? 1 : 0.12;
    model.at.set(b.x, bowl(Math.hypot(b.x, b.y)) + 1.25 + Math.sin(this.time * 2 + b.id) * 0.06, -b.y);
    model.pose(dt, { spin: wound * 0.5, meter: 0.2, wear: 0, active: false, ready: false, vx: 0, vz: 0, hot: 0 });
    model.gauge.material.uniforms.uShow.value = 0;
  }

  private camera(m: Match, alive: Blade[], real: number) {
    const w = this.world;
    if (this.focus) {
      this.focus.t -= real;
      w.frame(this.focus.at, 8.5, 0.72, real, 6);
      if (this.focus.t <= 0) this.focus = null;
      return;
    }
    // The lesson panel stands on the left, so the whole pit moves over.
    if (m.lesson) return w.frame(new THREE.Vector3(-4.5, 0, -0.1), 27.5, PITCH, real, 2.4);
    if (m.phase === "countdown") {
      const k = Math.min(1, m.clock / 1.5);
      if (m.clock < 0.1) w.cut(new THREE.Vector3(0, 1.2, 0), 13, 0.24);
      w.frame(new THREE.Vector3(0, 0.6 * (1 - k), 0), 13 + 11 * k, 0.24 + (PITCH - 0.24) * k, real, 3.2);
      return;
    }
    if (m.phase === "roundEnd" || m.phase === "matchEnd") {
      const b = m.sim?.get(m.phase === "matchEnd" ? m.champion : m.winner) ?? alive[0];
      if (b?.alive) {
        // Aim below the blade, so it stands above the score table. Look over the near wall, not through it.
        const near = Math.max(0, -b.y) / 8.5;
        w.frame(new THREE.Vector3(b.x, bowl(Math.hypot(b.x, b.y)) - (m.phase === "matchEnd" ? 0.75 : 1.15), -b.y), m.phase === "matchEnd" ? 7.4 : 9, 0.42 + 0.5 * near, real, 2.4);
        return;
      }
    }
    if (!alive.length) return w.frame(new THREE.Vector3(0, 0, 0.5), 20, PITCH, real, 2);
    let [x0, x1, y0, y1] = [99, -99, 99, -99];
    for (const b of alive) {
      const lead = 0.12;
      x0 = Math.min(x0, b.x + b.vx * lead);
      x1 = Math.max(x1, b.x + b.vx * lead);
      y0 = Math.min(y0, b.y + b.vy * lead);
      // Room for the name tag as well.
      y1 = Math.max(y1, b.y + b.vy * lead + 1.4);
    }
    const aspect = w.camera.aspect;
    const need = Math.max((x1 - x0) / Math.min(aspect, 1.9) + 1, (y1 - y0) * 0.95) + 3.2;
    const dist = Math.min(22, Math.max(12.5, need / (2 * Math.tan((w.camera.fov * Math.PI) / 360)) + 1.5));
    const pull = 0.82;
    w.frame(new THREE.Vector3(((x0 + x1) / 2) * pull, 0.2, (-(y0 + y1) / 2) * pull + 0.4), dist, PITCH, real, 3.4);
  }

  private react(e: MatchEvent, m: Match) {
    const w = this.world;
    if (e.k === "phase") {
      if (e.phase === "roundEnd" || e.phase === "matchEnd") {
        w.hype(1);
        if (m.sim) this.podium = this.clearing(m.sim);
      }
      const c = e.phase === "matchEnd" ? m.sim?.get(m.champion) : null;
      if (c && !c.alive) {
        // Won on points after being knocked out: a fresh blade drops in for the close-up.
        this.drop(c.id);
        Object.assign(c, { alive: true, launched: true, exiting: false, air: 0, ...this.podium, vx: 0, vy: 0, spin: 200, wear: 0.3 });
        this.model(c.id, m).model.land();
        this.fx.event({ k: "land", id: c.id, ...this.podium }, [c]);
      }
      return;
    }
    if (e.k === "count") {
      if (e.n === 0) {
        w.kick(0.6);
        w.hype(0.8);
      }
      return;
    }
    if (e.k === "lesson") {
      const b = m.sim?.get(e.id);
      if (b && e.step === "steer") this.fx.event({ k: "land", id: b.id, x: b.x, y: b.y }, m.sim!.blades);
      return;
    }
    if (e.k === "score" || e.k === "overtime") return;
    if (!m.sim) return;
    this.fx.event(e, m.sim.blades);
    const model = (id: number) => this.models.get(id)?.model;
    if (e.k === "hit") {
      const p = e.power;
      model(e.a)?.hit(p, -e.nx, e.ny);
      model(e.b)?.hit(p, e.nx, -e.ny);
      w.kick(0.25 + p * 0.75);
      if (p > 0.3) this.hold = Math.max(this.hold, 0.02 + p * 0.075);
      if (p > 0.45) w.hype(0.3 + p * 0.5);
      if (p > 0.75 && !this.fx.calm) w.impact = 0.35;
    } else if (e.k === "wall") {
      model(e.id)?.hit(e.power * 0.7, e.nx, -e.ny);
      w.kick(e.power * 0.5);
    } else if (e.k === "land") {
      model(e.id)?.land();
      w.kick(0.45);
    } else if (e.k === "dash") model(e.id)?.thrust();
    else if (e.k === "chill") model(e.id)?.chill();
    else if (e.k === "special") {
      this.hold = Math.max(this.hold, 0.09);
      w.kick(0.6);
      w.hype(0.7);
    } else if (e.k === "out") {
      w.hype(1);
      const at = new THREE.Vector3(e.x, bowl(Math.min(8.5, Math.hypot(e.x, e.y))) + 0.4, -e.y);
      model(e.id)?.end(e.how, e.vx, -e.vy);
      const last = m.sim.living.length <= 1;
      if (e.how === "burst") {
        w.kick(1);
        this.hold = Math.max(this.hold, 0.12);
        if (!this.fx.calm) w.impact = 0.5;
      } else w.kick(0.6);
      if (last) {
        this.slow = 1.5;
        this.focus = { at: at.multiplyScalar(0.9), t: 1.35 };
      }
    }
  }
}
