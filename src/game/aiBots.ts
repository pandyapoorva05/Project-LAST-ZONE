import * as THREE from 'three';
import { BOT_CALLSIGNS, OPERATIVE_SKINS, WEAPONS } from '../data/catalog';
import {
  BOT_SPAWN_POINTS,
  COMPOUNDS,
  ISLAND_RADIUS,
  getTerrainHeight,
  getWalkableHeight,
} from '../data/islandLayout';
import { BotDifficulty, WeaponId, ZoneState } from '../types/game';
import { WorldLootItem } from './lootSystem';
import { DIFFICULTY_META, isOutsideZone } from './matchSystem';
import { PhysicsState, sampleGroundSupport } from './physics';
import { WorldData } from './worldData';

export type BotFsmState = 'loot' | 'explore' | 'zone_move' | 'engage' | 'retreat';

export interface AiBot {
  id: string;
  callsign: string;
  difficulty: BotDifficulty;
  skinId: string;
  alive: boolean;
  health: number;
  maxHealth: number;
  armor: number;
  maxArmor: number;
  medkits: number;
  weaponId: WeaponId;
  kills: number;
  // Spatial & movement
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  vy: number;
  grounded: boolean;
  // Tactical AI state
  fsm: BotFsmState;
  goalX: number;
  goalZ: number;
  targetLootUid: string | null;
  targetEnemyId: string | null; // 'player' or another bot id
  strafeSign: number;
  strafeTimer: number;
  thinkTimer: number;
  fireCooldown: number;
  reactionTimer: number;
  healTimer: number;
  hitFlash: number;
  stuckTimer: number;
  lastX: number;
  lastZ: number;
  avoidAngleOffset: number;
  waypointIdx: number;
  deathTime: number;
  // Hitbox dims (matches CharacterRig scale)
  bodyRadius: number;
  bodyHeight: number;
  headOffsetY: number;
  headRadius: number;
}

const COMPOUND_WAYPOINTS: Array<[number, number]> = COMPOUNDS.filter(
  (c) => c.id !== 'training_range',
).map((c) => [c.centerX, c.centerZ]);

const WEAPON_POWER: Record<WeaponId, number> = {
  p45_pistol: 1,
  mk9_smg: 2,
  s12_shotgun: 2.5,
  k14_ar: 3.5,
  m24_dmr: 4,
};

