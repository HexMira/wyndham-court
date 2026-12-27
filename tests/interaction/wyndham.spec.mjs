import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect, test } from '@playwright/test';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const entry = resolve(root, 'dist/index.html');
const hasBuild = existsSync(entry);

const STATES = ['day', 'dusk', 'night'];
const VIEWS = ['hero', 'facade', 'courtyard', 'undercroft', 'aerial'];
const HERO_CAMERA = Object.freeze({
  target: [0.1, 0.55, 2.6],
  yaw: 2.3,
  pitch: 0.13,
  dist: 22.4,
});
const QUALITY_EXPECTATIONS = Object.freeze({
  auto: Object.freeze({ effective: 'balanced', lod: 2, pixelRatio: 1.5, targetFps: 60, antialias: true, shadows: true }),
  high: Object.freeze({ effective: 'high', lod: 3, pixelRatio: 2, targetFps: 60, antialias: true, shadows: true }),
  balanced: Object.freeze({ effective: 'balanced', lod: 2, pixelRatio: 1.5, targetFps: 60, antialias: true, shadows: true }),
  low: Object.freeze({ effective: 'low', lod: 1, pixelRatio: 1, targetFps: 30, antialias: false, shadows: false }),
});

const observationsByPage = new WeakMap();

function appUrl(parameters = {}) {
  const url = pathToFileURL(entry);
  for (const [name, value] of Object.entries(parameters)) {
    if (value !== undefined && value !== null) url.searchParams.set(name, String(value));
  }
  return url.href;
}

function consoleLocation(message) {
  const location = message.location();
  if (!location.url) return '';
  return ` (${location.url}:${location.lineNumber ?? 0}:${location.columnNumber ?? 0})`;
}

