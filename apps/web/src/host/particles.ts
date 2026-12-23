import * as THREE from "three";
import { bowl } from "./world.ts";

/** Where each effect lives in fx.webp (2048 px) and marks.webp (1024 x 512). `tex` is 1 for marks, 0.25 for fire, 0 for dust. */
const SHEETS = {
  blast: { tex: 0.25, y: 0, cols: 8, size: 256, w: 2048, h: 2048, frames: 32 },
  dust: { tex: 0, y: 1024, cols: 16, size: 128, w: 2048, h: 2048, frames: 32 },
  stream: { tex: 0.25, y: 1280, cols: 16, size: 128, w: 2048, h: 2048, frames: 32 },
  stream2: { tex: 0.25, y: 1536, cols: 16, size: 128, w: 2048, h: 2048, frames: 32 },
  puff: { tex: 0.25, y: 1792, cols: 16, size: 128, w: 2048, h: 2048, frames: 32 },
  marks: { tex: 1, y: 0, cols: 4, size: 256, w: 1024, h: 512, frames: 8 },
} as const;
export type Sheet = keyof typeof SHEETS;
export const MARK = { scorch: 0, scorch2: 1, frost: 2, swept: 3, bolt: 4, glow: 5, flash: 6, shock: 7 } as const;

export interface Particle {
  sheet: Sheet;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  /** Seconds lived and total. */
  t: number; life: number;
  size: number; grow: number;
  rot: number; turn: number;
  /** Frame at birth and frames per second. A still picture has fps 0. */
  frame: number; fps: number;
  r: number; g: number; b: number;
  /** How much it hides what is behind it: 0 is pure light. */
  cover: number;
  /** Contrast curve. Above 1 turns the flame core hot and the edges deep. */
  power: number;
  /** Fraction of life spent fading in, and out. */
  inn: number; out: number;
  drag: number; lift: number;
  /** Greater than 0 draws a streak along the velocity, this many seconds long. */
  streak: number; thick: number;
  /** Greater than 0 points the sprite along its travel, this wide compared to its length. */
  align: number;
  bounce: boolean;
  /** Cools from white-hot to dull red over its life. */
  cool: boolean;
  /** Circles this point while alive. */
  orbit: { x: number; z: number } | null; swirl: number;
  depth: number;
}

const DEFAULTS: Omit<Particle, "sheet"> = {
  x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, t: 0, life: 1, size: 1, grow: 0, rot: 0, turn: 0, frame: 0, fps: 0, r: 1, g: 1, b: 1, cover: 1, power: 1,
  inn: 0.1, out: 0.4, drag: 0, lift: 0, streak: 0, thick: 0.02, align: 0, bounce: false, cool: false, orbit: null, swirl: 0, depth: 0,
};

export const premultiplied = {
  transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
} as const;

const STRIDE = 22;

export class Particles {
  mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  live: Particle[] = [];
  private pool: Particle[] = [];
  private data: Float32Array;
  private buffer: THREE.InstancedInterleavedBuffer;

