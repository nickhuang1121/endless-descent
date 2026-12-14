import { ITEMS } from './balance.js';

const DEFINITIONS = Object.entries(ITEMS).map(([id, def]) => ({ id, ...def }));
const BY_ID = Object.fromEntries(DEFINITIONS.map(def => [def.id, def]));
const FULL = 1e-6;

function blurb(def) {
  if (def.healFraction != null) return `恢復最大 HP 的 ${Math.round(def.healFraction * 100)}%`;
  if (def.duration != null) {
    return `攻擊傷害 +${Math.round(def.damageBonus * 100)}%，持續 ${def.duration} 秒`;
  }
  return def.name;
}

export function createItems() {
  const counts = {};
  const timers = {};

  function refill() {
    for (const def of DEFINITIONS) {
      counts[def.id] = def.initial;
      if (def.duration != null) timers[def.id] = 0;
    }
  }
  refill();

  function living(subject) {
    return Boolean(subject && subject.hp > 0 && subject.maxHp > 0);
  }

  return {
    gain(id, amount = 1) {
      const def = BY_ID[id];
      if (!def || !Number.isSafeInteger(amount) || amount <= 0) return 0;
      const gained = Math.min(def.cap - counts[id], amount);
      counts[id] += gained;
      return gained;
    },
    damageBonus() {
      let total = 0;
      for (const def of DEFINITIONS) {
        if (def.damageBonus && timers[def.id] > 0) total += def.damageBonus;
      }
      return total;
    },
    // Only the caller’s play clock should reach this. A paused choice or preview does not.
    tick(dt) {
      if (!(dt > 0)) return;
      for (const def of DEFINITIONS) {
        if (timers[def.id] > 0) {
          const left = timers[def.id] - dt;
          timers[def.id] = left < FULL ? 0 : left;
        }
      }
    },
    use(id, subject) {
      const def = BY_ID[id];
      if (!def || timers[id] > 0 || counts[id] <= 0 || !living(subject)) return null;
      if (def.healFraction != null) {
        if (subject.hp >= subject.maxHp - FULL) return null;
        counts[id] -= 1;
        const heal = subject.maxHp * def.healFraction;
        subject.heal(heal);
        return { id, heal };
      }
      if (def.duration != null) {
        counts[id] -= 1;
        timers[id] = def.duration;
        return { id, duration: def.duration };
      }
      return null;
    },
    view(subject) {
      const alive = living(subject);
      return DEFINITIONS.map(def => {
        const remaining = timers[def.id] ?? 0;
        let usable = alive && counts[def.id] > 0;
        if (usable && def.healFraction != null) usable = subject.hp < subject.maxHp - FULL;
        return {
          id: def.id,
          name: def.name,
          hotkey: def.hotkey,
          count: counts[def.id],
          cap: def.cap,
          remaining,
          usable,
          blurb: blurb(def),
        };
      });
    },
    snapshot: () => ({ counts: { ...counts }, timers: { ...timers } }),
    load(data) {
      refill();
      for (const { id, cap, duration } of DEFINITIONS) {
        const value = data?.counts?.[id];
        if (Number.isInteger(value)) counts[id] = Math.min(cap, Math.max(0, value));
        const seconds = data?.timers?.[id];
        if (duration && Number.isFinite(seconds)) timers[id] = Math.min(duration, Math.max(0, seconds));
      }
    },
    reset: refill,
  };
}
