// Player vitals, remnant vitals, sword weight, floor boons, and consumables.
// Change balance here. Combat, the offer screen, the item bar, and the sword slider read this table.

export const COMBAT = {
  playerHp: 6,
  playerDamage: 1,
  remnantHp: 3,
  remnantDamage: 1,
  critMultiplier: 1.5,
  lifestealHeal: 1,
};

export const SWORD = {
  baseCm: 105,
  minCm: 60,
  maxCm: 150,
  attackPerScale: 0.85,
  movePerScale: 0.65,
  attackRateMin: 0.62,
  attackRateMax: 1.45,
  moveRateMin: 0.72,
  moveRateMax: 1.35,
};

const maxHpStep = 1;

export const UPGRADES = {
  damage: {
    name: '攻擊傷害',
    step: 0.15,
    cap: 0.9,
    unit: 'percent',
    effect: '每次攻擊的傷害提高',
  },
  attackSpeed: {
    name: '攻擊速度',
    step: 0.08,
    cap: 0.40,
    unit: 'percent',
    effect: '揮劍、連擊、位移與命中判定一併加快',
  },
  maxHp: {
    name: '最大生命',
    step: maxHpStep,
    cap: 6,
    unit: 'hp',
    effect: `上限提高，並立即恢復 ${maxHpStep} HP`,
  },
  moveSpeed: {
    name: '移動速度',
    step: 0.08,
    cap: 0.24,
    unit: 'percent',
    effect: '走路與跑步加快，並保留劍長的負重',
  },
  rollSpeed: {
    name: '翻滾速度',
    step: 0.12,
    cap: 0.36,
    unit: 'percent',
    effect: '翻滾動畫、後退距離與起身時機同步加快',
  },
  crit: {
    name: '暴擊機率',
    step: 0.1,
    cap: 0.5,
    unit: 'percent',
    effect: `暴擊造成 ${COMBAT.critMultiplier} 倍傷害`,
  },
  riposte: {
    name: '反擊',
    step: 0.5,
    cap: 1.5,
    unit: 'percent',
    effect: '招架後的截擊傷害提高',
  },
  lastStand: {
    name: '背水一戰',
    step: 0.3,
    cap: 0.9,
    unit: 'percent',
    effect: '瀕危時傷害提高',
  },
  reaper: {
    name: '連斬',
    step: 0.25,
    cap: 0.75,
    unit: 'percent',
    effect: '連擊後續每一段傷害提高',
  },
  lifesteal: {
    name: '嗜血機率',
    step: 0.15,
    cap: 0.45,
    unit: 'percent',
    effect: `擊殺敵人時有機率恢復 ${COMBAT.lifestealHeal} HP`,
  },
};

// Hotbar order. `gain` can stock more later, up to `cap`.
export const ITEMS = {
  herb: {
    name: '治療草藥',
    hotkey: '1',
    initial: 2,
    cap: 4,
    healFraction: 0.3,
  },
  rage: {
    name: '憤怒藥水',
    hotkey: '2',
    initial: 1,
    cap: 2,
    damageBonus: 0.5,
    duration: 20,
  },
};

// The attack wind-up is in wall-clock seconds, independent of clip length.
export const REMNANTS = {
  skeleton: { hp: COMBAT.remnantHp, pace: 1, windup: 0.78, recovery: 0.82, scale: 1 },
  berserker: { hp: 2, pace: 1.75, windup: 0.49, recovery: 0.18, scale: 0.95 },
  guard: { hp: 3, pace: 0.95, windup: 0.66, recovery: 0.42, scale: 1.02, armored: true },
  heavy: { hp: 4, pace: 0.73, windup: 1.15, recovery: 0.94, scale: 1.14, armored: true },
  elite: { hp: 6, pace: 1.28, windup: 0.91, recovery: 0.65, scale: 1.08, armored: true },
  boss: { hp: 13, pace: 1.06, windup: 1.18, recovery: 0.78, scale: 1.21, armored: true },
};
