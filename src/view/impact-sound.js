function makeStrike(context) {
  const hz = context.sampleRate;
  const hit = context.createBuffer(1, Math.round(hz * 0.145), hz);
  const samples = hit.getChannelData(0);
  let filtered = 0;
  let random = 17;
  for (let i = 0; i < samples.length; i++) {
    const t = i / hz;
    random = (Math.imul(1664525, random) + 1013904223) >>> 0;
    const noise = random / 2147483648 - 1;
    filtered += (noise - filtered) * 0.17;
    const thud = Math.sin(t * Math.PI * 2 * 124) * Math.exp(-t * 51);
    const crack = (noise - filtered) * Math.exp(-t * 86);
    const ring = (Math.sin(t * 4913) + 0.44 * Math.sin(t * 8377)) * Math.exp(-t * 38);
    samples[i] = (thud * 0.58 + crack * 0.33 + ring * 0.15) * Math.min(1, t * 1800);
  }
  return hit;
}

export function createImpactSound() {
  let context, strike, resuming;
  function unlock(event) {
    if (!event.isTrusted || resuming || context?.state === 'running') return;
    const Audio = window.AudioContext ?? window.webkitAudioContext;
    if (!Audio) return;
    try {
      context ??= new Audio();
      resuming = context.resume().catch(() => {}).finally(() => { resuming = undefined; });
      strike ??= makeStrike(context);
    } catch { /* Audio can be unavailable while the page is suspended. */ }
  }
  // Touch releases and keyboard presses can unlock audio on mobile Safari.
  for (const event of ['pointerup', 'touchend', 'keydown']) window.addEventListener(event, unlock);
  return {
    play() {
      if (!strike || context.state !== 'running') return;
      const source = context.createBufferSource();
      const volume = context.createGain();
      source.buffer = strike;
      volume.gain.value = 0.5;
      source.connect(volume).connect(context.destination);
      source.onended = () => { source.disconnect(); volume.disconnect(); };
      source.start();
    },
  };
}
