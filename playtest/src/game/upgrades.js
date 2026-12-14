import { COMBAT, UPGRADES } from './balance.js';

const FOLLOW_UP = new Set(['Combo', 'Finisher', 'LeftReturn', 'RightReturn', 'RightCrossCut', 'RightFinish']);
const DEFINITIONS = Object.entries(UPGRADES).map(([id, def]) => ({ id, ...def }));
const BY_ID = Object.fromEntries(DEFINITIONS.map(def => [def.id, def]));

function formatBonus(unit, value) {
  if (unit === 'hp') return `+${value} HP`;
  const pct = Math.round((value + Number.EPSILON) * 1000) / 10;
  const text = Number.isInteger(pct) ? pct.toFixed(0) : String(pct);
  return `+${text}%`;
}

export function stackLimit(def) {
  return Number.isFinite(def.cap) ? Math.round(def.cap / def.step) : Infinity;
}

export function formatMeasure(value) {
  if (!Number.isFinite(value)) return '0';
  const rounded = Math.round((value + Number.EPSILON) * 100) / 100;
  if (rounded === 0) return '0';
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
}

export function createUpgrades(random = Math.random) {
  const stacks = Object.fromEntries(DEFINITIONS.map(def => [def.id, 0]));

  function bonus(id) {
    const def = BY_ID[id];
    if (!def) return 0;
    return Math.min(def.cap, stacks[id] * def.step);
  }

  function describe(id) {
    const def = BY_ID[id];
    const total = bonus(id);
    return {
      id,
      name: def.name,
      step: def.step,
      stepLabel: formatBonus(def.unit, def.step),
      total,
      changeLabel: total > 0
        ? formatBonus(def.unit, total) + ' → ' + formatBonus(def.unit, Math.min(def.cap, total + def.step))
        : formatBonus(def.unit, def.step),
      totalLabel: `目前 ${formatBonus(def.unit, total)}`,
      capLabel: Number.isFinite(def.cap) ? `上限 ${formatBonus(def.unit, def.cap)}` : '無上限',
      effect: def.effect,
    };
  }

  function available() {
    return DEFINITIONS.filter(def => stacks[def.id] < stackLimit(def));
  }

  return {
    bonus,
    describe,
    // Factors multiply sword-handling rates. Percent picks add before that multiply.
    pace() {
      return {
        attack: 1 + bonus('attackSpeed'),
        move: 1 + bonus('moveSpeed'),
        roll: 1 + bonus('rollSpeed'),
      };
    },
    // One roll per enemy struck, so a sweep can crit and bleed independently.
    resolveStrike(potionBonus = 0, move = '', health = 1) {
      // Floor picks and a live potion add. The potion does not compound onto the picks.
      const technique = move === 'Riposte' ? bonus('riposte') : FOLLOW_UP.has(move) ? bonus('reaper') : 0;
      const desperation = health <= 0.35 ? bonus('lastStand') : 0;
      const damage = COMBAT.playerDamage * (1 + bonus('damage') + potionBonus + technique + desperation);
      const crit = random() < bonus('crit');
      return {
        damage: crit ? damage * COMBAT.critMultiplier : damage,
        crit,
        lifesteal: random() < bonus('lifesteal'),
        lifestealHeal: COMBAT.lifestealHeal,
      };
    },
    draft(count = 3) {
      const pool = available();
      for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
      }
      return pool.slice(0, Math.min(count, pool.length)).map(def => describe(def.id));
    },
    pick(id) {
      const def = BY_ID[id];
      if (!def || stacks[id] >= stackLimit(def)) return null;
      stacks[id] += 1;
      return describe(id);
    },
    snapshot: () => ({ ...stacks }),
    load(data) {
      for (const def of DEFINITIONS) {
        const n = data?.[def.id];
        stacks[def.id] = Number.isInteger(n) ? Math.max(0, Math.min(n, stackLimit(def))) : 0;
      }
    },
    reset() {
      for (const def of DEFINITIONS) stacks[def.id] = 0;
    },
  };
}