test.beforeEach(async ({ page }) => {
  const observations = { consoleErrors: [], pageErrors: [], outboundRequests: [] };
  observationsByPage.set(page, observations);

  page.on('console', (message) => {
    if (message.type() === 'error') {
      observations.consoleErrors.push(`${message.text()}${consoleLocation(message)}`);
    }
  });
  page.on('pageerror', (error) => observations.pageErrors.push(error.stack || error.message));
  page.on('request', (request) => {
    if (/^https?:\/\//i.test(request.url())) observations.outboundRequests.push(request.url());
  });

  await page.route(/^https?:\/\//i, (route) => route.abort('blockedbyclient'));
});

test.afterEach(async ({ page }) => {
  const observations = observationsByPage.get(page) ?? {
    consoleErrors: [],
    pageErrors: [],
    outboundRequests: [],
  };
  expect.soft(observations.outboundRequests, 'file:// execution made outbound HTTP(S) requests').toEqual([]);
  expect.soft(observations.pageErrors, 'uncaught page errors were emitted').toEqual([]);
  expect.soft(observations.consoleErrors, 'console.error messages were emitted').toEqual([]);
});

async function openApp(page, parameters = {}) {
  test.skip(!hasBuild, 'Run npm run build first');
  await page.goto(appUrl(parameters), { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => {
    const api = window.__wyndham;
    if (!api) return false;
    const stats = api.getStats();
    return ['webgl', 'svg'].includes(stats.rendererKind)
      && Number.isFinite(stats.polygons)
      && stats.polygons > 0;
  });

  const state = await page.evaluate(() => window.__wyndham.getState());
  if (!state.auto) {
    await page.evaluate(() => window.__wyndham.whenIdle({ includeAuto: true }));
  }
}

async function waitUntilPausedAndIdle(page) {
  return page.evaluate(() => window.__wyndham.whenIdle({ includeAuto: true }));
}

async function readGeometryHealth(page) {
  return page.evaluate(() => {
    const api = window.__wyndham;
    const stats = api.getStats();
    const camera = api.getCamera();
    const canvas = document.getElementById('sceneCanvas');
    const svg = document.getElementById('sceneFallback');
    const canvasRect = canvas.getBoundingClientRect();
    const svgRect = svg.getBoundingClientRect();
    const commonNumbers = [
      stats.width,
      stats.height,
      stats.zoom,
      stats.faces,
      stats.polygons,
      camera.yaw,
      camera.pitch,
      camera.dist,
      ...camera.target,
    ];

    const result = {
      rendererKind: stats.rendererKind,
      renderer: stats.renderer,
      commonFinite: commonNumbers.every(Number.isFinite),
      faces: stats.faces,
      polygons: stats.polygons,
      width: stats.width,
      height: stats.height,
      zoom: stats.zoom,
      cameraTargetLength: camera.target.length,
      canvasHidden: canvas.hidden,
      svgHidden: svg.hasAttribute('hidden'),
      canvas: null,
      svg: null,
    };

    if (stats.rendererKind === 'webgl') {
      const context = canvas.getContext('webgl2');
      const numbers = [
        canvas.width,
        canvas.height,
        canvasRect.left,
        canvasRect.top,
        canvasRect.right,
        canvasRect.bottom,
        canvasRect.width,
        canvasRect.height,
        context?.drawingBufferWidth,
        context?.drawingBufferHeight,
        stats.viewport?.drawingBufferWidth,
        stats.viewport?.drawingBufferHeight,
      ];
      result.canvas = {
        contextPresent: Boolean(context),
        contextLost: context?.isContextLost() ?? true,
        finite: numbers.every(Number.isFinite),
        positive: canvas.width > 0
          && canvas.height > 0
          && canvasRect.width > 0
          && canvasRect.height > 0
          && (context?.drawingBufferWidth ?? 0) > 0
          && (context?.drawingBufferHeight ?? 0) > 0,
        status: stats.status,
      };
    } else {
      const visiblePolygons = [...document.querySelectorAll('#fallbackWorld polygon')]
        .filter((polygon) => polygon.getAttribute('display') !== 'none');
      let coordinateCount = 0;
      let invalidPolygonCount = 0;
      for (const polygon of visiblePolygons) {
        const points = polygon.getAttribute('points')?.trim() ?? '';
        const coordinates = points ? points.split(/[\s,]+/).map(Number) : [];
        coordinateCount += coordinates.length;
        if (
          coordinates.length < 6
          || coordinates.length % 2 !== 0
          || coordinates.some((value) => !Number.isFinite(value))
        ) {
          invalidPolygonCount += 1;
        }
      }

      const viewBox = svg.viewBox.baseVal;
      const numbers = [
        viewBox.x,
        viewBox.y,
        viewBox.width,
        viewBox.height,
        svgRect.left,
        svgRect.top,
        svgRect.right,
        svgRect.bottom,
        svgRect.width,
        svgRect.height,
      ];
      result.svg = {
        finite: numbers.every(Number.isFinite),
        positive: viewBox.width > 0 && viewBox.height > 0 && svgRect.width > 0 && svgRect.height > 0,
        visiblePolygonCount: visiblePolygons.length,
        coordinateCount,
        invalidPolygonCount,
      };
    }
    return result;
  });
}

async function expectFiniteGeometry(page) {
  const health = await readGeometryHealth(page);
  expect(health.commonFinite).toBe(true);
  expect(health.cameraTargetLength).toBe(3);
  expect(health.faces).toBeGreaterThan(0);
  expect(health.polygons).toBeGreaterThan(0);
  expect(health.width).toBeGreaterThan(0);
  expect(health.height).toBeGreaterThan(0);
  expect(health.zoom).toBeGreaterThan(0);

  if (health.rendererKind === 'webgl') {
    expect(health.renderer).toBe('WebGL2');
    expect(health.canvasHidden).toBe(false);
    expect(health.svgHidden).toBe(true);
    expect(health.canvas).toMatchObject({
      contextPresent: true,
      contextLost: false,
      finite: true,
      positive: true,
      status: 'ready',
    });
  } else {
    expect(health.rendererKind).toBe('svg');
    expect(health.renderer).toBe('SVG fallback');
    expect(health.canvasHidden).toBe(true);
    expect(health.svgHidden).toBe(false);
    expect(health.svg.finite).toBe(true);
    expect(health.svg.positive).toBe(true);
    expect(health.svg.visiblePolygonCount).toBe(health.polygons);
    expect(health.svg.visiblePolygonCount).toBeGreaterThan(0);
    expect(health.svg.coordinateCount).toBeGreaterThanOrEqual(health.svg.visiblePolygonCount * 6);
    expect(health.svg.invalidPolygonCount).toBe(0);
  }

  return health;
}

test('loads as a self-contained file with a frozen public API and no outbound network', async ({ page }) => {
  await openApp(page, { still: 1, clean: 1, quality: 'low' });

  expect(new URL(page.url()).protocol).toBe('file:');
  await expect(page.locator('#renderNotice')).toBeHidden();
  await expect(page.locator('#stage')).toHaveAttribute('tabindex', '0');
  await expect(page.locator('#stage')).toHaveAttribute('aria-keyshortcuts', /ArrowLeft.*Space.*R/);
  await expect(page.locator('#toast')).toHaveAttribute('aria-hidden', 'true');
  await expect(page.locator('[role="status"]')).toHaveCount(2);

  const apiShape = await page.evaluate(async () => {
    const api = window.__wyndham;
    return {
      frozen: Object.isFrozen(api),
      methods: [
        'setState', 'setView', 'setAuto', 'reset', 'getState', 'getStats',
        'getCamera', 'getMetrics', 'getQuality', 'setQuality', 'whenIdle',
      ].filter((name) => typeof api[name] === 'function'),
    };
  });

  expect(apiShape.frozen).toBe(true);
  expect(apiShape.methods).toEqual([
    'setState', 'setView', 'setAuto', 'reset', 'getState', 'getStats',
    'getCamera', 'getMetrics', 'getQuality', 'setQuality', 'whenIdle',
  ]);
  expect(observationsByPage.get(page).outboundRequests).toEqual([]);
  await expectFiniteGeometry(page);
});

test('renders every combination of five views and three environment states with exclusive aria-pressed controls', async ({ page }) => {
  test.setTimeout(60_000);
  await openApp(page, { state: 'night', view: 'aerial', still: 1, quality: 'low' });

  for (const state of STATES) {
    await test.step(`environment: ${state}`, async () => {
      const stateButton = page.locator(`.state-button[data-state="${state}"]`);
      await stateButton.click();
      await expect(stateButton).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('.state-button[aria-pressed="true"]')).toHaveCount(1);
      await expect(page.locator('.state-button[aria-pressed="true"]')).toHaveAttribute('data-state', state);
      await expect(page.locator('body')).toHaveAttribute('data-environment', state);
    });

    for (const view of VIEWS) {
      await test.step(`${state}/${view}`, async () => {
        const viewButton = page.locator(`.view-button[data-view="${view}"]`);
        await viewButton.click();
        await waitUntilPausedAndIdle(page);

        await expect(viewButton).toHaveAttribute('aria-pressed', 'true');
        await expect(page.locator('.view-button[aria-pressed="true"]')).toHaveCount(1);
        await expect(page.locator('.view-button[aria-pressed="true"]')).toHaveAttribute('data-view', view);

        const current = await page.evaluate(() => window.__wyndham.getState());
        expect(current).toMatchObject({ state, view, auto: false, still: true, quality: 'low' });
        const currentUrl = new URL(page.url());
        expect(currentUrl.searchParams.get('state')).toBe(state);
        expect(currentUrl.searchParams.get('view')).toBe(view);
        expect(currentUrl.searchParams.get('still')).toBe('1');
        await expectFiniteGeometry(page);
      });
    }
  }
});

test('uses the WebGL2 renderer whenever the browser can create WebGL2', async ({ page }, testInfo) => {
  await openApp(page, { still: 1, clean: 1, quality: 'low' });

  const renderer = await page.evaluate(() => {
    const probe = document.createElement('canvas');
    const webgl2Available = Boolean(probe.getContext('webgl2'));
    const stats = window.__wyndham.getStats();
    return {
      webgl2Available,
      rendererKind: stats.rendererKind,
      bodyRenderer: document.body.dataset.renderer,
    };
  });

  if (renderer.webgl2Available) {
    expect(renderer.rendererKind).toBe('webgl');
    expect(renderer.bodyRenderer).toBe('webgl');
  } else {
    testInfo.annotations.push({
      type: 'renderer',
      description: 'WebGL2 was unavailable in this browser; the SVG fallback was expected.',
    });
    expect(renderer.rendererKind).toBe('svg');
    expect(renderer.bodyRenderer).toBe('svg');
  }
  await expectFiniteGeometry(page);
});

test('renderer=svg query selects the finite SVG fallback deterministically', async ({ page }) => {
  await openApp(page, { renderer: 'svg', still: 1, clean: 1, quality: 'low' });

  const stats = await page.evaluate(() => window.__wyndham.getStats());
  expect(stats.rendererKind).toBe('svg');
  expect(stats.renderer).toBe('SVG fallback');
  expect(stats.fallbackReason).toBe('forced by renderer=svg');
  expect(new URL(page.url()).searchParams.get('renderer')).toBe('svg');
  await expect(page.locator('#renderNotice')).toBeHidden();
  await expectFiniteGeometry(page);
});

test('falls back automatically to finite SVG geometry when WebGL is unavailable', async ({ page }) => {
  await page.addInitScript(() => {
    const nativeGetContext = HTMLCanvasElement.prototype.getContext;
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
      configurable: true,
      value(type, ...args) {
        if (/^(?:webgl2?|experimental-webgl)$/i.test(String(type))) return null;
        return nativeGetContext.call(this, type, ...args);
      },
    });
  });

  await openApp(page, { still: 1, clean: 1, quality: 'low' });
  const stats = await page.evaluate(() => window.__wyndham.getStats());
  expect(stats.rendererKind).toBe('svg');
  expect(stats.renderer).toBe('SVG fallback');
  expect(stats.fallbackReason).toContain('WebGL2 renderer initialization failed');
  await expect(page.locator('#renderNotice')).toBeHidden();
  await expectFiniteGeometry(page);
});

