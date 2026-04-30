# Local runtime environment

This project is intentionally pinned to a narrow local runtime contract.
Do not install dependencies or run tests with a different major runtime.

## Required versions

- Node.js 20.x
- npm 10.x
- Python 3.10.x

The version pins are stored in:

- `.nvmrc` for nvm
- `.node-version` for asdf/mise-style Node managers
- `.python-version` for pyenv/asdf/mise-style Python managers
- `package.json` `engines.node` and `packageManager`

## Clean local install

```bash
cd /home/editor/projects/Gosyy-GigaChort_Kandinsky_UI

nvm install 20
nvm use 20

node -v
npm -v

python3.10 -m venv .venv
source .venv/bin/activate
python --version

npm ci
python -m pip install --upgrade pip setuptools wheel
pip install -r image_service/requirements.txt
pip install -r requirements-rag.txt
```

Expected versions:

```text
node -v     -> v20.x.x
npm -v      -> 10.x.x
python --version -> Python 3.10.x
```

## Runtime preflight

Run the full local runtime check before long test or patch sessions:

```bash
npm run check:runtime
```

This validates:

- project version pin files;
- current Node runtime;
- current npm runtime;
- active Python runtime.

For Node-only checks used by the JavaScript smoke tests:

```bash
npm run check:runtime:node
```


## Multi-user session contract

The web UI relies on an HttpOnly signed cookie issued by the server. Do not add `userId` or `sessionId` fields back into client FormData or status/download URLs.

For stable local/intranet deployments, set a persistent secret in `.env`:

```bash
MULTI_USER_SESSION_SECRET=<long-random-secret>
```

Default hardened behavior:

- query/body `userId` and `sessionId` are ignored;
- `x-user-id` is ignored unless `MULTI_USER_TRUST_PROXY_HEADERS=true`;
- download/status/cancel URLs stay identity-free and are authorized by the signed cookie.

## Warmup/admin endpoint guard

Manual warmup routes are intentionally protected because they can allocate model memory or trigger expensive inference:

- `POST /api/image/warmup`
- `POST /api/ollama/warmup`

Default local behavior allows loopback-only requests and rate-limits them. For intranet access, set a long random token in `.env` and send it as `Authorization: Bearer ...` or `x-admin-token`:

```bash
ADMIN_ENDPOINTS_ENABLED=true
ADMIN_ENDPOINTS_LOCAL_ONLY=true
ADMIN_API_TOKEN=<long-random-admin-token>
ADMIN_ENDPOINTS_RATE_LIMIT_WINDOW_MS=60000
ADMIN_ENDPOINTS_RATE_LIMIT_MAX=10
```

Generate a token:

```bash
openssl rand -hex 32
```

Disable manual warmup endpoints completely:

```bash
ADMIN_ENDPOINTS_ENABLED=false
```


## Secrets and production preflight

Local development may run with warnings, but production/intranet deployments should pass the strict preflight before start or before publishing a release bundle:

```bash
npm run check:secrets
npm run check:secrets:strict
```

Strict mode fails when dangerous defaults are detected, including missing `MULTI_USER_SESSION_SECRET`, non-local admin endpoints without `ADMIN_API_TOKEN`, or re-enabled query/body identity overrides. Generate secrets with:

```bash
openssl rand -hex 32
```

Recommended `.env` baseline for a stable local/intranet install:

```bash
MULTI_USER_SESSION_SECRET=<long-random-session-secret>
ADMIN_ENDPOINTS_LOCAL_ONLY=true
ADMIN_API_TOKEN=<long-random-admin-token-if-accessed-through-proxy>
MULTI_USER_TRUST_QUERY_IDENTITY=false
MULTI_USER_TRUST_BODY_IDENTITY=false
```


## Safe runtime logging

Runtime logs, `/api/health`, and diagnostics must never expose raw session secrets. `JobManager.metrics()` returns only redacted multi-user settings such as `sessionSecret: "(set)"`. If a secret appears in logs, rotate it immediately and apply the redaction patch.

## Operator diagnostics bundle

After a patch series or before handing off a local/intranet deployment, collect a redacted diagnostic snapshot:

```bash
npm run diagnostics
```

The command writes `outputs/_diagnostics/diagnostics-*.json`. It intentionally records only secret presence markers such as `(set)` and never writes raw token or secret values. Use stdout mode when attaching the result to another script:

```bash
npm run diagnostics:stdout
```

The diagnostics test is part of smoke, but it can be run directly:

```bash
npm run test:diagnostics
```


## Test commands

```bash
npm run test:runtime-contract
npm run test:ui
npm run test:smoke
```

Python image-service tests:

```bash
source .venv/bin/activate
python -m unittest tests_py/test_image_service.py
python -m unittest tests_py/test_image_service_failfast.py
python -m unittest tests_py/test_image_service_runtime_profile.py
```

## Dependency hygiene

Use `npm ci`, not `npm install`, for reproducible dependency installation from `package-lock.json`.
The project must not rely on globally installed Node packages.
If `npm ci` fails during `preinstall`, switch to Node 20 first:

```bash
nvm use 20
npm ci
```

## Operator backup workflow

Before applying a risky patch or moving the project to another offline host:

```bash
cd /home/editor/projects/Gosyy-GigaChort_Kandinsky_UI
nvm use 20
source .venv/bin/activate

npm run backup:dry-run
npm run backup
```

The archive is created under `backups/`. Generated artifacts and uploads are excluded by default:

```bash
npm run backup -- --include-artifacts --include-uploads
```

Secret `.env*` files are excluded unless explicitly requested with `--include-env`. Prefer restoring secrets from the operator vault instead of putting them into portable archives.

## Backup verification workflow

After creating or receiving an operator backup, verify it before using it for restore:

```bash
npm run backup:verify -- backups/gigachort-backup-YYYY-MM-DDTHH-MM-SS.tar.gz
```

For an audit JSON:

```bash
npm run backup:verify:stdout -- backups/gigachort-backup-YYYY-MM-DDTHH-MM-SS.tar.gz > restore-verify.json
```

## Dependency/security hygiene preflight

Patch 0012 adds an offline dependency hygiene check. It does not call the
network and is safe to run in a fully isolated intranet deployment.

```bash
npm run check:deps
npm run test:dependency-hygiene
```

Strict mode treats warnings as failures and is intended for release gates:

```bash
npm run check:deps:strict
```

The check verifies that `package-lock.json` is present and npm-10 compatible,
that direct Node dependencies are represented in the lockfile, that package
resolution uses HTTPS npm tarballs with integrity metadata, that install scripts
are limited to the allowlist, that Python requirements are bounded, and that
Docker base images do not float on `latest`.


### Patch 0013: artifact history UI/API

- `GET /api/artifacts/history?limit=20` returns the current signed-cookie session artifact history without leaking filesystem paths.
- The browser UI has an `История` drawer with recent jobs and download links for completed PPTX artifacts.
- Ownership filtering follows the same hardened multi-user policy as status, cancel, and download routes.
- Test command: `npm run test:artifact-history`.

## Postgres schema preflight

Current local mode can remain file-backed:

```bash
PERSISTENCE_MODE=file
npm run check:postgres
```

For future Postgres-backed persistence, create a dedicated database/user, apply `db/schema.sql`, then run:

```bash
PERSISTENCE_MODE=postgres
POSTGRES_URL=postgresql://gigachort:<password>@127.0.0.1:5432/gigachort
npm run check:postgres:strict
node scripts/check-postgres-preflight.js --require-postgres --check-connection
```

Do not paste real database passwords into chat/logs. `check:postgres:stdout` redacts credentials, but shell history can still store commands you type manually.