function wrapAngle(a: number): number {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

/** Deterministic shuffled spawn of 10..15 tactical AI operatives across IRON ISLE */
export function createAiBots(
  count: number,
  difficulty: BotDifficulty,
  world: WorldData,
): AiBot[] {
  const clamped = Math.max(10, Math.min(15, Math.round(count)));
  const meta = DIFFICULTY_META[difficulty];
  const bots: AiBot[] = [];

  // Copy & shuffle spawn points so every match places opponents differently
  const spawns = [...BOT_SPAWN_POINTS];
  for (let i = spawns.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [spawns[i], spawns[j]] = [spawns[j], spawns[i]];
  }

  for (let i = 0; i < clamped; i++) {
    const sp = spawns[i % spawns.length];
    const jx = sp[0] + (Math.random() - 0.5) * 8;
    const jz = sp[1] + (Math.random() - 0.5) * 8;
    const y = sampleGroundSupport(jx, jz, getWalkableHeight(jx, jz) + 1.0, world).height;
    const skin = OPERATIVE_SKINS[i % OPERATIVE_SKINS.length];
    const wp = COMPOUND_WAYPOINTS[Math.floor(Math.random() * COMPOUND_WAYPOINTS.length)];

    bots.push({
      id: `bot_${i}`,
      callsign: BOT_CALLSIGNS[i % BOT_CALLSIGNS.length],
      difficulty,
      skinId: skin.id,
      alive: true,
      health: meta.hp,
      maxHealth: meta.hp,
      armor: meta.startArmor,
      maxArmor: Math.max(40, meta.startArmor),
      medkits: difficulty === 'veteran' ? 2 : 1,
      weaponId: i % 3 === 0 ? 'mk9_smg' : 'p45_pistol',
      kills: 0,
      x: jx,
      y,
      z: jz,
      yaw: Math.random() * Math.PI * 2,
      speed: 0,
      vy: 0,
      grounded: true,
      fsm: 'loot',
      goalX: wp[0],
      goalZ: wp[1],
      targetLootUid: null,
      targetEnemyId: null,
      strafeSign: Math.random() < 0.5 ? -1 : 1,
      strafeTimer: 1.5 + Math.random() * 2,
      thinkTimer: (i * 0.03) % 0.16, // Staggered AI ticks for silky 60fps!
      fireCooldown: 0.4 + Math.random() * 0.6,
      reactionTimer: meta.reactionSec,
      healTimer: 0,
      hitFlash: 0,
      stuckTimer: 0,
      lastX: jx,
      lastZ: jz,
      avoidAngleOffset: 0,
      waypointIdx: i % COMPOUND_WAYPOINTS.length,
      deathTime: 0,
      bodyRadius: 0.44,
      bodyHeight: 1.52,
      headOffsetY: 1.66,
      headRadius: 0.24,
    });
  }

  return bots;
}

/** Check line-of-sight between two points against solid world boxes (buildings, containers, barriers) */
function hasLineOfSight(
  x1: number,
  y1: number,
  z1: number,
  x2: number,
  y2: number,
  z2: number,
  world: WorldData,
): boolean {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dz = z2 - z1;
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 1.2) return true;
  const ndx = dx / dist;
  const ndy = dy / dist;
  const ndz = dz / dist;

  // Quick box slab check (ignoring non-camera-blocking small props for speed)
  for (let i = 0; i < world.boxColliders.length; i++) {
    const b = world.boxColliders[i];
    if (!b.blocksCamera) continue;
    const minX = Math.min(x1, x2) - b.hx - 0.5;
    const maxX = Math.max(x1, x2) + b.hx + 0.5;
    const minZ = Math.min(z1, z2) - b.hz - 0.5;
    const maxZ = Math.max(z1, z2) + b.hz + 0.5;
    if (b.cx < minX || b.cx > maxX || b.cz < minZ || b.cz > maxZ) continue;

    const rx = x1 - b.cx;
    const ry = y1 - b.cy;
    const rz = z1 - b.cz;
    const lox = rx * b.cos - rz * b.sin;
    const loz = rx * b.sin + rz * b.cos;
    const ldx = ndx * b.cos - ndz * b.sin;
    const ldz = ndx * b.sin + ndz * b.cos;

    let tMin = 0;
    let tMax = dist - 0.3;

    if (Math.abs(ldx) < 1e-6) {
      if (lox < -b.hx || lox > b.hx) continue;
    } else {
      let t1 = (-b.hx - lox) / ldx;
      let t2 = (b.hx - lox) / ldx;
      if (t1 > t2) [t1, t2] = [t2, t1];
      tMin = Math.max(tMin, t1);
      tMax = Math.min(tMax, t2);
      if (tMin > tMax) continue;
    }
    if (Math.abs(ndy) < 1e-6) {
      if (ry < -b.hy || ry > b.hy) continue;
    } else {
      let t1 = (-b.hy - ry) / ndy;
      let t2 = (b.hy - ry) / ndy;
      if (t1 > t2) [t1, t2] = [t2, t1];
      tMin = Math.max(tMin, t1);
      tMax = Math.min(tMax, t2);
      if (tMin > tMax) continue;
    }
    if (Math.abs(ldz) < 1e-6) {
      if (loz < -b.hz || loz > b.hz) continue;
    } else {
      let t1 = (-b.hz - loz) / ldz;
      let t2 = (b.hz - loz) / ldz;
      if (t1 > t2) [t1, t2] = [t2, t1];
      tMin = Math.max(tMin, t1);
      tMax = Math.min(tMax, t2);
      if (tMin > tMax) continue;
    }
    if (tMin >= 0 && tMin <= dist - 0.3) return false;
  }

  // Coarse terrain ridge occlusion check
  const samples = Math.min(8, Math.floor(dist / 7));
  for (let s = 1; s < samples; s++) {
    const f = s / samples;
    const sx = x1 + dx * f;
    const sy = y1 + dy * f;
    const sz = z1 + dz * f;
    if (sy < getTerrainHeight(sx, sz) - 0.35) return false;
  }
  return true;
}

