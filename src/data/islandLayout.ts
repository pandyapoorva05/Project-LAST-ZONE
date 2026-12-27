import { AmmoType, CompoundDef, LootSpawn, WeaponId } from '../types/game';

export const WORLD_SIZE = 420;
export const ISLAND_RADIUS = 178;
export const WATER_LEVEL = 0.0;
export const TERRAIN_SEGMENTS = 92;

// Deterministic PRNG for repeatable island props, trees, loot
export function createRng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// Smooth 2D value noise
function hash2(ix: number, iz: number): number {
  let n = ix * 374761393 + iz * 668265263;
  n = (n ^ (n >> 13)) * 1274126177;
  return ((n ^ (n >> 16)) >>> 0) / 4294967296;
}

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function valueNoise(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = smoothstep(x - ix);
  const fz = smoothstep(z - iz);
  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);
  return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
}

function fbm(x: number, z: number, octaves = 4): number {
  let val = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    val += valueNoise(x * freq, z * freq) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.02;
  }
  return val / norm;
}

export const COMPOUNDS: CompoundDef[] = [
  {
    id: 'aegis_base',
    name: 'AEGIS BASE',
    code: 'SEC-A1',
    centerX: 0,
    centerZ: -78,
    radius: 40,
    flattenHeight: 6.4,
    description: 'Abandoned fortified military command base with helipad and watchtower.',
  },
  {
    id: 'harbor_warehouses',
    name: 'HARBOR YARD',
    code: 'SEC-B2',
    centerX: -84,
    centerZ: 56,
    radius: 34,
    flattenHeight: 3.2,
    description: 'Industrial shipping warehouses and container stacks.',
  },
  {
    id: 'ashwood_village',
    name: 'ASHWOOD',
    code: 'SEC-C3',
    centerX: 82,
    centerZ: 46,
    radius: 34,
    flattenHeight: 4.8,
    description: 'Evacuated coastal residential settlement with tight lanes.',
  },
  {
    id: 'outpost_bravo',
    name: 'OUTPOST BRAVO',
    code: 'SEC-D4',
    centerX: 78,
    centerZ: -74,
    radius: 21,
    flattenHeight: 8.6,
    description: 'Elevated ridge observation bunker overlooking the river valley.',
  },
  {
    id: 'timberline_mill',
    name: 'TIMBER MILL',
    code: 'SEC-E5',
    centerX: -86,
    centerZ: -72,
    radius: 21,
    flattenHeight: 5.8,
    description: 'Forestry depot deep within the northwest pine woods.',
  },
  {
    id: 'training_range',
    name: 'FIRING RANGE',
    code: 'TRN-01',
    centerX: 0,
    centerZ: 74,
    radius: 36,
    flattenHeight: 4.0,
    description: 'Cleared tactical firing range for ballistics and movement drills.',
  },
];

// River centerline Z given X
export function getRiverCenterZ(x: number): number {
  return Math.sin(x * 0.021) * 14 + 6;
}

export function getRiverHalfWidth(x: number): number {
  return 10.5 + Math.sin(x * 0.047 + 1.2) * 1.8;
}

// Road segments: [x1, z1, x2, z2, width]
export const ROAD_SEGMENTS: Array<[number, number, number, number, number]> = [
  // Main North-South highway through Aegis Base, Iron Bridge, and south range
  [0, -118, 0, 118, 8.2],
  // East-West southern road connecting Harbor Yard -> Central Road -> Ashwood
  [-84, 56, 0, 56, 6.8],
  [0, 56, 82, 46, 6.8],
  // Northern ridge spur connecting Timber Mill -> Aegis Base -> Outpost Bravo
  [-86, -72, 0, -78, 6.2],
  [0, -78, 78, -74, 6.2],
  // Western bridge crossing road connecting Timber Mill -> Harbor Yard
  [-86, -72, -84, 56, 5.8],
];

export function distanceToSegment(
  px: number,
  pz: number,
  x1: number,
  z1: number,
  x2: number,
  z2: number,
): number {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const lenSq = dx * dx + dz * dz;
  if (lenSq === 0) return Math.hypot(px - x1, pz - z1);
  let t = ((px - x1) * dx + (pz - z1) * dz) / lenSq;
  t = clamp(t, 0, 1);
  const cx = x1 + t * dx;
  const cz = z1 + t * dz;
  return Math.hypot(px - cx, pz - cz);
}

