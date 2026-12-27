const clampByte = value => Math.max(0, Math.min(255, Math.round(value)));

function hexToRgb(hex) {
  const value = hex.replace('#', '');
  return [
    Number.parseInt(value.slice(0, 2), 16),
    Number.parseInt(value.slice(2, 4), 16),
    Number.parseInt(value.slice(4, 6), 16),
  ];
}

function rgbToHex(rgb) {
  return `#${rgb.map(value => clampByte(value).toString(16).padStart(2, '0')).join('')}`;
}

function blendHex(from, to, amount) {
  const a = hexToRgb(from);
  const b = hexToRgb(to);
  return rgbToHex(a.map((value, index) => value + (b[index] - value) * amount));
}

function normalizedDirection(direction) {
  const length = Math.hypot(...direction);
  return Object.freeze(direction.map(component => component / length));
}

function deepFreeze(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}

/**
 * Stable integer IDs used by the materialIds vertex attribute.
 * Keep these values append-only so serialized meshes remain compatible.
 */
export const MATERIAL_IDS = Object.freeze({
  concrete: 0,
  edge: 1,
  support: 2,
  dark: 3,
  recess: 4,
  window: 5,
  windowLit: 6,
  frame: 7,
  seam: 8,
  tie: 9,
  stain: 10,
  ground: 11,
  paver: 12,
  paverAlt: 13,
  brick: 14,
  wood: 15,
  woodLine: 16,
  soil: 17,
  railing: 18,
  shop: 19,
  blueDoor: 20,
  redDoor: 21,
  foliage: 22,
  pipe: 23,
  shadow: 24,
});

export const MATERIAL_NAMES = Object.freeze(
  Object.entries(MATERIAL_IDS)
    .sort((left, right) => left[1] - right[1])
    .map(([name]) => name),
);

const materialOpacity = Object.freeze({
  window: 0.98,
  windowLit: 0.98,
  shop: 0.98,
  foliage: 0.92,
  stain: 0.48,
  shadow: 0.28,
});

export const MATERIALS = Object.freeze(MATERIAL_NAMES.map((name, id) => Object.freeze({
  id,
  name,
  opacity: materialOpacity[name] ?? 1,
  doubleSided: name === 'stain' || name === 'shadow',
})));

const sourcePalettes = {
  day: {
    top: '#9EB9CE',
    mid: '#C8D6DC',
    bottom: '#D8E0E2',
    fog: '#C4D0D2',
    concrete: '#C4C7C1',
    shadow: '#4F5B64',
    glass: '#536B77',
    dark: '#293741',
    frame: '#DDE1DE',
    ground: '#A4AEAD',
    brick: '#716E69',
    wood: '#494038',
    light: '#E8D3A0',
    foliage: '#526560',
    railing: '#3A454B',
    soil: '#4B5049',
    blueDoor: '#526F7D',
    redDoor: '#765B5A',
    fogStart: 17,
    fogEnd: 37,
  },
  dusk: {
    top: '#344B67',
    mid: '#778495',
    bottom: '#C3B6AC',
    fog: '#B8B8B3',
    concrete: '#B8B8B2',
    shadow: '#46515D',
    glass: '#3D515E',
    dark: '#26333F',
    frame: '#D1D3D0',
    ground: '#747E80',
    brick: '#625E5A',
    wood: '#3D3836',
    light: '#E5B982',
    foliage: '#435153',
    railing: '#313B48',
    soil: '#4B5049',
    blueDoor: '#526F7D',
    redDoor: '#765B5A',
    fogStart: 16,
    fogEnd: 35,
  },
  night: {
    top: '#101A2D',
    mid: '#253346',
    bottom: '#334052',
    fog: '#56616D',
    concrete: '#899295',
    shadow: '#252F3B',
    glass: '#1E2C39',
    dark: '#172430',
    frame: '#AEB8BA',
    ground: '#4D5962',
    brick: '#41484D',
    wood: '#302F32',
    light: '#E8D3A0',
    foliage: '#303D45',
    railing: '#65737E',
    soil: '#30383B',
    blueDoor: '#526F7D',
    redDoor: '#765B5A',
    fogStart: 14,
    fogEnd: 31,
  },
};

function materialColors(source) {
  return {
    concrete: source.concrete,
    edge: blendHex(source.concrete, source.shadow, 0.32),
    support: blendHex(source.concrete, source.shadow, 0.58),
    dark: source.dark,
    recess: blendHex(source.dark, source.shadow, 0.12),
    window: source.glass,
    windowLit: source.light,
    frame: source.frame,
    seam: blendHex(source.concrete, source.shadow, 0.56),
    tie: blendHex(source.concrete, source.shadow, 0.47),
    stain: blendHex(source.concrete, source.shadow, 0.34),
    ground: source.ground,
    paver: blendHex(source.ground, source.shadow, 0.38),
    paverAlt: blendHex(source.ground, source.concrete, 0.22),
    brick: source.brick,
    wood: source.wood,
    woodLine: blendHex(source.wood, source.frame, 0.38),
    soil: source.soil,
    railing: source.railing,
    shop: blendHex(source.glass, source.dark, 0.58),
    blueDoor: source.blueDoor,
    redDoor: source.redDoor,
    foliage: source.foliage,
    pipe: blendHex(source.frame, source.concrete, 0.24),
    shadow: source.shadow,
  };
}

function makePalette(name, source) {
  const colors = materialColors(source);
  const rgba = MATERIAL_NAMES.map(materialName => {
    const [red, green, blue] = hexToRgb(colors[materialName]);
    return Object.freeze([
      red / 255,
      green / 255,
      blue / 255,
      materialOpacity[materialName] ?? 1,
    ]);
  });

  return deepFreeze({
    name,
    ...source,
    sky: {
      top: source.top,
      mid: source.mid,
      bottom: source.bottom,
    },
    materialColors: colors,
    colors: rgba,
  });
}

export const PALETTES = deepFreeze(Object.fromEntries(
  Object.entries(sourcePalettes).map(([name, source]) => [name, makePalette(name, source)]),
));

export const LIGHTS = deepFreeze({
  day: {
    direction: normalizedDirection([0.56, 0.43, 0.71]),
    color: '#FFFDF5',
    ambient: 0.20,
    diffuse: 0.98,
    direct: 0.98,
  },
  dusk: {
    direction: normalizedDirection([0.38, 0.22, 0.90]),
    color: '#F0D6BC',
    ambient: 0.20,
    diffuse: 0.76,
    direct: 0.76,
  },
  night: {
    direction: normalizedDirection([0.48, 0.30, 0.82]),
    color: '#B8C9DF',
    ambient: 0.32,
    diffuse: 0.62,
    direct: 0.62,
  },
});

export function getMaterialId(name) {
  const id = MATERIAL_IDS[name];
  if (!Number.isInteger(id)) throw new RangeError(`Unknown material: ${name}`);
  return id;
}

export function getPalette(name = 'day') {
  const palette = PALETTES[name];
  if (!palette) throw new RangeError(`Unknown palette: ${name}`);
  return palette;
}

export const ENVIRONMENT_NAMES = Object.freeze(Object.keys(PALETTES));
export const MATERIAL_COUNT = MATERIAL_NAMES.length;
export const MATERIAL_ID = MATERIAL_IDS;

// Lower-case aliases are convenient for consumers that treat these as data.
export const materialIds = MATERIAL_IDS;
export const palettes = PALETTES;
export const lights = LIGHTS;
