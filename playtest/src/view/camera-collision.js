import * as THREE from './three.js';
import { CAMERA } from '../config.js';

// Rasterize conservative bounds for each solid triangle once, including brackets
// and the translated lower stair. Particles and flames are added afterwards.
export function createCameraCollision(meshes) {
  const bounds = new THREE.Box3();
  for (const mesh of meshes) bounds.expandByObject(mesh);
  const cell = CAMERA.collisionCell, radius = CAMERA.collisionRadius;
  bounds.expandByScalar(radius + cell);
  const size = bounds.getSize(new THREE.Vector3());
  const nx = Math.ceil(size.x / cell), ny = Math.ceil(size.y / cell), nz = Math.ceil(size.z / cell);
  const mask = new Uint32Array(Math.ceil(nx * ny * nz / 32));
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const gx = x => Math.floor((x - bounds.min.x) / cell);
  const gy = y => Math.floor((y - bounds.min.y) / cell);
  const gz = z => Math.floor((z - bounds.min.z) / cell);

  for (const mesh of meshes) {
    const { position } = mesh.geometry.attributes;
    const indices = mesh.geometry.index;
    const vertices = indices ? indices.count : position.count;
    const vertex = (out, i) => out.fromBufferAttribute(position, indices ? indices.getX(i) : i)
      .applyMatrix4(mesh.matrixWorld);
    for (let i = 0; i < vertices; i += 3) {
      vertex(a, i);
      vertex(b, i + 1);
      vertex(c, i + 2);
      const x0 = gx(Math.min(a.x, b.x, c.x) - radius), x1 = gx(Math.max(a.x, b.x, c.x) + radius);
      const y0 = gy(Math.min(a.y, b.y, c.y) - radius), y1 = gy(Math.max(a.y, b.y, c.y) + radius);
      const z0 = gz(Math.min(a.z, b.z, c.z) - radius), z1 = gz(Math.max(a.z, b.z, c.z) + radius);
      for (let z = z0; z <= z1; z++) {
        for (let y = y0; y <= y1; y++) {
          const offset = (z * ny + y) * nx;
          for (let j = offset + x0; j <= offset + x1; j++) mask[j >>> 5] |= 1 << (j & 31);
        }
      }
    }
  }

  return {
    // March the camera boom through the padded shell. No per-frame mesh traversal.
    safeDistance(origin, direction, distance) {
      const steps = Math.max(1, Math.ceil(distance / (cell * 0.5)));
      const step = distance / steps;
      for (let i = 1; i <= steps; i++) {
        const t = step * i;
        const x = gx(origin.x + direction.x * t);
        const y = gy(origin.y + direction.y * t);
        const z = gz(origin.z + direction.z * t);
        if (x < 0 || x >= nx || y < 0 || y >= ny || z < 0 || z >= nz) continue;
        const j = (z * ny + y) * nx + x;
        if (mask[j >>> 5] & (1 << (j & 31))) return t - step;
      }
      return distance;
    },
  };
}