export function getRoadFactor(x: number, z: number): number {
  let minDist = Infinity;
  let roadW = 6;
  for (let i = 0; i < ROAD_SEGMENTS.length; i++) {
    const [x1, z1, x2, z2, w] = ROAD_SEGMENTS[i];
    const d = distanceToSegment(x, z, x1, z1, x2, z2);
    if (d < minDist) {
      minDist = d;
      roadW = w;
    }
  }
  const half = roadW * 0.5;
  if (minDist <= half) return 1;
  if (minDist >= half + 3.2) return 0;
  return 1 - smoothstep((minDist - half) / 3.2);
}

export function isOnBridge(x: number, z: number): boolean {
  // Main center bridge at x=0, z around 6
  const rz0 = getRiverCenterZ(0);
  if (Math.abs(x) < 5.6 && Math.abs(z - rz0) < 20) return true;
  // West bridge at x=-85, z around getRiverCenterZ(-85)
  const rzw = getRiverCenterZ(-85);
  if (Math.abs(x + 85) < 4.8 && Math.abs(z - rzw) < 19) return true;
  return false;
}

export function getBridgeDeckHeight(x: number, z: number): number | null {
  const rz0 = getRiverCenterZ(0);
  if (Math.abs(x) < 5.2 && Math.abs(z - rz0) < 21) {
    return 4.2;
  }
  const rzw = getRiverCenterZ(-85);
  if (Math.abs(x + 85) < 4.4 && Math.abs(z - rzw) < 20) {
    return 3.8;
  }
  return null;
}

// Deterministic terrain height at any (x, z)
export function getTerrainHeight(x: number, z: number): number {
  const dist = Math.hypot(x, z);

  // Rolling natural terrain
  const baseNoise = fbm((x + 110) * 0.014, (z - 70) * 0.014, 4);
  const detailNoise = fbm((x - 45) * 0.048, (z + 82) * 0.048, 3);
  let h = 2.4 + (baseNoise - 0.35) * 14.5 + (detailNoise - 0.5) * 2.1;

  // Perimeter coastal cliffs/hills near outer shore, then drop to ocean
  const coastNorm = dist / ISLAND_RADIUS;
  if (coastNorm > 0.72) {
    const t = clamp((coastNorm - 0.72) / 0.28, 0, 1);
    const falloff = 1 - smoothstep(t);
    h = h * falloff + (1 - falloff) * -5.2;
  }
  if (coastNorm > 1.0) {
    h = Math.min(h, -5.2);
  }

  // Carve river channel across the island
  const riverZ = getRiverCenterZ(x);
  const halfW = getRiverHalfWidth(x);
  const riverDist = Math.abs(z - riverZ);
  if (riverDist < halfW + 10) {
    const bankT = clamp(1 - riverDist / (halfW + 10), 0, 1);
    const carve = smoothstep(bankT);
    const targetBed = riverDist < halfW * 0.65 ? -1.85 : -0.35;
    h = h * (1 - carve) + targetBed * carve;
  }

  // Flatten compound pads smoothly
  for (let i = 0; i < COMPOUNDS.length; i++) {
    const c = COMPOUNDS[i];
    if (c.flattenHeight === undefined) continue;
    const d = Math.hypot(x - c.centerX, z - c.centerZ);
    if (d < c.radius + 14) {
      const inner = c.radius * 0.78;
      let w = 1;
      if (d > inner) {
        w = 1 - smoothstep(clamp((d - inner) / (c.radius + 14 - inner), 0, 1));
      }
      h = h * (1 - w) + c.flattenHeight * w;
    }
  }

  // Smooth slight level on main north-south road outside river
  if (riverDist > halfW + 5) {
    const rf = getRoadFactor(x, z);
    if (rf > 0.01) {
      const smoothH = 3.6 + (baseNoise - 0.42) * 5.2;
      h = h * (1 - rf * 0.55) + smoothH * (rf * 0.55);
    }
  }

  return h;
}

// Effective walkable height including bridges
export function getWalkableHeight(x: number, z: number): number {
  const th = getTerrainHeight(x, z);
  const bh = getBridgeDeckHeight(x, z);
  if (bh !== null) return Math.max(th, bh);
  return th;
}

export interface TreeInstance {
  x: number;
  y: number;
  z: number;
  scale: number;
  rotY: number;
  kind: 'pine' | 'broadleaf';
}

export interface RockInstance {
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  rotY: number;
}

export interface CoverBoxDef {
  id: string;
  position: [number, number, number];
  size: [number, number, number];
  rotationY?: number;
  kind: 'sandbag' | 'crate' | 'barrier' | 'container';
  color?: string;
}

