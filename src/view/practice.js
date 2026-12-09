import * as THREE from './three.js';
import { createPracticeModel } from '../game/practice.js';

export function createPractice(scene, character) {
  const model = createPracticeModel();
  const group = new THREE.Group();
  group.name = 'PracticeTargets';
  group.visible = false;
  const disk = new THREE.CylinderGeometry(1, 1, 0.12, 24);
  disk.rotateX(Math.PI / 2);
  const rim = new THREE.TorusGeometry(0.19, 0.012, 6, 28);
  const boss = new THREE.SphereGeometry(0.055, 12, 8);
  const post = new THREE.CylinderGeometry(0.027, 0.042, 1, 8);
  const brass = new THREE.MeshStandardMaterial({ color: 0xc29555, metalness: 0.65, roughness: 0.45 });
  const wood = new THREE.MeshStandardMaterial({ color: 0x583c27, roughness: 0.9 });
  const pads = model.state.pads.map(pad => {
    const holder = new THREE.Group();
    const face = new THREE.MeshStandardMaterial({ color: 0x64584d, emissive: 0xffbb55, roughness: 0.9 });
    const board = new THREE.Mesh(disk, face);
    board.scale.set(pad.radius, pad.radius, 1);
    const ring = new THREE.Mesh(rim, brass);
    const center = new THREE.Mesh(boss, brass);
    center.position.z = ring.position.z = -0.065;
    const stick = new THREE.Mesh(post, wood);
    stick.scale.y = 2.2;
    stick.position.set(0, -1.1, 0.085);
    holder.add(stick, board, ring, center);
    group.add(holder);
    return { holder, face };
  });
  scene.add(group);
  const base = new THREE.Vector3(), tip = new THREE.Vector3();

  let bladeChanged = false;
  return {
    setCharacter(next) {
      bladeChanged = character !== next;
      character = next;
    },
    place: model.place,
    clear() { model.clear(); group.visible = false; },
    get enabled() { return model.state.enabled; },
    update(player, action, dt, options) {
      if (!model.state.enabled) return model.state;
      // A blade sweep must never join endpoints sampled on two different rigs.
      const blade = !bladeChanged && !options.paused && options.active && character.sampleBlade(base, tip);
      bladeChanged = false;
      const state = model.update(player, action, dt, { ...options, base: blade ? base : null, tip });
      group.visible = state.visible;
      if (group.visible) {
        for (let i = 0; i < pads.length; i++) {
          const pad = state.pads[i];
          const { holder, face } = pads[i];
          holder.position.set(pad.x, pad.y, pad.z);
          holder.rotation.y = state.yaw;
          face.emissiveIntensity = 0.09 + (i === 1 ? state.pulse * 1.25 : 0) + pad.flash * 4;
          face.emissive.setHex(pad.flash ? 0xb9edff : 0xffa145);
        }
      }
      return state;
    },
  };
}
