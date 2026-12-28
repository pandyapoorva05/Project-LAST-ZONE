import React, { useRef, useState } from 'react';
import {
  Award,
  Backpack,
  Check,
  Coins,
  Crosshair,
  Film,
  Lock,
  Play,
  RotateCw,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Target,
  Trophy,
  User,
} from 'lucide-react';
import {
  ACHIEVEMENTS,
  AMMO_LABELS,
  MISSIONS,
  OPERATIVE_SKINS,
  WEAPON_LIST,
  WEAPON_SKINS,
  WEAPONS,
} from '../data/catalog';
import { audioEngine } from '../game/audio';
import { DIFFICULTY_META } from '../game/matchSystem';
import {
  ACCESSORIES,
  PLAYER_TITLES,
  PROFILE_FRAMES,
  exportProgressionJson,
  getLevelForXp,
  getMissionProgress,
  getRankForPoints,
  importProgressionJson,
} from '../game/progression';
import { playerTelemetry, useGameStore } from '../store/gameStore';
import { BotDifficulty, LobbyTab } from '../types/game';
import { ReplayLibraryPanel } from './ReplayLibraryPanel';

const TABS: Array<{ id: LobbyTab; label: string; icon: React.ReactNode }> = [
  { id: 'play', label: 'PLAY', icon: <Play size={13} /> },
  { id: 'operative', label: 'OPERATIVE', icon: <User size={13} /> },
  { id: 'loadout', label: 'LOADOUT', icon: <Crosshair size={13} /> },
  { id: 'inventory', label: 'LOCKER', icon: <Backpack size={13} /> },
  { id: 'missions', label: 'MISSIONS', icon: <Target size={13} /> },
  { id: 'replays', label: 'REPLAYS', icon: <Film size={13} /> },
  { id: 'profile', label: 'PROFILE', icon: <Award size={13} /> },
  { id: 'settings', label: 'SETTINGS', icon: <SlidersHorizontal size={13} /> },
];

