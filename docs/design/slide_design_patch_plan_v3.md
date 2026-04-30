# Slide design patch plan v3 — draft only, not applied to project

## Status

This document is the saved working plan for the future slide-design patch. It is a design/specification draft only. The project code must not be changed until the plan is approved.

## Hard rule 0 — presentation template must not change

The existing presentation template geometry, backgrounds, content shells, safe areas, slide numbering, headers, and title/closing slide structure are fixed. The patch may only:

- replace the old red center star on title/closing with the provided `star2.png`;
- correct placement, color, and data binding of existing title-slide fields;
- calculate image generation dimensions from existing image frames;
- update renderer logic so assets are placed correctly inside the existing template.

The patch must not redesign the template, change page size, change content slide shell, change header geometry, or introduce a new visual theme.

## Hard rule 1 — generated images must not be squeezed or stretched

Images must be generated with the same aspect ratio as the final PPTX frame. The pipeline must calculate target image dimensions from the selected layout frame before calling the image provider.

Required flow:

```text
slide image layout frame -> aspect ratio -> target width/height px -> image provider -> postprocess -> PPTX insertion
```

Acceptance criteria:

- Every `imageSpec` passed to the provider contains `widthPx`, `heightPx`, and `aspectRatio`.
- Source raster aspect ratio matches the target layout frame.
- PPTX insertion may use the frame dimensions, but the source image must already be proportional to that frame.
- No universal square fallback such as 1024x1024 is allowed for non-square frames.
- Image quality must be high enough for PowerPoint projection. Draft default: 400 px per inch with clamping if the provider has limits.

Recommended calculation:

```text
widthPx  = round(frame.w * IMAGE_TARGET_PPI)
heightPx = round(frame.h * IMAGE_TARGET_PPI)
aspectRatio = frame.w / frame.h
```

Default:

```text
IMAGE_TARGET_PPI = 400
```

## Hard rule 2 — title/closing red star replacement

The old red center outline star on the title and closing slide must be removed. It must be replaced by the provided `star2.png`.

Placement rules:

- Use the existing title/closing background area; do not change the template itself.
- Use `star2.png` as a separate image layer.
- Preserve star proportions. Changing aspect ratio is forbidden.
- Use the visible alpha bounding box of `star2.png` for layout calculations, not transparent canvas padding.
- Place the star across the white/beige title area with horizontal margins of 1 cm from the slide left and right boundaries.
- The same rule applies to title and closing slides.

Formula for a 10 inch wide slide:

```text
marginCm = 1
marginIn = marginCm / 2.54
starX = marginIn
starW = slideW - 2 * marginIn
starH = starW / starVisibleAspectRatio
```

## Hard rule 3 — title text vertical alignment

The title text on the cover slide must be vertically centered inside the white/beige title area of the existing template.

Acceptance criteria:

- Do not keep the title artificially high in the old position if it is not visually centered.
- The title box must use `valign: 'mid'`.
- The title baseline must visually sit in the center of the white/beige working area, not in the top half.
- The same principle applies to the closing text.

## Hard rule 4 — no technical captions on slides

Generated slides must not contain implementation/debug captions such as:

```text
star box: x=0.39, w=9.21
source: 856x1352 px
frame: right_panel
```

Technical values may appear in debug artifacts or documentation, but not on the slide canvas.

## Hard rule 5 — restore title-slide user fields

The project already has a title-slide input chain that must be preserved and made visible in design previews.

Current functions found in project:

- `public/index.html`: title slide settings contain `position`, `author`, and `additionalInfo`.
- `public/app.js`: `appendCommonFields()` sends `position`, `author`, and `additionalInfo` in `FormData`.
- `generation-options.js`: request options include `position`, `author`, and `additionalInfo`.
- `generate-from-topic.mjs`: `normalizeCover()` maps those values into `cover.position`, `cover.author`, and `cover.additionalInfo`.
- `generator.js`: `addCover()` renders `cover.additionalInfo` through the service box and renders `[cover.position, cover.author]` in the author block.

