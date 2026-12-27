import { create } from 'zustand';
import { WEAPONS } from '../data/catalog';
import { AmmoType, GameSettings, LootItemKind, WeaponId } from '../types/game';
import { CombatTarget, createWorldLoot } from '../game/combatEngine';
import { LootSpawn } from '../types/game';

export type PlayerStance = 'standing' | 'crouching' | 'airborne';
export type PlayerMoveState = 'idle' | 'walking' | 'running' | 'sprinting' | 'crouching' | 'jumping';
export type AppMode = 'title' | 'playing' | 'paused';

export interface WeaponSlotState {
  weaponId: WeaponId;
  ammoInMag: number;
}

export interface NearbyLootPrompt {
  id: string;
  label: string;
  sublabel: string;
  action: 'EQUIP' | 'REPLACE' | 'COLLECT';
  kind: LootItemKind;
  distance: number;
  weaponCategory?: string;
}

export interface CombatHudState {
  activeSlot: 0 | 1 | 2;
  slots: [WeaponSlotState | null, WeaponSlotState | null, WeaponSlotState | null];
  reserveAmmo: Record<AmmoType, number>;
  aiming: boolean;
  reloading: boolean;
  reloadProgress: number; // 0..1
  switching: boolean;
  switchProgress: number; // 0..1
  crosshairSpread: number; // px offset
  hitMarkerActive: boolean;
  hitMarkerHeadshot: boolean;
  hitMarkerKill: boolean;
  damagePopup: string | null;
  damagePopupHeadshot: boolean;
  nearbyLoot: NearbyLootPrompt | null;
  targetsEliminated: number;
  rangeHits: number;
  shotsFired: number;
  shotsHit: number;
  muzzleFlashId: number;
}

export interface TracerVfx {
  id: number;
  sx: number;
  sy: number;
  sz: number;
  ex: number;
  ey: number;
  ez: number;
  color: string;
  bornAt: number;
}

export interface ImpactVfx {
  id: number;
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  kind: 'concrete' | 'metal' | 'dirt' | 'target_body' | 'target_head';
  bornAt: number;
}

export interface PlayerHudState {
  health: number;
  maxHealth: number;
  armor: number;
  stamina: number;
  maxStamina: number;
  stance: PlayerStance;
  moveState: PlayerMoveState;
  speed: number;
  grounded: boolean;
  inWater: boolean;
  sectorCode: string;
  sectorName: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  surface: string;
  walkToggle: boolean;
  crouchToggle: boolean;
}

/**
 * High-frequency mutable telemetry shared between PlayerController, CombatWorld,
 * Mini-map canvas, and directional light shadow follower with ZERO React re-renders.
 */
export const playerTelemetry = {
  x: 0,
  y: 4.5,
  z: 34,
  vx: 0,
  vy: 0,
  vz: 0,
  yaw: 0,
  pitch: -0.14,
  charYaw: 0,
  speed: 0,
  grounded: true,
  inWater: false,
  stance: 'standing' as PlayerStance,
  moveState: 'idle' as PlayerMoveState,
  surface: 'ASPHALT',
  health: 100,
  maxHealth: 100,
  armor: 50,
  stamina: 100,
  maxStamina: 100,
  walkToggle: false,
  crouchToggle: false,
  aiming: false,
  activeWeaponId: 'k14_ar' as WeaponId,
  teleportRequest: null as null | { x: number; y?: number; z: number; yaw?: number },
  slotSwitchRequest: null as null | (0 | 1 | 2),
};

/** Mutable live combat world state (read at 60Hz by CombatWorld & PlayerController) */
export const combatRuntime = {
  loot: createWorldLoot() as LootSpawn[],
  lootDirty: true,
  targets: [] as CombatTarget[],
  tracers: [] as TracerVfx[],
  impacts: [] as ImpactVfx[],
  nextVfxId: 1,
  muzzleFlashTimer: 0,
  muzzleFlashPos: { x: 0, y: 0, z: 0 },
  muzzleFlashColor: '#f5c77e',
};

