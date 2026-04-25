const { CONFIG } = require('./config');
const {
  generateSlideImage,
  getImageServiceHealth,
  warmupImageService,
} = require('./image-provider-kandinsky');

function normalizeProvider(value, fallback = CONFIG.image.provider || 'kandinsky') {
  const candidate = String(value || '').trim().toLowerCase();
  if (candidate === 'kandinsky') return 'kandinsky';
  const normalizedFallback = String(fallback || '').trim().toLowerCase();
  return normalizedFallback === 'kandinsky' ? 'kandinsky' : 'kandinsky';
}

async function generateImageForSlide(params = {}) {
  const provider = normalizeProvider(params?.config?.image?.provider);
  switch (provider) {
    case 'kandinsky':
      return generateSlideImage(params);
    default:
      throw new Error(`Unsupported IMAGE_PROVIDER: ${provider}`);
  }
}

async function warmupImageProvider(params = {}) {
  const provider = normalizeProvider(params?.config?.image?.provider);
  switch (provider) {
    case 'kandinsky':
      return warmupImageService(params);
    default:
      throw new Error(`Unsupported IMAGE_PROVIDER: ${provider}`);
  }
}

async function getImageProviderHealth(params = {}) {
  const provider = normalizeProvider(params?.config?.image?.provider);
  switch (provider) {
    case 'kandinsky':
      return getImageServiceHealth(params);
    default:
      throw new Error(`Unsupported IMAGE_PROVIDER: ${provider}`);
  }
}

module.exports = {
  normalizeProvider,
  generateImageForSlide,
  warmupImageProvider,
  getImageProviderHealth,
};