Required design behaviour:

- The title slide must show the field for document type.
- The title slide must show who is reporting.
- The design patch must not remove or hide these existing fields.
- UI wording may be clarified in a later patch:
  - `position`/`author` can be shown to the user as “Кто докладывает”.
  - `additionalInfo` can be used for “Тип документа” or split into an explicit `documentType` field if approved.

Preview mapping used in the design sample:

```text
Тип документа -> cover.additionalInfo / service box
Кто докладывает -> cover.position + cover.author / author box
```

## Hard rule 6 — year and month placement

The year and month fields on the title slide must be black.

Required behaviour:

- `year` uses black font.
- `month` uses black font.
- `month` must be horizontal.
- `month` must be moved under `year`.
- No rotation for the month field.

Existing template geometry may be reused, but the month must no longer be vertical.

## Planned implementation files

Expected future patch scope:

```text
presentation-layout.js
image-prompt-builder.js
image-orchestrator.js
image-postprocess.js
generator.js
generate-from-topic.mjs
request-options.js / generation-options.js if explicit documentType is approved
public/index.html / public/app.js if UI labels are changed
tests/test-image-layouts.js
tests/test-image-prompt-builder.js
tests/test-generator-image-render.js
tests/test-cover-layout.js or new equivalent
```

## Tests required when patch is applied

Minimum required tests:

```bash
node tests/test-image-layouts.js
node tests/test-image-prompt-builder.js
node tests/test-generator-image-render.js
node tests/test-request-options.js
npm run test:smoke
```

New tests to add:

```text
- cover star uses star2 with locked aspect ratio;
- old center red star asset is not used on cover/closing;
- cover title is vertically centered in the beige/white area;
- year and month are black;
- month is horizontal and below year;
- document type and reporter fields are present on cover;
- image target pixel dimensions are derived from the selected layout frame.
```

## Current decision state

Approved for the plan:

- Do not change the presentation template.
- Replace the old red star with `star2.png`.
- Preserve star proportions.
- Use 1 cm left/right margins for star width.
- Generate images proportionally to their final PPTX frame.
- Do not print technical/debug labels on slides.
- Restore title-slide fields for document type and reporter.
- Make year/month black; month horizontal under year.

Not yet applied:

- No project source files have been patched by this design-plan update.

## Hard rule 6a — closing text background field

Only one additional visual rule is added to the approved v3 plan: the final slide text `ДОКЛАД ЗАКОНЧИЛ` must receive a background field matching the visual style of the existing `Тип документа` field.

Strict constraints:

- Do not change the presentation template.
- Do not move or resize the title/closing slide background.
- Do not change `star2.png` placement rules.
- Do not change the closing text content.
- Add only a background field behind `ДОКЛАД ЗАКОНЧИЛ`.
- The background field must use the same style family as `Тип документа`: light blue/grey fill, subtle border, semi-transparent overlay.
- The background must adapt to the closing text width and height.
- The closing text must remain centered in the existing beige/white title area.
- No technical captions or debug labels are allowed on the slide canvas.

Implementation intent for the future patch:

```text
addLayeredTitle(slide, 'ДОКЛАД\nЗАКОНЧИЛ', { background: true })
```

This rule applies only to the final closing slide. No other v5 title-field mechanics or new template changes are approved.

## Kandinsky Lite image-size note

The image pipeline plan remains: calculate target image dimensions from the existing PPTX layout frame and pass them to Kandinsky/Image provider. Kandinsky 5.0 Image Lite exposes `height` and `width` parameters in the Diffusers pipeline and official examples, and model documentation describes 1K resolution outputs such as 1280x768 and 1024x1024. Future implementation must still validate runtime limits and actual returned image dimensions before PPTX insertion.

## Applied implementation note

This plan has now been applied to the project code in the slide-design patch run.
The implementation preserves the existing template shell and applies the approved overlay rules through `generator.js`, `presentation-layout.js`, and image pipeline modules.
