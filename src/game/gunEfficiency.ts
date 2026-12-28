import { WEAPONS } from '../data/catalog';
import { WeaponId } from '../types/game';
import {
  DEFAULT_GUE_GRADE_BANDS,
  DEFAULT_GUE_WEIGHTS,
  EfficiencyGradeBand,
  EfficiencyGradeResult,
  GUE_COMPONENT_LABELS,
  GueComponentKey,
  GueWeightsConfig,
  WEAPON_GUE_CONFIGS,
  WeaponGueConfig,
  getEfficiencyGrade,
} from './gunEfficiencyConfig';

/**
 * Pure deterministic Gun Use Efficiency (GUE) calculation engine.
 * - Zero DOM / React / Three dependencies (server-reusable).
 * - Strictly separates telemetry, scoring weights, and presentation.
 * - Renormalizes weights automatically whenever a component lacks reliable telemetry.
 * - Enforces minimum meaningful sample thresholds before emitting scores.
 */

export interface WeaponGueTelemetryInput {
  weaponId: WeaponId;
  /** Number of valid trigger pulls / shots fired */
  shotsFired: number;
  /** Number of valid shots where >= 1 projectile connected with an eligible target (never > shotsFired) */
  shotsConnected: number;
  /** Total individual projectiles fired (for multi-pellet weapons like shotguns) */
  pelletsFired?: number;
  /** Total individual projectiles connected with eligible targets */
  pelletsHit?: number;
  /** Connected eligible shots that landed a headshot */
  headshotHits: number;
  kills: number;
  damageDealt: number;
  /** Sum of engagement distances (meters) across eligible connected shots */
  engagementDistanceSum?: number;
  /** Sum of pre-scored engagement distances (0..100) across eligible connected shots */
  engagementDistanceScoreSum?: number;
  /** Number of eligible connected shots that recorded distance telemetry */
  engagementDistanceCount?: number;
  /** Direct array convenience (used by tests or replay inputs) */
  engagementDistances?: number[];
  /** Number of eligible sustained-fire follow-up shots with real recoil telemetry */
  recoilSampleCount?: number;
  /** Sum of normalized per-sample recoil compensation scores (0..100) */
  recoilScoreSum?: number;
  /** Explicit flag allowing callers/tests to mark recoil telemetry missing */
  recoilTelemetryAvailable?: boolean;
  /** Handling counters (event-driven, zero assumptions about intent) */
  totalReloads?: number;
  emptyReloads?: number;
  prematureReloads?: number;
  interruptedReloads?: number;
  dryClicks?: number;
}

export interface GueComponentScore {
  key: GueComponentKey;
  label: string;
  /** Configured base weight before renormalization (0..1) */
  baseWeight: number;
  /** Actual weight applied after renormalizing available components (0..1, sums to 1.0) */
  effectiveWeight: number;
  /** Normalized 0..100 integer score, or null if unavailable / insufficient data */
  score: number | null;
  available: boolean;
  statusText: string;
  detail: string;
}

export interface WeaponGueResult {
  weaponId: WeaponId;
  weaponName: string;
  weaponCode: string;
  category: string;
  isMultiProjectile: boolean;
  eligibleForScoring: boolean;
  minShotsRequired: number;
  insufficientDataReason: string | null;
  overallScore: number | null;
  grade: EfficiencyGradeResult;
  // Raw measurable rates
  shotsFired: number;
  shotsConnected: number;
  pelletsFired: number;
  pelletsHit: number;
  headshotHits: number;
  accuracyPct: number | null;
  pelletAccuracyPct: number | null;
  recoilControlPct: number | null;
  recoilSampleCount: number;
  headshotRatePct: number | null;
  headshotEfficiencyPct: number | null;
  avgEngagementDistanceMeters: number | null;
  effectiveDistancePct: number | null;
  weaponHandlingPct: number | null;
  totalReloads: number;
  emptyReloads: number;
  prematureReloads: number;
  interruptedReloads: number;
  dryClicks: number;
  // Component breakdown & contextual coaching
  components: GueComponentScore[];
  activeWeightSum: number;
  lowestComponent: GueComponentScore | null;
  feedback: string;
}

