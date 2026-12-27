const EPSILON = 1e-10;

function assertBuilder(builder) {
  if (!builder || typeof builder.triangle !== 'function' || typeof builder.quad !== 'function') {
    throw new TypeError('A MeshBuilder-compatible target is required.');
  }
}

function assertVector3(value, label) {
  if (
    value == null
    || typeof value.length !== 'number'
    || value.length !== 3
    || !Array.from(value).every(Number.isFinite)
  ) {
    throw new TypeError(`${label} must contain three finite numbers.`);
  }
}

function assertMaterial(materialId) {
  if (!Number.isInteger(materialId) || materialId < 0 || materialId > 255) {
    throw new RangeError('materialId must be an integer from 0 through 255.');
  }
}

function orderedRange(a, b, label) {
  if (!Number.isFinite(a) || !Number.isFinite(b) || Math.abs(a - b) <= EPSILON) {
    throw new RangeError(`${label} must have two distinct finite values.`);
  }
  return a < b ? [a, b] : [b, a];
}

function signedArea2(points) {
  let area = 0;
  for (let index = 0; index < points.length; index += 1) {
    const next = points[(index + 1) % points.length];
    area += points[index][0] * next[1] - next[0] * points[index][1];
  }
  return area;
}

function normalizedPolygon2(points, label) {
  if (!Array.isArray(points) || points.length < 3) {
    throw new TypeError(`${label} needs at least three points.`);
  }
  const shape = points.map((point, index) => {
    if (
      point == null
      || typeof point.length !== 'number'
      || point.length !== 2
      || !Array.from(point).every(Number.isFinite)
    ) {
      throw new TypeError(`${label}[${index}] must contain two finite numbers.`);
    }
    return [point[0], point[1]];
  });
  const area = signedArea2(shape);
  if (Math.abs(area) <= EPSILON) throw new RangeError(`${label} has no area.`);
  return area > 0 ? shape : shape.reverse();
}

export function addBox(builder, minimum, maximum, materialId, options = {}) {
  assertBuilder(builder);
  assertVector3(minimum, 'minimum');
  assertVector3(maximum, 'maximum');
  assertMaterial(materialId);
  const [x0, x1] = orderedRange(minimum[0], maximum[0], 'box x extent');
  const [y0, y1] = orderedRange(minimum[1], maximum[1], 'box y extent');
  const [z0, z1] = orderedRange(minimum[2], maximum[2], 'box z extent');
  const enabled = options.faces ? new Set(options.faces) : null;
  const has = face => !enabled || enabled.has(face);

  const p000 = [x0, y0, z0];
  const p100 = [x1, y0, z0];
  const p110 = [x1, y1, z0];
  const p010 = [x0, y1, z0];
  const p001 = [x0, y0, z1];
  const p101 = [x1, y0, z1];
  const p111 = [x1, y1, z1];
  const p011 = [x0, y1, z1];

  if (has('bottom')) builder.quad(p000, p010, p110, p100, materialId);
  if (has('top')) builder.quad(p001, p101, p111, p011, materialId);
  if (has('front')) builder.quad(p000, p100, p101, p001, materialId);
  if (has('back')) builder.quad(p010, p011, p111, p110, materialId);
  if (has('left')) builder.quad(p000, p001, p011, p010, materialId);
  if (has('right')) builder.quad(p100, p110, p111, p101, materialId);
  return builder;
}

export function box(builder, x1, y1, z1, x2, y2, z2, materialId, options) {
  return addBox(builder, [x1, y1, z1], [x2, y2, z2], materialId, options);
}

export function addPlaneY(builder, x1, x2, y, z1, z2, positive, materialId) {
  assertBuilder(builder);
  assertMaterial(materialId);
  const [x0, x3] = orderedRange(x1, x2, 'plane x extent');
  const [z0, z3] = orderedRange(z1, z2, 'plane z extent');
  if (!Number.isFinite(y)) throw new TypeError('plane y coordinate must be finite.');
  if (positive) {
    builder.quad([x0, y, z0], [x0, y, z3], [x3, y, z3], [x3, y, z0], materialId);
  } else {
    builder.quad([x0, y, z0], [x3, y, z0], [x3, y, z3], [x0, y, z3], materialId);
  }
  return builder;
}

export function addPlaneX(builder, x, y1, y2, z1, z2, positive, materialId) {
  assertBuilder(builder);
  assertMaterial(materialId);
  const [y0, y3] = orderedRange(y1, y2, 'plane y extent');
  const [z0, z3] = orderedRange(z1, z2, 'plane z extent');
  if (!Number.isFinite(x)) throw new TypeError('plane x coordinate must be finite.');
  if (positive) {
    builder.quad([x, y0, z0], [x, y3, z0], [x, y3, z3], [x, y0, z3], materialId);
  } else {
    builder.quad([x, y0, z0], [x, y0, z3], [x, y3, z3], [x, y3, z0], materialId);
  }
  return builder;
}

