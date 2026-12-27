import {
  LIGHTS,
  MATERIAL_IDS,
  PALETTES,
} from './materials.js';
import { MeshBuilder } from './mesh-builder.js';
import {
  addBox,
  addCylinder,
  addCylinderBetween,
  addEllipsoid,
  addExtrudedProfileX,
  addPlaneX,
  addPlaneY,
  addPlaneZ,
  addPrism,
  addStairRun,
} from './primitives.js';
import {
  BASE_Z,
  BUILDING_FACTS,
  DEFAULT_LOD,
  FLOOR_HEIGHT,
  MAIN_ROOF_Z,
  MAX_LOD3_TRIANGLES,
  MODEL_UNITS,
  PROW,
  SEMANTIC_GROUPS,
  SITE,
  WINGS,
  resolveLod,
} from './references.js';

export {
  ENVIRONMENT_NAMES,
  LIGHTS,
  MATERIAL_COUNT,
  MATERIAL_ID,
  MATERIAL_IDS,
  MATERIAL_NAMES,
  MATERIALS,
  PALETTES,
  lights,
  materialIds,
  palettes,
} from './materials.js';
export {
  BUILDING_FACTS,
  DEFAULT_LOD,
  LOD_CONFIGS,
  MAX_LOD3_TRIANGLES,
  SEMANTIC_GROUPS,
} from './references.js';

const M = MATERIAL_IDS;
const EPSILON = 1e-7;

function floorBase(level) {
  return BASE_Z + level * FLOOR_HEIGHT;
}

function evenlySpaced(start, end, targetSpacing) {
  const length = Math.abs(end - start);
  const divisions = Math.max(1, Math.ceil(length / targetSpacing));
  return Array.from(
    { length: divisions + 1 },
    (_, index) => start + (end - start) * index / divisions,
  );
}

function subdivide(start, end, targetWidth) {
  const count = Math.max(1, Math.round(Math.abs(end - start) / targetWidth));
  const width = (end - start) / count;
  return Array.from({ length: count }, (_, index) => [
    start + index * width,
    start + (index + 1) * width,
  ]);
}

function addFacadePlane(builder, axis, fixed, start, end, z1, z2, positive, materialId) {
  if (axis === 'y') {
    addPlaneY(builder, start, end, fixed, z1, z2, positive, materialId);
  } else {
    addPlaneX(builder, fixed, start, end, z1, z2, positive, materialId);
  }
}

function addFacadeMullion(builder, axis, fixed, position, z1, z2, materialId) {
  if (axis === 'y') {
    addBox(
      builder,
      [position - 0.014, fixed - 0.014, z1],
      [position + 0.014, fixed + 0.014, z2],
      materialId,
    );
  } else {
    addBox(
      builder,
      [fixed - 0.014, position - 0.014, z1],
      [fixed + 0.014, position + 0.014, z2],
      materialId,
    );
  }
}

