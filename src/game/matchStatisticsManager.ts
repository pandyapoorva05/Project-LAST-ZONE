import { WEAPONS } from '../data/catalog';
import { GameMode, WeaponId } from '../types/game';
import {
  MatchGueSummary,
  WeaponGueResult,
  WeaponGueTelemetryInput,
  evaluateMatchGue,
  scoreEngagementDistance,
  scoreRecoilCompensationSample,
} from './gunEfficiency';
import { WEAPON_GUE_CONFIGS } from './gunEfficiencyConfig';
import {
  DEFAULT_SCORING_RULES,
  PointsBreakdownEntry,
  ScoringRulesConfig,
  calculateMatchPoints,
} from './scoringSystem';

/**
 * Centralized match telemetry & AFTERMATH analytics manager.
 * - Pure TypeScript (no DOM/React/Three dependency; server-reusable for future multiplayer).
 * - Tracks ONLY real gameplay events (zero random or fabricated stats).
 * - Finalizes strictly ONCE per match via idempotency guard.
 * - Preserves full timeline + weapon history for future REPLAY integration.
 */

export type TimelineEventType =
  | 'match_start'
  | 'weapon_switch'
  | 'hit'
  | 'headshot'
  | 'elimination'
  | 'damage_received'
  | 'healing'
  | 'zone_shift'
  | 'objective'
  | 'victory'
  | 'eliminated';

export interface MatchTimelineEvent {
  id: number;
  timeSec: number; // elapsed match time in seconds
  type: TimelineEventType;
  label: string;
  detail?: string;
  value?: number;
}

export interface WeaponMatchStats {
  weaponId: WeaponId;
  weaponName: string;
  weaponCode: string;
  category: string;
  timesEquipped: number;
  shotsFired: number;
  shotsConnected: number;
  pelletsFired: number;
  pelletsHit: number;
  headshots: number;
  kills: number;
  damageDealt: number;
  /** null when shotsFired === 0 (rendered as N/A) */
  accuracyPct: number | null;
  /** null when shotsFired === 0 or insufficient sample (rendered as N/A) */
  efficiencyPct: number | null;
  /** Full per-weapon Gun Use Efficiency evaluation */
  gue?: WeaponGueResult;
}

export interface RadarPerformanceMetrics {
  survival: number; // 0..100
  combat: number; // 0..100
  accuracy: number; // 0..100 (0 when no shots fired)
  gunControl: number; // 0..100 (0 when no shots fired)
  positioning: number; // 0..100
  movement: number; // 0..100
}

export interface AftermathSnapshot {
  matchId: string;
  timestampIso: string;
  mode: GameMode;
  victory: boolean;
  placement: number;
  totalSurvivors: number;
  eliminationReason: string;
  // Core summary metrics
  survivalSeconds: number;
  survivalFormatted: string; // MM:SS
  kills: number;
  headshots: number;
  headshotHits: number;
  damageDealt: number;
  damageReceived: number;
  damageReceivedFromEnemies: number;
  damageReceivedFromZone: number;
  shotsFired: number;
  shotsConnected: number;
  /** null when shotsFired === 0 (UI shows N/A) */
  shootingAccuracyPct: number | null;
  /** null when shotsConnected === 0 (UI shows N/A) */
  headshotRatePct: number | null;
  /** null when shotsFired === 0 or insufficient samples (UI shows N/A) */
  gunUseEfficiencyPct: number | null;
  /** Full multi-component Gun Use Efficiency report stored for replay/analytics */
  gunUseEfficiency?: MatchGueSummary;
  distanceTravelledMeters: number;
  healingItemsUsed: number;
  healthRestored: number;
  armorRestored: number;
  weaponSwitches: number;
  timeInsideZoneSec: number;
  timeOutsideZoneSec: number;
  /** null when total tracked time === 0 */
  zoneControlPct: number | null;
  specialObjectivesCompleted: number;
  specialObjectiveLabels: string[];
  weaponsUsed: WeaponMatchStats[];
  // Scoring breakdown
  totalPoints: number;
  pointsBreakdown: PointsBreakdownEntry[];
  stackingPolicyNote: string;
  // Visualization data
  radar: RadarPerformanceMetrics;
  timeline: MatchTimelineEvent[];
}

