import {
  COMPOUNDS,
  WORLD_VEGETATION,
  createRng,
  getRiverCenterZ,
  getTerrainHeight,
} from '../data/islandLayout';

export type MaterialTag =
  | 'concrete'
  | 'concrete_dark'
  | 'corrugated_rust'
  | 'corrugated_slate'
  | 'corrugated_olive'
  | 'wood'
  | 'wood_dark'
  | 'steel'
  | 'steel_dark'
  | 'asphalt'
  | 'sandbag'
  | 'plaster_warm'
  | 'plaster_grey'
  | 'plaster_olive'
  | 'roof_slate'
  | 'roof_rust'
  | 'window_dark'
  | 'container_rust'
  | 'container_blue'
  | 'container_olive'
  | 'container_ochre'
  | 'barrel_red'
  | 'barrel_olive'
  | 'dirt_berm'
  | 'helipad'
  | 'beacon_red'
  | 'light_warm';

export type ColliderSurface = 'CONCRETE' | 'METAL' | 'WOOD' | 'ASPHALT' | 'SAND' | 'ROCK' | 'GRASS';

export interface WorldBoxPart {
  cx: number;
  cy: number;
  cz: number;
  sx: number; // full width (x)
  sy: number; // full height (y)
  sz: number; // full depth (z)
  rotY?: number;
  material: MaterialTag;
  collidable?: boolean;
  blocksCamera?: boolean;
  surface?: ColliderSurface;
  castShadow?: boolean;
  receiveShadow?: boolean;
  tag?: string;
}

export interface WorldRamp {
  /** Center X, Z of ramp in world space */
  cx: number;
  cz: number;
  /** Full width (perpendicular to slope axis) */
  width: number;
  /** Full horizontal run length along slope axis */
  length: number;
  /** Elevation at -localZ end */
  yStart: number;
  /** Elevation at +localZ end */
  yEnd: number;
  /** Rotation around Y in radians (0 = rises along +Z) */
  rotY: number;
  thickness: number;
  material: MaterialTag;
  surface: ColliderSurface;
}

export interface WorldCylinder {
  x: number;
  z: number;
  yBottom: number;
  yTop: number;
  radiusTop: number;
  radiusBottom: number;
  material: MaterialTag;
  collidable?: boolean;
  blocksCamera?: boolean;
  surface?: ColliderSurface;
  segments?: number;
}

export interface BoxCollider {
  cx: number;
  cy: number;
  cz: number;
  hx: number;
  hy: number;
  hz: number;
  rotY: number;
  cos: number;
  sin: number;
  blocksCamera: boolean;
  surface: ColliderSurface;
  walkableTop: boolean;
}

export interface CylinderCollider {
  x: number;
  z: number;
  yMin: number;
  yMax: number;
  radius: number;
  blocksCamera: boolean;
  surface: ColliderSurface;
}

export interface RockCollider {
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
}

export interface WorldData {
  boxes: WorldBoxPart[];
  ramps: WorldRamp[];
  cylinders: WorldCylinder[];
  boxColliders: BoxCollider[];
  cylinderColliders: CylinderCollider[];
  rockColliders: RockCollider[];
  beaconLights: Array<[number, number, number]>;
  radarPosition: [number, number, number];
  firingTargets: Array<[number, number, number]>;
  bridges: Array<{
    cx: number;
    cz: number;
    width: number;
    length: number;
    deckY: number;
    style: 'iron_truss' | 'west_girder';
  }>;
}

/** Local-to-world helper for rotated compound structures */
function toWorld(ox: number, oz: number, rotY: number, lx: number, lz: number): [number, number] {
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);
  return [ox + lx * c + lz * s, oz - lx * s + lz * c];
}