function addFacadeBand(
  builder,
  config,
  axis,
  fixed,
  start,
  end,
  z,
  positive,
  level,
  seed,
) {
  const outward = fixed + (positive ? 0.022 : -0.022);
  const bays = subdivide(start, end, config.facadeBay);
  const windowBottom = z + 0.19;
  const windowTop = z + 0.48;

  bays.forEach(([bayStart, bayEnd], bayIndex) => {
    const bayWidth = bayEnd - bayStart;
    const paneStart = bayStart + bayWidth * 0.13;
    const paneEnd = bayEnd - bayWidth * 0.13;
    const lit = (seed * 17 + bayIndex * 7 + level * 13) % 37 === 0;
    addFacadePlane(
      builder,
      axis,
      outward,
      paneStart,
      paneEnd,
      windowBottom,
      windowTop,
      positive,
      lit ? M.windowLit : M.window,
    );

    if (config.windowFrames) {
      addFacadeMullion(
        builder,
        axis,
        outward + (positive ? 0.006 : -0.006),
        (paneStart + paneEnd) * 0.5,
        windowBottom,
        windowTop,
        M.frame,
      );
    }

    if (level === 1 || level === 3) {
      addFacadePlane(
        builder,
        axis,
        outward + (positive ? 0.004 : -0.004),
        paneStart - 0.06,
        paneEnd + 0.06,
        z + 0.055,
        z + 0.115,
        positive,
        M.edge,
      );
    }
  });

  if (config.constructionJoints) {
    addFacadePlane(
      builder,
      axis,
      outward + (positive ? 0.006 : -0.006),
      start,
      end,
      z + 0.505,
      z + 0.514,
      positive,
      M.seam,
    );
    for (let position = start + 1.9; position < end - 0.1; position += 2.35) {
      addFacadePlane(
        builder,
        axis,
        outward + (positive ? 0.007 : -0.007),
        position - 0.006,
        position + 0.006,
        z + 0.08,
        z + 0.50,
        positive,
        M.seam,
      );
    }
  }

  if (config.tieHoles) {
    const count = Math.max(1, Math.floor(Math.abs(end - start) / 2.7));
    for (let index = 1; index <= count; index += 1) {
      const position = start + (end - start) * index / (count + 1);
      addFacadePlane(
        builder,
        axis,
        outward + (positive ? 0.009 : -0.009),
        position - 0.026,
        position + 0.026,
        z + 0.455,
        z + 0.507,
        positive,
        M.tie,
      );
    }
  }
}

function buildGround(builder) {
  addBox(builder, SITE.minimum, SITE.maximum, M.ground);
  builder.polygon([
    [-9.0, -5.9, 0.012],
    [9.0, -5.9, 0.012],
    [10.0, 6.2, 0.012],
    [7.6, 8.0, 0.012],
    [-8.6, 5.4, 0.012],
  ], M.shadow);
}

function buildPaving(builder, config) {
  const [xMin, yMin] = SITE.pavingMinimum;
  const [xMax, yMax] = SITE.pavingMaximum;
  const module = config.pavingModule;
  const lineWidth = config.level >= 2 ? 0.009 : 0.014;

  for (let x = -15; x <= 15 + EPSILON; x += module) {
    addPlaneZ(builder, x - lineWidth, x + lineWidth, yMin, yMax, 0.008, true, M.paver);
  }
  for (let y = -13.8; y <= 13.8 + EPSILON; y += module) {
    addPlaneZ(builder, xMin, xMax, y - lineWidth, y + lineWidth, 0.009, true, M.paver);
  }

  if (config.alternatePavers) {
    const startX = -6.0;
    const startY = -5.0;
    const columns = Math.floor(12 / module);
    const rows = Math.floor(11 / module);
    for (let column = 0; column < columns; column += 1) {
      for (let row = 0; row < rows; row += 1) {
        if ((column + 2 * row) % 3 !== 0) continue;
        const x = startX + column * module;
        const y = startY + row * module;
        addPlaneZ(
          builder,
          x,
          x + module - 0.04,
          y,
          y + module - 0.04,
          0.004,
          true,
          M.paverAlt,
        );
      }
    }
  }
}

function effectiveWingBounds(wing) {
  return {
    x1: wing.x1,
    x2: wing.x2,
    y1: wing.y1,
    y2: wing.bodyY2 ?? wing.y2,
  };
}

function buildMassing(builder, config) {
  for (const wing of WINGS) {
    const { x1, x2, y1, y2 } = effectiveWingBounds(wing);
    addBox(builder, [x1, y1, BASE_Z - 0.12], [x2, y2, BASE_Z], M.edge);

    for (let level = 0; level < wing.floors; level += 1) {
      const z = floorBase(level);
      addBox(builder, [x1, y1, z], [x2, y2, z + FLOOR_HEIGHT - 0.13], M.concrete);
      addBox(
        builder,
        [x1 - 0.30, y1 - 0.30, z + FLOOR_HEIGHT - 0.22],
        [x2 + 0.30, y2 + 0.30, z + FLOOR_HEIGHT - 0.035],
        M.edge,
      );

      if (config.slabFascia) {
        addPlaneY(
          builder,
          x1 - 0.22,
          x2 + 0.22,
          y1 - 0.305,
          z + FLOOR_HEIGHT - 0.205,
          z + FLOOR_HEIGHT - 0.145,
          false,
          M.dark,
        );
      }
    }
  }
}

