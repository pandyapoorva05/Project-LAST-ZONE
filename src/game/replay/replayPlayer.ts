import {
  ReplayBotSnapshot,
  ReplayEvent,
  ReplayFrameSnapshot,
  ReplayHighlight,
  ReplayPlayerSnapshot,
  ReplayRecording,
  ReplaySpeed,
  ReplayZoneSnapshot,
} from './replayTypes';

/**
 * Pure deterministic Replay playback engine.
 * - Uses periodic keyframes + binary search for fast seeking forward & backward.
 * - Smoothly interpolates positions, radii, and shortest-arc angles between snapshots.
 * - Dispatches recorded combat/audio events strictly once per crossing during forward playback.
 * - Never mutates live match statistics, points, or progression.
 */

function lerp(a: number, b: number, f: number): number {
  return a + (b - a) * f;
}

function lerpAngle(a: number, b: number, f: number): number {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * f;
}

export interface InterpolatedReplayState {
  t: number;
  durationSec: number;
  playing: boolean;
  speed: ReplaySpeed;
  player: ReplayPlayerSnapshot;
  bots: ReplayBotSnapshot[];
  zone: ReplayZoneSnapshot;
  aliveCount: number;
  recentEvents: ReplayEvent[];
}

export class ReplayPlayer {
  private recording: ReplayRecording | null = null;
  private currentTime = 0;
  private playing = false;
  private speed: ReplaySpeed = 1;
  private lastEventCursor = 0;
  private eventListener: ((ev: ReplayEvent) => void) | null = null;

  public load(recording: ReplayRecording, initialSeekSec = 0) {
    this.recording = recording;
    this.speed = 1;
    this.playing = true;
    this.currentTime = 0;
    this.lastEventCursor = 0;
    this.seek(initialSeekSec);
  }

  public unload() {
    this.recording = null;
    this.playing = false;
    this.currentTime = 0;
    this.lastEventCursor = 0;
    this.eventListener = null;
  }

  public getRecording(): ReplayRecording | null {
    return this.recording;
  }

  public isLoaded(): boolean {
    return this.recording !== null;
  }

  public getCurrentTime(): number {
    return this.currentTime;
  }

  public getDuration(): number {
    return this.recording?.metadata.durationSec ?? 0;
  }

  public isPlaying(): boolean {
    return this.playing;
  }

  public getSpeed(): ReplaySpeed {
    return this.speed;
  }

  public setEventListener(cb: ((ev: ReplayEvent) => void) | null) {
    this.eventListener = cb;
  }

  public play() {
    if (!this.recording) return;
    if (this.currentTime >= this.getDuration()) {
      this.seek(0);
    }
    this.playing = true;
  }

  public pause() {
    this.playing = false;
  }

  public togglePlayPause(): boolean {
    if (this.playing) this.pause();
    else this.play();
    return this.playing;
  }

  public setSpeed(speed: ReplaySpeed) {
    this.speed = speed;
  }

  public restart() {
    if (!this.recording) return;
    this.seek(0);
    this.playing = true;
  }

  /**
   * Seeks directly to any timestamp by locating the nearest preceding keyframe
   * and advancing the event cursor cleanly without firing old burst VFX.
   */
  public seek(targetSec: number): InterpolatedReplayState | null {
    if (!this.recording) return null;
    const dur = this.getDuration();
    this.currentTime = Math.max(0, Math.min(dur, targetSec));

    // Anchor event cursor via nearest keyframe first (O(log K))
    const kfs = this.recording.keyframes;
    let startEvIdx = 0;
    for (let i = kfs.length - 1; i >= 0; i--) {
      if (kfs[i].t <= this.currentTime) {
        startEvIdx = kfs[i].eventIndex;
        break;
      }
    }
    const events = this.recording.events;
    let cursor = startEvIdx;
    while (cursor < events.length && events[cursor].t <= this.currentTime) {
      cursor += 1;
    }
    this.lastEventCursor = cursor;
    return this.getState();
  }

  public seekRelative(deltaSec: number): InterpolatedReplayState | null {
    return this.seek(this.currentTime + deltaSec);
  }

  public skipToNextHighlight(): ReplayHighlight | null {
    if (!this.recording || this.recording.highlights.length === 0) return null;
    const next = this.recording.highlights.find((h) => h.t > this.currentTime + 0.8);
    if (!next) return null;
    this.seek(next.jumpToSec);
    return next;
  }

  public skipToPreviousHighlight(): ReplayHighlight | null {
    if (!this.recording || this.recording.highlights.length === 0) return null;
    for (let i = this.recording.highlights.length - 1; i >= 0; i--) {
      const h = this.recording.highlights[i];
      if (h.jumpToSec < this.currentTime - 1.2) {
        this.seek(h.jumpToSec);
        return h;
      }
    }
    const first = this.recording.highlights[0];
    this.seek(first.jumpToSec);
    return first;
  }

