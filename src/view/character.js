import * as THREE from './three.js';
import { GLTFLoader } from '../../vendor/addons/loaders/GLTFLoader.js';
import { CHARACTER } from '../config.js';
import { pathFrame } from '../game/path.js';
import { readSwordV3 } from './sword-v3.js';

const modelUrl = new URL('../../assets/knight.glb', import.meta.url);
const loops = new Set(['Idle', 'WalkForward', 'WalkBackward']);
const states = [...loops, 'Guard', 'Attack', 'Combo', 'Finisher', 'RollBackward'];

function createMotionController(rig, clips, settings = CHARACTER) {
  const mixer = new THREE.AnimationMixer(rig);
  const tracks = new Map();
  for (const name of states) {
    const clip = THREE.AnimationClip.findByName(clips, name);
    if (!clip) throw new Error(`Missing knight animation: ${name}`);
    const action = mixer.clipAction(clip);
    if (!loops.has(name)) {
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = true;
    }
    tracks.set(name, { action, weight: 0, from: 0 });
  }

  let currentName;
  let elapsed = 0;

  function update(state, speed, dt) {
    const track = tracks.get(state.name);
    if (state.name !== currentName || state.time < track.previousTime) {
      // Capture the actual weights so a quick second transition does not pop.
      for (const slot of tracks.values()) slot.from = slot.weight;
      elapsed = currentName ? 0 : CHARACTER.actionBlendSeconds;
      currentName = state.name;
      track.action.reset().play();
    }
    track.previousTime = state.time;
    elapsed += dt;
    const blend = THREE.MathUtils.clamp(elapsed / CHARACTER.actionBlendSeconds, 0, 1);
    const smoothBlend = blend * blend * (3 - 2 * blend);
    for (const slot of tracks.values()) {
      const target = slot === track ? 1 : 0;
      const weight = THREE.MathUtils.lerp(slot.from, target, smoothBlend);
      if (weight === 0 && slot.weight > 0) slot.action.stop();
      slot.weight = weight;
      slot.action.setEffectiveWeight(weight);
    }

    if (state.name === 'WalkForward' || state.name === 'WalkBackward') {
      const gaitSpeed = state.name === 'WalkForward' ? settings.forwardGaitSpeed : settings.backwardGaitSpeed;
      track.action.setEffectiveTimeScale(Math.min(Math.abs(speed) / gaitSpeed, CHARACTER.maxGaitRate));
    } else if (!loops.has(state.name)) {
      // The simulation owns attack windows and the roll curve. Sample these clips
      // at its elapsed time, even when the tab resumes or a late combo is queued.
      track.action.paused = true;
      const duration = track.action.getClip().duration;
      const loopStart = state.name === 'Guard' && settings.guardLoopStart;
      track.action.time = loopStart && state.time >= loopStart ?
        loopStart + (state.time - loopStart) % (duration - loopStart) : Math.min(state.time, duration);
    }
    mixer.update(dt);
  }

  return {
    update,
    dispose() {
      mixer.stopAllAction();
      mixer.uncacheRoot(rig);
    },
  };
}

function addTorchLighting(anchor) {
  const skylight = new THREE.HemisphereLight(0xffe0c4, 0x66728c, 1.7);
  const key = new THREE.DirectionalLight(0xffc389, 2.6);
  const rim = new THREE.DirectionalLight(0xffe9d4, 2);
  key.position.set(-2, 3, 2);
  rim.position.set(1.5, 2, -3);
  anchor.add(skylight, key, key.target, rim, rim.target);
}

export async function loadCharacter(scene) {
  const { scene: rig, animations } = await new GLTFLoader().loadAsync(modelUrl.href);
  const object = new THREE.Group();
  object.name = 'Knight';
  object.add(rig);
  rig.getObjectByName('FP_KnightArms').visible = false;
  rig.traverse((part) => {
    if (!part.isMesh) return;
    // These few animated parts always surround the camera target. Avoid binding
    // frustum culling to a bounding sphere measured in a different pose.
    part.frustumCulled = false;
  });
  let motion = createMotionController(rig, animations);
  addTorchLighting(object);
  scene.add(object);

  const frame = {};
  return {
    object,
    async loadSwordV3(file) {
      const { animations: clips, settings } = await readSwordV3(file, rig, states);
      const nextMotion = createMotionController(rig, clips, settings);
      motion.dispose();
      motion = nextMotion;
      return settings;
    },
    update(player, action, dt, cameraRig) {
      pathFrame(player.u, frame);
      object.position.set(frame.x, frame.y, frame.z);
      object.rotation.y = Math.atan2(frame.tx, frame.tz);
      object.visible = cameraRig.showFullBody;
      motion.update(action, player.speed, dt);
    },
  };
}
