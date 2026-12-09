import { execFileSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

test('Pages bounds every asset texture, preserves aspect ratio and checks compressed twins', () => {
  execFileSync('python3', [fileURLToPath(new URL('./pages_textures.py', import.meta.url))],
    { env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } });
});
