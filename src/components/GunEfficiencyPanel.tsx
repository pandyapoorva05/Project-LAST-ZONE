import React from 'react';
import { AlertTriangle, Crosshair, Gauge, Info, Target } from 'lucide-react';
import { MatchGueSummary, WeaponGueResult } from '../game/gunEfficiency';
import {
  DEFAULT_GUE_WEIGHTS,
  GUE_COMPONENT_LABELS,
  GueComponentKey,
  GueTone,
} from '../game/gunEfficiencyConfig';

function pctLabel(val: number | null): string {
  return val === null ? 'N/A' : `${val}%`;
}

function toneForScore(val: number | null): GueTone {
  if (val === null) return 'na';
  if (val >= 60) return 'strong';
  if (val >= 40) return 'average';
  return 'low';
}

function colorForTone(tone: GueTone): string {
  switch (tone) {
    case 'strong':
      return '#8ea367';
    case 'average':
      return '#d4a34f';
    case 'low':
      return '#c4544b';
    default:
      return '#6d7577';
  }
}

/** Circular segmented SVG progress gauge for overall Gun Use Efficiency */
const CircularGueGauge: React.FC<{ score: number | null; gradeLabel: string; tone: GueTone }> = ({
  score,
  gradeLabel,
  tone,
}) => {
  const size = 148;
  const cx = size / 2;
  const cy = size / 2;
  const r = 56;
  const circumference = 2 * Math.PI * r;
  const frac = score === null ? 0 : Math.max(0, Math.min(1, score / 100));
  const dashOffset = circumference * (1 - frac);
  const strokeColor = colorForTone(tone);

  return (
    <div className="gue-gauge-wrap">
      <svg
        viewBox={`0 0 ${size} ${size}`}
        className="gue-gauge-svg"
        role="img"
        aria-label={`Gun Use Efficiency ${score === null ? 'N/A' : `${score}%`} (${gradeLabel})`}
      >
        {/* Subtle segmented background ring */}
        <circle
          cx={cx}
          cy={cy}
          r={r}
          fill="none"
          stroke="rgba(140, 150, 142, 0.22)"
          strokeWidth={11}
          strokeDasharray="10 4"
        />
        {/* Active progress arc */}
        {score !== null && (
          <circle
            cx={cx}
            cy={cy}
            r={r}
            fill="none"
            stroke={strokeColor}
            strokeWidth={11}
            strokeLinecap="butt"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            transform={`rotate(-90 ${cx} ${cy})`}
            className="gue-gauge-arc"
          />
        )}
        <text x={cx} y={cy - 4} textAnchor="middle" className="gue-gauge-val" fill={tone === 'na' ? '#a4aaa3' : strokeColor}>
          {score === null ? 'N/A' : `${score}%`}
        </text>
        <text x={cx} y={cy + 16} textAnchor="middle" className="gue-gauge-grade">
          {gradeLabel.toUpperCase()}
        </text>
      </svg>
    </div>
  );
};

