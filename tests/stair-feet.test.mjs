import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { motion } from './helpers/knight-motion.mjs';
import { GLTFLoader } from '../vendor/addons/loaders/GLTFLoader.js';
import { DUNGEON } from '../src/config.js';
import { PATH, pathFrame } from '../src/game/path.js';
import { createFootPlacement } from '../src/view/stair-feet.js';
import * as THREE from '../src/view/three.js';

const asset = name => readFileSync(new URL(`../assets/${name}`, import.meta.url));
const stepDepth = DUNGEON.STAIR_RUN / DUNGEON.STEPS;
const stepRise = DUNGEON.STAIR_RISE / DUNGEON.STEPS;

// Height of the actual horizontal faces in the dungeon mesh.
function surface(u) {
  if (u < 0) return DUNGEON.STAIR_RISE;
  const floor = Math.floor(u / PATH.FLOOR_LEN);
  const stairIndex = Math.floor((u - floor * PATH.FLOOR_LEN) / stepDepth);
  return floor * PATH.FLOOR_SHIFT.y + Math.max(0, DUNGEON.STAIR_RISE - (stairIndex + 1) * stepRise);
}

async function place(name, frameIndex, u) {
  const bytes = asset('knight.glb');
  const loader = new GLTFLoader().register(() => ({
    name: 'HeadlessMaterial', loadMaterial: async () => new THREE.MeshBasicMaterial(),
  }));
  const { scene: rig } = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), '');
  const root = new THREE.Group().add(rig);
  const clip = motion.clip(name);
  for (const track of clip.tracks) {
    const [bone, property] = track.name.split('.');
    rig.getObjectByName(bone)?.[property].fromArray(track.values, frameIndex * (property === 'position' ? 3 : 4));
  }
  const frame = pathFrame(u, {});
  root.position.set(frame.x, frame.y, frame.z);
  root.rotation.y = Math.atan2(frame.tx, frame.tz);
  createFootPlacement(rig).apply(root, frame, u, 1 / 60, name);
  root.updateMatrixWorld(true);

  const armor = rig.getObjectByName('TP_KnightArmor');
  const bind = armor.geometry.attributes.position;
  const gaps = [Infinity, Infinity];
  const point = new THREE.Vector3();
  for (let i = 0; i < bind.count; i++) {
    if (bind.getY(i) > 0.145) continue;
    armor.getVertexPosition(i, point).applyMatrix4(armor.matrixWorld);
    const along = u + (point.x - frame.x) * frame.tx + (point.z - frame.z) * frame.tz;
    const side = bind.getX(i) > 0 ? 0 : 1;
    gaps[side] = Math.min(gaps[side], point.y - surface(along));
  }
  return { gaps, bodyOffset: root.position.y - frame.y };
}

test('idle soles meet the visible treads, with the same placement across the floor wrap', async () => {
  for (const u of [1.5, 6, 34]) {
    const { gaps } = await place('Idle', 0, u);
    assert.ok(gaps.every(gap => Math.abs(gap) < 0.015), `u=${u}, sole gaps=${gaps}`);
  }
  const entry = await place('Idle', 0, 0.045);
  const exit = await place('Idle', 0, PATH.FLOOR_LEN + 0.045);
  assert.ok(exit.gaps.every((gap, i) => Math.abs(gap - entry.gaps[i]) < 0.001));
  assert.ok(Math.abs(exit.bodyOffset - entry.bodyOffset) < 0.001);
});

test('the running swing foot keeps its lift, and a jump remains airborne on stairs', async () => {
  const flat = await place('RunForward', 0, 34);
  const stair = await place('RunForward', 0, 1.5);
  assert.ok(flat.gaps[0] > 0.1 && Math.abs(flat.gaps[1]) < 0.015);
  assert.ok(Math.abs(stair.gaps[0] - flat.gaps[0]) < 0.02 && Math.abs(stair.gaps[1]) < 0.015);
  const jumping = await place('IP/Jump', 8, 1.5);
  assert.equal(jumping.bodyOffset, 0);
  assert.ok(jumping.gaps.every(gap => gap > 0.25));
});