export interface MatchGueSummary {
  overallScore: number | null;
  grade: EfficiencyGradeResult;
  totalEligibleWeapons: number;
  totalWeaponsFired: number;
  eligibleShotsWeight: number;
  lowestComponent: { key: GueComponentKey; label: string; score: number } | null;
  feedback: string;
  componentAverages: Record<GueComponentKey, number | null>;
  insufficientDataNotice: string | null;
  weapons: WeaponGueResult[];
}

function clamp100(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(100, Math.round(v)));
}

/**
 * Evaluates a single sustained-fire follow-up shot's recoil control (0..100).
 * Compares remaining upward camera recoil pitch at shot time against the player's
 * manual downward pitch compensation during the inter-shot interval.
 * Ignores extreme camera flicks (> 3.5x effective kick) so target switching isn't penalized.
 */
export function scoreRecoilCompensationSample(params: {
  residualRecoilPitch: number;
  manualDownPitch: number;
  effectiveKickPitch: number;
  toleranceScale?: number;
}): number | null {
  const { residualRecoilPitch, manualDownPitch, effectiveKickPitch, toleranceScale = 1.0 } = params;
  if (
    !Number.isFinite(residualRecoilPitch) ||
    !Number.isFinite(manualDownPitch) ||
    !Number.isFinite(effectiveKickPitch) ||
    effectiveKickPitch <= 0.0005
  ) {
    return null;
  }
  // Ignore big target-switching flicks or vertical look resets
  if (Math.abs(manualDownPitch) > effectiveKickPitch * 3.5) {
    return null;
  }
  const netUncompensated = Math.abs(Math.max(0, residualRecoilPitch) - manualDownPitch);
  const denom = Math.max(0.003, effectiveKickPitch * toleranceScale);
  return clamp100((1 - netUncompensated / denom) * 100);
}

/**
 * Evaluates a single connected engagement distance against the weapon's configured range profile.
 * Close-range fights below optimalMinRange are softly floored (never crushed to 0) so
 * unavoidable CQB encounters are not unfairly penalized.
 */
export function scoreEngagementDistance(distanceMeters: number, cfg: WeaponGueConfig): number {
  if (!Number.isFinite(distanceMeters) || distanceMeters < 0) return 0;
  const { optimalMinRange, optimalMaxRange, maxEffectiveRange, closeRangeFloorScore } = cfg;

  if (distanceMeters >= optimalMinRange && distanceMeters <= optimalMaxRange) {
    return 100;
  }
  if (distanceMeters < optimalMinRange) {
    const frac = optimalMinRange > 0 ? distanceMeters / optimalMinRange : 1;
    return clamp100(closeRangeFloorScore + (100 - closeRangeFloorScore) * Math.max(0, frac));
  }
  // Beyond optimalMaxRange: smooth decay down to 25 at maxEffectiveRange
  const span = Math.max(1, maxEffectiveRange - optimalMaxRange);
  const over = Math.min(span, distanceMeters - optimalMaxRange);
  return clamp100(100 - (over / span) * 75);
}

/**
 * Generates specific, evidence-backed feedback strictly from the lowest *measurable* component.
 * Never produces fabricated or generic advice for unmeasured metrics.
 */
