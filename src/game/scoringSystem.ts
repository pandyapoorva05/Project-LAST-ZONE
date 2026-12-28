/**
 * Centralized, configurable Battle Royale match scoring system for PROJECT: LAST ZONE.
 * Separated cleanly from statistics collection and UI presentation.
 */

export interface ScoringRulesConfig {
  /** Points per hostile operative elimination */
  eliminationPoints: number;
  /** Bonus points per headshot landed/registered on an enemy */
  headshotBonusPoints: number;
  /** Points per full completed survival minute (floor(survivalSeconds / 60)) */
  survivalPerMinutePoints: number;
  /** Top 10 placement tier bonus */
  top10BonusPoints: number;
  /** Top 5 placement tier bonus */
  top5BonusPoints: number;
  /** Match victory (#1) bonus */
  victoryBonusPoints: number;
  /** Bonus per completed special tactical objective */
  specialObjectivePoints: number;
  /**
   * Stacking policy:
   * true = placement tiers stack cumulatively (#1 gets Top10 + Top5 + Victory = 800;
   *        #2-#5 gets Top10 + Top5 = 300; #6-#10 gets Top10 = 100; #11+ gets 0).
   */
  stackPlacementBonuses: boolean;
}

export const DEFAULT_SCORING_RULES: ScoringRulesConfig = {
  eliminationPoints: 50,
  headshotBonusPoints: 20,
  survivalPerMinutePoints: 10,
  top10BonusPoints: 100,
  top5BonusPoints: 200,
  victoryBonusPoints: 500,
  specialObjectivePoints: 100,
  stackPlacementBonuses: true,
};

export interface PointsBreakdownEntry {
  id:
    | 'eliminations'
    | 'headshots'
    | 'survival_minutes'
    | 'top_10'
    | 'top_5'
    | 'victory'
    | 'special_objectives';
  label: string;
  count: number;
  unitPoints: number;
  points: number;
  note: string;
}

export interface ScoreCalculationInput {
  kills: number;
  headshotKillsOrHits: number;
  survivalSeconds: number;
  placement: number;
  victory: boolean;
  specialObjectivesCompleted: number;
}

export interface ScoreCalculationResult {
  totalPoints: number;
  breakdown: PointsBreakdownEntry[];
  stackingPolicyNote: string;
}

/**
 * Calculates exact match points and itemized breakdown once from finalized match metrics.
 * Handles zero-kill, zero-minute, and immediate-elimination matches safely.
 */
export function calculateMatchPoints(
  input: ScoreCalculationInput,
  rules: ScoringRulesConfig = DEFAULT_SCORING_RULES,
): ScoreCalculationResult {
  const kills = Math.max(0, Math.floor(input.kills));
  const headshots = Math.max(0, Math.floor(input.headshotKillsOrHits));
  const completedMinutes = Math.max(0, Math.floor(Math.max(0, input.survivalSeconds) / 60));
  const placement = Math.max(1, Math.floor(input.placement));
  const objectives = Math.max(0, Math.floor(input.specialObjectivesCompleted));

  const earnedVictory = input.victory || placement === 1;
  const earnedTop5 = rules.stackPlacementBonuses
    ? placement <= 5
    : !earnedVictory && placement <= 5;
  const earnedTop10 = rules.stackPlacementBonuses
    ? placement <= 10
    : !earnedVictory && !earnedTop5 && placement <= 10;

  const breakdown: PointsBreakdownEntry[] = [
    {
      id: 'eliminations',
      label: 'Enemy Eliminations',
      count: kills,
      unitPoints: rules.eliminationPoints,
      points: kills * rules.eliminationPoints,
      note: `${kills} × +${rules.eliminationPoints}`,
    },
    {
      id: 'headshots',
      label: 'Headshot Bonus',
      count: headshots,
      unitPoints: rules.headshotBonusPoints,
      points: headshots * rules.headshotBonusPoints,
      note: `${headshots} × +${rules.headshotBonusPoints}`,
    },
    {
      id: 'survival_minutes',
      label: 'Survival Time (per min)',
      count: completedMinutes,
      unitPoints: rules.survivalPerMinutePoints,
      points: completedMinutes * rules.survivalPerMinutePoints,
      note: `${completedMinutes} completed min × +${rules.survivalPerMinutePoints}`,
    },
    {
      id: 'top_10',
      label: 'Top 10 Finish',
      count: earnedTop10 ? 1 : 0,
      unitPoints: rules.top10BonusPoints,
      points: earnedTop10 ? rules.top10BonusPoints : 0,
      note: earnedTop10 ? `Placement #${placement}` : `Requires Top 10 (#${placement})`,
    },
    {
      id: 'top_5',
      label: 'Top 5 Finish',
      count: earnedTop5 ? 1 : 0,
      unitPoints: rules.top5BonusPoints,
      points: earnedTop5 ? rules.top5BonusPoints : 0,
      note: earnedTop5 ? `Placement #${placement}` : `Requires Top 5 (#${placement})`,
    },
    {
      id: 'victory',
      label: 'Match Victory',
      count: earnedVictory ? 1 : 0,
      unitPoints: rules.victoryBonusPoints,
      points: earnedVictory ? rules.victoryBonusPoints : 0,
      note: earnedVictory ? 'Last operative standing' : 'Match lost',
    },
    {
      id: 'special_objectives',
      label: 'Special Objectives',
      count: objectives,
      unitPoints: rules.specialObjectivePoints,
      points: objectives * rules.specialObjectivePoints,
      note: objectives > 0 ? `${objectives} completed × +${rules.specialObjectivePoints}` : 'None completed',
    },
  ];

  const totalPoints = breakdown.reduce((sum, entry) => sum + entry.points, 0);

  return {
    totalPoints,
    breakdown,
    stackingPolicyNote: rules.stackPlacementBonuses
      ? 'Placement bonuses stack cumulatively (each tier awarded once): Victory #1 earns Top 10 (+100) + Top 5 (+200) + Victory (+500) = +800 pts.'
      : 'Only the highest achieved placement bonus is awarded.',
  };
}
