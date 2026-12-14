const hold = 0.084;
const release = 0.016;
const recovery = 0.24;
const maxLag = hold + release / 2;

export function createHitStop() {
  let swing;
  let elapsed = Infinity;
  let delay = 0;

  return {
    impact(serial) {
      if (serial === swing) return false;
      swing = serial;
      elapsed = 0;
      delay = 0;
      return true;
    },
    advance(serial, dt) {
      const previousDelay = delay;
      if (serial !== swing || elapsed >= hold + release + recovery) {
        delay = 0;
        return dt;
      }

      elapsed += dt;
      if (elapsed <= hold) {
        delay = elapsed;
        return 0;
      }
      if (elapsed < hold + release) {
        // Ease the attack speed from zero to its normal speed.
        const released = elapsed - hold;
        delay = elapsed - released * released / (2 * release);
      } else {
        // Recover the pose lag gradually without moving the gameplay clock.
        const r = Math.min(1, (elapsed - hold - release) / recovery);
        delay = maxLag * (1 - r * r * (3 - 2 * r));
      }
      return Math.max(0, dt + previousDelay - delay);
    },
    get delay() { return delay; },
    clear() { swing = undefined; elapsed = Infinity; delay = 0; },
  };
}
