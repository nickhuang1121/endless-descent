const SVG = 'http://www.w3.org/2000/svg';

function svg(name, paths) {
  const root = document.createElementNS(SVG, 'svg');
  root.setAttribute('class', 'item-icon');
  root.setAttribute('viewBox', '0 0 32 32');
  root.setAttribute('aria-hidden', 'true');
  for (const [fill, d] of paths) {
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('fill', fill);
    path.setAttribute('d', d);
    root.append(path);
  }
  return root;
}

const DIGIT_CODES = {
  1: ['Digit1', 'Numpad1'],
  2: ['Digit2', 'Numpad2'],
  3: ['Digit3', 'Numpad3'],
};

const ICONS = {
  herb: () => svg('herb', [
    ['#6e8f55', 'M16 27C16 16 23 8 29 6c-1 10-6 16-13 21z'],
    ['#d5e4b4', 'M16 27C11 20 7 12 4 6c8 1 11 8 12 21z'],
  ]),
  rage: () => svg('rage', [
    ['#e6d2b2', 'M13 3h6l-.7 5h-4.6z'],
    ['#8d342c', 'M11 10h10l1.6 3.2c1.2 7.2-2.2 12.8-6.6 12.8s-7.8-5.6-6.6-12.8z'],
    ['#e07a62', 'M13 15.5h6.2c.5 2.6-.8 5.2-3.1 5.2s-3.5-2.6-3.1-5.2z'],
  ]),
};

function label(slot) {
  const time = slot.remaining > 0 ? `，剩餘 ${Math.ceil(slot.remaining)} 秒` : '';
  const key = slot.hotkey ? `，數字鍵 ${slot.hotkey}` : '';
  return `${slot.name}，${slot.count} 個${time}${key}`;
}

export function createItemBar(root, { onUse, blocked = () => false }) {
  const buttons = new Map();
  root.replaceChildren();

  function sync(slots) {
    for (const slot of slots) {
      let button = buttons.get(slot.id);
      if (!button) {
        button = document.createElement('button');
        button.type = 'button';
        button.className = 'item-slot';
        button.dataset.id = slot.id;
        button.append(ICONS[slot.id]?.() ?? svg(slot.id, []));
        const key = document.createElement('span');
        key.className = 'item-key desktop-only';
        key.textContent = slot.hotkey ?? '';
        const count = document.createElement('span');
        count.className = 'item-count';
        const time = document.createElement('span');
        time.className = 'item-time';
        button.append(key, count, time);
        button.addEventListener('pointerdown', (event) => event.stopPropagation());
        button.addEventListener('click', (event) => {
          event.preventDefault();
          event.stopPropagation();
          if (!blocked()) onUse(slot.id);
        });
        root.append(button);
        buttons.set(slot.id, button);
      }
      const count = button.querySelector('.item-count');
      const time = button.querySelector('.item-time');
      const countText = String(slot.count);
      if (count.textContent !== countText) count.textContent = countText;
      const seconds = slot.remaining > 0 ? String(Math.ceil(slot.remaining)) : '';
      if (time.textContent !== seconds) time.textContent = seconds;
      time.hidden = seconds === '';
      button.classList.toggle('is-spent', slot.count <= 0);
      button.classList.toggle('is-ready', slot.usable);
      button.classList.toggle('is-running', slot.remaining > 0);
      button.title = `${slot.name}：${slot.blurb}`;
      const described = label(slot);
      if (button.getAttribute('aria-label') !== described) button.setAttribute('aria-label', described);
      if (slot.hotkey) button.setAttribute('aria-keyshortcuts', slot.hotkey);
    }
  }

  const hotkeys = new Map();
  window.addEventListener('keydown', (event) => {
    if (event.repeat || event.ctrlKey || event.altKey || event.metaKey) return;
    if (blocked() || event.target?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
    const id = hotkeys.get(event.code);
    if (!id) return;
    event.preventDefault();
    onUse(id);
  });

  return {
    sync(slots) {
      if (hotkeys.size === 0) {
        for (const slot of slots) {
          for (const code of DIGIT_CODES[slot.hotkey] ?? []) hotkeys.set(code, slot.id);
        }
      }
      sync(slots);
    },
  };
}
