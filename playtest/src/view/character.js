import * as THREE from './three.js';
import { mergeGeometries } from '../../vendor/addons/utils/BufferGeometryUtils.js';
import { GLTFLoader } from '../../vendor/addons/loaders/GLTFLoader.js';
import { CHARACTER, DUNGEON } from '../config.js';
import { contactShadow } from './relics.js';
import { pathFrame } from '../game/path.js';
import { loadV3Motion } from './packed-knight-motion.js';
import { loadCompressedAsset } from './compressed-asset.js';
import { SWORD_BASE_CM, swordHandling } from '../game/sword-handling.js';
import { addPreviewSword } from './preview-sword.js';
import { createSupportHand } from './support-hand.js';
import { createFootPlacement } from './stair-feet.js';
import { createHitStop } from './hit-stop.js';
import { createBladeTrail } from './blade-trail.js';

const defaultSkin = new URL('../../assets/play/v3.glb?v=rear-fauld1', import.meta.url);
const loops = new Set(['Idle', 'WalkForward', 'WalkBackward', 'RunForward']);
const states = [...loops, 'Guard', 'Attack', 'Combo', 'Finisher', 'RollBackward'];

export function createMotionController(rig, clips, settings, bundle) {
  const mixer = new THREE.AnimationMixer(rig);
  const hitStop = createHitStop();
  const tracks = new Map();
  const librarySlot = Symbol('preview');
  function addTrack(clip, key = clip.name) {
    const name = clip.name;
    const action = mixer.clipAction(clip);
    if (!loops.has(name)) {
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = true;
    }
    const track = { action, weight: 0, from: 0 };
    tracks.set(key, track);
    return track;
  }
  for (const clip of clips) addTrack(clip);
  const gaitSpeeds = { WalkForward: settings.forwardGaitSpeed, WalkBackward: settings.backwardGaitSpeed,
    RunForward: settings.runGaitSpeed };

  let currentName;
  let wasPreview = false;
  let elapsed = 0;
  let libraryClip;
  let timedSerial;
  let previousTime = 0;
  function setLibraryClip(clip) {
    if (libraryClip) {
      mixer.uncacheClip(libraryClip);
      tracks.delete(librarySlot);
      if (currentName === librarySlot) currentName = undefined;
    }
    libraryClip = clip;
    addTrack(clip, librarySlot);
  }

  function update(state, speed, dt, preview) {
    const name = preview && libraryClip?.name === state.name ? librarySlot : state.clip ?? state.name;
    const track = tracks.get(name) ?? addTrack(bundle.clip(name));
    if (preview) hitStop.clear();
    const clock = state.clipTime ?? state.time;
    // Hit stop's delay is subtracted from the attack clock. Feed it that clock's
    // step so a slower or faster sword still freezes on the contact pose.
    const continued = state.serial === timedSerial && state.time >= previousTime;
    const clockStep = continued ? state.time - previousTime : dt;
    timedSerial = state.serial;
    previousTime = state.time;
    const animationDt = preview ? dt : hitStop.advance(state.serial, clockStep);
    const time = Math.max(0, clock - hitStop.delay);
    if (name !== currentName || clock < track.previousTime || preview !== wasPreview) {
      // Capture the actual weights so a quick second transition does not pop.
      for (const slot of tracks.values()) slot.from = slot.weight;
      elapsed = currentName ? 0 : CHARACTER.actionBlendSeconds;
      const fromAction = tracks.get(currentName)?.action;
      const changeStride = !preview && !wasPreview && (
        (currentName === 'WalkForward' && state.name === 'RunForward') ||
        (currentName === 'RunForward' && state.name === 'WalkForward')
      );
      currentName = name;
      track.action.reset().play();
      if (changeStride) {
        // The two V3 cycles start on opposite feet. Carry the planted foot
        // through the blend, even if the player switches halfway through.
        const phase = (fromAction.time / fromAction.getClip().duration + 0.5) % 1;
        track.action.time = phase * track.action.getClip().duration;
      }
    }
    wasPreview = preview;
    track.previousTime = clock;
    elapsed += animationDt;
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
      track.action.time = time;
    } else if (gaitSpeeds[state.name]) {
      track.action.setEffectiveTimeScale(Math.min(Math.abs(speed) / gaitSpeeds[state.name], CHARACTER.maxGaitRate));
    } else if (!loops.has(state.name)) {
      // The simulation owns attack windows and the roll curve. Sample these clips
      // at its elapsed time, even when the tab resumes or a late combo is queued.
      track.action.paused = true;
      const duration = track.action.getClip().duration;
      const loopStart = state.name === 'Guard' && settings.guardLoopStart;
      track.action.time = loopStart && time >= loopStart ?
        loopStart + (time - loopStart) % (duration - loopStart) : Math.min(time, duration);
    }
    mixer.update(animationDt);
  }

  return {
    update,
    impact: hitStop.impact,
    get swingDelay() { return hitStop.delay; },
    setLibraryClip,
    duration: (name) => libraryClip?.name === name ? libraryClip.duration : tracks.get(name).action.getClip().duration,
    reset() {
      hitStop.clear();
      mixer.stopAllAction();
      currentName = timedSerial = undefined;
      wasPreview = false;
      for (const track of tracks.values()) {
        track.weight = track.from = 0;
        track.previousTime = undefined;
      }
    },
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

export function assertV3Skeleton(rig, restSha256, bundle) {
  if (restSha256 !== bundle.restSha256) {
    throw new Error('Skin rest pose does not match the V3 motion library');
  }
  const bones = new Map();
  rig.traverse(node => {
    if (!node.isBone) return;
    if (bones.has(node.name)) throw new Error('Duplicate V3 bone ' + node.name);
    bones.set(node.name, node);
  });
  if (!bones.size || bones.size !== bundle.jointNames.length || bundle.restJoints?.length !== bones.size ||
      bundle.jointNames.some(name => !bones.has(name))) {
    throw new Error('Skin joints do not match the V3 motion library');
  }
  rig.updateMatrixWorld(true);
  for (const [name, parentName, rest] of bundle.restJoints) {
    const bone = bones.get(name);
    let parent = bone?.parent;
    while (parent && !parent.isBone) parent = parent.parent;
    if (!bone || (parent?.name ?? null) !== parentName ||
        rest.some((value, i) => Math.abs(bone.matrixWorld.elements[i] - value) > 1e-6)) {
      throw new Error('Skin bind frame does not match V3 bone ' + name);
    }
  }
}

// The twenty V3 glove and arm parts share a bind space and just two materials.
// Consolidate each material once. Keep the body separate for the eye-level camera.
export function batchArmor(rig) {
  const body = rig.getObjectByName('TP_KnightArmor');
  if (!body) return;
  body.layers.set(1);
  const groups = new Map();
  for (const part of body.children) {
    if (!part.isSkinnedMesh) continue;
    if (!/^(Right|Left)/.test(part.name)) {
      part.layers.set(1);
      continue;
    }
    const batch = groups.get(part.material) ?? [];
    groups.set(part.material, batch);
    batch.push(part);
  }
  for (const parts of groups.values()) {
    const [first, ...rest] = parts;
    if (!rest.length || rest.some(p => p.skeleton !== first.skeleton || !p.matrix.equals(first.matrix) ||
        !p.bindMatrix.equals(first.bindMatrix))) continue;
    const geometry = mergeGeometries(parts.map(p => p.geometry));
    if (!geometry) continue;
    first.geometry = geometry;
    for (const part of rest) part.removeFromParent();
  }
}

export async function loadCharacter(scene, onProgress, skin = defaultSkin) {
  const skinUrl = new URL(skin, defaultSkin);
  const loader = new GLTFLoader();
  const [{ scene: rig, parser }, bundle] = await Promise.all([
    loadCompressedAsset(skinUrl, bytes => loader.parseAsync(bytes, new URL('.', skinUrl).href), onProgress),
    loadV3Motion(),
  ]);
  assertV3Skeleton(rig, parser.json.extras?.v3Master?.rest, bundle);
  const object = new THREE.Group();
  object.name = 'V3Knight';
  object.add(rig);
  rig.traverse((part) => {
    if (!part.isMesh) return;
    // These few animated parts always surround the camera target. Avoid binding
    // frustum culling to a bounding sphere measured in a different pose.
    part.frustumCulled = false;
  });
  const { setBladeLength: setMeshLength, supportTarget, sampleBlade } = addPreviewSword(rig.getObjectByName('RightHand'));
  let handling = swordHandling(SWORD_BASE_CM);
  function setBladeLength(cm) {
    setMeshLength(cm);
    handling = swordHandling(cm);
  }
  const support = createSupportHand(rig);
  const feet = createFootPlacement(rig);
  batchArmor(rig);
  const contact = new THREE.Object3D();
  contact.name = 'V3SupportGrip';
  rig.add(contact);
  const palmTarget = new THREE.Vector3();
  setBladeLength(SWORD_BASE_CM);
  object.visible = false;
  addTorchLighting(object);
  const settings = { ...bundle.settings, clipDurations: bundle.clipDurations };
  const motion = createMotionController(rig, states.map(name => bundle.clip(name)), settings, bundle);
  scene.add(object);
  const trail = createBladeTrail(scene);
  const shadow = contactShadow();
  scene.add(shadow);

  const frame = {};
  return {
    object,
    settings,
    impact: motion.impact,
    reset() {
      support.reset();
      feet.clear();
      motion.reset();
      trail.update({}, undefined, 0, false, sampleBlade);
    },
    get swingDelay() { return motion.swingDelay; },
    get swordHandling() { return handling; },
    setBladeLength,
    sampleBlade(base, tip) {
      sampleBlade(base, tip);
      return true;
    },
    motionDuration: (name) => motion.duration(name),
    previewCatalog: bundle.catalog,
    async loadPreviewClip(id, signal) {
      const clip = await bundle.loadClip(id, signal);
      if (!signal?.aborted) motion.setLibraryClip(clip);
    },
    update(player, action, dt, cameraRig, preview = false) {
      pathFrame(player.u, frame);
      object.position.set(frame.x, frame.y, frame.z);
      object.rotation.y = Math.atan2(frame.tx, frame.tz);
      object.visible = cameraRig.showFullBody || cameraRig.firstPerson;
      // The idle grip hangs below the eye line. Avoid showing the open rear of a
      // gauntlet when the upper arm is hidden along with the helmet.
      rig.visible = !cameraRig.firstPerson || action.name !== 'Idle';
      shadow.visible = cameraRig.showFullBody && player.u > DUNGEON.STAIR_RUN && frame.y === 0;
      shadow.position.set(frame.x, frame.y + 0.012, frame.z);
      shadow.rotation.y = object.rotation.y;
      support.reset();
      feet.reset();
      motion.update(action, player.speed, dt, preview);
      feet.apply(object, frame, player.u, dt, action.name);
      // The mixer blends both contact weight and weighted distance across
      // actions. A released hand follows the original animation directly.
      const weight = contact.position.x;
      if (weight > 1e-5) support.apply(supportTarget(contact.position.y / weight, palmTarget), weight);
      trail.update(action, player.floor, dt, object.visible && !preview && !scene.userData.reducedMotion, sampleBlade);
    },
  };
}
