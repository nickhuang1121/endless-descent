// Coordinates follow the two loops of the existing 354 m route. Slots use path
// distance so the two branches at the crossing never share an encounter.
export const MAX_ENEMIES = 9;
const firstDescent = [
  [[23.5], [103], [188], [292, 'skeleton', 'skeleton']],
  [[22], [82, 'berserker'], [149], [228, 'berserker'], [278], [334, 'berserker']],
  [[19], [97, 'skeleton', 'skeleton'], [161], [243, 'skeleton', 'berserker'], [321]],
  [[24, 'guard'], [91], [155, 'guard'], [222, 'berserker', 'skeleton'], [285], [332, 'guard']],
  [[20], [92, 'berserker'], [157, 'guard'], [235], [303, 'elite']],
  [[19, 'berserker'], [79], [144, 'berserker', 'berserker'], [221, 'berserker'], [266, 'skeleton', 'berserker'], [328, 'guard']],
  [[30, 'heavy'], [94, 'guard', 'berserker'], [158, 'heavy'], [227, 'skeleton', 'guard'], [282, 'berserker'], [335, 'heavy']],
  [[26, 'berserker'], [97, 'guard'], [165, 'skeleton', 'skeleton'], [231, 'berserker', 'guard'], [306, 'heavy']],
  [[22, 'guard'], [91, 'heavy', 'berserker'], [160, 'berserker'], [228, 'guard', 'berserker'], [285, 'heavy'], [329, 'skeleton', 'guard']],
  [[21], [88, 'guard'], [156, 'berserker'], [223], [299, 'boss']],
];

function floorKind(floor) {
  if (floor % 10 === 0) return 'boss';
  if (floor % 5 === 0) return 'elite';
  if (floor % 10 === 8) return 'ambush';
  if (floor > 10 && floor % 10 === 3) return floor % 20 === 13 ? 'blessing' : 'treasure';
  return 'normal';
}

// Per-floor stream: replaying a checkpoint never depends on RNG consumed by
// drops, sound variations or the number of swings on previous floors.
function buildPacks(floor, seed, kind, pressure) {
  let word = (seed ^ Math.imul(floor, 0x9e3779b1)) >>> 0;
  function random() {
    word = (Math.imul(word, 1664525) + 1013904223) >>> 0;
    return word / 4294967296;
  }
  const pick = choices => choices[Math.floor(random() * choices.length)];
  const respite = kind === 'blessing' || kind === 'treasure';
  const positions = respite ? [32, 110, 224, 315] : [26, 87, 149, 230, 278, 322];
  let pairs = kind === 'normal' ? 3 : 1;
  return positions.map((u, i) => {
    if (i === positions.length - 1 && (kind === 'elite' || kind === 'boss')) return [300, kind];
    if (i === 3 && kind === 'ambush') return [231, 'berserker', pick(['guard', 'heavy'])];
    const lead = respite ? pick(['skeleton', 'berserker']) :
      pick(['skeleton', 'berserker', 'guard', 'heavy', random() < pressure * 0.55 ? 'elite' : 'guard']);
    const pack = [u + Math.floor(random() * 17) - 8, lead];
    if (!respite && pairs && lead !== 'elite' && random() < 0.36 + pressure * 0.36) {
      pairs--;
      pack.push(pick(['skeleton', 'berserker', 'guard']));
    }
    return pack;
  });
}

export function floorPlan(floor, seed = 0) {
  const kind = floorKind(floor);
  // Keep HP constant. After B10 the mix grows more dangerous, with slightly
  // faster pressure and shorter recovery, asymptotically capped.
  const pressure = Math.max(0, 1 - Math.exp(-(floor - 10) / 22));
  const packs = firstDescent[floor - 1] ?? buildPacks(floor, seed, kind, pressure);
  const enemies = [];
  for (const [u, type = 'skeleton', flank] of packs) {
    const reserved = kind === 'ambush' && u === 231;
    const side = (floor + u) % 2 ? 1 : -1;
    enemies.push({ u, type, side: flank ? side * 0.37 : 0, reserved });
    if (flank) enemies.push({ u: u + 0.65, type: flank, side: -side * 0.58, reserved });
  }
  const chestU = floor === 1 ? 56 : { boss: 324, elite: 324, ambush: 222, treasure: 163, blessing: 163 }[kind] ?? null;
  return { kind, pressure, chestU, enemies };
}