function buildFacades(builder, config) {
  WINGS.forEach((wing, wingIndex) => {
    const { x1, x2, y1, y2 } = effectiveWingBounds(wing);
    for (let level = 0; level < wing.floors; level += 1) {
      const z = floorBase(level);

      addFacadeBand(builder, config, 'y', y1 - 0.008, x1 + 0.10, x2 - 0.10, z, false, level, wingIndex + 11);
      if (wing.name !== 'east') {
        addFacadeBand(builder, config, 'y', y2 + 0.008, x1 + 0.10, x2 - 0.10, z, true, level, wingIndex + 1);
      }
      addFacadeBand(builder, config, 'x', x1 - 0.008, y1 + 0.08, y2 - 0.08, z, false, level, wingIndex + 31);
      addFacadeBand(builder, config, 'x', x2 + 0.008, y1 + 0.08, y2 - 0.08, z, true, level, wingIndex + 21);

      if (level === 2 || level === 4) {
        if (wing.name === 'north') {
          addPlaneY(builder, x1 + 0.12, x2 - 0.12, y2 + 0.014, z + 0.12, z + 0.47, true, M.recess);
        } else if (wing.name === 'east') {
          addPlaneX(builder, x1 - 0.014, y1 + 0.10, y2 - 0.10, z + 0.12, z + 0.47, false, M.recess);
        } else {
          addPlaneX(builder, x2 + 0.014, y1 + 0.10, y2 - 0.10, z + 0.12, z + 0.47, true, M.recess);
        }
      }
    }
  });
}

function addProwBevelWindow(builder, z, level) {
  const lower = z + 0.17;
  const upper = z + 0.45;
  const a = [8.10, 5.73, lower];
  const b = [7.56, 6.25, lower];
  const c = [7.56, 6.25, upper];
  const d = [8.10, 5.73, upper];
  const material = level % 6 === 0 ? M.windowLit : M.window;
  builder.quad(a, b, c, d, material);
}

function buildProw(builder, config) {
  for (let level = 0; level < PROW.floors; level += 1) {
    const z = floorBase(level);
    addPrism(builder, PROW.footprint, z, z + FLOOR_HEIGHT - 0.13, M.concrete);
    addPrism(
      builder,
      PROW.floorPlate,
      z + FLOOR_HEIGHT - 0.22,
      z + FLOOR_HEIGHT - 0.035,
      M.edge,
    );

    addFacadeBand(builder, config, 'y', 6.26, 5.88, 7.35, z, true, level, 44);
    addFacadeBand(builder, config, 'x', 8.11, 4.72, 5.62, z, true, level, 55);
    addProwBevelWindow(builder, z, level);

    if (level === 1 || level === 3) {
      addPlaneY(builder, 5.85, 7.88, 6.31, z + 0.10, z + 0.20, true, M.dark);
      addPlaneX(builder, 8.15, 4.72, 5.66, z + 0.10, z + 0.20, true, M.dark);
    }
  }
}

function addPier(builder, config, x1, y1, x2, y2) {
  addBox(builder, [x1, y1, 0.02], [x2, y2, BASE_Z - 0.05], M.support);
  if (config.pierCaps) {
    addBox(builder, [x1 - 0.035, y1 - 0.035, 0.02], [x2 + 0.035, y2 + 0.035, 0.095], M.edge);
    addBox(
      builder,
      [x1 - 0.045, y1 - 0.045, BASE_Z - 0.12],
      [x2 + 0.045, y2 + 0.045, BASE_Z - 0.045],
      M.edge,
    );
  }
}

