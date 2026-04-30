class ProgressTracker {
  constructor({ onProgress, totalUnits = 0, completedUnits = 0 } = {}) {
    this.onProgress = typeof onProgress === 'function' ? onProgress : null;
    this.totalUnits = Math.max(1, Number(totalUnits) || 0);
    this.completedUnits = Math.max(0, Math.min(this.totalUnits, Number(completedUnits) || 0));
    this.lastPercent = -1;
    this.state = {};
  }

  ensureTotal(minTotal) {
    const next = Math.max(1, Number(minTotal) || 0);
    if (next > this.totalUnits) this.totalUnits = next;
    return this.totalUnits;
  }

  addTotalUnits(extraUnits = 0) {
    const extra = Math.max(0, Number(extraUnits) || 0);
    this.totalUnits = Math.max(1, this.totalUnits + extra);
    return this.totalUnits;
  }

  getPercent() {
    return Number(((this.completedUnits / Math.max(1, this.totalUnits)) * 100).toFixed(2));
  }

  getSnapshot() {
    return {
      completedUnits: this.completedUnits,
      totalUnits: this.totalUnits,
      percent: this.getPercent(),
    };
  }

  current(stage, message, extra = {}) {
    return this.emit(stage, message, extra);
  }

  step(units = 1, stage, message, extra = {}) {
    const increment = Math.max(0, Number(units) || 0);
    this.completedUnits = Math.min(this.totalUnits, this.completedUnits + increment);
    return this.emit(stage, message, extra);
  }

  emit(stage, message, extra = {}) {
    const snapshot = {
      stage,
      message,
      ...this.getSnapshot(),
      ...extra,
    };
    this.state = snapshot;
    if (this.onProgress) this.onProgress(snapshot);
    this.lastPercent = snapshot.percent;
    return snapshot;
  }
}

module.exports = {
  ProgressTracker,
};
