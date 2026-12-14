// A single focus order for keyboard and standard gamepads, including scrolling dialogs.
export function createNavigation({ blocked, suspended, toggle, device, use }) {
  let previous = [];
  const modal = () => document.querySelector('section:not([hidden])');
  function focus(delta) {
    const list = [...modal().querySelectorAll('button:not([hidden]):not(:disabled), summary')];
    if (!list.length) return;
    const index = list.indexOf(document.activeElement);
    const next = list[index < 0 ? 0 : (index + delta + list.length) % list.length];
    document.querySelector('.focus-pad')?.classList.remove('focus-pad');
    next.classList.add('focus-pad');
    next.focus();
    next.scrollIntoView({ block: 'nearest' });
  }

  window.addEventListener('pointerdown', event => {
    if (suspended()) return;
    document.querySelector('.focus-pad')?.classList.remove('focus-pad');
    device(event.pointerType === 'mouse' ? 'mouse' : 'touch');
  }, true);
  window.addEventListener('keydown', event => {
    if (suspended() || event.ctrlKey || event.altKey || event.metaKey || event.target.closest?.('input,select,textarea')) return;
    device('mouse');
    if (event.key === 'Escape' || event.code === 'KeyP') {
      if (!event.repeat) toggle();
    } else if (modal()) {
      if (event.key === 'Tab' || event.key.startsWith('Arrow')) {
        event.preventDefault();
        focus(event.shiftKey || ['ArrowUp', 'ArrowLeft'].includes(event.key) ? -1 : 1);
      } else if (event.repeat && ['Enter', 'Space'].includes(event.code)) event.preventDefault();
    }
  });
  let disabled = false;
  function read() {
    if (disabled || !navigator.getGamepads) return;
    let gp;
    try { gp = [...navigator.getGamepads()].find(p => p?.mapping === 'standard'); }
    catch { disabled = true; return; }
    if (!gp) { previous = []; return; }
    const down = gp.buttons.map(b => b.pressed);
    const y = gp.axes[1] || 0;
    down[12] ||= y < -0.45;
    down[13] ||= y > 0.45;
    const pressed = down.map((value, i) => value && !previous[i]);
    previous = down;
    if (pressed.some(Boolean)) device('pad');
    if (pressed[9]) { toggle(); return; }
    if (modal()) {
      if (pressed[12] || pressed[14]) focus(-1);
      if (pressed[13] || pressed[15]) focus(1);
      if (pressed[0] && modal().contains(document.activeElement)) document.activeElement.click();
      else if (pressed[1] && ['pause-menu', 'reset-menu'].includes(modal().id)) toggle();
      return;
    }
    if (blocked()) return;
    if (pressed[14]) use('herb');
    if (pressed[15]) use('rage');
    return {
      axis: Number(down[12]) - Number(down[13]), runAmount: Number(down[12]),
      attack: pressed[0], roll: pressed[1], guard: down[2],
      technique: pressed[3] ? 'parry' : pressed[4] ? 'left' : pressed[5] ? 'right' : pressed[7] ? 'jump' : undefined,
    };
  }
  return { read };
}