function buildPilotis(builder, config) {
  for (let x = -7.55; x <= 7.55 + EPSILON; x += 2.05) {
    addPier(builder, config, x - 0.25, -4.91, x + 0.25, -4.55);
    addPier(builder, config, x - 0.25, -2.87, x + 0.25, -2.48);
  }
  for (let y = -1.85; y <= 5.70 + EPSILON; y += 1.85) {
    addPier(builder, config, 5.78, y - 0.25, 6.28, y + 0.25);
    addPier(builder, config, 7.53, y - 0.25, 8.03, y + 0.25);
  }
  addPier(builder, config, 7.88, 5.30, 8.42, 5.84);
  addPier(builder, config, 6.00, 5.71, 6.54, 6.25);
  for (let y = -1.60; y <= 2.90 + EPSILON; y += 1.80) {
    addPier(builder, config, -8.03, y - 0.25, -7.53, y + 0.25);
    addPier(builder, config, -6.27, y - 0.25, -5.77, y + 0.25);
  }
}

function buildRoofCores(builder, config) {
  const roof = MAIN_ROOF_Z;
  addBox(builder, [-7.90, -4.95, roof - 0.02], [7.95, -2.55, roof + 0.24], M.edge);
  addBox(builder, [5.90, -2.30, roof - 0.02], [7.95, 5.95, roof + 0.24], M.edge);
  addBox(builder, [5.88, 3.72, roof + 0.23], [7.72, 5.42, roof + 1.82], M.concrete);
  addBox(builder, [-6.45, -4.82, roof + 0.23], [-4.62, -2.92, roof + 1.72], M.concrete);

  addPlaneY(builder, 6.30, 7.25, 5.425, roof + 0.90, roof + 0.95, true, M.dark);
  addPlaneY(builder, -5.95, -5.10, -2.915, roof + 0.82, roof + 0.88, true, M.dark);

  if (config.constructionJoints) {
    for (const x of [6.45, 7.12]) {
      addPlaneY(builder, x - 0.008, x + 0.008, 5.425, roof + 0.30, roof + 1.70, true, M.seam);
    }
    for (const x of [-5.90, -5.35]) {
      addPlaneY(builder, x - 0.008, x + 0.008, -2.915, roof + 0.30, roof + 1.60, true, M.seam);
    }
  }

  const topBandBays = subdivide(-7.45, 7.40, config.facadeBay);
  for (const [start, end] of topBandBays) {
    const margin = Math.min(0.12, Math.abs(end - start) * 0.14);
    addPlaneY(builder, start + margin, end - margin, -2.48, roof + 0.035, roof + 0.19, true, M.window);
  }

  if (config.level >= 2) {
    addCylinder(builder, [6.30, 4.05], roof + 1.80, roof + 2.10, 0.08, config.cylinderSegments, M.pipe);
    addCylinder(builder, [-5.10, -3.35], roof + 1.70, roof + 1.96, 0.07, config.cylinderSegments, M.pipe);
  }
}

function buildGalleries(builder, config) {
  addBox(builder, [-5.15, -2.28, 3.05], [5.15, -1.98, 3.20], M.edge);
  addBox(builder, [-5.05, -2.25, 3.20], [5.05, -2.20, 3.28], M.dark);

  if (config.galleryPosts) {
    for (let x = -4.65; x <= 4.65 + EPSILON; x += 1.55) {
      addBox(builder, [x - 0.035, -2.25, 2.55], [x + 0.035, -2.18, 3.05], M.concrete);
    }
  } else {
    addBox(builder, [-4.70, -2.25, 2.55], [-4.58, -2.18, 3.05], M.concrete);
    addBox(builder, [4.58, -2.25, 2.55], [4.70, -2.18, 3.05], M.concrete);
  }

  for (const level of [2, 4]) {
    const z = floorBase(level);
    addBox(builder, [-7.90, -2.38, z + 0.07], [5.30, -2.12, z + 0.18], M.edge);
    addBox(builder, [5.50, -2.20, z + 0.07], [5.78, 4.20, z + 0.18], M.edge);
  }

  addPlaneZ(builder, 5.80, 8.00, -2.35, 4.48, 0.65, false, M.wood);
  if (config.level >= 2) {
    for (let y = -2.20; y < 4.42; y += 0.18) {
      addPlaneZ(builder, 5.80, 8.00, y, y + 0.018, 0.648, false, M.woodLine);
    }
  }
}

