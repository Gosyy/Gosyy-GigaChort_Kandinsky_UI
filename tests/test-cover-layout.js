const assert = require('node:assert');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const Module = require('node:module');
const { COVER_LAYOUT, PAGE } = require('../presentation-layout');

function readPngDimensions(imagePath) {
  const header = fs.readFileSync(imagePath).subarray(0, 24);
  assert.equal(header.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert.equal(header.subarray(12, 16).toString('ascii'), 'IHDR');
  return {
    width: header.readUInt32BE(16),
    height: header.readUInt32BE(20),
  };
}

function createPptxStub() {
  return function PptxGenJS() {
    const slides = [];
    return {
      _slides: slides,
      defineLayout() {},
      addSlide() {
        const ops = [];
        slides.push(ops);
        return {
          addImage(args) { ops.push({ type: 'image', args }); },
          addText(args, opts) { ops.push({ type: 'text', args, opts }); },
          addShape(shape, opts) { ops.push({ type: 'shape', shape, opts }); },
        };
      },
      writeFile({ fileName }) {
        fs.writeFileSync(fileName, JSON.stringify({ slides }, null, 2), 'utf8');
        return Promise.resolve();
      },
    };
  };
}

async function main() {
  const root = path.resolve(__dirname, '..');
  const tmpDir = path.join(root, 'outputs', `cover-layout-${Date.now()}`);
  fs.mkdirSync(tmpDir, { recursive: true });

  const originalLoad = Module._load;
  Module._load = function patchedLoad(request, parent, isMain) {
    if (request === 'pptxgenjs') return createPptxStub();
    return originalLoad.call(this, request, parent, isMain);
  };

  try {
    const input = {
      cover: {
        title: 'ПРОВЕРКА ДИЗАЙНА\nСЛАЙДОВ',
        year: '2026',
        month: 'АПРЕЛЬ',
        additionalInfo: 'Тип документа:\nДоклад-презентация',
        position: 'Кто докладывает:',
        author: 'Иванов И.И.',
      },
      slides: [{ type: 'closing', title: 'ДОКЛАД\nЗАКОНЧИЛ' }],
    };
    const inputPath = path.join(tmpDir, 'input.json');
    const outputPath = path.join(tmpDir, 'output.pptx');
    await fsp.writeFile(inputPath, JSON.stringify(input, null, 2), 'utf8');

    delete require.cache[require.resolve('../generator')];
    const { build } = require('../generator');
    await build(inputPath, outputPath);

    const parsed = JSON.parse(await fsp.readFile(outputPath, 'utf8'));
    assert.equal(parsed.slides.length, 2);
    const cover = parsed.slides[0];
    const closing = parsed.slides[1];

    const coverImages = cover.filter((op) => op.type === 'image');
    assert.ok(coverImages.some((op) => op.args.path.endsWith(path.join('assets', 'blank-bg.png'))));
    const star = coverImages.find((op) => op.args.path.endsWith(path.join('assets', 'star2.png')));
    assert.ok(star, 'cover must render star2.png');
    assert.ok(Math.abs(star.args.x - (1 / 2.54)) < 0.001, 'star left margin must be 1 cm');
    assert.ok(Math.abs((PAGE.w - (star.args.x + star.args.w)) - (1 / 2.54)) < 0.001, 'star right margin must be 1 cm');
    assert.ok(star.args.w > star.args.h, 'star aspect ratio must stay locked');
    const star2Dimensions = readPngDimensions(path.join(root, 'assets', 'star2.png'));
    const expectedStarAspect = star2Dimensions.width / star2Dimensions.height;
    const renderedStarAspect = star.args.w / star.args.h;
    assert.ok(Math.abs(renderedStarAspect - expectedStarAspect) < 0.0001, 'star aspect ratio must come from star2.png metadata');

    const titleText = cover.find((op) => op.type === 'text' && op.args === input.cover.title && op.opts.color === '111111');
    assert.ok(titleText, 'cover title text must be rendered');
    const titleCenter = titleText.opts.y + titleText.opts.h / 2;
    const titleAreaCenter = COVER_LAYOUT.titleArea.y + COVER_LAYOUT.titleArea.h / 2;
    assert.ok(Math.abs(titleCenter - titleAreaCenter) < 0.08, 'cover title must be vertically centered in title area');

    const titleBg = cover.find((op) => op.type === 'shape' && op.shape === 'rect' && Math.abs(op.opts.x - (titleText.opts.x - 0.12)) < 0.001 && op.opts.fill?.color === 'E4ECF1');
    assert.ok(titleBg, 'cover title must have service-box-style background field');

    const serviceText = cover.find((op) => op.type === 'text' && String(op.args).includes('Доклад-презентация'));
    assert.ok(serviceText, 'document type field must be visible');
    const authorText = cover.find((op) => op.type === 'text' && String(op.args).includes('Иванов И.И.'));
    assert.ok(authorText, 'reporter field must be visible');

    const year = cover.find((op) => op.type === 'text' && op.args === '2026');
    const month = cover.find((op) => op.type === 'text' && op.args === 'АПРЕЛЬ');
    assert.equal(year.opts.color, '111111');
    assert.equal(month.opts.color, '111111');
    assert.equal(month.opts.rotate, undefined);
    assert.ok(month.opts.y > year.opts.y, 'month must be placed under year');

    for (const slide of parsed.slides) {
      for (const op of slide) {
        const text = typeof op.args === 'string' ? op.args : '';
        assert.doesNotMatch(text, /star box|source:|frame:/i);
      }
    }

    const closingStar = closing.find((op) => op.type === 'image' && op.args.path.endsWith(path.join('assets', 'star2.png')));
    assert.ok(closingStar, 'closing must render star2.png');
    assert.ok(Math.abs((closingStar.args.w / closingStar.args.h) - expectedStarAspect) < 0.0001, 'closing star aspect ratio must come from star2.png metadata');
    const closingText = closing.find((op) => op.type === 'text' && op.args === input.slides[0].title && op.opts.color === '111111');
    assert.ok(closingText, 'closing text must be rendered');
    const closingBg = closing.find((op) => op.type === 'shape' && op.shape === 'rect' && Math.abs(op.opts.x - (closingText.opts.x - 0.12)) < 0.001 && op.opts.fill?.color === 'E4ECF1');
    assert.ok(closingBg, 'closing text must have service-box-style background field');

    fs.rmSync(tmpDir, { recursive: true, force: true });
    console.log('test-cover-layout: ok');
  } finally {
    Module._load = originalLoad;
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
