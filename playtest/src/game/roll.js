export function rollProgress(seconds, curve, duration) {
  const last = curve.length - 1;
  const sample = Math.min(1, Math.max(0, seconds / duration)) * last;
  const left = Math.floor(sample);
  const fraction = sample - left;
  return curve[left] + (curve[Math.min(left + 1, last)] - curve[left]) * fraction;
}