function buildBalconies(builder, config) {
  for (const level of [3, 5]) {
    const z = floorBase(level);
    addBox(builder, [-7.95, -5.42, z + 0.05], [7.95, -5.08, z + 0.23], M.edge);
    addBox(builder, [8.08, -2.28, z + 0.05], [8.42, 5.50, z + 0.23], M.edge);
    if (config.level >= 2) {
      addPlaneY(builder, -7.82, 7.82, -5.43, z + 0.10, z + 0.18, false, M.dark);
      addPlaneX(builder, 8.43, -2.14, 5.36, z + 0.10, z + 0.18, true, M.dark);
    }
  }
}

function buildTerracesAndRamps(builder, config) {
  addBox(builder, [5.15, 6.42, 0.02], [10.75, 8.38, 0.43], M.edge);
  addExtrudedProfileX(
    builder,
    8.72,
    10.22,
    [[8.28, 0.02], [12.30, 0.02], [12.30, 0.10], [8.28, 0.48]],
    M.edge,
  );
  if (config.level >= 1) {
    const parapetProfile = [[8.26, 0.02], [12.33, 0.02], [12.33, 0.32], [8.26, 0.70]];
    addExtrudedProfileX(builder, 8.60, 8.72, parapetProfile, M.edge);
    addExtrudedProfileX(builder, 10.22, 10.34, parapetProfile, M.edge);
    addBox(builder, [5.15, 8.24, 0.43], [8.72, 8.38, 0.70], M.edge);
    addBox(builder, [10.22, 8.24, 0.43], [10.75, 8.38, 0.70], M.edge);
  }
}

function buildDoglegStair(builder, config) {
  addStairRun(builder, {
    x1: -4.92,
    x2: -3.70,
    y1: 2.78,
    y2: -0.18,
    z1: 0.08,
    z2: 1.43,
    steps: config.stairSteps,
    materialId: M.edge,
    sideWalls: true,
  });
  addBox(builder, [-5.08, -0.78, 1.28], [-1.82, 0.38, 1.46], M.edge);
  addStairRun(builder, {
    x1: -3.12,
    x2: -1.90,
    y1: -0.68,
    y2: 2.12,
    z1: 1.46,
    z2: 2.82,
    steps: config.stairSteps,
    materialId: M.edge,
    sideWalls: true,
  });
  addBox(builder, [-3.25, 2.02, 2.66], [-1.78, 2.70, 2.84], M.edge);
  addBox(builder, [-5.74, 1.96, 2.65], [-5.48, 3.00, 2.84], M.edge);
  addBox(builder, [-5.56, 2.00, 2.65], [-3.08, 2.68, 2.84], M.edge);
  addBox(builder, [-5.46, 2.12, 0.04], [-5.26, 2.38, 2.66], M.support);
  addBox(builder, [-4.28, 2.12, 0.04], [-4.08, 2.38, 2.66], M.support);
  addPlaneY(builder, -4.55, -3.92, 1.53, 0.05, 0.50, true, M.recess);
}

