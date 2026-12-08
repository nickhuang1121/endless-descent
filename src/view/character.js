import * as THREE from './three.js';
import { GLTFLoader } from '../../vendor/addons/loaders/GLTFLoader.js';
import { CHARACTER } from '../config.js';
import { pathFrame } from '../game/path.js';
import { readSwordV3, readSwordV3Preview } from './sword-v3.js?v=v3-pages';
import { readKnightMotion } from './packed-knight-motion.js';
import { addPreviewSword } from './preview-sword.js?v=v3-grip';
import { createSupportHand } from './support-hand.js?v=v3-legs';
import { createFootPlacement } from './stair-feet.js';

const modelUrl = new URL('../../assets/knight.glb?v=v3-pages', import.meta.url);
const loops = new Set(['Idle', 'WalkForward', 'WalkBackward', 'RunForward']);
const states = [...loops, 'Guard', 'Attack', 'Combo', 'Finisher', 'RollBackward'];

function createMotionController(rig, clips, settings) {
  const mixer = new THREE.AnimationMixer(rig);
  const tracks = new Map();
  for (const clip of clips) {
    const name = clip.name;
    const action = mixer.clipAction(clip);
    if (!loops.has(name)) {
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = true;
    }
    tracks.set(name, { action, weight: 0, from: 0 });
  }
  const gaitSpeeds = { WalkForward: settings.forwardGaitSpeed, WalkBackward: settings.backwardGaitSpeed,
    RunForward: settings.runGaitSpeed };

  let currentName;
  let wasPreview = false;
  let elapsed = 0;
  let libraryClip;

  function setLibraryClip(clip) {
    if (libraryClip) {
      mixer.uncacheClip(libraryClip);
      tracks.delete(libraryClip.name);
      if (currentName === libraryClip.name) currentName = undefined;
    }
    libraryClip = clip;
    tracks.set(clip.name, { action: mixer.clipAction(clip), weight: 0, from: 0 });
  }

  function update(state, speed, dt, preview) {
    const track = tracks.get(state.name);
    if (state.name !== currentName || state.time < track.previousTime || preview !== wasPreview) {
      // Capture the actual weights so a quick second transition does not pop.
      for (const slot of tracks.values()) slot.from = slot.weight;
      elapsed = currentName ? 0 : CHARACTER.actionBlendSeconds;
      const fromAction = tracks.get(currentName)?.action;
      const changeStride = !preview && !wasPreview && (
        (currentName === 'WalkForward' && state.name === 'RunForward') ||
        (currentName === 'RunForward' && state.name === 'WalkForward')
      );
      currentName = state.name;
      track.action.reset().play();
      if (changeStride) {
        // The two V3 cycles start on opposite feet. Carry the planted foot
        // through the blend, even if the player switches halfway through.
        const phase = (fromAction.time / fromAction.getClip().duration + 0.5) % 1;
        track.action.time = phase * track.action.getClip().duration;
      }
    }
    wasPreview = preview;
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

    if (preview) {
      track.action.paused = true;
      track.action.time = state.time;
    } else if (gaitSpeeds[state.name]) {
      track.action.setEffectiveTimeScale(Math.min(Math.abs(speed) / gaitSpeeds[state.name], CHARACTER.maxGaitRate));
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
    setLibraryClip,
    duration: (name) => tracks.get(name).action.getClip().duration,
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
  const { scene: rig, parser } = await new GLTFLoader().loadAsync(modelUrl.href);
  const bundle = await readKnightMotion(parser);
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
  let motion;
  rig.getObjectByName('FP_Katana').visible = false;
  const { setBladeLength, supportTarget } = addPreviewSword(rig.getObjectByName('RightHand'));
  const support = createSupportHand(rig);
  const feet = createFootPlacement(rig);
  const contact = new THREE.Object3D();
  contact.name = 'V3SupportGrip';
  rig.add(contact);
  const palmTarget = new THREE.Vector3();
  setBladeLength(105);
  object.visible = false;
  addTorchLighting(object);
  scene.add(object);

  const frame = {};
  return {
    object,
    setBladeLength,
    motionDuration: (name) => motion.duration(name),
    previewCatalog: bundle?.catalog ?? [],
    async loadPreviewClip(file, id, signal) {
      const clip = file ? await readSwordV3Preview(file, rig, id) : bundle.clip(id);
      if (!signal.aborted) motion.setLibraryClip(clip);
    },
    async loadSwordV3(file) {
      if (!file && !bundle) throw new Error('Knight motion is missing from the model');
      const { animations: clips, settings } = file ? await readSwordV3(file, rig, states) :
        { animations: states.map(name => bundle.clip(name)), settings: { ...bundle.settings } };
      if (!settings.runGaitSpeed && bundle) {
        clips.push(bundle.clip('RunForward'));
        settings.runGaitSpeed = bundle.settings.runGaitSpeed;
      }
      const nextMotion = createMotionController(rig, clips, settings);
      support.reset();
      feet.reset();
      motion?.dispose();
      motion = nextMotion;
      return settings;
    },
    update(player, action, dt, cameraRig, preview = false) {
      pathFrame(player.u, frame);
      object.position.set(frame.x, frame.y, frame.z);
      object.rotation.y = Math.atan2(frame.tx, frame.tz);
      object.visible = Boolean(motion) && cameraRig.showFullBody;
      support.reset();
      feet.reset();
      motion?.update(action, player.speed, dt, preview);
      if (motion) feet.apply(object, frame, player.u, dt, action.name);
      // The mixer blends both contact weight and weighted distance across
      // actions. A released hand follows the original animation directly.
      const weight = contact.position.x;
      if (weight > 1e-5) support.apply(supportTarget(contact.position.y / weight, palmTarget), weight);
    },
  };
}
