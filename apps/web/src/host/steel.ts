import * as THREE from "three";

/**
 * One shader for every solid thing in the game. Meshes say what they are made of
 * (see art/kit.py) and the shader adds rust, chipped paint, scratches, dents and dirt,
 * driven by `wear` so damage shows up live.
 */

const srgb = (hex: string) => new THREE.Color(hex);
//                 paint      steel      brass      iron       chrome     rubber     glow       hazard     hose       hot pipe
const BASE = ["#a51c12", "#9a9ea2", "#a3742f", "#383a3f", "#cfd4d8", "#141416", "#101010", "#c08a10", "#571710", "#6d6157"];

// The pit is one cool, silver-blue thing, so the blades are the only strong colours in it.
const PIT = ["#1d4470", "#6c7d91", "#58697d", "#5a6b80", "#8d9dae", "#0a1018", "#101010", "#a9b8c8", "#1c3047", "#46586d"];

export interface SteelUniforms {
  uTile: { value: THREE.Texture };
  uCol: { value: THREE.Color[] };
  uSeed: { value: THREE.Vector3 };
  uScale: { value: number };
  uWear: { value: number };
  uSpin: { value: number };
  uGlow: { value: THREE.Color };
  uCore: { value: number };
  uHeat: { value: number };
  uFrost: { value: number };
  uFlash: { value: number };
  uTime: { value: number };
}