export function buildContextualFeedback(
  lowest: GueComponentScore | null,
  weaponName: string,
  stats: {
    eligibleForScoring: boolean;
    accuracyPct: number | null;
    headshotRatePct: number | null;
    avgDist: number | null;
    cfg: WeaponGueConfig;
    prematureReloads: number;
    interruptedReloads: number;
    dryClicks: number;
  },
): string {
  if (!stats.eligibleForScoring) {
    return `Insufficient shots logged on ${weaponName} for reliable efficiency scoring.`;
  }
  if (!lowest || lowest.score === null) {
    return `Insufficient component telemetry to generate specific feedback for ${weaponName}.`;
  }
  if (lowest.score >= 85) {
    return `Strong all-around control with ${weaponName}. Maintain shot discipline and range selection.`;
  }

  switch (lowest.key) {
    case 'accuracy':
      return `Accuracy (${lowest.score}%) is the primary bottleneck on ${weaponName}. Pace shots closer to ADS stability before firing.`;
    case 'recoilControl':
      return `Measured recoil control (${lowest.score}%) trailed other metrics on ${weaponName}. Apply steady downward pitch compensation during sustained bursts.`;
    case 'headshotEfficiency':
      return `Headshot efficiency (${lowest.score}%${stats.headshotRatePct !== null ? `, ${stats.headshotRatePct}% HS rate` : ''}) is the lowest metric on ${weaponName}. Keep crosshair height closer to target head level.`;
    case 'effectiveDistance':
      return `Engagement distance (${lowest.score}%${stats.avgDist !== null ? `, avg ${stats.avgDist}m` : ''}) was outside the optimal ${stats.cfg.optimalMinRange}–${stats.cfg.optimalMaxRange}m band for ${weaponName}.`;
    case 'weaponHandling': {
      const issues: string[] = [];
      if (stats.prematureReloads > 0) issues.push(`${stats.prematureReloads} high-ammo reload${stats.prematureReloads > 1 ? 's' : ''}`);
      if (stats.interruptedReloads > 0) issues.push(`${stats.interruptedReloads} cancelled reload${stats.interruptedReloads > 1 ? 's' : ''}`);
      if (stats.dryClicks > 0) issues.push(`${stats.dryClicks} dry-fire click${stats.dryClicks > 1 ? 's' : ''}`);
      const detail = issues.length > 0 ? ` (${issues.join(', ')})` : '';
      return `Weapon handling (${lowest.score}%) is the lowest metric on ${weaponName}${detail}. Track remaining rounds and complete reloads before swapping.`;
    }
  }
}

