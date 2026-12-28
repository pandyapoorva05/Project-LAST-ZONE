import { BotDifficulty, GameMode, WeaponId } from '../../types/game';
import { BotFsmState } from '../aiBots';
import { PlayerMoveState } from '../../store/gameStore';

/**
 * Versioned data format for PROJECT: LAST ZONE local match recording & replay.
 * Designed around compact timestamped snapshots, periodic keyframes, and discrete events
 * (no video encoding, zero dependency on rerunning nondeterministic physics/AI).
 */

export const REPLAY_FORMAT_VERSION = 1;
export const DEFAULT_SNAPSHOT_HZ = 10; // 100ms conservative sample rate
export const DEFAULT_KEYFRAME_INTERVAL_SEC = 5.0; // full state anchor every 5s
export const DEFAULT_MAX_UNPROTECTED_REPLAYS = 5;

export type ReplayCameraMode = 'player' | 'first_person' | 'free' | 'follow' | 'aerial';
export type ReplaySpeed = 0.25 | 0.5 | 1 | 2 | 4;

export const REPLAY_SPEEDS: ReplaySpeed[] = [0.25, 0.5, 1, 2, 4];

export interface ReplayBotRosterEntry {
  id: string;
  callsign: string;
  skinId: string;
  difficulty: BotDifficulty;
}

export interface ReplayPlayerSnapshot {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  charYaw: number;
  speed: number;
  vy: number;
  grounded: boolean;
  crouching: boolean;
  aiming: boolean;
  moveState: PlayerMoveState;
  weaponId: WeaponId;
  ammoInMag: number;
  reloading: boolean;
  health: number;
  armor: number;
  alive: boolean;
}

export interface ReplayBotSnapshot {
  /** Index into recording.roster (keeps snapshot payloads compact!) */
  i: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  health: number;
  alive: boolean;
  weaponId: WeaponId;
  fsm: BotFsmState;
  hitFlash: number;
}

export interface ReplayZoneSnapshot {
  phase: number;
  cx: number;
  cz: number;
  r: number;
  tx: number;
  tz: number;
  tr: number;
  shrinking: boolean;
}

export interface ReplayFrameSnapshot {
  /** Elapsed match time in seconds (rounded to 3 decimal places) */
  t: number;
  player: ReplayPlayerSnapshot;
  bots: ReplayBotSnapshot[];
  zone: ReplayZoneSnapshot;
  aliveCount: number;
}

export interface ReplayKeyframe {
  /** Elapsed match time in seconds */
  t: number;
  /** Index into recording.snapshots */
  snapshotIndex: number;
  /** Index of the first event in recording.events at or after this keyframe */
  eventIndex: number;
}

export type ReplayEventType =
  | 'match_start'
  | 'landing'
  | 'shot'
  | 'reload'
  | 'weapon_switch'
  | 'healing'
  | 'damage'
  | 'elimination'
  | 'rare_loot'
  | 'zone_shift'
  | 'match_end';

export interface ReplayEvent {
  id: number;
  t: number;
  type: ReplayEventType;
  label: string;
  detail?: string;
  actorId?: string;
  actorName?: string;
  targetId?: string;
  targetName?: string;
  weaponId?: WeaponId;
  damage?: number;
  headshot?: boolean;
  distanceMeters?: number;
  isPlayerInvolved?: boolean;
  /** Optional 3D shot tracer coordinates for exact visual reconstruction */
  sx?: number;
  sy?: number;
  sz?: number;
  ex?: number;
  ey?: number;
  ez?: number;
  color?: string;
  /** Optional impact coordinate */
  ix?: number;
  iy?: number;
  iz?: number;
}

export type ReplayHighlightKind =
  | 'elimination'
  | 'headshot_elimination'
  | 'highest_damage'
  | 'long_range_elimination'
  | 'final_fight'
  | 'victory'
  | 'player_eliminated';

export interface ReplayHighlight {
  id: string;
  kind: ReplayHighlightKind;
  title: string;
  detail: string;
  /** Exact event timestamp (seconds) */
  t: number;
  /** Recommended lead-in jump timestamp (seconds) so playback catches the action */
  jumpToSec: number;
  priority: number;
}

export interface ReplayMetadata {
  replayId: string;
  matchId: string;
  formatVersion: number;
  createdAtIso: string;
  mapId: string;
  mapName: string;
  mode: GameMode;
  playerCallsign: string;
  playerSkinId: string;
  playerWeaponSkinId: string;
  playerAccessoryId: string;
  totalSurvivors: number;
  placement: number;
  kills: number;
  victory: boolean;
  durationSec: number;
  reason: string;
  botDifficulty: BotDifficulty;
  snapshotHz: number;
  snapshotCount: number;
  eventCount: number;
  highlightCount: number;
  approxBytes: number;
  favourite: boolean;
  available: boolean;
}

export interface ReplayInitialState {
  player: ReplayPlayerSnapshot;
  bots: ReplayBotSnapshot[];
  zone: ReplayZoneSnapshot;
}

export interface ReplayRecording {
  metadata: ReplayMetadata;
  roster: ReplayBotRosterEntry[];
  initialState: ReplayInitialState;
  snapshots: ReplayFrameSnapshot[];
  events: ReplayEvent[];
  keyframes: ReplayKeyframe[];
  highlights: ReplayHighlight[];
}

export interface ReplaySaveResult {
  ok: boolean;
  error?: string;
  approxBytes: number;
  prunedCount: number;
}
