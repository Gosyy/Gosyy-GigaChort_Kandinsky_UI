from __future__ import annotations

from pathlib import Path
import unittest


ROOT = Path(__file__).resolve().parents[1]


class ImageServiceRuntimeProfileTests(unittest.TestCase):
    def test_requirements_kandinsky_exists(self) -> None:
        req = ROOT / "image_service" / "requirements-kandinsky.txt"
        self.assertTrue(req.exists())
        text = req.read_text(encoding="utf-8")
        self.assertIn("transformers", text)
        self.assertIn("accelerate", text)

    def test_dockerfile_supports_runtime_profile(self) -> None:
        dockerfile = (ROOT / "image_service" / "Dockerfile").read_text(encoding="utf-8")
        self.assertIn("ARG KANDINSKY_RUNTIME_PROFILE=mock", dockerfile)
        self.assertIn("KANDINSKY_REPO_URL", dockerfile)
        self.assertIn("requirements-kandinsky.txt", dockerfile)
        self.assertIn("git clone", dockerfile)

    def test_readme_mentions_runtime_profile(self) -> None:
        readme = (ROOT / "image_service" / "README_RU.md").read_text(encoding="utf-8")
        self.assertIn("KANDINSKY_RUNTIME_PROFILE", readme)
        self.assertIn("requirements-kandinsky.txt", readme)
        self.assertIn("kandinskylab/kandinsky-5", readme)


if __name__ == "__main__":
    unittest.main()
