const TRIANGLE_SIZE = 3;
const POSITION_SIZE = 3;
const NORMAL_EPSILON = 1e-4;
const AREA_EPSILON = 1e-12;

function isFiniteSequence(value, length) {
  return value != null
    && typeof value.length === 'number'
    && value.length === length
    && Array.from(value).every(Number.isFinite);
}

function assertPoint(point, label) {
  if (!isFiniteSequence(point, POSITION_SIZE)) {
    throw new TypeError(`${label} must contain three finite numbers.`);
  }
}

function frozenVector(values) {
  return Object.freeze(Array.from(values));
}

function makeBounds(minimum, maximum) {
  const min = frozenVector(minimum);
  const max = frozenVector(maximum);
  const center = frozenVector(min.map((value, index) => (value + max[index]) * 0.5));
  const size = frozenVector(min.map((value, index) => max[index] - value));
  const radius = Math.hypot(...size) * 0.5;
  return Object.freeze({ min, max, center, size, radius });
}

function crossFromTriangle(a, b, c) {
  const abx = b[0] - a[0];
  const aby = b[1] - a[1];
  const abz = b[2] - a[2];
  const acx = c[0] - a[0];
  const acy = c[1] - a[1];
  const acz = c[2] - a[2];
  return [
    aby * acz - abz * acy,
    abz * acx - abx * acz,
    abx * acy - aby * acx,
  ];
}

export function assertFiniteTypedArray(value, label = 'array') {
  if (!ArrayBuffer.isView(value) || value instanceof DataView) {
    throw new TypeError(`${label} must be a typed array.`);
  }
  for (let index = 0; index < value.length; index += 1) {
    if (!Number.isFinite(value[index])) {
      throw new RangeError(`${label}[${index}] is not finite.`);
    }
  }
  return true;
}

/**
 * Allocation-friendly authoring builder. Vertices are deliberately duplicated
 * per triangle so every triangle owns one unambiguous flat normal.
 */
export class MeshBuilder {
  constructor(options = {}) {
    this.label = options.label ?? 'mesh';
    this.positions = [];
    this.normals = [];
    this.materialIds = [];
    this.indices = [];
    this.groups = [];
    this._groupNames = new Set();
    this._currentGroup = null;
    this._minimum = [Infinity, Infinity, Infinity];
    this._maximum = [-Infinity, -Infinity, -Infinity];
    this._trianglesByMaterial = new Map();
    this._finished = false;
  }

  beginGroup(name, metadata = {}) {
    this._assertMutable();
    if (typeof name !== 'string' || !name.trim()) {
      throw new TypeError('A semantic group needs a non-empty name.');
    }
    if (this._groupNames.has(name)) {
      throw new RangeError(`Duplicate semantic group: ${name}`);
    }
    if (this._currentGroup) this.endGroup();

    this._groupNames.add(name);
    this._currentGroup = {
      name,
      metadata: { ...metadata },
      indexStart: this.indices.length,
      vertexStart: this.positions.length / POSITION_SIZE,
      minimum: [Infinity, Infinity, Infinity],
      maximum: [-Infinity, -Infinity, -Infinity],
      materials: new Set(),
    };
    return this;
  }

  endGroup() {
    this._assertMutable();
    const current = this._currentGroup;
    if (!current) return this;

    const indexCount = this.indices.length - current.indexStart;
    const vertexCount = this.positions.length / POSITION_SIZE - current.vertexStart;
    const hasGeometry = vertexCount > 0;
    const bounds = hasGeometry ? makeBounds(current.minimum, current.maximum) : null;
    const group = Object.freeze({
      name: current.name,
      ...current.metadata,
      start: current.indexStart,
      count: indexCount,
      indexStart: current.indexStart,
      indexCount,
      triangleStart: current.indexStart / TRIANGLE_SIZE,
      triangleCount: indexCount / TRIANGLE_SIZE,
      vertexStart: current.vertexStart,
      vertexCount,
      materialIds: Object.freeze([...current.materials].sort((a, b) => a - b)),
      bounds,
    });
    this.groups.push(group);
    this._currentGroup = null;
    return this;
  }

  withGroup(name, callback, metadata = {}) {
    this.beginGroup(name, metadata);
    callback(this);
    this.endGroup();
    return this;
  }

