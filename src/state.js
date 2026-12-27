const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
const isFiniteNumber = value => typeof value === 'number' && Number.isFinite(value);

export const ENVIRONMENT_NAMES = Object.freeze(['day', 'dusk', 'night']);
export const STATE_NAMES = ENVIRONMENT_NAMES;
export const VIEW_NAMES = Object.freeze(['hero', 'facade', 'courtyard', 'undercroft', 'aerial']);
export const QUALITY_MODES = Object.freeze(['auto', 'high', 'balanced', 'low']);

export const CAMERA_LIMITS = Object.freeze({
  minDistance: 7.2,
  maxDistance: 38,
  minPitch: -0.05,
  maxPitch: 1.35,
});

const freezePreset = preset => Object.freeze({
  target: Object.freeze([...preset.target]),
  yaw: preset.yaw,
  pitch: preset.pitch,
  dist: preset.dist,
});

export const PRESETS = Object.freeze({
  hero: freezePreset({ target: [0.1, 0.55, 2.6], yaw: 2.3, pitch: 0.13, dist: 22.4 }),
  facade: freezePreset({ target: [0, -5.2, 2.65], yaw: 0.48, pitch: 0.12, dist: 24 }),
  courtyard: freezePreset({ target: [0.1, 0.45, 0.5], yaw: 3.02, pitch: 0.075, dist: 15 }),
  undercroft: freezePreset({ target: [6.6, -0.8, 0.42], yaw: -1.57, pitch: 0.02, dist: 9.5 }),
  aerial: freezePreset({ target: [0, 0.2, 2.25], yaw: 2.35, pitch: 0.78, dist: 30 }),
});

export const presets = PRESETS;

export function clamp(value, minimum, maximum) {
  return Math.min(maximum, Math.max(minimum, value));
}

export function isValidEnvironment(value) {
  return ENVIRONMENT_NAMES.includes(value);
}

export function isValidView(value) {
  return VIEW_NAMES.includes(value);
}

export function isValidQualityMode(value) {
  return QUALITY_MODES.includes(value);
}

export function isCameraWithinLimits(camera) {
  return Boolean(
    camera
    && Array.isArray(camera.target)
    && camera.target.length === 3
    && camera.target.every(isFiniteNumber)
    && isFiniteNumber(camera.yaw)
    && isFiniteNumber(camera.pitch)
    && isFiniteNumber(camera.dist)
    && camera.pitch >= CAMERA_LIMITS.minPitch
    && camera.pitch <= CAMERA_LIMITS.maxPitch
    && camera.dist >= CAMERA_LIMITS.minDistance
    && camera.dist <= CAMERA_LIMITS.maxDistance
  );
}

for (const view of VIEW_NAMES) {
  if (!isCameraWithinLimits(PRESETS[view])) {
    throw new RangeError(`Invalid camera preset: ${view}`);
  }
}

function searchParamsFrom(value) {
  if (value instanceof URLSearchParams) return new URLSearchParams(value);
  const source = typeof value === 'string' ? value : '';
  return new URLSearchParams(source.startsWith('?') ? source.slice(1) : source);
}

export function parseUrlState(search = '') {
  const params = searchParamsFrom(search);
  const requestedState = params.get('state');
  const requestedView = params.get('view');
  const requestedQuality = params.get('quality');

  return Object.freeze({
    state: isValidEnvironment(requestedState) ? requestedState : 'day',
    view: isValidView(requestedView) ? requestedView : 'hero',
    still: params.get('still') === '1',
    clean: params.get('clean') === '1',
    quality: isValidQualityMode(requestedQuality) ? requestedQuality : 'auto',
  });
}

export function stateToSearchParams(state, base = '') {
  const params = searchParamsFrom(base);
  params.set('state', isValidEnvironment(state?.state) ? state.state : 'day');
  params.set('view', isValidView(state?.view) ? state.view : 'hero');

  if (state?.still) params.set('still', '1');
  else params.delete('still');

  if (state?.clean) params.set('clean', '1');
  else params.delete('clean');

  if (isValidQualityMode(state?.quality) && state.quality !== 'auto') {
    params.set('quality', state.quality);
  } else {
    params.delete('quality');
  }

  return params;
}

function clonePreset(view) {
  const preset = PRESETS[view];
  return {
    target: [...preset.target],
    yaw: preset.yaw,
    baseYaw: preset.yaw,
    pitch: preset.pitch,
    dist: preset.dist,
  };
}

function freezeCamera(camera) {
  return Object.freeze({
    target: Object.freeze([...camera.target]),
    yaw: camera.yaw,
    baseYaw: camera.baseYaw,
    pitch: camera.pitch,
    dist: camera.dist,
  });
}

function camerasEqual(left, right) {
  return left.yaw === right.yaw
    && left.baseYaw === right.baseYaw
    && left.pitch === right.pitch
    && left.dist === right.dist
    && left.target.every((value, index) => value === right.target[index]);
}

function sanitizeTarget(value, fallback) {
  if (!Array.isArray(value) || value.length !== 3) return [...fallback];
  return value.map((component, index) => (
    isFiniteNumber(component) ? component : fallback[index]
  ));
}

