import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { audioEngine } from '../game/audio';
import { CombatTarget, createInitialTargets } from '../game/combatEngine';
import { EQUIPMENT_ITEMS, RARITY_META, WorldLootItem } from '../game/lootSystem';
import { createWeaponModel } from '../game/weaponModels';
import { getWorldData } from '../game/worldData';
import { brRuntime, combatRuntime, playerTelemetry, useGameStore } from '../store/gameStore';
import { WeaponId } from '../types/game';

/** Sculpted rotating 3D weapon pickup mesh */
const WeaponPickupMesh: React.FC<{ weaponId: WeaponId }> = ({ weaponId }) => {
  const rig = useMemo(() => createWeaponModel(weaponId), [weaponId]);
  useEffect(() => () => rig.dispose(), [rig]);
  return (
    <group scale={[1.38, 1.38, 1.38]} position={[0, 0.28, 0]} rotation={[0.12, 0, -0.18]}>
      <primitive object={rig.group} />
    </group>
  );
};

/** Distinct grounded 3D tactical loot pickup item across all 5 categories & 4 rarities */
const LootPickupMesh: React.FC<{ item: WorldLootItem }> = ({ item }) => {
  const spinRef = useRef<THREE.Group>(null);
  const rarityColor = RARITY_META[item.rarity].color;

  useFrame((state) => {
    if (!spinRef.current) return;
    const t = state.clock.elapsedTime;
    spinRef.current.rotation.y = t * (item.category === 'weapon' ? 1.1 : 0.85) + item.position[0] * 0.25;
    spinRef.current.position.y = Math.sin(t * 2.2 + item.position[2] * 0.4) * 0.055;
  });

  const eqSlot = item.equipmentId ? EQUIPMENT_ITEMS[item.equipmentId].slot : null;

  return (
    <group position={item.position}>
      {/* Ground supply pad + rarity halo ring */}
      <mesh position={[0, -0.24, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.42, 0.56, 24]} />
        <meshBasicMaterial color={rarityColor} transparent opacity={0.72} side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[0, -0.25, 0]}>
        <cylinderGeometry args={[0.42, 0.46, 0.055, 16]} />
        <meshStandardMaterial color="#1d211e" roughness={0.85} metalness={0.35} />
      </mesh>
      {/* Subtle vertical rarity marker beam for elite/prototype items */}
      {(item.rarity === 'elite' || item.rarity === 'veteran') && (
        <mesh position={[0, 0.65, 0]}>
          <cylinderGeometry args={[0.025, 0.14, 1.8, 10, 1, true]} />
          <meshBasicMaterial
            color={rarityColor}
            transparent
            opacity={0.14}
            side={THREE.DoubleSide}
            depthWrite={false}
            blending={THREE.AdditiveBlending}
          />
        </mesh>
      )}

      <group ref={spinRef}>
        {/* WEAPONS */}
        {item.category === 'weapon' && item.weaponId && <WeaponPickupMesh weaponId={item.weaponId} />}

        {/* AMMUNITION */}
        {item.category === 'ammo' && (
          <group position={[0, 0.15, 0]}>
            <mesh castShadow>
              <boxGeometry args={[0.46, 0.28, 0.34]} />
              <meshStandardMaterial color="#485239" roughness={0.72} metalness={0.28} />
            </mesh>
            <mesh position={[0, 0.15, 0]}>
              <boxGeometry args={[0.48, 0.05, 0.1]} />
              <meshStandardMaterial color={rarityColor} roughness={0.4} metalness={0.5} />
            </mesh>
          </group>
        )}

        {/* MEDICAL: Medkit / Trauma Patch / Nano-Injector */}
        {item.category === 'medical' && item.stackItemId === 'medkit' && (
          <group position={[0, 0.17, 0]}>
            <mesh castShadow>
              <boxGeometry args={[0.44, 0.3, 0.3]} />
              <meshStandardMaterial color="#cfd4ce" roughness={0.52} metalness={0.18} />
            </mesh>
            <mesh position={[0, 0, 0.155]}>
              <boxGeometry args={[0.18, 0.06, 0.02]} />
              <meshStandardMaterial color="#2f854d" emissive="#2f854d" emissiveIntensity={0.45} />
            </mesh>
            <mesh position={[0, 0, 0.155]}>
              <boxGeometry args={[0.06, 0.18, 0.02]} />
              <meshStandardMaterial color="#2f854d" emissive="#2f854d" emissiveIntensity={0.45} />
            </mesh>
          </group>
        )}

        {item.category === 'medical' && item.stackItemId === 'bandage' && (
          <mesh position={[0, 0.14, 0]} rotation={[0.4, 0, Math.PI * 0.5]} castShadow>
            <cylinderGeometry args={[0.13, 0.13, 0.3, 14]} />
            <meshStandardMaterial color="#c4bfb0" roughness={0.9} metalness={0.0} />
          </mesh>
        )}

        {item.category === 'medical' && item.stackItemId === 'nano_injector' && (
          <group position={[0, 0.22, 0]} rotation={[0, 0, 0.35]}>
            <mesh castShadow>
              <cylinderGeometry args={[0.055, 0.055, 0.36, 12]} />
              <meshStandardMaterial color="#2d3438" roughness={0.35} metalness={0.75} />
            </mesh>
            <mesh position={[0, 0.04, 0]}>
              <cylinderGeometry args={[0.06, 0.06, 0.14, 12]} />
              <meshStandardMaterial color="#58c2c9" emissive="#39a2ab" emissiveIntensity={0.9} />
            </mesh>
          </group>
        )}

        {/* UTILITY: Armor Plate / Stamina Ration / Recon Beacon */}
        {item.category === 'utility' && item.stackItemId === 'armor_plate' && (
          <group position={[0, 0.18, 0]}>
            <mesh castShadow>
              <boxGeometry args={[0.34, 0.4, 0.09]} />
              <meshStandardMaterial color="#3c4c59" roughness={0.42} metalness={0.68} />
            </mesh>
            <mesh position={[0, 0, 0.05]}>
              <boxGeometry args={[0.24, 0.28, 0.02]} />
              <meshStandardMaterial color="#222a30" roughness={0.35} metalness={0.78} />
            </mesh>
          </group>
        )}

        {item.category === 'utility' && item.stackItemId === 'stamina_ration' && (
          <group position={[0, 0.16, 0]}>
            <mesh castShadow>
              <cylinderGeometry args={[0.12, 0.12, 0.32, 12]} />
              <meshStandardMaterial color="#9e8755" roughness={0.55} metalness={0.3} />
            </mesh>
            <mesh position={[0, 0.17, 0]}>
              <cylinderGeometry args={[0.09, 0.11, 0.05, 12]} />
              <meshStandardMaterial color="#222624" roughness={0.5} metalness={0.6} />
            </mesh>
          </group>
        )}

        {item.category === 'utility' && item.stackItemId === 'recon_beacon' && (
          <group position={[0, 0.18, 0]}>
            <mesh castShadow>
              <cylinderGeometry args={[0.16, 0.2, 0.2, 8]} />
              <meshStandardMaterial color="#2b3336" roughness={0.45} metalness={0.72} />
            </mesh>
            <mesh position={[0, 0.18, 0]}>
              <cylinderGeometry args={[0.02, 0.02, 0.26, 8]} />
              <meshStandardMaterial color="#5c6668" metalness={0.8} roughness={0.35} />
            </mesh>
            <mesh position={[0, 0.32, 0]}>
              <sphereGeometry args={[0.055, 10, 8]} />
              <meshStandardMaterial color="#6ca0cc" emissive="#58b0f0" emissiveIntensity={1.6} />
            </mesh>
          </group>
        )}

        {/* EQUIPMENT: Ballistic Vest / Helmet / Tactical Backpack */}
        {item.category === 'equipment' && eqSlot === 'vest' && (
          <group position={[0, 0.24, 0]}>
            <mesh castShadow>
              <capsuleGeometry args={[0.2, 0.18, 6, 12]} />
              <meshStandardMaterial color="#3c4c52" roughness={0.62} metalness={0.36} />
            </mesh>
            <mesh position={[0, 0.04, 0.15]}>
              <boxGeometry args={[0.26, 0.28, 0.06]} />
              <meshStandardMaterial color={rarityColor} roughness={0.48} metalness={0.45} />
            </mesh>
          </group>
        )}

        {item.category === 'equipment' && eqSlot === 'helmet' && (
          <group position={[0, 0.18, 0]}>
            <mesh castShadow>
              <sphereGeometry args={[0.22, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.65]} />
              <meshStandardMaterial color="#3b4338" roughness={0.48} metalness={0.38} />
            </mesh>
            <mesh position={[0, -0.02, 0.01]} rotation={[Math.PI * 0.5, 0, 0]}>
              <torusGeometry args={[0.2, 0.022, 6, 16]} />
              <meshStandardMaterial color={rarityColor} roughness={0.4} metalness={0.5} />
            </mesh>
          </group>
        )}

        {item.category === 'equipment' && eqSlot === 'backpack' && (
          <group position={[0, 0.22, 0]}>
            <mesh castShadow>
              <capsuleGeometry args={[0.18, 0.24, 6, 12]} />
              <meshStandardMaterial color="#59503d" roughness={0.85} metalness={0.12} />
            </mesh>
            <mesh position={[0, 0.18, 0]} rotation={[0, 0, Math.PI * 0.5]}>
              <cylinderGeometry args={[0.07, 0.07, 0.34, 10]} />
              <meshStandardMaterial color={rarityColor} roughness={0.6} metalness={0.22} />
            </mesh>
          </group>
        )}
      </group>
    </group>
  );
};

