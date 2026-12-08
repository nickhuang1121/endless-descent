import { readFileSync } from 'node:fs';
import { createKnightMotion } from '../../src/view/packed-knight-motion.js';

const bytes = readFileSync(new URL('../../assets/knight.glb', import.meta.url));
const jsonEnd = 20 + bytes.readUInt32LE(12);
export const model = JSON.parse(bytes.subarray(20, jsonEnd));
export const metadata = model.extras.knightMotion;
const view = model.bufferViews[metadata.bufferView];
const start = bytes.byteOffset + jsonEnd + 8 + (view.byteOffset ?? 0);
export const motion = createKnightMotion(metadata, bytes.buffer.slice(start, start + view.byteLength), model.nodes);
