import * as THREE from "three";
import type { Steel } from "./steel.ts";
import { bowl, bowlSlope } from "./world.ts";

interface Chunk {
  mesh: THREE.Mesh;
  center: THREE.Vector3;
  pos: THREE.Vector3;
  v: THREE.Vector3;
  axis: THREE.Vector3;
  rate: number;
  q: THREE.Quaternion;
  scale: THREE.Vector3;
  size: number;
  rest: boolean;
}

/** Loose metal: bounces, skids and settles in the bowl until the next round. */
export class Debris {
  chunks: Chunk[] = [];
  /** Called when a piece strikes the floor hard enough to spark. */
  onClank: (at: THREE.Vector3, power: number) => void = () => {};

  constructor(private scene: THREE.Scene) {}

  throw(from: THREE.Mesh, metal: Steel, v: THREE.Vector3, spin: number) {
    from.updateWorldMatrix(true, false);
    const mesh = new THREE.Mesh(from.geometry, metal);
    mesh.castShadow = mesh.receiveShadow = true;
    const q = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    from.matrixWorld.decompose(new THREE.Vector3(), q, scale);
    if (!from.geometry.boundingSphere) from.geometry.computeBoundingSphere();
    const center = from.geometry.boundingSphere!.center.clone();
    const pos = center.clone().applyMatrix4(from.matrixWorld);
    this.scene.add(mesh);
    const axis = new THREE.Vector3().randomDirection();
    this.chunks.push({ mesh, center, pos, v: v.clone(), axis, rate: spin * (0.6 + Math.random()), q, scale, size: Math.min(0.16, from.geometry.boundingSphere!.radius * 0.25), rest: false });
  }

  update(dt: number) {
    const dq = new THREE.Quaternion();
    for (const c of this.chunks) {
      if (!c.rest) {
        c.v.y -= 22 * dt;
        c.pos.addScaledVector(c.v, dt);
        const r = Math.hypot(c.pos.x, c.pos.z);
        const floor = (r < 9 ? bowl(r) : bowl(8.5) - 0.4 - (r - 9)) + c.size;
        if (r > 8.2 && r < 9 && c.pos.y < bowl(8.5) + 0.85) {
          const nx = c.pos.x / r;
          const nz = c.pos.z / r;
          const vr = c.v.x * nx + c.v.z * nz;
          if (vr > 0) {
            c.v.x -= nx * vr * 1.5;
            c.v.z -= nz * vr * 1.5;
          }
        }
        if (c.pos.y < floor) {
          c.pos.y = floor;
          const down = -c.v.y;
          if (down > 2.4) this.onClank(c.pos, Math.min(1, down / 10));
          c.v.y = down > 1.2 ? down * 0.36 : 0;
          c.v.x *= 0.72;
          c.v.z *= 0.72;
          c.rate *= 0.62;
          const s = bowlSlope(r) * 1.2;
          c.v.x -= (c.pos.x / (r || 1)) * s;
          c.v.z -= (c.pos.z / (r || 1)) * s;
          if (Math.hypot(c.v.x, c.v.z) < 0.25 && down < 1.2) c.rest = true;
          // Settle flat rather than balancing on an edge.
          const up = new THREE.Vector3(0, 1, 0).applyQuaternion(c.q);
          const flat = new THREE.Quaternion().setFromUnitVectors(up, new THREE.Vector3(0, Math.sign(up.y) || 1, 0));
          c.q.premultiply(new THREE.Quaternion().slerp(flat, 0.35));
        }
        c.q.premultiply(dq.setFromAxisAngle(c.axis, c.rate * dt));
      }
      c.mesh.quaternion.copy(c.q);
      c.mesh.scale.copy(c.scale);
      c.mesh.position.copy(c.pos).sub(c.center.clone().multiply(c.scale).applyQuaternion(c.q));
    }
  }

  clear() {
    for (const c of this.chunks) c.mesh.removeFromParent();
    this.chunks.length = 0;
  }
}
