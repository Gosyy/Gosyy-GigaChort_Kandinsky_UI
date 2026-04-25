from __future__ import annotations

from typing import Any, Literal
from pydantic import BaseModel, Field

ImageStyleMode = Literal["editorial_realistic", "corporate_clean_illustration"]
OutputFormat = Literal["png", "jpeg"]
ReturnMode = Literal["file"]


class GenerateImageRequest(BaseModel):
    requestId: str = Field(min_length=1)
    jobId: str = Field(min_length=1)
    userId: str = Field(min_length=1)
    slideIndex: int = Field(ge=0)
    prompt: str = Field(min_length=1)
    negativePrompt: str | None = None
    styleMode: ImageStyleMode
    width: int = Field(default=1280, ge=256, le=2048)
    height: int = Field(default=768, ge=256, le=2048)
    seed: int | None = None
    numSteps: int = Field(default=100, ge=1, le=200)
    outputFormat: OutputFormat = "png"
    returnMode: ReturnMode = "file"


class GenerateImageResponse(BaseModel):
    ok: bool
    provider: str
    requestId: str
    jobId: str
    slideIndex: int
    imagePath: str | None = None
    width: int
    height: int
    seed: int | None = None
    durationMs: int
    cacheHit: bool = False
    meta: dict[str, Any] = Field(default_factory=dict)
    error: str | None = None
    message: str | None = None


class WarmupRequest(BaseModel):
    mode: Literal["startup", "manual"] = "manual"
    width: int = Field(default=768, ge=256, le=2048)
    height: int = Field(default=768, ge=256, le=2048)


class WarmupResponse(BaseModel):
    ok: bool
    warmed: bool
    durationMs: int
    message: str | None = None


class HealthResponse(BaseModel):
    ok: bool
    service: str
    providerMode: str
    ready: bool
    startupError: str | None = None


class ReadyResponse(BaseModel):
    ok: bool
    ready: bool
    modelLoaded: bool
    warmupDone: bool
    startupError: str | None = None


class ModelsResponse(BaseModel):
    ok: bool
    models: list[dict[str, Any]]


class StatsResponse(BaseModel):
    ok: bool
    uptimeSec: int
    requestsTotal: int
    cacheHits: int
    generationCount: int
    lastWarmupAt: str | None = None
