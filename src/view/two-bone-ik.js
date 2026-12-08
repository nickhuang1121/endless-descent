import * as THREE from './three.js';

// Shift the end of an arm or leg using its animated bend plane. Work in the
// parent's space and preserve the end bone's orientation after the solve.
export function createTwoBoneIK(upper, lower, end) {
  const upperLength = lower.position.length();
  const lowerLength = end.position.length();
  const savedUpper = new THREE.Quaternion();
  const savedLower = new THREE.Quaternion();
  const savedEnd = new THREE.Quaternion();
  const lowerOrientation = new THREE.Quaternion();
  const endOrientation = new THREE.Quaternion();
  const turn = new THREE.Quaternion();
  const inverse = new THREE.Quaternion();
  const toParent = new THREE.Matrix3();
  const joint = new THREE.Vector3();
  const tip = new THREE.Vector3();
  const goal = new THREE.Vector3();
  const reachAxis = new THREE.Vector3();
  const goalAxis = new THREE.Vector3();
  const bend = new THREE.Vector3();
  const nextJoint = new THREE.Vector3();
  const from = new THREE.Vector3();
  const to = new THREE.Vector3();
  let applied = false;

  // Restore the original local pose before the next mixer sample, including
  // when a paused action leaves a bone's binding unchanged.
  function reset() {
    if (!applied) return;
    upper.quaternion.copy(savedUpper);
    lower.quaternion.copy(savedLower);
    end.quaternion.copy(savedEnd);
    applied = false;
  }

  function moveBy(worldOffset) {
    if (worldOffset.lengthSq() < 1e-14) return;
    upper.parent.updateWorldMatrix(true, false);
    toParent.setFromMatrix4(upper.parent.matrixWorld).invert();
    savedUpper.copy(upper.quaternion);
    savedLower.copy(lower.quaternion);
    savedEnd.copy(end.quaternion);
    lowerOrientation.multiplyQuaternions(savedUpper, savedLower);
    endOrientation.multiplyQuaternions(lowerOrientation, savedEnd);
    joint.copy(lower.position).applyQuaternion(savedUpper);
    tip.copy(end.position).applyQuaternion(lowerOrientation).add(joint);
    goal.copy(worldOffset).applyMatrix3(toParent).add(tip);
    reachAxis.copy(tip.lengthSq() > 1e-10 ? tip : joint).normalize();
    goalAxis.copy(goal.lengthSq() > 1e-10 ? goal : reachAxis).normalize();

    // Transport the animated joint's bend direction to the new reach axis.
    bend.copy(joint).addScaledVector(reachAxis, -joint.dot(reachAxis));
    if (bend.lengthSq() < 1e-10) {
      bend.set(1, 0, 0).applyQuaternion(savedUpper);
      bend.addScaledVector(reachAxis, -bend.dot(reachAxis));
    }
    bend.normalize().applyQuaternion(turn.setFromUnitVectors(reachAxis, goalAxis));
    const reach = THREE.MathUtils.clamp(goal.length(),
      Math.max(1e-5, Math.abs(upperLength - lowerLength)), upperLength + lowerLength);
    const along = (upperLength ** 2 - lowerLength ** 2 + reach ** 2) / (2 * reach);
    const height = Math.sqrt(Math.max(0, upperLength ** 2 - along ** 2));
    nextJoint.copy(goalAxis).multiplyScalar(along).addScaledVector(bend, height);
    goal.copy(goalAxis).multiplyScalar(reach);

    turn.setFromUnitVectors(from.copy(joint).normalize(), to.copy(nextJoint).normalize());
    upper.quaternion.multiplyQuaternions(turn, savedUpper);
    lowerOrientation.premultiply(turn);
    from.copy(end.position).applyQuaternion(lowerOrientation).normalize();
    to.subVectors(goal, nextJoint).normalize();
    lowerOrientation.premultiply(turn.setFromUnitVectors(from, to));
    lower.quaternion.multiplyQuaternions(inverse.copy(upper.quaternion).invert(), lowerOrientation);
    end.quaternion.multiplyQuaternions(inverse.copy(lowerOrientation).invert(), endOrientation);
    applied = true;
  }

  return { reset, moveBy };
}
