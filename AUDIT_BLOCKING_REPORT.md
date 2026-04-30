# Blocking / processing audit

Generated: 2026-04-17T07:06:18.204Z

## Sync calls
- config.js:5: if (!filepath || !fs.existsSync(filepath)) return;
- generate-from-topic.mjs:244: if (CONFIG.debugSaveArtifacts) fs.mkdirSync(debugDir, { recursive: true });
- generate-from-topic.mjs:255: fs.writeFileSync(filePath, content, 'utf8');
- generate-from-topic.mjs:1181: } else if (options.contextFile && fs.existsSync(options.contextFile)) {
- generator.js:55: return JSON.parse(fs.readFileSync(filePath, 'utf8'));
- logger.js:69: fs.mkdirSync(path.dirname(filepath), { recursive: true });
- scripts/audit-blocking.mjs:9: for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
- scripts/audit-blocking.mjs:32: const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
- scripts/audit-blocking.mjs:43: fs.writeFileSync(outPath, report, 'utf8');
- scripts/cleanup-old-files.mjs:9: if (!fs.existsSync(rootDir)) return [];
- scripts/cleanup-old-files.mjs:12: for (const entry of fs.readdirSync(rootDir)) {
- scripts/cleanup-old-files.mjs:14: const stat = fs.statSync(fullPath);
- scripts/cleanup-old-files.mjs:17: if (skipRunningJobs && fs.existsSync(jobPath)) {
- scripts/cleanup-old-files.mjs:19: const job = JSON.parse(fs.readFileSync(jobPath, 'utf8'));
- scripts/cleanup-old-files.mjs:26: fs.rmSync(fullPath, { recursive: true, force: true });
- server.js:29: fs.mkdirSync(uploadsDir, { recursive: true });
- server.js:43: fs.mkdirSync(dir, { recursive: true });
- server.js:49: fs.mkdirSync(path.dirname(target), { recursive: true });
- server.js:55: if (!fs.existsSync(target)) return null;
- server.js:57: return JSON.parse(fs.readFileSync(target, 'utf8'));
- server.js:290: if (!fs.existsSync(dir)) continue;
- server.js:291: for (const name of fs.readdirSync(dir)) {
- server.js:295: stat = fs.statSync(fullPath);
- server.js:304: fs.rmSync(fullPath, { recursive: true, force: true });
- server.js:312: if (!fs.existsSync(outputsDir)) return;
- server.js:313: for (const entry of fs.readdirSync(outputsDir)) {
- server.js:344: fs.mkdirSync(targetDir, { recursive: true });
- server.js:411: if (!fs.existsSync(outputPath)) {
- tests/test-pipeline.mjs:8: const hasInstalledPptx = fs.existsSync(path.join(pptxModuleDir, 'package.json'))
- tests/test-pipeline.mjs:13: fs.mkdirSync(pptxModuleDir, { recursive: true });
- tests/test-pipeline.mjs:20: writeFile({ fileName }) { fs.writeFileSync(fileName, 'stub-pptx'); return Promise.resolve(); },
- tests/test-pipeline.mjs:58: assert.ok(fs.existsSync(result.jsonPath));
- tests/test-pipeline.mjs:63: fs.rmSync(path.dirname(result.outputPath), { recursive: true, force: true });
- tests/test-pipeline.mjs:65: fs.rmSync(pptxModuleDir, { recursive: true, force: true });
- tests/test-pipeline.mjs:67: if (fs.existsSync(nodeModulesRoot) && fs.readdirSync(nodeModulesRoot).length === 0) {
- tests/test-pipeline.mjs:74: assert.ok(fs.existsSync(nodeModulesRoot), 'node_modules should remain after pipeline test');
- tests/test-rag-fallback.mjs:10: const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gigaglavk-rag-test-'));
- tests/test-rag-fallback.mjs:12: fs.writeFileSync(sourcePath, 'Риски проекта включают задержки поставок, нехватку бюджета и ограничения по ресурсам. Для снижения риска нужен контроль сроков и резерв по бюджету.', 'utf8');
- tests/test-rag-fallback.mjs:26: fs.rmSync(tempDir, { recursive: true, force: true });
- tests/test-server-persistence.js:8: fs.mkdirSync(outDir, { recursive: true });
- tests/test-server-persistence.js:11: fs.writeFileSync(statePath, JSON.stringify(payload, null, 2), 'utf8');
- tests/test-server-persistence.js:12: const restored = JSON.parse(fs.readFileSync(statePath, 'utf8'));
- tests/test-server-persistence.js:15: fs.rmSync(outDir, { recursive: true, force: true });
- tests/test-worker-queue.mjs:121: assert.ok(fs.existsSync(firstDone.outputPath));

## External command / process sites
- rag.js:202: execFile(command, args, {
- server.js:207: const worker = fork(path.join(baseDir, 'generation-worker.js'), { stdio: ['inherit', 'inherit', 'inherit', 'ipc'] });
- tests/test-worker-queue.mjs:39: const appProc = spawn(process.execPath, ['server.js'], {

## Large processing loops (grep heuristic)
- generate-from-topic.mjs:614: while (outline.length < expected && guard < 20) {
- generate-from-topic.mjs:638: outline.forEach((item, idx) => {
- generate-from-topic.mjs:864: for (const col of slide.columns || []) {
- generate-from-topic.mjs:972: slides.forEach((slide, idx) => {
- generate-from-topic.mjs:1081: for (const [index, outlineItem] of outline.entries()) {
- generate-from-topic.mjs:1205: slideValidation.forEach((item, idx) => {
- generate-from-topic.mjs:1211: deck.slides.forEach((slide, idx) => {
- generator.js:280: rows.forEach((row, idx) => {
- generator.js:346: (data.slides || []).forEach((slide, idx) => {
- public/app.js:113: currentFiles.forEach((file) => dt.items.add(file));
- public/app.js:147: (currentFiles.length ? currentFiles : Array.from(filesEl.files || [])).forEach((file) => fd.append('documents', file));
- public/app.js:293: presetRows.forEach((row) => {
- rag.js:159: for (const chunk of chunks) {
- rag.js:288: for (const filePath of selectedPaths) {
- rag.js:314: for (const doc of docs) {
- rag.js:316: docChunks.forEach((content, index) => {
- rag.js:562: for (let rowIdx = 0; rowIdx < queries.length; rowIdx += 1) {
- rag.js:611: for (const queryItem of queries) {
- rag.js:640: for (const item of matches) {