export const LobbyOverlay: React.FC = () => {
  const lobbyTab = useGameStore((s) => s.lobbyTab);
  const setLobbyTab = useGameStore((s) => s.setLobbyTab);
  const gameMode = useGameStore((s) => s.gameMode);
  const setGameMode = useGameStore((s) => s.setGameMode);
  const settings = useGameStore((s) => s.settings);
  const updateSettings = useGameStore((s) => s.updateSettings);
  const cameraSensitivity = useGameStore((s) => s.cameraSensitivity);
  const setCameraSensitivity = useGameStore((s) => s.setCameraSensitivity);
  const prog = useGameStore((s) => s.progression);

  const startBattleRoyaleMatch = useGameStore((s) => s.startBattleRoyaleMatch);
  const startTrainingMode = useGameStore((s) => s.startTrainingMode);
  const unlockOrEquipSkin = useGameStore((s) => s.unlockOrEquipSkin);
  const unlockOrEquipWeaponSkin = useGameStore((s) => s.unlockOrEquipWeaponSkin);
  const unlockOrEquipAccessory = useGameStore((s) => s.unlockOrEquipAccessory);
  const unlockOrEquipFrame = useGameStore((s) => s.unlockOrEquipFrame);
  const setEquippedTitle = useGameStore((s) => s.setEquippedTitle);
  const setPrimaryWeaponId = useGameStore((s) => s.setPrimaryWeaponId);
  const claimMission = useGameStore((s) => s.claimMission);
  const updateCallsign = useGameStore((s) => s.updateCallsign);
  const restoreProgression = useGameStore((s) => s.restoreProgression);

  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [callsignDraft, setCallsignDraft] = useState(prog.callsign);
  const spinDragRef = useRef<{ active: boolean; lastX: number }>({ active: false, lastX: 0 });
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleExportSave = () => {
    const json = exportProgressionJson(prog);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `project-last-zone-save-${prog.callsign.toLowerCase()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    flash('Save backup exported (.json)');
  };

  const handleImportSave = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const restored = importProgressionJson(String(reader.result ?? ''));
      if (restored) {
        restoreProgression(restored);
        setCallsignDraft(restored.callsign);
        audioEngine.playPickup();
        flash(`Restored save: ${restored.callsign}`);
      } else {
        flash('Invalid save backup file');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const levelInfo = getLevelForXp(prog.xp);
  const rankInfo = getRankForPoints(prog.rankPoints);
  const activeFrame = PROFILE_FRAMES.find((f) => f.id === prog.equippedFrameId) ?? PROFILE_FRAMES[0];

  const claimableCount = MISSIONS.filter(
    (m) => !prog.claimedMissions.includes(m.id) && getMissionProgress(prog.stats, m.type) >= m.target,
  ).length;

  const flash = (msg: string) => {
    setFeedbackMsg(msg);
    window.setTimeout(() => setFeedbackMsg((cur) => (cur === msg ? null : cur)), 2400);
  };

  const handleLaunch = () => {
    audioEngine.playUiClick();
    if (gameMode === 'training') {
      startTrainingMode();
      const canvas = document.querySelector('canvas');
      if (canvas && document.pointerLockElement !== canvas) {
        try {
          const p = canvas.requestPointerLock?.() as unknown as Promise<void> | undefined;
          if (p && typeof p.catch === 'function') p.catch(() => {});
        } catch {
          // drag fallback
        }
      }
    } else {
      startBattleRoyaleMatch();
    }
  };

  const onTurntableDown = (e: React.PointerEvent) => {
    spinDragRef.current = { active: true, lastX: e.clientX };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onTurntableMove = (e: React.PointerEvent) => {
    if (!spinDragRef.current.active) return;
    const dx = e.clientX - spinDragRef.current.lastX;
    spinDragRef.current.lastX = e.clientX;
    playerTelemetry.lobbySpinOffset -= dx * 0.011;
  };
  const onTurntableUp = () => {
    spinDragRef.current.active = false;
  };

  const activeWeaponDef = WEAPONS[prog.primaryWeaponId];

  return (
    <div className="lobby-root">
      <div className="lobby-scrim" />

      {/* Drag zone on right viewport to spin 3D operative 360° */}
      <div
        className="lobby-turntable-zone"
        onPointerDown={onTurntableDown}
        onPointerMove={onTurntableMove}
        onPointerUp={onTurntableUp}
        onPointerCancel={onTurntableUp}
        title="Drag to rotate operative"
      >
        <div className="turntable-hint font-mono">
          <RotateCw size={11} /> DRAG TO INSPECT 360°
        </div>
      </div>

      {/* Persistent Commercial Top Nav Bar */}
      <header className="lobby-topbar tactical-panel">
        <div className="lobby-brand">
          <div className="lobby-brand-mark font-display">
            PROJECT: <span>LAST ZONE</span>
          </div>
          <span className="lobby-brand-sub font-mono">IRON ISLE</span>
        </div>

        <nav className="lobby-tabs">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              className={`lobby-tab font-display ${lobbyTab === t.id ? 'active' : ''}`}
              onClick={() => {
                audioEngine.playUiClick();
                setLobbyTab(t.id);
              }}
            >
              {t.icon}
              <span>{t.label}</span>
              {t.id === 'missions' && claimableCount > 0 && (
                <span className="tab-badge font-mono">{claimableCount}</span>
              )}
            </button>
          ))}
        </nav>

        <div className="lobby-player-strip font-mono">
          <div className="coin-pill" title="LAST COINS Currency">
            <Coins size={13} color="#e0b865" />
            <strong>{prog.lastCoins.toLocaleString()}</strong>
            <span className="coin-unit">LC</span>
          </div>

          <button
            type="button"
            className="rank-mini-pill"
            style={{ borderColor: activeFrame.borderColor }}
            onClick={() => {
              audioEngine.playUiClick();
              setLobbyTab('profile');
            }}
          >
            <div className="rmp-top">
              <strong style={{ color: rankInfo.current.color }}>{rankInfo.current.name}</strong>
              <span className="rmp-lvl">LV.{levelInfo.level}</span>
            </div>
            <div className="rmp-xp-track">
              <div className="rmp-xp-fill" style={{ width: `${Math.round(levelInfo.progress * 100)}%` }} />
            </div>
          </button>
        </div>
      </header>

      {/* Subtle Action Feedback Toast */}
      {feedbackMsg && (
        <div className="lobby-toast tactical-panel tactical-clip-sm font-mono">
          <Sparkles size={13} color="#e0b865" />
          <span>{feedbackMsg}</span>
        </div>
      )}

      {/* Main Left-Aligned Content Panel (keeps live 3D operative fully visible on the right!) */}
      <main className="lobby-panel-wrap" key={lobbyTab}>
        {/* ================= PLAY TAB ================= */}
        {lobbyTab === 'play' && (
          <div className="lobby-panel lobby-anim">
            <div className="overlay-kicker">
              <Crosshair size={13} />
              <span>DEPLOYMENT COMMAND // {prog.callsign}</span>
            </div>
            <h1 className="lobby-hero-title font-display">
              ONE ZONE. <span>NO MERCY.</span>
            </h1>
            <p className="lobby-hero-sub">
              Drop onto IRON ISLE, gear up with fictional tactical hardware, outmaneuver AI squads, and survive the closing zone.
            </p>

            {/* Game Mode Selection */}
            <div className="lobby-card-block">
              <div className="inv-sec-label font-mono">GAME MODE</div>
              <div className="mode-grid">
                <button
                  type="button"
                  className={`mode-card tactical-panel tactical-clip-sm ${gameMode === 'battle_royale' ? 'active' : ''}`}
                  onClick={() => {
                    audioEngine.playUiClick();
                    setGameMode('battle_royale');
                  }}
                >
                  <Trophy size={18} color={gameMode === 'battle_royale' ? '#e0b865' : '#8c9699'} />
                  <div>
                    <div className="mode-name font-display">SOLO BATTLE ROYALE</div>
                    <div className="mode-desc font-mono">AI Squads · Shrinking Safe Zone · Ranked XP</div>
                  </div>
                </button>
                <button
                  type="button"
                  className={`mode-card tactical-panel tactical-clip-sm ${gameMode === 'training' ? 'active' : ''}`}
                  onClick={() => {
                    audioEngine.playUiClick();
                    setGameMode('training');
                  }}
                >
                  <Target size={18} color={gameMode === 'training' ? '#8ea367' : '#8c9699'} />
                  <div>
                    <div className="mode-name font-display">FIRING RANGE</div>
                    <div className="mode-desc font-mono">Freeplay · Steel Targets · Weapon Testing</div>
                  </div>
                </button>
              </div>
            </div>

            {gameMode === 'battle_royale' && (
              <div className="lobby-card-block tactical-panel tactical-clip-sm" style={{ padding: 14 }}>
                <div className="inv-sec-label font-mono" style={{ marginBottom: 6 }}>
                  <Shield size={12} style={{ verticalAlign: 'middle', marginRight: 5 }} />
                  AI DIFFICULTY &amp; OPPONENTS ({settings.botCount} AI)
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
                <div className="br-bot-slider" style={{ marginTop: 8 }}>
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
                    {settings.botCount + 1} Survivors — {DIFFICULTY_META[settings.botDifficulty].desc}
                  </span>
                </div>
              </div>
            )}

            <div className="lobby-cta-row">
              <button type="button" className="btn-deploy tactical-clip lobby-play-btn" onClick={handleLaunch}>
                <Play size={20} fill="currentColor" />
                <span>{gameMode === 'training' ? 'ENTER FIRING RANGE' : 'DEPLOY MATCH'}</span>
              </button>
              <button
                type="button"
                className="btn-tactical tactical-clip lobby-sec-btn"
                onClick={() => {
                  audioEngine.playUiClick();
                  setLobbyTab('operative');
                }}
              >
                CUSTOMIZE
              </button>
            </div>
          </div>
        )}

        {/* ================= OPERATIVE CUSTOMIZATION TAB ================= */}
        {lobbyTab === 'operative' && (
          <div className="lobby-panel tactical-panel tactical-clip lobby-anim">
            <div className="lobby-panel-head">
              <h2 className="font-display lobby-panel-title">OPERATIVE CUSTOMIZATION</h2>
              <span className="font-mono lobby-coin-inline">
                <Coins size={13} color="#e0b865" /> {prog.lastCoins} LC
              </span>
            </div>

            <div className="inv-sec-label font-mono">OUTFITS</div>
            <div className="cosmetic-grid">
              {OPERATIVE_SKINS.map((sk) => {
                const owned = prog.unlockedSkins.includes(sk.id);
                const equipped = prog.equippedSkinId === sk.id;
                return (
                  <button
                    key={sk.id}
                    type="button"
                    className={`cosmetic-card tactical-clip-sm ${equipped ? 'active' : ''}`}
                    onClick={() => {
                      audioEngine.playUiClick();
                      const ok = unlockOrEquipSkin(sk.id);
                      if (ok) flash(owned ? `Equipped ${sk.name}` : `Unlocked & equipped ${sk.name}`);
                      else flash(`Need ${sk.priceCredits} LAST COINS`);
                    }}
                  >
                    <span
                      className="skin-swatch"
                      style={{
                        background: `linear-gradient(135deg, ${sk.colors.uniform} 50%, ${sk.colors.accent} 50%)`,
                      }}
                    />
                    <div className="cosmetic-meta">
                      <span className="cosmetic-name font-display">{sk.name}</span>
                      <span className="cosmetic-sub font-mono">{sk.role}</span>
                    </div>
                    <span className={`cosmetic-badge font-mono ${equipped ? 'eq' : owned ? 'ow' : 'lk'}`}>
                      {equipped ? (
                        <><Check size={10} /> ON</>
                      ) : owned ? (
                        'EQUIP'
                      ) : (
                        <><Lock size={10} /> {sk.priceCredits}</>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="inv-sec-label font-mono" style={{ marginTop: 12 }}>TACTICAL ACCESSORIES (LIVE 3D)</div>
            <div className="cosmetic-grid">
              {ACCESSORIES.map((acc) => {
                const owned = prog.unlockedAccessories.includes(acc.id);
                const equipped = prog.equippedAccessoryId === acc.id;
                return (
                  <button
                    key={acc.id}
                    type="button"
                    className={`cosmetic-card tactical-clip-sm ${equipped ? 'active' : ''}`}
                    onClick={() => {
                      audioEngine.playUiClick();
                      const ok = unlockOrEquipAccessory(acc.id, acc.priceCoins);
                      if (ok) flash(owned ? `Equipped ${acc.name}` : `Unlocked ${acc.name}`);
                      else flash(`Need ${acc.priceCoins} LAST COINS`);
                    }}
                  >
                    <div className="cosmetic-meta">
                      <span className="cosmetic-name font-display">{acc.name}</span>
                      <span className="cosmetic-sub font-mono">{acc.description}</span>
                    </div>
                    <span className={`cosmetic-badge font-mono ${equipped ? 'eq' : owned ? 'ow' : 'lk'}`}>
                      {equipped ? <><Check size={10} /> ON</> : owned ? 'EQUIP' : <><Lock size={10} /> {acc.priceCoins}</>}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* ================= LOADOUT TAB ================= */}
        {lobbyTab === 'loadout' && (
          <div className="lobby-panel tactical-panel tactical-clip lobby-anim">
            <div className="lobby-panel-head">
              <h2 className="font-display lobby-panel-title">LOADOUT &amp; WEAPON SKINS</h2>
              <span className="font-mono lobby-coin-inline">
                <Coins size={13} color="#e0b865" /> {prog.lastCoins} LC
              </span>
            </div>

            <div className="inv-sec-label font-mono">PRIMARY STARTER WEAPON</div>
            <div className="weapon-pick-list">
              {WEAPON_LIST.filter((w) => w.category !== 'pistol').map((w) => {
                const active = prog.primaryWeaponId === w.id;
                return (
                  <button
                    key={w.id}
                    type="button"
                    className={`cosmetic-card tactical-clip-sm ${active ? 'active' : ''}`}
                    onClick={() => {
                      audioEngine.playUiClick();
                      setPrimaryWeaponId(w.id);
                      flash(`Starter weapon set: ${w.name}`);
                    }}
                  >
                    <div className="cosmetic-meta">
                      <span className="cosmetic-name font-display">{w.name}</span>
                      <span className="cosmetic-sub font-mono">
                        {w.code} · {AMMO_LABELS[w.ammoType]} · DMG {w.damage}{w.pellets > 1 ? `×${w.pellets}` : ''}
                      </span>
                    </div>
                    <span className={`cosmetic-badge font-mono ${active ? 'eq' : 'ow'}`}>
                      {active ? 'ACTIVE' : 'SELECT'}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Selected Weapon Stat Bars */}
            <div className="wpn-stats-box font-mono">
              <StatBar label="DAMAGE" pct={Math.min(100, (activeWeaponDef.damage * activeWeaponDef.pellets) / 1.05)} />
              <StatBar label="FIRE RATE" pct={Math.min(100, (activeWeaponDef.fireRate / 13) * 100)} />
              <StatBar label="RANGE" pct={Math.min(100, (activeWeaponDef.range / 340) * 100)} />
              <StatBar label="MAGAZINE" pct={Math.min(100, (activeWeaponDef.magSize / 32) * 100)} />
            </div>

            <div className="inv-sec-label font-mono" style={{ marginTop: 10 }}>WEAPON SKINS (LIVE 3D)</div>
            <div className="cosmetic-grid">
              {WEAPON_SKINS.map((ws) => {
                const owned = prog.unlockedWeaponSkins.includes(ws.id);
                const equipped = prog.equippedWeaponSkinId === ws.id;
                return (
                  <button
                    key={ws.id}
                    type="button"
                    className={`cosmetic-card tactical-clip-sm ${equipped ? 'active' : ''}`}
                    onClick={() => {
                      audioEngine.playUiClick();
                      const ok = unlockOrEquipWeaponSkin(ws.id);
                      if (ok) flash(owned ? `Applied ${ws.name}` : `Unlocked ${ws.name}`);
                      else flash(`Need ${ws.priceCredits} LAST COINS`);
                    }}
                  >
                    <span
                      className="skin-swatch"
                      style={{
                        background: `linear-gradient(135deg, ${ws.primaryColor} 55%, ${ws.accentColor} 55%)`,
                      }}
                    />
                    <div className="cosmetic-meta">
                      <span className="cosmetic-name font-display">{ws.name}</span>
                      <span className="cosmetic-sub font-mono">{ws.rarity.toUpperCase()}</span>
                    </div>
                    <span className={`cosmetic-badge font-mono ${equipped ? 'eq' : owned ? 'ow' : 'lk'}`}>
                      {equipped ? 'ON' : owned ? 'EQUIP' : ws.priceCredits}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* ================= INVENTORY / LOCKER TAB ================= */}
        {lobbyTab === 'inventory' && (
          <div className="lobby-panel tactical-panel tactical-clip lobby-anim">
            <div className="lobby-panel-head">
              <h2 className="font-display lobby-panel-title">COSMETIC &amp; GEAR LOCKER</h2>
              <span className="font-mono hud-dim">
                {prog.unlockedSkins.length + prog.unlockedAccessories.length + prog.unlockedWeaponSkins.length + prog.unlockedFrames.length} OWNED
              </span>
            </div>

            <div className="locker-summary font-mono">
              <div className="locker-tile">
                <span className="hud-dim">OUTFITS</span>
                <strong>{prog.unlockedSkins.length} / {OPERATIVE_SKINS.length}</strong>
              </div>
              <div className="locker-tile">
                <span className="hud-dim">ACCESSORIES</span>
                <strong>{prog.unlockedAccessories.length} / {ACCESSORIES.length}</strong>
              </div>
              <div className="locker-tile">
                <span className="hud-dim">WEAPON SKINS</span>
                <strong>{prog.unlockedWeaponSkins.length} / {WEAPON_SKINS.length}</strong>
              </div>
              <div className="locker-tile">
                <span className="hud-dim">FRAMES</span>
                <strong>{prog.unlockedFrames.length} / {PROFILE_FRAMES.length}</strong>
              </div>
            </div>

            <div className="inv-sec-label font-mono" style={{ marginTop: 10 }}>DEFAULT DROP KIT</div>
            <div className="locker-kit font-mono">
              <span>• {WEAPONS[prog.primaryWeaponId].name} (Primary)</span>
              <span>• TALON-2 SIDEARM (Backup)</span>
              <span>• Scout Vest Lv.1 + Field Helmet Lv.1</span>
              <span>• 1× Field Medkit, 2× Trauma Patch, 1× Armor Plate, 1× Stamina Ration</span>
            </div>

            <div className="inv-sec-label font-mono" style={{ marginTop: 10 }}>UNLOCKED OUTFITS &amp; FINISHES</div>
            <div className="cosmetic-grid">
              {OPERATIVE_SKINS.filter((s) => prog.unlockedSkins.includes(s.id)).map((sk) => (
                <button
                  key={sk.id}
                  type="button"
                  className={`cosmetic-card tactical-clip-sm ${prog.equippedSkinId === sk.id ? 'active' : ''}`}
                  onClick={() => {
                    audioEngine.playUiClick();
                    unlockOrEquipSkin(sk.id);
                    flash(`Equipped ${sk.name}`);
                  }}
                >
                  <span className="skin-swatch" style={{ background: sk.colors.uniform }} />
                  <div className="cosmetic-meta">
                    <span className="cosmetic-name font-display">{sk.name}</span>
                    <span className="cosmetic-sub font-mono">OUTFIT</span>
                  </div>
                </button>
              ))}
              {WEAPON_SKINS.filter((s) => prog.unlockedWeaponSkins.includes(s.id)).map((ws) => (
                <button
                  key={ws.id}
                  type="button"
                  className={`cosmetic-card tactical-clip-sm ${prog.equippedWeaponSkinId === ws.id ? 'active' : ''}`}
                  onClick={() => {
                    audioEngine.playUiClick();
                    unlockOrEquipWeaponSkin(ws.id);
                    flash(`Applied ${ws.name}`);
                  }}
                >
                  <span className="skin-swatch" style={{ background: ws.accentColor }} />
                  <div className="cosmetic-meta">
                    <span className="cosmetic-name font-display">{ws.name}</span>
                    <span className="cosmetic-sub font-mono">WEAPON SKIN</span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* ================= MISSIONS & ACHIEVEMENTS TAB ================= */}
        {lobbyTab === 'missions' && (
          <div className="lobby-panel tactical-panel tactical-clip lobby-anim">
            <div className="lobby-panel-head">
              <h2 className="font-display lobby-panel-title">MISSIONS &amp; ACHIEVEMENTS</h2>
              <span className="font-mono lobby-coin-inline">
                <Coins size={13} color="#e0b865" /> {prog.lastCoins} LC
              </span>
            </div>

            <div className="mission-list">
              {MISSIONS.map((m) => {
                const cur = getMissionProgress(prog.stats, m.type);
                const pct = Math.min(100, (cur / m.target) * 100);
                const done = cur >= m.target;
                const claimed = prog.claimedMissions.includes(m.id);
                return (
                  <div key={m.id} className={`mission-row ${done && !claimed ? 'ready' : ''}`}>
                    <div className="mission-main">
                      <div className="mission-title font-display">{m.title}</div>
                      <div className="mission-desc font-mono">{m.description}</div>
                      <div className="mission-prog-wrap font-mono">
                        <div className="inv-cap-track" style={{ flex: 1 }}>
                          <div className="inv-cap-fill" style={{ width: `${pct}%`, background: done ? '#8ea367' : '#c2b294' }} />
                        </div>
                        <span>{Math.min(cur, m.target)} / {m.target}</span>
                      </div>
                    </div>
                    <div className="mission-reward font-mono">
                      <span className="mr-xp">+{m.xpReward} XP</span>
                      <span className="mr-lc">+{m.creditReward} LC</span>
                      {claimed ? (
                        <span className="cosmetic-badge eq">CLAIMED</span>
                      ) : done ? (
                        <button
                          type="button"
                          className="btn-deploy tactical-clip-sm claim-btn"
                          onClick={() => {
                            audioEngine.playPickup();
                            claimMission(m.id);
                            flash(`Claimed +${m.xpReward} XP & +${m.creditReward} LC!`);
                          }}
                        >
                          CLAIM
                        </button>
                      ) : (
                        <span className="cosmetic-badge lk">ACTIVE</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="inv-sec-label font-mono" style={{ marginTop: 10 }}>ACHIEVEMENTS</div>
            <div className="ach-grid font-mono">
              {ACHIEVEMENTS.map((a) => {
                const unlocked = prog.unlockedAchievements.includes(a.id);
                return (
                  <div key={a.id} className={`ach-card ${unlocked ? 'unlocked' : ''}`}>
                    <Award size={15} color={unlocked ? '#e0b865' : '#5e6668'} />
                    <div>
                      <div className="ach-title font-display">{a.title}</div>
                      <div className="ach-sub">{a.conditionLabel} · +{a.xpReward} XP</div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ================= PROFILE TAB ================= */}
        {lobbyTab === 'profile' && (
          <div className="lobby-panel tactical-panel tactical-clip lobby-anim">
            <div
              className="profile-hero-card"
              style={{
                borderColor: activeFrame.borderColor,
                boxShadow: `0 0 24px ${activeFrame.glowColor}`,
              }}
            >
              <div className="ph-left">
                <div className="ph-title-tag font-mono">{prog.equippedTitle}</div>
                <div className="ph-callsign-row">
                  <input
                    type="text"
                    value={callsignDraft}
                    onChange={(e) => setCallsignDraft(e.target.value)}
                    onBlur={() => updateCallsign(callsignDraft)}
                    maxLength={14}
                    className="callsign-input font-display"
                    aria-label="Callsign"
                  />
                  <button
                    type="button"
                    className="btn-tactical tactical-clip-sm"
                    style={{ padding: '4px 10px', fontSize: 11 }}
                    onClick={() => {
                      audioEngine.playUiClick();
                      updateCallsign(callsignDraft);
                      flash('Callsign saved');
                    }}
                  >
                    SAVE
                  </button>
                </div>
                <div className="ph-rank font-mono" style={{ color: rankInfo.current.color }}>
                  {rankInfo.current.name} · {prog.rankPoints} RP
                </div>
              </div>
              <div className="ph-lvl-box font-mono">
                <span className="ph-lvl-label">LEVEL</span>
                <strong className="ph-lvl-num font-display">{levelInfo.level}</strong>
                <div className="rmp-xp-track" style={{ width: 92 }}>
                  <div className="rmp-xp-fill" style={{ width: `${Math.round(levelInfo.progress * 100)}%` }} />
                </div>
                <span className="hud-dim" style={{ fontSize: 9 }}>
                  {levelInfo.currentXp}/{levelInfo.neededXp} XP
                </span>
              </div>
            </div>

            <div className="profile-stats-grid font-mono">
              <div><span>MATCHES</span><strong>{prog.stats.matchesPlayed}</strong></div>
              <div><span>WINS</span><strong>{prog.stats.wins}</strong></div>
              <div><span>KILLS</span><strong>{prog.stats.kills}</strong></div>
              <div><span>HEADSHOTS</span><strong>{prog.stats.headshots}</strong></div>
              <div><span>DAMAGE</span><strong>{Math.round(prog.stats.damageDealt)}</strong></div>
              <div><span>LOOT</span><strong>{prog.stats.lootCollected}</strong></div>
              <div><span>RANGE HITS</span><strong>{prog.stats.rangeHits}</strong></div>
              <div><span>BEST</span><strong>{prog.stats.bestPlacement > 0 ? `#${prog.stats.bestPlacement}` : '—'}</strong></div>
            </div>

            <div className="inv-sec-label font-mono" style={{ marginTop: 10 }}>PROFILE FRAMES</div>
            <div className="cosmetic-grid">
              {PROFILE_FRAMES.map((fr) => {
                const owned = prog.unlockedFrames.includes(fr.id);
                const equipped = prog.equippedFrameId === fr.id;
                return (
                  <button
                    key={fr.id}
                    type="button"
                    className={`cosmetic-card tactical-clip-sm ${equipped ? 'active' : ''}`}
                    style={{ borderLeft: `3px solid ${fr.borderColor}` }}
                    onClick={() => {
                      audioEngine.playUiClick();
                      const ok = unlockOrEquipFrame(fr.id, fr.priceCoins);
                      if (ok) flash(owned ? `Equipped ${fr.name}` : `Unlocked ${fr.name}`);
                      else flash(`Need ${fr.priceCoins} LAST COINS`);
                    }}
                  >
                    <div className="cosmetic-meta">
                      <span className="cosmetic-name font-display">{fr.name}</span>
                      <span className="cosmetic-sub font-mono">{fr.rarity.toUpperCase()}</span>
                    </div>
                    <span className={`cosmetic-badge font-mono ${equipped ? 'eq' : owned ? 'ow' : 'lk'}`}>
                      {equipped ? 'ON' : owned ? 'EQUIP' : fr.priceCoins}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="inv-sec-label font-mono" style={{ marginTop: 10 }}>TITLES</div>
            <div className="title-chips font-mono">
              {PLAYER_TITLES.map((title) => (
                <button
                  key={title}
                  type="button"
                  className={`seg-btn ${prog.equippedTitle === title ? 'active' : ''}`}
                  onClick={() => {
                    audioEngine.playUiClick();
                    setEquippedTitle(title);
                  }}
                >
                  {title}
                </button>
              ))}
            </div>

            <div className="inv-sec-label font-mono" style={{ marginTop: 10 }}>SAVE BACKUP &amp; RESTORE</div>
            <div className="save-backup-row">
              <button type="button" className="btn-tactical tactical-clip-sm inv-drop-btn" onClick={handleExportSave}>
                EXPORT SAVE (.JSON)
              </button>
              <button
                type="button"
                className="btn-tactical tactical-clip-sm inv-drop-btn"
                onClick={() => fileInputRef.current?.click()}
              >
                RESTORE SAVE (.JSON)
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                style={{ display: 'none' }}
                onChange={handleImportSave}
              />
            </div>
          </div>
        )}

        {/* ================= SETTINGS TAB ================= */}
        {lobbyTab === 'settings' && (
          <div className="lobby-panel tactical-panel tactical-clip lobby-anim">
            <div className="lobby-panel-head">
              <h2 className="font-display lobby-panel-title">SETTINGS &amp; CONTROLS</h2>
            </div>

            <div className="setting-row">
              <div className="setting-head">
                <span>Graphics &amp; Shadow Quality</span>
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

            <div className="setting-row">
              <div className="setting-head"><span>Master Audio Volume</span><span className="font-mono">{Math.round(settings.masterVolume * 100)}%</span></div>
              <input type="range" min={0} max={1} step={0.05} value={settings.masterVolume} onChange={(e) => updateSettings({ masterVolume: parseFloat(e.target.value) })} className="tactical-slider" />
            </div>
            <div className="setting-row">
              <div className="setting-head"><span>SFX Volume</span><span className="font-mono">{Math.round(settings.sfxVolume * 100)}%</span></div>
              <input type="range" min={0} max={1} step={0.05} value={settings.sfxVolume} onChange={(e) => updateSettings({ sfxVolume: parseFloat(e.target.value) })} className="tactical-slider" />
            </div>
            <div className="setting-row">
              <div className="setting-head"><span>Mouse Sensitivity</span><span className="font-mono">{settings.mouseSensitivity.toFixed(2)}×</span></div>
              <input type="range" min={0.3} max={2.4} step={0.05} value={settings.mouseSensitivity} onChange={(e) => updateSettings({ mouseSensitivity: parseFloat(e.target.value) })} className="tactical-slider" />
            </div>
            <div className="setting-row">
              <div className="setting-head"><span>Camera Look Sensitivity</span><span className="font-mono">{cameraSensitivity.toFixed(2)}×</span></div>
              <input type="range" min={0.4} max={2.0} step={0.05} value={cameraSensitivity} onChange={(e) => setCameraSensitivity(parseFloat(e.target.value))} className="tactical-slider" />
            </div>
            <div className="setting-row">
              <div className="setting-head"><span>Field of View (FOV)</span><span className="font-mono">{settings.fov}°</span></div>
              <input type="range" min={50} max={85} step={1} value={settings.fov} onChange={(e) => updateSettings({ fov: parseInt(e.target.value, 10) })} className="tactical-slider" />
            </div>

            <div className="toggle-grid" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 16 }}>
              <label className="toggle-item"><input type="checkbox" checked={settings.shadowsEnabled} onChange={(e) => updateSettings({ shadowsEnabled: e.target.checked })} /><span>Dynamic Shadows</span></label>
              <label className="toggle-item"><input type="checkbox" checked={settings.showFps} onChange={(e) => updateSettings({ showFps: e.target.checked })} /><span>Show FPS</span></label>
              <label className="toggle-item"><input type="checkbox" checked={settings.invertY} onChange={(e) => updateSettings({ invertY: e.target.checked })} /><span>Invert Mouse Y</span></label>
            </div>

                <div className="inv-sec-label font-mono" style={{ marginTop: 6 }}>CONTROLS</div>
            <div className="controls-legend tactical-panel tactical-clip-sm">
              <span><kbd>WASD</kbd> Move</span>
              <span><kbd>SHIFT</kbd> Sprint</span>
              <span><kbd>CTRL/C</kbd> Crouch</span>
              <span><kbd>SPACE</kbd> Jump</span>
              <span><kbd>LMB</kbd> Fire</span>
              <span><kbd>RMB/Q</kbd> Aim</span>
              <span><kbd>R</kbd> Reload</span>
              <span><kbd>1-3</kbd> Swap</span>
              <span><kbd>E</kbd> Loot</span>
              <span><kbd>TAB/I</kbd> Bag</span>
              <span><kbd>4-9</kbd> Heal/Use</span>
              <span><kbd>ESC</kbd> Pause</span>
            </div>
          </div>
        )}

        {/* ===================== REPLAYS ===================== */}
        {lobbyTab === 'replays' && (
          <div className="lobby-section">
            <ReplayLibraryPanel returnMode="title" compact />
          </div>
        )}
      </main>
    </div>
  );
};

const StatBar: React.FC<{ label: string; pct: number }> = ({ label, pct }) => (
  <div className="wpn-stat-row">
    <span>{label}</span>
    <div className="inv-mini-track" style={{ flex: 1, height: 6 }}>
      <div className="inv-mini-fill" style={{ width: `${pct}%`, background: '#c2b294' }} />
    </div>
  </div>
);
