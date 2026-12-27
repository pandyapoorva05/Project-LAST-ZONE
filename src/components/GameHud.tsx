import React, { useEffect, useRef } from 'react';
import {
  Backpack,
  Bandage,
  Compass,
  Crosshair,
  Heart,
  HeartPulse,
  Radar,
  Shield,
  Syringe,
  Target,
  Waves,
  Zap,
} from 'lucide-react';
import { AMMO_LABELS, WEAPONS } from '../data/catalog';
import {
  COMPOUNDS,
  ISLAND_RADIUS,
  ROAD_SEGMENTS,
  getRiverCenterZ,
  getRiverHalfWidth,
  getTerrainHeight,
} from '../data/islandLayout';
import { RARITY_META, STACK_ITEMS, StackItemId } from '../game/lootSystem';
import { formatClock } from '../game/matchSystem';
import { getWorldData } from '../game/worldData';
import { brRuntime, combatRuntime, playerTelemetry, useGameStore } from '../store/gameStore';

const MAP_SIZE = 186;

const CATEGORY_TAGS: Record<string, string> = {
  ar: 'ASSAULT',
  smg: 'CLOSE-RANGE',
  shotgun: 'SCATTER',
  dmr: 'PRECISION',
  pistol: 'SIDEARM',
};

const QUICK_ITEMS: StackItemId[] = [
  'medkit',
  'bandage',
  'nano_injector',
  'armor_plate',
  'stamina_ration',
  'recon_beacon',
];

function quickIcon(id: StackItemId) {
  switch (id) {
    case 'medkit':
      return <HeartPulse size={13} color="#6ea87d" />;
    case 'bandage':
      return <Bandage size={13} color="#c4bfb0" />;
    case 'nano_injector':
      return <Syringe size={13} color="#58c2c9" />;
    case 'armor_plate':
      return <Shield size={13} color="#6ca0cc" />;
    case 'stamina_ration':
      return <Zap size={13} color="#d9a959" />;
    case 'recon_beacon':
      return <Radar size={13} color="#6ca0cc" />;
  }
}

function buildMinimapBaseCanvas(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = MAP_SIZE;
  canvas.height = MAP_SIZE;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(MAP_SIZE, MAP_SIZE);
  const data = img.data;

  const span = (ISLAND_RADIUS + 24) * 2;
  const worldMin = -span * 0.5;

  for (let py = 0; py < MAP_SIZE; py++) {
    const wz = worldMin + (py / MAP_SIZE) * span;
    for (let px = 0; px < MAP_SIZE; px++) {
      const wx = worldMin + (px / MAP_SIZE) * span;
      const h = getTerrainHeight(wx, wz);
      const rz = getRiverCenterZ(wx);
      const inRiver = Math.abs(wz - rz) < getRiverHalfWidth(wx) * 0.92;

      let r = 24;
      let g = 38;
      let b = 44;

      if (h < 0.0 || inRiver) {
        r = 22;
        g = 40;
        b = 48;
      } else if (h < 1.1) {
        r = 88;
        g = 84;
        b = 68;
      } else {
        const elev = Math.min(1, h / 11);
        r = Math.round(52 + elev * 34);
        g = Math.round(64 + elev * 28);
        b = Math.round(44 + elev * 22);
      }

      const idx = (py * MAP_SIZE + px) * 4;
      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const toMap = (wx: number, wz: number): [number, number] => [
    ((wx - worldMin) / span) * MAP_SIZE,
    ((wz - worldMin) / span) * MAP_SIZE,
  ];

  ctx.strokeStyle = 'rgba(176, 170, 152, 0.72)';
  ctx.lineWidth = 2.6;
  ROAD_SEGMENTS.forEach(([x1, z1, x2, z2]) => {
    const [mx1, my1] = toMap(x1, z1);
    const [mx2, my2] = toMap(x2, z2);
    ctx.beginPath();
    ctx.moveTo(mx1, my1);
    ctx.lineTo(mx2, my2);
    ctx.stroke();
  });

  const world = getWorldData();
  ctx.strokeStyle = '#d4c39e';
  ctx.lineWidth = 4.0;
  world.bridges.forEach((br) => {
    const [mx1, my1] = toMap(br.cx, br.cz - br.length * 0.5);
    const [mx2, my2] = toMap(br.cx, br.cz + br.length * 0.5);
    ctx.beginPath();
    ctx.moveTo(mx1, my1);
    ctx.lineTo(mx2, my2);
    ctx.stroke();
  });

  ctx.font = '600 8px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  COMPOUNDS.forEach((c) => {
    const [cx, cy] = toMap(c.centerX, c.centerZ);
    const cr = (c.radius / span) * MAP_SIZE;
    ctx.strokeStyle = 'rgba(194, 178, 148, 0.45)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, cr, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(232, 234, 230, 0.85)';
    ctx.fillText(c.name.split(' ')[0], cx, cy + 3);
  });

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
  ctx.lineWidth = 1;
  for (let i = 1; i < 4; i++) {
    const pos = (MAP_SIZE / 4) * i;
    ctx.beginPath();
    ctx.moveTo(pos, 0);
    ctx.lineTo(pos, MAP_SIZE);
    ctx.moveTo(0, pos);
    ctx.lineTo(MAP_SIZE, pos);
    ctx.stroke();
  }

  return canvas;
}

