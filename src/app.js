import buildScene, {
  LIGHTS as MODEL_LIGHTS,
  MATERIAL_IDS,
  PALETTES as MODEL_PALETTES,
} from './model/scene.js';
import { MATERIALS } from './model/materials.js';
import { createWebGLRenderer as createWebGLRendererBackend } from './render/webgl.js';
import { createSvgRenderer as createSVGRendererBackend } from './render/svg.js';
import { QualityController } from './render/quality.js';
import { createMetrics } from './render/metrics.js';
import {
  createAppState,
  isValidQualityMode,
  stateToSearchParams,
} from './state.js';
import { createInputController } from './input.js';

const RENDERERS = Object.freeze({
  createWebGLRenderer: createWebGLRendererBackend,
  createSVGRenderer: createSVGRendererBackend,
  QualityController,
  createMetrics,
});
const TRANSLUCENT_MATERIAL_IDS = Object.freeze(
  MATERIALS.filter(material => material.opacity < 1).map(material => material.id),
);

const DEFAULT_PALETTES = Object.freeze({
  day: Object.freeze({
    top: '#9eb9ce', mid: '#c8d6dc', bottom: '#d8e0e2', fog: '#c4d0d2',
    concrete: '#c4c7c1', shadow: '#4f5b64', glass: '#536b77', dark: '#293741',
    frame: '#dde1de', ground: '#a4aead', brick: '#716e69', wood: '#494038',
    light: '#e8d3a0', fogStart: 17, fogEnd: 37,
  }),
  dusk: Object.freeze({
    top: '#344b67', mid: '#778495', bottom: '#c3b6ac', fog: '#b8b8b3',
    concrete: '#b8b8b2', shadow: '#46515d', glass: '#3d515e', dark: '#26333f',
    frame: '#d1d3d0', ground: '#747e80', brick: '#625e5a', wood: '#3d3836',
    light: '#e5b982', fogStart: 16, fogEnd: 35,
  }),
  night: Object.freeze({
    top: '#101a2d', mid: '#253346', bottom: '#334052', fog: '#56616d',
    concrete: '#899295', shadow: '#252f3b', glass: '#1e2c39', dark: '#172430',
    frame: '#aeb8ba', ground: '#4d5962', brick: '#41484d', wood: '#302f32',
    light: '#e8d3a0', fogStart: 14, fogEnd: 31,
  }),
});

const DEFAULT_LIGHTS = Object.freeze({
  day: Object.freeze({ direction: Object.freeze([0.56, 0.43, 0.71]), ambient: 0.2, direct: 0.98 }),
  dusk: Object.freeze({ direction: Object.freeze([0.38, 0.22, 0.9]), ambient: 0.2, direct: 0.76 }),
  night: Object.freeze({ direction: Object.freeze([0.48, 0.3, 0.82]), ambient: 0.32, direct: 0.62 }),
});

const QUALITY_PROFILES = Object.freeze({
  high: Object.freeze({
    name: 'high', pixelRatio: 2, lodMoving: 2, lodSettled: 3,
    antialias: true, shadows: true, textureScale: 1,
  }),
  balanced: Object.freeze({
    name: 'balanced', pixelRatio: 1.5, lodMoving: 1, lodSettled: 2,
    antialias: true, shadows: true, textureScale: 0.75,
  }),
  low: Object.freeze({
    name: 'low', pixelRatio: 1, lodMoving: 0, lodSettled: 1,
    antialias: false, shadows: false, textureScale: 0.5,
  }),
});

const LOD_LEVELS = Object.freeze({
  massing: 0,
  coarse: 1,
  low: 1,
  balanced: 2,
  medium: 2,
  fine: 3,
  high: 3,
});

function normalizeLod(value, fallback) {
  if (Number.isInteger(value)) return clamp(value, 0, 3);
  return LOD_LEVELS[value] ?? fallback;
}

const AUTO_ROTATION_RADIANS_PER_SECOND = 0.035;
const ENVIRONMENT_TRANSITION_MS = 480;
const INTERACTION_SETTLE_MS = 170;
const FRAME_TIME_LIMIT_SECONDS = 0.1;
const METRIC_SAMPLE_LIMIT = 180;
const REQUIRED_RENDERER_METHODS = Object.freeze([
  'setScene', 'resize', 'render', 'getStats', 'dispose',
]);

const clamp = (value, minimum, maximum) => Math.min(maximum, Math.max(minimum, value));
const smoothstep = value => value * value * (3 - 2 * value);
const isObject = value => value && typeof value === 'object' && !Array.isArray(value);
const portraitCamera = { target: [0, 0, 0], yaw: 0, pitch: 0, dist: 0, baseYaw: 0 };

function cameraForViewport(camera, viewport, view) {
  const aspect = viewport.height > 0 ? viewport.width / viewport.height : 1;
  if (aspect >= 1) return camera;
  const fit = clamp(1 / Math.max(0.42, aspect), 1, 1.65);
  const strength = view === 'undercroft' ? 0 : view === 'courtyard' ? 0.85 : 1;
  portraitCamera.target[0] = camera.target[0];
  portraitCamera.target[1] = camera.target[1];
  portraitCamera.target[2] = camera.target[2];
  portraitCamera.yaw = camera.yaw;
  portraitCamera.pitch = camera.pitch;
  portraitCamera.dist = camera.dist * (1 + (fit - 1) * strength);
  portraitCamera.baseYaw = camera.baseYaw;
  return portraitCamera;
}

function fogForView(fog, camera, view) {
  const scale = view === 'aerial' ? 1.6 : view === 'facade' ? 1.4 : view === 'undercroft' ? 1.1 : 1.2;
  const buffer = view === 'aerial' ? 28 : view === 'facade' ? 22 : 18;
  const end = Math.max(fog.end * scale, camera.dist + buffer);
  const start = Math.min(end - 12, fog.start * Math.min(scale, 1.25));
  return Object.freeze({ ...fog, start, end });
}

