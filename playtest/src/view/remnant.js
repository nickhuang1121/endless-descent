import * as THREE from './three.js';
import { equipCrest, contactShadow } from './relics.js';
import { GLTFLoader } from '../../vendor/addons/loaders/GLTFLoader.js';
import { createHitStop } from './hit-stop.js';
import { pathFrame } from '../game/path.js';
import { REMNANT_REACTIONS, remnantFrame, remnantRoster } from '../game/remnant-encounter.js?v=6243ed7de4';
import { loadV3Motion } from './packed-knight-motion.js';
import { loadCompressedAsset } from './compressed-asset.js';
import { assertV3Skeleton } from './character.js';
import { addPreviewSword } from './preview-sword.js';
import { createSupportHand } from './support-hand.js';
import { createWornBoneMap } from './textures.js';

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
    roughness: 0.78,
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
vWornPos = position;
vWornNrm = normal;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', varyings)
      .replace('#include <map_fragment>', `vec3 wornWeight = abs(normalize(vWornNrm));
wornWeight /= wornWeight.x + wornWeight.y + wornWeight.z;
vec4 sampledDiffuseColor = texture2D(map, vWornPos.zy * 0.9) * wornWeight.x
  + texture2D(map, vWornPos.xz * 0.9) * wornWeight.y
  + texture2D(map, vWornPos.xy * 0.9) * wornWeight.z;
diffuseColor *= sampledDiffuseColor;`)
      .replace('#include <color_fragment>', 'diffuseColor.rgb *= min(vColor, vec3(0.58)) * vec3(7.0, 14.0, 29.0);')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
