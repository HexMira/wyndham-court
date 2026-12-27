const MODES = Object.freeze(['auto', 'high', 'balanced', 'low']);
const LEVELS = Object.freeze(['low', 'balanced', 'high']);

const PROFILES = Object.freeze({
  high: Object.freeze({
    name: 'high',
    pixelRatio: 2,
    lodMoving: 'medium',
    lodSettled: 'high',
    renderScaleMoving: 0.9,
    renderScaleSettled: 1,
    targetFps: 60,
    antialias: true,
    shadows: true,
    textureScale: 1,
  }),
  balanced: Object.freeze({
    name: 'balanced',
    pixelRatio: 1.5,
    lodMoving: 'low',
    lodSettled: 'medium',
    renderScaleMoving: 0.75,
    renderScaleSettled: 0.9,
    targetFps: 60,
    antialias: true,
    shadows: true,
    textureScale: 0.75,
  }),
  low: Object.freeze({
    name: 'low',
    pixelRatio: 1,
    lodMoving: 'low',
    lodSettled: 'low',
    renderScaleMoving: 0.55,
    renderScaleSettled: 0.7,
    targetFps: 30,
    antialias: false,
    shadows: false,
    textureScale: 0.5,
  }),
});

const finite = value => typeof value === 'number' && Number.isFinite(value);
const clamp = (value, minimum, maximum) => Math.min(maximum, Math.max(minimum, value));

