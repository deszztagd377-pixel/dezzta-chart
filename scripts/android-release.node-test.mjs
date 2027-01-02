import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { publishAndroidPreviewRelease } from './publish-android-preview-release.mjs';
const repository = 'deszztagd377-pixel/dezzta-chart';
const token = 'test-token-value-never-logged';
const commitSha = 'a'.repeat(40);
const json = (value, status = 200) => new Response(JSON.stringify(value), { status });
test('publishes immutable preview APK and SHA-256 sidecar', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dezzta-release-'));
  try {
    const apkPath = join(dir, 'app-debug.apk');
    const bytes = Buffer.from('test-only-apk-binary');
    await writeFile(apkPath, bytes);
    const calls = [];
    const fetchImpl = async (url, options = {}) => {
      const parsed = new URL(url); calls.push({ parsed, options });
      if (parsed.pathname.endsWith('/releases/tags/android-preview-aaaaaaaaaaaa')) return json({ message: 'Not Found' }, 404);
      if (parsed.pathname.endsWith('/releases')) {
        const body = JSON.parse(options.body);
        assert.equal(body.prerelease, true);
        assert.equal(body.draft, false);
        assert.match(body.body, /FRONTEND ONLY/);
        return json({
          html_url: 'https://github.com/deszztagd377-pixel/dezzta-chart/releases/tag/android-preview-aaaaaaaaaaaa',
          upload_url: 'https://uploads.github.com/repos/owner/repo/releases/1/assets{?name,label}',
          prerelease: true, draft: false, assets: [],
        }, 201);
      }
      assert.ok(parsed.pathname.endsWith('/assets'));
      return json({ id: calls.length }, 201);
    };
    const result = await publishAndroidPreviewRelease({ repository, token, commitSha, apkPath, fetchImpl });
    const hash = createHash('sha256').update(bytes).digest('hex');
    assert.equal(result.sha256, hash);
    assert.equal(result.apkUrl, 'https://github.com/deszztagd377-pixel/dezzta-chart/releases/download/android-preview-aaaaaaaaaaaa/dezzta-chart.apk');
    const assets = calls.filter((call) => call.parsed.pathname.endsWith('/assets'));
    assert.equal(assets.length, 2);
    assert.deepEqual(Buffer.from(assets[0].options.body), bytes);
    assert.equal(Buffer.from(assets[1].options.body).toString(), hash + '  dezzta-chart.apk\n');
  } finally { await rm(dir, { recursive: true, force: true }); }
});
test('refuses to replace assets on an existing preview tag', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dezzta-release-'));
  try {
    const apkPath = join(dir, 'app-debug.apk');
    await writeFile(apkPath, Buffer.from('test'));
    let upload = false;
    const fetchImpl = async (url) => {
      if (String(url).includes('/releases/tags/')) return json({
        html_url: 'https://github.com/deszztagd377-pixel/dezzta-chart/releases/tag/android-preview-aaaaaaaaaaaa',
        upload_url: 'https://uploads.github.com/assets{?name,label}',
        prerelease: true, draft: false, assets: [{ name: 'dezzta-chart.apk' }],
      });
      upload = true; return json({});
    };
    await assert.rejects(publishAndroidPreviewRelease({ repository, token, commitSha, apkPath, fetchImpl }), /Immutable preview tag/);
    assert.equal(upload, false);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
test('rejects invalid repository, commit SHA and empty APK before network', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dezzta-release-'));
  try {
    const apkPath = join(dir, 'empty.apk');
    await writeFile(apkPath, Buffer.alloc(0));
    let called = false;
    const fetchImpl = async () => { called = true; return json({}); };
    await assert.rejects(publishAndroidPreviewRelease({ repository: 'bad', token, commitSha, apkPath, fetchImpl }), /GITHUB_REPOSITORY/);
    await assert.rejects(publishAndroidPreviewRelease({ repository, token, commitSha: 'bad', apkPath, fetchImpl }), /GITHUB_SHA/);
    await assert.rejects(publishAndroidPreviewRelease({ repository, token, commitSha, apkPath, fetchImpl }), /empty APK/);
    assert.equal(called, false);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('Android workflow uses valid expressions and opt-in release publication', async () => {
  const { readFile } = await import('node:fs/promises');
  const workflow = await readFile(new URL('../.github/workflows/android-apk.yml', import.meta.url), 'utf8');
  assert.match(workflow, /group: android-apk-\$\{\{ github\.ref \}\}/);
  assert.match(workflow, /permissions:\n  contents: read/);
  assert.match(workflow, /publish-preview-release:[\s\S]*?permissions:\n      contents: write/);
  assert.match(workflow, /needs: build-debug-apk/);
  assert.match(workflow, /gh run download "\$GITHUB_RUN_ID"/);
  assert.match(workflow, /GITHUB_REPOSITORY: \$\{\{ github\.repository \}\}/);
  assert.match(workflow, /GITHUB_TOKEN: \$\{\{ github\.token \}\}/);
  assert.match(workflow, /GITHUB_SHA: \$\{\{ github\.sha \}\}/);
  assert.match(workflow, /inputs\.publish_preview_release == true/);
  assert.doesNotMatch(workflow, /\$\{ github\./);
  assert.doesNotMatch(workflow.slice(0, workflow.indexOf("publish-preview-release:")), /contents: write/);
  for (const name of [
    "VITE_FIREBASE_API_KEY",
    "VITE_FIREBASE_AUTH_DOMAIN",
    "VITE_FIREBASE_PROJECT_ID",
    "VITE_FIREBASE_APP_ID",
    "VITE_HTTP_API_BASE_URL",
    "VITE_MARKET_DATA_API_BASE_URL",
    "VITE_BIQUOTE_API_BASE_URL",
  ]) {
    const binding = name + ": ${{ vars." + name + " }}";
    assert.ok(workflow.includes(binding), `Android build is missing public repository-variable binding: ${name}`);
  }
  for (const name of ["VITE_FIREBASE_API_KEY", "VITE_FIREBASE_AUTH_DOMAIN", "VITE_FIREBASE_PROJECT_ID", "VITE_FIREBASE_APP_ID"]) {
    const secretBinding = name + ": ${{ secrets." + name + " }}";
    assert.ok(!workflow.includes(secretBinding), `public Firebase client config must not be read from a secret binding: ${name}`);
  }
});
