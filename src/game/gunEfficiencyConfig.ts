import { WeaponId } from '../types/game';

/**
 * Centralized, configurable Gun Use Efficiency (GUE) rules, weapon profiles,
 * and grading bands for PROJECT: LAST ZONE.
 * Separated cleanly from telemetry collection, calculations, and UI rendering.
 */

export type GueComponentKey =
  | 'accuracy'
  | 'recoilControl'
  | 'headshotEfficiency'
  | 'effectiveDistance'
  | 'weaponHandling';

export type GueTone = 'strong' | 'average' | 'low' | 'na';

export interface GueWeightsConfig {
  accuracy: number;
  recoilControl: number;
  headshotEfficiency: number;
  effectiveDistance: number;
  weaponHandling: number;
}

/** Requested default weights summing to 1.00 (100%) */
export const DEFAULT_GUE_WEIGHTS: GueWeightsConfig = {
  accuracy: 0.3,
  recoilControl: 0.25,
  headshotEfficiency: 0.15,
  effectiveDistance: 0.15,
  weaponHandling: 0.15,
};

export interface EfficiencyGradeBand {
  label: 'Poor' | 'Below Average' | 'Average' | 'Good' | 'Excellent' | 'Elite';
  min: number;
  max: number;
  tone: Exclude<GueTone, 'na'>;
  color: string;
}

/** Configurable efficiency grade bands (0–100) */
export const DEFAULT_GUE_GRADE_BANDS: EfficiencyGradeBand[] = [
  { label: 'Poor', min: 0, max: 19, tone: 'low', color: '#c4544b' },
  { label: 'Below Average', min: 20, max: 39, tone: 'low', color: '#cf7453' },
  { label: 'Average', min: 40, max: 59, tone: 'average', color: '#d4a34f' },
  { label: 'Good', min: 60, max: 74, tone: 'strong', color: '#8ea367' },
  { label: 'Excellent', min: 75, max: 89, tone: 'strong', color: '#9ab868' },
  { label: 'Elite', min: 90, max: 100, tone: 'strong', color: '#b4cc7a' },
];

export interface EfficiencyGradeResult {
  label: EfficiencyGradeBand['label'] | 'Insufficient Data';
  tone: GueTone;
  color: string;
  min: number | null;
  max: number | null;
}

/**
 * Deterministic, configurable efficiency grading utility.
 * Returns "Insufficient Data" (tone: 'na') when score is null.
 */
export function getEfficiencyGrade(
  score: number | null,
  bands: EfficiencyGradeBand[] = DEFAULT_GUE_GRADE_BANDS,
): EfficiencyGradeResult {
  if (score === null || !Number.isFinite(score)) {
    return {
      label: 'Insufficient Data',
      tone: 'na',
      color: '#8c9699',
      min: null,
      max: null,
    };
  }
  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  const matched =
    bands.find((b) => clamped >= b.min && clamped <= b.max) ??
    (clamped >= 100 ? bands[bands.length - 1] : bands[0]);

  return {
    label: matched.label,
    tone: matched.tone,
    color: matched.color,
    min: matched.min,
    max: matched.max,
  };
}

export interface WeaponGueConfig {
  /** Minimum valid shots fired before this weapon receives an efficiency score */
  minShotsForScoring: number;
  /** Minimum sustained-fire follow-up samples required to report Recoil Control */
  minSustainedRecoilSamples: number;
  /** Max time (seconds) between consecutive shots to qualify as sustained fire */
  burstWindowSec: number;
  /** Reference headshot-to-hit ratio considered Elite (100/100) for this weapon */
  targetHeadshotRate: number;
  /** Intended optimal engagement range minimum (meters) */
  optimalMinRange: number;
  /** Intended optimal engagement range maximum (meters) */
  optimalMaxRange: number;
  /** Maximum practical engagement distance before severe falloff (meters) */
  maxEffectiveRange: number;
  /** Softened floor score (0..100) for unavoidable close-range engagements below optimalMinRange */
  closeRangeFloorScore: number;
  /** Mag-fill ratio at or above which a manual reload counts as unnecessary/premature */
  prematureReloadThreshold: number;
  /** Base upward pitch kick reference (rad) derived from weapon recoil profile */
  recoilScaleTolerance: number;
}

/**
 * Weapon-specific GUE configuration derived from each weapon's role & range in src/data/catalog.ts.
 * Avoids hardcoded one-size-fits-all assumptions across weapon categories.
 */
export const WEAPON_GUE_CONFIGS: Record<WeaponId, WeaponGueConfig> = {
  k14_ar: {
    minShotsForScoring: 5,
    minSustainedRecoilSamples: 3,
    burstWindowSec: 0.42,
    targetHeadshotRate: 0.28,
    optimalMinRange: 10,
    optimalMaxRange: 115,
    maxEffectiveRange: 220,
    closeRangeFloorScore: 85,
    prematureReloadThreshold: 0.75,
    recoilScaleTolerance: 0.95,
  },
  mk9_smg: {
    minShotsForScoring: 6,
    minSustainedRecoilSamples: 3,
    burstWindowSec: 0.32,
    targetHeadshotRate: 0.22,
    optimalMinRange: 0,
    optimalMaxRange: 38,
    maxEffectiveRange: 105,
    closeRangeFloorScore: 100,
    prematureReloadThreshold: 0.75,
    recoilScaleTolerance: 1.0,
  },
  m24_dmr: {
    minShotsForScoring: 3,
    minSustainedRecoilSamples: 2,
    burstWindowSec: 0.95,
    targetHeadshotRate: 0.45,
    optimalMinRange: 35,
    optimalMaxRange: 210,
    maxEffectiveRange: 340,
    closeRangeFloorScore: 72,
    prematureReloadThreshold: 0.75,
    recoilScaleTolerance: 1.05,
  },
  s12_shotgun: {
    minShotsForScoring: 3,
    minSustainedRecoilSamples: 2,
    burstWindowSec: 1.1,
    targetHeadshotRate: 0.15,
    optimalMinRange: 0,
    optimalMaxRange: 22,
    maxEffectiveRange: 48,
    closeRangeFloorScore: 100,
    prematureReloadThreshold: 0.75,
    recoilScaleTolerance: 1.1,
  },
  p45_pistol: {
    minShotsForScoring: 4,
    minSustainedRecoilSamples: 2,
    burstWindowSec: 0.55,
    targetHeadshotRate: 0.28,
    optimalMinRange: 0,
    optimalMaxRange: 32,
    maxEffectiveRange: 80,
    closeRangeFloorScore: 100,
    prematureReloadThreshold: 0.75,
    recoilScaleTolerance: 0.95,
  },
};

export const GUE_COMPONENT_LABELS: Record<GueComponentKey, string> = {
  accuracy: 'Shooting Accuracy',
  recoilControl: 'Recoil Control',
  headshotEfficiency: 'Headshot Efficiency',
  effectiveDistance: 'Engagement Distance',
  weaponHandling: 'Weapon Handling',
};
