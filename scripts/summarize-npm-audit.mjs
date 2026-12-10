import { readFile } from 'node:fs/promises';

const reportPath = process.argv[2];
if (!reportPath) {
  console.error('Usage: node scripts/summarize-npm-audit.mjs <audit-report.json>');
  process.exit(2);
}

let report;
try {
  report = JSON.parse(await readFile(reportPath, 'utf8'));
} catch (error) {
  console.error('Unable to read npm audit report: ' + error.message);
  process.exit(1);
}

const isRecord = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

if (!isRecord(report)) {
  console.error('npm audit report must be a JSON object.');
  process.exit(1);
}

const counts = report.metadata?.vulnerabilities;
const severityFields = ['critical', 'high', 'moderate', 'low', 'info'];
if (
  !isRecord(counts) ||
  !Number.isInteger(counts.total) ||
  counts.total < 0 ||
  severityFields.some((field) =>
    !Number.isInteger(counts[field]) || counts[field] < 0
  )
) {
  console.error('npm audit report has no valid vulnerability summary.');
  process.exit(1);
}

const vulnerabilities = report.vulnerabilities ?? {};
if (!isRecord(vulnerabilities)) {
  console.error('npm audit report has an invalid vulnerabilities collection.');
  process.exit(1);
}

const entries = Object.entries(vulnerabilities);
if (entries.length !== counts.total) {
  console.error(
    'npm audit report count mismatch: metadata reports ' + counts.total +
    ', but ' + entries.length + ' vulnerability entries were supplied.'
  );
  process.exit(1);
}

const observedSeverityCounts = Object.fromEntries(
  severityFields.map((field) => [field, 0])
);

for (const [name, item] of entries) {
  if (
    !isRecord(item) ||
    !severityFields.includes(item.severity) ||
    typeof item.isDirect !== 'boolean' ||
    typeof item.range !== 'string' ||
    (item.via !== undefined && !Array.isArray(item.via))
  ) {
    console.error('npm audit report contains an invalid vulnerability entry: ' + name + '.');
    process.exit(1);
  }

  observedSeverityCounts[item.severity] += 1;
}

for (const field of severityFields) {
  if (observedSeverityCounts[field] !== counts[field]) {
    console.error(
      'npm audit report severity mismatch for ' + field +
      ': metadata reports ' + counts[field] +
      ', but ' + observedSeverityCounts[field] + ' entries were supplied.'
    );
    process.exit(1);
  }
}

console.log(
  'Dependency audit: ' + counts.total + ' total; ' +
  counts.critical + ' critical; ' + counts.high + ' high; ' +
  counts.moderate + ' moderate; ' + counts.low + ' low; ' +
  counts.info + ' info.'
);

for (const [name, item] of entries) {
  const via = (item.via ?? []).map((entry) =>
    typeof entry === 'string' ? entry : entry.name ?? entry.title ?? 'advisory'
  );
  const fix = item.fixAvailable === true
    ? 'available'
    : item.fixAvailable === false
      ? 'not available'
      : item.fixAvailable && typeof item.fixAvailable === 'object'
        ? (item.fixAvailable.name ?? name) + '@' +
          (item.fixAvailable.version ?? 'unspecified') +
          ' (major change=' + Boolean(item.fixAvailable.isSemVerMajor) + ')'
        : 'unknown';
  console.log(
    '- ' + name + ': severity=' + item.severity +
    '; direct=' + item.isDirect +
    '; range=' + item.range +
    '; fix=' + fix +
    '; via=' + (via.join(', ') || 'not specified')
  );
}

if (counts.total > 0) {
  console.error(
    'Dependency audit failed: ' + counts.total +
    ' known vulnerability/vulnerabilities must be resolved before this CI check can pass.'
  );
  process.exit(1);
}

console.log('Dependency audit passed: no known vulnerabilities reported.');
