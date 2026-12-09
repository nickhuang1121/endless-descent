import { readFileSync } from 'node:fs';
import { GLTFLoader } from '../../vendor/addons/loaders/GLTFLoader.js';
import { MeshBasicMaterial } from '../../src/view/three.js';
import { createKnightMotion } from '../../src/view/packed-knight-motion.js';

export const playDir = new URL('../../assets/play/', import.meta.url);
export function readBank(uri) {
  const bytes = readFileSync(new URL(uri, playDir));
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

export function readSkin(url) {
  const bytes = readFileSync(url);
  const jsonEnd = 20 + bytes.readUInt32LE(12);
  const model = JSON.parse(bytes.subarray(20, jsonEnd));
  function bufferView(index) {
    const view = model.bufferViews[index];
    const start = jsonEnd + 8 + (view.byteOffset ?? 0);
    return bytes.subarray(start, start + view.byteLength);
  }
  return { bytes, model, bufferView };
}

const skin = readSkin(new URL('v3.glb', playDir));
export const { model, bufferView } = skin;
export const metadata = JSON.parse(readFileSync(new URL('motion.json', playDir)));
export function readKnightAsset(fetchBank = async uri => readBank(uri)) {
  return createKnightMotion(metadata, readBank(metadata.core.uri), fetchBank);
}
export const motion = readKnightAsset();

export async function loadRig() {
  const loader = new GLTFLoader().register(() => ({
    name: 'HeadlessMaterial', loadMaterial: async () => new MeshBasicMaterial(),
  }));
  const { bytes: glb } = skin;
  const bytes = glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength);
  const { scene } = await loader.parseAsync(bytes, '');
  return scene;
}
