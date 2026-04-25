from __future__ import annotations

import os
import tempfile
import unittest
from pathlib import Path

from image_service.config import get_settings
from image_service.runtime import MockKandinskyRuntime, validate_kandinsky5_environment


class ImageServiceWeightsConfigTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_dir = tempfile.TemporaryDirectory()
        self.prev = {k: os.environ.get(k) for k in [
            "KANDINSKY_OUTPUT_DIR",
            "KANDINSKY_CACHE_DIR",
            "KANDINSKY_WEIGHTS_MODE",
            "KANDINSKY_PRELOAD_ON_BUILD",
            "KANDINSKY_OFFLINE_RUNTIME",
            "HF_HOME",
            "KANDINSKY_PROVIDER_MODE",
            "KANDINSKY_MODEL_CONFIG",
            "KANDINSKY_AUTO_WARMUP",
        ]}

    def tearDown(self) -> None:
        for key, value in self.prev.items():
            if value is None:
                os.environ.pop(key, None)
            else:
                os.environ[key] = value
        self.temp_dir.cleanup()

    def test_settings_expose_cache_and_weights_mode(self) -> None:
        base = Path(self.temp_dir.name)
        os.environ["KANDINSKY_OUTPUT_DIR"] = str(base / "out")
        os.environ["KANDINSKY_CACHE_DIR"] = str(base / "cache")
        os.environ["KANDINSKY_WEIGHTS_MODE"] = "external-cache"
        os.environ["KANDINSKY_PRELOAD_ON_BUILD"] = "true"
        os.environ["KANDINSKY_OFFLINE_RUNTIME"] = "false"
        os.environ["HF_HOME"] = str(base / "hf-home")

        settings = get_settings()
        self.assertEqual(settings.cache_dir, (base / "cache").resolve())
        self.assertEqual(settings.hf_home, (base / "hf-home").resolve())
        self.assertEqual(settings.weights_mode, "external-cache")
        self.assertTrue(settings.preload_on_build)
        self.assertFalse(settings.offline_runtime)

    def test_invalid_weights_mode_falls_back_to_baked(self) -> None:
        os.environ["KANDINSKY_WEIGHTS_MODE"] = "something-else"
        settings = get_settings()
        self.assertEqual(settings.weights_mode, "baked")

    def test_mock_runtime_creates_cache_dirs_from_settings(self) -> None:
        base = Path(self.temp_dir.name)
        os.environ["KANDINSKY_OUTPUT_DIR"] = str(base / "out")
        os.environ["KANDINSKY_CACHE_DIR"] = str(base / "cache")
        os.environ["HF_HOME"] = str(base / "hf-home")
        settings = get_settings()

        runtime = MockKandinskyRuntime(settings)
        runtime.load()

        self.assertTrue(settings.output_dir.exists())
        self.assertTrue(settings.cache_dir.exists())
        self.assertTrue(settings.hf_home.exists())

    def test_kandinsky_validation_reports_cache_paths(self) -> None:
        base = Path(self.temp_dir.name)
        cfg = base / "missing.yaml"
        os.environ["KANDINSKY_PROVIDER_MODE"] = "kandinsky5"
        os.environ["KANDINSKY_OUTPUT_DIR"] = str(base / "out")
        os.environ["KANDINSKY_CACHE_DIR"] = str(base / "cache")
        os.environ["HF_HOME"] = str(base / "hf-home")
        os.environ["KANDINSKY_MODEL_CONFIG"] = str(cfg)
        settings = get_settings()

        with self.assertRaises(Exception) as cm:
            validate_kandinsky5_environment(settings)
        self.assertIn("requires missing Python modules", str(cm.exception))


if __name__ == "__main__":
    unittest.main()