  triangle(a, b, c, materialId) {
    this._assertMutable();
    assertPoint(a, 'Triangle point a');
    assertPoint(b, 'Triangle point b');
    assertPoint(c, 'Triangle point c');
    if (!Number.isInteger(materialId) || materialId < 0 || materialId > 255) {
      throw new RangeError('materialId must be an integer from 0 through 255.');
    }
    if (!this._currentGroup) this.beginGroup('ungrouped');

    const cross = crossFromTriangle(a, b, c);
    const areaScale = Math.hypot(...cross);
    if (!(areaScale > AREA_EPSILON)) {
      throw new RangeError(`Degenerate triangle in group ${this._currentGroup.name}.`);
    }
    const inverseLength = 1 / areaScale;
    const nx = cross[0] * inverseLength;
    const ny = cross[1] * inverseLength;
    const nz = cross[2] * inverseLength;
    const vertexStart = this.positions.length / POSITION_SIZE;

    for (const point of [a, b, c]) {
      this.positions.push(point[0], point[1], point[2]);
      this.normals.push(nx, ny, nz);
      this.materialIds.push(materialId);
      this._includePoint(point, this._minimum, this._maximum);
      this._includePoint(point, this._currentGroup.minimum, this._currentGroup.maximum);
    }
    this.indices.push(vertexStart, vertexStart + 1, vertexStart + 2);
    this._currentGroup.materials.add(materialId);
    this._trianglesByMaterial.set(
      materialId,
      (this._trianglesByMaterial.get(materialId) ?? 0) + 1,
    );
    return this;
  }

  addTriangle(a, b, c, materialId) {
    return this.triangle(a, b, c, materialId);
  }

  quad(a, b, c, d, materialId) {
    this.triangle(a, b, c, materialId);
    this.triangle(a, c, d, materialId);
    return this;
  }

  addQuad(a, b, c, d, materialId) {
    return this.quad(a, b, c, d, materialId);
  }

  polygon(points, materialId) {
    if (!Array.isArray(points) || points.length < 3) {
      throw new TypeError('A polygon needs at least three points.');
    }
    for (let index = 1; index < points.length - 1; index += 1) {
      this.triangle(points[0], points[index], points[index + 1], materialId);
    }
    return this;
  }

  addPolygon(points, materialId) {
    return this.polygon(points, materialId);
  }

  finish(metadata = {}) {
    this._assertMutable();
    if (this._currentGroup) this.endGroup();
    this._finished = true;
    if (this.indices.length === 0) throw new RangeError(`${this.label} has no triangles.`);

    const positions = new Float32Array(this.positions);
    const normals = new Float32Array(this.normals);
    const materialIds = new Uint8Array(this.materialIds);
    const indices = new Uint32Array(this.indices);
    const groups = Object.freeze([...this.groups]);
    const bounds = makeBounds(this._minimum, this._maximum);
    const byGroup = Object.freeze(Object.fromEntries(
      groups.map(group => [group.name, group.triangleCount]),
    ));
    const byMaterial = Object.freeze(Object.fromEntries(
      [...this._trianglesByMaterial.entries()]
        .sort((left, right) => left[0] - right[0])
        .map(([id, count]) => [id, count]),
    ));
    const vertexCount = positions.length / POSITION_SIZE;
    const indexCount = indices.length;
    const triangleCount = indexCount / TRIANGLE_SIZE;
    const counts = Object.freeze({
      vertices: vertexCount,
      vertexCount,
      indices: indexCount,
      indexCount,
      triangles: triangleCount,
      triangleCount,
      groups: groups.length,
      groupCount: groups.length,
      materials: this._trianglesByMaterial.size,
      materialCount: this._trianglesByMaterial.size,
      byGroup,
      byMaterial,
    });

    const mesh = {
      ...metadata,
      positions,
      normals,
      materialIds,
      indices,
      bounds,
      groups,
      counts,
    };
    validateMesh(mesh, metadata.validation ?? {});
    delete mesh.validation;
    return Object.freeze(mesh);
  }

  _assertMutable() {
    if (this._finished) throw new Error(`${this.label} has already been finished.`);
  }

  _includePoint(point, minimum, maximum) {
    for (let axis = 0; axis < POSITION_SIZE; axis += 1) {
      minimum[axis] = Math.min(minimum[axis], point[axis]);
      maximum[axis] = Math.max(maximum[axis], point[axis]);
    }
  }
}

/**
 * Performs structural, finite-value, flat-normal, winding, bounds, and group
 * range checks. It returns true and throws with a precise reason on failure.
 */