function addShopFrameX(builder, x, y1, y2, config) {
  if (!config.windowFrames) return;
  const middle = (y1 + y2) * 0.5;
  addBox(builder, [x - 0.015, middle - 0.018, 0.11], [x + 0.015, middle + 0.018, 0.66], M.frame);
  addBox(builder, [x - 0.015, y1 + 0.04, 0.43], [x + 0.015, y2 - 0.04, 0.46], M.frame);
}

function addShopFrameY(builder, y, x1, x2, config) {
  if (!config.windowFrames) return;
  const middle = (x1 + x2) * 0.5;
  addBox(builder, [middle - 0.018, y - 0.015, 0.11], [middle + 0.018, y + 0.015, 0.66], M.frame);
  addBox(builder, [x1 + 0.04, y - 0.015, 0.43], [x2 - 0.04, y + 0.015, 0.46], M.frame);
}

function buildShopfronts(builder, config) {
  const eastBays = subdivide(-1.80, 5.40, config.shopBay);
  for (const [start, end] of eastBays) {
    addBox(builder, [8.10, start - 0.06, 0.04], [8.24, start + 0.06, 0.67], M.brick);
    addPlaneX(builder, 8.245, start + 0.08, end - 0.08, 0.12, 0.65, true, M.shop);
    addShopFrameX(builder, 8.255, start + 0.08, end - 0.08, config);
  }
  const eastEnd = eastBays.at(-1)[1];
  addBox(builder, [8.10, eastEnd - 0.06, 0.04], [8.24, eastEnd + 0.06, 0.67], M.brick);

  const northBays = subdivide(-7.80, 7.70, config.shopBay);
  for (const [start, end] of northBays) {
    addBox(builder, [start - 0.055, -5.04, 0.04], [start + 0.055, -4.84, 0.67], M.brick);
    addPlaneY(builder, start + 0.08, end - 0.08, -5.055, 0.12, 0.65, false, M.shop);
    addShopFrameY(builder, -5.06, start + 0.08, end - 0.08, config);
  }
  const northEnd = northBays.at(-1)[1];
  addBox(builder, [northEnd - 0.055, -5.04, 0.04], [northEnd + 0.055, -4.84, 0.67], M.brick);

  const courtBays = subdivide(-5.28, -0.05, config.shopBay);
  for (const [start, end] of courtBays) {
    addBox(builder, [start - 0.055, -2.50, 0.035], [start + 0.055, -2.37, 0.68], M.brick);
    addPlaneY(builder, start + 0.07, end - 0.07, -2.365, 0.12, 0.66, true, M.shop);
    addShopFrameY(builder, -2.36, start + 0.07, end - 0.07, config);
  }

  addPlaneX(builder, 8.265, 2.20, 2.72, 0.10, 0.76, true, M.blueDoor);
  addPlaneX(builder, 8.266, 3.00, 3.52, 0.10, 0.76, true, M.redDoor);
  addPlaneY(builder, -3.45, -2.95, -2.355, 0.10, 0.69, true, M.blueDoor);
}

function addRailingRun(builder, config, start, end, height = 0.52, midRail = false) {
  const horizontalLength = Math.hypot(end[0] - start[0], end[1] - start[1]);
  const positions = evenlySpaced(0, 1, config.railingSpacing / Math.max(horizontalLength, EPSILON));
  for (const amount of positions) {
    const base = [
      start[0] + (end[0] - start[0]) * amount,
      start[1] + (end[1] - start[1]) * amount,
      start[2] + (end[2] - start[2]) * amount,
    ];
    addCylinderBetween(
      builder,
      base,
      [base[0], base[1], base[2] + height],
      0.018,
      config.cylinderSegments,
      M.railing,
    );
  }
  addCylinderBetween(
    builder,
    [start[0], start[1], start[2] + height],
    [end[0], end[1], end[2] + height],
    0.026,
    config.cylinderSegments,
    M.railing,
  );
  if (midRail) {
    addCylinderBetween(
      builder,
      [start[0], start[1], start[2] + height * 0.52],
      [end[0], end[1], end[2] + height * 0.52],
      0.014,
      config.cylinderSegments,
      M.railing,
    );
  }
}

