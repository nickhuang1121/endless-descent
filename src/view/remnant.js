import * as THREE from './three.js';
import { GLTFLoader } from '../../vendor/addons/loaders/GLTFLoader.js';
import { PLAYER_REACTIONS } from '../game/combat-moves.js?v=reactions1';
import { createHitStop } from './hit-stop.js?v=hitstop2';
import { pathFrame } from '../game/path.js';
import { REMNANT_REACTIONS, remnantFrame } from '../game/remnant-encounter.js?v=reactions1';
import { loadV3Motion } from './packed-knight-motion.js?v=native1';
import { loadCompressedAsset } from './compressed-asset.js?v=native1';
import { assertV3Skeleton } from './character.js?v=hitstop2';
import { addPreviewSword } from './preview-sword.js?v=native1';
import { createSupportHand } from './support-hand.js?v=v3-legs';

function cloneRig(template) {
  const rig = template.clone();
  const sources = [], copies = [], nodes = new Map();
  template.traverse(node => sources.push(node));
  rig.traverse(node => copies.push(node));
  sources.forEach((source, i) => nodes.set(source, copies[i]));
  for (const source of sources) {
    if (!source.isSkinnedMesh) continue;
    const bones = source.skeleton.bones.map(bone => nodes.get(bone));
    const mesh = nodes.get(source);
    mesh.bind(new THREE.Skeleton(bones, source.skeleton.boneInverses), source.bindMatrix);
    mesh.frustumCulled = false;
  }
  return rig;
}

export async function loadRemnant(scene) {
  const url = new URL('../../assets/play/remnant.glb?v=remnant1', import.meta.url);
  const [{ scene: template, parser }, bundle] = await Promise.all([
    loadCompressedAsset(url, bytes => new GLTFLoader().parseAsync(bytes, '')),
    loadV3Motion(),
  ]);
  assertV3Skeleton(template, parser.json.extras?.v3Master?.rest, bundle);
  // Prime the shared motion cache for the player's defense reaction as well.
  const [hit, death] = await Promise.all([
    bundle.loadClip(REMNANT_REACTIONS.Hit),
    bundle.loadClip(REMNANT_REACTIONS.Death),
    bundle.loadClip(PLAYER_REACTIONS.GuardHit),
  ]);
  const clips = { WalkForward: bundle.clip('WalkForward'), Attack: bundle.clip('Attack'), Hit: hit, Death: death };
  const light = new THREE.HemisphereLight(0xffdfb6, 0x555d70, 0.85);
  light.visible = false;
  scene.add(light);
  const views = [];
  return {
    settings: bundle.settings,
    reactionDurations: { Hit: hit.duration, Death: death.duration },
    impact(index, serial) { views[index]?.impact(serial); },
    update(state, player, dt, paused) {
      const blades = state.enemies.map((enemy, i) => {
        views[i] ??= createView(scene, cloneRig(template), clips, i);
        return views[i].update(enemy, player, dt, paused || state.floor !== player.floor, state.floor);
      });
      light.visible = views.some(view => view.object.visible);
      return blades;
    },
  };
}

function createView(scene, rig, clips, index) {
  const sword = addPreviewSword(rig.getObjectByName('RightHand'));
  sword.setBladeLength(90);
  const support = createSupportHand(rig);
  const contact = new THREE.Object3D();
  contact.name = 'V3SupportGrip';
  rig.add(contact);
  const object = new THREE.Group();
  object.name = 'RemnantEnemy' + (index ? '-' + (index + 1) : '');
  object.add(rig);
  scene.add(object);

  const mixer = new THREE.AnimationMixer(rig);
  const tracks = Object.fromEntries(Object.entries(clips).map(([name, clip]) => {
    const action = mixer.clipAction(clip).play();
    action.paused = true;
    action.setEffectiveWeight(0);
    return [name, { action, weight: 0 }];
  }));
  const frame = {}, target = new THREE.Vector3(), playerFrame = {};
  const blade = [new THREE.Vector3(), new THREE.Vector3()];
  const hitStop = createHitStop();
  let floor, current;

  return {
    object,
    impact: hitStop.impact,
    update(state, player, dt, paused, level) {
      if (floor !== level) {
        floor = level;
        hitStop.clear();
        current = undefined;
        for (const track of Object.values(tracks)) track.weight = 0;
      }
      const inRange = Math.abs(state.u - player.u) < 23;
      object.visible = !paused && state.action !== 'Gone' && (inRange || state.action === 'Death');
      if (!object.visible) return null;
      remnantFrame(state, frame);
      object.position.set(frame.x, frame.y, frame.z);
      if (state.side && state.engaged) {
        pathFrame(player.u, playerFrame);
        object.rotation.y = Math.atan2(playerFrame.x - frame.x, playerFrame.z - frame.z);
      } else if (state.action !== 'Hit' && state.action !== 'Death' || !current) {
        object.rotation.y = Math.atan2(-frame.tx, -frame.tz);
      }

      support.reset();
      const active = tracks[state.action];
      const duration = active.action.getClip().duration;
      const animationDt = hitStop.advance(state.swing, dt);
      active.action.time = state.action === 'WalkForward' ?
        state.time % duration : Math.min(Math.max(0, state.time - hitStop.delay), duration);
      const blend = current ? Math.min(1, animationDt / 0.1) : 1;
      current = state.action;
      const gain = (1 - active.weight) * blend;
      for (const track of Object.values(tracks)) {
        track.weight = track === active ? track.weight + gain : track.weight * (1 - blend);
        track.action.setEffectiveWeight(track.weight);
      }
      mixer.update(0);
      const weight = contact.position.x;
      if (weight > 1e-5) support.apply(sword.supportTarget(contact.position.y / weight, target), weight);
      if (!state.active) return null;
      sword.sampleBlade(...blade);
      return blade;
    },
  };
}
