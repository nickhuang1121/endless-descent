import { SWORD } from './balance.js';

export const SWORD_BASE_CM = SWORD.baseCm;
export const SWORD_MIN_CM = SWORD.minCm;
export const SWORD_MAX_CM = SWORD.maxCm;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export function swordHandling(centimeters) {
  const cm = clamp(centimeters, SWORD.minCm, SWORD.maxCm);
  const scale = cm / SWORD.baseCm;
  const delta = scale - 1;
  return {
    centimeters: cm,
    scale,
    weight: scale,
    attackRate: clamp(1 - delta * SWORD.attackPerScale, SWORD.attackRateMin, SWORD.attackRateMax),
    moveRate: clamp(1 - delta * SWORD.movePerScale, SWORD.moveRateMin, SWORD.moveRateMax),
  };
}
