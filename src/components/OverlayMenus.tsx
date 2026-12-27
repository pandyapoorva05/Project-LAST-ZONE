import React from 'react';
import { Crosshair, MapPin, Play, RotateCcw, Shield, SlidersHorizontal, User } from 'lucide-react';
import { BotDifficulty } from '../types/game';
import { DIFFICULTY_META } from '../game/matchSystem';
import { OPERATIVE_SKINS } from '../data/catalog';
import { audioEngine } from '../game/audio';
import { useGameStore } from '../store/gameStore';

const LANDMARKS: Array<{ label: string; code: string; x: number; z: number; yaw: number }> = [
  { label: 'Iron Bridge', code: 'BRG-01', x: 0, z: 34, yaw: 0 },
  { label: 'Aegis Base', code: 'SEC-A1', x: 0, z: -42, yaw: 0 },
  { label: 'Harbor Yard', code: 'SEC-B2', x: -84, z: 78, yaw: 0 },
  { label: 'Ashwood Village', code: 'SEC-C3', x: 82, z: 68, yaw: 0 },
  { label: 'Outpost Bravo', code: 'SEC-D4', x: 78, z: -56, yaw: 0 },
  { label: 'Timber Mill', code: 'SEC-E5', x: -86, z: -54, yaw: 0 },
  { label: 'Firing Range', code: 'TRN-01', x: 0, z: 58, yaw: Math.PI },
];