function isInsideAnyCompound(x: number, z: number, pad = 2): boolean {
  for (const c of COMPOUNDS) {
    if (Math.hypot(x - c.centerX, z - c.centerZ) < c.radius + pad) return true;
  }
  return false;
}

export function generateForestAndRocks(): {
  trees: TreeInstance[];
  rocks: RockInstance[];
  bushes: Array<{ x: number; y: number; z: number; scale: number; rotY: number }>;
} {
  const rng = createRng(20260711);
  const trees: TreeInstance[] = [];
  const rocks: RockInstance[] = [];
  const bushes: Array<{ x: number; y: number; z: number; scale: number; rotY: number }> = [];

  // Dense NW & SE timberline clusters + scattered island cover
  for (let i = 0; i < 480; i++) {
    const angle = rng() * Math.PI * 2;
    const rad = Math.sqrt(rng()) * (ISLAND_RADIUS - 18);
    const x = Math.cos(angle) * rad;
    const z = Math.sin(angle) * rad;

    if (isInsideAnyCompound(x, z, 3.5)) continue;
    if (getRoadFactor(x, z) > 0.15) continue;

    const rz = getRiverCenterZ(x);
    if (Math.abs(z - rz) < getRiverHalfWidth(x) + 3.5) continue;

    const y = getTerrainHeight(x, z);
    if (y < 0.9) continue;

    // Higher chance in NW and SE forests
    const inNW = x < -20 && z < -18;
    const inSE = x > 18 && z > 22;
    const densityPass = inNW || inSE ? rng() < 0.92 : rng() < 0.36;
    if (!densityPass) continue;

    // Keep reasonable spacing between trees
    let tooClose = false;
    for (let j = trees.length - 1; j >= Math.max(0, trees.length - 45); j--) {
      if (Math.hypot(trees[j].x - x, trees[j].z - z) < 5.2) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;

    trees.push({
      x,
      y: y - 0.15,
      z,
      scale: 0.78 + rng() * 0.58,
      rotY: rng() * Math.PI * 2,
      kind: inNW || rng() < 0.65 ? 'pine' : 'broadleaf',
    });
    if (trees.length >= 210) break;
  }

  // Boulders along river banks, ridges, and coasts
  for (let i = 0; i < 150; i++) {
    const angle = rng() * Math.PI * 2;
    const rad = 20 + rng() * (ISLAND_RADIUS - 26);
    const x = Math.cos(angle) * rad;
    const z = Math.sin(angle) * rad;

    if (isInsideAnyCompound(x, z, 2)) continue;
    if (getRoadFactor(x, z) > 0.25) continue;

    const y = getTerrainHeight(x, z);
    if (y < -0.2) continue;

    const s = 0.8 + rng() * 1.9;
    rocks.push({
      x,
      y: y - s * 0.25,
      z,
      sx: s * (0.9 + rng() * 0.5),
      sy: s * (0.55 + rng() * 0.45),
      sz: s * (0.9 + rng() * 0.5),
      rotY: rng() * Math.PI * 2,
    });
    if (rocks.length >= 75) break;
  }

  // Low scrub bushes
  for (let i = 0; i < 220; i++) {
    const angle = rng() * Math.PI * 2;
    const rad = Math.sqrt(rng()) * (ISLAND_RADIUS - 16);
    const x = Math.cos(angle) * rad;
    const z = Math.sin(angle) * rad;
    if (isInsideAnyCompound(x, z, 1)) continue;
    if (getRoadFactor(x, z) > 0.2) continue;
    const rz = getRiverCenterZ(x);
    if (Math.abs(z - rz) < getRiverHalfWidth(x) + 1.5) continue;
    const y = getTerrainHeight(x, z);
    if (y < 0.8) continue;

    bushes.push({
      x,
      y: y - 0.1,
      z,
      scale: 0.7 + rng() * 0.9,
      rotY: rng() * Math.PI * 2,
    });
    if (bushes.length >= 130) break;
  }

  return { trees, rocks, bushes };
}

export const WORLD_VEGETATION = generateForestAndRocks();

export const PLAYER_BR_SPAWNS: Array<[number, number, number]> = [
  [0, getWalkableHeight(0, 32), 32],
  [-32, getWalkableHeight(-32, -32), -32],
  [36, getWalkableHeight(36, -32), -32],
  [-62, getWalkableHeight(-62, 56), 56],
  [54, getWalkableHeight(54, 46), 46],
];

export const TRAINING_SPAWN: [number, number, number] = [0, getWalkableHeight(0, 56) + 0.2, 56];

export function generateInitialLoot(): LootSpawn[] {
  const rng = createRng(994411);
  const weaponsPool: WeaponId[] = ['k14_ar', 'mk9_smg', 'm24_dmr', 's12_shotgun', 'p45_pistol'];
  const ammoPool: AmmoType[] = ['5.56mm', '9mm', '7.62mm', '12ga', '.45acp'];
  const loot: LootSpawn[] = [];
  let idx = 0;

  const pushLoot = (
    x: number,
    z: number,
    kind: LootSpawn['kind'],
    opts?: Partial<LootSpawn>,
    compound?: string,
  ) => {
    const y = getWalkableHeight(x, z) + 0.28;
    loot.push({
      id: `loot_${idx++}`,
      kind,
      position: [x, y, z],
      amount: opts?.amount ?? 1,
      weaponId: opts?.weaponId,
      ammoType: opts?.ammoType,
      armorLevel: opts?.armorLevel,
      collected: false,
      compound,
    });
  };

  // Guaranteed starter loot near central spawn (x=0, z=32) for immediate interaction!
  pushLoot(-3.5, 27, 'weapon', { weaponId: 'k14_ar', amount: 1 }, 'CENTRAL ROAD');
  pushLoot(3.2, 26, 'ammo', { ammoType: '5.56mm', amount: 60 }, 'CENTRAL ROAD');
  pushLoot(0.5, 24, 'medkit', { amount: 1 }, 'CENTRAL ROAD');
  pushLoot(4.2, 28.5, 'armor', { armorLevel: 2, amount: 1 }, 'CENTRAL ROAD');
  pushLoot(-4.0, 24, 'weapon', { weaponId: 'm24_dmr', amount: 1 }, 'CENTRAL ROAD');

  // Guaranteed loot inside each compound
  const compoundSpots: Array<{ compound: string; spots: Array<[number, number]> }> = [
    {
      compound: 'AEGIS BASE',
      spots: [
        [-14, -74],
        [14, -74],
        [0, -90],
        [-18, -88],
        [18, -86],
        [0, -64],
        [-8, -68],
        [10, -67],
        [-22, -62],
        [20, -62],
      ],
    },
    {
      compound: 'HARBOR YARD',
      spots: [
        [-92, 48],
        [-76, 48],
        [-84, 62],
        [-96, 60],
        [-72, 64],
        [-88, 42],
        [-76, 38],
      ],
    },
    {
      compound: 'ASHWOOD',
      spots: [
        [72, 38],
        [92, 38],
        [74, 56],
        [92, 56],
        [82, 46],
        [66, 48],
        [98, 46],
      ],
    },
    {
      compound: 'OUTPOST BRAVO',
      spots: [
        [78, -74],
        [70, -68],
        [86, -68],
        [76, -82],
      ],
    },
    {
      compound: 'TIMBER MILL',
      spots: [
        [-86, -72],
        [-78, -66],
        [-94, -68],
        [-84, -80],
      ],
    },
  ];

  for (const group of compoundSpots) {
    group.spots.forEach(([x, z], i) => {
      if (i % 3 === 0) {
        const w = weaponsPool[Math.floor(rng() * weaponsPool.length)];
        pushLoot(x, z, 'weapon', { weaponId: w, amount: 1 }, group.compound);
      } else if (i % 3 === 1) {
        const a = ammoPool[Math.floor(rng() * ammoPool.length)];
        pushLoot(x, z, 'ammo', { ammoType: a, amount: a === '5.56mm' || a === '9mm' ? 45 : 16 }, group.compound);
      } else {
        const roll = rng();
        if (roll < 0.4) pushLoot(x, z, 'medkit', { amount: 1 }, group.compound);
        else if (roll < 0.75) pushLoot(x, z, 'bandage', { amount: 2 }, group.compound);
        else pushLoot(x, z, 'armor', { armorLevel: roll > 0.9 ? 3 : 2, amount: 1 }, group.compound);
      }
    });
  }

  return loot;
}

export const BOT_SPAWN_POINTS: Array<[number, number]> = [
  [-12, -82],
  [18, -72],
  [-82, 52],
  [-70, 44],
  [84, 52],
  [72, 36],
  [80, -76],
  [-88, -70],
  [36, -16],
  [-42, -18],
  [44, 24],
  [-38, 22],
  [18, -110],
  [-24, -108],
  [98, -28],
];
