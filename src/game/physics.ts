import {
  COMPOUNDS,
  ISLAND_RADIUS,
  WATER_LEVEL,
  getBridgeDeckHeight,
  getRoadFactor,
  getTerrainHeight,
} from '../data/islandLayout';
import {
  BoxCollider,
  ColliderSurface,
  WorldData,
  WorldRamp,
} from './worldData';

export const PLAYER_RADIUS = 0.38;
export const PLAYER_HEIGHT_STAND = 1.82;
export const PLAYER_HEIGHT_CROUCH = 1.24;
export const STEP_HEIGHT = 0.56;
export const GRAVITY = 23.0;
export const JUMP_VELOCITY = 8.4;

export interface MovementInput {
  forward: number; // -1..1
  right: number; // -1..1
  sprint: boolean;
  crouch: boolean;
  walk: boolean;
  jumpPressed: boolean;
}

export interface PhysicsState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  grounded: boolean;
  crouching: boolean;
  coyoteTimer: number;
  jumpBufferTimer: number;
  inWater: boolean;
  surface: ColliderSurface;
  lastLandingSpeed: number;
}

/** World (x,z) -> ramp local (lx,lz), checking if inside footprint and returning top height */
function sampleRampHeight(x: number, z: number, r: WorldRamp): number | null {
  const dx = x - r.cx;
  const dz = z - r.cz;
  const cos = Math.cos(r.rotY);
  const sin = Math.sin(r.rotY);
  const lx = dx * cos - dz * sin;
  const lz = dx * sin + dz * cos;
  const hw = r.width * 0.5;
  const hl = r.length * 0.5;
  if (Math.abs(lx) > hw + 0.12 || Math.abs(lz) > hl + 0.12) return null;
  const t = Math.max(0, Math.min(1, (lz + hl) / r.length));
  return r.yStart + (r.yEnd - r.yStart) * t;
}

/** Sample highest walkable support surface at (x, z) reachable from current feetY */
export function sampleGroundSupport(
  x: number,
  z: number,
  feetY: number,
  world: WorldData,
): { height: number; surface: ColliderSurface } {
  let bestY = getTerrainHeight(x, z);
  let surface: ColliderSurface = bestY < WATER_LEVEL + 0.65 ? 'SAND' : 'GRASS';
  if (bestY >= WATER_LEVEL + 0.2 && getRoadFactor(x, z) > 0.45) {
    surface = 'ASPHALT';
  }

  // Analytic bridge deck fallback (exact match with islandLayout)
  const bh = getBridgeDeckHeight(x, z);
  if (bh !== null && bh <= feetY + STEP_HEIGHT + 0.35 && bh > bestY) {
    bestY = bh;
    surface = 'ASPHALT';
  }

  // Smooth ramps (bridge approaches & watchtower stairs)
  for (let i = 0; i < world.ramps.length; i++) {
    const r = world.ramps[i];
    const ry = sampleRampHeight(x, z, r);
    if (ry !== null && ry <= feetY + STEP_HEIGHT + 0.45 && ry > bestY) {
      bestY = ry;
      surface = r.surface;
    }
  }

  // Solid walkable tops of boxes (floors, decks, crates, containers, roofs)
  for (let i = 0; i < world.boxColliders.length; i++) {
    const b = world.boxColliders[i];
    if (!b.walkableTop) continue;
    const topY = b.cy + b.hy;
    if (topY <= bestY || topY > feetY + STEP_HEIGHT) continue;
    // Quick broadphase
    const maxR = Math.max(b.hx, b.hz) + PLAYER_RADIUS * 0.9;
    if (Math.abs(x - b.cx) > maxR || Math.abs(z - b.cz) > maxR) continue;
    const dx = x - b.cx;
    const dz = z - b.cz;
    const lx = dx * b.cos - dz * b.sin;
    const lz = dx * b.sin + dz * b.cos;
    if (
      Math.abs(lx) <= b.hx + PLAYER_RADIUS * 0.65 &&
      Math.abs(lz) <= b.hz + PLAYER_RADIUS * 0.65
    ) {
      bestY = topY;
      surface = b.surface;
    }
  }

  return { height: bestY, surface };
}

