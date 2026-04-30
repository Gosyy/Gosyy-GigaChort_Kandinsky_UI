// generator.js
// ---------------------------------------------
// Модуль финальной сборки PPTX из нормализованного JSON-описания слайдов.
// Здесь находятся координаты шаблона и функции рендера конкретных типов слайдов.

const pptxgen = require('pptxgenjs');
const path = require('path');
const fs = require('fs');
const fsp = require('fs/promises');
const { CONFIG } = require('./config');
const { PAGE, FRAME, COVER_LAYOUT, SLIDE_NUMBER_BOX, resolveImageLayoutForSlide, resolveContentFrameForSlide } = require('./presentation-layout');

const ASSETS = {
  coverBg: path.join(__dirname, 'assets', 'blank-bg.png'),
  star2: path.join(__dirname, 'assets', 'star2.png'),
  blankBg: path.join(__dirname, 'assets', 'blank-bg.png'),
  contentBg: path.join(__dirname, 'assets', 'content-shell-v3.png'),
};

const C = {
  black: '111111',
  dark: '383838',
  white: 'FFFFFF',
  box: 'E4ECF1',
  boxLine: 'BAC6D0',
};

const FONTS = {
  hero: 'Georgia',
  heroSans: 'Arial',
  body: 'Arial',
};

const SHADOWS = {
  heroPanel: { type: 'outer', color: '7E8C9A', opacity: 0.22, blur: 2, offset: 1.2, angle: 45 },
  heroText: { type: 'outer', color: 'AAB8C6', opacity: 0.18, blur: 1.4, offset: 0.7, angle: 45 },
};

const CM_TO_IN = 1 / 2.54;
const IMAGE_DIMENSION_CACHE = new Map();

function readPngDimensions(imagePath) {
  const header = fs.readFileSync(imagePath).subarray(0, 24);
  const signature = '89504e470d0a1a0a';
  if (header.length < 24 || header.subarray(0, 8).toString('hex') !== signature || header.subarray(12, 16).toString('ascii') !== 'IHDR') {
    throw new Error(`Unsupported PNG asset or corrupt PNG header: ${imagePath}`);
  }
  const width = header.readUInt32BE(16);
  const height = header.readUInt32BE(20);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error(`Invalid PNG asset dimensions: ${imagePath}`);
  }
  return { width, height };
}

function readAssetDimensions(imagePath) {
  const cached = IMAGE_DIMENSION_CACHE.get(imagePath);
  if (cached) return cached;
  const ext = path.extname(imagePath).toLowerCase();
  if (ext !== '.png') {
    throw new Error(`Unsupported image asset type for layout sizing: ${imagePath}`);
  }
  const dimensions = readPngDimensions(imagePath);
  IMAGE_DIMENSION_CACHE.set(imagePath, dimensions);
  return dimensions;
}

function resolveStar2Box() {
  const { width, height } = readAssetDimensions(ASSETS.star2);
  const aspect = width / height;
  const x = CM_TO_IN;
  const w = PAGE.w - (2 * CM_TO_IN);
  const h = w / aspect;
  const area = COVER_LAYOUT.titleArea;
  const y = area.y + (area.h - h) / 2;
  return { x, y, w, h };
}

function addStar2(slide) {
  slide.addImage({ path: ASSETS.star2, ...resolveStar2Box() });
}

function estimateTitleFieldBox(text, baseBox) {
  const safe = String(text || '').trim() || ' ';
  const lines = safe.split(/\n/).map((line) => line.trim()).filter(Boolean);
  const lineCount = Math.max(1, lines.length);
  const maxChars = Math.max(1, ...lines.map((line) => line.length));
  const textW = Math.min(6.15, Math.max(baseBox.w, maxChars * 0.118));
  const textH = Math.min(1.42, Math.max(baseBox.h, lineCount * 0.34 + 0.18));
  const centerX = baseBox.x + baseBox.w / 2;
  const area = COVER_LAYOUT.titleArea;
  return {
    x: centerX - textW / 2,
    y: area.y + area.h / 2 - textH / 2,
    w: textW,
    h: textH,
  };
}

function addTitleFieldBackground(slide, box) {
  const padX = 0.12;
  const padY = 0.04;
  slide.addShape('rect', {
    x: box.x - padX, y: box.y - padY, w: box.w + padX * 2, h: box.h + padY * 2,
    line: { color: C.boxLine, width: 0.8 },
    fill: { color: C.box, transparency: 18 },
  });
}

