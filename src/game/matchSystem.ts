import { ISLAND_RADIUS } from '../data/islandLayout';
import { BotDifficulty, MatchResult, ZoneState } from '../types/game';

export interface ZonePhaseConfig {
  phase: number;
  waitDuration: number;
  shrinkDuration: number;
  targetRadius: number;
  damagePerSec: number;
}

export const ZONE_PHASES: ZonePhaseConfig[] = [
  { phase: 1, waitDuration: 26, shrinkDuration: 28, targetRadius: 122, damagePerSec: 2.0 },
  { phase: 2, waitDuration: 22, shrinkDuration: 24, targetRadius: 74, damagePerSec: 4.0 },
  { phase: 3, waitDuration: 18, shrinkDuration: 22, targetRadius: 38, damagePerSec: 7.0 },
  { phase: 4, waitDuration: 14, shrinkDuration: 18, targetRadius: 16, damagePerSec: 11.0 },
  { phase: 5, waitDuration: 10, shrinkDuration: 16, targetRadius: 0, damagePerSec: 16.0 },
];

export const DIFFICULTY_META: Record<
  BotDifficulty,
  {
    label: string;
    short: string;
    hp: number;
    startArmor: number;
    sightRange: number;
    reactionSec: number;
    spreadRad: number;
    fireRateMult: number;
    moveSpeedMult: number;
    damageMult: number;
    desc: string;
  }
> = {
  recruit: {
    label: 'Beginner',
    short: 'BEG',
    hp: 85,
    startArmor: 0,
    sightRange: 44,
    reactionSec: 0.92,
    spreadRad: 0.095,
    fireRateMult: 0.56,
    moveSpeedMult: 0.86,
    damageMult: 0.55,
    desc: 'Relaxed pacing with slower reactions and wider spread.',
  },
  operator: {
    label: 'Intermediate',
    short: 'INT',
    hp: 100,
    startArmor: 20,
    sightRange: 58,
    reactionSec: 0.56,
    spreadRad: 0.055,
    fireRateMult: 0.8,
    moveSpeedMult: 1.0,
    damageMult: 0.78,
    desc: 'Balanced tactical squads that loot, rotate, and engage.',
  },
  veteran: {
    label: 'Advanced',
    short: 'ADV',
    hp: 100,
    startArmor: 50,
    sightRange: 74,
    reactionSec: 0.32,
    spreadRad: 0.028,
    fireRateMult: 1.04,
    moveSpeedMult: 1.12,
    damageMult: 1.0,
    desc: 'Aggressive operatives with fast aiming, armor, and crisp rotations.',
  },
};

export interface InternalZoneRuntime {
  state: ZoneState;
  startCenterX: number;
  startCenterZ: number;
  startRadius: number;
  shrinkElapsed: number;
}

function pickNextCenter(cx: number, cz: number, curR: number, nextR: number): [number, number] {
  const maxShift = Math.max(0, (curR - nextR) * 0.55);
  const angle = Math.random() * Math.PI * 2;
  const dist = Math.random() * maxShift;
  let nx = cx + Math.cos(angle) * dist;
  let nz = cz + Math.sin(angle) * dist;
  // Keep zone centered inside navigable island land
  const maxFromOrigin = Math.max(12, ISLAND_RADIUS - nextR - 22);
  const dOrigin = Math.hypot(nx, nz);
  if (dOrigin > maxFromOrigin && dOrigin > 0.01) {
    nx = (nx / dOrigin) * maxFromOrigin;
    nz = (nz / dOrigin) * maxFromOrigin;
  }
  return [nx, nz];
}

export function createInitialZone(): InternalZoneRuntime {
  const p0 = ZONE_PHASES[0];
  const initRadius = 185;
  const [tx, tz] = pickNextCenter(0, 0, initRadius, p0.targetRadius);
  return {
    state: {
      phase: 1,
      centerX: 0,
      centerZ: 0,
      radius: initRadius,
      targetCenterX: tx,
      targetCenterZ: tz,
      targetRadius: p0.targetRadius,
      shrinking: false,
      timer: p0.waitDuration,
      phaseDuration: p0.waitDuration,
      damagePerSec: p0.damagePerSec,
    },
    startCenterX: 0,
    startCenterZ: 0,
    startRadius: initRadius,
    shrinkElapsed: 0,
  };
}

