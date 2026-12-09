const duration = 0.08;
const minimumRate = 0.22;
const recovery = 0.14;
const maxLag = duration * (1 - minimumRate) / 2;

export function createHitStop() {
  let swing;
  let elapsed = Infinity;

  return {
    impact(serial) {
      if (serial === swing) return false;
      swing = serial;
      elapsed = 0;
      return true;
    },
    sample(serial, time, dt) {
      if (serial !== swing || elapsed >= duration + recovery) return time;
      elapsed += dt;
      const t = elapsed / duration;
      // Advance slowly at impact, easing to normal speed. Recover the small
      // phase lag during the follow-through so gameplay and pose join back up.
      const r = Math.min(1, Math.max(0, (elapsed - duration) / recovery));
      const lag = t < 1 ? maxLag * t * (2 - t) : maxLag * (1 - r * r * (3 - 2 * r));
      return Math.max(0, time - lag);
    },
    clear() { elapsed = Infinity; },
  };
}
