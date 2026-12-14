import { icon } from './icons.js?v=10ab498b67';

function field(className, text) {
  const node = document.createElement('span');
  node.className = className;
  node.textContent = text;
  return node;
}

export function createUpgradeChoice(root, onPick, blocked) {
  const cards = root.querySelector('.upgrade-cards');
  function show(floor, options, t, first) {
    root.querySelector('#upgrade-kicker').textContent = 'B' + floor + (first ? ' · ' + t('pick') : '');
    cards.replaceChildren(...options.map((option, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'upgrade-card';
      button.dataset.id = option.id;
      const [name, effect] = t.perk(option.id);
      const key = String(index + 1);
      button.setAttribute('aria-keyshortcuts', key);
      button.append(icon(option.id), field('upgrade-name', name), field('upgrade-step', option.changeLabel),
        field('upgrade-effect', effect));
      button.addEventListener('click', () => {
        if (blocked() || root.hidden) return;
        root.hidden = true;
        cards.replaceChildren();
        onPick(option.id);
      });
      return button;
    }));
    root.hidden = false;
    cards.firstElementChild.focus({ preventScroll: true });
  }
  window.addEventListener('keydown', event => {
    if (root.hidden || blocked() || event.repeat || event.ctrlKey || event.altKey || event.metaKey) return;
    const digit = /^(?:Digit|Numpad)([123])$/.exec(event.code);
    if (!digit) return;
    event.preventDefault();
    cards.children[Number(digit[1]) - 1]?.click();
  });
  return { show };
}
