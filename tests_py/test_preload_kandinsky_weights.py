from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from image_service.scripts.preload_kandinsky_weights import run_preload


class PreloadKandinskyWeightsTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_dir = tempfile.TemporaryDirectory()
        self.base = Path(self.temp_dir.name)
        self.prev = {k: os.environ.get(k) for k in [
            "KANDINSKY_PROVIDER_MODE",
            "KANDINSKY_OUTPUT_DIR",
            "KANDINSKY_CACHE_DIR",
            "HF_HOME",
            "KANDINSKY_WEIGHTS_MODE",
            "KANDINSKY_PRELOAD_ON_BUILD",
            "KANDINSKY_OFFLINE_RUNTIME",
            "KANDINSKY_MODEL_CONFIG",
        ]}
        os.environ["KANDINSKY_OUTPUT_DIR"] = str(self.base / "out")
        os.environ["KANDINSKY_CACHE_DIR"] = str(self.base / "cache")
        os.environ["HF_HOME"] = str(self.base / "hf")

    def tearDown(self) -> None:
        for key, value in self.prev.items():
            if value is None:
                os.environ.pop(key, None)
            else:
                os.environ[key] = value
        self.temp_dir.cleanup()

    def test_mock_preload_creates_manifest_and_marker(self) -> None:
        os.environ["KANDINSKY_PROVIDER_MODE"] = "mock"
        result = run_preload(preload_mode="manual", dry_run=False)
        self.assertTrue(result["ok"])
        self.assertEqual(result["providerMode"], "mock")
        manifest = self.base / "cache" / "preload-manifest.json"
        marker = self.base / "cache" / "mock-preload" / "ready.txt"
        self.assertTrue(manifest.exists())
        self.assertTrue(marker.exists())
        payload = json.loads(manifest.read_text(encoding="utf-8"))
        self.assertEqual(payload["providerMode"], "mock")
        self.assertFalse(payload["downloaded"])

    def test_kandinsky5_dry_run_without_runtime_fails_with_manifest(self) -> None:
        os.environ["KANDINSKY_PROVIDER_MODE"] = "kandinsky5"
        os.environ["KANDINSKY_MODEL_CONFIG"] = str(self.base / "missing-config.yaml")
        with self.assertRaises(Exception):
            run_preload(preload_mode="build", dry_run=True)
        manifest = self.base / "cache" / "preload-manifest.json"
        self.assertTrue(manifest.exists())
        payload = json.loads(manifest.read_text(encoding="utf-8"))
        self.assertFalse(payload["ok"])
        self.assertIn("error", payload)

    def test_cli_dry_run_outputs_json(self) -> None:
        os.environ["KANDINSKY_PROVIDER_MODE"] = "mock"
        proc = subprocess.run(
            [sys.executable, "-m", "image_service.scripts.preload_kandinsky_weights", "--mode", "build", "--dry-run"],
            cwd=Path(__file__).resolve().parents[1],
            capture_output=True,
            text=True,
            check=True,
        )
        data = json.loads(proc.stdout)
        self.assertTrue(data["ok"])
        self.assertEqual(data["preloadMode"], "build")
        self.assertTrue(data["dryRun"])


if __name__ == "__main__":
    unittest.main()
