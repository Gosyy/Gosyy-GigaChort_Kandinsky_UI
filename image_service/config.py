from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
import os

_VALID_WEIGHTS_MODES = {"baked", "external-cache"}


def _env_bool(name: str, default: bool) -> bool:
    value = os.getenv(name)
    if value is None:
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


def _env_int(name: str, default: int) -> int:
    value = os.getenv(name)
    if value is None:
        return default
    return int(value)


def _env_str(name: str, default: str) -> str:
    value = os.getenv(name)
    if value is None:
        return default
    return value.strip()


@dataclass(frozen=True)
class Settings:
    service_name: str
    host: str
    port: int
    provider_mode: str
    output_dir: Path
    cache_dir: Path
    hf_home: Path
    weights_mode: str
    preload_on_build: bool
    offline_runtime: bool
    model_config: str
    device: str
    offload: bool
    auto_warmup: bool
    warmup_width: int
    warmup_height: int
    default_width: int
    default_height: int
    max_concurrency: int



def _normalize_weights_mode(value: str) -> str:
    normalized = value.strip().lower()
    if normalized not in _VALID_WEIGHTS_MODES:
        return "baked"
    return normalized



def get_settings() -> Settings:
    output_dir = Path(_env_str("KANDINSKY_OUTPUT_DIR", "./image_service_output")).resolve()
    cache_dir = Path(_env_str("KANDINSKY_CACHE_DIR", "/opt/kandinsky-cache")).resolve()
    hf_home = Path(_env_str("HF_HOME", str(cache_dir / "hf"))).resolve()
    return Settings(
        service_name=_env_str("KANDINSKY_SERVICE_NAME", "kandinsky-image-service"),
        host=_env_str("KANDINSKY_HOST", "0.0.0.0"),
        port=_env_int("KANDINSKY_PORT", 8000),
        provider_mode=_env_str("KANDINSKY_PROVIDER_MODE", "mock").lower(),
        output_dir=output_dir,
        cache_dir=cache_dir,
        hf_home=hf_home,
        weights_mode=_normalize_weights_mode(_env_str("KANDINSKY_WEIGHTS_MODE", "baked")),
        preload_on_build=_env_bool("KANDINSKY_PRELOAD_ON_BUILD", False),
        offline_runtime=_env_bool("KANDINSKY_OFFLINE_RUNTIME", True),
        model_config=_env_str("KANDINSKY_MODEL_CONFIG", "configs/k5_lite_t2i_sft_hd.yaml"),
        device=_env_str("KANDINSKY_DEVICE", "cuda:0"),
        offload=_env_bool("KANDINSKY_OFFLOAD", False),
        auto_warmup=_env_bool("KANDINSKY_AUTO_WARMUP", True),
        warmup_width=_env_int("KANDINSKY_WARMUP_WIDTH", 768),
        warmup_height=_env_int("KANDINSKY_WARMUP_HEIGHT", 768),
        default_width=_env_int("KANDINSKY_DEFAULT_WIDTH", 1280),
        default_height=_env_int("KANDINSKY_DEFAULT_HEIGHT", 768),
        max_concurrency=max(1, _env_int("KANDINSKY_MAX_CONCURRENCY", 2)),
    )