test('preserves still=1 through reset and does not restart automatic rotation', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await openApp(page, { state: 'night', view: 'aerial', still: 1, quality: 'high' });

  const enabled = await page.evaluate(() => window.__wyndham.setAuto(true));
  expect(enabled).toBe(true);
  await expect(page.locator('#pauseButton')).toHaveAttribute('aria-pressed', 'true');

  await page.locator('#resetButton').click();
  await waitUntilPausedAndIdle(page);

  const reset = await page.evaluate(() => ({
    state: window.__wyndham.getState(),
    camera: window.__wyndham.getCamera(),
  }));
  expect(reset.state).toEqual({
    state: 'night',
    view: 'hero',
    auto: false,
    still: true,
    clean: false,
    quality: 'high',
  });
  expect(reset.camera).toMatchObject(HERO_CAMERA);
  await expect(page.locator('#pauseButton')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#pauseButton')).toHaveText('自动环绕');

  const url = new URL(page.url());
  expect(url.searchParams.get('still')).toBe('1');
  expect(url.searchParams.get('state')).toBe('night');
  expect(url.searchParams.get('view')).toBe('hero');
  expect(url.searchParams.get('quality')).toBe('high');
});

test('keyboard and utility buttons pause and reset with accessible pressed state', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await openApp(page, { quality: 'low' });

  const pause = page.locator('#pauseButton');
  const reset = page.locator('#resetButton');
  await expect(pause).toBeEnabled();
  await expect(pause).toHaveAttribute('aria-keyshortcuts', 'Space');
  await expect(reset).toHaveAttribute('aria-keyshortcuts', 'R');
  await expect(pause).toHaveAttribute('aria-pressed', 'true');
  await expect(pause).toHaveText('自动环绕');

  await page.keyboard.press('Space');
  await waitUntilPausedAndIdle(page);
  await expect(pause).toHaveAttribute('aria-pressed', 'false');
  await expect(pause).toHaveText('自动环绕');
  expect(await page.evaluate(() => window.__wyndham.getState().auto)).toBe(false);

  await page.keyboard.press('Space');
  await expect(pause).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => window.__wyndham.getState().auto)).toBe(true);

  await page.evaluate(() => window.__wyndham.setView('courtyard'));
  const presetCamera = await page.evaluate(() => window.__wyndham.getCamera());
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('-');
  await waitUntilPausedAndIdle(page);
  const movedCamera = await page.evaluate(() => window.__wyndham.getCamera());
  expect(movedCamera.yaw).toBeGreaterThan(presetCamera.yaw);
  expect(movedCamera.dist).toBeGreaterThan(presetCamera.dist);

  await page.keyboard.press('r');
  await expect(page.locator('.view-button[data-view="hero"]')).toHaveAttribute('aria-pressed', 'true');
  const keyboardReset = await page.evaluate(() => ({
    state: window.__wyndham.getState(),
    camera: window.__wyndham.getCamera(),
  }));
  expect(keyboardReset.state).toMatchObject({ view: 'hero', auto: true, still: false });
  expect(keyboardReset.camera.target).toEqual(HERO_CAMERA.target);
  expect(keyboardReset.camera.baseYaw).toBe(HERO_CAMERA.yaw);
  expect(keyboardReset.camera.pitch).toBe(HERO_CAMERA.pitch);
  expect(keyboardReset.camera.dist).toBe(HERO_CAMERA.dist);
  expect(keyboardReset.camera.yaw).toBeGreaterThanOrEqual(HERO_CAMERA.yaw);
  expect(keyboardReset.camera.yaw).toBeLessThan(HERO_CAMERA.yaw + 0.05);
  await expect(pause).toHaveAttribute('aria-pressed', 'true');

  await pause.click();
  await waitUntilPausedAndIdle(page);
  await expect(pause).toHaveAttribute('aria-pressed', 'false');
  await pause.click();
  await expect(pause).toHaveAttribute('aria-pressed', 'true');

  await page.locator('.view-button[data-view="undercroft"]').click();
  await reset.click();
  await expect(page.locator('.view-button[data-view="hero"]')).toHaveAttribute('aria-pressed', 'true');
  expect(await reset.getAttribute('aria-pressed')).toBeNull();
});

