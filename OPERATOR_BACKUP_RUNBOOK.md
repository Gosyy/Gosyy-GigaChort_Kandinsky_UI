# Operator backup and restore runbook

This project is designed for offline/intranet operation. Backups must be explicit, repeatable, and safe to hand to another operator.

## Create a default backup

```bash
cd /home/editor/projects/Gosyy-GigaChort_Kandinsky_UI
nvm use 20
source .venv/bin/activate

npm run backup
```

The archive is written to `backups/gigachort-backup-*.tar.gz`.

By default the backup includes source code, configuration templates, tests, docs, Docker manifests, scripts, and static assets. It excludes heavy or sensitive runtime data:

- `node_modules/`
- `.git/`
- `.venv*/`
- `backups/`
- `outputs/`
- `image_service_output/`
- `uploads/`
- `.env`, `.env.local`, `.env.production`, and similar secret files

## Include generated artifacts or uploads

Use these only when the archive must preserve generated or uploaded data:

```bash
npm run backup -- --include-artifacts
npm run backup -- --include-uploads
npm run backup -- --include-artifacts --include-uploads
```

## Include `.env` only with explicit approval

```bash
npm run backup -- --include-env
```

Archives created with `--include-env` contain secrets. Store them in a restricted operator vault.

## Dry-run before a backup

```bash
npm run backup:dry-run
```

This prints the intended archive path and validates the inclusion policy without writing the archive.

## Restore checklist

1. Extract the archive into a clean project directory.
2. Restore secrets manually from the operator vault unless the archive was intentionally created with `--include-env`.
3. Activate the required runtimes:

   ```bash
   nvm use 20
   source .venv/bin/activate
   ```

4. Reinstall dependencies:

   ```bash
   npm ci
   ```

5. Run operator checks:

   ```bash
   npm run check:runtime
   npm run check:secrets:strict
   npm run test:smoke
   npm run diagnostics
   ```

6. Save the generated `outputs/_diagnostics/diagnostics-*.json` with the restore record.

## Verify backup tooling

```bash
npm run test:operator-backup
```

## Verify an archive before restore

Every archive should be verified before transfer and again on the target offline host:

```bash
npm run backup:verify -- backups/gigachort-backup-YYYY-MM-DDTHH-MM-SS.tar.gz
```

The verifier extracts the archive into a temporary directory, checks `MANIFEST.json`, checks `RESTORE_CHECKLIST.md`, validates `project/`, and compares the archived files with the checksum inventory recorded in the manifest.

For audit trails, save a machine-readable verification result:

```bash
npm run backup:verify:stdout -- backups/gigachort-backup-YYYY-MM-DDTHH-MM-SS.tar.gz > restore-verify.json
```

Use `--keep` only for manual investigation; by default temporary extraction directories are removed automatically.

## Restore audit record

A restore is operator-complete only after these files are saved together:

1. The original backup archive name and checksum.
2. Output from `npm run backup:verify -- <archive>`.
3. Output from `npm run check:runtime`.
4. Output from `npm run check:secrets:strict`.
5. Output from `npm run test:smoke`.
6. The generated `outputs/_diagnostics/diagnostics-*.json` file.