export function addPlaneZ(builder, x1, x2, y1, y2, z, positive, materialId) {
  assertBuilder(builder);
  assertMaterial(materialId);
  const [x0, x3] = orderedRange(x1, x2, 'plane x extent');
  const [y0, y3] = orderedRange(y1, y2, 'plane y extent');
  if (!Number.isFinite(z)) throw new TypeError('plane z coordinate must be finite.');
  if (positive) {
    builder.quad([x0, y0, z], [x3, y0, z], [x3, y3, z], [x0, y3, z], materialId);
  } else {
    builder.quad([x0, y0, z], [x0, y3, z], [x3, y3, z], [x3, y0, z], materialId);
  }
  return builder;
}

export const planeX = addPlaneX;
export const planeY = addPlaneY;
export const planeZ = addPlaneZ;

export function addPrism(builder, footprint, z1, z2, materialId, options = {}) {
  assertBuilder(builder);
  assertMaterial(materialId);
  const shape = normalizedPolygon2(footprint, 'prism footprint');
  const [z0, zTop] = orderedRange(z1, z2, 'prism z extent');
  const bottom = shape.map(([x, y]) => [x, y, z0]);
  const top = shape.map(([x, y]) => [x, y, zTop]);

  if (options.bottom !== false) builder.polygon([...bottom].reverse(), materialId);
  if (options.top !== false) builder.polygon(top, materialId);
  if (options.sides !== false) {
    for (let index = 0; index < shape.length; index += 1) {
      const next = (index + 1) % shape.length;
      builder.quad(bottom[index], bottom[next], top[next], top[index], materialId);
    }
  }
  return builder;
}

export const prism = addPrism;

export function addExtrudedProfileX(builder, x1, x2, profile, materialId, options = {}) {
  assertBuilder(builder);
  assertMaterial(materialId);
  const [x0, xTop] = orderedRange(x1, x2, 'profile x extent');
  const shape = normalizedPolygon2(profile, 'yz profile');
  const left = shape.map(([y, z]) => [x0, y, z]);
  const right = shape.map(([y, z]) => [xTop, y, z]);

  if (options.left !== false) builder.polygon([...left].reverse(), materialId);
  if (options.right !== false) builder.polygon(right, materialId);
  if (options.sides !== false) {
    for (let index = 0; index < shape.length; index += 1) {
      const next = (index + 1) % shape.length;
      builder.quad(left[index], left[next], right[next], right[index], materialId);
    }
  }
  return builder;
}

export const profileX = addExtrudedProfileX;

function perpendicularBasis(axis) {
  const helper = Math.abs(axis[2]) < 0.9 ? [0, 0, 1] : [0, 1, 0];
  let ux = helper[1] * axis[2] - helper[2] * axis[1];
  let uy = helper[2] * axis[0] - helper[0] * axis[2];
  let uz = helper[0] * axis[1] - helper[1] * axis[0];
  const inverse = 1 / Math.hypot(ux, uy, uz);
  ux *= inverse;
  uy *= inverse;
  uz *= inverse;
  const vx = axis[1] * uz - axis[2] * uy;
  const vy = axis[2] * ux - axis[0] * uz;
  const vz = axis[0] * uy - axis[1] * ux;
  return [[ux, uy, uz], [vx, vy, vz]];
}

export function addCylinderBetween(
  builder,
  start,
  end,
  radius,
  segments,
  materialId,
  options = {},
) {
  assertBuilder(builder);
  assertVector3(start, 'cylinder start');
  assertVector3(end, 'cylinder end');
  assertMaterial(materialId);
  if (!(radius > 0) || !Number.isFinite(radius)) {
    throw new RangeError('cylinder radius must be positive and finite.');
  }
  if (!Number.isInteger(segments) || segments < 3) {
    throw new RangeError('cylinder segments must be an integer of at least 3.');
  }

  const delta = [end[0] - start[0], end[1] - start[1], end[2] - start[2]];
  const length = Math.hypot(...delta);
  if (!(length > EPSILON)) throw new RangeError('cylinder endpoints must be distinct.');
  const axis = delta.map(component => component / length);
  const [u, v] = perpendicularBasis(axis);
  const startRing = [];
  const endRing = [];

  for (let index = 0; index < segments; index += 1) {
    const angle = Math.PI * 2 * index / segments;
    const cosine = Math.cos(angle) * radius;
    const sine = Math.sin(angle) * radius;
    const radial = [
      u[0] * cosine + v[0] * sine,
      u[1] * cosine + v[1] * sine,
      u[2] * cosine + v[2] * sine,
    ];
    startRing.push(start.map((component, axisIndex) => component + radial[axisIndex]));
    endRing.push(end.map((component, axisIndex) => component + radial[axisIndex]));
  }

  for (let index = 0; index < segments; index += 1) {
    const next = (index + 1) % segments;
    builder.quad(
      startRing[index],
      startRing[next],
      endRing[next],
      endRing[index],
      materialId,
    );
  }
  if (options.caps !== false) {
    for (let index = 0; index < segments; index += 1) {
      const next = (index + 1) % segments;
      builder.triangle(start, startRing[next], startRing[index], materialId);
      builder.triangle(end, endRing[index], endRing[next], materialId);
    }
  }
  return builder;
}