function addHeroPanel(slide, panelBox, accentBox) {
  slide.addShape('roundRect', {
    x: panelBox.x, y: panelBox.y, w: panelBox.w, h: panelBox.h,
    rectRadius: 0.08,
    line: { color: 'D7E1EA', width: 0.9, transparency: 20 },
    fill: { color: 'FFFFFF', transparency: 14 },
    shadow: SHADOWS.heroPanel,
  });
  slide.addShape('rect', {
    x: accentBox.x, y: accentBox.y, w: accentBox.w, h: accentBox.h,
    line: { color: '7F96AE', transparency: 100 },
    fill: { color: '8EA6BF', transparency: 8 },
  });
}


/** Загружает JSON-файл с уже подготовленным описанием презентации. */
async function loadJson(filePath) {
  return JSON.parse(await fsp.readFile(filePath, 'utf8'));
}

/** Создаёт и настраивает pptxgenjs deck под размеры пользовательского шаблона. */
function ppt() {
  const deck = new pptxgen();
  deck.defineLayout({ name: 'TEMPLATE', width: PAGE.w, height: PAGE.h });
  deck.layout = 'TEMPLATE';
  deck.author = CONFIG.pptx.author;
  deck.company = CONFIG.pptx.company;
  deck.subject = CONFIG.pptx.subject;
  deck.title = CONFIG.pptx.title;
  deck.lang = 'ru-RU';
  deck.theme = { headFontFace: 'Georgia', bodyFontFace: 'Arial', lang: 'ru-RU' };
  return deck;
}

/** Общие параметры текстовых блоков с автоматическим shrink-to-fit. */
function fitTextOptions(base) {
  return {
    margin: 0,
    fit: 'shrink',
    breakLine: false,
    ...base,
  };
}

/** Рисует фоновое изображение на весь слайд. */
function addFullBg(slide, imgPath) {
  slide.addImage({ path: imgPath, x: 0, y: 0, w: PAGE.w, h: PAGE.h });
}

function addSlideNo(slide, num) {
  slide.addText(String(num), {
    x: SLIDE_NUMBER_BOX.x, y: SLIDE_NUMBER_BOX.y, w: SLIDE_NUMBER_BOX.w, h: SLIDE_NUMBER_BOX.h,
    fontFace: FONTS.heroSans, fontSize: 13, bold: true, color: C.black,
    align: 'center', valign: 'mid', margin: 0,
  });
}




async function hasRenderableSlideImage(item) {
  const imagePath = String(item?.imageResult?.normalizedImagePath || '').trim();
  if (!imagePath || item?.imageResult?.status !== 'ready') return false;
  try {
    await fsp.access(imagePath);
    return true;
  } catch {
    return false;
  }
}

function addSlideImage(slide, item) {
  const imagePath = String(item?.imageResult?.normalizedImagePath || '').trim();
  if (!imagePath) return;
  const imageLayout = resolveImageLayoutForSlide(item, item?.imageResult?.layoutMode || item?.imageSpec?.layoutMode || 'right_panel');
  slide.addImage({
    path: imagePath,
    x: imageLayout.x,
    y: imageLayout.y,
    w: imageLayout.w,
    h: imageLayout.h,
  });
}

/** Рисует служебный блок на титульном слайде и держит его внутри safe area. */
function addServiceBox(slide, text) {
  const safe = String(text || '').trim();
  if (!safe) return;

  // Keep the service box fully inside the 10" slide width.
  const box = COVER_LAYOUT.serviceBox;
  const padX = box.padX;

  slide.addShape('rect', {
    x: box.x, y: box.y, w: box.w, h: box.h,
    line: { color: C.boxLine, width: 0.8 },
    fill: { color: C.box, transparency: 18 },
  });
  slide.addText(safe, {
    x: box.x + padX, y: 0.11, w: box.w - padX * 2, h: 0.39,
    fontFace: FONTS.heroSans, fontSize: 8.2, color: C.black,
    align: 'center', valign: 'mid', margin: 0.02,
    fit: 'shrink',
  });
}

