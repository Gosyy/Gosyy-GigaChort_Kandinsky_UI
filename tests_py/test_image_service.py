from __future__ import annotations

import os
import tempfile
import unittest
from pathlib import Path

from fastapi.testclient import TestClient


class ImageServiceTestCase(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_dir = tempfile.TemporaryDirectory()
        os.environ["KANDINSKY_PROVIDER_MODE"] = "mock"
        os.environ["KANDINSKY_OUTPUT_DIR"] = self.temp_dir.name
        os.environ["KANDINSKY_AUTO_WARMUP"] = "false"
        from image_service.app import create_app

        self.client = TestClient(create_app())

    def tearDown(self) -> None:
        self.temp_dir.cleanup()

    def test_health_and_ready(self) -> None:
        with self.client:
            health = self.client.get("/healthz")
            self.assertEqual(health.status_code, 200)
            self.assertTrue(health.json()["ok"])

            ready = self.client.get("/readyz")
            self.assertEqual(ready.status_code, 200)
            self.assertTrue(ready.json()["ready"])
            self.assertFalse(ready.json()["warmupDone"])

    def test_warmup_and_generate(self) -> None:
        with self.client:
            warmup = self.client.post("/v1/images/warmup", json={"mode": "manual", "width": 512, "height": 512})
            self.assertEqual(warmup.status_code, 200)
            self.assertTrue(warmup.json()["warmed"])

            payload = {
                "requestId": "req-test-1",
                "jobId": "job-test-1",
                "userId": "user-test-1",
                "slideIndex": 2,
                "prompt": "Маринованные комары в стеклянной банке",
                "negativePrompt": "text, watermark",
                "styleMode": "editorial_realistic",
                "width": 1280,
                "height": 768,
                "seed": 42,
                "numSteps": 20,
                "outputFormat": "png",
                "returnMode": "file"
            }
            response = self.client.post("/v1/images/generate", json=payload)
            self.assertEqual(response.status_code, 200)
            data = response.json()
            self.assertTrue(data["ok"])
            self.assertEqual(data["provider"], "kandinsky-mock")
            self.assertTrue(Path(data["imagePath"]).exists())

            stats = self.client.get("/v1/images/stats")
            self.assertEqual(stats.status_code, 200)
            self.assertEqual(stats.json()["generationCount"], 1)


if __name__ == "__main__":
    unittest.main()
