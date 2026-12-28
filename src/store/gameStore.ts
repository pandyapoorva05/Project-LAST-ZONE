import { create } from 'zustand';
import { WEAPONS } from '../data/catalog';
import { AiBot } from '../game/aiBots';
import { CombatTarget } from '../game/combatEngine';
import {
  EquippedGearState,
  EquipmentItemId,
  ItemRarity,
  LootCategory,
  StackItemId,
  WorldLootItem,
  generateMatchLoot,
  getBackpackCapacity,
  getBackpackUsed,
  getMaxArmor,
} from '../game/lootSystem';
import { InternalZoneRuntime, createInitialZone } from '../game/matchSystem';
import {
  AftermathSnapshot,
  MatchStatisticsManager,
  loadAftermathHistory,
} from '../game/matchStatisticsManager';
import { ReplayManager } from '../game/replay/replayManager';
import { ReplayMetadata, ReplayRecording } from '../game/replay/replayTypes';
import {
  AccessoryId,
  PlayerProgressionData,
  ProfileFrameId,
  applyMatchToProgression,
  getMissionProgress,
  loadProgression,
  saveProgression,
} from '../game/progression';
import { MISSIONS, OPERATIVE_SKINS, WEAPON_SKINS } from '../data/catalog';
import {
  AmmoType,
  GameMode,
  GameSettings,
  KillFeedEntry,
  LobbyTab,
  MatchResult,
  WeaponId,
  ZoneState,
} from '../types/game';

export type PlayerStance = 'standing' | 'crouching' | 'airborne';
export type PlayerMoveState = 'idle' | 'walking' | 'running' | 'sprinting' | 'crouching' | 'jumping';
export type AppMode = 'title' | 'countdown' | 'playing' | 'paused' | 'inventory' | 'ended' | 'replay';

export interface MatchHudState {
  active: boolean;
  countdown: number;
  elapsedTime: number;
  totalSurvivors: number;
  aliveCount: number;
  playerKills: number;
  playerDamageDealt: number;
  playerHeadshots: number;
  lootCollected: number;
  outsideZone: boolean;
  zone: ZoneState;
  killFeed: KillFeedEntry[];
  result: MatchResult | null;
}

export interface WeaponSlotState {
  weaponId: WeaponId;
  ammoInMag: number;
}

export interface NearbyLootPrompt {
  uid: string;
  label: string;
  sublabel: string;
  action: 'EQUIP' | 'REPLACE' | 'COLLECT' | 'FULL';
  category: LootCategory;
  catLabel: string;
  rarity: ItemRarity;
  distance: number;
  extraCount: number;
}

export interface ToastNotification {
  id: number;
  title: string;
  detail?: string;
  rarity: ItemRarity;
  kind: 'pickup' | 'heal' | 'warn' | 'info' | 'equip';
  createdAt: number;
}

export interface ActiveUseState {
  itemId: StackItemId;
  label: string;
  progress: number; // 0..1
  timeLeft: number;
}

export interface InventoryHudState {
  items: Record<StackItemId, number>;
  equipment: EquippedGearState;
  capacity: number;
  used: number;
  maxArmor: number;
  activeUse: ActiveUseState | null;
  reconRemaining: number;
  staminaBoostRemaining: number;
  lootSeed: number;
}