function addLayeredTitleText(slide, text, box, options = {}) {
  const safe = String(text || '').trim();
  if (!safe) return;
  const textBox = options.adaptiveBackground ? estimateTitleFieldBox(safe, box) : box;
  if (options.background || options.adaptiveBackground) addTitleFieldBackground(slide, textBox);
  const fontSize = options.fontSize || 24;
  const common = {
    x: textBox.x, y: textBox.y, w: textBox.w, h: textBox.h,
    fontFace: FONTS.hero, fontSize, bold: true,
    charSpace: options.charSpace ?? 0.16,
    align: 'center', valign: 'mid', margin: 0,
    fit: 'shrink',
  };

  // Two text layers give a stable shadow even in viewers that ignore pptxgenjs
  // text-shadow metadata. No title frame is drawn on the cover.
  slide.addText(safe, { ...common, x: textBox.x + 0.025, y: textBox.y + 0.035, color: '6D7785', transparency: 28 });
  slide.addText(safe, { ...common, color: C.black, shadow: SHADOWS.heroText });
  return textBox;
}

/** Подготавливает общий фон/шапку/номер для содержательных слайдов. */
function drawContentShell(slide, sectionTitle, num) {
  addFullBg(slide, ASSETS.contentBg);
  addSlideNo(slide, num);
  slide.addText(String(sectionTitle || ''), fitTextOptions({
    x: FRAME.headerText.x, y: FRAME.headerText.y, w: FRAME.headerText.w, h: FRAME.headerText.h,
    fontFace: FONTS.body, fontSize: 13.2, bold: true, color: C.black,
    align: 'center', valign: 'mid',
  }));
}

/** Добавляет титульный слайд по шаблону. */
function addCover(deck, cover) {
  const slide = deck.addSlide();
  addFullBg(slide, ASSETS.coverBg);
  addStar2(slide);
  addServiceBox(slide, cover.additionalInfo || '');
  const titleBox = addLayeredTitleText(slide, cover.title || '', COVER_LAYOUT.titleBox, { fontSize: 24, charSpace: 0.16, adaptiveBackground: true });

  slide.addShape('line', {
    x: titleBox.x + titleBox.w * 0.11, y: titleBox.y + titleBox.h + 0.07, w: titleBox.w * 0.78, h: 0,
    line: { color: '7F96AE', width: 1.2, transparency: 10 },
  });

  slide.addText(String(cover.year || ''), fitTextOptions({
    x: COVER_LAYOUT.yearBox.x, y: COVER_LAYOUT.yearBox.y, w: COVER_LAYOUT.yearBox.w, h: COVER_LAYOUT.yearBox.h,
    fontFace: FONTS.heroSans, fontSize: 35, bold: true, color: C.black,
    align: 'center', valign: 'mid',
  }));

  slide.addText(String(cover.month || ''), fitTextOptions({
    x: COVER_LAYOUT.monthBox.x, y: COVER_LAYOUT.monthBox.y, w: COVER_LAYOUT.monthBox.w, h: COVER_LAYOUT.monthBox.h,
    fontFace: FONTS.heroSans, fontSize: 10.5, bold: true, color: C.black,
    align: 'center', valign: 'mid',
  }));

  const authorBlock = [cover.position, cover.author].filter(Boolean).join('\n');
  if (authorBlock) {
    slide.addText(authorBlock, fitTextOptions({
      x: COVER_LAYOUT.authorBox.x, y: COVER_LAYOUT.authorBox.y, w: COVER_LAYOUT.authorBox.w, h: COVER_LAYOUT.authorBox.h,
      fontFace: FONTS.heroSans, fontSize: 8.6, bold: true, color: C.black,
      shadow: SHADOWS.heroText,
      align: 'left', valign: 'mid',
    }));
  }
}