test('undercroft is a zoom-in preset and wheel directions remain correct', async ({ page }) => {
  await openApp(page, { view: 'aerial', still: 1, quality: 'low' });
  const aerialDistance = await page.evaluate(() => window.__wyndham.getCamera().dist);

  await page.locator('.view-button[data-view="undercroft"]').click();
  await waitUntilPausedAndIdle(page);
  const undercroftDistance = await page.evaluate(() => window.__wyndham.getCamera().dist);
  expect(undercroftDistance).toBeLessThan(aerialDistance);
  expect(undercroftDistance).toBeCloseTo(9.5, 5);

  const stage = await page.locator('#stage').boundingBox();
  expect(stage).not.toBeNull();
  await page.mouse.move(stage.x + stage.width / 2, stage.y + stage.height / 2);
  await page.mouse.wheel(0, -240);
  await waitUntilPausedAndIdle(page);
  const zoomedInDistance = await page.evaluate(() => window.__wyndham.getCamera().dist);
  expect(zoomedInDistance).toBeLessThan(undercroftDistance);

  await page.mouse.wheel(0, 240);
  await waitUntilPausedAndIdle(page);
  const zoomedOutDistance = await page.evaluate(() => window.__wyndham.getCamera().dist);
  expect(zoomedOutDistance).toBeGreaterThan(zoomedInDistance);
  await expectFiniteGeometry(page);
});