export function stepZone(zrt: InternalZoneRuntime, dt: number): { phaseChanged: boolean; shrinkingStarted: boolean } {
  const z = zrt.state;
  let phaseChanged = false;
  let shrinkingStarted = false;

  const cfg = ZONE_PHASES[Math.min(ZONE_PHASES.length - 1, z.phase - 1)];

  if (!z.shrinking) {
    z.timer -= dt;
    if (z.timer <= 0) {
      z.shrinking = true;
      z.phaseDuration = cfg.shrinkDuration;
      z.timer = cfg.shrinkDuration;
      zrt.startCenterX = z.centerX;
      zrt.startCenterZ = z.centerZ;
      zrt.startRadius = z.radius;
      zrt.shrinkElapsed = 0;
      shrinkingStarted = true;
    }
  } else {
    zrt.shrinkElapsed += dt;
    const t = Math.min(1, zrt.shrinkElapsed / Math.max(0.1, cfg.shrinkDuration));
    z.centerX = zrt.startCenterX + (z.targetCenterX - zrt.startCenterX) * t;
    z.centerZ = zrt.startCenterZ + (z.targetCenterZ - zrt.startCenterZ) * t;
    z.radius = zrt.startRadius + (z.targetRadius - zrt.startRadius) * t;
    z.timer = Math.max(0, cfg.shrinkDuration - zrt.shrinkElapsed);

    if (t >= 1) {
      if (z.phase < ZONE_PHASES.length) {
        const nextCfg = ZONE_PHASES[z.phase];
        const [ntx, ntz] = pickNextCenter(z.centerX, z.centerZ, z.radius, nextCfg.targetRadius);
        z.phase = nextCfg.phase;
        z.shrinking = false;
        z.targetCenterX = ntx;
        z.targetCenterZ = ntz;
        z.targetRadius = nextCfg.targetRadius;
        z.phaseDuration = nextCfg.waitDuration;
        z.timer = nextCfg.waitDuration;
        z.damagePerSec = nextCfg.damagePerSec;
        phaseChanged = true;
      } else {
        // Final phase closed completely
        z.radius = 0;
        z.timer = 0;
        z.damagePerSec = cfg.damagePerSec;
      }
    }
  }

  return { phaseChanged, shrinkingStarted };
}

export function isOutsideZone(x: number, z: number, zone: ZoneState): boolean {
  if (zone.radius <= 0.1) return true;
  return Math.hypot(x - zone.centerX, z - zone.centerZ) > zone.radius;
}

export function distanceOutsideZone(x: number, z: number, zone: ZoneState): number {
  return Math.max(0, Math.hypot(x - zone.centerX, z - zone.centerZ) - zone.radius);
}

export function computeMatchResult(params: {
  victory: boolean;
  placement: number;
  totalSurvivors: number;
  kills: number;
  damageDealt: number;
  survivalTime: number;
  lootCollected: number;
  headshots: number;
  reason: string;
}): MatchResult {
  const {
    victory,
    placement,
    totalSurvivors,
    kills,
    damageDealt,
    survivalTime,
    lootCollected,
    headshots,
    reason,
  } = params;

  const placementBonus = Math.max(20, (totalSurvivors - placement + 1) * 32);
  const killXp = kills * 120;
  const headshotXp = headshots * 50;
  const survivalXp = Math.round(survivalTime * 1.4);
  const victoryBonus = victory ? 400 : 0;
  const xpEarned = placementBonus + killXp + headshotXp + survivalXp + victoryBonus;
  const creditsEarned = Math.round(xpEarned * 0.45);
  const rankDelta = victory ? 48 : placement <= 3 ? 24 : placement <= 6 ? 10 : -8;

  return {
    victory,
    mode: 'battle_royale',
    placement,
    totalSurvivors,
    kills,
    damageDealt: Math.round(damageDealt),
    survivalTime,
    lootCollected,
    headshots,
    xpEarned,
    creditsEarned,
    rankDelta,
    reason,
  };
}

export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}