/** Рендерит классический текстовый слайд с lead/bullets/note. */
async function addTextSlide(deck, item, num) {
  const slide = deck.addSlide();
  drawContentShell(slide, item.header, num);
  const imageReady = await hasRenderableSlideImage(item);
  const frame = imageReady ? resolveContentFrameForSlide(item, item?.imageResult?.layoutMode || item?.imageSpec?.layoutMode || 'right_panel') : FRAME;
  if (imageReady) addSlideImage(slide, item);

  slide.addText(String(item.title || ''), fitTextOptions({
    x: frame.title.x, y: frame.title.y, w: frame.title.w, h: frame.title.h,
    fontFace: FONTS.body, fontSize: 16, bold: true, color: C.black,
    align: 'left', valign: 'mid',
  }));

  if (item.lead) {
    slide.addText(String(item.lead), fitTextOptions({
      x: frame.lead.x, y: frame.lead.y, w: frame.lead.w, h: frame.lead.h,
      fontFace: FONTS.body, fontSize: 13, color: C.dark,
      align: 'left', valign: 'top',
    }));
  }

  const bullets = Array.isArray(item.bullets) ? item.bullets.slice(0, 5) : [];
  if (bullets.length) {
    const runs = [];
    bullets.forEach((b, i) => {
      runs.push({ text: `• ${b}` });
      if (i < bullets.length - 1) runs.push({ text: '\n' });
    });
    slide.addText(runs, fitTextOptions({
      x: frame.bullets.x, y: frame.bullets.y, w: frame.bullets.w, h: frame.bullets.h,
      fontFace: FONTS.body, fontSize: 12.8, color: C.black,
      align: 'left', valign: 'top', paraSpaceAfterPt: 6,
    }));
  }

  if (item.note) {
    slide.addText(String(item.note), fitTextOptions({
      x: frame.note.x, y: frame.note.y, w: frame.note.w, h: frame.note.h,
      fontFace: FONTS.body, fontSize: 11.0, bold: true, color: C.dark,
      align: 'left', valign: 'mid',
    }));
  }
}

/** Рендерит слайд с двумя смысловыми колонками. */
async function addTwoColumnSlide(deck, item, num) {
  const slide = deck.addSlide();
  drawContentShell(slide, item.header, num);
  const imageReady = await hasRenderableSlideImage(item);
  const frameSet = imageReady ? resolveContentFrameForSlide(item, item?.imageResult?.layoutMode || item?.imageSpec?.layoutMode || 'right_panel') : FRAME;
  if (imageReady) addSlideImage(slide, item);

  slide.addText(String(item.title || ''), fitTextOptions({
    x: frameSet.twoTitle.x, y: frameSet.twoTitle.y, w: frameSet.twoTitle.w, h: frameSet.twoTitle.h,
    fontFace: FONTS.body, fontSize: 15.2, bold: true, color: C.black,
    align: 'left', valign: 'mid',
  }));

  slide.addShape('line', {
    x: frameSet.twoDividerX, y: 2.04, w: 0, h: 1.55,
    line: { color: C.white, transparency: 35, width: 1.1 },
  });

  const columns = Array.isArray(item.columns) ? item.columns.slice(0, 2) : [];
  const defs = [
    { frame: frameSet.twoLeft, x: frameSet.twoLeft.x, w: frameSet.twoLeft.w },
    { frame: frameSet.twoRight, x: frameSet.twoRight.x, w: frameSet.twoRight.w },
  ];

  columns.forEach((col, i) => {
    const frame = defs[i].frame;
    slide.addText(String(col.title || ''), fitTextOptions({
      x: frame.x, y: frame.y, w: frame.w, h: 0.25,
      fontFace: FONTS.body, fontSize: 13.2, bold: true, color: C.black,
      align: 'left', valign: 'mid',
    }));

    const items = Array.isArray(col.items) ? col.items.slice(0, 5) : [];
    const runs = [];
    items.forEach((txt, idx) => {
      runs.push({ text: `• ${txt}` });
      if (idx < items.length - 1) runs.push({ text: '\n' });
    });
    slide.addText(runs, fitTextOptions({
      x: frame.x, y: frame.y + 0.34, w: frame.w, h: 1.20,
      fontFace: FONTS.body, fontSize: 11.8, color: C.black,
      align: 'left', valign: 'top', paraSpaceAfterPt: 5,
    }));
  });

  if (item.bottomLine) {
    slide.addText(String(item.bottomLine), fitTextOptions({
      x: frameSet.twoNote.x, y: frameSet.twoNote.y, w: frameSet.twoNote.w, h: frameSet.twoNote.h,
      fontFace: FONTS.body, fontSize: 10.8, bold: true, color: C.dark,
      align: 'left', valign: 'mid',
    }));
  }
}


