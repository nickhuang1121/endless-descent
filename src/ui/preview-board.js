const LENGTH_KEY = 'endless-descent.preview-blade-cm';
export function createPreviewBoard({
  board, animation, replay, blade, bladeValue, search, ip, rm, status, openLibrary, libraryFiles,
}, character) {
  const preview = { name: '', time: 0 };
  const idle = { name: 'Idle', time: 0 };
  const localLibraries = new WeakMap();
  let entries, readClip, selection, libraryLoad, pickerCharacter;
  let ready = false;
  let previous;

  const updateLength = () => {
    const centimeters = blade.valueAsNumber;
    character.setBladeLength(centimeters);
    bladeValue.value = `${centimeters} cm`;
  };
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
    status.textContent = entries.size ? `V3 動畫庫 · ${entries.size} 段` : '可開啟本機 V3 動畫庫';
  }

  function showLibrary(selected) {
    const local = localLibraries.get(character);
    entries = local?.entries ?? new Map(character.previewCatalog.map(entry => [entry.id, entry]));
    readClip = local?.readFile;
    openLibrary.hidden = Boolean(entries.size) || character.variant === 'v3';
    search.disabled = !entries.size;
    showOptions(selected);
    showCount();
  }

  async function loadLibrary(readFile, signal) {
    const manifest = JSON.parse(await (await readFile('manifest.json')).text());
    if (signal.aborted) return;
    if (manifest.format !== 'endless-descent-v3-library' || !Array.isArray(manifest.clips)) {
      throw new Error('Invalid V3 library manifest');
    }
    const next = new Map();
    for (const entry of manifest.clips) {
      if (!/^(IP|RM)\/[\w-]+$/.test(entry.id) || entry.id !== `${entry.mode}/${entry.name}` ||
          entry.file !== `${entry.id}.json` || next.has(entry.id)) {
        throw new Error('Invalid V3 library entry');
      }
      next.set(entry.id, entry);
    }
    if (!next.size) throw new Error('Empty V3 library');
    localLibraries.set(character, { entries: next, readFile });
    showLibrary(preview.name);
    await selectAnimation(animation.value === preview.name ? preview.time : 0);
  }

  async function selectAnimation(time = 0) {
    selection?.abort();
    if (ready) previous = { ...preview };
    const id = animation.selectedOptions[0]?.disabled ? '' : animation.value;
    animation.value = id;
    preview.name = id;
    preview.time = time;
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
    const owner = character;
    status.textContent = '讀取動畫中…';
    try {
      const clip = readClip ? await readClip(entry.file) : null;
      if (signal.aborted) return;
      await owner.loadPreviewClip(clip, id, signal);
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
  openLibrary.addEventListener('click', () => {
    pickerCharacter = character;
    libraryFiles.click();
  });
  libraryFiles.addEventListener('change', async () => {
    const files = new Map(Array.from(libraryFiles.files, file =>
      [file.webkitRelativePath.split('/').slice(1).join('/'), file]));
    libraryFiles.value = '';
    if (!files.size || (pickerCharacter && pickerCharacter !== character) || character.variant === 'v3') return;
    libraryLoad?.abort();
    libraryLoad = new AbortController();
    const { signal } = libraryLoad;
    try {
      await loadLibrary((name) => {
        const file = files.get(name);
        if (!file) throw new Error('Preview file is missing');
        return file;
      }, signal);
    } catch {
      if (!signal.aborted) status.textContent = '請選擇 knight-v3-library 資料夾';
    }
  });
  animation.addEventListener('change', () => selectAnimation());
  replay.addEventListener('click', () => { preview.time = 0; });
  board.addEventListener('toggle', () => { if (!board.open) reset(); });
  updateLength();
  showLibrary('');
  reset();

  return {
    reset,
    setCharacter(next) {
      const { name, time } = preview;
      selection?.abort();
      libraryLoad?.abort();
      ready = false;
      previous = null;
      character = next;
      updateLength();
      showLibrary(name);
      return selectAnimation(animation.value === name ? time : 0);
    },
    sample(dt) {
      if (!board.open || !preview.name) return null;
      // A pending bank keeps gameplay paused. Only sample a clip available
      // on this rig, including its embedded Idle on the first selection.
      if (!ready) return previous ?? idle;
      const duration = character.motionDuration(preview.name);
      if (!(duration > 0)) return null;
      preview.time = (preview.time + dt) % duration;
      return preview;
    },
  };
}
