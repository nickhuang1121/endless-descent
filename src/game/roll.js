import { ACTION, ROLL_CURVE } from '../action-config.js';

export function rollProgress(seconds) {
  const last = ROLL_CURVE.length - 1;
  const sample = Math.min(1, Math.max(0, seconds / ACTION.rollSeconds)) * last;
  const left = Math.floor(sample);
  const fraction = sample - left;
  return ROLL_CURVE[left] + (ROLL_CURVE[Math.min(left + 1, last)] - ROLL_CURVE[left]) * fraction;
}
