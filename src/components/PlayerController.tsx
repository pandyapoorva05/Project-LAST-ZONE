import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { OPERATIVE_SKINS } from '../data/catalog';
import { getWalkableHeight } from '../data/islandLayout';
import { audioEngine } from '../game/audio';
import {
  CharacterRig,
  createOperativeRig,
  updateOperativeAnimation,
} from '../game/characterModel';
import {
  PhysicsState,
  getSectorInfo,
  resolveCameraCollision,
  sampleGroundSupport,
  stepPlayerPhysics,
} from '../game/physics';
import { getWorldData } from '../game/worldData';
import { PlayerMoveState, playerTelemetry, useGameStore } from '../store/gameStore';

function wrapAngle(a: number): number {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

function dampAngle(current: number, target: number, lambda: number, dt: number): number {
  const diff = wrapAngle(target - current);
  return current + diff * (1 - Math.exp(-lambda * dt));
}

export const PlayerController: React.FC = () => {
  const { camera, gl } = useThree();
  const world = useMemo(() => getWorldData(), []);
  const selectedSkinId = useGameStore((s) => s.selectedSkinId);

  const skin = useMemo(
    () => OPERATIVE_SKINS.find((s) => s.id === selectedSkinId) ?? OPERATIVE_SKINS[0],
    [selectedSkinId],
  );

  // Build articulated operative character rig once
  const rigRef = useRef<CharacterRig | null>(null);
  if (!rigRef.current) {
    rigRef.current = createOperativeRig(skin);
  }

  // Update colors dynamically whenever operative skin changes
  useEffect(() => {
    rigRef.current?.applySkin(skin);
  }, [skin]);

  // Cleanup GPU resources on unmount
  useEffect(() => {
    return () => {
      rigRef.current?.dispose();
    };
  }, []);

  // Spawn at main South road facing North across the Iron Bridge toward Aegis Base!
  const startZ = 34;
  const startY = sampleGroundSupport(0, startZ, getWalkableHeight(0, startZ) + 0.5, world).height;

  const physicsRef = useRef<PhysicsState>({
    x: 0,
    y: startY,
    z: startZ,
    vx: 0,
    vy: 0,
    vz: 0,
    grounded: true,
    crouching: false,
    coyoteTimer: 0.1,
    jumpBufferTimer: 0,
    inWater: false,
    surface: 'ASPHALT',
    lastLandingSpeed: 0,
  });

  const camStateRef = useRef({
    yaw: 0,
    pitch: -0.14,
    charYaw: 0,
    smoothPos: new THREE.Vector3(0, startY + 2.6, startZ + 5.6),
    smoothLook: new THREE.Vector3(0, startY + 1.5, startZ - 4),
    currentFov: 62,
    stamina: 100,
    sprintExhausted: false,
    titleOrbitAngle: 0.35,
    hudTimer: 0,
    fpsAccum: 0,
    fpsFrames: 0,
  });

  // Keyboard & mouse state refs
  const keysRef = useRef<Set<string>>(new Set());
  const jumpQueuedRef = useRef(false);
  const crouchToggleRef = useRef(false);
  const walkToggleRef = useRef(false);
  const mouseDraggingRef = useRef(false);
  const lastPointerRef = useRef({ x: 0, y: 0 });

  useEffect(() => {
    const dom = gl.domElement;

    const onKeyDown = (e: KeyboardEvent) => {
      const code = e.code;
      const mode = useGameStore.getState().mode;

      // Ignore key input when focused inside form inputs
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLSelectElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }

      if (code === 'Escape') {
        if (mode === 'playing') {
          if (document.pointerLockElement) {
            document.exitPointerLock();
          }
          useGameStore.getState().setMode('paused');
          keysRef.current.clear();
          e.preventDefault();
        } else if (mode === 'paused') {
          useGameStore.getState().setMode('playing');
          dom.requestPointerLock?.();
          e.preventDefault();
        }
        return;
      }

      if (mode !== 'playing') return;

      // Prevent browser scrolling on gameplay keys
      if (
        code === 'Space' ||
        code === 'ArrowUp' ||
        code === 'ArrowDown' ||
        code === 'ArrowLeft' ||
        code === 'ArrowRight' ||
        code === 'AltLeft' ||
        code === 'AltRight'
      ) {
        e.preventDefault();
      }

      if (code === 'Space' && !e.repeat) {
        jumpQueuedRef.current = true;
      }
      if (code === 'KeyC' && !e.repeat) {
        crouchToggleRef.current = !crouchToggleRef.current;
      }
      if (code === 'CapsLock' && !e.repeat) {
        walkToggleRef.current = !walkToggleRef.current;
      }
      keysRef.current.add(code);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.code);
    };

    const onWindowBlur = () => {
      keysRef.current.clear();
      mouseDraggingRef.current = false;
    };

    const applyLookDelta = (dx: number, dy: number) => {
      const { settings, mode } = useGameStore.getState();
      if (mode !== 'playing') return;
      const sens = 0.0022 * settings.mouseSensitivity;
      const inv = settings.invertY ? -1 : 1;
      camStateRef.current.yaw = wrapAngle(camStateRef.current.yaw - dx * sens);
      camStateRef.current.pitch = Math.max(
        -1.15,
        Math.min(0.88, camStateRef.current.pitch - dy * sens * inv),
      );
    };

    const onMouseMove = (e: MouseEvent) => {
      if (document.pointerLockElement === dom) {
        // Guard against occasional giant pointer-lock jump spikes in browsers
        if (Math.abs(e.movementX) > 260 || Math.abs(e.movementY) > 260) return;
        applyLookDelta(e.movementX, e.movementY);
      } else if (mouseDraggingRef.current) {
        const dx = e.clientX - lastPointerRef.current.x;
        const dy = e.clientY - lastPointerRef.current.y;
        lastPointerRef.current = { x: e.clientX, y: e.clientY };
        applyLookDelta(dx, dy);
      }
    };

    const onMouseDown = (e: MouseEvent) => {
      const mode = useGameStore.getState().mode;
      if (mode !== 'playing') return;
      if (e.button === 0 || e.button === 2) {
        mouseDraggingRef.current = true;
        lastPointerRef.current = { x: e.clientX, y: e.clientY };
        // Request pointer lock cleanly if not already locked
        if (document.pointerLockElement !== dom) {
          try {
            const p = dom.requestPointerLock?.() as unknown as Promise<void> | undefined;
            if (p && typeof p.catch === 'function') p.catch(() => {});
          } catch {
            // Fallback drag camera remains active seamlessly
          }
        }
      }
    };

    const onMouseUp = () => {
      mouseDraggingRef.current = false;
    };

    const onContextMenu = (e: MouseEvent) => {
      if (useGameStore.getState().mode === 'playing') e.preventDefault();
    };

    const onPointerLockChange = () => {
      const locked = document.pointerLockElement === dom;
      useGameStore.getState().setPointerLocked(locked);
      if (!locked && useGameStore.getState().mode === 'playing') {
        // Clear stuck keys if pointer lock is exited by browser Esc handling
        keysRef.current.clear();
        useGameStore.getState().setMode('paused');
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onWindowBlur);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    dom.addEventListener('mousedown', onMouseDown);
    dom.addEventListener('contextmenu', onContextMenu);
    document.addEventListener('pointerlockchange', onPointerLockChange);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onWindowBlur);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      dom.removeEventListener('mousedown', onMouseDown);
      dom.removeEventListener('contextmenu', onContextMenu);
      document.removeEventListener('pointerlockchange', onPointerLockChange);
    };
  }, [gl]);

  // Keep audio volume synced with settings
  const masterVolume = useGameStore((s) => s.settings.masterVolume);
  const sfxVolume = useGameStore((s) => s.settings.sfxVolume);
  useEffect(() => {
    audioEngine.setVolumes(masterVolume, sfxVolume);
  }, [masterVolume, sfxVolume]);

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const rig = rigRef.current;
    if (!rig) return;

    const store = useGameStore.getState();
    const { mode, settings } = store;
    const p = physicsRef.current;
    const cam = camStateRef.current;

    // Handle landmark teleport requests from Pause menu
    if (playerTelemetry.teleportRequest) {
      const tp = playerTelemetry.teleportRequest;
      playerTelemetry.teleportRequest = null;
      const supportY = sampleGroundSupport(tp.x, tp.z, getWalkableHeight(tp.x, tp.z) + 1.0, world).height;
      p.x = tp.x;
      p.y = supportY + 0.05;
      p.z = tp.z;
      p.vx = 0;
      p.vy = 0;
      p.vz = 0;
      p.grounded = true;
      p.crouching = false;
      crouchToggleRef.current = false;
      if (tp.yaw !== undefined) {
        cam.yaw = tp.yaw;
        cam.charYaw = tp.yaw;
      }
      cam.smoothPos.set(
        p.x + Math.sin(cam.yaw) * 4.8,
        p.y + 2.5,
        p.z + Math.cos(cam.yaw) * 4.8,
      );
      cam.smoothLook.set(p.x, p.y + 1.5, p.z);
    }

    // Track FPS
    cam.fpsAccum += rawDelta;
    cam.fpsFrames += 1;
    if (cam.fpsAccum >= 0.5) {
      store.setFps(Math.round(cam.fpsFrames / cam.fpsAccum));
      cam.fpsAccum = 0;
      cam.fpsFrames = 0;
    }

    // Determine input state
    const keys = keysRef.current;
    let forward = 0;
    let right = 0;
    let sprintKey = false;
    let crouchKey = false;
    let walkKey = false;
    let jumpPressed = false;

    if (mode === 'playing') {
      if (keys.has('KeyW') || keys.has('ArrowUp')) forward += 1;
      if (keys.has('KeyS') || keys.has('ArrowDown')) forward -= 1;
      if (keys.has('KeyD') || keys.has('ArrowRight')) right += 1;
      if (keys.has('KeyA') || keys.has('ArrowLeft')) right -= 1;
      sprintKey = keys.has('ShiftLeft') || keys.has('ShiftRight');
      crouchKey = keys.has('ControlLeft') || keys.has('ControlRight') || crouchToggleRef.current;
      walkKey = keys.has('AltLeft') || keys.has('AltRight') || walkToggleRef.current;
      jumpPressed = jumpQueuedRef.current;
      jumpQueuedRef.current = false;
    } else {
      jumpQueuedRef.current = false;
    }

    // Stamina logic for sprinting
    const wantsSprint = sprintKey && !crouchKey && !walkKey && (forward > 0 || (forward >= 0 && right !== 0));
    let canSprint = false;
    if (wantsSprint && !cam.sprintExhausted && cam.stamina > 0.5 && mode === 'playing') {
      canSprint = true;
      cam.stamina = Math.max(0, cam.stamina - 15.5 * dt);
      if (cam.stamina <= 0.1) cam.sprintExhausted = true;
    } else {
      cam.stamina = Math.min(100, cam.stamina + (mode === 'playing' ? 19.0 : 30) * dt);
      if (cam.sprintExhausted && cam.stamina >= 22) cam.sprintExhausted = false;
    }

    // Step deterministic physics & collision engine
    const physOut = stepPlayerPhysics(
      p,
      {
        forward,
        right,
        sprint: canSprint,
        crouch: crouchKey,
        walk: walkKey,
        jumpPressed,
      },
      cam.yaw,
      dt,
      world,
    );

    // Determine human-readable movement state
    let moveState: PlayerMoveState = 'idle';
    if (!p.grounded) {
      moveState = 'jumping';
    } else if (p.crouching) {
      moveState = 'crouching';
    } else if (physOut.horizontalSpeed > 0.35) {
      if (canSprint && physOut.horizontalSpeed > 6.1) moveState = 'sprinting';
      else if (walkKey || physOut.horizontalSpeed < 3.45) moveState = 'walking';
      else moveState = 'running';
    }

    // Smoothly orient operative mesh toward movement direction
    if (mode === 'playing' && Math.hypot(physOut.desiredDirX, physOut.desiredDirZ) > 0.12) {
      const targetYaw = Math.atan2(-physOut.desiredDirX, -physOut.desiredDirZ);
      cam.charYaw = dampAngle(cam.charYaw, targetYaw, p.crouching ? 9.5 : 12.5, dt);
    }

    // Sync character mesh position & rotation
    rig.root.position.set(p.x, p.y, p.z);
    rig.root.rotation.y = cam.charYaw;

    // Update smooth procedural animations & footstep audio
    const animOut = updateOperativeAnimation(rig, {
      dt,
      speed: physOut.horizontalSpeed,
      moveState,
      crouching: p.crouching,
      grounded: p.grounded,
      vy: p.vy,
      landImpactSpeed: p.lastLandingSpeed,
      forwardSign: forward >= 0 ? 1 : -1,
    });

    if (mode === 'playing' && animOut.footstep && p.grounded) {
      audioEngine.playFootstep(animOut.sprinting);
    }
    if (mode === 'playing' && physOut.landed && p.lastLandingSpeed > 3.6) {
      audioEngine.playFootstep(true);
    }

    // ---------------- CAMERA CONTROL ----------------
    if (mode === 'title') {
      // Cinematic slow orbital showcase around the operative & Iron Bridge vista
      cam.titleOrbitAngle += dt * 0.14;
      const dist = 5.4;
      const orbitYaw = 0.55 + Math.sin(cam.titleOrbitAngle) * 0.48;
      const focusX = p.x + 0.5;
      const focusY = p.y + 1.48;
      const focusZ = p.z - 1.2;
      const rawCamX = p.x + Math.sin(orbitYaw) * dist;
      const rawCamY = p.y + 2.15 + Math.sin(cam.titleOrbitAngle * 0.7) * 0.18;
      const rawCamZ = p.z + Math.cos(orbitYaw) * dist;
      cam.smoothPos.lerp(new THREE.Vector3(rawCamX, rawCamY, rawCamZ), 1 - Math.exp(-4 * dt));
      cam.smoothLook.lerp(new THREE.Vector3(focusX, focusY, focusZ - 4.0), 1 - Math.exp(-4 * dt));
      camera.position.copy(cam.smoothPos);
      camera.lookAt(cam.smoothLook);
    } else {
      // Responsive tactical third-person camera with over-the-shoulder offset + collision raycast
      const shoulderHeight = p.crouching ? 1.18 : 1.56;
      const shoulderRight = p.crouching ? 0.42 : 0.48;
      const desiredDist = moveState === 'sprinting' ? 5.35 : p.crouching ? 4.05 : 4.75;

      const rightX = Math.cos(cam.yaw);
      const rightZ = -Math.sin(cam.yaw);

      const pivotX = p.x + rightX * shoulderRight;
      const pivotY = p.y + shoulderHeight;
      const pivotZ = p.z + rightZ * shoulderRight;

      const lookDirX = -Math.sin(cam.yaw) * Math.cos(cam.pitch);
      const lookDirY = Math.sin(cam.pitch);
      const lookDirZ = -Math.cos(cam.yaw) * Math.cos(cam.pitch);

      const desiredX = pivotX - lookDirX * desiredDist;
      const desiredY = pivotY - lookDirY * desiredDist;
      const desiredZ = pivotZ - lookDirZ * desiredDist;

      // Prevent camera from clipping through buildings, roofs, bridge beams, or hills
      const [safeX, safeY, safeZ] = resolveCameraCollision(
        pivotX,
        pivotY,
        pivotZ,
        desiredX,
        desiredY,
        desiredZ,
        world,
        1.1,
        0.3,
      );

      // Subtle dynamic follow damping
      const camPosLerp = 1 - Math.exp(-16 * dt);
      cam.smoothPos.x += (safeX - cam.smoothPos.x) * camPosLerp;
      cam.smoothPos.y += (safeY - cam.smoothPos.y) * camPosLerp;
      cam.smoothPos.z += (safeZ - cam.smoothPos.z) * camPosLerp;

      const lookTargetX = pivotX + lookDirX * 14.0;
      const lookTargetY = pivotY + lookDirY * 14.0;
      const lookTargetZ = pivotZ + lookDirZ * 14.0;

      const lookLerp = 1 - Math.exp(-22 * dt);
      cam.smoothLook.x += (lookTargetX - cam.smoothLook.x) * lookLerp;
      cam.smoothLook.y += (lookTargetY - cam.smoothLook.y) * lookLerp;
      cam.smoothLook.z += (lookTargetZ - cam.smoothLook.z) * lookLerp;

      camera.position.copy(cam.smoothPos);
      camera.lookAt(cam.smoothLook);

      // Dynamic FOV punch when sprinting
      const targetFov = settings.fov + (moveState === 'sprinting' ? 6.5 : 0);
      cam.currentFov += (targetFov - cam.currentFov) * (1 - Math.exp(-8 * dt));
      if (camera instanceof THREE.PerspectiveCamera && Math.abs(camera.fov - cam.currentFov) > 0.05) {
        camera.fov = cam.currentFov;
        camera.updateProjectionMatrix();
      }
    }

    // Update high-frequency telemetry (zero React re-renders)
    playerTelemetry.x = p.x;
    playerTelemetry.y = p.y;
    playerTelemetry.z = p.z;
    playerTelemetry.vx = p.vx;
    playerTelemetry.vy = p.vy;
    playerTelemetry.vz = p.vz;
    playerTelemetry.yaw = cam.yaw;
    playerTelemetry.pitch = cam.pitch;
    playerTelemetry.charYaw = cam.charYaw;
    playerTelemetry.speed = physOut.horizontalSpeed;
    playerTelemetry.grounded = p.grounded;
    playerTelemetry.inWater = p.inWater;
    playerTelemetry.stance = !p.grounded ? 'airborne' : p.crouching ? 'crouching' : 'standing';
    playerTelemetry.moveState = moveState;
    playerTelemetry.surface = p.surface;
    playerTelemetry.stamina = cam.stamina;
    playerTelemetry.walkToggle = walkToggleRef.current;
    playerTelemetry.crouchToggle = crouchToggleRef.current;

    // Push throttled snapshot to Zustand for HUD React widgets (~14Hz)
    cam.hudTimer += dt;
    if (cam.hudTimer >= 0.07) {
      cam.hudTimer = 0;
      const sector = getSectorInfo(p.x, p.z);
      store.updateHud({
        x: p.x,
        y: p.y,
        z: p.z,
        yaw: cam.yaw,
        pitch: cam.pitch,
        speed: physOut.horizontalSpeed,
        grounded: p.grounded,
        inWater: p.inWater,
        stance: playerTelemetry.stance,
        moveState,
        surface: p.surface,
        stamina: cam.stamina,
        sectorCode: sector.code,
        sectorName: sector.name,
        walkToggle: walkToggleRef.current,
        crouchToggle: crouchToggleRef.current,
      });
    }
  });

  return rigRef.current ? <primitive object={rigRef.current.root} /> : null;
};
