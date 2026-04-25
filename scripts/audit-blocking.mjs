import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const skipDirs = new Set(['node_modules', '.git', 'outputs', 'uploads', 'dist']);
const exts = new Set(['.js', '.mjs', '.cjs']);

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (skipDirs.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (exts.has(path.extname(entry.name))) out.push(full);
  }
  return out;
}

function rel(file) {
  return path.relative(root, file);
}

const syncPatterns = [/\b\w+Sync\s*\(/g];
const externalPatterns = [/(?:^|[^\w.])exec\s*\(/g, /(?:^|[^\w.])execFile\s*\(/g, /(?:^|[^\w.])spawn\s*\(/g, /(?:^|[^\w.])fork\s*\(/g];
const loopPatterns = [/\bfor\s*\(/g, /\bwhile\s*\(/g, /\.forEach\s*\(/g];
const loopKeywords = /(chunks|chunk|slides|slide|outline|docs|documents|queries|files|rows|matches|paths)/i;

const syncHits = [];
const externalHits = [];
const loopHits = [];

for (const file of walk(root)) {
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  lines.forEach((line, idx) => {
    if (syncPatterns.some((re) => re.test(line))) syncHits.push(`${rel(file)}:${idx + 1}: ${line.trim()}`);
    if (externalPatterns.some((re) => re.test(line))) externalHits.push(`${rel(file)}:${idx + 1}: ${line.trim()}`);
    if (loopPatterns.some((re) => re.test(line)) && loopKeywords.test(line)) loopHits.push(`${rel(file)}:${idx + 1}: ${line.trim()}`);
  });
}

const report = `# Blocking / processing audit\n\nGenerated: ${new Date().toISOString()}\n\n## Sync calls\n${syncHits.length ? syncHits.map((item) => `- ${item}`).join('\n') : '- none'}\n\n## External command / process sites\n${externalHits.length ? externalHits.map((item) => `- ${item}`).join('\n') : '- none'}\n\n## Large processing loops (grep heuristic)\n${loopHits.length ? loopHits.map((item) => `- ${item}`).join('\n') : '- none'}\n`;

const outPath = path.join(root, 'AUDIT_BLOCKING_REPORT.md');
fs.writeFileSync(outPath, report, 'utf8');
console.log(report);
console.log(`\nSaved to ${outPath}`);
