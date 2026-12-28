import {
  ACHIEVEMENTS,
  MISSIONS,
  OPERATIVE_SKINS,
  WEAPON_SKINS,
  getRankForPoints,
} from '../data/catalog';
import { MatchResult, PlayerStats, WeaponId } from '../types/game';

export type AccessoryId = 'acc_none' | 'acc_nvg' | 'acc_visor' | 'acc_scarf' | 'acc_crest';
export type ProfileFrameId = 'frame_steel' | 'frame_olive' | 'frame_crimson' | 'frame_apex';

export interface AccessoryDef {
  id: AccessoryId;
  name: string;
  rarity: 'standard' | 'tactical' | 'elite' | 'veteran';
  priceCoins: number;
  unlockLevel: number;
  description: string;
}

export interface ProfileFrameDef {
  id: ProfileFrameId;
  name: string;
  rarity: 'standard' | 'tactical' | 'elite' | 'veteran';
  priceCoins: number;
  borderColor: string;
  glowColor: string;
}

export const ACCESSORIES: AccessoryDef[] = [
  {
    id: 'acc_none',
    name: 'Standard Issue',
    rarity: 'standard',
    priceCoins: 0,
    unlockLevel: 1,
    description: 'Clean ballistic FAST helmet setup with standard comms.',
  },
  {
    id: 'acc_nvg',
    name: 'Dual NVG Optic',
    rarity: 'tactical',
    priceCoins: 350,
    unlockLevel: 1,
    description: 'Flip-mounted dual-tube tactical night-vision array.',
  },
  {
    id: 'acc_visor',
    name: 'Crimson Tac-Visor',
    rarity: 'elite',
    priceCoins: 500,
    unlockLevel: 2,
    description: 'Reinforced low-glare crimson HUD visor strip.',
  },
  {
    id: 'acc_scarf',
    name: 'Ranger Shemagh',
    rarity: 'tactical',
    priceCoins: 450,
    unlockLevel: 1,
    description: 'Woven field scarf wrap and extended antenna rig.',
  },
  {
    id: 'acc_crest',
    name: 'Iron Apex Pauldron',
    rarity: 'veteran',
    priceCoins: 800,
    unlockLevel: 3,
    description: 'Burnished brass & crimson command shoulder emblem.',
  },
];

export const PROFILE_FRAMES: ProfileFrameDef[] = [
  {
    id: 'frame_steel',
    name: 'Brushed Steel',
    rarity: 'standard',
    priceCoins: 0,
    borderColor: '#7a8488',
    glowColor: 'rgba(122, 132, 136, 0.25)',
  },
  {
    id: 'frame_olive',
    name: 'Vanguard Olive',
    rarity: 'tactical',
    priceCoins: 250,
    borderColor: '#8ea367',
    glowColor: 'rgba(142, 163, 103, 0.3)',
  },
  {
    id: 'frame_crimson',
    name: 'Crimson Ops',
    rarity: 'elite',
    priceCoins: 550,
    borderColor: '#c94040',
    glowColor: 'rgba(201, 64, 64, 0.35)',
  },
  {
    id: 'frame_apex',
    name: 'Iron Apex',
    rarity: 'veteran',
    priceCoins: 950,
    borderColor: '#dfb460',
    glowColor: 'rgba(223, 180, 96, 0.4)',
  },
];

export const PLAYER_TITLES = [
  'OPERATIVE',
  'SECTOR SCOUT',
  'IRON SURVIVOR',
  'DEAD EYE',
  'LAST STANDING',
];

export interface PlayerProgressionData {
  callsign: string;
  xp: number;
  lastCoins: number;
  rankPoints: number;
  stats: PlayerStats;
  unlockedSkins: string[];
  unlockedWeaponSkins: string[];
  unlockedAccessories: AccessoryId[];
  unlockedFrames: ProfileFrameId[];
  claimedMissions: string[];
  unlockedAchievements: string[];
  equippedSkinId: string;
  equippedWeaponSkinId: string;
  equippedAccessoryId: AccessoryId;
  equippedFrameId: ProfileFrameId;
  equippedTitle: string;
  primaryWeaponId: WeaponId;
}

const STORAGE_KEY = 'project_last_zone_profile_v1';

export const DEFAULT_PROGRESSION: PlayerProgressionData = {
  callsign: 'WARDEN-1',
  xp: 0,
  lastCoins: 750,
  rankPoints: 120,
  stats: {
    matchesPlayed: 0,
    wins: 0,
    kills: 0,
    headshots: 0,
    damageDealt: 0,
    lootCollected: 0,
    survivalSeconds: 0,
    rangeHits: 0,
    bestPlacement: 0,
  },
  unlockedSkins: ['vanguard_olive', 'ash_recon'],
  unlockedWeaponSkins: ['standard_steel', 'field_olive'],
  unlockedAccessories: ['acc_none'],
  unlockedFrames: ['frame_steel'],
  claimedMissions: [],
  unlockedAchievements: [],
  equippedSkinId: 'vanguard_olive',
  equippedWeaponSkinId: 'standard_steel',
  equippedAccessoryId: 'acc_none',
  equippedFrameId: 'frame_steel',
  equippedTitle: 'OPERATIVE',
  primaryWeaponId: 'k14_ar',
};

