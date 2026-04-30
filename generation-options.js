const { resolveGenerationOptions, resolveImageOptions } = require('./request-options');

function collectGenerationOptionsFromBody(body = {}) {
  const imageOptions = resolveImageOptions({
    imageEnabled: body.imageEnabled,
    imageStyleMode: body.imageStyleMode,
    imageSelectionMode: body.imageSelectionMode,
  });

  const baseOptions = resolveGenerationOptions({
    request: body.request || body.prompt || body.topic || '',
    topic: body.topic,
    position: body.position,
    author: body.author,
    additionalInfo: body.additionalInfo,
    useRag: body.useRag,
    goal: body.goal,
    requiredSections: body.requiredSections,
    imageEnabled: imageOptions.enabled,
    imageStyleMode: imageOptions.styleMode,
    imageSelectionMode: imageOptions.selectionMode,
  });

  return {
    ...baseOptions,
    imageOptions,
    ragEmbeddingProvider: String(body.ragEmbeddingProvider || '').trim() || undefined,
    ragEmbeddingModel: String(body.ragEmbeddingModel || '').trim() || undefined,
  };
}

module.exports = {
  collectGenerationOptionsFromBody,
};
