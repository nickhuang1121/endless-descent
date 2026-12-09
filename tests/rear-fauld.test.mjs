import assert from 'node:assert/strict';
import test from 'node:test';
import { loadRig, model, playDir, readSkin } from './helpers/knight-motion.mjs';

test('both rear fauld lames reuse the knight material and are rigidly skinned to Hips', async () => {
  const names = ['RearFauldUpper', 'RearFauldLower'];
  const high = readSkin(new URL('../knight-v3.glb', playDir)).model;
  for (const asset of [high, model]) {
    const body = asset.nodes.find(node => node.name === 'TP_KnightArmor');
    const bodyMaterial = asset.meshes[body.mesh].primitives[0].material;
    const panels = names.map(name => asset.nodes.find(node => node.name === name));
    assert.notEqual(panels[0]?.mesh, panels[1]?.mesh);
    for (const panel of panels) {
      assert.ok(panel);
      assert.equal(panel.skin, body.skin);
      assert.equal(asset.meshes[panel.mesh].primitives[0].material, bodyMaterial);
    }
  }
  const rig = await loadRig();
  for (const name of names) {
    const panel = rig.getObjectByName(name);
    assert.ok(panel?.isSkinnedMesh);
    const { skinIndex, skinWeight } = panel.geometry.attributes;
    assert.ok(skinWeight.count > 0);
    for (let i = 0; i < skinWeight.count; i++) {
      assert.equal(panel.skeleton.bones[skinIndex.getX(i)].name, 'Hips');
      assert.equal(skinWeight.getX(i), 1);
      assert.equal(skinWeight.getY(i) + skinWeight.getZ(i) + skinWeight.getW(i), 0);
    }
  }
});
