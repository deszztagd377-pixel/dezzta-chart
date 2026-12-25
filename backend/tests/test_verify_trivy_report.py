import json

import pytest

from scripts.verify_trivy_report import inspect_report, verify_report_file


ARTIFACT = "dezzta-chart-backend:ci"


def test_accepts_matching_report_without_high_or_critical_findings():
    assert inspect_report({"ArtifactName": ARTIFACT, "Results": []}, ARTIFACT) == []
    assert inspect_report(
        {"ArtifactName": ARTIFACT, "Results": [{"Vulnerabilities": None}]},
        ARTIFACT,
    ) == []


@pytest.mark.parametrize("report", [None, [], "not-an-object"])
def test_rejects_invalid_report_root(report):
    with pytest.raises(ValueError, match="root"):
        inspect_report(report, ARTIFACT)


def test_rejects_wrong_artifact():
    with pytest.raises(ValueError, match="expected backend image"):
        inspect_report({"ArtifactName": "other:image", "Results": []}, ARTIFACT)


@pytest.mark.parametrize("results", [None, {}, "invalid", [None]])
def test_rejects_invalid_results(results):
    with pytest.raises(ValueError):
        inspect_report({"ArtifactName": ARTIFACT, "Results": results}, ARTIFACT)


def test_fails_on_high_and_critical_findings():
    report = {
        "ArtifactName": ARTIFACT,
        "Results": [{
            "Vulnerabilities": [
                {"Severity": "HIGH", "VulnerabilityID": "CVE-TEST-1", "PkgName": "pkg-a"},
                {"Severity": "CRITICAL", "VulnerabilityID": "CVE-TEST-2", "PkgName": "pkg-b"},
                {"Severity": "MEDIUM", "VulnerabilityID": "CVE-TEST-3", "PkgName": "pkg-c"},
            ],
        }],
    }
    findings = inspect_report(report, ARTIFACT)
    assert [finding[0] for finding in findings] == ["CVE-TEST-1", "CVE-TEST-2"]


def test_rejects_missing_malformed_and_empty_files(tmp_path):
    missing = tmp_path / "missing.json"
    with pytest.raises(ValueError, match="missing or empty"):
        verify_report_file(missing, ARTIFACT)

    empty = tmp_path / "empty.json"
    empty.write_text("", encoding="utf-8")
    with pytest.raises(ValueError, match="missing or empty"):
        verify_report_file(empty, ARTIFACT)

    malformed = tmp_path / "malformed.json"
    malformed.write_text("{", encoding="utf-8")
    with pytest.raises(ValueError, match="invalid"):
        verify_report_file(malformed, ARTIFACT)

    valid = tmp_path / "valid.json"
    valid.write_text(json.dumps({"ArtifactName": ARTIFACT, "Results": []}), encoding="utf-8")
    assert verify_report_file(valid, ARTIFACT) == []
