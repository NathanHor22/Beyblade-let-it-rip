import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { FXAAPass } from "three/addons/postprocessing/FXAAPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import type { Assets } from "./assets.ts";
import { steelMaterial, type Steel } from "./steel.ts";

/** Height of the bowl. Must match BOWL in art/kit.py. */
export const bowl = (r: number) => 1.1 * (r / 8.5) ** 2;
export const bowlSlope = (r: number) => (2.2 * r) / 72.25;

/** Each step costs roughly twice the one before. The game picks for itself while running. */
const LEVELS = [
  { ratio: 0.7, msaa: 0, bloom: 0, shadow: 1024 },
  { ratio: 0.8, msaa: 0, bloom: 0.25, shadow: 1024 },
  { ratio: 1, msaa: 2, bloom: 0.5, shadow: 1536 },
  { ratio: 1.5, msaa: 4, bloom: 0.5, shadow: 2048 },
] as const;
export type Quality = 0 | 1 | 2 | 3;

const FinishShader = {
  uniforms: { tDiffuse: { value: null }, uImpact: { value: 0 }, uDark: { value: 0 }, uTime: { value: 0 } },
  vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float uImpact, uDark, uTime; varying vec2 vUv;
    float h(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec4 c = max(texture2D(tDiffuse, vUv), 0.0);
      // Film contrast around mid grey, with colour held in the shadows.
      float y0 = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
      c.rgb = mix(vec3(y0), c.rgb, 1.06) * pow(max(y0, 1e-4) / 0.18, 0.16);
      c.rgb = clamp(c.rgb, 0.0, 60.0);
      float l = dot(c.rgb, vec3(0.3, 0.6, 0.1));
      // One hard black and white frame on the biggest hits: shadows go black, only highlights go white.
      c.rgb = mix(c.rgb, vec3(smoothstep(0.22, 0.95, l)) * 1.25, uImpact);
      float v = length((vUv - 0.5) * vec2(1.05, 0.95));
      c.rgb *= 1.0 - smoothstep(0.42, 0.88, v) * 0.62;
      c.rgb *= 1.0 - uDark;
      c.rgb *= 1.0 + (h(vUv * 900.0 + fract(uTime) * 37.0) - 0.5) * 0.07;
      gl_FragColor = c;
    }`,
};

export class World {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(31, 16 / 9, 0.5, 80);
  renderer: THREE.WebGLRenderer;
  quality: Quality = 3;
  impact = 0;
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private finish: ShaderPass;
  private fxaa: FXAAPass;
  private metal: Steel[] = [];
  private crowd!: THREE.InstancedMesh;
  private crowdU = { uTime: { value: 0 }, uHype: { value: 0.15 } };
  private sun: THREE.SpotLight;
  private rig!: THREE.Mesh;
  private shake = 0;
  private look = new THREE.Vector3(0, 0.4, 0);
  private eye = new THREE.Vector3(0, 6, 12);
  private time = 0;
  private slow = 0;
  private lastFrame = 0;
  reducedShake = false;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance", stencil: false });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.scene.background = new THREE.Color("#04070c");
    this.scene.fog = new THREE.Fog("#070b12", 24, 46);

    this.sun = new THREE.SpotLight("#eef2ff", 760, 40, 0.75, 0.55, 2);
    this.sun.position.set(-2.5, 15, 5);
    this.sun.target.position.set(0, 0, 0);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.camera.near = 6;
    this.sun.shadow.camera.far = 26;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.02;
    this.scene.add(this.sun, this.sun.target);

    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(this.renderer, target);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.34, 0.5, 1.25);
    // Fifty sparks starting on one spot are hundreds of times brighter than white. Uncapped, their glow hides whole blades.
    const pick = this.bloom.materialHighPassFilter;
    const read = "vec4 texel = clamp( texture2D( tDiffuse, vUv ), 0.0, 65504.0 );";
    if (!pick.fragmentShader.includes(read)) console.error("three changed its bloom shader, so the glow is no longer capped");
    pick.fragmentShader = pick.fragmentShader.replace(read, `${read} texel.rgb *= min( 1.0, 2.0 / max( 0.001, max( texel.r, max( texel.g, texel.b ) ) ) );`);
    this.composer.addPass(this.bloom);
    this.finish = new ShaderPass(FinishShader);
    this.composer.addPass(this.finish);
    this.composer.addPass(new OutputPass());
    this.fxaa = new FXAAPass();
    this.composer.addPass(this.fxaa);
  }

  build(a: Assets) {
    this.scene.environment = a.env;
    this.scene.environmentIntensity = 0.7;
    const solid = (name: string, mat: Steel, cast = false) => {
      const m = new THREE.Mesh(a.parts[name], mat);
      m.receiveShadow = true;
      m.castShadow = cast;
      m.matrixAutoUpdate = false;
      this.scene.add(m);
      this.metal.push(mat);
      return m;
    };
    solid("floor", steelMaterial(a.tile, { arena: true, flat: true, scale: 0.55, bump: 0.008, wear: 0.5, seed: 3 }));
    solid("wall", steelMaterial(a.tile, { arena: true, scale: 0.6, bump: 0.012, wear: 0.85, seed: 5 }), true);
    const dark = steelMaterial(a.tile, { arena: true, scale: 0.3, bump: 0.012, wear: 0.7, seed: 8 });
    solid("surround", dark);
    this.rig = solid("rig", dark);
    this.addCrowd(a.parts.person);
  }

  private addCrowd(geo: THREE.BufferGeometry) {
    const spots: [number, number, number][] = [];
    for (let t = 0; t < 5; t++) {
      const r = 8.5 + 3.5 + t * 1.25 + 0.55;
      const n = Math.floor(r * 6.6);
      for (let i = 0; i < n; i++) {
        if (Math.random() < 0.14) continue;
        const a = ((i + Math.random() * 0.5) / n) * Math.PI * 2;
        spots.push([a, r + (Math.random() - 0.5) * 0.3, -0.2 + t * 0.72]);
      }
    }
    const mat = new THREE.MeshLambertMaterial({ color: "#ffffff" });
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.crowdU);
      sh.vertexShader = "uniform float uTime, uHype;\n" + sh.vertexShader.replace("#include <begin_vertex>", `
        #include <begin_vertex>
        float ph = float(gl_InstanceID) * 1.618;
        float beat = abs(sin(uTime * (4.0 + fract(ph) * 3.0) + ph * 6.28));
        transformed.y += beat * (0.03 + 0.34 * uHype) * step(0.3 - uHype * 0.3, fract(ph * 3.7));
        transformed.x += sin(uTime * 1.3 + ph * 9.0) * 0.03;`);
    };
    this.crowd = new THREE.InstancedMesh(geo, mat, spots.length);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const c = new THREE.Color();
    const tones = ["#1c2430", "#1d2230", "#242c38", "#1a212b", "#2a333f", "#161b24", "#303a48", "#26303a"];
    spots.forEach(([a, r, y], i) => {
      const s = 0.85 + Math.random() * 0.3;
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2 + a);
      m.compose(new THREE.Vector3(Math.cos(a) * r, y, -Math.sin(a) * r), q, new THREE.Vector3(s, s, s));
      this.crowd.setMatrixAt(i, m);
      this.crowd.setColorAt(i, c.set(tones[Math.floor(Math.random() * tones.length)]));
    });
    this.crowd.frustumCulled = false;
    this.scene.add(this.crowd);
  }

  hype(n: number) {
    this.crowdU.uHype.value = Math.min(1, Math.max(this.crowdU.uHype.value, n));
  }

  kick(n: number) {
    this.shake = Math.min(1, Math.max(this.shake, n * (this.reducedShake ? 0.15 : 1)));
  }

  /** Looks at `at` from a fixed compass direction, so "up" on a phone is always "up" on screen. */
  frame(at: THREE.Vector3, distance: number, pitch: number, dt: number, speed = 3) {
    const k = 1 - Math.exp(-dt * speed);
    this.look.lerp(at, k);
    this.eye.lerp(new THREE.Vector3(at.x, at.y + Math.sin(pitch) * distance, at.z + Math.cos(pitch) * distance), k);
  }

  /** Jump cut. */
  cut(at: THREE.Vector3, distance: number, pitch: number) {
    this.frame(at, distance, pitch, 1000);
  }

  resize() {
    const w = innerWidth;
    const h = innerHeight;
    const level = LEVELS[this.quality];
    const ratio = Math.min(level.ratio, Math.max(1, devicePixelRatio)) * Math.min(1, 2200 / w);
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(ratio);
    this.composer.setSize(w, h);
    this.bloom.setSize(w * ratio * (level.bloom || 0.25), h * ratio * (level.bloom || 0.25));
    this.camera.aspect = w / h;
    // Keep the pit's width on screen even on a squarish window.
    this.camera.fov = Math.min(60, 31 * Math.max(1, 1.6 / this.camera.aspect));
    this.camera.updateProjectionMatrix();
  }

  setQuality(q: Quality) {
    this.quality = q;
    const level = LEVELS[q];
    for (const t of [this.composer.renderTarget1, this.composer.renderTarget2]) {
      t.samples = level.msaa;
      t.dispose();
    }
    this.bloom.enabled = level.bloom > 0;
    this.fxaa.enabled = level.msaa === 0;
    this.sun.shadow.mapSize.set(level.shadow, level.shadow);
    this.sun.shadow.map?.dispose();
    this.sun.shadow.map = null as never;
    this.resize();
  }

  /** Steps quality down when frames stay slow for two seconds. */
  private watch(now: number) {
    const ms = now - this.lastFrame;
    this.lastFrame = now;
    if (ms > 200 || document.hidden) return;
    this.slow = Math.max(0, this.slow + (ms > 21 ? ms : -ms * 1.5));
    if (this.slow > 2000 && this.quality > 0) {
      this.slow = 0;
      this.setQuality((this.quality - 1) as Quality);
    }
  }

  render(dt: number, now: number) {
    this.time += dt;
    this.crowdU.uTime.value = this.time;
    this.crowdU.uHype.value += (0.12 - this.crowdU.uHype.value) * Math.min(1, dt * 0.9);
    for (const m of this.metal) m.u.uTime.value = this.time;
    this.shake *= Math.exp(-dt * 7);
    const s = this.shake * this.shake * 0.55;
    const j = (f: number) => (Math.sin(this.time * f) + Math.sin(this.time * f * 1.73 + 1)) * 0.5 * s;
    this.camera.position.set(this.eye.x + j(61), this.eye.y + j(73), this.eye.z + j(53));
    // The lights hang between the camera and the pit when looking down.
    this.rig.visible = this.camera.position.y < 8.6;
    this.camera.lookAt(this.look.x + j(47) * 0.6, this.look.y + j(59) * 0.6, this.look.z);
    this.finish.uniforms.uImpact.value = this.impact;
    this.finish.uniforms.uTime.value = this.time;
    this.composer.render(dt);
    this.watch(now);
  }
}