/** Check if standing up would clip into an overhead box (roof/lintel/deck) */
export function hasHeadClearance(
  x: number,
  feetY: number,
  z: number,
  targetHeight: number,
  world: WorldData,
): boolean {
  const headY = feetY + targetHeight;
  for (let i = 0; i < world.boxColliders.length; i++) {
    const b = world.boxColliders[i];
    const botY = b.cy - b.hy;
    const topY = b.cy + b.hy;
    // Only care about boxes above waist and overlapping standing head
    if (botY <= feetY + PLAYER_HEIGHT_CROUCH - 0.1 || botY >= headY) continue;
    if (topY <= feetY + 0.5) continue;
    const dx = x - b.cx;
    const dz = z - b.cz;
    const lx = dx * b.cos - dz * b.sin;
    const lz = dx * b.sin + dz * b.cos;
    if (
      Math.abs(lx) < b.hx + PLAYER_RADIUS * 0.72 &&
      Math.abs(lz) < b.hz + PLAYER_RADIUS * 0.72
    ) {
      return false;
    }
  }
  return true;
}

/** Find lowest ceiling blocking upward jump */
function getCeilingHeight(
  x: number,
  feetY: number,
  z: number,
  currentHeight: number,
  world: WorldData,
): number {
  let ceiling = Infinity;
  for (let i = 0; i < world.boxColliders.length; i++) {
    const b = world.boxColliders[i];
    const botY = b.cy - b.hy;
    if (botY < feetY + currentHeight * 0.75 || botY >= ceiling) continue;
    const dx = x - b.cx;
    const dz = z - b.cz;
    const lx = dx * b.cos - dz * b.sin;
    const lz = dx * b.sin + dz * b.cos;
    if (
      Math.abs(lx) < b.hx + PLAYER_RADIUS * 0.65 &&
      Math.abs(lz) < b.hz + PLAYER_RADIUS * 0.65
    ) {
      ceiling = botY;
    }
  }
  return ceiling;
}

/** Resolve horizontal circle-vs-OBB pushout for a single box collider */
function pushOutBox(state: PhysicsState, b: BoxCollider, playerH: number) {
  const botY = b.cy - b.hy;
  const topY = b.cy + b.hy;
  // Ignore boxes strictly above head or below step-up height
  if (botY >= state.y + playerH - 0.05) return;
  if (topY <= state.y + STEP_HEIGHT) return;

  const maxR = Math.max(b.hx, b.hz) + PLAYER_RADIUS + 0.25;
  const dx = state.x - b.cx;
  const dz = state.z - b.cz;
  if (Math.abs(dx) > maxR || Math.abs(dz) > maxR) return;

  const lx = dx * b.cos - dz * b.sin;
  const lz = dx * b.sin + dz * b.cos;

  // Closest point on box XZ footprint
  const clampedX = Math.max(-b.hx, Math.min(b.hx, lx));
  const clampedZ = Math.max(-b.hz, Math.min(b.hz, lz));

  let diffX = lx - clampedX;
  let diffZ = lz - clampedZ;
  const distSq = diffX * diffX + diffZ * diffZ;

  if (distSq >= PLAYER_RADIUS * PLAYER_RADIUS) return;

  let pushLx = 0;
  let pushLz = 0;

  if (distSq > 1e-8) {
    const dist = Math.sqrt(distSq);
    const overlap = PLAYER_RADIUS - dist;
    pushLx = (diffX / dist) * overlap;
    pushLz = (diffZ / dist) * overlap;
  } else {
    // Center is inside box; eject along shortest face
    const penX = b.hx - Math.abs(lx) + PLAYER_RADIUS;
    const penZ = b.hz - Math.abs(lz) + PLAYER_RADIUS;
    if (penX < penZ) {
      pushLx = (lx >= 0 ? 1 : -1) * penX;
    } else {
      pushLz = (lz >= 0 ? 1 : -1) * penZ;
    }
  }

  // Transform push vector back to world XZ
  state.x += pushLx * b.cos + pushLz * b.sin;
  state.z += -pushLx * b.sin + pushLz * b.cos;
}

