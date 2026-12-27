const NOOP = () => {};
const DRAG_YAW_PER_PIXEL = 0.006;
const DRAG_PITCH_PER_PIXEL = 0.004;
const KEY_YAW_STEP = 0.08;
const KEY_PITCH_STEP = 0.06;
const WHEEL_ZOOM_RATE = 0.001;

function isEditableTarget(target) {
  if (!(target instanceof Element)) return false;
  if (target.closest('button, select, input, textarea, label, [contenteditable="true"]')) return true;
  return target.isContentEditable;
}

function eventSamples(event) {
  if (typeof event.getCoalescedEvents !== 'function') return [event];
  try {
    const samples = event.getCoalescedEvents();
    return samples.length ? samples : [event];
  } catch {
    return [event];
  }
}

function pointFromEvent(event) {
  return { x: event.clientX, y: event.clientY };
}

function distanceBetween(left, right) {
  return Math.hypot(left.x - right.x, left.y - right.y);
}

export function normalizeWheelDelta(event, pageHeight = 800) {
  if (event.deltaMode === 1) return event.deltaY * 16;
  if (event.deltaMode === 2) return event.deltaY * pageHeight;
  return event.deltaY;
}

export function createInputController(options) {
  const element = options?.element;
  if (!(element instanceof Element)) {
    throw new TypeError('createInputController requires an element');
  }

  const keyTarget = options.keyTarget ?? window;
  const getCamera = options.getCamera ?? (() => ({ dist: 22.4 }));
  const onOrbit = options.onOrbit ?? NOOP;
  const onZoom = options.onZoom ?? NOOP;
  const onZoomTo = options.onZoomTo ?? null;
  const onToggleAuto = options.onToggleAuto ?? NOOP;
  const onReset = options.onReset ?? NOOP;
  const onInteraction = options.onInteraction ?? NOOP;
  const onGestureChange = options.onGestureChange ?? NOOP;

  const pointers = new Map();
  let gesture = 'idle';
  let dragPointerId = null;
  let pinch = null;
  let disposed = false;

  let flushQueued = false;
  let pendingYaw = 0;
  let pendingPitch = 0;
  let pendingZoomFactor = 1;
  let pendingZoomTarget = null;
  let pendingInteraction = false;

  function resetPending() {
    pendingYaw = 0;
    pendingPitch = 0;
    pendingZoomFactor = 1;
    pendingZoomTarget = null;
    pendingInteraction = false;
  }

  function flushPending() {
    flushQueued = false;
    if (disposed) {
      resetPending();
      return;
    }

    const yaw = pendingYaw;
    const pitch = pendingPitch;
    const factor = pendingZoomFactor;
    const target = pendingZoomTarget;
    const interacted = pendingInteraction;
    resetPending();

    if (interacted) onInteraction();
    if (yaw || pitch) onOrbit(yaw, pitch);

    if (target !== null && Number.isFinite(target)) {
      const nextTarget = target * factor;
      if (onZoomTo) {
        onZoomTo(nextTarget);
      } else {
        const currentDistance = getCamera()?.dist;
        if (Number.isFinite(currentDistance) && currentDistance > 0) {
          onZoom(nextTarget / currentDistance);
        }
      }
    } else if (factor !== 1 && Number.isFinite(factor) && factor > 0) {
      onZoom(factor);
    }
  }

  function queueFlush() {
    if (flushQueued || disposed) return;
    flushQueued = true;
    queueMicrotask(flushPending);
  }

  function queueOrbit(yaw, pitch) {
    pendingYaw += yaw;
    pendingPitch += pitch;
    pendingInteraction = true;
    queueFlush();
  }

  function queueZoomFactor(factor) {
    if (!Number.isFinite(factor) || factor <= 0) return;
    pendingZoomFactor *= factor;
    pendingInteraction = true;
    queueFlush();
  }

  function queueZoomTarget(distance) {
    if (!Number.isFinite(distance) || distance <= 0) return;
    pendingZoomTarget = distance;
    pendingInteraction = true;
    queueFlush();
  }

  function setGesture(next) {
    if (next === gesture) return;
    gesture = next;
    element.classList.toggle('is-dragging', gesture !== 'idle');
    onGestureChange(gesture);
  }

  function rebaseGesture() {
    const active = [...pointers.entries()];

    if (active.length >= 2) {
      const [[firstId, first], [secondId, second]] = active;
      const baseline = Math.max(1, distanceBetween(first, second));
      const cameraDistance = getCamera()?.dist;
      pinch = {
        ids: [firstId, secondId],
        distance: baseline,
        cameraDistance: Number.isFinite(cameraDistance) ? cameraDistance : 22.4,
      };
      dragPointerId = null;
      setGesture('pinch');
      return;
    }

    pinch = null;
    if (active.length === 1) {
      dragPointerId = active[0][0];
      setGesture('drag');
      return;
    }

    dragPointerId = null;
    setGesture('idle');
  }

  function capturePointer(event) {
    try {
      element.setPointerCapture?.(event.pointerId);
    } catch {
      // Capture can fail when a pointer is already ending; map cleanup still works.
    }
  }

  function releasePointerCapture(pointerId) {
    try {
      if (element.hasPointerCapture?.(pointerId)) element.releasePointerCapture(pointerId);
    } catch {
      // lostpointercapture performs the same idempotent cleanup.
    }
  }

  function onPointerDown(event) {
    if (disposed || event.button > 0 || isEditableTarget(event.target)) return;
    if (pointers.has(event.pointerId)) return;

    if (pointers.size) flushPending();
    try {
      element.focus?.({ preventScroll: true });
    } catch {
      element.focus?.();
    }
    pointers.set(event.pointerId, pointFromEvent(event));
    capturePointer(event);
    rebaseGesture();
  }

  function onPointerMove(event) {
    if (disposed || !pointers.has(event.pointerId)) return;
    const samples = eventSamples(event);

    if (gesture === 'drag' && dragPointerId === event.pointerId) {
      let previous = pointers.get(event.pointerId);
      let yaw = 0;
      let pitch = 0;

      for (const sample of samples) {
        const next = pointFromEvent(sample);
        yaw += (next.x - previous.x) * DRAG_YAW_PER_PIXEL;
        pitch += (next.y - previous.y) * DRAG_PITCH_PER_PIXEL;
        previous = next;
      }

      pointers.set(event.pointerId, previous);
      if (yaw || pitch) queueOrbit(yaw, pitch);
      return;
    }

    let latest = pointers.get(event.pointerId);
    for (const sample of samples) latest = pointFromEvent(sample);
    pointers.set(event.pointerId, latest);

    if (gesture !== 'pinch' || !pinch) return;
    const first = pointers.get(pinch.ids[0]);
    const second = pointers.get(pinch.ids[1]);
    if (!first || !second) {
      flushPending();
      rebaseGesture();
      return;
    }

    const currentDistance = Math.max(1, distanceBetween(first, second));
    queueZoomTarget(pinch.cameraDistance * pinch.distance / currentDistance);
  }

  function removePointer(pointerId, releaseCapture = true) {
    if (!pointers.has(pointerId)) return;

    // Apply the final pinch position before the surviving pointer becomes a drag anchor.
    flushPending();
    pointers.delete(pointerId);
    if (releaseCapture) releasePointerCapture(pointerId);
    rebaseGesture();
  }

  function onPointerUp(event) {
    removePointer(event.pointerId, true);
  }

  function onPointerCancel(event) {
    removePointer(event.pointerId, true);
  }

  function onLostPointerCapture(event) {
    removePointer(event.pointerId, false);
  }

  function onWheel(event) {
    if (disposed || isEditableTarget(event.target)) return;
    event.preventDefault();
    const pageHeight = element.getBoundingClientRect().height || window.innerHeight || 800;
    const pixels = normalizeWheelDelta(event, pageHeight);
    queueZoomFactor(Math.exp(pixels * WHEEL_ZOOM_RATE));
  }

  function onKeyDown(event) {
    if (
      disposed
      || event.altKey
      || event.ctrlKey
      || event.metaKey
      || isEditableTarget(event.target)
      || isEditableTarget(document.activeElement)
    ) return;

    if (event.code === 'Space') {
      event.preventDefault();
      flushPending();
      onToggleAuto();
      return;
    }

    if (event.key.toLowerCase() === 'r') {
      event.preventDefault();
      flushPending();
      onReset();
      return;
    }

    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      queueOrbit(KEY_YAW_STEP, 0);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      queueOrbit(-KEY_YAW_STEP, 0);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      queueOrbit(0, KEY_PITCH_STEP);
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      queueOrbit(0, -KEY_PITCH_STEP);
    } else if (event.key === '+' || event.key === '=' || event.code === 'NumpadAdd') {
      event.preventDefault();
      queueZoomFactor(0.9);
    } else if (event.key === '-' || event.code === 'NumpadSubtract') {
      event.preventDefault();
      queueZoomFactor(1.1);
    }
  }

  function clearPointers() {
    if (!pointers.size) return;
    flushPending();
    for (const pointerId of pointers.keys()) releasePointerCapture(pointerId);
    pointers.clear();
    rebaseGesture();
  }

  element.addEventListener('pointerdown', onPointerDown);
  element.addEventListener('pointermove', onPointerMove);
  element.addEventListener('pointerup', onPointerUp);
  element.addEventListener('pointercancel', onPointerCancel);
  element.addEventListener('lostpointercapture', onLostPointerCapture);
  element.addEventListener('wheel', onWheel, { passive: false });
  keyTarget.addEventListener('keydown', onKeyDown);
  window.addEventListener('blur', clearPointers);

  function dispose() {
    if (disposed) return;
    clearPointers();
    disposed = true;
    resetPending();
    element.classList.remove('is-dragging');
    element.removeEventListener('pointerdown', onPointerDown);
    element.removeEventListener('pointermove', onPointerMove);
    element.removeEventListener('pointerup', onPointerUp);
    element.removeEventListener('pointercancel', onPointerCancel);
    element.removeEventListener('lostpointercapture', onLostPointerCapture);
    element.removeEventListener('wheel', onWheel);
    keyTarget.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('blur', clearPointers);
  }

  return Object.freeze({
    dispose,
    flush: flushPending,
    getGesture: () => gesture,
    getPointerCount: () => pointers.size,
  });
}
