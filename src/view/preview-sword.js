import * as THREE from './three.js';

export function addPreviewSword(hand) {
  // SK_Mannequin's Weapon socket and SM_Sword, expressed in the knight's
  // RightHand frame by matching the same V3 idle, guard and swing frames.
  // The original sword points down mesh -Z, with the crossguard along mesh Y.
  const crossguard = new THREE.Vector3(0.200781, -0.962613, -0.181832).normalize();
  const bladeAxis = new THREE.Vector3(0.946161, 0.142442, 0.290673).normalize();
  const faceNormal = new THREE.Vector3().crossVectors(crossguard, bladeAxis).normalize();
  const unitsPerMeter = 1 / hand.getWorldScale(new THREE.Vector3()).y;
  const shape = new THREE.Group();
  shape.name = 'PreviewSword';
  const guardHeight = 0.108;
  shape.position.set(0.0896133, 0.0908294, 0.0514662)
    .addScaledVector(bladeAxis, -guardHeight).multiplyScalar(unitsPerMeter);
  shape.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(crossguard, bladeAxis, faceNormal));
  // V3 imports may use a different wrist basis. The offline exporter measures
  // this rigid transform from the corresponding knuckles in the rest pose.
  const frame = hand.userData.v3SwordFrame;
  if (frame) {
    const rotation = new THREE.Quaternion().fromArray(frame.rotation);
    shape.position.applyQuaternion(rotation)
      .addScaledVector(new THREE.Vector3().fromArray(frame.translation), unitsPerMeter);
    shape.quaternion.premultiply(rotation);
  }
  shape.scale.setScalar(unitsPerMeter);
  shape.updateMatrix();
  hand.add(shape);

  const steel = new THREE.MeshStandardMaterial({ color: 0xd1c7b8, metalness: 0.35, roughness: 0.32 });
  const grip = new THREE.MeshStandardMaterial({ color: 0x36281d, roughness: 0.8 });
  const guard = new THREE.MeshStandardMaterial({ color: 0x97704b, metalness: 0.45, roughness: 0.45 });
  const box = new THREE.BoxGeometry(1, 1, 1);
  const cone = new THREE.ConeGeometry(0.5, 1, 4);

  function piece(name, geometry, material, width, length, depth, center) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.scale.set(width, length, depth);
    mesh.position.y = center;
    mesh.frustumCulled = false;
    shape.add(mesh);
    return mesh;
  }

  // Measured along the demo mesh from the right palm: guard +10.8 cm,
  // end of the pommel -25.6 cm, leaving room for the support hand.
  piece('PreviewGrip', box, grip, 0.043, 0.306, 0.038, -0.059);
  piece('PreviewGuard', box, guard, 0.26, 0.028, 0.047, guardHeight);
  piece('PreviewPommel', box, guard, 0.057, 0.044, 0.049, -0.234);
  const bladeRoot = 0.122;
  const tipLength = 0.07;
  const blade = piece('PreviewBlade', box, steel, 0.052, 1, 0.012, 0);
  const tip = piece('PreviewBladeTip', cone, steel, 0.052, tipLength, 0.012, 0);

  function setBladeLength(centimeters) {
    const section = centimeters / 100 - tipLength;
    blade.scale.y = section;
    blade.position.y = bladeRoot + section / 2;
    tip.position.y = bladeRoot + section + tipLength / 2;
  }

  function supportTarget(distanceBelowGuardCm, out) {
    return out.set(0, guardHeight - distanceBelowGuardCm / 100, 0).applyMatrix4(shape.matrix);
  }
  function sampleBlade(base, apex) {
    shape.updateWorldMatrix(true, false);
    base.set(0, bladeRoot, 0).applyMatrix4(shape.matrixWorld);
    apex.set(0, tip.position.y + tipLength / 2, 0).applyMatrix4(shape.matrixWorld);
  }

  return { setBladeLength, supportTarget, sampleBlade };
}
