import { AmmoType, BotDifficulty, GameMode, WeaponId, ZoneState } from '../types/game';
import { AccessoryId } from '../game/progression';
import { EquippedGearState, StackItemId } from '../game/lootSystem';

/**
 * Shared client/server network protocol contracts for future online multiplayer.
 *
 * NOTE: Online networking is NOT active in the single-player Phase 6 build.
 * These interfaces establish clean authoritative server-side boundaries so a
 * dedicated WebSocket / WebRTC server can drop in without rewriting gameplay logic.
 */

export const NET_PROTOCOL_VERSION = 1;
export const SERVER_TICK_RATE_HZ = 20;
export const CLIENT_INPUT_RATE_HZ = 60;
export const INTERPOLATION_DELAY_MS = 100;

export type SessionId = string;
export type MatchId = string;

export interface PlayerSession {
  sessionId: SessionId;
  callsign: string;
  region: string;
  authToken: string; // issued by identity backend (never trusted from client blindly)
  partyId?: string;
}

export interface MatchmakingTicket {
  ticketId: string;
  sessionId: SessionId;
  mode: GameMode;
  region: string;
  mmr: number;
  queuedAtMs: number;
}

export interface MatchAllocation {
  matchId: MatchId;
  serverEndpoint: string;
  region: string;
  mode: GameMode;
  seed: number; // deterministic world/loot seed
  maxPlayers: number;
  fillWithBots: boolean;
  botDifficulty: BotDifficulty;
}

/** Input command sent from client -> authoritative server every tick */
export interface ClientInputFrame {
  seq: number;
  clientTimeMs: number;
  moveForward: number; // -1..1
  moveRight: number; // -1..1
  yaw: number;
  pitch: number;
  sprint: boolean;
  crouch: boolean;
  jump: boolean;
  aiming: boolean;
  firing: boolean;
  reloading: boolean;
  switchSlot?: 0 | 1 | 2;
  interactLootUid?: string;
  useItemId?: StackItemId;
}

/** Authoritative entity state replicated from server -> clients */
export interface ReplicatedOperativeState {
  id: string;
  callsign: string;
  isBot: boolean;
  alive: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  crouching: boolean;
  aiming: boolean;
  health: number;
  maxHealth: number;
  armor: number;
  activeWeaponId: WeaponId;
  skinId: string;
  weaponSkinId: string;
  accessoryId: AccessoryId;
}

/** Authoritative snapshot broadcast from server at SERVER_TICK_RATE_HZ */
export interface AuthoritativeMatchSnapshot {
  matchId: MatchId;
  serverTick: number;
  serverTimeMs: number;
  phase: 'countdown' | 'playing' | 'ended';
  aliveCount: number;
  zone: ZoneState;
  operatives: ReplicatedOperativeState[];
  removedLootUids: string[];
  lastProcessedInputSeq: Record<SessionId, number>;
}

/** Private player-only inventory delta (never broadcast to opponents) */
export interface PrivateInventorySync {
  slots: Array<{ weaponId: WeaponId; ammoInMag: number } | null>;
  reserveAmmo: Record<AmmoType, number>;
  items: Record<StackItemId, number>;
  equipment: EquippedGearState;
}

export type ClientToServerMessage =
  | { type: 'hello'; protocolVersion: number; session: PlayerSession }
  | { type: 'queue_join'; mode: GameMode; region: string }
  | { type: 'queue_cancel'; ticketId: string }
  | { type: 'input'; frame: ClientInputFrame }
  | { type: 'drop_item'; payload: { kind: 'weapon' | 'item' | 'ammo' | 'equipment'; id: string; count?: number } }
  | { type: 'ping'; clientTimeMs: number };

export type ServerToClientMessage =
  | { type: 'welcome'; serverTimeMs: number; tickRateHz: number }
  | { type: 'match_found'; allocation: MatchAllocation }
  | { type: 'snapshot'; snapshot: AuthoritativeMatchSnapshot }
  | { type: 'inventory_sync'; inventory: PrivateInventorySync }
  | { type: 'kill_event'; killer: string; victim: string; weaponCode: string; headshot: boolean }
  | { type: 'match_ended'; placement: number; totalSurvivors: number; reason: string }
  | { type: 'pong'; clientTimeMs: number; serverTimeMs: number }
  | { type: 'error'; code: string; message: string };
