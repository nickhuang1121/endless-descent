import * as THREE from './three.js';
import { GLTFLoader } from '../../vendor/addons/loaders/GLTFLoader.js';
import { pathFrame } from '../game/path.js';
import { loadV3Motion } from './packed-knight-motion.js?v=native1';
import { loadCompressedAsset } from './compressed-asset.js?v=native1';
import { assertV3Skeleton } from './character.js?v=articulated1';
import { addPreviewSword } from './preview-sword.js?v=native1';
import { createSupportHand } from './support-hand.js?v=v3-legs';

export async function loadRemnant(scene) {
  const url = new URL('../../assets/play/remnant.glb?v=remnant1', import.meta.url);
  const [{ scene: rig, parser }, bundle] = await Promise.all([
    loadCompressedAsset(url, bytes => new GLTFLoader().parseAsync(bytes, '')),
    loadV3Motion(),
  ]);
  assertV3Skeleton(rig, parser.json.extras?.v3Master?.rest, bundle);
  rig.traverse(node => { if (node.isSkinnedMesh) node.frustumCulled = false; });
  const sword = addPreviewSword(rig.getObjectByName('RightHand'));
  sword.setBladeLength(90);
  // The skinned model and the original motion bank use the same native socket.
  const support = createSupportHand(rig);
  const contact = new THREE.Object3D();
  contact.name = 'V3SupportGrip';
  rig.add(contact);
  const object = new THREE.Group();
  object.name = 'RemnantEnemy';
  object.visible = false;
  object.add(rig);
  const light = new THREE.HemisphereLight(0xffdfb6, 0x555d70, 0.85);
  object.add(light);
  scene.add(object);

  const mixer = new THREE.AnimationMixer(rig);
  const walk = mixer.clipAction(bundle.clip('WalkForward')).play();
  const attack = mixer.clipAction(bundle.clip('Attack')).setLoop(THREE.LoopOnce, 1).play();
  walk.paused = attack.paused = true;
  attack.clampWhenFinished = true;
  const frame = {}, target = new THREE.Vector3();
  const blade = [new THREE.Vector3(), new THREE.Vector3()];
  let attackWeight = 0;

  return {
    settings: bundle.settings,
    update(state, player, dt, paused) {
      object.visible = !paused && player.floor === 1 && state.hp > 0 && Math.abs(state.u - player.u) < 28;
      if (!object.visible) return null;
      pathFrame(state.u, frame);
      object.position.set(frame.x, frame.y, frame.z);
      object.rotation.y = Math.atan2(-frame.tx, -frame.tz);
      support.reset();
      const attacking = state.action === 'Attack';
      const mixTime = attacking ? 0.10 : 0.14;
      attackWeight = THREE.MathUtils.clamp(attackWeight + dt / mixTime * (attacking ? 1 : -1), 0, 1);
      if (attacking) attack.time = state.time;
      else if (state.time > 0) walk.time = state.time % walk.getClip().duration;
      attack.setEffectiveWeight(attackWeight);
      walk.setEffectiveWeight(1 - attackWeight);
      mixer.update(0);
      const weight = contact.position.x;
      if (weight > 1e-5) support.apply(sword.supportTarget(contact.position.y / weight, target), weight);
      if (!state.active) return null;
      sword.sampleBlade(...blade);
      return blade;
    },
  };
}
