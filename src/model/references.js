function deepFreeze(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}

export const REFERENCE_FILE = 'wyndham-court-3d.html';
export const MODEL_UNITS = 'metres (stylized reference scale)';

export const BUILDING_FACTS = deepFreeze({
  name: 'Wyndham Court',
  location: 'Southampton',
  architects: 'Lyons Israel Ellis',
  completed: '1966–69',
  listing: 'Grade II',
  homes: 184,
  note: 'Stylized architectural interpretation, not a measured survey.',
});

export const BASE_Z = 0.82;
export const FLOOR_HEIGHT = 0.67;
export const MAIN_ROOF_Z = BASE_Z + 6 * FLOOR_HEIGHT;

export const WINGS = deepFreeze([
  {
    name: 'north',
    x1: -8.10,
    x2: 8.10,
    y1: -5.05,
    y2: -2.45,
    floors: 6,
  },
  {
    name: 'east',
    x1: 5.72,
    x2: 8.10,
    y1: -2.45,
    y2: 6.25,
    bodyY2: 4.55,
    floors: 7,
  },
  {
    name: 'west',
    x1: -8.10,
    x2: -5.72,
    y1: -2.45,
    y2: 3.30,
    floors: 6,
  },
]);

export const PROW = deepFreeze({
  footprint: [
    [5.72, 4.55],
    [8.10, 4.55],
    [8.10, 5.73],
    [7.56, 6.25],
    [5.72, 6.25],
  ],
  floorPlate: [
    [5.42, 4.32],
    [8.43, 4.32],
    [8.43, 5.91],
    [7.84, 6.55],
    [5.42, 6.55],
  ],
  floors: 7,
});

export const SITE = deepFreeze({
  minimum: [-17, -15, -0.24],
  maximum: [17, 15, 0],
  pavingMinimum: [-16, -14],
  pavingMaximum: [16, 14],
});

export const SEMANTIC_GROUPS = Object.freeze([
  'ground',
  'paving',
  'massing',
  'facades',
  'prow',
  'pilotis',
  'roof-cores',
  'galleries',
  'balconies',
  'terraces-ramps',
  'dogleg-stair',
  'shopfronts',
  'railings',
  'pipes',
  'planters',
  'trees',
]);

/**
 * LOD increases with detail. LOD 0 preserves the silhouette and every major
 * semantic feature; LOD 3 carries the full facade and landscape rhythm.
 */
export const LOD_CONFIGS = deepFreeze([
  {
    level: 0,
    name: 'massing',
    facadeBay: 3.25,
    shopBay: 3.20,
    pavingModule: 4.80,
    stairSteps: 5,
    cylinderSegments: 4,
    treeSegments: 5,
    treeRings: 2,
    treeClusters: 1,
    railingSpacing: 1.20,
    shrubCount: 2,
    windowFrames: false,
    slabFascia: false,
    galleryPosts: false,
    constructionJoints: false,
    tieHoles: false,
    pierCaps: false,
    pipeElbows: false,
    treeBranches: false,
    alternatePavers: false,
  },
  {
    level: 1,
    name: 'coarse',
    facadeBay: 2.15,
    shopBay: 2.20,
    pavingModule: 2.40,
    stairSteps: 7,
    cylinderSegments: 5,
    treeSegments: 6,
    treeRings: 3,
    treeClusters: 3,
    railingSpacing: 0.78,
    shrubCount: 3,
    windowFrames: false,
    slabFascia: true,
    galleryPosts: true,
    constructionJoints: false,
    tieHoles: false,
    pierCaps: false,
    pipeElbows: false,
    treeBranches: true,
    alternatePavers: true,
  },
  {
    level: 2,
    name: 'balanced',
    facadeBay: 1.30,
    shopBay: 1.62,
    pavingModule: 1.20,
    stairSteps: 9,
    cylinderSegments: 7,
    treeSegments: 8,
    treeRings: 4,
    treeClusters: 5,
    railingSpacing: 0.48,
    shrubCount: 4,
    windowFrames: true,
    slabFascia: true,
    galleryPosts: true,
    constructionJoints: true,
    tieHoles: false,
    pierCaps: true,
    pipeElbows: true,
    treeBranches: true,
    alternatePavers: true,
  },
  {
    level: 3,
    name: 'fine',
    facadeBay: 0.93,
    shopBay: 1.42,
    pavingModule: 1.20,
    stairSteps: 9,
    cylinderSegments: 10,
    treeSegments: 10,
    treeRings: 5,
    treeClusters: 5,
    railingSpacing: 0.30,
    shrubCount: 4,
    windowFrames: true,
    slabFascia: true,
    galleryPosts: true,
    constructionJoints: true,
    tieHoles: true,
    pierCaps: true,
    pipeElbows: true,
    treeBranches: true,
    alternatePavers: true,
  },
]);

export const DEFAULT_LOD = 2;
export const MIN_LOD = 0;
export const MAX_LOD = LOD_CONFIGS.length - 1;
export const MAX_LOD3_TRIANGLES = 60_000;

export function resolveLod(lod = DEFAULT_LOD) {
  if (!Number.isInteger(lod) || lod < MIN_LOD || lod > MAX_LOD) {
    throw new RangeError(`lod must be an integer from ${MIN_LOD} through ${MAX_LOD}.`);
  }
  return LOD_CONFIGS[lod];
}

export const references = deepFreeze({
  source: REFERENCE_FILE,
  units: MODEL_UNITS,
  facts: BUILDING_FACTS,
  baseZ: BASE_Z,
  floorHeight: FLOOR_HEIGHT,
  mainRoofZ: MAIN_ROOF_Z,
  wings: WINGS,
  prow: PROW,
  site: SITE,
});