export const AFTERMATH_HISTORY_KEY = 'project_last_zone_aftermath_history_v1';
const MAX_STORED_MATCHES = 20;

interface MutableWeaponAccumulator {
  weaponId: WeaponId;
  timesEquipped: number;
  shotsFired: number;
  shotsConnected: number;
  pelletsFired: number;
  pelletsHit: number;
  headshots: number;
  kills: number;
  damageDealt: number;
  engagementDistanceSum: number;
  engagementDistanceScoreSum: number;
  engagementDistanceCount: number;
  recoilSampleCount: number;
  recoilScoreSum: number;
  totalReloads: number;
  emptyReloads: number;
  prematureReloads: number;
  interruptedReloads: number;
  dryClicks: number;
}

export function formatMmSs(seconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function clamp100(v: number): number {
  return Math.max(0, Math.min(100, Math.round(v)));
}

export class MatchStatisticsManager {
  private matchId = '';
  private mode: GameMode = 'battle_royale';
  private totalSurvivors = 13;
  private elapsedSec = 0;
  private active = false;
  private finalized = false;
  private lastSnapshot: AftermathSnapshot | null = null;
  private eventSeq = 1;

  // Counters
  private kills = 0;
  private headshotKills = 0;
  private headshotHits = 0;
  private damageDealt = 0;
  private damageReceivedEnemy = 0;
  private damageReceivedZone = 0;
  private shotsFired = 0;
  private shotsConnected = 0;
  private distanceMeters = 0;
  private healingItemsUsed = 0;
  private healthRestored = 0;
  private armorRestored = 0;
  private weaponSwitches = 0;
  private timeInsideZoneSec = 0;
  private timeOutsideZoneSec = 0;
  private lastActiveWeaponId: WeaponId | null = null;
  private completedObjectives = new Set<string>();
  private completedObjectiveLabels: string[] = [];
  private weapons = new Map<WeaponId, MutableWeaponAccumulator>();
  private timeline: MatchTimelineEvent[] = [];
  private pendingEnemyDmgBucket = 0;
  private pendingZoneDmgBucket = 0;
  private dmgLogCooldown = 0;
  private rules: ScoringRulesConfig;

  constructor(rules: ScoringRulesConfig = DEFAULT_SCORING_RULES) {
    this.rules = rules;
  }

  public setScoringRules(rules: ScoringRulesConfig) {
    this.rules = rules;
  }

  public isActive(): boolean {
    return this.active && !this.finalized;
  }

  public isFinalized(): boolean {
    return this.finalized;
  }

  public getLastSnapshot(): AftermathSnapshot | null {
    return this.lastSnapshot;
  }

  public getMatchId(): string {
    return this.matchId;
  }

  private getOrCreateWeapon(weaponId: WeaponId): MutableWeaponAccumulator {
    let acc = this.weapons.get(weaponId);
    if (!acc) {
      acc = {
        weaponId,
        timesEquipped: 0,
        shotsFired: 0,
        shotsConnected: 0,
        pelletsFired: 0,
        pelletsHit: 0,
        headshots: 0,
        kills: 0,
        damageDealt: 0,
        engagementDistanceSum: 0,
        engagementDistanceScoreSum: 0,
        engagementDistanceCount: 0,
        recoilSampleCount: 0,
        recoilScoreSum: 0,
        totalReloads: 0,
        emptyReloads: 0,
        prematureReloads: 0,
        interruptedReloads: 0,
        dryClicks: 0,
      };
      this.weapons.set(weaponId, acc);
    }
    return acc;
  }

  private pushEvent(type: TimelineEventType, label: string, detail?: string, value?: number) {
    // Keep timeline bounded for memory safety & crisp readability
    if (this.timeline.length >= 120) {
      // Preserve match_start (index 0) and drop oldest middle event
      this.timeline.splice(1, 1);
    }
    this.timeline.push({
      id: this.eventSeq++,
      timeSec: this.elapsedSec,
      type,
      label,
      detail,
      value,
    });
  }

  /** Completely resets all per-match counters and opens a fresh tracking session */
  public startMatch(params: {
    mode: GameMode;
    totalSurvivors: number;
    startingWeaponId: WeaponId;
    matchId?: string;
  }) {
    this.matchId = params.matchId ?? `match_${Date.now().toString(36)}_${Math.floor(Math.random() * 9999)}`;
    this.mode = params.mode;
    this.totalSurvivors = Math.max(1, params.totalSurvivors);
    this.elapsedSec = 0;
    this.active = true;
    this.finalized = false;
    this.lastSnapshot = null;
    this.eventSeq = 1;

    this.kills = 0;
    this.headshotKills = 0;
    this.headshotHits = 0;
    this.damageDealt = 0;
    this.damageReceivedEnemy = 0;
    this.damageReceivedZone = 0;
    this.shotsFired = 0;
    this.shotsConnected = 0;
    this.distanceMeters = 0;
    this.healingItemsUsed = 0;
    this.healthRestored = 0;
    this.armorRestored = 0;
    this.weaponSwitches = 0;
    this.timeInsideZoneSec = 0;
    this.timeOutsideZoneSec = 0;
    this.lastActiveWeaponId = params.startingWeaponId;
    this.completedObjectives.clear();
    this.completedObjectiveLabels = [];
    this.weapons.clear();
    this.timeline = [];
    this.pendingEnemyDmgBucket = 0;
    this.pendingZoneDmgBucket = 0;
    this.dmgLogCooldown = 0;

    const starter = this.getOrCreateWeapon(params.startingWeaponId);
    starter.timesEquipped = 1;

    this.pushEvent(
      'match_start',
      'Match Deployed',
      `${this.totalSurvivors} operatives · Starter ${WEAPONS[params.startingWeaponId]?.code ?? params.startingWeaponId}`,
    );
  }

  /** Sync authoritative elapsed match clock (single source of truth) */
  public syncTime(elapsedSec: number) {
    if (!this.isActive()) return;
    if (Number.isFinite(elapsedSec) && elapsedSec >= this.elapsedSec) {
      this.elapsedSec = elapsedSec;
    }
  }

  public recordWeaponSwitched(weaponId: WeaponId) {
    if (!this.isActive()) return;
    if (this.lastActiveWeaponId === weaponId) return;
    this.lastActiveWeaponId = weaponId;
    this.weaponSwitches += 1;
    const acc = this.getOrCreateWeapon(weaponId);
    acc.timesEquipped += 1;
    this.pushEvent('weapon_switch', 'Weapon Switch', WEAPONS[weaponId]?.name ?? weaponId);
  }

  /**
   * Records a valid trigger pull (shot fired), optional multi-pellet count,
   * and optional real sustained-fire recoil telemetry sample.
   */
  public recordWeaponFired(
    weaponId: WeaponId,
    opts?: {
      pelletsFired?: number;
      isSustainedFollowUp?: boolean;
      residualRecoilPitch?: number;
      manualDownPitch?: number;
      effectiveKickPitch?: number;
    },
  ) {
    if (!this.isActive()) return;
    const def = WEAPONS[weaponId];
    const pellets = Math.max(1, Math.floor(opts?.pelletsFired ?? def?.pellets ?? 1));
    this.shotsFired += 1;
    const acc = this.getOrCreateWeapon(weaponId);
    acc.shotsFired += 1;
    acc.pelletsFired += pellets;

    if (
      opts?.isSustainedFollowUp &&
      opts.residualRecoilPitch !== undefined &&
      opts.manualDownPitch !== undefined &&
      opts.effectiveKickPitch !== undefined
    ) {
      const cfg = WEAPON_GUE_CONFIGS[weaponId];
      const recScore = scoreRecoilCompensationSample({
        residualRecoilPitch: opts.residualRecoilPitch,
        manualDownPitch: opts.manualDownPitch,
        effectiveKickPitch: opts.effectiveKickPitch,
        toleranceScale: cfg?.recoilScaleTolerance ?? 1.0,
      });
      if (recScore !== null) {
        acc.recoilSampleCount += 1;
        acc.recoilScoreSum += recScore;
      }
    }
  }

  /**
   * Call ONCE per shot that connected with at least one enemy (even for multi-pellet scatter weapons),
   * passing total connected damage, hit pellets, and optional engagement distance (meters).
   */
  public recordShotHit(params: {
    weaponId: WeaponId;
    damage: number;
    headshot: boolean;
    killed: boolean;
    victimLabel?: string;
    pelletsHit?: number;
    engagementDistanceMeters?: number;
    eligibleTarget?: boolean;
  }) {
    if (!this.isActive()) return;
    // Ignore non-eligible targets (e.g. training plates) so BR GUE never gets inflated
    if (params.eligibleTarget === false) return;

    const dmg = Math.max(0, Math.round(params.damage));
    const acc = this.getOrCreateWeapon(params.weaponId);
    const maxPellets = Math.max(1, WEAPONS[params.weaponId]?.pellets ?? 1);
    const pelletsHit = Math.max(1, Math.min(maxPellets, Math.floor(params.pelletsHit ?? 1)));

    this.shotsConnected += 1;
    this.damageDealt += dmg;

    acc.shotsConnected += 1;
    acc.pelletsHit += pelletsHit;
    acc.damageDealt += dmg;

    if (
      params.engagementDistanceMeters !== undefined &&
      Number.isFinite(params.engagementDistanceMeters) &&
      params.engagementDistanceMeters >= 0
    ) {
      const cfg = WEAPON_GUE_CONFIGS[params.weaponId];
      acc.engagementDistanceCount += 1;
      acc.engagementDistanceSum += params.engagementDistanceMeters;
      acc.engagementDistanceScoreSum += scoreEngagementDistance(params.engagementDistanceMeters, cfg);
    }

    if (params.headshot) {
      this.headshotHits += 1;
      acc.headshots += 1;
    }
    if (params.killed) {
      this.kills += 1;
      acc.kills += 1;
      if (params.headshot) this.headshotKills += 1;
      this.pushEvent(
        'elimination',
        `Eliminated ${params.victimLabel ?? 'Hostile'}`,
        `${WEAPONS[params.weaponId]?.code ?? params.weaponId}${params.headshot ? ' · Headshot' : ''} · -${dmg}`,
        dmg,
      );
    } else if (params.headshot) {
      this.pushEvent('headshot', 'Headshot Connected', `${WEAPONS[params.weaponId]?.code ?? params.weaponId} · -${dmg}`, dmg);
    }
  }

  /** Tracks measurable reload discipline (empty vs unnecessary high-ammo reloads) */
  public recordReloadStarted(params: { weaponId: WeaponId; ammoInMag: number; magSize: number }) {
    if (!this.isActive()) return;
    const acc = this.getOrCreateWeapon(params.weaponId);
    acc.totalReloads += 1;
    const safeMag = Math.max(1, params.magSize);
    if (params.ammoInMag <= 0) {
      acc.emptyReloads += 1;
    } else if (params.ammoInMag / safeMag >= (WEAPON_GUE_CONFIGS[params.weaponId]?.prematureReloadThreshold ?? 0.75)) {
      acc.prematureReloads += 1;
    }
  }

  /** Tracks reload cancelled mid-animation (e.g. swapping weapons before completion) */
  public recordReloadInterrupted(weaponId: WeaponId) {
    if (!this.isActive()) return;
    const acc = this.getOrCreateWeapon(weaponId);
    acc.interruptedReloads += 1;
  }

  /** Tracks pulling the trigger on an empty magazine with no reserve ammo */
  public recordDryFireClick(weaponId: WeaponId) {
    if (!this.isActive()) return;
    const acc = this.getOrCreateWeapon(weaponId);
    acc.dryClicks += 1;
  }

  public recordDamageReceived(amount: number, source: 'enemy' | 'zone') {
    if (!this.isActive() || amount <= 0) return;
    if (source === 'enemy') {
      this.damageReceivedEnemy += amount;
      this.pendingEnemyDmgBucket += amount;
    } else {
      this.damageReceivedZone += amount;
      this.pendingZoneDmgBucket += amount;
    }
  }

  public recordHealingUsed(itemName: string, healAmount: number, armorAmount: number) {
    if (!this.isActive()) return;
    if (healAmount > 0 || armorAmount > 0) {
      this.healingItemsUsed += 1;
      this.healthRestored += Math.max(0, Math.round(healAmount));
      this.armorRestored += Math.max(0, Math.round(armorAmount));
      const detail = [
        healAmount > 0 ? `+${Math.round(healAmount)} HP` : '',
        armorAmount > 0 ? `+${Math.round(armorAmount)} ARM` : '',
      ]
        .filter(Boolean)
        .join(' · ');
      this.pushEvent('healing', `Used ${itemName}`, detail || 'Field stabilization');
    }
  }

  /** Record real movement delta & safe-zone positioning time */
  public recordMovement(deltaDistanceMeters: number, insideZone: boolean, dt: number) {
    if (!this.isActive()) return;
    if (Number.isFinite(deltaDistanceMeters) && deltaDistanceMeters > 0 && deltaDistanceMeters < 20) {
      this.distanceMeters += deltaDistanceMeters;
    }
    if (Number.isFinite(dt) && dt > 0) {
      if (insideZone) this.timeInsideZoneSec += dt;
      else this.timeOutsideZoneSec += dt;
    }

    // Batch continuous damage notifications into clean timeline entries (no spam!)
    this.dmgLogCooldown -= dt;
    if (this.dmgLogCooldown <= 0) {
      if (this.pendingEnemyDmgBucket >= 1) {
        const val = Math.round(this.pendingEnemyDmgBucket);
        this.pushEvent('damage_received', 'Hostile Fire Taken', `-${val} damage`, val);
        this.pendingEnemyDmgBucket = 0;
        this.dmgLogCooldown = 2.0;
      } else if (this.pendingZoneDmgBucket >= 4) {
        const val = Math.round(this.pendingZoneDmgBucket);
        this.pushEvent('damage_received', 'Zone Hazard Damage', `-${val} damage`, val);
        this.pendingZoneDmgBucket = 0;
        this.dmgLogCooldown = 3.0;
      }
    }
  }

  public recordZoneChange(phase: number, shrinking: boolean) {
    if (!this.isActive()) return;
    this.pushEvent(
      'zone_shift',
      shrinking ? `Zone Phase ${phase} Shrinking` : `Safe Zone Phase ${phase}`,
      shrinking ? 'Move inside the safe circle' : 'New safe perimeter established',
    );
  }

  /** Each objective ID is awarded strictly ONCE per match */
  public recordObjectiveCompleted(objectiveId: string, label: string) {
    if (!this.isActive()) return;
    if (this.completedObjectives.has(objectiveId)) return;
    this.completedObjectives.add(objectiveId);
    this.completedObjectiveLabels.push(label);
    this.pushEvent('objective', 'Objective Complete', `${label} (+${this.rules.specialObjectivePoints} pts)`);
  }

  /**
   * Idempotent finalization: runs EXACTLY ONCE per match and persists to match history.
   * Safe for immediate elimination, zero shots, zero kills, and victory.
   */
  public finalizeMatch(params: {
    victory: boolean;
    placement: number;
    totalSurvivors: number;
    survivalSeconds: number;
    reason: string;
  }): AftermathSnapshot {
    if (this.finalized && this.lastSnapshot) {
      return this.lastSnapshot;
    }

    this.finalized = true;
    this.active = false;
    this.elapsedSec = Math.max(this.elapsedSec, Math.max(0, params.survivalSeconds));

    // Flush any remaining small damage buckets
    if (this.pendingEnemyDmgBucket >= 0.5) {
      const val = Math.round(this.pendingEnemyDmgBucket);
      this.pushEvent('damage_received', 'Hostile Fire Taken', `-${val} damage`, val);
      this.pendingEnemyDmgBucket = 0;
    }
    if (this.pendingZoneDmgBucket >= 0.5) {
      const val = Math.round(this.pendingZoneDmgBucket);
      this.pushEvent('damage_received', 'Zone Hazard Damage', `-${val} damage`, val);
      this.pendingZoneDmgBucket = 0;
    }

    this.pushEvent(
      params.victory ? 'victory' : 'eliminated',
      params.victory ? 'Victory — Last Survivor' : `Eliminated (#${params.placement})`,
      params.reason,
    );

    // Build deterministic per-weapon & match Gun Use Efficiency (GUE) report
    const gueInputs: WeaponGueTelemetryInput[] = Array.from(this.weapons.values()).map((acc) => ({
      weaponId: acc.weaponId,
      shotsFired: acc.shotsFired,
      shotsConnected: acc.shotsConnected,
      pelletsFired: acc.pelletsFired,
      pelletsHit: acc.pelletsHit,
      headshotHits: acc.headshots,
      kills: acc.kills,
      damageDealt: acc.damageDealt,
      engagementDistanceSum: acc.engagementDistanceSum,
      engagementDistanceScoreSum: acc.engagementDistanceScoreSum,
      engagementDistanceCount: acc.engagementDistanceCount,
      recoilSampleCount: acc.recoilSampleCount,
      recoilScoreSum: acc.recoilScoreSum,
      totalReloads: acc.totalReloads,
      emptyReloads: acc.emptyReloads,
      prematureReloads: acc.prematureReloads,
      interruptedReloads: acc.interruptedReloads,
      dryClicks: acc.dryClicks,
    }));
    const gunUseEfficiency = evaluateMatchGue(gueInputs);
    const gueByWeapon = new Map<WeaponId, WeaponGueResult>(
      gunUseEfficiency.weapons.map((w) => [w.weaponId, w]),
    );

    const weaponsUsed: WeaponMatchStats[] = Array.from(this.weapons.values())
      .map((acc) => {
        const def = WEAPONS[acc.weaponId];
        const gue = gueByWeapon.get(acc.weaponId);
        return {
          weaponId: acc.weaponId,
          weaponName: def?.name ?? acc.weaponId,
          weaponCode: def?.code ?? acc.weaponId,
          category: def?.category.toUpperCase() ?? 'WEAPON',
          timesEquipped: acc.timesEquipped,
          shotsFired: acc.shotsFired,
          shotsConnected: acc.shotsConnected,
          pelletsFired: acc.pelletsFired,
          pelletsHit: acc.pelletsHit,
          headshots: acc.headshots,
          kills: acc.kills,
          damageDealt: Math.round(acc.damageDealt),
          accuracyPct: gue ? gue.accuracyPct : acc.shotsFired > 0 ? clamp100((acc.shotsConnected / acc.shotsFired) * 100) : null,
          efficiencyPct: gue ? gue.overallScore : null,
          gue,
        };
      })
      .sort((a, b) => (b.damageDealt - a.damageDealt) || (b.shotsFired - a.shotsFired));

    const shootingAccuracyPct =
      this.shotsFired > 0 ? clamp100((this.shotsConnected / this.shotsFired) * 100) : null;
    const headshotRatePct =
      this.shotsConnected > 0 ? clamp100((this.headshotHits / this.shotsConnected) * 100) : null;

    // Overall Gun Use Efficiency comes strictly from usage-weighted GUE summary (null if insufficient samples)
    const gunUseEfficiencyPct: number | null = gunUseEfficiency.overallScore;

    const totalZoneTime = this.timeInsideZoneSec + this.timeOutsideZoneSec;
    const zoneControlPct = totalZoneTime > 0 ? clamp100((this.timeInsideZoneSec / totalZoneTime) * 100) : null;

    // Itemized points calculation (single source of truth!)
    const score = calculateMatchPoints(
      {
        kills: this.kills,
        headshotKillsOrHits: this.headshotHits,
        survivalSeconds: this.elapsedSec,
        placement: params.placement,
        victory: params.victory,
        specialObjectivesCompleted: this.completedObjectives.size,
      },
      this.rules,
    );

    // 6-axis Radar chart metrics (derived purely from real match data — zero randomness!)
    const survivalScore = clamp100(
      ((params.totalSurvivors - params.placement + 1) / Math.max(1, params.totalSurvivors)) * 65 +
        Math.min(35, (this.elapsedSec / 180) * 35),
    );
    const combatScore = clamp100(Math.min(100, this.kills * 22 + this.damageDealt * 0.14));
    const accuracyScore = shootingAccuracyPct ?? 0;
    const gunControlScore = gunUseEfficiencyPct ?? 0;
    const positioningScore = zoneControlPct ?? (params.victory ? 100 : 0);
    const movementScore = clamp100(Math.min(100, (this.distanceMeters / 320) * 100));

    const snapshot: AftermathSnapshot = {
      matchId: this.matchId,
      timestampIso: new Date().toISOString(),
      mode: this.mode,
      victory: params.victory,
      placement: params.placement,
      totalSurvivors: params.totalSurvivors,
      eliminationReason: params.reason,
      survivalSeconds: this.elapsedSec,
      survivalFormatted: formatMmSs(this.elapsedSec),
      kills: this.kills,
      headshots: this.headshotKills,
      headshotHits: this.headshotHits,
      damageDealt: Math.round(this.damageDealt),
      damageReceived: Math.round(this.damageReceivedEnemy + this.damageReceivedZone),
      damageReceivedFromEnemies: Math.round(this.damageReceivedEnemy),
      damageReceivedFromZone: Math.round(this.damageReceivedZone),
      shotsFired: this.shotsFired,
      shotsConnected: this.shotsConnected,
      shootingAccuracyPct,
      headshotRatePct,
      gunUseEfficiencyPct,
      gunUseEfficiency,
      distanceTravelledMeters: Math.round(this.distanceMeters),
      healingItemsUsed: this.healingItemsUsed,
      healthRestored: this.healthRestored,
      armorRestored: this.armorRestored,
      weaponSwitches: this.weaponSwitches,
      timeInsideZoneSec: Math.round(this.timeInsideZoneSec),
      timeOutsideZoneSec: Math.round(this.timeOutsideZoneSec),
      zoneControlPct,
      specialObjectivesCompleted: this.completedObjectives.size,
      specialObjectiveLabels: [...this.completedObjectiveLabels],
      weaponsUsed,
      totalPoints: score.totalPoints,
      pointsBreakdown: score.breakdown,
      stackingPolicyNote: score.stackingPolicyNote,
      radar: {
        survival: survivalScore,
        combat: combatScore,
        accuracy: accuracyScore,
        gunControl: gunControlScore,
        positioning: positioningScore,
        movement: movementScore,
      },
      timeline: [...this.timeline],
    };

    this.lastSnapshot = snapshot;
    saveAftermathToHistory(snapshot);
    return snapshot;
  }
}

export function loadAftermathHistory(): AftermathSnapshot[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(AFTERMATH_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as AftermathSnapshot[]) : [];
  } catch {
    return [];
  }
}

export function saveAftermathToHistory(snapshot: AftermathSnapshot): AftermathSnapshot[] {
  const existing = loadAftermathHistory().filter((s) => s.matchId !== snapshot.matchId);
  const next = [snapshot, ...existing].slice(0, MAX_STORED_MATCHES);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(AFTERMATH_HISTORY_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors safely
    }
  }
  return next;
}
