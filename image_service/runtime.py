from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
import importlib.util
import os
import random
import textwrap
import time
from typing import Any

from PIL import Image, ImageDraw

from .config import Settings
from .schemas import GenerateImageRequest, WarmupRequest
from .style_prompts import STYLE_PREFIXES


class RuntimeValidationError(RuntimeError):
    """Raised when the selected runtime mode cannot be initialized safely."""


@dataclass
class RuntimeInfo:
    provider: str
    loaded_at: str | None = None
    warmup_done: bool = False
    model_loaded: bool = False
    startup_error: str | None = None


class BaseImageRuntime:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.info = RuntimeInfo(provider=self.provider_name)

    @property
    def provider_name(self) -> str:
        raise NotImplementedError

    def load(self) -> None:
        raise NotImplementedError

    def warmup(self, request: WarmupRequest) -> dict[str, Any]:
        raise NotImplementedError

    def generate_image(self, request: GenerateImageRequest) -> dict[str, Any]:
        raise NotImplementedError

    def models(self) -> list[dict[str, Any]]:
        weights_policy = inspect_kandinsky_weights(self.settings) if self.settings.provider_mode == "kandinsky5" else resolve_weights_policy(self.settings)
        return [
            {
                "id": self.provider_name,
                "loaded": self.info.model_loaded,
                "device": self.settings.device,
                "mode": self.settings.provider_mode,
                "startupError": self.info.startup_error,
                "weightsPolicy": weights_policy,
            }
        ]


def _module_available(module_name: str) -> bool:
    return importlib.util.find_spec(module_name) is not None


def _resolve_model_config_path(model_config: str) -> Path:
    candidate = Path(model_config)
    if candidate.exists():
        return candidate.resolve()
    return candidate


def _manifest_path(settings: Settings) -> Path:
    return (settings.cache_dir / "preload-manifest.json").resolve()


def inspect_kandinsky_weights(settings: Settings) -> dict[str, Any]:
    policy = resolve_weights_policy(settings)
    manifest_path = _manifest_path(settings)
    manifest_exists = manifest_path.exists()
    manifest_ok = False
    manifest_dry_run = None
    manifest_provider_mode = None
    manifest_error = None
    marker_files: list[str] = []
    if manifest_exists:
        try:
            import json
            payload = json.loads(manifest_path.read_text(encoding="utf-8"))
            manifest_ok = bool(payload.get("ok"))
            manifest_dry_run = payload.get("dryRun")
            manifest_provider_mode = payload.get("providerMode")
            manifest_error = payload.get("error")
        except Exception as exc:
            manifest_error = f"invalid preload manifest: {exc}"

    if settings.cache_dir.exists():
        for path in settings.cache_dir.rglob('*'):
            if path.is_file() and path.name != 'preload-manifest.json':
                marker_files.append(str(path))
                if len(marker_files) >= 10:
                    break

    weights_present = manifest_exists and manifest_ok and manifest_dry_run is False and len(marker_files) > 0
    return {
        **policy,
        "manifestPath": str(manifest_path),
        "manifestExists": manifest_exists,
        "manifestOk": manifest_ok,
        "manifestDryRun": manifest_dry_run,
        "manifestProviderMode": manifest_provider_mode,
        "manifestError": manifest_error,
        "markerFiles": marker_files,
        "weightsPresent": weights_present,
    }


