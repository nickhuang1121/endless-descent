import { ACTION, ROLL_CURVE } from '../action-config.js';

export function rollProgress(seconds, curve = ROLL_CURVE, duration = ACTION.rollSeconds) {
  const last = curve.length - 1;
  const sample = Math.min(1, Math.max(0, seconds / duration)) * last;
  const left = Math.floor(sample);
  const fraction = sample - left;
  return curve[left] + (curve[Math.min(left + 1, last)] - curve[left]) * fraction;
}