function requiredElement(id) {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing required element: #${id}`);
  return element;
}

function parseHex(color) {
  if (typeof color !== 'string') return null;
  const source = color.trim();
  const short = /^#([\da-f])([\da-f])([\da-f])$/i.exec(source);
  if (short) return short.slice(1).map(part => Number.parseInt(part + part, 16));
  const full = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(source);
  return full ? full.slice(1).map(part => Number.parseInt(part, 16)) : null;
}

function mixColor(from, to, amount) {
  const left = parseHex(from);
  const right = parseHex(to);
  if (!left || !right) return amount < 0.5 ? from : to;
  const components = left.map((value, index) => Math.round(value + (right[index] - value) * amount));
  return `#${components.map(value => value.toString(16).padStart(2, '0')).join('')}`;
}

function mixValue(from, to, amount) {
  if (typeof from === 'number' && typeof to === 'number') {
    return from + (to - from) * amount;
  }
  if (typeof from === 'string' && typeof to === 'string') {
    return mixColor(from, to, amount);
  }
  if (Array.isArray(from) && Array.isArray(to)) {
    const length = Math.min(from.length, to.length);
    return Array.from({ length }, (_, index) => mixValue(from[index], to[index], amount));
  }
  if (isObject(from) && isObject(to)) {
    const result = {};
    for (const key of new Set([...Object.keys(from), ...Object.keys(to)])) {
      if (!(key in from)) result[key] = to[key];
      else if (!(key in to)) result[key] = from[key];
      else result[key] = mixValue(from[key], to[key], amount);
    }
    return result;
  }
  return amount < 0.5 ? from : to;
}

function colorToCss(value, fallback) {
  if (typeof value === 'string') return value;
  if (Array.isArray(value) && value.length >= 3) {
    const scale = value.every(component => component >= 0 && component <= 1) ? 255 : 1;
    const rgb = value.slice(0, 3).map(component => Math.round(clamp(component * scale, 0, 255)));
    return `rgb(${rgb.join(' ')})`;
  }
  return fallback;
}

function paletteFor(name) {
  return MODEL_PALETTES[name] ?? DEFAULT_PALETTES[name] ?? DEFAULT_PALETTES.day;
}

function lightFor(name) {
  return MODEL_LIGHTS[name] ?? DEFAULT_LIGHTS[name] ?? DEFAULT_LIGHTS.day;
}

const SVG_PALETTE_CACHE = new WeakMap();

function paletteForRenderer(palette, rendererKind) {
  if (rendererKind !== 'svg') return palette?.colors ?? palette;
  if (!palette || typeof palette !== 'object' || !palette.materialColors) return palette;
  const cached = SVG_PALETTE_CACHE.get(palette);
  if (cached) return cached;
  const normalized = Object.freeze({
    ...palette.materialColors,
    fog: palette.fog,
    fogStart: palette.fogStart,
    fogEnd: palette.fogEnd,
  });
  SVG_PALETTE_CACHE.set(palette, normalized);
  return normalized;
}

function fogFromPalette(palette) {
  return {
    color: palette.fog ?? palette.fogColor ?? '#c4d0d2',
    start: palette.fogStart ?? palette.fogNear ?? 17,
    end: palette.fogEnd ?? palette.fogFar ?? 37,
  };
}

function validateRenderer(renderer, kind) {
  if (!renderer || typeof renderer !== 'object') {
    throw new TypeError(`${kind} renderer factory returned no renderer`);
  }
  const missing = REQUIRED_RENDERER_METHODS.filter(method => typeof renderer[method] !== 'function');
  if (missing.length) {
    throw new TypeError(`${kind} renderer is missing: ${missing.join(', ')}`);
  }
  return renderer;
}

const SVG_SCENE_CACHE = new WeakMap();

function sceneForSvg(scene) {
  if (!scene || typeof scene !== 'object') return scene;
  const cached = SVG_SCENE_CACHE.get(scene);
  if (cached) return cached;

  const geometry = scene.mesh ?? scene.geometry ?? scene;
  const triangleCount = geometry.indices?.length ? geometry.indices.length / 3 : 0;
  const materialIds = geometry.materialIds;
  let triangleMaterialIds = materialIds;

  if (
    triangleCount > 0
    && materialIds
    && materialIds.length !== triangleCount
    && geometry.indices
  ) {
    triangleMaterialIds = new Uint8Array(triangleCount);
    for (let triangle = 0; triangle < triangleCount; triangle += 1) {
      triangleMaterialIds[triangle] = materialIds[geometry.indices[triangle * 3]];
    }
  }

  const adaptedGeometry = Object.freeze({
    ...geometry,
    materialIds: triangleMaterialIds,
    materials: MATERIALS,
  });
  const adapted = geometry === scene
    ? adaptedGeometry
    : Object.freeze({ ...scene, mesh: adaptedGeometry, materials: MATERIALS });
  SVG_SCENE_CACHE.set(scene, adapted);
  return adapted;
}

class LocalMetrics {
  constructor() {
    this.frameTimes = [];
    this.frameIntervals = [];
    this.frames = 0;
    this.lastFrameAt = 0;
    this.startedAt = performance.now();
    this.latest = null;
  }

  record(sample) {
    this.frames += 1;
    this.frameTimes.push(sample.duration);
    if (this.frameTimes.length > METRIC_SAMPLE_LIMIT) this.frameTimes.shift();
    if (this.lastFrameAt) {
      this.frameIntervals.push(sample.now - this.lastFrameAt);
      if (this.frameIntervals.length > METRIC_SAMPLE_LIMIT) this.frameIntervals.shift();
    }
    this.lastFrameAt = sample.now;
    this.latest = sample;
  }

