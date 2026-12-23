import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { HDRLoader } from "three/addons/loaders/HDRLoader.js";
import { unpack } from "./steel.ts";

export interface Assets {
  parts: Record<string, THREE.BufferGeometry>;
  tile: THREE.Texture;
  fx: THREE.Texture;
  marks: THREE.Texture;
  env: THREE.Texture;
}

export async function loadAssets(renderer: THREE.WebGLRenderer): Promise<Assets> {
  const gltf = new GLTFLoader();
  const tex = new THREE.TextureLoader();
  const [blade, arena, tile, fx, marks, hdr] = await Promise.all([
    gltf.loadAsync("/assets/blade.glb"),
    gltf.loadAsync("/assets/arena.glb"),
    tex.loadAsync("/assets/surface.png"),
    tex.loadAsync("/assets/fx.webp"),
    tex.loadAsync("/assets/marks.webp"),
    new HDRLoader().loadAsync("/assets/arena.hdr"),
  ]);
  const parts: Assets["parts"] = {};
  for (const root of [blade.scene, arena.scene]) {
    root.traverse((o) => {
      if (o instanceof THREE.Mesh) parts[o.name] = unpack(o.geometry);
    });
  }
  tile.wrapS = tile.wrapT = THREE.RepeatWrapping;
  tile.anisotropy = 4;
  // The atlases already hold finished, premultiplied light. The shaders treat them as raw numbers.
  for (const t of [fx, marks]) {
    t.colorSpace = THREE.NoColorSpace;
    t.premultiplyAlpha = false;
    t.flipY = false;
    t.generateMipmaps = t === marks;
    t.minFilter = t === marks ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  }
  hdr.mapping = THREE.EquirectangularReflectionMapping;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromEquirectangular(hdr).texture;
  hdr.dispose();
  pmrem.dispose();
  return { parts, tile, fx, marks, env };
}
