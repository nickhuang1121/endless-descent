import { synthesize } from './sound-bank.js';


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

export function createGameAudio({ synthetic = false, waitForStart = false } = {}) {
  let context, output, music, ambient;
  let muted = false, paused = false, activated = false;
  let lastSwing = -1, stepMark = 0, swingSource;
  const buffers = new Map();
  const active = new Set();
  const lastPlayed = new Map();

  function open() {
    const AudioContext = window.AudioContext ?? window.webkitAudioContext;
    if (!AudioContext) return;
    context = new AudioContext();
    output = context.createGain();
    output.gain.value = 0.78;
    output.connect(context.destination);
  }
  function sync() {
    if (paused || muted) {
      music?.pause();
      if (context) {
        output.gain.value = 0;
        context.suspend().catch(() => {});
      }
      return;
    }
    if (!activated) return;
    try {
      if (!context) open();
      if (!context) return;
      output.gain.value = 0.78;
      context.resume().catch(() => {});
      music?.play().catch(() => {});
      if (!ambient) {
        ambient = context.createBufferSource();
        ambient.buffer = synthesize(context, synthetic ? 'ambient' : 'fire');
        ambient.loop = true;
        const bed = context.createGain();
        bed.gain.value = synthetic ? 0.32 : 0.15;
        ambient.connect(bed).connect(output);
        ambient.start();
      }
    } catch { /* Gesture or Web Audio unavailable. Keep the simulation running. */ }
  }
  function unlock(event) {
    if (waitForStart || !event.isTrusted || (activated && context?.state === 'running' && !music?.paused)) return;
    activated = true;
    if (!paused && !muted) sync();
  }
  for (const event of ['pointerdown', 'pointerup', 'touchend', 'keydown']) window.addEventListener(event, unlock);

  function play(name, gain = 0.48, rate = 1) {
    if (paused || muted || !context || !output) return;
    const time = context.currentTime;
    if (time - (lastPlayed.get(name) ?? -1) < (name === 'foot' ? 0.19 : 0.085)) return;
    lastPlayed.set(name, time);
    if (!buffers.has(name)) buffers.set(name, synthesize(context, name));
    if (active.size >= 8) {
      const oldest = active.values().next().value;
      oldest.stop();
      active.delete(oldest);
    }
    const source = context.createBufferSource();
    const amp = context.createGain();
    source.buffer = buffers.get(name);
    source.playbackRate.value = rate;
    amp.gain.value = gain;
    source.connect(amp).connect(output);
    source.onended = () => {
      active.delete(source);
      source.disconnect();
      amp.disconnect();
    };
    active.add(source);
    source.start();
    return source;
  }

  return {
    ready: Promise.resolve(),
    // Run directly in the Start click, before awaiting anything (iOS Web Audio).
    begin() {
      waitForStart = false;
      activated = true;
      sync();
    },
    setPaused(value) { if (value !== paused) { paused = value; sync(); } },
    setMuted(value) { if (value !== muted) { muted = value; sync(); } },
    reset() {
      for (const source of active) source.stop();
      active.clear();
      lastPlayed.clear();
      swingSource = undefined;
      lastSwing = -1;
      stepMark = 0;
    },
    cue(name) { play(name, name === 'death' ? 0.41 : 0.52); },
    swing(name, serial, scale = 1) {
      if (serial === lastSwing) return;
      const voice = swingVoice(name, scale);
      if (!voice) return;
      lastSwing = serial;
      if (active.has(swingSource)) swingSource.stop();
      swingSource = play(voice, voice === 'slashLight' ? 0.5 : 0.62, scale >= 1 ? 0.96 : 1.05);
    },
    skeletonHit() { play('bone', 0.72, 0.96 + Math.random() * 0.08); },
    armorHit() { play('armor', 0.66); },
    guard() { play('guard', 0.58); },
    footsteps(player, actionName) {
      const interval = GAIT[actionName];
      if (!interval || Math.abs(player.speed) < 0.25 || player.stride < stepMark) stepMark = player.stride;
      else if (player.stride - stepMark >= interval) {
        stepMark = player.stride;
        play('foot', actionName === 'RunForward' ? 0.36 : 0.28, 0.94 + Math.random() * 0.1);
      }
    },
  };
}
