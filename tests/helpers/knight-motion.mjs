import { readFileSync } from 'node:fs';
import { createKnightMotion } from '../../src/view/packed-knight-motion.js';

export function readKnightAsset(filename) {
  const bytes = readFileSync(new URL('../../assets/' + filename, import.meta.url));
  const jsonEnd = 20 + bytes.readUInt32LE(12);
  const model = JSON.parse(bytes.subarray(20, jsonEnd));
  const metadata = model.extras.knightMotion;
  const view = model.bufferViews[metadata.bufferView];
  const start = bytes.byteOffset + jsonEnd + 8 + (view.byteOffset ?? 0);
  const motion = createKnightMotion(metadata, bytes.buffer.slice(start, start + view.byteLength), model.nodes);
  return { model, metadata, motion };
}

export const { model, metadata, motion } = readKnightAsset('knight.glb');
