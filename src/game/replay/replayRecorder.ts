import { BotDifficulty, GameMode, WeaponId, ZoneState } from '../../types/game';
import { AiBot } from '../aiBots';
import { PlayerMoveState } from '../../store/gameStore';
import { extractReplayHighlights } from './replayHighlights';
import {
  DEFAULT_KEYFRAME_INTERVAL_SEC,
  DEFAULT_SNAPSHOT_HZ,
  REPLAY_FORMAT_VERSION,
  ReplayBotRosterEntry,
  ReplayBotSnapshot,
  ReplayEvent,
  ReplayEventType,
  ReplayFrameSnapshot,
  ReplayInitialState,
  ReplayKeyframe,
  ReplayMetadata,
  ReplayPlayerSnapshot,
  ReplayRecording,
  ReplayZoneSnapshot,
} from './replayTypes';

/** Compact numeric rounding reduces JSON payload size ~45–60% with negligible visual error */
function q2(n: number): number {
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}
function q3(n: number): number {
  return Number.isFinite(n) ? Math.round(n * 1000) / 1000 : 0;
}

export interface ReplayStartParams {
  matchId: string;
  mapId?: string;
  mapName?: string;
  mode: GameMode;
  playerCallsign: string;
  playerSkinId: string;
  playerWeaponSkinId: string;
  playerAccessoryId: string;
  totalSurvivors: number;
  botDifficulty: BotDifficulty;
  bots: AiBot[];
  initialPlayer: ReplayPlayerSnapshot;
  initialZone: ZoneState;
  snapshotHz?: number;
  keyframeIntervalSec?: number;
}

export interface LiveFrameInput {
  elapsedSec: number;
  player: {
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
  };
  bots: AiBot[];
  zone: ZoneState;
  aliveCount: number;
}

/**
 * Event-driven + throttled snapshot recorder for local Battle Royale matches.
 * Records strictly the resulting gameplay states so playback reproduces the original match
 * without rerunning nondeterministic physics or AI.
 */
export class ReplayRecorder {
  private recording = false;
  private finalized = false;
  private matchId = '';
  private mapId = 'iron_isle';
  private mapName = 'IRON ISLE';
  private mode: GameMode = 'battle_royale';
  private playerCallsign = 'WARDEN-1';
  private playerSkinId = 'vanguard_olive';
  private playerWeaponSkinId = 'standard_steel';
  private playerAccessoryId = 'none';
  private totalSurvivors = 13;
  private botDifficulty: BotDifficulty = 'operator';
  private snapshotHz = DEFAULT_SNAPSHOT_HZ;
  private snapshotIntervalSec = 1 / DEFAULT_SNAPSHOT_HZ;
  private keyframeIntervalSec = DEFAULT_KEYFRAME_INTERVAL_SEC;

  private lastSnapshotT = -999;
  private lastKeyframeT = -999;
  private lastElapsedSec = 0;
  private eventSeq = 1;
  private maxEvents = 4000;
  private maxSnapshots = 9000; // ~15 minutes at 10 Hz

  private roster: ReplayBotRosterEntry[] = [];
  private botIndexMap = new Map<string, number>();
  private initialState: ReplayInitialState | null = null;
  private snapshots: ReplayFrameSnapshot[] = [];
  private events: ReplayEvent[] = [];
  private keyframes: ReplayKeyframe[] = [];
  private lastRecording: ReplayRecording | null = null;

  public isRecording(): boolean {
    return this.recording && !this.finalized;
  }

  public getLastRecording(): ReplayRecording | null {
    return this.lastRecording;
  }

  public getMatchId(): string {
    return this.matchId;
  }

  private packPlayer(p: LiveFrameInput['player']): ReplayPlayerSnapshot {
    return {
      x: q2(p.x),
      y: q2(p.y),
      z: q2(p.z),
      yaw: q3(p.yaw),
      pitch: q3(p.pitch),
      charYaw: q3(p.charYaw),
      speed: q2(p.speed),
      vy: q2(p.vy),
      grounded: p.grounded,
      crouching: p.crouching,
      aiming: p.aiming,
      moveState: p.moveState,
      weaponId: p.weaponId,
      ammoInMag: Math.max(0, Math.round(p.ammoInMag)),
      reloading: p.reloading,
      health: Math.max(0, Math.round(p.health)),
      armor: Math.max(0, Math.round(p.armor)),
      alive: p.alive,
    };
  }