export function evaluateWeaponGue(
  input: WeaponGueTelemetryInput,
  configOverride?: WeaponGueConfig,
  weights: GueWeightsConfig = DEFAULT_GUE_WEIGHTS,
  gradeBands: EfficiencyGradeBand[] = DEFAULT_GUE_GRADE_BANDS,
): WeaponGueResult {
  const def = WEAPONS[input.weaponId];
  const cfg = configOverride ?? WEAPON_GUE_CONFIGS[input.weaponId];
  const weaponName = def?.name ?? input.weaponId;
  const weaponCode = def?.code ?? input.weaponId;
  const category = def?.category.toUpperCase() ?? 'WEAPON';
  const pelletsPerShot = Math.max(1, def?.pellets ?? 1);
  const isMultiProjectile = pelletsPerShot > 1;

  const shotsFired = Math.max(0, Math.floor(input.shotsFired));
  // Clamp shotsConnected <= shotsFired so multi-projectile hits can never exceed 100% accuracy
  const shotsConnected = Math.max(0, Math.min(shotsFired, Math.floor(input.shotsConnected)));
  const pelletsFired = Math.max(
    shotsFired * pelletsPerShot,
    Math.floor(input.pelletsFired ?? shotsFired * pelletsPerShot),
  );
  const pelletsHit = Math.max(
    0,
    Math.min(pelletsFired, Math.floor(input.pelletsHit ?? shotsConnected)),
  );
  const headshotHits = Math.max(0, Math.min(shotsConnected, Math.floor(input.headshotHits)));

  const totalReloads = Math.max(0, Math.floor(input.totalReloads ?? 0));
  const emptyReloads = Math.max(0, Math.min(totalReloads, Math.floor(input.emptyReloads ?? 0)));
  const prematureReloads = Math.max(
    0,
    Math.min(totalReloads, Math.floor(input.prematureReloads ?? 0)),
  );
  const interruptedReloads = Math.max(0, Math.floor(input.interruptedReloads ?? 0));
  const dryClicks = Math.max(0, Math.floor(input.dryClicks ?? 0));

  const eligibleForScoring = shotsFired >= cfg.minShotsForScoring;
  const insufficientDataReason = eligibleForScoring
    ? null
    : shotsFired === 0
      ? 'No shots fired'
      : `Requires ≥ ${cfg.minShotsForScoring} shots (logged ${shotsFired})`;

  // 1. Shooting Accuracy (30%) — shot-level, guaranteed 0..100%
  const accuracyPct = shotsFired > 0 ? clamp100((shotsConnected / shotsFired) * 100) : null;
  const pelletAccuracyPct =
    isMultiProjectile && pelletsFired > 0 ? clamp100((pelletsHit / pelletsFired) * 100) : null;

  // 2. Recoil Control (25%) — only available with >= minSustainedRecoilSamples valid samples
  const recoilSampleCount =
    input.recoilTelemetryAvailable === false ? 0 : Math.max(0, Math.floor(input.recoilSampleCount ?? 0));
  const recoilScoreSum = input.recoilScoreSum ?? 0;
  const hasRecoilData =
    input.recoilTelemetryAvailable !== false &&
    recoilSampleCount >= cfg.minSustainedRecoilSamples &&
    Number.isFinite(recoilScoreSum);
  const recoilControlPct = hasRecoilData ? clamp100(recoilScoreSum / recoilSampleCount) : null;

  // 3. Headshot Efficiency (15%) — normalized vs weapon-specific targetHeadshotRate
  const headshotRatePct =
    shotsConnected > 0 ? clamp100((headshotHits / shotsConnected) * 100) : null;
  const headshotEfficiencyPct =
    shotsConnected > 0
      ? clamp100((headshotHits / shotsConnected / Math.max(0.05, cfg.targetHeadshotRate)) * 100)
      : null;

  // 4. Effective Engagement Distance (15%) — real hit distances vs weapon optimal range
  let distCount = Math.max(0, Math.floor(input.engagementDistanceCount ?? 0));
  let distSum = input.engagementDistanceSum ?? 0;
  let distScoreSum = input.engagementDistanceScoreSum ?? 0;
  if (input.engagementDistances && input.engagementDistances.length > 0 && distCount === 0) {
    for (const d of input.engagementDistances) {
      if (Number.isFinite(d) && d >= 0) {
        distCount += 1;
        distSum += d;
        distScoreSum += scoreEngagementDistance(d, cfg);
      }
    }
  }
  const avgEngagementDistanceMeters = distCount > 0 ? Math.round(distSum / distCount) : null;
  const effectiveDistancePct = distCount > 0 ? clamp100(distScoreSum / distCount) : null;

  // 5. Weapon Handling (15%) — measurable reload/ammo friction only (excluded if insufficient shots)
  let weaponHandlingPct: number | null = null;
  const hasHandlingEvidence = eligibleForScoring || totalReloads > 0 || interruptedReloads > 0 || dryClicks > 0;
  if (hasHandlingEvidence && eligibleForScoring) {
    const emptyPenalty = totalReloads > 0 ? (emptyReloads / totalReloads) * 20 : 0;
    const prematurePenalty = Math.min(45, prematureReloads * 18);
    const interruptedPenalty = Math.min(36, interruptedReloads * 12);
    const dryClickPenalty = Math.min(30, dryClicks * 10);
    weaponHandlingPct = clamp100(100 - emptyPenalty - prematurePenalty - interruptedPenalty - dryClickPenalty);
  }

  // Build component array and renormalize weights across AVAILABLE components
  const rawComponents: Array<{
    key: GueComponentKey;
    score: number | null;
    statusText: string;
    detail: string;
  }> = [
    {
      key: 'accuracy',
      score: eligibleForScoring ? accuracyPct : null,
      statusText:
        shotsFired === 0
          ? 'No shots fired'
          : !eligibleForScoring
            ? `Min ${cfg.minShotsForScoring} shots`
            : 'Measured',
      detail: isMultiProjectile
        ? `${shotsConnected}/${shotsFired} shots hit · ${pelletsHit}/${pelletsFired} pellets`
        : `${shotsConnected}/${shotsFired} shots connected`,
    },
    {
      key: 'recoilControl',
      score: eligibleForScoring ? recoilControlPct : null,
      statusText: hasRecoilData
        ? `${recoilSampleCount} burst samples`
        : input.recoilTelemetryAvailable === false
          ? 'Telemetry unavailable'
          : `Requires ≥ ${cfg.minSustainedRecoilSamples} sustained shots`,
      detail: hasRecoilData
        ? 'Residual kick vs manual pitch compensation'
        : 'Excluded from weight total',
    },
    {
      key: 'headshotEfficiency',
      score: eligibleForScoring ? headshotEfficiencyPct : null,
      statusText:
        shotsConnected === 0
          ? 'No valid hits'
          : !eligibleForScoring
            ? `Min ${cfg.minShotsForScoring} shots`
            : 'Measured',
      detail:
        shotsConnected > 0
          ? `${headshotHits}/${shotsConnected} hits (${headshotRatePct}%) · Target ${Math.round(cfg.targetHeadshotRate * 100)}%`
          : 'Requires connected target hits',
    },
    {
      key: 'effectiveDistance',
      score: eligibleForScoring ? effectiveDistancePct : null,
      statusText:
        distCount === 0
          ? 'No hit distances'
          : !eligibleForScoring
            ? `Min ${cfg.minShotsForScoring} shots`
            : `${distCount} hits logged`,
      detail:
        avgEngagementDistanceMeters !== null
          ? `Avg ${avgEngagementDistanceMeters}m · Optimal ${cfg.optimalMinRange}–${cfg.optimalMaxRange}m`
          : `Optimal ${cfg.optimalMinRange}–${cfg.optimalMaxRange}m`,
    },
    {
      key: 'weaponHandling',
      score: weaponHandlingPct,
      statusText: eligibleForScoring ? 'Measured' : `Min ${cfg.minShotsForScoring} shots`,
      detail:
        eligibleForScoring
          ? `${totalReloads} reloads (${emptyReloads} empty, ${prematureReloads} early, ${interruptedReloads} cancelled) · ${dryClicks} dry clicks`
          : 'Insufficient usage sample',
    },
  ];

  const activeWeightSum = rawComponents.reduce(
    (sum, c) => sum + (c.score !== null ? weights[c.key] : 0),
    0,
  );

  const components: GueComponentScore[] = rawComponents.map((c) => {
    const baseWeight = weights[c.key];
    const available = c.score !== null;
    const effectiveWeight = available && activeWeightSum > 0 ? baseWeight / activeWeightSum : 0;
    return {
      key: c.key,
      label: GUE_COMPONENT_LABELS[c.key],
      baseWeight,
      effectiveWeight,
      score: c.score,
      available,
      statusText: c.statusText,
      detail: c.detail,
    };
  });

  let overallScore: number | null = null;
  if (eligibleForScoring && activeWeightSum > 0) {
    const weighted = components.reduce(
      (sum, c) => sum + (c.score !== null ? c.score * c.effectiveWeight : 0),
      0,
    );
    overallScore = clamp100(weighted);
  }

  const scoredComponents = components.filter((c) => c.available && c.score !== null);
  const lowestComponent =
    scoredComponents.length > 0
      ? scoredComponents.reduce((min, cur) => ((cur.score ?? 101) < (min.score ?? 101) ? cur : min))
      : null;

  const feedback = buildContextualFeedback(lowestComponent, weaponName, {
    eligibleForScoring,
    accuracyPct,
    headshotRatePct,
    avgDist: avgEngagementDistanceMeters,
    cfg,
    prematureReloads,
    interruptedReloads,
    dryClicks,
  });

  return {
    weaponId: input.weaponId,
    weaponName,
    weaponCode,
    category,
    isMultiProjectile,
    eligibleForScoring,
    minShotsRequired: cfg.minShotsForScoring,
    insufficientDataReason,
    overallScore,
    grade: getEfficiencyGrade(overallScore, gradeBands),
    shotsFired,
    shotsConnected,
    pelletsFired,
    pelletsHit,
    headshotHits,
    accuracyPct,
    pelletAccuracyPct,
    recoilControlPct,
    recoilSampleCount,
    headshotRatePct,
    headshotEfficiencyPct,
    avgEngagementDistanceMeters,
    effectiveDistancePct,
    weaponHandlingPct,
    totalReloads,
    emptyReloads,
    prematureReloads,
    interruptedReloads,
    dryClicks,
    components,
    activeWeightSum,
    lowestComponent,
    feedback,
  };
}