totalEmissiveRadiance += diffuseColor.rgb * pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 2.0) * 0.37;`);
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
  const boneMaterial = wornBoneMaterial();
  applyWornBone(template, boneMaterial);
  const [hit, death] = await Promise.all([
    bundle.loadClip(REMNANT_REACTIONS.Hit),
    bundle.loadClip(REMNANT_REACTIONS.Death),
  ]);
  const clips = {
    Idle: bundle.clip('Idle'), WalkForward: bundle.clip('WalkForward'), Guard: bundle.clip('Guard'),
    Attack: bundle.clip('Attack'), Hit: hit, Death: death,
  };
  const pool = [];
  const blades = [];
  let rendered = 0;
  return {
    settings: bundle.settings,
    reactionDurations: { Hit: hit.duration, Death: death.duration },
    get rendered() { return rendered; },
    impact(index, serial) { pool[index]?.impact(serial); },
    parry(index) { pool[index]?.parry(); },
    reset() {
      for (const view of pool) view?.reset();
      rendered = 0;
    },
    update(state, player, dt, paused) {
      rendered = 0;
      blades.length = state.enemies.length;
      for (let i = 0; i < remnantRoster; i++) {
        const enemy = state.enemies[i];
        if (paused || state.floor !== player.floor || !enemy?.awake || enemy.action === 'Gone') {
          pool[i]?.hide();
          if (enemy) blades[i] = null;
          continue;
        }
        // The roster is an upper bound, not an allocation per room.
        const view = pool[i] ??= createView(scene, cloneRig(template), clips, i, boneMaterial, bundle.settings.guardLoopStart);
        blades[i] = view.update(enemy, player, dt, state.floor);
        if (view.object.visible) rendered++;
      }
      return blades;
    },
  };
}

const colors = {
  skeleton: 0xfff1d9, berserker: 0xff7050, heavy: 0xc0c9df, guard: 0x90ffff, elite: 0xffbf51, boss: 0xfcdab4,
};
const alertShape = new THREE.Shape();
alertShape.moveTo(-0.085, 0.18);
for (const [x, y] of [[0, 0.24], [0.085, 0.18], [0.038, -0.048], [-0.038, -0.048]]) alertShape.lineTo(x, y);
const dot = new THREE.Shape();
dot.moveTo(-0.056, -0.16);
dot.lineTo(0, -0.10);
dot.lineTo(0.056, -0.16);
dot.lineTo(0, -0.22);
const warningGeometry = new THREE.ShapeGeometry([alertShape, dot]);

// One short burst per target, reused for blocks, bone chips and parries.
function sparksGeometry() {
  const points = [];
  for (let i = 0; i < 12; i++) {
    const angle = i * 2.4;
    const x = Math.cos(angle), y = Math.sin(angle), z = (i % 3) * 0.12;
    const length = 0.3 + i % 4 * 0.12;
    points.push(0.17 * x - y * 0.014, 0.17 * y + x * 0.014, 0,
      0.17 * x + y * 0.014, 0.17 * y - x * 0.014, 0, length * x, length * y, z);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  return geometry;
}
const sparkShape = sparksGeometry();

function createView(scene, rig, clips, index, boneMaterial, guardStart) {
  const material = boneMaterial.clone();
  material.onBeforeCompile = boneMaterial.onBeforeCompile;
  material.customProgramCacheKey = boneMaterial.customProgramCacheKey;
  rig.traverse(node => { if (node.isSkinnedMesh) node.material = material; });
  const equip = equipCrest(rig);
  const sword = addPreviewSword(rig.getObjectByName('RightHand'));
  sword.setBladeLength(90);
  const bladeMesh = rig.getObjectByName('PreviewBlade');
  const steel = bladeMesh.material.clone();
  bladeMesh.material = rig.getObjectByName('PreviewBladeTip').material = steel;
  const support = createSupportHand(rig);
  const contact = new THREE.Object3D();
  contact.name = 'V3SupportGrip';
  rig.add(contact);
  const object = new THREE.Group();
  object.name = 'RemnantEnemy' + (index ? '-' + (index + 1) : '');
  const warning = new THREE.Mesh(warningGeometry, new THREE.MeshBasicMaterial({
    side: THREE.DoubleSide, toneMapped: false, depthWrite: false, depthTest: false,
  }));
  const border = new THREE.Mesh(warningGeometry, new THREE.MeshBasicMaterial({
    color: 0x270e0e, side: THREE.DoubleSide, toneMapped: false, depthWrite: false, depthTest: false,
  }));
  border.scale.set(1.4, 1.14, 1);
  warning.add(border);
  warning.renderOrder = 2;
  border.renderOrder = 1;
  const sparks = new THREE.Mesh(sparkShape, new THREE.MeshBasicMaterial({
    side: THREE.DoubleSide, toneMapped: false, transparent: true, depthWrite: false,
  }));
  const shadow = contactShadow();
  object.add(rig, warning, sparks, shadow);
  object.visible = false;

  const mixer = new THREE.AnimationMixer(rig);
  const tracks = Object.fromEntries(Object.entries(clips).map(([name, clip]) => {
    const action = mixer.clipAction(clip).play();
    action.paused = true;
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
    action.setEffectiveWeight(0);
    return [name, { action, weight: 0 }];
  }));
  const trackList = Object.values(tracks);
  const frame = {}, target = new THREE.Vector3(), playerFrame = {};
  const blade = [new THREE.Vector3(), new THREE.Vector3()];
  const hitStop = createHitStop();
  let floor, current, lastHit, resting = 0, idleTime = index, burst = 0;
  function hide() {
    object.visible = false;
    object.removeFromParent();
  }
  function reset() {
    floor = current = lastHit = undefined;
    burst = resting = 0;
    idleTime = index;
    hitStop.clear();
    for (const track of trackList) track.weight = 0;
    hide();
  }
  function flash(tint, duration) {
    sparks.material.color.setHex(tint);
    burst = duration;
  }
  return {
    object, reset, hide,
    impact: hitStop.impact,
    parry() { flash(0x8cffff, 0.3); },
    update(state, player, dt, level) {
      if (floor !== level) {
        reset();
        floor = level;
        equip(state.type);
        object.scale.setScalar(state.scale ?? 1);
        bladeMesh.scale.x = state.armored ? 0.094 : 0.052;
        steel.color.setHex(state.armored ? 0xd6b374 : 0xd1c7b8);
        lastHit = state.hitSerial;
      }
      remnantFrame(state, frame);
      pathFrame(player.u, playerFrame);
      const dx = frame.x - playerFrame.x, dz = frame.z - playerFrame.z;
      const distanceSq = dx * dx + dz * dz;
      if (!state.engaged && !state.active && distanceSq > 25 &&
          dx * playerFrame.tx + dz * playerFrame.tz < -4) {
        hide();
        return null;
      }
      shadow.visible = distanceSq < 225;
      const newlyVisible = !object.parent;
      if (newlyVisible) scene.add(object);
      object.visible = true;
      object.position.set(frame.x, frame.y, frame.z);
      if (state.engaged) object.rotation.y = Math.atan2(-dx, -dz);
      else if ((state.action !== 'Hit' && state.action !== 'Death') || !current) {
        object.rotation.y = Math.atan2(-frame.tx, -frame.tz);
      }
      const idle = state.action === 'Idle' || (!state.engaged && state.action === 'WalkForward' && !state.active);
      idleTime += dt;
      if (idle && current === 'Idle' && !newlyVisible && distanceSq > 100 && (resting += dt) < 0.10) return null;
      resting = 0;
      const reduced = scene.userData.reducedMotion;
      const charge = state.warning ?? 0;
      warning.visible = charge > 0;
      const closeUp = scene.userData.firstPerson;
      if (closeUp) {
        const inverse = 1 / object.scale.y;
        warning.position.set(-0.16 * inverse, 1.78 * inverse, 0);
        warning.scale.setScalar(inverse * (reduced ? 0.31 : 0.25 + charge * 0.12));
      } else {
        warning.position.set(0, state.type === 'boss' ? 2.26 : 2.08, 0);
        warning.scale.setScalar(reduced ? 0.86 : 0.56 + charge * 0.48);
      }
      warning.material.color.setHex(charge > 0.72 ? 0xff6740 : 0xffdc70);
      if (state.hitSerial !== lastHit) {
        lastHit = state.hitSerial;
        flash(state.blocked ? 0xb5edff : state.armored ? 0xffad46 : 0xfff2c3, state.hp ? 0.17 : 0.24);
      }
      burst = Math.max(0, burst - dt);
      sparks.visible = burst > 0 && !reduced;
      sparks.material.opacity = Math.min(1, burst * 10);
      sparks.position.set(0, 1.15 + burst, 0.28);
      sparks.scale.setScalar(1.55 - 4.8 * burst);
      material.color.setHex(colors[state.type] ?? colors.skeleton);
      material.emissive.setHex(state.phase === 2 ? 0xf7310a : colors[state.type] ?? colors.skeleton);
      material.emissiveIntensity = state.phase === 2 ? 0.18 : 0.009;
      if (burst > 0) {
        material.emissive.copy(sparks.material.color);
        material.emissiveIntensity = reduced ? 0.2 : Math.min(0.72, burst * 4);
      }
      steel.emissive.setHex(state.blocking ? 0x6bdfff : 0xff5314);
      steel.emissiveIntensity = state.blocking ? 1 : charge * 2.4;

      support.reset();
      const name = idle ? 'Idle' : state.action;
      const active = tracks[name];
      const duration = active.action.getClip().duration;
      const animationDt = hitStop.advance(state.swing, dt);
      if (idle) active.action.time = idleTime % duration;
      else if (name === 'WalkForward') active.action.time = state.time % duration;
      else if (name === 'Guard') active.action.time = guardStart + idleTime % (duration - guardStart);
      else active.action.time = Math.min(Math.max(0, state.time - hitStop.delay), duration);
      const blend = current ? Math.min(1, animationDt / 0.065) : 1;
      current = name;
      const gain = (1 - active.weight) * blend;
      for (const track of trackList) {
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
