import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const checker = fileURLToPath(new URL('./summarize-npm-audit.mjs', import.meta.url));

async function runAuditContent(content) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'dezzta-audit-check-'));
  try {
    const reportPath = path.join(root, 'audit.json');
    await writeFile(reportPath, content);
    return spawnSync(process.execPath, [checker, reportPath], {
      encoding: 'utf8'
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

async function runAudit(report) {
  return runAuditContent(JSON.stringify(report));
}

const cleanCounts = { total: 0, critical: 0, high: 0, moderate: 0, low: 0, info: 0 };

test('accepts a valid audit report with zero vulnerabilities', async () => {
  const result = await runAudit({
    metadata: { vulnerabilities: cleanCounts },
    vulnerabilities: {}
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Dependency audit passed/);
});

test('fails when any dependency vulnerability is reported', async () => {
  const result = await runAudit({
    metadata: { vulnerabilities: { ...cleanCounts, total: 1, high: 1 } },
    vulnerabilities: {
      example: {
        severity: 'high',
        isDirect: true,
        range: '<2.0.0',
        via: ['example-advisory'],
        fixAvailable: true
      }
    }
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /must be resolved/);
});

test('fails closed when the report has no valid vulnerability summary', async () => {
  const result = await runAudit({ metadata: {}, vulnerabilities: {} });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /no valid vulnerability summary/);
});

test('fails closed when the audit report contains malformed JSON', async () => {
  const result = await runAuditContent('{"metadata":{"vulnerabilities":');
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Unable to read npm audit report/);
});

test('fails closed when a severity count is not a non-negative integer', async () => {
  const result = await runAudit({
    metadata: { vulnerabilities: { ...cleanCounts, high: '0' } },
    vulnerabilities: {}
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /no valid vulnerability summary/);
});

test('fails closed when the vulnerabilities collection has the wrong shape', async () => {
  const result = await runAudit({
    metadata: { vulnerabilities: cleanCounts },
    vulnerabilities: []
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /invalid vulnerabilities collection/);
});

test('fails closed when metadata reports zero but vulnerability entries exist', async () => {
  const result = await runAudit({
    metadata: { vulnerabilities: cleanCounts },
    vulnerabilities: {
      example: { severity: 'high', isDirect: true, range: '<2.0.0', via: ['example-advisory'] }
    }
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /count mismatch/);
});

test('fails closed when severity totals do not match the entries', async () => {
  const result = await runAudit({
    metadata: { vulnerabilities: { ...cleanCounts, total: 1, low: 1 } },
    vulnerabilities: {
      example: { severity: 'high', isDirect: true, range: '<2.0.0', via: ['example-advisory'] }
    }
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /severity mismatch for high/);
});

test('fails closed when a vulnerability has an unknown severity', async () => {
  const result = await runAudit({
    metadata: { vulnerabilities: { ...cleanCounts, total: 1, low: 1 } },
    vulnerabilities: {
      example: { severity: 'urgent', isDirect: true, range: '<2.0.0', via: ['example-advisory'] }
    }
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /invalid vulnerability entry/);
});
test('fails closed when an individual vulnerability entry is malformed', async () => {
  const result = await runAudit({
    metadata: { vulnerabilities: { ...cleanCounts, total: 1, low: 1 } },
    vulnerabilities: { example: { via: 'not-an-array' } }
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /invalid vulnerability entry/);
});