/** Рендерит checklist-слайд. */
async function addChecklistSlide(deck, item, num) {
  const slide = deck.addSlide();
  drawContentShell(slide, item.header, num);
  const imageReady = await hasRenderableSlideImage(item);
  const frame = imageReady ? resolveContentFrameForSlide(item, item?.imageResult?.layoutMode || item?.imageSpec?.layoutMode || 'right_panel') : FRAME;
  if (imageReady) addSlideImage(slide, item);

  slide.addText(String(item.title || ''), fitTextOptions({
    x: frame.checkTitle.x, y: frame.checkTitle.y, w: frame.checkTitle.w, h: frame.checkTitle.h,
    fontFace: FONTS.body, fontSize: 15.3, bold: true, color: C.black,
    align: 'left', valign: 'mid',
  }));

  const rows = Array.isArray(item.rows) ? item.rows.slice(0, 5) : [];
  rows.forEach((row, idx) => {
    const y = frame.checkRowsTop + idx * frame.checkRowGap;
    slide.addText(row.done ? '☑' : '☐', {
      x: frame.checkBoxX, y: y, w: 0.22, h: 0.20,
      fontFace: FONTS.body, fontSize: 12.2, bold: true, color: C.dark,
      align: 'center', valign: 'mid', margin: 0,
    });
    slide.addText(String(row.text || ''), fitTextOptions({
      x: frame.checkTextX, y, w: frame.checkTextW, h: 0.28,
      fontFace: FONTS.body, fontSize: 12.0, color: C.black,
      align: 'left', valign: 'mid',
    }));
    slide.addText(String(row.owner || ''), fitTextOptions({
      x: frame.checkOwnerX, y, w: frame.checkOwnerW, h: 0.28,
      fontFace: FONTS.body, fontSize: 10.4, color: C.dark,
      align: 'right', valign: 'mid',
    }));
  });

  if (item.note) {
    slide.addText(String(item.note), fitTextOptions({
      x: frame.checkNote.x, y: frame.checkNote.y, w: frame.checkNote.w, h: frame.checkNote.h,
      fontFace: FONTS.body, fontSize: 10.7, italic: true, color: C.dark,
      align: 'left', valign: 'mid',
    }));
  }
}

function addDivider(deck, item, num) {
  const slide = deck.addSlide();
  addFullBg(slide, ASSETS.blankBg);
  addSlideNo(slide, num);
  if (item.header) {
    slide.addText(String(item.header), fitTextOptions({
      x: 3.35, y: 0.20, w: 3.3, h: 0.16,
      fontFace: FONTS.body, fontSize: 8.5, color: C.black,
      align: 'center', valign: 'mid',
    }));
  }
  slide.addText(String(item.title || ''), fitTextOptions({
    x: 2.25, y: 2.20, w: 5.5, h: 0.56,
    fontFace: FONTS.body, fontSize: 21, bold: true, color: C.black,
    align: 'center', valign: 'mid',
  }));
}

function addClosing(deck, item) {
  const slide = deck.addSlide();
  addFullBg(slide, ASSETS.coverBg);
  addStar2(slide);
  const titleBox = addLayeredTitleText(slide, item.title || 'ДОКЛАД ЗАКОНЧИЛ', COVER_LAYOUT.closingTitleBox, { fontSize: 24, charSpace: 0.18, adaptiveBackground: true });
  slide.addShape('line', {
    x: titleBox.x + titleBox.w * 0.11, y: titleBox.y + titleBox.h + 0.07, w: titleBox.w * 0.78, h: 0,
    line: { color: '7F96AE', width: 1.2, transparency: 10 },
  });
}

async function build(inputPath, outputPath) {
  const data = await loadJson(inputPath);
  const deck = ppt();
  addCover(deck, data.cover || {});
  for (const [idx, slide] of (data.slides || []).entries()) {
    const num = idx + 2;
    switch (slide.type) {
      case 'two-column':
        await addTwoColumnSlide(deck, slide, num);
        break;
      case 'checklist':
        await addChecklistSlide(deck, slide, num);
        break;
      case 'divider':
      case 'section':
        addDivider(deck, slide, num);
        break;
      case 'closing':
        addClosing(deck, slide, num);
        break;
      case 'content':
      default:
        await addTextSlide(deck, slide, num);
        break;
    }
  }
  await deck.writeFile({ fileName: outputPath });
}

module.exports = { build, loadJson };

if (require.main === module) {
  const inputPath = process.argv[2] || path.join(__dirname, 'sample-input.json');
  const outputPath = process.argv[3] || path.join(__dirname, 'generated_v8.pptx');

  build(inputPath, outputPath).catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
