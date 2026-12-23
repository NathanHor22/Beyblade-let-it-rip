import * as THREE from "three";
import { premultiplied } from "./particles.ts";

const COUNT = 30;
/** Seconds a flame hangs in the air behind the blade. */
const LIFE = 0.5;

/** A sheet of fire dragged along the blade's path, eaten away by noise. It joins the loose flames into one body. */
export class FireTrail {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private path: { x: number; y: number; z: number; t: number; s: number }[] = [];
  private pos = new Float32Array(COUNT * 2 * 3);
  private info = new Float32Array(COUNT * 2 * 3);
  private amount = 0;

  constructor(tile: THREE.Texture, tint: [number, number, number]) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aInfo", new THREE.BufferAttribute(this.info, 3).setUsage(THREE.DynamicDrawUsage));
    const index: number[] = [];
    for (let i = 0; i < COUNT - 1; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    g.setIndex(index);
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      ...premultiplied, side: THREE.DoubleSide,
      uniforms: { uTile: { value: tile }, uTint: { value: new THREE.Vector3(...tint) }, uTime: { value: 0 }, uAmount: { value: 0 } },
      vertexShader: "attribute vec3 aInfo; varying vec3 vK; void main() { vK = aInfo; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }",
      fragmentShader: /* glsl */ `
        uniform sampler2D uTile; uniform vec3 uTint; uniform float uTime, uAmount; varying vec3 vK;
        void main() {
          float age = vK.x, v = vK.y;
          // Pinned to the ground it passed over, then drifting and curling as it burns out.
          vec2 p = vec2(vK.z * 0.13, v * 0.20 * (1.0 - 0.3 * age));
          float warp = texture2D(uTile, p * 1.7 + vec2(uTime * 0.16, -uTime * 0.12)).a - 0.5;
          float big = texture2D(uTile, p * 1.3 + vec2(uTime * 0.09, warp * 0.30)).b;
          float mid = texture2D(uTile, p * 3.1 + vec2(uTime * 0.30, warp * 0.55)).b;
          float fine = texture2D(uTile, p * 6.0 + vec2(uTime * 0.65, warp * 0.9)).g;
          float n = big * 0.42 + mid * 0.36 + fine * 0.22;
          float body = (1.0 - v * v) * pow(1.0 - age, 0.8) * smoothstep(0.0, 0.05, age);
          float f = (body * 1.35 - n * 1.02) * uAmount;
          float d = smoothstep(0.0, 0.22, f), h = smoothstep(0.02, 0.62, f);
          vec3 c = mix(uTint * uTint * 0.09, uTint * 0.8, smoothstep(0.0, 0.5, h));
          c = mix(c, uTint + 0.5, smoothstep(0.55, 1.0, h));
          gl_FragColor = vec4(c * d, d * 0.85);
        }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 9;
    this.mesh.visible = false;
  }

  clear() {
    this.path.length = 0;
    this.amount = 0;
    this.mesh.visible = false;
  }

  /** `heat` 0..1 is how fiercely it burns. Call every frame, with 0 to let it die down. */
  update(now: number, dt: number, at: THREE.Vector3 | null, heat: number) {
    this.amount += (heat - this.amount) * Math.min(1, dt * 9);
    const last = this.path[0];
    if (at) {
      const step = last ? Math.hypot(at.x - last.x, at.z - last.z) : 1;
      if (step > 0.12) this.path.unshift({ x: at.x, y: at.y, z: at.z, t: now, s: (last?.s ?? Math.random() * 40) + step });
    }
    while (this.path.length && now - this.path[this.path.length - 1].t > LIFE) this.path.pop();
    this.mesh.visible = this.amount > 0.03 && this.path.length > 2;
    if (!this.mesh.visible) return;
    const points = at ? [{ x: at.x, y: at.y, z: at.z, t: now, s: this.path[0].s + Math.hypot(at.x - this.path[0].x, at.z - this.path[0].z) }, ...this.path] : this.path;
    for (let i = 0; i < COUNT; i++) {
      // Spread the strip evenly over however long the path is right now.
      const f = (i / (COUNT - 1)) * (points.length - 1);
      const k = Math.min(points.length - 2, Math.floor(f));
      const a = points[k];
      const b = points[k + 1];
      const m = f - k;
      const before = points[Math.max(0, k - 1)];
      const after = points[Math.min(points.length - 1, k + 2)];
      let dx = before.x - after.x;
      let dz = before.z - after.z;
      const l = Math.hypot(dx, dz) || 1;
      dx /= l;
      dz /= l;
      const age = Math.min(1, (now - (a.t + (b.t - a.t) * m)) / LIFE);
      const w = 1.02 - 0.42 * age;
      for (let side = 0; side < 2; side++) {
        const v = side ? 1 : -1;
        const o = (i * 2 + side) * 3;
        this.pos[o] = a.x + (b.x - a.x) * m - dz * w * v;
        this.pos[o + 1] = a.y + (b.y - a.y) * m + 0.34 + age * 0.75;
        this.pos[o + 2] = a.z + (b.z - a.z) * m + dx * w * v;
        this.info[o] = age;
        this.info[o + 1] = v;
        this.info[o + 2] = a.s + (b.s - a.s) * m;
      }
    }
    this.mesh.geometry.attributes.position.needsUpdate = this.mesh.geometry.attributes.aInfo.needsUpdate = true;
    this.mesh.material.uniforms.uTime.value = now;
    this.mesh.material.uniforms.uAmount.value = this.amount;
  }
}
