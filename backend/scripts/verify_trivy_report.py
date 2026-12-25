from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any


def inspect_report(report: Any, expected_artifact: str) -> list[tuple[str, str, str, str, str]]:
    if not isinstance(report, dict):
        raise ValueError("Trivy report root must be an object.")
    if report.get("ArtifactName") != expected_artifact:
        raise ValueError("Trivy report does not match the expected backend image.")
    results = report.get("Results")
    if not isinstance(results, list):
        raise ValueError("Trivy report has no valid Results array.")

    findings: list[tuple[str, str, str, str, str]] = []
    for result in results:
        if not isinstance(result, dict):
            raise ValueError("Trivy report contains an invalid result entry.")
        vulnerabilities = result.get("Vulnerabilities") or []
        if not isinstance(vulnerabilities, list):
            raise ValueError("Trivy vulnerability collection is invalid.")
        for vulnerability in vulnerabilities:
            if not isinstance(vulnerability, dict):
                raise ValueError("Trivy report contains an invalid vulnerability entry.")
            severity = vulnerability.get("Severity")
            if severity in {"HIGH", "CRITICAL"}:
                findings.append((
                    str(vulnerability.get("VulnerabilityID") or "unknown"),
                    str(vulnerability.get("PkgName") or "unknown"),
                    str(vulnerability.get("InstalledVersion") or "unknown"),
                    str(vulnerability.get("FixedVersion") or "unknown"),
                    str(severity),
                ))
    return findings


def verify_report_file(path: str | Path, expected_artifact: str) -> list[tuple[str, str, str, str, str]]:
    report_path = Path(path)
    if not report_path.is_file() or report_path.stat().st_size == 0:
        raise ValueError("Fresh Trivy report is missing or empty.")
    try:
        report = json.loads(report_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise ValueError(f"Fresh Trivy report is invalid: {type(exc).__name__}.") from exc
    return inspect_report(report, expected_artifact)


def main() -> int:
    parser = argparse.ArgumentParser(description="Fail closed on missing or vulnerable Trivy reports.")
    parser.add_argument("--report", required=True)
    parser.add_argument("--artifact", required=True)
    args = parser.parse_args()
    try:
        findings = verify_report_file(args.report, args.artifact)
    except ValueError as exc:
        print(f"::error::{exc}", file=sys.stderr)
        return 1
    if findings:
        for cve, package, installed, fixed, severity in findings:
            print(
                f"::error::{severity} container finding: {cve} "
                f"package={package} installed={installed} fixed={fixed}",
                file=sys.stderr,
            )
        return 1
    print("Fresh Trivy report contains no HIGH/CRITICAL OS or library vulnerabilities.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
