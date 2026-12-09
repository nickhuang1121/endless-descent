import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { combatMoves, PLAYER_REACTIONS } from '../src/game/combat-moves.js';
import { bufferView, metadata, model, playDir, readBank, readKnightAsset } from './helpers/knight-motion.mjs';

test('V3 model and core gzip deliveries exactly match the raw files', () => {
  for (const file of ['v3.glb', metadata.core.uri]) {
    const raw = readFileSync(new URL(file, playDir));
    const gzip = readFileSync(new URL(file + '.gz', playDir));
    assert.ok(gunzipSync(gzip).equals(raw), file);
  }
  assert.equal(model.extras.knightMotion, undefined, 'motion belongs to the shared library');
  assert.ok(!model.animations?.length);
  assert.equal(metadata.restSha256, model.extras.v3Master.rest);
});

test('canonical inverse bind matrices are lossless, independent of skin or joint ordering', () => {
  const hash = createHash('sha256');
  const skin = model.skins[0];
  const accessor = model.accessors[skin.inverseBindMatrices];
  assert.deepEqual([accessor.type, accessor.componentType, accessor.count], ['MAT4', 5126, 65]);
  const matrices = bufferView(accessor.bufferView);
  const stride = model.bufferViews[accessor.bufferView].byteStride ?? 64;
  const records = skin.joints.map((node, i) => {
    const start = (accessor.byteOffset ?? 0) + i * stride;
    return [model.nodes[node].name, matrices.subarray(start, start + 64)];
  });
  records.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  for (const [name, matrix] of records) hash.update(name + '\n').update(matrix);
  assert.equal(hash.digest('hex'), '6ca5cdde7985a27e8faa3da55c9f7dbdc00e708c13dd3f0cfdf42c5bafcec49e');
});

test('the shared V3 bank preserves the approved catalog, timings and every original track', async () => {
  const sourceDir = new URL('../source/', playDir);
  const source = JSON.parse(readFileSync(new URL('v3-motion.json', sourceDir)));
  const bank = readFileSync(new URL(source.uri, sourceDir));
  // The packed source bank is extracted byte-for-byte from the approved V3 game model.
  assert.equal(createHash('sha256').update(bank).digest('hex'), '83b07dfb3206e3597abafd2958aee707edd72e8ba3bc7a2f744d98ee1113b38b');
  assert.deepEqual(metadata.channels, source.channels);
  assert.deepEqual(metadata.settings, source.settings);
  assert.equal(metadata.restSha256, source.restSha256);
  assert.deepEqual(metadata.restJoints, source.restJoints);
  const requests = [];
  const motion = readKnightAsset(async uri => {
    requests.push(uri);
    return readBank(uri);
  });
  const settings = { ...motion.settings, clipDurations: motion.clipDurations };
  const reactions = Object.values(PLAYER_REACTIONS);
  for (const [name, move] of Object.entries(combatMoves(settings))) {
    if (reactions.includes(move.clip)) continue;
    motion.clip(move.clip ?? name);
    if (move.back) motion.clip(move.back);
  }
  const aliases = ['Idle', 'WalkForward', 'WalkBackward', 'RunForward', 'Guard', 'Attack', 'Combo', 'Finisher', 'RollBackward'];
  for (const name of aliases) motion.clip(name);
  assert.equal(requests.length, 0);
  await Promise.all(reactions.map(name => motion.loadClip(name)));
  for (const name of reactions) assert.equal(motion.clip(name).name, name);
  assert.equal(motion.catalog.length, 471);
  const sourceNames = source.clips.map(clip => clip.name);
  assert.deepEqual([...aliases, ...motion.catalog.map(c => c.id)], sourceNames);
  for (const record of source.clips.filter(c => c.name.includes('/'))) {
    assert.equal(motion.clipDurations[record.name], record.duration);
  }

  // Independent digest from the approved V3 game conversion (source GLB SHA-256 1c62be87…).
  // Covers 480 actions, 32,160 tracks and 12,403 frames. It excludes meshes, packing and offsets.
  const hash = createHash('sha256');
  for (const id of [...aliases, ...motion.catalog.map(c => c.id)]) {
    const clip = await motion.loadClip(id);
    const times = clip.tracks[0].times;
    hash.update(JSON.stringify([clip.name, clip.duration, times.length]) + '\n').update(times);
    for (const track of clip.tracks) {
      assert.deepEqual(track.times, times, id);
      hash.update(track.name + '\n').update(track.values);
    }
  }
  assert.equal(hash.digest('hex'), 'dae0853e832e054f1179ba21667768c44879563189ae7f999874b2ce5f775998');
  assert.deepEqual(requests.sort(), metadata.banks.map(b => b.uri).sort());
});

test('failed banks can be retried and cancelling one caller preserves a shared download', async () => {
  let read, attempts = 0;
  const motion = readKnightAsset(async uri => {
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