function positiveInteger(value, fallback) {
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

function validMode(value) {
  return MODES.includes(value);
}

function sampleValues(sample, secondValue) {
  if (sample && typeof sample === 'object') {
    return {
      renderMs: sample.renderMs ?? sample.renderTime ?? sample.duration,
      frameMs: sample.frameMs ?? sample.frameTime ?? sample.frameInterval ?? sample.interval,
      now: sample.now ?? sample.timestamp ?? sample.time,
      moving: sample.moving,
    };
  }
  if (finite(sample) && finite(secondValue)) {
    return { frameMs: sample, renderMs: secondValue, now: NaN, moving: undefined };
  }
  return { frameMs: NaN, renderMs: sample, now: NaN, moving: undefined };
}

/**
 * Selects LOD and render scale, with asymmetric hysteresis for automatic mode.
 * Downgrades react quickly; upgrades require a longer period of spare budget.
 */
export class QualityController {
  constructor(options = {}) {
    if (typeof options === 'string') options = { mode: options };
    const requestedMode = options.mode ?? 'auto';
    if (!validMode(requestedMode)) {
      throw new RangeError(`Unknown quality mode: ${requestedMode}`);
    }

    this._mode = requestedMode;
    this._effective = requestedMode === 'auto' ? 'balanced' : requestedMode;
    this._moving = Boolean(options.moving);
    this._onChange = typeof options.onChange === 'function' ? options.onChange : null;

    this._degradeFrames = positiveInteger(options.degradeFrames, 24);
    this._upgradeFrames = positiveInteger(options.upgradeFrames, 180);
    this._cooldownFrames = positiveInteger(options.cooldownFrames, 90);
    this._poorRenderRatio = finite(options.poorRenderRatio) ? options.poorRenderRatio : 0.95;
    this._poorFrameRatio = finite(options.poorFrameRatio) ? options.poorFrameRatio : 1.12;
    this._goodRenderRatio = finite(options.goodRenderRatio) ? options.goodRenderRatio : 0.55;
    this._goodFrameRatio = finite(options.goodFrameRatio) ? options.goodFrameRatio : 1.08;
    this._maxFrameInterval = finite(options.maxFrameIntervalMs)
      ? Math.max(0, options.maxFrameIntervalMs)
      : 250;
    this._minimumScaleBias = clamp(
      finite(options.minimumScaleBias) ? options.minimumScaleBias : 0.7,
      0.5,
      1,
    );

    this._badFrames = 0;
    this._goodFrames = 0;
    this._cooldown = 0;
    this._scaleBias = 1;
    this._samples = 0;
    this._lastSampleAt = NaN;
    this._averageRenderMs = 0;
    this._averageFrameMs = 0;
    this._renderSamples = 0;
    this._frameSamples = 0;
    this._revision = 0;

    this._pacingFps = 0;
    this._nextFrameAt = NaN;
    this._lastPacedAt = NaN;
  }

  get mode() {
    return this._mode;
  }

  get effective() {
    return this._effective;
  }

  get targetFps() {
    return PROFILES[this._effective].targetFps;
  }

  setMode(mode) {
    if (!validMode(mode)) return false;
    if (mode === this._mode) return true;

    const previous = this.snapshot();
    this._mode = mode;
    this._effective = mode === 'auto' ? 'balanced' : mode;
    this._scaleBias = 1;
    this._badFrames = 0;
    this._goodFrames = 0;
    this._cooldown = 0;
    this._revision += 1;
    this.resetPacing();
    this._emitChange(previous);
    return true;
  }

  setQuality(mode) {
    return this.setMode(mode);
  }

  setMoving(value) {
    const next = Boolean(value);
    if (next === this._moving) return false;
    const previous = this.getProfile(this._moving);
    this._moving = next;
    this._revision += 1;
    this._emitChange(previous);
    return true;
  }

  _emitChange(previous) {
    if (!this._onChange) return;
    this._onChange(this.snapshot(), previous);
  }

  _setEffective(level) {
    if (level === this._effective) return false;
    this._effective = level;
    this._scaleBias = 1;
    this._revision += 1;
    this.resetPacing();
    return true;
  }

  _downgrade() {
    const index = LEVELS.indexOf(this._effective);
    if (index > 0) return this._setEffective(LEVELS[index - 1]);
    if (this._scaleBias > this._minimumScaleBias) {
      this._scaleBias = Math.max(this._minimumScaleBias, this._scaleBias - 0.1);
      this._revision += 1;
      return true;
    }
    return false;
  }

  _upgrade() {
    if (this._effective === 'low' && this._scaleBias < 1) {
      this._scaleBias = Math.min(1, this._scaleBias + 0.1);
      this._revision += 1;
      return true;
    }
    const index = LEVELS.indexOf(this._effective);
    if (index >= 0 && index < LEVELS.length - 1) return this._setEffective(LEVELS[index + 1]);
    return false;
  }

  recordFrame(sample, secondValue) {
    const values = sampleValues(sample, secondValue);
    let renderMs = Number(values.renderMs);
    let frameMs = Number(values.frameMs);
    const now = Number(values.now);

    if (values.moving != null) this._moving = Boolean(values.moving);
    if (!finite(frameMs) && finite(now) && finite(this._lastSampleAt)) {
      const interval = now - this._lastSampleAt;
      if (interval > 0 && interval <= this._maxFrameInterval) frameMs = interval;
    }
    if (finite(now)) this._lastSampleAt = now;

    const hasRender = finite(renderMs) && renderMs >= 0;
    const hasFrame = finite(frameMs) && frameMs > 0 && frameMs <= this._maxFrameInterval;
    if (!hasRender && !hasFrame) return false;

    this._samples += 1;
    if (hasRender) {
      this._renderSamples += 1;
      const weight = this._renderSamples === 1 ? 1 : 0.08;
      this._averageRenderMs += (renderMs - this._averageRenderMs) * weight;
    } else {
      renderMs = NaN;
    }
    if (hasFrame) {
      this._frameSamples += 1;
      const weight = this._frameSamples === 1 ? 1 : 0.08;
      this._averageFrameMs += (frameMs - this._averageFrameMs) * weight;
    } else {
      frameMs = NaN;
    }

    if (this._mode !== 'auto') return false;
    if (this._cooldown > 0) {
      this._cooldown -= 1;
      return false;
    }

    const budget = 1000 / this.targetFps;
    const renderRatio = hasRender ? renderMs / budget : 0;
    const frameRatio = hasFrame ? frameMs / budget : 0;
    const poor = renderRatio > this._poorRenderRatio || frameRatio > this._poorFrameRatio;
    const good = hasRender
      && renderRatio < this._goodRenderRatio
      && (!hasFrame || frameRatio < this._goodFrameRatio);

    if (poor) {
      this._badFrames += renderRatio > 1.5 || frameRatio > 1.5 ? 2 : 1;
      this._goodFrames = Math.max(0, this._goodFrames - 2);
    } else if (good) {
      this._goodFrames += 1;
      this._badFrames = Math.max(0, this._badFrames - 1);
    } else {
      this._badFrames = Math.max(0, this._badFrames - 1);
      this._goodFrames = Math.max(0, this._goodFrames - 1);
    }

    let changed = false;
    const previous = this.snapshot();
    if (this._badFrames >= this._degradeFrames) {
      changed = this._downgrade();
    } else if (this._goodFrames >= this._upgradeFrames) {
      changed = this._upgrade();
    }

    if (!changed) return false;
    this._badFrames = 0;
    this._goodFrames = 0;
    this._cooldown = this._cooldownFrames;
    this._emitChange(previous);
    return true;
  }

  sample(value, secondValue) {
    return this.recordFrame(value, secondValue);
  }

  update(value, secondValue) {
    return this.recordFrame(value, secondValue);
  }

  getProfile(options = {}) {
    const moving = typeof options === 'boolean'
      ? options
      : options && Object.prototype.hasOwnProperty.call(options, 'moving')
        ? Boolean(options.moving)
        : this._moving;
    const base = PROFILES[this._effective];
    const scale = moving ? base.renderScaleMoving : base.renderScaleSettled;
    const renderScale = Number(clamp(scale * this._scaleBias, 0.5, 1).toFixed(3));
    const lod = moving ? base.lodMoving : base.lodSettled;

    return Object.freeze({
      mode: this._mode,
      effective: this._effective,
      level: this._effective,
      name: this._effective,
      moving,
      lod,
      lodMoving: base.lodMoving,
      lodSettled: base.lodSettled,
      renderScale,
      renderScaleMoving: Number(clamp(base.renderScaleMoving * this._scaleBias, 0.5, 1).toFixed(3)),
      renderScaleSettled: Number(clamp(base.renderScaleSettled * this._scaleBias, 0.5, 1).toFixed(3)),
      pixelRatio: base.pixelRatio,
      targetFps: base.targetFps,
      frameIntervalMs: 1000 / base.targetFps,
      pacing: base.targetFps === 30 ? '30fps' : '60fps',
      antialias: base.antialias,
      shadows: base.shadows,
      textureScale: base.textureScale,
    });
  }

  getQuality(options = {}) {
    return this.getProfile(options);
  }

  snapshot(options = {}) {
    const profile = this.getProfile(options);
    return Object.freeze({
      ...profile,
      samples: this._samples,
      averageFrameMs: this._frameSamples ? this._averageFrameMs : 0,
      averageRenderMs: this._renderSamples ? this._averageRenderMs : 0,
      badFrames: this._badFrames,
      goodFrames: this._goodFrames,
      cooldownFrames: this._cooldown,
      revision: this._revision,
    });
  }

  /**
   * Returns true only on the next 60 Hz or 30 Hz pacing slot. This lets a
   * single RAF loop skip alternating callbacks at 30 fps without timer drift.
   */
  shouldRender(timestamp) {
    if (!finite(timestamp)) throw new TypeError('shouldRender requires a finite timestamp.');
    const fps = this.targetFps;
    const interval = 1000 / fps;
    if (fps !== this._pacingFps || !finite(this._nextFrameAt)) {
      this._pacingFps = fps;
      this._lastPacedAt = timestamp;
      this._nextFrameAt = timestamp + interval;
      return true;
    }

    const tolerance = Math.min(1, interval * 0.08);
    if (timestamp + tolerance < this._nextFrameAt) return false;

    const lateness = timestamp - this._nextFrameAt;
    if (lateness > interval * 4) {
      this._nextFrameAt = timestamp + interval;
    } else {
      const elapsedSlots = Math.max(1, Math.floor(lateness / interval) + 1);
      this._nextFrameAt += elapsedSlots * interval;
    }
    this._lastPacedAt = timestamp;
    return true;
  }

  pace(timestamp) {
    const render = this.shouldRender(timestamp);
    return Object.freeze({
      render,
      targetFps: this.targetFps,
      frameIntervalMs: 1000 / this.targetFps,
      nextFrameAt: this._nextFrameAt,
      delayMs: Math.max(0, this._nextFrameAt - timestamp),
    });
  }

  nextFrameDelay(timestamp) {
    if (!finite(timestamp)) throw new TypeError('nextFrameDelay requires a finite timestamp.');
    return finite(this._nextFrameAt) ? Math.max(0, this._nextFrameAt - timestamp) : 0;
  }

  resetPacing(timestamp) {
    this._pacingFps = 0;
    this._lastPacedAt = NaN;
    this._nextFrameAt = finite(timestamp) ? timestamp : NaN;
  }
}

export function createQualityController(options) {
  return new QualityController(options);
}

export const QUALITY_MODES = MODES;
export const QUALITY_PROFILES = PROFILES;