export interface CombatHudState {
  activeSlot: 0 | 1 | 2;
  slots: [WeaponSlotState | null, WeaponSlotState | null, WeaponSlotState | null];
  reserveAmmo: Record<AmmoType, number>;
  aiming: boolean;
  reloading: boolean;
  reloadProgress: number;
  switching: boolean;
  switchProgress: number;
  crosshairSpread: number;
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
  hitHurtFlash: number; // 0..1 red vignette when taking pulse hit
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

export type InventoryActionRequest =
  | { type: 'use_item'; itemId: StackItemId }
  | { type: 'drop_item'; itemId: StackItemId; count: number }
  | { type: 'drop_equipment'; slot: 'vest' | 'helmet' | 'backpack' }
  | { type: 'drop_weapon'; slot: 0 | 1 | 2 }
  | { type: 'drop_ammo'; ammoType: AmmoType; amount: number }
  | { type: 'cancel_use' }
  | { type: 'reroll_loot' };

const initialLootGen = generateMatchLoot();
const initialProgression = loadProgression();
const initialAftermathHistory = loadAftermathHistory();

/** Centralized singleton match statistics manager (reset on every match start, finalized strictly once) */
export const matchStatsManager = new MatchStatisticsManager();

/** Centralized singleton Replay manager (local IndexedDB storage + playback engine) */
export const replayManager = new ReplayManager();

const INITIAL_GEAR: EquippedGearState = {
  vest: 'vest_lv1',
  helmet: 'helmet_lv1',
  backpack: null,
};

const INITIAL_ITEMS: Record<StackItemId, number> = {
  bandage: 2,
  medkit: 1,
  nano_injector: 0,
  armor_plate: 1,
  stamina_ration: 1,
  recon_beacon: 0,
};

const INITIAL_RESERVE: Record<AmmoType, number> = {
  '5.56mm': WEAPONS.k14_ar.defaultReserve,
  '9mm': 0,
  '7.62mm': 0,
  '12ga': 0,
  '.45acp': WEAPONS.p45_pistol.defaultReserve,
};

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
  armor: 40,
  maxArmor: getMaxArmor(INITIAL_GEAR),
  stamina: 100,
  maxStamina: 100,
  walkToggle: false,
  crouchToggle: false,
  aiming: false,
  activeWeaponId: 'k14_ar' as WeaponId,
  reconActiveUntil: 0,
  staminaBoostUntil: 0,
  lobbySpinOffset: 0,
  teleportRequest: null as null | { x: number; y?: number; z: number; yaw?: number },
  slotSwitchRequest: null as null | (0 | 1 | 2),
  inventoryActions: [] as InventoryActionRequest[],
  pendingHurtFlash: 0,
};

/** Mutable live combat & loot world state (read at 60Hz by CombatWorld & PlayerController) */
export const combatRuntime = {
  lootSeed: initialLootGen.seed,
  loot: initialLootGen.items as WorldLootItem[],
  lootDirty: true,
  targets: [] as CombatTarget[],
  tracers: [] as TracerVfx[],
  impacts: [] as ImpactVfx[],
  nextVfxId: 1,
  muzzleFlashTimer: 0,
  muzzleFlashPos: { x: 0, y: 0, z: 0 },
  muzzleFlashColor: '#f5c77e',
};

/** Mutable live Battle Royale match runtime (read at 60Hz by BattleRoyaleWorld & PlayerController) */
export const brRuntime = {
  bots: [] as AiBot[],
  zoneRuntime: createInitialZone() as InternalZoneRuntime,
  active: false,
  countdownRemaining: 0,
  elapsedTime: 0,
  totalSurvivors: 13,
  playerAlive: true,
  playerKills: 0,
  playerDamageDealt: 0,
  playerHeadshots: 0,
  lootCollected: 0,
  lastKillerName: 'UNKNOWN',
  resetRequested: false,
  zoneWarnedShrink: false,
  nextKillId: 1,
};

const initialZoneState: ZoneState = { ...brRuntime.zoneRuntime.state };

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

let toastIdCounter = 1;

