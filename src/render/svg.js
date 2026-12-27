const SVG_NS = 'http://www.w3.org/2000/svg';
const DEFAULT_FOV = 40 * Math.PI / 180;
const DEFAULT_NEAR = 0.05;
const EPSILON = 1e-9;

const SHADED_MATERIALS = new Set([
  'concrete', 'support', 'edge', 'ground', 'brick', 'wood', 'foliage',
  'paver', 'paverAlt', 'soil', 'railing', 'stain', 'recess', 'pipe',
]);
const DOUBLE_SIDED_MATERIALS = new Set(['stain', 'shadow']);
const DEFAULT_MATERIAL_NAMES = Object.freeze([
  'concrete', 'edge', 'support', 'dark', 'recess', 'window', 'windowLit',
  'frame', 'seam', 'tie', 'stain', 'ground', 'paver', 'paverAlt', 'brick',
  'wood', 'woodLine', 'soil', 'railing', 'shop', 'blueDoor', 'redDoor',
  'foliage', 'pipe', 'shadow',
]);
const DEFAULT_OPACITY = Object.freeze({
  window: 0.98,
  windowLit: 0.98,
  shop: 0.98,
  foliage: 0.92,
  stain: 0.48,
  shadow: 0.28,
});

const DEFAULT_PALETTE = Object.freeze({
  concrete: '#c4c7c1',
  shadow: '#4f5b64',
  glass: '#536b77',
  dark: '#293741',
  frame: '#dde1de',
  ground: '#a4aead',
  brick: '#716e69',
  wood: '#494038',
  light: '#e8d3a0',
  fog: '#c4d0d2',
  fogStart: 17,
  fogEnd: 37,
});

const HEX = Array.from({ length: 256 }, (_, index) => index.toString(16).padStart(2, '0'));
const clock = () => (
  typeof performance === 'object' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now()
);
const clamp = (value, minimum, maximum) => Math.min(maximum, Math.max(minimum, value));
const finite = value => typeof value === 'number' && Number.isFinite(value);

function isNumericTypedArray(value) {
  return ArrayBuffer.isView(value)
    && !(value instanceof DataView)
    && !/^Big(?:Uint|Int)64Array$/.test(value.constructor?.name ?? '');
}

function isIndexArray(value) {
  return isNumericTypedArray(value)
    && /^(?:Uint|Int)(?:8|16|32)(?:Clamped)?Array$/.test(value.constructor?.name ?? '');
}

function asVector(value, fallback) {
  return value && typeof value.length === 'number' && value.length >= 3 ? value : fallback;
}

function normalizedFov(value) {
  if (!finite(value) || value <= 0) return DEFAULT_FOV;
  const radians = value > Math.PI ? value * Math.PI / 180 : value;
  return clamp(radians, 5 * Math.PI / 180, 150 * Math.PI / 180);
}

function normalize3(out, x, y, z, fallbackX = 0, fallbackY = 0, fallbackZ = 1) {
  const length = Math.hypot(x, y, z);
  if (!(length > EPSILON)) {
    out[0] = fallbackX;
    out[1] = fallbackY;
    out[2] = fallbackZ;
    return out;
  }
  const inverse = 1 / length;
  out[0] = x * inverse;
  out[1] = y * inverse;
  out[2] = z * inverse;
  return out;
}

function parseColor(value, fallback = [196, 199, 193]) {
  if (value && typeof value.length === 'number' && typeof value !== 'string' && value.length >= 3) {
    const scale = value[0] <= 1 && value[1] <= 1 && value[2] <= 1 ? 255 : 1;
    return [
      clamp(Number(value[0]) * scale || 0, 0, 255),
      clamp(Number(value[1]) * scale || 0, 0, 255),
      clamp(Number(value[2]) * scale || 0, 0, 255),
    ];
  }

  if (typeof value !== 'string') return [...fallback];
  const source = value.trim();
  let match = /^#([\da-f])([\da-f])([\da-f])$/i.exec(source);
  if (match) {
    return match.slice(1).map(component => Number.parseInt(component + component, 16));
  }
  match = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(source);
  if (match) return match.slice(1).map(component => Number.parseInt(component, 16));
  match = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(source);
  if (match) return match.slice(1, 4).map(component => clamp(Number(component), 0, 255));
  return [...fallback];
}

function mixRgb(left, right, amount) {
  const t = clamp(finite(amount) ? amount : 0, 0, 1);
  return [
    left[0] + (right[0] - left[0]) * t,
    left[1] + (right[1] - left[1]) * t,
    left[2] + (right[2] - left[2]) * t,
  ];
}

