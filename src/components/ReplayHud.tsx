import React, { useEffect, useMemo, useState } from 'react';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Compass,
  Eye,
  Film,
  Heart,
  LogOut,
  Pause,
  Play,
  RotateCcw,
  Shield,
  SkipBack,
  SkipForward,
  Sparkles,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { audioEngine } from '../game/audio';
import { formatMmSs } from '../game/matchStatisticsManager';
import { getTimelineMarkers } from '../game/replay/replayHighlights';
import {
  REPLAY_SPEEDS,
  ReplayCameraMode,
  ReplayEventType,
  ReplaySpeed,
} from '../game/replay/replayTypes';
import { replayUiRuntime } from '../game/replay/replayUiRuntime';
import { replayManager, useGameStore } from '../store/gameStore';

const CAM_MODES: Array<{ id: ReplayCameraMode; label: string; keyHint: string; icon: React.ReactNode }> = [
  { id: 'player', label: 'PLAYER VIEW', keyHint: '1', icon: <Eye size={12} /> },
  { id: 'first_person', label: 'FIRST-PERSON', keyHint: '2', icon: <Camera size={12} /> },
  { id: 'free', label: 'FREE CAM', keyHint: '3', icon: <Compass size={12} /> },
  { id: 'follow', label: 'FOLLOW', keyHint: '4', icon: <Users size={12} /> },
  { id: 'aerial', label: 'AERIAL', keyHint: '5', icon: <Film size={12} /> },
];

function markerColor(type: ReplayEventType): string {
  switch (type) {
    case 'elimination':
      return '#c4544b';
    case 'damage':
      return '#d4a34f';
    case 'healing':
      return '#6ea87d';
    case 'rare_loot':
      return '#6ca0cc';
    case 'zone_shift':
      return '#c4864a';
    case 'match_end':
      return '#e0b865';
    case 'match_start':
    case 'landing':
      return '#8ea367';
    default:
      return '#8c9699';
  }
}

