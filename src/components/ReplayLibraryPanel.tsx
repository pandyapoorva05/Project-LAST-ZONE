import React, { useEffect } from 'react';
import {
  AlertTriangle,
  Film,
  Play,
  Shield,
  Star,
  Trash2,
  Trophy,
} from 'lucide-react';
import { audioEngine } from '../game/audio';
import { formatMmSs } from '../game/matchStatisticsManager';
import { formatBytes } from '../game/replay/replayStorage';
import { DEFAULT_MAX_UNPROTECTED_REPLAYS } from '../game/replay/replayTypes';
import { useGameStore } from '../store/gameStore';

export interface ReplayLibraryPanelProps {
  returnMode: 'title' | 'ended';
  compact?: boolean;
}

export const ReplayLibraryPanel: React.FC<ReplayLibraryPanelProps> = ({
  returnMode,
  compact = false,
}) => {
  const replayLibrary = useGameStore((s) => s.replayLibrary);
  const storageError = useGameStore((s) => s.replayStorageError);
  const refreshReplayLibrary = useGameStore((s) => s.refreshReplayLibrary);
  const openReplayById = useGameStore((s) => s.openReplayById);
  const deleteReplayById = useGameStore((s) => s.deleteReplayById);
  const toggleReplayFavourite = useGameStore((s) => s.toggleReplayFavourite);

  useEffect(() => {
    void refreshReplayLibrary();
  }, [refreshReplayLibrary]);

  const totalBytes = replayLibrary.reduce((sum, r) => sum + (r.approxBytes || 0), 0);
  const favCount = replayLibrary.filter((r) => r.favourite).length;

  return (
    <div className={`rpl-lib ${compact ? 'is-compact' : ''}`}>
      <div className="rpl-lib-head font-mono">
        <div className="rpl-lib-title">
          <Film size={14} color="#8ea367" />
          <span>REPLAY LIBRARY</span>
        </div>
        <div className="rpl-lib-meta">
          <span>{replayLibrary.length} SAVED</span>
          <span>·</span>
          <span>{favCount} FAV</span>
          <span>·</span>
          <span>{formatBytes(totalBytes)}</span>
        </div>
      </div>

      <p className="rpl-lib-policy font-mono">
        Retains the latest {DEFAULT_MAX_UNPROTECTED_REPLAYS} unprotected replays locally in IndexedDB.
        Starred replays are protected from automatic cleanup.
      </p>

      {storageError && (
        <div className="gue-warn-strip font-mono">
          <AlertTriangle size={13} />
          <span>{storageError}</span>
        </div>
      )}

      {replayLibrary.length === 0 ? (
        <div className="am-empty-state font-mono">
          No match replays saved yet. Complete a Battle Royale match to record your first replay.
        </div>
      ) : (
        <div className="rpl-lib-list">
          {replayLibrary.map((r) => {
            const dateStr = new Date(r.createdAtIso).toLocaleString(undefined, {
              month: 'short',
              day: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            });
            return (
              <div key={r.replayId} className={`rpl-lib-card ${r.victory ? 'is-win' : ''}`}>
                <div className="rpl-lib-card-main">
                  <div className="rpl-lib-card-top font-mono">
                    <span className={`rpl-lib-pill ${r.victory ? 'win' : 'loss'}`}>
                      {r.victory ? <><Trophy size={10} /> VICTORY</> : <><Shield size={10} /> #{r.placement}/{r.totalSurvivors}</>}
                    </span>
                    <strong className="rpl-lib-id">{r.matchId.toUpperCase()}</strong>
                    {r.favourite && <span className="rpl-lib-fav-tag">PROTECTED</span>}
                  </div>
                  <div className="rpl-lib-card-sub font-mono">
                    <span>{r.mapName}</span>
                    <span>·</span>
                    <span>{dateStr}</span>
                    <span>·</span>
                    <span>{formatMmSs(r.durationSec)}</span>
                    <span>·</span>
                    <span>{r.kills} KILLS</span>
                    <span>·</span>
                    <span>{formatBytes(r.approxBytes)}</span>
                  </div>
                </div>

                <div className="rpl-lib-card-actions">
                  <button
                    type="button"
                    className={`rpl-lib-icon ${r.favourite ? 'active' : ''}`}
                    title={r.favourite ? 'Remove favourite protection' : 'Protect as favourite'}
                    onClick={() => {
                      audioEngine.playUiClick();
                      void toggleReplayFavourite(r.replayId);
                    }}
                  >
                    <Star size={14} fill={r.favourite ? 'currentColor' : 'none'} />
                  </button>
                  <button
                    type="button"
                    className="rpl-lib-icon danger"
                    title="Delete replay"
                    onClick={() => {
                      audioEngine.playUiClick();
                      void deleteReplayById(r.replayId);
                    }}
                  >
                    <Trash2 size={14} />
                  </button>
                  <button
                    type="button"
                    className="btn-deploy tactical-clip-sm rpl-lib-watch font-mono"
                    disabled={!r.available}
                    onClick={() => {
                      audioEngine.playUiClick();
                      void openReplayById(r.replayId, returnMode, 0);
                    }}
                  >
                    <Play size={12} fill="currentColor" />
                    <span>{r.available ? 'WATCH' : 'N/A'}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
