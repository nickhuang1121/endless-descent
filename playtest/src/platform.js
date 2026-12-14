// The release exporter sets this to "web" or "youtube". The source tree stays
// playable directly on Pages, with no SDK, account or build step required.
const target = 'web';
const STORAGE_KEY = 'endless-descent.v1';
const VERSION = 1;
const WRITE_TIMEOUT = 3500;
const TIMEOUT = Symbol('timeout');

// Only the primary locale determines the default. A secondary Chinese
// keyboard must not turn a French or Japanese phone into a Chinese client.
function supportedLocale(tag) {
  return typeof tag === 'string' && /^zh(?:[-_]|$)/i.test(tag.trim()) ? 'zh-Hant' : 'en';
}

function normalize(raw = {}) {
  const best = raw.best ?? raw.bestFloor;
  const seen = Array.isArray(raw.seen) ? raw.seen : [];
  return {
    version: VERSION,
    best: Number.isSafeInteger(best) && best > 0 && best <= 1e7 ? best : 0,
    seen: [...new Set(seen.filter(id => typeof id === 'string' && id.length <= 40))].slice(0, 64),
    firstPerson: raw.firstPerson === true,
    muted: raw.muted === true,
    reducedMotion: typeof raw.reducedMotion === 'boolean' ? raw.reducedMotion : null,
    lang: ['zh-Hant', 'en'].includes(raw.lang) ? raw.lang : null,
    run: raw.run && typeof raw.run === 'object' && !Array.isArray(raw.run) ? raw.run : null,
  };
}

// Never substitute a blank save for an unreachable or unreadable cloud save.
// A stalled SDK must not prevent play. The session can still keep a local best
// in memory, and a future launch will try loading the original data again.
async function withDeadline(request, ms) {
  let timer;
  try {
    const deadline = new Promise((_, reject) => { timer = setTimeout(() => reject(TIMEOUT), ms); });
    return await Promise.race([request, deadline]);
  } finally {
    clearTimeout(timer);
  }
}