interface GameStoreState {
  mode: AppMode;
  gameMode: GameMode;
  lobbyTab: LobbyTab;
  pointerLocked: boolean;
  selectedSkinId: string;
  fps: number;
  settings: GameSettings;
  cameraSensitivity: number;
  hud: PlayerHudState;
  combat: CombatHudState;
  inventory: InventoryHudState;
  match: MatchHudState;
  progression: PlayerProgressionData;
  lastLevelUp: number | null;
  resultsView: 'overview' | 'aftermath' | 'replays';
  lastAftermath: AftermathSnapshot | null;
  aftermathHistory: AftermathSnapshot[];
  // Replay state (strictly isolated from live scoring & progression)
  replayLibrary: ReplayMetadata[];
  replayStorageError: string | null;
  activeReplay: ReplayRecording | null;
  lastCompletedReplay: ReplayRecording | null;
  replayReturnMode: 'title' | 'ended';
  replayInitialSeekSec: number;
  notifications: ToastNotification[];
  setMode: (mode: AppMode) => void;
  setResultsView: (view: 'overview' | 'aftermath' | 'replays') => void;
  refreshReplayLibrary: () => Promise<void>;
  openReplay: (recording: ReplayRecording, returnMode: 'title' | 'ended', seekSec?: number) => void;
  openReplayById: (replayId: string, returnMode: 'title' | 'ended', seekSec?: number) => Promise<boolean>;
  exitReplay: () => void;
  deleteReplayById: (replayId: string) => Promise<boolean>;
  toggleReplayFavourite: (replayId: string) => Promise<void>;
  setGameMode: (gm: GameMode) => void;
  setLobbyTab: (tab: LobbyTab) => void;
  setPointerLocked: (locked: boolean) => void;
  setSelectedSkinId: (id: string) => void;
  setFps: (fps: number) => void;
  setCameraSensitivity: (sens: number) => void;
  updateSettings: (partial: Partial<GameSettings>) => void;
  updateHud: (partial: Partial<PlayerHudState>) => void;
  updateCombat: (partial: Partial<CombatHudState>) => void;
  updateInventory: (partial: Partial<InventoryHudState>) => void;
  updateMatch: (partial: Partial<MatchHudState>) => void;
  pushKillFeed: (entry: Omit<KillFeedEntry, 'id' | 'timestamp'>) => void;
  pushNotification: (n: Omit<ToastNotification, 'id' | 'createdAt'>) => void;
  pruneNotifications: () => void;
  startBattleRoyaleMatch: () => void;
  startTrainingMode: () => void;
  finishMatch: (result: MatchResult) => void;
  unlockOrEquipSkin: (skinId: string) => boolean;
  unlockOrEquipWeaponSkin: (skinId: string) => boolean;
  unlockOrEquipAccessory: (accId: AccessoryId, price: number) => boolean;
  unlockOrEquipFrame: (frameId: ProfileFrameId, price: number) => boolean;
  setEquippedTitle: (title: string) => void;
  setPrimaryWeaponId: (weaponId: WeaponId) => void;
  claimMission: (missionId: string) => boolean;
  updateCallsign: (callsign: string) => void;
  restoreProgression: (data: PlayerProgressionData) => void;
  requestTeleport: (x: number, z: number, yaw?: number) => void;
  requestSlotSwitch: (slot: 0 | 1 | 2) => void;
  enqueueInventoryAction: (action: InventoryActionRequest) => void;
}