export function addCylinder(builder, center, z1, z2, radius, segments, materialId, options) {
  if (center == null || center.length !== 2 || !Array.from(center).every(Number.isFinite)) {
    throw new TypeError('cylinder center must contain two finite numbers.');
  }
  return addCylinderBetween(
    builder,
    [center[0], center[1], z1],
    [center[0], center[1], z2],
    radius,
    segments,
    materialId,
    options,
  );
}

export const cylinder = addCylinder;

export function addEllipsoid(builder, center, radii, segments, rings, materialId) {
  assertBuilder(builder);
  assertVector3(center, 'ellipsoid center');
  assertVector3(radii, 'ellipsoid radii');
  assertMaterial(materialId);
  if (!radii.every(value => value > 0)) throw new RangeError('ellipsoid radii must be positive.');
  if (!Number.isInteger(segments) || segments < 3) {
    throw new RangeError('ellipsoid segments must be an integer of at least 3.');
  }
  if (!Number.isInteger(rings) || rings < 2) {
    throw new RangeError('ellipsoid rings must be an integer of at least 2.');
  }

  const top = [center[0], center[1], center[2] + radii[2]];
  const bottom = [center[0], center[1], center[2] - radii[2]];
  const latitudeRings = [];
  for (let ring = 1; ring < rings; ring += 1) {
    const polar = Math.PI * ring / rings;
    const radialScale = Math.sin(polar);
    const z = center[2] + Math.cos(polar) * radii[2];
    const points = [];
    for (let index = 0; index < segments; index += 1) {
      const angle = Math.PI * 2 * index / segments;
      points.push([
        center[0] + Math.cos(angle) * radii[0] * radialScale,
        center[1] + Math.sin(angle) * radii[1] * radialScale,
        z,
      ]);
    }
    latitudeRings.push(points);
  }

  const first = latitudeRings[0];
  for (let index = 0; index < segments; index += 1) {
    const next = (index + 1) % segments;
    builder.triangle(top, first[index], first[next], materialId);
  }
  for (let ring = 0; ring < latitudeRings.length - 1; ring += 1) {
    const upper = latitudeRings[ring];
    const lower = latitudeRings[ring + 1];
    for (let index = 0; index < segments; index += 1) {
      const next = (index + 1) % segments;
      builder.quad(upper[index], lower[index], lower[next], upper[next], materialId);
    }
  }
  const last = latitudeRings.at(-1);
  for (let index = 0; index < segments; index += 1) {
    const next = (index + 1) % segments;
    builder.triangle(bottom, last[next], last[index], materialId);
  }
  return builder;
}

export const ellipsoid = addEllipsoid;

export function addStairRun(builder, parameters) {
  const {
    x1,
    x2,
    y1,
    y2,
    z1,
    z2,
    steps,
    materialId,
    slabDepth = 0.15,
    treadThickness = 0.12,
    sideWalls = false,
    sideWallThickness = 0.12,
    sideWallHeight = 0.38,
  } = parameters;
  if (!Number.isInteger(steps) || steps < 2) {
    throw new RangeError('stair steps must be an integer of at least 2.');
  }

  const [xMin, xMax] = orderedRange(x1, x2, 'stair x extent');
  addExtrudedProfileX(
    builder,
    xMin,
    xMax,
    [[y1, z1 - slabDepth], [y2, z2 - slabDepth], [y2, z2], [y1, z1]],
    materialId,
  );

  const deltaY = (y2 - y1) / steps;
  const deltaZ = (z2 - z1) / steps;
  for (let step = 0; step < steps; step += 1) {
    const yStart = y1 + deltaY * step;
    const yEnd = y1 + deltaY * (step + 1);
    const top = deltaZ >= 0 ? z1 + deltaZ * (step + 1) : z1 + deltaZ * step;
    addBox(
      builder,
      [xMin + 0.02, Math.min(yStart, yEnd) + 0.01, top - treadThickness],
      [xMax - 0.02, Math.max(yStart, yEnd) - 0.01, top + 0.012],
      materialId,
    );
  }

  if (sideWalls) {
    const profile = [
      [y1, z1 - slabDepth],
      [y2, z2 - slabDepth],
      [y2, z2 + sideWallHeight],
      [y1, z1 + sideWallHeight],
    ];
    addExtrudedProfileX(builder, xMin - sideWallThickness, xMin, profile, materialId);
    addExtrudedProfileX(builder, xMax, xMax + sideWallThickness, profile, materialId);
  }
  return builder;
}

export const stairRun = addStairRun;
