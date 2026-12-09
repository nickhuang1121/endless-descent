import * as THREE from './three.js';

const lifetime = 0.095;
const capacity = 16;

// Keep a short strip at the cutting end. All samples are already in world space.
export function createBladeTrail(scene) {
  const geometry = new THREE.BufferGeometry();
  const positions = new THREE.Float32BufferAttribute(new Float32Array(capacity * 6), 3);
  const colors = new THREE.Float32BufferAttribute(new Float32Array(capacity * 8), 4);
  geometry.setAttribute('position', positions.setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('color', colors.setUsage(THREE.DynamicDrawUsage));
  const triangles = [];
  for (let i = 0; i < (capacity - 1) * 2; i += 2) {
    triangles.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
  }
  geometry.setIndex(triangles);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, vertexColors: true,
  }));
  mesh.name = 'SwordTrail';
  mesh.visible = false;
  mesh.frustumCulled = false;
  scene.add(mesh);

  const samples = Array.from({ length: capacity }, () => ({
    base: new THREE.Vector3(), tip: new THREE.Vector3(), time: 0,
  }));
  let clock = 0, head = 0, count = 0;
  let serial, floor, wasActive;
  function update(action, nextFloor, dt, visible, sampleBlade) {
    clock += dt;
    const active = visible && action.active;
    if (!visible || floor !== nextFloor || serial !== action.serial || (active && !wasActive)) count = 0;
    floor = nextFloor;
    serial = action.serial;
    wasActive = active;
    while (count && clock - samples[(head - count + capacity) % capacity].time >= lifetime) count--;
    if (active) {
      const last = samples[(head + capacity - 1) % capacity];
      const current = samples[head];
      sampleBlade(current.base, current.tip);
      // The hilt follows the wrist closely. Keep the ribbon on the outer blade.
      current.base.lerp(current.tip, 0.68);
      current.time = clock;
      if (count && last.base.distanceToSquared(current.base) > 3 * 3) count = 0;
      head = (head + 1) % capacity;
      count = Math.min(capacity, count + 1);
    }
    mesh.visible = count >= 2;
    if (!mesh.visible) return;
    for (let i = 0; i < count; i++) {
      const sample = samples[(head - count + i + capacity) % capacity];
      const alpha = Math.max(0, 1 - (clock - sample.time) / lifetime);
      positions.setXYZ(i * 2, sample.base.x, sample.base.y, sample.base.z);
      positions.setXYZ(i * 2 + 1, sample.tip.x, sample.tip.y, sample.tip.z);
      colors.setXYZW(i * 2, 0.46, 0.65, 0.77, 0);
      colors.setXYZW(i * 2 + 1, 0.9, 0.94, 1, 0.35 * alpha);
    }
    positions.needsUpdate = colors.needsUpdate = true;
    geometry.setDrawRange(0, 6 * (count - 1));
  }
  function clear() {
    count = 0;
    wasActive = false;
    mesh.visible = false;
  }
  return { update, clear };
}