export const useGameStore = create<GameStoreState>((set, get) => ({
  mode: 'title',
  gameMode: 'battle_royale',
  lobbyTab: 'play',
  pointerLocked: false,
  selectedSkinId: initialProgression.equippedSkinId,
  fps: 60,
  settings: DEFAULT_SETTINGS,
  cameraSensitivity: 1.0,
  progression: initialProgression,
  lastLevelUp: null,
  resultsView: 'overview',
  lastAftermath: initialAftermathHistory[0] ?? null,
  aftermathHistory: initialAftermathHistory,
  replayLibrary: [],
  replayStorageError: null,
  activeReplay: null,
  lastCompletedReplay: null,
  replayReturnMode: 'title',
  replayInitialSeekSec: 0,
  notifications: [],
  hud: {
    health: 100,
    maxHealth: 100,
    armor: 40,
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
    hitHurtFlash: 0,
  },
  inventory: {
    items: { ...INITIAL_ITEMS },
    equipment: { ...INITIAL_GEAR },
    capacity: getBackpackCapacity(INITIAL_GEAR),
    used: getBackpackUsed(INITIAL_ITEMS),
    maxArmor: getMaxArmor(INITIAL_GEAR),
    activeUse: null,
    reconRemaining: 0,
    staminaBoostRemaining: 0,
    lootSeed: initialLootGen.seed,
  },
  match: {
    active: false,
    countdown: 0,
    elapsedTime: 0,
    totalSurvivors: 13,
    aliveCount: 13,
    playerKills: 0,
    playerDamageDealt: 0,
    playerHeadshots: 0,
    lootCollected: 0,
    outsideZone: false,
    zone: initialZoneState,
    killFeed: [],
    result: null,
  },
  setMode: (mode) => set({ mode }),
  setResultsView: (resultsView) => set({ resultsView }),
  refreshReplayLibrary: async () => {
    const items = await replayManager.listReplays();
    set({ replayLibrary: items });
  },
  openReplay: (recording, returnMode, seekSec = 0) => {
    if (document.pointerLockElement) document.exitPointerLock();
    replayManager.player.load(recording, seekSec);
    set({
      mode: 'replay',
      activeReplay: recording,
      replayReturnMode: returnMode,
      replayInitialSeekSec: seekSec,
    });
  },
  openReplayById: async (replayId, returnMode, seekSec = 0) => {
    const rec = await replayManager.loadReplay(replayId);
    if (!rec) {
      set({ replayStorageError: 'Replay recording could not be loaded or is no longer available.' });
      return false;
    }
    if (document.pointerLockElement) document.exitPointerLock();
    replayManager.player.load(rec, seekSec);
    set({
      mode: 'replay',
      activeReplay: rec,
      replayReturnMode: returnMode,
      replayInitialSeekSec: seekSec,
      replayStorageError: null,
    });
    return true;
  },
  exitReplay: () => {
    if (document.pointerLockElement) document.exitPointerLock();
    replayManager.player.unload();
    const backMode = get().replayReturnMode;
    set({
      mode: backMode,
      activeReplay: null,
    });
  },
  deleteReplayById: async (replayId) => {
    const ok = await replayManager.deleteReplay(replayId);
    if (ok) {
      const items = await replayManager.listReplays();
      set((s) => ({
        replayLibrary: items,
        lastCompletedReplay:
          s.lastCompletedReplay?.metadata.replayId === replayId ? null : s.lastCompletedReplay,
      }));
    }
    return ok;
  },
  toggleReplayFavourite: async (replayId) => {
    const cur = get().replayLibrary.find((m) => m.replayId === replayId);
    if (!cur) return;
    await replayManager.setFavourite(replayId, !cur.favourite);
    const items = await replayManager.listReplays();
    set({ replayLibrary: items });
  },
  setGameMode: (gameMode) => set({ gameMode }),
  setLobbyTab: (lobbyTab) => set({ lobbyTab }),
  setPointerLocked: (pointerLocked) => set({ pointerLocked }),
  setSelectedSkinId: (selectedSkinId) =>
    set((state) => {
      const nextProg = { ...state.progression, equippedSkinId: selectedSkinId };
      saveProgression(nextProg);
      return { selectedSkinId, progression: nextProg };
    }),
  setFps: (fps) => set({ fps }),
  setCameraSensitivity: (cameraSensitivity) => set({ cameraSensitivity }),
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
  updateInventory: (partial) =>
    set((state) => ({
      inventory: { ...state.inventory, ...partial },
    })),
  updateMatch: (partial) =>
    set((state) => ({
      match: { ...state.match, ...partial },
    })),
  pushKillFeed: (entry) =>
    set((state) => {
      const kf: KillFeedEntry = {
        ...entry,
        id: `kf_${brRuntime.nextKillId++}`,
        timestamp: performance.now(),
      };
      return {
        match: {
          ...state.match,
          killFeed: [kf, ...state.match.killFeed].slice(0, 5),
        },
      };
    }),
  startBattleRoyaleMatch: () =>
    set((state) => {
      const botCount = Math.max(10, Math.min(15, state.settings.botCount));
      const total = botCount + 1;
      brRuntime.active = true;
      brRuntime.countdownRemaining = 4.0;
      brRuntime.elapsedTime = 0;
      brRuntime.totalSurvivors = total;
      brRuntime.playerAlive = true;
      brRuntime.playerKills = 0;
      brRuntime.playerDamageDealt = 0;
      brRuntime.playerHeadshots = 0;
      brRuntime.lootCollected = 0;
      brRuntime.lastKillerName = 'UNKNOWN';
      brRuntime.zoneRuntime = createInitialZone();
      brRuntime.zoneWarnedShrink = false;
      brRuntime.resetRequested = true;

      // Reset & start fresh MatchStatisticsManager session
      replayManager.recorder.abort();
      matchStatsManager.startMatch({
        mode: 'battle_royale',
        totalSurvivors: total,
        startingWeaponId: state.progression.primaryWeaponId,
      });

      return {
        mode: 'countdown',
        resultsView: 'overview',
        lastCompletedReplay: null,
        replayStorageError: null,
        notifications: [],
        match: {
          active: true,
          countdown: 4.0,
          elapsedTime: 0,
          totalSurvivors: total,
          aliveCount: total,
          playerKills: 0,
          playerDamageDealt: 0,
          playerHeadshots: 0,
          lootCollected: 0,
          outsideZone: false,
          zone: { ...brRuntime.zoneRuntime.state },
          killFeed: [],
          result: null,
        },
      };
    }),
  startTrainingMode: () =>
    set((state) => {
      brRuntime.active = false;
      brRuntime.bots = [];
      brRuntime.resetRequested = true;
      playerTelemetry.teleportRequest = { x: 0, z: 60, yaw: Math.PI };
      return {
        mode: 'playing',
        gameMode: 'training',
        lastLevelUp: null,
        notifications: [],
        match: {
          ...state.match,
          active: false,
          result: null,
        },
      };
    }),
  finishMatch: (result) => {
    brRuntime.active = false;
    if (document.pointerLockElement) document.exitPointerLock();

    const curCombat = get().combat;
    const activeSlot = curCombat.slots[curCombat.activeSlot];
    const finalFrame = {
      elapsedSec: Math.max(brRuntime.elapsedTime, result.survivalTime),
      player: {
        x: playerTelemetry.x,
        y: playerTelemetry.y,
        z: playerTelemetry.z,
        yaw: playerTelemetry.yaw,
        pitch: playerTelemetry.pitch,
        charYaw: playerTelemetry.charYaw,
        speed: playerTelemetry.speed,
        vy: playerTelemetry.vy,
        grounded: playerTelemetry.grounded,
        crouching: playerTelemetry.stance === 'crouching',
        aiming: playerTelemetry.aiming,
        moveState: playerTelemetry.moveState,
        weaponId: playerTelemetry.activeWeaponId,
        ammoInMag: activeSlot?.ammoInMag ?? 0,
        reloading: curCombat.reloading,
        health: playerTelemetry.health,
        armor: playerTelemetry.armor,
        alive: brRuntime.playerAlive,
      },
      bots: brRuntime.bots,
      zone: brRuntime.zoneRuntime.state,
      aliveCount: brRuntime.bots.reduce((acc, b) => acc + (b.alive ? 1 : 0), 0) + (brRuntime.playerAlive ? 1 : 0),
    };

    const recorded = replayManager.recorder.finalize({
      victory: result.victory,
      placement: result.placement,
      kills: result.kills,
      durationSec: result.survivalTime,
      reason: result.reason,
      finalFrame,
    });

    if (recorded) {
      void replayManager.storage.saveReplay(recorded).then(async (saveRes) => {
        const items = await replayManager.listReplays();
        set({
          replayLibrary: items,
          replayStorageError: saveRes.ok
            ? null
            : `Replay could not be saved locally (${saveRes.error ?? 'storage unavailable'}). You can still watch this match now.`,
        });
      });
    }

    set((state) => {
      // Idempotent finalization: runs EXACTLY ONCE per match and persists to history before showing results
      const finalized = matchStatsManager.finalizeMatch({
        victory: result.victory,
        placement: result.placement,
        totalSurvivors: result.totalSurvivors,
        survivalSeconds: result.survivalTime,
        reason: result.reason,
      });
      const updatedHistory = [
        finalized,
        ...state.aftermathHistory.filter((s) => s.matchId !== finalized.matchId),
      ].slice(0, 20);

      const applied = applyMatchToProgression(
        state.progression,
        result,
        state.combat.rangeHits,
      );
      return {
        mode: 'ended',
        resultsView: 'overview',
        lastAftermath: finalized,
        aftermathHistory: updatedHistory,
        lastCompletedReplay: recorded,
        progression: applied.next,
        lastLevelUp: applied.leveledUp ? applied.newLevel : null,
        match: {
          ...state.match,
          active: false,
          result,
        },
      };
    });
  },
  unlockOrEquipSkin: (skinId) => {
    let ok = false;
    set((state) => {
      const p = state.progression;
      if (p.unlockedSkins.includes(skinId)) {
        const next = { ...p, equippedSkinId: skinId };
        saveProgression(next);
        ok = true;
        return { progression: next, selectedSkinId: skinId };
      }
      const def = OPERATIVE_SKINS.find((s) => s.id === skinId);
      if (!def || p.lastCoins < def.priceCredits) return {};
      const next = {
        ...p,
        lastCoins: p.lastCoins - def.priceCredits,
        unlockedSkins: [...p.unlockedSkins, skinId],
        equippedSkinId: skinId,
      };
      saveProgression(next);
      ok = true;
      return { progression: next, selectedSkinId: skinId };
    });
    return ok;
  },
  unlockOrEquipWeaponSkin: (skinId) => {
    let ok = false;
    set((state) => {
      const p = state.progression;
      if (p.unlockedWeaponSkins.includes(skinId)) {
        const next = { ...p, equippedWeaponSkinId: skinId };
        saveProgression(next);
        ok = true;
        return { progression: next };
      }
      const def = WEAPON_SKINS.find((s) => s.id === skinId);
      if (!def || p.lastCoins < def.priceCredits) return {};
      const next = {
        ...p,
        lastCoins: p.lastCoins - def.priceCredits,
        unlockedWeaponSkins: [...p.unlockedWeaponSkins, skinId],
        equippedWeaponSkinId: skinId,
      };
      saveProgression(next);
      ok = true;
      return { progression: next };
    });
    return ok;
  },
  unlockOrEquipAccessory: (accId, price) => {
    let ok = false;
    set((state) => {
      const p = state.progression;
      if (p.unlockedAccessories.includes(accId)) {
        const next = { ...p, equippedAccessoryId: accId };
        saveProgression(next);
        ok = true;
        return { progression: next };
      }
      if (p.lastCoins < price) return {};
      const next = {
        ...p,
        lastCoins: p.lastCoins - price,
        unlockedAccessories: [...p.unlockedAccessories, accId],
        equippedAccessoryId: accId,
      };
      saveProgression(next);
      ok = true;
      return { progression: next };
    });
    return ok;
  },
  unlockOrEquipFrame: (frameId, price) => {
    let ok = false;
    set((state) => {
      const p = state.progression;
      if (p.unlockedFrames.includes(frameId)) {
        const next = { ...p, equippedFrameId: frameId };
        saveProgression(next);
        ok = true;
        return { progression: next };
      }
      if (p.lastCoins < price) return {};
      const next = {
        ...p,
        lastCoins: p.lastCoins - price,
        unlockedFrames: [...p.unlockedFrames, frameId],
        equippedFrameId: frameId,
      };
      saveProgression(next);
      ok = true;
      return { progression: next };
    });
    return ok;
  },
  setEquippedTitle: (equippedTitle) =>
    set((state) => {
      const next = { ...state.progression, equippedTitle };
      saveProgression(next);
      return { progression: next };
    }),
  setPrimaryWeaponId: (primaryWeaponId) =>
    set((state) => {
      const next = { ...state.progression, primaryWeaponId };
      saveProgression(next);
      return { progression: next };
    }),
  claimMission: (missionId) => {
    let ok = false;
    set((state) => {
      const p = state.progression;
      if (p.claimedMissions.includes(missionId)) return {};
      const m = MISSIONS.find((x) => x.id === missionId);
      if (!m) return {};
      if (getMissionProgress(p.stats, m.type) < m.target) return {};
      const next = {
        ...p,
        xp: p.xp + m.xpReward,
        lastCoins: p.lastCoins + m.creditReward,
        claimedMissions: [...p.claimedMissions, missionId],
      };
      saveProgression(next);
      ok = true;
      return { progression: next };
    });
    return ok;
  },
  updateCallsign: (raw) =>
    set((state) => {
      const clean = raw.trim().toUpperCase().slice(0, 14) || 'WARDEN-1';
      const next = { ...state.progression, callsign: clean };
      saveProgression(next);
      return { progression: next };
    }),
  restoreProgression: (data) => {
    saveProgression(data);
    set({ progression: data, selectedSkinId: data.equippedSkinId });
  },
  pushNotification: (n) =>
    set((state) => {
      const entry: ToastNotification = {
        ...n,
        id: toastIdCounter++,
        createdAt: performance.now(),
      };
      return {
        notifications: [entry, ...state.notifications].slice(0, 4),
      };
    }),
  pruneNotifications: () =>
    set((state) => {
      const now = performance.now();
      const filtered = state.notifications.filter((n) => now - n.createdAt < 3400);
      return filtered.length === state.notifications.length ? state : { notifications: filtered };
    }),
  requestTeleport: (x, z, yaw) => {
    playerTelemetry.teleportRequest = { x, z, yaw };
  },
  requestSlotSwitch: (slot) => {
    playerTelemetry.slotSwitchRequest = slot;
  },
  enqueueInventoryAction: (action) => {
    playerTelemetry.inventoryActions.push(action);
  },
}));

export type { EquipmentItemId };
