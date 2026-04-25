#!/usr/bin/env bash
# apply_m1_p0_stabilization.sh
# Применяет M1/P0-stabilization patch для проекта gigaglavk_kandinsky.
#
# Дефолтный путь проекта:
#   /home/editor/Загрузки/gigaglavk_kandinsky
#
# Использование:
#   bash apply_m1_p0_stabilization.sh
#   bash apply_m1_p0_stabilization.sh --patch /path/to/ollama_warmup_and_fix_plan_git.patch
#   bash apply_m1_p0_stabilization.sh --dry-run
#   bash apply_m1_p0_stabilization.sh --skip-tests
#   bash apply_m1_p0_stabilization.sh --skip-docker
#
# Важно:
#   1. Скрипт НЕ удаляет реальные .env и НЕ перевыпускает токены.
#   2. Скрипт НЕ отправляет git commit автоматически.
#   3. Перед применением делает backup текущего git diff/status в _patch_backups/.

set -Eeuo pipefail

PROJECT_DIR="/home/editor/Загрузки/gigaglavk_kandinsky"
PATCH_FILE=""
DRY_RUN=0
SKIP_TESTS=0
SKIP_DOCKER=0

usage() {
  cat <<'USAGE'
Использование:
  bash apply_m1_p0_stabilization.sh [options]

Options:
  --project PATH      Путь к проекту. По умолчанию: /home/editor/Загрузки/gigaglavk_kandinsky
  --patch PATH        Путь к ollama_warmup_and_fix_plan_git.patch
  --dry-run           Только проверить применимость patch, ничего не менять
  --skip-tests        Не запускать node/npm проверки
  --skip-docker       Не запускать docker compose build/up
  -h, --help          Показать помощь

Пример:
  bash apply_m1_p0_stabilization.sh \
    --patch /home/editor/Загрузки/ollama_warmup_and_fix_plan_git.patch
USAGE
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --project)
      PROJECT_DIR="${2:?Нет значения для --project}"
      shift 2
      ;;
    --patch)
      PATCH_FILE="${2:?Нет значения для --patch}"
      shift 2
      ;;
    --dry-run)
      DRY_RUN=1
      shift
      ;;
    --skip-tests)
      SKIP_TESTS=1
      shift
      ;;
    --skip-docker)
      SKIP_DOCKER=1
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "[FAIL] Неизвестный аргумент: $1"
      usage
      exit 2
      ;;
  esac
done

timestamp() {
  date +"%Y%m%d_%H%M%S"
}

log() {
  echo "[$(date +"%H:%M:%S")] $*"
}

fail() {
  echo
  echo "[FAIL] $*" >&2
  echo "[INFO] Лог смотри в: ${LOG_FILE:-не создан}" >&2
  exit 1
}

run() {
  log "+ $*"
  "$@"
}

# shellcheck disable=SC2155
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if [[ ! -d "$PROJECT_DIR" ]]; then
  fail "Каталог проекта не найден: $PROJECT_DIR"
fi

cd "$PROJECT_DIR"

BACKUP_DIR="$PROJECT_DIR/_patch_backups"
mkdir -p "$BACKUP_DIR"

LOG_FILE="$BACKUP_DIR/apply_m1_p0_$(timestamp).log"
exec > >(tee -a "$LOG_FILE") 2>&1

log "=== M1/P0 stabilization patch apply ==="
log "Project: $PROJECT_DIR"
log "Log:     $LOG_FILE"

if [[ -z "$PATCH_FILE" ]]; then
  # Автопоиск patch-файла в наиболее вероятных местах.
  CANDIDATES=(
    "$PROJECT_DIR/ollama_warmup_and_fix_plan_git.patch"
    "$PROJECT_DIR/../ollama_warmup_and_fix_plan_git.patch"
    "$SCRIPT_DIR/ollama_warmup_and_fix_plan_git.patch"
    "$HOME/Загрузки/ollama_warmup_and_fix_plan_git.patch"
    "$HOME/Downloads/ollama_warmup_and_fix_plan_git.patch"
  )

  for candidate in "${CANDIDATES[@]}"; do
    if [[ -f "$candidate" ]]; then
      PATCH_FILE="$candidate"
      break
    fi
  done
fi

if [[ -z "$PATCH_FILE" || ! -f "$PATCH_FILE" ]]; then
  fail "Patch-файл не найден. Передай его явно: --patch /home/editor/Загрузки/ollama_warmup_and_fix_plan_git.patch"
fi

log "Patch:   $PATCH_FILE"

if [[ ! -d ".git" ]]; then
  fail "Это не git-репозиторий или .git не найден: $PROJECT_DIR"
fi

if ! command -v git >/dev/null 2>&1; then
  fail "git не найден. Установи: sudo apt update && sudo apt install -y git"
fi

log "Проверяю текущую ветку и состояние git..."
run git rev-parse --show-toplevel
run git branch --show-current || true

STATUS_FILE="$BACKUP_DIR/git_status_before_$(timestamp).txt"
DIFF_FILE="$BACKUP_DIR/git_diff_before_$(timestamp).patch"

git status --short > "$STATUS_FILE"
git diff > "$DIFF_FILE" || true

if [[ -s "$STATUS_FILE" ]]; then
  log "[WARN] В рабочем дереве уже есть изменения."
  log "[WARN] Статус сохранён: $STATUS_FILE"
  log "[WARN] Diff сохранён:   $DIFF_FILE"
  cat "$STATUS_FILE"
