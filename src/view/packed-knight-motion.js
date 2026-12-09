import { AnimationClip, QuaternionKeyframeTrack, VectorKeyframeTrack } from './three.js';

// The game buffer uses shared time and pose streams, addressed in 32-bit
// words. A negative channel pointer references one repeated bind/pose tuple.
export function createKnightMotion(metadata, buffer, nodes) {
  if (metadata.version !== 1) throw new Error('Unsupported knight motion format');
  const values = new Float32Array(buffer);
  const addresses = new Int32Array(buffer);
  const records = new Map(metadata.clips.map(record => [record.name, record]));
  const bindings = metadata.channels.map(index => {
    if (index === -1) return { name: 'Hips.position', width: 3, Track: VectorKeyframeTrack };
    if (index === -2) return { name: 'V3SupportGrip.position', width: 3, Track: VectorKeyframeTrack };
    return { name: nodes[index].name + '.quaternion', width: 4, Track: QuaternionKeyframeTrack };
  });

  function clip(name) {
    const record = records.get(name);
    if (!record) throw new Error('Unknown knight motion ' + name);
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

  const catalog = [];
  const clipDurations = {};
  for (const { name: id, duration } of metadata.clips) {
    if (!id.includes('/')) continue;
    const [mode, name] = id.split('/');
    catalog.push({ id, mode, name });
    clipDurations[id] = duration;
  }
  return {
    clip, catalog, clipDurations,
    settings: {
      ...metadata.settings,
      attackSeconds: records.get('Attack').duration,
      comboSeconds: records.get('Combo').duration,
      finisherSeconds: records.get('Finisher').duration,
      rollSeconds: records.get('RollBackward').duration,
    },
  };
}

export async function readKnightMotion(parser) {
  const metadata = parser.json.extras?.knightMotion;
  if (!metadata) return null;
  const data = await parser.getDependency('bufferView', metadata.bufferView);
  return createKnightMotion(metadata, data, parser.json.nodes);
}