  snapshot() {
    const times = this.frameTimes;
    const intervals = this.frameIntervals;
    const average = times.length ? times.reduce((sum, value) => sum + value, 0) / times.length : 0;
    const averageInterval = intervals.length
      ? intervals.reduce((sum, value) => sum + value, 0) / intervals.length
      : 0;
    const sorted = [...times].sort((left, right) => left - right);
    const p95 = sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] : 0;

    return Object.freeze({
      frames: this.frames,
      sampleSize: times.length,
      averageFrameMs: Number(average.toFixed(2)),
      p95FrameMs: Number(p95.toFixed(2)),
      fps: averageInterval > 0 ? Number((1000 / averageInterval).toFixed(1)) : 0,
      elapsedMs: Number((performance.now() - this.startedAt).toFixed(1)),
      renderer: this.latest?.renderer ?? 'pending',
      quality: this.latest?.quality ?? 'pending',
      drawCalls: this.latest?.rendererStats?.drawCalls
        ?? this.latest?.rendererStats?.totals?.drawCalls
        ?? null,
      triangles: this.latest?.rendererStats?.triangles
        ?? this.latest?.rendererStats?.scene?.triangles
        ?? null,
    });
  }
}

function createExternalMetrics() {
  const options = { sampleLimit: METRIC_SAMPLE_LIMIT };
  try {
    if (typeof RENDERERS.createMetrics === 'function') return RENDERERS.createMetrics(options);
    if (typeof RENDERERS.Metrics === 'function') return new RENDERERS.Metrics(options);
  } catch (error) {
    console.warn('Renderer metrics unavailable; using local metrics.', error);
  }
  return null;
}

class MetricsBridge {
  constructor() {
    this.local = new LocalMetrics();
    this.external = createExternalMetrics();
  }

  record(sample) {
    this.local.record(sample);
    if (!this.external) return;
    try {
      if (typeof this.external.recordFrame === 'function') this.external.recordFrame(sample);
      else if (typeof this.external.record === 'function') this.external.record(sample);
      else if (typeof this.external.sample === 'function') this.external.sample(sample);
    } catch (error) {
      console.warn('Renderer metrics rejected a frame sample.', error);
      this.external = null;
    }
  }

  snapshot() {
    const local = this.local.snapshot();
    if (!this.external) return local;
    try {
      const external = this.external.getMetrics?.()
        ?? this.external.snapshot?.()
        ?? this.external.getStats?.();
      return Object.freeze(isObject(external) ? { ...local, ...external } : local);
    } catch {
      return local;
    }
  }
}

function createExternalQualityController(mode, onChange) {
  const options = { mode, metricsWindow: METRIC_SAMPLE_LIMIT, onChange };
  try {
    if (typeof RENDERERS.createQualityController === 'function') {
      return RENDERERS.createQualityController(options);
    }
    if (typeof RENDERERS.QualityController === 'function') {
      return new RENDERERS.QualityController(options);
    }
  } catch (error) {
    console.warn('QualityController unavailable; using the built-in profile adapter.', error);
  }
  return null;
}

class QualityManager {
  constructor(mode, onChange) {
    this.mode = isValidQualityMode(mode) ? mode : 'auto';
    this.effective = this.mode === 'auto' ? 'balanced' : this.mode;
    this.onChange = onChange;
    this.external = createExternalQualityController(this.mode, onChange);
    this.samples = [];
    this.cooldown = 0;
    this.pacingFps = 0;
    this.nextFrameAt = Number.NaN;
  }

  setMode(mode) {
    if (!isValidQualityMode(mode)) return false;
    const previous = `${this.mode}:${this.effective}`;
    this.mode = mode;
    this.effective = mode === 'auto' ? this.effective : mode;
    try {
      this.external?.setMode?.(mode);
      this.external?.setQuality?.(mode);
    } catch (error) {
      console.warn('QualityController rejected a mode change.', error);
      this.external = null;
    }
    if (`${this.mode}:${this.effective}` !== previous) this.onChange?.();
    this.pacingFps = 0;
    this.nextFrameAt = Number.NaN;
    return true;
  }

  readExternal(moving) {
    if (!this.external) return null;
    try {
      const value = this.external.getQuality?.({ mode: this.mode, moving })
        ?? this.external.getProfile?.({ mode: this.mode, moving })
        ?? this.external.snapshot?.();
      return isObject(value) ? value : null;
    } catch (error) {
      console.warn('QualityController profile read failed.', error);
      this.external = null;
      return null;
    }
  }

  profile(moving) {
    const external = this.readExternal(moving);
    const externalEffective = external?.effective
      ?? external?.level
      ?? (external?.name && QUALITY_PROFILES[external.name] ? external.name : null);
    const effective = this.mode === 'auto'
      ? (QUALITY_PROFILES[externalEffective] ? externalEffective : this.effective)
      : this.mode;
    const base = QUALITY_PROFILES[effective] ?? QUALITY_PROFILES.balanced;
    const source = external?.profile && isObject(external.profile) ? external.profile : external;
    const merged = source ? { ...base, ...source } : { ...base };
    const lodMoving = normalizeLod(
      merged.lodMoving ?? merged.lod?.moving,
      base.lodMoving,
    );
    const lodSettled = normalizeLod(
      merged.lodSettled ?? merged.lod?.settled,
      base.lodSettled,
    );
    const pixelRatio = merged.pixelRatio ?? merged.dpr ?? base.pixelRatio;

    return Object.freeze({
      ...merged,
      mode: this.mode,
      effective,
      moving: Boolean(moving),
      lodMoving,
      lodSettled,
      lod: moving ? lodMoving : lodSettled,
      pixelRatio: clamp(Number(pixelRatio) || base.pixelRatio, 0.75, 3),
    });
  }

