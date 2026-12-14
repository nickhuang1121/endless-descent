// A 24-unit stroke grid keeps the etched silhouettes legible on small screens.
const shapes = {
  globe: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM2 12h20M12 2C6.5 6 6.5 18 12 22 17.5 18 17.5 6 12 2ZM4 6.2Q12 10 20 6.2M4 17.8Q12 14 20 17.8',
  erase: 'M3 6h18M9 6V3h6v3M5.5 6l1.2 15h10.6l1.2-15M10 10l.4 7M14 10l-.4 7',
  pause: 'M8 5v14M16 5v14',
  play: 'M7 4l12 8-12 8Z',
  again: 'M4 11a8 8 0 1 1 2 7M4 5v6h6',
  kill: 'M5 14C0 4 11 1 16 4c5 2 6 8 3 11l-3 1-1 5H9l-1-5-3-2ZM8 10l2 1-2 1ZM16 10l-2 1 2 1ZM12 18v3',
  clock: 'M5 3h14M5 21h14M7 3v4l5 5-5 5v4M17 3v4l-5 5 5 5v4M10 7h4',
  crown: 'M3 7l5 4 4-7 4 7 5-4-3 10H6ZM6 20h12',
  down: 'M3 6l9 8 9-8M6 14l6 5 6-5',
  move: 'M12 21V3M4 11l8-8 8 8M7 16l5-5 5 5',
  attack: 'M21 3l-1 5L9 17l-2-2L16 4ZM4 12l8 8M3 21l5-5',
  guard: 'M12 2l8 4v6q-1 6-8 10-7-4-8-10V6ZM12 6v12',
  roll: 'M14 4a8 8 0 1 0 6 9m-5-7 5 5-5 5M9 14q-3-6 6-5',
  damage: 'M12 2l3 5-3 9-3-9ZM5 14l7 2 7-2M12 16v6M3 6l3 4M21 6l-3 4',
  attackSpeed: 'M13 2L4 14h7l-1 8 10-13h-8ZM3 5h4M17 18h4',
  maxHp: 'M12 21C9 18 2 14 3 8c1-5 6-6 9-2 3-4 8-3 9 2 1 6-6 10-9 13ZM12 9v6M9 12h6',
  moveSpeed: 'M3 17L21 4l-4 11-9 4ZM8 13l-5-3 10-1M8 16l9-6',
  rollSpeed: 'M18 5A9 9 0 1 0 20 15M8 14a4 4 0 1 1 6 1M18 2v5h-5',
  crit: 'M2 12Q12 0 22 12 12 24 2 12ZM12 8l2 4-2 4-2-4ZM12 2v2M12 20v2',
  lifesteal: 'M12 2Q10 7 6 12a7 7 0 1 0 12 0ZM9 15q0 3 3 3',
  riposte: 'M5 14V6l7-3 7 3v6l-7 9-4-4 9-9M9 8l4 4M5 20l3-3',
  lastStand: 'M12 2l1 7 5-3q-2 4 1 7a7 7 0 1 1-14-1l2-4 1 4ZM12 14l2 4-2 3-2-3Z',
  reaper: 'M3 21L13 4l3-2-1 5ZM10 22l9-15 3-2-1 5Z',
};
export function icon(key) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'sigil');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', shapes[key]);
  svg.append(path);
  return svg;
}

// Keep the direction and contact point readable even with animation disabled.
export function gesture(kind) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 40 48');
  svg.setAttribute('class', 'gesture ' + kind);
  svg.setAttribute('aria-hidden', 'true');
  function path(d) {
    const node = document.createElementNS(ns, 'path');
    node.setAttribute('d', d);
    svg.append(node);
  }
  if (kind === 'up') {
    path('M9 10l7-7 7 7M11 15l5-5 5 5');
  } else {
    path('M7 17a9 9 0 1 1 18 0 9 9 0 1 1-18 0Z');
    if (kind === 'hold') path('M3 17a13 13 0 1 1 26 0');
  }
  path('M13.5 32V19a2.5 2.5 0 0 1 5 0v8-2a2.5 2.5 0 0 1 5 0v3-1.5a2.5 2.5 0 0 1 5 0V30v-1a2.5 2.5 0 0 1 5 0v5q0 5-4 10H16L6 32q-2-3 1-4 2-1 6.5 4Z');
  return svg;
}