const VERT_HEAD = /* glsl */ `
attribute vec2 aMat;
attribute vec2 aWear;
varying vec2 vMat;
varying vec2 vWear;
varying vec3 vObj;
varying vec3 vObjN;
`;
const VERT_MAIN = /* glsl */ `
#include <begin_vertex>
vMat = aMat;
vWear = aWear;
vObj = position;
vObjN = normal;
`;
const FRAG_HEAD = /* glsl */ `
uniform sampler2D uTile;
uniform vec3 uCol[10];
uniform vec3 uSeed;
uniform float uScale, uWear, uSpin, uCore, uHeat, uFrost, uFlash, uTime;
uniform vec3 uGlow;
varying vec2 vMat;
varying vec2 vWear;
varying vec3 vObj;
varying vec3 vObjN;
// metalness, roughness, how readily it goes off
const vec3 KIND[10] = vec3[10](vec3(0., .46, .85), vec3(1., .30, .62), vec3(1., .33, .22), vec3(.9, .50, .66), vec3(1., .13, .06), vec3(0., .70, 0.), vec3(0., .4, 0.), vec3(0., .52, .9), vec3(0., .55, .12), vec3(1., .42, .75));
vec4 tri(vec3 p, vec3 w) {
#ifdef FLAT_TILE
  return texture2D(uTile, p.xz);
#else
  return texture2D(uTile, p.zy) * w.x + texture2D(uTile, p.xz) * w.y + texture2D(uTile, p.xy) * w.z;
#endif
}
`;
const FRAG_MAP = /* glsl */ `
int kind = int(vMat.x * 16.0);
#ifdef BODY
// The body is painted all over, with the plates underneath in a deeper shade of the same colour.
float deep = kind == 3 ? 0.42 : 1.0;
if (kind == 1 || kind == 3) kind = 0;
#else
const float deep = 1.0;
#endif
float open_ = clamp(vMat.y, 0.0, 1.0);
float edge = vWear.x;
vec3 tw = pow(abs(normalize(vObjN)), vec3(5.0));
tw /= tw.x + tw.y + tw.z;
vec3 tp = vObj * uScale + uSeed + vWear.y * 3.7;
vec4 big = tri(tp * 0.42, tw);
vec4 fine = tri(tp * 1.7 + 0.37, tw);
vec3 k = KIND[kind];
#ifdef ARENA
k.y += 0.24;
k.z *= 0.62;
#else
// Beaten up, but never so rusty that you lose sight of whose it is.
k.z *= 0.40;
#endif
float corner = 1.0 - open_;
float field = big.b * 0.55 + fine.g * 0.45;
float eaten = field + corner * 0.20 + edge * 0.13;
#ifdef ARENA
// Every plate has aged a little differently. Much more than this and the floor turns into a checkerboard under the blades.
float wear_ = clamp(uWear + (vWear.y - 0.5) * 0.24, 0.0, 1.0);
#else
float wear_ = uWear;
#endif
float rustLine = 1.06 - k.z * (0.40 + 0.36 * wear_);
float rust = smoothstep(rustLine, rustLine + 0.045, eaten);
// A brown stain spreads ahead of the crust, and the crust thickens towards the middle.
float stain = smoothstep(rustLine - 0.20, rustLine + 0.02, eaten) * k.z;
float crust = smoothstep(rustLine, rustLine + 0.26, eaten);
float metalness_ = k.x, rough_ = k.y;
vec3 base = uCol[kind] * deep;
if (kind == 0 || kind == 7) {
  // Paint: fades, then flakes to bare metal, which then rusts.
  base *= 0.72 + 0.42 * big.g;
  float chipLine = 0.93 - 0.30 * uWear;
  float chip = smoothstep(chipLine, chipLine + 0.018, eaten + edge * 0.05 + (1.0 - fine.a) * 0.05);
  chip = max(chip, smoothstep(0.80, 0.90, fine.r) * (0.35 + 0.65 * uWear));
  base = mix(base, vec3(0.30, 0.30, 0.31), chip);
  metalness_ = chip * 0.95;
  rough_ = mix(rough_, 0.36, chip);
} else if (kind != 6) {
  base *= 0.62 + 0.55 * big.g;
  base = mix(base, base * vec3(0.55, 0.45, 0.38), smoothstep(0.55, 0.95, big.b) * 0.55);
}
// Old rust is nearly black-brown. Only the freshest flakes are orange.
vec3 rustCol = mix(vec3(0.020, 0.009, 0.005), vec3(0.125, 0.036, 0.011), crust * 0.65 + fine.g * 0.45 - 0.1);
rustCol = mix(rustCol, vec3(0.26, 0.080, 0.020), smoothstep(0.72, 1.0, fine.b * 0.7 + crust * 0.4) * 0.7);
#ifdef ARENA
// Galvanised steel goes dull and slate-grey instead of orange.
rustCol = mix(vec3(0.055, 0.074, 0.102), vec3(0.105, 0.135, 0.176), crust * 0.65 + fine.g * 0.45 - 0.1);
base = mix(base, base * vec3(0.72, 0.76, 0.82), stain * 0.7);
#else
base = mix(base, base * vec3(0.55, 0.45, 0.38), stain * 0.6);
#endif
base = mix(base, rustCol, rust);
metalness_ *= 1.0 - rust * 0.92;
rough_ = mix(rough_ * (0.72 + 0.75 * fine.r) + stain * 0.12, 0.92, rust);
float dirt = smoothstep(0.25, 0.85, corner) * (0.45 + 0.55 * big.b);
#ifdef ARENA
base = mix(base, vec3(0.020, 0.028, 0.040), dirt * 0.8);
#else
base = mix(base, base * 0.12, dirt * 0.8);
#endif
rough_ = mix(rough_, 0.8, dirt * 0.6);
if (uFrost > 0.0 && kind != 6) {
  float ice = smoothstep(1.02 - uFrost * 0.75, 1.12 - uFrost * 0.70, fine.b * 0.55 + big.g * 0.40 + 0.10 * max(0.0, vObjN.y) + edge * 0.12);
  // Ice in the owner's colour: white ice made every frosted blade look the same.
  base = mix(base, uCol[0] * 1.05 + vec3(0.03, 0.035, 0.045), ice * 0.8);
  metalness_ *= 1.0 - ice;
  rough_ = mix(rough_, 0.28 + 0.4 * fine.r, ice);
}
diffuseColor.rgb = base * (0.45 + 0.55 * open_);
// Bumps fade with distance, where they would only sparkle.
vec3 fp = fwidth(tp);
float texels = max(fp.x, max(fp.y, fp.z)) * 1.7 * 512.0;
float near_ = 1.0 / (1.0 + texels * texels * 0.6);
float bumpH = (big.a * 0.9 + (fine.a * 0.55 + fine.g * rust * 0.6 - fine.r * 0.10) * near_) * BUMP * (0.35 + 0.65 * near_);
`;
const FRAG_NORMAL = /* glsl */ `
#include <normal_fragment_maps>
{
  vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition);
  vec3 r1 = cross(py, normal), r2 = cross(normal, px);
  float det = dot(px, r1);
  vec3 g = sign(det) * (dFdx(bumpH) * r1 + dFdy(bumpH) * r2);
  normal = normalize(abs(det) * normal - g);
}
`;
const FRAG_GLOW = /* glsl */ `
#include <emissivemap_fragment>
if (kind == 6) {
#ifdef ARENA
  totalEmissiveRadiance += vWear.y > 0.9 ? vec3(9.0, 9.6, 11.0) : vec3(0.9, 2.2, 3.6) * (0.7 + 0.3 * sin(uTime * 2.0));
#else
  float led = vWear.y > 0.98 ? uCore : (vWear.y < uSpin ? 1.5 : 0.015);
  totalEmissiveRadiance += uGlow * led;
#endif
}
if (kind == 9) totalEmissiveRadiance += vec3(1.5, 0.17, 0.012) * uHeat * uHeat * (0.25 + 0.5 * vWear.x + 0.9 * fine.g * fine.g);
#ifndef ARENA
totalEmissiveRadiance += vec3(0.8, 0.10, 0.01) * uHeat * edge * edge * edge * 0.22 * fine.g + uGlow * uFlash * (0.04 + 0.6 * edge);
#endif
`;

