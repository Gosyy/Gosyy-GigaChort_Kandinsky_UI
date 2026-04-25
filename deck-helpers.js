function computeDeckCounts(totalSlides) {
  const total = Math.max(3, Number(totalSlides || 10));
  return {
    totalSlides: total,
    contentSlides: Math.max(1, total - 2),
    hasCover: true,
    hasClosing: true,
  };
}

module.exports = {
  computeDeckCounts,
};
