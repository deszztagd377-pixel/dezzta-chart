from pathlib import Path
import re


def test_frontend_dependency_audit_runs_diagnostics_before_final_enforcement():
    workflow_path = (
        Path(__file__).resolve().parents[2]
        / ".github"
        / "workflows"
        / "ci.yml"
    )
    workflow = workflow_path.read_text(encoding="utf-8")

    audit_match = re.search(
        r"(?ms)^      - name: Audit frontend dependencies\n(?P<body>.*?)(?=^      - name:|\Z)",
        workflow,
    )
    enforcement_match = re.search(
        r"(?ms)^      - name: Enforce frontend dependency audit result\n(?P<body>.*?)(?=^      - name:|\Z)",
        workflow,
    )

    assert audit_match is not None
    assert enforcement_match is not None
    assert "id: frontend_dependency_audit" in audit_match.group("body")
    assert "continue-on-error: true" in audit_match.group("body")
    assert "run: npm audit --audit-level=high" in audit_match.group("body")

    enforcement = enforcement_match.group("body")
    assert "if: always()" in enforcement
    assert "steps.frontend_dependency_audit.outcome" in enforcement
    assert "exit 1" in enforcement
    assert "npm audit" in workflow
    assert workflow.index("Enforce frontend dependency audit result") > workflow.index(
        "Upload container vulnerability reports"
    )

    audit_position = workflow.index("Audit frontend dependencies")
    enforcement_position = workflow.index("Enforce frontend dependency audit result")
    independent_diagnostics = (
        "Run frontend unit tests",
        "Build frontend",
        "Run backend tests",
        "Scan backend container image",
    )
    for step_name in independent_diagnostics:
        assert step_name in workflow
        assert audit_position < workflow.index(step_name) < enforcement_position


def test_dependabot_tracks_container_base_image_updates():
    config_path = (
        Path(__file__).resolve().parents[2]
        / ".github"
        / "dependabot.yml"
    )
    config = config_path.read_text(encoding="utf-8")

    docker_match = re.search(
        r'(?ms)^  - package-ecosystem: "docker"\n(?P<body>.*?)(?=^  - package-ecosystem:|\Z)',
        config,
    )
    assert docker_match is not None
    docker_updates = docker_match.group("body")
    assert 'directory: "/backend"' in docker_updates
    assert 'interval: "weekly"' in docker_updates
    assert 'target-branch: "phase-2/market-data-foundation"' in docker_updates
    assert 'labels:\n      - "dependencies"' in docker_updates

    for ecosystem in ("npm", "pip", "docker", "github-actions"):
        assert f'package-ecosystem: "{ecosystem}"' in config


def test_critical_workflows_use_explicit_concurrency_policy():
    workflow_dir = (
        Path(__file__).resolve().parents[2]
        / ".github"
        / "workflows"
    )
    expected_policy = {
        # CI must replace a stale active run so the latest commit is tested promptly.
        "ci.yml": True,
        # These workflows preserve active work and rely on GitHub's single pending slot.
        "android-apk.yml": False,
        "codeql.yml": False,
        "oci-arm64-readiness.yml": False,
        "secret-history-audit.yml": False,
    }

    for workflow_name, cancel_in_progress in expected_policy.items():
        workflow = (workflow_dir / workflow_name).read_text(encoding="utf-8")
        assert "queue: max" not in workflow, workflow_name
        expected_value = str(cancel_in_progress).lower()
        assert re.search(
            rf"(?m)^  cancel-in-progress: {expected_value}$",
            workflow,
        ), workflow_name
