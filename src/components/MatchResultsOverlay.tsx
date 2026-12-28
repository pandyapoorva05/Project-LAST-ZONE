import React from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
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
import { ReplayLibraryPanel } from './ReplayLibraryPanel';

export const MatchResultsOverlay: React.FC = () => {
  const mode = useGameStore((s) => s.mode);
  const result = useGameStore((s) => s.match.result);
  const lastAftermath = useGameStore((s) => s.lastAftermath);
  const lastCompletedReplay = useGameStore((s) => s.lastCompletedReplay);
  const replayStorageError = useGameStore((s) => s.replayStorageError);
  const resultsView = useGameStore((s) => s.resultsView);
  const setResultsView = useGameStore((s) => s.setResultsView);
  const openReplay = useGameStore((s) => s.openReplay);
  const lastLevelUp = useGameStore((s) => s.lastLevelUp);
  const setMode = useGameStore((s) => s.setMode);

  if (mode !== 'ended' || !result) return null;

  if (resultsView === 'replays') {
    return (
      <div className="am-overlay">
        <div className="am-container tactical-panel tactical-clip">
          <div className="am-header">
            <h1 className="am-title font-display">REPLAY LIBRARY</h1>
            <div className="am-nav-actions">
              <button
                type="button"
                className="btn-tactical tactical-clip-sm am-nav-btn"
                onClick={() => {
                  audioEngine.playUiClick();
                  setResultsView('overview');
                }}
              >
                <ArrowLeft size={14} /> RESULTS
              </button>
              <button
                type="button"
                className="btn-deploy tactical-clip-sm am-nav-btn"
                onClick={() => {
                  audioEngine.playUiClick();
                  setResultsView('overview');
                  setMode('title');
                }}
              >
                <Home size={14} /> RETURN TO LOBBY
              </button>
            </div>
          </div>
          <ReplayLibraryPanel returnMode="ended" />
        </div>
      </div>
    );
  }

  if (resultsView === 'aftermath' && lastAftermath) {
    return (
      <AftermathDashboard
        snapshot={lastAftermath}
        onBackOverview={() => setResultsView('overview')}
        onOpenReplay={
          lastCompletedReplay
            ? (seekSec = 0) => openReplay(lastCompletedReplay, 'ended', seekSec)
            : undefined
        }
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

        {replayStorageError && (
          <div className="gue-warn-strip font-mono">
            <AlertTriangle size={13} />
            <span>{replayStorageError}</span>
          </div>
        )}

        {/* 3 Main Post-Match Options: AFTERMATH, REPLAY, RETURN TO LOBBY */}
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
            className="btn-tactical tactical-clip res-btn-replay-active"
            disabled={!lastCompletedReplay}
            onClick={() => {
              audioEngine.playUiClick();
              if (lastCompletedReplay) {
                openReplay(lastCompletedReplay, 'ended', 0);
              }
            }}
            title={lastCompletedReplay ? 'Watch full recorded match replay' : 'No replay recording available'}
          >
            <Film size={15} />
            <span>REPLAY</span>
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

        <div className="results-lib-row">
          <button
            type="button"
            className="rpl-link-btn font-mono"
            onClick={() => {
              audioEngine.playUiClick();
              setResultsView('replays');
            }}
          >
            <Film size={12} /> OPEN REPLAY LIBRARY
          </button>
        </div>
      </div>
    </div>
  );
};
