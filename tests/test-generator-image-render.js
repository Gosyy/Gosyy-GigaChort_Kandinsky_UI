const assert = require('node:assert');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const Module = require('node:module');
const { FRAME, CONTENT_FRAME_WITH_IMAGE, IMAGE_LAYOUTS } = require('../presentation-layout');

function createPptxStub() {
  return function PptxGenJS() {
    const slides = [];
    return {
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
  const tmpDir = path.join(root, 'outputs', `generator-image-render-${Date.now()}`);
  fs.mkdirSync(tmpDir, { recursive: true });
  const imagePath = path.join(tmpDir, 'slide-image.png');
  fs.writeFileSync(imagePath, 'fake-image', 'utf8');

  const originalLoad = Module._load;
  Module._load = function patchedLoad(request, parent, isMain) {
    if (request === 'pptxgenjs') {
      return createPptxStub();
    }
    return originalLoad.call(this, request, parent, isMain);
  };

  try {
    const input = {
      cover: { title: 'Тест', year: '2026', month: 'АПРЕЛЬ', additionalInfo: 'Поле', position: 'Должность', author: 'Автор' },
      slides: [
        {
          type: 'content',
          header: 'Раздел',
          title: 'Слайд с картинкой справа',
          lead: 'Краткое описание',
          bullets: ['Пункт 1', 'Пункт 2'],
          note: 'Примечание',
          imageResult: { status: 'ready', normalizedImagePath: imagePath, layoutMode: 'right_panel' },
        },
        {
          type: 'two-column',
          header: 'Сравнение',
          title: 'Две колонки с картинкой слева',
          columns: [
            { title: 'Левая', items: ['a', 'b'] },
            { title: 'Правая', items: ['c', 'd'] },
          ],
          bottomLine: 'Итог',
          imageResult: { status: 'ready', normalizedImagePath: imagePath, layoutMode: 'left_panel' },
        },
        {
          type: 'checklist',
          header: 'План',
          title: 'Чеклист с картинкой справа',
          rows: [
            { done: true, text: 'Шаг 1', owner: 'A' },
            { done: false, text: 'Шаг 2', owner: 'B' },
          ],
          note: 'Сроки',
          imageResult: { status: 'ready', normalizedImagePath: imagePath, layoutMode: 'right_panel' },
        },
      ],
    };
    const inputPath = path.join(tmpDir, 'input.json');
    const outputPath = path.join(tmpDir, 'output.pptx');
    await fsp.writeFile(inputPath, JSON.stringify(input, null, 2), 'utf8');

    delete require.cache[require.resolve('../generator')];
    const { build } = require('../generator');
    await build(inputPath, outputPath);

    const parsed = JSON.parse(await fsp.readFile(outputPath, 'utf8'));
    assert.equal(parsed.slides.length, 4, 'cover + 3 slides');

    const contentOps = parsed.slides[1];
    const twoColOps = parsed.slides[2];
    const checklistOps = parsed.slides[3];

    const contentImageOp = contentOps.find((op) => op.type === 'image' && op.args.path === imagePath);
    assert.ok(contentImageOp, 'content slide should include rendered content image');
    assert.equal(contentImageOp.args.x, IMAGE_LAYOUTS.right_panel.x);
    assert.equal(contentImageOp.args.w, IMAGE_LAYOUTS.right_panel.w);

    const contentTitleOp = contentOps.find((op) => op.type === 'text' && op.args === 'Слайд с картинкой справа');
    assert.ok(contentTitleOp, 'content title should be rendered');
    assert.equal(contentTitleOp.opts.x, CONTENT_FRAME_WITH_IMAGE.right_panel.title.x);
    assert.equal(contentTitleOp.opts.w, CONTENT_FRAME_WITH_IMAGE.right_panel.title.w);
    assert.notEqual(contentTitleOp.opts.w, FRAME.title.w);

    const twoColImageOp = twoColOps.find((op) => op.type === 'image' && op.args.path === imagePath);
    assert.ok(twoColImageOp, 'two-column slide should include rendered content image');
    assert.equal(twoColImageOp.args.x, IMAGE_LAYOUTS.left_panel.x);

    const twoColTitleOp = twoColOps.find((op) => op.type === 'text' && op.args === 'Две колонки с картинкой слева');
    assert.ok(twoColTitleOp, 'two-column title should be rendered');
    assert.equal(twoColTitleOp.opts.x, CONTENT_FRAME_WITH_IMAGE.left_panel.twoTitle.x);

    const checklistImageOp = checklistOps.find((op) => op.type === 'image' && op.args.path === imagePath);
    assert.ok(checklistImageOp, 'checklist slide should include rendered content image');
    assert.equal(checklistImageOp.args.x, IMAGE_LAYOUTS.right_panel.x);

    const checklistTitleOp = checklistOps.find((op) => op.type === 'text' && op.args === 'Чеклист с картинкой справа');
    assert.ok(checklistTitleOp, 'checklist title should be rendered');
    assert.equal(checklistTitleOp.opts.x, CONTENT_FRAME_WITH_IMAGE.right_panel.checkTitle.x);

    fs.rmSync(tmpDir, { recursive: true, force: true });
    console.log('test-generator-image-render: ok');
  } finally {
    Module._load = originalLoad;
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
