import React from 'react';
import {
  Activity,
  Award,
  Clock,
  Crosshair,
  Film,
  Home,
  ShieldAlert,
  Skull,
  Trophy,
} from 'lucide-react';
import { audioEngine } from '../game/audio';
import { formatClock } from '../game/matchSystem';
import { useGameStore } from '../store/gameStore';
import { AftermathDashboard } from './AftermathDashboard';

export const MatchResultsOverlay: React.FC = () => {
  const mode = useGameStore((s) => s.mode);
  const result = useGameStore((s) => s.match.result);
  const lastAftermath = useGameStore((s) => s.lastAftermath);
  const resultsView = useGameStore((s) => s.resultsView);
  const setResultsView = useGameStore((s) => s.setResultsView);
  const lastLevelUp = useGameStore((s) => s.lastLevelUp);
  const setMode = useGameStore((s) => s.setMode);

  if (mode !== 'ended' || !result) return null;

  if (resultsView === 'aftermath' && lastAftermath) {
    return (
      <AftermathDashboard
        snapshot={lastAftermath}
        onBackOverview={() => setResultsView('overview')}
        onReturnLobby={() => {
          setResultsView('overview');
          setMode('title');
        }}
      />
    );
  }

  const isVictory = result.victory;
  const totalPts = lastAftermath?.totalPoints ?? 0;
  const gunEff = lastAftermath?.gunUseEfficiencyPct ?? null;

  return (
    <div className={`results-overlay ${isVictory ? 'victory' : 'defeat'}`}>
      <div className="results-card tactical-panel tactical-clip">
        <div className="results-banner">
          {isVictory ? (
            <Trophy size={42} color="#e0b865" />
          ) : (
            <ShieldAlert size={42} color="#d94a4a" />
          )}
          <div>
            <div className="results-kicker font-mono">
              {isVictory ? 'OPERATION COMPLETE // LAST SURVIVOR' : 'SIGNAL LOST // OPERATIVE DOWN'}
            </div>
            <h1 className="results-headline font-display">
              {isVictory ? 'VICTORY' : 'DEFEAT'}
            </h1>
            <p className="results-reason font-mono">{result.reason}</p>
          </div>
          <div className="results-placement font-display">
            <span className="place-hash">#</span>
            <span className="place-num">{result.placement}</span>
            <span className="place-total font-mono">/ {result.totalSurvivors}</span>
          </div>
        </div>

        <div className="results-stats-grid font-mono">
          <div className="res-stat">
            <Clock size={16} color="#a4aaa3" />
            <span className="res-label">SURVIVAL</span>
            <strong className="res-val">
              {lastAftermath?.survivalFormatted ?? formatClock(result.survivalTime)}
            </strong>
          </div>
          <div className="res-stat">
            <Skull size={16} color="#d94a4a" />
            <span className="res-label">ELIMINATIONS</span>
            <strong className="res-val">{result.kills}</strong>
          </div>
          <div className="res-stat">
            <Award size={16} color="#e0b865" />
            <span className="res-label">POINTS</span>
            <strong className="res-val">{totalPts}</strong>
          </div>
          <div className="res-stat">
            <Crosshair size={16} color="#8ea367" />
            <span className="res-label">GUN EFFICIENCY</span>
            <strong className="res-val">{gunEff === null ? 'N/A' : `${gunEff}%`}</strong>
          </div>
        </div>

        <div className="results-xp-bar font-mono">
          <div className="xp-badge">
            <Award size={18} color="#e0b865" />
            <span>MATCH REWARDS</span>
            <strong className="xp-num">+{result.xpEarned} XP</strong>
            {lastLevelUp !== null && (
              <span className="levelup-pill">LEVEL UP → LV.{lastLevelUp}</span>
            )}
          </div>
          <div className="xp-meta">
            <span style={{ color: '#e0b865', fontWeight: 700 }}>+{result.creditsEarned} LC</span>
            <span className={result.rankDelta >= 0 ? 'rank-up' : 'rank-down'}>
              {result.rankDelta >= 0 ? `+${result.rankDelta}` : result.rankDelta} RP
            </span>
          </div>
        </div>

        {/* 3 Required Post-Match Options: AFTERMATH, REPLAY (placeholder), RETURN TO LOBBY */}
        <div className="results-actions-3">
          <button
            type="button"
            className="btn-deploy tactical-clip res-btn-primary"
            onClick={() => {
              audioEngine.playUiClick();
              setResultsView('aftermath');
            }}
          >
            <Activity size={16} />
            <span>AFTERMATH</span>
          </button>

          <button
            type="button"
            className="btn-tactical tactical-clip res-btn-replay"
            disabled
            title="Replay playback system coming soon"
          >
            <Film size={15} />
            <span>REPLAY</span>
            <span className="replay-soon font-mono">SOON</span>
          </button>

          <button
            type="button"
            className="btn-tactical tactical-clip res-btn-secondary"
            onClick={() => {
              audioEngine.playUiClick();
              setResultsView('overview');
              setMode('title');
            }}
          >
            <Home size={15} />
            <span>RETURN TO LOBBY</span>
          </button>
        </div>
      </div>
    </div>
  );
};
