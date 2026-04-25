const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {
  acquireImageSlot,
  releaseImageSlot,
  withGlobalImageSlot,
  listImageSlots,
} = require('../image-global-semaphore');

(async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'gigaglavk-image-slots-'));

  const slot = await acquireImageSlot({ dir, maxConcurrency: 1, holder: { test: 1 }, waitMs: 1000 });
  let slots = await listImageSlots(dir);
  assert.equal(slots.length, 1);
  await releaseImageSlot(slot);
  slots = await listImageSlots(dir);
  assert.equal(slots.length, 0);

  const order = [];
  const started = Date.now();
  await Promise.all([
    withGlobalImageSlot({ dir, maxConcurrency: 1, holder: { name: 'a' }, waitMs: 3000, pollMs: 20 }, async () => {
      order.push('a:start');
      await new Promise((resolve) => setTimeout(resolve, 120));
      order.push('a:end');
    }),
    withGlobalImageSlot({ dir, maxConcurrency: 1, holder: { name: 'b' }, waitMs: 3000, pollMs: 20 }, async () => {
      order.push('b:start');
      await new Promise((resolve) => setTimeout(resolve, 20));
      order.push('b:end');
    }),
  ]);
  const elapsed = Date.now() - started;
  const starts = order.filter((item) => item.endsWith(':start'));
  const ends = order.filter((item) => item.endsWith(':end'));
  assert.equal(starts.length, 2);
  assert.equal(ends.length, 2);
  assert.ok(order[0].endsWith(':start'));
  assert.ok(order[1] === order[0].replace(':start', ':end'));
  assert.ok(order[2].endsWith(':start'));
  assert.ok(order[3] === order[2].replace(':start', ':end'));
  assert.notEqual(order[0], order[2]);
  assert.ok(elapsed >= 130, `elapsed=${elapsed}`);

  console.log('test-image-global-semaphore: ok');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
