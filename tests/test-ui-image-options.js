const fs = require("fs");
const path = require("path");
const assert = require("assert");

const projectRoot = path.resolve(__dirname, "..");
const html = fs.readFileSync(path.join(projectRoot, "public", "index.html"), "utf8");
const appJs = fs.readFileSync(path.join(projectRoot, "public", "app.js"), "utf8");

assert(html.includes('id="imageEnabled"'), 'index.html should contain imageEnabled checkbox');
assert(html.includes('id="imageStyleMode"'), 'index.html should contain imageStyleMode select');
assert(html.includes('id="imageSelectionMode"'), 'index.html should contain imageSelectionMode select');
assert(html.includes('value="editorial_realistic"'), 'index.html should contain editorial style option');
assert(html.includes('value="corporate_clean_illustration"'), 'index.html should contain corporate style option');
assert(html.includes('value="all_content"'), 'index.html should contain all_content option');
assert(html.includes('value="key_only"'), 'index.html should contain key_only option');

assert(appJs.includes('function collectImageOptionsFromUI()'), 'app.js should define collectImageOptionsFromUI');
assert(appJs.includes("fd.append('imageEnabled'"), 'app.js should append imageEnabled to FormData');
assert(appJs.includes("fd.append('imageStyleMode'"), 'app.js should append imageStyleMode to FormData');
assert(appJs.includes("fd.append('imageSelectionMode'"), 'app.js should append imageSelectionMode to FormData');
assert(appJs.includes("imageEnabledEl?.addEventListener('change', syncImageUi);"), 'app.js should sync UI on imageEnabled change');

console.log('test-ui-image-options: ok');
