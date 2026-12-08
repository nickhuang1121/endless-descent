import * as THREE from './three.js';
import { CAMERA, MOVEMENT } from '../config.js';
import { pathPoint } from '../game/path.js';

export function createCameraRig() {
  const camera = new THREE.PerspectiveCamera(CAMERA.minVerticalFov, 1, CAMERA.near, CAMERA.far);
  const P = new THREE.Vector3(), Q = new THREE.Vector3();
  const eye = new THREE.Vector3(), target = new THREE.Vector3();
  const UP = new THREE.Vector3(0, 1, 0), RIGHT = new THREE.Vector3();
  const look = new THREE.Matrix4(), aim = new THREE.Quaternion();
  let cameraReady = false;

  function update(player, dt) {
    pathPoint(player.u, P);
    pathPoint(player.u + CAMERA.lookAhead, Q);
    const pace = Math.min(1, Math.abs(player.speed) / MOVEMENT.forwardSpeed);
    const phase = (player.stride / CAMERA.strideLength) * Math.PI;
    eye.set(P.x, P.y + CAMERA.eyeHeight + Math.abs(Math.sin(phase)) * -CAMERA.bob * pace, P.z);
    target.set(Q.x, Q.y + CAMERA.eyeHeight - CAMERA.lookDown, Q.z);

    look.lookAt(eye, target, UP);
    aim.setFromRotationMatrix(look);
    if (cameraReady) camera.quaternion.slerp(aim, 1 - Math.exp(-dt * CAMERA.turnSmoothing));
    else { camera.quaternion.copy(aim); cameraReady = true; }

    RIGHT.set(1, 0, 0).applyQuaternion(camera.quaternion);
    camera.position.copy(eye).addScaledVector(RIGHT, Math.sin(phase) * CAMERA.sway * pace);
  }

  function resize(width, height, pixelRatio) {
    camera.aspect = width / height;
    // Widen the vertical FOV in portrait to keep the corridor comfortably in view.
    const vfov = THREE.MathUtils.radToDeg(
      2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(CAMERA.horizontalHalfFov)) / camera.aspect),
    );
    camera.fov = THREE.MathUtils.clamp(vfov, CAMERA.minVerticalFov, CAMERA.maxVerticalFov);
    camera.updateProjectionMatrix();
    return (height * pixelRatio) / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
  }

  return { camera, update, resize };
}
