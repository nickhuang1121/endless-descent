import * as THREE from './three.js';
import { GLTFLoader } from '../../vendor/addons/loaders/GLTFLoader.js';
import { CHARACTER } from '../config.js';
import { ACTION } from '../action-config.js';
import { pathFrame } from '../game/path.js';

const modelUrl = new URL('../../assets/samurai.glb', import.meta.url);
const loops = new Set(['Idle', 'WalkForward', 'WalkBackward']);
const states = [...loops, 'Guard', 'Attack', 'Combo', 'Finisher', 'RollBackward'];

function createMotionController(rig, clips) {
  const mixer = new THREE.AnimationMixer(rig);
  const tracks = new Map();
  for (const name of states) {
    const clip = THREE.AnimationClip.findByName(clips, name);
    if (!clip) throw new Error(`Missing samurai animation: ${name}`);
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
      const gaitSpeed = state.name === 'WalkForward' ? CHARACTER.forwardGaitSpeed : CHARACTER.backwardGaitSpeed;
      track.action.setEffectiveTimeScale(Math.min(Math.abs(speed) / gaitSpeed, CHARACTER.maxGaitRate));
    } else if (!loops.has(state.name)) {
      // The simulation owns attack windows and the roll curve. Sample these clips
      // at its elapsed time, even when the tab resumes or a late combo is queued.
      track.action.paused = true;
      track.action.time = Math.min(state.time, track.action.getClip().duration);
    }
    mixer.update(dt);
  }

  return { mixer, update };
}

function addTorchLighting(anchor) {
  const skylight = new THREE.HemisphereLight(0xffe0c4, 0x66728c, 1.7);
  const key = new THREE.DirectionalLight(0xffc389, 2.6);
  const rim = new THREE.DirectionalLight(0xffe9d4, 2);
  key.position.set(-2, 3, 2);
  rim.position.set(1.5, 2, -3);
  anchor.add(skylight, key, key.target, rim, rim.target);
}

// A real shoulder sits behind the first-person camera. Preserve the animated
// wrists and fingers, bringing the proximal sleeves below the near view edge.
// Skin weights feather the offset through the elbow into the unchanged glove.
function frameSleeves(mesh, firstPersonWeight) {
  const upper = mesh.skeleton.bones.map(bone => /^(Left|Right)(Shoulder|Arm)$/.test(bone.name));
  const { skinIndex, skinWeight } = mesh.geometry.attributes;
  const influence = new Float32Array(skinIndex.count);
  let used = false;
  for (let i = 0; i < skinIndex.count; i++) {
    for (let j = 0; j < skinIndex.itemSize; j++) {
      if (upper[skinIndex.getComponent(i, j)]) influence[i] += skinWeight.getComponent(i, j);
    }
    if (influence[i] > 0) used = true;
  }
  if (!used) return;
  mesh.geometry.setAttribute('sleeveWeight', new THREE.BufferAttribute(influence, 1));
  const material = mesh.material.clone();
  material.onBeforeCompile = shader => {
    shader.uniforms.firstPersonWeight = firstPersonWeight;
    shader.uniforms.sleeveOffset = { value: new THREE.Vector2(
      -CHARACTER.sleeveDrop, CHARACTER.sleevePullback,
    ) };
    shader.vertexShader = `
      attribute float sleeveWeight;
      uniform float firstPersonWeight;
      uniform vec2 sleeveOffset;
    ` + shader.vertexShader.replace('#include <project_vertex>', `
      #include <project_vertex>
      mvPosition.yz += sleeveOffset * (sleeveWeight * firstPersonWeight);
      gl_Position = projectionMatrix * mvPosition;
    `);
  };
  mesh.material = material;
}

function firstPersonPart(mesh) {
  for (let part = mesh; part; part = part.parent) {
    if (part.name.startsWith('FP_')) return true;
  }
  return false;
}

export async function loadCharacter(scene) {
  const { scene: rig, animations } = await new GLTFLoader().loadAsync(modelUrl.href);
  const object = new THREE.Group();
  object.name = 'Samurai';
  const presentation = new THREE.Group();
  object.add(presentation);
  presentation.add(rig);
  const thirdPersonParts = [];
  const firstPersonWeight = { value: 0 };
  rig.traverse((part) => {
    if (!part.isMesh) return;
    // These few animated parts always surround the camera target. Avoid binding
    // frustum culling to a bounding sphere measured in a different pose.
    part.frustumCulled = false;
    if (!firstPersonPart(part)) thirdPersonParts.push(part);
    else if (part.isSkinnedMesh) frameSleeves(part, firstPersonWeight);
  });
  const motion = createMotionController(rig, animations);
  addTorchLighting(object);
  scene.add(object);

  const frame = {};
  const ahead = {};
  let fullBody;
  return {
    object,
    mixer: motion.mixer,
    update(player, action, dt, cameraRig) {
      pathFrame(player.u, frame);
      object.position.set(frame.x, frame.y, frame.z);
      object.rotation.y = Math.atan2(frame.tx, frame.tz);
      if (fullBody !== cameraRig.showFullBody) {
        fullBody = cameraRig.showFullBody;
        for (const part of thirdPersonParts) part.visible = fullBody;
      }
      // Both views sample one skeleton. A local framing offset brings the guard
      // and hands into view without binding the camera to the animated head.
      const fp = 1 - cameraRig.thirdPersonBlend;
      firstPersonWeight.value = fp;
      const offset = CHARACTER.firstPersonOffset;
      const forward = offset.z * fp;
      pathFrame(player.u + forward, ahead);
      const rollPhase = action.name === 'RollBackward' ? Math.min(1, action.time / ACTION.rollSeconds) : 0;
      const lift = CHARACTER.rollFramingLift * Math.sin(Math.PI * rollPhase) ** 2;
      presentation.position.set(offset.x * fp, (offset.y + lift) * fp + ahead.y - frame.y, forward);
      motion.update(action, player.speed, dt);
    },
  };
}