/** Simple horizontal pushout so AI bots never walk through walls, trees, or boulders */
function collideBotWithWorld(bot: AiBot, world: WorldData) {
  const r = 0.4;
  const h = 1.75;
  for (let i = 0; i < world.boxColliders.length; i++) {
    const b = world.boxColliders[i];
    if (b.cy - b.hy >= bot.y + h - 0.1 || b.cy + b.hy <= bot.y + 0.56) continue;
    const dx = bot.x - b.cx;
    const dz = bot.z - b.cz;
    const maxR = Math.max(b.hx, b.hz) + r + 0.2;
    if (Math.abs(dx) > maxR || Math.abs(dz) > maxR) continue;
    const lx = dx * b.cos - dz * b.sin;
    const lz = dx * b.sin + dz * b.cos;
    const cx = Math.max(-b.hx, Math.min(b.hx, lx));
    const cz = Math.max(-b.hz, Math.min(b.hz, lz));
    const ox = lx - cx;
    const oz = lz - cz;
    const dSq = ox * ox + oz * oz;
    if (dSq >= r * r) continue;
    let plx = 0;
    let plz = 0;
    if (dSq > 1e-6) {
      const d = Math.sqrt(dSq);
      plx = (ox / d) * (r - d);
      plz = (oz / d) * (r - d);
    } else {
      plx = lx >= 0 ? b.hx - lx + r : -b.hx - lx - r;
    }
    bot.x += plx * b.cos + plz * b.sin;
    bot.z += -plx * b.sin + plz * b.cos;
  }

  for (let i = 0; i < world.cylinderColliders.length; i++) {
    const c = world.cylinderColliders[i];
    if (c.yMin >= bot.y + h || c.yMax <= bot.y + 0.2) continue;
    const dx = bot.x - c.x;
    const dz = bot.z - c.z;
    const minD = r + c.radius;
    const dSq = dx * dx + dz * dz;
    if (dSq < minD * minD && dSq > 1e-6) {
      const d = Math.sqrt(dSq);
      const push = minD - d;
      bot.x += (dx / d) * push;
      bot.z += (dz / d) * push;
    }
  }

  const distCenter = Math.hypot(bot.x, bot.z);
  const maxR = ISLAND_RADIUS - 14;
  if (distCenter > maxR && distCenter > 0.01) {
    bot.x = (bot.x / distCenter) * maxR;
    bot.z = (bot.z / distCenter) * maxR;
  }
}

export interface BotShotEvent {
  shooterId: string;
  shooterName: string;
  weaponId: WeaponId;
  sx: number;
  sy: number;
  sz: number;
  ex: number;
  ey: number;
  ez: number;
  hitPlayer: boolean;
  hitBotId?: string;
  damage: number;
  headshot: boolean;
}

export interface BotEliminationEvent {
  killerName: string;
  victimName: string;
  weaponCode: string;
  headshot: boolean;
  victimId: string;
  isPlayerKiller: boolean;
}

/**
 * Steps all AI opponents with staggered brain ticks (~7Hz) and smooth 60Hz locomotion.
 * Returns tracer shot events and elimination events for match/HUD updates.
 */