/** Load player progression safely from localStorage without ever wiping existing data */
export function loadProgression(): PlayerProgressionData {
  if (typeof window === 'undefined') return { ...DEFAULT_PROGRESSION, stats: { ...DEFAULT_PROGRESSION.stats } };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PROGRESSION, stats: { ...DEFAULT_PROGRESSION.stats } };
    const parsed = JSON.parse(raw) as Partial<PlayerProgressionData>;
    return {
      ...DEFAULT_PROGRESSION,
      ...parsed,
      stats: { ...DEFAULT_PROGRESSION.stats, ...(parsed.stats ?? {}) },
      unlockedSkins: Array.isArray(parsed.unlockedSkins) && parsed.unlockedSkins.length > 0
        ? Array.from(new Set(['vanguard_olive', 'ash_recon', ...parsed.unlockedSkins]))
        : [...DEFAULT_PROGRESSION.unlockedSkins],
      unlockedWeaponSkins: Array.isArray(parsed.unlockedWeaponSkins) && parsed.unlockedWeaponSkins.length > 0
        ? Array.from(new Set(['standard_steel', 'field_olive', ...parsed.unlockedWeaponSkins]))
        : [...DEFAULT_PROGRESSION.unlockedWeaponSkins],
      unlockedAccessories: Array.isArray(parsed.unlockedAccessories) && parsed.unlockedAccessories.length > 0
        ? Array.from(new Set(['acc_none', ...parsed.unlockedAccessories]))
        : [...DEFAULT_PROGRESSION.unlockedAccessories],
      unlockedFrames: Array.isArray(parsed.unlockedFrames) && parsed.unlockedFrames.length > 0
        ? Array.from(new Set(['frame_steel', ...parsed.unlockedFrames]))
        : [...DEFAULT_PROGRESSION.unlockedFrames],
      claimedMissions: Array.isArray(parsed.claimedMissions) ? parsed.claimedMissions : [],
      unlockedAchievements: Array.isArray(parsed.unlockedAchievements) ? parsed.unlockedAchievements : [],
    };
  } catch {
    return { ...DEFAULT_PROGRESSION, stats: { ...DEFAULT_PROGRESSION.stats } };
  }
}

export function saveProgression(data: PlayerProgressionData): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

/** Serialize current progression as a formatted backup JSON string */
export function exportProgressionJson(data: PlayerProgressionData): string {
  return JSON.stringify(
    {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      game: 'PROJECT: LAST ZONE',
      profile: data,
    },
    null,
    2,
  );
}

/** Safely validate & restore progression from an exported backup JSON string */
export function importProgressionJson(raw: string): PlayerProgressionData | null {
  try {
    const parsed = JSON.parse(raw) as { profile?: Partial<PlayerProgressionData> } & Partial<PlayerProgressionData>;
    const src = parsed.profile ?? parsed;
    if (!src || typeof src !== 'object') return null;
    const restored: PlayerProgressionData = {
      ...DEFAULT_PROGRESSION,
      ...src,
      xp: typeof src.xp === 'number' && Number.isFinite(src.xp) ? Math.max(0, src.xp) : 0,
      lastCoins:
        typeof src.lastCoins === 'number' && Number.isFinite(src.lastCoins)
          ? Math.max(0, Math.round(src.lastCoins))
          : DEFAULT_PROGRESSION.lastCoins,
      rankPoints:
        typeof src.rankPoints === 'number' && Number.isFinite(src.rankPoints)
          ? Math.max(0, Math.round(src.rankPoints))
          : DEFAULT_PROGRESSION.rankPoints,
      stats: { ...DEFAULT_PROGRESSION.stats, ...(src.stats ?? {}) },
      unlockedSkins: Array.isArray(src.unlockedSkins)
        ? Array.from(new Set(['vanguard_olive', 'ash_recon', ...src.unlockedSkins]))
        : [...DEFAULT_PROGRESSION.unlockedSkins],
      unlockedWeaponSkins: Array.isArray(src.unlockedWeaponSkins)
        ? Array.from(new Set(['standard_steel', 'field_olive', ...src.unlockedWeaponSkins]))
        : [...DEFAULT_PROGRESSION.unlockedWeaponSkins],
      unlockedAccessories: Array.isArray(src.unlockedAccessories)
        ? Array.from(new Set(['acc_none', ...src.unlockedAccessories]))
        : [...DEFAULT_PROGRESSION.unlockedAccessories],
      unlockedFrames: Array.isArray(src.unlockedFrames)
        ? Array.from(new Set(['frame_steel', ...src.unlockedFrames]))
        : [...DEFAULT_PROGRESSION.unlockedFrames],
      claimedMissions: Array.isArray(src.claimedMissions) ? src.claimedMissions : [],
      unlockedAchievements: Array.isArray(src.unlockedAchievements) ? src.unlockedAchievements : [],
    };
    saveProgression(restored);
    return restored;
  } catch {
    return null;
  }
}

