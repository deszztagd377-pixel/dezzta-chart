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
  console.error(`Unable to read npm audit report: ${error.message}`);
  process.exit(1);
}

const counts = report.metadata?.vulnerabilities;
if (!counts) {
  console.error('npm audit report has no vulnerability summary.');
  process.exit(1);
}

console.log(
  `Dependency audit: ${counts.total} total; ${counts.critical} critical; ${counts.high} high; ${counts.moderate} moderate; ${counts.low} low.`
);

for (const [name, item] of Object.entries(report.vulnerabilities ?? {})) {
  const via = (item.via ?? []).map((entry) =>
    typeof entry === 'string' ? entry : entry.name ?? entry.title ?? 'advisory'
  );
  const fix = item.fixAvailable === true
    ? 'available'
    : item.fixAvailable === false
      ? 'not available'
      : item.fixAvailable && typeof item.fixAvailable === 'object'
        ? `${item.fixAvailable.name ?? name}@${item.fixAvailable.version ?? 'unspecified'} (major change=${Boolean(item.fixAvailable.isSemVerMajor)})`
        : 'unknown';
  console.log(
    `- ${name}: severity=${item.severity}; direct=${item.isDirect}; range=${item.range}; fix=${fix}; via=${via.join(', ') || 'not specified'}`
  );
}