function buildRailings(builder, config) {
  addRailingRun(builder, config, [-5.02, -2.17, 3.20], [5.02, -2.17, 3.20], 0.48, config.level >= 2);

  addRailingRun(builder, config, [-5.04, -0.72, 1.46], [-1.86, -0.72, 1.46], 0.48, config.level >= 2);
  addRailingRun(builder, config, [-3.20, 2.66, 2.84], [-1.82, 2.66, 2.84], 0.66, config.level >= 2);
  addRailingRun(builder, config, [-5.50, 2.70, 2.84], [-3.10, 2.70, 2.84], 0.66, config.level >= 2);

  for (const x of [-5.04, -3.58]) {
    addRailingRun(builder, config, [x, 2.76, 0.08], [x, -0.16, 1.43], 0.40, config.level >= 2);
  }
  for (const x of [-3.24, -1.78]) {
    addRailingRun(builder, config, [x, -0.66, 1.46], [x, 2.10, 2.82], 0.40, config.level >= 2);
  }

  const grilleSpacing = config.level >= 2 ? 0.12 : 0.22;
  for (let x = -4.48; x <= -3.98 + EPSILON; x += grilleSpacing) {
    addCylinderBetween(
      builder,
      [x, 1.49, 0.06],
      [x, 1.49, 0.48],
      0.012,
      config.cylinderSegments,
      M.railing,
    );
  }
}

function buildPipes(builder, config) {
  for (const x of [-5.65, 0.15, 5.75]) {
    addCylinder(builder, [x, -5.11], 0.56, MAIN_ROOF_Z + 0.04, 0.035, config.cylinderSegments, M.pipe);
    if (config.pipeElbows) {
      addCylinderBetween(
        builder,
        [x, -5.11, 0.58],
        [x, -5.03, 0.50],
        0.035,
        config.cylinderSegments,
        M.pipe,
      );
    }
  }
  for (const x of [-5.42, 5.32]) {
    addCylinder(builder, [x, -2.45], 0.48, MAIN_ROOF_Z + 0.03, 0.035, config.cylinderSegments, M.pipe);
    if (config.pipeElbows) {
      addCylinderBetween(
        builder,
        [x, -2.45, 0.50],
        [x, -2.37, 0.43],
        0.035,
        config.cylinderSegments,
        M.pipe,
      );
    }
  }
}

function addSeatWall(builder, x1, x2, y1, y2) {
  addBox(builder, [x1, y1, 0.02], [x2, y2, 0.42], M.edge);
  addBox(builder, [x1 + 0.04, y1 + 0.035, 0.42], [x2 - 0.04, y2 - 0.035, 0.51], M.wood);
}

function buildPlanters(builder, config) {
  addBox(builder, [0.20, 1.04, 0.02], [3.02, 3.50, 0.43], M.edge);
  addBox(builder, [0.34, 1.18, 0.43], [2.88, 3.36, 0.49], M.soil);

  const shrubLocations = [
    [0.52, 1.36, 0.30],
    [2.43, 1.43, 0.34],
    [0.48, 3.02, 0.27],
    [2.51, 3.00, 0.31],
  ];
  for (const [x, y, size] of shrubLocations.slice(0, config.shrubCount)) {
    addEllipsoid(
      builder,
      [x, y, 0.63],
      [size, size * 0.72, 0.15],
      Math.max(4, config.treeSegments - 2),
      Math.max(2, config.treeRings - 1),
      M.foliage,
    );
  }

  addSeatWall(builder, -5.48, -2.38, 4.18, 4.60);
  addSeatWall(builder, 3.35, 5.48, -1.58, -1.12);
}

