import * as THREE from 'three';
import { getTerrainHeight, getWalkableHeight, generateInitialLoot } from '../data/islandLayout';
import { LootSpawn, WeaponId } from '../types/game';
import { BoxCollider, CylinderCollider, WorldData } from './worldData';

export interface CombatTarget {
  id: string;
  label: string;
  kind: 'range_plate' | 'sentinel';
  x: number;
  baseY: number;
  z: number;
  /** Current hovering height offset (for sentinel bobbing) */
  y: number;
  patrolRadius: number;
  patrolSpeed: number;
  patrolPhase: number;
  homeX: number;
  homeZ: number;
  health: number;
  maxHealth: number;
  alive: boolean;
  respawnAt: number;
  hitFlash: number;
  bodyRadius: number;
  bodyHeight: number;
  headOffsetY: number;
  headRadius: number;
}

export interface CombatRayHit {
  distance: number;
  point: THREE.Vector3;
  normal: THREE.Vector3;
  kind: 'concrete' | 'metal' | 'dirt' | 'target_body' | 'target_head';
  targetId?: string;
  botId?: string;
}

/** Ray-vs-OBB slab intersection returning hit distance + local normal */
function intersectRayOBB(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxDist: number,
  b: BoxCollider,
): { t: number; nx: number; ny: number; nz: number } | null {
  const rx = ox - b.cx;
  const ry = oy - b.cy;
  const rz = oz - b.cz;

  const lox = rx * b.cos - rz * b.sin;
  const loy = ry;
  const loz = rx * b.sin + rz * b.cos;

  const ldx = dx * b.cos - dz * b.sin;
  const ldy = dy;
  const ldz = dx * b.sin + dz * b.cos;

  let tMin = 0;
  let tMax = maxDist;
  let nAxis = 0;
  let nSign = 1;

  // X slab
  if (Math.abs(ldx) < 1e-6) {
    if (lox < -b.hx || lox > b.hx) return null;
  } else {
    let t1 = (-b.hx - lox) / ldx;
    let t2 = (b.hx - lox) / ldx;
    let s = -1;
    if (t1 > t2) {
      [t1, t2] = [t2, t1];
      s = 1;
    }
    if (t1 > tMin) {
      tMin = t1;
      nAxis = 0;
      nSign = s;
    }
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  // Y slab
  if (Math.abs(ldy) < 1e-6) {
    if (loy < -b.hy || loy > b.hy) return null;
  } else {
    let t1 = (-b.hy - loy) / ldy;
    let t2 = (b.hy - loy) / ldy;
    let s = -1;
    if (t1 > t2) {
      [t1, t2] = [t2, t1];
      s = 1;
    }
    if (t1 > tMin) {
      tMin = t1;
      nAxis = 1;
      nSign = s;
    }
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  // Z slab
  if (Math.abs(ldz) < 1e-6) {
    if (loz < -b.hz || loz > b.hz) return null;
  } else {
    let t1 = (-b.hz - loz) / ldz;
    let t2 = (b.hz - loz) / ldz;
    let s = -1;
    if (t1 > t2) {
      [t1, t2] = [t2, t1];
      s = 1;
    }
    if (t1 > tMin) {
      tMin = t1;
      nAxis = 2;
      nSign = s;
    }
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  if (tMin < 0 || tMin > maxDist) return null;

  let lnx = 0;
  let lny = 0;
  let lnz = 0;
  if (nAxis === 0) lnx = nSign;
  else if (nAxis === 1) lny = nSign;
  else lnz = nSign;

  const nx = lnx * b.cos + lnz * b.sin;
  const ny = lny;
  const nz = -lnx * b.sin + lnz * b.cos;

  return { t: tMin, nx, ny, nz };
}

/** Ray-vs-vertical finite cylinder */
function intersectRayCylinder(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxDist: number,
  c: CylinderCollider,
): { t: number; nx: number; ny: number; nz: number } | null {
  const rx = ox - c.x;
  const rz = oz - c.z;
  const a = dx * dx + dz * dz;
  if (a < 1e-8) return null;
  const b = 2 * (rx * dx + rz * dz);
  const cc = rx * rx + rz * rz - c.radius * c.radius;
  const disc = b * b - 4 * a * cc;
  if (disc < 0) return null;
  const sqrtD = Math.sqrt(disc);
  const t = (-b - sqrtD) / (2 * a);
  if (t < 0 || t > maxDist) return null;
  const hy = oy + dy * t;
  if (hy < c.yMin || hy > c.yMax) return null;
  const hx = ox + dx * t - c.x;
  const hz = oz + dz * t - c.z;
  const len = Math.max(1e-5, Math.hypot(hx, hz));
  return { t, nx: hx / len, ny: 0, nz: hz / len };
}

/** Ray-vs-sphere (used for target head/sensor & sentinel core) */
function intersectRaySphere(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxDist: number,
  sx: number,
  sy: number,
  sz: number,
  radius: number,
): number | null {
  const rx = ox - sx;
  const ry = oy - sy;
  const rz = oz - sz;
  const b = rx * dx + ry * dy + rz * dz;
  const c = rx * rx + ry * ry + rz * rz - radius * radius;
  const disc = b * b - c;
  if (disc < 0) return null;
  const t = -b - Math.sqrt(disc);
  if (t < 0 || t > maxDist) return null;
  return t;
}

/**
 * Analytic combat raycast across world cover, trees, rocks, terrain, and dynamic combat targets.
 */
export function castCombatRay(
  origin: THREE.Vector3,
  dir: THREE.Vector3,
  maxRange: number,
  world: WorldData,
  targets: CombatTarget[],
  bots?: Array<{
    id: string;
    alive: boolean;
    x: number;
    y: number;
    z: number;
    bodyRadius: number;
    bodyHeight: number;
    headOffsetY: number;
    headRadius: number;
  }>,
): CombatRayHit | null {
  const ox = origin.x;
  const oy = origin.y;
  const oz = origin.z;
  const dx = dir.x;
  const dy = dir.y;
  const dz = dir.z;

  let bestT = maxRange;
  let bestNormal = new THREE.Vector3(0, 1, 0);
  let bestKind: CombatRayHit['kind'] = 'concrete';
  let bestTargetId: string | undefined;
  let bestBotId: string | undefined;
  let found = false;

  // 0. AI Battle Royale Operatives (head + torso hitboxes)
  if (bots) {
    for (let i = 0; i < bots.length; i++) {
      const bt = bots[i];
      if (!bt.alive) continue;
      const headY = bt.y + bt.headOffsetY;
      const tHead = intersectRaySphere(ox, oy, oz, dx, dy, dz, bestT, bt.x, headY, bt.z, bt.headRadius);
      if (tHead !== null && tHead < bestT) {
        bestT = tHead;
        bestKind = 'target_head';
        bestBotId = bt.id;
        bestTargetId = undefined;
        bestNormal.set(ox + dx * tHead - bt.x, oy + dy * tHead - headY, oz + dz * tHead - bt.z).normalize();
        found = true;
      }
      const tBody = intersectRayCylinder(ox, oy, oz, dx, dy, dz, bestT, {
        x: bt.x,
        z: bt.z,
        yMin: bt.y + 0.12,
        yMax: bt.y + bt.bodyHeight,
        radius: bt.bodyRadius,
        blocksCamera: false,
        surface: 'METAL',
      });
      if (tBody !== null && tBody.t < bestT) {
        bestT = tBody.t;
        bestKind = 'target_body';
        bestBotId = bt.id;
        bestTargetId = undefined;
        bestNormal.set(tBody.nx, tBody.ny, tBody.nz);
        found = true;
      }
    }
  }

  // 1. Dynamic combat targets (head hitbox prioritized slightly before body)
  for (let i = 0; i < targets.length; i++) {
    const tg = targets[i];
    if (!tg.alive) continue;

    // Head / Sensor Eye sphere
    const headY = tg.y + tg.headOffsetY;
    const tHead = intersectRaySphere(ox, oy, oz, dx, dy, dz, bestT, tg.x, headY, tg.z, tg.headRadius);
    if (tHead !== null && tHead < bestT) {
      bestT = tHead;
      bestKind = 'target_head';
      bestTargetId = tg.id;
      bestBotId = undefined;
      bestNormal.set(
        ox + dx * tHead - tg.x,
        oy + dy * tHead - headY,
        oz + dz * tHead - tg.z,
      ).normalize();
      found = true;
    }

    // Body cylinder
    const tBody = intersectRayCylinder(ox, oy, oz, dx, dy, dz, bestT, {
      x: tg.x,
      z: tg.z,
      yMin: tg.y + 0.15,
      yMax: tg.y + tg.bodyHeight,
      radius: tg.bodyRadius,
      blocksCamera: false,
      surface: 'METAL',
    });
    if (tBody !== null && tBody.t < bestT) {
      bestT = tBody.t;
      bestKind = 'target_body';
      bestTargetId = tg.id;
      bestBotId = undefined;
      bestNormal.set(tBody.nx, tBody.ny, tBody.nz);
      found = true;
    }
  }

  // 2. Buildings, walls, roofs, bridges, crates, containers, barriers
  for (let i = 0; i < world.boxColliders.length; i++) {
    const b = world.boxColliders[i];
    const hit = intersectRayOBB(ox, oy, oz, dx, dy, dz, bestT, b);
    if (hit !== null && hit.t < bestT) {
      bestT = hit.t;
      bestNormal.set(hit.nx, hit.ny, hit.nz);
      bestKind = b.surface === 'METAL' ? 'metal' : b.surface === 'SAND' || b.surface === 'GRASS' ? 'dirt' : 'concrete';
      bestTargetId = undefined;
      bestBotId = undefined;
      found = true;
    }
  }

  // 3. Tree trunks, poles, barrels, piers
  for (let i = 0; i < world.cylinderColliders.length; i++) {
    const c = world.cylinderColliders[i];
    const hit = intersectRayCylinder(ox, oy, oz, dx, dy, dz, bestT, c);
    if (hit !== null && hit.t < bestT) {
      bestT = hit.t;
      bestNormal.set(hit.nx, hit.ny, hit.nz);
      bestKind = c.surface === 'METAL' ? 'metal' : 'dirt';
      bestTargetId = undefined;
      bestBotId = undefined;
      found = true;
    }
  }

  // 4. Rocks / boulders
  for (let i = 0; i < world.rockColliders.length; i++) {
    const r = world.rockColliders[i];
    const avgR = (r.rx + r.rz) * 0.52;
    const hitT = intersectRaySphere(ox, oy, oz, dx, dy, dz, bestT, r.x, r.y, r.z, avgR);
    if (hitT !== null && hitT < bestT) {
      bestT = hitT;
      bestNormal.set(
        ox + dx * hitT - r.x,
        oy + dy * hitT - r.y,
        oz + dz * hitT - r.z,
      ).normalize();
      bestKind = 'concrete';
      bestTargetId = undefined;
      bestBotId = undefined;
      found = true;
    }
  }

  // 5. Terrain height march + binary refinement
  const step = 2.5;
  let prevT = 0;
  for (let t = step; t <= bestT; t += step) {
    const px = ox + dx * t;
    const py = oy + dy * t;
    const pz = oz + dz * t;
    if (py <= getTerrainHeight(px, pz)) {
      let lo = prevT;
      let hi = t;
      for (let iter = 0; iter < 5; iter++) {
        const mid = (lo + hi) * 0.5;
        if (oy + dy * mid <= getTerrainHeight(ox + dx * mid, oz + dz * mid)) {
          hi = mid;
        } else {
          lo = mid;
        }
      }
      if (hi < bestT) {
        bestT = hi;
        bestNormal.set(0, 1, 0);
        bestKind = 'dirt';
        bestTargetId = undefined;
        bestBotId = undefined;
        found = true;
      }
      break;
    }
    prevT = t;
  }

  if (!found) return null;

  return {
    distance: bestT,
    point: new THREE.Vector3(ox + dx * bestT, oy + dy * bestT, oz + dz * bestT),
    normal: bestNormal,
    kind: bestKind,
    targetId: bestTargetId,
    botId: bestBotId,
  };
}

/** Create initial fictional combat targets (Firing Range steel plates + Patrol Sentinel Drones) */
export function createInitialTargets(world: WorldData): CombatTarget[] {
  const targets: CombatTarget[] = [];

  // 5 Firing Range steel silhouette targets
  world.firingTargets.forEach(([tx, ty, tz], idx) => {
    targets.push({
      id: `range_target_${idx}`,
      label: `RANGE-${idx + 1}`,
      kind: 'range_plate',
      x: tx,
      baseY: ty,
      y: ty,
      z: tz,
      homeX: tx,
      homeZ: tz,
      patrolRadius: 0,
      patrolSpeed: 0,
      patrolPhase: 0,
      health: 100,
      maxHealth: 100,
      alive: true,
      respawnAt: 0,
      hitFlash: 0,
      bodyRadius: 0.42,
      bodyHeight: 1.65,
      headOffsetY: 1.84,
      headRadius: 0.25,
    });
  });

  // 12 Fictional Armored Sentinel Drones positioned across IRON ISLE landmarks
  const sentinelSpecs: Array<{ label: string; x: number; z: number; patrolR: number; speed: number }> = [
    // Immediate sightlines near Iron Bridge South/North approaches so combat is testable in seconds!
    { label: 'SENTINEL-01', x: -5.5, z: 22, patrolR: 1.8, speed: 0.65 },
    { label: 'SENTINEL-02', x: 6.2, z: 16, patrolR: 2.0, speed: 0.5 },
    { label: 'SENTINEL-03', x: 0.0, z: -6, patrolR: 3.2, speed: 0.55 },
    // Aegis Base
    { label: 'SENTINEL-A1', x: -10, z: -62, patrolR: 3.5, speed: 0.7 },
    { label: 'SENTINEL-A2', x: 10, z: -68, patrolR: 4.0, speed: 0.6 },
    { label: 'SENTINEL-A3', x: 4, z: -84, patrolR: 2.5, speed: 0.5 },
    // Harbor Yard
    { label: 'SENTINEL-B1', x: -84, z: 54, patrolR: 4.5, speed: 0.65 },
    { label: 'SENTINEL-B2', x: -78, z: 42, patrolR: 3.0, speed: 0.6 },
    // Ashwood
    { label: 'SENTINEL-C1', x: 82, z: 46, patrolR: 4.0, speed: 0.62 },
    { label: 'SENTINEL-C2', x: 76, z: 58, patrolR: 2.8, speed: 0.52 },
    // Outpost Bravo & Timber Mill
    { label: 'SENTINEL-D1', x: 78, z: -68, patrolR: 2.8, speed: 0.55 },
    { label: 'SENTINEL-E1', x: -86, z: -66, patrolR: 3.2, speed: 0.6 },
  ];

  sentinelSpecs.forEach((s, idx) => {
    const gy = getWalkableHeight(s.x, s.z);
    targets.push({
      id: `sentinel_${idx}`,
      label: s.label,
      kind: 'sentinel',
      x: s.x,
      baseY: gy,
      y: gy,
      z: s.z,
      homeX: s.x,
      homeZ: s.z,
      patrolRadius: s.patrolR,
      patrolSpeed: s.speed,
      patrolPhase: idx * 1.17,
      health: 100,
      maxHealth: 100,
      alive: true,
      respawnAt: 0,
      hitFlash: 0,
      bodyRadius: 0.52,
      bodyHeight: 1.55,
      headOffsetY: 1.82,
      headRadius: 0.3,
    });
  });

  return targets;
}

/** Generate world loot pickups including an immediate starter cache beside South Road spawn */
export function createWorldLoot(): LootSpawn[] {
  const base = generateInitialLoot();
  const makeExtra = (
    id: string,
    x: number,
    z: number,
    kind: LootSpawn['kind'],
    opts: Partial<LootSpawn>,
  ): LootSpawn => ({
    id,
    kind,
    position: [x, getWalkableHeight(x, z) + 0.3, z],
    amount: opts.amount ?? 1,
    weaponId: opts.weaponId,
    ammoType: opts.ammoType,
    armorLevel: opts.armorLevel,
    collected: false,
    compound: 'IRON BRIDGE SOUTH',
  });

  const starterCache: LootSpawn[] = [
    makeExtra('starter_smg', -2.8, 30.2, 'weapon', { weaponId: 'mk9_smg' }),
    makeExtra('starter_shotgun', 2.8, 30.2, 'weapon', { weaponId: 's12_shotgun' }),
    makeExtra('starter_dmr', -2.8, 27.6, 'weapon', { weaponId: 'm24_dmr' }),
    makeExtra('starter_ammo_ar', 2.8, 27.6, 'ammo', { ammoType: '5.56mm', amount: 56 }),
    makeExtra('starter_med', 0.0, 29.0, 'medkit', { amount: 1 }),
  ];

  return [...starterCache, ...base];
}

export function createDroppedWeaponLoot(
  weaponId: WeaponId,
  x: number,
  y: number,
  z: number,
): LootSpawn {
  return {
    id: `drop_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
    kind: 'weapon',
    position: [x, y + 0.32, z],
    weaponId,
    amount: 1,
    collected: false,
    compound: 'DROPPED GEAR',
  };
}
