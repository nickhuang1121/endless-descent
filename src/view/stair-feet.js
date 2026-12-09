import * as THREE from './three.js';
import { CHARACTER, DUNGEON } from '../config.js';
import { PATH } from '../game/path.js';
import { createTwoBoneIK } from './two-bone-ik.js';

const tread = DUNGEON.STAIR_RUN / DUNGEON.STEPS;
const rise = DUNGEON.STAIR_RISE / DUNGEON.STEPS;
const grounded = /^(Idle|WalkForward|WalkBackward|RunForward|Guard)$|^(IP|RM)\/(Idle|Walk|Run|Defense)/;

// Follow the visible treads on either side of a floor transition. Round the
// downhill side of a ledge so a rolling heel can clear it continuously.
function treadHeight(u, approach = 0) {
  if (u < 0) return DUNGEON.STAIR_RISE;
  const floor = Math.floor(u / PATH.FLOOR_LEN);
  const local = u - floor * PATH.FLOOR_LEN;
  const base = floor * PATH.FLOOR_SHIFT.y;
  if (local >= DUNGEON.STAIR_RUN) return base;
  const step = Math.floor(local / tread);
  const distance = local - step * tread;
  const release = approach > 0 ? THREE.MathUtils.smoothstep(distance, 0, approach) : 1;
  return base + DUNGEON.STAIR_RISE - (step + release) * rise;
}

// Shoes use a mix of ankle, toe and shin weights. Cache each unique boot
// vertex in its influencing bones' bind spaces so we can query the animated
// hull without re-skinning the entire armor mesh or allocating per frame.
export function bodyBootMeshes(rig) {
  const armor = rig.getObjectByName('TP_KnightArmor');
  const meshes = [];
  armor?.traverse(part => { if (part.isSkinnedMesh) meshes.push(part); });
  if (!meshes.length) throw new Error('Missing skinned TP_KnightArmor body');
  return meshes;
}

function bootSamples(mesh, restToMetres, sides) {
  const { position, skinIndex, skinWeight } = mesh.geometry.attributes;
  const seen = new Set();
  const bones = mesh.skeleton;
  const p = new THREE.Vector3();
  const rest = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    p.fromBufferAttribute(position, i);
    rest.copy(p).applyMatrix4(restToMetres);
    if (rest.y >= 0.16) continue;
    const key = p.toArray().join(',');
    if (seen.has(key)) continue;
    seen.add(key);
    const influences = [];
    for (let j = 0; j < skinIndex.itemSize; j++) {
      const weight = skinWeight.getComponent(i, j);
      if (weight <= 0) continue;
      const index = skinIndex.getComponent(i, j);
      const bind = p.clone().applyMatrix4(mesh.bindMatrix).applyMatrix4(bones.boneInverses[index]);
      influences.push({ matrix: bones.bones[index].matrixWorld, bind, weight });
    }
    sides[rest.x > 0 ? 0 : 1].push({ influences, sole: rest.y <= 0.02 });
  }
}