else
  log "[OK] Рабочее дерево чистое."
fi

log "Проверяю, не применён ли patch уже..."
if git apply --reverse --check "$PATCH_FILE" >/dev/null 2>&1; then
  log "[WARN] Patch выглядит уже применённым."
  log "Показываю ключевые файлы:"
  git status --short || true
  exit 0
fi

log "Проверяю применимость patch через git apply --check..."
if ! git apply --check "$PATCH_FILE"; then
  log "[WARN] git apply --check не прошёл."
  log "[INFO] Пробую более мягкую проверку через patch --dry-run..."
  if command -v patch >/dev/null 2>&1; then
    if ! patch -p1 --dry-run < "$PATCH_FILE"; then
      fail "Patch не применим к текущему состоянию проекта. Вероятно, файлы изменились или patch уже частично применён."
    fi
  else
    fail "Patch не применим через git apply, а утилита patch не установлена."
  fi
fi

if [[ "$DRY_RUN" -eq 1 ]]; then
  log "[OK] Dry-run успешен. Patch применим. Изменения НЕ внесены."
  exit 0
fi

log "Применяю patch..."
if git apply "$PATCH_FILE"; then
  log "[OK] Patch применён через git apply."
else
  log "[WARN] git apply не смог применить patch, пробую patch -p1..."
  if command -v patch >/dev/null 2>&1; then
    patch -p1 < "$PATCH_FILE"
    log "[OK] Patch применён через patch -p1."
  else
    fail "Не удалось применить patch: git apply failed и утилита patch отсутствует."
  fi
fi

log "Показываю git status после применения:"
git status --short

log "Проверяю наличие ключевых файлов..."
REQUIRED_FILES=(
  "ollama-warmup.js"
  "FIX_PLAN.md"
  "server.js"
  "config.js"
  "docker-compose.yml"
  ".env.example"
  ".gitignore"
)

for f in "${REQUIRED_FILES[@]}"; do
  if [[ -e "$f" ]]; then
    log "[OK] $f"
  else
    fail "Ожидался файл после patch, но он не найден: $f"
  fi
done

if [[ "$SKIP_TESTS" -eq 0 ]]; then
  log "Запускаю Node syntax checks..."
  if command -v node >/dev/null 2>&1; then
    run node --check ollama-warmup.js
    run node --check server.js
    run node --check config.js
  else
    log "[WARN] node не найден на хосте. Пропускаю node --check."
  fi

  log "Проверяю package scripts..."
  if [[ -f "package.json" ]] && command -v npm >/dev/null 2>&1; then
    if npm run | grep -q "test:ollama-warmup"; then
      run npm run test:ollama-warmup
    else
      log "[WARN] npm script test:ollama-warmup не найден. Пропускаю."
    fi
  else
    log "[WARN] npm/package.json недоступны. Пропускаю npm checks."
  fi
else
  log "[SKIP] Tests пропущены по --skip-tests."
fi

if [[ "$SKIP_DOCKER" -eq 0 ]]; then
  if command -v docker >/dev/null 2>&1; then
    log "Проверяю docker compose config..."
    run docker compose config >/dev/null

    log "Пересобираю и запускаю контейнеры..."
    run docker compose up -d --build

    log "Текущий docker compose ps:"
    docker compose ps || true

    log "Проверка app health через localhost..."
    if command -v curl >/dev/null 2>&1; then
      sleep 3
      curl -fsS "http://127.0.0.1:8081/api/health" || log "[WARN] /api/health пока недоступен."
      echo || true

      log "Проверка статуса Ollama warmup..."
      curl -fsS "http://127.0.0.1:8081/api/ollama/warmup/status" || log "[WARN] /api/ollama/warmup/status пока недоступен."
      echo || true
    else
      log "[WARN] curl не найден. Пропускаю HTTP checks."
    fi
  else
    log "[WARN] docker не найден. Пропускаю docker compose build/up."
  fi
else
  log "[SKIP] Docker шаги пропущены по --skip-docker."
fi

cat <<'DONE'

[OK] M1/P0-stabilization patch применён.

Что сделать дальше вручную:

1. Проверь .env:
   LLM_BASE_URL=http://host.docker.internal:11434/v1
   LLM_CHAT_PATH=/chat/completions
   LLM_MODEL=qwen2.5:3b
   LLM_PROTOCOL=openai
   OLLAMA_WARMUP_ON_START=true
   OLLAMA_WARMUP_TIMEOUT_MS=120000
   RAG_EMBEDDING_MODEL=/app/models/paraphrase-multilingual-MiniLM-L12-v2

2. Проверь, что модель Ollama реально установлена на Ubuntu-хосте:
   ollama list
   ollama pull qwen2.5:3b

3. Проверь доступность Ollama с хоста:
   curl -fsS http://127.0.0.1:11434/v1/models

4. Проверь доступность Ollama из app-контейнера:
   docker compose exec app sh -lc 'curl -fsS http://host.docker.internal:11434/v1/models'

5. Проверь warmup:
   curl -fsS http://127.0.0.1:8081/api/ollama/warmup/status

6. Посмотри план дальнейших исправлений:
   sed -n '1,240p' FIX_PLAN.md

7. Закоммить изменения только после проверки:
   git diff --stat
   git add .
   git commit -m "M1 P0 stabilization: add Ollama warmup and fix plan"

DONE

log "Done. Full log: $LOG_FILE"
