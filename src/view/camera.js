import * as THREE from './three.js';
import { CAMERA } from '../config.js';
import { pathPoint } from '../game/path.js';

export function createCameraRig() {
  const camera = new THREE.PerspectiveCamera(CAMERA.minVerticalFov, 1, CAMERA.near, CAMERA.far);
  const P = new THREE.Vector3(), Q = new THREE.Vector3();
  const eye = new THREE.Vector3(), target = new THREE.Vector3();
  const UP = new THREE.Vector3(0, 1, 0), RIGHT = new THREE.Vector3();
  const look = new THREE.Matrix4(), aim = new THREE.Quaternion();
  const rear = new THREE.Vector3(), pivot = new THREE.Vector3(), boom = new THREE.Vector3();
  let boomLength = Infinity;
  let clearance = 0;
  let collision;

  let cameraReady = false;

  function update(player, dt) {
    pathPoint(player.u, P);
    pathPoint(player.u + CAMERA.lookAhead, Q);
    RIGHT.subVectors(Q, P).cross(UP).normalize();

    // Follow the path behind the player even when their speed changes sign.
    pathPoint(Math.max(0, player.u - CAMERA.thirdDistance), rear);
    rear.y += CAMERA.thirdHeight;
    rear.addScaledVector(RIGHT, CAMERA.shoulderOffset);
    pathPoint(player.u + CAMERA.thirdLookAhead, target);
    target.y += CAMERA.thirdLookHeight;
    pivot.copy(P);
    pivot.y += CAMERA.thirdPivotHeight;
    boom.copy(rear).sub(pivot);
    const distance = boom.length();
    boom.normalize();
    const safe = collision ? collision.safeDistance(pivot, boom, distance) : distance;
    // Retract immediately for clearance and ease back out after an obstruction.
    boomLength = safe < boomLength ? safe : THREE.MathUtils.damp(boomLength, safe, CAMERA.boomRecovery, dt);
    eye.copy(pivot).addScaledVector(boom, boomLength);
    clearance = Math.hypot(eye.x - P.x, eye.z - P.z);
    look.lookAt(eye, target, UP);
    aim.setFromRotationMatrix(look);
    if (cameraReady) camera.quaternion.slerp(aim, 1 - Math.exp(-dt * CAMERA.turnSmoothing));
    else { camera.quaternion.copy(aim); cameraReady = true; }

    camera.position.copy(eye);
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

  return {
    camera, update, resize,
    setCollision(value) { collision = value; },
    get showFullBody() { return clearance > CAMERA.fullBodyClearance; },
  };
}
