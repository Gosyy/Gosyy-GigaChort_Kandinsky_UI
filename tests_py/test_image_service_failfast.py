from __future__ import annotations

import os
import tempfile
import unittest
from pathlib import Path

from fastapi.testclient import TestClient


class ImageServiceFailFastTestCase(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_dir = tempfile.TemporaryDirectory()
        self.prev = {k: os.environ.get(k) for k in [
            "KANDINSKY_PROVIDER_MODE",
            "KANDINSKY_OUTPUT_DIR",
            "KANDINSKY_CACHE_DIR",
            "HF_HOME",
            "KANDINSKY_AUTO_WARMUP",
            "KANDINSKY_MODEL_CONFIG",
        ]}

    def tearDown(self) -> None:
        for key, value in self.prev.items():
            if value is None:
                os.environ.pop(key, None)
            else:
                os.environ[key] = value
        self.temp_dir.cleanup()

    def test_mock_mode_has_no_startup_error(self) -> None:
        base = Path(self.temp_dir.name)
        os.environ["KANDINSKY_PROVIDER_MODE"] = "mock"
        os.environ["KANDINSKY_OUTPUT_DIR"] = str(base / "out")
        os.environ["KANDINSKY_CACHE_DIR"] = str(base / "cache")
        os.environ["HF_HOME"] = str(base / "cache" / "hf")
        os.environ["KANDINSKY_AUTO_WARMUP"] = "false"
        from image_service.app import create_app

        client = TestClient(create_app())
        with client:
            health = client.get("/healthz").json()
            ready = client.get("/readyz").json()
            self.assertTrue(health["ready"])
            self.assertIsNone(health["startupError"])
            self.assertTrue(ready["ready"])
            self.assertIsNone(ready["startupError"])

    def test_kandinsky5_without_runtime_dependencies_reports_clear_error(self) -> None:
        base = Path(self.temp_dir.name)
        os.environ["KANDINSKY_PROVIDER_MODE"] = "kandinsky5"
        os.environ["KANDINSKY_OUTPUT_DIR"] = str(base / "out")
        os.environ["KANDINSKY_CACHE_DIR"] = str(base / "cache")
        os.environ["HF_HOME"] = str(base / "cache" / "hf")
        os.environ["KANDINSKY_AUTO_WARMUP"] = "false"
        os.environ["KANDINSKY_MODEL_CONFIG"] = str(base / "missing-config.yaml")
        from image_service.app import create_app

        client = TestClient(create_app())
        with client:
            health = client.get("/healthz")
            ready = client.get("/readyz")
            self.assertEqual(health.status_code, 200)
            self.assertEqual(ready.status_code, 200)
            health_data = health.json()
            ready_data = ready.json()
            self.assertFalse(health_data["ready"])
            self.assertFalse(ready_data["ready"])
            self.assertIsNotNone(health_data["startupError"])
            self.assertIn("requires missing Python modules", health_data["startupError"])
            self.assertEqual(ready_data["startupError"], health_data["startupError"])


if __name__ == "__main__":
    unittest.main()
