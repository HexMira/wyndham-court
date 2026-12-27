import {
  Z_UP,
  createMat4,
  mat4LookAt,
  mat4Multiply,
  mat4Perspective,
  orbitEyeZUp,
} from './math.js';

const MATERIAL_CAPACITY = 256;
const PALETTE_ROWS = 2;
const PALETTE_BYTES = MATERIAL_CAPACITY * PALETTE_ROWS * 4;
const FLAG_BYTES = MATERIAL_CAPACITY * 4;
const DEFAULT_CONCRETE_IDS = Object.freeze([0]);
const DEFAULT_WINDOW_IDS = Object.freeze([3]);
const DEFAULT_LIGHT = Object.freeze([0.56, 0.43, 0.71]);

export const WEBGL_EFFECTS = Object.freeze({
  GRAIN: 1,
  FORMWORK: 2,
  FOG: 4,
  EMISSION: 8,
  ALL: 15,
});

const VERTEX_SHADER_SOURCE = `#version 300 es
precision highp float;
precision highp int;

layout(location = 0) in vec3 aPosition;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in uint aMaterialId;

uniform mat4 uViewProjection;

out vec3 vWorldPosition;
flat out vec3 vSuppliedNormal;
flat out uint vMaterialId;

void main() {
  vWorldPosition = aPosition;
  vSuppliedNormal = aNormal;
  vMaterialId = aMaterialId;
  gl_Position = uViewProjection * vec4(aPosition, 1.0);
}
`;

const FRAGMENT_SHADER_SOURCE = `#version 300 es
precision highp float;
precision highp int;

uniform sampler2D uPalette;
uniform sampler2D uMaterialFlags;
uniform float uPaletteMix;
uniform vec3 uLightDirection;
uniform vec3 uCameraPosition;
uniform vec3 uFogColor;
uniform vec2 uFogRange;
uniform float uAmbient;
uniform float uDiffuse;
uniform float uEmissionStrength;
uniform int uEffects;

in vec3 vWorldPosition;
flat in vec3 vSuppliedNormal;
flat in uint vMaterialId;

out vec4 outColor;

const int EFFECT_GRAIN = 1;
const int EFFECT_FORMWORK = 2;
const int EFFECT_FOG = 4;
const int EFFECT_EMISSION = 8;

vec3 srgbToLinear(vec3 color) {
  vec3 cutoff = 1.0 - step(vec3(0.04045), color);
  vec3 low = color / 12.92;
  vec3 high = pow((color + 0.055) / 1.055, vec3(2.4));
  return mix(high, low, cutoff);
}

vec3 linearToSrgb(vec3 color) {
  color = max(color, vec3(0.0));
  vec3 cutoff = 1.0 - step(vec3(0.0031308), color);
  vec3 low = color * 12.92;
  vec3 high = 1.055 * pow(color, vec3(1.0 / 2.4)) - 0.055;
  return mix(high, low, cutoff);
}

float hash31(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

float periodicLine(float coordinate, float period, float width) {
  float phase = fract(coordinate / period);
  float distanceToLine = min(phase, 1.0 - phase) * period;
  float aa = max(fwidth(coordinate), 0.0005);
  return 1.0 - smoothstep(width + aa * 0.35, width + aa * 1.35, distanceToLine);
}

void main() {
  int materialId = int(vMaterialId);
  vec4 fromColor = texelFetch(uPalette, ivec2(materialId, 0), 0);
  vec4 toColor = texelFetch(uPalette, ivec2(materialId, 1), 0);
  vec4 flags = texelFetch(uMaterialFlags, ivec2(materialId, 0), 0);

  vec3 base = mix(srgbToLinear(fromColor.rgb), srgbToLinear(toColor.rgb), uPaletteMix);
  float alpha = mix(fromColor.a, toColor.a, uPaletteMix);

  vec3 normal = cross(dFdx(vWorldPosition), dFdy(vWorldPosition));
  float normalLengthSquared = dot(normal, normal);
  float suppliedLengthSquared = dot(vSuppliedNormal, vSuppliedNormal);
  vec3 suppliedNormal = suppliedLengthSquared > 1e-16
    ? vSuppliedNormal * inversesqrt(suppliedLengthSquared)
    : vec3(0.0, 0.0, 1.0);
  if (normalLengthSquared > 1e-16) {
    normal *= inversesqrt(normalLengthSquared);
    if (suppliedLengthSquared > 1e-16 && dot(normal, suppliedNormal) < 0.0) normal = -normal;
  } else {
    normal = suppliedNormal;
  }

  float lambert = max(dot(normal, uLightDirection), 0.0);
  float skyFill = 0.5 + 0.5 * normal.z;
  float illumination = uAmbient + uDiffuse * lambert + 0.055 * skyFill;
  vec3 color = base * illumination;

  bool isConcrete = flags.r > 0.5;
  if (isConcrete && (uEffects & EFFECT_FORMWORK) != 0) {
    float verticality = 1.0 - abs(normal.z);
    float boardCoordinate = mix(vWorldPosition.x + vWorldPosition.y, vWorldPosition.z, verticality);
    float boardJoint = periodicLine(boardCoordinate, 0.52, 0.008);

    float tangentCoordinate = abs(normal.x) > abs(normal.y)
      ? vWorldPosition.y
      : vWorldPosition.x;
    float panelJoint = periodicLine(tangentCoordinate, 2.35, 0.010) * verticality;
    color *= 1.0 - boardJoint * 0.050 - panelJoint * 0.026;
  }

  if (isConcrete && (uEffects & EFFECT_GRAIN) != 0) {
    float footprint = max(length(dFdx(vWorldPosition)), length(dFdy(vWorldPosition)));
    float fade = 1.0 - smoothstep(0.035, 0.22, footprint);
    float seed = float(materialId) * 17.17;
    float grain = hash31(floor(vWorldPosition * 18.0) + vec3(seed));
    color *= 1.0 + (grain - 0.5) * 0.028 * fade;
  }

  if ((uEffects & EFFECT_EMISSION) != 0 && flags.g > 0.0) {
    float emission = clamp(flags.g * uEmissionStrength, 0.0, 1.0);
    vec3 emitted = base * (1.16 + 0.34 * uEmissionStrength);
    color = mix(color, emitted, emission);
  }

  if ((uEffects & EFFECT_FOG) != 0) {
    float distanceToCamera = length(vWorldPosition - uCameraPosition);
    float fogAmount = smoothstep(uFogRange.x, uFogRange.y, distanceToCamera);
    color = mix(color, srgbToLinear(uFogColor), fogAmount);
  }

  outColor = vec4(linearToSrgb(color), alpha);
}
`;

function nowMilliseconds() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function clamp(value, minimum, maximum) {
  return value < minimum ? minimum : value > maximum ? maximum : value;
}

function finiteOption(value, fallback, minimum, maximum, name) {
  if (value == null) return fallback;
  if (!Number.isFinite(value) || value < minimum || value > maximum) {
    throw new RangeError(`${name} must be a finite number in [${minimum}, ${maximum}].`);
  }
  return value;
}

function shaderSourceWithLineNumbers(source) {
  return source
    .split('\n')
    .map((line, index) => `${String(index + 1).padStart(3, ' ')} | ${line}`)
    .join('\n');
}

function compileShader(gl, type, source, label) {
  const shader = gl.createShader(type);
  if (!shader) throw new Error(`WebGL2 ${label} shader creation failed.`);

  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) || 'The driver returned no shader log.';
    gl.deleteShader(shader);
    throw new Error(
      `WebGL2 ${label} shader compilation failed:\n${log}\n\n${shaderSourceWithLineNumbers(source)}`,
    );
  }
  return shader;
}

function createShaderProgram(gl) {
  let vertexShader = null;
  let fragmentShader = null;
  let program = null;
  try {
    vertexShader = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SOURCE, 'vertex');
    fragmentShader = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SOURCE, 'fragment');
    program = gl.createProgram();
    if (!program) throw new Error('WebGL2 shader program creation failed.');

    gl.attachShader(program, vertexShader);
    gl.attachShader(program, fragmentShader);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(program) || 'The driver returned no link log.';
      throw new Error(`WebGL2 shader program link failed:\n${log}`);
    }
    return program;
  } catch (error) {
    if (program) {
      if (vertexShader) gl.detachShader(program, vertexShader);
      if (fragmentShader) gl.detachShader(program, fragmentShader);
      gl.deleteProgram(program);
      program = null;
    }
    throw error;
  } finally {
    if (program && vertexShader) gl.detachShader(program, vertexShader);
    if (program && fragmentShader) gl.detachShader(program, fragmentShader);
    if (vertexShader) gl.deleteShader(vertexShader);
    if (fragmentShader) gl.deleteShader(fragmentShader);
  }
}

