const sfx = (name) => new URL(`../../sound_effects/${name}`, import.meta.url);
const FILES = {
  slashLight: sfx('daviddumaisaudio-sword-slash-and-swing-185432.mp3'),
  slashHeavy: sfx('yodguard-heavy-greatsword-slash-in-the-air-1-450242.mp3'),
  slashDirection: sfx('yodguard-heavy-greatsword-slash-in-the-air-2-450243.mp3'),
  bone: sfx('dragon-studio-bone-break-sfx-393835.mp3'),
  armor: sfx('dragon-studio-armor-impact-from-sword-393843.mp3'),
  guard: sfx('daviddumaisaudio-sword-slash-with-metallic-impact-185435.mp3'),
  foot: sfx('oxidvideos-hard-footstep-453022.mp3'),
  music: new URL('../../music/Restrained Pulse.mp3', import.meta.url),
};

const BASIC = new Set(['Attack', 'Combo', 'Finisher', 'Parry']);
const DIRECTION = new Set(['LeftCut', 'LeftReturn', 'RightCut', 'RightReturn', 'RightCrossCut', 'RightFinish']);
const HEAVY = new Set(['DashCut', 'JumpCut', 'RollCut', 'Riposte']);
const GAIT = { WalkForward: 0.72, WalkBackward: 0.62, RunForward: 1.15 };

// Short blades keep the lighter whoosh. The long two-hander uses the heavy air slash.
export function swingVoice(name, scale = 1) {
  if (DIRECTION.has(name)) return 'slashDirection';
  if (HEAVY.has(name)) return 'slashHeavy';
  if (BASIC.has(name)) return scale >= 1 ? 'slashHeavy' : 'slashLight';
  return '';
}

export function createGameAudio() {
  let context;
  let unlocked = false;
  let resuming;
  let musicSource;
  let musicGain;
  let lastSwing = -1;
  let swingSource;
  let stepMark = 0;
  const encoded = new Map();
  const buffers = new Map();
  const loading = Promise.all(Object.entries(FILES).map(async ([name, url]) => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(response.status + ' ' + url.pathname);
    encoded.set(name, await response.arrayBuffer());
  }));

  async function decodeAll() {
    await loading;
    const AudioContext = window.AudioContext ?? window.webkitAudioContext;
    if (!AudioContext) return;
    context ??= new AudioContext();
    await Promise.all([...encoded].map(async ([name, bytes]) => {
      if (!buffers.has(name)) buffers.set(name, await context.decodeAudioData(bytes.slice(0)));
    }));
  }

  let preparing;
  function prepare() {
    preparing ??= decodeAll();
    return preparing;
  }
  const ready = prepare();

  function startMusic() {
    const buffer = buffers.get('music');
    if (!buffer || musicSource || context.state !== 'running') return;
    musicSource = context.createBufferSource();
    musicGain = context.createGain();
    musicGain.gain.setValueAtTime(0, context.currentTime);
    musicGain.gain.linearRampToValueAtTime(0.2, context.currentTime + 1.6);
    musicSource.buffer = buffer;
    musicSource.loop = true;
    musicSource.connect(musicGain).connect(context.destination);
    musicSource.start();
  }

  function unlock(event) {
    if (!event.isTrusted || resuming || context?.state === 'running') return;
    const Audio = window.AudioContext ?? window.webkitAudioContext;
    if (!Audio) return;
    try {
      context ??= new Audio();
      unlocked = true;
      resuming = context.resume()
        .then(prepare)
        .then(startMusic)
        .catch(error => console.error('Game audio could not start', error))
        .finally(() => { resuming = undefined; });
    } catch { /* Audio can be unavailable while the page is suspended. */ }
  }
  for (const event of ['pointerup', 'touchend', 'keydown']) window.addEventListener(event, unlock);
  document.addEventListener('visibilitychange', () => {
    if (!context || !unlocked) return;
    if (document.hidden) context.suspend();
    else context.resume().then(startMusic);
  });

  function play(name, { gain = 0.5, rate = 1 } = {}) {
    const buffer = buffers.get(name);
    if (!buffer || context?.state !== 'running') return;
    const source = context.createBufferSource();
    const amp = context.createGain();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    amp.gain.value = gain;
    source.connect(amp).connect(context.destination);
    source.onended = () => { source.disconnect(); amp.disconnect(); };
    source.start();
    return source;
  }

  return {
    ready,
    swing(name, serial, scale = 1) {
      if (serial === lastSwing) return;
      const voice = swingVoice(name, scale);
      if (!voice) return;
      lastSwing = serial;
      try { swingSource?.stop(); } catch { /* The previous whoosh already finished. */ }
      const heavy = voice !== 'slashLight';
      swingSource = play(voice, { gain: heavy ? 0.62 : 0.5, rate: scale >= 1 ? 0.96 : 1.05 });
    },
    skeletonHit() { play('bone', { gain: 0.72, rate: 0.96 + Math.random() * 0.08 }); },
    armorHit() { play('armor', { gain: 0.66 }); },
    guard() { play('guard', { gain: 0.58 }); },
    footsteps(player, actionName) {
      const interval = GAIT[actionName];
      if (!interval || Math.abs(player.speed) < 0.25) {
        stepMark = player.stride;
        return;
      }
      if (player.stride < stepMark) stepMark = player.stride;
      let played = 0;
      while (player.stride - stepMark >= interval && played < 3) {
        stepMark += interval;
        played += 1;
        play('foot', {
          gain: actionName === 'RunForward' ? 0.4 : 0.3,
          rate: 0.94 + Math.random() * 0.1,
        });
      }
    },
  };
}
