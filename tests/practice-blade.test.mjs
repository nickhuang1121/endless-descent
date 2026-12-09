import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { motion } from './helpers/knight-motion.mjs';
import { GLTFLoader } from '../vendor/addons/loaders/GLTFLoader.js';
import { createGame } from '../src/game/game.js';
import { pathFrame } from '../src/game/path.js';
import { createPracticeModel } from '../src/game/practice.js';
import { createMotionController } from '../src/view/character.js';
import { addPreviewSword } from '../src/view/preview-sword.js';
import * as THREE from '../src/view/three.js';

test('shipped cuts reach their intended practice pads on the stairs and punish poor jump spacing', async () => {
  const file = await readFile(new URL('../assets/knight.glb', import.meta.url));
  const loader = new GLTFLoader().register(() => ({
    name: 'HeadlessMaterial', loadMaterial: async () => new THREE.MeshBasicMaterial(),
  }));
  const { scene: rig } = await loader.parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.length), '');
  const root = new THREE.Group().add(rig);
  const grip = new THREE.Group();
  grip.name = 'V3SupportGrip';
  rig.add(grip);
  const sword = addPreviewSword(rig.getObjectByName('RightHand'));
  sword.setBladeLength(105);

  function contacts(start, retreat, command) {
    const game = createGame();
    const settings = { ...motion.settings, clipDurations: motion.clipDurations };
    game.setMotionSettings(settings);
    game.player.u = start;
    const practice = createPracticeModel();
    practice.place(game.player);
    game.player.u -= retreat;
    const mixer = createMotionController(rig, [motion.clip('Idle')], settings, motion);
    const base = new THREE.Vector3(), tip = new THREE.Vector3();
    for (let i = 0; i < 42; i++) {
      game.update(i ? {} : command, 1 / 60);
      const frame = pathFrame(game.player.u, {});
      root.position.set(frame.x, frame.y, frame.z);
      root.rotation.y = Math.atan2(frame.tx, frame.tz);
      mixer.update(game.action, 0, 1 / 60, false);
      sword.sampleBlade(base, tip);
      practice.update(game.player, game.action, 1 / 60, { active: game.action.active, base, tip });
    }
    mixer.dispose();
    return practice.state.pads.filter(p => p.struck).map(p => p.label).join('');
  }

  assert.equal(contacts(1.5, 0, { attack: true }), '中');
  assert.equal(contacts(1.5, 0, { technique: 'left' }), '左中');
  assert.equal(contacts(1.5, 0, { technique: 'right' }), '中右');
  assert.equal(contacts(34, 0, { technique: 'jump' }), '');
  assert.equal(contacts(34, 1.3, { technique: 'jump' }), '中');
});