const INITIAL_RESERVE: Record<AmmoType, number> = {
  '5.56mm': WEAPONS.k14_ar.defaultReserve,
  '9mm': WEAPONS.mk9_smg.defaultReserve,
  '7.62mm': WEAPONS.m24_dmr.defaultReserve,
  '12ga': WEAPONS.s12_shotgun.defaultReserve,
  '.45acp': WEAPONS.p45_pistol.defaultReserve,
};

const DEFAULT_SETTINGS: GameSettings = {
  mouseSensitivity: 1.0,
  fov: 62,
  masterVolume: 0.65,
  sfxVolume: 0.85,
  shadowsEnabled: true,
  showFps: true,
  invertY: false,
  botDifficulty: 'operator',
  botCount: 12,
  graphicsQuality: 'high',
};

interface GameStoreState {
  mode: AppMode;
  pointerLocked: boolean;
  selectedSkinId: string;
  fps: number;
  settings: GameSettings;
  hud: PlayerHudState;
  combat: CombatHudState;
  setMode: (mode: AppMode) => void;
  setPointerLocked: (locked: boolean) => void;
  setSelectedSkinId: (id: string) => void;
  setFps: (fps: number) => void;
  updateSettings: (partial: Partial<GameSettings>) => void;
  updateHud: (partial: Partial<PlayerHudState>) => void;
  updateCombat: (partial: Partial<CombatHudState>) => void;
  requestTeleport: (x: number, z: number, yaw?: number) => void;
  requestSlotSwitch: (slot: 0 | 1 | 2) => void;
}

export const useGameStore = create<GameStoreState>((set) => ({
  mode: 'title',
  pointerLocked: false,
  selectedSkinId: 'vanguard_olive',
  fps: 60,
  settings: DEFAULT_SETTINGS,
  hud: {
    health: 100,
    maxHealth: 100,
    armor: 50,
    stamina: 100,
    maxStamina: 100,
    stance: 'standing',
    moveState: 'idle',
    speed: 0,
    grounded: true,
    inWater: false,
    sectorCode: 'BRG-01',
    sectorName: 'IRON BRIDGE',
    x: 0,
    y: 4.5,
    z: 34,
    yaw: 0,
    pitch: -0.14,
    surface: 'ASPHALT',
    walkToggle: false,
    crouchToggle: false,
  },
  combat: {
    activeSlot: 0,
    slots: [
      { weaponId: 'k14_ar', ammoInMag: WEAPONS.k14_ar.magSize },
      null,
      { weaponId: 'p45_pistol', ammoInMag: WEAPONS.p45_pistol.magSize },
    ],
    reserveAmmo: { ...INITIAL_RESERVE },
    aiming: false,
    reloading: false,
    reloadProgress: 0,
    switching: false,
    switchProgress: 0,
    crosshairSpread: 8,
    hitMarkerActive: false,
    hitMarkerHeadshot: false,
    hitMarkerKill: false,
    damagePopup: null,
    damagePopupHeadshot: false,
    nearbyLoot: null,
    targetsEliminated: 0,
    rangeHits: 0,
    shotsFired: 0,
    shotsHit: 0,
    muzzleFlashId: 0,
  },
  setMode: (mode) => set({ mode }),
  setPointerLocked: (pointerLocked) => set({ pointerLocked }),
  setSelectedSkinId: (selectedSkinId) => set({ selectedSkinId }),
  setFps: (fps) => set({ fps }),
  updateSettings: (partial) =>
    set((state) => ({
      settings: { ...state.settings, ...partial },
    })),
  updateHud: (partial) =>
    set((state) => ({
      hud: { ...state.hud, ...partial },
    })),
  updateCombat: (partial) =>
    set((state) => ({
      combat: { ...state.combat, ...partial },
    })),
  requestTeleport: (x, z, yaw) => {
    playerTelemetry.teleportRequest = { x, z, yaw };
  },
  requestSlotSwitch: (slot) => {
    playerTelemetry.slotSwitchRequest = slot;
  },
}));
