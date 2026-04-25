#!/usr/bin/env python3
from __future__ import annotations

import argparse
from pathlib import Path
import subprocess
import sys
from typing import Iterable


ROOT = Path.cwd()

FOCUSED_TESTS = [
    "backend/tests/services/test_slides_service.py",
    "backend/tests/services/test_m13_structured_slide_blocks.py",
    "backend/tests/services/test_m14_source_grounding.py",
    "backend/tests/services/test_m15_deck_revision.py",
    "backend/tests/api/test_n1_presentation_retrieval_api.py",
    "backend/tests/api/test_n2_deck_revision_api.py",
    "backend/tests/integrations/test_n3_revision_persistence.py",
    "backend/tests/services/test_n4_revision_strategy.py",
    "backend/tests/smoke/test_n5_sample_deck_export.py",
    "backend/tests/api/test_n6_slides_api_schema_stabilization.py",
    "backend/tests/api/test_n7_slides_product_regression.py",
    "backend/tests/services/test_o1_plan_snapshot_serialization.py",
    "backend/tests/integrations/test_o1_plan_snapshot_persistence.py",
]

EXPECTED_FILES = [
    "N_REVIEW_TACTICS.md",
    "O_PHASE_ISSUE_PACK.md",
    "O_PHASE_ANTI_SCOPE_PROMPTS_REVISED.md",
    "backend/app/api/schemas/slides.py",
    "backend/app/api/routes/presentations.py",
    "backend/app/api/routes/revisions.py",
    "backend/app/services/slides_service/revision.py",
    "backend/app/services/slides_service/revision_strategy.py",
    "backend/app/services/slides_service/plan_snapshot.py",
    "backend/tests/api/test_n7_slides_product_regression.py",
    "backend/tests/services/test_o1_plan_snapshot_serialization.py",
    "backend/tests/integrations/test_o1_plan_snapshot_persistence.py",
]


def run(cmd: list[str], *, allow_fail: bool = False) -> int:
    print("\n" + "=" * 96)
    print("$ " + " ".join(cmd))
    print("=" * 96)
    completed = subprocess.run(cmd, cwd=ROOT, text=True)
    if completed.returncode != 0 and not allow_fail:
        print(f"\n[FAIL] command exited with {completed.returncode}: {' '.join(cmd)}")
        raise SystemExit(completed.returncode)
    if completed.returncode != 0:
        print(f"\n[WARN] command exited with {completed.returncode}: {' '.join(cmd)}")
    return completed.returncode


