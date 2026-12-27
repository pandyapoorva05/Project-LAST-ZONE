import { create } from 'zustand';
import { GameSettings } from '../types/game';

export type PlayerStance = 'standing' | 'crouching' | 'airborne';
export type PlayerMoveState = 'idle' | 'walking' | 'running' | 'sprinting' | 'crouching' | 'jumping';
export type AppMode = 'title' | 'playing' | 'paused';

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
 * High-frequency mutable telemetry shared between PlayerController,
 * Mini-map canvas, and directional light shadow follower with ZERO React re-renders.
 */
export const playerTelemetry = {
  x: 0,
  y: 4.5,
  z: 32,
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
  teleportRequest: null as null | { x: number; y?: number; z: number; yaw?: number },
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
  setMode: (mode: AppMode) => void;
  setPointerLocked: (locked: boolean) => void;
  setSelectedSkinId: (id: string) => void;
  setFps: (fps: number) => void;
  updateSettings: (partial: Partial<GameSettings>) => void;
  updateHud: (partial: Partial<PlayerHudState>) => void;
  requestTeleport: (x: number, z: number, yaw?: number) => void;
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
    sectorCode: 'SEC-00',
    sectorName: 'IRON BRIDGE SOUTH',
    x: 0,
    y: 4.5,
    z: 32,
    yaw: 0,
    pitch: -0.14,
    surface: 'ASPHALT',
    walkToggle: false,
    crouchToggle: false,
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
  requestTeleport: (x, z, yaw) => {
    playerTelemetry.teleportRequest = { x, z, yaw };
  },
}));