export function stepAllAiBots(params: {
  bots: AiBot[];
  dt: number;
  world: WorldData;
  loot: WorldLootItem[];
  zone: ZoneState;
  player: { x: number; y: number; z: number; alive: boolean };
  onLootCollected: () => void;
}): { shots: BotShotEvent[]; eliminations: BotEliminationEvent[] } {
  const { bots, dt, world, loot, zone, player, onLootCollected } = params;
  const shots: BotShotEvent[] = [];
  const eliminations: BotEliminationEvent[] = [];

  for (let i = 0; i < bots.length; i++) {
    const bot = bots[i];
    if (!bot.alive) continue;

    const meta = DIFFICULTY_META[bot.difficulty];
    if (bot.hitFlash > 0) bot.hitFlash = Math.max(0, bot.hitFlash - dt * 5.0);
    if (bot.fireCooldown > 0) bot.fireCooldown -= dt;
    bot.strafeTimer -= dt;
    if (bot.strafeTimer <= 0) {
      bot.strafeTimer = 1.4 + Math.random() * 2.2;
      bot.strafeSign *= -1;
    }

    // Apply safe-zone hazard damage directly to bots outside the ring
    if (isOutsideZone(bot.x, bot.z, zone)) {
      bot.health -= zone.damagePerSec * dt;
      if (bot.health <= 0) {
        bot.health = 0;
        bot.alive = false;
        bot.deathTime = performance.now();
        eliminations.push({
          killerName: 'ZONE',
          victimName: bot.callsign,
          weaponCode: 'HAZARD',
          headshot: false,
          victimId: bot.id,
          isPlayerKiller: false,
        });
        continue;
      }
    }

    // ---------- STAGGERED AI BRAIN TICK ----------
    bot.thinkTimer -= dt;
    if (bot.thinkTimer <= 0) {
      bot.thinkTimer = 0.14 + Math.random() * 0.08;

      const distToTargetZone = Math.hypot(bot.x - zone.targetCenterX, bot.z - zone.targetCenterZ);
      const outsideNow = isOutsideZone(bot.x, bot.z, zone);
      const needRotate =
        outsideNow || (zone.shrinking && distToTargetZone > Math.max(6, zone.targetRadius * 0.85));

      // 1. Scan nearest visible threat (player or rival bot)
      let bestEnemyId: string | null = null;
      let bestEnemyDist = meta.sightRange;
      let bestEnemyX = 0;
      let bestEnemyY = 0;
      let bestEnemyZ = 0;

      if (player.alive) {
        const dp = Math.hypot(player.x - bot.x, player.z - bot.z);
        if (dp < bestEnemyDist) {
          if (hasLineOfSight(bot.x, bot.y + 1.5, bot.z, player.x, player.y + 1.35, player.z, world)) {
            bestEnemyId = 'player';
            bestEnemyDist = dp;
            bestEnemyX = player.x;
            bestEnemyY = player.y;
            bestEnemyZ = player.z;
          }
        }
      }

      for (let j = 0; j < bots.length; j++) {
        if (i === j) continue;
        const other = bots[j];
        if (!other.alive) continue;
        const db = Math.hypot(other.x - bot.x, other.z - bot.z);
        if (db < bestEnemyDist) {
          if (hasLineOfSight(bot.x, bot.y + 1.5, bot.z, other.x, other.y + 1.35, other.z, world)) {
            bestEnemyId = other.id;
            bestEnemyDist = db;
            bestEnemyX = other.x;
            bestEnemyY = other.y;
            bestEnemyZ = other.z;
          }
        }
      }

      // 2. Determine FSM Priority
      if (bot.health < 45 && bot.medkits > 0 && !outsideNow && bestEnemyDist > 22) {
        bot.fsm = 'retreat';
      } else if (needRotate && (outsideNow || bestEnemyId === null)) {
        bot.fsm = 'zone_move';
        const ang = Math.random() * Math.PI * 2;
        const r = Math.min(Math.max(4, zone.targetRadius * 0.55), 32);
        if (Math.hypot(bot.goalX - zone.targetCenterX, bot.goalZ - zone.targetCenterZ) > Math.max(8, zone.targetRadius * 0.8)) {
          bot.goalX = zone.targetCenterX + Math.cos(ang) * r;
          bot.goalZ = zone.targetCenterZ + Math.sin(ang) * r;
        }
      } else if (bestEnemyId) {
        if (bot.targetEnemyId !== bestEnemyId) {
          bot.targetEnemyId = bestEnemyId;
          bot.reactionTimer = meta.reactionSec;
        }
        bot.fsm = 'engage';
        bot.goalX = bestEnemyX;
        bot.goalZ = bestEnemyZ;
      } else {
        bot.targetEnemyId = null;
        // Look for nearby uncollected loot (better weapon, armor, or medkit)
        let bestLoot: WorldLootItem | null = null;
        let bestLootDist = 36;
        const curPower = WEAPON_POWER[bot.weaponId];
        for (let k = 0; k < loot.length; k++) {
          const it = loot[k];
          if (it.collected) continue;
          const usefulWeapon = it.category === 'weapon' && it.weaponId && WEAPON_POWER[it.weaponId] > curPower;
          const usefulMed = it.category === 'medical' && bot.medkits < 2;
          const usefulArmor = it.category === 'equipment' && bot.armor < 60;
          if (!usefulWeapon && !usefulMed && !usefulArmor) continue;
          const dl = Math.hypot(it.position[0] - bot.x, it.position[2] - bot.z);
          if (dl < bestLootDist) {
            bestLootDist = dl;
            bestLoot = it;
          }
        }

        if (bestLoot) {
          bot.fsm = 'loot';
          bot.targetLootUid = bestLoot.uid;
          bot.goalX = bestLoot.position[0];
          bot.goalZ = bestLoot.position[2];
        } else {
          bot.fsm = 'explore';
          bot.targetLootUid = null;
          if (Math.hypot(bot.goalX - bot.x, bot.goalZ - bot.z) < 8) {
            bot.waypointIdx = (bot.waypointIdx + 1 + Math.floor(Math.random() * 2)) % COMPOUND_WAYPOINTS.length;
            const wp = COMPOUND_WAYPOINTS[bot.waypointIdx];
            // Bias exploration inside current safe zone
            const dWp = Math.hypot(wp[0] - zone.targetCenterX, wp[1] - zone.targetCenterZ);
            if (dWp < Math.max(20, zone.radius * 0.9)) {
              bot.goalX = wp[0] + (Math.random() - 0.5) * 14;
              bot.goalZ = wp[1] + (Math.random() - 0.5) * 14;
            } else {
              bot.goalX = zone.targetCenterX + (Math.random() - 0.5) * Math.max(12, zone.targetRadius * 0.7);
              bot.goalZ = zone.targetCenterZ + (Math.random() - 0.5) * Math.max(12, zone.targetRadius * 0.7);
            }
          }
        }
      }

      // 3. Collect loot when close
      if (bot.targetLootUid) {
        const it = loot.find((l) => l.uid === bot.targetLootUid && !l.collected);
        if (it && Math.hypot(it.position[0] - bot.x, it.position[2] - bot.z) < 2.6) {
          it.collected = true;
          onLootCollected();
          if (it.category === 'weapon' && it.weaponId) {
            bot.weaponId = it.weaponId;
          } else if (it.category === 'medical') {
            bot.medkits += 1;
          } else if (it.category === 'equipment') {
            bot.maxArmor = Math.max(bot.maxArmor, 70);
            bot.armor = Math.min(bot.maxArmor, bot.armor + 35);
          }
          bot.targetLootUid = null;
        }
      }

      // Unused var guard
      void bestEnemyY;
    }

    // ---------- RETREAT HEALING ----------
    if (bot.fsm === 'retreat' && bot.medkits > 0) {
      bot.healTimer += dt;
      bot.speed = 1.6;
      if (bot.healTimer >= 2.8) {
        bot.healTimer = 0;
        bot.medkits -= 1;
        bot.health = Math.min(bot.maxHealth, bot.health + 45);
        bot.fsm = 'explore';
      }
    } else {
      bot.healTimer = 0;
    }

    // ---------- LOCOMOTION & STEERING ----------
    let moveDirX = 0;
    let moveDirZ = 0;
    let targetSpeed = 0;

    if (bot.fsm === 'engage' && bot.targetEnemyId) {
      const tx = bot.goalX;
      const tz = bot.goalZ;
      const dx = tx - bot.x;
      const dz = tz - bot.z;
      const dist = Math.max(0.1, Math.hypot(dx, dz));
      const aimYaw = Math.atan2(-dx, -dz);
      bot.yaw += wrapAngle(aimYaw - bot.yaw) * (1 - Math.exp(-10 * dt));

      // Tactical strafing + range maintenance
      const perpX = -dz / dist;
      const perpZ = dx / dist;
      const push = dist > 26 ? 0.55 : dist < 11 ? -0.45 : 0;
      moveDirX = perpX * bot.strafeSign + (dx / dist) * push;
      moveDirZ = perpZ * bot.strafeSign + (dz / dist) * push;
      targetSpeed = 3.2 * meta.moveSpeedMult;

      // Reaction delay before firing
      bot.reactionTimer -= dt;
      if (bot.reactionTimer <= 0 && bot.fireCooldown <= 0) {
        const w = WEAPONS[bot.weaponId];
        bot.fireCooldown = Math.max(0.24, (1 / w.fireRate) * (1.8 / meta.fireRateMult));

        // Check enemy live position
        let ex = tx;
        let ey = bot.y + 1.25;
        let ez = tz;
        let targetIsPlayer = false;
        let targetBot: AiBot | null = null;

        if (bot.targetEnemyId === 'player' && player.alive) {
          ex = player.x;
          ey = player.y + 1.2;
          ez = player.z;
          targetIsPlayer = true;
        } else {
          const found = bots.find((b) => b.id === bot.targetEnemyId && b.alive);
          if (found) {
            ex = found.x;
            ey = found.y + 1.2;
            ez = found.z;
            targetBot = found;
          }
        }

        const shotDist = Math.hypot(ex - bot.x, ez - bot.z);
        const accuracyChance = Math.max(
          0.12,
          Math.min(0.76, (1 - shotDist / (meta.sightRange * 1.25)) * (1 - meta.spreadRad * 4.2)),
        );
        const hit = Math.random() < accuracyChance;
        const headshot = hit && Math.random() < (bot.difficulty === 'veteran' ? 0.22 : 0.09);

        const missX = hit ? 0 : (Math.random() - 0.5) * 2.4;
        const missY = hit ? 0 : (Math.random() - 0.5) * 1.2;
        const missZ = hit ? 0 : (Math.random() - 0.5) * 2.4;

        const baseDmg = Math.max(5, Math.round(w.damage * meta.damageMult * 0.42));
        const finalDmg = headshot ? Math.round(baseDmg * 1.45) : baseDmg;

        shots.push({
          shooterId: bot.id,
          shooterName: bot.callsign,
          weaponId: bot.weaponId,
          sx: bot.x,
          sy: bot.y + 1.38,
          sz: bot.z,
          ex: ex + missX,
          ey: ey + missY,
          ez: ez + missZ,
          hitPlayer: hit && targetIsPlayer,
          hitBotId: hit && targetBot ? targetBot.id : undefined,
          damage: finalDmg,
          headshot,
        });

        // Resolve bot-vs-bot combat directly
        if (hit && targetBot && targetBot.alive) {
          const absorb = Math.min(targetBot.armor, Math.round(finalDmg * 0.45));
          targetBot.armor = Math.max(0, targetBot.armor - absorb);
          targetBot.health -= finalDmg - absorb;
          targetBot.hitFlash = 1.0;
          if (targetBot.health <= 0) {
            targetBot.health = 0;
            targetBot.alive = false;
            targetBot.deathTime = performance.now();
            bot.kills += 1;
            eliminations.push({
              killerName: bot.callsign,
              victimName: targetBot.callsign,
              weaponCode: w.code,
              headshot,
              victimId: targetBot.id,
              isPlayerKiller: false,
            });
          }
        }
      }
    } else {
      // Navigate smoothly toward goal with simple obstacle-avoidance deflection
      const dx = bot.goalX - bot.x;
      const dz = bot.goalZ - bot.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 0.6) {
        const baseYaw = Math.atan2(-dx, -dz) + bot.avoidAngleOffset;
        moveDirX = -Math.sin(baseYaw);
        moveDirZ = -Math.cos(baseYaw);
        targetSpeed = (bot.fsm === 'zone_move' ? 5.9 : bot.fsm === 'loot' ? 4.9 : 4.35) * meta.moveSpeedMult;
        bot.yaw += wrapAngle(baseYaw - bot.yaw) * (1 - Math.exp(-7 * dt));
      }
      bot.avoidAngleOffset *= Math.exp(-2.2 * dt);
    }

    const dirLen = Math.hypot(moveDirX, moveDirZ);
    if (dirLen > 0.01) {
      moveDirX /= dirLen;
      moveDirZ /= dirLen;
      bot.x += moveDirX * targetSpeed * dt;
      bot.z += moveDirZ * targetSpeed * dt;
      bot.speed = targetSpeed;
    } else {
      bot.speed *= Math.exp(-8 * dt);
    }

    // Collide with buildings, trees, rocks & island perimeter
    collideBotWithWorld(bot, world);

    // Stuck detection → deflect smoothly around building walls!
    if (bot.speed > 1.0) {
      const moved = Math.hypot(bot.x - bot.lastX, bot.z - bot.lastZ);
      if (moved < 0.025 * (dt / 0.016)) {
        bot.stuckTimer += dt;
        if (bot.stuckTimer > 0.45) {
          bot.avoidAngleOffset = (Math.random() < 0.5 ? -1 : 1) * (0.9 + Math.random() * 0.7);
          bot.stuckTimer = 0;
        }
      } else {
        bot.stuckTimer = Math.max(0, bot.stuckTimer - dt);
      }
    }
    bot.lastX = bot.x;
    bot.lastZ = bot.z;

    // Ground & bridge deck snap
    const support = sampleGroundSupport(bot.x, bot.z, bot.y + 1.0, world);
    bot.y += (support.height - bot.y) * (1 - Math.exp(-16 * dt));
    bot.grounded = true;
  }

  return { shots, eliminations };
}

/** Silence unused import notice */
export type { PhysicsState };
export { THREE };
