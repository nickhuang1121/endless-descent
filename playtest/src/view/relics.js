import * as THREE from './three.js';
import { mergeGeometries } from '../../vendor/addons/utils/BufferGeometryUtils.js';
import { pathFrame } from '../game/path.js';

// Small rigid details share a vertex-coloured mesh per moving part.
function cast(parts) {
  return mergeGeometries(parts.map(([source, tint, x, y, z]) => {
    const part = source.index ? source.toNonIndexed() : source;
    const color = new THREE.Color(tint);
    const count = part.attributes.position.count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) color.toArray(colors, i * 3);
    part.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return part.translate(x, y, z);
  }));
}

const alloy = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.32, roughness: 0.57 });
const iron = 0x384353, gold = 0xe9ae59, wood = 0x77381d;
const crests = new Map();

// Authored against the V3 head joint (centimetres), so the silhouette follows reactions.
export function crestFor(type) {
  if (!crests.has(type)) {
    const crown = type === 'boss' || type === 'elite';
    const band = type === 'berserker' ? 0xdf3824 : crown ? gold : 0x7591a4;
    const parts = [[new THREE.CylinderGeometry(10.8, 11.7, 4, 10).scale(1, 1, 1.09), band, 0, 16, 5]];
    if (type === 'heavy' || type === 'guard') {
      parts.push([new THREE.SphereGeometry(11, 10, 4, 0, 2 * Math.PI, 0, Math.PI / 2)
        .scale(1, 0.75, 1.1), iron, 0, 16, 5]);
      for (const sign of [-1, 1]) {
        parts.push([new THREE.BoxGeometry(3, 12, 11), iron, 9 * sign, 10, 6]);
      }
      if (type === 'guard') parts.push([new THREE.BoxGeometry(2, 10, 2), band, 0, 11, 17]);
    }
    if (type === 'berserker' || type === 'guard') {
      parts.push([new THREE.SphereGeometry(11, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2)
        .scale(0.20, 1.22, 1.62), type === 'guard' ? 0x55caca : band, 0, 19, 0]);
    }
    if (crown) {
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4;
        parts.push([new THREE.ConeGeometry(4.4, i % 2 ? 9 : 17, 4), band, 10 * Math.sin(a), 20, 5 + 11 * Math.cos(a)]);
      }
    }
    if (type === 'heavy' || type === 'boss') {
      for (const sign of [-1, 1]) {
        parts.push([new THREE.ConeGeometry(5, type === 'heavy' ? 20 : 30, 5).rotateZ(-0.75 * sign),
          type === 'heavy' ? 0xc6baa9 : gold, 15 * sign, 21, 5]);
      }
    }
    crests.set(type, cast(parts));
  }
  return crests.get(type);
}

export function equipCrest(rig) {
  const crest = new THREE.Mesh(crestFor('guard'), alloy);
  rig.getObjectByName('Head').add(crest);
  return type => {
    crest.visible = Boolean(type && type !== 'skeleton');
    if (crest.visible) crest.geometry = crestFor(type);
  };
}

export function createChest(scene) {
  const root = new THREE.Group();
  root.name = 'Reliquary';
  root.visible = false;
  scene.add(root);
  const body = [
    [new THREE.BoxGeometry(1, 0.46, 0.58), wood, 0, 0.26, 0],
    [new THREE.BoxGeometry(1.04, 0.075, 0.62), iron, 0, 0.06, 0],
    [new THREE.BoxGeometry(1.04, 0.05, 0.62), gold, 0, 0.48, 0],
    [new THREE.BoxGeometry(0.18, 0.18, 0.05).rotateZ(Math.PI / 4), gold, 0, 0.39, 0.306],
    [new THREE.BoxGeometry(0.04, 0.09, 0.02), iron, 0, 0.38, 0.33],
  ];
  const arch = (len, radius) => new THREE.CylinderGeometry(radius, radius, len, 9, 1, false, 0, Math.PI)
    .rotateZ(Math.PI / 2);
  const lid = [[arch(1, 0.29), wood, 0, 0, 0.29]];
  for (const x of [-0.4, 0.4]) {
    body.push([new THREE.BoxGeometry(0.075, 0.45, 0.61), gold, x, 0.26, 0]);
    lid.push([arch(0.077, 0.305), gold, x, 0, 0.29]);
  }
  // Darken the top and complete the inside of the lid for the opening pose.
  body.push([new THREE.BoxGeometry(0.9, 0.015, 0.49), 0x211408, 0, 0.51, 0]);
  lid.push([new THREE.BoxGeometry(1, 0.045, 0.58), 0x62341a, 0, 0, 0.29]);
  for (const x of [-0.24, -0.06, 0.12, 0.26]) {
    body.push([new THREE.OctahedronGeometry(0.105), gold, x, 0.545, Math.cos(12 * x) * 0.084]);
  }
  const hinge = new THREE.Mesh(cast(lid), alloy);
  hinge.position.set(0, 0.51, -0.29);
  const glint = new THREE.Mesh(new THREE.OctahedronGeometry(0.135), new THREE.MeshBasicMaterial({ color: 0xffdb73 }));
  root.add(new THREE.Mesh(cast(body), alloy), hinge, glint);
  const frame = {};
  let level, progress = 0;
  return (state, player, dt, time) => {
    const u = state.chestU;
    const distance = u - player.u;
    root.visible = u != null && distance < 40 && distance > -5;
    if (!root.visible) return;
    if (level !== state.floor || !state.chestOpened) progress = 0;
    level = state.floor;
    pathFrame(u, frame);
    root.position.set(frame.x + frame.rx * 0.75, frame.y, frame.z + frame.rz * 0.75);
    root.rotation.y = Math.atan2(-frame.tx, -frame.tz) + 0.35;
    const reduced = scene.userData.reducedMotion;
    if (state.chestOpened) progress = reduced ? 1 : Math.min(1, progress + dt * 3);
    hinge.rotation.x = -1.83 * THREE.MathUtils.smoothstep(progress, 0, 1);
    glint.visible = progress < 1;
    glint.scale.set(0.64, 1.52, 0.64).multiplyScalar(1 - progress);
    glint.position.y = 1.13 + progress * 0.75 + (reduced ? 0 : 0.08 * Math.sin(time * 3));
    glint.rotation.y = reduced ? 0 : time * 1.5;
  };
}

const ground = new THREE.CircleGeometry(0.65, 20).rotateX(-Math.PI / 2);
const alpha = new Float32Array(ground.attributes.position.count * 4);
alpha[3] = 0.82;
ground.setAttribute('color', new THREE.BufferAttribute(alpha, 4));
const shade = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false });

export function contactShadow() {
  const mesh = new THREE.Mesh(ground, shade);
  mesh.scale.x = 0.79;
  mesh.position.y = 0.012;
  return mesh;
}
