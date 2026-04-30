const fs = require('fs');
const assert = require('assert');

const buildScript = fs.readFileSync('scripts/build_offline_image.sh', 'utf8');
const loadScript = fs.readFileSync('scripts/load_offline_image.sh', 'utf8');
const buildCacheScript = fs.readFileSync('scripts/build_kandinsky_cache_bundle.sh', 'utf8');
const loadCacheScript = fs.readFileSync('scripts/load_kandinsky_cache_bundle.sh', 'utf8');
const composeBuild = fs.readFileSync('docker-compose.build.yml', 'utf8');

assert(buildScript.includes('docker compose -f "$COMPOSE_FILE" build app image-service'));
assert(buildScript.includes('docker image save -o "$tmp_archive" "$APP_IMAGE_NAME" "$IMAGE_SERVICE_IMAGE_NAME"'));
assert(buildScript.includes('KANDINSKY_WEIGHTS_MODE'));
assert(buildScript.includes('./scripts/build_kandinsky_cache_bundle.sh'));

assert(loadScript.includes('docker image load'));
assert(loadScript.includes('docker compose -f "$COMPOSE_FILE" up -d --no-build'));
assert(loadScript.includes('./scripts/load_kandinsky_cache_bundle.sh'));
assert(loadScript.includes('KANDINSKY_CACHE_VOLUME_NAME'));

assert(buildCacheScript.includes('tar -czf "$KANDINSKY_CACHE_ARCHIVE_NAME"'));
assert(loadCacheScript.includes('docker volume create "$KANDINSKY_CACHE_VOLUME_NAME"'));
assert(loadCacheScript.includes('tar -xzf - -C /target'));

assert(composeBuild.includes('image-service:'));
assert(composeBuild.includes('IMAGE_SERVICE_IMAGE_NAME'));
assert(composeBuild.includes('KANDINSKY_PRELOAD_ON_BUILD'));

console.log('test-kandinsky-offline-bundle: ok');
