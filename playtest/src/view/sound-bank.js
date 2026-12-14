// Original mono cues. Each envelope is rendered once into a reusable sample.
// Times are in seconds, pitch in Hz. The fixed noise seed keeps retries identical.
const rate = 22050;
const tau = 2 * Math.PI;

const themes = {
  parry: [1175, 1760],
  counter: [440, 880, 1320],
  chest: [392, 587, 784],
  herb: [659, 880],
  rage: [147, 220, 294],
  floor: [147, 110, 73.5],
  record: [392, 587, 784, 988, 1175],
  upgrade: [494, 740, 988],
  boss: [98, 92, 49],
};

// Four bars at 60 BPM. An A-minor cell on muted keys answers the sustained
// low strings. Its upper partials keep it audible on a small speaker.
function score(data, sine) {
  function voice(start, pitch, held, level) {
    const begin = Math.round(start * rate);
    const length = Math.round((held ? 4.5 : 2.75) * rate);
    const step = pitch * sine.length / rate;
    const attack = (held ? 0.48 : 0.014) * rate;
    const release = rate * (held ? 0.78 : 0.21);
    let gain = level;
    const decay = held ? 1 : Math.exp(-1.42 / rate);
    for (let i = 0, phase = 0; i < length; i++, phase += step) {
      const sample = sine[phase & 4095] + 0.34 * sine[(phase * 2.003) & 4095] +
        (held ? 0.24 : 0.12) * sine[(phase * 3) & 4095] + 0.095 * sine[(phase * 5.01) & 4095];
      const envelope = Math.min(1, i / attack, (length - i) / release);
      // The last phrase releases into the first bar across the loop boundary.
      data[(begin + i) % data.length] += sample * gain * envelope;
      gain *= decay;
    }
  }
  [110, 87.31, 73.42, 82.41].forEach((hz, i) => voice(i * 4, hz, true, 0.108));
  for (const [beat, hz] of [
    [0, 329.63], [1.5, 261.63], [2, 220], [4, 261.63], [5.5, 329.63], [6, 349.23],
    [8, 293.66], [9.5, 220], [10, 261.63], [12, 246.94], [13.5, 207.65], [14, 164.81],
  ]) voice(beat, hz, false, 0.185);
}

export function synthesize(context, name) {
  const bed = name === 'ambient' || name === 'fire';
  const duration = bed ? 16 : themes[name] ? 1.4 : name === 'death' ? 0.88 : 0.6;
  const buffer = context.createBuffer(1, Math.ceil(duration * rate), rate);
  const data = buffer.getChannelData(0);
  let seed = 42;
  function noise() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2147483648 - 1;
  }
  // Damped, slightly inharmonic partials for stone, steel and bone.
  function ring(start, pitch, decay, level, slide = 0) {
    const begin = Math.round(start * rate);
    for (let i = begin; i < data.length; i++) {
      const t = (i - begin) / rate;
      const phase = tau * t * (pitch + slide * t);
      data[i] += level * Math.min(t * 520, 1) * Math.exp(-t * decay) *
        (Math.sin(phase) + 0.23 * Math.sin(phase * 2.62));
    }
  }
  function rush(start, length, gain, brightness, peak = 0.02) {
    const begin = Math.round(start * rate);
    let low = 0;
    for (let i = begin; i < data.length && i - begin < length * rate; i++) {
      const t = (i - begin) / (length * rate);
      low += brightness * (noise() - low);
      data[i] += gain * low * (t < peak ? t / peak : ((1 - t) / (1 - peak)) ** 2);
    }
  }
  if (bed) {
    // One table for all voices keeps the first interaction lightweight.
    const sine = new Float32Array(4096);
    for (let i = 0; i < sine.length; i++) sine[i] = Math.sin(i * tau / sine.length);
    let air = 0;
    for (let i = 0; i < data.length; i++) {
      const t = i / rate;
      air += (noise() - air) * 0.037;
      const phase = sine.length * t;
      const pulse = sine[(phase / duration) & 4095];
      // Integer cycles across the seam. The slight detuning produces a slow beat.
      data[i] = 0.072 * sine[(phase * 55) & 4095] + 0.05 * sine[(phase * (55 + 2 / duration)) & 4095] +
        0.038 * pulse * sine[(phase * 82.5) & 4095] + 0.13 * air * Math.min(1, t * 5, (duration - t) * 5);
    }
    for (let i = 0; i < 94; i++) rush((noise() + 1) * 7.96, 0.01 + noise() * 0.008, 0.07, 0.55);
    if (name === 'ambient') score(data, sine);
    return buffer;
  }
  if (name.startsWith('slash')) {
    const heavy = name === 'slashHeavy';
    rush(0, heavy ? 0.34 : 0.25, 0.78, heavy ? 0.13 : 0.26, 0.26);
    ring(0.04, heavy ? 138 : 180, 27, 0.24, -280);
  } else if (name === 'foot') {
    rush(0, 0.16, 0.64, 0.38);
    ring(0, 112, 30, 0.44, -160);
    rush(0.045, 0.11, 0.23, 0.65);
  } else if (name === 'armor' || name === 'guard') {
    const pitch = name === 'armor' ? 323 : 798;
    rush(0, 0.14, 0.47, 0.52);
    ring(0, pitch, 14, 0.35);
    ring(0, pitch * 1.72, 9, 0.16);
    ring(0.012, 127, 22, 0.33, -240);
  } else if (name === 'bone' || name === 'death') {
    for (let n = 0; n < (name === 'death' ? 10 : 3); n++) {
      const t = n * (name === 'death' ? 0.06 : 0.028) + (noise() + 1) * 0.009;
      rush(t, 0.08, 0.52 / (1 + n * 0.19), 0.68);
      ring(t, 630 + 245 * noise(), 44, 0.38 / (1 + n * 0.14), -340);
    }
    ring(0, 162, 22, 0.36, -260);
  } else if (themes[name]) {
    const notes = themes[name];
    if (name === 'chest') ring(0, 124, 20, 0.55, -70);
    if (name === 'parry') rush(0, 0.13, 0.54, 0.78);
    if (name === 'rage' || name === 'floor' || name === 'boss') rush(0, 1.3, 0.34, 0.055, 0.34);
    notes.forEach((pitch, i) => ring(i * (name === 'parry' ? 0.028 : 0.11), pitch,
      name === 'parry' ? 7 : 5, pitch < 300 ? 0.34 : 0.21));
  }
  for (let i = 0; i < data.length; i++) {
    data[i] = Math.tanh(data[i]) * Math.min(1, (data.length - i) / 512);
  }
  return buffer;
}
