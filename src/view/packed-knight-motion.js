import { AnimationClip, QuaternionKeyframeTrack, VectorKeyframeTrack } from './three.js';
import { loadCompressedAsset } from './compressed-asset.js?v=native1';

const manifestUrl = new URL('../../assets/play/motion.json?v=native1', import.meta.url);
let sharedMotion;

// The game buffer uses shared time and pose streams, addressed in 32-bit
// words. A negative channel pointer references one repeated bind/pose tuple.
export function createKnightMotion(metadata, buffer, readBank) {
  if (metadata.version !== 1) throw new Error('Unsupported knight motion format');
  const records = new Map(metadata.clips.map(record => [record.name, record]));
  const bankFor = new Map();
  for (const bank of metadata.banks ?? []) {
    for (const record of bank.clips) {
      if (records.has(record.name)) throw new Error('Duplicate knight motion ' + record.name);
      records.set(record.name, record);
      bankFor.set(record.name, bank);
    }
  }
  const loaded = new Map();
  const pending = new Map();
  const bindings = metadata.channels.map(channel => {
    if (channel === -1) return { name: 'Hips.position', width: 3, Track: VectorKeyframeTrack };
    if (channel === -2) return { name: 'V3SupportGrip.position', width: 3, Track: VectorKeyframeTrack };
    if (typeof channel !== 'string') throw new Error('Invalid V3 rotation target');
    return { name: channel + '.quaternion', width: 4, Track: QuaternionKeyframeTrack };
  });

  function streams(bytes) {
    return { values: new Float32Array(bytes), addresses: new Int32Array(bytes) };
  }

  // An interrupted or stale Pages response must never enter the bank cache.
  function validate(bank, data) {
    for (const { frames, timeOffset, trackOffset } of bank.clips) {
      const { length } = data.values;
      if (timeOffset < 0 || timeOffset + frames > length ||
          trackOffset < 0 || trackOffset + bindings.length > length) {
        throw new Error('Incomplete knight motion bank ' + bank.uri);
      }
      for (let i = 0; i < bindings.length; i++) {
        const offset = data.addresses[trackOffset + i];
        const end = offset < 0 ? ~offset + bindings[i].width : offset + frames * bindings[i].width;
        if (end > length) throw new Error('Incomplete knight motion tracks in ' + bank.uri);
      }
    }
    return data;
  }

  const embedded = validate({ uri: metadata.core.uri, clips: metadata.clips }, streams(buffer));

  function clip(name) {
    const record = records.get(name);
    if (!record) throw new Error('Unknown knight motion ' + name);
    const bank = bankFor.get(name);
    const data = bank ? loaded.get(bank) : embedded;
    if (!data) throw new Error('Knight motion bank is not loaded: ' + bank.uri);
    const { values, addresses } = data;
    const { frames, duration, timeOffset, trackOffset } = record;
    const times = values.subarray(timeOffset, timeOffset + frames);
    const tracks = bindings.map(({ name, width, Track }, index) => {
      const offset = addresses[trackOffset + index];
      const length = frames * width;
      if (offset >= 0) return new Track(name, times, values.subarray(offset, offset + length));
      const constant = values.subarray(~offset, ~offset + width);
      const repeated = new Float32Array(length);
      for (let i = 0; i < length; i += width) repeated.set(constant, i);
      return new Track(name, times, repeated);
    });
    return new AnimationClip(name, duration, tracks);
  }

  async function loadClip(name, signal) {
    if (signal?.aborted) throw new DOMException('Preview canceled', 'AbortError');
    const bank = bankFor.get(name);
    if (bank && !loaded.has(bank)) {
      let request = pending.get(bank);
      if (!request) {
        // Concurrent selections in this bank share its download. Each caller
        // checks its own cancellation before decoding or installing a clip.
        request = readBank(bank.uri)
          .then(bytes => { loaded.set(bank, validate(bank, streams(bytes))); })
          .finally(() => pending.delete(bank));
        pending.set(bank, request);
      }
      await request;
      if (signal?.aborted) throw new DOMException('Preview canceled', 'AbortError');
    }
    return clip(name);
  }

  const catalog = [];
  const clipDurations = {};
  for (const id of metadata.catalog ?? records.keys()) {
    if (!id.includes('/')) continue;
    const [mode, name] = id.split('/');
    catalog.push({ id, mode, name });
    clipDurations[id] = records.get(id).duration;
  }
  return {
    clip, loadClip, catalog, clipDurations,
    restSha256: metadata.restSha256,
    jointNames: metadata.channels.filter(channel => typeof channel === 'string'),
    restJoints: metadata.restJoints,
    settings: {
      ...metadata.settings,
      attackSeconds: records.get('Attack').duration,
      comboSeconds: records.get('Combo').duration,
      finisherSeconds: records.get('Finisher').duration,
      rollSeconds: records.get('RollBackward').duration,
    },
  };
}

async function readMotion() {
  const response = await fetch(manifestUrl);
  if (!response.ok) throw new Error(`V3 motion library returned HTTP ${response.status}`);
  const metadata = await response.json();
  if (!metadata.restSha256 || !metadata.core?.uri) throw new Error('Incomplete V3 motion manifest');
  const readBank = async (uri) => {
    const response = await fetch(new URL(uri, manifestUrl));
    if (!response.ok) throw new Error(`Motion bank ${uri} returned HTTP ${response.status}`);
    return response.arrayBuffer();
  };
  return loadCompressedAsset(new URL(metadata.core.uri, manifestUrl),
    bytes => createKnightMotion(metadata, bytes, readBank));
}

export function loadV3Motion() {
  // All characters on the V3 master share these samples and pending downloads.
  // Each character still creates clips and a mixer on its own rig.
  sharedMotion ??= readMotion().catch(error => {
    sharedMotion = undefined;
    throw error;
  });
  return sharedMotion;
}