/** Fictional Armored Patrol Sentinel Drone (combat target with head sensor + torso armor + gentle pulse fire) */
const SentinelTargetMesh: React.FC<{ target: CombatTarget }> = ({ target }) => {
  const rootRef = useRef<THREE.Group>(null);
  const ringRef = useRef<THREE.Mesh>(null);
  const hpFillRef = useRef<THREE.Mesh>(null);
  const hpGroupRef = useRef<THREE.Group>(null);
  const bodyMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const eyeMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const fireTimerRef = useRef(2.0 + Math.random() * 1.8);

  useFrame((state, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const g = rootRef.current;
    if (!g) return;
    g.visible = target.alive;
    if (!target.alive) return;

    g.position.set(target.x, target.y, target.z);
    if (ringRef.current) {
      ringRef.current.rotation.y = state.clock.elapsedTime * 2.1 + target.patrolPhase;
    }

    if (bodyMatRef.current) {
      bodyMatRef.current.emissive.set(target.hitFlash > 0 ? '#d98a4a' : '#000000');
      bodyMatRef.current.emissiveIntensity = target.hitFlash > 0 ? target.hitFlash * 2.0 : 0;
    }
    if (eyeMatRef.current) {
      eyeMatRef.current.emissiveIntensity = target.hitFlash > 0 ? 4.0 : 1.7;
    }

    if (hpGroupRef.current && hpFillRef.current) {
      const damaged = target.health < target.maxHealth;
      hpGroupRef.current.visible = damaged;
      if (damaged) {
        hpGroupRef.current.lookAt(state.camera.position);
        const frac = Math.max(0.01, target.health / target.maxHealth);
        hpFillRef.current.scale.x = frac;
        hpFillRef.current.position.x = -(1 - frac) * 0.42;
      }
    }

    // Gentle defense pulse only in free-play (disabled during BR match so AI operatives lead combat)
    const mode = useGameStore.getState().mode;
    if (mode === 'playing' && !brRuntime.active) {
      const dist = Math.hypot(playerTelemetry.x - target.x, playerTelemetry.z - target.z);
      if (dist < 17 && dist > 1.5 && (target.health < target.maxHealth || dist < 11)) {
        fireTimerRef.current -= dt;
        if (fireTimerRef.current <= 0) {
          fireTimerRef.current = 2.8 + Math.random() * 1.4;
          const now = performance.now();
          combatRuntime.tracers.push({
            id: combatRuntime.nextVfxId++,
            sx: target.x,
            sy: target.y + target.headOffsetY,
            sz: target.z,
            ex: playerTelemetry.x,
            ey: playerTelemetry.y + 1.15,
            ez: playerTelemetry.z,
            color: '#ff5247',
            bornAt: now,
          });
          audioEngine.playGunshot('pistol', dist);

          // Split pulse damage across armor & health (safe floor at 10 HP for Phase 3 prototype testing!)
          const rawDmg = 10;
          const armorAbsorb = Math.min(playerTelemetry.armor, Math.round(rawDmg * 0.55));
          const hpDmg = rawDmg - armorAbsorb;
          playerTelemetry.armor = Math.max(0, playerTelemetry.armor - armorAbsorb);
          playerTelemetry.health = Math.max(10, playerTelemetry.health - hpDmg);
          playerTelemetry.pendingHurtFlash = 0.75;
        }
      }
    }
  });

  return (
    <group ref={rootRef} name={target.id}>
      <mesh position={[0, 0.08, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.38, 0.52, 20]} />
        <meshBasicMaterial color="#c44747" transparent opacity={0.45} side={THREE.DoubleSide} />
      </mesh>
      <mesh ref={ringRef} position={[0, 0.72, 0]} rotation={[Math.PI * 0.5, 0, 0]}>
        <torusGeometry args={[0.56, 0.045, 8, 18]} />
        <meshStandardMaterial color="#3b4244" roughness={0.45} metalness={0.78} />
      </mesh>
      <mesh position={[0, 1.05, 0]} castShadow receiveShadow>
        <capsuleGeometry args={[0.36, 0.58, 8, 14]} />
        <meshStandardMaterial ref={bodyMatRef} color="#414842" roughness={0.5} metalness={0.62} />
      </mesh>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * 0.44, 1.24, 0]} castShadow>
          <capsuleGeometry args={[0.1, 0.28, 5, 8]} />
          <meshStandardMaterial color="#2a2f2d" roughness={0.45} metalness={0.72} />
        </mesh>
      ))}
      <mesh position={[0, target.headOffsetY, 0]} castShadow>
        <sphereGeometry args={[target.headRadius, 14, 12]} />
        <meshStandardMaterial color="#222628" roughness={0.35} metalness={0.78} />
      </mesh>
      <mesh position={[0, target.headOffsetY, 0]}>
        <torusGeometry args={[target.headRadius + 0.01, 0.035, 8, 16]} />
        <meshStandardMaterial
          ref={eyeMatRef}
          color="#d94141"
          emissive="#ff3636"
          emissiveIntensity={1.7}
          roughness={0.2}
        />
      </mesh>
      <group ref={hpGroupRef} position={[0, 2.38, 0]} visible={false}>
        <mesh>
          <planeGeometry args={[0.88, 0.11]} />
          <meshBasicMaterial color="#0e100f" transparent opacity={0.8} side={THREE.DoubleSide} />
        </mesh>
        <mesh ref={hpFillRef} position={[0, 0, 0.008]}>
          <planeGeometry args={[0.84, 0.07]} />
          <meshBasicMaterial color="#d94141" side={THREE.DoubleSide} />
        </mesh>
      </group>
    </group>
  );
};