  private packBots(bots: AiBot[]): ReplayBotSnapshot[] {
    const out: ReplayBotSnapshot[] = [];
    for (let k = 0; k < bots.length; k++) {
      const b = bots[k];
      let idx = this.botIndexMap.get(b.id);
      if (idx === undefined) {
        idx = this.roster.length;
        this.botIndexMap.set(b.id, idx);
        this.roster.push({
          id: b.id,
          callsign: b.callsign,
          skinId: b.skinId,
          difficulty: b.difficulty,
        });
      }
      out.push({
        i: idx,
        x: q2(b.x),
        y: q2(b.y),
        z: q2(b.z),
        yaw: q3(b.yaw),
        speed: q2(b.speed),
        health: Math.max(0, Math.round(b.health)),
        alive: b.alive,
        weaponId: b.weaponId,
        fsm: b.fsm,
        hitFlash: q2(b.hitFlash),
      });
    }
    return out;
  }

  private packZone(z: ZoneState): ReplayZoneSnapshot {
    return {
      phase: z.phase,
      cx: q2(z.centerX),
      cz: q2(z.centerZ),
      r: q2(z.radius),
      tx: q2(z.targetCenterX),
      tz: q2(z.targetCenterZ),
      tr: q2(z.targetRadius),
      shrinking: z.shrinking,
    };
  }

  public start(params: ReplayStartParams) {
    this.recording = true;
    this.finalized = false;
    this.lastRecording = null;
    this.matchId = params.matchId;
    this.mapId = params.mapId ?? 'iron_isle';
    this.mapName = params.mapName ?? 'IRON ISLE';
    this.mode = params.mode;
    this.playerCallsign = params.playerCallsign;
    this.playerSkinId = params.playerSkinId;
    this.playerWeaponSkinId = params.playerWeaponSkinId;
    this.playerAccessoryId = params.playerAccessoryId;
    this.totalSurvivors = Math.max(1, params.totalSurvivors);
    this.botDifficulty = params.botDifficulty;

    this.snapshotHz = Math.max(2, Math.min(20, params.snapshotHz ?? DEFAULT_SNAPSHOT_HZ));
    this.snapshotIntervalSec = 1 / this.snapshotHz;
    this.keyframeIntervalSec = Math.max(1, params.keyframeIntervalSec ?? DEFAULT_KEYFRAME_INTERVAL_SEC);

    this.lastSnapshotT = -999;
    this.lastKeyframeT = -999;
    this.lastElapsedSec = 0;
    this.eventSeq = 1;
    this.roster = [];
    this.botIndexMap.clear();
    this.snapshots = [];
    this.events = [];
    this.keyframes = [];

    const initialBots = this.packBots(params.bots);
    const initialZone = this.packZone(params.initialZone);
    const initialPlayer = this.packPlayer(params.initialPlayer);

    this.initialState = {
      player: initialPlayer,
      bots: initialBots,
      zone: initialZone,
    };

    const startSnap: ReplayFrameSnapshot = {
      t: 0,
      player: initialPlayer,
      bots: initialBots,
      zone: initialZone,
      aliveCount: params.totalSurvivors,
    };
    this.snapshots.push(startSnap);
    this.keyframes.push({ t: 0, snapshotIndex: 0, eventIndex: 0 });
    this.lastSnapshotT = 0;
    this.lastKeyframeT = 0;

    this.recordEvent({
      t: 0,
      type: 'match_start',
      label: 'Match Start',
      detail: `${params.totalSurvivors} operatives deployed on ${this.mapName}`,
      isPlayerInvolved: true,
    });
    this.recordEvent({
      t: 0.25,
      type: 'landing',
      label: 'Operative Deployed',
      detail: `Sector drop — ${this.playerCallsign}`,
      actorId: 'player',
      actorName: this.playerCallsign,
      isPlayerInvolved: true,
    });
  }

  /**
   * Called from the simulation loop; records a snapshot only when the configured
   * sampling interval has elapsed (conservative overhead).
   */
  public sampleFrame(input: LiveFrameInput, force = false) {
    if (!this.isRecording()) return;
    const t = Math.max(this.lastElapsedSec, q3(input.elapsedSec));
    this.lastElapsedSec = t;

    if (!force && t - this.lastSnapshotT < this.snapshotIntervalSec - 0.0005) return;
    if (this.snapshots.length >= this.maxSnapshots) return;

    const snap: ReplayFrameSnapshot = {
      t,
      player: this.packPlayer(input.player),
      bots: this.packBots(input.bots),
      zone: this.packZone(input.zone),
      aliveCount: input.aliveCount,
    };
    const snapIdx = this.snapshots.length;
    this.snapshots.push(snap);
    this.lastSnapshotT = t;

    if (force || t - this.lastKeyframeT >= this.keyframeIntervalSec) {
      this.keyframes.push({
        t,
        snapshotIndex: snapIdx,
        eventIndex: this.events.length,
      });
      this.lastKeyframeT = t;
    }
  }

