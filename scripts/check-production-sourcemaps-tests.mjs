import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const checker = fileURLToPath(new URL('./assert-no-production-sourcemaps.mjs', import.meta.url));

async function runCheck(files = {}, createDist = true) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'dezzta-build-check-'));
  try {
    if (createDist) {
      for (const [relativePath, content] of Object.entries(files)) {
        const target = path.join(root, 'dist', relativePath);
        await mkdir(path.dirname(target), { recursive: true });
        await writeFile(target, content);
      }
    }
    return spawnSync(process.execPath, [checker], {
      cwd: root,
      encoding: 'utf8'
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test('accepts a clean production output, including nested assets', async () => {
  const result = await runCheck({
    'index.html': '<html><script type="module" src="/assets/app.js"></script></html>',
    'assets/app.js': 'console.log("production");',
    'assets/app.css': 'body { margin: 0; }'
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /check passed/);
});

test('rejects a source map file in a nested directory', async () => {
  const result = await runCheck({
    'assets/app.js': 'console.log("production");',
    'assets/nested/app.js.map': '{"version":3,"sources":[],"mappings":""}'
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Source map file: assets\/nested\/app\.js\.map/);
});

test('rejects JavaScript sourceMappingURL references', async () => {
  const result = await runCheck({
    'assets/app.js': 'console.log("production");\n//# sourceMappingURL=app.js.map'
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Source map reference: assets\/app\.js/);
});

test('rejects CSS sourceMappingURL references', async () => {
  const result = await runCheck({
    'assets/app.css': 'body { margin: 0; }\n/*# sourceMappingURL=app.css.map */'
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Source map reference: assets\/app\.css/);
});

test('fails closed when the production output directory is missing', async () => {
  const result = await runCheck({}, false);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /could not complete/);
});