  /**
   * Advances playback by real frame dt scaled by current speed multiplier.
   * Fires any recorded events whose timestamps fall in (prevTime, currentTime].
   */
  public step(dt: number): InterpolatedReplayState | null {
    if (!this.recording) return null;
    const dur = this.getDuration();

    if (this.playing && dt > 0) {
      const prevT = this.currentTime;
      this.currentTime = Math.min(dur, this.currentTime + dt * this.speed);

      const events = this.recording.events;
      while (this.lastEventCursor < events.length && events[this.lastEventCursor].t <= this.currentTime) {
        const ev = events[this.lastEventCursor++];
        if (ev.t >= prevT - 0.001 && this.eventListener) {
          this.eventListener(ev);
        }
      }

      if (this.currentTime >= dur) {
        this.playing = false;
      }
    }

    return this.getState();
  }

  /** Binary search returning bracketing snapshots [a, b] around timestamp t */
  private findSnapshotBracket(t: number): [ReplayFrameSnapshot, ReplayFrameSnapshot, number] {
    const snaps = this.recording!.snapshots;
    if (snaps.length === 1) return [snaps[0], snaps[0], 0];

    let lo = 0;
    let hi = snaps.length - 1;
    while (lo < hi - 1) {
      const mid = (lo + hi) >> 1;
      if (snaps[mid].t <= t) lo = mid;
      else hi = mid;
    }
    const a = snaps[lo];
    const b = snaps[hi];
    const span = b.t - a.t;
    const frac = span > 0.0001 ? Math.max(0, Math.min(1, (t - a.t) / span)) : 0;
    return [a, b, frac];
  }

  public getState(): InterpolatedReplayState | null {
    if (!this.recording) return null;
    const [a, b, f] = this.findSnapshotBracket(this.currentTime);

    const player: ReplayPlayerSnapshot = {
      x: lerp(a.player.x, b.player.x, f),
      y: lerp(a.player.y, b.player.y, f),
      z: lerp(a.player.z, b.player.z, f),
      yaw: lerpAngle(a.player.yaw, b.player.yaw, f),
      pitch: lerp(a.player.pitch, b.player.pitch, f),
      charYaw: lerpAngle(a.player.charYaw, b.player.charYaw, f),
      speed: lerp(a.player.speed, b.player.speed, f),
      vy: lerp(a.player.vy, b.player.vy, f),
      grounded: f < 0.5 ? a.player.grounded : b.player.grounded,
      crouching: f < 0.5 ? a.player.crouching : b.player.crouching,
      aiming: f < 0.5 ? a.player.aiming : b.player.aiming,
      moveState: f < 0.5 ? a.player.moveState : b.player.moveState,
      weaponId: f < 0.5 ? a.player.weaponId : b.player.weaponId,
      ammoInMag: f < 0.5 ? a.player.ammoInMag : b.player.ammoInMag,
      reloading: f < 0.5 ? a.player.reloading : b.player.reloading,
      health: Math.round(lerp(a.player.health, b.player.health, f)),
      armor: Math.round(lerp(a.player.armor, b.player.armor, f)),
      alive: f < 0.5 ? a.player.alive : b.player.alive,
    };

    const botsB = new Map<number, ReplayBotSnapshot>();
    for (let i = 0; i < b.bots.length; i++) botsB.set(b.bots[i].i, b.bots[i]);

    const bots: ReplayBotSnapshot[] = a.bots.map((ba) => {
      const bb = botsB.get(ba.i) ?? ba;
      return {
        i: ba.i,
        x: lerp(ba.x, bb.x, f),
        y: lerp(ba.y, bb.y, f),
        z: lerp(ba.z, bb.z, f),
        yaw: lerpAngle(ba.yaw, bb.yaw, f),
        speed: lerp(ba.speed, bb.speed, f),
        health: Math.round(lerp(ba.health, bb.health, f)),
        alive: ba.alive && bb.alive ? true : f < 0.5 ? ba.alive : bb.alive,
        weaponId: f < 0.5 ? ba.weaponId : bb.weaponId,
        fsm: f < 0.5 ? ba.fsm : bb.fsm,
        hitFlash: lerp(ba.hitFlash, bb.hitFlash, f),
      };
    });

    const zone: ReplayZoneSnapshot = {
      phase: f < 0.5 ? a.zone.phase : b.zone.phase,
      cx: lerp(a.zone.cx, b.zone.cx, f),
      cz: lerp(a.zone.cz, b.zone.cz, f),
      r: lerp(a.zone.r, b.zone.r, f),
      tx: lerp(a.zone.tx, b.zone.tx, f),
      tz: lerp(a.zone.tz, b.zone.tz, f),
      tr: lerp(a.zone.tr, b.zone.tr, f),
      shrinking: f < 0.5 ? a.zone.shrinking : b.zone.shrinking,
    };

    // Collect recent kill-feed/status events around current timestamp (up to 4 latest)
    const recentEvents: ReplayEvent[] = [];
    for (let i = Math.min(this.lastEventCursor - 1, this.recording.events.length - 1); i >= 0; i--) {
      const ev = this.recording.events[i];
      if (this.currentTime - ev.t > 5.5) break;
      if (ev.type === 'elimination' || ev.type === 'healing' || ev.type === 'rare_loot' || ev.type === 'zone_shift') {
        recentEvents.unshift(ev);
        if (recentEvents.length >= 4) break;
      }
    }

    return {
      t: this.currentTime,
      durationSec: this.getDuration(),
      playing: this.playing,
      speed: this.speed,
      player,
      bots,
      zone,
      aliveCount: f < 0.5 ? a.aliveCount : b.aliveCount,
      recentEvents,
    };
  }
}
