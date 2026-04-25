from __future__ import annotations

from contextlib import asynccontextmanager
from datetime import datetime, timezone
from time import monotonic
from typing import Any

from fastapi import FastAPI, HTTPException
from fastapi.concurrency import run_in_threadpool

from .config import Settings, get_settings
from .runtime import BaseImageRuntime, create_runtime
from .schemas import (
    GenerateImageRequest,
    GenerateImageResponse,
    HealthResponse,
    ModelsResponse,
    ReadyResponse,
    StatsResponse,
    WarmupRequest,
    WarmupResponse,
)


class ServiceState:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.runtime: BaseImageRuntime | None = None
        self.ready = False
        self.warmup_done = False
        self.started_at = monotonic()
        self.requests_total = 0
        self.cache_hits = 0
        self.generation_count = 0
        self.last_warmup_at: str | None = None
        self.semaphore = None
        self.startup_error: str | None = None


def create_app() -> FastAPI:
    settings = get_settings()
    state = ServiceState(settings)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        from asyncio import Semaphore

        state.semaphore = Semaphore(settings.max_concurrency)
        try:
            runtime = create_runtime(settings)
            await run_in_threadpool(runtime.load)
            state.runtime = runtime
            state.ready = True
            state.startup_error = None
            if settings.auto_warmup:
                await run_in_threadpool(runtime.warmup, WarmupRequest(mode="startup", width=settings.warmup_width, height=settings.warmup_height))
                state.warmup_done = True
                state.last_warmup_at = datetime.now(timezone.utc).isoformat()
        except Exception as exc:  # pragma: no cover - surfaced by /readyz
            state.startup_error = str(exc)
            state.ready = False
            if state.runtime is not None:
                state.runtime.info.startup_error = state.startup_error
        yield

    app = FastAPI(title=settings.service_name, version="0.1.0", lifespan=lifespan)

    def _runtime() -> BaseImageRuntime:
        if state.runtime is None:
            raise HTTPException(status_code=503, detail="Image runtime is not initialized")
        return state.runtime

    @app.get("/healthz", response_model=HealthResponse)
    async def healthz() -> HealthResponse:
        return HealthResponse(
            ok=True,
            service=settings.service_name,
            providerMode=settings.provider_mode,
            ready=state.ready,
            startupError=state.startup_error,
        )

    @app.get("/readyz", response_model=ReadyResponse)
    async def readyz() -> ReadyResponse:
        return ReadyResponse(
            ok=state.ready,
            ready=state.ready,
            modelLoaded=bool(state.runtime and state.runtime.info.model_loaded),
            warmupDone=state.warmup_done,
            startupError=state.startup_error,
        )

    @app.get("/v1/images/models", response_model=ModelsResponse)
    async def models() -> ModelsResponse:
        runtime = _runtime()
        return ModelsResponse(ok=True, models=runtime.models())

    @app.get("/v1/images/stats", response_model=StatsResponse)
    async def stats() -> StatsResponse:
        return StatsResponse(
            ok=True,
            uptimeSec=int(monotonic() - state.started_at),
            requestsTotal=state.requests_total,
            cacheHits=state.cache_hits,
            generationCount=state.generation_count,
            lastWarmupAt=state.last_warmup_at,
        )

    @app.post("/v1/images/warmup", response_model=WarmupResponse)
    async def warmup(req: WarmupRequest) -> WarmupResponse:
        runtime = _runtime()
        assert state.semaphore is not None
        async with state.semaphore:
            result = await run_in_threadpool(runtime.warmup, req)
        state.warmup_done = True
        state.last_warmup_at = datetime.now(timezone.utc).isoformat()
        return WarmupResponse(**result)

    @app.post("/v1/images/generate", response_model=GenerateImageResponse)
    async def generate_image(req: GenerateImageRequest) -> GenerateImageResponse:
        runtime = _runtime()
        assert state.semaphore is not None
        state.requests_total += 1
        try:
            async with state.semaphore:
                result: dict[str, Any] = await run_in_threadpool(runtime.generate_image, req)
        except Exception as exc:
            raise HTTPException(status_code=500, detail={
                "ok": False,
                "error": "generation_failed",
                "message": str(exc),
                "details": {
                    "requestId": req.requestId,
                    "jobId": req.jobId,
                    "slideIndex": req.slideIndex,
                },
            }) from exc

        state.generation_count += 1
        if result.get("cacheHit"):
            state.cache_hits += 1

        return GenerateImageResponse(
            ok=True,
            requestId=req.requestId,
            jobId=req.jobId,
            slideIndex=req.slideIndex,
            **result,
        )

    return app