/** Resolve horizontal collisions against boxes, cylinders (trees, poles, piers), rocks & island edge */
function resolveHorizontalCollisions(state: PhysicsState, world: WorldData, playerH: number) {
  for (let pass = 0; pass < 3; pass++) {
    // 1. Buildings, walls, containers, crates, railings, barriers
    for (let i = 0; i < world.boxColliders.length; i++) {
      pushOutBox(state, world.boxColliders[i], playerH);
    }

    // 2. Tree trunks, light poles, radio masts, barrels, bridge piers
    for (let i = 0; i < world.cylinderColliders.length; i++) {
      const c = world.cylinderColliders[i];
      if (c.yMin >= state.y + playerH - 0.08 || c.yMax <= state.y + 0.15) continue;
      const dx = state.x - c.x;
      const dz = state.z - c.z;
      const minDist = PLAYER_RADIUS + c.radius;
      const distSq = dx * dx + dz * dz;
      if (distSq < minDist * minDist) {
        if (distSq > 1e-8) {
          const dist = Math.sqrt(distSq);
          const push = minDist - dist;
          state.x += (dx / dist) * push;
          state.z += (dz / dist) * push;
        } else {
          state.x += minDist;
        }
      }
    }

    // 3. Boulders / rocks
    for (let i = 0; i < world.rockColliders.length; i++) {
      const r = world.rockColliders[i];
      if (r.y + r.ry <= state.y + 0.35 || r.y - r.ry >= state.y + playerH) continue;
      const dx = state.x - r.x;
      const dz = state.z - r.z;
      const effRx = r.rx + PLAYER_RADIUS;
      const effRz = r.rz + PLAYER_RADIUS;
      const nx = dx / effRx;
      const nz = dz / effRz;
      const ellipSq = nx * nx + nz * nz;
      if (ellipSq < 1 && ellipSq > 1e-8) {
        const scale = 1 / Math.sqrt(ellipSq);
        state.x = r.x + dx * scale;
        state.z = r.z + dz * scale;
      }
    }

    // 4. Outer coastline boundary (keep player on island shore, never falling off map)
    const distFromCenter = Math.hypot(state.x, state.z);
    const maxPlayRadius = ISLAND_RADIUS - 12;
    if (distFromCenter > maxPlayRadius) {
      const scale = maxPlayRadius / distFromCenter;
      state.x *= scale;
      state.z *= scale;
    }
  }
}