function requireUniform(gl, program, name) {
  const location = gl.getUniformLocation(program, name);
  if (location === null) {
    throw new Error(`WebGL2 shader initialization failed: active uniform ${name} was not found.`);
  }
  return location;
}

function getContextAttributesSnapshot(gl) {
  const attributes = gl.getContextAttributes();
  if (!attributes) return Object.freeze({ unavailable: true });
  return Object.freeze({
    alpha: attributes.alpha,
    antialias: attributes.antialias,
    depth: attributes.depth,
    desynchronized: attributes.desynchronized === true,
    failIfMajorPerformanceCaveat: attributes.failIfMajorPerformanceCaveat === true,
    powerPreference: attributes.powerPreference || 'default',
    premultipliedAlpha: attributes.premultipliedAlpha,
    preserveDrawingBuffer: attributes.preserveDrawingBuffer,
    stencil: attributes.stencil,
    xrCompatible: attributes.xrCompatible === true,
  });
}

function collectCapabilities(gl, hasContextEvents) {
  const viewport = gl.getParameter(gl.MAX_VIEWPORT_DIMS);
  const lineRange = gl.getParameter(gl.ALIASED_LINE_WIDTH_RANGE);
  const pointRange = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE);
  const precision = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT);
  const extensions = gl.getSupportedExtensions() || [];
  extensions.sort();

  let unmaskedVendor = null;
  let unmaskedRenderer = null;
  const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
  if (debugInfo) {
    unmaskedVendor = gl.getParameter(debugInfo.UNMASKED_VENDOR_WEBGL);
    unmaskedRenderer = gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL);
  }

  return Object.freeze({
    version: gl.getParameter(gl.VERSION),
    shadingLanguageVersion: gl.getParameter(gl.SHADING_LANGUAGE_VERSION),
    vendor: gl.getParameter(gl.VENDOR),
    renderer: gl.getParameter(gl.RENDERER),
    unmaskedVendor,
    unmaskedRenderer,
    contextLossEvents: hasContextEvents,
    maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE),
    maxCubeMapTextureSize: gl.getParameter(gl.MAX_CUBE_MAP_TEXTURE_SIZE),
    maxRenderbufferSize: gl.getParameter(gl.MAX_RENDERBUFFER_SIZE),
    maxViewportWidth: viewport[0],
    maxViewportHeight: viewport[1],
    maxVertexAttributes: gl.getParameter(gl.MAX_VERTEX_ATTRIBS),
    maxVertexUniformVectors: gl.getParameter(gl.MAX_VERTEX_UNIFORM_VECTORS),
    maxFragmentUniformVectors: gl.getParameter(gl.MAX_FRAGMENT_UNIFORM_VECTORS),
    maxVaryingVectors: gl.getParameter(gl.MAX_VARYING_VECTORS),
    maxCombinedTextureUnits: gl.getParameter(gl.MAX_COMBINED_TEXTURE_IMAGE_UNITS),
    maxVertexTextureUnits: gl.getParameter(gl.MAX_VERTEX_TEXTURE_IMAGE_UNITS),
    maxFragmentTextureUnits: gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS),
    maxDrawBuffers: gl.getParameter(gl.MAX_DRAW_BUFFERS),
    maxColorAttachments: gl.getParameter(gl.MAX_COLOR_ATTACHMENTS),
    maxSamples: gl.getParameter(gl.MAX_SAMPLES),
    defaultFramebufferSamples: gl.getParameter(gl.SAMPLES),
    depthBits: gl.getParameter(gl.DEPTH_BITS),
    stencilBits: gl.getParameter(gl.STENCIL_BITS),
    maxElementsVertices: gl.getParameter(gl.MAX_ELEMENTS_VERTICES),
    maxElementsIndices: gl.getParameter(gl.MAX_ELEMENTS_INDICES),
    aliasedLineWidthMinimum: lineRange[0],
    aliasedLineWidthMaximum: lineRange[1],
    aliasedPointSizeMinimum: pointRange[0],
    aliasedPointSizeMaximum: pointRange[1],
    fragmentHighFloatPrecision: precision ? precision.precision : 0,
    fragmentHighFloatRangeMinimum: precision ? precision.rangeMin : 0,
    fragmentHighFloatRangeMaximum: precision ? precision.rangeMax : 0,
    extensions: Object.freeze(extensions),
  });
}

function isFloat32Array(value) {
  return Object.prototype.toString.call(value) === '[object Float32Array]';
}

function isUint8Array(value) {
  return Object.prototype.toString.call(value) === '[object Uint8Array]';
}

function isUint32Array(value) {
  return Object.prototype.toString.call(value) === '[object Uint32Array]';
}

function normalizeBounds(bounds) {
  if (!bounds) throw new TypeError('Mesh bounds are required.');

  let centerX;
  let centerY;
  let centerZ;
  let radius;

  if (bounds.center && Number.isFinite(bounds.radius)) {
    centerX = bounds.center[0];
    centerY = bounds.center[1];
    centerZ = bounds.center[2];
    radius = bounds.radius;
  } else {
    let minX;
    let minY;
    let minZ;
    let maxX;
    let maxY;
    let maxZ;

    if (bounds.min && bounds.max) {
      minX = bounds.min[0];
      minY = bounds.min[1];
      minZ = bounds.min[2];
      maxX = bounds.max[0];
      maxY = bounds.max[1];
      maxZ = bounds.max[2];
    } else if (typeof bounds.length === 'number' && bounds.length >= 6) {
      minX = bounds[0];
      minY = bounds[1];
      minZ = bounds[2];
      maxX = bounds[3];
      maxY = bounds[4];
      maxZ = bounds[5];
    } else {
      minX = bounds.minX;
      minY = bounds.minY;
      minZ = bounds.minZ;
      maxX = bounds.maxX;
      maxY = bounds.maxY;
      maxZ = bounds.maxZ;
    }

    if (
      !Number.isFinite(minX) ||
      !Number.isFinite(minY) ||
      !Number.isFinite(minZ) ||
      !Number.isFinite(maxX) ||
      !Number.isFinite(maxY) ||
      !Number.isFinite(maxZ) ||
      maxX < minX ||
      maxY < minY ||
      maxZ < minZ
    ) {
      throw new TypeError(
        'Mesh bounds must be {center, radius}, {min, max}, [minX,minY,minZ,maxX,maxY,maxZ], or equivalent scalar fields.',
      );
    }

    centerX = (minX + maxX) * 0.5;
    centerY = (minY + maxY) * 0.5;
    centerZ = (minZ + maxZ) * 0.5;
    radius = Math.hypot(maxX - minX, maxY - minY, maxZ - minZ) * 0.5;
  }

  if (
    !Number.isFinite(centerX) ||
    !Number.isFinite(centerY) ||
    !Number.isFinite(centerZ) ||
    !Number.isFinite(radius) ||
    radius < 0
  ) {
    throw new TypeError('Mesh bounds contain non-finite values or a negative radius.');
  }

  return {
    centerX,
    centerY,
    centerZ,
    radius: Math.max(radius, 1e-4),
  };
}

function hexNibble(code) {
  if (code >= 48 && code <= 57) return code - 48;
  if (code >= 65 && code <= 70) return code - 55;
  if (code >= 97 && code <= 102) return code - 87;
  return -1;
}

