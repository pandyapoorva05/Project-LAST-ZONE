export type GameScreen = 'lobby' | 'loading' | 'playing' | 'ended';
export type GameMode = 'battle_royale' | 'training';
export type LobbyTab =
  | 'play'
  | 'operative'
  | 'loadout'
  | 'inventory'
  | 'missions'
  | 'replays'
  | 'profile'
  | 'settings';

export type WeaponCategory = 'ar' | 'smg' | 'dmr' | 'shotgun' | 'pistol';
export type WeaponId = 'k14_ar' | 'mk9_smg' | 'm24_dmr' | 's12_shotgun' | 'p45_pistol';
export type AmmoType = '5.56mm' | '9mm' | '7.62mm' | '12ga' | '.45acp';

export interface WeaponSkin {
  id: string;
  name: string;
  rarity: 'standard' | 'tactical' | 'elite' | 'veteran';
  primaryColor: string;
  accentColor: string;
  metalness: number;
  roughness: number;
  unlockLevel: number;
  priceCredits: number;
}

export interface WeaponDef {
  id: WeaponId;
  name: string;
  code: string;
  category: WeaponCategory;
  ammoType: AmmoType;
  damage: number;
  headshotMult: number;
  fireRate: number; // shots per second
  magSize: number;
  reloadTime: number; // seconds
  spread: number; // radians hipfire
  adsSpread: number; // radians ADS
  recoilPitch: number;
  recoilYaw: number;
  range: number;
  automatic: boolean;
  pellets: number;
  moveSpeedMult: number;
  defaultReserve: number;
  description: string;
}

export interface OperativeSkin {
  id: string;
  name: string;
  callsign: string;
  role: string;
  rarity: 'standard' | 'tactical' | 'elite' | 'veteran';
  unlockLevel: number;
  priceCredits: number;
  colors: {
    uniform: string;
    vest: string;
    helmet: string;
    pants: string;
    boots: string;
    accent: string;
    visor: string;
    skin: string;
  };
}

export type LootItemKind = 'weapon' | 'ammo' | 'medkit' | 'bandage' | 'armor';

export interface LootSpawn {
  id: string;
  kind: LootItemKind;
  position: [number, number, number];
  weaponId?: WeaponId;
  ammoType?: AmmoType;
  amount: number;
  armorLevel?: 1 | 2 | 3;
  collected: boolean;
  compound?: string;
}

export interface InventoryItem {
  id: string;
  kind: 'medkit' | 'bandage' | 'armor_plate';
  name: string;
  count: number;
  healAmount?: number;
  castTime: number;
}

export interface EquippedWeapon {
  weaponId: WeaponId;
  ammoInMag: number;
  skinId: string;
}

export interface ZoneState {
  phase: number;
  centerX: number;
  centerZ: number;
  radius: number;
  targetCenterX: number;
  targetCenterZ: number;
  targetRadius: number;
  shrinking: boolean;
  timer: number; // seconds until next shrink or end of shrink
  phaseDuration: number;
  damagePerSec: number;
}

export interface KillFeedEntry {
  id: string;
  killer: string;
  victim: string;
  weapon: string;
  headshot: boolean;
  isPlayerInvolved: boolean;
  timestamp: number;
}

export type BotDifficulty = 'recruit' | 'operator' | 'veteran';

export interface BotInfo {
  id: string;
  callsign: string;
  difficulty: BotDifficulty;
  alive: boolean;
  health: number;
  maxHealth: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  kills: number;
  skinId: string;
  weaponId: WeaponId;
}

export interface MissionDef {
  id: string;
  title: string;
  description: string;
  type: 'kills' | 'matches' | 'loot' | 'damage' | 'wins' | 'survival_sec' | 'range_hits';
  target: number;
  xpReward: number;
  creditReward: number;
}

export interface AchievementDef {
  id: string;
  title: string;
  description: string;
  conditionLabel: string;
  xpReward: number;
}

export interface PlayerStats {
  matchesPlayed: number;
  wins: number;
  kills: number;
  headshots: number;
  damageDealt: number;
  lootCollected: number;
  survivalSeconds: number;
  rangeHits: number;
  bestPlacement: number;
}

export interface GameSettings {
  mouseSensitivity: number;
  fov: number;
  masterVolume: number;
  sfxVolume: number;
  shadowsEnabled: boolean;
  showFps: boolean;
  invertY: boolean;
  botDifficulty: BotDifficulty;
  botCount: number;
  graphicsQuality: 'low' | 'medium' | 'high';
}

export interface MatchResult {
  victory: boolean;
  mode: GameMode;
  placement: number;
  totalSurvivors: number;
  kills: number;
  damageDealt: number;
  survivalTime: number;
  lootCollected: number;
  headshots: number;
  xpEarned: number;
  creditsEarned: number;
  rankDelta: number;
  reason: string;
}

export interface NearbyInteractable {
  id: string;
  label: string;
  sublabel: string;
  kind: LootItemKind;
  distance: number;
}

export interface DamageIndicator {
  id: number;
  angle: number; // relative to player forward in radians
  timestamp: number;
  fromZone?: boolean;
}

export interface HitMarkerState {
  active: boolean;
  headshot: boolean;
  kill: boolean;
  timestamp: number;
}

export interface CompoundDef {
  id: string;
  name: string;
  code: string;
  centerX: number;
  centerZ: number;
  radius: number;
  flattenHeight?: number;
  description: string;
}

export interface TracerEvent {
  id: number;
  start: [number, number, number];
  end: [number, number, number];
  color: string;
  timestamp: number;
}

export interface ImpactEvent {
  id: number;
  position: [number, number, number];
  normal: [number, number, number];
  kind: 'dirt' | 'metal' | 'flesh' | 'concrete';
  timestamp: number;
}

export interface TrainingTargetState {
  id: string;
  distance: number;
  position: [number, number, number];
  alive: boolean;
  respawnAt: number;
  hits: number;
}