export function stepPlayerPhysics(
  state: PhysicsState,
  input: MovementInput,
  cameraYaw: number,
  dt: number,
  world: WorldData,
): { horizontalSpeed: number; landed: boolean; jumped: boolean; desiredDirX: number; desiredDirZ: number } {
  state.lastLandingSpeed = 0;

  // Crouch state with overhead clearance check before standing back up
  if (input.crouch) {
    state.crouching = true;
  } else if (state.crouching && hasHeadClearance(state.x, state.y, state.z, PLAYER_HEIGHT_STAND, world)) {
    state.crouching = false;
  }

  const playerH = state.crouching ? PLAYER_HEIGHT_CROUCH : PLAYER_HEIGHT_STAND;

  // Jump buffer & coyote time for ultra-responsive jumping
  if (input.jumpPressed) {
    state.jumpBufferTimer = 0.14;
  } else {
    state.jumpBufferTimer = Math.max(0, state.jumpBufferTimer - dt);
  }

  if (state.grounded) {
    state.coyoteTimer = 0.11;
  } else {
    state.coyoteTimer = Math.max(0, state.coyoteTimer - dt);
  }

  // Build world-space movement direction relative to camera yaw
  const fwdX = -Math.sin(cameraYaw);
  const fwdZ = -Math.cos(cameraYaw);
  const rgtX = Math.cos(cameraYaw);
  const rgtZ = -Math.sin(cameraYaw);

  let wishX = fwdX * input.forward + rgtX * input.right;
  let wishZ = fwdZ * input.forward + rgtZ * input.right;
  const wishLen = Math.hypot(wishX, wishZ);
  if (wishLen > 1e-4) {
    wishX /= wishLen;
    wishZ /= wishLen;
  }

  // Movement speed tiers:
  // Crouch: 2.35 m/s | Walk: 2.85 m/s | Run (default WASD): 5.35 m/s | Sprint (Shift): 8.15 m/s
  const waterMult = state.inWater ? 0.68 : 1.0;
  let maxSpeed = 5.35;
  if (state.crouching) maxSpeed = 2.35;
  else if (input.walk) maxSpeed = 2.85;
  else if (input.sprint && wishLen > 0.1 && input.forward >= -0.25) maxSpeed = 8.15;
  maxSpeed *= waterMult;

  const targetVx = wishX * maxSpeed;
  const targetVz = wishZ * maxSpeed;

  // Crisp ground acceleration/deceleration; lighter steering in air
  const accel = state.grounded ? (wishLen > 0.1 ? 16.5 : 18.0) : wishLen > 0.1 ? 5.8 : 1.8;
  const blend = 1 - Math.exp(-accel * dt);
  state.vx += (targetVx - state.vx) * blend;
  state.vz += (targetVz - state.vz) * blend;

  // Execute buffered jump if within coyote time
  let jumped = false;
  if (state.jumpBufferTimer > 0 && state.coyoteTimer > 0) {
    // Allow jumping from crouch and automatically standing if clear
    state.vy = state.crouching ? JUMP_VELOCITY * 0.88 : JUMP_VELOCITY;
    state.grounded = false;
    state.coyoteTimer = 0;
    state.jumpBufferTimer = 0;
    jumped = true;
  }

  // Horizontal integration + collision sub-stepping for zero tunneling at sprint speed
  const moveDist = Math.hypot(state.vx, state.vz) * dt;
  const subSteps = Math.max(1, Math.ceil(moveDist / 0.25));
  const subDt = dt / subSteps;
  for (let s = 0; s < subSteps; s++) {
    state.x += state.vx * subDt;
    state.z += state.vz * subDt;
    resolveHorizontalCollisions(state, world, playerH);
  }

  // Vertical integration
  const wasGrounded = state.grounded;
  state.vy -= GRAVITY * dt;
  state.y += state.vy * dt;

  // Ceiling collision when rising
  if (state.vy > 0) {
    const ceilY = getCeilingHeight(state.x, state.y, state.z, playerH, world);
    if (state.y + playerH > ceilY) {
      state.y = ceilY - playerH;
      state.vy = Math.min(0, state.vy);
    }
  }

  // Ground support check
  const support = sampleGroundSupport(state.x, state.z, state.y + (wasGrounded ? 0.18 : 0.04), world);
  const snapAllowance = wasGrounded && !jumped ? 0.48 : 0.05;

  let landed = false;
  if (state.y <= support.height + snapAllowance && state.vy <= 0.15) {
    if (!wasGrounded && state.vy < -3.2) {
      landed = true;
      state.lastLandingSpeed = Math.abs(state.vy);
    }
    state.y = support.height;
    state.vy = 0;
    state.grounded = true;
    state.surface = support.surface;
  } else {
    state.grounded = false;
  }

  // River / Ocean shallow water detection (keep feet above seabed)
  state.inWater = state.y < WATER_LEVEL - 0.12;
  if (state.y < -1.15) {
    state.y = -1.15;
    if (state.vy < 0) state.vy = 0;
    state.grounded = true;
    state.surface = 'SAND';
  }

  const horizontalSpeed = Math.hypot(state.vx, state.vz);
  return {
    horizontalSpeed,
    landed,
    jumped,
    desiredDirX: wishX,
    desiredDirZ: wishZ,
  };
}

