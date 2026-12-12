import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('SQLite lockfile sync workflow scopes repository write permission to its single job', async () => {
  const workflow = await readFile(new URL('../.github/workflows/sqlite-lock-sync.yml', import.meta.url), 'utf8');

  assert.match(workflow, /permissions:\n  contents: read/);
  assert.match(workflow, /sync-lockfile:[\s\S]*?permissions:\n      contents: write/);
  assert.doesNotMatch(workflow.slice(0, workflow.indexOf('jobs:')), /contents: write/);
  assert.match(workflow, /paths:\n      - package\.json/);
  assert.match(workflow, /git add package-lock\.json/);
  assert.match(workflow, /git push/);
});