export function createPlatform({ onPause, onResume, onAudio } = {}, host = window) {
  const sdk = host.ytgame?.IN_PLAYABLES_ENV ? host.ytgame : null;
  const inPlayables = Boolean(sdk);
  let locale = 'en';
  let data = normalize();
  let audioEnabled = !sdk;
  let paused = false;
  let showing = false;
  let interactive = false;
  let readyRequested = false;
  let writable = false;
  let lastSave;
  let lastScore = 0;
  let retrySave = false;
  let clearing = false;
  let queue = Promise.resolve();
  const cleanup = [];

  function warn() {
    sdk?.health?.logWarning?.();
  }

  function firstFrameReady() {
    if (showing) return;
    showing = true;
    sdk?.game.firstFrameReady();
  }

  function gameReady() {
    readyRequested = true;
    if (interactive || paused) return;
    firstFrameReady();
    interactive = true;
    sdk?.game.gameReady();
  }

  function suspend(next) {
    if (next === paused) return;
    paused = next;
    if (sdk && host.document?.body) host.document.body.inert = next;
    if (paused) {
      onPause?.();
      if (retrySave) save();
    } else {
      onResume?.();
      if (sdk && data.best > lastScore) save();
      if (readyRequested) gameReady();
    }
  }

  if (sdk) {
    audioEnabled = sdk.system.isAudioEnabled();
    cleanup.push(
      sdk.system.onAudioEnabledChange(enabled => {
        audioEnabled = enabled;
        onAudio?.(enabled);
      }),
      sdk.system.onPause(() => suspend(true)),
      sdk.system.onResume(() => suspend(false)),
    );
  }
  // WEB-BEGIN
  if (!sdk) {
    const browser = host.navigator;
    locale = supportedLocale(browser?.language || browser?.languages?.[0]);
    const listen = (node, name, handler) => {
      node.addEventListener(name, handler);
      cleanup.push(() => node.removeEventListener(name, handler));
    };
    const doc = host.document;
    let blurred = false;
    const focus = () => { blurred = false; suspend(doc.hidden); };
    listen(host, 'blur', () => { blurred = true; suspend(true); });
    listen(host, 'focus', focus);
    listen(host, 'pagehide', () => suspend(true));
    listen(host, 'pageshow', focus);
    listen(doc, 'visibilitychange', () => suspend(doc.hidden || blurred));
  }
  // WEB-END

  async function load() {
    if (!sdk && target === 'youtube') return;
    try {
      let raw;
      if (sdk) raw = await withDeadline(sdk.game.loadData(), 3500);
      // WEB-BEGIN
      else raw = host.localStorage.getItem(STORAGE_KEY);
      // WEB-END
      const saved = raw ? JSON.parse(raw) : {};
      if (!saved || typeof saved !== 'object' || Array.isArray(saved)) throw new Error('Invalid save');
      data = normalize(saved);
      if (sdk) data.lang = null;
      lastSave = raw;
      lastScore = data.best;
      writable = !(saved.version > VERSION);
    } catch {
      warn();
    }
  }

  async function language() {
    if (!sdk) return;
    try {
      const tag = await withDeadline(sdk.system.getLanguage(), 2000);
      locale = supportedLocale(tag);
    } catch { /* English is always available. */ }
  }

  const ready = Promise.all([load(), language()]);

  function encode(next) {
    return JSON.stringify({ ...next, lang: sdk ? undefined : next.lang });
  }

  async function persist(encoded) {
    // WEB-BEGIN
    if (!sdk) {
      // Don't overwrite another tab's newer version or restore its deleted run.
      if (host.localStorage.getItem(STORAGE_KEY) !== lastSave) {
        writable = false;
        throw new Error('Stale save');
      }
      if (encoded !== lastSave) host.localStorage.setItem(STORAGE_KEY, encoded);
      lastSave = encoded;
      return true;
    }
    // WEB-END
    if (encoded !== lastSave) {
      try {
        await withDeadline(sdk.game.saveData(encoded), WRITE_TIMEOUT);
      } catch (error) {
        // An uncancellable write may still land later. Don't race it with a
        // newer checkpoint or reset until a fresh load establishes the state.
        if (error === TIMEOUT) writable = false;
        throw error;
      }
      lastSave = encoded;
    }
    return true;
  }

  // Only the settings confirmation can request a reset. Never put it in the
  // retry queue or expose a cleared checkpoint before storage acknowledges it.
  async function clearProgress() {
    if (!writable || clearing) return false;
    clearing = true;
    try {
      if (sdk) await withDeadline(queue, WRITE_TIMEOUT);
      if (!writable) return false;
      const next = normalize({ ...data, best: 0, seen: [], run: null });
      await persist(encode(next));
      lastScore = Math.max(lastScore, data.best);
      data = next;
      retrySave = false;
      return true;
    } catch {
      warn();
      return false;
    } finally {
      clearing = false;
    }
  }

  // Snapshot immediately so a retry or a later floor cannot mutate an in-flight
  // checkpoint. Serialize cloud writes so an older run can't replace a new one.
  function save(patch = {}) {
    if (clearing) return Promise.resolve(false);
    const next = normalize({ ...data, ...patch });
    next.best = Math.max(next.best, data.best);
    let encoded;
    try {
      encoded = encode(next);
      if (new TextEncoder().encode(encoded).length >= 64 * 1024) throw new Error('Save too large');
      data = JSON.parse(encoded);
      data.lang = next.lang;
    } catch {
      warn();
      return Promise.resolve(false);
    }
    if (!writable) return Promise.resolve(false);
    retrySave = false;
    const failed = () => { retrySave = writable; warn(); return false; };
    // WEB-BEGIN
    if (!sdk) return persist(encoded).catch(failed);
    // WEB-END
    queue = queue.then(async () => {
      if (!writable) return false;
      await persist(encoded);
      if (!paused && next.best > lastScore && sdk.engagement?.sendScore) {
        try {
          await withDeadline(sdk.engagement.sendScore({ value: next.best }), WRITE_TIMEOUT);
        } catch (error) {
          // A timed-out submission can still arrive. Don't submit it twice.
          if (error !== TIMEOUT) throw error;
          warn();
        }
        lastScore = next.best;
      }
      return true;
    }).catch(failed);
    return queue;
  }

  return {
    inPlayables, release: target !== 'development', ready, firstFrameReady, gameReady, save, clearProgress,
    get locale() { return data.lang ?? locale; },
    get paused() { return paused; },
    get data() { return data; },
    get audioEnabled() { return audioEnabled; },
    get writable() { return writable; },
    dispose() { for (const unsubscribe of cleanup.splice(0)) unsubscribe?.(); },
  };
}