export const ReplayHud: React.FC = () => {
  const mode = useGameStore((s) => s.mode);
  const activeReplay = useGameStore((s) => s.activeReplay);
  const exitReplay = useGameStore((s) => s.exitReplay);

  const [tick, setTick] = useState(0);
  const [showHighlights, setShowHighlights] = useState(true);
  const [, forceUi] = useState(0);

  // Sync HUD state at ~12Hz from replayUiRuntime (keeps React off the 60fps Three.js loop!)
  useEffect(() => {
    if (mode !== 'replay') return;
    const id = window.setInterval(() => setTick((t) => t + 1), 85);
    return () => window.clearInterval(id);
  }, [mode]);

  const markers = useMemo(
    () => (activeReplay ? getTimelineMarkers(activeReplay.events) : []),
    [activeReplay],
  );

  if (mode !== 'replay' || !activeReplay) return null;

  void tick;
  const curT = replayUiRuntime.currentTime;
  const dur = Math.max(0.1, replayUiRuntime.durationSec || activeReplay.metadata.durationSec);
  const progressPct = Math.max(0, Math.min(100, (curT / dur) * 100));
  const isPlaying = replayUiRuntime.playing;
  const curSpeed = replayUiRuntime.speed;
  const camMode = replayUiRuntime.cameraMode;

  const setCamMode = (m: ReplayCameraMode) => {
    audioEngine.playUiClick();
    replayUiRuntime.cameraMode = m;
    if (m === 'free') replayUiRuntime.resetFreeCamRequested = true;
    forceUi((v) => v + 1);
  };

  const setSpeed = (sp: ReplaySpeed) => {
    audioEngine.playUiClick();
    replayManager.player.setSpeed(sp);
    replayUiRuntime.speed = sp;
    forceUi((v) => v + 1);
  };

  const onScrub = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = Number(e.target.value);
    replayManager.player.seek(val);
    replayUiRuntime.currentTime = val;
    setTick((t) => t + 1);
  };

  return (
    <div className="rpl-hud-root">
      {/* Compact Top Bar */}
      <header className="rpl-topbar tactical-panel">
        <div className="rpl-top-left">
          <div className="rpl-badge font-mono">
            <span className="rpl-dot" />
            REPLAY // {activeReplay.metadata.mapName}
          </div>
          <div className="rpl-match-meta font-mono">
            <span>{activeReplay.metadata.matchId.toUpperCase()}</span>
            <span>·</span>
            <span>#{activeReplay.metadata.placement}/{activeReplay.metadata.totalSurvivors}</span>
            <span>·</span>
            <span>{activeReplay.metadata.kills} KILLS</span>
          </div>
        </div>

        {/* Camera Mode Selector */}
        <nav className="rpl-cam-bar">
          {CAM_MODES.map((cm) => (
            <button
              key={cm.id}
              type="button"
              className={`rpl-cam-btn font-mono ${camMode === cm.id ? 'active' : ''}`}
              onClick={() => setCamMode(cm.id)}
              title={`Hotkey [${cm.keyHint}]`}
            >
              {cm.icon}
              <span>{cm.label}</span>
            </button>
          ))}
        </nav>

        <div className="rpl-top-right">
          <button
            type="button"
            className="rpl-icon-btn"
            onClick={() => {
              replayUiRuntime.audioEnabled = !replayUiRuntime.audioEnabled;
              forceUi((v) => v + 1);
            }}
            title={replayUiRuntime.audioEnabled ? 'Mute replay audio' : 'Unmute replay audio'}
          >
            {replayUiRuntime.audioEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
          </button>
          <button
            type="button"
            className="btn-tactical tactical-clip-sm rpl-exit-btn font-mono"
            onClick={() => {
              audioEngine.playUiClick();
              exitReplay();
            }}
          >
            <LogOut size={13} /> EXIT REPLAY
          </button>
        </div>
      </header>

      {/* Secondary Camera Context Strip (Follow target or Free Cam speed) */}
      {(camMode === 'follow' || camMode === 'free') && (
        <div className="rpl-cam-options tactical-panel font-mono">
          {camMode === 'follow' && (
            <label className="rpl-opt-row">
              <span>TARGET</span>
              <select
                value={String(replayUiRuntime.followTarget)}
                onChange={(e) => {
                  const v = e.target.value;
                  replayUiRuntime.followTarget = v === 'player' ? 'player' : Number(v);
                  forceUi((n) => n + 1);
                }}
              >
                <option value="player">{activeReplay.metadata.playerCallsign} (YOU)</option>
                {activeReplay.roster.map((b, i) => (
                  <option key={b.id} value={String(i)}>
                    {b.callsign}
                  </option>
                ))}
              </select>
              <span className="rpl-hint">Drag mouse to orbit</span>
            </label>
          )}
          {camMode === 'free' && (
            <label className="rpl-opt-row">
              <span>SPEED {replayUiRuntime.freeCamSpeed.toFixed(1)}×</span>
              <input
                type="range"
                min={0.5}
                max={3.0}
                step={0.1}
                value={replayUiRuntime.freeCamSpeed}
                onChange={(e) => {
                  replayUiRuntime.freeCamSpeed = Number(e.target.value);
                  forceUi((n) => n + 1);
                }}
                className="tactical-slider"
                style={{ width: 120 }}
              />
              <span className="rpl-hint">WASD move · Space/Q up/down · Shift boost · Drag to look</span>
            </label>
          )}
        </div>
      )}

      {/* Compact Live Status Pill (top-left below header) */}
      <div className="rpl-status-pill tactical-panel font-mono">
        <span><Shield size={11} color="#6ca0cc" /> {replayUiRuntime.playerArmor}</span>
        <span><Heart size={11} color="#c4544b" /> {replayUiRuntime.playerHealth}</span>
        <span>{replayUiRuntime.playerWeaponCode} ({replayUiRuntime.playerAmmo})</span>
        <span>ALIVE {replayUiRuntime.aliveCount}</span>
        <span>Z{replayUiRuntime.zonePhase}{replayUiRuntime.zoneShrinking ? '↓' : ''}</span>
      </div>

      {/* Collapsible Recent Event Feed */}
      {replayUiRuntime.recentEvents.length > 0 && (
        <div className="rpl-feed font-mono">
          {replayUiRuntime.recentEvents.map((ev) => (
            <div key={ev.id} className="rpl-feed-row">
              <span className="rpl-feed-dot" style={{ background: markerColor(ev.type) }} />
              <span>{ev.label}</span>
            </div>
          ))}
        </div>
      )}

      {/* Collapsible Highlights Drawer */}
      <aside className={`rpl-highlights tactical-panel ${showHighlights ? 'open' : 'closed'}`}>
        <button
          type="button"
          className="rpl-hl-toggle font-mono"
          onClick={() => setShowHighlights((v) => !v)}
        >
          <Sparkles size={12} color="#d4a34f" />
          <span>HIGHLIGHTS ({activeReplay.highlights.length})</span>
          {showHighlights ? <ChevronRight size={13} /> : <ChevronLeft size={13} />}
        </button>
        {showHighlights && (
          <div className="rpl-hl-list font-mono">
            {activeReplay.highlights.length === 0 ? (
              <div className="rpl-hl-empty">No highlight moments recorded.</div>
            ) : (
              activeReplay.highlights.map((h) => (
                <button
                  key={h.id}
                  type="button"
                  className="rpl-hl-item"
                  onClick={() => {
                    audioEngine.playUiClick();
                    replayManager.player.seek(h.jumpToSec);
                    replayManager.player.play();
                    setTick((t) => t + 1);
                  }}
                >
                  <span className="rpl-hl-time">{formatMmSs(h.t)}</span>
                  <div className="rpl-hl-copy">
                    <strong>{h.title}</strong>
                    <span>{h.detail}</span>
                  </div>
                </button>
              ))
            )}
          </div>
        )}
      </aside>

      {/* Bottom Cinematic Transport Bar + Intelligent Timeline */}
      <footer className="rpl-transport tactical-panel">
        {/* Timeline Scrubber with Event-Derived Markers */}
        <div className="rpl-timeline-box">
          <div className="rpl-marker-layer">
            {markers.map((mk) => {
              const pct = Math.max(0, Math.min(100, (mk.t / dur) * 100));
              return (
                <button
                  key={mk.id}
                  type="button"
                  className="rpl-marker-dot"
                  style={{ left: `${pct}%`, background: markerColor(mk.type) }}
                  title={`${formatMmSs(mk.t)} — ${mk.label}`}
                  onClick={() => {
                    replayManager.player.seek(Math.max(0, mk.t - 1.5));
                    setTick((t) => t + 1);
                  }}
                />
              );
            })}
          </div>
          <div className="rpl-progress-rail">
            <div className="rpl-progress-fill" style={{ width: `${progressPct}%` }} />
          </div>
          <input
            type="range"
            min={0}
            max={dur}
            step={0.05}
            value={Math.min(curT, dur)}
            onChange={onScrub}
            className="rpl-scrubber"
            aria-label="Replay timeline scrubber"
          />
        </div>

        {/* Transport Controls Row */}
        <div className="rpl-controls-row font-mono">
          <div className="rpl-ctrl-group">
            <button
              type="button"
              className="rpl-btn"
              title="Restart Replay"
              onClick={() => {
                audioEngine.playUiClick();
                replayManager.player.restart();
                setTick((t) => t + 1);
              }}
            >
              <RotateCcw size={14} />
            </button>
            <button
              type="button"
              className="rpl-btn"
              title="Previous Highlight"
              onClick={() => {
                audioEngine.playUiClick();
                replayManager.player.skipToPreviousHighlight();
                setTick((t) => t + 1);
              }}
            >
              <SkipBack size={14} />
            </button>
            <button
              type="button"
              className="rpl-btn"
              title="Seek -5s (Left Arrow)"
              onClick={() => {
                replayManager.player.seekRelative(-5);
                setTick((t) => t + 1);
              }}
            >
              -5s
            </button>
            <button
              type="button"
              className="rpl-btn rpl-btn-play"
              title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
              onClick={() => {
                audioEngine.playUiClick();
                replayManager.player.togglePlayPause();
                setTick((t) => t + 1);
              }}
            >
              {isPlaying ? <Pause size={16} /> : <Play size={16} fill="currentColor" />}
            </button>
            <button
              type="button"
              className="rpl-btn"
              title="Seek +5s (Right Arrow)"
              onClick={() => {
                replayManager.player.seekRelative(5);
                setTick((t) => t + 1);
              }}
            >
              +5s
            </button>
            <button
              type="button"
              className="rpl-btn"
              title="Next Highlight"
              onClick={() => {
                audioEngine.playUiClick();
                replayManager.player.skipToNextHighlight();
                setTick((t) => t + 1);
              }}
            >
              <SkipForward size={14} />
            </button>
          </div>

          <div className="rpl-timecode">
            <strong>{formatMmSs(curT)}</strong>
            <span>/ {formatMmSs(dur)}</span>
          </div>

          <div className="rpl-speed-group">
            {REPLAY_SPEEDS.map((sp) => (
              <button
                key={sp}
                type="button"
                className={`rpl-speed-btn ${curSpeed === sp ? 'active' : ''}`}
                onClick={() => setSpeed(sp)}
              >
                {sp}x
              </button>
            ))}
          </div>
        </div>
      </footer>
    </div>
  );
};