function rgbString(rgb) {
  const red = clamp(Math.round(rgb[0]), 0, 255);
  const green = clamp(Math.round(rgb[1]), 0, 255);
  const blue = clamp(Math.round(rgb[2]), 0, 255);
  return `#${HEX[red]}${HEX[green]}${HEX[blue]}`;
}

function clipNear(source, count, target, near) {
  let outputCount = 0;
  let previousOffset = (count - 1) * 3;
  let previousX = source[previousOffset];
  let previousY = source[previousOffset + 1];
  let previousZ = source[previousOffset + 2];
  let previousInside = previousZ >= near;

  for (let index = 0; index < count; index += 1) {
    const offset = index * 3;
    const currentX = source[offset];
    const currentY = source[offset + 1];
    const currentZ = source[offset + 2];
    const currentInside = currentZ >= near;

    if (currentInside !== previousInside) {
      const amount = (near - previousZ) / (currentZ - previousZ);
      const targetOffset = outputCount * 3;
      target[targetOffset] = previousX + (currentX - previousX) * amount;
      target[targetOffset + 1] = previousY + (currentY - previousY) * amount;
      target[targetOffset + 2] = near;
      outputCount += 1;
    }

    if (currentInside) {
      const targetOffset = outputCount * 3;
      target[targetOffset] = currentX;
      target[targetOffset + 1] = currentY;
      target[targetOffset + 2] = currentZ;
      outputCount += 1;
    }

    previousX = currentX;
    previousY = currentY;
    previousZ = currentZ;
    previousInside = currentInside;
  }

  return outputCount;
}

function pointsString(points, count, centerX, centerY, focalLength) {
  let result = '';
  for (let index = 0; index < count; index += 1) {
    const offset = index * 3;
    const inverseDepth = focalLength / points[offset + 2];
    const x = (centerX + points[offset] * inverseDepth).toFixed(1);
    const y = (centerY - points[offset + 1] * inverseDepth).toFixed(1);
    result += `${index ? ' ' : ''}${x},${y}`;
  }
  return result;
}

function materialAt(materials, id) {
  if (materials instanceof Map) return materials.get(id) ?? materials.get(String(id));
  if (Array.isArray(materials)) return materials[id];
  if (materials && typeof materials === 'object') return materials[id] ?? materials[String(id)];
  return undefined;
}

function materialName(material, id) {
  if (typeof material === 'string') return material;
  if (material && typeof material === 'object') {
    return material.name ?? material.key ?? material.paletteKey ?? DEFAULT_MATERIAL_NAMES[id] ?? `material-${id}`;
  }
  return DEFAULT_MATERIAL_NAMES[id] ?? `material-${id}`;
}

function paletteSource(frame, configuredPalettes) {
  if (frame?.palette && typeof frame.palette === 'object') {
    return { from: frame.palette, to: frame.palette, mix: 0 };
  }
  if (frame?.palettes?.from && frame?.palettes?.to) {
    return {
      from: frame.palettes.from,
      to: frame.palettes.to,
      mix: finite(frame.palettes.mix) ? frame.palettes.mix : 0,
    };
  }
  const configured = configuredPalettes?.[frame?.state] ?? configuredPalettes?.day ?? DEFAULT_PALETTE;
  return { from: configured, to: configured, mix: 0 };
}

function paletteColor(palettes, key, fallback = DEFAULT_PALETTE.concrete) {
  const leftValue = palettes.from?.[key] ?? DEFAULT_PALETTE[key] ?? fallback;
  const rightValue = palettes.to?.[key] ?? leftValue;
  return mixRgb(parseColor(leftValue, parseColor(fallback)), parseColor(rightValue, parseColor(leftValue)), palettes.mix);
}

function paletteNumber(palettes, key, fallback) {
  const left = Number(palettes.from?.[key]);
  const right = Number(palettes.to?.[key]);
  const from = Number.isFinite(left) ? left : fallback;
  const to = Number.isFinite(right) ? right : from;
  return from + (to - from) * clamp(palettes.mix, 0, 1);
}