/** Per-weapon efficiency comparison bar chart */
const WeaponComparisonChart: React.FC<{ weapons: WeaponGueResult[] }> = ({ weapons }) => {
  if (weapons.length === 0) {
    return (
      <div className="am-empty-state font-mono">
        No weapon shots logged during this match.
      </div>
    );
  }

  return (
    <div className="gue-compare-list">
      {weapons.map((w) => {
        const tone = w.grade.tone;
        const fill = colorForTone(tone);
        return (
          <div key={w.weaponId} className={`gue-compare-row ${w.eligibleForScoring ? '' : 'is-na'}`}>
            <div className="gue-compare-head font-mono">
              <span>
                <strong>{w.weaponCode}</strong> · {w.weaponName}
              </span>
              <span className={`gue-tone-${tone}`}>
                {w.overallScore === null ? 'INSUFFICIENT DATA' : `${w.overallScore}% · ${w.grade.label.toUpperCase()}`}
              </span>
            </div>
            <div className="gue-compare-track">
              {w.overallScore !== null ? (
                <div className="gue-compare-fill" style={{ width: `${w.overallScore}%`, background: fill }} />
              ) : (
                <div className="gue-compare-na-stripe" />
              )}
            </div>
            <div className="gue-compare-meta font-mono">
              <span>SHOTS {w.shotsFired}</span>
              <span>HITS {w.shotsConnected}</span>
              <span>ACC {pctLabel(w.accuracyPct)}</span>
              <span>REC {pctLabel(w.recoilControlPct)}</span>
              <span>HS {pctLabel(w.headshotEfficiencyPct)}</span>
              <span>DIST {pctLabel(w.effectiveDistancePct)}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
};

/** Single Weapon-Specific Efficiency Card */
const WeaponEfficiencyCard: React.FC<{ w: WeaponGueResult }> = ({ w }) => {
  const tone = w.grade.tone;
  const accent = colorForTone(tone);

  return (
    <article className={`gue-weapon-card tone-border-${tone}`}>
      <header className="gue-wc-head">
        <div>
          <div className="gue-wc-code font-mono">
            {w.weaponCode} · {w.category}
            {w.isMultiProjectile ? ' · MULTI-PROJECTILE' : ''}
          </div>
          <h4 className="gue-wc-name font-display">{w.weaponName}</h4>
        </div>
        <div className="gue-wc-score-box font-mono" style={{ borderColor: accent }}>
          <strong className={`gue-tone-${tone}`}>{pctLabel(w.overallScore)}</strong>
          <span>{w.grade.label.toUpperCase()}</span>
        </div>
      </header>

      {!w.eligibleForScoring && w.insufficientDataReason && (
        <div className="gue-warn-strip font-mono">
          <AlertTriangle size={12} />
          <span>{w.insufficientDataReason} — excluded from weighted match GUE.</span>
        </div>
      )}

      {/* Key factual weapon metrics */}
      <div className="gue-wc-stats font-mono">
        <div>
          <span>Shots Fired</span>
          <strong>{w.shotsFired}</strong>
        </div>
        <div>
          <span>Shots Connected</span>
          <strong>
            {w.shotsConnected}
            {w.isMultiProjectile ? ` (${w.pelletsHit}/${w.pelletsFired}p)` : ''}
          </strong>
        </div>
        <div>
          <span>Accuracy</span>
          <strong className={`gue-tone-${toneForScore(w.accuracyPct)}`}>{pctLabel(w.accuracyPct)}</strong>
        </div>
        <div>
          <span>Recoil Control</span>
          <strong className={`gue-tone-${toneForScore(w.recoilControlPct)}`}>
            {w.recoilControlPct === null ? 'N/A' : `${w.recoilControlPct}% (${w.recoilSampleCount})`}
          </strong>
        </div>
        <div>
          <span>Headshot Eff.</span>
          <strong className={`gue-tone-${toneForScore(w.headshotEfficiencyPct)}`}>
            {w.headshotEfficiencyPct === null ? 'N/A' : `${w.headshotEfficiencyPct}% (${w.headshotRatePct}%)`}
          </strong>
        </div>
        <div>
          <span>Eng. Distance</span>
          <strong className={`gue-tone-${toneForScore(w.effectiveDistancePct)}`}>
            {w.effectiveDistancePct === null
              ? 'N/A'
              : `${w.effectiveDistancePct}% (${w.avgEngagementDistanceMeters}m)`}
          </strong>
        </div>
      </div>

      {/* Renormalized component breakdown */}
      <div className="gue-wc-comps font-mono">
        {w.components.map((c) => {
          const cTone = toneForScore(c.score);
          const effWeightPct = Math.round(c.effectiveWeight * 100);
          const baseWeightPct = Math.round(c.baseWeight * 100);
          return (
            <div key={c.key} className={`gue-comp-row ${c.available ? '' : 'is-excluded'}`}>
              <div className="gue-comp-top">
                <span>{c.label}</span>
                <span className="gue-comp-wt">
                  {c.available ? `${effWeightPct}% wt` : `EXCL (${baseWeightPct}%)`}
                </span>
                <strong className={`gue-tone-${cTone}`}>{pctLabel(c.score)}</strong>
              </div>
              <div className="gue-comp-track">
                {c.score !== null && (
                  <div
                    className="gue-comp-fill"
                    style={{ width: `${c.score}%`, background: colorForTone(cTone) }}
                  />
                )}
              </div>
              <div className="gue-comp-detail">
                {c.detail} · {c.statusText}
              </div>
            </div>
          );
        })}
      </div>

      {/* Contextual weapon-specific coaching */}
      <div className="gue-feedback-box font-mono">
        <Info size={12} color={accent} />
        <span>{w.feedback}</span>
      </div>
    </article>
  );
};

export interface GunEfficiencyPanelProps {
  summary: MatchGueSummary;
}

export const GunEfficiencyPanel: React.FC<GunEfficiencyPanelProps> = ({ summary }) => {
  const componentKeys: GueComponentKey[] = [
    'accuracy',
    'recoilControl',
    'headshotEfficiency',
    'effectiveDistance',
    'weaponHandling',
  ];

  const availableBaseSum = componentKeys.reduce(
    (sum, k) => sum + (summary.componentAverages[k] !== null ? DEFAULT_GUE_WEIGHTS[k] : 0),
    0,
  );

  return (
    <section className="am-panel gue-root">
      <div className="am-panel-head font-mono">
        <Gauge size={13} color={colorForTone(summary.grade.tone)} />
        <span>GUN USE EFFICIENCY (GUE)</span>
        <span className="gue-head-meta">
          {summary.totalEligibleWeapons}/{summary.totalWeaponsFired} WEAPONS SCORED
        </span>
      </div>

      {summary.insufficientDataNotice && (
        <div className="gue-warn-strip font-mono">
          <AlertTriangle size={13} />
          <span>{summary.insufficientDataNotice}</span>
        </div>
      )}

      {/* Top Row: Circular Gauge + Summary Breakdown */}
      <div className="gue-overview-grid">
        <div className="gue-gauge-card">
          <CircularGueGauge
            score={summary.overallScore}
            gradeLabel={summary.grade.label}
            tone={summary.grade.tone}
          />
          <div className="gue-grade-scale font-mono">
            <span className="gue-tone-low">0–39 WEAK</span>
            <span className="gue-tone-average">40–59 AVG</span>
            <span className="gue-tone-strong">60–100 STRONG</span>
          </div>
        </div>

        <div className="gue-summary-right">
          <div className="gue-comp-summary font-mono">
            <div className="gue-subhead">
              <Target size={12} color="#9ab06d" />
              <span>WEIGHTED COMPONENT AVERAGES (RENORMALIZED WHEN N/A)</span>
            </div>
            {componentKeys.map((key) => {
              const avg = summary.componentAverages[key];
              const tone = toneForScore(avg);
              const basePct = Math.round(DEFAULT_GUE_WEIGHTS[key] * 100);
              const effPct =
                avg !== null && availableBaseSum > 0
                  ? Math.round((DEFAULT_GUE_WEIGHTS[key] / availableBaseSum) * 100)
                  : 0;
              return (
                <div key={key} className={`gue-comp-row ${avg === null ? 'is-excluded' : ''}`}>
                  <div className="gue-comp-top">
                    <span>{GUE_COMPONENT_LABELS[key]}</span>
                    <span className="gue-comp-wt">
                      {avg !== null ? `${effPct}% eff (base ${basePct}%)` : `N/A (base ${basePct}%)`}
                    </span>
                    <strong className={`gue-tone-${tone}`}>{pctLabel(avg)}</strong>
                  </div>
                  <div className="gue-comp-track">
                    {avg !== null && (
                      <div
                        className="gue-comp-fill"
                        style={{ width: `${avg}%`, background: colorForTone(tone) }}
                      />
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="gue-feedback-box gue-feedback-primary font-mono">
            <Crosshair size={14} color={colorForTone(summary.grade.tone)} />
            <span>{summary.feedback}</span>
          </div>
        </div>
      </div>

      {/* Weapon Comparison Chart */}
      <div className="gue-section-block">
        <div className="gue-subhead font-mono">
          <Crosshair size={12} color="#d4a34f" />
          <span>WEAPON EFFICIENCY COMPARISON (USAGE-WEIGHTED BY VALID SHOTS)</span>
        </div>
        <WeaponComparisonChart weapons={summary.weapons} />
      </div>

      {/* Individual Weapon-Specific Efficiency Cards */}
      {summary.weapons.length > 0 && (
        <div className="gue-section-block">
          <div className="gue-subhead font-mono">
            <Gauge size={12} color="#8ea367" />
            <span>WEAPON-SPECIFIC BREAKDOWN</span>
          </div>
          <div className="gue-cards-grid">
            {summary.weapons.map((w) => (
              <WeaponEfficiencyCard key={w.weaponId} w={w} />
            ))}
          </div>
        </div>
      )}
    </section>
  );
};
