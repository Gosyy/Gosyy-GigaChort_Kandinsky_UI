from __future__ import annotations

import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

from image_service.config import get_settings
from image_service.runtime import inspect_kandinsky_weights, validate_kandinsky5_environment, RuntimeValidationError


class ImageServiceMissingWeightsTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_dir = tempfile.TemporaryDirectory()
        self.base = Path(self.temp_dir.name)
        self.prev = {k: os.environ.get(k) for k in [
            "KANDINSKY_PROVIDER_MODE",
            "KANDINSKY_OUTPUT_DIR",
            "KANDINSKY_CACHE_DIR",
            "HF_HOME",
            "KANDINSKY_WEIGHTS_MODE",
            "KANDINSKY_OFFLINE_RUNTIME",
            "KANDINSKY_AUTO_WARMUP",
            "KANDINSKY_MODEL_CONFIG",
        ]}
        os.environ["KANDINSKY_PROVIDER_MODE"] = "kandinsky5"
        os.environ["KANDINSKY_OUTPUT_DIR"] = str(self.base / "out")
        os.environ["KANDINSKY_CACHE_DIR"] = str(self.base / "cache")
        os.environ["HF_HOME"] = str(self.base / "cache" / "hf")
        os.environ["KANDINSKY_WEIGHTS_MODE"] = "baked"
        os.environ["KANDINSKY_OFFLINE_RUNTIME"] = "true"
        os.environ["KANDINSKY_AUTO_WARMUP"] = "false"
        config_path = self.base / "config.yaml"
        config_path.write_text("model: test\n", encoding="utf-8")
        os.environ["KANDINSKY_MODEL_CONFIG"] = str(config_path)

    def tearDown(self) -> None:
        for key, value in self.prev.items():
            if value is None:
                os.environ.pop(key, None)
            else:
                os.environ[key] = value
        self.temp_dir.cleanup()

    def test_inspect_kandinsky_weights_reports_missing_cache(self) -> None:
        settings = get_settings()
        info = inspect_kandinsky_weights(settings)
        self.assertFalse(info["weightsPresent"])
        self.assertFalse(info["manifestExists"])
        self.assertEqual(info["weightsMode"], "baked")

    def test_validate_kandinsky5_environment_fails_when_weights_missing_in_offline_mode(self) -> None:
        settings = get_settings()
        with patch("image_service.runtime._module_available", return_value=True):
            with self.assertRaises(RuntimeValidationError) as ctx:
                validate_kandinsky5_environment(settings)
        self.assertIn("Kandinsky weights not found in offline cache directory", str(ctx.exception))

    def test_app_reports_missing_weights_via_health_and_ready(self) -> None:
        with patch("image_service.runtime._module_available", return_value=True):
            from image_service.app import create_app
            client = TestClient(create_app())
            with client:
                health = client.get("/healthz").json()
                ready = client.get("/readyz").json()
        self.assertFalse(health["ready"])
        self.assertFalse(ready["ready"])
        self.assertIn("Kandinsky weights not found in offline cache directory", health["startupError"])
        self.assertEqual(ready["startupError"], health["startupError"])


if __name__ == "__main__":
    unittest.main()