export function steelMaterial(tile: THREE.Texture, opts: { paint?: string; body?: boolean; scale?: number; seed?: number; arena?: boolean; flat?: boolean; bump?: number; wear?: number } = {}) {
  const cols = (opts.arena ? PIT : BASE).map(srgb);
  if (opts.paint) {
    cols[0] = srgb(opts.paint);
    // Iron, stripes and hoses follow the paint, so nothing on the blade argues with it.
    cols[1].lerp(cols[0], 0.18).multiplyScalar(0.85);
    cols[3] = srgb(opts.paint).multiplyScalar(0.22).lerp(srgb("#2a2c31"), 0.35);
    cols[7] = srgb("#17181b");
    cols[8] = srgb(opts.paint).multiplyScalar(0.5);
  }
  const s = opts.seed ?? 0;
  const uniforms: SteelUniforms = {
    uTile: { value: tile },
    uCol: { value: cols },
    uSeed: { value: new THREE.Vector3(s * 1.37, s * 2.11, s * 0.73) },
    uScale: { value: opts.scale ?? 1 },
    uWear: { value: opts.wear ?? 0 },
    uSpin: { value: 1 },
    uGlow: { value: new THREE.Color("#ffb060") },
    uCore: { value: 1 },
    uHeat: { value: 0 },
    uFrost: { value: 0 },
    uFlash: { value: 0 },
    uTime: { value: 0 },
  };
  const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 1 });
  const key = `steel${opts.arena ? "A" : ""}${opts.body ? "B" : ""}${opts.flat ? "F" : ""}${opts.bump ?? 0.012}`;
  m.customProgramCacheKey = () => key;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    const flags = `${opts.arena ? "#define ARENA\n" : ""}${opts.body ? "#define BODY\n" : ""}${opts.flat ? "#define FLAT_TILE\n" : ""}#define BUMP ${(opts.bump ?? 0.012).toFixed(5)}\n`;
    sh.vertexShader = VERT_HEAD + sh.vertexShader.replace("#include <begin_vertex>", VERT_MAIN);
    sh.fragmentShader = flags + FRAG_HEAD + sh.fragmentShader
      .replace("#include <map_fragment>", FRAG_MAP)
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = clamp(rough_, 0.06, 1.0);")
      .replace("#include <metalnessmap_fragment>", "float metalnessFactor = clamp(metalness_, 0.0, 1.0);")
      .replace("#include <normal_fragment_maps>", FRAG_NORMAL)
      .replace("#include <emissivemap_fragment>", FRAG_GLOW)
      .replace("#include <aomap_fragment>", `
        reflectedLight.indirectDiffuse *= open_;
        reflectedLight.indirectSpecular *= mix(0.15, 1.0, open_ * open_);
        reflectedLight.directSpecular *= mix(0.35, 1.0, open_);
        reflectedLight.directDiffuse *= mix(0.45, 1.0, open_);`);
  };
  return Object.assign(m, { u: uniforms });
}
export type Steel = ReturnType<typeof steelMaterial>;

/** Renames the packed UV layers from Blender to what the shader expects. */
export function unpack(g: THREE.BufferGeometry) {
  const flip = (name: string) => {
    const a = g.getAttribute(name);
    const out = new Float32Array(a.count * 2);
    for (let i = 0; i < a.count; i++) {
      out[i * 2] = a.getX(i);
      out[i * 2 + 1] = 1 - a.getY(i);
    }
    return new THREE.BufferAttribute(out, 2);
  };
  g.setAttribute("aMat", flip("uv"));
  g.setAttribute("aWear", flip("uv1"));
  g.deleteAttribute("uv");
  g.deleteAttribute("uv1");
  return g;
}
