import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { combatMoves } from '../src/game/combat-moves.js';
import { readKnightAsset } from './helpers/knight-motion.mjs';

const playDir = new URL('../assets/play/', import.meta.url);

function readBank(uri) {
  const bytes = readFileSync(new URL(uri, playDir));
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

function restSkeleton({ model, bufferView }) {
  return {
    nodes: model.nodes.map(({ name, children, rotation, translation, scale, matrix }) =>
      ({ name, children, rotation, translation, scale, matrix })),
    skins: model.skins.map(({ inverseBindMatrices, ...skin }) => {
      const { bufferView: view, ...accessor } = model.accessors[inverseBindMatrices];
      return { ...skin, accessor, matrices: new Uint8Array(bufferView(view)) };
    }),
  };
}

function bytesOf(values) {
  return Buffer.from(values.buffer, values.byteOffset, values.byteLength);
}

for (const [variant, original] of [['legacy', 'knight.glb'], ['v3', 'knight-v3.glb']]) {
  test(variant + ' playable model preserves the source skeleton, catalog and all motion streams', async () => {
    const raw = readFileSync(new URL(variant + '.glb', playDir));
    const gzip = readFileSync(new URL(variant + '.glb.gz', playDir));
    assert.ok(gunzipSync(gzip).equals(raw), 'compressed and fallback models must match');
    const source = readKnightAsset(original);
    const requests = [];
    const split = readKnightAsset('play/' + variant + '.glb', async uri => {
      requests.push(uri);
      return readBank(uri);
    });
    assert.deepEqual(restSkeleton(split), restSkeleton(source));
    assert.deepEqual(split.motion.catalog, source.motion.catalog);
    assert.deepEqual(split.motion.clipDurations, source.motion.clipDurations);
    assert.deepEqual(split.motion.settings, source.motion.settings);

    // The animation controller reads gameplay aliases, directional attacks and returns synchronously.
    const settings = { ...source.motion.settings, clipDurations: source.motion.clipDurations };
    for (const [name, move] of Object.entries(combatMoves(settings))) {
      split.motion.clip(move.clip ?? name);
      if (move.back) split.motion.clip(move.back);
    }
    for (const { name } of source.metadata.clips.filter(c => !c.name.includes('/'))) split.motion.clip(name);
    assert.equal(requests.length, 0);

    for (const { name } of source.metadata.clips) {
      const expected = source.motion.clip(name);
      const actual = await split.motion.loadClip(name);
      assert.equal(actual.name, name);
      assert.equal(actual.duration, expected.duration, name);
      assert.equal(actual.tracks.length, expected.tracks.length, name);
      for (const [i, track] of actual.tracks.entries()) {
        const before = expected.tracks[i];
        const label = name + ' ' + before.name;
        assert.equal(track.name, before.name, label);
        assert.ok(bytesOf(track.times).equals(bytesOf(before.times)), label + ' key times');
        assert.ok(bytesOf(track.values).equals(bytesOf(before.values)), label + ' key values');
      }
    }
    assert.ok(split.metadata.banks.length > 0);
    assert.deepEqual(requests.sort(), split.metadata.banks.map(b => b.uri).sort());
  });
}

test('failed banks can be retried and cancelling one caller preserves a shared download', async () => {
  let read, attempts = 0;
  const { motion, metadata } = readKnightAsset('play/v3.glb', async uri => {
    attempts++;
    assert.equal(uri, bank.uri);
    return read();
  });
  const bank = metadata.banks.find(b => b.clips.length >= 2);
  const [first, second] = bank.clips.map(c => c.name);
  read = () => { throw new Error('offline'); };
  await assert.rejects(motion.loadClip(first), /offline/);
  read = () => new ArrayBuffer(4);
  await assert.rejects(motion.loadClip(first), /Incomplete/);

  let finish;
  const download = new Promise(resolve => { finish = resolve; });
  read = () => download;
  const controller = new AbortController();
  const cancelled = motion.loadClip(first, controller.signal);
  const retained = motion.loadClip(second);
  controller.abort();
  finish(readBank(bank.uri));
  await assert.rejects(cancelled, { name: 'AbortError' });
  assert.equal((await retained).name, second);
  assert.equal((await motion.loadClip(first)).name, first);
  assert.equal(attempts, 3, 'two failures followed by one shared, cached bank');
});
