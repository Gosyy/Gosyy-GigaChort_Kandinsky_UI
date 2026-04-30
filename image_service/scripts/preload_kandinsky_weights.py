from __future__ import annotations

import argparse
import json
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

if __package__ in {None, ""}:  # pragma: no cover - script execution convenience
    sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from image_service.config import get_settings
from image_service.runtime import preload_kandinsky_weights


def _manifest_path(settings) -> Path:
    return settings.cache_dir / "preload-manifest.json"


def _write_manifest(path: Path, data: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")


def run_preload(*, preload_mode: str = "manual", dry_run: bool = False) -> dict[str, Any]:
    settings = get_settings()
    started = time.perf_counter()
    try:
        result = preload_kandinsky_weights(settings, preload_mode=preload_mode, dry_run=dry_run)
        result.setdefault("ok", True)
        result.setdefault("providerMode", settings.provider_mode)
        result.setdefault("weightsMode", settings.weights_mode)
        result.setdefault("cacheDir", str(settings.cache_dir))
        result.setdefault("hfHome", str(settings.hf_home))
        result.setdefault("generatedAt", datetime.now(timezone.utc).isoformat())
        result["durationMs"] = int((time.perf_counter() - started) * 1000)
        _write_manifest(_manifest_path(settings), result)
        return result
    except Exception as exc:
        error_payload = {
            "ok": False,
            "providerMode": settings.provider_mode,
            "weightsMode": settings.weights_mode,
            "cacheDir": str(settings.cache_dir),
            "hfHome": str(settings.hf_home),
            "generatedAt": datetime.now(timezone.utc).isoformat(),
            "preloadMode": preload_mode,
            "dryRun": dry_run,
            "error": str(exc),
            "durationMs": int((time.perf_counter() - started) * 1000),
        }
        _write_manifest(_manifest_path(settings), error_payload)
        raise


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Preload Kandinsky weights/cache into the configured cache directory.")
    parser.add_argument("--mode", dest="preload_mode", choices=["manual", "build", "startup"], default="manual")
    parser.add_argument("--dry-run", action="store_true", help="Validate and write a manifest without forcing real weight preload.")
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    result = run_preload(preload_mode=args.preload_mode, dry_run=args.dry_run)
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":  # pragma: no cover
    raise SystemExit(main())
