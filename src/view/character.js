import * as THREE from './three.js';
import { GLTFLoader } from '../../vendor/addons/loaders/GLTFLoader.js';
import { CHARACTER } from '../config.js';
import { pathFrame } from '../game/path.js';
import { readSwordV3, readSwordV3Preview } from './sword-v3.js?v=v3-pages';
import { readKnightMotion } from './packed-knight-motion.js?v=play1';
import { addPreviewSword } from './preview-sword.js?v=knights1';
import { createSupportHand } from './support-hand.js?v=v3-legs';
import { createFootPlacement } from './stair-feet.js?v=knights1';
import { createBladeTrail } from './blade-trail.js?v=knights1';

const modelUrls = new Map([
  ['legacy', new URL('../../assets/play/legacy.glb?v=play1', import.meta.url)],
  ['v3', new URL('../../assets/play/v3.glb?v=play1', import.meta.url)],
]);
const loops = new Set(['Idle', 'WalkForward', 'WalkBackward', 'RunForward']);
const states = [...loops, 'Guard', 'Attack', 'Combo', 'Finisher', 'RollBackward'];

export function createMotionController(rig, clips, settings, bundle) {
  const mixer = new THREE.AnimationMixer(rig);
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
  let resumeClock = false;

  function restart() {
    mixer.stopAllAction();
    for (const track of tracks.values()) {
      track.from = track.weight = 0;
      track.previousTime = undefined;
    }
    currentName = undefined;
    wasPreview = false;
    resumeClock = true;
  }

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
    const time = state.clipTime ?? state.time;
    if (name !== currentName || time < track.previousTime || preview !== wasPreview) {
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
    track.previousTime = time;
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
    // One-shots and preview clips already sample the simulation clock above.
    // A returning gait starts at the current action phase instead of its
    // previous cached walk/run time. Normal playback still integrates speed.
    if (resumeClock && !preview && loops.has(state.name)) {
      const rate = gaitSpeeds[state.name] ? track.action.timeScale : 1;
      track.action.time = (time * rate) % track.action.getClip().duration;
    }
    mixer.update(resumeClock ? 0 : dt);
    resumeClock = false;
  }

  return {
    update,
    setLibraryClip,
    restart,
    duration: (name) => libraryClip?.name === name ? libraryClip.duration : tracks.get(name).action.getClip().duration,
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

async function loadPlayableModel(url, onProgress) {
  const loader = new GLTFLoader();
  if (typeof DecompressionStream === 'function') {
    const gzip = new URL(url);
    gzip.pathname += '.gz';
    let bytes;
    try {
      const compressed = await new THREE.FileLoader().setResponseType('arraybuffer')
        .loadAsync(gzip.href, onProgress);
      // A host with Content-Encoding: gzip has already unwrapped the body.
      if (new Uint8Array(compressed, 0, 2)[0] === 0x1f) {
        const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip'));
        bytes = await new Response(stream).arrayBuffer();
      } else if (new DataView(compressed).getUint32(0, true) === 0x46546c67) {
        bytes = compressed;
      }
    } catch { /* The raw GLB serves browsers or hosts without working gzip support. */ }
    if (bytes) return loader.parseAsync(bytes, new URL('.', url).href);
  }
  return loader.loadAsync(url.href, onProgress);
}

export async function loadCharacter(scene, variant = 'legacy', onProgress) {
  const modelUrl = modelUrls.get(variant);
  if (!modelUrl) throw new Error('Unknown character variant: ' + variant);
  const { scene: rig, parser } = await loadPlayableModel(modelUrl, onProgress);
  const bundle = await readKnightMotion(parser, modelUrl);
  if (variant === 'v3' && (!parser.json.extras?.v3Master?.rest || !bundle)) {
    throw new Error('V3 character requires its native skeleton and embedded gameplay motion');
  }
  const object = new THREE.Group();
  object.name = variant === 'legacy' ? 'Knight' : 'V3Knight';
  object.add(rig);
  for (const name of ['FP_KnightArms', 'FP_Katana']) {
    const firstPersonMesh = rig.getObjectByName(name);
    if (firstPersonMesh) firstPersonMesh.visible = false;
  }
  rig.traverse((part) => {
    if (!part.isMesh) return;
    // These few animated parts always surround the camera target. Avoid binding
    // frustum culling to a bounding sphere measured in a different pose.
    part.frustumCulled = false;
  });
  let motion;
  const { setBladeLength, supportTarget, sampleBlade } = addPreviewSword(rig.getObjectByName('RightHand'));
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
  const trail = createBladeTrail(scene);
  let active = true;

  const frame = {};
  return {
    object,
    variant,
    setActive(value) {
      if (active === value) return;
      active = value;
      if (active) {
        support.reset();
        feet.reset(true);
        motion?.restart();
      } else {
        object.visible = false;
        trail.clear();
      }
    },
    setBladeLength,
    sampleBlade(base, tip) {
      if (!active || !motion) return false;
      sampleBlade(base, tip);
      return true;
    },
    motionDuration: (name) => motion.duration(name),
    previewCatalog: bundle?.catalog ?? [],
    async loadPreviewClip(file, id, signal) {
      if (file && variant === 'v3') throw new Error('V3 uses its embedded source animation library');
      const owner = motion;
      const clip = file ? await readSwordV3Preview(file, rig, id) : await bundle.loadClip(id, signal);
      if (!signal.aborted && owner === motion && active) owner.setLibraryClip(clip);
    },
    async loadSwordV3(file) {
      if (file && variant === 'v3') throw new Error('V3 uses its embedded motion bank');
      if (!file && !bundle) throw new Error('Knight motion is missing from the model');
      const { animations: clips, settings } = file ? await readSwordV3(file, rig, states) :
        { animations: states.map(name => bundle.clip(name)), settings: { ...bundle.settings } };
      if (!settings.runGaitSpeed && bundle) {
        clips.push(bundle.clip('RunForward'));
        settings.runGaitSpeed = bundle.settings.runGaitSpeed;
      }
      if (bundle) settings.clipDurations = bundle.clipDurations;
      const nextMotion = createMotionController(rig, clips, settings, bundle);
      support.reset();
      feet.reset();
      motion?.dispose();
      motion = nextMotion;
      return settings;
    },
    update(player, action, dt, cameraRig, preview = false) {
      if (!active) return;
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
      trail.update(action, player.floor, dt, object.visible && !preview, sampleBlade);
    },
  };
}