function baseMaterialColor(material, name, id, palettes, frame) {
  const direct = material && typeof material === 'object'
    ? material.color ?? material.fill
    : null;
  if (direct != null) {
    if (typeof direct === 'string' && direct in (palettes.from ?? {})) {
      return paletteColor(palettes, direct);
    }
    return parseColor(direct);
  }

  const fromMaterial = palettes.from?.materialColors?.[name] ?? palettes.from?.colors?.[id];
  const toMaterial = palettes.to?.materialColors?.[name] ?? palettes.to?.colors?.[id];
  if (fromMaterial != null || toMaterial != null) {
    const left = parseColor(fromMaterial ?? toMaterial);
    const right = parseColor(toMaterial ?? fromMaterial, left);
    return mixRgb(left, right, palettes.mix);
  }

  const directFrom = palettes.from?.[name];
  const directTo = palettes.to?.[name];
  if (directFrom != null || directTo != null) {
    const left = parseColor(directFrom ?? directTo);
    const right = parseColor(directTo ?? directFrom, left);
    return mixRgb(left, right, palettes.mix);
  }

  const concrete = paletteColor(palettes, 'concrete');
  const shadow = paletteColor(palettes, 'shadow');
  switch (name) {
    case 'concrete': return concrete;
    case 'support': return mixRgb(concrete, shadow, 0.58);
    case 'edge': return mixRgb(concrete, shadow, 0.32);
    case 'dark': return paletteColor(palettes, 'dark');
    case 'recess': return mixRgb(paletteColor(palettes, 'dark'), shadow, 0.12);
    case 'glass':
    case 'window': return paletteColor(palettes, 'glass');
    case 'windowLit': return paletteColor(palettes, 'light');
    case 'frame': return paletteColor(palettes, 'frame');
    case 'pipe': return mixRgb(paletteColor(palettes, 'frame'), concrete, 0.24);
    case 'seam': return mixRgb(concrete, shadow, 0.56);
    case 'tie': return mixRgb(concrete, shadow, 0.47);
    case 'stain': return mixRgb(concrete, shadow, 0.34);
    case 'ground': return paletteColor(palettes, 'ground');
    case 'paver': return mixRgb(paletteColor(palettes, 'ground'), shadow, 0.38);
    case 'paverAlt': return mixRgb(paletteColor(palettes, 'ground'), concrete, 0.22);
    case 'shadow': return shadow;
    case 'brick': return paletteColor(palettes, 'brick');
    case 'wood': return paletteColor(palettes, 'wood');
    case 'woodLine': return mixRgb(paletteColor(palettes, 'wood'), paletteColor(palettes, 'frame'), 0.38);
    case 'soil': return parseColor(frame?.state === 'night' ? '#30383b' : '#4b5049');
    case 'railing': return parseColor(frame?.state === 'night' ? '#65737e' : frame?.state === 'dusk' ? '#313b48' : '#3a454b');
    case 'shop': return mixRgb(paletteColor(palettes, 'glass'), paletteColor(palettes, 'dark'), 0.58);
    case 'blueDoor': return parseColor('#526f7d');
    case 'redDoor': return parseColor('#765b5a');
    case 'foliage': return parseColor(frame?.state === 'night' ? '#303d45' : frame?.state === 'dusk' ? '#435153' : '#526560');
    default: {
      if (name in (palettes.from ?? {}) || name in (palettes.to ?? {})) {
        return paletteColor(palettes, name);
      }
      return concrete;
    }
  }
}

function setAttribute(record, name, value, stats) {
  const next = String(value);
  if (record.attributes[name] === next) return;
  record.node.setAttribute(name, next);
  record.attributes[name] = next;
  stats.attributeWrites += 1;
}

function removeAttribute(record, name, stats) {
  if (!(name in record.attributes)) return;
  record.node.removeAttribute(name);
  delete record.attributes[name];
  stats.attributeWrites += 1;
}

function resolveElements(input) {
  const options = input && typeof input === 'object' && 'svg' in input ? input : { svg: input };
  const svg = options.svg;
  if (!svg || typeof svg.appendChild !== 'function') {
    throw new TypeError('createSvgRenderer requires an SVG element or { svg } options.');
  }

  const documentRef = svg.ownerDocument ?? globalThis.document;
  if (!documentRef || typeof documentRef.createElementNS !== 'function') {
    throw new TypeError('The SVG element must belong to a document with createElementNS.');
  }

  let root = options.root;
  let ownsRoot = false;
  if (!root && typeof svg.matches === 'function' && svg.matches('g')) root = svg;
  if (!root && typeof svg.querySelector === 'function') root = svg.querySelector('[data-scene-root]');
  if (!root) {
    root = documentRef.createElementNS(SVG_NS, 'g');
    root.setAttribute('data-scene-root', '');
    svg.appendChild(root);
    ownsRoot = true;
  }

  return { options, svg, root, documentRef, ownsRoot };
}

function geometryFrom(value) {
  if (!value || typeof value !== 'object') return value;
  return value.mesh ?? value.geometry ?? value;
}

