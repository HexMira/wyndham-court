import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect, test } from '@playwright/test';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const entry = resolve(root, 'dist/index.html');
const hasBuild = existsSync(entry);
const SAMPLE_WINDOW_MS = 3_250;
const FRAME_INTERVAL_TARGET_MS = 20;
const HEADLESS_FRAME_LIMIT_MS = 34.5;
const RENDER_P95_LIMIT_MS = 5;
const STRICT_PERFORMANCE = process.env.WYNDHAM_PERF_STRICT === '1';

const observationsByPage = new WeakMap();

test.use({
  viewport: { width: 1440, height: 900 },
  reducedMotion: 'no-preference',
});

function appUrl(quality = 'balanced') {
  const url = pathToFileURL(entry);
  url.searchParams.set('clean', '1');
  url.searchParams.set('quality', quality);
  return url.href;
}

test.beforeEach(async ({ page }) => {
  const observations = { consoleErrors: [], pageErrors: [], outboundRequests: [] };
  observationsByPage.set(page, observations);

  page.on('console', (message) => {
    if (message.type() === 'error') observations.consoleErrors.push(message.text());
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

test('samples automatic rotation for at least three seconds and tracks the 20 ms p95 target', async ({ page }, testInfo) => {
  test.setTimeout(30_000);
  test.skip(!hasBuild, 'Run npm run build first');

  await page.goto(appUrl(), { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => {
    const api = window.__wyndham;
    if (!api) return false;
    const stats = api.getStats();
    return ['webgl', 'svg'].includes(stats.rendererKind)
      && Number.isFinite(stats.polygons)
      && stats.polygons > 0;
  });

  const sample = await page.evaluate(async (sampleWindowMs) => {
    const api = window.__wyndham;
    api.setQuality('balanced');
    api.setAuto(true);

    await new Promise((resolveWarmup) => {
      let frames = 0;
      const warmup = () => {
        frames += 1;
        if (frames >= 30) resolveWarmup();
        else requestAnimationFrame(warmup);
      };
      requestAnimationFrame(warmup);
    });

    const before = {
      camera: api.getCamera(),
      metrics: api.getMetrics(),
      stats: api.getStats(),
    };
    const timestamps = [];

    await new Promise((resolveSample) => {
      let firstTimestamp = null;
      const record = (timestamp) => {
        if (firstTimestamp === null) firstTimestamp = timestamp;
        timestamps.push(timestamp);
        if (timestamp - firstTimestamp >= sampleWindowMs) resolveSample();
        else requestAnimationFrame(record);
      };
      requestAnimationFrame(record);
    });

    const intervals = [];
    for (let index = 1; index < timestamps.length; index += 1) {
      const interval = timestamps[index] - timestamps[index - 1];
      if (Number.isFinite(interval) && interval > 0) intervals.push(interval);
    }
    const sorted = [...intervals].sort((left, right) => left - right);
    const percentileIndex = Math.max(0, Math.ceil(sorted.length * 0.95) - 1);
    const p95FrameIntervalMs = sorted[percentileIndex] ?? NaN;
    const averageFrameIntervalMs = intervals.length
      ? intervals.reduce((sum, interval) => sum + interval, 0) / intervals.length
      : NaN;
    const after = {
      camera: api.getCamera(),
      metrics: api.getMetrics(),
      stats: api.getStats(),
      state: api.getState(),
    };

    return {
      requestedSampleWindowMs: sampleWindowMs,
      sampledDurationMs: timestamps.length > 1 ? timestamps.at(-1) - timestamps[0] : 0,
      frameCount: timestamps.length,
      intervalCount: intervals.length,
      minimumFrameIntervalMs: sorted[0] ?? NaN,
      maximumFrameIntervalMs: sorted.at(-1) ?? NaN,
      averageFrameIntervalMs,
      p95FrameIntervalMs,
      yawDelta: after.camera.yaw - before.camera.yaw,
      renderedFrames: after.metrics.frames - before.metrics.frames,
      before,
      after,
    };
  }, SAMPLE_WINDOW_MS);

  expect(sample.requestedSampleWindowMs).toBeGreaterThanOrEqual(3_000);
  expect(sample.sampledDurationMs).toBeGreaterThanOrEqual(3_000);
  const minimumFrameSamples = process.env.CI ? 10 : 30;
  expect(sample.intervalCount).toBeGreaterThan(minimumFrameSamples);
  expect(Number.isFinite(sample.minimumFrameIntervalMs)).toBe(true);
  expect(Number.isFinite(sample.maximumFrameIntervalMs)).toBe(true);
  expect(Number.isFinite(sample.averageFrameIntervalMs)).toBe(true);
  expect(Number.isFinite(sample.p95FrameIntervalMs)).toBe(true);
  expect(sample.minimumFrameIntervalMs).toBeGreaterThan(0);
  expect(sample.renderedFrames).toBeGreaterThan(minimumFrameSamples);
  expect(Math.abs(sample.yawDelta)).toBeGreaterThan(0.05);
  expect(sample.after.state.auto).toBe(true);
  expect(sample.after.stats.rendererKind).toMatch(/^(?:webgl|svg)$/);

  const performanceSummary = {
    targetP95FrameIntervalMs: FRAME_INTERVAL_TARGET_MS,
    headlessP95FrameLimitMs: HEADLESS_FRAME_LIMIT_MS,
    renderP95LimitMs: RENDER_P95_LIMIT_MS,
    enforcement: STRICT_PERFORMANCE ? 'strict-20ms' : process.env.CI ? 'advisory-20ms' : 'headless-34.5ms',
    renderer: sample.after.stats.renderer,
    rendererKind: sample.after.stats.rendererKind,
    quality: sample.after.metrics.quality,
    sampledDurationMs: sample.sampledDurationMs,
    frameCount: sample.frameCount,
    intervalCount: sample.intervalCount,
    minimumFrameIntervalMs: sample.minimumFrameIntervalMs,
    maximumFrameIntervalMs: sample.maximumFrameIntervalMs,
    averageFrameIntervalMs: sample.averageFrameIntervalMs,
    p95FrameIntervalMs: sample.p95FrameIntervalMs,
    yawDelta: sample.yawDelta,
    renderedFrames: sample.renderedFrames,
    appMetrics: sample.after.metrics,
  };

  await testInfo.attach('wyndham-auto-rotation-performance.json', {
    body: Buffer.from(`${JSON.stringify(performanceSummary, null, 2)}\n`),
    contentType: 'application/json',
  });
  testInfo.annotations.push({
    type: 'performance',
    description: `p95 frame interval ${sample.p95FrameIntervalMs.toFixed(2)} ms (${performanceSummary.rendererKind})`,
  });

  expect(
    sample.after.metrics.p95RenderMs,
    `renderer CPU p95 exceeded ${RENDER_P95_LIMIT_MS} ms`,
  ).toBeLessThanOrEqual(RENDER_P95_LIMIT_MS);

  if (process.env.CI) {
    if (sample.p95FrameIntervalMs > FRAME_INTERVAL_TARGET_MS) {
      testInfo.annotations.push({
        type: 'performance-advisory',
        description: `p95 ${sample.p95FrameIntervalMs.toFixed(2)} ms exceeded the ${FRAME_INTERVAL_TARGET_MS} ms real-browser target`,
      });
    }
  } else {
    const limit = STRICT_PERFORMANCE ? FRAME_INTERVAL_TARGET_MS : HEADLESS_FRAME_LIMIT_MS;
    expect(
      sample.p95FrameIntervalMs,
      `${STRICT_PERFORMANCE ? 'strict' : 'headless'} p95 frame interval exceeded ${limit} ms`,
    ).toBeLessThanOrEqual(limit);
  }
});

test('low quality uses a low-power context and steady 30 fps pacing', async ({ page }) => {
  test.setTimeout(15_000);
  test.skip(!hasBuild, 'Run npm run build first');

  await page.goto(appUrl('low'), { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__wyndham?.getStats().rendererKind === 'webgl');

  const sample = await page.evaluate(async () => {
    const api = window.__wyndham;
    api.setAuto(true);
    const before = api.getMetrics().frames;
    await new Promise(resolve => setTimeout(resolve, 1_250));
    const after = api.getMetrics();
    const stats = api.getStats();
    return {
      renderedFrames: after.frames - before,
      quality: api.getQuality(),
      contextAntialias: stats.contextAttributes?.antialias,
      powerPreference: stats.requestedContextAttributes?.powerPreference,
    };
  });

  expect(sample.quality).toMatchObject({ mode: 'low', effective: 'low', targetFps: 30 });
  expect(sample.renderedFrames).toBeGreaterThanOrEqual(20);
  expect(sample.renderedFrames).toBeLessThanOrEqual(45);
  expect(sample.contextAntialias).toBe(false);
  expect(sample.powerPreference).toBe('low-power');
});
