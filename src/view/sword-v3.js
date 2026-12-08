import * as THREE from './three.js';

export async function readSwordV3(file, rig, states) {
  if (file.size > 8 * 1024 * 1024) throw new Error('Motion pack is too large');
  const { format, settings, clips } = JSON.parse(await file.text());
  if (format !== 'endless-descent-sword-v3' || !settings ||
      !Array.isArray(clips) || clips.length !== states.length) {
    throw new Error('Expected a knight V3 motion pack');
  }

  const bindings = new Set(['Hips.position', 'FP_Katana.quaternion']);
  rig.traverse(part => {
    if (part.isBone) bindings.add(`${part.name}.quaternion`);
  });
  const durations = new Map();
  const animations = clips.map(clip => {
    if (!states.includes(clip.name) || durations.has(clip.name) ||
        !Number.isFinite(clip.duration) || clip.duration <= 0 || clip.duration > 10 ||
        !Array.isArray(clip.tracks) || clip.tracks.length !== bindings.size) {
      throw new Error('Invalid motion clip');
    }
    durations.set(clip.name, clip.duration);
    const usedBindings = new Set();
    for (const { name, type, times, values } of clip.tracks) {
      const position = name === 'Hips.position';
      if (!bindings.has(name) || usedBindings.has(name) ||
          type !== (position ? 'vector' : 'quaternion') ||
          !Array.isArray(times) || times.length < 2 || times[0] !== 0 ||
          Math.abs(times.at(-1) - clip.duration) > 1e-5 ||
          !times.every((time, i) => Number.isFinite(time) && (!i || time > times[i - 1])) ||
          !Array.isArray(values) || values.length !== times.length * (position ? 3 : 4) ||
          !values.every(value => Number.isFinite(value))) {
        throw new Error('Invalid knight bone track');
      }
      usedBindings.add(name);
    }
    const tracks = clip.tracks.map(({ name, type, times, values }) => {
      const Track = type === 'vector' ? THREE.VectorKeyframeTrack : THREE.QuaternionKeyframeTrack;
      return new Track(name, times, values);
    });
    return new THREE.AnimationClip(clip.name, clip.duration, tracks);
  });

  const { comboJoinSeconds, finisherJoinSeconds, guardLoopStart,
    forwardGaitSpeed, backwardGaitSpeed, rollCurve } = settings;
  const attackSeconds = durations.get('Attack');
  const comboSeconds = durations.get('Combo');
  const within = (time, limit) => Number.isFinite(time) && time > 0 && time < limit;
  if (!within(comboJoinSeconds, attackSeconds) || !within(finisherJoinSeconds, comboSeconds) ||
      !within(guardLoopStart, durations.get('Guard')) ||
      !within(forwardGaitSpeed, 10) || !within(backwardGaitSpeed, 10) ||
      !Array.isArray(rollCurve) || rollCurve.length < 2 || rollCurve[0] !== 0 ||
      rollCurve.at(-1) !== 1 ||
      !rollCurve.every((sample, i) => Number.isFinite(sample) && (!i || sample >= rollCurve[i - 1]))) {
    throw new Error('Invalid motion timings');
  }

  return {
    animations,
    settings: {
      attackSeconds, comboSeconds, comboJoinSeconds, finisherJoinSeconds,
      finisherSeconds: durations.get('Finisher'), rollSeconds: durations.get('RollBackward'),
      forwardGaitSpeed, backwardGaitSpeed, guardLoopStart, rollCurve,
    },
  };
}
