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
    step: 0.05,
    cap: Infinity,
    unit: 'percent',
    effect: '每次攻擊的傷害提高',
  },
  attackSpeed: {
    name: '攻擊速度',
    step: 0.02,
    cap: 0.40,
    unit: 'percent',
    effect: '揮劍、連擊、位移與命中判定一併加快',
  },
  maxHp: {
    name: '最大生命',
    step: maxHpStep,
    cap: Infinity,
    unit: 'hp',
    effect: `上限提高，並立即恢復 ${maxHpStep} HP`,
  },
  moveSpeed: {
    name: '移動速度',
    step: 0.01,
    cap: 0.25,
    unit: 'percent',
    effect: '走路與跑步加快，並保留劍長的負重',
  },
  rollSpeed: {
    name: '翻滾速度',
    step: 0.02,
    cap: 0.40,
    unit: 'percent',
    effect: '翻滾動畫、後退距離與起身時機同步加快',
  },
  crit: {
    name: '暴擊機率',
    step: 0.01,
    cap: 0.25,
    unit: 'percent',
    effect: `暴擊造成 ${COMBAT.critMultiplier} 倍傷害`,
  },
  lifesteal: {
    name: '嗜血機率',
    step: 0.02,
    cap: 0.50,
    unit: 'percent',
    effect: `擊殺敵人時有機率恢復 ${COMBAT.lifestealHeal} HP`,
  },
};

// Hotbar order. `gain` can stock more later, up to `cap`.
export const ITEMS = {
  herb: {
    name: '治療草藥',
    hotkey: '1',
    initial: 3,
    cap: 10,
    healFraction: 0.3,
  },
  rage: {
    name: '憤怒藥水',
    hotkey: '2',
    initial: 1,
    cap: 5,
    damageBonus: 0.3,
    duration: 30,
  },
};