function buildTree(builder, config, cx, cy, height, radius) {
  addCylinder(
    builder,
    [cx, cy],
    0.02,
    height * 0.59,
    0.14,
    config.cylinderSegments,
    M.wood,
  );

  if (config.treeBranches) {
    const branchBase = [cx, cy, height * 0.47];
    const branches = [
      [cx - radius * 0.42, cy - radius * 0.07, height * 0.71],
      [cx + radius * 0.44, cy + radius * 0.08, height * 0.74],
      [cx + radius * 0.02, cy + radius * 0.39, height * 0.69],
    ];
    for (const end of branches) {
      addCylinderBetween(
        builder,
        branchBase,
        end,
        0.07,
        Math.max(4, config.cylinderSegments - 1),
        M.wood,
      );
    }
  }

  const clusters = [
    [0.02, 0.02, 0.78, 0.78],
    [-0.70, -0.10, 0.69, 0.48],
    [0.70, 0.10, 0.72, 0.49],
    [-0.10, -0.66, 0.73, 0.47],
    [0.08, 0.66, 0.71, 0.47],
  ];
  for (const [offsetX, offsetY, zScale, crownScale] of clusters.slice(0, config.treeClusters)) {
    addEllipsoid(
      builder,
      [cx + offsetX * radius, cy + offsetY * radius, height * zScale],
      [radius * crownScale, radius * crownScale * 0.82, height * 0.16],
      config.treeSegments,
      config.treeRings,
      M.foliage,
    );
  }
}

function buildTrees(builder, config) {
  buildTree(builder, config, 1.60, 2.27, 4.0, 1.25);
  buildTree(builder, config, -10.2, 3.8, 4.1, 1.45);
  buildTree(builder, config, 10.3, -5.2, 3.7, 1.30);
}

function addSemanticGroup(builder, name, callback) {
  builder.beginGroup(name, { semantic: name });
  callback();
  builder.endGroup();
}

/**
 * Builds a deterministic, z-up, flat-shaded mesh for LOD 0 through 3.
 * LOD increases with detail; LOD 3 is validated against a 60k-triangle cap.
 */
export function buildScene(lod = DEFAULT_LOD) {
  const config = resolveLod(lod);
  const builder = new MeshBuilder({ label: `Wyndham Court LOD ${config.level}` });

  addSemanticGroup(builder, 'ground', () => buildGround(builder));
  addSemanticGroup(builder, 'paving', () => buildPaving(builder, config));
  addSemanticGroup(builder, 'massing', () => buildMassing(builder, config));
  addSemanticGroup(builder, 'facades', () => buildFacades(builder, config));
  addSemanticGroup(builder, 'prow', () => buildProw(builder, config));
  addSemanticGroup(builder, 'pilotis', () => buildPilotis(builder, config));
  addSemanticGroup(builder, 'roof-cores', () => buildRoofCores(builder, config));
  addSemanticGroup(builder, 'galleries', () => buildGalleries(builder, config));
  addSemanticGroup(builder, 'balconies', () => buildBalconies(builder, config));
  addSemanticGroup(builder, 'terraces-ramps', () => buildTerracesAndRamps(builder, config));
  addSemanticGroup(builder, 'dogleg-stair', () => buildDoglegStair(builder, config));
  addSemanticGroup(builder, 'shopfronts', () => buildShopfronts(builder, config));
  addSemanticGroup(builder, 'railings', () => buildRailings(builder, config));
  addSemanticGroup(builder, 'pipes', () => buildPipes(builder, config));
  addSemanticGroup(builder, 'planters', () => buildPlanters(builder, config));
  addSemanticGroup(builder, 'trees', () => buildTrees(builder, config));

  return builder.finish({
    lod: config.level,
    lodName: config.name,
    units: MODEL_UNITS,
    reference: BUILDING_FACTS,
    semanticGroups: SEMANTIC_GROUPS,
    validation: {
      maxTriangles: config.level === 3 ? MAX_LOD3_TRIANGLES : Infinity,
      requireGroups: true,
    },
  });
}

export default buildScene;
