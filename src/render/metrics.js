const DEFAULT_CAPACITY = 180;
const DEFAULT_FRAME_BUDGET = 1000 / 60;
const FRAME_VALID = 1;
const RENDER_VALID = 2;

const finite = value => typeof value === 'number' && Number.isFinite(value);
const clock = () => (
  typeof performance === 'object' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now()
);

function validCapacity(value, fallback = DEFAULT_CAPACITY) {
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

function percentileFromSorted(sorted, count, quantile) {
  if (count === 0) return 0;
  if (count === 1) return sorted[0];
  const position = (count - 1) * Math.min(1, Math.max(0, quantile));
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  if (lower === upper) return sorted[lower];
  const amount = position - lower;
  return sorted[lower] + (sorted[upper] - sorted[lower]) * amount;
}

function summarize(source, flags, mask, scratch) {
  let count = 0;
  let sum = 0;
  let minimum = Infinity;
  let maximum = -Infinity;
  for (let index = 0; index < source.length; index += 1) {
    if ((flags[index] & mask) === 0) continue;
    const value = source[index];
    scratch[count] = value;
    count += 1;
    sum += value;
    minimum = Math.min(minimum, value);
    maximum = Math.max(maximum, value);
  }

  if (count === 0) {
    return Object.freeze({
      count: 0,
      min: 0,
      max: 0,
      average: 0,
      p50: 0,
      p90: 0,
      p95: 0,
      p99: 0,
    });
  }

  const sorted = scratch.subarray(0, count);
  sorted.sort();
  return Object.freeze({
    count,
    min: minimum,
    max: maximum,
    average: sum / count,
    p50: percentileFromSorted(sorted, count, 0.5),
    p90: percentileFromSorted(sorted, count, 0.9),
    p95: percentileFromSorted(sorted, count, 0.95),
    p99: percentileFromSorted(sorted, count, 0.99),
  });
}

/** Returns a linear-interpolated percentile without changing the input. */
export function percentile(values, quantile) {
  if (!values || typeof values.length !== 'number') {
    throw new TypeError('percentile requires an array or typed array.');
  }
  const q = quantile > 1 ? quantile / 100 : quantile;
  if (!finite(q) || q < 0 || q > 1) throw new RangeError('quantile must be between 0 and 1 (or 0 and 100).');

  const scratch = new Float64Array(values.length);
  let count = 0;
  for (let index = 0; index < values.length; index += 1) {
    const value = Number(values[index]);
    if (!finite(value)) continue;
    scratch[count] = value;
    count += 1;
  }
  scratch.subarray(0, count).sort();
  return percentileFromSorted(scratch, count, q);
}

/** Returns p50/p90/p95/p99 and range statistics for finite input values. */
export function percentileSnapshot(values) {
  if (!values || typeof values.length !== 'number') {
    throw new TypeError('percentileSnapshot requires an array or typed array.');
  }
  const source = new Float64Array(values.length);
  const flags = new Uint8Array(values.length);
  const scratch = new Float64Array(values.length);
  for (let index = 0; index < values.length; index += 1) {
    const value = Number(values[index]);
    if (!finite(value)) continue;
    source[index] = value;
    flags[index] = FRAME_VALID;
  }
  return summarize(source, flags, FRAME_VALID, scratch);
}

/**
 * A fixed-size paired ring. Public timing storage remains typed and never
 * grows; snapshots reuse typed scratch buffers for sorting.
 */
export class FrameTimingRing {
  constructor(capacity = DEFAULT_CAPACITY) {
    this.capacity = validCapacity(capacity);
    this.frameTimes = new Float64Array(this.capacity);
    this.renderTimes = new Float64Array(this.capacity);
    this._flags = new Uint8Array(this.capacity);
    this._frameScratch = new Float64Array(this.capacity);
    this._renderScratch = new Float64Array(this.capacity);
    this._writeIndex = 0;
    this.size = 0;
    this.total = 0;
  }

  push(frameMs, renderMs) {
    const hasFrame = finite(frameMs) && frameMs >= 0;
    const hasRender = finite(renderMs) && renderMs >= 0;
    if (!hasFrame && !hasRender) return false;

    const index = this._writeIndex;
    let flags = 0;
    if (hasFrame) {
      this.frameTimes[index] = frameMs;
      flags |= FRAME_VALID;
    } else {
      this.frameTimes[index] = 0;
    }
    if (hasRender) {
      this.renderTimes[index] = renderMs;
      flags |= RENDER_VALID;
    } else {
      this.renderTimes[index] = 0;
    }
    this._flags[index] = flags;
    this._writeIndex = (index + 1) % this.capacity;
    this.size = Math.min(this.capacity, this.size + 1);
    this.total += 1;
    return true;
  }

  clear() {
    this._flags.fill(0);
    this._writeIndex = 0;
    this.size = 0;
    this.total = 0;
  }

  snapshot() {
    const frame = summarize(this.frameTimes, this._flags, FRAME_VALID, this._frameScratch);
    const render = summarize(this.renderTimes, this._flags, RENDER_VALID, this._renderScratch);
    return Object.freeze({
      capacity: this.capacity,
      size: this.size,
      total: this.total,
      frame,
      render,
    });
  }

  percentileSnapshot() {
    return this.snapshot();
  }

  budgetSnapshot(frameBudgetMs = DEFAULT_FRAME_BUDGET) {
    if (!finite(frameBudgetMs) || frameBudgetMs <= 0) {
      throw new RangeError('frameBudgetMs must be positive and finite.');
    }
    let overBudgetFrames = 0;
    let droppedFrames = 0;
    for (let index = 0; index < this.capacity; index += 1) {
      if ((this._flags[index] & FRAME_VALID) === 0) continue;
      const value = this.frameTimes[index];
      if (value > frameBudgetMs) overBudgetFrames += 1;
      droppedFrames += Math.max(0, Math.round(value / frameBudgetMs) - 1);
    }
    return Object.freeze({ frameBudgetMs, overBudgetFrames, droppedFrames });
  }
}

function readRecord(sample, secondValue) {
  if (sample && typeof sample === 'object') {
    return {
      frameMs: sample.frameMs ?? sample.frameTime ?? sample.frameInterval ?? sample.interval,
      renderMs: sample.renderMs ?? sample.renderTime ?? sample.duration,
      timestamp: sample.now ?? sample.timestamp ?? sample.time,
      metadata: sample,
    };
  }
  if (finite(sample) && finite(secondValue)) {
    return { frameMs: sample, renderMs: secondValue, timestamp: NaN, metadata: null };
  }
  return { frameMs: NaN, renderMs: sample, timestamp: NaN, metadata: null };
}

/** Collects frame intervals and render durations in a fixed-size timing ring. */
export class RenderMetrics {
  constructor(options = {}) {
    if (typeof options === 'number') options = { sampleLimit: options };
    const capacity = validCapacity(options.sampleLimit ?? options.capacity);
    this.ring = new FrameTimingRing(capacity);
    this.timings = this.ring;
    this.capacity = capacity;
    this.frameBudgetMs = finite(options.frameBudgetMs) && options.frameBudgetMs > 0
      ? options.frameBudgetMs
      : DEFAULT_FRAME_BUDGET;
    this.maxDerivedFrameMs = finite(options.maxDerivedFrameMs) && options.maxDerivedFrameMs > 0
      ? options.maxDerivedFrameMs
      : 250;
    this.startedAt = clock();
    this.lastTimestamp = NaN;
    this.frames = 0;
    this.latestRenderer = 'pending';
    this.latestQuality = 'pending';
    this.latestDrawCalls = null;
    this.latestTriangles = null;
  }

  _rememberMetadata(metadata) {
    if (!metadata || typeof metadata !== 'object') return;
    if (typeof metadata.renderer === 'string') this.latestRenderer = metadata.renderer;
    if (typeof metadata.quality === 'string') this.latestQuality = metadata.quality;
    const rendererStats = metadata.rendererStats ?? metadata.stats;
    if (rendererStats && typeof rendererStats === 'object') {
      const drawCalls = rendererStats.drawCalls ?? rendererStats.totals?.drawCalls;
      const triangles = rendererStats.triangles
        ?? rendererStats.faces
        ?? rendererStats.scene?.triangles;
      if (finite(drawCalls)) this.latestDrawCalls = drawCalls;
      if (finite(triangles)) this.latestTriangles = triangles;
    }
    if (finite(metadata.drawCalls)) this.latestDrawCalls = metadata.drawCalls;
    if (finite(metadata.triangles)) this.latestTriangles = metadata.triangles;
  }

  recordFrame(sample, secondValue) {
    const record = readRecord(sample, secondValue);
    let frameMs = Number(record.frameMs);
    const renderMs = Number(record.renderMs);
    const timestamp = Number(record.timestamp);
    const hasExplicitFrame = finite(frameMs) && frameMs >= 0;

    if (!hasExplicitFrame && finite(timestamp) && finite(this.lastTimestamp)) {
      const interval = timestamp - this.lastTimestamp;
      if (interval > 0 && interval <= this.maxDerivedFrameMs) frameMs = interval;
    }
    if (finite(timestamp)) this.lastTimestamp = timestamp;

    const pushed = this.ring.push(frameMs, renderMs);
    if (!pushed) return false;
    this.frames += 1;
    this._rememberMetadata(record.metadata);
    return true;
  }

  record(sample, secondValue) {
    return this.recordFrame(sample, secondValue);
  }

  sample(sample, secondValue) {
    return this.recordFrame(sample, secondValue);
  }

  snapshot() {
    const timing = this.ring.snapshot();
    const budget = this.ring.budgetSnapshot(this.frameBudgetMs);
    const frame = timing.frame;
    const render = timing.render;
    const averageFrameMs = frame.average;
    const fps = averageFrameMs > 0 ? 1000 / averageFrameMs : 0;

    return Object.freeze({
      frames: this.frames,
      sampleSize: Math.max(frame.count, render.count),
      frameSamples: frame.count,
      renderSamples: render.count,
      capacity: timing.capacity,
      averageFrameMs,
      minFrameMs: frame.min,
      maxFrameMs: frame.max,
      p50FrameMs: frame.p50,
      p90FrameMs: frame.p90,
      p95FrameMs: frame.p95,
      p99FrameMs: frame.p99,
      averageRenderMs: render.average,
      minRenderMs: render.min,
      maxRenderMs: render.max,
      p50RenderMs: render.p50,
      p90RenderMs: render.p90,
      p95RenderMs: render.p95,
      p99RenderMs: render.p99,
      fps,
      frameBudgetMs: budget.frameBudgetMs,
      overBudgetFrames: budget.overBudgetFrames,
      droppedFrames: budget.droppedFrames,
      elapsedMs: Math.max(0, clock() - this.startedAt),
      renderer: this.latestRenderer,
      quality: this.latestQuality,
      drawCalls: this.latestDrawCalls,
      triangles: this.latestTriangles,
      frame,
      render,
    });
  }

  getMetrics() {
    return this.snapshot();
  }

  getStats() {
    return this.snapshot();
  }

  reset() {
    this.ring.clear();
    this.startedAt = clock();
    this.lastTimestamp = NaN;
    this.frames = 0;
    this.latestRenderer = 'pending';
    this.latestQuality = 'pending';
    this.latestDrawCalls = null;
    this.latestTriangles = null;
  }
}

export function createMetrics(options) {
  return new RenderMetrics(options);
}

export const createRenderMetrics = createMetrics;
export const Metrics = RenderMetrics;
export const TimingRing = FrameTimingRing;