/** Firing Range steel plate target with knock-down animation */
const RangePlateMesh: React.FC<{ target: CombatTarget }> = ({ target }) => {
  const pivotRef = useRef<THREE.Group>(null);
  const plateMatRef = useRef<THREE.MeshStandardMaterial>(null);

  useFrame((_, delta) => {
    const g = pivotRef.current;
    if (!g) return;
    const goalX = target.alive ? 0 : Math.PI * 0.48;
    g.rotation.x += (goalX - g.rotation.x) * (1 - Math.exp(-12 * Math.min(delta, 0.05)));
    if (plateMatRef.current) {
      plateMatRef.current.emissive.set(target.hitFlash > 0 ? '#ffd28a' : '#000000');
      plateMatRef.current.emissiveIntensity = target.hitFlash * 2.2;
    }
  });

  return (
    <group position={[target.x, target.baseY, target.z]}>
      <group ref={pivotRef}>
        <mesh position={[0, 1.32, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.72, 0.78, 0.09]} />
          <meshStandardMaterial ref={plateMatRef} color="#687275" roughness={0.44} metalness={0.78} />
        </mesh>
        <mesh position={[0, target.headOffsetY, 0]} rotation={[Math.PI * 0.5, 0, 0]} castShadow>
          <cylinderGeometry args={[target.headRadius, target.headRadius, 0.09, 14]} />
          <meshStandardMaterial color="#b83838" roughness={0.45} metalness={0.5} />
        </mesh>
      </group>
    </group>
  );
};