def capture(cmd: list[str], *, allow_fail: bool = False) -> str:
    completed = subprocess.run(cmd, cwd=ROOT, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    if completed.returncode != 0 and not allow_fail:
        print(completed.stdout)
        raise SystemExit(completed.returncode)
    return completed.stdout


def existing(paths: Iterable[str]) -> list[str]:
    return [path for path in paths if (ROOT / path).exists()]


def missing(paths: Iterable[str]) -> list[str]:
    return [path for path in paths if not (ROOT / path).exists()]


def audit_files() -> None:
    print("\n" + "=" * 96)
    print("FILE PRESENCE AUDIT")
    print("=" * 96)

    missing_files = missing(EXPECTED_FILES)
    present_files = existing(EXPECTED_FILES)

    print("\n[Present expected files]")
    for path in present_files:
        print(f"  OK  {path}")

    if missing_files:
        print("\n[Missing optional/phase-dependent expected files]")
        for path in missing_files:
            print(f"  --  {path}")

    suspicious_untracked = []
    untracked = capture(["git", "ls-files", "--others", "--exclude-standard"], allow_fail=True).splitlines()
    for path in untracked:
        lowered = path.lower()
        if "apply_" in lowered or "patch" in lowered:
            suspicious_untracked.append(path)

    if suspicious_untracked:
        print("\n[WARN] Suspicious untracked helper/temp files")
        for path in suspicious_untracked:
            print(f"  ??  {path}")
    else:
        print("\n[OK] No suspicious untracked helper/temp files detected.")


def audit_history() -> None:
    print("\n" + "=" * 96)
    print("GIT HISTORY AUDIT")
    print("=" * 96)

    print("[branch]", capture(["git", "branch", "--show-current"], allow_fail=True).strip())
    run(["git", "status", "--short"], allow_fail=True)
    run(["git", "log", "--oneline", "--decorate", "-30"], allow_fail=True)
    run(["git", "diff", "--check"], allow_fail=True)
    run(["git", "fsck", "--full"], allow_fail=True)

    log_text = capture(["git", "log", "--oneline", "--decorate", "--all", "-160"], allow_fail=True)
    required_markers = [
        "N7 verdict: ACCEPT",
        "N6 verdict: ACCEPT",
        "N5 verdict: ACCEPT",
        "N4 verdict: ACCEPT",
        "N3 verdict: ACCEPT",
        "N2 verdict: ACCEPT",
        "N1 verdict: ACCEPT",
    ]
    print("\n[Accepted marker scan]")
    for marker in required_markers:
        if marker in log_text:
            print(f"  OK  {marker}")
        else:
            print(f"  !!  missing in visible log: {marker}")


def audit_imports() -> None:
    print("\n" + "=" * 96)
    print("IMPORT / CONTRACT SMOKE AUDIT")
    print("=" * 96)

    code = '''
from backend.app.services.slides_service import build_presentation_plan
try:
    from backend.app.services.slides_service import serialize_presentation_plan, deserialize_presentation_plan
    plan = build_presentation_plan("Opening. Context. Analysis. Compare. Timeline. Data. Close.", min_slides=7, max_slides=7)
    payload = serialize_presentation_plan(plan)
    restored = deserialize_presentation_plan(payload)
    assert restored.target_slide_count == plan.target_slide_count
except ImportError:
    pass

from backend.app.api.schemas import SlidesTaskResultDataSchema
SlidesTaskResultDataSchema.model_validate({
    "task_type": "slides_generate",
    "outline": [{"title": "A", "bullets": ["B"]}],
    "artifact_ids": ["art_1"],
})
print("[OK] imports and schema smoke passed")
'''
    run([sys.executable, "-c", code])


def run_focused_tests() -> None:
    tests = existing(FOCUSED_TESTS)
    if not tests:
        print("[WARN] No focused tests found.")
        return

    print("\n" + "=" * 96)
    print("FOCUSED REGRESSION TESTS")
    print("=" * 96)
    print("\n".join(tests))
    run([sys.executable, "-m", "pytest", *tests, "-q"])


def run_full_tests() -> None:
    print("\n" + "=" * 96)
    print("FULL TEST SUITE")
    print("=" * 96)
    run([sys.executable, "-m", "pytest", "-q"])
    run([sys.executable, "-m", "compileall", "backend"])


def main() -> None:
    parser = argparse.ArgumentParser(description="Audit Knowledge_Work_Studio phase integrity.")
    parser.add_argument("--quick", action="store_true", help="Run file/history/import/focused checks, skip full pytest.")
    parser.add_argument("--full", action="store_true", help="Run full pytest and compileall after focused checks.")
    args = parser.parse_args()

    if not (ROOT / ".git").exists():
        raise SystemExit("FAIL: run this script from the repository root.")

    print(f"[INFO] repo root: {ROOT}")
    print(f"[INFO] python: {sys.executable}")

    audit_files()
    audit_history()
    audit_imports()
    run_focused_tests()

    if args.full or not args.quick:
        run_full_tests()

    print("\n" + "=" * 96)
    print("[AUDIT COMPLETE]")
    print("=" * 96)
    run(["git", "status", "--short"], allow_fail=True)
    print("\nIf all commands above passed, the current tree is internally consistent with the accepted regression contracts.")


if __name__ == "__main__":
    main()