/**
 * Evaluates all weapons used in a match and calculates an overall usage-weighted GUE score.
 * Only weapons meeting their minimum shot sample requirement contribute to the overall score.
 */
export function evaluateMatchGue(
  weaponInputs: WeaponGueTelemetryInput[],
  configs: Record<WeaponId, WeaponGueConfig> = WEAPON_GUE_CONFIGS,
  weights: GueWeightsConfig = DEFAULT_GUE_WEIGHTS,
  gradeBands: EfficiencyGradeBand[] = DEFAULT_GUE_GRADE_BANDS,
): MatchGueSummary {
  const weapons = weaponInputs
    .map((inp) => evaluateWeaponGue(inp, configs[inp.weaponId], weights, gradeBands))
    .sort((a, b) => {
      if (a.eligibleForScoring !== b.eligibleForScoring) return a.eligibleForScoring ? -1 : 1;
      return b.shotsFired - a.shotsFired;
    });

  const firedWeapons = weapons.filter((w) => w.shotsFired > 0);
  const eligible = weapons.filter((w) => w.eligibleForScoring && w.overallScore !== null);
  const eligibleShotsWeight = eligible.reduce((sum, w) => sum + w.shotsFired, 0);

  let overallScore: number | null = null;
  if (eligible.length > 0 && eligibleShotsWeight > 0) {
    const weightedSum = eligible.reduce(
      (sum, w) => sum + (w.overallScore ?? 0) * w.shotsFired,
      0,
    );
    overallScore = clamp100(weightedSum / eligibleShotsWeight);
  }

  // Usage-weighted average of each individual component across eligible weapons
  const keys: GueComponentKey[] = [
    'accuracy',
    'recoilControl',
    'headshotEfficiency',
    'effectiveDistance',
    'weaponHandling',
  ];
  const componentAverages = {} as Record<GueComponentKey, number | null>;
  let lowestComponent: { key: GueComponentKey; label: string; score: number } | null = null;

  for (const key of keys) {
    let wSum = 0;
    let totalW = 0;
    for (const weap of eligible) {
      const comp = weap.components.find((c) => c.key === key);
      if (comp && comp.available && comp.score !== null) {
        wSum += comp.score * weap.shotsFired;
        totalW += weap.shotsFired;
      }
    }
    const avg = totalW > 0 ? clamp100(wSum / totalW) : null;
    componentAverages[key] = avg;
    if (avg !== null && (lowestComponent === null || avg < lowestComponent.score)) {
      lowestComponent = { key, label: GUE_COMPONENT_LABELS[key], score: avg };
    }
  }

  let insufficientDataNotice: string | null = null;
  if (firedWeapons.length === 0) {
    insufficientDataNotice = 'No shots were fired during this match. Gun Use Efficiency is N/A.';
  } else if (eligible.length === 0) {
    insufficientDataNotice =
      'Shots logged did not meet minimum per-weapon sample thresholds for reliable scoring.';
  } else if (firedWeapons.length > eligible.length) {
    const skipped = firedWeapons.length - eligible.length;
    insufficientDataNotice = `${skipped} weapon${skipped > 1 ? 's' : ''} excluded from overall GUE due to insufficient shot samples.`;
  }

  let feedback: string;
  if (overallScore === null) {
    feedback =
      insufficientDataNotice ?? 'Insufficient combat telemetry to compute Gun Use Efficiency.';
  } else if (lowestComponent) {
    if (lowestComponent.score >= 85) {
      feedback = 'Consistent weapon mastery across all measured efficiency components.';
    } else if (lowestComponent.key === 'recoilControl') {
      feedback = `Overall recoil control (${lowestComponent.score}%) is the weakest measured component. Compensate downward more smoothly during sustained bursts.`;
    } else if (lowestComponent.key === 'accuracy') {
      feedback = `Overall shooting accuracy (${lowestComponent.score}%) is the primary limitation. Stabilize aim in ADS before committing to rapid fire.`;
    } else if (lowestComponent.key === 'headshotEfficiency') {
      feedback = `Overall headshot efficiency (${lowestComponent.score}%) lagged behind other metrics. Raise crosshair placement toward head level during engagements.`;
    } else if (lowestComponent.key === 'effectiveDistance') {
      feedback = `Overall engagement distance (${lowestComponent.score}%) was the lowest component. Match weapon selection to the range of each fight.`;
    } else {
      feedback = `Overall weapon handling (${lowestComponent.score}%) is the lowest component. Finish active reloads and avoid unnecessary early reloads.`;
    }
  } else {
    feedback = 'Efficiency calculated from available combat telemetry.';
  }

  return {
    overallScore,
    grade: getEfficiencyGrade(overallScore, gradeBands),
    totalEligibleWeapons: eligible.length,
    totalWeaponsFired: firedWeapons.length,
    eligibleShotsWeight,
    lowestComponent,
    feedback,
    componentAverages,
    insufficientDataNotice,
    weapons,
  };
}
