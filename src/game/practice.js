import { PATH, pathFrame } from './path.js';

const reach = 1.05;
const padRadius = 0.25;
const contactRadius = padRadius + 0.035;
const beat = 3;
const warning = 0.85;
const locations = [
  { label: '左', side: -0.73, height: 0.65 },
  { label: '中', side: 0, height: 1.12 },
  { label: '右', side: 0.73, height: 0.65 },
];

function bladeTouches(pad, base, tip, lastBase, lastTip, sweepSteps) {
  // Interpolate both endpoints, then test the whole blade at each pose. Sampling
  // at < 1/3 of the contact radius also catches fast lateral cuts between frames.
  for (let i = 0; i <= sweepSteps; i++) {
    const t = sweepSteps ? i / sweepSteps : 1;
    const x = lastBase.x + (base.x - lastBase.x) * t;
    const y = lastBase.y + (base.y - lastBase.y) * t;
    const z = lastBase.z + (base.z - lastBase.z) * t;
    const dx = lastTip.x + (tip.x - lastTip.x) * t - x;
    const dy = lastTip.y + (tip.y - lastTip.y) * t - y;
    const dz = lastTip.z + (tip.z - lastTip.z) * t - z;
    const lengthSq = dx * dx + dy * dy + dz * dz;
    const along = lengthSq ? Math.max(0, Math.min(1,
      ((pad.x - x) * dx + (pad.y - y) * dy + (pad.z - z) * dz) / lengthSq)) : 0;
    const gapX = x + along * dx - pad.x;
    const gapY = y + along * dy - pad.y;
    const gapZ = z + along * dz - pad.z;
    if (gapX * gapX + gapY * gapY + gapZ * gapZ <= contactRadius * contactRadius) return true;
  }
  return false;
}

function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

export function createPracticeModel() {
  const pads = locations.map(p => ({ ...p, x: 0, y: 0, z: 0, flash: 0, struck: false, radius: padRadius }));
  const state = { enabled: false, visible: false, cue: '', feedback: '', hit: false, parried: false,
    pulse: 0, yaw: 0, pads };
  let anchor, placedFloor, poseFloor, prevSerial, prevTime, prevDistance, hasPreviousBlade;
  let phase = 0, feedbackTime = 0;
  const struckLabels = [];
  const lastBase = {}, lastTip = {};

  function clear() {
    state.enabled = state.visible = state.hit = state.parried = false;
    state.cue = state.feedback = '';
    state.pulse = phase = feedbackTime = 0;
    prevSerial = prevTime = prevDistance = undefined;
    struckLabels.length = 0;
    hasPreviousBlade = false;
    for (const pad of pads) {
      pad.flash = 0;
      pad.struck = false;
    }
  }

  function place(player) {
    clear();
    placedFloor = poseFloor = player.floor;
    anchor = player.u + reach;
    const frame = pathFrame(anchor, {});
    const feet = pathFrame(player.u, {});
    state.yaw = Math.atan2(frame.tx, frame.tz);
    for (const pad of pads) {
      pad.x = frame.x + frame.rx * pad.side;
      pad.y = feet.y + (frame.y - feet.y) * 0.35 + pad.height;
      pad.z = frame.z + frame.rz * pad.side;
    }
    state.enabled = state.visible = true;
  }

  function feedback(message) {
    state.feedback = message;
    feedbackTime = 1.15;
  }

  function update(player, action, dt, { active, parry, paused, base, tip }) {
    state.hit = state.parried = false;
    if (!state.enabled || paused) {
      state.visible = false;
      state.cue = '';
      hasPreviousBlade = false;
      return state;
    }
    const offset = (player.floor - placedFloor) * PATH.FLOOR_LEN;
    const gap = anchor - (player.u + offset);
    const crossedFloor = player.floor !== poseFloor;
    const jumped = Math.abs(gap - prevDistance) > 1;
    if (crossedFloor) {
      const floors = player.floor - poseFloor;
      for (const pad of pads) {
        pad.x -= floors * PATH.FLOOR_SHIFT.x;
        pad.y -= floors * PATH.FLOOR_SHIFT.y;
        pad.z -= floors * PATH.FLOOR_SHIFT.z;
      }
      poseFloor = player.floor;
    }
    if (crossedFloor || jumped) hasPreviousBlade = false;
    prevDistance = gap;
    state.visible = Math.abs(gap) < 14;
    feedbackTime = Math.max(0, feedbackTime - dt);
    if (feedbackTime === 0) state.feedback = '';
    const swing = action.serial ?? action.name;
    if (swing !== prevSerial || action.time < prevTime) {
      for (const pad of pads) pad.struck = false;
      struckLabels.length = 0;
      hasPreviousBlade = false;
    }
    prevSerial = swing;
    prevTime = action.time;

    const canHit = active && base && tip && Math.abs(gap) < 3;
    const sweepSteps = canHit && hasPreviousBlade
      ? Math.ceil(Math.max(distance(lastBase, base), distance(lastTip, tip)) / 0.08) : 0;
    let contacted = false;
    for (const pad of pads) {
      pad.flash = Math.max(0, pad.flash - dt);
      if (canHit && !pad.struck && bladeTouches(pad, base, tip,
        hasPreviousBlade ? lastBase : base, hasPreviousBlade ? lastTip : tip, sweepSteps)) {
        pad.struck = true;
        pad.flash = 0.25;
        struckLabels.push(pad.label + '靶');
        contacted = true;
      }
    }
    if (canHit) {
      Object.assign(lastBase, base);
      Object.assign(lastTip, tip);
    }
    hasPreviousBlade = Boolean(canHit);
    if (contacted) {
      state.hit = true;
      feedback('擊中 · ' + struckLabels.join('、'));
    }

    const spacing = Math.abs(gap).toFixed(1) + ' m';
    const inRange = gap >= -0.2 && gap <= 2.3;
    if (!inRange) {
      state.cue = spacing + (gap < -0.2 ? ' · 標靶在身後' : ' · 靠近可練習格擋');
      state.pulse = phase = 0;
      return state;
    }
    phase += dt;
    if (phase >= beat) {
      phase %= beat;
      state.parried = Boolean(parry);
      if (parry) feedback('架開來擊 · 可反擊');
      else if (action.name === 'Guard') feedback('格擋成功');
      else feedback('來擊穿過防線');
    }
    const left = beat - phase;
    state.pulse = Math.max(0, 1 - left / warning);
    state.cue = spacing + (left <= warning ? ' · 準備格擋 ' + left.toFixed(1) + ' 秒' : ' · 留意靶心亮起');
    return state;
  }
  return { state, place, clear, update };
}
