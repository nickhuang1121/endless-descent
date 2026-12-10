// 105 cm is the middle of the 60–150 cm slider and the 100% sword.
export const SWORD_BASE_CM = 105;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export function swordHandling(centimeters) {
  const cm = clamp(centimeters, 60, 150);
  const scale = cm / SWORD_BASE_CM;
  const delta = scale - 1;
  return {
    centimeters: cm,
    scale,
    weight: scale,
    attackRate: clamp(1 - delta * 0.85, 0.62, 1.45),
    moveRate: clamp(1 - delta * 0.65, 0.72, 1.35),
  };
}
