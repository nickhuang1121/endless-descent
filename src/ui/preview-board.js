const LENGTH_KEY = 'endless-descent.preview-blade-cm';
export function createPreviewBoard({
  board, animation, replay, blade, bladeValue, search, ip, rm, status, openLibrary, libraryFiles,
}, character) {
  const preview = { name: '', time: 0 };
  let entries = new Map(character.previewCatalog.map(entry => [entry.id, entry]));
  let readClip;
  let selection;
  const updateLength = () => {
    const centimeters = blade.valueAsNumber;
    character.setBladeLength(centimeters);
    bladeValue.value = `${centimeters} cm`;
  };
  try {
    const saved = localStorage.getItem(LENGTH_KEY);
    if (saved !== null && Number.isFinite(Number(saved))) blade.value = saved;
  } catch { /* The preview still works when storage is unavailable. */ }
  updateLength();
  blade.addEventListener('input', updateLength);
  blade.addEventListener('change', () => {
    try { localStorage.setItem(LENGTH_KEY, blade.value); } catch { /* Optional persistence. */ }
  });

  function showOptions() {
    const selected = animation.value;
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
    if (entries.size) status.textContent = `V3 動畫庫 · ${entries.size} 段`;
  }

  async function loadLibrary(readFile) {
    const manifest = JSON.parse(await (await readFile('manifest.json')).text());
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
    entries = next;
    readClip = readFile;
    search.disabled = false;
    openLibrary.hidden = true;
    showOptions();
    showCount();
  }

  function selectPreview(id) {
    preview.name = id;
    preview.time = 0;
    replay.disabled = !id;
  }

  async function selectAnimation() {
    selection?.abort();
    const id = animation.value;
    const entry = entries.get(id);
    if (!entry) {
      selectPreview(id);
      showCount();
      return;
    }
    selection = new AbortController();
    const { signal } = selection;
    status.textContent = '讀取動畫中…';
    try {
      const clip = readClip ? await readClip(entry.file) : null;
      if (signal.aborted) return;
      await character.loadPreviewClip(clip, id, signal);
      if (signal.aborted) return;
      selectPreview(id);
      showCount();
    } catch (error) {
      if (signal.aborted) return;
      animation.value = preview.name;
      status.textContent = '這段動畫讀取失敗';
      console.warn('V3 preview clip could not be loaded', error.message);
    }
  }

  const reset = () => {
    animation.value = '';
    selectAnimation();
  };
  search.addEventListener('input', showOptions);
  openLibrary.addEventListener('click', () => libraryFiles.click());
  libraryFiles.addEventListener('change', async () => {
    const files = new Map(Array.from(libraryFiles.files, file =>
      [file.webkitRelativePath.split('/').slice(1).join('/'), file]));
    libraryFiles.value = '';
    if (!files.size) return;
    try {
      await loadLibrary((name) => {
        const file = files.get(name);
        if (!file) throw new Error('Preview file is missing');
        return file;
      });
    } catch {
      status.textContent = '請選擇 knight-v3-library 資料夾';
    }
  });
  animation.addEventListener('change', selectAnimation);
  replay.addEventListener('click', () => { preview.time = 0; });
  board.addEventListener('toggle', () => { if (!board.open) reset(); });
  reset();
  if (entries.size) {
    search.disabled = false;
    showOptions();
    showCount();
  } else {
    status.textContent = '可開啟本機 V3 動畫庫';
    openLibrary.hidden = false;
  }

  return {
    reset,
    sample(dt) {
      if (!board.open || !preview.name) return null;
      const duration = character.motionDuration(preview.name);
      preview.time = (preview.time + dt) % duration;
      return preview;
    },
  };
}