  public recordEvent(params: Omit<ReplayEvent, 'id' | 't'> & { t?: number }) {
    if (!this.isRecording()) return;
    if (this.events.length >= this.maxEvents) {
      // Preserve match_start (0) and important combat events by dropping oldest shot tracers first
      const dropIdx = this.events.findIndex((e, idx) => idx > 1 && e.type === 'shot');
      if (dropIdx !== -1) this.events.splice(dropIdx, 1);
      else return;
    }
    const t = params.t !== undefined ? Math.max(0, q3(params.t)) : this.lastElapsedSec;
    if (t > this.lastElapsedSec) this.lastElapsedSec = t;

    const ev: ReplayEvent = {
      id: this.eventSeq++,
      t,
      type: params.type,
      label: params.label,
      detail: params.detail,
      actorId: params.actorId,
      actorName: params.actorName,
      targetId: params.targetId,
      targetName: params.targetName,
      weaponId: params.weaponId,
      damage: params.damage !== undefined ? Math.round(params.damage) : undefined,
      headshot: params.headshot,
      distanceMeters: params.distanceMeters !== undefined ? q2(params.distanceMeters) : undefined,
      isPlayerInvolved: params.isPlayerInvolved,
      sx: params.sx !== undefined ? q2(params.sx) : undefined,
      sy: params.sy !== undefined ? q2(params.sy) : undefined,
      sz: params.sz !== undefined ? q2(params.sz) : undefined,
      ex: params.ex !== undefined ? q2(params.ex) : undefined,
      ey: params.ey !== undefined ? q2(params.ey) : undefined,
      ez: params.ez !== undefined ? q2(params.ez) : undefined,
      color: params.color,
      ix: params.ix !== undefined ? q2(params.ix) : undefined,
      iy: params.iy !== undefined ? q2(params.iy) : undefined,
      iz: params.iz !== undefined ? q2(params.iz) : undefined,
    };
    this.events.push(ev);
  }

  /**
   * Idempotent finalization: seals the replay recording, extracts highlights,
   * and returns the complete versioned ReplayRecording object.
   */
  public finalize(params: {
    victory: boolean;
    placement: number;
    kills: number;
    durationSec: number;
    reason: string;
    finalFrame?: LiveFrameInput;
  }): ReplayRecording | null {
    if (this.finalized) return this.lastRecording;
    if (!this.recording || !this.initialState) return null;

    if (params.finalFrame) {
      this.sampleFrame(params.finalFrame, true);
    }

    const durationSec = Math.max(this.lastElapsedSec, q3(Math.max(0, params.durationSec)));
    this.recordEvent({
      t: durationSec,
      type: 'match_end',
      label: params.victory ? 'Victory — Last Standing' : `Eliminated (#${params.placement})`,
      detail: params.reason,
      isPlayerInvolved: true,
    });

    this.recording = false;
    this.finalized = true;

    const highlights = extractReplayHighlights({
      events: this.events,
      durationSec,
      victory: params.victory,
      playerCallsign: this.playerCallsign,
    });

    const metadata: ReplayMetadata = {
      replayId: `rpl_${this.matchId}`,
      matchId: this.matchId,
      formatVersion: REPLAY_FORMAT_VERSION,
      createdAtIso: new Date().toISOString(),
      mapId: this.mapId,
      mapName: this.mapName,
      mode: this.mode,
      playerCallsign: this.playerCallsign,
      playerSkinId: this.playerSkinId,
      playerWeaponSkinId: this.playerWeaponSkinId,
      playerAccessoryId: this.playerAccessoryId,
      totalSurvivors: this.totalSurvivors,
      placement: params.placement,
      kills: params.kills,
      victory: params.victory,
      durationSec,
      reason: params.reason,
      botDifficulty: this.botDifficulty,
      snapshotHz: this.snapshotHz,
      snapshotCount: this.snapshots.length,
      eventCount: this.events.length,
      highlightCount: highlights.length,
      approxBytes: 0,
      favourite: false,
      available: true,
    };

    this.lastRecording = {
      metadata,
      roster: [...this.roster],
      initialState: this.initialState,
      snapshots: [...this.snapshots],
      events: [...this.events],
      keyframes: [...this.keyframes],
      highlights,
    };

    return this.lastRecording;
  }

  public abort() {
    this.recording = false;
    this.finalized = false;
    this.snapshots = [];
    this.events = [];
    this.keyframes = [];
    this.roster = [];
    this.botIndexMap.clear();
    this.initialState = null;
  }
}

export type { ReplayEventType };