/** Live ballistic tracers, surface impact bursts & momentary muzzle point light (shared pooled geometries — zero leaks!) */
const CombatVfxLayer: React.FC = () => {
  const muzzleLightRef = useRef<THREE.PointLight>(null);
  const [renderTick, setRenderTick] = useState(0);

  const shared = useMemo(() => {
    const tracerGeo = new THREE.CylinderGeometry(0.018, 0.012, 1.0, 5);
    const impactGeo = new THREE.DodecahedronGeometry(0.16, 0);
    const up = new THREE.Vector3(0, 1, 0);
    return { tracerGeo, impactGeo, up };
  }, []);

  useEffect(() => {
    return () => {
      shared.tracerGeo.dispose();
      shared.impactGeo.dispose();
    };
  }, [shared]);

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const now = performance.now();

    if (muzzleLightRef.current) {
      if (combatRuntime.muzzleFlashTimer > 0) {
        combatRuntime.muzzleFlashTimer -= dt;
        muzzleLightRef.current.visible = true;
        muzzleLightRef.current.position.set(
          combatRuntime.muzzleFlashPos.x,
          combatRuntime.muzzleFlashPos.y,
          combatRuntime.muzzleFlashPos.z,
        );
        muzzleLightRef.current.color.set(combatRuntime.muzzleFlashColor);
        muzzleLightRef.current.intensity = 4.2 * (combatRuntime.muzzleFlashTimer / 0.06);
      } else {
        muzzleLightRef.current.visible = false;
      }
    }

    const prevT = combatRuntime.tracers.length;
    const prevI = combatRuntime.impacts.length;
    // Cap max concurrent VFX bursts to keep frame times deterministic under heavy firefights
    if (combatRuntime.tracers.length > 28) combatRuntime.tracers.splice(0, combatRuntime.tracers.length - 28);
    if (combatRuntime.impacts.length > 32) combatRuntime.impacts.splice(0, combatRuntime.impacts.length - 32);
    combatRuntime.tracers = combatRuntime.tracers.filter((t) => now - t.bornAt < 110);
    combatRuntime.impacts = combatRuntime.impacts.filter((imp) => now - imp.bornAt < 280);
    if (
      prevT !== combatRuntime.tracers.length ||
      prevI !== combatRuntime.impacts.length ||
      combatRuntime.tracers.length > 0 ||
      combatRuntime.impacts.length > 0
    ) {
      setRenderTick((v) => (v + 1) % 10000);
    }
  });

  void renderTick;
  const now = performance.now();
  const sTmp = new THREE.Vector3();
  const eTmp = new THREE.Vector3();
  const dTmp = new THREE.Vector3();
  const qTmp = new THREE.Quaternion();

  return (
    <group name="CombatVfx">
      <pointLight ref={muzzleLightRef} distance={9} decay={2} visible={false} />
      {combatRuntime.tracers.map((t) => {
        sTmp.set(t.sx, t.sy, t.sz);
        eTmp.set(t.ex, t.ey, t.ez);
        dTmp.subVectors(eTmp, sTmp);
        const len = Math.max(0.1, dTmp.length());
        const mx = (t.sx + t.ex) * 0.5;
        const my = (t.sy + t.ey) * 0.5;
        const mz = (t.sz + t.ez) * 0.5;
        dTmp.divideScalar(len);
        qTmp.setFromUnitVectors(shared.up, dTmp);
        const alpha = Math.max(0, 1 - (now - t.bornAt) / 110);
        return (
          <mesh
            key={t.id}
            geometry={shared.tracerGeo}
            position={[mx, my, mz]}
            quaternion={[qTmp.x, qTmp.y, qTmp.z, qTmp.w]}
            scale={[1, len, 1]}
          >
            <meshBasicMaterial
              color={t.color}
              transparent
              opacity={alpha * 0.9}
              blending={THREE.AdditiveBlending}
              depthWrite={false}
            />
          </mesh>
        );
      })}
      {combatRuntime.impacts.map((imp) => {
        const age = Math.min(1, (now - imp.bornAt) / 280);
        const scale = 0.25 + age * 0.95;
        const isHot = imp.kind === 'metal' || imp.kind === 'target_body' || imp.kind === 'target_head';
        const col =
          imp.kind === 'target_head'
            ? '#ff4d3b'
            : imp.kind === 'target_body' || imp.kind === 'metal'
              ? '#f5c26b'
              : '#b5b0a2';
        return (
          <mesh key={imp.id} geometry={shared.impactGeo} position={[imp.x, imp.y, imp.z]} scale={scale}>
            <meshBasicMaterial
              color={col}
              transparent
              opacity={(1 - age) * 0.85}
              blending={isHot ? THREE.AdditiveBlending : THREE.NormalBlending}
              depthWrite={false}
            />
          </mesh>
        );
      })}
    </group>
  );
};

