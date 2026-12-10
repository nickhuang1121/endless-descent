function field(className, text) {
  const node = document.createElement('span');
  node.className = className;
  node.textContent = text;
  return node;
}

export function createUpgradeChoice(root, onPick) {
  const cards = root.querySelector('.upgrade-cards');
  const kicker = root.querySelector('.upgrade-kicker');
  let open = false;

  function hide() {
    open = false;
    root.hidden = true;
    cards.replaceChildren();
  }

  function choose(id) {
    if (!open) return;
    hide();
    onPick(id);
  }

  function show(floor, options) {
    if (!options.length) return false;
    kicker.textContent = `進入地下 ${floor} 層`;
    cards.replaceChildren(...options.map((option, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'upgrade-card';
      button.dataset.id = option.id;
      button.append(
        field('upgrade-index', String(index + 1)),
        field('upgrade-name', option.name),
        field('upgrade-step', option.stepLabel),
        field('upgrade-total', option.totalLabel),
        field('upgrade-effect', option.effect),
        field('upgrade-cap', option.capLabel),
      );
      button.addEventListener('click', () => choose(option.id));
      return button;
    }));
    open = true;
    root.hidden = false;
    cards.querySelector('button')?.focus();
    return true;
  }

  window.addEventListener('keydown', (event) => {
    if (!open || event.target.closest?.('input, textarea, select')) return;
    const index = { Digit1: 0, Numpad1: 0, Digit2: 1, Numpad2: 1, Digit3: 2, Numpad3: 2 }[event.code];
    if (index === undefined) return;
    const button = cards.querySelectorAll('button')[index];
    if (!button) return;
    event.preventDefault();
    choose(button.dataset.id);
  });

  return { show, hide };
}
