import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from '../src/view/three.js';
import { CAMERA, DUNGEON } from '../src/config.js';
import { PATH, frameAt, pathPoint } from '../src/game/path.js';
import { createCameraRig } from '../src/view/camera.js';
import { buildDungeon } from '../src/view/dungeon.js';
import { createShared, THEME_ORANGE } from '../src/view/materials.js';

const { cameraCollision } = buildDungeon(THEME_ORANGE, createShared(THEME_ORANGE), {
  wall: {}, floor: {},
}, 1);
const player = u => ({ u, floor: 1, speed: 0, stride: 0 });
const point = u => pathPoint(u, new THREE.Vector3());

test('camera collision queries the built pillars, walls, treads and sloped stair ceiling', () => {
  const cast = (u, height, dir) => {
    const from = point(u);
    from.y += height;
    return cameraCollision.safeDistance(from, dir, 6);
  };
  const up = new THREE.Vector3(0, 1, 0), down = new THREE.Vector3(0, -1, 0);
  const right = new THREE.Vector3(0, 0, 1);
  const pillar = cast(14 + DUNGEON.PILLAR_W / 2, 1.6, right);
  const wall = cast(17, 1.6, right);
  assert.ok(pillar > 0 && pillar < wall && wall < DUNGEON.W / 2);
  assert.ok(cast(5.5, 1.2, down) < 1.5);
  assert.ok(cast(5.5, 1.2, up) < DUNGEON.STAIR_H - 1.2);
  assert.ok(cast(5.5, 1.2, right) < DUNGEON.STAIR_W / 2);
});

test('third person stays behind both walking directions around bends and wraps with the stair', () => {
  const rig = createCameraRig('third');
  rig.setCollision(cameraCollision);
  for (const u of [2, 14.5, PATH.pieces[1].v0 + 4, PATH.pieces[7].v0 + 8]) {
    for (const speed of [-3, 5]) {
      const actor = { ...player(u), speed };
      for (let i = 0; i < 60; i++) rig.update(actor, 1 / 60);
      const frame = frameAt(u, {});
      const behind = rig.camera.position.clone().sub(point(u));
      assert.ok(behind.x * frame.tx + behind.z * frame.tz < -0.5);
      const forward = rig.camera.getWorldDirection(new THREE.Vector3());
      assert.ok(forward.x * frame.tx + forward.z * frame.tz > 0.6);
    }
  }
  const before = createCameraRig('third');
  const after = createCameraRig('third');
  for (const [r, u] of [[before, PATH.FLOOR_LEN + 6], [after, 6]]) {
    r.setCollision(cameraCollision);
    r.update(player(u), 0.05);
  }
  const shift = new THREE.Vector3().copy(PATH.FLOOR_SHIFT);
  assert.ok(before.camera.position.clone().sub(shift).distanceTo(after.camera.position) < 0.001);
});

test('switches blend without camera teleport, retract for obstructions and recover gradually', () => {
  const rig = createCameraRig();
  const actor = player(25);
  rig.update(actor, 1/60);
  const eye = rig.camera.position.clone();
  rig.toggleMode();
  rig.update(actor, 1/60);
  assert.ok(rig.thirdPersonBlend > 0 && rig.thirdPersonBlend < 1);
  assert.ok(rig.camera.position.distanceTo(eye) < CAMERA.thirdDistance / 3);
  for (let i = 0; i < 120; i++) rig.update(actor, 1/60);
  const full = rig.camera.position.clone();
  rig.setCollision({ safeDistance: () => 0.7 });
  rig.update(actor, 1/60);
  const retracted = rig.camera.position.clone();
  assert.ok(full.distanceTo(retracted) > 1);
  assert.equal(rig.mode, 'third');
  rig.setCollision(cameraCollision);
  rig.update(actor, 1/60);
  assert.ok(rig.camera.position.distanceTo(retracted) < 0.4);
});
