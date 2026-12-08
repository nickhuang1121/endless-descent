import * as THREE from './three.js';
import { ACTION } from '../action-config.js';
import { CAMERA, MOVEMENT } from '../config.js';
import { pathPoint } from '../game/path.js';

export function createCameraRig(initialMode = 'first') {
  const camera = new THREE.PerspectiveCamera(CAMERA.minVerticalFov, 1, CAMERA.near, CAMERA.far);
  const P = new THREE.Vector3(), Q = new THREE.Vector3();
  const eye = new THREE.Vector3(), target = new THREE.Vector3();
  const UP = new THREE.Vector3(0, 1, 0), RIGHT = new THREE.Vector3();
  const look = new THREE.Matrix4(), aim = new THREE.Quaternion();
  const rear = new THREE.Vector3(), pivot = new THREE.Vector3(), boom = new THREE.Vector3();
  const thirdTarget = new THREE.Vector3();
  let mode = initialMode === 'third' ? 'third' : 'first';
  let blend = mode === 'third' ? 1 : 0;
  let boomLength = Infinity;
  let clearance = 0;
  let collision;
  function setMode(next) {
    mode = next === 'third' ? 'third' : 'first';
    return mode;
  }

  let cameraReady = false;

  function update(player, dt, action) {
    const goal = mode === 'third' ? 1 : 0;
    blend = THREE.MathUtils.damp(blend, goal, CAMERA.switchSmoothing, dt);
    if (Math.abs(blend - goal) < 0.001) blend = goal;
    pathPoint(player.u, P);
    pathPoint(player.u + CAMERA.lookAhead, Q);
    const pace = Math.min(1, Math.abs(player.speed) / MOVEMENT.forwardSpeed);
    const phase = (player.stride / CAMERA.strideLength) * Math.PI;
    eye.set(P.x, P.y + CAMERA.eyeHeight + Math.abs(Math.sin(phase)) * -CAMERA.bob * pace, P.z);
    if (action?.name === 'RollBackward') {
      const tilt = Math.sin(Math.PI * Math.min(1, action.time / ACTION.rollSeconds));
      eye.y -= CAMERA.rollDip * tilt * tilt;
    }
    target.set(Q.x, Q.y + CAMERA.eyeHeight - CAMERA.lookDown, Q.z);

    RIGHT.subVectors(Q, P).cross(UP).normalize();
    eye.addScaledVector(RIGHT, Math.sin(phase) * CAMERA.sway * pace);
    if (blend > 0) {
      // The orbit follows the same corridor behind the player, including its
      // stair grade. It remains behind them when their speed changes sign.
      pathPoint(Math.max(0, player.u - CAMERA.thirdDistance), rear);
      rear.y += CAMERA.thirdHeight;
      rear.addScaledVector(RIGHT, CAMERA.shoulderOffset);
      pathPoint(player.u + CAMERA.thirdLookAhead, thirdTarget);
      thirdTarget.y += CAMERA.thirdLookHeight;
      target.lerp(thirdTarget, blend);

      pivot.copy(P);
      pivot.y += CAMERA.thirdPivotHeight;
      pivot.lerp(eye, 1 - blend);
      boom.copy(rear).lerp(eye, 1 - blend).sub(pivot);
      const distance = boom.length();
      if (distance > 0) boom.divideScalar(distance);
      const safe = collision ? collision.safeDistance(pivot, boom, distance) : distance;
      // Retract immediately for clearance; damp extension after an obstruction.
      boomLength = safe < boomLength ? safe : THREE.MathUtils.damp(boomLength, safe, CAMERA.boomRecovery, dt);
      eye.copy(pivot).addScaledVector(boom, boomLength);
    } else {
      boomLength = Infinity;
    }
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
    camera, update, resize, setMode,
    setCollision(value) { collision = value; },
    toggleMode() { return setMode(mode === 'first' ? 'third' : 'first'); },
    get mode() { return mode; },
    get thirdPersonBlend() { return blend; },
    get showFullBody() { return clearance > CAMERA.fullBodyClearance; },
  };
}