function buildWorldData(): WorldData {
  const boxes: WorldBoxPart[] = [];
  const ramps: WorldRamp[] = [];
  const cylinders: WorldCylinder[] = [];
  const beaconLights: Array<[number, number, number]> = [];
  const firingTargets: Array<[number, number, number]> = [];

  const addBox = (part: WorldBoxPart) => {
    boxes.push({
      rotY: 0,
      collidable: true,
      blocksCamera: true,
      castShadow: true,
      receiveShadow: true,
      surface: 'CONCRETE',
      ...part,
    });
  };

  /** Add a box defined in a compound/building's local coordinate frame */
  const addLocalBox = (
    ox: number,
    oy: number,
    oz: number,
    rotY: number,
    lx: number,
    ly: number,
    lz: number,
    sx: number,
    sy: number,
    sz: number,
    material: MaterialTag,
    opts: Partial<WorldBoxPart> = {},
  ) => {
    const [wx, wz] = toWorld(ox, oz, rotY, lx, lz);
    addBox({
      cx: wx,
      cy: oy + ly,
      cz: wz,
      sx,
      sy,
      sz,
      rotY: rotY + (opts.rotY ?? 0),
      material,
      ...opts,
    });
  };

  /**
   * Builds an enterable rectangular building with floor slab, 4 walls,
   * doorway opening(s), recessed dark window frames, and flat or pitched roof.
   */
  const addBuilding = (cfg: {
    x: number;
    z: number;
    floorY: number;
    rotY?: number;
    width: number;
    depth: number;
    wallH: number;
    wallThick?: number;
    wallMat: MaterialTag;
    roofMat: MaterialTag;
    floorMat?: MaterialTag;
    doorFront?: boolean; // +Z face
    doorBack?: boolean; // -Z face
    doorWidth?: number;
    doorHeight?: number;
    pitchedRoof?: boolean;
    windows?: boolean;
    foundationDepth?: number;
    overhang?: number;
  }) => {
    const {
      x,
      z,
      floorY,
      rotY = 0,
      width: W,
      depth: D,
      wallH: H,
      wallThick: T = 0.42,
      wallMat,
      roofMat,
      floorMat = 'concrete_dark',
      doorFront = true,
      doorBack = false,
      doorWidth = 2.8,
      doorHeight = 2.8,
      pitchedRoof = false,
      windows = true,
      foundationDepth = 2.4,
      overhang = 0.65,
    } = cfg;

    // Concrete foundation slab anchored deep into terrain so corners never float
    addLocalBox(x, floorY, z, rotY, 0, -foundationDepth * 0.5, 0, W + 0.3, foundationDepth, D + 0.3, floorMat, {
      surface: 'CONCRETE',
      castShadow: false,
      receiveShadow: true,
    });

    const addWallWithOptionalDoor = (localZ: number, hasDoor: boolean) => {
      if (!hasDoor) {
        addLocalBox(x, floorY, z, rotY, 0, H * 0.5, localZ, W, H, T, wallMat, {
          surface: wallMat.includes('wood') ? 'WOOD' : wallMat.includes('corrugated') ? 'METAL' : 'CONCRETE',
        });
        return;
      }
      const sideW = (W - doorWidth) * 0.5;
      if (sideW > 0.25) {
        addLocalBox(x, floorY, z, rotY, -(doorWidth * 0.5 + sideW * 0.5), H * 0.5, localZ, sideW, H, T, wallMat);
        addLocalBox(x, floorY, z, rotY, doorWidth * 0.5 + sideW * 0.5, H * 0.5, localZ, sideW, H, T, wallMat);
      }
      // Header lintel above doorway
      const lintelH = H - doorHeight;
      if (lintelH > 0.15) {
        addLocalBox(
          x,
          floorY,
          z,
          rotY,
          0,
          doorHeight + lintelH * 0.5,
          localZ,
          doorWidth + 0.1,
          lintelH,
          T,
          wallMat,
        );
      }
      // Door jamb trim frames
      const trimMat: MaterialTag = wallMat.includes('wood') ? 'wood_dark' : 'steel_dark';
      addLocalBox(x, floorY, z, rotY, -doorWidth * 0.5 - 0.08, doorHeight * 0.5, localZ, 0.18, doorHeight, T + 0.1, trimMat, {
        collidable: false,
        blocksCamera: false,
      });
      addLocalBox(x, floorY, z, rotY, doorWidth * 0.5 + 0.08, doorHeight * 0.5, localZ, 0.18, doorHeight, T + 0.1, trimMat, {
        collidable: false,
        blocksCamera: false,
      });
    };

    // Front (+Z) & Back (-Z) walls
    addWallWithOptionalDoor(D * 0.5 - T * 0.5, doorFront);
    addWallWithOptionalDoor(-D * 0.5 + T * 0.5, doorBack);

    // Side walls (-X and +X)
    const innerD = D - T * 2;
    addLocalBox(x, floorY, z, rotY, -W * 0.5 + T * 0.5, H * 0.5, 0, T, H, innerD, wallMat);
    addLocalBox(x, floorY, z, rotY, W * 0.5 - T * 0.5, H * 0.5, 0, T, H, innerD, wallMat);

    // Exterior corner pilasters for architectural realism
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        addLocalBox(
          x,
          floorY,
          z,
          rotY,
          sx * (W * 0.5 - 0.12),
          H * 0.5,
          sz * (D * 0.5 - 0.12),
          0.54,
          H + 0.05,
          0.54,
          'concrete_dark',
          { collidable: false, blocksCamera: false },
        );
      }
    }

    // Recessed exterior window details + sills
    if (windows) {
      const winCount = Math.max(1, Math.floor((D - 3.5) / 4.2));
      for (let i = 0; i < winCount; i++) {
        const lz = winCount === 1 ? 0 : -D * 0.28 + (i / (winCount - 1)) * (D * 0.56);
        for (const side of [-1, 1]) {
          addLocalBox(
            x,
            floorY,
            z,
            rotY,
            side * (W * 0.5 + 0.03),
            Math.min(H - 1.0, 2.05),
            lz,
            0.12,
            1.15,
            1.65,
            'window_dark',
            { collidable: false, blocksCamera: false, castShadow: false },
          );
          addLocalBox(
            x,
            floorY,
            z,
            rotY,
            side * (W * 0.5 + 0.11),
            Math.min(H - 1.0, 2.05) - 0.62,
            lz,
            0.26,
            0.14,
            1.9,
            'concrete_dark',
            { collidable: false, blocksCamera: false },
          );
        }
      }
    }

    // Roof
    if (!pitchedRoof) {
      addLocalBox(x, floorY, z, rotY, 0, H + 0.22, 0, W + overhang * 2, 0.44, D + overhang * 2, roofMat, {
        surface: 'CONCRETE',
      });
      // Rooftop parapet trim
      const pH = 0.55;
      addLocalBox(x, floorY, z, rotY, 0, H + 0.44 + pH * 0.5, D * 0.5 + overhang - 0.18, W + overhang * 2, pH, 0.36, 'concrete_dark', {
        collidable: true,
        blocksCamera: true,
      });
      addLocalBox(x, floorY, z, rotY, 0, H + 0.44 + pH * 0.5, -D * 0.5 - overhang + 0.18, W + overhang * 2, pH, 0.36, 'concrete_dark', {
        collidable: true,
        blocksCamera: true,
      });
    } else {
      // Stepped-eave gabled roof approximation with crisp steel ridge beam
      const layers = 3;
      const ridgeH = Math.min(2.1, W * 0.18);
      for (let i = 0; i < layers; i++) {
        const frac = i / layers;
        const lw = (W + overhang * 2) * (1 - frac * 0.62);
        const ly = H + 0.2 + frac * ridgeH;
        addLocalBox(x, floorY, z, rotY, 0, ly, 0, lw, 0.46, D + overhang * 2, roofMat, {
          surface: 'METAL',
        });
      }
      // Ceiling slab inside to block upward leaks
      addLocalBox(x, floorY, z, rotY, 0, H + 0.08, 0, W + 0.2, 0.2, D + 0.2, 'concrete_dark', {
        surface: 'CONCRETE',
        collidable: true,
        blocksCamera: true,
      });
      // Ridge ventilator strip
      addLocalBox(x, floorY, z, rotY, 0, H + ridgeH + 0.38, 0, 0.65, 0.38, D * 0.78, 'steel_dark', {
        collidable: false,
        blocksCamera: false,
      });
    }
  };

  /** Add a standard 20ft/40ft shipping container */
  const addContainer = (
    x: number,
    baseY: number,
    z: number,
    rotY: number,
    mat: MaterialTag,
    long = false,
  ) => {
    const sx = 2.6;
    const sy = 2.65;
    const sz = long ? 10.6 : 6.2;
    addBox({
      cx: x,
      cy: baseY + sy * 0.5,
      cz: z,
      sx,
      sy,
      sz,
      rotY,
      material: mat,
      surface: 'METAL',
    });
    // Corner cast trim strips
    addBox({
      cx: x,
      cy: baseY + sy + 0.04,
      cz: z,
      sx: sx + 0.08,
      sy: 0.1,
      sz: sz + 0.08,
      rotY,
      material: 'steel_dark',
      collidable: false,
      blocksCamera: false,
    });
  };

  /** Add military supply crate */
  const addCrate = (x: number, baseY: number, z: number, size = 1.25, rotY = 0) => {
    addBox({
      cx: x,
      cy: baseY + size * 0.5,
      cz: z,
      sx: size,
      sy: size,
      sz: size * 1.15,
      rotY,
      material: 'wood',
      surface: 'WOOD',
    });
  };

  /** Add stacked sandbag wall segment */
  const addSandbags = (x: number, baseY: number, z: number, length: number, rotY = 0) => {
    addBox({
      cx: x,
      cy: baseY + 0.58,
      cz: z,
      sx: length,
      sy: 1.16,
      sz: 0.78,
      rotY,
      material: 'sandbag',
      surface: 'SAND',
    });
    addBox({
      cx: x,
      cy: baseY + 1.22,
      cz: z,
      sx: length * 0.94,
      sy: 0.24,
      sz: 0.62,
      rotY,
      material: 'sandbag',
      surface: 'SAND',
      collidable: false,
      blocksCamera: false,
    });
  };

  /** Add fuel barrel */
  const addBarrel = (x: number, baseY: number, z: number, mat: MaterialTag = 'barrel_red') => {
    cylinders.push({
      x,
      z,
      yBottom: baseY,
      yTop: baseY + 0.98,
      radiusTop: 0.31,
      radiusBottom: 0.31,
      material: mat,
      collidable: true,
      blocksCamera: false,
      surface: 'METAL',
      segments: 12,
    });
  };

  /** Add concrete Jersey barrier */
  const addBarrier = (x: number, baseY: number, z: number, length = 3.2, rotY = 0) => {
    addBox({
      cx: x,
      cy: baseY + 0.52,
      cz: z,
      sx: length,
      sy: 1.04,
      sz: 0.68,
      rotY,
      material: 'concrete',
      surface: 'CONCRETE',
    });
  };

  /** Add industrial floodlight mast */
  const addLightPole = (x: number, baseY: number, z: number, height = 8.2) => {
    cylinders.push({
      x,
      z,
      yBottom: baseY,
      yTop: baseY + height,
      radiusTop: 0.1,
      radiusBottom: 0.16,
      material: 'steel_dark',
      collidable: true,
      blocksCamera: false,
      surface: 'METAL',
      segments: 8,
    });
    addBox({
      cx: x,
      cy: baseY + height + 0.08,
      cz: z,
      sx: 1.15,
      sy: 0.18,
      sz: 0.42,
      material: 'steel_dark',
      collidable: false,
      blocksCamera: false,
    });
    addBox({
      cx: x,
      cy: baseY + height - 0.04,
      cz: z,
      sx: 0.95,
      sy: 0.08,
      sz: 0.24,
      material: 'light_warm',
      collidable: false,
      blocksCamera: false,
      castShadow: false,
    });
  };

  // =========================================================================
  // 1. TWO BRIDGES WITH SMOOTH APPROACH RAMPS, TRUSSES & GUARDRAILS
  // =========================================================================
  const buildBridge = (
    cx: number,
    deckY: number,
    width: number,
    halfLen: number,
    style: 'iron_truss' | 'west_girder',
  ) => {
    const cz = getRiverCenterZ(cx);
    const length = halfLen * 2;

    // Main asphalt road deck
    addBox({
      cx,
      cy: deckY - 0.28,
      cz,
      sx: width,
      sy: 0.56,
      sz: length,
      material: 'asphalt',
      surface: 'ASPHALT',
      castShadow: true,
      receiveShadow: true,
    });

    // Concrete deck curbs along both sides
    for (const side of [-1, 1]) {
      const rx = cx + side * (width * 0.5 - 0.26);
      addBox({
        cx: rx,
        cy: deckY + 0.2,
        cz,
        sx: 0.52,
        sy: 0.4,
        sz: length,
        material: 'concrete',
        surface: 'CONCRETE',
      });
      // Safety guardrails (collidable so player doesn't accidentally slip off)
      addBox({
        cx: rx,
        cy: deckY + 1.02,
        cz,
        sx: 0.24,
        sy: 0.2,
        sz: length,
        material: 'steel_dark',
        surface: 'METAL',
      });
      addBox({
        cx: rx,
        cy: deckY + 0.68,
        cz,
        sx: 0.14,
        sy: 0.12,
        sz: length,
        material: 'steel',
        collidable: false,
        blocksCamera: false,
      });
      // Vertical rail posts
      const postCount = 9;
      for (let i = 0; i < postCount; i++) {
        const pz = cz - halfLen + 1.0 + (i / (postCount - 1)) * (length - 2.0);
        addBox({
          cx: rx,
          cy: deckY + 0.65,
          cz: pz,
          sx: 0.22,
          sy: 1.05,
          sz: 0.22,
          material: 'steel_dark',
          collidable: false,
          blocksCamera: false,
        });
      }
    }

    // Concrete river piers underneath
    for (const pzOff of [-halfLen * 0.62, -halfLen * 0.18, halfLen * 0.18, halfLen * 0.62]) {
      for (const pxOff of [-width * 0.34, width * 0.34]) {
        cylinders.push({
          x: cx + pxOff,
          z: cz + pzOff,
          yBottom: -3.2,
          yTop: deckY - 0.52,
          radiusTop: 0.68,
          radiusBottom: 0.85,
          material: 'concrete_dark',
          collidable: true,
          blocksCamera: true,
          surface: 'CONCRETE',
          segments: 10,
        });
      }
      // Crossbeam cap
      addBox({
        cx,
        cy: deckY - 0.72,
        cz: cz + pzOff,
        sx: width * 0.88,
        sy: 0.48,
        sz: 1.05,
        material: 'concrete_dark',
        collidable: false,
        blocksCamera: false,
      });
    }

    // Steel overhead truss superstructure on main Iron Bridge
    if (style === 'iron_truss') {
      const trussH = 5.4;
      const trussSpan = length * 0.78;
      const bays = 6;
      const bayLen = trussSpan / bays;
      for (const side of [-1, 1]) {
        const tx = cx + side * (width * 0.5 - 0.24);
        // Top longitudinal chord
        addBox({
          cx: tx,
          cy: deckY + trussH,
          cz,
          sx: 0.34,
          sy: 0.36,
          sz: trussSpan,
          material: 'steel_dark',
          collidable: false,
          blocksCamera: false,
        });
        // Vertical stanchions
        for (let i = 0; i <= bays; i++) {
          const pz = cz - trussSpan * 0.5 + i * bayLen;
          addBox({
            cx: tx,
            cy: deckY + trussH * 0.5,
            cz: pz,
            sx: 0.3,
            sy: trussH,
            sz: 0.3,
            material: 'steel_dark',
            collidable: false,
            blocksCamera: false,
          });
        }
      }
      // Overhead cross-braces
      for (let i = 0; i <= bays; i++) {
        const pz = cz - trussSpan * 0.5 + i * bayLen;
        addBox({
          cx,
          cy: deckY + trussH,
          cz: pz,
          sx: width - 0.4,
          sy: 0.3,
          sz: 0.3,
          material: 'steel_dark',
          collidable: false,
          blocksCamera: false,
        });
      }
      // Decorative concrete portal abutments & sandbag checkpoint on South approach
      addBarrier(cx - 2.6, getTerrainHeight(cx - 2.6, cz + halfLen + 11.5), cz + halfLen + 11.5, 2.8, 0.25);
      addSandbags(cx + 3.4, getTerrainHeight(cx + 3.4, cz + halfLen + 11.2), cz + halfLen + 11.2, 3.2, -0.35);
      addLightPole(cx - width * 0.5 - 0.9, getTerrainHeight(cx - width * 0.5 - 0.9, cz + halfLen + 1.5), cz + halfLen + 1.5, 7.6);
      addLightPole(cx + width * 0.5 + 0.9, getTerrainHeight(cx + width * 0.5 + 0.9, cz - halfLen - 1.5), cz - halfLen - 1.5, 7.6);
    }

    // Smooth concrete approach ramps at BOTH ends so player walks onto bridge seamlessly!
    const rampLen = 11.0;
    const northZEnd = cz - halfLen - rampLen;
    const northGroundY = Math.max(0.4, getTerrainHeight(cx, northZEnd) - 0.15);
    ramps.push({
      cx,
      cz: cz - halfLen - rampLen * 0.5,
      width: width - 0.2,
      length: rampLen,
      yStart: northGroundY,
      yEnd: deckY,
      rotY: 0,
      thickness: 0.55,
      material: 'asphalt',
      surface: 'ASPHALT',
    });

    const southZEnd = cz + halfLen + rampLen;
    const southGroundY = Math.max(0.4, getTerrainHeight(cx, southZEnd) - 0.15);
    ramps.push({
      cx,
      cz: cz + halfLen + rampLen * 0.5,
      width: width - 0.2,
      length: rampLen,
      yStart: deckY,
      yEnd: southGroundY,
      rotY: 0,
      thickness: 0.55,
      material: 'asphalt',
      surface: 'ASPHALT',
    });
  };

  const mainBridgeZ = getRiverCenterZ(0);
  const westBridgeZ = getRiverCenterZ(-85);
  buildBridge(0, 4.2, 10.4, 21, 'iron_truss');
  buildBridge(-85, 3.8, 8.8, 20, 'west_girder');

  // =========================================================================
  // 2. AEGIS BASE (SEC-A1) — 0, -78, floorY = 6.4
  // =========================================================================
  const aegis = COMPOUNDS.find((c) => c.id === 'aegis_base')!;
  const ay = aegis.flattenHeight!;
  const ax = aegis.centerX;
  const az = aegis.centerZ;

  // Perimeter concrete security walls with south main gate & north/west/east gaps
  const wallY = ay + 1.45;
  addBox({ cx: ax - 19, cy: wallY, cz: az + 28, sx: 26, sy: 2.9, sz: 0.75, material: 'concrete', surface: 'CONCRETE' });
  addBox({ cx: ax + 19, cy: wallY, cz: az + 28, sx: 26, sy: 2.9, sz: 0.75, material: 'concrete', surface: 'CONCRETE' });
  addBox({ cx: ax, cy: wallY, cz: az - 28, sx: 58, sy: 2.9, sz: 0.75, material: 'concrete', surface: 'CONCRETE' });
  addBox({ cx: ax - 32, cy: wallY, cz: az, sx: 0.75, sy: 2.9, sz: 56, material: 'concrete', surface: 'CONCRETE' });
  addBox({ cx: ax + 32, cy: wallY, cz: az, sx: 0.75, sy: 2.9, sz: 56, material: 'concrete', surface: 'CONCRETE' });
  // Gate pillars
  addBox({ cx: ax - 6.2, cy: ay + 2.1, cz: az + 28, sx: 1.4, sy: 4.2, sz: 1.4, material: 'concrete_dark' });
  addBox({ cx: ax + 6.2, cy: ay + 2.1, cz: az + 28, sx: 1.4, sy: 4.2, sz: 1.4, material: 'concrete_dark' });
  // Gate overhead security beam
  addBox({ cx: ax, cy: ay + 4.4, cz: az + 28, sx: 13.8, sy: 0.65, sz: 0.9, material: 'steel_dark', collidable: true });

  // Main Command Bunker (North-center, enterable front + back)
  addBuilding({
    x: ax - 2,
    z: az - 13,
    floorY: ay + 0.08,
    width: 18,
    depth: 12,
    wallH: 4.8,
    wallMat: 'concrete',
    roofMat: 'concrete_dark',
    doorFront: true,
    doorBack: true,
    doorWidth: 3.4,
    doorHeight: 3.0,
    pitchedRoof: false,
    windows: true,
  });

  // Rotating Radar Dish pedestal on Command Bunker roof
  const radarPosition: [number, number, number] = [ax - 2, ay + 5.3, az - 13];
  cylinders.push({
    x: radarPosition[0],
    z: radarPosition[2],
    yBottom: ay + 5.0,
    yTop: ay + 6.9,
    radiusTop: 0.35,
    radiusBottom: 0.55,
    material: 'steel_dark',
    collidable: false,
    blocksCamera: false,
  });

  // Supply Warehouse / Barracks (West side of Aegis Base)
  addBuilding({
    x: ax - 19,
    z: az + 6,
    floorY: ay + 0.08,
    rotY: Math.PI * 0.5,
    width: 16,
    depth: 10,
    wallH: 4.6,
    wallMat: 'corrugated_olive',
    roofMat: 'roof_slate',
    doorFront: true,
    doorBack: false,
    doorWidth: 3.8,
    doorHeight: 3.4,
    pitchedRoof: true,
  });

  // Helipad (East side of Aegis Base)
  addBox({
    cx: ax + 16,
    cy: ay + 0.05,
    cz: az + 4,
    sx: 18,
    sy: 0.16,
    sz: 18,
    material: 'helipad',
    surface: 'CONCRETE',
    castShadow: false,
    receiveShadow: true,
  });

  // Elevated Steel Watchtower (SE corner of Aegis Base) with climbable ramp!
  const wtX = ax + 21;
  const wtZ = az + 19;
  const wtDeckY = ay + 6.2;
  for (const lx of [-2.0, 2.0]) {
    for (const lz of [-2.0, 2.0]) {
      addBox({
        cx: wtX + lx,
        cy: ay + 4.4,
        cz: wtZ + lz,
        sx: 0.32,
        sy: 8.8,
        sz: 0.32,
        material: 'steel_dark',
        surface: 'METAL',
      });
    }
  }
  // Watchtower deck
  addBox({ cx: wtX, cy: wtDeckY - 0.18, cz: wtZ, sx: 5.0, sy: 0.36, sz: 5.0, material: 'steel', surface: 'METAL' });
  // Watchtower railings (leaving North stair opening clear!)
  addBox({ cx: wtX, cy: wtDeckY + 0.55, cz: wtZ + 2.35, sx: 5.0, sy: 1.1, sz: 0.2, material: 'steel_dark', surface: 'METAL' });
  addBox({ cx: wtX - 2.35, cy: wtDeckY + 0.55, cz: wtZ, sx: 0.2, sy: 1.1, sz: 4.8, material: 'steel_dark', surface: 'METAL' });
  addBox({ cx: wtX + 2.35, cy: wtDeckY + 0.55, cz: wtZ, sx: 0.2, sy: 1.1, sz: 4.8, material: 'steel_dark', surface: 'METAL' });
  // Watchtower canopy roof
  addBox({ cx: wtX, cy: wtDeckY + 2.95, cz: wtZ, sx: 5.6, sy: 0.28, sz: 5.6, material: 'corrugated_olive', surface: 'METAL' });
  beaconLights.push([wtX + 2.2, wtDeckY + 3.25, wtZ + 2.2]);
  // Stair ramp leading up to North side of Watchtower
  ramps.push({
    cx: wtX,
    cz: wtZ - 2.4 - 6.0,
    width: 2.2,
    length: 12.0,
    yStart: ay,
    yEnd: wtDeckY,
    rotY: 0,
    thickness: 0.32,
    material: 'steel',
    surface: 'METAL',
  });

  // Props inside Aegis Base
  addSandbags(ax - 8.5, ay, az + 20, 4.6, 0.2);
  addSandbags(ax + 8.5, ay, az + 20, 4.6, -0.2);
  addBarrier(ax - 12, ay, az + 33, 3.2, 0.1);
  addBarrier(ax + 12, ay, az + 33, 3.2, -0.1);
  addContainer(ax + 17, ay, az - 13, 0, 'container_olive', true);
  addContainer(ax + 20.5, ay, az - 13, 0, 'container_ochre', false);
  addCrate(ax - 10, ay, az - 2, 1.3, 0.3);
  addCrate(ax - 8.4, ay, az - 2.4, 1.15, -0.2);
  addCrate(ax - 9.2, ay + 1.25, az - 2.1, 1.0, 0.5);
  addBarrel(ax + 10, ay, az - 10, 'barrel_red');
  addBarrel(ax + 10.9, ay, az - 10.5, 'barrel_olive');
  addBarrel(ax + 10.3, ay, az - 11.4, 'barrel_red');
  addLightPole(ax - 10, ay, az + 24, 8.6);
  addLightPole(ax + 10, ay, az + 24, 8.6);
  addLightPole(ax + 26, ay, az - 6, 8.6);

  // =========================================================================
  // 3. HARBOR YARD (SEC-B2) — -84, 56, floorY = 3.2
  // =========================================================================
  const harbor = COMPOUNDS.find((c) => c.id === 'harbor_warehouses')!;
  const hx = harbor.centerX;
  const hz = harbor.centerZ;
  const hy = harbor.flattenHeight!;

  // Large Industrial Warehouse A (North)
  addBuilding({
    x: hx - 8,
    z: hz - 12,
    floorY: hy + 0.08,
    width: 22,
    depth: 13,
    wallH: 6.2,
    wallMat: 'corrugated_slate',
    roofMat: 'roof_rust',
    doorFront: true,
    doorBack: true,
    doorWidth: 5.2,
    doorHeight: 4.2,
    pitchedRoof: true,
  });
  // Industrial Warehouse B (South-west)
  addBuilding({
    x: hx + 12,
    z: hz + 10,
    floorY: hy + 0.08,
    rotY: Math.PI * 0.5,
    width: 18,
    depth: 12,
    wallH: 5.8,
    wallMat: 'corrugated_rust',
    roofMat: 'roof_slate',
    doorFront: true,
    doorBack: true,
    doorWidth: 4.6,
    doorHeight: 3.9,
    pitchedRoof: true,
  });

  // Shipping Container Yard
  addContainer(hx - 14, hy, hz + 12, 0, 'container_rust', true);
  addContainer(hx - 14, hy + 2.65, hz + 12.2, 0.04, 'container_blue', false);
  addContainer(hx - 10.6, hy, hz + 12.4, 0, 'container_olive', true);
  addContainer(hx + 10, hy, hz - 13, Math.PI * 0.5, 'container_ochre', true);
  addContainer(hx + 10, hy, hz - 9.8, Math.PI * 0.5, 'container_rust', false);
  addCrate(hx - 4, hy, hz + 4, 1.35, 0.4);
  addCrate(hx - 2.3, hy, hz + 4.3, 1.15, -0.1);
  addBarrel(hx + 1, hy, hz - 3, 'barrel_red');
  addBarrel(hx + 1.8, hy, hz - 3.3, 'barrel_red');
  addBarrel(hx + 1.4, hy, hz - 2.2, 'barrel_olive');
  addBarrier(hx - 1, hy, hz + 20, 3.4, 0.25);
  addLightPole(hx + 2, hy, hz + 2, 9.2);
  addLightPole(hx - 18, hy, hz - 2, 9.2);

  // =========================================================================
  // 4. ASHWOOD VILLAGE (SEC-C3) — 82, 46, floorY = 4.8
  // =========================================================================
  const ash = COMPOUNDS.find((c) => c.id === 'ashwood_village')!;
  const vx = ash.centerX;
  const vz = ash.centerZ;
  const vy = ash.flattenHeight!;

  // 4 abandoned coastal houses surrounding a central village lane
  addBuilding({
    x: vx - 12,
    z: vz - 12,
    floorY: vy + 0.08,
    rotY: 0.08,
    width: 11,
    depth: 9,
    wallH: 4.1,
    wallMat: 'plaster_warm',
    roofMat: 'roof_rust',
    doorFront: true,
    doorWidth: 2.6,
    doorHeight: 2.6,
    pitchedRoof: true,
  });
  addBuilding({
    x: vx + 13,
    z: vz - 11,
    floorY: vy + 0.08,
    rotY: -0.1,
    width: 12,
    depth: 9.5,
    wallH: 4.2,
    wallMat: 'plaster_grey',
    roofMat: 'roof_slate',
    doorFront: true,
    doorWidth: 2.6,
    doorHeight: 2.6,
    pitchedRoof: true,
  });
  addBuilding({
    x: vx - 11,
    z: vz + 14,
    floorY: vy + 0.08,
    rotY: Math.PI + 0.05,
    width: 11.5,
    depth: 9,
    wallH: 4.0,
    wallMat: 'plaster_olive',
    roofMat: 'roof_slate',
    doorFront: true,
    doorWidth: 2.6,
    doorHeight: 2.6,
    pitchedRoof: true,
  });
  addBuilding({
    x: vx + 12,
    z: vz + 13,
    floorY: vy + 0.08,
    rotY: Math.PI - 0.12,
    width: 10.5,
    depth: 8.5,
    wallH: 4.1,
    wallMat: 'plaster_warm',
    roofMat: 'roof_rust',
    doorFront: true,
    doorBack: true,
    doorWidth: 2.6,
    doorHeight: 2.6,
    pitchedRoof: true,
  });

  // Village low walls, crates, barrels & street light
  addBox({ cx: vx - 2, cy: vy + 0.65, cz: vz - 2, sx: 6.4, sy: 1.3, sz: 0.45, material: 'concrete', rotY: 0.04 });
  addBox({ cx: vx + 3, cy: vy + 0.65, cz: vz + 4.5, sx: 5.2, sy: 1.3, sz: 0.45, material: 'concrete', rotY: -0.06 });
  addCrate(vx + 5, vy, vz - 3, 1.2, 0.35);
  addBarrel(vx - 6, vy, vz + 4, 'barrel_olive');
  addBarrel(vx - 5.2, vy, vz + 4.4, 'barrel_red');
  addLightPole(vx, vy, vz + 1, 7.8);

  // =========================================================================
  // 5. OUTPOST BRAVO (SEC-D4) — 78, -74, floorY = 8.6
  // =========================================================================
  const bravo = COMPOUNDS.find((c) => c.id === 'outpost_bravo')!;
  const bx = bravo.centerX;
  const bz = bravo.centerZ;
  const by = bravo.flattenHeight!;

  // Elevated concrete observation pillbox bunker
  addBuilding({
    x: bx,
    z: bz - 2,
    floorY: by + 0.08,
    width: 11,
    depth: 8.5,
    wallH: 3.9,
    wallMat: 'concrete',
    roofMat: 'concrete_dark',
    doorFront: true,
    doorWidth: 2.6,
    doorHeight: 2.6,
    pitchedRoof: false,
  });
  // Tall radio communications mast with beacon
  cylinders.push({
    x: bx + 9,
    z: bz - 2,
    yBottom: by - 0.5,
    yTop: by + 22,
    radiusTop: 0.14,
    radiusBottom: 0.38,
    material: 'steel_dark',
    collidable: true,
    blocksCamera: false,
    surface: 'METAL',
    segments: 8,
  });
  beaconLights.push([bx + 9, by + 22.3, bz - 2]);
  addSandbags(bx - 7, by, bz + 8, 5.2, 0.35);
  addSandbags(bx + 7, by, bz + 8, 5.2, -0.35);
  addCrate(bx - 8, by, bz - 4, 1.25, 0.18);
  addBarrel(bx + 6, by, bz + 3, 'barrel_olive');
  addLightPole(bx - 9, by, bz + 1, 7.6);

  // =========================================================================
  // 6. TIMBER MILL (SEC-E5) — -86, -72, floorY = 5.8
  // =========================================================================
  const mill = COMPOUNDS.find((c) => c.id === 'timberline_mill')!;
  const mx = mill.centerX;
  const mz = mill.centerZ;
  const my = mill.flattenHeight!;

  // Storage cabin (enterable)
  addBuilding({
    x: mx - 7,
    z: mz - 6,
    floorY: my + 0.08,
    rotY: 0.12,
    width: 10,
    depth: 8,
    wallH: 3.9,
    wallMat: 'wood',
    roofMat: 'roof_rust',
    doorFront: true,
    doorWidth: 2.6,
    doorHeight: 2.6,
    pitchedRoof: true,
  });
  // Open-sided sawmill shed (4 heavy timber columns + pitched roof)
  const sx = mx + 7;
  const sz = mz + 3;
  for (const ox of [-4.2, 4.2]) {
    for (const oz of [-5.2, 5.2]) {
      addBox({ cx: sx + ox, cy: my + 2.4, cz: sz + oz, sx: 0.48, sy: 4.8, sz: 0.48, material: 'wood_dark', surface: 'WOOD' });
    }
  }
  addBox({ cx: sx, cy: my + 5.0, cz: sz, sx: 10.6, sy: 0.38, sz: 12.6, material: 'roof_rust', surface: 'METAL' });
  addBox({ cx: sx, cy: my + 5.55, cz: sz, sx: 6.4, sy: 0.55, sz: 12.2, material: 'roof_rust', surface: 'METAL' });
  // Cut log piles (cylinders!)
  for (let i = 0; i < 4; i++) {
    cylinders.push({
      x: sx - 1.2 + i * 0.78,
      z: sz + 1.0,
      yBottom: my + 0.05,
      yTop: my + 0.8,
      radiusTop: 0.36,
      radiusBottom: 0.38,
      material: 'wood_dark',
      collidable: false,
      blocksCamera: false,
      segments: 10,
    });
  }
  addBox({ cx: mx + 6.8, cy: my + 0.65, cz: mz + 3.2, sx: 3.6, sy: 1.3, sz: 5.2, material: 'wood_dark', surface: 'WOOD' });
  addCrate(mx - 6, my, mz + 7, 1.3, -0.3);
  addCrate(mx - 4.4, my, mz + 6.8, 1.15, 0.2);
  addBarrel(mx + 1, my, mz - 7, 'barrel_red');

  // =========================================================================
  // 7. FIRING RANGE (TRN-01) — 0, 74, floorY = 4.0
  // =========================================================================
  const range = COMPOUNDS.find((c) => c.id === 'training_range')!;
  const rx = range.centerX;
  const rz = range.centerZ;
  const ry = range.flattenHeight!;

  // Covered shooting canopy line facing South (+Z)
  for (let i = -2; i <= 2; i++) {
    const px = rx + i * 5.2;
    addBox({ cx: px, cy: ry + 1.85, cz: rz - 12, sx: 0.28, sy: 3.7, sz: 0.28, material: 'steel_dark', surface: 'METAL' });
    addBox({ cx: px, cy: ry + 1.85, cz: rz - 7.5, sx: 0.28, sy: 3.7, sz: 0.28, material: 'steel_dark', surface: 'METAL' });
  }
  addBox({ cx: rx, cy: ry + 3.85, cz: rz - 9.75, sx: 23.0, sy: 0.32, sz: 6.2, material: 'corrugated_olive', surface: 'METAL' });
  // Shooting bench sandbag line
  addSandbags(rx - 6.8, ry, rz - 7.0, 5.2, 0);
  addSandbags(rx + 6.8, ry, rz - 7.0, 5.2, 0);
  // Downrange earthen backstop berm
  addBox({ cx: rx, cy: ry + 2.2, cz: rz + 28, sx: 36, sy: 4.4, sz: 5.5, material: 'dirt_berm', surface: 'SAND' });
  // Steel targets at 25m / 30m / 35m
  [-10, -5, 0, 5, 10].forEach((ox, idx) => {
    const tz = rz + 10 + (idx % 2) * 8;
    firingTargets.push([rx + ox, ry, tz]);
    addBox({ cx: rx + ox, cy: ry + 0.9, cz: tz, sx: 0.14, sy: 1.8, sz: 0.14, material: 'steel_dark', surface: 'METAL' });
  });

  // =========================================================================
  // 8. ROADSIDE PROPS & LANDMARK DETAILS (around spawn & highways)
  // =========================================================================
  const rng = createRng(772211);
  // Roadside bollards along South main road so spawn view feels grounded & engineered
  for (let z = 36; z <= 64; z += 14) {
    for (const side of [-1, 1]) {
      const bx2 = side * 5.1;
      const by2 = getTerrainHeight(bx2, z);
      cylinders.push({
        x: bx2,
        z,
        yBottom: by2 - 0.15,
        yTop: by2 + 0.95,
        radiusTop: 0.08,
        radiusBottom: 0.1,
        material: 'concrete',
        collidable: true,
        blocksCamera: false,
        surface: 'CONCRETE',
        segments: 6,
      });
    }
  }
  // Roadside concrete barriers & abandoned crates near central highway intersection
  const intZ = 56;
  addBarrier(-7.2, getTerrainHeight(-7.2, intZ + 4.8), intZ + 4.8, 3.0, 0.2);
  addBarrier(7.5, getTerrainHeight(7.5, intZ - 4.8), intZ - 4.8, 3.0, -0.35);
  addCrate(8.4, getTerrainHeight(8.4, 38), 38, 1.15, 0.4);
  addBarrel(9.6, getTerrainHeight(9.6, 39.2), 39.2, 'barrel_olive');
  addLightPole(-6.5, getTerrainHeight(-6.5, 42), 42, 7.6);
  // North road marker between Aegis & Main Bridge
  addLightPole(6.2, getTerrainHeight(6.2, mainBridgeZ - 26), mainBridgeZ - 26, 7.8);
  addSandbags(-8.0, getTerrainHeight(-8.0, mainBridgeZ - 27), mainBridgeZ - 27, 3.4, 0.25);
  // Random small clusters of cover crates along roads
  for (let i = 0; i < 6; i++) {
    const lx = (rng() < 0.5 ? -1 : 1) * (18 + rng() * 34);
    const lz = rng() < 0.5 ? 56 + (rng() - 0.5) * 8 : -76 + (rng() - 0.5) * 8;
    const ly = getTerrainHeight(lx, lz);
    if (ly > 1.2) {
      addCrate(lx, ly, lz, 1.05 + rng() * 0.3, rng() * Math.PI);
    }
  }

  // =========================================================================
  // 9. BUILD COLLIDER ARRAYS (SINGLE SOURCE OF TRUTH)
  // =========================================================================
  const boxColliders: BoxCollider[] = [];
  for (const b of boxes) {
    if (!b.collidable) continue;
    const rotY = b.rotY ?? 0;
    boxColliders.push({
      cx: b.cx,
      cy: b.cy,
      cz: b.cz,
      hx: b.sx * 0.5,
      hy: b.sy * 0.5,
      hz: b.sz * 0.5,
      rotY,
      cos: Math.cos(rotY),
      sin: Math.sin(rotY),
      blocksCamera: b.blocksCamera ?? true,
      surface: b.surface ?? 'CONCRETE',
      walkableTop: true,
    });
  }

  const cylinderColliders: CylinderCollider[] = [];
  for (const c of cylinders) {
    if (!c.collidable) continue;
    cylinderColliders.push({
      x: c.x,
      z: c.z,
      yMin: c.yBottom,
      yMax: c.yTop,
      radius: Math.max(c.radiusTop, c.radiusBottom),
      blocksCamera: c.blocksCamera ?? false,
      surface: c.surface ?? 'METAL',
    });
  }

  // Add EVERY tree trunk as a real cylinder collider!
  for (const tree of WORLD_VEGETATION.trees) {
    const trunkRadius = (tree.kind === 'pine' ? 0.34 : 0.42) * tree.scale;
    cylinderColliders.push({
      x: tree.x,
      z: tree.z,
      yMin: tree.y - 0.5,
      yMax: tree.y + 6.5 * tree.scale,
      radius: trunkRadius,
      blocksCamera: false, // keeps camera view smooth in dense forest!
      surface: 'WOOD',
    });
  }

  // Add EVERY boulder/rock as a smooth ellipsoid collider!
  const rockColliders: RockCollider[] = WORLD_VEGETATION.rocks.map((r) => ({
    x: r.x,
    y: r.y + r.sy * 0.35,
    z: r.z,
    rx: r.sx * 0.92,
    ry: r.sy * 0.85,
    rz: r.sz * 0.92,
  }));

  return {
    boxes,
    ramps,
    cylinders,
    boxColliders,
    cylinderColliders,
    rockColliders,
    beaconLights,
    radarPosition,
    firingTargets,
    bridges: [
      { cx: 0, cz: mainBridgeZ, width: 10.4, length: 42, deckY: 4.2, style: 'iron_truss' },
      { cx: -85, cz: westBridgeZ, width: 8.8, length: 40, deckY: 3.8, style: 'west_girder' },
    ],
  };
}

let cachedWorld: WorldData | null = null;

export function getWorldData(): WorldData {
  if (!cachedWorld) {
    cachedWorld = buildWorldData();
  }
  return cachedWorld;
}
