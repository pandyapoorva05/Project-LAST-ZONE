import React, { Component, ErrorInfo, ReactNode, useEffect, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import * as THREE from 'three';
import { BattleRoyaleWorld } from './components/BattleRoyaleWorld';
import { CombatWorld } from './components/CombatWorld';
import { GameHud } from './components/GameHud';
import { InventoryPanel } from './components/InventoryPanel';
import { IronIsleWorld } from './components/IronIsleWorld';
import { MatchResultsOverlay } from './components/MatchResultsOverlay';
import { OverlayMenus } from './components/OverlayMenus';
import { PlayerController } from './components/PlayerController';
import { ReplayHud } from './components/ReplayHud';
import { ReplayWorld } from './components/ReplayWorld';
import { useGameStore } from './store/gameStore';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class SceneErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error.message || 'WebGL rendering error' };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('PROJECT: LAST ZONE Scene Error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="error-fallback">
          <div className="tactical-panel tactical-clip error-card">
            <h2 className="font-display">RENDERER ERROR</h2>
            <p>{this.state.message}</p>
            <button
              type="button"
              className="btn-deploy tactical-clip-sm"
              style={{ padding: '10px 20px', marginTop: 14 }}
              onClick={() => window.location.reload()}
            >
              Reload Session
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export function App() {
  const shadowsEnabled = useGameStore((s) => s.settings.shadowsEnabled);
  const quality = useGameStore((s) => s.settings.graphicsQuality);
  const fov = useGameStore((s) => s.settings.fov);
  const mode = useGameStore((s) => s.mode);

  const [sceneReady, setSceneReady] = useState(false);
  const [hideLoader, setHideLoader] = useState(false);
  const [contextLost, setContextLost] = useState(false);

  const maxDpr = quality === 'low' ? 1.0 : quality === 'medium' ? 1.25 : 1.65;

  useEffect(() => {
    if (!sceneReady) return;
    const timer = window.setTimeout(() => setHideLoader(true), 420);
    return () => window.clearTimeout(timer);
  }, [sceneReady]);

  return (
    <div className="app-viewport">
      <SceneErrorBoundary>
        <Canvas
          shadows={shadowsEnabled ? 'soft' : false}
          dpr={[1, maxDpr]}
          camera={{ fov, near: 0.15, far: 620, position: [2, 6.8, 39] }}
          gl={{
            antialias: quality !== 'low',
            powerPreference: 'high-performance',
            toneMapping: THREE.ACESFilmicToneMapping,
            toneMappingExposure: 1.02,
          }}
          onCreated={({ gl }) => {
            gl.domElement.addEventListener('webglcontextlost', (e) => {
              e.preventDefault();
              setContextLost(true);
            });
            gl.domElement.addEventListener('webglcontextrestored', () => {
              setContextLost(false);
            });
            window.requestAnimationFrame(() => setSceneReady(true));
          }}
        >
          <IronIsleWorld />
          <CombatWorld />
          <BattleRoyaleWorld />
          <PlayerController />
          {mode === 'replay' && <ReplayWorld />}
        </Canvas>
      </SceneErrorBoundary>

      <GameHud />
      <InventoryPanel />
      <OverlayMenus />
      <MatchResultsOverlay />
      <ReplayHud />

      {/* WebGL Context Loss Recovery Banner */}
      {contextLost && (
        <div className="boot-loader">
          <div className="tactical-panel tactical-clip error-card" style={{ textAlign: 'center' }}>
            <h2 className="font-display">GRAPHICS CONTEXT LOST</h2>
            <p className="font-mono" style={{ fontSize: 12, color: '#a4aaa3' }}>
              GPU context was interrupted. Attempting automatic recovery...
            </p>
            <button
              type="button"
              className="btn-deploy tactical-clip-sm"
              style={{ padding: '10px 20px', marginTop: 12 }}
              onClick={() => window.location.reload()}
            >
              Reload Session
            </button>
          </div>
        </div>
      )}

      {/* Tactical Boot Loading Screen (smooth fade once 3D world initializes) */}
      {!hideLoader && (
        <div className={`boot-loader ${sceneReady ? 'fade-out' : ''}`}>
          <div className="boot-card">
            <div className="boot-kicker font-mono">INITIALIZING IRON ISLE</div>
            <h1 className="boot-title font-display">
              PROJECT: <span>LAST ZONE</span>
            </h1>
            <div className="boot-track">
              <div className={`boot-fill ${sceneReady ? 'complete' : ''}`} />
            </div>
            <div className="boot-sub font-mono">
              {sceneReady ? 'SYSTEMS ONLINE' : 'BUILDING TERRAIN, STRUCTURES & SHADERS...'}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