test('quality selector applies every supported mode and reports the effective profile', async ({ page }) => {
  await openApp(page, { still: 1 });
  const select = page.locator('#qualityMode');

  for (const [mode, expected] of Object.entries(QUALITY_EXPECTATIONS)) {
    await test.step(mode, async () => {
      await select.selectOption(mode);
      await waitUntilPausedAndIdle(page);

      await expect(select).toHaveValue(mode);
      await expect(page.locator('html')).toHaveAttribute('data-quality', mode);
      const snapshot = await page.evaluate(() => ({
        state: window.__wyndham.getState(),
        quality: window.__wyndham.getQuality(),
      }));
      expect(snapshot.state.quality).toBe(mode);
      expect(snapshot.quality).toMatchObject({ mode, ...expected, moving: false });
      expect(Number.isFinite(snapshot.quality.renderScale)).toBe(true);
      expect(snapshot.quality.renderScale).toBeGreaterThan(0);

      const qualityParameter = new URL(page.url()).searchParams.get('quality');
      expect(qualityParameter).toBe(mode === 'auto' ? null : mode);
      await expectFiniteGeometry(page);
    });
  }
});

test('whenIdle resolves and a paused renderer remains idle', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await openApp(page, { quality: 'low' });

  const idleStart = await page.evaluate(async () => {
    const api = window.__wyndham;
    api.setAuto(false);
    const resolvedStats = await api.whenIdle({ includeAuto: true });
    return {
      resolvedStats,
      state: api.getState(),
      camera: api.getCamera(),
      metrics: api.getMetrics(),
    };
  });
  expect(idleStart.state.auto).toBe(false);
  expect(idleStart.resolvedStats.rendererKind).toMatch(/^(?:webgl|svg)$/);
  expect(idleStart.metrics.frames).toBeGreaterThan(0);

  await page.waitForTimeout(400);
  const idleEnd = await page.evaluate(() => ({
    state: window.__wyndham.getState(),
    camera: window.__wyndham.getCamera(),
    metrics: window.__wyndham.getMetrics(),
  }));
  expect(idleEnd.state.auto).toBe(false);
  expect(idleEnd.camera).toEqual(idleStart.camera);
  expect(idleEnd.metrics.frames).toBe(idleStart.metrics.frames);

  const invalidCalls = await page.evaluate(() => {
    const api = window.__wyndham;
    const before = api.getState();
    const accepted = [api.setState('rain'), api.setView('roof'), api.setQuality('ultra')];
    return { before, accepted, after: api.getState() };
  });
  expect(invalidCalls.accepted).toEqual([false, false, false]);
  expect(invalidCalls.after).toEqual(invalidCalls.before);
});