  shouldRender(timestamp, moving) {
    if (!Number.isFinite(timestamp)) return true;
    try {
      if (typeof this.external?.shouldRender === 'function') {
        return this.external.shouldRender(timestamp);
      }
    } catch (error) {
      console.warn('QualityController pacing failed; using local pacing.', error);
      this.external = null;
    }

    const fps = this.profile(moving).targetFps ?? 60;
    const interval = 1000 / fps;
    if (fps !== this.pacingFps || !Number.isFinite(this.nextFrameAt)) {
      this.pacingFps = fps;
      this.nextFrameAt = timestamp + interval;
      return true;
    }
    if (timestamp + Math.min(1, interval * 0.08) < this.nextFrameAt) return false;
    const lateness = timestamp - this.nextFrameAt;
    this.nextFrameAt = lateness > interval * 4
      ? timestamp + interval
      : this.nextFrameAt + Math.max(1, Math.floor(lateness / interval) + 1) * interval;
    return true;
  }

  sample(duration, sample) {
    if (Number.isFinite(duration)) {
      this.samples.push(duration);
      if (this.samples.length > 120) this.samples.shift();
    }

    try {
      if (typeof this.external?.recordFrame === 'function') this.external.recordFrame(sample);
      else if (typeof this.external?.sample === 'function') this.external.sample(sample);
      else if (typeof this.external?.update === 'function') this.external.update(sample);
    } catch (error) {
      console.warn('QualityController rejected a frame sample.', error);
      this.external = null;
    }

    if (this.mode !== 'auto' || this.samples.length < 30) return false;
    if (this.cooldown > 0) {
      this.cooldown -= 1;
      return false;
    }

    const windowSize = Math.min(60, this.samples.length);
    const recent = this.samples.slice(-windowSize);
    const average = recent.reduce((sum, value) => sum + value, 0) / recent.length;
    let next = this.effective;

    if (average > 27) next = 'low';
    else if (average > 18) next = 'balanced';
    else if (average < 13.5 && this.samples.length >= 90) next = 'high';
    else if (this.effective === 'low' && average < 16) next = 'balanced';

    if (next === this.effective) return false;
    this.effective = next;
    this.cooldown = 90;
    this.onChange?.();
    return true;
  }

  snapshot(moving = false) {
    const profile = this.profile(moving);
    return Object.freeze({
      mode: profile.mode,
      effective: profile.effective,
      moving: profile.moving,
      lod: profile.lod,
      lodMoving: profile.lodMoving,
      lodSettled: profile.lodSettled,
      pixelRatio: profile.pixelRatio,
      renderScale: profile.renderScale ?? 1,
      targetFps: profile.targetFps ?? 60,
      antialias: Boolean(profile.antialias),
      shadows: Boolean(profile.shadows),
      textureScale: profile.textureScale ?? 1,
    });
  }
}

