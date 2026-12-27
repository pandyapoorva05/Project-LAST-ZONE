import React from 'react';
import { Award, Clock, Crosshair, Package, Play, ShieldAlert, Skull, Trophy } from 'lucide-react';
import { audioEngine } from '../game/audio';
import { formatClock } from '../game/matchSystem';
import { useGameStore } from '../store/gameStore';

export const MatchResultsOverlay: React.FC = () => {
  const mode = useGameStore((s) => s.mode);
  const result = useGameStore((s) => s.match.result);
  const lastLevelUp = useGameStore((s) => s.lastLevelUp);
  const startMatch = useGameStore((s) => s.startBattleRoyaleMatch);
  const setMode = useGameStore((s) => s.setMode);

  if (mode !== 'ended' || !result) return null;

  const isVictory = result.victory;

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
            <Skull size={16} color="#d94a4a" />
            <span className="res-label">ELIMINATIONS</span>
            <strong className="res-val">{result.kills}</strong>
          </div>
          <div className="res-stat">
            <Crosshair size={16} color="#c2b294" />
            <span className="res-label">DAMAGE DEALT</span>
            <strong className="res-val">{result.damageDealt}</strong>
          </div>
          <div className="res-stat">
            <Clock size={16} color="#6ca0cc" />
            <span className="res-label">SURVIVAL TIME</span>
            <strong className="res-val">{formatClock(result.survivalTime)}</strong>
          </div>
          <div className="res-stat">
            <Package size={16} color="#8ea367" />
            <span className="res-label">HEADSHOTS / LOOT</span>
            <strong className="res-val">{result.headshots} / {result.lootCollected}</strong>
          </div>
        </div>

        <div className="results-xp-bar font-mono">
          <div className="xp-badge">
            <Award size={18} color="#e0b865" />
            <span>XP EARNED</span>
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

        <div className="results-actions">
          <button
            type="button"
            className="btn-deploy tactical-clip res-btn-primary"
            onClick={() => {
              audioEngine.playUiClick();
              startMatch();
            }}
          >
            <Play size={16} fill="currentColor" />
            <span>PLAY AGAIN</span>
          </button>
          <button
            type="button"
            className="btn-tactical tactical-clip res-btn-secondary"
            onClick={() => {
              audioEngine.playUiClick();
              setMode('title');
            }}
          >
            RETURN TO LOBBY
          </button>
        </div>
      </div>
    </div>
  );
};
