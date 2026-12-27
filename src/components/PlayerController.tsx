import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { AMMO_LABELS, OPERATIVE_SKINS, WEAPONS } from '../data/catalog';
import { getWalkableHeight } from '../data/islandLayout';
import { audioEngine } from '../game/audio';
import {
  CharacterRig,
  createOperativeRig,
  updateOperativeAnimation,
} from '../game/characterModel';
import {
  castCombatRay,
  createDroppedWeaponLoot,
} from '../game/combatEngine';
import {
  PhysicsState,
  getSectorInfo,
  resolveCameraCollision,
  sampleGroundSupport,
  stepPlayerPhysics,
} from '../game/physics';
import { getWorldData } from '../game/worldData';
import {
  NearbyLootPrompt,
  PlayerMoveState,
  WeaponSlotState,
  combatRuntime,
  playerTelemetry,
  useGameStore,
} from '../store/gameStore';
import { AmmoType, WeaponId } from '../types/game';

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

const CATEGORY_LABELS: Record<string, string> = {
  ar: 'ASSAULT',
  smg: 'CLOSE-RANGE',
  shotgun: 'SCATTER',
  dmr: 'PRECISION',
  pistol: 'SIDEARM',
};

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

  // Spawn at main South road facing North across the Iron Bridge toward Aegis Base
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
    recoilPitchOffset: 0,
    recoilYawOffset: 0,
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

  // High-frequency combat state (synced cleanly into Zustand)
  const combatRef = useRef<{
    activeSlot: 0 | 1 | 2;
    slots: [WeaponSlotState | null, WeaponSlotState | null, WeaponSlotState | null];
    reserveAmmo: Record<AmmoType, number>;
    fireCooldown: number;
    shotSpreadKick: number;
    reloading: boolean;
    reloadElapsed: number;
    reloadDuration: number;
    switching: boolean;
    switchElapsed: number;
    switchDuration: number;
    switchTargetSlot: 0 | 1 | 2;
    switchSwappedMesh: boolean;
    hitMarkerTimer: number;
    hitMarkerHeadshot: boolean;
    hitMarkerKill: boolean;
    damagePopup: string | null;
    damagePopupHeadshot: boolean;
    damagePopupTimer: number;
    targetsEliminated: number;
    rangeHits: number;
    shotsFired: number;
    shotsHit: number;
    muzzleFlashId: number;
    nearbyLootId: string | null;
  }>({
    activeSlot: 0,
    slots: [
      { weaponId: 'k14_ar', ammoInMag: WEAPONS.k14_ar.magSize },
      null,
      { weaponId: 'p45_pistol', ammoInMag: WEAPONS.p45_pistol.magSize },
    ],
    reserveAmmo: {
      '5.56mm': WEAPONS.k14_ar.defaultReserve,
      '9mm': WEAPONS.mk9_smg.defaultReserve,
      '7.62mm': WEAPONS.m24_dmr.defaultReserve,
      '12ga': WEAPONS.s12_shotgun.defaultReserve,
      '.45acp': WEAPONS.p45_pistol.defaultReserve,
    },
    fireCooldown: 0,
    shotSpreadKick: 0,
    reloading: false,
    reloadElapsed: 0,
    reloadDuration: 1.95,
    switching: false,
    switchElapsed: 0,
    switchDuration: 0.34,
    switchTargetSlot: 0,
    switchSwappedMesh: false,
    hitMarkerTimer: 0,
    hitMarkerHeadshot: false,
    hitMarkerKill: false,
    damagePopup: null,
    damagePopupHeadshot: false,
    damagePopupTimer: 0,
    targetsEliminated: 0,
    rangeHits: 0,
    shotsFired: 0,
    shotsHit: 0,
    muzzleFlashId: 0,
    nearbyLootId: null,
  });

  // Reusable scratch vectors (zero per-frame GC)
  const tmpMuzzle = useMemo(() => new THREE.Vector3(), []);
  const tmpCamDir = useMemo(() => new THREE.Vector3(), []);
  const tmpRayDir = useMemo(() => new THREE.Vector3(), []);
  const tmpRight = useMemo(() => new THREE.Vector3(), []);
  const tmpUp = useMemo(() => new THREE.Vector3(), []);

  // Keyboard & mouse state refs
  const keysRef = useRef<Set<string>>(new Set());
  const jumpQueuedRef = useRef(false);
  const crouchToggleRef = useRef(false);
  const walkToggleRef = useRef(false);
  const aimToggleRef = useRef(false);
  const mouseFireHeldRef = useRef(false);
  const mouseFirePressedRef = useRef(false);
  const mouseAimHeldRef = useRef(false);
  const mouseDraggingRef = useRef(false);
  const lastPointerRef = useRef({ x: 0, y: 0 });
  const interactQueuedRef = useRef(false);
  const reloadQueuedRef = useRef(false);

  const beginSlotSwitch = (targetSlot: 0 | 1 | 2) => {
    const cs = combatRef.current;
    if (!cs.slots[targetSlot]) return;
    if (targetSlot === cs.activeSlot && !cs.switching) return;
    if (cs.switching && targetSlot === cs.switchTargetSlot) return;
    cs.reloading = false;
    cs.reloadElapsed = 0;
    cs.switching = true;
    cs.switchElapsed = 0;
    cs.switchTargetSlot = targetSlot;
    cs.switchSwappedMesh = false;
    audioEngine.playUiClick();
  };

  useEffect(() => {
    const dom = gl.domElement;

    const onKeyDown = (e: KeyboardEvent) => {
      const code = e.code;
      const mode = useGameStore.getState().mode;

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
          mouseFireHeldRef.current = false;
          mouseAimHeldRef.current = false;
          e.preventDefault();
        } else if (mode === 'paused') {
          useGameStore.getState().setMode('playing');
          dom.requestPointerLock?.();
          e.preventDefault();
        }
        return;
      }

      if (mode !== 'playing') return;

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

      if (code === 'Space' && !e.repeat) jumpQueuedRef.current = true;
      if (code === 'KeyC' && !e.repeat) crouchToggleRef.current = !crouchToggleRef.current;
      if (code === 'CapsLock' && !e.repeat) walkToggleRef.current = !walkToggleRef.current;
      if (code === 'KeyQ' && !e.repeat) aimToggleRef.current = !aimToggleRef.current;
      if (code === 'KeyR' && !e.repeat) reloadQueuedRef.current = true;
      if ((code === 'KeyE' || code === 'KeyF') && !e.repeat) interactQueuedRef.current = true;

      if (code === 'Digit1' && !e.repeat) beginSlotSwitch(0);
      if (code === 'Digit2' && !e.repeat) beginSlotSwitch(1);
      if (code === 'Digit3' && !e.repeat) beginSlotSwitch(2);

      keysRef.current.add(code);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.code);
    };

    const onWindowBlur = () => {
      keysRef.current.clear();
      mouseFireHeldRef.current = false;
      mouseAimHeldRef.current = false;
      mouseDraggingRef.current = false;
    };

    const applyLookDelta = (dx: number, dy: number) => {
      const { settings, mode } = useGameStore.getState();
      if (mode !== 'playing') return;
      const aimFactor = playerTelemetry.aiming
        ? playerTelemetry.activeWeaponId === 'm24_dmr'
          ? 0.42
          : 0.68
        : 1.0;
      const sens = 0.0022 * settings.mouseSensitivity * aimFactor;
      const inv = settings.invertY ? -1 : 1;
      camStateRef.current.yaw = wrapAngle(camStateRef.current.yaw - dx * sens);
      camStateRef.current.pitch = Math.max(
        -1.15,
        Math.min(0.88, camStateRef.current.pitch - dy * sens * inv),
      );
    };

    const onMouseMove = (e: MouseEvent) => {
      if (document.pointerLockElement === dom) {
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

      const wasLocked = document.pointerLockElement === dom;

      if (e.button === 0) {
        if (wasLocked) {
          mouseFireHeldRef.current = true;
          mouseFirePressedRef.current = true;
        } else {
          // Request pointer lock cleanly; also allow firing while dragging fallback
          try {
            const p = dom.requestPointerLock?.() as unknown as Promise<void> | undefined;
            if (p && typeof p.catch === 'function') p.catch(() => {});
          } catch {
            // Drag fallback stays available
          }
          mouseFireHeldRef.current = true;
          mouseFirePressedRef.current = true;
        }
      } else if (e.button === 2) {
        mouseAimHeldRef.current = true;
        mouseDraggingRef.current = !wasLocked;
        lastPointerRef.current = { x: e.clientX, y: e.clientY };
      }
    };

    const onMouseUp = (e: MouseEvent) => {
      if (e.button === 0) mouseFireHeldRef.current = false;
      if (e.button === 2) {
        mouseAimHeldRef.current = false;
        mouseDraggingRef.current = false;
      }
    };

    const onWheel = (e: WheelEvent) => {
      if (useGameStore.getState().mode !== 'playing') return;
      const cs = combatRef.current;
      const dir = e.deltaY > 0 ? 1 : -1;
      for (let step = 1; step <= 3; step++) {
        const candidate = (((cs.activeSlot + dir * step) % 3) + 3) % 3 as 0 | 1 | 2;
        if (cs.slots[candidate]) {
          beginSlotSwitch(candidate);
          break;
        }
      }
    };

    const onContextMenu = (e: MouseEvent) => {
      if (useGameStore.getState().mode === 'playing') e.preventDefault();
    };

    const onPointerLockChange = () => {
      const locked = document.pointerLockElement === dom;
      useGameStore.getState().setPointerLocked(locked);
      if (!locked && useGameStore.getState().mode === 'playing') {
        keysRef.current.clear();
        mouseFireHeldRef.current = false;
        mouseAimHeldRef.current = false;
        useGameStore.getState().setMode('paused');
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onWindowBlur);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('wheel', onWheel, { passive: true });
    dom.addEventListener('mousedown', onMouseDown);
    dom.addEventListener('contextmenu', onContextMenu);
    document.addEventListener('pointerlockchange', onPointerLockChange);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onWindowBlur);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('wheel', onWheel);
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
    const cs = combatRef.current;

    // Handle external slot switch requests (e.g. clicking HUD slot tabs)
    if (playerTelemetry.slotSwitchRequest !== null) {
      const req = playerTelemetry.slotSwitchRequest;
      playerTelemetry.slotSwitchRequest = null;
      beginSlotSwitch(req);
    }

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

    // Determine movement input
    const keys = keysRef.current;
    let forward = 0;
    let right = 0;
    let sprintKey = false;
    let crouchKey = false;
    let walkKey = false;
    let jumpPressed = false;

    const isAiming = mode === 'playing' && (mouseAimHeldRef.current || aimToggleRef.current) && !cs.reloading && !cs.switching;

    if (mode === 'playing') {
      if (keys.has('KeyW') || keys.has('ArrowUp')) forward += 1;
      if (keys.has('KeyS') || keys.has('ArrowDown')) forward -= 1;
      if (keys.has('KeyD') || keys.has('ArrowRight')) right += 1;
      if (keys.has('KeyA') || keys.has('ArrowLeft')) right -= 1;
      sprintKey = (keys.has('ShiftLeft') || keys.has('ShiftRight')) && !isAiming && !mouseFireHeldRef.current;
      crouchKey = keys.has('ControlLeft') || keys.has('ControlRight') || crouchToggleRef.current;
      walkKey = keys.has('AltLeft') || keys.has('AltRight') || walkToggleRef.current || isAiming;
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

    // ---------------- COMBAT STATE UPDATE (Switch, Reload, Fire, Loot) ----------------
    if (cs.fireCooldown > 0) cs.fireCooldown = Math.max(0, cs.fireCooldown - dt);
    cs.shotSpreadKick = Math.max(0, cs.shotSpreadKick - dt * 2.8);
    if (cs.hitMarkerTimer > 0) cs.hitMarkerTimer = Math.max(0, cs.hitMarkerTimer - dt);
    if (cs.damagePopupTimer > 0) {
      cs.damagePopupTimer = Math.max(0, cs.damagePopupTimer - dt);
      if (cs.damagePopupTimer <= 0) cs.damagePopup = null;
    }

    // Weapon switching animation lifecycle
    if (cs.switching) {
      cs.switchElapsed += dt;
      const prog = Math.min(1, cs.switchElapsed / cs.switchDuration);
      if (prog >= 0.5 && !cs.switchSwappedMesh) {
        cs.switchSwappedMesh = true;
        cs.activeSlot = cs.switchTargetSlot;
        const slot = cs.slots[cs.activeSlot];
        if (slot) {
          rig.equipWeapon(slot.weaponId);
        }
      }
      if (prog >= 1) {
        cs.switching = false;
        cs.switchElapsed = 0;
      }
    }

    const activeSlotObj = cs.slots[cs.activeSlot] ?? cs.slots[0]!;
    const activeWeapon = WEAPONS[activeSlotObj.weaponId];

    // Reload trigger & completion
    const startReload = () => {
      if (cs.reloading || cs.switching) return;
      if (activeSlotObj.ammoInMag >= activeWeapon.magSize) return;
      const avail = cs.reserveAmmo[activeWeapon.ammoType];
      if (avail <= 0) {
        audioEngine.playEmptyClick();
        return;
      }
      cs.reloading = true;
      cs.reloadElapsed = 0;
      cs.reloadDuration = activeWeapon.reloadTime;
      aimToggleRef.current = false;
      audioEngine.playReload();
    };

    if (mode === 'playing' && reloadQueuedRef.current) {
      reloadQueuedRef.current = false;
      startReload();
    } else {
      reloadQueuedRef.current = false;
    }

    if (cs.reloading) {
      cs.reloadElapsed += dt;
      if (cs.reloadElapsed >= cs.reloadDuration) {
        const needed = activeWeapon.magSize - activeSlotObj.ammoInMag;
        const avail = cs.reserveAmmo[activeWeapon.ammoType];
        const loaded = Math.min(needed, avail);
        activeSlotObj.ammoInMag += loaded;
        cs.reserveAmmo[activeWeapon.ammoType] -= loaded;
        cs.reloading = false;
        cs.reloadElapsed = 0;
      }
    }

    // Firing logic
    const wantsFire =
      mode === 'playing' &&
      !cs.switching &&
      !cs.reloading &&
      (activeWeapon.automatic ? mouseFireHeldRef.current : mouseFirePressedRef.current);

    const pressedThisFrame = mouseFirePressedRef.current;
    mouseFirePressedRef.current = false;

    if (wantsFire && cs.fireCooldown <= 0) {
      if (activeSlotObj.ammoInMag <= 0) {
        if (pressedThisFrame) {
          startReload();
        }
        cs.fireCooldown = 0.25;
      } else {
        // Consume ammo & fire!
        activeSlotObj.ammoInMag -= 1;
        cs.fireCooldown = 1 / activeWeapon.fireRate;
        cs.shotsFired += 1;

        // Muzzle flash & audio
        rig.triggerMuzzleFlash();
        rig.getMuzzleWorldPosition(tmpMuzzle);
        combatRuntime.muzzleFlashTimer = 0.06;
        combatRuntime.muzzleFlashPos.x = tmpMuzzle.x;
        combatRuntime.muzzleFlashPos.y = tmpMuzzle.y;
        combatRuntime.muzzleFlashPos.z = tmpMuzzle.z;
        combatRuntime.muzzleFlashColor = rig.getMuzzleAccentColor();
        cs.muzzleFlashId += 1;

        audioEngine.playGunshot(activeWeapon.category, 0);

        // Camera center look basis for accurate third-person shooting
        camera.getWorldDirection(tmpCamDir);
        tmpRight.crossVectors(tmpCamDir, THREE.Object3D.DEFAULT_UP).normalize();
        tmpUp.crossVectors(tmpRight, tmpCamDir).normalize();

        const movePenalty = Math.min(0.025, physOut.horizontalSpeed * 0.003);
        const crouchBonus = p.crouching ? 0.7 : 1.0;
        const baseSpread = (isAiming ? activeWeapon.adsSpread : activeWeapon.spread) * crouchBonus + movePenalty + cs.shotSpreadKick * 0.012;

        const now = performance.now();
        let anyHit = false;
        let anyHeadshot = false;
        let anyKill = false;
        let totalDmgDealt = 0;

        for (let pel = 0; pel < activeWeapon.pellets; pel++) {
          const sx = (Math.random() - 0.5) * 2 * baseSpread;
          const sy = (Math.random() - 0.5) * 2 * baseSpread;
          tmpRayDir.copy(tmpCamDir).addScaledVector(tmpRight, sx).addScaledVector(tmpUp, sy).normalize();

          const hit = castCombatRay(camera.position, tmpRayDir, activeWeapon.range, world, combatRuntime.targets);
          const endPoint = hit
            ? hit.point
            : camera.position.clone().addScaledVector(tmpRayDir, activeWeapon.range);

          // Ballistic tracer streak from exact 3D rifle muzzle to hit point
          combatRuntime.tracers.push({
            id: combatRuntime.nextVfxId++,
            sx: tmpMuzzle.x,
            sy: tmpMuzzle.y,
            sz: tmpMuzzle.z,
            ex: endPoint.x,
            ey: endPoint.y,
            ez: endPoint.z,
            color: rig.getMuzzleAccentColor(),
            bornAt: now,
          });

          if (hit) {
            combatRuntime.impacts.push({
              id: combatRuntime.nextVfxId++,
              x: hit.point.x,
              y: hit.point.y,
              z: hit.point.z,
              nx: hit.normal.x,
              ny: hit.normal.y,
              nz: hit.normal.z,
              kind: hit.kind,
              bornAt: now,
            });

            if (hit.targetId) {
              const target = combatRuntime.targets.find((t) => t.id === hit.targetId);
              if (target && target.alive) {
                anyHit = true;
                const isHead = hit.kind === 'target_head';
                if (isHead) anyHeadshot = true;

                // Gentle distance falloff beyond 55% of weapon max range
                const falloffStart = activeWeapon.range * 0.55;
                const falloff =
                  hit.distance > falloffStart
                    ? Math.max(0.55, 1 - (hit.distance - falloffStart) / (activeWeapon.range * 0.7))
                    : 1.0;

                const dmg = Math.round(activeWeapon.damage * (isHead ? activeWeapon.headshotMult : 1.0) * falloff);
                target.health -= dmg;
                target.hitFlash = 1.0;
                totalDmgDealt += dmg;

                if (target.kind === 'range_plate') {
                  cs.rangeHits += 1;
                  audioEngine.playMetalPing();
                }

                if (target.health <= 0) {
                  target.health = 0;
                  target.alive = false;
                  target.respawnAt = now + (target.kind === 'range_plate' ? 4000 : 14000);
                  anyKill = true;
                  cs.targetsEliminated += 1;
                }
              }
            }
          }
        }

        if (anyHit) {
          cs.shotsHit += 1;
          cs.hitMarkerTimer = 0.2;
          cs.hitMarkerHeadshot = anyHeadshot;
          cs.hitMarkerKill = anyKill;
          cs.damagePopup = anyKill
            ? anyHeadshot
              ? `CRITICAL DOWN -${totalDmgDealt}`
              : `TARGET DOWN -${totalDmgDealt}`
            : anyHeadshot
              ? `CRIT -${totalDmgDealt}`
              : `-${totalDmgDealt}`;
          cs.damagePopupHeadshot = anyHeadshot || anyKill;
          cs.damagePopupTimer = 0.85;
          audioEngine.playHitMarker(anyHeadshot, anyKill);
        }

        // Apply crisp camera recoil kick
        const rMult = isAiming ? 0.62 : 1.0;
        const kickP = activeWeapon.recoilPitch * rMult * (p.crouching ? 0.78 : 1.0);
        const kickY = (Math.random() - 0.5) * 2 * activeWeapon.recoilYaw * rMult;
        cam.recoilPitchOffset = Math.min(0.14, cam.recoilPitchOffset + kickP);
        cam.recoilYawOffset += kickY;
        cs.shotSpreadKick = Math.min(1.4, cs.shotSpreadKick + (activeWeapon.category === 'shotgun' ? 0.7 : 0.28));
      }
    }

    // Smooth camera recoil spring recovery
    const recDecay = 1 - Math.exp(-10.5 * dt);
    cam.recoilPitchOffset -= cam.recoilPitchOffset * recDecay;
    cam.recoilYawOffset -= cam.recoilYawOffset * recDecay;

    // ---------------- NEARBY LOOT DETECTION & INTERACTION [E] ----------------
    let bestLootIdx = -1;
    let bestLootDist = 3.4;
    for (let i = 0; i < combatRuntime.loot.length; i++) {
      const it = combatRuntime.loot[i];
      if (it.collected) continue;
      const d = Math.hypot(it.position[0] - p.x, it.position[2] - p.z);
      if (d < bestLootDist && Math.abs(it.position[1] - (p.y + 0.4)) < 2.6) {
        bestLootDist = d;
        bestLootIdx = i;
      }
    }

    let nearbyPrompt: NearbyLootPrompt | null = null;
    if (bestLootIdx >= 0 && mode === 'playing') {
      const item = combatRuntime.loot[bestLootIdx];
      cs.nearbyLootId = item.id;
      if (item.kind === 'weapon' && item.weaponId) {
        const w = WEAPONS[item.weaponId];
        const hasEmptySlot = cs.slots[0] === null || cs.slots[1] === null;
        nearbyPrompt = {
          id: item.id,
          label: w.name,
          sublabel: hasEmptySlot
            ? `${w.code} · DMG ${w.damage} · MAG ${w.magSize}`
            : `REPLACE ${activeWeapon.name}`,
          action: hasEmptySlot ? 'EQUIP' : 'REPLACE',
          kind: 'weapon',
          distance: bestLootDist,
          weaponCategory: CATEGORY_LABELS[w.category] ?? w.category.toUpperCase(),
        };
      } else if (item.kind === 'ammo' && item.ammoType) {
        nearbyPrompt = {
          id: item.id,
          label: `${AMMO_LABELS[item.ammoType]} ×${item.amount}`,
          sublabel: 'RESERVE SUPPLY PACK',
          action: 'COLLECT',
          kind: 'ammo',
          distance: bestLootDist,
        };
      } else if (item.kind === 'medkit') {
        nearbyPrompt = {
          id: item.id,
          label: 'FIELD MEDKIT',
          sublabel: '+50 INTEGRITY',
          action: 'COLLECT',
          kind: 'medkit',
          distance: bestLootDist,
        };
      } else if (item.kind === 'bandage') {
        nearbyPrompt = {
          id: item.id,
          label: 'TRAUMA PATCH',
          sublabel: '+25 INTEGRITY',
          action: 'COLLECT',
          kind: 'bandage',
          distance: bestLootDist,
        };
      } else if (item.kind === 'armor') {
        nearbyPrompt = {
          id: item.id,
          label: `BALLISTIC PLATE LV.${item.armorLevel ?? 2}`,
          sublabel: '+40 ARMOR',
          action: 'COLLECT',
          kind: 'armor',
          distance: bestLootDist,
        };
      }
    } else {
      cs.nearbyLootId = null;
    }

    if (mode === 'playing' && interactQueuedRef.current && bestLootIdx >= 0) {
      interactQueuedRef.current = false;
      const item = combatRuntime.loot[bestLootIdx];
      item.collected = true;
      combatRuntime.lootDirty = true;

      if (item.kind === 'weapon' && item.weaponId) {
        const pickedDef = WEAPONS[item.weaponId];
        // Pick an empty primary/secondary slot if available, otherwise replace current active slot!
        let targetSlot: 0 | 1 | 2 = cs.activeSlot;
        let replacedWeaponId: WeaponId | null = null;
        if (cs.slots[1] === null) {
          targetSlot = 1;
        } else {
          replacedWeaponId = cs.slots[cs.activeSlot]?.weaponId ?? null;
        }

        if (replacedWeaponId) {
          const drop = createDroppedWeaponLoot(
            replacedWeaponId,
            p.x + Math.sin(cam.yaw) * 0.6,
            p.y,
            p.z + Math.cos(cam.yaw) * 0.6,
          );
          combatRuntime.loot.push(drop);
        }

        cs.slots[targetSlot] = { weaponId: item.weaponId, ammoInMag: pickedDef.magSize };
        cs.reserveAmmo[pickedDef.ammoType] += Math.round(pickedDef.magSize * 1.5);
        cs.activeSlot = targetSlot;
        cs.reloading = false;
        cs.switching = false;
        rig.equipWeapon(item.weaponId);
        audioEngine.playPickup();
      } else if (item.kind === 'ammo' && item.ammoType) {
        cs.reserveAmmo[item.ammoType] += item.amount;
        audioEngine.playPickup();
      } else if (item.kind === 'medkit') {
        playerTelemetry.health = Math.min(playerTelemetry.maxHealth, playerTelemetry.health + 50);
        audioEngine.playHeal();
      } else if (item.kind === 'bandage') {
        playerTelemetry.health = Math.min(playerTelemetry.maxHealth, playerTelemetry.health + 25);
        audioEngine.playHeal();
      } else if (item.kind === 'armor') {
        playerTelemetry.armor = Math.min(100, playerTelemetry.armor + 40);
        audioEngine.playPickup();
      }
    } else {
      interactQueuedRef.current = false;
    }

    // ---------------- CHARACTER ORIENTATION ----------------
    if (mode === 'playing') {
      if (isAiming || mouseFireHeldRef.current) {
        // Face straight along camera yaw when aiming or firing
        cam.charYaw = dampAngle(cam.charYaw, cam.yaw, 18.0, dt);
      } else if (Math.hypot(physOut.desiredDirX, physOut.desiredDirZ) > 0.12) {
        const targetYaw = Math.atan2(-physOut.desiredDirX, -physOut.desiredDirZ);
        cam.charYaw = dampAngle(cam.charYaw, targetYaw, p.crouching ? 9.5 : 12.5, dt);
      }
    }

    rig.root.position.set(p.x, p.y, p.z);
    rig.root.rotation.y = cam.charYaw;

    // Update smooth procedural skeletal + weapon animations
    const animOut = updateOperativeAnimation(rig, {
      dt,
      speed: physOut.horizontalSpeed,
      moveState,
      crouching: p.crouching,
      grounded: p.grounded,
      vy: p.vy,
      landImpactSpeed: p.lastLandingSpeed,
      forwardSign: forward >= 0 ? 1 : -1,
      aiming: isAiming,
      aimPitch: cam.pitch + cam.recoilPitchOffset,
      reloading: cs.reloading,
      reloadProgress: cs.reloading ? cs.reloadElapsed / Math.max(0.1, cs.reloadDuration) : 0,
      switching: cs.switching,
      switchProgress: cs.switching ? cs.switchElapsed / Math.max(0.1, cs.switchDuration) : 0,
    });

    if (mode === 'playing' && animOut.footstep && p.grounded) {
      audioEngine.playFootstep(animOut.sprinting);
    }
    if (mode === 'playing' && physOut.landed && p.lastLandingSpeed > 3.6) {
      audioEngine.playFootstep(true);
    }

    // ---------------- CAMERA CONTROL ----------------
    const effectiveYaw = cam.yaw + cam.recoilYawOffset;
    const effectivePitch = Math.max(-1.15, Math.min(0.88, cam.pitch + cam.recoilPitchOffset));

    if (mode === 'title') {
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
      const isDmrScoped = isAiming && activeWeapon.id === 'm24_dmr';
      const shoulderHeight = p.crouching ? 1.18 : 1.56;
      const shoulderRight = isAiming ? (p.crouching ? 0.56 : 0.62) : p.crouching ? 0.42 : 0.48;
      const desiredDist = isDmrScoped
        ? 1.55
        : isAiming
          ? 2.38
          : moveState === 'sprinting'
            ? 5.35
            : p.crouching
              ? 4.05
              : 4.75;

      const rightX = Math.cos(effectiveYaw);
      const rightZ = -Math.sin(effectiveYaw);

      const pivotX = p.x + rightX * shoulderRight;
      const pivotY = p.y + shoulderHeight;
      const pivotZ = p.z + rightZ * shoulderRight;

      const lookDirX = -Math.sin(effectiveYaw) * Math.cos(effectivePitch);
      const lookDirY = Math.sin(effectivePitch);
      const lookDirZ = -Math.cos(effectiveYaw) * Math.cos(effectivePitch);

      const desiredX = pivotX - lookDirX * desiredDist;
      const desiredY = pivotY - lookDirY * desiredDist;
      const desiredZ = pivotZ - lookDirZ * desiredDist;

      const [safeX, safeY, safeZ] = resolveCameraCollision(
        pivotX,
        pivotY,
        pivotZ,
        desiredX,
        desiredY,
        desiredZ,
        world,
        0.95,
        0.3,
      );

      const camPosLerp = 1 - Math.exp(-(isAiming ? 22 : 16) * dt);
      cam.smoothPos.x += (safeX - cam.smoothPos.x) * camPosLerp;
      cam.smoothPos.y += (safeY - cam.smoothPos.y) * camPosLerp;
      cam.smoothPos.z += (safeZ - cam.smoothPos.z) * camPosLerp;

      const lookTargetX = pivotX + lookDirX * 18.0;
      const lookTargetY = pivotY + lookDirY * 18.0;
      const lookTargetZ = pivotZ + lookDirZ * 18.0;

      const lookLerp = 1 - Math.exp(-26 * dt);
      cam.smoothLook.x += (lookTargetX - cam.smoothLook.x) * lookLerp;
      cam.smoothLook.y += (lookTargetY - cam.smoothLook.y) * lookLerp;
      cam.smoothLook.z += (lookTargetZ - cam.smoothLook.z) * lookLerp;

      camera.position.copy(cam.smoothPos);
      camera.lookAt(cam.smoothLook);

      // Dynamic FOV (sprint widening, ADS zoom, precision optic zoom)
      const targetFov = isDmrScoped
        ? Math.max(24, settings.fov - 34)
        : isAiming
          ? Math.max(38, settings.fov - 16)
          : settings.fov + (moveState === 'sprinting' ? 6.5 : 0);
      cam.currentFov += (targetFov - cam.currentFov) * (1 - Math.exp(-11 * dt));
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
    playerTelemetry.aiming = isAiming;
    playerTelemetry.activeWeaponId = activeSlotObj.weaponId;

    // Crosshair spread calculation in pixels
    const spreadPx =
      (isAiming ? 4 : 9) +
      activeWeapon.spread * 190 * (isAiming ? 0.35 : 1) +
      physOut.horizontalSpeed * 1.45 +
      (!p.grounded ? 9 : 0) +
      cs.shotSpreadKick * 10 -
      (p.crouching ? 3 : 0);

    // Push throttled snapshot to Zustand (~16Hz)
    cam.hudTimer += dt;
    if (cam.hudTimer >= 0.06) {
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
        health: playerTelemetry.health,
        armor: playerTelemetry.armor,
        stamina: cam.stamina,
        sectorCode: sector.code,
        sectorName: sector.name,
        walkToggle: walkToggleRef.current,
        crouchToggle: crouchToggleRef.current,
      });

      store.updateCombat({
        activeSlot: cs.activeSlot,
        slots: [
          cs.slots[0] ? { ...cs.slots[0] } : null,
          cs.slots[1] ? { ...cs.slots[1] } : null,
          cs.slots[2] ? { ...cs.slots[2] } : null,
        ],
        reserveAmmo: { ...cs.reserveAmmo },
        aiming: isAiming,
        reloading: cs.reloading,
        reloadProgress: cs.reloading ? Math.min(1, cs.reloadElapsed / Math.max(0.1, cs.reloadDuration)) : 0,
        switching: cs.switching,
        switchProgress: cs.switching ? Math.min(1, cs.switchElapsed / Math.max(0.1, cs.switchDuration)) : 0,
        crosshairSpread: Math.max(3, Math.min(44, spreadPx)),
        hitMarkerActive: cs.hitMarkerTimer > 0,
        hitMarkerHeadshot: cs.hitMarkerHeadshot,
        hitMarkerKill: cs.hitMarkerKill,
        damagePopup: cs.damagePopup,
        damagePopupHeadshot: cs.damagePopupHeadshot,
        nearbyLoot: nearbyPrompt,
        targetsEliminated: cs.targetsEliminated,
        rangeHits: cs.rangeHits,
        shotsFired: cs.shotsFired,
        shotsHit: cs.shotsHit,
        muzzleFlashId: cs.muzzleFlashId,
      });
    }
  });

  return rigRef.current ? <primitive object={rigRef.current.root} /> : null;
};
