import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { AMMO_LABELS, OPERATIVE_SKINS, WEAPONS, WEAPON_SKINS } from '../data/catalog';
import { getWalkableHeight } from '../data/islandLayout';
import { audioEngine } from '../game/audio';
import {
  CharacterRig,
  createOperativeRig,
  updateOperativeAnimation,
} from '../game/characterModel';
import { castCombatRay } from '../game/combatEngine';
import { WEAPON_GUE_CONFIGS } from '../game/gunEfficiencyConfig';
import {
  EQUIPMENT_ITEMS,
  EquippedGearState,
  STACK_ITEMS,
  StackItemId,
  createDroppedAmmoItem,
  createDroppedEquipmentItem,
  createDroppedStackItem,
  createDroppedWeaponItem,
  generateMatchLoot,
  getBackpackCapacity,
  getBackpackUsed,
  getLootDisplayInfo,
  getMaxArmor,
} from '../game/lootSystem';
import {
  PhysicsState,
  getSectorInfo,
  resolveCameraCollision,
  sampleGroundSupport,
  stepPlayerPhysics,
} from '../game/physics';
import { getWorldData } from '../game/worldData';
import { isOutsideZone } from '../game/matchSystem';
import {
  NearbyLootPrompt,
  PlayerMoveState,
  WeaponSlotState,
  brRuntime,
  combatRuntime,
  matchStatsManager,
  playerTelemetry,
  replayManager,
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

export const PlayerController: React.FC = () => {
  const { camera, gl } = useThree();
  const world = useMemo(() => getWorldData(), []);
  const selectedSkinId = useGameStore((s) => s.selectedSkinId);
  const equippedWeaponSkinId = useGameStore((s) => s.progression.equippedWeaponSkinId);
  const equippedAccessoryId = useGameStore((s) => s.progression.equippedAccessoryId);
  const primaryWeaponId = useGameStore((s) => s.progression.primaryWeaponId);
  const modeForRig = useGameStore((s) => s.mode);

  const skin = useMemo(
    () => OPERATIVE_SKINS.find((s) => s.id === selectedSkinId) ?? OPERATIVE_SKINS[0],
    [selectedSkinId],
  );
  const weaponSkin = useMemo(
    () => WEAPON_SKINS.find((s) => s.id === equippedWeaponSkinId) ?? WEAPON_SKINS[0],
    [equippedWeaponSkinId],
  );

  const rigRef = useRef<CharacterRig | null>(null);
  if (!rigRef.current) {
    rigRef.current = createOperativeRig(skin);
  }

  useEffect(() => {
    rigRef.current?.applySkin(skin);
  }, [skin]);

  useEffect(() => {
    rigRef.current?.applyWeaponSkin(weaponSkin);
  }, [weaponSkin]);

  useEffect(() => {
    rigRef.current?.applyAccessory(equippedAccessoryId);
  }, [equippedAccessoryId]);

  useEffect(() => {
    if (modeForRig === 'title') {
      rigRef.current?.equipWeapon(primaryWeaponId);
      rigRef.current?.applyWeaponSkin(weaponSkin);
    }
  }, [modeForRig, primaryWeaponId, weaponSkin]);

  useEffect(() => {
    return () => {
      rigRef.current?.dispose();
    };
  }, []);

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
    hurtFlash: 0,
  });

  // Authoritative combat & inventory state (zero duplication, synced cleanly to Zustand)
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
  }>({
    activeSlot: 0,
    slots: [
      { weaponId: 'k14_ar', ammoInMag: WEAPONS.k14_ar.magSize },
      null,
      { weaponId: 'p45_pistol', ammoInMag: WEAPONS.p45_pistol.magSize },
    ],
    reserveAmmo: {
      '5.56mm': WEAPONS.k14_ar.defaultReserve,
      '9mm': 0,
      '7.62mm': 0,
      '12ga': 0,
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
  });

  // Event-driven telemetry buffer for GUE recoil compensation (O(1) memory, zero per-frame allocations)
  const gueTelemetryRef = useRef<{
    lastShotTimeMs: number;
    lastShotWeaponId: WeaponId | null;
    lastShotKickPitch: number;
    pendingPitchDelta: number;
  }>({
    lastShotTimeMs: 0,
    lastShotWeaponId: null,
    lastShotKickPitch: 0,
    pendingPitchDelta: 0,
  });

  const invRef = useRef<{
    items: Record<StackItemId, number>;
    equipment: EquippedGearState;
    activeUse: null | {
      itemId: StackItemId;
      elapsed: number;
      duration: number;
    };
  }>({
    items: {
      bandage: 2,
      medkit: 1,
      nano_injector: 0,
      armor_plate: 1,
      stamina_ration: 1,
      recon_beacon: 0,
    },
    equipment: {
      vest: 'vest_lv1',
      helmet: 'helmet_lv1',
      backpack: null,
    },
    activeUse: null,
  });

  const tmpMuzzle = useMemo(() => new THREE.Vector3(), []);
  const tmpCamDir = useMemo(() => new THREE.Vector3(), []);
  const tmpRayDir = useMemo(() => new THREE.Vector3(), []);
  const tmpRight = useMemo(() => new THREE.Vector3(), []);
  const tmpUp = useMemo(() => new THREE.Vector3(), []);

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

  const lockPointer = () => {
    const dom = gl.domElement;
    if (document.pointerLockElement !== dom) {
      try {
        const p = dom.requestPointerLock?.() as unknown as Promise<void> | undefined;
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch {
        // Fallback drag camera remains available
      }
    }
  };

  const cancelActiveUse = (notifyReason?: string) => {
    const inv = invRef.current;
    if (!inv.activeUse) return;
    const def = STACK_ITEMS[inv.activeUse.itemId];
    inv.activeUse = null;
    if (notifyReason) {
      useGameStore.getState().pushNotification({
        title: `${def.shortName} CANCELLED`,
        detail: notifyReason,
        rarity: 'standard',
        kind: 'warn',
      });
    }
  };

  const startConsumableUse = (itemId: StackItemId) => {
    const inv = invRef.current;
    const store = useGameStore.getState();

    // Prevent simultaneous healing/consumable actions
    if (inv.activeUse) {
      store.pushNotification({
        title: 'ACTION IN PROGRESS',
        detail: `Finish or cancel ${STACK_ITEMS[inv.activeUse.itemId].name} first`,
        rarity: 'standard',
        kind: 'warn',
      });
      return;
    }

    const count = inv.items[itemId] ?? 0;
    if (count <= 0) {
      store.pushNotification({
        title: `NO ${STACK_ITEMS[itemId].shortName}`,
        detail: 'Search buildings or supply caches',
        rarity: 'standard',
        kind: 'warn',
      });
      return;
    }

    const def = STACK_ITEMS[itemId];
    const maxArm = getMaxArmor(inv.equipment);

    // Avoid wasting medical/armor items when already full
    if (itemId === 'medkit' || itemId === 'bandage') {
      if (playerTelemetry.health >= playerTelemetry.maxHealth) {
        store.pushNotification({
          title: 'INTEGRITY FULL',
          detail: 'No medical treatment needed',
          rarity: 'standard',
          kind: 'info',
        });
        return;
      }
    } else if (itemId === 'nano_injector') {
      if (playerTelemetry.health >= playerTelemetry.maxHealth && camStateRef.current.stamina >= 99) {
        store.pushNotification({
          title: 'VITALS OPTIMAL',
          detail: 'Health and stamina already full',
          rarity: 'standard',
          kind: 'info',
        });
        return;
      }
    } else if (itemId === 'armor_plate') {
      if (playerTelemetry.armor >= maxArm) {
        store.pushNotification({
          title: 'ARMOR FULL',
          detail: `Vest capacity ${maxArm}/${maxArm}`,
          rarity: 'standard',
          kind: 'info',
        });
        return;
      }
    }

    // Stop reloading/aiming cleanly while using item
    combatRef.current.reloading = false;
    aimToggleRef.current = false;
    mouseAimHeldRef.current = false;
    inv.activeUse = {
      itemId,
      elapsed: 0,
      duration: def.castTime,
    };
    audioEngine.playUiClick();
  };

  const beginSlotSwitch = (targetSlot: 0 | 1 | 2) => {
    const cs = combatRef.current;
    if (!cs.slots[targetSlot]) return;
    if (targetSlot === cs.activeSlot && !cs.switching) return;
    if (cs.switching && targetSlot === cs.switchTargetSlot) return;
    cancelActiveUse('Weapon switched');
    if (cs.reloading) {
      const currentSlot = cs.slots[cs.activeSlot];
      if (currentSlot) matchStatsManager.recordReloadInterrupted(currentSlot.weaponId);
    }
    cs.reloading = false;
    cs.reloadElapsed = 0;
    cs.switching = true;
    cs.switchElapsed = 0;
    cs.switchTargetSlot = targetSlot;
    cs.switchSwappedMesh = false;
    gueTelemetryRef.current.lastShotWeaponId = null;
    gueTelemetryRef.current.pendingPitchDelta = 0;
    audioEngine.playUiClick();
  };

  const dropOffsetPos = () => {
    const p = physicsRef.current;
    const cam = camStateRef.current;
    // Drop slightly in front of player (0.85m along camera forward)
    const fx = -Math.sin(cam.yaw);
    const fz = -Math.cos(cam.yaw);
    const jx = (Math.random() - 0.5) * 0.35;
    const jz = (Math.random() - 0.5) * 0.35;
    return {
      x: p.x + fx * 0.85 + jx,
      y: p.y,
      z: p.z + fz * 0.85 + jz,
    };
  };

  useEffect(() => {
    const dom = gl.domElement;

    const onKeyDown = (e: KeyboardEvent) => {
      const code = e.code;
      const store = useGameStore.getState();
      const mode = store.mode;

      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLSelectElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }

      // Tab / I toggles Inventory Panel cleanly!
      if ((code === 'Tab' || code === 'KeyI') && !e.repeat) {
        if (mode === 'playing') {
          e.preventDefault();
          keysRef.current.clear();
          mouseFireHeldRef.current = false;
          mouseAimHeldRef.current = false;
          if (document.pointerLockElement) document.exitPointerLock();
          store.setMode('inventory');
          audioEngine.playUiClick();
          return;
        }
        if (mode === 'inventory') {
          e.preventDefault();
          store.setMode('playing');
          audioEngine.playUiClick();
          lockPointer();
          return;
        }
      }

      if (code === 'Escape') {
        if (mode === 'inventory') {
          store.setMode('playing');
          audioEngine.playUiClick();
          lockPointer();
          e.preventDefault();
          return;
        }
        if (mode === 'playing') {
          if (invRef.current.activeUse) {
            cancelActiveUse('Interrupted');
            e.preventDefault();
            return;
          }
          if (document.pointerLockElement) document.exitPointerLock();
          store.setMode('paused');
          keysRef.current.clear();
          mouseFireHeldRef.current = false;
          mouseAimHeldRef.current = false;
          e.preventDefault();
        } else if (mode === 'paused') {
          store.setMode('playing');
          lockPointer();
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
      if (code === 'KeyX' && !e.repeat) cancelActiveUse('Cancelled by player');

      // Weapon Slots 1-3
      if (code === 'Digit1' && !e.repeat) beginSlotSwitch(0);
      if (code === 'Digit2' && !e.repeat) beginSlotSwitch(1);
      if (code === 'Digit3' && !e.repeat) beginSlotSwitch(2);

      // Healing & Utility Quick-Use Hotkeys 4-9
      if (code === 'Digit4' && !e.repeat) startConsumableUse('medkit');
      if (code === 'Digit5' && !e.repeat) startConsumableUse('bandage');
      if (code === 'Digit6' && !e.repeat) startConsumableUse('nano_injector');
      if (code === 'Digit7' && !e.repeat) startConsumableUse('armor_plate');
      if (code === 'Digit8' && !e.repeat) startConsumableUse('stamina_ration');
      if (code === 'Digit9' && !e.repeat) startConsumableUse('recon_beacon');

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
      const { settings, mode, cameraSensitivity } = useGameStore.getState();
      if (mode !== 'playing') return;
      const aimFactor = playerTelemetry.aiming
        ? playerTelemetry.activeWeaponId === 'm24_dmr'
          ? 0.42
          : 0.68
        : 1.0;
      const sens = 0.0022 * settings.mouseSensitivity * cameraSensitivity * aimFactor;
      const inv = settings.invertY ? -1 : 1;
      const pitchDelta = -dy * sens * inv;
      camStateRef.current.yaw = wrapAngle(camStateRef.current.yaw - dx * sens);
      camStateRef.current.pitch = Math.max(
        -1.15,
        Math.min(0.88, camStateRef.current.pitch + pitchDelta),
      );
      if (gueTelemetryRef.current.lastShotWeaponId !== null) {
        gueTelemetryRef.current.pendingPitchDelta += pitchDelta;
      }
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
        if (!wasLocked) lockPointer();
        mouseFireHeldRef.current = true;
        mouseFirePressedRef.current = true;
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
      const store = useGameStore.getState();
      store.setPointerLocked(locked);
      if (!locked && store.mode === 'playing') {
        keysRef.current.clear();
        mouseFireHeldRef.current = false;
        mouseAimHeldRef.current = false;
        store.setMode('paused');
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

    // Complete isolation during Replay mode: hide live rig and freeze live input/physics/camera
    if (mode === 'replay') {
      rig.root.visible = false;
      return;
    }
    rig.root.visible = true;
    const p = physicsRef.current;
    const cam = camStateRef.current;
    const cs = combatRef.current;
    const inv = invRef.current;
    const nowMs = performance.now();

    // Clean full reset when starting or replaying a Battle Royale match
    if (brRuntime.resetRequested) {
      brRuntime.resetRequested = false;
      const fresh = generateMatchLoot();
      combatRuntime.lootSeed = fresh.seed;
      combatRuntime.loot = fresh.items;
      combatRuntime.lootDirty = true;
      combatRuntime.tracers = [];
      combatRuntime.impacts = [];

      const spY = sampleGroundSupport(0, startZ, getWalkableHeight(0, startZ) + 0.5, world).height;
      p.x = 0;
      p.y = spY;
      p.z = startZ;
      p.vx = 0;
      p.vy = 0;
      p.vz = 0;
      p.grounded = true;
      p.crouching = false;
      crouchToggleRef.current = false;
      walkToggleRef.current = false;
      aimToggleRef.current = false;
      keysRef.current.clear();

      cam.yaw = 0;
      cam.pitch = -0.14;
      cam.charYaw = 0;
      cam.recoilPitchOffset = 0;
      cam.recoilYawOffset = 0;
      cam.stamina = 100;
      cam.sprintExhausted = false;
      cam.hurtFlash = 0;

      playerTelemetry.health = 100;
      playerTelemetry.armor = 40;
      playerTelemetry.maxArmor = 40;
      playerTelemetry.reconActiveUntil = 0;
      playerTelemetry.staminaBoostUntil = 0;

      const startPrimary = store.progression.primaryWeaponId;
      const startDef = WEAPONS[startPrimary];
      cs.activeSlot = 0;
      cs.slots = [
        { weaponId: startPrimary, ammoInMag: startDef.magSize },
        null,
        { weaponId: 'p45_pistol', ammoInMag: WEAPONS.p45_pistol.magSize },
      ];
      cs.reserveAmmo = {
        '5.56mm': 0,
        '9mm': 0,
        '7.62mm': 0,
        '12ga': 0,
        '.45acp': WEAPONS.p45_pistol.defaultReserve,
      };
      cs.reserveAmmo[startDef.ammoType] += startDef.defaultReserve;
      cs.reloading = false;
      cs.switching = false;
      cs.shotsFired = 0;
      cs.shotsHit = 0;
      cs.targetsEliminated = 0;
      gueTelemetryRef.current.lastShotTimeMs = 0;
      gueTelemetryRef.current.lastShotWeaponId = null;
      gueTelemetryRef.current.lastShotKickPitch = 0;
      gueTelemetryRef.current.pendingPitchDelta = 0;
      rig.equipWeapon(startPrimary);
      const ws = WEAPON_SKINS.find((s) => s.id === store.progression.equippedWeaponSkinId) ?? WEAPON_SKINS[0];
      rig.applyWeaponSkin(ws);
      rig.applyAccessory(store.progression.equippedAccessoryId);

      inv.equipment = { vest: 'vest_lv1', helmet: 'helmet_lv1', backpack: null };
      inv.items = {
        bandage: 2,
        medkit: 1,
        nano_injector: 0,
        armor_plate: 1,
        stamina_ration: 1,
        recon_beacon: 0,
      };
      inv.activeUse = null;
    }

    // Match Deployment Countdown (4s -> 0s)
    if (mode === 'countdown') {
      brRuntime.countdownRemaining -= dt;
      if (brRuntime.countdownRemaining <= 0) {
        brRuntime.countdownRemaining = 0;
        store.updateMatch({ countdown: 0 });
        store.setMode('playing');
        lockPointer();
        store.pushNotification({
          title: 'MATCH STARTED',
          detail: `${brRuntime.totalSurvivors} operatives deployed on IRON ISLE`,
          rarity: 'veteran',
          kind: 'info',
        });
      } else {
        store.updateMatch({ countdown: brRuntime.countdownRemaining });
      }
    }

    // Drain hurt vignette pulse from sentinel / AI hits
    if (playerTelemetry.pendingHurtFlash > 0) {
      cam.hurtFlash = Math.min(1, Math.max(cam.hurtFlash, playerTelemetry.pendingHurtFlash));
      playerTelemetry.pendingHurtFlash = 0;
    }
    cam.hurtFlash = Math.max(0, cam.hurtFlash - dt * 2.2);

    // ---------------- PROCESS QUEUED INVENTORY UI ACTIONS (ATOMIC) ----------------
    while (playerTelemetry.inventoryActions.length > 0) {
      const act = playerTelemetry.inventoryActions.shift()!;
      if (act.type === 'use_item') {
        startConsumableUse(act.itemId);
      } else if (act.type === 'cancel_use') {
        cancelActiveUse('Cancelled');
      } else if (act.type === 'drop_item') {
        const have = inv.items[act.itemId] ?? 0;
        const dropCount = Math.min(have, act.count);
        if (dropCount > 0) {
          inv.items[act.itemId] = have - dropCount;
          if (inv.activeUse?.itemId === act.itemId && inv.items[act.itemId] <= 0) {
            cancelActiveUse('Item dropped');
          }
          const d = dropOffsetPos();
          combatRuntime.loot.push(createDroppedStackItem(act.itemId, dropCount, d.x, d.y, d.z));
          combatRuntime.lootDirty = true;
          audioEngine.playUiClick();
          store.pushNotification({
            title: `DROPPED ${STACK_ITEMS[act.itemId].name}${dropCount > 1 ? ` ×${dropCount}` : ''}`,
            rarity: STACK_ITEMS[act.itemId].rarity,
            kind: 'info',
          });
        }
      } else if (act.type === 'drop_equipment') {
        const eqId = inv.equipment[act.slot];
        if (eqId) {
          inv.equipment[act.slot] = null;
          const d = dropOffsetPos();
          combatRuntime.loot.push(createDroppedEquipmentItem(eqId, d.x, d.y, d.z));
          combatRuntime.lootDirty = true;
          const newMaxArm = getMaxArmor(inv.equipment);
          playerTelemetry.maxArmor = newMaxArm;
          if (playerTelemetry.armor > newMaxArm) playerTelemetry.armor = newMaxArm;
          audioEngine.playUiClick();
          store.pushNotification({
            title: `DROPPED ${EQUIPMENT_ITEMS[eqId].name}`,
            rarity: EQUIPMENT_ITEMS[eqId].rarity,
            kind: 'info',
          });
        }
      } else if (act.type === 'drop_weapon') {
        const slotObj = cs.slots[act.slot];
        const totalWeapons = cs.slots.filter(Boolean).length;
        if (slotObj && totalWeapons > 1) {
          cs.slots[act.slot] = null;
          const d = dropOffsetPos();
          combatRuntime.loot.push(createDroppedWeaponItem(slotObj.weaponId, slotObj.ammoInMag, d.x, d.y, d.z));
          combatRuntime.lootDirty = true;
          audioEngine.playUiClick();
          store.pushNotification({
            title: `DROPPED ${WEAPONS[slotObj.weaponId].name}`,
            detail: `Mag ${slotObj.ammoInMag}/${WEAPONS[slotObj.weaponId].magSize}`,
            rarity: 'standard',
            kind: 'info',
          });
          if (cs.activeSlot === act.slot) {
            const fallback = ([0, 1, 2] as const).find((k) => cs.slots[k] !== null) ?? 0;
            cs.activeSlot = fallback;
            cs.reloading = false;
            cs.switching = false;
            const nextW = cs.slots[fallback];
            if (nextW) rig.equipWeapon(nextW.weaponId);
          }
        } else if (totalWeapons <= 1) {
          store.pushNotification({
            title: 'CANNOT DROP LAST WEAPON',
            detail: 'Keep at least one firearm equipped',
            rarity: 'standard',
            kind: 'warn',
          });
        }
      } else if (act.type === 'drop_ammo') {
        const have = cs.reserveAmmo[act.ammoType] ?? 0;
        const dropAmt = Math.min(have, act.amount);
        if (dropAmt > 0) {
          cs.reserveAmmo[act.ammoType] = have - dropAmt;
          const d = dropOffsetPos();
          combatRuntime.loot.push(createDroppedAmmoItem(act.ammoType, dropAmt, d.x, d.y, d.z));
          combatRuntime.lootDirty = true;
          audioEngine.playUiClick();
          store.pushNotification({
            title: `DROPPED ${AMMO_LABELS[act.ammoType]} ×${dropAmt}`,
            rarity: 'standard',
            kind: 'info',
          });
        }
      } else if (act.type === 'reroll_loot') {
        const fresh = generateMatchLoot();
        combatRuntime.lootSeed = fresh.seed;
        combatRuntime.loot = fresh.items;
        combatRuntime.lootDirty = true;
        audioEngine.playPickup();
        store.pushNotification({
          title: 'ISLAND LOOT RESHUFFLED',
          detail: `Seed #${fresh.seed}`,
          rarity: 'elite',
          kind: 'info',
        });
      }
    }

    // Slot switch requests (clicking HUD slots)
    if (playerTelemetry.slotSwitchRequest !== null) {
      const req = playerTelemetry.slotSwitchRequest;
      playerTelemetry.slotSwitchRequest = null;
      beginSlotSwitch(req);
    }

    // Landmark teleport requests from Pause menu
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

    // ---------------- ACTIVE HEALING / CONSUMABLE PROGRESS ----------------
    if (inv.activeUse && (mode === 'playing' || mode === 'inventory')) {
      inv.activeUse.elapsed += dt;
      if (inv.activeUse.elapsed >= inv.activeUse.duration) {
        const usedId = inv.activeUse.itemId;
        const def = STACK_ITEMS[usedId];
        inv.activeUse = null;

        // Atomic decrement AFTER completing cast (so interrupts never consume item!)
        if ((inv.items[usedId] ?? 0) > 0) {
          inv.items[usedId] -= 1;

          let actualHeal = 0;
          let actualArmor = 0;
          if (def.healAmount) {
            const prevHp = playerTelemetry.health;
            playerTelemetry.health = Math.min(playerTelemetry.maxHealth, playerTelemetry.health + def.healAmount);
            actualHeal = playerTelemetry.health - prevHp;
          }
          if (def.armorRestore) {
            const prevArm = playerTelemetry.armor;
            const maxArm = getMaxArmor(inv.equipment);
            playerTelemetry.armor = Math.min(maxArm, playerTelemetry.armor + def.armorRestore);
            actualArmor = playerTelemetry.armor - prevArm;
          }
          if (def.staminaAmount) {
            cam.stamina = Math.min(100, cam.stamina + def.staminaAmount);
            cam.sprintExhausted = false;
          }
          if (usedId === 'stamina_ration') {
            playerTelemetry.staminaBoostUntil = nowMs + 10_000;
          }
          if (usedId === 'recon_beacon') {
            playerTelemetry.reconActiveUntil = nowMs + 15_000;
            matchStatsManager.recordObjectiveCompleted('recon_scan', 'Tactical Recon Scan Deployed');
          }
          if (actualHeal > 0 || actualArmor > 0) {
            matchStatsManager.recordHealingUsed(def.name, actualHeal, actualArmor);
            replayManager.recorder.recordEvent({
              t: brRuntime.elapsedTime,
              type: 'healing',
              label: `Used ${def.name}`,
              detail: [actualHeal > 0 ? `+${actualHeal} HP` : '', actualArmor > 0 ? `+${actualArmor} ARM` : '']
                .filter(Boolean)
                .join(' · '),
              actorId: 'player',
              actorName: store.progression.callsign,
              isPlayerInvolved: true,
            });
          }

          audioEngine.playHeal();
          store.pushNotification({
            title: `${def.name.toUpperCase()} USED`,
            detail: def.healAmount
              ? `+${def.healAmount} Integrity`
              : def.armorRestore
                ? `+${def.armorRestore} Armor`
                : usedId === 'recon_beacon'
                  ? 'Sentinels revealed on mini-map (15s)'
                  : 'Stamina boosted (10s)',
            rarity: def.rarity,
            kind: 'heal',
          });
        }
      }
    }

    // Movement input
    const keys = keysRef.current;
    let forward = 0;
    let right = 0;
    let sprintKey = false;
    let crouchKey = false;
    let walkKey = false;
    let jumpPressed = false;

    const isAiming =
      mode === 'playing' &&
      (mouseAimHeldRef.current || aimToggleRef.current) &&
      !cs.reloading &&
      !cs.switching &&
      !inv.activeUse;

    if (mode === 'playing') {
      if (keys.has('KeyW') || keys.has('ArrowUp')) forward += 1;
      if (keys.has('KeyS') || keys.has('ArrowDown')) forward -= 1;
      if (keys.has('KeyD') || keys.has('ArrowRight')) right += 1;
      if (keys.has('KeyA') || keys.has('ArrowLeft')) right -= 1;
      sprintKey = (keys.has('ShiftLeft') || keys.has('ShiftRight')) && !isAiming && !mouseFireHeldRef.current;
      crouchKey = keys.has('ControlLeft') || keys.has('ControlRight') || crouchToggleRef.current;
      walkKey =
        keys.has('AltLeft') ||
        keys.has('AltRight') ||
        walkToggleRef.current ||
        isAiming ||
        Boolean(inv.activeUse);
      jumpPressed = jumpQueuedRef.current;
      jumpQueuedRef.current = false;

      // Sprinting or jumping interrupts healing cleanly without consuming the item!
      if (inv.activeUse && (sprintKey || jumpPressed)) {
        cancelActiveUse(jumpPressed ? 'Jumped' : 'Sprinting');
      }
    } else {
      jumpQueuedRef.current = false;
    }

    // Stamina logic (with Stamina Ration 50% efficiency boost!)
    const boostActive = nowMs < playerTelemetry.staminaBoostUntil;
    const drainRate = boostActive ? 7.5 : 15.5;
    const wantsSprint = sprintKey && !crouchKey && !walkKey && (forward > 0 || (forward >= 0 && right !== 0));
    let canSprint = false;
    if (wantsSprint && !cam.sprintExhausted && cam.stamina > 0.5 && mode === 'playing') {
      canSprint = true;
      cam.stamina = Math.max(0, cam.stamina - drainRate * dt);
      if (cam.stamina <= 0.1) cam.sprintExhausted = true;
    } else {
      cam.stamina = Math.min(100, cam.stamina + (mode === 'playing' ? 19.0 : 30) * dt);
      if (cam.sprintExhausted && cam.stamina >= 22) cam.sprintExhausted = false;
    }

    const prevPx = p.x;
    const prevPz = p.z;
    const physOut = stepPlayerPhysics(
      p,
      { forward, right, sprint: canSprint, crouch: crouchKey, walk: walkKey, jumpPressed },
      cam.yaw,
      dt,
      world,
    );
    if (brRuntime.active && (mode === 'playing' || mode === 'inventory')) {
      const movedDist = Math.hypot(p.x - prevPx, p.z - prevPz);
      const insideZone = !isOutsideZone(p.x, p.z, brRuntime.zoneRuntime.state);
      matchStatsManager.recordMovement(movedDist, insideZone, dt);
    }

    let moveState: PlayerMoveState = 'idle';
    if (!p.grounded) moveState = 'jumping';
    else if (p.crouching) moveState = 'crouching';
    else if (physOut.horizontalSpeed > 0.35) {
      if (canSprint && physOut.horizontalSpeed > 6.1) moveState = 'sprinting';
      else if (walkKey || physOut.horizontalSpeed < 3.45) moveState = 'walking';
      else moveState = 'running';
    }

    // ---------------- COMBAT STATE UPDATE ----------------
    if (cs.fireCooldown > 0) cs.fireCooldown = Math.max(0, cs.fireCooldown - dt);
    cs.shotSpreadKick = Math.max(0, cs.shotSpreadKick - dt * 2.8);
    if (cs.hitMarkerTimer > 0) cs.hitMarkerTimer = Math.max(0, cs.hitMarkerTimer - dt);
    if (cs.damagePopupTimer > 0) {
      cs.damagePopupTimer = Math.max(0, cs.damagePopupTimer - dt);
      if (cs.damagePopupTimer <= 0) cs.damagePopup = null;
    }

    if (cs.switching) {
      cs.switchElapsed += dt;
      const prog = Math.min(1, cs.switchElapsed / cs.switchDuration);
      if (prog >= 0.5 && !cs.switchSwappedMesh) {
        cs.switchSwappedMesh = true;
        cs.activeSlot = cs.switchTargetSlot;
        const slot = cs.slots[cs.activeSlot];
        if (slot) {
          rig.equipWeapon(slot.weaponId);
          matchStatsManager.recordWeaponSwitched(slot.weaponId);
          replayManager.recorder.recordEvent({
            t: brRuntime.elapsedTime,
            type: 'weapon_switch',
            label: `Switched to ${WEAPONS[slot.weaponId].code}`,
            actorId: 'player',
            actorName: store.progression.callsign,
            weaponId: slot.weaponId,
            isPlayerInvolved: true,
          });
        }
      }
      if (prog >= 1) {
        cs.switching = false;
        cs.switchElapsed = 0;
      }
    }

    const activeSlotObj =
      cs.slots[cs.activeSlot] ??
      cs.slots.find(Boolean) ?? { weaponId: 'p45_pistol' as WeaponId, ammoInMag: 0 };
    const activeWeapon = WEAPONS[activeSlotObj.weaponId];

    const startReload = () => {
      if (cs.reloading || cs.switching) return;
      if (activeSlotObj.ammoInMag >= activeWeapon.magSize) return;
      const avail = cs.reserveAmmo[activeWeapon.ammoType];
      if (avail <= 0) {
        audioEngine.playEmptyClick();
        matchStatsManager.recordDryFireClick(activeSlotObj.weaponId);
        return;
      }
      cancelActiveUse('Reloading');
      matchStatsManager.recordReloadStarted({
        weaponId: activeSlotObj.weaponId,
        ammoInMag: activeSlotObj.ammoInMag,
        magSize: activeWeapon.magSize,
      });
      replayManager.recorder.recordEvent({
        t: brRuntime.elapsedTime,
        type: 'reload',
        label: `Reloading ${activeWeapon.code}`,
        actorId: 'player',
        actorName: store.progression.callsign,
        weaponId: activeSlotObj.weaponId,
        isPlayerInvolved: true,
      });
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

    const pressedThisFrame = mouseFirePressedRef.current;
    mouseFirePressedRef.current = false;
    const wantsFire =
      mode === 'playing' &&
      !cs.switching &&
      !cs.reloading &&
      (activeWeapon.automatic ? mouseFireHeldRef.current : pressedThisFrame);

    if (wantsFire && inv.activeUse) {
      cancelActiveUse('Firing');
    }

    if (wantsFire && cs.fireCooldown <= 0) {
      if (activeSlotObj.ammoInMag <= 0) {
        if (pressedThisFrame) startReload();
        cs.fireCooldown = 0.25;
      } else {
        activeSlotObj.ammoInMag -= 1;
        cs.fireCooldown = 1 / activeWeapon.fireRate;
        cs.shotsFired += 1;

        const gt = gueTelemetryRef.current;
        const wCfg = WEAPON_GUE_CONFIGS[activeSlotObj.weaponId];
        const dtSincePrevShotSec = gt.lastShotTimeMs > 0 ? (nowMs - gt.lastShotTimeMs) / 1000 : Infinity;
        const isSustainedFollowUp =
          gt.lastShotWeaponId === activeSlotObj.weaponId &&
          dtSincePrevShotSec <= (wCfg?.burstWindowSec ?? 0.45) &&
          cam.recoilPitchOffset > 0.002 &&
          gt.lastShotKickPitch > 0.0005;

        matchStatsManager.recordWeaponFired(activeSlotObj.weaponId, {
          pelletsFired: activeWeapon.pellets,
          isSustainedFollowUp,
          residualRecoilPitch: isSustainedFollowUp ? cam.recoilPitchOffset : undefined,
          // Negative look pitchDelta means pulling mouse down to compensate positive upward recoil
          manualDownPitch: isSustainedFollowUp ? -gt.pendingPitchDelta : undefined,
          effectiveKickPitch: isSustainedFollowUp ? gt.lastShotKickPitch : undefined,
        });
        gt.pendingPitchDelta = 0;

        rig.triggerMuzzleFlash();
        rig.getMuzzleWorldPosition(tmpMuzzle);
        combatRuntime.muzzleFlashTimer = 0.06;
        combatRuntime.muzzleFlashPos.x = tmpMuzzle.x;
        combatRuntime.muzzleFlashPos.y = tmpMuzzle.y;
        combatRuntime.muzzleFlashPos.z = tmpMuzzle.z;
        combatRuntime.muzzleFlashColor = rig.getMuzzleAccentColor();
        cs.muzzleFlashId += 1;

        audioEngine.playGunshot(activeWeapon.category, 0);

        camera.getWorldDirection(tmpCamDir);
        tmpRight.crossVectors(tmpCamDir, THREE.Object3D.DEFAULT_UP).normalize();
        tmpUp.crossVectors(tmpRight, tmpCamDir).normalize();

        const movePenalty = Math.min(0.025, physOut.horizontalSpeed * 0.003);
        const crouchBonus = p.crouching ? 0.7 : 1.0;
        const baseSpread =
          (isAiming ? activeWeapon.adsSpread : activeWeapon.spread) * crouchBonus +
          movePenalty +
          cs.shotSpreadKick * 0.012;

        let anyHit = false;
        let anyHeadshot = false;
        let anyKill = false;
        let totalDmgDealt = 0;
        let lastVictimLabel: string | undefined;
        let botPelletsHit = 0;
        let botHitDistSum = 0;
        let botAnyHeadshot = false;
        let botAnyKill = false;
        let botDmgDealt = 0;

        for (let pel = 0; pel < activeWeapon.pellets; pel++) {
          const sx = (Math.random() - 0.5) * 2 * baseSpread;
          const sy = (Math.random() - 0.5) * 2 * baseSpread;
          tmpRayDir.copy(tmpCamDir).addScaledVector(tmpRight, sx).addScaledVector(tmpUp, sy).normalize();

          const hit = castCombatRay(
            camera.position,
            tmpRayDir,
            activeWeapon.range,
            world,
            combatRuntime.targets,
            brRuntime.bots,
          );
          const endPoint = hit
            ? hit.point
            : camera.position.clone().addScaledVector(tmpRayDir, activeWeapon.range);

          combatRuntime.tracers.push({
            id: combatRuntime.nextVfxId++,
            sx: tmpMuzzle.x,
            sy: tmpMuzzle.y,
            sz: tmpMuzzle.z,
            ex: endPoint.x,
            ey: endPoint.y,
            ez: endPoint.z,
            color: rig.getMuzzleAccentColor(),
            bornAt: nowMs,
          });

          if (pel === 0 || hit?.botId) {
            replayManager.recorder.recordEvent({
              t: brRuntime.elapsedTime,
              type: 'shot',
              label: `${store.progression.callsign} fired ${activeWeapon.code}`,
              actorId: 'player',
              actorName: store.progression.callsign,
              weaponId: activeSlotObj.weaponId,
              isPlayerInvolved: true,
              sx: tmpMuzzle.x,
              sy: tmpMuzzle.y,
              sz: tmpMuzzle.z,
              ex: endPoint.x,
              ey: endPoint.y,
              ez: endPoint.z,
              color: rig.getMuzzleAccentColor(),
              ix: hit?.point.x,
              iy: hit?.point.y,
              iz: hit?.point.z,
            });
          }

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
              bornAt: nowMs,
            });

            if (hit.botId) {
              const bot = brRuntime.bots.find((b) => b.id === hit.botId);
              if (bot && bot.alive) {
                anyHit = true;
                botPelletsHit += 1;
                botHitDistSum += hit.distance;
                const isHead = hit.kind === 'target_head';
                if (isHead) {
                  anyHeadshot = true;
                  botAnyHeadshot = true;
                  brRuntime.playerHeadshots += 1;
                }
                const falloffStart = activeWeapon.range * 0.55;
                const falloff =
                  hit.distance > falloffStart
                    ? Math.max(0.55, 1 - (hit.distance - falloffStart) / (activeWeapon.range * 0.7))
                    : 1.0;
                const dmg = Math.round(activeWeapon.damage * (isHead ? activeWeapon.headshotMult : 1.0) * falloff);
                const armorAbsorb = Math.min(bot.armor, Math.round(dmg * 0.45));
                bot.armor = Math.max(0, bot.armor - armorAbsorb);
                bot.health -= dmg - armorAbsorb;
                bot.hitFlash = 1.0;
                totalDmgDealt += dmg;
                botDmgDealt += dmg;
                brRuntime.playerDamageDealt += dmg;

                if (bot.health <= 0) {
                  bot.health = 0;
                  bot.alive = false;
                  bot.deathTime = nowMs;
                  anyKill = true;
                  botAnyKill = true;
                  lastVictimLabel = bot.callsign;
                  cs.targetsEliminated += 1;
                  brRuntime.playerKills += 1;
                  // Drop eliminated operative's weapon & a medkit onto the battlefield!
                  combatRuntime.loot.push(
                    createDroppedWeaponItem(bot.weaponId, WEAPONS[bot.weaponId].magSize, bot.x, bot.y, bot.z),
                  );
                  combatRuntime.loot.push(
                    createDroppedStackItem('bandage', 1, bot.x + 0.7, bot.y, bot.z + 0.4),
                  );
                  combatRuntime.lootDirty = true;
                  store.pushKillFeed({
                    killer: 'WARDEN-1',
                    victim: bot.callsign,
                    weapon: activeWeapon.code,
                    headshot: isHead,
                    isPlayerInvolved: true,
                  });
                }
              }
            } else if (hit.targetId) {
              const target = combatRuntime.targets.find((t) => t.id === hit.targetId);
              if (target && target.alive) {
                anyHit = true;
                const isHead = hit.kind === 'target_head';
                if (isHead) anyHeadshot = true;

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
                  target.respawnAt = nowMs + (target.kind === 'range_plate' ? 4000 : 14000);
                  anyKill = true;
                  cs.targetsEliminated += 1;
                }
              }
            }
          }
        }

        if (anyHit) {
          cs.shotsHit += 1;
          if (botPelletsHit > 0) {
            const avgHitDist = botHitDistSum / botPelletsHit;
            matchStatsManager.recordShotHit({
              weaponId: activeSlotObj.weaponId,
              damage: botDmgDealt,
              headshot: botAnyHeadshot,
              killed: botAnyKill,
              victimLabel: lastVictimLabel,
              pelletsHit: botPelletsHit,
              engagementDistanceMeters: avgHitDist,
              eligibleTarget: true,
            });
            replayManager.recorder.recordEvent({
              t: brRuntime.elapsedTime,
              type: botAnyKill ? 'elimination' : 'damage',
              label: botAnyKill
                ? `${store.progression.callsign} eliminated ${lastVictimLabel ?? 'Hostile'}`
                : `${store.progression.callsign} hit hostile (-${botDmgDealt})`,
              detail: `${activeWeapon.code}${botAnyHeadshot ? ' · Headshot' : ''} · ${Math.round(avgHitDist)}m`,
              actorId: 'player',
              actorName: store.progression.callsign,
              targetName: lastVictimLabel,
              weaponId: activeSlotObj.weaponId,
              damage: botDmgDealt,
              headshot: botAnyHeadshot,
              distanceMeters: avgHitDist,
              isPlayerInvolved: true,
            });
          }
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

        const rMult = isAiming ? 0.62 : 1.0;
        const kickP = activeWeapon.recoilPitch * rMult * (p.crouching ? 0.78 : 1.0);
        const kickY = (Math.random() - 0.5) * 2 * activeWeapon.recoilYaw * rMult;
        cam.recoilPitchOffset = Math.min(0.14, cam.recoilPitchOffset + kickP);
        cam.recoilYawOffset += kickY;
        cs.shotSpreadKick = Math.min(1.4, cs.shotSpreadKick + (activeWeapon.category === 'shotgun' ? 0.7 : 0.28));
        gt.lastShotTimeMs = nowMs;
        gt.lastShotWeaponId = activeSlotObj.weaponId;
        gt.lastShotKickPitch = kickP;
      }
    }

    const recDecay = 1 - Math.exp(-10.5 * dt);
    cam.recoilPitchOffset -= cam.recoilPitchOffset * recDecay;
    cam.recoilYawOffset -= cam.recoilYawOffset * recDecay;

    // ---------------- NEARBY LOOT DETECTION & ATOMIC PICKUP [E / F] ----------------
    const cap = getBackpackCapacity(inv.equipment);
    const used = getBackpackUsed(inv.items);
    let bestLootIdx = -1;
    let bestLootDist = 3.6;
    let nearbyCount = 0;

    for (let i = 0; i < combatRuntime.loot.length; i++) {
      const it = combatRuntime.loot[i];
      if (it.collected) continue;
      const d = Math.hypot(it.position[0] - p.x, it.position[2] - p.z);
      if (d < 3.6 && Math.abs(it.position[1] - (p.y + 0.45)) < 2.8) {
        nearbyCount += 1;
        if (d < bestLootDist) {
          bestLootDist = d;
          bestLootIdx = i;
        }
      }
    }

    let nearbyPrompt: NearbyLootPrompt | null = null;
    if (bestLootIdx >= 0 && mode === 'playing') {
      const item = combatRuntime.loot[bestLootIdx];
      const info = getLootDisplayInfo(item);
      let action: NearbyLootPrompt['action'] = 'COLLECT';

      if (item.category === 'weapon') {
        const hasEmptySlot = cs.slots[0] === null || cs.slots[1] === null;
        action = hasEmptySlot ? 'EQUIP' : 'REPLACE';
      } else if (item.category === 'equipment') {
        const eq = item.equipmentId ? EQUIPMENT_ITEMS[item.equipmentId] : null;
        action = eq && inv.equipment[eq.slot] ? 'REPLACE' : 'EQUIP';
      } else if ((item.category === 'medical' || item.category === 'utility') && item.stackItemId) {
        const def = STACK_ITEMS[item.stackItemId];
        if (used + def.weight > cap) {
          action = 'FULL';
        }
      }

      nearbyPrompt = {
        uid: item.uid,
        label: info.name,
        sublabel:
          action === 'REPLACE' && item.category === 'weapon'
            ? `REPLACE ${activeWeapon.name}`
            : action === 'FULL'
              ? `NEED ${STACK_ITEMS[item.stackItemId!].weight} SLOT (${used}/${cap})`
              : info.sublabel,
        action,
        category: item.category,
        catLabel: info.catLabel,
        rarity: item.rarity,
        distance: bestLootDist,
        extraCount: Math.max(0, nearbyCount - 1),
      };
    }

    if (mode === 'playing' && interactQueuedRef.current && bestLootIdx >= 0) {
      interactQueuedRef.current = false;
      const item = combatRuntime.loot[bestLootIdx];

      // Strict atomic guard — impossible to duplicate items!
      if (!item.collected) {
        if (item.category === 'weapon' && item.weaponId) {
          const pickedDef = WEAPONS[item.weaponId];
          const pickedMag = item.ammoInMag ?? pickedDef.magSize;
          let targetSlot: 0 | 1 | 2 = cs.activeSlot;
          let replaced: WeaponSlotState | null = null;

          if (cs.slots[0] === null) targetSlot = 0;
          else if (cs.slots[1] === null) targetSlot = 1;
          else replaced = cs.slots[cs.activeSlot];

          item.collected = true;
          combatRuntime.lootDirty = true;

          if (replaced) {
            const d = dropOffsetPos();
            combatRuntime.loot.push(
              createDroppedWeaponItem(replaced.weaponId, replaced.ammoInMag, d.x, d.y, d.z),
            );
          }

          if (cs.reloading) {
            matchStatsManager.recordReloadInterrupted(activeSlotObj.weaponId);
          }
          cs.slots[targetSlot] = { weaponId: item.weaponId, ammoInMag: pickedMag };
          cs.activeSlot = targetSlot;
          cs.reloading = false;
          cs.switching = false;
          gueTelemetryRef.current.lastShotWeaponId = null;
          gueTelemetryRef.current.pendingPitchDelta = 0;
          rig.equipWeapon(item.weaponId);
          matchStatsManager.recordWeaponSwitched(item.weaponId);
          replayManager.recorder.recordEvent({
            t: brRuntime.elapsedTime,
            type: item.rarity === 'elite' || item.rarity === 'veteran' ? 'rare_loot' : 'weapon_switch',
            label:
              item.rarity === 'elite' || item.rarity === 'veteran'
                ? `Picked up ${pickedDef.name}`
                : `Equipped ${pickedDef.code}`,
            detail: item.rarity.toUpperCase(),
            actorId: 'player',
            actorName: store.progression.callsign,
            weaponId: item.weaponId,
            isPlayerInvolved: true,
          });
          brRuntime.lootCollected += 1;
          audioEngine.playPickup();
          store.pushNotification({
            title: `${pickedDef.name}`,
            detail: replaced ? `Replaced ${WEAPONS[replaced.weaponId].name}` : `Equipped to Slot ${targetSlot + 1}`,
            rarity: item.rarity,
            kind: 'equip',
          });
        } else if (item.category === 'ammo' && item.ammoType) {
          item.collected = true;
          combatRuntime.lootDirty = true;
          const amt = item.amount ?? 30;
          cs.reserveAmmo[item.ammoType] += amt;
          brRuntime.lootCollected += 1;
          audioEngine.playPickup();
          store.pushNotification({
            title: `${AMMO_LABELS[item.ammoType]} ×${amt}`,
            detail: `Reserve: ${cs.reserveAmmo[item.ammoType]}`,
            rarity: item.rarity,
            kind: 'pickup',
          });
        } else if (item.category === 'equipment' && item.equipmentId) {
          const eqDef = EQUIPMENT_ITEMS[item.equipmentId];
          const prevEq = inv.equipment[eqDef.slot];
          item.collected = true;
          combatRuntime.lootDirty = true;

          if (prevEq) {
            const d = dropOffsetPos();
            combatRuntime.loot.push(createDroppedEquipmentItem(prevEq, d.x, d.y, d.z));
          }

          inv.equipment[eqDef.slot] = item.equipmentId;
          if (eqDef.slot === 'vest') {
            const newMax = eqDef.maxArmor ?? 40;
            playerTelemetry.maxArmor = newMax;
            playerTelemetry.armor = Math.max(playerTelemetry.armor, Math.round(newMax * 0.75));
          }
          brRuntime.lootCollected += 1;
          audioEngine.playPickup();
          store.pushNotification({
            title: eqDef.name.toUpperCase(),
            detail: prevEq ? `Replaced ${EQUIPMENT_ITEMS[prevEq].name}` : eqDef.slot.toUpperCase() + ' EQUIPPED',
            rarity: eqDef.rarity,
            kind: 'equip',
          });
        } else if ((item.category === 'medical' || item.category === 'utility') && item.stackItemId) {
          const def = STACK_ITEMS[item.stackItemId];
          const qty = item.amount ?? 1;
          const freeSlots = cap - used;
          const canFit = Math.floor(freeSlots / def.weight);

          if (canFit <= 0) {
            store.pushNotification({
              title: 'BACKPACK FULL',
              detail: `Drop items [Tab] or equip a larger pack`,
              rarity: 'standard',
              kind: 'warn',
            });
          } else {
            const taken = Math.min(qty, canFit);
            inv.items[item.stackItemId] = (inv.items[item.stackItemId] ?? 0) + taken;
            if (taken >= qty) {
              item.collected = true;
            } else {
              item.amount = qty - taken;
            }
            combatRuntime.lootDirty = true;
            brRuntime.lootCollected += 1;
            audioEngine.playPickup();
            store.pushNotification({
              title: `${def.name}${taken > 1 ? ` ×${taken}` : ''}`,
              detail: taken < qty ? `Partial pickup (${qty - taken} left)` : 'Added to backpack [Tab]',
              rarity: def.rarity,
              kind: 'pickup',
            });
          }
        }
      }
    } else {
      interactQueuedRef.current = false;
    }

    // ---------------- CHARACTER ORIENTATION & ANIMATION ----------------
    if (mode === 'playing') {
      if (isAiming || mouseFireHeldRef.current) {
        cam.charYaw = dampAngle(cam.charYaw, cam.yaw, 18.0, dt);
      } else if (Math.hypot(physOut.desiredDirX, physOut.desiredDirZ) > 0.12) {
        const targetYaw = Math.atan2(-physOut.desiredDirX, -physOut.desiredDirZ);
        cam.charYaw = dampAngle(cam.charYaw, targetYaw, p.crouching ? 9.5 : 12.5, dt);
      }
    }

    rig.root.position.set(p.x, p.y, p.z);
    rig.root.rotation.y = cam.charYaw;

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

    if (mode === 'title' || mode === 'countdown') {
      const tab = store.lobbyTab;
      const isInspectTab = mode === 'title' && (tab === 'operative' || tab === 'loadout');
      const cdFrac = mode === 'countdown' ? Math.max(0, brRuntime.countdownRemaining / 4.0) : 1.0;
      cam.titleOrbitAngle += dt * (isInspectTab ? 0.0 : 0.16);
      // Showcase character on right-center of screen so left lobby panel never covers your operative!
      const dist = mode === 'countdown' ? 4.8 + cdFrac * 18.0 : isInspectTab ? 3.55 : 4.55;
      const heightOff =
        mode === 'countdown'
          ? 2.4 + cdFrac * 16.0
          : isInspectTab
            ? 1.55
            : 1.9 + Math.sin(cam.titleOrbitAngle * 0.65) * 0.12;
      const orbitYaw =
        mode === 'countdown'
          ? cdFrac * 0.9
          : isInspectTab
            ? 2.85 + playerTelemetry.lobbySpinOffset
            : 2.75 + Math.sin(cam.titleOrbitAngle) * 0.35 + playerTelemetry.lobbySpinOffset;
      const rawCamX = p.x + Math.sin(orbitYaw) * dist;
      const rawCamY = p.y + heightOff;
      const rawCamZ = p.z + Math.cos(orbitYaw) * dist;
      cam.smoothPos.lerp(new THREE.Vector3(rawCamX, rawCamY, rawCamZ), 1 - Math.exp(-5.5 * dt));
      const lookX = mode === 'title' ? p.x + (isInspectTab ? 0.55 : 0.85) : p.x + 0.35;
      const lookY = mode === 'title' ? p.y + (isInspectTab ? 1.24 : 1.28) : p.y + 1.5;
      cam.smoothLook.lerp(new THREE.Vector3(lookX, lookY, p.z), 1 - Math.exp(-6 * dt));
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
        pivotX, pivotY, pivotZ, desiredX, desiredY, desiredZ, world, 0.95, 0.3,
      );

      const camPosLerp = 1 - Math.exp(-(isAiming ? 22 : 16) * dt);
      cam.smoothPos.x += (safeX - cam.smoothPos.x) * camPosLerp;
      cam.smoothPos.y += (safeY - cam.smoothPos.y) * camPosLerp;
      cam.smoothPos.z += (safeZ - cam.smoothPos.z) * camPosLerp;

      const lookLerp = 1 - Math.exp(-26 * dt);
      cam.smoothLook.x += (pivotX + lookDirX * 18.0 - cam.smoothLook.x) * lookLerp;
      cam.smoothLook.y += (pivotY + lookDirY * 18.0 - cam.smoothLook.y) * lookLerp;
      cam.smoothLook.z += (pivotZ + lookDirZ * 18.0 - cam.smoothLook.z) * lookLerp;

      camera.position.copy(cam.smoothPos);
      camera.lookAt(cam.smoothLook);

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

    // Update high-frequency telemetry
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

    const spreadPx =
      (isAiming ? 4 : 9) +
      activeWeapon.spread * 190 * (isAiming ? 0.35 : 1) +
      physOut.horizontalSpeed * 1.45 +
      (!p.grounded ? 9 : 0) +
      cs.shotSpreadKick * 10 -
      (p.crouching ? 3 : 0);

    // Throttled HUD + Inventory sync (~16Hz)
    cam.hudTimer += dt;
    if (cam.hudTimer >= 0.06) {
      cam.hudTimer = 0;
      const sector = getSectorInfo(p.x, p.z);
      store.pruneNotifications();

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
        hitHurtFlash: cam.hurtFlash,
      });

      store.updateInventory({
        items: { ...inv.items },
        equipment: { ...inv.equipment },
        capacity: cap,
        used,
        maxArmor: getMaxArmor(inv.equipment),
        activeUse: inv.activeUse
          ? {
              itemId: inv.activeUse.itemId,
              label: STACK_ITEMS[inv.activeUse.itemId].name,
              progress: Math.min(1, inv.activeUse.elapsed / Math.max(0.1, inv.activeUse.duration)),
              timeLeft: Math.max(0, inv.activeUse.duration - inv.activeUse.elapsed),
            }
          : null,
        reconRemaining: Math.max(0, (playerTelemetry.reconActiveUntil - nowMs) / 1000),
        staminaBoostRemaining: Math.max(0, (playerTelemetry.staminaBoostUntil - nowMs) / 1000),
        lootSeed: combatRuntime.lootSeed,
      });
    }
  });

  return rigRef.current ? <primitive object={rigRef.current.root} /> : null;
};
