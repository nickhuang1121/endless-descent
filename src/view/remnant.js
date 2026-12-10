import * as THREE from './three.js';
import { GLTFLoader } from '../../vendor/addons/loaders/GLTFLoader.js';
import { createHitStop } from './hit-stop.js?v=hitstop2';
import { pathFrame } from '../game/path.js';
import { REMNANT_REACTIONS, remnantFrame, remnantRoster } from '../game/remnant-encounter.js?v=bone1';
import { loadV3Motion } from './packed-knight-motion.js?v=native1';
import { loadCompressedAsset } from './compressed-asset.js?v=native1';
import { assertV3Skeleton } from './character.js?v=bone1';
import { addPreviewSword } from './preview-sword.js?v=bone1';
import { createSupportHand } from './support-hand.js?v=v3-legs';
import { createWornBoneMap } from './textures.js?v=bone1';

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

// The remnant mesh is vertex-colored and has no UVs. A triplanar sample of one
// tileable albedo avoids an unwrap, extra maps, and extra triangles.
function wornBoneMaterial() {
  const material = new THREE.MeshStandardMaterial({
    name: 'WornBone',
    map: createWornBoneMap(),
    color: 0xffffff,
    roughness: 0.94,
    metalness: 0,
    envMapIntensity: 0,
    vertexColors: true,
  });
  material.customProgramCacheKey = () => 'worn-bone-triplanar';
  material.onBeforeCompile = (shader) => {
    const varyings = '#include <common>\nvarying vec3 vWornPos;\nvarying vec3 vWornNrm;';
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', varyings)
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
vWornPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
vWornNrm = normalize(mat3(modelMatrix) * objectNormal);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', varyings)
      .replace('vec4 sampledDiffuseColor = texture2D( map, vMapUv );', `vec3 wornWeight = abs(normalize(vWornNrm));
wornWeight /= wornWeight.x + wornWeight.y + wornWeight.z;
vec4 sampledDiffuseColor = texture2D(map, vWornPos.zy * 0.9) * wornWeight.x
  + texture2D(map, vWornPos.xz * 0.9) * wornWeight.y
  + texture2D(map, vWornPos.xy * 0.9) * wornWeight.z;`)
      .replace('diffuseColor.rgb *= vColor;', 'diffuseColor.rgb *= min(vColor, vec3(0.58));');
  };
  return material;
}

function applyWornBone(template, material) {
  template.traverse(node => {
    if (!node.isMesh) return;
    if (!node.geometry.getAttribute('uv')) {
      const count = node.geometry.getAttribute('position').count;
      node.geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    node.material = material;
  });
}

export async function loadRemnant(scene) {
  const url = new URL('../../assets/play/remnant.glb?v=remnant1', import.meta.url);
  const [{ scene: template, parser }, bundle] = await Promise.all([
    loadCompressedAsset(url, bytes => new GLTFLoader().parseAsync(bytes, '')),
    loadV3Motion(),
  ]);
  assertV3Skeleton(template, parser.json.extras?.v3Master?.rest, bundle);
  applyWornBone(template, wornBoneMaterial());
  const [hit, death] = await Promise.all([
    bundle.loadClip(REMNANT_REACTIONS.Hit),
    bundle.loadClip(REMNANT_REACTIONS.Death),
  ]);
  const clips = { WalkForward: bundle.clip('WalkForward'), Attack: bundle.clip('Attack'), Hit: hit, Death: death };
  const light = new THREE.HemisphereLight(0xc4b29a, 0x2a241c, 0.42);
  light.visible = false;
  scene.add(light);
  const views = Array.from({ length: remnantRoster }, (_, index) =>
    createView(scene, cloneRig(template), clips, index));
  let rendered = 0;
  return {
    settings: bundle.settings,
    reactionDurations: { Hit: hit.duration, Death: death.duration },
    get rendered() { return rendered; },
    impact(index, serial) { views[index]?.impact(serial); },
    update(state, player, dt, paused) {
      const blades = state.enemies.map((enemy, i) =>
        views[i].update(enemy, player, dt, paused || state.floor !== player.floor, state.floor));
      rendered = views.reduce((count, view) => count + (view.object.parent ? 1 : 0), 0);
      light.visible = rendered > 0;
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
  object.visible = false;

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
      const show = !paused && state.awake && state.action !== 'Gone';
      if (!show) {
        object.visible = false;
        object.removeFromParent();
        return null;
      }
      if (!object.parent) scene.add(object);
      object.visible = true;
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
