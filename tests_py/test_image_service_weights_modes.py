from __future__ import annotations

import os
import tempfile
import unittest
from pathlib import Path

from image_service.config import get_settings
from image_service.runtime import resolve_weights_policy, describe_weights_mode


class ImageServiceWeightsModesTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_dir = tempfile.TemporaryDirectory()
        self.prev = {k: os.environ.get(k) for k in [
            "KANDINSKY_OUTPUT_DIR",
            "KANDINSKY_CACHE_DIR",
            "KANDINSKY_WEIGHTS_MODE",
            "KANDINSKY_PRELOAD_ON_BUILD",
            "KANDINSKY_OFFLINE_RUNTIME",
            "HF_HOME",
        ]}

    def tearDown(self) -> None:
        for key, value in self.prev.items():
            if value is None:
                os.environ.pop(key, None)
            else:
                os.environ[key] = value
        self.temp_dir.cleanup()

    def _settings(self, mode: str):
        base = Path(self.temp_dir.name)
        os.environ["KANDINSKY_OUTPUT_DIR"] = str(base / "out")
        os.environ["KANDINSKY_CACHE_DIR"] = str(base / f"cache-{mode}")
        os.environ["HF_HOME"] = str(base / f"cache-{mode}" / "hf")
        os.environ["KANDINSKY_WEIGHTS_MODE"] = mode
        return get_settings()

    def test_baked_policy_flags(self) -> None:
        settings = self._settings("baked")
        policy = resolve_weights_policy(settings)
        self.assertEqual(policy["weightsMode"], "baked")
        self.assertTrue(policy["expectsEmbeddedWeights"])
        self.assertFalse(policy["expectsExternalCache"])
        self.assertIn("baked mode", policy["modeDescription"])

    def test_external_cache_policy_flags(self) -> None:
        settings = self._settings("external-cache")
        policy = resolve_weights_policy(settings)
        self.assertEqual(policy["weightsMode"], "external-cache")
        self.assertFalse(policy["expectsEmbeddedWeights"])
        self.assertTrue(policy["expectsExternalCache"])
        self.assertTrue(policy["requiresPreparedCache"])
        self.assertIn("external-cache mode", describe_weights_mode(settings))

if __name__ == "__main__":
    unittest.main()
