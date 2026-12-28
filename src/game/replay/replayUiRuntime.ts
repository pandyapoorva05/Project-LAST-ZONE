import { ReplayCameraMode, ReplayEvent, ReplaySpeed } from './replayTypes';

/**
 * Lightweight shared mutable bridge between ReplayWorld (60Hz Three.js loop)
 * and ReplayHud (throttled ~12Hz React UI), avoiding React re-renders every frame.
 */
export const replayUiRuntime = {
  cameraMode: 'player' as ReplayCameraMode,
  followTarget: 'player' as 'player' | number,
  freeCamSpeed: 1.0,
  currentTime: 0,
  durationSec: 0,
  playing: true,
  speed: 1 as ReplaySpeed,
  aliveCount: 0,
  playerHealth: 100,
  playerArmor: 0,
  playerWeaponCode: 'AR-PX',
  playerAmmo: 0,
  playerAiming: false,
  zonePhase: 1,
  zoneShrinking: false,
  recentEvents: [] as ReplayEvent[],
  audioEnabled: true,
  resetFreeCamRequested: false,
};
