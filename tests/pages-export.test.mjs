import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { metadata } from './helpers/knight-motion.mjs';

test('Pages export ships playable skins and the declared shared runtime banks', t => {
  const output = mkdtempSync(join(tmpdir(), 'endless-descent-pages-'));
  t.after(() => rmSync(output, { recursive: true, force: true }));
  const exporter = fileURLToPath(new URL('../scripts/export-pages.py', import.meta.url));
  execFileSync('python3', [exporter, output]);
  for (const entry of ['index.html', 'style.css', 'src/main.js', 'vendor/three.module.min.js']) {
    assert.ok(existsSync(join(output, entry)), entry);
  }
  const index = readFileSync(join(output, 'index.html'), 'utf8');
  const bookmark = readFileSync(join(output, 'playtest/index.html'), 'utf8');
  assert.match(bookmark, /http-equiv="refresh" content="0; url=\.\.\/\?v=[a-f0-9]+"/);
  assert.doesNotMatch(bookmark, /<canvas|<script|id="start"/);
  assert.match(index, /id="clear-progress"/);
  assert.match(index, /import\('\.\/playtest\/src\/main\.js\?v=[a-f0-9]+'\)/);
  for (const [, path] of index.matchAll(/href="\.\/(playtest\/[^"?]+)/g)) {
    assert.ok(existsSync(join(output, path)), path);
  }
  assert.match(index, /id="start"/);
  assert.doesNotMatch(index, /id="preview-board"/);
  for (const entry of ['style.css', 'src/main.js', 'vendor/three.module.min.js']) {
    assert.ok(existsSync(join(output, 'playtest', entry)), entry);
  }
  const source = fileURLToPath(new URL('../playtest/assets/', import.meta.url));
  assert.deepEqual(readdirSync(join(output, 'playtest/assets')).sort(), readdirSync(source).sort());
  for (const directory of ['scripts', 'tests', 'docs']) assert.ok(!existsSync(join(output, directory)));
  assert.deepEqual(readdirSync(join(output, 'assets')), ['play']);
  const expected = ['v3.glb', 'v3.glb.gz', 'remnant.glb', 'remnant.glb.gz', 'motion.json', metadata.core.uri, metadata.core.uri + '.gz',
    ...metadata.banks.map(bank => bank.uri)];
  assert.deepEqual(readdirSync(join(output, 'assets/play')).sort(), expected.sort());
});
