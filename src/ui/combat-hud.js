function write(element, message) {
  if (element.textContent !== message) element.textContent = message;
}

export function createCombatHud({ place, clear }) {
  const byId = id => document.getElementById(id);
  const guide = byId('combat-guide');
  const previewBoard = byId('preview-board');
  const placeButton = byId('practice-place');
  const clearButton = byId('practice-clear');
  const readout = byId('combat-readout');
  const status = byId('combat-status');
  const label = byId('move-label');
  const phase = byId('move-phase');
  const meter = byId('move-meter');
  const marker = byId('move-marker');
  const windowBand = byId('move-window');
  const cue = byId('combo-cue');
  const drillCue = byId('practice-cue');
  const feedback = byId('practice-feedback');

  for (const [button, handle] of [[placeButton, place], [clearButton, clear]]) {
    button.addEventListener('click', () => {
      handle();
      guide.open = false;
      button.blur();
    });
  }
  for (const [panel, other] of [[guide, previewBoard], [previewBoard, guide]]) {
    const summary = panel.querySelector('summary');
    panel.addEventListener('toggle', () => { if (panel.open) other.open = false; });
    summary.addEventListener('click', event => {
      if (event.detail && panel.open) summary.blur();
    });
    panel.addEventListener('keydown', event => {
      if (event.key === 'Escape') {
        panel.open = false;
        summary.focus();
      }
      // Native controls own these keys while the player is using a menu.
      if (panel.open || event.code === 'Space' || event.code === 'Enter') event.stopPropagation();
    });
  }

  return {
    update(state = {}, practice = {}, preview = false) {
      write(placeButton, practice.enabled ? '在前方重設練習靶' : '設置練習靶');
      clearButton.hidden = !practice.enabled;
      readout.hidden = preview || !(state.label || state.cue || practice.enabled);
      if (readout.hidden) return;

      write(drillCue, practice.cue || '');
      write(feedback, practice.feedback || '');
      write(cue, state.cue || '');
      status.hidden = !state.label;
      if (status.hidden) return;
      write(label, state.label);
      write(phase, state.phase || '');

      meter.hidden = !(state.duration > 0);
      if (meter.hidden) return;
      const fraction = time => Math.max(0, Math.min(1, time / state.duration));
      marker.style.left = (fraction(state.time) * 100) + '%';
      windowBand.hidden = !(state.joinEnd > state.joinStart);
      if (!windowBand.hidden) {
        const start = fraction(state.joinStart);
        windowBand.style.left = (start * 100) + '%';
        windowBand.style.width = ((fraction(state.joinEnd) - start) * 100) + '%';
      }
    },
  };
}