function writeHexColor(value, destination, offset, label) {
  const start = value.charCodeAt(0) === 35 ? 1 : 0;
  const length = value.length - start;
  let r;
  let g;
  let b;
  let a = 255;

  if (length === 3 || length === 4) {
    const rn = hexNibble(value.charCodeAt(start));
    const gn = hexNibble(value.charCodeAt(start + 1));
    const bn = hexNibble(value.charCodeAt(start + 2));
    const an = length === 4 ? hexNibble(value.charCodeAt(start + 3)) : 15;
    if (rn < 0 || gn < 0 || bn < 0 || an < 0) {
      throw new TypeError(`${label} is not a valid hexadecimal color.`);
    }
    r = rn * 17;
    g = gn * 17;
    b = bn * 17;
    a = an * 17;
  } else if (length === 6 || length === 8) {
    const r0 = hexNibble(value.charCodeAt(start));
    const r1 = hexNibble(value.charCodeAt(start + 1));
    const g0 = hexNibble(value.charCodeAt(start + 2));
    const g1 = hexNibble(value.charCodeAt(start + 3));
    const b0 = hexNibble(value.charCodeAt(start + 4));
    const b1 = hexNibble(value.charCodeAt(start + 5));
    const a0 = length === 8 ? hexNibble(value.charCodeAt(start + 6)) : 15;
    const a1 = length === 8 ? hexNibble(value.charCodeAt(start + 7)) : 15;
    if (r0 < 0 || r1 < 0 || g0 < 0 || g1 < 0 || b0 < 0 || b1 < 0 || a0 < 0 || a1 < 0) {
      throw new TypeError(`${label} is not a valid hexadecimal color.`);
    }
    r = r0 * 16 + r1;
    g = g0 * 16 + g1;
    b = b0 * 16 + b1;
    a = a0 * 16 + a1;
  } else {
    throw new TypeError(`${label} must use #RGB, #RGBA, #RRGGBB, or #RRGGBBAA notation.`);
  }

  destination[offset] = r;
  destination[offset + 1] = g;
  destination[offset + 2] = b;
  destination[offset + 3] = a;
}

function componentToByte(value, scale, label) {
  if (!Number.isFinite(value)) throw new TypeError(`${label} contains a non-finite color component.`);
  return Math.round(clamp(value * scale, 0, 255));
}

function writeColor(value, destination, offset, label) {
  if (typeof value === 'string') {
    writeHexColor(value, destination, offset, label);
    return;
  }

  let r;
  let g;
  let b;
  let a;
  let hasAlpha = false;

  if (value && typeof value.length === 'number') {
    if (value.length < 3) throw new TypeError(`${label} must contain at least three components.`);
    r = value[0];
    g = value[1];
    b = value[2];
    if (value.length >= 4) {
      a = value[3];
      hasAlpha = true;
    }
  } else if (value && typeof value === 'object') {
    r = value.r;
    g = value.g;
    b = value.b;
    if (value.a != null) {
      a = value.a;
      hasAlpha = true;
    }
  } else {
    throw new TypeError(`${label} must be a color string or an RGB/RGBA value.`);
  }

  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) {
    throw new TypeError(`${label} contains a non-finite color component.`);
  }

  const rgbScale = Math.max(Math.abs(r), Math.abs(g), Math.abs(b)) <= 1 ? 255 : 1;
  destination[offset] = componentToByte(r, rgbScale, label);
  destination[offset + 1] = componentToByte(g, rgbScale, label);
  destination[offset + 2] = componentToByte(b, rgbScale, label);

  if (!hasAlpha) destination[offset + 3] = 255;
  else {
    const alphaScale = Math.abs(a) <= 1 ? 255 : 1;
    destination[offset + 3] = componentToByte(a, alphaScale, label);
  }
}

function fillMaterialIds(destination, ids, channel, byteValue, label) {
  if (typeof ids === 'number') {
    if (!Number.isInteger(ids) || ids < 0 || ids >= MATERIAL_CAPACITY) {
      throw new RangeError(`${label} must contain integer IDs from 0 through 255.`);
    }
    destination[ids * 4 + channel] = byteValue;
    return;
  }

  if (!ids || typeof ids.length !== 'number') {
    throw new TypeError(`${label} must be a material ID or an array-like list of IDs.`);
  }

  for (let i = 0; i < ids.length; i += 1) {
    const id = ids[i];
    if (!Number.isInteger(id) || id < 0 || id >= MATERIAL_CAPACITY) {
      throw new RangeError(`${label} must contain integer IDs from 0 through 255.`);
    }
    destination[id * 4 + channel] = byteValue;
  }
}

function glErrorName(gl, error) {
  if (error === gl.INVALID_ENUM) return 'INVALID_ENUM';
  if (error === gl.INVALID_VALUE) return 'INVALID_VALUE';
  if (error === gl.INVALID_OPERATION) return 'INVALID_OPERATION';
  if (error === gl.INVALID_FRAMEBUFFER_OPERATION) return 'INVALID_FRAMEBUFFER_OPERATION';
  if (error === gl.OUT_OF_MEMORY) return 'OUT_OF_MEMORY';
  if (error === gl.CONTEXT_LOST_WEBGL) return 'CONTEXT_LOST_WEBGL';
  return `0x${error.toString(16)}`;
}

/**
 * Creates an opaque WebGL2 mesh renderer. The canvas/context is treated as
 * exclusively owned while the renderer is alive.
 */
