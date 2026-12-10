import { SWORD_BASE_CM, SWORD_MAX_CM, SWORD_MIN_CM } from '../game/sword-handling.js?v=bone1';

const LENGTH_KEY = 'endless-descent.preview-blade-cm';
export function createPreviewBoard({
  board, animation, replay, blade, bladeValue, search, ip, rm, status,
}, character) {
  const preview = { name: '', time: 0 };
  const idle = { name: 'Idle', time: 0 };
  const entries = new Map(character.previewCatalog.map(entry => [entry.id, entry]));
  let selection;
  let ready = false;
  let previous;

  const percent = (value) => `${Math.round(value * 100)}%`;
  const updateLength = () => {
    const centimeters = blade.valueAsNumber;
    character.setBladeLength(centimeters);
    const profile = character.swordHandling;
    bladeValue.value = `${centimeters} cm · 範圍 ${percent(profile.scale)} · 重量 ${percent(profile.weight)} · 攻速 ${percent(profile.attackRate)} · 跑速 ${percent(profile.moveRate)}`;
  };
  blade.min = String(SWORD_MIN_CM);
  blade.max = String(SWORD_MAX_CM);
  blade.value = String(SWORD_BASE_CM);
  try {
    const saved = localStorage.getItem(LENGTH_KEY);
    if (saved !== null && Number.isFinite(Number(saved))) blade.value = saved;
  } catch { /* The preview still works when storage is unavailable. */ }
  blade.addEventListener('input', updateLength);
  blade.addEventListener('change', () => {
    try { localStorage.setItem(LENGTH_KEY, blade.value); } catch { /* Optional persistence. */ }
  });

  function showOptions(selected = animation.value) {
    const query = search.value.trim().toLowerCase();
    const groups = { IP: [], RM: [] };
    for (const entry of entries.values()) {
      if (entry.id === selected || entry.id.toLowerCase().includes(query)) {
        groups[entry.mode].push(new Option(`${entry.mode} · ${entry.name}`, entry.id));
      }
    }
    ip.replaceChildren(...groups.IP);
    rm.replaceChildren(...groups.RM);
    animation.value = selected;
  }

  function showCount() {
    status.textContent = `V3 動畫庫 · ${entries.size} 段`;
  }

  async function selectAnimation() {
    selection?.abort();
    if (ready) previous = { ...preview };
    const id = animation.selectedOptions[0]?.disabled ? '' : animation.value;
    animation.value = id;
    preview.name = id;
    preview.time = 0;
    const entry = entries.get(id);
    ready = !entry && Boolean(id);
    replay.disabled = !ready;
    if (!entry) {
      previous = null;
      showCount();
      return;
    }
    selection = new AbortController();
    const { signal } = selection;
    status.textContent = '讀取動畫中…';
    try {
      await character.loadPreviewClip(id, signal);
      if (signal.aborted) return;
      ready = true;
      previous = null;
      replay.disabled = false;
      showCount();
    } catch (error) {
      if (signal.aborted) return;
      preview.name = animation.value = previous?.name ?? '';
      preview.time = previous?.time ?? 0;
      previous = null;
      ready = Boolean(preview.name);
      replay.disabled = !ready;
      status.textContent = '這段動畫讀取失敗，重新選取可再試一次';
      console.warn('V3 preview clip could not be loaded', error.message);
    }
  }

  function reset() {
    animation.value = '';
    return selectAnimation();
  }
  search.addEventListener('input', () => showOptions());
  animation.addEventListener('change', () => selectAnimation());
  replay.addEventListener('click', () => { preview.time = 0; });
  board.addEventListener('toggle', () => { if (!board.open) reset(); });
  updateLength();
  search.disabled = !entries.size;
  showOptions('');
  reset();

  return {
    reset,
    sample(dt) {
      if (!board.open || !preview.name) return null;
      // A pending bank keeps gameplay paused. Only sample a clip available
      // on this rig, including the shared Idle on the first selection.
      if (!ready) return previous ?? idle;
      const duration = character.motionDuration(preview.name);
      if (!(duration > 0)) return null;
      preview.time = (preview.time + dt) % duration;
      return preview;
    },
  };
}
