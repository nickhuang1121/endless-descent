import * as THREE from './three.js';
import { createTwoBoneIK } from './two-bone-ik.js';

export function createSupportHand(rig) {
  const upper = rig.getObjectByName('LeftArm');
  const lower = rig.getObjectByName('LeftForeArm');
  const wrist = rig.getObjectByName('LeftHand');
  const rightHand = rig.getObjectByName('RightHand');
  const fingers = ['Index', 'Middle', 'Ring'].map(name =>
    [1, 2, 3].map(joint => wrist.getObjectByName(`LeftHand${name}${joint}`))
  );
  const arm = createTwoBoneIK(upper, lower, wrist);
  const grip = new THREE.Vector3();
  const point = new THREE.Vector3();
  const offset = new THREE.Vector3();

  function apply(target, weight) {
    if (!(weight > 0)) return;
    wrist.updateWorldMatrix(true, true);
    rightHand.updateWorldMatrix(true, false);
    // Match the reference animation's palm measurement with the three curled
    // fingers. The middle joint has twice the weight of either neighbor.
    grip.set(0, 0, 0);
    for (let i = 0; i < fingers.length; i++) {
      const finger = fingers[i];
      grip.add(point.setFromMatrixPosition(finger[0].matrixWorld));
      grip.addScaledVector(point.setFromMatrixPosition(finger[1].matrixWorld), 2);
      grip.add(point.setFromMatrixPosition(finger[2].matrixWorld));
    }
    grip.multiplyScalar(1 / 12);
    offset.copy(target).applyMatrix4(rightHand.matrixWorld).sub(grip).multiplyScalar(Math.min(weight, 1));
    arm.moveBy(offset);
  }

  return { reset: arm.reset, apply };
}