  constructor(fx: THREE.Texture, marks: THREE.Texture, readonly max = 1700) {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.data = new Float32Array(max * STRIDE);
    this.buffer = new THREE.InstancedInterleavedBuffer(this.data, STRIDE);
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    const at = (name: string, n: number, o: number) => g.setAttribute(name, new THREE.InterleavedBufferAttribute(this.buffer, n, o));
    at("iPos", 3, 0);
    at("iAxis", 3, 3);
    at("iShape", 4, 6);
    at("iUv", 4, 10);
    at("iCell", 4, 14);
    at("iCol", 4, 18);
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      ...premultiplied,
      uniforms: { uFx: { value: fx }, uMarks: { value: marks } },
      vertexShader: /* glsl */ `
        attribute vec3 iPos, iAxis; attribute vec4 iShape, iUv, iCell, iCol;
        varying vec2 vA, vB; varying float vMix, vTex, vPow; varying vec4 vCol;
        void main() {
          vec4 mv = viewMatrix * vec4(iPos, 1.0);
          vec2 p;
          if (dot(iAxis, iAxis) > 1e-8) {
            vec2 d = (viewMatrix * vec4(iAxis, 0.0)).xy;
            float l = length(d); vec2 n = l > 1e-5 ? d / l : vec2(0.0, 1.0);
            p = n * ((l + iShape.y) * position.y) + vec2(n.y, -n.x) * (iShape.x * position.x);
          } else {
            float c = cos(iShape.z), s = sin(iShape.z);
            vec2 q = position.xy * iShape.xy;
            p = vec2(q.x * c - q.y * s, q.x * s + q.y * c);
          }
          mv.xy += p;
          gl_Position = projectionMatrix * mv;
          // Drawn slightly nearer than it is, so sprites do not slice into the floor.
          vec4 near = projectionMatrix * (mv + vec4(0.0, 0.0, max(iShape.x, iShape.y) * 0.8, 0.0));
          gl_Position.z = near.z / near.w * gl_Position.w;
          vec2 uv01 = vec2(position.x * 0.5 + 0.5, 0.5 - position.y * 0.5);
          vA = iUv.xy + uv01 * iCell.xy;
          vB = iUv.zw + uv01 * iCell.xy;
          vMix = iCell.z; vTex = iCell.w; vPow = iShape.w; vCol = iCol;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uFx, uMarks;
        varying vec2 vA, vB; varying float vMix, vTex, vPow; varying vec4 vCol;
        void main() {
          vec4 t = vTex > 0.5 ? texture2D(uMarks, vA) : mix(texture2D(uFx, vA), texture2D(uFx, vB), vMix);
          vec3 c = pow(max(t.rgb, 0.0), vec3(vPow, vPow * 1.08, vPow * 1.25)) * vCol.rgb;
          if (vTex > 0.1 && vTex < 0.5) {
            // The fire sheets were burnt in orange. Keep their heat, but let it glow in the owner's colour.
            float peak = max(max(vCol.r, vCol.g), max(vCol.b, 1e-4));
            vec3 hue = max(vCol.rgb / peak, 0.02);
            // Cool edges are deep and pure, the hottest part leans towards white.
            float hot = smoothstep(0.10, 0.75, t.g);
            c = pow(hue, vec3(mix(2.3, 0.62, hot * hot))) * peak * 0.62 * (pow(max(t.r, 0.0), vPow * 1.25) + 0.9 * hot * hot * hot);
          }
          // Thick flame hides the flame behind it, so a big fire keeps its shape instead of burning out to white.
          float a = vTex > 0.5 ? t.a : max(t.a, max(t.r, t.g));
          gl_FragColor = vec4(c, clamp(a * vCol.a, 0.0, 1.0));
        }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10;
  }

  add(sheet: Sheet, p: Partial<Particle>) {
    if (this.live.length >= this.max) return;
    this.live.push(Object.assign(this.pool.pop() ?? ({} as Particle), DEFAULTS, p, { sheet }));
  }

  clear() {
    this.pool.push(...this.live);
    this.live.length = 0;
  }

  private step(p: Particle, dt: number) {
    const k = Math.exp(-p.drag * dt);
    p.vx *= k;
    p.vz *= k;
    p.vy = p.vy * k + p.lift * dt;
    if (p.orbit) {
      const dx = p.x - p.orbit.x;
      const dz = p.z - p.orbit.z;
      const r = Math.hypot(dx, dz) || 1;
      const s = (p.swirl * 0.6 * dt) / Math.max(0.7, r);
      p.x += dz * s;
      p.z -= dx * s;
    }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.z += p.vz * dt;
    if (p.bounce) {
      const r = Math.hypot(p.x, p.z);
      const h = bowl(r) + 0.02;
      if (p.y < h && r < 8.7) {
        p.y = h;
        p.vy = Math.abs(p.vy) * 0.42;
        p.vx *= 0.7;
        p.vz *= 0.7;
      }
    }
    p.size += p.grow * dt;
    p.rot += p.turn * dt;
  }

  update(dt: number, camera: THREE.Camera) {
    const e = camera.matrixWorldInverse.elements;
    const live = this.live;
    for (let i = live.length - 1; i >= 0; i--) {
      const p = live[i];
      p.t += dt;
      if (p.t >= p.life) {
        this.pool.push(p);
        live[i] = live[live.length - 1];
        live.pop();
        continue;
      }
      this.step(p, dt);
      p.depth = e[2] * p.x + e[6] * p.y + e[10] * p.z + e[14];
    }
    live.sort((a, b) => a.depth - b.depth);
    let o = 0;
    for (const p of live) {
      this.write(p, o);
      o += STRIDE;
    }
    this.buffer.clearUpdateRanges();
    this.buffer.addUpdateRange(0, o);
    this.buffer.needsUpdate = true;
    this.mesh.geometry.instanceCount = live.length;
  }

  private write(p: Particle, o: number) {
    const d = this.data;
    const s = SHEETS[p.sheet];
    const age = p.t / p.life;
    const fade = Math.min(1, p.inn > 0 ? age / p.inn : 1, p.out > 0 ? (1 - age) / p.out : 1);
    const f = p.fps ? (p.frame + p.t * p.fps) % s.frames : p.frame;
    const f0 = Math.floor(f);
    const f1 = p.fps ? (f0 + 1) % s.frames : f0;
    const cw = s.size / s.w;
    const ch = s.size / s.h;
    d[o] = p.x;
    d[o + 1] = p.y;
    d[o + 2] = p.z;
    const l = Math.hypot(p.vx, p.vy, p.vz) || 1;
    const axis = p.streak > 0 ? p.streak : p.align > 0 ? (p.size * 0.35) / l : 0;
    d[o + 3] = p.vx * axis;
    d[o + 4] = p.vy * axis;
    d[o + 5] = p.vz * axis;
    d[o + 6] = p.streak > 0 ? p.thick : p.align > 0 ? p.size * p.align : p.size;
    d[o + 7] = p.streak > 0 ? p.thick : p.align > 0 ? p.size * 0.75 : p.size;
    d[o + 8] = p.rot;
    d[o + 9] = p.power;
    d[o + 10] = (f0 % s.cols) * cw;
    d[o + 11] = s.y / s.h + Math.floor(f0 / s.cols) * ch;
    d[o + 12] = (f1 % s.cols) * cw;
    d[o + 13] = s.y / s.h + Math.floor(f1 / s.cols) * ch;
    d[o + 14] = cw;
    d[o + 15] = ch;
    d[o + 16] = f - f0;
    d[o + 17] = s.tex;
    if (p.cool) {
      // Hot steel: white, yellow, orange, then dull red.
      const h = 1 - age;
      d[o + 18] = p.r * (0.25 + h * 1.1);
      d[o + 19] = p.g * (0.03 + h * h * 0.95);
      d[o + 20] = p.b * (h * h * h * h * 0.8);
    } else {
      d[o + 18] = p.r * fade;
      d[o + 19] = p.g * fade;
      d[o + 20] = p.b * fade;
    }
    d[o + 21] = p.cover * fade;
  }
}

interface Mark {
  x: number; z: number; rot: number; size: number; grow: number; cell: number;
  /** Stretch along its length. */
  sx: number;
  r: number; g: number; b: number; a: number; t: number; life: number; fade: number;
}

/** Burns, frost and shock rings that lie on the curved floor. */
export class Marks {
  mesh: THREE.InstancedMesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private list: Mark[] = [];
  private shape: THREE.InstancedBufferAttribute;
  private col: THREE.InstancedBufferAttribute;
  private cell: THREE.InstancedBufferAttribute;

  constructor(tex: THREE.Texture, readonly max = 260) {
    const g = new THREE.PlaneGeometry(2, 2, 5, 5).rotateX(-Math.PI / 2);
    this.shape = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4);
    this.col = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4);
    this.cell = new THREE.InstancedBufferAttribute(new Float32Array(max * 2), 2);
    g.setAttribute("iShape", this.shape);
    g.setAttribute("iCol", this.col);
    g.setAttribute("iCell", this.cell);
    this.mesh = new THREE.InstancedMesh(g, new THREE.ShaderMaterial({
      ...premultiplied,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      uniforms: { uMap: { value: tex } },
      vertexShader: /* glsl */ `
        attribute vec4 iShape, iCol; attribute vec2 iCell; varying vec2 vUv2; varying vec4 vCol;
        void main() {
          float c = cos(iShape.z), s = sin(iShape.z);
          vec2 q = vec2(position.x * iCell.y, position.z) * iShape.w;
          vec2 p = iShape.xy + vec2(q.x * c - q.y * s, q.x * s + q.y * c);
          float r2 = min(dot(p, p), 76.0);
          gl_Position = projectionMatrix * viewMatrix * vec4(p.x, 1.1 * r2 / 72.25 + 0.022, p.y, 1.0);
          vUv2 = (vec2(mod(iCell.x, 4.0), floor(iCell.x / 4.0)) + position.xz * 0.5 + 0.5) * vec2(0.25, 0.5);
          vCol = iCol;
        }`,
      fragmentShader: "uniform sampler2D uMap; varying vec2 vUv2; varying vec4 vCol; void main(){ vec4 t = texture2D(uMap, vUv2); gl_FragColor = vec4(t.rgb * vCol.rgb, t.a * vCol.a); }",
    }), max);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
  }

  add(cell: number, x: number, z: number, size: number, o: Partial<Mark> = {}) {
    if (this.list.length >= this.max) this.list.shift();
    this.list.push({ x, z, rot: Math.random() * 6.28, size, grow: 0, cell, sx: 1, r: 1, g: 1, b: 1, a: 1, t: 0, life: 12, fade: 4, ...o });
  }

  clear() {
    this.list.length = 0;
  }

  update(dt: number) {
    for (const m of this.list) {
      m.t += dt;
      m.size += m.grow * dt;
    }
    this.list = this.list.filter((m) => m.t < m.life);
    this.list.forEach((m, i) => {
      const k = Math.min(1, (m.life - m.t) / m.fade);
      this.shape.setXYZW(i, m.x, m.z, m.rot, m.size);
      this.col.setXYZW(i, m.r * k, m.g * k, m.b * k, m.a * k);
      this.cell.setXY(i, m.cell, m.sx);
    });
    this.mesh.count = this.list.length;
    this.shape.needsUpdate = this.col.needsUpdate = this.cell.needsUpdate = true;
  }
}
