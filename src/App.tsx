import React, { Component, ErrorInfo, ReactNode } from 'react';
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
  const fov = useGameStore((s) => s.settings.fov);

  return (
    <div className="app-viewport">
      <SceneErrorBoundary>
        <Canvas
          shadows={shadowsEnabled ? 'soft' : false}
          dpr={[1, 1.75]}
          camera={{ fov, near: 0.15, far: 620, position: [2, 6.8, 39] }}
          gl={{
            antialias: true,
            powerPreference: 'high-performance',
            toneMapping: THREE.ACESFilmicToneMapping,
            toneMappingExposure: 1.02,
          }}
          onCreated={({ gl }) => {
            gl.domElement.addEventListener('webglcontextlost', (e) => {
              e.preventDefault();
            });
          }}
        >
          <IronIsleWorld />
          <CombatWorld />
          <BattleRoyaleWorld />
          <PlayerController />
        </Canvas>
      </SceneErrorBoundary>

      <GameHud />
      <InventoryPanel />
      <OverlayMenus />
      <MatchResultsOverlay />
    </div>
  );
}

export default App;