export function createWebGLRenderer(canvas, options = {}) {
  const initializationStarted = nowMilliseconds();
  if (!canvas || typeof canvas.getContext !== 'function') {
    throw new TypeError('createWebGLRenderer requires an HTMLCanvasElement or OffscreenCanvas.');
  }
  if (!options || typeof options !== 'object') {
    throw new TypeError('createWebGLRenderer options must be an object.');
  }

  const powerPreference = options.powerPreference || 'high-performance';
  if (powerPreference !== 'default' && powerPreference !== 'high-performance' && powerPreference !== 'low-power') {
    throw new RangeError('options.powerPreference must be default, high-performance, or low-power.');
  }

  const requestedContextAttributes = Object.freeze({
    alpha: options.alpha === true,
    antialias: options.antialias !== false,
    depth: true,
    desynchronized: options.desynchronized === true,
    failIfMajorPerformanceCaveat: options.failIfMajorPerformanceCaveat === true,
    powerPreference,
    premultipliedAlpha: false,
    preserveDrawingBuffer: options.preserveDrawingBuffer === true,
    stencil: false,
  });

  let gl;
  try {
    gl = canvas.getContext('webgl2', requestedContextAttributes);
  } catch (error) {
    throw new Error(`WebGL2 renderer initialization failed while creating the context: ${error.message || error}`);
  }
  if (!gl) {
    throw new Error(
      'WebGL2 renderer initialization failed: this browser/device did not provide a WebGL2 context with the requested attributes.',
    );
  }
  if (gl.isContextLost()) {
    throw new Error('WebGL2 renderer initialization failed: the new context is already lost.');
  }

  const hasContextEvents =
    typeof canvas.addEventListener === 'function' && typeof canvas.removeEventListener === 'function';
  let capabilities = collectCapabilities(gl, hasContextEvents);
  let contextAttributes = getContextAttributesSnapshot(gl);

  const fovY = finiteOption(options.fovY, Math.PI / 4, 0.05, Math.PI - 0.05, 'options.fovY');
  const minimumNear = finiteOption(options.minimumNear, 0.025, 0.0001, 10, 'options.minimumNear');
  const nearPadding = finiteOption(options.nearPadding, 1.15, 1, 8, 'options.nearPadding');
  const farPadding = finiteOption(options.farPadding, 1.35, 1, 8, 'options.farPadding');
  const fixedNear = options.near == null
    ? 0
    : finiteOption(options.near, 0, 0.0001, Number.MAX_VALUE, 'options.near');
  const fixedFar = options.far == null
    ? 0
    : finiteOption(options.far, 0, 0.0002, Number.MAX_VALUE, 'options.far');
  if (fixedNear && fixedFar && fixedFar <= fixedNear) {
    throw new RangeError('options.far must be greater than options.near.');
  }

  const ambient = finiteOption(options.ambient, 0.24, 0, 2, 'options.ambient');
  const diffuse = finiteOption(options.diffuse, 0.76, 0, 2, 'options.diffuse');
  const emissionStrength = finiteOption(
    options.emissionStrength,
    1,
    0,
    4,
    'options.emissionStrength',
  );
  const windowEmission = finiteOption(options.windowEmission, 0.88, 0, 1, 'options.windowEmission');
  const clearAlpha = finiteOption(options.clearAlpha, 1, 0, 1, 'options.clearAlpha');
  const minimumRenderScale = finiteOption(
    options.minimumRenderScale,
    0.25,
    0.05,
    4,
    'options.minimumRenderScale',
  );
  const maximumRenderScale = finiteOption(
    options.maximumRenderScale,
    2,
    minimumRenderScale,
    4,
    'options.maximumRenderScale',
  );
  const maximumDpr = options.maximumDpr == null
    ? Infinity
    : finiteOption(options.maximumDpr, 1, 0.1, 16, 'options.maximumDpr');
  const cullRequested = options.cullBackFaces !== false;
  const cullConsistency = finiteOption(
    options.cullConsistency,
    0.98,
    0.5,
    1,
    'options.cullConsistency',
  );
  const paletteStride = options.paletteStride == null ? 3 : options.paletteStride;
  if (paletteStride !== 3 && paletteStride !== 4) {
    throw new RangeError('options.paletteStride must be 3 (RGB) or 4 (RGBA).');
  }

  const errorCallback = typeof options.onError === 'function' ? options.onError : null;
  const lostCallback = typeof options.onContextLost === 'function' ? options.onContextLost : null;
  const restoredCallback = typeof options.onContextRestored === 'function'
    ? options.onContextRestored
    : null;

  const palettePixels = new Uint8Array(PALETTE_BYTES);
  const materialFlagPixels = new Uint8Array(FLAG_BYTES);
  const colorScratch = new Uint8Array(4);
  const materialSeen = new Uint8Array(MATERIAL_CAPACITY);
  const translucentMaterialFlags = new Uint8Array(MATERIAL_CAPACITY);
  const eye = new Float32Array(3);
  const viewMatrix = createMat4();
  const projectionMatrix = createMat4();
  const viewProjectionMatrix = createMat4();
  const boundsCenter = new Float32Array(3);

  fillMaterialIds(
    materialFlagPixels,
    options.concreteMaterialIds == null ? DEFAULT_CONCRETE_IDS : options.concreteMaterialIds,
    0,
    255,
    'options.concreteMaterialIds',
  );
  fillMaterialIds(
    materialFlagPixels,
    options.emissiveMaterialIds == null
      ? options.windowMaterialIds == null
        ? DEFAULT_WINDOW_IDS
        : options.windowMaterialIds
      : options.emissiveMaterialIds,
    1,
    Math.round(windowEmission * 255),
    'options.emissiveMaterialIds/windowMaterialIds',
  );
  fillMaterialIds(
    translucentMaterialFlags,
    options.translucentMaterialIds ?? [],
    0,
    255,
    'options.translucentMaterialIds',
  );

  const metrics = {
    status: 'initializing',
    lastError: null,
    contextLost: false,
    contextLosses: 0,
    contextRestores: 0,
    restoreFailures: 0,
    frames: 0,
    skippedFrames: 0,
    drawCalls: 0,
    trianglesDrawn: 0,
    paletteUploads: 0,
    paletteUploadBytes: 0,
    sceneUploads: 0,
    sceneUploadBytes: 0,
    resizes: 0,
    logicalWidth: 0,
    logicalHeight: 0,
    requestedDpr: 1,
    effectiveDpr: 1,
    renderScale: 1,
    pixelWidth: 1,
    pixelHeight: 1,
    vertexCount: 0,
    indexCount: 0,
    opaqueIndexCount: 0,
    translucentIndexCount: 0,
    triangleCount: 0,
    degenerateTriangles: 0,
    materialCount: 0,
    maximumMaterialId: 0,
    bufferBytes: 0,
    cullSafe: false,
    cullEnabled: false,
    cullConsistency: 0,
    cullCoverage: 0,
    frontFace: 'CCW',
    boundsRadius: 0,
    cpuInitializationMs: 0,
    cpuValidationMs: 0,
    cpuSceneUploadMs: 0,
    cpuResizeMs: 0,
    cpuLastRenderMs: 0,
    cpuTotalRenderMs: 0,
    cpuAverageRenderMs: 0,
    cpuMaximumRenderMs: 0,
    lastNear: 0,
    lastFar: 0,
  };

  let disposed = false;
  let contextLost = false;
  let resources = null;
  let retainedMesh = null;
  let retainedOpaqueIndices = null;
  let retainedTranslucentIndices = null;
  let indexCount = 0;
  let opaqueIndexCount = 0;
  let translucentIndexCount = 0;
  let maximumMaterialId = 0;
  let boundsRadius = 1;
  let frontFaceIsCCW = true;
  let sceneCullEnabled = false;
  let lastPaletteHash = -1;
  let logicalWidth = Number.isFinite(options.width)
    ? Math.max(0, options.width)
    : Math.max(0, canvas.clientWidth || canvas.width || 1);
  let logicalHeight = Number.isFinite(options.height)
    ? Math.max(0, options.height)
    : Math.max(0, canvas.clientHeight || canvas.height || 1);
  let requestedDpr = Number.isFinite(options.dpr)
    ? options.dpr
    : typeof devicePixelRatio !== 'undefined' && Number.isFinite(devicePixelRatio)
      ? devicePixelRatio
      : 1;
  if (!(requestedDpr > 0)) requestedDpr = 1;
  let effectiveDpr = Math.min(requestedDpr, maximumDpr);
  let renderScale = 1;
  let api = null;

  const uniformCache = {
    paletteMix: NaN,
    lightX: NaN,
    lightY: NaN,
    lightZ: NaN,
    ambient: NaN,
    diffuse: NaN,
    fogR: NaN,
    fogG: NaN,
    fogB: NaN,
    fogStart: NaN,
    fogEnd: NaN,
    effects: -1,
    clearR: NaN,
    clearG: NaN,
    clearB: NaN,
  };

  function resetUniformCache() {
    uniformCache.paletteMix = NaN;
    uniformCache.lightX = NaN;
    uniformCache.lightY = NaN;
    uniformCache.lightZ = NaN;
    uniformCache.ambient = NaN;
    uniformCache.diffuse = NaN;
    uniformCache.fogR = NaN;
    uniformCache.fogG = NaN;
    uniformCache.fogB = NaN;
    uniformCache.fogStart = NaN;
    uniformCache.fogEnd = NaN;
    uniformCache.effects = -1;
    uniformCache.clearR = NaN;
    uniformCache.clearG = NaN;
    uniformCache.clearB = NaN;
  }

  function deleteResources(target) {
    if (!target || contextLost || gl.isContextLost()) return;
    gl.deleteVertexArray(target.vao);
    gl.deleteBuffer(target.positionBuffer);
    gl.deleteBuffer(target.normalBuffer);
    gl.deleteBuffer(target.materialBuffer);
    gl.deleteBuffer(target.indexBuffer);
    gl.deleteBuffer(target.translucentIndexBuffer);
    gl.deleteTexture(target.paletteTexture);
    gl.deleteTexture(target.materialFlagsTexture);
    gl.deleteProgram(target.program);
  }

  function makeResources() {
    const target = {
      program: null,
      vao: null,
      positionBuffer: null,
      normalBuffer: null,
      materialBuffer: null,
      indexBuffer: null,
      translucentIndexBuffer: null,
      paletteTexture: null,
      materialFlagsTexture: null,
      uniforms: null,
    };

    try {
      target.program = createShaderProgram(gl);
      target.uniforms = {
        viewProjection: requireUniform(gl, target.program, 'uViewProjection'),
        palette: requireUniform(gl, target.program, 'uPalette'),
        materialFlags: requireUniform(gl, target.program, 'uMaterialFlags'),
        paletteMix: requireUniform(gl, target.program, 'uPaletteMix'),
        lightDirection: requireUniform(gl, target.program, 'uLightDirection'),
        cameraPosition: requireUniform(gl, target.program, 'uCameraPosition'),
        fogColor: requireUniform(gl, target.program, 'uFogColor'),
        fogRange: requireUniform(gl, target.program, 'uFogRange'),
        ambient: requireUniform(gl, target.program, 'uAmbient'),
        diffuse: requireUniform(gl, target.program, 'uDiffuse'),
        emissionStrength: requireUniform(gl, target.program, 'uEmissionStrength'),
        effects: requireUniform(gl, target.program, 'uEffects'),
      };

      target.vao = gl.createVertexArray();
      target.positionBuffer = gl.createBuffer();
      target.normalBuffer = gl.createBuffer();
      target.materialBuffer = gl.createBuffer();
      target.indexBuffer = gl.createBuffer();
      target.translucentIndexBuffer = gl.createBuffer();
      target.paletteTexture = gl.createTexture();
      target.materialFlagsTexture = gl.createTexture();
      if (
        !target.vao ||
        !target.positionBuffer ||
        !target.normalBuffer ||
        !target.materialBuffer ||
        !target.indexBuffer ||
        !target.translucentIndexBuffer ||
        !target.paletteTexture ||
        !target.materialFlagsTexture
      ) {
        throw new Error('WebGL2 renderer resource allocation failed.');
      }

      gl.bindVertexArray(target.vao);

      gl.bindBuffer(gl.ARRAY_BUFFER, target.positionBuffer);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);

      gl.bindBuffer(gl.ARRAY_BUFFER, target.normalBuffer);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);

      gl.bindBuffer(gl.ARRAY_BUFFER, target.materialBuffer);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribIPointer(2, 1, gl.UNSIGNED_BYTE, 0, 0);

      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, target.indexBuffer);
      gl.bindVertexArray(null);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);

      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, target.paletteTexture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, MATERIAL_CAPACITY, PALETTE_ROWS);
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        0,
        0,
        MATERIAL_CAPACITY,
        PALETTE_ROWS,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        palettePixels,
      );

      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, target.materialFlagsTexture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, MATERIAL_CAPACITY, 1);
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        0,
        0,
        MATERIAL_CAPACITY,
        1,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        materialFlagPixels,
      );

      gl.useProgram(target.program);
      gl.uniform1i(target.uniforms.palette, 0);
      gl.uniform1i(target.uniforms.materialFlags, 1);
      gl.uniform1f(target.uniforms.ambient, ambient);
      gl.uniform1f(target.uniforms.diffuse, diffuse);
      gl.uniform1f(target.uniforms.emissionStrength, emissionStrength);

      const error = gl.getError();
      if (error !== gl.NO_ERROR) {
        throw new Error(`WebGL2 renderer resource initialization failed with ${glErrorName(gl, error)}.`);
      }
      return target;
    } catch (error) {
      deleteResources(target);
      throw error;
    }
  }

  function configureFixedState() {
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.disable(gl.SCISSOR_TEST);
    gl.colorMask(true, true, true, true);
    gl.clearDepth(1);
  }

  function splitIndices(mesh) {
    if (!mesh) return { opaque: null, translucent: null };
    const opaque = [];
    const translucent = [];
    for (let offset = 0; offset < mesh.indices.length; offset += 3) {
      const materialId = mesh.materialIds[mesh.indices[offset]];
      const target = translucentMaterialFlags[materialId] ? translucent : opaque;
      target.push(mesh.indices[offset], mesh.indices[offset + 1], mesh.indices[offset + 2]);
    }
    return {
      opaque: opaque.length === mesh.indices.length ? mesh.indices : new Uint32Array(opaque),
      translucent: translucent.length === mesh.indices.length
        ? mesh.indices
        : new Uint32Array(translucent),
    };
  }

  function uploadMesh(mesh, opaqueIndices = null, translucentIndices = null) {
    if (!resources || contextLost) return;
    gl.bindVertexArray(resources.vao);

    gl.bindBuffer(gl.ARRAY_BUFFER, resources.positionBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, mesh ? mesh.positions : 0, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, resources.normalBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, mesh ? mesh.normals : 0, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, resources.materialBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, mesh ? mesh.materialIds : 0, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, resources.indexBuffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, opaqueIndices ?? 0, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, resources.translucentIndexBuffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, translucentIndices ?? 0, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, resources.indexBuffer);
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);

    const error = gl.getError();
    if (error !== gl.NO_ERROR) {
      throw new Error(`WebGL2 static mesh upload failed with ${glErrorName(gl, error)}.`);
    }
  }

  function validateMesh(mesh) {
    if (!mesh || typeof mesh !== 'object') throw new TypeError('setScene requires a mesh object or null.');
    if (!isFloat32Array(mesh.positions)) {
      throw new TypeError('mesh.positions must be a Float32Array.');
    }
    if (!isFloat32Array(mesh.normals)) {
      throw new TypeError('mesh.normals must be a Float32Array.');
    }
    if (!isUint8Array(mesh.materialIds)) {
      throw new TypeError('mesh.materialIds must be a Uint8Array.');
    }
    if (!isUint32Array(mesh.indices)) {
      throw new TypeError('mesh.indices must be a Uint32Array.');
    }
    if (mesh.positions.length === 0 || mesh.positions.length % 3 !== 0) {
      throw new RangeError('mesh.positions must contain one or more complete xyz vertices.');
    }
    if (mesh.normals.length !== mesh.positions.length) {
      throw new RangeError('mesh.normals must have exactly one xyz normal per position.');
    }

    const vertexCount = mesh.positions.length / 3;
    if (mesh.materialIds.length !== vertexCount) {
      throw new RangeError('mesh.materialIds must have exactly one ID per vertex.');
    }
    if (mesh.indices.length % 3 !== 0) {
      throw new RangeError('mesh.indices length must be divisible by three.');
    }

    for (let i = 0; i < mesh.positions.length; i += 1) {
      if (!Number.isFinite(mesh.positions[i])) {
        throw new TypeError(`mesh.positions contains a non-finite value at component ${i}.`);
      }
      if (!Number.isFinite(mesh.normals[i])) {
        throw new TypeError(`mesh.normals contains a non-finite value at component ${i}.`);
      }
    }

    const triangleCount = mesh.indices.length / 3;
    let positiveOrientation = 0;
    let negativeOrientation = 0;
    let reliableOrientation = 0;
    let validGeometry = 0;
    let degenerateTriangles = 0;
    let maxMaterialId = 0;
    let materialCount = 0;
    materialSeen.fill(0);

    for (let triangle = 0; triangle < triangleCount; triangle += 1) {
      const offset = triangle * 3;
      const ia = mesh.indices[offset];
      const ib = mesh.indices[offset + 1];
      const ic = mesh.indices[offset + 2];
      if (ia >= vertexCount || ib >= vertexCount || ic >= vertexCount) {
        throw new RangeError(`mesh.indices triangle ${triangle} references a vertex outside the mesh.`);
      }

      const materialId = mesh.materialIds[ia];
      if (mesh.materialIds[ib] !== materialId || mesh.materialIds[ic] !== materialId) {
        throw new RangeError(
          `mesh.indices triangle ${triangle} mixes material IDs; flat material IDs must be constant per triangle.`,
        );
      }
      if (!materialSeen[materialId]) {
        materialSeen[materialId] = 1;
        materialCount += 1;
      }
      if (materialId > maxMaterialId) maxMaterialId = materialId;

      const a = ia * 3;
      const b = ib * 3;
      const c = ic * 3;
      const abx = mesh.positions[b] - mesh.positions[a];
      const aby = mesh.positions[b + 1] - mesh.positions[a + 1];
      const abz = mesh.positions[b + 2] - mesh.positions[a + 2];
      const acx = mesh.positions[c] - mesh.positions[a];
      const acy = mesh.positions[c + 1] - mesh.positions[a + 1];
      const acz = mesh.positions[c + 2] - mesh.positions[a + 2];
      const gx = aby * acz - abz * acy;
      const gy = abz * acx - abx * acz;
      const gz = abx * acy - aby * acx;
      const geometryLengthSquared = gx * gx + gy * gy + gz * gz;
      if (!(geometryLengthSquared > 1e-20)) {
        degenerateTriangles += 1;
        continue;
      }
      validGeometry += 1;

      const nx = mesh.normals[a] + mesh.normals[b] + mesh.normals[c];
      const ny = mesh.normals[a + 1] + mesh.normals[b + 1] + mesh.normals[c + 1];
      const nz = mesh.normals[a + 2] + mesh.normals[b + 2] + mesh.normals[c + 2];
      const normalLengthSquared = nx * nx + ny * ny + nz * nz;
      if (!(normalLengthSquared > 1e-20)) continue;

      const alignment = gx * nx + gy * ny + gz * nz;
      const threshold = Math.sqrt(geometryLengthSquared * normalLengthSquared) * 1e-5;
      if (alignment > threshold) {
        positiveOrientation += 1;
        reliableOrientation += 1;
      } else if (alignment < -threshold) {
        negativeOrientation += 1;
        reliableOrientation += 1;
      }
    }

    const orientationConsistency = reliableOrientation
      ? Math.max(positiveOrientation, negativeOrientation) / reliableOrientation
      : 0;
    const orientationCoverage = validGeometry ? reliableOrientation / validGeometry : 0;
    const cullSafe =
      validGeometry > 0 &&
      orientationConsistency >= cullConsistency &&
      orientationCoverage >= cullConsistency;

    return {
      bounds: normalizeBounds(mesh.bounds),
      vertexCount,
      indexCount: mesh.indices.length,
      triangleCount,
      degenerateTriangles,
      materialCount,
      maxMaterialId,
      cullSafe,
      orientationConsistency,
      orientationCoverage,
      frontFaceIsCCW: positiveOrientation >= negativeOrientation,
      bufferBytes:
        mesh.positions.byteLength +
        mesh.normals.byteLength +
        mesh.materialIds.byteLength +
        mesh.indices.byteLength,
    };
  }

  function setScene(mesh) {
    if (disposed) throw new Error('Cannot set a scene on a disposed WebGL2 renderer.');
    const started = nowMilliseconds();

    if (mesh === null) {
      const uploadStarted = nowMilliseconds();
      uploadMesh(null);
      metrics.cpuSceneUploadMs = nowMilliseconds() - uploadStarted;
      retainedMesh = null;
      retainedOpaqueIndices = null;
      retainedTranslucentIndices = null;
      indexCount = 0;
      opaqueIndexCount = 0;
      translucentIndexCount = 0;
      maximumMaterialId = 0;
      boundsCenter[0] = 0;
      boundsCenter[1] = 0;
      boundsCenter[2] = 0;
      boundsRadius = 1;
      sceneCullEnabled = false;
      frontFaceIsCCW = true;
      metrics.vertexCount = 0;
      metrics.indexCount = 0;
      metrics.opaqueIndexCount = 0;
      metrics.translucentIndexCount = 0;
      metrics.triangleCount = 0;
      metrics.degenerateTriangles = 0;
      metrics.materialCount = 0;
      metrics.maximumMaterialId = 0;
      metrics.bufferBytes = 0;
      metrics.cullSafe = false;
      metrics.cullEnabled = false;
      metrics.cullConsistency = 0;
      metrics.cullCoverage = 0;
      metrics.frontFace = 'CCW';
      metrics.boundsRadius = 0;
      metrics.cpuValidationMs = nowMilliseconds() - started;
      lastPaletteHash = -1;
      return api;
    }

    const validationStarted = nowMilliseconds();
    const details = validateMesh(mesh);
    metrics.cpuValidationMs = nowMilliseconds() - validationStarted;

    const split = splitIndices(mesh);
    const uploadStarted = nowMilliseconds();
    uploadMesh(mesh, split.opaque, split.translucent);
    metrics.cpuSceneUploadMs = nowMilliseconds() - uploadStarted;

    retainedMesh = mesh;
    retainedOpaqueIndices = split.opaque;
    retainedTranslucentIndices = split.translucent;
    indexCount = details.indexCount;
    opaqueIndexCount = split.opaque?.length ?? 0;
    translucentIndexCount = split.translucent?.length ?? 0;
    maximumMaterialId = details.maxMaterialId;
    boundsCenter[0] = details.bounds.centerX;
    boundsCenter[1] = details.bounds.centerY;
    boundsCenter[2] = details.bounds.centerZ;
    boundsRadius = details.bounds.radius;
    frontFaceIsCCW = details.frontFaceIsCCW;
    sceneCullEnabled = cullRequested && details.cullSafe;
    lastPaletteHash = -1;

    metrics.vertexCount = details.vertexCount;
    metrics.indexCount = details.indexCount;
    metrics.opaqueIndexCount = opaqueIndexCount;
    metrics.translucentIndexCount = translucentIndexCount;
    metrics.triangleCount = details.triangleCount;
    metrics.degenerateTriangles = details.degenerateTriangles;
    metrics.materialCount = details.materialCount;
    metrics.maximumMaterialId = details.maxMaterialId;
    metrics.bufferBytes = details.bufferBytes;
    metrics.cullSafe = details.cullSafe;
    metrics.cullEnabled = sceneCullEnabled;
    metrics.cullConsistency = details.orientationConsistency;
    metrics.cullCoverage = details.orientationCoverage;
    metrics.frontFace = frontFaceIsCCW ? 'CCW' : 'CW';
    metrics.boundsRadius = boundsRadius;
    metrics.sceneUploads += contextLost ? 0 : 1;
    metrics.sceneUploadBytes += contextLost ? 0 : details.bufferBytes;
    return api;
  }

  function applyDrawingBuffer(force) {
    if (contextLost || !resources) return false;

    effectiveDpr = Math.min(requestedDpr, maximumDpr);
    let pixelWidth = Math.max(1, Math.round(logicalWidth * effectiveDpr * renderScale));
    let pixelHeight = Math.max(1, Math.round(logicalHeight * effectiveDpr * renderScale));
    const limitScale = Math.min(
      1,
      capabilities.maxViewportWidth / pixelWidth,
      capabilities.maxViewportHeight / pixelHeight,
      capabilities.maxRenderbufferSize / pixelWidth,
      capabilities.maxRenderbufferSize / pixelHeight,
    );
    if (limitScale < 1) {
      pixelWidth = Math.max(1, Math.floor(pixelWidth * limitScale));
      pixelHeight = Math.max(1, Math.floor(pixelHeight * limitScale));
    }

    const changed = force || canvas.width !== pixelWidth || canvas.height !== pixelHeight;
    if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
    if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);

    metrics.logicalWidth = logicalWidth;
    metrics.logicalHeight = logicalHeight;
    metrics.requestedDpr = requestedDpr;
    metrics.effectiveDpr = effectiveDpr;
    metrics.renderScale = renderScale;
    metrics.pixelWidth = gl.drawingBufferWidth;
    metrics.pixelHeight = gl.drawingBufferHeight;
    if (changed) metrics.resizes += 1;
    return changed;
  }

  function resize(width, height, dpr = 1) {
    if (disposed) throw new Error('Cannot resize a disposed WebGL2 renderer.');
    if (!Number.isFinite(width) || width < 0 || !Number.isFinite(height) || height < 0) {
      throw new RangeError('resize width and height must be finite, non-negative numbers.');
    }
    if (!Number.isFinite(dpr) || dpr <= 0) {
      throw new RangeError('resize dpr must be a finite number greater than zero.');
    }

    const started = nowMilliseconds();
    logicalWidth = width;
    logicalHeight = height;
    requestedDpr = dpr;
    const changed = applyDrawingBuffer(false);
    metrics.cpuResizeMs = nowMilliseconds() - started;
    return changed;
  }

  function writeFlatPalette(palette, row, label) {
    const required = (maximumMaterialId + 1) * paletteStride;
    if (palette.length < required) {
      throw new RangeError(
        `${label} has ${palette.length} components; material ID ${maximumMaterialId} requires at least ${required}.`,
      );
    }

    const rowOffset = row * MATERIAL_CAPACITY * 4;
    for (let id = 0; id <= maximumMaterialId; id += 1) {
      const sourceOffset = id * paletteStride;
      const r = palette[sourceOffset];
      const g = palette[sourceOffset + 1];
      const b = palette[sourceOffset + 2];
      const a = paletteStride === 4 ? palette[sourceOffset + 3] : 1;
      if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b) || !Number.isFinite(a)) {
        throw new TypeError(`${label} contains a non-finite component for material ID ${id}.`);
      }
      const rgbScale = Math.max(Math.abs(r), Math.abs(g), Math.abs(b)) <= 1 ? 255 : 1;
      const alphaScale = Math.abs(a) <= 1 ? 255 : 1;
      const destinationOffset = rowOffset + id * 4;
      palettePixels[destinationOffset] = Math.round(clamp(r * rgbScale, 0, 255));
      palettePixels[destinationOffset + 1] = Math.round(clamp(g * rgbScale, 0, 255));
      palettePixels[destinationOffset + 2] = Math.round(clamp(b * rgbScale, 0, 255));
      palettePixels[destinationOffset + 3] = Math.round(clamp(a * alphaScale, 0, 255));
    }
  }

  function writePalette(palette, row, label) {
    if (!palette || typeof palette.length !== 'number') {
      throw new TypeError(`${label} must be an array or typed array.`);
    }
    if (palette.length === 0) throw new RangeError(`${label} cannot be empty.`);

    if (typeof palette[0] === 'number') {
      writeFlatPalette(palette, row, label);
      return;
    }
    if (palette.length <= maximumMaterialId) {
      throw new RangeError(`${label} does not contain material ID ${maximumMaterialId}.`);
    }

    const rowOffset = row * MATERIAL_CAPACITY * 4;
    for (let id = 0; id <= maximumMaterialId; id += 1) {
      writeColor(palette[id], palettePixels, rowOffset + id * 4, label);
    }
  }

  function updatePalette(from, to) {
    writePalette(from, 0, 'frame.palettes.from');
    writePalette(to, 1, 'frame.palettes.to');

    let hash = 2166136261;
    const bytesPerRow = (maximumMaterialId + 1) * 4;
    for (let row = 0; row < PALETTE_ROWS; row += 1) {
      const start = row * MATERIAL_CAPACITY * 4;
      const end = start + bytesPerRow;
      for (let i = start; i < end; i += 1) {
        hash = Math.imul(hash ^ palettePixels[i], 16777619);
      }
    }
    hash >>>= 0;
    if (hash === lastPaletteHash) return;

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, resources.paletteTexture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      0,
      0,
      MATERIAL_CAPACITY,
      PALETTE_ROWS,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      palettePixels,
    );
    lastPaletteHash = hash;
    metrics.paletteUploads += 1;
    metrics.paletteUploadBytes += PALETTE_BYTES;
  }

  function readFogColor(value) {
    writeColor(value, colorScratch, 0, 'frame.fog.color');
    return colorScratch;
  }

  function resolveEffects(effects) {
    if (effects == null) return WEBGL_EFFECTS.ALL;
    if (typeof effects === 'number') return effects & WEBGL_EFFECTS.ALL;
    if (typeof effects === 'boolean') return effects ? WEBGL_EFFECTS.ALL : 0;
    if (typeof effects !== 'object') {
      throw new TypeError('frame.quality.effects must be a bitmask, boolean, or effects object.');
    }

    let mask = WEBGL_EFFECTS.ALL;
    if (effects.grain === false) mask &= ~WEBGL_EFFECTS.GRAIN;
    if (effects.formwork === false || effects.concrete === false) mask &= ~WEBGL_EFFECTS.FORMWORK;
    if (effects.fog === false) mask &= ~WEBGL_EFFECTS.FOG;
    if (effects.emission === false || effects.windows === false) mask &= ~WEBGL_EFFECTS.EMISSION;
    return mask;
  }

  function render(frame) {
    if (disposed) throw new Error('Cannot render with a disposed WebGL2 renderer.');
    if (contextLost || !resources) {
      metrics.skippedFrames += 1;
      return false;
    }
    if (!frame || typeof frame !== 'object') throw new TypeError('render requires a frame object.');

    const started = nowMilliseconds();
    const camera = frame.camera;
    const palettes = frame.palettes;
    const fog = frame.fog;
    const quality = frame.quality;
    if (!camera || !camera.target || camera.target.length < 3) {
      throw new TypeError('frame.camera.target must be an array-like xyz point.');
    }
    if (!palettes) throw new TypeError('frame.palettes is required.');
    if (!fog) throw new TypeError('frame.fog is required.');

    const targetX = camera.target[0];
    const targetY = camera.target[1];
    const targetZ = camera.target[2];
    const yaw = camera.yaw;
    const pitch = camera.pitch;
    const distance = camera.dist;
    if (
      !Number.isFinite(targetX) ||
      !Number.isFinite(targetY) ||
      !Number.isFinite(targetZ) ||
      !Number.isFinite(yaw) ||
      !Number.isFinite(pitch) ||
      !Number.isFinite(distance) ||
      distance <= 0
    ) {
      throw new TypeError('frame.camera target, yaw, pitch, and positive dist must be finite numbers.');
    }

    let nextRenderScale = quality && quality.renderScale != null ? quality.renderScale : 1;
    if (!Number.isFinite(nextRenderScale) || nextRenderScale <= 0) {
      throw new RangeError('frame.quality.renderScale must be a finite number greater than zero.');
    }
    nextRenderScale = clamp(nextRenderScale, minimumRenderScale, maximumRenderScale);
    if (nextRenderScale !== renderScale) {
      renderScale = nextRenderScale;
      applyDrawingBuffer(false);
    } else {
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    }

    const paletteMix = palettes.mix == null ? 0 : palettes.mix;
    if (!Number.isFinite(paletteMix)) throw new TypeError('frame.palettes.mix must be finite.');
    updatePalette(palettes.from, palettes.to);

    let light = frame.lightDirection;
    if (!light && frame.light) light = frame.light.direction || frame.light;
    if (!light) light = DEFAULT_LIGHT;
    let lightX = light[0];
    let lightY = light[1];
    let lightZ = light[2];
    let lightLength = Math.hypot(lightX, lightY, lightZ);
    if (!Number.isFinite(lightLength) || !(lightLength > 1e-12)) {
      throw new TypeError('frame light direction must be a finite, non-zero xyz vector.');
    }
    lightLength = 1 / lightLength;
    lightX *= lightLength;
    lightY *= lightLength;
    lightZ *= lightLength;
    const lightSettings = frame.light && !Array.isArray(frame.light) ? frame.light : null;
    const frameAmbient = lightSettings?.ambient ?? ambient;
    const frameDiffuse = lightSettings?.diffuse ?? lightSettings?.direct ?? diffuse;
    if (
      !Number.isFinite(frameAmbient)
      || frameAmbient < 0
      || frameAmbient > 2
      || !Number.isFinite(frameDiffuse)
      || frameDiffuse < 0
      || frameDiffuse > 2
    ) {
      throw new RangeError('frame.light ambient and diffuse/direct must be finite values in [0, 2].');
    }

    const fogStart = fog.start;
    const fogEnd = fog.end;
    if (!Number.isFinite(fogStart) || !Number.isFinite(fogEnd) || fogStart < 0 || fogEnd <= fogStart) {
      throw new RangeError('frame.fog requires finite distances with 0 <= start < end.');
    }
    const fogBytes = readFogColor(fog.color);
    const fogR = fogBytes[0] / 255;
    const fogG = fogBytes[1] / 255;
    const fogB = fogBytes[2] / 255;
    const effects = resolveEffects(quality ? quality.effects : null);

    orbitEyeZUp(eye, camera.target, yaw, pitch, distance);
    mat4LookAt(viewMatrix, eye, camera.target, Z_UP);

    const centerDx = eye[0] - boundsCenter[0];
    const centerDy = eye[1] - boundsCenter[1];
    const centerDz = eye[2] - boundsCenter[2];
    const centerDistance = Math.hypot(centerDx, centerDy, centerDz);
    let near = fixedNear || Math.max(minimumNear, centerDistance - boundsRadius * nearPadding);
    let far = fixedFar || Math.max(near + 1, centerDistance + boundsRadius * farPadding, fogEnd * 1.05);
    if (fixedFar && far <= near) {
      throw new RangeError('The active camera requires a near plane smaller than options.far.');
    }
    if (!(near > 0)) near = minimumNear;

    const drawingWidth = Math.max(1, gl.drawingBufferWidth);
    const drawingHeight = Math.max(1, gl.drawingBufferHeight);
    mat4Perspective(projectionMatrix, fovY, drawingWidth / drawingHeight, near, far);
    mat4Multiply(viewProjectionMatrix, projectionMatrix, viewMatrix);

    gl.useProgram(resources.program);
    gl.bindVertexArray(resources.vao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, resources.paletteTexture);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, resources.materialFlagsTexture);

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    if (sceneCullEnabled) {
      gl.enable(gl.CULL_FACE);
      gl.cullFace(gl.BACK);
      gl.frontFace(frontFaceIsCCW ? gl.CCW : gl.CW);
    } else {
      gl.disable(gl.CULL_FACE);
    }

    const uniforms = resources.uniforms;
    gl.uniformMatrix4fv(uniforms.viewProjection, false, viewProjectionMatrix);
    gl.uniform3f(uniforms.cameraPosition, eye[0], eye[1], eye[2]);

    const clampedMix = clamp(paletteMix, 0, 1);
    if (uniformCache.paletteMix !== clampedMix) {
      gl.uniform1f(uniforms.paletteMix, clampedMix);
      uniformCache.paletteMix = clampedMix;
    }
    if (
      uniformCache.lightX !== lightX ||
      uniformCache.lightY !== lightY ||
      uniformCache.lightZ !== lightZ
    ) {
      gl.uniform3f(uniforms.lightDirection, lightX, lightY, lightZ);
      uniformCache.lightX = lightX;
      uniformCache.lightY = lightY;
      uniformCache.lightZ = lightZ;
    }
    if (uniformCache.ambient !== frameAmbient) {
      gl.uniform1f(uniforms.ambient, frameAmbient);
      uniformCache.ambient = frameAmbient;
    }
    if (uniformCache.diffuse !== frameDiffuse) {
      gl.uniform1f(uniforms.diffuse, frameDiffuse);
      uniformCache.diffuse = frameDiffuse;
    }
    if (uniformCache.fogR !== fogR || uniformCache.fogG !== fogG || uniformCache.fogB !== fogB) {
      gl.uniform3f(uniforms.fogColor, fogR, fogG, fogB);
      uniformCache.fogR = fogR;
      uniformCache.fogG = fogG;
      uniformCache.fogB = fogB;
    }
    if (uniformCache.fogStart !== fogStart || uniformCache.fogEnd !== fogEnd) {
      gl.uniform2f(uniforms.fogRange, fogStart, fogEnd);
      uniformCache.fogStart = fogStart;
      uniformCache.fogEnd = fogEnd;
    }
    if (uniformCache.effects !== effects) {
      gl.uniform1i(uniforms.effects, effects);
      uniformCache.effects = effects;
    }

    if (
      uniformCache.clearR !== fogR ||
      uniformCache.clearG !== fogG ||
      uniformCache.clearB !== fogB
    ) {
      gl.clearColor(fogR, fogG, fogB, clearAlpha);
      uniformCache.clearR = fogR;
      uniformCache.clearG = fogG;
      uniformCache.clearB = fogB;
    }
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    if (opaqueIndexCount > 0) {
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, resources.indexBuffer);
      gl.drawElements(gl.TRIANGLES, opaqueIndexCount, gl.UNSIGNED_INT, 0);
      metrics.drawCalls += 1;
      metrics.trianglesDrawn += opaqueIndexCount / 3;
    }
    if (translucentIndexCount > 0) {
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, resources.translucentIndexBuffer);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      gl.drawElements(gl.TRIANGLES, translucentIndexCount, gl.UNSIGNED_INT, 0);
      metrics.drawCalls += 1;
      metrics.trianglesDrawn += translucentIndexCount / 3;
      gl.depthMask(true);
      gl.disable(gl.BLEND);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, resources.indexBuffer);
    }

    const elapsed = nowMilliseconds() - started;
    metrics.frames += 1;
    metrics.cpuLastRenderMs = elapsed;
    metrics.cpuTotalRenderMs += elapsed;
    metrics.cpuAverageRenderMs = metrics.cpuTotalRenderMs / metrics.frames;
    if (elapsed > metrics.cpuMaximumRenderMs) metrics.cpuMaximumRenderMs = elapsed;
    metrics.lastNear = near;
    metrics.lastFar = far;
    return true;
  }

  function reportError(error) {
    metrics.lastError = `${error.name || 'Error'}: ${error.message || error}`;
    if (errorCallback) {
      try {
        errorCallback(error);
      } catch (_) {
        // An application error callback must not corrupt renderer restoration.
      }
    }
  }

  function handleContextLost(event) {
    if (disposed) return;
    if (event && typeof event.preventDefault === 'function') event.preventDefault();
    contextLost = true;
    resources = null;
    lastPaletteHash = -1;
    metrics.status = 'context-lost';
    metrics.contextLost = true;
    metrics.contextLosses += 1;
    if (lostCallback) {
      try {
        lostCallback(event);
      } catch (_) {
        // The renderer remains restorable even if the application callback fails.
      }
    }
  }

  function handleContextRestored(event) {
    if (disposed) return;
    const started = nowMilliseconds();
    contextLost = false;
    metrics.contextLost = false;
    try {
      capabilities = collectCapabilities(gl, hasContextEvents);
      contextAttributes = getContextAttributesSnapshot(gl);
      resources = makeResources();
      configureFixedState();
      resetUniformCache();
      lastPaletteHash = -1;
      if (retainedMesh) {
        uploadMesh(retainedMesh, retainedOpaqueIndices, retainedTranslucentIndices);
        metrics.sceneUploads += 1;
        metrics.sceneUploadBytes += metrics.bufferBytes;
      }
      applyDrawingBuffer(true);
      metrics.contextRestores += 1;
      metrics.status = 'ready';
      metrics.lastError = null;
      metrics.cpuInitializationMs += nowMilliseconds() - started;
      if (restoredCallback) {
        try {
          restoredCallback(event);
        } catch (_) {
          // Application callbacks do not affect a successful restoration.
        }
      }
    } catch (error) {
      if (resources) deleteResources(resources);
      resources = null;
      metrics.status = 'restore-failed';
      metrics.restoreFailures += 1;
      reportError(error);
    }
  }

  function getStats() {
    const scene = Object.freeze({
      vertices: metrics.vertexCount,
      indices: metrics.indexCount,
      opaqueIndices: metrics.opaqueIndexCount,
      translucentIndices: metrics.translucentIndexCount,
      triangles: metrics.triangleCount,
      degenerateTriangles: metrics.degenerateTriangles,
      materials: metrics.materialCount,
      maximumMaterialId: metrics.maximumMaterialId,
      bufferBytes: metrics.bufferBytes,
      bounds: Object.freeze({
        center: Object.freeze([boundsCenter[0], boundsCenter[1], boundsCenter[2]]),
        radius: metrics.boundsRadius,
      }),
      culling: Object.freeze({
        requested: cullRequested,
        safe: metrics.cullSafe,
        enabled: metrics.cullEnabled,
        orientationConsistency: metrics.cullConsistency,
        orientationCoverage: metrics.cullCoverage,
        frontFace: metrics.frontFace,
      }),
    });
    const viewport = Object.freeze({
      width: metrics.logicalWidth,
      height: metrics.logicalHeight,
      requestedDpr: metrics.requestedDpr,
      effectiveDpr: metrics.effectiveDpr,
      renderScale: metrics.renderScale,
      drawingBufferWidth: metrics.pixelWidth,
      drawingBufferHeight: metrics.pixelHeight,
    });
    const cpu = Object.freeze({
      initializationMs: metrics.cpuInitializationMs,
      validationMs: metrics.cpuValidationMs,
      sceneUploadMs: metrics.cpuSceneUploadMs,
      resizeMs: metrics.cpuResizeMs,
      lastRenderMs: metrics.cpuLastRenderMs,
      averageRenderMs: metrics.cpuAverageRenderMs,
      maximumRenderMs: metrics.cpuMaximumRenderMs,
      totalRenderMs: metrics.cpuTotalRenderMs,
    });
    const totals = Object.freeze({
      frames: metrics.frames,
      skippedFrames: metrics.skippedFrames,
      drawCalls: metrics.drawCalls,
      trianglesDrawn: metrics.trianglesDrawn,
      sceneUploads: metrics.sceneUploads,
      sceneUploadBytes: metrics.sceneUploadBytes,
      paletteUploads: metrics.paletteUploads,
      paletteUploadBytes: metrics.paletteUploadBytes,
      resizes: metrics.resizes,
      contextLosses: metrics.contextLosses,
      contextRestores: metrics.contextRestores,
      restoreFailures: metrics.restoreFailures,
    });

    return Object.freeze({
      renderer: 'WebGL2',
      status: metrics.status,
      disposed,
      contextLost: metrics.contextLost,
      lastError: metrics.lastError,
      clipping: Object.freeze({ near: metrics.lastNear, far: metrics.lastFar, fovY }),
      scene,
      viewport,
      cpu,
      totals,
      requestedContextAttributes,
      contextAttributes,
      capabilities,
    });
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    if (hasContextEvents) {
      canvas.removeEventListener('webglcontextlost', handleContextLost, false);
      canvas.removeEventListener('webglcontextrestored', handleContextRestored, false);
    }
    if (resources) deleteResources(resources);
    resources = null;
    retainedMesh = null;
    retainedOpaqueIndices = null;
    retainedTranslucentIndices = null;
    indexCount = 0;
    opaqueIndexCount = 0;
    translucentIndexCount = 0;
    metrics.status = 'disposed';
  }

  try {
    resources = makeResources();
    configureFixedState();
    applyDrawingBuffer(true);
  } catch (error) {
    if (resources) deleteResources(resources);
    resources = null;
    throw error;
  }

  if (hasContextEvents) {
    canvas.addEventListener('webglcontextlost', handleContextLost, false);
    canvas.addEventListener('webglcontextrestored', handleContextRestored, false);
  }

  metrics.status = 'ready';
  metrics.cpuInitializationMs = nowMilliseconds() - initializationStarted;
  api = Object.freeze({
    renderer: 'WebGL2',
    setScene,
    resize,
    render,
    getStats,
    dispose,
  });
  return api;
}

export default createWebGLRenderer;
