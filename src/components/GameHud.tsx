import React, { useEffect, useRef } from 'react';
import { Compass, Heart, Shield, Waves, Zap } from 'lucide-react';
import {
  COMPOUNDS,
  ISLAND_RADIUS,
  ROAD_SEGMENTS,
  getRiverCenterZ,
  getRiverHalfWidth,
  getTerrainHeight,
} from '../data/islandLayout';
import { getWorldData } from '../game/worldData';
import { playerTelemetry, useGameStore } from '../store/gameStore';

const MAP_SIZE = 186;

/** Pre-render static IRON ISLE terrain base layer once into an offscreen canvas */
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

  // Roads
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

  // Bridges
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

  // Compound footprints & subtle labels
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
    const shortName = c.name.split(' ')[0];
    ctx.fillText(shortName, cx, cy + 3);
  });

  // Subtle tactical grid overlay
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

        const px = ((playerTelemetry.x - worldMin) / span) * MAP_SIZE;
        const py = ((playerTelemetry.z - worldMin) / span) * MAP_SIZE;
        const headingAngle = Math.atan2(-Math.cos(playerTelemetry.yaw), -Math.sin(playerTelemetry.yaw));

        // Camera FOV cone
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

        // Player chevron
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

  return (
    <div className="hud-minimap-wrap">
      <div className="tactical-panel tactical-clip hud-minimap-card">
        <div className="hud-minimap-header font-mono">
          <span className="hud-accent">{sectorCode}</span>
          <span className="hud-muted">{sectorName}</span>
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
  const fps = useGameStore((s) => s.fps);
  const showFps = useGameStore((s) => s.settings.showFps);
  const mode = useGameStore((s) => s.mode);
  const pointerLocked = useGameStore((s) => s.pointerLocked);

  if (mode !== 'playing') return null;

  const rawDeg = ((-hud.yaw * 180) / Math.PI) % 360;
  const bearing = Math.round((rawDeg + 360) % 360);
  const cardinal = getCardinal(bearing);

  const hpPct = Math.max(0, Math.min(100, (hud.health / hud.maxHealth) * 100));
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

  return (
    <div className="hud-root">
      {/* Subtle tactical edge vignette */}
      <div
        className="hud-vignette"
        style={{
          background:
            hud.moveState === 'sprinting'
              ? 'radial-gradient(circle at center, transparent 60%, rgba(8,10,9,0.46) 100%)'
              : 'radial-gradient(circle at center, transparent 68%, rgba(8,10,9,0.28) 100%)',
        }}
      />

      {/* Minimal center aim dot */}
      <div className="hud-reticle" />

      {/* Top-center Compass Bar */}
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
        {!pointerLocked && (
          <div className="hud-pointer-hint font-mono">
            Click viewport for mouse look · Drag also works
          </div>
        )}
      </div>

      {/* Top-left Phase Indicator */}
      <div className="hud-phase tactical-panel tactical-clip-sm">
        <div className="hud-phase-title font-display">
          PROJECT: <span className="hud-accent">LAST ZONE</span>
        </div>
        <div className="hud-phase-sub font-mono">PHASE 1 // RECON &amp; MOVEMENT</div>
      </div>

      {/* Top-right Telemetry & FPS */}
      <div className="hud-telemetry tactical-panel tactical-clip-sm font-mono">
        <span>
          <span className="hud-dim">XYZ </span>
          {Math.round(hud.x)} / {Math.round(hud.y)} / {Math.round(hud.z)}
        </span>
        {showFps && <span className="hud-fps">{fps} FPS</span>}
      </div>

      {/* Bottom-left Health, Armor, Stamina & Player Status */}
      <div className="hud-status-wrap">
        <div className="tactical-panel tactical-clip hud-status-card">
          <div className="hud-status-top font-mono">
            <div className="hud-status-badges">
              <span className="hud-state-pill" style={{ color: statusColor }}>
                {moveLabel}
              </span>
              <span className="hud-muted">{stanceLabel}</span>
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
              <div
                className="hud-bar-fill"
                style={{ width: `${Math.min(100, hud.armor)}%`, background: '#5b8ea8' }}
              />
            </div>
            <span className="hud-bar-num font-mono" style={{ color: '#9eb6c2' }}>
              {hud.armor}
            </span>
          </div>

          <div className="hud-bar-row">
            <Heart size={13} color="#b83232" />
            <div className="hud-bar-track hud-bar-track-lg">
              <div
                className="hud-bar-fill"
                style={{
                  width: `${hpPct}%`,
                  background: 'linear-gradient(90deg, #5d6a43 0%, #8a9966 100%)',
                }}
              />
            </div>
            <span className="hud-bar-num hud-bar-num-lg font-mono">{hud.health}</span>
          </div>

          <div className="hud-bar-row">
            <Zap size={13} color="#c2b294" />
            <div className="hud-bar-track">
              <div
                className="hud-bar-fill"
                style={{ width: `${stamPct}%`, background: '#c2b294' }}
              />
            </div>
            <span className="hud-bar-num font-mono">{Math.round(hud.stamina)}</span>
          </div>

          <div className="hud-status-foot font-mono">
            <span>SURFACE: {hud.surface}</span>
            <span>
              {hud.walkToggle ? 'WALK LOCK ON' : hud.crouchToggle ? 'CROUCH LOCK ON' : 'WARDEN RIG'}
            </span>
          </div>
        </div>
      </div>

      {/* Bottom-center Compact Controls Strip */}
      <div className="hud-controls tactical-panel tactical-clip-sm font-mono">
        <span><kbd>WASD</kbd> Move</span>
        <span><kbd>SHIFT</kbd> Sprint</span>
        <span><kbd>CTRL/C</kbd> Crouch</span>
        <span><kbd>ALT</kbd> Walk</span>
        <span><kbd>SPACE</kbd> Jump</span>
        <span><kbd>ESC</kbd> Pause</span>
      </div>

      {/* Bottom-right Live Mini-Map */}
      <MiniMap />
    </div>
  );
};