export function validateMesh(mesh, options = {}) {
  const {
    maxTriangles = Infinity,
    requireGroups = true,
    normalTolerance = NORMAL_EPSILON,
  } = options;
  const { positions, normals, materialIds, indices, bounds, groups, counts } = mesh ?? {};

  if (!(positions instanceof Float32Array)) {
    throw new TypeError('positions must be a Float32Array.');
  }
  if (!(normals instanceof Float32Array)) {
    throw new TypeError('normals must be a Float32Array.');
  }
  if (!(materialIds instanceof Uint8Array)) {
    throw new TypeError('materialIds must be a Uint8Array.');
  }
  if (!(indices instanceof Uint32Array)) {
    throw new TypeError('indices must be a Uint32Array.');
  }
  assertFiniteTypedArray(positions, 'positions');
  assertFiniteTypedArray(normals, 'normals');
  assertFiniteTypedArray(materialIds, 'materialIds');
  assertFiniteTypedArray(indices, 'indices');

  if (positions.length === 0 || positions.length % POSITION_SIZE !== 0) {
    throw new RangeError('positions must contain complete xyz vertices.');
  }
  const vertexCount = positions.length / POSITION_SIZE;
  if (normals.length !== positions.length) {
    throw new RangeError('normals must have one xyz value per vertex.');
  }
  if (materialIds.length !== vertexCount) {
    throw new RangeError('materialIds must have one value per vertex.');
  }
  if (indices.length === 0 || indices.length % TRIANGLE_SIZE !== 0) {
    throw new RangeError('indices must contain complete triangles.');
  }
  const triangleCount = indices.length / TRIANGLE_SIZE;
  if (triangleCount > maxTriangles) {
    throw new RangeError(`Triangle budget exceeded: ${triangleCount} > ${maxTriangles}.`);
  }

  for (let triangle = 0; triangle < triangleCount; triangle += 1) {
    const offset = triangle * TRIANGLE_SIZE;
    const ia = indices[offset];
    const ib = indices[offset + 1];
    const ic = indices[offset + 2];
    if (ia >= vertexCount || ib >= vertexCount || ic >= vertexCount) {
      throw new RangeError(`Triangle ${triangle} contains an out-of-range index.`);
    }
    if (ia === ib || ib === ic || ic === ia) {
      throw new RangeError(`Triangle ${triangle} repeats a vertex index.`);
    }

    const aOffset = ia * POSITION_SIZE;
    const bOffset = ib * POSITION_SIZE;
    const cOffset = ic * POSITION_SIZE;
    const a = positions.subarray(aOffset, aOffset + POSITION_SIZE);
    const b = positions.subarray(bOffset, bOffset + POSITION_SIZE);
    const c = positions.subarray(cOffset, cOffset + POSITION_SIZE);
    const cross = crossFromTriangle(a, b, c);
    const crossLength = Math.hypot(...cross);
    if (!(crossLength > AREA_EPSILON)) {
      throw new RangeError(`Triangle ${triangle} is degenerate.`);
    }

    const nx = normals[aOffset];
    const ny = normals[aOffset + 1];
    const nz = normals[aOffset + 2];
    const normalLength = Math.hypot(nx, ny, nz);
    if (Math.abs(normalLength - 1) > normalTolerance) {
      throw new RangeError(`Triangle ${triangle} has a non-unit normal.`);
    }
    const windingDot = (cross[0] * nx + cross[1] * ny + cross[2] * nz) / crossLength;
    if (windingDot < 1 - normalTolerance) {
      throw new RangeError(`Triangle ${triangle} normal disagrees with CCW winding.`);
    }

    for (const vertex of [ib, ic]) {
      const normalOffset = vertex * POSITION_SIZE;
      if (
        Math.abs(normals[normalOffset] - nx) > normalTolerance
        || Math.abs(normals[normalOffset + 1] - ny) > normalTolerance
        || Math.abs(normals[normalOffset + 2] - nz) > normalTolerance
      ) {
        throw new RangeError(`Triangle ${triangle} is not flat shaded.`);
      }
    }
    if (materialIds[ia] !== materialIds[ib] || materialIds[ia] !== materialIds[ic]) {
      throw new RangeError(`Triangle ${triangle} mixes material IDs.`);
    }
  }

  if (!bounds || !isFiniteSequence(bounds.min, 3) || !isFiniteSequence(bounds.max, 3)) {
    throw new TypeError('bounds must contain finite min and max vectors.');
  }
  for (let axis = 0; axis < POSITION_SIZE; axis += 1) {
    if (bounds.min[axis] > bounds.max[axis]) throw new RangeError('bounds are inverted.');
  }
  for (let vertex = 0; vertex < vertexCount; vertex += 1) {
    for (let axis = 0; axis < POSITION_SIZE; axis += 1) {
      const value = positions[vertex * POSITION_SIZE + axis];
      if (value < bounds.min[axis] - 1e-5 || value > bounds.max[axis] + 1e-5) {
        throw new RangeError(`Vertex ${vertex} lies outside bounds.`);
      }
    }
  }

  if (requireGroups) {
    if (!Array.isArray(groups) || groups.length === 0) {
      throw new TypeError('groups must be a non-empty array.');
    }
    let expectedStart = 0;
    for (const group of groups) {
      if (
        typeof group.name !== 'string'
        || !Number.isInteger(group.start)
        || !Number.isInteger(group.count)
        || group.start !== expectedStart
        || group.count < 0
        || group.count % TRIANGLE_SIZE !== 0
      ) {
        throw new RangeError(`Invalid range for semantic group ${group.name ?? '<unnamed>'}.`);
      }
      expectedStart += group.count;
    }
    if (expectedStart !== indices.length) {
      throw new RangeError('Semantic groups do not cover the complete index buffer.');
    }
  }

  if (counts) {
    if (counts.vertices !== vertexCount || counts.indices !== indices.length || counts.triangles !== triangleCount) {
      throw new RangeError('counts do not agree with the mesh buffers.');
    }
  }
  return true;
}

export function createMeshBuilder(options) {
  return new MeshBuilder(options);
}