export function clampCamera(camera, fallback = PRESETS.hero) {
  const safeFallback = {
    target: [...fallback.target],
    yaw: fallback.yaw,
    baseYaw: fallback.baseYaw ?? fallback.yaw,
    pitch: fallback.pitch,
    dist: fallback.dist,
  };

  return {
    target: sanitizeTarget(camera?.target, safeFallback.target),
    yaw: isFiniteNumber(camera?.yaw) ? camera.yaw : safeFallback.yaw,
    baseYaw: isFiniteNumber(camera?.baseYaw) ? camera.baseYaw : safeFallback.baseYaw,
    pitch: clamp(
      isFiniteNumber(camera?.pitch) ? camera.pitch : safeFallback.pitch,
      CAMERA_LIMITS.minPitch,
      CAMERA_LIMITS.maxPitch,
    ),
    dist: clamp(
      isFiniteNumber(camera?.dist) ? camera.dist : safeFallback.dist,
      CAMERA_LIMITS.minDistance,
      CAMERA_LIMITS.maxDistance,
    ),
  };
}

export function createAppState(options = {}) {
  const search = hasOwn(options, 'search')
    ? options.search
    : (typeof location === 'object' ? location.search : '');
  const initial = parseUrlState(search);
  const listeners = new Set();

  const data = {
    state: initial.state,
    view: initial.view,
    still: initial.still,
    clean: initial.clean,
    quality: initial.quality,
    reducedMotion: Boolean(options.reducedMotion),
    auto: !initial.still && !options.reducedMotion,
    camera: clonePreset(initial.view),
    revision: 0,
  };

  function getState() {
    return Object.freeze({
      state: data.state,
      view: data.view,
      auto: data.auto,
      still: data.still,
      clean: data.clean,
      quality: data.quality,
    });
  }

  function getCamera() {
    return freezeCamera(data.camera);
  }

  function getSnapshot() {
    return Object.freeze({
      ...getState(),
      camera: getCamera(),
      reducedMotion: data.reducedMotion,
      revision: data.revision,
    });
  }

  function notify(reason, previous) {
    data.revision += 1;
    const next = getSnapshot();
    for (const listener of listeners) listener(next, previous, reason);
    return next;
  }

  function setEnvironment(next) {
    if (!isValidEnvironment(next)) return false;
    if (next === data.state) return true;
    const previous = getSnapshot();
    data.state = next;
    notify('environment', previous);
    return true;
  }

  function setView(next) {
    if (!isValidView(next)) return false;
    const nextCamera = clonePreset(next);
    if (next === data.view && camerasEqual(nextCamera, data.camera)) return true;
    const previous = getSnapshot();
    data.view = next;
    data.camera = nextCamera;
    notify('view', previous);
    return true;
  }

  function setAuto(value) {
    const next = Boolean(value) && !data.reducedMotion;
    if (next === data.auto) return data.auto;
    const previous = getSnapshot();
    data.auto = next;
    notify('auto', previous);
    return data.auto;
  }

  function setQuality(next) {
    if (!isValidQualityMode(next)) return false;
    if (next === data.quality) return true;
    const previous = getSnapshot();
    data.quality = next;
    notify('quality', previous);
    return true;
  }

  function setReducedMotion(value) {
    const next = Boolean(value);
    if (next === data.reducedMotion) return data.reducedMotion;
    const previous = getSnapshot();
    data.reducedMotion = next;
    if (next) data.auto = false;
    notify('reduced-motion', previous);
    return data.reducedMotion;
  }

  function setCamera(patch, reason = 'camera') {
    if (!patch || typeof patch !== 'object') return false;
    const candidate = clampCamera({
      target: hasOwn(patch, 'target') ? patch.target : data.camera.target,
      yaw: hasOwn(patch, 'yaw') ? patch.yaw : data.camera.yaw,
      baseYaw: hasOwn(patch, 'baseYaw') ? patch.baseYaw : data.camera.baseYaw,
      pitch: hasOwn(patch, 'pitch') ? patch.pitch : data.camera.pitch,
      dist: hasOwn(patch, 'dist') ? patch.dist : data.camera.dist,
    }, data.camera);

    if (camerasEqual(candidate, data.camera)) return true;
    const previous = getSnapshot();
    data.camera = candidate;
    notify(reason, previous);
    return true;
  }

  function reset() {
    const previous = getSnapshot();
    data.view = 'hero';
    data.camera = clonePreset('hero');
    data.auto = !data.still && !data.reducedMotion;
    notify('reset', previous);
    return true;
  }

  function subscribe(listener, optionsForListener = {}) {
    if (typeof listener !== 'function') {
      throw new TypeError('State listener must be a function');
    }
    listeners.add(listener);
    if (optionsForListener.immediate) listener(getSnapshot(), null, 'initial');
    return () => listeners.delete(listener);
  }

  return Object.freeze({
    getState,
    getCamera,
    getSnapshot,
    setState: setEnvironment,
    setEnvironment,
    setView,
    setAuto,
    setQuality,
    setReducedMotion,
    setCamera,
    reset,
    subscribe,
  });
}

export const createState = createAppState;