/** Ray-vs-OBB slab intersection in box local space */
function intersectRayBox(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxDist: number,
  b: BoxCollider,
): number | null {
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

  // X slab
  if (Math.abs(ldx) < 1e-6) {
    if (lox < -b.hx || lox > b.hx) return null;
  } else {
    let t1 = (-b.hx - lox) / ldx;
    let t2 = (b.hx - lox) / ldx;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  // Y slab
  if (Math.abs(ldy) < 1e-6) {
    if (loy < -b.hy || loy > b.hy) return null;
  } else {
    let t1 = (-b.hy - loy) / ldy;
    let t2 = (b.hy - loy) / ldy;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  // Z slab
  if (Math.abs(ldz) < 1e-6) {
    if (loz < -b.hz || loz > b.hz) return null;
  } else {
    let t1 = (-b.hz - loz) / ldz;
    let t2 = (b.hz - loz) / ldz;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  return tMin >= 0 && tMin <= maxDist ? tMin : null;
}

/**
 * Collision-aware camera raycast from pivot toward desired camera position.
 * Checks solid buildings/walls/roofs AND samples terrain height so camera never clips.
 */
export function resolveCameraCollision(
  px: number,
  py: number,
  pz: number,
  tx: number,
  ty: number,
  tz: number,
  world: WorldData,
  minDist = 1.05,
  padding = 0.28,
): [number, number, number] {
  const vx = tx - px;
  const vy = ty - py;
  const vz = tz - pz;
  const fullDist = Math.hypot(vx, vy, vz);
  if (fullDist < 0.05) return [tx, ty, tz];

  const dx = vx / fullDist;
  const dy = vy / fullDist;
  const dz = vz / fullDist;

  let bestT = fullDist;

  // Check world box colliders
  for (let i = 0; i < world.boxColliders.length; i++) {
    const b = world.boxColliders[i];
    if (!b.blocksCamera) continue;
    // Quick sphere broadphase
    const rad = Math.hypot(b.hx, b.hy, b.hz) + fullDist;
    if (
      Math.abs(px - b.cx) > rad ||
      Math.abs(py - b.cy) > rad ||
      Math.abs(pz - b.cz) > rad
    ) {
      continue;
    }
    const hit = intersectRayBox(px, py, pz, dx, dy, dz, bestT, b);
    if (hit !== null && hit - padding < bestT) {
      bestT = Math.max(minDist, hit - padding);
    }
  }

  // Clamp ray point above terrain & bridge decks
  let outX = px + dx * bestT;
  let outY = py + dy * bestT;
  let outZ = pz + dz * bestT;

  const groundAtCam = Math.max(getTerrainHeight(outX, outZ), WATER_LEVEL);
  if (outY < groundAtCam + 0.35) {
    outY = groundAtCam + 0.35;
  }

  // Also check midpoint so steep hills don't clip through near plane
  const midX = (px + outX) * 0.5;
  const midZ = (pz + outZ) * 0.5;
  const midGround = getTerrainHeight(midX, midZ);
  const midY = (py + outY) * 0.5;
  if (midY < midGround + 0.25) {
    outY += midGround + 0.25 - midY;
  }

  return [outX, outY, outZ];
}

/** Identify nearest compound / sector name for HUD compass display */
export function getSectorInfo(x: number, z: number): { code: string; name: string } {
  for (let i = 0; i < COMPOUNDS.length; i++) {
    const c = COMPOUNDS[i];
    if (Math.hypot(x - c.centerX, z - c.centerZ) <= c.radius + 8) {
      return { code: c.code, name: c.name };
    }
  }
  if (Math.abs(x) < 12 && z > -24 && z < 36) {
    return { code: 'BRG-01', name: 'IRON BRIDGE' };
  }
  if (Math.abs(x + 85) < 12 && z > -32 && z < 20) {
    return { code: 'BRG-02', name: 'WEST CROSSING' };
  }
  if (x < -15 && z < -10) return { code: 'NW-SEC', name: 'TIMBERLINE WOODS' };
  if (x > 15 && z < -10) return { code: 'NE-SEC', name: 'NORTH RIDGE' };
  if (x < -15 && z > 15) return { code: 'SW-SEC', name: 'WESTERN MARSH' };
  if (x > 15 && z > 15) return { code: 'SE-SEC', name: 'COASTAL FLATS' };
  return { code: 'ISL-00', name: 'IRON ISLE' };
}
