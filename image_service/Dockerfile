FROM python:3.10-slim-bookworm

ENV PYTHONDONTWRITEBYTECODE=1     PYTHONUNBUFFERED=1

ARG KANDINSKY_RUNTIME_PROFILE=mock
ARG KANDINSKY_REPO_URL=https://github.com/kandinskylab/kandinsky-5.git
ARG KANDINSKY_REPO_REF=main
ARG KANDINSKY_REPO_DIR=/opt/kandinsky-5
ARG KANDINSKY_CACHE_DIR=/opt/kandinsky-cache
ARG KANDINSKY_PRELOAD_ON_BUILD=false
ARG KANDINSKY_OFFLINE_RUNTIME=true

WORKDIR /srv/image-service

COPY image_service/requirements.txt /tmp/requirements.txt
COPY image_service/requirements-kandinsky.txt /tmp/requirements-kandinsky.txt
RUN pip install --upgrade pip && pip install --no-cache-dir -r /tmp/requirements.txt

# Optional structure for the real kandinsky5 runtime.
#
# In mock mode we deliberately keep the image light and do not pull the heavy GPU
# stack. In kandinsky5 mode we prepare the container for the official repo-based
# runtime described by kandinskylab/kandinsky-5 quickstart: clone the repo, install
# its requirements and expose the repo on PYTHONPATH.
RUN if [ "$KANDINSKY_RUNTIME_PROFILE" = "kandinsky5" ]; then       apt-get update && apt-get install -y --no-install-recommends git ca-certificates && rm -rf /var/lib/apt/lists/* &&       pip install --no-cache-dir -r /tmp/requirements-kandinsky.txt &&       git clone --depth 1 --branch "$KANDINSKY_REPO_REF" "$KANDINSKY_REPO_URL" "$KANDINSKY_REPO_DIR" &&       pip install --no-cache-dir -r "$KANDINSKY_REPO_DIR/requirements.txt";     fi

COPY image_service /srv/image-service/image_service

ENV PYTHONPATH=/srv/image-service:${KANDINSKY_REPO_DIR}
ENV KANDINSKY_REPO_DIR=${KANDINSKY_REPO_DIR}
ENV KANDINSKY_CACHE_DIR=${KANDINSKY_CACHE_DIR}
ENV HF_HOME=${KANDINSKY_CACHE_DIR}/hf
RUN mkdir -p "${KANDINSKY_CACHE_DIR}" "${HF_HOME}"

# During build-time preload we must allow online access to Hugging Face so the
# runtime can populate the local cache. Only after preload is complete do we
# switch the runtime into offline mode.
RUN if [ "$KANDINSKY_PRELOAD_ON_BUILD" = "true" ]; then       HF_HUB_OFFLINE=0 TRANSFORMERS_OFFLINE=0       KANDINSKY_OFFLINE_RUNTIME=false       python -m image_service.scripts.preload_kandinsky_weights --mode build;     fi

ENV KANDINSKY_OFFLINE_RUNTIME=${KANDINSKY_OFFLINE_RUNTIME}
ENV HF_HUB_OFFLINE=1
ENV TRANSFORMERS_OFFLINE=1
ENV KANDINSKY_HOST=0.0.0.0
ENV KANDINSKY_PORT=8091
EXPOSE 8091

CMD ["uvicorn", "image_service.app:create_app", "--factory", "--host", "0.0.0.0", "--port", "8091"]
