import React from 'react';
import {
  Activity,
  ArrowLeft,
  Award,
  Clock,
  Crosshair,
  Film,
  Gauge,
  HeartPulse,
  Home,
  Navigation,
  Shield,
  Skull,
  Target,
  Trophy,
} from 'lucide-react';
import { audioEngine } from '../game/audio';
import {
  AftermathSnapshot,
  MatchTimelineEvent,
  RadarPerformanceMetrics,
  WeaponMatchStats,
  formatMmSs,
} from '../game/matchStatisticsManager';
import { getEfficiencyGrade } from '../game/gunEfficiencyConfig';
import { GunEfficiencyPanel } from './GunEfficiencyPanel';

function formatPct(val: number | null): string {
  return val === null ? 'N/A' : `${val}%`;
}

function scoreTone(val: number | null): 'strong' | 'average' | 'low' | 'na' {
  if (val === null) return 'na';
  if (val >= 60) return 'strong';
  if (val >= 40) return 'average';
  return 'low';
}

/** Responsive 6-axis SVG Radar Chart (Survival, Combat, Accuracy, Gun Control, Positioning, Movement) */
const PerformanceRadarChart: React.FC<{ radar: RadarPerformanceMetrics }> = ({ radar }) => {
  const axes: Array<{ key: keyof RadarPerformanceMetrics; label: string }> = [
    { key: 'survival', label: 'SURVIVAL' },
    { key: 'combat', label: 'COMBAT' },
    { key: 'accuracy', label: 'ACCURACY' },
    { key: 'gunControl', label: 'GUN CTRL' },
    { key: 'positioning', label: 'POSITION' },
    { key: 'movement', label: 'MOVEMENT' },
  ];

  const cx = 160;
  const cy = 148;
  const radius = 98;
  const levels = [0.25, 0.5, 0.75, 1];

  const polar = (idx: number, frac: number): [number, number] => {
    const angle = -Math.PI / 2 + (idx / axes.length) * Math.PI * 2;
    return [cx + Math.cos(angle) * radius * frac, cy + Math.sin(angle) * radius * frac];
  };

  const polygonPoints = axes
    .map((ax, i) => {
      const [px, py] = polar(i, Math.max(0.04, radar[ax.key] / 100));
      return `${px.toFixed(1)},${py.toFixed(1)}`;
    })
    .join(' ');

  return (
    <div className="am-chart-box">
      <svg viewBox="0 0 320 296" className="am-radar-svg" role="img" aria-label="Performance radar chart">
        {/* Background concentric hex rings */}
        {levels.map((lv) => {
          const pts = axes
            .map((_, i) => {
              const [px, py] = polar(i, lv);
              return `${px.toFixed(1)},${py.toFixed(1)}`;
            })
            .join(' ');
          return (
            <polygon
              key={lv}
              points={pts}
              fill="none"
              stroke="rgba(164, 170, 163, 0.18)"
              strokeWidth={lv === 1 ? 1.2 : 0.9}
              strokeDasharray={lv === 0.5 ? '3 3' : undefined}
            />
          );
        })}

        {/* Spokes */}
        {axes.map((_, i) => {
          const [px, py] = polar(i, 1);
          return (
            <line
              key={`s_${i}`}
              x1={cx}
              y1={cy}
              x2={px}
              y2={py}
              stroke="rgba(164, 170, 163, 0.16)"
              strokeWidth={1}
            />
          );
        })}

        {/* Player performance area */}
        <polygon
          points={polygonPoints}
          fill="rgba(122, 140, 86, 0.28)"
          stroke="#9ab06d"
          strokeWidth={2}
        />

        {/* Data vertex nodes */}
        {axes.map((ax, i) => {
          const val = radar[ax.key];
          const [px, py] = polar(i, Math.max(0.04, val / 100));
          const dotColor = val >= 65 ? '#9ab06d' : val >= 35 ? '#d4a34f' : '#c95a50';
          return (
            <circle
              key={`pt_${ax.key}`}
              cx={px}
              cy={py}
              r={4}
              fill={dotColor}
              stroke="#121513"
              strokeWidth={1.5}
            />
          );
        })}

        {/* Axis Labels + Exact Values */}
        {axes.map((ax, i) => {
          const [lx, ly] = polar(i, 1.26);
          const val = radar[ax.key];
          return (
            <g key={`lb_${ax.key}`}>
              <text
                x={lx}
                y={ly - 4}
                textAnchor="middle"
                className="am-radar-label"
              >
                {ax.label}
              </text>
              <text
                x={lx}
                y={ly + 10}
                textAnchor="middle"
                className="am-radar-val"
                fill={val >= 65 ? '#b4c989' : val >= 35 ? '#e0b35e' : '#a4aaa3'}
              >
                {val}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};

/** Responsive Weapon-wise Efficiency Bar Chart */
const WeaponEfficiencyChart: React.FC<{ weapons: WeaponMatchStats[] }> = ({ weapons }) => {
  const firedWeapons = weapons.filter((w) => w.shotsFired > 0);
  if (firedWeapons.length === 0) {
    return (
      <div className="am-empty-state font-mono">
        No shots fired during this match. Weapon efficiency cannot be calculated (N/A).
      </div>
    );
  }

  return (
    <div className="am-bar-list">
      {firedWeapons.map((w) => {
        const eff = w.efficiencyPct ?? 0;
        const tone = scoreTone(w.efficiencyPct);
        const fill =
          tone === 'strong'
            ? '#8ea367'
            : tone === 'average'
              ? '#d4a34f'
              : '#b85046';
        return (
          <div key={w.weaponId} className="am-bar-item">
            <div className="am-bar-head font-mono">
              <span className="am-bar-name">
                <strong>{w.weaponCode}</strong> · {w.weaponName}
              </span>
              <span className={`am-bar-pct tone-${tone}`}>{formatPct(w.efficiencyPct)}</span>
            </div>
            <div className="am-bar-track">
              <div className="am-bar-fill" style={{ width: `${eff}%`, background: fill }} />
            </div>
            <div className="am-bar-meta font-mono">
              <span>ACC {formatPct(w.accuracyPct)}</span>
              <span>HIT {w.shotsConnected}/{w.shotsFired}</span>
              <span>DMG {w.damageDealt}</span>
              <span>KILLS {w.kills}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
};

function eventColor(type: MatchTimelineEvent['type']): string {
  switch (type) {
    case 'victory':
      return '#e0b865';
    case 'elimination':
      return '#9ab06d';
    case 'headshot':
      return '#d4a34f';
    case 'objective':
      return '#6ca0cc';
    case 'healing':
      return '#6ea87d';
    case 'zone_shift':
      return '#c4864a';
    case 'damage_received':
    case 'eliminated':
      return '#c95048';
    default:
      return '#8c9699';
  }
}

/** Chronological Match Performance Timeline */
const MatchTimelineView: React.FC<{
  events: MatchTimelineEvent[];
  durationSec: number;
  onJumpToTime?: (seekSec: number) => void;
}> = ({
  events,
  durationSec,
  onJumpToTime,
}) => {
  const safeSpan = Math.max(1, durationSec);

  return (
    <div className="am-timeline-wrap">
      {/* Compact visual marker track */}
      <div className="am-timeline-track">
        <div className="am-timeline-rail" />
        {events.map((ev) => {
          const pct = Math.max(0, Math.min(100, (ev.timeSec / safeSpan) * 100));
          return (
            <span
              key={`dot_${ev.id}`}
              className={`am-tl-dot ${onJumpToTime ? 'clickable' : ''}`}
              style={{ left: `${pct}%`, background: eventColor(ev.type) }}
              title={`${formatMmSs(ev.timeSec)} — ${ev.label}${ev.detail ? ` (${ev.detail})` : ''}${onJumpToTime ? ' · Click to jump in Replay' : ''}`}
              onClick={onJumpToTime ? () => onJumpToTime(Math.max(0, ev.timeSec - 2)) : undefined}
            />
          );
        })}
        <div className="am-timeline-ends font-mono">
          <span>00:00</span>
          <span>{formatMmSs(durationSec)}</span>
        </div>
      </div>

      {/* Scrollable chronological feed */}
      <div className="am-timeline-feed font-mono">
        {events.map((ev) => (
          <div
            key={ev.id}
            className={`am-tl-row ${onJumpToTime ? 'clickable' : ''}`}
            onClick={onJumpToTime ? () => onJumpToTime(Math.max(0, ev.timeSec - 2)) : undefined}
            title={onJumpToTime ? 'Jump to this moment in Replay' : undefined}
          >
            <span className="am-tl-time">{formatMmSs(ev.timeSec)}</span>
            <span className="am-tl-marker" style={{ background: eventColor(ev.type) }} />
            <div className="am-tl-content">
              <span className="am-tl-label">{ev.label}</span>
              {ev.detail && <span className="am-tl-detail">{ev.detail}</span>}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export interface AftermathDashboardProps {
  snapshot: AftermathSnapshot;
  onBackOverview: () => void;
  onOpenReplay?: (seekSec?: number) => void;
  onReturnLobby: () => void;
}

export const AftermathDashboard: React.FC<AftermathDashboardProps> = ({
  snapshot,
  onBackOverview,
  onOpenReplay,
  onReturnLobby,
}) => {
  const effTone = scoreTone(snapshot.gunUseEfficiencyPct);
  const effGrade = snapshot.gunUseEfficiency?.grade ?? getEfficiencyGrade(snapshot.gunUseEfficiencyPct);

  return (
    <div className="am-overlay">
      <div className="am-container tactical-panel tactical-clip">
        {/* Top Bar & Navigation */}
        <header className="am-header">
          <div className="am-header-left">
            <div className="am-kicker font-mono">
              <Activity size={13} />
              <span>AFTERMATH ANALYTICS // {snapshot.matchId.toUpperCase()}</span>
            </div>
            <div className="am-title-row">
              <h1 className="am-title font-display">
                {snapshot.victory ? 'VICTORY REPORT' : 'COMBAT AFTERMATH'}
              </h1>
              <span className={`am-outcome-pill font-mono ${snapshot.victory ? 'win' : 'loss'}`}>
                {snapshot.victory ? (
                  <><Trophy size={11} /> #{snapshot.placement} / {snapshot.totalSurvivors}</>
                ) : (
                  <><Shield size={11} /> #{snapshot.placement} / {snapshot.totalSurvivors}</>
                )}
              </span>
            </div>
            <p className="am-subtitle font-mono">{snapshot.eliminationReason}</p>
          </div>

          <div className="am-nav-actions">
            {onOpenReplay && (
              <button
                type="button"
                className="btn-tactical tactical-clip-sm am-nav-btn"
                onClick={() => {
                  audioEngine.playUiClick();
                  onOpenReplay(0);
                }}
              >
                <Film size={14} /> WATCH REPLAY
              </button>
            )}
            <button
              type="button"
              className="btn-tactical tactical-clip-sm am-nav-btn"
              onClick={() => {
                audioEngine.playUiClick();
                onBackOverview();
              }}
            >
              <ArrowLeft size={14} /> OVERVIEW
            </button>
            <button
              type="button"
              className="btn-deploy tactical-clip-sm am-nav-btn"
              onClick={() => {
                audioEngine.playUiClick();
                onReturnLobby();
              }}
            >
              <Home size={14} /> RETURN TO LOBBY
            </button>
          </div>
        </header>

        {/* 4 Prominent Hero Statistic Cards */}
        <section className="am-hero-grid">
          <div className="am-hero-card">
            <div className="am-hero-label font-mono">
              <Clock size={13} color="#a4aaa3" /> SURVIVAL TIME
            </div>
            <div className="am-hero-val font-display">{snapshot.survivalFormatted}</div>
            <div className="am-hero-sub font-mono">
              Zone Control: {formatPct(snapshot.zoneControlPct)}
            </div>
          </div>

          <div className="am-hero-card">
            <div className="am-hero-label font-mono">
              <Skull size={13} color="#c95a50" /> TOTAL KILLS
            </div>
            <div className="am-hero-val font-display">{snapshot.kills}</div>
            <div className="am-hero-sub font-mono">
              Headshot Hits: {snapshot.headshotHits} ({formatPct(snapshot.headshotRatePct)})
            </div>
          </div>

          <div className="am-hero-card">
            <div className="am-hero-label font-mono">
              <Award size={13} color="#e0b865" /> TOTAL POINTS
            </div>
            <div className="am-hero-val font-display am-accent">{snapshot.totalPoints}</div>
            <div className="am-hero-sub font-mono">
              Objectives: {snapshot.specialObjectivesCompleted}
            </div>
          </div>

          <div className={`am-hero-card tone-border-${effTone}`}>
            <div className="am-hero-label font-mono">
              <Gauge size={13} color={effGrade.color} />
              GUN USE EFFICIENCY
            </div>
            <div className={`am-hero-val font-display tone-${effTone}`}>
              {formatPct(snapshot.gunUseEfficiencyPct)}
            </div>
            <div className="am-hero-sub font-mono">
              {effGrade.label} · ACC {formatPct(snapshot.shootingAccuracyPct)}
            </div>
          </div>
        </section>

        {/* Dedicated Gun Use Efficiency (GUE) Panel */}
        {snapshot.gunUseEfficiency && (
          <GunEfficiencyPanel summary={snapshot.gunUseEfficiency} />
        )}

        {/* Charts Row: Radar + Weapon Efficiency Bars */}
        <section className="am-charts-grid">
          <div className="am-panel">
            <div className="am-panel-head font-mono">
              <Target size={13} color="#9ab06d" />
              <span>PERFORMANCE RADAR</span>
            </div>
            <PerformanceRadarChart radar={snapshot.radar} />
          </div>

          <div className="am-panel">
            <div className="am-panel-head font-mono">
              <Crosshair size={13} color="#d4a34f" />
              <span>WEAPON EFFICIENCY</span>
            </div>
            <WeaponEfficiencyChart weapons={snapshot.weaponsUsed} />
          </div>
        </section>

        {/* Match Performance Timeline */}
        <section className="am-panel">
          <div className="am-panel-head font-mono">
            <Activity size={13} color="#c2b294" />
            <span>MATCH PERFORMANCE TIMELINE ({snapshot.timeline.length} EVENTS)</span>
            {onOpenReplay && (
              <span className="gue-head-meta">CLICK ANY EVENT TO JUMP IN REPLAY</span>
            )}
          </div>
          <MatchTimelineView
            events={snapshot.timeline}
            durationSec={snapshot.survivalSeconds}
            onJumpToTime={onOpenReplay}
          />
        </section>

        {/* Lower Details: Detailed Stats + Points Breakdown */}
        <section className="am-details-grid">
          <div className="am-panel">
            <div className="am-panel-head font-mono">
              <Navigation size={13} color="#a4aaa3" />
              <span>DETAILED STATISTICS</span>
            </div>
            <div className="am-kv-grid font-mono">
              <div><span>Final Placement</span><strong>#{snapshot.placement} / {snapshot.totalSurvivors}</strong></div>
              <div><span>Damage Dealt</span><strong>{snapshot.damageDealt}</strong></div>
              <div><span>Damage Received</span><strong>{snapshot.damageReceived}</strong></div>
              <div><span>Enemy / Zone Dmg</span><strong>{snapshot.damageReceivedFromEnemies} / {snapshot.damageReceivedFromZone}</strong></div>
              <div><span>Shots Fired</span><strong>{snapshot.shotsFired}</strong></div>
              <div><span>Shots Connected</span><strong>{snapshot.shotsConnected}</strong></div>
              <div><span>Shooting Accuracy</span><strong>{formatPct(snapshot.shootingAccuracyPct)}</strong></div>
              <div><span>Headshot Kills / Hits</span><strong>{snapshot.headshots} / {snapshot.headshotHits}</strong></div>
              <div><span>Distance Travelled</span><strong>{snapshot.distanceTravelledMeters} m</strong></div>
              <div><span>Healing Items Used</span><strong>{snapshot.healingItemsUsed}</strong></div>
              <div><span>HP / Armor Restored</span><strong>+{snapshot.healthRestored} / +{snapshot.armorRestored}</strong></div>
              <div><span>Weapons Used / Swaps</span><strong>{snapshot.weaponsUsed.length} / {snapshot.weaponSwitches}</strong></div>
            </div>
          </div>

          <div className="am-panel">
            <div className="am-panel-head font-mono">
              <Award size={13} color="#e0b865" />
              <span>POINTS BREAKDOWN</span>
            </div>
            <div className="am-points-table font-mono">
              {snapshot.pointsBreakdown.map((row) => (
                <div key={row.id} className={`am-pt-row ${row.points > 0 ? 'earned' : ''}`}>
                  <div>
                    <div className="am-pt-label">{row.label}</div>
                    <div className="am-pt-note">{row.note}</div>
                  </div>
                  <strong className="am-pt-val">
                    {row.points > 0 ? `+${row.points}` : '0'}
                  </strong>
                </div>
              ))}
              <div className="am-pt-total">
                <span>TOTAL MATCH POINTS</span>
                <strong>{snapshot.totalPoints} PTS</strong>
              </div>
              <p className="am-policy-note">{snapshot.stackingPolicyNote}</p>
            </div>
          </div>
        </section>

        {/* Full Weapon Performance Table */}
        <section className="am-panel">
          <div className="am-panel-head font-mono">
            <HeartPulse size={13} color="#8ea367" />
            <span>WEAPON PERFORMANCE</span>
          </div>
          {snapshot.weaponsUsed.length === 0 ? (
            <div className="am-empty-state font-mono">No weapon telemetry recorded.</div>
          ) : (
            <div className="am-table-scroll">
              <table className="am-table font-mono">
                <thead>
                  <tr>
                    <th>WEAPON</th>
                    <th>CAT</th>
                    <th>FIRED</th>
                    <th>HITS</th>
                    <th>ACC</th>
                    <th>HEADS</th>
                    <th>DMG</th>
                    <th>KILLS</th>
                    <th>EFF</th>
                  </tr>
                </thead>
                <tbody>
                  {snapshot.weaponsUsed.map((w) => (
                    <tr key={w.weaponId}>
                      <td>
                        <strong className="am-wpn-code">{w.weaponCode}</strong> {w.weaponName}
                      </td>
                      <td>{w.category}</td>
                      <td>{w.shotsFired}</td>
                      <td>{w.shotsConnected}</td>
                      <td>{formatPct(w.accuracyPct)}</td>
                      <td>{w.headshots}</td>
                      <td>{w.damageDealt}</td>
                      <td>{w.kills}</td>
                      <td className={`tone-${scoreTone(w.efficiencyPct)}`}>
                        {formatPct(w.efficiencyPct)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
