# Batch 277 — Trivy image scan evidence

Status: GREEN for the configured HIGH/CRITICAL image scan.

The workflow scanned `dezzta-chart-backend:ci` using Trivy with:
- Scan type: image
- Package types: OS and library
- Severity: HIGH, CRITICAL
- `ignore-unfixed: false`
- Exit code: 1 on findings

The report table showed zero findings for the Alpine 3.24.4 image and zero findings in the listed Python package metadata rows at the configured severities. The Trivy action and report-export step both completed successfully.

Scope limitation: this is not a statement that there are zero LOW or MEDIUM findings, nor does it certify future images without rerunning the scan.