def validate_kandinsky5_environment(settings: Settings) -> dict[str, Any]:
    """Validate that kandinsky5 mode has the minimum runtime prerequisites.

    Returns structured diagnostics for health/ready reporting.
    Raises RuntimeValidationError with a human-readable message on failure.
    """

    missing_modules: list[str] = []
    if not _module_available("torch"):
        missing_modules.append("torch")
    if not _module_available("kandinsky"):
        missing_modules.append("kandinsky")

    if missing_modules:
        raise RuntimeValidationError(
            "KANDINSKY_PROVIDER_MODE=kandinsky5 requires missing Python modules: "
            + ", ".join(missing_modules)
            + ". Install the real Kandinsky runtime dependencies and ensure PYTHONPATH includes the kandinsky package."
        )

    model_config_path = _resolve_model_config_path(settings.model_config)
    if not model_config_path.exists():
        raise RuntimeValidationError(
            "KANDINSKY_PROVIDER_MODE=kandinsky5 requires an existing model config file. "
            f"Configured KANDINSKY_MODEL_CONFIG='{settings.model_config}' was not found."
        )

    weights = inspect_kandinsky_weights(settings)
    if settings.offline_runtime and not weights["weightsPresent"]:
        raise RuntimeValidationError(
            "Kandinsky weights not found in offline cache directory: "
            f"{settings.cache_dir}. Run preload_kandinsky_weights before starting the service in offline mode."
        )

    return {
        "torchAvailable": True,
        "kandinskyAvailable": True,
        "modelConfigPath": str(model_config_path),
        "device": settings.device,
        "offload": settings.offload,
        **weights,
    }




def _expected_hf_home(settings: Settings) -> Path:
    return (settings.cache_dir / "hf").resolve()




def describe_weights_mode(settings: Settings) -> str:
    if settings.weights_mode == "external-cache":
        return "external-cache mode: runtime expects prepared weights in the configured external cache directory"
    return "baked mode: runtime expects weights to be baked into the image cache path"

def resolve_weights_policy(settings: Settings) -> dict[str, Any]:
    mode = settings.weights_mode
    expected_cache_dir = settings.cache_dir.resolve()
    expected_hf_home = settings.hf_home.resolve()
    external_cache = mode == "external-cache"
    return {
        "weightsMode": mode,
        "modeDescription": describe_weights_mode(settings),
        "cacheDir": str(expected_cache_dir),
        "hfHome": str(expected_hf_home),
        "offlineRuntime": settings.offline_runtime,
        "preloadOnBuild": settings.preload_on_build,
        "expectsEmbeddedWeights": mode == "baked",
        "expectsExternalCache": external_cache,
        "requiresPreparedCache": external_cache or settings.offline_runtime,
        "cacheDirExists": expected_cache_dir.exists(),
        "hfHomeExists": expected_hf_home.exists(),
    }

def preload_kandinsky_weights(settings: Settings, *, preload_mode: str = "manual", dry_run: bool = False) -> dict[str, Any]:
    """Prepare the configured cache directory for Kandinsky runtime usage.

    In `mock` mode this creates a lightweight cache marker that allows us to
    verify cache wiring without GPU dependencies. In `kandinsky5` mode the
    function validates the runtime and, unless `dry_run=True`, instantiates the
    T2I pipeline so the underlying libraries can populate the cache directory.
    """

    settings.cache_dir.mkdir(parents=True, exist_ok=True)
    settings.hf_home.mkdir(parents=True, exist_ok=True)
    os.environ["HF_HOME"] = str(settings.hf_home)

    if settings.provider_mode == "mock":
        marker_dir = settings.cache_dir / "mock-preload"
        marker_dir.mkdir(parents=True, exist_ok=True)
        marker_file = marker_dir / "ready.txt"
        marker_file.write_text(
            f"mock preload ready\nmode={preload_mode}\nweightsMode={settings.weights_mode}\n",
            encoding="utf-8",
        )
        return {
            "ok": True,
            "provider": "kandinsky-mock",
            "providerMode": settings.provider_mode,
            "weightsPolicy": resolve_weights_policy(settings),
            "preloadMode": preload_mode,
            "dryRun": dry_run,
            "downloaded": False,
            "notes": ["mock runtime does not download real weights"],
            "artifacts": [str(marker_file)],
        }

    if settings.provider_mode != "kandinsky5":
        raise RuntimeValidationError(
            f"Unsupported provider mode for preload: {settings.provider_mode}"
        )

    validation = validate_kandinsky5_environment(settings)
    if dry_run:
        return {
            "ok": True,
            "provider": "kandinsky-5-t2i-lite",
            "providerMode": settings.provider_mode,
            "weightsPolicy": resolve_weights_policy(settings),
            "preloadMode": preload_mode,
            "dryRun": True,
            "downloaded": False,
            "notes": ["dry-run validation passed; pipeline preload skipped"],
            "validation": validation,
            "artifacts": [],
        }

    import torch  # type: ignore
    from kandinsky import get_T2I_pipeline  # type: ignore

    device_map = {
        "dit": torch.device(settings.device),
        "vae": torch.device(settings.device),
        "text_embedder": torch.device(settings.device),
    }
    kwargs: dict[str, Any] = {
        "device_map": device_map,
        "conf_path": settings.model_config,
    }
    if settings.offload:
        kwargs["offload"] = True

    pipe = get_T2I_pipeline(**kwargs)
    del pipe

    return {
        "ok": True,
        "provider": "kandinsky-5-t2i-lite",
        "providerMode": settings.provider_mode,
        "weightsPolicy": resolve_weights_policy(settings),
        "preloadMode": preload_mode,
        "dryRun": False,
        "downloaded": True,
        "notes": ["pipeline instantiated successfully; runtime cache should now be populated"],
        "validation": validation,
        "artifacts": [str(settings.cache_dir), str(settings.hf_home)],
    }


