import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { OPERATIVE_SKINS, WEAPON_SKINS, WEAPONS } from '../data/catalog';
import { audioEngine } from '../game/audio';
import {
  CharacterRig,
  createOperativeRig,
  updateOperativeAnimation,
} from '../game/characterModel';
import { resolveCameraCollision } from '../game/physics';
import { AccessoryId } from '../game/progression';
import { ReplayEvent } from '../game/replay/replayTypes';
import { replayUiRuntime } from '../game/replay/replayUiRuntime';
import { getWorldData } from '../game/worldData';
import { replayManager, useGameStore } from '../store/gameStore';
import { WeaponId } from '../types/game';

interface ReplayTracer {
  id: number;
  sx: number;
  sy: number;
  sz: number;
  ex: number;
  ey: number;
  ez: number;
  color: string;
  bornAt: number;
}

interface ReplayImpact {
  id: number;
  x: number;
  y: number;
  z: number;
  bornAt: number;
}

const MAX_REPLAY_TRACERS = 32;
const MAX_REPLAY_IMPACTS = 28;

export const ReplayWorld: React.FC = () => {
  const activeReplay = useGameStore((s) => s.activeReplay);
  const { camera, gl } = useThree();
  const world = useMemo(() => getWorldData(), []);

  const playerRigRef = useRef<CharacterRig | null>(null);
  const botRigsRef = useRef<Array<{ rig: CharacterRig; lastWeaponId: WeaponId }>>([]);
  const zoneMeshRef = useRef<THREE.Mesh>(null);
  const tracerGroupRef = useRef<THREE.Group>(null);
  const impactGroupRef = useRef<THREE.Group>(null);

  const tracersRef = useRef<ReplayTracer[]>([]);
  const impactsRef = useRef<ReplayImpact[]>([]);
  const vfxIdRef = useRef(1);
  const lastPlayerWeaponRef = useRef<WeaponId>('k14_ar');

  // Free & Follow camera internal state
  const camCtrlRef = useRef({
    freePos: new THREE.Vector3(0, 14, 48),
    freeYaw: 0,
    freePitch: -0.22,
    followYaw: 0,
    followPitch: -0.28,
    dragging: false,
    lastX: 0,
    lastY: 0,
    smoothPos: new THREE.Vector3(0, 12, 46),
    smoothLook: new THREE.Vector3(0, 2, 30),
    initialized: false,
    keys: new Set<string>(),
  });

  // Shared pooled geometries/materials for replay VFX (disposed on unmount)
  const sharedVfx = useMemo(
    () => ({
      tracerGeo: new THREE.CylinderGeometry(0.018, 0.018, 1, 5, 1, true),
      impactGeo: new THREE.SphereGeometry(0.16, 8, 6),
      up: new THREE.Vector3(0, 1, 0),
      zoneMat: new THREE.ShaderMaterial({
        transparent: true,
        side: THREE.DoubleSide,
        depthWrite: false,
        uniforms: {
          uTime: { value: 0 },
          uColor: { value: new THREE.Color('#c83e32') },
          uRim: { value: new THREE.Color('#e8b26a') },
        },
        vertexShader: `
          varying vec2 vUv;
          varying vec3 vWorldPos;
          void main() {
            vUv = uv;
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorldPos = wp.xyz;
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: `
          uniform float uTime;
          uniform vec3 uColor;
          uniform vec3 uRim;
          varying vec2 vUv;
          varying vec3 vWorldPos;
          void main() {
            float scan = sin(vWorldPos.y * 1.4 - uTime * 3.2) * 0.5 + 0.5;
            float groundGlow = 1.0 - smoothstep(0.0, 0.22, vUv.y);
            float fadeTop = 1.0 - smoothstep(0.65, 1.0, vUv.y);
            vec3 col = mix(uColor, uRim, groundGlow * 0.6 + scan * 0.14);
            float alpha = (0.14 + scan * 0.07 + groundGlow * 0.26) * fadeTop;
            gl_FragColor = vec4(col, alpha);
          }
        `,
      }),
    }),
    [],
  );

  // Build temporary player + bot rigs cleanly when replay changes, dispose on unmount
  useEffect(() => {
    if (!activeReplay) return;

    const pSkin =
      OPERATIVE_SKINS.find((s) => s.id === activeReplay.metadata.playerSkinId) ?? OPERATIVE_SKINS[0];
    const pWepSkin =
      WEAPON_SKINS.find((s) => s.id === activeReplay.metadata.playerWeaponSkinId) ?? WEAPON_SKINS[0];
    const pRig = createOperativeRig(pSkin);
    pRig.equipWeapon(activeReplay.initialState.player.weaponId);
    pRig.applyWeaponSkin(pWepSkin);
    pRig.applyAccessory((activeReplay.metadata.playerAccessoryId || 'none') as AccessoryId);
    lastPlayerWeaponRef.current = activeReplay.initialState.player.weaponId;
    playerRigRef.current = pRig;

    const builtBots = activeReplay.roster.map((entry) => {
      const bSkin = OPERATIVE_SKINS.find((s) => s.id === entry.skinId) ?? OPERATIVE_SKINS[0];
      const bRig = createOperativeRig(bSkin);
      bRig.equipWeapon('k14_ar');
      return { rig: bRig, lastWeaponId: 'k14_ar' as WeaponId };
    });
    botRigsRef.current = builtBots;

    // Reset replay UI defaults
    replayUiRuntime.cameraMode = 'player';
    replayUiRuntime.followTarget = 'player';
    replayUiRuntime.durationSec = activeReplay.metadata.durationSec;
    replayUiRuntime.resetFreeCamRequested = true;
    camCtrlRef.current.initialized = false;
    tracersRef.current = [];
    impactsRef.current = [];

    // Wire event-driven VFX + optional SFX playback
    const onReplayEvent = (ev: ReplayEvent) => {
      const nowMs = performance.now();
      if (ev.type === 'shot' && ev.sx !== undefined && ev.ex !== undefined) {
        tracersRef.current.push({
          id: vfxIdRef.current++,
          sx: ev.sx,
          sy: ev.sy ?? 1.5,
          sz: ev.sz ?? 0,
          ex: ev.ex,
          ey: ev.ey ?? 1.5,
          ez: ev.ez ?? 0,
          color: ev.color ?? '#f5c77e',
          bornAt: nowMs,
        });
        if (tracersRef.current.length > MAX_REPLAY_TRACERS) {
          tracersRef.current.splice(0, tracersRef.current.length - MAX_REPLAY_TRACERS);
        }
        if (ev.ix !== undefined) {
          impactsRef.current.push({
            id: vfxIdRef.current++,
            x: ev.ix,
            y: ev.iy ?? 1.0,
            z: ev.iz ?? 0,
            bornAt: nowMs,
          });
          if (impactsRef.current.length > MAX_REPLAY_IMPACTS) {
            impactsRef.current.splice(0, impactsRef.current.length - MAX_REPLAY_IMPACTS);
          }
        }
        if (replayUiRuntime.audioEnabled && ev.weaponId) {
          const dist = Math.hypot(ev.sx - camera.position.x, ev.sz! - camera.position.z);
          if (dist < 140) {
            audioEngine.playGunshot(WEAPONS[ev.weaponId].category, dist);
          }
        }
      } else if (ev.type === 'elimination' && replayUiRuntime.audioEnabled) {
        audioEngine.playHitMarker(Boolean(ev.headshot), true);
      } else if (ev.type === 'healing' && replayUiRuntime.audioEnabled) {
        audioEngine.playHeal();
      } else if (ev.type === 'reload' && replayUiRuntime.audioEnabled) {
        audioEngine.playReload();
      }
    };
    replayManager.player.setEventListener(onReplayEvent);

    return () => {
      replayManager.player.setEventListener(null);
      pRig.dispose();
      playerRigRef.current = null;
      for (const b of builtBots) b.rig.dispose();
      botRigsRef.current = [];
      tracersRef.current = [];
      impactsRef.current = [];
    };
  }, [activeReplay, camera]);

  // Dispose shared geometries/materials on full unmount
  useEffect(() => {
    return () => {
      sharedVfx.tracerGeo.dispose();
      sharedVfx.impactGeo.dispose();
      sharedVfx.zoneMat.dispose();
    };
  }, [sharedVfx]);

  // Free / Follow Camera input listeners (scoped cleanly to ReplayWorld)
  useEffect(() => {
    const dom = gl.domElement;
    const ctrl = camCtrlRef.current;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if (e.code === 'Space') {
        if (replayUiRuntime.cameraMode !== 'free') {
          e.preventDefault();
          replayManager.player.togglePlayPause();
        }
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        replayManager.player.seekRelative(5);
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        replayManager.player.seekRelative(-5);
      } else if (e.code === 'Digit1') {
        replayUiRuntime.cameraMode = 'player';
      } else if (e.code === 'Digit2') {
        replayUiRuntime.cameraMode = 'first_person';
      } else if (e.code === 'Digit3') {
        replayUiRuntime.cameraMode = 'free';
        replayUiRuntime.resetFreeCamRequested = true;
      } else if (e.code === 'Digit4') {
        replayUiRuntime.cameraMode = 'follow';
      } else if (e.code === 'Digit5') {
        replayUiRuntime.cameraMode = 'aerial';
      }
      ctrl.keys.add(e.code);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      ctrl.keys.delete(e.code);
    };
    const onPointerDown = (e: MouseEvent) => {
      if (e.button === 0 || e.button === 2) {
        ctrl.dragging = true;
        ctrl.lastX = e.clientX;
        ctrl.lastY = e.clientY;
      }
    };
    const onPointerMove = (e: MouseEvent) => {
      if (!ctrl.dragging) return;
      const dx = e.clientX - ctrl.lastX;
      const dy = e.clientY - ctrl.lastY;
      ctrl.lastX = e.clientX;
      ctrl.lastY = e.clientY;
      if (replayUiRuntime.cameraMode === 'free') {
        ctrl.freeYaw -= dx * 0.0045;
        ctrl.freePitch = Math.max(-1.35, Math.min(1.25, ctrl.freePitch - dy * 0.0045));
      } else if (replayUiRuntime.cameraMode === 'follow') {
        ctrl.followYaw -= dx * 0.005;
        ctrl.followPitch = Math.max(-1.05, Math.min(0.4, ctrl.followPitch - dy * 0.004));
      }
    };
    const onPointerUp = () => {
      ctrl.dragging = false;
    };
    const onContextMenu = (e: MouseEvent) => e.preventDefault();

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    dom.addEventListener('mousedown', onPointerDown);
    window.addEventListener('mousemove', onPointerMove);
    window.addEventListener('mouseup', onPointerUp);
    dom.addEventListener('contextmenu', onContextMenu);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      dom.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('mousemove', onPointerMove);
      window.removeEventListener('mouseup', onPointerUp);
      dom.removeEventListener('contextmenu', onContextMenu);
      ctrl.keys.clear();
    };
  }, [gl]);

  // Scratch vectors to prevent GC churn inside useFrame
  const sTmp = useMemo(() => new THREE.Vector3(), []);
  const eTmp = useMemo(() => new THREE.Vector3(), []);
  const dTmp = useMemo(() => new THREE.Vector3(), []);
  const qTmp = useMemo(() => new THREE.Quaternion(), []);
  const fwdTmp = useMemo(() => new THREE.Vector3(), []);
  const rightTmp = useMemo(() => new THREE.Vector3(), []);

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const state = replayManager.player.step(dt);
    if (!state || !activeReplay) return;

    sharedVfx.zoneMat.uniforms.uTime.value += dt;

    // 1. Update reconstructed player operative rig
    const p = state.player;
    const pRig = playerRigRef.current;
    if (pRig) {
      const showPlayerMesh = p.alive && replayUiRuntime.cameraMode !== 'first_person';
      pRig.root.visible = showPlayerMesh;
      pRig.root.position.set(p.x, p.y, p.z);
      pRig.root.rotation.y = p.charYaw;

      if (lastPlayerWeaponRef.current !== p.weaponId) {
        pRig.equipWeapon(p.weaponId);
        lastPlayerWeaponRef.current = p.weaponId;
      }

      if (showPlayerMesh) {
        updateOperativeAnimation(pRig, {
          dt,
          speed: p.speed,
          moveState: p.moveState,
          crouching: p.crouching,
          grounded: p.grounded,
          vy: p.vy,
          landImpactSpeed: 0,
          forwardSign: 1,
          aiming: p.aiming,
          aimPitch: p.pitch,
          reloading: p.reloading,
          reloadProgress: p.reloading ? 0.5 : 0,
          switching: false,
          switchProgress: 0,
        });
      }
    }

    // 2. Update reconstructed AI bot rigs (strictly from recorded state — zero AI simulation!)
    const botRigs = botRigsRef.current;
    for (let k = 0; k < botRigs.length; k++) {
      botRigs[k].rig.root.visible = false;
    }
    for (let i = 0; i < state.bots.length; i++) {
      const b = state.bots[i];
      const entry = botRigs[b.i];
      if (!entry) continue;
      entry.rig.root.visible = b.alive;
      if (!b.alive) continue;

      entry.rig.root.position.set(b.x, b.y, b.z);
      entry.rig.root.rotation.y = b.yaw;
      if (entry.lastWeaponId !== b.weaponId) {
        entry.rig.equipWeapon(b.weaponId);
        entry.lastWeaponId = b.weaponId;
      }
      const bMove = b.speed > 5.4 ? 'sprinting' : b.speed > 2.8 ? 'running' : b.speed > 0.3 ? 'walking' : 'idle';
      updateOperativeAnimation(entry.rig, {
        dt,
        speed: b.speed,
        moveState: bMove,
        crouching: false,
        grounded: true,
        vy: 0,
        landImpactSpeed: 0,
        forwardSign: 1,
        aiming: b.fsm === 'engage',
        aimPitch: 0,
      });
      entry.rig.materials.vest.emissive.set(b.hitFlash > 0 ? '#d96b38' : '#000000');
      entry.rig.materials.vest.emissiveIntensity = b.hitFlash * 1.4;
    }

    // 3. Reconstruct shrinking Safe Zone containment wall
    if (zoneMeshRef.current) {
      zoneMeshRef.current.visible = state.zone.r > 0.2;
      zoneMeshRef.current.position.set(state.zone.cx, 34, state.zone.cz);
      zoneMeshRef.current.scale.set(state.zone.r, 1, state.zone.r);
    }

    // 4. Prune & animate transient tracers & impacts directly on pooled groups
    const nowMs = performance.now();
    tracersRef.current = tracersRef.current.filter((tr) => nowMs - tr.bornAt < 180);
    impactsRef.current = impactsRef.current.filter((im) => nowMs - im.bornAt < 340);

    if (tracerGroupRef.current) {
      const children = tracerGroupRef.current.children as THREE.Mesh[];
      for (let i = 0; i < children.length; i++) {
        const mesh = children[i];
        const tr = tracersRef.current[i];
        if (!tr) {
          mesh.visible = false;
          continue;
        }
        mesh.visible = true;
        sTmp.set(tr.sx, tr.sy, tr.sz);
        eTmp.set(tr.ex, tr.ey, tr.ez);
        dTmp.subVectors(eTmp, sTmp);
        const len = Math.max(0.1, dTmp.length());
        mesh.position.set((tr.sx + tr.ex) * 0.5, (tr.sy + tr.ey) * 0.5, (tr.sz + tr.ez) * 0.5);
        dTmp.divideScalar(len);
        qTmp.setFromUnitVectors(sharedVfx.up, dTmp);
        mesh.quaternion.copy(qTmp);
        mesh.scale.set(1, len, 1);
        const mat = mesh.material as THREE.MeshBasicMaterial;
        mat.color.set(tr.color);
        mat.opacity = Math.max(0, 1 - (nowMs - tr.bornAt) / 180) * 0.9;
      }
    }

    if (impactGroupRef.current) {
      const children = impactGroupRef.current.children as THREE.Mesh[];
      for (let i = 0; i < children.length; i++) {
        const mesh = children[i];
        const im = impactsRef.current[i];
        if (!im) {
          mesh.visible = false;
          continue;
        }
        mesh.visible = true;
        const age = Math.min(1, (nowMs - im.bornAt) / 340);
        mesh.position.set(im.x, im.y, im.z);
        mesh.scale.setScalar(0.3 + age * 1.1);
        (mesh.material as THREE.MeshBasicMaterial).opacity = (1 - age) * 0.85;
      }
    }

    // 5. Camera controller across all 5 genuine modes
    const ctrl = camCtrlRef.current;
    const camMode = replayUiRuntime.cameraMode;
    const pCam = camera as THREE.PerspectiveCamera;
    let targetFov = 62;

    if (replayUiRuntime.resetFreeCamRequested) {
      replayUiRuntime.resetFreeCamRequested = false;
      ctrl.freePos.set(p.x + 8, p.y + 8, p.z + 12);
      ctrl.freeYaw = p.yaw;
      ctrl.freePitch = -0.28;
    }

    if (camMode === 'player') {
      const isDmrScoped = p.aiming && p.weaponId === 'm24_dmr';
      const shoulderH = p.crouching ? 1.18 : 1.56;
      const shoulderR = p.aiming ? (p.crouching ? 0.56 : 0.62) : p.crouching ? 0.42 : 0.48;
      const desiredDist = isDmrScoped ? 1.55 : p.aiming ? 2.38 : p.crouching ? 4.05 : 4.75;
      const rx = Math.cos(p.yaw);
      const rz = -Math.sin(p.yaw);
      const pivX = p.x + rx * shoulderR;
      const pivY = p.y + shoulderH;
      const pivZ = p.z + rz * shoulderR;
      const ldx = -Math.sin(p.yaw) * Math.cos(p.pitch);
      const ldy = Math.sin(p.pitch);
      const ldz = -Math.cos(p.yaw) * Math.cos(p.pitch);
      const [sx, sy, sz] = resolveCameraCollision(
        pivX,
        pivY,
        pivZ,
        pivX - ldx * desiredDist,
        pivY - ldy * desiredDist,
        pivZ - ldz * desiredDist,
        world,
        0.95,
        0.3,
      );
      if (!ctrl.initialized) {
        ctrl.smoothPos.set(sx, sy, sz);
        ctrl.smoothLook.set(pivX + ldx * 18, pivY + ldy * 18, pivZ + ldz * 18);
        ctrl.initialized = true;
      } else {
        const k = 1 - Math.exp(-18 * dt);
        ctrl.smoothPos.lerp(sTmp.set(sx, sy, sz), k);
        ctrl.smoothLook.lerp(eTmp.set(pivX + ldx * 18, pivY + ldy * 18, pivZ + ldz * 18), k);
      }
      camera.position.copy(ctrl.smoothPos);
      camera.lookAt(ctrl.smoothLook);
      targetFov = isDmrScoped ? 28 : p.aiming ? 46 : 62;
    } else if (camMode === 'first_person') {
      const eyeH = p.crouching ? 1.08 : 1.54;
      const ldx = -Math.sin(p.yaw) * Math.cos(p.pitch);
      const ldy = Math.sin(p.pitch);
      const ldz = -Math.cos(p.yaw) * Math.cos(p.pitch);
      camera.position.set(p.x, p.y + eyeH, p.z);
      camera.lookAt(p.x + ldx * 24, p.y + eyeH + ldy * 24, p.z + ldz * 24);
      targetFov = p.aiming ? (p.weaponId === 'm24_dmr' ? 28 : 48) : 68;
    } else if (camMode === 'free') {
      const moveSpeed = 24 * replayUiRuntime.freeCamSpeed * (ctrl.keys.has('ShiftLeft') ? 2.2 : 1.0) * dt;
      fwdTmp.set(
        -Math.sin(ctrl.freeYaw) * Math.cos(ctrl.freePitch),
        Math.sin(ctrl.freePitch),
        -Math.cos(ctrl.freeYaw) * Math.cos(ctrl.freePitch),
      );
      rightTmp.crossVectors(fwdTmp, sharedVfx.up).normalize();
      if (ctrl.keys.has('KeyW')) ctrl.freePos.addScaledVector(fwdTmp, moveSpeed);
      if (ctrl.keys.has('KeyS')) ctrl.freePos.addScaledVector(fwdTmp, -moveSpeed);
      if (ctrl.keys.has('KeyD')) ctrl.freePos.addScaledVector(rightTmp, moveSpeed);
      if (ctrl.keys.has('KeyA')) ctrl.freePos.addScaledVector(rightTmp, -moveSpeed);
      if (ctrl.keys.has('Space') || ctrl.keys.has('KeyE')) ctrl.freePos.y += moveSpeed * 0.8;
      if (ctrl.keys.has('KeyQ') || ctrl.keys.has('KeyC')) ctrl.freePos.y = Math.max(1.2, ctrl.freePos.y - moveSpeed * 0.8);
      camera.position.copy(ctrl.freePos);
      camera.lookAt(ctrl.freePos.x + fwdTmp.x * 20, ctrl.freePos.y + fwdTmp.y * 20, ctrl.freePos.z + fwdTmp.z * 20);
      targetFov = 68;
    } else if (camMode === 'follow') {
      let tx = p.x;
      let ty = p.y;
      let tz = p.z;
      if (typeof replayUiRuntime.followTarget === 'number') {
        const botSnap = state.bots.find((b) => b.i === replayUiRuntime.followTarget);
        if (botSnap) {
          tx = botSnap.x;
          ty = botSnap.y;
          tz = botSnap.z;
        }
      }
      const dist = 6.2;
      const ox = tx - Math.sin(ctrl.followYaw) * Math.cos(ctrl.followPitch) * dist;
      const oy = ty + 2.0 - Math.sin(ctrl.followPitch) * dist;
      const oz = tz - Math.cos(ctrl.followYaw) * Math.cos(ctrl.followPitch) * dist;
      const k = 1 - Math.exp(-10 * dt);
      ctrl.smoothPos.lerp(sTmp.set(ox, Math.max(ty + 1.2, oy), oz), k);
      ctrl.smoothLook.lerp(eTmp.set(tx, ty + 1.3, tz), k);
      camera.position.copy(ctrl.smoothPos);
      camera.lookAt(ctrl.smoothLook);
      targetFov = 62;
    } else if (camMode === 'aerial') {
      const alt = Math.max(55, Math.min(185, state.zone.r * 1.15 + 32));
      const ax = state.zone.cx;
      const az = state.zone.cz + alt * 0.42;
      const k = 1 - Math.exp(-4.5 * dt);
      ctrl.smoothPos.lerp(sTmp.set(ax, alt, az), k);
      ctrl.smoothLook.lerp(eTmp.set(state.zone.cx, 0, state.zone.cz), k);
      camera.position.copy(ctrl.smoothPos);
      camera.lookAt(ctrl.smoothLook);
      targetFov = 62;
    }

    if (pCam.isPerspectiveCamera && Math.abs(pCam.fov - targetFov) > 0.1) {
      pCam.fov += (targetFov - pCam.fov) * (1 - Math.exp(-10 * dt));
      pCam.updateProjectionMatrix();
    }

    // 6. Publish throttled snapshot to ReplayHud runtime bridge (zero React state churn!)
    replayUiRuntime.currentTime = state.t;
    replayUiRuntime.durationSec = state.durationSec;
    replayUiRuntime.playing = state.playing;
    replayUiRuntime.speed = state.speed;
    replayUiRuntime.aliveCount = state.aliveCount;
    replayUiRuntime.playerHealth = p.health;
    replayUiRuntime.playerArmor = p.armor;
    replayUiRuntime.playerWeaponCode = WEAPONS[p.weaponId]?.code ?? p.weaponId;
    replayUiRuntime.playerAmmo = p.ammoInMag;
    replayUiRuntime.playerAiming = p.aiming;
    replayUiRuntime.zonePhase = state.zone.phase;
    replayUiRuntime.zoneShrinking = state.zone.shrinking;
    replayUiRuntime.recentEvents = state.recentEvents;
  });

  if (!activeReplay) return null;

  return (
    <group name="ReplayWorld">
      {playerRigRef.current && <primitive object={playerRigRef.current.root} />}
      {botRigsRef.current.map((b, idx) => (
        <primitive key={`rbot_${idx}`} object={b.rig.root} />
      ))}

      <mesh ref={zoneMeshRef} name="ReplaySafeZone" visible={false}>
        <cylinderGeometry args={[1, 1, 76, 64, 1, true]} />
        <primitive object={sharedVfx.zoneMat} attach="material" />
      </mesh>

      {/* Pre-allocated pooled tracer meshes (zero mount/unmount GC during firefights) */}
      <group ref={tracerGroupRef} name="ReplayTracers">
        {Array.from({ length: MAX_REPLAY_TRACERS }).map((_, idx) => (
          <mesh key={`rt_${idx}`} geometry={sharedVfx.tracerGeo} visible={false}>
            <meshBasicMaterial
              color="#f5c77e"
              transparent
              opacity={0}
              blending={THREE.AdditiveBlending}
              depthWrite={false}
            />
          </mesh>
        ))}
      </group>

      <group ref={impactGroupRef} name="ReplayImpacts">
        {Array.from({ length: MAX_REPLAY_IMPACTS }).map((_, idx) => (
          <mesh key={`ri_${idx}`} geometry={sharedVfx.impactGeo} visible={false}>
            <meshBasicMaterial
              color="#f5c26b"
              transparent
              opacity={0}
              blending={THREE.AdditiveBlending}
              depthWrite={false}
            />
          </mesh>
        ))}
      </group>
    </group>
  );
};
