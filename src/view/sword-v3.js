import * as THREE from './three.js';

function rigBindings(rig) {
  const bindings = new Set(['Hips.position']);
  rig.traverse(part => {
    if (part.isBone) bindings.add(`${part.name}.quaternion`);
  });
  return bindings;
}

function trimLegacyGaitPadding(clip) {
  if (!/^(WalkForward|WalkBackward|RunForward|(IP|RM)\/(Walk_\w+|Run_Fw)_Loopable)$/.test(clip.name)) return;
  // Earlier local exports have a second identical closing key on every track.
  const end = clip.tracks[0].times.at(-2);
  const padded = clip.tracks.every(track => {
    const size = track.getValueSize();
    const beforeLast = track.values.length - 2 * size;
    return track.times.length > 2 && track.times.at(-2) === end &&
      track.values.subarray(-size).every((v, i) => v === track.values[beforeLast + i]);
  });
  if (!padded) return;
  clip.duration = end;
  clip.trim();
  for (const track of clip.tracks) {
    const size = track.getValueSize();
    track.values.copyWithin(track.values.length - size, 0, size);
  }
}

function parseClip(clip, bindings, durationLimit) {
  if (!Number.isFinite(clip.duration) || clip.duration <= 0 || clip.duration > durationLimit ||
      !Array.isArray(clip.tracks)) {
    throw new Error('Invalid motion clip');
  }
  // Older locally exported packs also animate the retired katana mesh.
  const poseTracks = clip.tracks.filter(track => track.name !== 'FP_Katana.quaternion');
  const usedBindings = new Set();
  const tracks = poseTracks.map(({ name, type, times, values }) => {
    const support = name === 'V3SupportGrip.position';
    const position = name === 'Hips.position' || support;
    if ((!bindings.has(name) && !support) || usedBindings.has(name) ||
        type !== (position ? 'vector' : 'quaternion') ||
        !Array.isArray(times) || times.length < 2 || times[0] !== 0 ||
        Math.abs(times.at(-1) - clip.duration) > 1e-5 ||
        !times.every((time, i) => Number.isFinite(time) && (!i || time > times[i - 1])) ||
        !Array.isArray(values) || values.length !== times.length * (position ? 3 : 4) ||
        !values.every(value => Number.isFinite(value))) {
      throw new Error('Invalid knight bone track');
    }
    usedBindings.add(name);
    const Track = position ? THREE.VectorKeyframeTrack : THREE.QuaternionKeyframeTrack;
    return new Track(name, times, values);
  });
  for (const name of bindings) {
    if (!usedBindings.has(name)) throw new Error('Incomplete knight bone tracks');
  }
  const animation = new THREE.AnimationClip(clip.name, clip.duration, tracks);
  trimLegacyGaitPadding(animation);
  return animation;
}

export async function readSwordV3Preview(file, rig, id) {
  if (file.size > 16 * 1024 * 1024) throw new Error('Preview clip is too large');
  const clip = JSON.parse(await file.text());
  if (clip.name !== id) throw new Error('Preview clip does not match its library entry');
  return parseClip(clip, rigBindings(rig), 120);
}

export async function readSwordV3(file, rig, states) {
  if (file.size > 8 * 1024 * 1024) throw new Error('Motion pack is too large');
  const { format, settings, clips } = JSON.parse(await file.text());
  if (format !== 'endless-descent-sword-v3' || !settings ||
      !Array.isArray(clips) || clips.length > states.length) {
    throw new Error('Expected a knight V3 motion pack');
  }

  const bindings = rigBindings(rig);
  const durations = new Map();
  const animations = clips.map(clip => {
    if (!states.includes(clip.name) || durations.has(clip.name)) throw new Error('Invalid motion clip');
    const animation = parseClip(clip, bindings, 10);
    durations.set(clip.name, animation.duration);
    return animation;
  });
  if (states.some(name => name !== 'RunForward' && !durations.has(name))) {
    throw new Error('Incomplete knight motion pack');
  }

  const { comboJoinSeconds, finisherJoinSeconds, guardLoopStart,
    forwardGaitSpeed, backwardGaitSpeed, runGaitSpeed, rollCurve } = settings;
  const attackSeconds = durations.get('Attack');
  const comboSeconds = durations.get('Combo');
  const within = (time, limit) => Number.isFinite(time) && time > 0 && time < limit;
  if (!within(comboJoinSeconds, attackSeconds) || !within(finisherJoinSeconds, comboSeconds) ||
      !within(guardLoopStart, durations.get('Guard')) ||
      !within(forwardGaitSpeed, 10) || !within(backwardGaitSpeed, 10) ||
      (durations.has('RunForward') && !within(runGaitSpeed, 10)) ||
      !Array.isArray(rollCurve) || rollCurve.length < 2 || rollCurve[0] !== 0 ||
      rollCurve.at(-1) !== 1 ||
      !rollCurve.every((sample, i) => Number.isFinite(sample) && (!i || sample >= rollCurve[i - 1]))) {
    throw new Error('Invalid motion timings');
  }

  // A legacy pack measured its speed over the padded duration. Keep the
  // distance traveled per stride when the reader removes that padding.
  const gaitSpeed = (name, speed) => {
    const source = clips.find(clip => clip.name === name);
    return speed * (source.duration / durations.get(name));
  };
  return {
    animations,
    settings: {
      attackSeconds, comboSeconds, comboJoinSeconds, finisherJoinSeconds,
      finisherSeconds: durations.get('Finisher'), rollSeconds: durations.get('RollBackward'),
      forwardGaitSpeed: gaitSpeed('WalkForward', forwardGaitSpeed),
      backwardGaitSpeed: gaitSpeed('WalkBackward', backwardGaitSpeed),
      runGaitSpeed: durations.has('RunForward') ? gaitSpeed('RunForward', runGaitSpeed) : 0,
      guardLoopStart, rollCurve,
    },
  };
}