class MockKandinskyRuntime(BaseImageRuntime):
    @property
    def provider_name(self) -> str:
        return "kandinsky-mock"

    def load(self) -> None:
        self.settings.output_dir.mkdir(parents=True, exist_ok=True)
        self.settings.cache_dir.mkdir(parents=True, exist_ok=True)
        self.settings.hf_home.mkdir(parents=True, exist_ok=True)
        self.info.model_loaded = True
        self.info.loaded_at = datetime.now(timezone.utc).isoformat()
        self.info.startup_error = None

    def warmup(self, request: WarmupRequest) -> dict[str, Any]:
        started = time.perf_counter()
        out_dir = self.settings.output_dir / "warmup"
        out_dir.mkdir(parents=True, exist_ok=True)
        img_path = out_dir / f"warmup-{request.width}x{request.height}.png"
        self._render_placeholder(
            img_path,
            request.width,
            request.height,
            "Warmup image",
            "Kandinsky mock runtime",
        )
        self.info.warmup_done = True
        return {
            "ok": True,
            "warmed": True,
            "durationMs": int((time.perf_counter() - started) * 1000),
        }

    def generate_image(self, request: GenerateImageRequest) -> dict[str, Any]:
        started = time.perf_counter()
        out_dir = self.settings.output_dir / request.jobId
        out_dir.mkdir(parents=True, exist_ok=True)
        ext = "png" if request.outputFormat == "png" else "jpg"
        out_path = out_dir / f"slide-{request.slideIndex:02d}.{ext}"
        style_prefix = STYLE_PREFIXES.get(request.styleMode, "")
        prompt_text = f"{style_prefix}\n\n{request.prompt}"
        self._render_placeholder(
            out_path,
            request.width,
            request.height,
            prompt_text,
            f"job={request.jobId} slide={request.slideIndex} user={request.userId}",
        )
        return {
            "provider": self.provider_name,
            "imagePath": str(out_path),
            "width": request.width,
            "height": request.height,
            "seed": request.seed if request.seed is not None else 42,
            "durationMs": int((time.perf_counter() - started) * 1000),
            "cacheHit": False,
            "meta": {
                "mode": "mock",
                "device": self.settings.device,
                "modelConfig": self.settings.model_config,
            },
        }

    def _render_placeholder(self, out_path: Path, width: int, height: int, prompt: str, footer: str) -> None:
        bg = (244, 247, 252)
        accent = (43, 94, 155)
        img = Image.new("RGB", (width, height), bg)
        draw = ImageDraw.Draw(img)
        draw.rounded_rectangle((40, 40, width - 40, height - 40), radius=36, outline=accent, width=6)
        draw.text((70, 70), "Kandinsky Mock Service", fill=accent)
        draw.text((70, height - 70), footer, fill=(80, 80, 80))
        wrapped = textwrap.fill(prompt[:1000], width=max(28, width // 28))
        draw.multiline_text((70, 130), wrapped, fill=(20, 20, 20), spacing=6)
        img.save(out_path)


class Kandinsky5Runtime(BaseImageRuntime):
    def __init__(self, settings: Settings) -> None:
        super().__init__(settings)
        self.pipe: Any | None = None
        self.validation: dict[str, Any] | None = None

    @property
    def provider_name(self) -> str:
        return "kandinsky-5-t2i-lite"

    def load(self) -> None:
        self.validation = validate_kandinsky5_environment(self.settings)

        import torch  # type: ignore
        from kandinsky import get_T2I_pipeline  # type: ignore

        self.settings.output_dir.mkdir(parents=True, exist_ok=True)
        self.settings.cache_dir.mkdir(parents=True, exist_ok=True)
        self.settings.hf_home.mkdir(parents=True, exist_ok=True)
        device_map = {
            "dit": torch.device(self.settings.device),
            "vae": torch.device(self.settings.device),
            "text_embedder": torch.device(self.settings.device),
        }
        kwargs: dict[str, Any] = {
            "device_map": device_map,
            "conf_path": self.settings.model_config,
        }
        if self.settings.offload:
            kwargs["offload"] = True
        self.pipe = get_T2I_pipeline(**kwargs)
        self.info.model_loaded = True
        self.info.loaded_at = datetime.now(timezone.utc).isoformat()
        self.info.startup_error = None

    def warmup(self, request: WarmupRequest) -> dict[str, Any]:
        started = time.perf_counter()
        warmup_req = GenerateImageRequest(
            requestId="warmup",
            jobId="warmup",
            userId="system",
            slideIndex=0,
            prompt="Warmup request for kandinsky image service",
            styleMode="corporate_clean_illustration",
            width=request.width,
            height=request.height,
            seed=1,
            numSteps=4,
            outputFormat="png",
            returnMode="file",
        )
        self.generate_image(warmup_req)
        self.info.warmup_done = True
        return {
            "ok": True,
            "warmed": True,
            "durationMs": int((time.perf_counter() - started) * 1000),
        }

    def generate_image(self, request: GenerateImageRequest) -> dict[str, Any]:
        if self.pipe is None:
            raise RuntimeError("Kandinsky pipeline is not loaded")

        started = time.perf_counter()
        out_dir = self.settings.output_dir / request.jobId
        out_dir.mkdir(parents=True, exist_ok=True)
        ext = "png" if request.outputFormat == "png" else "jpg"
        out_path = out_dir / f"slide-{request.slideIndex:02d}.{ext}"
        seed = request.seed if request.seed is not None else random.randint(1, 2_000_000_000)

        call_kwargs: dict[str, Any] = {
            "seed": seed,
            "save_path": str(out_path),
            "text": request.prompt,
        }
        optional = {
            "width": request.width,
            "height": request.height,
            "negative_prompt": request.negativePrompt,
            "num_steps": request.numSteps,
        }
        for key, value in optional.items():
            if value is not None:
                call_kwargs[key] = value

        try:
            self.pipe(**call_kwargs)
        except TypeError:
            minimal_kwargs = {
                "seed": seed,
                "save_path": str(out_path),
                "text": request.prompt,
            }
            self.pipe(**minimal_kwargs)

        return {
            "provider": self.provider_name,
            "imagePath": str(out_path),
            "width": request.width,
            "height": request.height,
            "seed": seed,
            "durationMs": int((time.perf_counter() - started) * 1000),
            "cacheHit": False,
            "meta": {
                "mode": "kandinsky5",
                "device": self.settings.device,
                "modelConfig": self.settings.model_config,
                "negativePromptIgnored": request.negativePrompt is not None,
                "validation": self.validation or {},
            },
        }


def create_runtime(settings: Settings) -> BaseImageRuntime:
    mode = settings.provider_mode
    if mode == "mock":
        return MockKandinskyRuntime(settings)
    if mode == "kandinsky5":
        return Kandinsky5Runtime(settings)
    raise ValueError(f"Unsupported KANDINSKY_PROVIDER_MODE: {mode}")