for (const viewport of [
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
]) {
  test(`keeps controls and finite active geometry inside ${viewport.width}x${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openApp(page, { still: 1, quality: 'low' });

    const layout = await page.evaluate(() => {
      const stage = document.getElementById('stage').getBoundingClientRect();
      const dock = document.querySelector('.control-dock').getBoundingClientRect();
      const visibleControls = [...document.querySelectorAll('button, select')]
        .filter((element) => {
          const style = getComputedStyle(element);
          const rect = element.getBoundingClientRect();
          return style.display !== 'none'
            && style.visibility !== 'hidden'
            && rect.width > 0
            && rect.height > 0;
        })
        .map((element) => {
          const rect = element.getBoundingClientRect();
          return {
            label: element.getAttribute('aria-label') || element.textContent.trim(),
            left: rect.left,
            top: rect.top,
            right: rect.right,
            bottom: rect.bottom,
            width: rect.width,
            height: rect.height,
          };
        });
      return {
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        stage: { left: stage.left, top: stage.top, right: stage.right, bottom: stage.bottom, width: stage.width, height: stage.height },
        dock: { left: dock.left, top: dock.top, right: dock.right, bottom: dock.bottom, width: dock.width, height: dock.height },
        visibleControls,
        scrollWidth: document.documentElement.scrollWidth,
        scrollHeight: document.documentElement.scrollHeight,
      };
    });

    expect(layout.innerWidth).toBe(viewport.width);
    expect(layout.innerHeight).toBe(viewport.height);
    expect(layout.stage).toMatchObject({
      left: 0,
      top: 0,
      right: viewport.width,
      bottom: viewport.height,
      width: viewport.width,
      height: viewport.height,
    });
    expect(layout.scrollWidth).toBeLessThanOrEqual(viewport.width);
    expect(layout.scrollHeight).toBeLessThanOrEqual(viewport.height);
    expect(layout.dock.left).toBeGreaterThanOrEqual(0);
    expect(layout.dock.top).toBeGreaterThanOrEqual(0);
    expect(layout.dock.right).toBeLessThanOrEqual(viewport.width);
    expect(layout.dock.bottom).toBeLessThanOrEqual(viewport.height);
    expect(layout.visibleControls).toHaveLength(11);

    for (const control of layout.visibleControls) {
      expect(control.width, `${control.label} has no width`).toBeGreaterThan(0);
      expect(control.height, `${control.label} has no height`).toBeGreaterThan(0);
      expect(control.left, `${control.label} crosses the left edge`).toBeGreaterThanOrEqual(0);
      expect(control.top, `${control.label} crosses the top edge`).toBeGreaterThanOrEqual(0);
      expect(control.right, `${control.label} crosses the right edge`).toBeLessThanOrEqual(viewport.width);
      expect(control.bottom, `${control.label} crosses the bottom edge`).toBeLessThanOrEqual(viewport.height);
      if (viewport.width === 390) {
        expect(control.width, `${control.label} is too narrow for touch`).toBeGreaterThanOrEqual(44);
        expect(control.height, `${control.label} is too short for touch`).toBeGreaterThanOrEqual(42);
      }
    }

    const health = await expectFiniteGeometry(page);
    expect(health.width).toBe(viewport.width);
    expect(health.height).toBe(viewport.height);
  });
}