export function createFootPlacement(rig) {
  const samples = [[], []];
  const restToMetres = new THREE.Matrix4();
  const transform = rig.getObjectByName('TP_KnightArmor')?.userData.v3RestToMetres;
  if (transform) restToMetres.fromArray(transform);
  for (const mesh of bodyBootMeshes(rig)) bootSamples(mesh, restToMetres, samples);
  if (samples.some(side => !side.some(sample => sample.sole))) {
    throw new Error('Each foot must supply a ground contact in the character rest pose');
  }
  const legs = ['Left', 'Right'].map((side, i) => {
    const upper = rig.getObjectByName(side + 'UpLeg');
    const lower = rig.getObjectByName(side + 'Leg');
    const ankle = rig.getObjectByName(side + 'Foot');
    return { upper, lower, ankle, ik: createTwoBoneIK(upper, lower, ankle),
      samples: samples[i], offset: 0, lowest: 0, lastAlong: 0, maxPelvis: 0, legOffset: 0 };
  });
  const point = new THREE.Vector3();
  const weighted = new THREE.Vector3();
  const hip = new THREE.Vector3();
  const knee = new THREE.Vector3();
  const foot = new THREE.Vector3();
  let onStairs = false;
  let pelvisOffset = 0;
  let weight;

  function reset(clearHistory = false) {
    for (const leg of legs) leg.ik.reset();
    if (clearHistory) {
      onStairs = false;
      pelvisOffset = 0;
      weight = undefined;
      for (const leg of legs) leg.legOffset = 0;
    }
  }

  function pose(root) {
    root.position.y += pelvisOffset * weight;
    for (const leg of legs) leg.ik.moveBy(point.set(0, leg.legOffset * weight, 0));
  }

  function apply(root, frame, u, dt, name) {
    const planted = grounded.test(name);
    const blend = dt / CHARACTER.actionBlendSeconds;
    weight = weight === undefined ? Number(planted) :
      THREE.MathUtils.clamp(weight + (planted ? blend : -blend), 0, 1);
    if (!planted) {
      // Release the stair stance during the same crossfade as the animation.
      if (weight > 0) pose(root);
      onStairs = false;
      return;
    }
    const local = u % PATH.FLOOR_LEN;
    const stairs = local < DUNGEON.STAIR_RUN + 1 || local > PATH.FLOOR_LEN - 1;
    root.updateMatrixWorld(true);
    for (const leg of legs) {
      let lowest = Infinity;
      let lift = -Infinity;
      const ankle = foot.setFromMatrixPosition(leg.ankle.matrixWorld);
      const along = u + (ankle.x - frame.x) * frame.tx + (ankle.z - frame.z) * frame.tz;
      let travel = along - leg.lastAlong;
      if (travel < -PATH.FLOOR_LEN / 2) travel += PATH.FLOOR_LEN;
      const approach = onStairs && dt > 0 ? THREE.MathUtils.clamp(-travel / dt * 0.10, 0, tread * 0.72) : 0;
      leg.lastAlong = along;
      for (const sample of leg.samples) {
        if (!stairs && !sample.sole) continue;
        point.set(0, 0, 0);
        for (const { matrix, bind, weight } of sample.influences) {
          point.addScaledVector(weighted.copy(bind).applyMatrix4(matrix), weight);
        }
        lowest = Math.min(lowest, point.y);
        if (stairs) {
          const along = u + (point.x - frame.x) * frame.tx + (point.z - frame.z) * frame.tz;
          lift = Math.max(lift, treadHeight(along, approach) - point.y);
        }
      }
      leg.lowest = lowest;
      if (!stairs) continue;
      // Preserve the height of the swinging foot relative to its support.
      const target = lift + Math.max(0, lowest - frame.y);
      leg.offset = !onStairs || target >= leg.offset ? target :
        THREE.MathUtils.damp(leg.offset, target, 30, dt);
    }
    if (!stairs) {
      onStairs = false;
      for (const leg of legs) leg.legOffset = 0;
      pelvisOffset = Math.max(0, frame.y - Math.min(legs[0].lowest, legs[1].lowest));
      root.position.y += pelvisOffset * weight;
      return;
    }

    // Move the pelvis with the two contact levels and let it drop as far as
    // needed to keep both ankles inside the physical reach of their legs.
    let maxPelvis = Infinity;
    for (const leg of legs) {
      hip.setFromMatrixPosition(leg.upper.matrixWorld);
      knee.setFromMatrixPosition(leg.lower.matrixWorld);
      foot.setFromMatrixPosition(leg.ankle.matrixWorld);
      const length = hip.distanceTo(knee) + knee.distanceTo(foot);
      const horizontalSq = (foot.x - hip.x) ** 2 + (foot.z - hip.z) ** 2;
      const reachY = Math.sqrt(Math.max(0, length ** 2 - horizontalSq));
      leg.maxPelvis = foot.y + leg.offset + reachY - hip.y;
      maxPelvis = Math.min(maxPelvis, leg.maxPelvis);
    }
    const [left, right] = legs;
    const stance = (left.offset + right.offset) * 0.5 - Math.min(0.08, Math.abs(left.offset - right.offset) * 0.18);
    const bodyOffset = Math.min(stance, maxPelvis - 0.025);
    pelvisOffset = onStairs ? THREE.MathUtils.damp(pelvisOffset, bodyOffset, 8, dt) : bodyOffset;
    onStairs = true;
    // At a drop, let the sole complete its descent as the hips catch up.
    // Clamping only the vertical reach keeps the heel on its side of the riser.
    for (const leg of legs) {
      leg.legOffset = leg.offset - Math.min(pelvisOffset, leg.maxPelvis);
    }
    pose(root);
  }

  return { reset, apply };
}