const MiniMap: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const baseCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!baseCanvasRef.current) {
      baseCanvasRef.current = buildMinimapBaseCanvas();
    }
    let rafId = 0;
    const span = (ISLAND_RADIUS + 24) * 2;
    const worldMin = -span * 0.5;

    const draw = () => {
      const canvas = canvasRef.current;
      const base = baseCanvasRef.current;
      if (canvas && base) {
        const ctx = canvas.getContext('2d')!;
        ctx.clearRect(0, 0, MAP_SIZE, MAP_SIZE);
        ctx.drawImage(base, 0, 0);

        const now = performance.now();
        const reconActive = now < playerTelemetry.reconActiveUntil;

        // Recon sweep wave
        if (reconActive) {
          const pxx = ((playerTelemetry.x - worldMin) / span) * MAP_SIZE;
          const pyy = ((playerTelemetry.z - worldMin) / span) * MAP_SIZE;
          const r = ((now * 0.055) % 86);
          ctx.strokeStyle = `rgba(108, 160, 204, ${Math.max(0, 1 - r / 86) * 0.65})`;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(pxx, pyy, r, 0, Math.PI * 2);
          ctx.stroke();
        }

        // Battle Royale Safe-Zone Overlay on Mini-Map
        if (brRuntime.active) {
          const z = brRuntime.zoneRuntime.state;
          const zx = ((z.centerX - worldMin) / span) * MAP_SIZE;
          const zy = ((z.centerZ - worldMin) / span) * MAP_SIZE;
          const zr = Math.max(0, (z.radius / span) * MAP_SIZE);

          // Shaded crimson hazard outside current circle (even-odd mask)
          ctx.save();
          ctx.fillStyle = 'rgba(184, 48, 42, 0.28)';
          ctx.beginPath();
          ctx.rect(0, 0, MAP_SIZE, MAP_SIZE);
          if (zr > 0.5) {
            ctx.arc(zx, zy, zr, 0, Math.PI * 2, true);
          }
          ctx.fill('evenodd');
          ctx.restore();

          // Current zone border
          if (zr > 0.5) {
            ctx.strokeStyle = 'rgba(232, 92, 74, 0.92)';
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.arc(zx, zy, zr, 0, Math.PI * 2);
            ctx.stroke();
          }

          // Next target safe-zone dashed white/sand ring
          const tx = ((z.targetCenterX - worldMin) / span) * MAP_SIZE;
          const ty = ((z.targetCenterZ - worldMin) / span) * MAP_SIZE;
          const tr = Math.max(0, (z.targetRadius / span) * MAP_SIZE);
          if (tr > 0.5) {
            ctx.save();
            ctx.setLineDash([4, 3]);
            ctx.strokeStyle = 'rgba(238, 232, 210, 0.88)';
            ctx.lineWidth = 1.25;
            ctx.beginPath();
            ctx.arc(tx, ty, tr, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
          }

          // Guide line from player to next safe circle when outside
          const pDistNext = Math.hypot(playerTelemetry.x - z.targetCenterX, playerTelemetry.z - z.targetCenterZ);
          if (pDistNext > z.targetRadius + 1) {
            const pxx = ((playerTelemetry.x - worldMin) / span) * MAP_SIZE;
            const pyy = ((playerTelemetry.z - worldMin) / span) * MAP_SIZE;
            ctx.save();
            ctx.setLineDash([2, 2]);
            ctx.strokeStyle = 'rgba(238, 232, 210, 0.65)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(pxx, pyy);
            ctx.lineTo(tx, ty);
            ctx.stroke();
            ctx.restore();
          }

          // Reveal nearby or recon-pinged AI operative bots on mini-map
          for (let i = 0; i < brRuntime.bots.length; i++) {
            const bt = brRuntime.bots[i];
            if (!bt.alive) continue;
            const distP = Math.hypot(bt.x - playerTelemetry.x, bt.z - playerTelemetry.z);
            const showDot = reconActive || bt.fsm === 'engage' || distP < 28;
            if (!showDot) continue;
            const bx = ((bt.x - worldMin) / span) * MAP_SIZE;
            const by = ((bt.z - worldMin) / span) * MAP_SIZE;
            if (reconActive) {
              ctx.strokeStyle = 'rgba(255, 82, 71, 0.8)';
              ctx.lineWidth = 1.1;
              ctx.beginPath();
              ctx.arc(bx, by, 4.6, 0, Math.PI * 2);
              ctx.stroke();
            }
            ctx.fillStyle = '#ff5447';
            ctx.beginPath();
            ctx.arc(bx, by, reconActive ? 2.6 : 2.1, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        // Draw active patrol sentinel dots (only when Recon or freeplay)
        if (!brRuntime.active) {
          for (let i = 0; i < combatRuntime.targets.length; i++) {
            const tg = combatRuntime.targets[i];
            if (!tg.alive || tg.kind !== 'sentinel') continue;
            const tx = ((tg.x - worldMin) / span) * MAP_SIZE;
            const ty = ((tg.z - worldMin) / span) * MAP_SIZE;
            ctx.fillStyle = reconActive ? '#ff4a42' : '#d94d4d';
            ctx.beginPath();
            ctx.arc(tx, ty, reconActive ? 2.8 : 2.1, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        const px = ((playerTelemetry.x - worldMin) / span) * MAP_SIZE;
        const py = ((playerTelemetry.z - worldMin) / span) * MAP_SIZE;
        const headingAngle = Math.atan2(-Math.cos(playerTelemetry.yaw), -Math.sin(playerTelemetry.yaw));

        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(headingAngle);
        const coneGrad = ctx.createRadialGradient(0, 0, 2, 0, 0, 34);
        coneGrad.addColorStop(0, 'rgba(194, 178, 148, 0.36)');
        coneGrad.addColorStop(1, 'rgba(194, 178, 148, 0.0)');
        ctx.fillStyle = coneGrad;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, 34, -0.45, 0.45);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#e8f0d8';
        ctx.strokeStyle = '#101410';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(6.5, 0);
        ctx.lineTo(-4.5, -4.2);
        ctx.lineTo(-2.5, 0);
        ctx.lineTo(-4.5, 4.2);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const sectorCode = useGameStore((s) => s.hud.sectorCode);
  const sectorName = useGameStore((s) => s.hud.sectorName);
  const reconRemaining = useGameStore((s) => s.inventory.reconRemaining);

  return (
    <div className="hud-minimap-wrap">
      <div className="tactical-panel tactical-clip hud-minimap-card">
        <div className="hud-minimap-header font-mono">
          <span className="hud-accent">{sectorCode}</span>
          <span className="hud-muted">
            {reconRemaining > 0 ? `SCAN ${reconRemaining.toFixed(0)}s` : sectorName}
          </span>
        </div>
        <div className="hud-minimap-frame">
          <canvas ref={canvasRef} width={MAP_SIZE} height={MAP_SIZE} className="hud-minimap-canvas" />
          <span className="map-dir map-n">N</span>
          <span className="map-dir map-s">S</span>
          <span className="map-dir map-w">W</span>
          <span className="map-dir map-e">E</span>
        </div>
      </div>
    </div>
  );
};

function getCardinal(deg: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const idx = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
  return dirs[idx];
}

export const GameHud: React.FC = () => {
  const hud = useGameStore((s) => s.hud);
  const combat = useGameStore((s) => s.combat);
  const inv = useGameStore((s) => s.inventory);
  const match = useGameStore((s) => s.match);
  const notifications = useGameStore((s) => s.notifications);
  const fps = useGameStore((s) => s.fps);
  const showFps = useGameStore((s) => s.settings.showFps);
  const mode = useGameStore((s) => s.mode);
  const setMode = useGameStore((s) => s.setMode);
  const pointerLocked = useGameStore((s) => s.pointerLocked);
  const requestSlotSwitch = useGameStore((s) => s.requestSlotSwitch);
  const enqueue = useGameStore((s) => s.enqueueInventoryAction);

  if (mode !== 'playing') return null;

  const rawDeg = ((-hud.yaw * 180) / Math.PI) % 360;
  const bearing = Math.round((rawDeg + 360) % 360);
  const cardinal = getCardinal(bearing);

  const hpPct = Math.max(0, Math.min(100, (hud.health / hud.maxHealth) * 100));
  const armPct = Math.max(0, Math.min(100, (hud.armor / Math.max(1, inv.maxArmor)) * 100));
  const stamPct = Math.max(0, Math.min(100, (hud.stamina / hud.maxStamina) * 100));

  const moveLabel = hud.moveState.toUpperCase();
  const stanceLabel = hud.stance === 'airborne' ? 'AIR' : hud.stance === 'crouching' ? 'CROUCH' : 'STAND';

  const statusColor =
    hud.moveState === 'sprinting'
      ? '#c2b294'
      : hud.moveState === 'jumping'
        ? '#9ec1d4'
        : hud.moveState === 'crouching'
          ? '#a9b584'
          : hud.moveState === 'running'
            ? '#8a9966'
            : '#a4aaa3';

  const activeSlotObj =
    combat.slots[combat.activeSlot] ?? combat.slots.find(Boolean) ?? { weaponId: 'p45_pistol' as const, ammoInMag: 0 };
  const activeWeapon = WEAPONS[activeSlotObj.weaponId];
  const reserve = combat.reserveAmmo[activeWeapon.ammoType];
  const lowAmmo = activeSlotObj.ammoInMag <= Math.ceil(activeWeapon.magSize * 0.25);
  const emptyAmmo = activeSlotObj.ammoInMag === 0;
  const isDmrScoped = combat.aiming && activeWeapon.id === 'm24_dmr';

  const openInventory = () => {
    if (document.pointerLockElement) document.exitPointerLock();
    setMode('inventory');
  };

  return (
    <div className="hud-root">
      {/* Subtle tactical edge vignette + pulse hit hurt flash */}
      <div
        className="hud-vignette"
        style={{
          background:
            combat.hitHurtFlash > 0.02
              ? `radial-gradient(circle at center, transparent 48%, rgba(190,34,34,${combat.hitHurtFlash * 0.58}) 100%)`
              : isDmrScoped
                ? 'radial-gradient(circle at center, transparent 30%, rgba(4,6,5,0.92) 66%)'
                : combat.aiming
                  ? 'radial-gradient(circle at center, transparent 54%, rgba(8,10,9,0.5) 100%)'
                  : hud.moveState === 'sprinting'
                    ? 'radial-gradient(circle at center, transparent 60%, rgba(8,10,9,0.46) 100%)'
                    : 'radial-gradient(circle at center, transparent 68%, rgba(8,10,9,0.28) 100%)',
        }}
      />

      {/* Precision Optic Scope Overlay (ORION-7 LANCE ADS) */}
      {isDmrScoped && (
        <div className="scope-overlay">
          <div className="scope-ring">
            <div className="scope-line-h" />
            <div className="scope-line-v" />
            <div className="scope-dot" />
            <span className="scope-tag font-mono">ORION-7 // 3.5X</span>
          </div>
        </div>
      )}

      {/* Dynamic 4-tick Tactical Crosshair */}
      {!isDmrScoped && (
        <div className={`crosshair-wrap ${combat.aiming ? 'aiming' : ''}`}>
          <div className="crosshair-dot" />
          <span className="ch-tick ch-top" style={{ transform: `translate(-50%, ${-combat.crosshairSpread - 6}px)` }} />
          <span className="ch-tick ch-bottom" style={{ transform: `translate(-50%, ${combat.crosshairSpread}px)` }} />
          <span className="ch-tick ch-left" style={{ transform: `translate(${-combat.crosshairSpread - 6}px, -50%)` }} />
          <span className="ch-tick ch-right" style={{ transform: `translate(${combat.crosshairSpread}px, -50%)` }} />
        </div>
      )}

      {/* Hit Marker X Feedback */}
      {combat.hitMarkerActive && (
        <div className={`hitmarker ${combat.hitMarkerKill ? 'kill' : combat.hitMarkerHeadshot ? 'headshot' : ''}`}>
          <span className="hm-leg hm-1" />
          <span className="hm-leg hm-2" />
          <span className="hm-leg hm-3" />
          <span className="hm-leg hm-4" />
        </div>
      )}

      {/* Floating Damage / Elimination Readout */}
      {combat.damagePopup && (
        <div className={`dmg-popup font-mono ${combat.damagePopupHeadshot ? 'crit' : ''}`}>
          {combat.damagePopup}
        </div>
      )}

      {/* Active Healing / Consumable Progress Ring */}
      {inv.activeUse && (
        <div className="cast-progress tactical-panel tactical-clip-sm font-mono">
          <div className="cast-progress-head">
            <span className="cast-progress-title">{inv.activeUse.label.toUpperCase()}</span>
            <span>{inv.activeUse.timeLeft.toFixed(1)}s</span>
          </div>
          <div className="reload-bar-track">
            <div
              className="reload-bar-fill"
              style={{ width: `${Math.round(inv.activeUse.progress * 100)}%`, background: '#6ea87d' }}
            />
          </div>
          <div className="cast-progress-hint">[X] / FIRE / JUMP TO CANCEL</div>
        </div>
      )}

      {/* Nearby Loot Interaction Prompt (rarity-bordered) */}
      {combat.nearbyLoot && !inv.activeUse && (
        <div
          className="loot-prompt tactical-panel tactical-clip-sm"
          style={{ borderColor: RARITY_META[combat.nearbyLoot.rarity].color }}
        >
          <kbd
            className="loot-key font-mono"
            style={{
              background: combat.nearbyLoot.action === 'FULL' ? '#5e2b2b' : RARITY_META[combat.nearbyLoot.rarity].color,
              color: combat.nearbyLoot.action === 'FULL' ? '#f5e2e2' : '#101410',
            }}
          >
            E
          </kbd>
          <div className="loot-prompt-info">
            <div className="loot-prompt-top">
              <span className="loot-action font-mono">{combat.nearbyLoot.action}</span>
              <span
                className="loot-cat font-mono"
                style={{
                  color: RARITY_META[combat.nearbyLoot.rarity].color,
                  borderColor: RARITY_META[combat.nearbyLoot.rarity].color,
                }}
              >
                {RARITY_META[combat.nearbyLoot.rarity].label} · {combat.nearbyLoot.catLabel}
              </span>
              {combat.nearbyLoot.extraCount > 0 && (
                <span className="loot-extra font-mono">+{combat.nearbyLoot.extraCount}</span>
              )}
            </div>
            <div className="loot-name font-display">{combat.nearbyLoot.label}</div>
            <div className="loot-sub font-mono">{combat.nearbyLoot.sublabel}</div>
          </div>
        </div>
      )}

      {/* Top-center Compass + Battle Royale Match & Zone Bar */}
      <div className="hud-compass-wrap">
        <div className="tactical-panel tactical-clip-sm hud-compass-bar">
          <Compass size={14} color="#c2b294" />
          <div className="hud-compass-readout font-mono">
            <span className="hud-dim">{getCardinal(bearing - 45)}</span>
            <span className="hud-bearing">
              {String(bearing).padStart(3, '0')}° {cardinal}
            </span>
            <span className="hud-dim">{getCardinal(bearing + 45)}</span>
          </div>
          <span className="hud-compass-tag font-mono">IRON ISLE</span>
        </div>

        {match.active && (
          <div className={`match-bar tactical-panel tactical-clip-sm font-mono ${match.zone.shrinking ? 'shrinking' : ''}`}>
            <span className="mb-alive">
              <strong>{match.aliveCount}</strong> ALIVE
            </span>
            <span className="mb-sep">|</span>
            <span className="mb-kills">
              <strong>{match.playerKills}</strong> KILLS
            </span>
            <span className="mb-sep">|</span>
            <span className="mb-zone">
              P{match.zone.phase} {match.zone.shrinking ? 'SHRINK' : 'SAFE'} {formatClock(match.zone.timer)}
            </span>
          </div>
        )}

        {match.active && match.outsideZone && (
          <div className="zone-warning zone-pulse font-mono">
            OUTSIDE SAFE ZONE — TAKING {match.zone.damagePerSec} DMG/S
          </div>
        )}

        {!pointerLocked && (
          <div className="hud-pointer-hint font-mono">
            Click to lock aim · [TAB] Inventory · [E] Loot
          </div>
        )}
      </div>

      {/* Top-left Phase Indicator + Toast Notifications */}
      <div className="hud-top-left-stack">
        <div className="hud-phase-card tactical-panel tactical-clip-sm">
          <div className="hud-phase-title font-display">
            PROJECT: <span className="hud-accent">LAST ZONE</span>
          </div>
          <div className="hud-phase-sub font-mono">
            {match.active ? `BATTLE ROYALE // ${match.totalSurvivors} OPERATIVES` : 'PHASE 4 // BATTLE ROYALE'}
          </div>
        </div>

        {/* Toast Pickup & Healing Notifications */}
        <div className="toast-stack">
          {notifications.map((n) => (
            <div
              key={n.id}
              className="toast-item tactical-panel tactical-clip-sm font-mono"
              style={{ borderLeftColor: RARITY_META[n.rarity].color }}
            >
              <span className="toast-title" style={{ color: n.kind === 'warn' ? '#ff946b' : '#e8eae6' }}>
                {n.title}
              </span>
              {n.detail && <span className="toast-detail">{n.detail}</span>}
            </div>
          ))}
        </div>
      </div>

      {/* Top-right Combat Score, Telemetry, FPS & Live Kill Feed */}
      <div className="hud-top-right-stack">
        <div className="hud-telemetry-bar tactical-panel tactical-clip-sm font-mono">
          <span className="hud-stat">
            <Target size={12} color="#d94141" />
            <span>{combat.targetsEliminated}</span>
          </span>
          <span className="hud-stat hud-divider">
            <Crosshair size={12} color="#c2b294" />
            <span>{combat.shotsHit}/{combat.shotsFired}</span>
          </span>
          <span className="hud-divider">
            <span className="hud-dim">XYZ </span>
            {Math.round(hud.x)}/{Math.round(hud.y)}/{Math.round(hud.z)}
          </span>
          {showFps && <span className="hud-fps">{fps} FPS</span>}
        </div>

        {match.killFeed.length > 0 && (
          <div className="killfeed-stack font-mono">
            {match.killFeed.map((kf) => (
              <div
                key={kf.id}
                className={`kill-feed-item killfeed-row tactical-panel ${kf.isPlayerInvolved ? 'player' : ''}`}
              >
                <span className="kf-killer">{kf.killer}</span>
                <span className="kf-wpn">[{kf.weapon}{kf.headshot ? ' ★' : ''}]</span>
                <span className="kf-victim">{kf.victim}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Bottom-left Quick-Use Supplies + Health / Armor / Stamina Card */}
      <div className="hud-status-wrap">
        <div className="quick-bar font-mono">
          {QUICK_ITEMS.map((id) => {
            const count = inv.items[id] ?? 0;
            const def = STACK_ITEMS[id];
            return (
              <button
                key={id}
                type="button"
                className={`quick-slot tactical-panel ${count <= 0 ? 'empty' : ''}`}
                title={`${def.name} [${def.hotkey}]`}
                onClick={() => enqueue({ type: 'use_item', itemId: id })}
              >
                <span className="quick-key">{def.hotkey}</span>
                {quickIcon(id)}
                <span className="quick-qty">{count}</span>
              </button>
            );
          })}
          <button
            type="button"
            className="quick-slot quick-bag tactical-panel"
            title="Open Inventory [Tab]"
            onClick={openInventory}
          >
            <Backpack size={13} color="#c2b294" />
            <span>{inv.used}/{inv.capacity}</span>
          </button>
        </div>

        <div className="tactical-panel tactical-clip hud-status-card">
          <div className="hud-status-top font-mono">
            <div className="hud-status-badges">
              <span className="hud-state-pill" style={{ color: statusColor }}>
                {moveLabel}
              </span>
              <span className="hud-muted">{stanceLabel}</span>
              {combat.aiming && <span className="hud-ads-pill">ADS</span>}
              {inv.staminaBoostRemaining > 0 && (
                <span className="hud-boost-pill">BOOST {Math.ceil(inv.staminaBoostRemaining)}s</span>
              )}
              {hud.inWater && (
                <span className="hud-wade">
                  <Waves size={12} /> WADE
                </span>
              )}
            </div>
            <div className="hud-speed">
              {hud.speed.toFixed(1)} <span className="hud-dim">m/s</span>
            </div>
          </div>

          <div className="hud-bar-row">
            <Shield size={13} color="#7eaec4" />
            <div className="hud-bar-track">
              <div className="hud-bar-fill" style={{ width: `${armPct}%`, background: '#5b8ea8' }} />
            </div>
            <span className="hud-bar-num font-mono" style={{ color: '#9eb6c2' }}>
              {hud.armor}/{inv.maxArmor}
            </span>
          </div>

          <div className="hud-bar-row">
            <Heart size={13} color="#b83232" />
            <div className="hud-bar-track hud-bar-track-lg">
              <div
                className="hud-bar-fill"
                style={{
                  width: `${hpPct}%`,
                  background: hpPct < 30 ? 'linear-gradient(90deg, #992828 0%, #d94141 100%)' : 'linear-gradient(90deg, #5d6a43 0%, #8a9966 100%)',
                }}
              />
            </div>
            <span className="hud-bar-num hud-bar-num-lg font-mono">{hud.health}</span>
          </div>

          <div className="hud-bar-row">
            <Zap size={13} color="#c2b294" />
            <div className="hud-bar-track">
              <div className="hud-bar-fill" style={{ width: `${stamPct}%`, background: '#c2b294' }} />
            </div>
            <span className="hud-bar-num font-mono">{Math.round(hud.stamina)}</span>
          </div>

          <div className="hud-status-foot font-mono">
            <span>SURFACE: {hud.surface}</span>
            <span>{hud.walkToggle ? 'WALK LOCK ON' : hud.crouchToggle ? 'CROUCH LOCK ON' : '[TAB] BAG'}</span>
          </div>
        </div>
      </div>

      {/* Weapon & Ammunition Card */}
      <div className="hud-weapon-wrap">
        <div className="tactical-panel tactical-clip hud-weapon-card">
          <div className="weapon-slots-row font-mono">
            {([0, 1, 2] as const).map((slotIdx) => {
              const sObj = combat.slots[slotIdx];
              const isAct = combat.activeSlot === slotIdx;
              const def = sObj ? WEAPONS[sObj.weaponId] : null;
              return (
                <button
                  key={slotIdx}
                  type="button"
                  className={`weapon-slot-btn ${isAct ? 'active' : ''} ${!def ? 'empty' : ''}`}
                  onClick={() => def && requestSlotSwitch(slotIdx)}
                >
                  <span className="slot-num">{slotIdx + 1}</span>
                  <span className="slot-code">{def ? def.code : 'EMPTY'}</span>
                </button>
              );
            })}
          </div>

          <div className="weapon-head">
            <div>
              <div className="weapon-cat font-mono">
                {CATEGORY_TAGS[activeWeapon.category] ?? activeWeapon.category.toUpperCase()} // {activeWeapon.code}
              </div>
              <div className="weapon-name font-display">{activeWeapon.name}</div>
            </div>
            <div className="weapon-ammo font-mono">
              <span className={`ammo-mag ${emptyAmmo ? 'empty' : lowAmmo ? 'low' : ''}`}>
                {activeSlotObj.ammoInMag}
              </span>
              <span className="ammo-sep">/</span>
              <span className="ammo-res">{reserve}</span>
            </div>
          </div>

          {combat.reloading ? (
            <div className="reload-bar-wrap">
              <div className="reload-bar-track">
                <div className="reload-bar-fill" style={{ width: `${Math.round(combat.reloadProgress * 100)}%` }} />
              </div>
              <span className="reload-label font-mono">RELOADING</span>
            </div>
          ) : combat.switching ? (
            <div className="reload-label font-mono" style={{ color: '#c2b294' }}>
              SWITCHING WEAPON...
            </div>
          ) : (
            <div className="weapon-foot font-mono">
              <span>{AMMO_LABELS[activeWeapon.ammoType]}</span>
              <span>
                {emptyAmmo ? (
                  <strong className="ammo-warn">[R] RELOAD</strong>
                ) : activeWeapon.automatic ? (
                  'AUTO'
                ) : (
                  'SEMI'
                )}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Bottom-center Compact Controls Strip */}
      <div className="hud-controls tactical-panel tactical-clip-sm font-mono">
        <span><kbd>LMB</kbd> Fire</span>
        <span><kbd>RMB</kbd> Aim</span>
        <span><kbd>R</kbd> Reload</span>
        <span><kbd>E</kbd> Loot</span>
        <span><kbd>TAB</kbd> Bag</span>
        <span><kbd>4-9</kbd> Use</span>
      </div>

      <MiniMap />
    </div>
  );
};