function lockCanvasPointer() {
  const canvas = document.querySelector('canvas');
  if (canvas && document.pointerLockElement !== canvas) {
    try {
      const p = canvas.requestPointerLock?.() as unknown as Promise<void> | undefined;
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch {
      // Fallback drag camera remains available
    }
  }
}

export const OverlayMenus: React.FC = () => {
  const mode = useGameStore((s) => s.mode);
  const setMode = useGameStore((s) => s.setMode);
  const selectedSkinId = useGameStore((s) => s.selectedSkinId);
  const setSelectedSkinId = useGameStore((s) => s.setSelectedSkinId);
  const settings = useGameStore((s) => s.settings);
  const updateSettings = useGameStore((s) => s.updateSettings);
  const requestTeleport = useGameStore((s) => s.requestTeleport);
  const enqueueInventoryAction = useGameStore((s) => s.enqueueInventoryAction);
  const startBattleRoyaleMatch = useGameStore((s) => s.startBattleRoyaleMatch);
  const countdown = useGameStore((s) => s.match.countdown);

  if (mode === 'playing' || mode === 'inventory' || mode === 'ended') return null;

  const handleDeploy = () => {
    audioEngine.playUiClick();
    startBattleRoyaleMatch();
  };

  if (mode === 'countdown') {
    const secs = Math.max(1, Math.ceil(countdown));
    return (
      <div className="countdown-overlay">
        <div className="countdown-card tactical-panel tactical-clip">
          <div className="countdown-kicker font-mono">IRON ISLE // BATTLE ROYALE DROP</div>
          <div className="countdown-num font-display">{secs}</div>
          <div className="countdown-sub font-mono">
            {settings.botCount + 1} OPERATIVES · {DIFFICULTY_META[settings.botDifficulty].label.toUpperCase()} AI
          </div>
        </div>
      </div>
    );
  }

  const handleResume = () => {
    audioEngine.playUiClick();
    setMode('playing');
    lockCanvasPointer();
  };

  const handleTeleport = (x: number, z: number, yaw: number) => {
    audioEngine.playUiClick();
    requestTeleport(x, z, yaw);
    setMode('playing');
    lockCanvasPointer();
  };

  if (mode === 'title') {
    return (
      <div className="overlay-title-root">
        <div className="overlay-title-scrim" />

        <div className="overlay-title-content">
          <div className="overlay-kicker">
            <Crosshair size={13} />
            <span>IRON ISLE // PHASE 3 LOOT &amp; INVENTORY</span>
          </div>

          <h1 className="overlay-headline font-display">
            PROJECT: <span>LAST ZONE</span>
          </h1>
          <p className="overlay-tagline">One Zone. No Mercy. One Survivor.</p>

          {/* Operative Uniform Selector */}
          <div className="overlay-section">
            <div className="overlay-label">
              <User size={12} /> SELECT OPERATIVE
            </div>
            <div className="skin-grid">
              {OPERATIVE_SKINS.map((sk) => {
                const active = sk.id === selectedSkinId;
                return (
                  <button
                    key={sk.id}
                    type="button"
                    className={`skin-card tactical-clip-sm ${active ? 'active' : ''}`}
                    onClick={() => {
                      audioEngine.playUiClick();
                      setSelectedSkinId(sk.id);
                    }}
                  >
                    <span
                      className="skin-swatch"
                      style={{
                        background: `linear-gradient(135deg, ${sk.colors.uniform} 50%, ${sk.colors.accent} 50%)`,
                      }}
                    />
                    <span className="skin-meta">
                      <span className="skin-name font-display">{sk.callsign}</span>
                      <span className="skin-sub">{sk.name}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Battle Royale Match Setup (Difficulty & Opponent Count 10-15) */}
          <div className="overlay-section">
            <div className="overlay-label">
              <Shield size={12} /> AI DIFFICULTY &amp; OPPONENTS ({settings.botCount} AI)
            </div>
            <div className="seg-group">
              {(['recruit', 'operator', 'veteran'] as BotDifficulty[]).map((diff) => (
                <button
                  key={diff}
                  type="button"
                  className={`seg-btn ${settings.botDifficulty === diff ? 'active' : ''}`}
                  onClick={() => {
                    audioEngine.playUiClick();
                    updateSettings({ botDifficulty: diff });
                  }}
                >
                  {DIFFICULTY_META[diff].label.toUpperCase()}
                </button>
              ))}
            </div>
            <div className="br-bot-slider">
              <input
                type="range"
                min={10}
                max={15}
                step={1}
                value={settings.botCount}
                onChange={(e) => updateSettings({ botCount: parseInt(e.target.value, 10) })}
                className="tactical-slider"
                style={{ width: '100%' }}
              />
              <span className="font-mono br-bot-hint">
                {settings.botCount + 1} TOTAL SURVIVORS — {DIFFICULTY_META[settings.botDifficulty].desc}
              </span>
            </div>
          </div>

          {/* Primary Deploy CTA */}
          <div className="overlay-cta-row">
            <button type="button" className="btn-deploy tactical-clip deploy-btn" onClick={handleDeploy}>
              <Play size={18} fill="currentColor" />
              <span>START BATTLE ROYALE</span>
            </button>
          </div>

          {/* Controls Summary */}
          <div className="controls-legend tactical-panel tactical-clip-sm">
            <span><kbd>WASD</kbd> Move</span>
            <span><kbd>LMB</kbd> Fire</span>
            <span><kbd>RMB / Q</kbd> Aim</span>
            <span><kbd>R</kbd> Reload</span>
            <span><kbd>1-3</kbd> Switch</span>
            <span><kbd>E</kbd> Loot</span>
            <span><kbd>TAB / I</kbd> Inventory</span>
            <span><kbd>4-9</kbd> Heal/Use</span>
            <span><kbd>ESC</kbd> Pause</span>
          </div>
        </div>
      </div>
    );
  }

  // ---------------- PAUSE MENU ----------------
  return (
    <div className="overlay-pause-root">
      <div className="pause-card tactical-panel tactical-clip">
        <div className="pause-header">
          <div>
            <div className="overlay-kicker" style={{ marginBottom: 4 }}>
              <Shield size={12} /> OPERATIONS PAUSED
            </div>
            <h2 className="pause-title font-display">IRON ISLE</h2>
          </div>
          <button type="button" className="btn-deploy tactical-clip-sm pause-resume-btn" onClick={handleResume}>
            <Play size={15} fill="currentColor" />
            <span>RESUME</span>
          </button>
        </div>

        <div className="pause-columns">
          {/* Left: Fast Travel / Landmark Testing + Operative */}
          <div className="pause-col">
            <div className="overlay-label">
              <MapPin size={12} /> DEPLOY SECTOR / FAST TRAVEL
            </div>
            <div className="landmark-list">
              {LANDMARKS.map((lm) => (
                <button
                  key={lm.code}
                  type="button"
                  className="btn-tactical tactical-clip-sm landmark-btn"
                  onClick={() => handleTeleport(lm.x, lm.z, lm.yaw)}
                >
                  <span className="font-mono lm-code">{lm.code}</span>
                  <span>{lm.label}</span>
                </button>
              ))}
            </div>

            <div className="overlay-label" style={{ marginTop: 14 }}>
              <User size={12} /> OPERATIVE RIG
            </div>
            <div className="skin-grid">
              {OPERATIVE_SKINS.map((sk) => (
                <button
                  key={sk.id}
                  type="button"
                  className={`skin-card tactical-clip-sm ${sk.id === selectedSkinId ? 'active' : ''}`}
                  onClick={() => {
                    audioEngine.playUiClick();
                    setSelectedSkinId(sk.id);
                  }}
                >
                  <span
                    className="skin-swatch"
                    style={{
                      background: `linear-gradient(135deg, ${sk.colors.uniform} 50%, ${sk.colors.accent} 50%)`,
                    }}
                  />
                  <span className="skin-meta">
                    <span className="skin-name font-display">{sk.callsign}</span>
                    <span className="skin-sub">{sk.name}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* Right: Controls & Graphics Settings */}
          <div className="pause-col">
            <div className="overlay-label">
              <SlidersHorizontal size={12} /> SETTINGS
            </div>

            <div className="setting-row">
              <div className="setting-head">
                <span>Mouse Sensitivity</span>
                <span className="font-mono">{settings.mouseSensitivity.toFixed(2)}×</span>
              </div>
              <input
                type="range"
                min={0.3}
                max={2.4}
                step={0.05}
                value={settings.mouseSensitivity}
                onChange={(e) => updateSettings({ mouseSensitivity: parseFloat(e.target.value) })}
                className="tactical-slider"
              />
            </div>

            <div className="setting-row">
              <div className="setting-head">
                <span>Field of View (FOV)</span>
                <span className="font-mono">{settings.fov}°</span>
              </div>
              <input
                type="range"
                min={50}
                max={85}
                step={1}
                value={settings.fov}
                onChange={(e) => updateSettings({ fov: parseInt(e.target.value, 10) })}
                className="tactical-slider"
              />
            </div>

            <div className="setting-row">
              <div className="setting-head">
                <span>Master Volume</span>
                <span className="font-mono">{Math.round(settings.masterVolume * 100)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={settings.masterVolume}
                onChange={(e) => updateSettings({ masterVolume: parseFloat(e.target.value) })}
                className="tactical-slider"
              />
            </div>

            <div className="setting-row">
              <div className="setting-head">
                <span>Shadow Quality</span>
                <span className="font-mono">{settings.graphicsQuality.toUpperCase()}</span>
              </div>
              <div className="seg-group">
                {(['low', 'medium', 'high'] as const).map((q) => (
                  <button
                    key={q}
                    type="button"
                    className={`seg-btn ${settings.graphicsQuality === q ? 'active' : ''}`}
                    onClick={() => updateSettings({ graphicsQuality: q })}
                  >
                    {q.toUpperCase()}
                  </button>
                ))}
              </div>
            </div>

            <div className="toggle-grid">
              <label className="toggle-item">
                <input
                  type="checkbox"
                  checked={settings.shadowsEnabled}
                  onChange={(e) => updateSettings({ shadowsEnabled: e.target.checked })}
                />
                <span>Dynamic Shadows</span>
              </label>
              <label className="toggle-item">
                <input
                  type="checkbox"
                  checked={settings.showFps}
                  onChange={(e) => updateSettings({ showFps: e.target.checked })}
                />
                <span>Show FPS Counter</span>
              </label>
              <label className="toggle-item">
                <input
                  type="checkbox"
                  checked={settings.invertY}
                  onChange={(e) => updateSettings({ invertY: e.target.checked })}
                />
                <span>Invert Mouse Y</span>
              </label>
            </div>

            <div className="pause-footer">
              <button
                type="button"
                className="btn-tactical tactical-clip-sm pause-reset-btn"
                onClick={() => {
                  audioEngine.playUiClick();
                  setMode('inventory');
                }}
              >
                Inventory [Tab]
              </button>
              <button
                type="button"
                className="btn-tactical tactical-clip-sm pause-reset-btn"
                onClick={() => {
                  audioEngine.playUiClick();
                  enqueueInventoryAction({ type: 'reroll_loot' });
                }}
              >
                Reseed Loot
              </button>
              <button
                type="button"
                className="btn-tactical tactical-clip-sm pause-reset-btn"
                onClick={() => handleTeleport(0, 34, 0)}
              >
                <RotateCcw size={14} />
                <span>Reset Spawn</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