function start() {
  if (typeof buildScene !== 'function') {
    throw new TypeError('The model scene module must export buildScene');
  }

  const stage = requiredElement('stage');
  const canvas = requiredElement('sceneCanvas');
  const fallbackSvg = requiredElement('sceneFallback');
  const fallbackWorld = requiredElement('fallbackWorld');
  const pauseButton = requiredElement('pauseButton');
  const resetButton = requiredElement('resetButton');
  const qualitySelect = requiredElement('qualityMode');
  const toast = requiredElement('toast');
  const liveRegion = requiredElement('liveRegion');
  const renderNotice = requiredElement('renderNotice');
  const stateButtons = [...document.querySelectorAll('.state-button')];
  const viewButtons = [...document.querySelectorAll('.view-button')];
  const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  const store = createAppState({
    search: window.location.search,
    reducedMotion: reducedMotionQuery.matches,
  });
  const rendererParam = new URLSearchParams(window.location.search).get('renderer');
  const rendererPreference = ['auto', 'webgl', 'svg'].includes(rendererParam)
    ? rendererParam
    : 'auto';

  const metrics = new MetricsBridge();
  const listeners = [];
  let renderer = null;
  let rendererKind = 'pending';
  const sceneCache = new Map();
  let scene = null;
  let sceneKey = '';
  let sceneDirty = true;
  let resizeDirty = true;
  let viewport = Object.freeze({ width: 0, height: 0, pixelRatio: 1 });
  let resizeKey = '';
  let rafId = 0;
  let dirty = true;
  let rendering = false;
  let disposed = false;
  let lastFrameTime = 0;
  let frameSerial = 0;
  let interactionMoving = false;
  let settleTimer = 0;
  let toastTimer = 0;
  let backdropSignature = '';
  let uiSignature = '';
  let lastQualityKey = '';
  let fallbackReason = '';
  const idleWaiters = new Set();

  const initialState = store.getState();
  let environment = {
    active: false,
    fromName: initialState.state,
    toName: initialState.state,
    fromPalette: paletteFor(initialState.state),
    toPalette: paletteFor(initialState.state),
    fromLight: lightFor(initialState.state),
    toLight: lightFor(initialState.state),
    start: 0,
    duration: 0,
  };

  function listen(target, type, handler, options) {
    target.addEventListener(type, handler, options);
    listeners.push(() => target.removeEventListener(type, handler, options));
  }

  function announce(message, visible = true) {
    liveRegion.textContent = '';
    queueMicrotask(() => {
      if (!disposed) liveRegion.textContent = message;
    });
    if (!visible || store.getState().clean) return;
    toast.textContent = message;
    toast.classList.add('is-visible');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove('is-visible'), 1350);
  }

  function showFatal(error) {
    console.error('Wyndham Court renderer failed.', error);
    renderNotice.textContent = '模型渲染器无法启动。请使用支持 WebGL 或 SVG 的现代浏览器。';
    renderNotice.hidden = false;
    try {
      store.setAuto(false);
    } catch {
      // The notice remains available even if state shutdown fails.
    }
  }

  function createWebGLRenderer() {
    const lowPower = store.getState().quality === 'low';
    const options = {
      alpha: true,
      antialias: !lowPower,
      clearAlpha: 0,
      powerPreference: lowPower ? 'low-power' : 'high-performance',
      preserveDrawingBuffer: false,
      concreteMaterialIds: [
        MATERIAL_IDS.concrete,
        MATERIAL_IDS.edge,
        MATERIAL_IDS.support,
      ],
      emissiveMaterialIds: [MATERIAL_IDS.windowLit],
      translucentMaterialIds: TRANSLUCENT_MATERIAL_IDS,
    };
    const instance = typeof RENDERERS.createWebGLRenderer === 'function'
      ? RENDERERS.createWebGLRenderer(canvas, options)
      : null;
    return validateRenderer(instance, 'WebGL');
  }

  function createSVGRenderer() {
    const options = {
      svg: fallbackSvg,
      root: fallbackWorld,
      materials: MATERIALS,
      palettes: MODEL_PALETTES,
    };
    const instance = typeof RENDERERS.createSVGRenderer === 'function'
      ? RENDERERS.createSVGRenderer(options)
      : null;
    return validateRenderer(instance, 'SVG');
  }

  function setRendererVisibility(kind) {
    const usingSvg = kind === 'svg';
    canvas.hidden = usingSvg;
    fallbackSvg.toggleAttribute('hidden', !usingSvg);
    document.body.dataset.renderer = kind;
  }

  function activateInitialRenderer() {
    if (rendererPreference === 'svg') {
      try {
        renderer = createSVGRenderer();
        rendererKind = 'svg';
        fallbackReason = 'forced by renderer=svg';
        setRendererVisibility(rendererKind);
        return true;
      } catch (svgError) {
        showFatal(svgError);
        rendererKind = 'failed';
        document.body.dataset.renderer = rendererKind;
        return false;
      }
    }

    try {
      renderer = createWebGLRenderer();
      rendererKind = 'webgl';
      setRendererVisibility(rendererKind);
      return true;
    } catch (webglError) {
      fallbackReason = webglError instanceof Error ? webglError.message : String(webglError);
      try {
        renderer = createSVGRenderer();
        rendererKind = 'svg';
        setRendererVisibility(rendererKind);
        return true;
      } catch (svgError) {
        showFatal(new AggregateError([webglError, svgError], 'No renderer could be created'));
        rendererKind = 'failed';
        document.body.dataset.renderer = rendererKind;
        return false;
      }
    }
  }

  function switchToSvg(reason, error) {
    if (rendererKind === 'svg' || disposed) return rendererKind === 'svg';
    fallbackReason = reason;
    try {
      renderer?.dispose();
    } catch (disposeError) {
      console.warn('WebGL renderer disposal failed during fallback.', disposeError);
    }

    try {
      renderer = createSVGRenderer();
      rendererKind = 'svg';
      setRendererVisibility(rendererKind);
      resizeKey = '';
      resizeDirty = true;
      scene = null;
      sceneKey = '';
      sceneDirty = true;
      announce('WebGL 不可用，已切换到兼容视图');
      invalidate('svg-fallback');
      return true;
    } catch (fallbackError) {
      rendererKind = 'failed';
      document.body.dataset.renderer = rendererKind;
      showFatal(new AggregateError([error, fallbackError].filter(Boolean), 'SVG fallback failed'));
      return false;
    }
  }

  const quality = new QualityManager(initialState.quality, () => {
    sceneDirty = true;
    resizeDirty = true;
    invalidate('quality-controller');
  });

  function sampleEnvironment(now) {
    let amount = 1;
    if (environment.active) {
      const elapsed = now - environment.start;
      amount = environment.duration <= 0 ? 1 : clamp(elapsed / environment.duration, 0, 1);
      amount = smoothstep(amount);
      if (elapsed >= environment.duration) {
        environment.active = false;
        amount = 1;
      }
    }

    const palette = mixValue(environment.fromPalette, environment.toPalette, amount);
    const lightValue = mixValue(environment.fromLight, environment.toLight, amount);
    const fromFog = fogFromPalette(environment.fromPalette);
    const toFog = fogFromPalette(environment.toPalette);
    const fogValue = mixValue(fromFog, toFog, amount);

    if (!environment.active && amount === 1) {
      environment.fromName = environment.toName;
      environment.fromPalette = environment.toPalette;
      environment.fromLight = environment.toLight;
    }

    let light;
    if (isObject(lightValue)) {
      light = {
        ...lightValue,
        direct: lightValue.direct ?? lightValue.diffuse,
        from: environment.fromLight,
        to: environment.toLight,
        mix: amount,
      };
    } else if (Array.isArray(lightValue) || ArrayBuffer.isView(lightValue)) {
      light = {
        direction: lightValue,
        value: lightValue,
        from: environment.fromLight,
        to: environment.toLight,
        mix: amount,
      };
    } else {
      light = { value: lightValue, from: environment.fromLight, to: environment.toLight, mix: amount };
    }

    return {
      palette,
      lightValue,
      palettes: Object.freeze({
        from: paletteForRenderer(environment.fromPalette, rendererKind),
        to: paletteForRenderer(environment.toPalette, rendererKind),
        mix: amount,
        fromName: environment.fromName,
        toName: environment.toName,
      }),
      light: Object.freeze(light),
      fog: Object.freeze({
        ...fogValue,
        from: fromFog,
        to: toFog,
        mix: amount,
      }),
    };
  }

  function beginEnvironmentTransition(nextName) {
    const now = performance.now();
    const current = sampleEnvironment(now);
    environment = {
      active: !store.getSnapshot().reducedMotion,
      fromName: environment.toName,
      toName: nextName,
      fromPalette: current.palette,
      toPalette: paletteFor(nextName),
      fromLight: current.lightValue,
      toLight: lightFor(nextName),
      start: now,
      duration: store.getSnapshot().reducedMotion ? 0 : ENVIRONMENT_TRANSITION_MS,
    };
    document.body.dataset.environment = nextName;
  }

  function paintBackdrop(palette) {
    const top = colorToCss(palette.top ?? palette.skyTop, '#9eb9ce');
    const middle = colorToCss(palette.mid ?? palette.skyMid, '#c8d6dc');
    const bottom = colorToCss(palette.bottom ?? palette.skyBottom, '#d8e0e2');
    const fog = colorToCss(palette.fog ?? palette.fogColor, '#c4d0d2');
    const signature = `${top}|${middle}|${bottom}|${fog}`;
    if (signature === backdropSignature) return;
    backdropSignature = signature;
    const rootStyle = document.body.style;
    rootStyle.setProperty('--sky-top', top);
    rootStyle.setProperty('--sky-mid', middle);
    rootStyle.setProperty('--sky-bottom', bottom);
    rootStyle.setProperty('--fog-color', fog);
  }

  function currentMoving() {
    return store.getState().auto || interactionMoving;
  }

  function sceneLodFor(qualityProfile) {
    const requested = normalizeLod(qualityProfile.lod, 1);
    return rendererKind === 'svg' ? 0 : requested;
  }

  function buildSceneFor(qualityProfile) {
    const lod = sceneLodFor(qualityProfile);
    const cached = sceneCache.get(lod);
    if (cached) return cached;
    const next = buildScene(lod);
    if (!next) throw new TypeError('buildScene returned no scene');
    sceneCache.set(lod, next);
    return next;
  }

  function ensureScene(qualityProfile) {
    const nextLod = sceneLodFor(qualityProfile);
    const nextKey = `${rendererKind}:${qualityProfile.effective}:${nextLod}`;
    if (!sceneDirty && scene && nextKey === sceneKey) return;
    const nextScene = buildSceneFor(qualityProfile);
    renderer.setScene(rendererKind === 'svg' ? sceneForSvg(nextScene) : nextScene);
    scene = nextScene;
    sceneKey = nextKey;
    sceneDirty = false;
  }

  function ensureResize(qualityProfile) {
    const rect = stage.getBoundingClientRect();
    const width = Math.max(1, Math.round(rect.width || window.innerWidth || 1));
    const height = Math.max(1, Math.round(rect.height || window.innerHeight || 1));
    const deviceRatio = Number(window.devicePixelRatio) || 1;
    const pixelRatio = Number(clamp(deviceRatio, 1, qualityProfile.pixelRatio).toFixed(3));
    const nextKey = `${rendererKind}:${width}:${height}:${pixelRatio}`;
    if (!resizeDirty && nextKey === resizeKey) return;

    renderer.resize(width, height, pixelRatio);
    viewport = Object.freeze({ width, height, pixelRatio });
    resizeKey = nextKey;
    resizeDirty = false;
  }

  function rendererStats() {
    if (!renderer) return {};
    try {
      const stats = renderer.getStats();
      return isObject(stats) ? stats : {};
    } catch {
      return {};
    }
  }

  function getStats() {
    const state = store.getState();
    const camera = store.getCamera();
    const stats = rendererStats();
    const sceneStats = isObject(scene?.stats)
      ? scene.stats
      : (isObject(scene?.counts) ? scene.counts : {});
    const triangleCount = stats.scene?.triangles
      ?? sceneStats.triangles
      ?? sceneStats.triangleCount
      ?? (scene?.indices?.length ? scene.indices.length / 3 : 0);
    return Object.freeze({
      ...sceneStats,
      ...stats,
      state: state.state,
      view: state.view,
      auto: state.auto,
      polygons: stats.polygons ?? stats.visiblePolygons ?? triangleCount,
      faces: stats.faces ?? sceneStats.faces ?? sceneStats.faceCount ?? triangleCount,
      width: viewport.width,
      height: viewport.height,
      zoom: camera.dist,
      renderer: stats.renderer ?? (rendererKind === 'webgl' ? 'WebGL' : rendererKind === 'svg' ? 'SVG fallback' : rendererKind),
      rendererKind,
      quality: quality.snapshot(currentMoving()),
      fallbackReason: rendererKind === 'svg' ? fallbackReason : '',
    });
  }

  function updateControls(snapshot = store.getSnapshot()) {
    const signature = `${snapshot.state}|${snapshot.view}|${snapshot.auto}|${snapshot.quality}|${snapshot.reducedMotion}`;
    if (signature === uiSignature) return;
    uiSignature = signature;

    for (const button of stateButtons) {
      button.setAttribute('aria-pressed', String(button.dataset.state === snapshot.state));
    }
    for (const button of viewButtons) {
      button.setAttribute('aria-pressed', String(button.dataset.view === snapshot.view));
    }

    pauseButton.disabled = snapshot.reducedMotion;
    pauseButton.setAttribute('aria-pressed', String(snapshot.auto));
    pauseButton.textContent = '自动环绕';
    pauseButton.setAttribute(
      'aria-label',
      snapshot.reducedMotion ? '自动环绕（已按减少动态效果关闭）' : '自动环绕',
    );

    qualitySelect.value = snapshot.quality;
    document.documentElement.dataset.quality = snapshot.quality;
  }

  function syncUrl(snapshot) {
    try {
      const params = stateToSearchParams(snapshot, window.location.search);
      const query = params.toString();
      const next = `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`;
      window.history.replaceState(window.history.state, '', next);
    } catch {
      // file: URLs and embedded viewers may reject history updates.
    }
  }

  function scheduleFrame() {
    if (disposed || rafId || document.hidden || !renderer) return;
    rafId = window.requestAnimationFrame(renderFrame);
  }

  function invalidate() {
    dirty = true;
    scheduleFrame();
  }

  function cancelSettleTimer() {
    if (!settleTimer) return;
    window.clearTimeout(settleTimer);
    settleTimer = 0;
  }

  function markInteractiveMotion() {
    const wasMoving = currentMoving();
    interactionMoving = true;
    cancelSettleTimer();
    if (!wasMoving) sceneDirty = true;
    settleTimer = window.setTimeout(() => {
      settleTimer = 0;
      interactionMoving = false;
      sceneDirty = true;
      invalidate('lod-settled');
    }, INTERACTION_SETTLE_MS);
    invalidate('interaction');
  }

  function isDiscretelyIdle(includeAuto = false) {
    return frameSerial > 0
      && !rendering
      && !dirty
      && !environment.active
      && !settleTimer
      && !sceneDirty
      && !resizeDirty
      && (!includeAuto || !store.getState().auto);
  }

  function resolveIdleWaiters() {
    for (const waiter of [...idleWaiters]) {
      if (frameSerial < waiter.targetFrame) continue;
      if (!isDiscretelyIdle(waiter.includeAuto)) continue;
      idleWaiters.delete(waiter);
      waiter.resolve(getStats());
    }
  }

  function whenIdle(options = {}) {
    const includeAuto = Boolean(options.includeAuto);
    if (isDiscretelyIdle(includeAuto)) return Promise.resolve(getStats());
    return new Promise(resolve => {
      idleWaiters.add({
        resolve,
        includeAuto,
        targetFrame: frameSerial + 1,
      });
      scheduleFrame();
    });
  }

  function renderFrame(now) {
    rafId = 0;
    if (disposed || document.hidden || !renderer) {
      lastFrameTime = 0;
      return;
    }

    const continuous = store.getState().auto || environment.active;
    if (continuous && !dirty && !quality.shouldRender(now, currentMoving())) {
      scheduleFrame();
      return;
    }

    rendering = true;
    const workStarted = performance.now();
    const frameDelta = lastFrameTime
      ? Math.min(FRAME_TIME_LIMIT_SECONDS, Math.max(0, (now - lastFrameTime) / 1000))
      : 0;
    lastFrameTime = now;

    const stateBefore = store.getState();
    if (stateBefore.auto && frameDelta > 0) {
      const camera = store.getCamera();
      let yaw = camera.yaw + frameDelta * AUTO_ROTATION_RADIANS_PER_SECOND;
      if (Math.abs(yaw) > Math.PI * 8) {
        yaw = ((yaw + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
      }
      store.setCamera({ yaw }, 'camera:auto');
    }

    const moving = currentMoving();
    const qualityProfile = quality.profile(moving);
    const qualityKey = `${qualityProfile.mode}:${qualityProfile.effective}:${qualityProfile.lod}:${qualityProfile.pixelRatio}`;
    if (qualityKey !== lastQualityKey) {
      if (lastQualityKey) {
        sceneDirty = true;
        resizeDirty = true;
      }
      lastQualityKey = qualityKey;
    }

    let rendered = false;
    try {
      ensureScene(qualityProfile);
      ensureResize(qualityProfile);
      const environmentFrame = sampleEnvironment(now);
      paintBackdrop(environmentFrame.palette);
      const state = store.getState();
      const camera = cameraForViewport(store.getCamera(), viewport, state.view);
      const frame = Object.freeze({
        time: now,
        delta: frameDelta,
        camera,
        palettes: environmentFrame.palettes,
        light: environmentFrame.light,
        fog: fogForView(environmentFrame.fog, camera, state.view),
        quality: qualityProfile,
        viewport,
        state: state.state,
        view: state.view,
        moving,
        reducedMotion: store.getSnapshot().reducedMotion,
      });

      // All invalidations before this point are represented in this frame.
      dirty = false;
      renderer.render(frame);
      rendered = true;
    } catch (error) {
      if (rendererKind === 'webgl' && switchToSvg('render-error', error)) {
        dirty = true;
      } else {
        showFatal(error);
        dirty = false;
      }
    }

    const duration = performance.now() - workStarted;
    if (rendered) {
      const stats = rendererStats();
      const sample = Object.freeze({
        now,
        duration,
        renderer: rendererKind,
        quality: qualityProfile.effective,
        moving,
        rendererStats: stats,
      });
      metrics.record(sample);
      quality.sample(duration, sample);
    }

    rendering = false;
    frameSerial += 1;
    resolveIdleWaiters();

    if (dirty || environment.active || store.getState().auto) {
      scheduleFrame();
    } else {
      lastFrameTime = 0;
      resolveIdleWaiters();
    }
  }

  function handleStateChange(next, previous, reason) {
    if (reason === 'environment') beginEnvironmentTransition(next.state);

    if (reason === 'quality') {
      quality.setMode(next.quality);
      sceneDirty = true;
      resizeDirty = true;
    }

    if (reason === 'auto' || reason === 'reset' || reason === 'reduced-motion') {
      lastFrameTime = 0;
      cancelSettleTimer();
      interactionMoving = false;
      sceneDirty = true;
    }

    if (reason === 'reduced-motion' && next.reducedMotion && environment.active) {
      environment.duration = 0;
    }

    if (!reason.startsWith('camera:')) updateControls(next);
    if (['environment', 'view', 'quality', 'reset'].includes(reason)) syncUrl(next);
    invalidate(reason);
  }

  const unsubscribeState = store.subscribe(handleStateChange);

  const input = createInputController({
    element: stage,
    getCamera: store.getCamera,
    onInteraction: () => {
      store.setAuto(false);
      markInteractiveMotion();
    },
    onOrbit: (yawDelta, pitchDelta) => {
      const camera = store.getCamera();
      store.setCamera({
        yaw: camera.yaw + yawDelta,
        pitch: camera.pitch + pitchDelta,
      }, 'camera:input');
    },
    onZoom: factor => {
      const camera = store.getCamera();
      store.setCamera({ dist: camera.dist * factor }, 'camera:input');
    },
    onZoomTo: distance => {
      store.setCamera({ dist: distance }, 'camera:input');
    },
    onToggleAuto: () => {
      const next = store.setAuto(!store.getState().auto);
      announce(next ? '已继续自动环绕' : '已暂停自动环绕');
    },
    onReset: () => {
      store.reset();
      announce('已重置到转角主视角');
    },
  });

  const stateLabels = Object.freeze({ day: '白昼', dusk: '暮色', night: '夜间' });
  const viewLabels = Object.freeze({
    hero: '转角', facade: '长立面', courtyard: '内院', undercroft: '架空层', aerial: '鸟瞰',
  });
  const qualityLabels = Object.freeze({ auto: '自动', high: '精细', balanced: '均衡', low: '省电' });

  for (const button of stateButtons) {
    listen(button, 'click', () => {
      if (store.setEnvironment(button.dataset.state)) {
        announce(`环境：${stateLabels[button.dataset.state]}`);
      }
    });
  }

  for (const button of viewButtons) {
    listen(button, 'click', () => {
      if (store.setView(button.dataset.view)) {
        announce(`机位：${viewLabels[button.dataset.view]}`);
      }
    });
  }

  listen(pauseButton, 'click', () => {
    const next = store.setAuto(!store.getState().auto);
    announce(next ? '已继续自动环绕' : '已暂停自动环绕');
  });

  listen(resetButton, 'click', () => {
    store.reset();
    announce('已重置到转角主视角');
  });

  listen(qualitySelect, 'change', () => {
    const next = qualitySelect.value;
    if (store.setQuality(next)) announce(`画质：${qualityLabels[next]}`);
  });

  function handleReducedMotion(event) {
    store.setReducedMotion(event.matches);
    if (event.matches) announce('已按系统偏好关闭动态效果', false);
  }

  if (typeof reducedMotionQuery.addEventListener === 'function') {
    listen(reducedMotionQuery, 'change', handleReducedMotion);
  } else if (typeof reducedMotionQuery.addListener === 'function') {
    reducedMotionQuery.addListener(handleReducedMotion);
    listeners.push(() => reducedMotionQuery.removeListener(handleReducedMotion));
  }

  function markResize() {
    resizeDirty = true;
    invalidate('resize');
  }

  let resizeObserver = null;
  if (typeof ResizeObserver === 'function') {
    resizeObserver = new ResizeObserver(markResize);
    resizeObserver.observe(stage);
  }
  listen(window, 'resize', markResize, { passive: true });
  listen(window, 'orientationchange', markResize, { passive: true });

  listen(document, 'visibilitychange', () => {
    if (document.hidden) {
      if (rafId) window.cancelAnimationFrame(rafId);
      rafId = 0;
      lastFrameTime = 0;
    } else {
      resizeDirty = true;
      invalidate('visible');
    }
  });

  listen(canvas, 'webglcontextlost', event => {
    event.preventDefault();
    switchToSvg('context-lost');
  });

  function dispose() {
    if (disposed) return;
    disposed = true;
    if (rafId) window.cancelAnimationFrame(rafId);
    rafId = 0;
    cancelSettleTimer();
    window.clearTimeout(toastTimer);
    input.dispose();
    unsubscribeState();
    resizeObserver?.disconnect();
    for (const remove of listeners.splice(0)) remove();
    try {
      renderer?.dispose();
    } catch (error) {
      console.warn('Renderer disposal failed.', error);
    }
    for (const waiter of idleWaiters) waiter.resolve(Object.freeze({ disposed: true }));
    idleWaiters.clear();
  }

  listen(window, 'pagehide', dispose, { once: true });

  const api = Object.freeze({
    setState: value => store.setEnvironment(value),
    setView: value => store.setView(value),
    setAuto: value => store.setAuto(value),
    reset: () => store.reset(),
    getState: () => store.getState(),
    getStats,
    getCamera: () => store.getCamera(),
    getMetrics: () => metrics.snapshot(),
    getQuality: () => quality.snapshot(currentMoving()),
    setQuality: value => store.setQuality(value),
    whenIdle,
  });

  Object.defineProperty(window, '__wyndham', {
    value: api,
    configurable: true,
    enumerable: false,
    writable: false,
  });

  document.body.classList.toggle('clean', initialState.clean);
  document.body.dataset.environment = initialState.state;
  updateControls(store.getSnapshot());
  paintBackdrop(paletteFor(initialState.state));

  if (activateInitialRenderer()) {
    if (rendererKind === 'svg') {
      queueMicrotask(() => announce('WebGL 不可用，已启用兼容视图', false));
    }
    invalidate('initial');
  }
}

try {
  start();
} catch (error) {
  console.error('Wyndham Court failed to initialize.', error);
  const notice = document.getElementById('renderNotice');
  if (notice) {
    notice.textContent = '模型无法初始化。请确认本地模型与渲染模块完整。';
    notice.hidden = false;
  }
}