/**
 * Creates the allocation-conscious SVG fallback renderer.
 *
 * Meshes use typed positions/normals (xyz), triangle indices, and material ids
 * per vertex or triangle. Polygon elements are retained and reordered for
 * painter sorting rather than recreated each frame.
 */
export function createSvgRenderer(input) {
  const { options, svg, root, documentRef, ownsRoot } = resolveElements(input);
  const pool = [];
  const visible = [];
  const camera = {
    eye: new Float64Array(3),
    right: new Float64Array(3),
    up: new Float64Array(3),
    forward: new Float64Array(3),
  };
  const clipInput = new Float64Array(12);
  const clipOutput = new Float64Array(12);
  const light = new Float64Array(3);

  let scene = null;
  let mesh = null;
  let positions = null;
  let normals = null;
  let indices = null;
  let materialIds = null;
  let materialIdsPerVertex = false;
  let materials = null;
  let cameraPositions = null;
  let faceCenters = null;
  let faceNormals = null;
  let cullNormals = null;
  let triangleCount = 0;
  let width = 1;
  let height = 1;
  let pixelRatio = 1;
  let renderSerial = 0;
  let disposed = false;

  const stats = {
    renderer: 'SVG fallback',
    drawCalls: 0,
    faces: 0,
    triangles: 0,
    visibleTriangles: 0,
    polygons: 0,
    visiblePolygons: 0,
    culledTriangles: 0,
    clippedTriangles: 0,
    nodes: 0,
    attributeWrites: 0,
    sortMs: 0,
    renderMs: 0,
    width,
    height,
    pixelRatio,
    disposed: false,
  };

  function assertAlive() {
    if (disposed) throw new Error('SVG renderer has been disposed.');
  }

  function createRecord(index) {
    const node = documentRef.createElementNS(SVG_NS, 'polygon');
    node.setAttribute('stroke-linejoin', 'round');
    node.setAttribute('vector-effect', 'non-scaling-stroke');
    node.setAttribute('display', 'none');
    root.appendChild(node);
    const record = {
      index,
      node,
      attributes: {
        'stroke-linejoin': 'round',
        'vector-effect': 'non-scaling-stroke',
        display: 'none',
      },
      depth: 0,
      points: '',
      mark: 0,
      shown: false,
    };
    pool.push(record);
    return record;
  }

  function ensurePool(size) {
    while (pool.length < size) createRecord(pool.length);
    stats.nodes = pool.length;
  }

  function hideRecord(record) {
    if (!record.shown) return;
    setAttribute(record, 'display', 'none', stats);
    record.shown = false;
  }

  function hideAll() {
    for (const record of pool) hideRecord(record);
    visible.length = 0;
    stats.drawCalls = 0;
    stats.visibleTriangles = 0;
    stats.polygons = 0;
    stats.visiblePolygons = 0;
  }

  function triangleMaterialId(triangle, faceOffset = triangle * 3) {
    if (!materialIds) return 0;
    return materialIdsPerVertex ? materialIds[indices[faceOffset]] : materialIds[triangle];
  }

  function buildFaceData() {
    const vertexCount = positions.length / 3;
    const normalMode = mesh.normalMode ?? mesh.normalsMode;
    const faceNormalLayout = normalMode === 'face'
      || normalMode === 'triangle'
      || (normals && normals.length === triangleCount * 3 && normals.length !== positions.length);

    cameraPositions = new Float64Array(positions.length);
    faceCenters = new Float64Array(triangleCount * 3);
    faceNormals = new Float64Array(triangleCount * 3);
    cullNormals = new Float64Array(triangleCount * 3);
    const normalized = new Float64Array(3);

    for (let triangle = 0; triangle < triangleCount; triangle += 1) {
      const indexOffset = triangle * 3;
      const a = indices[indexOffset];
      const b = indices[indexOffset + 1];
      const c = indices[indexOffset + 2];
      if (a >= vertexCount || b >= vertexCount || c >= vertexCount) {
        throw new RangeError(`Triangle ${triangle} references a vertex outside positions.`);
      }
      if (materialIdsPerVertex
        && (materialIds[a] !== materialIds[b] || materialIds[a] !== materialIds[c])) {
        throw new RangeError(`Triangle ${triangle} mixes per-vertex material ids.`);
      }

      const aOffset = a * 3;
      const bOffset = b * 3;
      const cOffset = c * 3;
      const abx = positions[bOffset] - positions[aOffset];
      const aby = positions[bOffset + 1] - positions[aOffset + 1];
      const abz = positions[bOffset + 2] - positions[aOffset + 2];
      const acx = positions[cOffset] - positions[aOffset];
      const acy = positions[cOffset + 1] - positions[aOffset + 1];
      const acz = positions[cOffset + 2] - positions[aOffset + 2];
      normalize3(normalized, aby * acz - abz * acy, abz * acx - abx * acz, abx * acy - aby * acx);

      const faceOffset = triangle * 3;
      cullNormals[faceOffset] = normalized[0];
      cullNormals[faceOffset + 1] = normalized[1];
      cullNormals[faceOffset + 2] = normalized[2];
      faceCenters[faceOffset] = (positions[aOffset] + positions[bOffset] + positions[cOffset]) / 3;
      faceCenters[faceOffset + 1] = (positions[aOffset + 1] + positions[bOffset + 1] + positions[cOffset + 1]) / 3;
      faceCenters[faceOffset + 2] = (positions[aOffset + 2] + positions[bOffset + 2] + positions[cOffset + 2]) / 3;

      if (normals) {
        if (faceNormalLayout) {
          normalize3(
            normalized,
            normals[faceOffset],
            normals[faceOffset + 1],
            normals[faceOffset + 2],
            cullNormals[faceOffset],
            cullNormals[faceOffset + 1],
            cullNormals[faceOffset + 2],
          );
        } else {
          normalize3(
            normalized,
            normals[aOffset] + normals[bOffset] + normals[cOffset],
            normals[aOffset + 1] + normals[bOffset + 1] + normals[cOffset + 1],
            normals[aOffset + 2] + normals[bOffset + 2] + normals[cOffset + 2],
            cullNormals[faceOffset],
            cullNormals[faceOffset + 1],
            cullNormals[faceOffset + 2],
          );
        }
      } else {
        normalized[0] = cullNormals[faceOffset];
        normalized[1] = cullNormals[faceOffset + 1];
        normalized[2] = cullNormals[faceOffset + 2];
      }

      faceNormals[faceOffset] = normalized[0];
      faceNormals[faceOffset + 1] = normalized[1];
      faceNormals[faceOffset + 2] = normalized[2];
    }
  }

  function setScene(nextScene) {
    assertAlive();
    if (nextScene == null) {
      scene = null;
      mesh = null;
      positions = null;
      normals = null;
      indices = null;
      materialIds = null;
      materialIdsPerVertex = false;
      materials = null;
      triangleCount = 0;
      stats.faces = 0;
      stats.triangles = 0;
      hideAll();
      return;
    }

    const geometry = geometryFrom(nextScene);
    if (!geometry || typeof geometry !== 'object') throw new TypeError('setScene requires a mesh object.');
    if (!isNumericTypedArray(geometry.positions) || geometry.positions.length % 3 !== 0) {
      throw new TypeError('mesh.positions must be an xyz typed array.');
    }
    if (!isIndexArray(geometry.indices) || geometry.indices.length % 3 !== 0) {
      throw new TypeError('mesh.indices must be an integer typed array of triangles.');
    }
    if (geometry.normals != null && (!isNumericTypedArray(geometry.normals) || geometry.normals.length % 3 !== 0)) {
      throw new TypeError('mesh.normals must be an xyz typed array.');
    }
    if (geometry.materialIds != null && !isIndexArray(geometry.materialIds)) {
      throw new TypeError('mesh.materialIds must be an integer typed array.');
    }

    const nextTriangleCount = geometry.indices.length / 3;
    const nextVertexCount = geometry.positions.length / 3;
    if (geometry.materialIds
      && geometry.materialIds.length !== nextTriangleCount
      && geometry.materialIds.length !== nextVertexCount) {
      throw new RangeError('mesh.materialIds must contain one id per triangle or vertex.');
    }
    if (geometry.normals && geometry.normals.length !== geometry.positions.length
      && geometry.normals.length !== nextTriangleCount * 3) {
      throw new RangeError('mesh.normals must contain one xyz normal per vertex or triangle.');
    }

    scene = nextScene;
    mesh = geometry;
    positions = geometry.positions;
    normals = geometry.normals ?? null;
    indices = geometry.indices;
    materialIds = geometry.materialIds ?? null;
    materialIdsPerVertex = Boolean(materialIds && materialIds.length === nextVertexCount);
    materials = geometry.materials ?? nextScene.materials ?? options.materials ?? null;
    triangleCount = nextTriangleCount;
    buildFaceData();
    ensurePool(triangleCount);

    for (let index = triangleCount; index < pool.length; index += 1) hideRecord(pool[index]);
    stats.faces = triangleCount;
    stats.triangles = triangleCount;
    stats.sceneTriangles = nextScene.stats?.triangles ?? nextScene.stats?.faces ?? triangleCount;
  }

  function resize(nextWidth, nextHeight, nextPixelRatio = 1) {
    assertAlive();
    if (nextWidth && typeof nextWidth === 'object') {
      nextPixelRatio = nextWidth.pixelRatio ?? nextWidth.dpr ?? 1;
      nextHeight = nextWidth.height;
      nextWidth = nextWidth.width;
    }
    if (!finite(nextWidth) || !finite(nextHeight) || nextWidth <= 0 || nextHeight <= 0) {
      throw new RangeError('resize requires positive finite width and height.');
    }

    width = Math.max(1, Math.round(nextWidth));
    height = Math.max(1, Math.round(nextHeight));
    pixelRatio = finite(nextPixelRatio) && nextPixelRatio > 0 ? nextPixelRatio : 1;
    const viewBox = `0 0 ${width} ${height}`;
    if (typeof svg.getAttribute !== 'function' || svg.getAttribute('viewBox') !== viewBox) {
      svg.setAttribute('viewBox', viewBox);
    }
    stats.width = width;
    stats.height = height;
    stats.pixelRatio = pixelRatio;
  }

  function updateCamera(frame) {
    const source = frame?.camera ?? {};
    const target = asVector(source.target, [0, 0, 0]);
    const explicitEye = source.eye ?? source.position;
    if (explicitEye && explicitEye.length >= 3) {
      camera.eye[0] = Number(explicitEye[0]) || 0;
      camera.eye[1] = Number(explicitEye[1]) || 0;
      camera.eye[2] = Number(explicitEye[2]) || 0;
    } else {
      const yaw = finite(source.yaw) ? source.yaw : 0.8;
      const pitch = finite(source.pitch) ? source.pitch : 0.3;
      const distance = finite(source.dist) && source.dist > 0
        ? source.dist
        : finite(source.distance) && source.distance > 0 ? source.distance : 20;
      const cosine = Math.cos(pitch);
      camera.eye[0] = target[0] + Math.sin(yaw) * cosine * distance;
      camera.eye[1] = target[1] - Math.cos(yaw) * cosine * distance;
      camera.eye[2] = target[2] + Math.sin(pitch) * distance;
    }

    normalize3(
      camera.forward,
      target[0] - camera.eye[0],
      target[1] - camera.eye[1],
      target[2] - camera.eye[2],
      0,
      1,
      0,
    );

    const requestedUp = asVector(source.up, [0, 0, 1]);
    let rightX = requestedUp[1] * camera.forward[2] - requestedUp[2] * camera.forward[1];
    let rightY = requestedUp[2] * camera.forward[0] - requestedUp[0] * camera.forward[2];
    let rightZ = requestedUp[0] * camera.forward[1] - requestedUp[1] * camera.forward[0];
    if (!(Math.hypot(rightX, rightY, rightZ) > EPSILON)) {
      const fallbackX = Math.abs(camera.forward[0]) < 0.8 ? 1 : 0;
      const fallbackY = fallbackX ? 0 : 1;
      rightX = fallbackY * camera.forward[2];
      rightY = -fallbackX * camera.forward[2];
      rightZ = fallbackX * camera.forward[1] - fallbackY * camera.forward[0];
    }
    normalize3(camera.right, rightX, rightY, rightZ, 1, 0, 0);
    normalize3(
      camera.up,
      camera.forward[1] * camera.right[2] - camera.forward[2] * camera.right[1],
      camera.forward[2] * camera.right[0] - camera.forward[0] * camera.right[2],
      camera.forward[0] * camera.right[1] - camera.forward[1] * camera.right[0],
      0,
      0,
      1,
    );
    return source;
  }

  function render(frame = {}) {
    assertAlive();
    const renderStarted = clock();
    stats.attributeWrites = 0;
    stats.clippedTriangles = 0;
    stats.culledTriangles = 0;
    renderSerial += 1;
    visible.length = 0;

    if (!mesh || triangleCount === 0) {
      hideAll();
      stats.renderMs = clock() - renderStarted;
      return;
    }

    const cameraSource = updateCamera(frame);
    const near = finite(cameraSource.near) && cameraSource.near > 0 ? cameraSource.near : DEFAULT_NEAR;
    const far = finite(cameraSource.far) && cameraSource.far > near ? cameraSource.far : Infinity;
    const fov = normalizedFov(cameraSource.fovY ?? cameraSource.fov);
    const focalLength = height * 0.5 / Math.tan(fov * 0.5);
    const centerX = width * (finite(cameraSource.centerX) ? cameraSource.centerX : 0.5);
    const centerY = height * (finite(cameraSource.centerY) ? cameraSource.centerY : 0.5);
    const cullBackfaces = mesh.cullBackfaces !== false && mesh.doubleSided !== true;

    const palettes = paletteSource(frame, options.palettes);
    const fogSource = frame.fog ?? {};
    const fogColor = parseColor(fogSource.color ?? paletteColor(palettes, 'fog'));
    const fogStart = finite(fogSource.start) ? fogSource.start : paletteNumber(palettes, 'fogStart', 17);
    const fogEnd = finite(fogSource.end) ? fogSource.end : paletteNumber(palettes, 'fogEnd', 37);
    const inverseFogRange = fogEnd > fogStart ? 1 / (fogEnd - fogStart) : 0;

    const lightDirection = asVector(frame.light?.direction, [0.56, 0.43, 0.71]);
    normalize3(light, lightDirection[0], lightDirection[1], lightDirection[2], 0.56, 0.43, 0.71);
    const ambient = finite(frame.light?.ambient) ? frame.light.ambient : 0.2;
    const directValue = frame.light?.direct ?? frame.light?.diffuse;
    const direct = finite(directValue) ? directValue : 0.98;

    for (let vertex = 0; vertex < positions.length; vertex += 3) {
      const x = positions[vertex] - camera.eye[0];
      const y = positions[vertex + 1] - camera.eye[1];
      const z = positions[vertex + 2] - camera.eye[2];
      cameraPositions[vertex] = x * camera.right[0] + y * camera.right[1] + z * camera.right[2];
      cameraPositions[vertex + 1] = x * camera.up[0] + y * camera.up[1] + z * camera.up[2];
      cameraPositions[vertex + 2] = x * camera.forward[0] + y * camera.forward[1] + z * camera.forward[2];
    }

    for (let triangle = 0; triangle < triangleCount; triangle += 1) {
      const faceOffset = triangle * 3;
      const materialId = triangleMaterialId(triangle, faceOffset);
      const material = materialAt(materials, materialId);
      const name = materialName(material, materialId);
      if (material && typeof material === 'object' && material.hidden) {
        stats.culledTriangles += 1;
        continue;
      }

      const doubleSided = mesh.doubleSided === true
        || DOUBLE_SIDED_MATERIALS.has(name)
        || (material && typeof material === 'object' && material.doubleSided === true);
      if (cullBackfaces && !doubleSided) {
        const toEyeX = camera.eye[0] - faceCenters[faceOffset];
        const toEyeY = camera.eye[1] - faceCenters[faceOffset + 1];
        const toEyeZ = camera.eye[2] - faceCenters[faceOffset + 2];
        const facing = cullNormals[faceOffset] * toEyeX
          + cullNormals[faceOffset + 1] * toEyeY
          + cullNormals[faceOffset + 2] * toEyeZ;
        if (facing <= EPSILON) {
          stats.culledTriangles += 1;
          continue;
        }
      }

      let anyNear = false;
      let allNear = true;
      let allFar = true;
      for (let corner = 0; corner < 3; corner += 1) {
        const vertexIndex = indices[faceOffset + corner] * 3;
        const targetOffset = corner * 3;
        const x = cameraPositions[vertexIndex];
        const y = cameraPositions[vertexIndex + 1];
        const z = cameraPositions[vertexIndex + 2];
        clipInput[targetOffset] = x;
        clipInput[targetOffset + 1] = y;
        clipInput[targetOffset + 2] = z;
        if (z >= near) anyNear = true;
        else allNear = false;
        if (z <= far) allFar = false;
      }
      if (!anyNear || allFar) {
        stats.culledTriangles += 1;
        continue;
      }

      let projected = clipInput;
      let projectedCount = 3;
      if (!allNear) {
        projectedCount = clipNear(clipInput, 3, clipOutput, near);
        projected = clipOutput;
        stats.clippedTriangles += 1;
        if (projectedCount < 3) {
          stats.culledTriangles += 1;
          continue;
        }
      }

      let depth = 0;
      let minimumX = Infinity;
      let maximumX = -Infinity;
      let minimumY = Infinity;
      let maximumY = -Infinity;
      for (let corner = 0; corner < projectedCount; corner += 1) {
        const offset = corner * 3;
        const inverseDepth = focalLength / projected[offset + 2];
        const x = centerX + projected[offset] * inverseDepth;
        const y = centerY - projected[offset + 1] * inverseDepth;
        minimumX = Math.min(minimumX, x);
        maximumX = Math.max(maximumX, x);
        minimumY = Math.min(minimumY, y);
        maximumY = Math.max(maximumY, y);
        depth += projected[offset + 2];
      }
      if (maximumX < 0 || minimumX > width || maximumY < 0 || minimumY > height) {
        stats.culledTriangles += 1;
        continue;
      }

      const record = pool[triangle];
      record.depth = depth / projectedCount;
      record.points = pointsString(projected, projectedCount, centerX, centerY, focalLength);
      record.mark = renderSerial;
      visible.push(record);
    }

    const sortStarted = clock();
    visible.sort((left, right) => right.depth - left.depth || left.index - right.index);
    stats.sortMs = clock() - sortStarted;

    for (let order = 0; order < visible.length; order += 1) {
      const record = visible[order];
      const triangle = record.index;
      const faceOffset = triangle * 3;
      const materialId = triangleMaterialId(triangle, faceOffset);
      const material = materialAt(materials, materialId);
      const name = materialName(material, materialId);
      const settings = material && typeof material === 'object' ? material : {};
      const base = baseMaterialColor(material, name, materialId, palettes, frame);
      const normalX = faceNormals[faceOffset];
      const normalY = faceNormals[faceOffset + 1];
      const normalZ = faceNormals[faceOffset + 2];
      const lambert = Math.max(0, normalX * light[0] + normalY * light[1] + normalZ * light[2]);
      const shaded = settings.unlit !== true && (settings.shaded ?? SHADED_MATERIALS.has(name));
      let color = base;
      if (shaded) {
        const factor = clamp(ambient + lambert * direct, 0.16, 1);
        color = mixRgb(paletteColor(palettes, 'shadow'), base, factor);
      }
      const fogAmount = clamp((record.depth - fogStart) * inverseFogRange, 0, 0.72) * 0.68;
      if (fogAmount > 0) color = mixRgb(color, fogColor, fogAmount);

      setAttribute(record, 'points', record.points, stats);
      setAttribute(record, 'fill', rgbString(color), stats);
      const defaultOpacity = DEFAULT_OPACITY[name] ?? 1;
      const opacity = settings.opacity ?? settings.alpha;
      setAttribute(record, 'fill-opacity', finite(opacity) ? clamp(opacity, 0, 1) : defaultOpacity, stats);
      removeAttribute(record, 'display', stats);
      record.shown = true;

      const stroke = settings.stroke ?? (settings.outline ? paletteColor(palettes, 'dark') : null);
      if (stroke) {
        setAttribute(record, 'stroke', Array.isArray(stroke) || ArrayBuffer.isView(stroke) ? rgbString(parseColor(stroke)) : stroke, stats);
        setAttribute(record, 'stroke-width', finite(settings.strokeWidth) ? settings.strokeWidth : 0.55, stats);
        setAttribute(record, 'stroke-opacity', finite(settings.strokeOpacity) ? settings.strokeOpacity : 0.48, stats);
      } else {
        removeAttribute(record, 'stroke', stats);
        removeAttribute(record, 'stroke-width', stats);
        removeAttribute(record, 'stroke-opacity', stats);
      }

      if (settings.filter) setAttribute(record, 'filter', settings.filter, stats);
      else removeAttribute(record, 'filter', stats);
      root.appendChild(record.node);
    }

    for (let triangle = 0; triangle < triangleCount; triangle += 1) {
      const record = pool[triangle];
      if (record.mark !== renderSerial) hideRecord(record);
    }

    stats.drawCalls = visible.length;
    stats.visibleTriangles = visible.length;
    stats.polygons = visible.length;
    stats.visiblePolygons = visible.length;
    stats.renderMs = clock() - renderStarted;
  }

  function getStats() {
    return Object.freeze({ ...stats });
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    for (const record of pool) {
      if (record.node.parentNode) record.node.parentNode.removeChild(record.node);
    }
    pool.length = 0;
    visible.length = 0;
    if (ownsRoot && root.parentNode) root.parentNode.removeChild(root);
    scene = null;
    mesh = null;
    positions = null;
    normals = null;
    indices = null;
    materialIds = null;
    materialIdsPerVertex = false;
    materials = null;
    cameraPositions = null;
    faceCenters = null;
    faceNormals = null;
    cullNormals = null;
    triangleCount = 0;
    stats.drawCalls = 0;
    stats.faces = 0;
    stats.triangles = 0;
    stats.visibleTriangles = 0;
    stats.polygons = 0;
    stats.visiblePolygons = 0;
    stats.nodes = 0;
    stats.disposed = true;
  }

  return Object.freeze({ setScene, resize, render, getStats, dispose });
}

export const createSVGRenderer = createSvgRenderer;
