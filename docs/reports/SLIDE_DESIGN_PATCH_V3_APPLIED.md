# Slide design patch v3 — applied report

## Goal

Apply the approved v3 slide-design rules without changing the presentation template.

## Implemented rules

- Added `star2.png` as a cropped transparent asset and render it on title and closing slides.
- Use the existing blank cover/title background to remove the old red center star while preserving the approved template shell.
- Add adaptive service-box-style background fields behind the cover title and closing text.
- Keep cover title and closing text vertically centered in the existing beige/white title area.
- Preserve title-slide fields: document type via `cover.additionalInfo`, reporter via `cover.position` + `cover.author`.
- Render year and month in black; month is horizontal and placed under year.
- Remove slide-canvas technical/debug captions from generated design output.
- Derive image generation dimensions from the actual PPTX image frame and pass `widthPx`, `heightPx`, and `aspectRatio` through `imageSpec`.
- Use image target dimensions in Kandinsky provider payload, cache key, diagnostics, and postprocessing.

## Files changed

- `assets/star2.png`
- `presentation-layout.js`
- `generator.js`
- `config.js`
- `image-prompt-builder.js`
- `image-provider-kandinsky.js`
- `image-orchestrator.js`
- `public/index.html`
- `tests/test-cover-layout.js`
- `tests/test-image-layouts.js`
- `tests/test-image-prompt-builder.js`
- `tests/test-image-provider-kandinsky.js`
- `tests/test-image-orchestrator.js`
- `package.json`
- `docs/design/slide_design_patch_plan_v3.md`

## Tests run

- `node tests/test-image-layouts.js`
- `node tests/test-image-prompt-builder.js`
- `node tests/test-image-provider-kandinsky.js`
- `node tests/test-image-orchestrator.js`
- `node tests/test-image-postprocess.js`
- `node tests/test-generator-image-render.js`
- `node tests/test-cover-layout.js`
- `node tests/test-request-options.js`
- `node tests/test-ui-image-options.js`
- `node tests/test-pipeline.mjs`
- deployment/static tests individually through `test-kandinsky-offline-smoke-check`

## Results

Targeted design/image/generator tests passed.

`npm run test:smoke` was attempted but this sandbox times out during long aggregate npm chains. The same affected tests were run individually; the design-relevant tests passed. `tests/test-worker-queue.mjs` timed out in this sandbox because it depends on timer/polling process orchestration; this was not caused by the slide-design patch.

## Residual risks

- Real Kandinsky Lite runtime was not executed here; the patch passes computed dimensions into the provider payload and expects the runtime to honor them within model limits.
- The base cover background uses the existing blank title template background plus `star2.png`; visual acceptance should be confirmed in PowerPoint on the target machine.