/** Smooth leveling curve: returns current level, xp inside current level, needed xp, and 0..1 progress */
export function getLevelForXp(totalXp: number): {
  level: number;
  currentXp: number;
  neededXp: number;
  progress: number;
} {
  let level = 1;
  let remaining = Math.max(0, Math.floor(totalXp));
  let needed = 300;
  while (remaining >= needed && level < 100) {
    remaining -= needed;
    level += 1;
    needed = 300 + (level - 1) * 140;
  }
  return {
    level,
    currentXp: remaining,
    neededXp: needed,
    progress: needed > 0 ? Math.min(1, remaining / needed) : 1,
  };
}

export function getMissionProgress(stats: PlayerStats, type: (typeof MISSIONS)[number]['type']): number {
  switch (type) {
    case 'kills':
      return stats.kills;
    case 'matches':
      return stats.matchesPlayed;
    case 'loot':
      return stats.lootCollected;
    case 'damage':
      return Math.round(stats.damageDealt);
    case 'wins':
      return stats.wins;
    case 'survival_sec':
      return Math.round(stats.survivalSeconds);
    case 'range_hits':
      return stats.rangeHits;
  }
}

export function evaluateAchievements(data: PlayerProgressionData): {
  newlyUnlocked: string[];
  bonusXp: number;
} {
  const newlyUnlocked: string[] = [];
  let bonusXp = 0;
  const s = data.stats;

  for (const ach of ACHIEVEMENTS) {
    if (data.unlockedAchievements.includes(ach.id)) continue;
    let earned = false;
    if (ach.id === 'ach_deploy' && s.matchesPlayed >= 1) earned = true;
    else if (ach.id === 'ach_hunter' && s.kills >= 10) earned = true;
    else if (ach.id === 'ach_victor' && s.wins >= 1) earned = true;
    else if (ach.id === 'ach_precision' && s.headshots >= 5) earned = true;
    if (earned) {
      newlyUnlocked.push(ach.id);
      bonusXp += ach.xpReward;
    }
  }
  return { newlyUnlocked, bonusXp };
}

/** Auto-unlock progression-level skins & apply match result rewards persistently */
export function applyMatchToProgression(
  prev: PlayerProgressionData,
  result: MatchResult,
  extraRangeHits = 0,
): { next: PlayerProgressionData; leveledUp: boolean; newLevel: number } {
  const prevLvl = getLevelForXp(prev.xp).level;
  const stats: PlayerStats = {
    matchesPlayed: prev.stats.matchesPlayed + 1,
    wins: prev.stats.wins + (result.victory ? 1 : 0),
    kills: prev.stats.kills + result.kills,
    headshots: prev.stats.headshots + result.headshots,
    damageDealt: prev.stats.damageDealt + result.damageDealt,
    lootCollected: prev.stats.lootCollected + result.lootCollected,
    survivalSeconds: prev.stats.survivalSeconds + Math.round(result.survivalTime),
    rangeHits: prev.stats.rangeHits + extraRangeHits,
    bestPlacement:
      prev.stats.bestPlacement === 0
        ? result.placement
        : Math.min(prev.stats.bestPlacement, result.placement),
  };

  let next: PlayerProgressionData = {
    ...prev,
    xp: prev.xp + result.xpEarned,
    lastCoins: prev.lastCoins + result.creditsEarned,
    rankPoints: Math.max(0, prev.rankPoints + result.rankDelta),
    stats,
  };

  // Evaluate achievements
  const ach = evaluateAchievements(next);
  if (ach.newlyUnlocked.length > 0) {
    next = {
      ...next,
      xp: next.xp + ach.bonusXp,
      unlockedAchievements: [...next.unlockedAchievements, ...ach.newlyUnlocked],
    };
  }

  const newLvl = getLevelForXp(next.xp).level;

  // Auto-unlock level-gated cosmetics as player levels up
  OPERATIVE_SKINS.forEach((sk) => {
    if (sk.unlockLevel <= newLvl && !next.unlockedSkins.includes(sk.id) && sk.priceCredits === 0) {
      next.unlockedSkins = [...next.unlockedSkins, sk.id];
    }
  });
  WEAPON_SKINS.forEach((ws) => {
    if (ws.unlockLevel <= newLvl && !next.unlockedWeaponSkins.includes(ws.id) && ws.priceCredits === 0) {
      next.unlockedWeaponSkins = [...next.unlockedWeaponSkins, ws.id];
    }
  });

  saveProgression(next);
  return { next, leveledUp: newLvl > prevLvl, newLevel: newLvl };
}

export { getRankForPoints };
