import { readFileSync } from 'node:fs';
import { createKnightMotion } from '../../src/view/packed-knight-motion.js';

export function readKnightAsset(filename, readBank) {
  const bytes = readFileSync(new URL('../../assets/' + filename, import.meta.url));
  const jsonEnd = 20 + bytes.readUInt32LE(12);
  const model = JSON.parse(bytes.subarray(20, jsonEnd));
  const metadata = model.extras.knightMotion;
  function bufferView(index) {
    const view = model.bufferViews[index];
    const start = bytes.byteOffset + jsonEnd + 8 + (view.byteOffset ?? 0);
    return bytes.buffer.slice(start, start + view.byteLength);
  }
  const motion = createKnightMotion(metadata, bufferView(metadata.bufferView), model.nodes, readBank);
  return { model, metadata, motion, bufferView };
}

export const { model, metadata, motion } = readKnightAsset('knight.glb');