export const CombatWorld: React.FC = () => {
  const world = useMemo(() => getWorldData(), []);
  const [lootSnapshot, setLootSnapshot] = useState<WorldLootItem[]>(() =>
    combatRuntime.loot.filter((l) => !l.collected),
  );
  const [targetsReady, setTargetsReady] = useState(false);

  useEffect(() => {
    if (combatRuntime.targets.length === 0) {
      combatRuntime.targets = createInitialTargets(world);
    }
    setTargetsReady(true);
  }, [world]);

  useFrame((state, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const now = performance.now();

    if (combatRuntime.lootDirty) {
      combatRuntime.lootDirty = false;
      setLootSnapshot(combatRuntime.loot.filter((l) => !l.collected));
    }

    const tSec = state.clock.elapsedTime;
    for (let i = 0; i < combatRuntime.targets.length; i++) {
      const tg = combatRuntime.targets[i];
      if (!tg.alive) {
        if (now >= tg.respawnAt) {
          tg.alive = true;
          tg.health = tg.maxHealth;
          tg.hitFlash = 0;
        }
        continue;
      }
      if (tg.hitFlash > 0) {
        tg.hitFlash = Math.max(0, tg.hitFlash - dt * 5.0);
      }
      if (tg.kind === 'sentinel') {
        const ang = tSec * tg.patrolSpeed + tg.patrolPhase;
        tg.x = tg.homeX + Math.cos(ang) * tg.patrolRadius;
        tg.z = tg.homeZ + Math.sin(ang * 0.7) * tg.patrolRadius * 0.55;
        tg.y = tg.baseY + 0.14 + Math.sin(tSec * 2.4 + tg.patrolPhase) * 0.1;
      }
    }
  });

  const mode = useGameStore((s) => s.mode);
  if (mode === 'replay') return null;

  return (
    <group name="CombatWorld">
      {lootSnapshot.map((item) => (
        <LootPickupMesh key={item.uid} item={item} />
      ))}

      {targetsReady &&
        combatRuntime.targets.map((tg) =>
          tg.kind === 'sentinel' ? (
            <SentinelTargetMesh key={tg.id} target={tg} />
          ) : (
            <RangePlateMesh key={tg.id} target={tg} />
          ),
        )}

      <CombatVfxLayer />
    </group>
  );
};
