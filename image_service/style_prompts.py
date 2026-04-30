from __future__ import annotations

STYLE_PREFIXES = {
    "editorial_realistic": (
        "Editorial realistic illustration for a presentation slide, "
        "credible materials, soft controlled lighting, high detail, "
        "clean composition, main subject on the right, negative space on the left"
    ),
    "corporate_clean_illustration": (
        "Clean corporate illustration for a presentation slide, "
        "polished simplified shapes, minimal business-friendly composition, "
        "main subject on the right, negative space on the left"
    ),
}

STYLE_NEGATIVE_PROMPTS = {
    "editorial_realistic": "text, captions, watermark, logo, ui, infographic labels, collage, low quality",
    "corporate_clean_illustration": "text, captions, watermark, logo, ui, clutter, low quality, photorealistic noise",
}
