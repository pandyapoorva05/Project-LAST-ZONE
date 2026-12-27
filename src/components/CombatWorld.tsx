import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { CombatTarget, createInitialTargets } from '../game/combatEngine';
import { createWeaponModel } from '../game/weaponModels';
import { getWorldData } from '../game/worldData';
import { combatRuntime } from '../store/gameStore';
import { LootSpawn, WeaponId } from '../types/game';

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

/** Grounded tactical loot pickup item (weapon, ammo, medkit, bandage, armor) */
const LootPickupItem: React.FC<{ item: LootSpawn }> = ({ item }) => {
  const spinRef = useRef<THREE.Group>(null);
  const ringColor =
    item.kind === 'weapon'
      ? '#c9a96d'
      : item.kind === 'ammo'
        ? '#8a9966'
        : item.kind === 'medkit'
          ? '#6ea87d'
          : item.kind === 'armor'
            ? '#6492b0'
            : '#b5aa8e';

  useFrame((state) => {
    if (!spinRef.current) return;
    const t = state.clock.elapsedTime;
    spinRef.current.rotation.y = t * (item.kind === 'weapon' ? 1.15 : 0.85) + item.position[0] * 0.3;
    spinRef.current.position.y = Math.sin(t * 2.2 + item.position[2] * 0.4) * 0.06;
  });

  return (
    <group position={item.position}>
      {/* Ground supply pad & subtle tactical ring */}
      <mesh position={[0, -0.24, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.42, 0.56, 24]} />
        <meshBasicMaterial color={ringColor} transparent opacity={0.62} side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[0, -0.25, 0]}>
        <cylinderGeometry args={[0.42, 0.46, 0.06, 16]} />
        <meshStandardMaterial color="#1f2320" roughness={0.85} metalness={0.35} />
      </mesh>

      <group ref={spinRef}>
        {item.kind === 'weapon' && item.weaponId && <WeaponPickupMesh weaponId={item.weaponId} />}

        {item.kind === 'ammo' && (
          <group position={[0, 0.14, 0]}>
            <mesh castShadow>
              <boxGeometry args={[0.46, 0.28, 0.34]} />
              <meshStandardMaterial color="#485239" roughness={0.72} metalness={0.28} />
            </mesh>
            <mesh position={[0, 0.145, 0]}>
              <boxGeometry args={[0.48, 0.05, 0.09]} />
              <meshStandardMaterial color="#c2a96d" roughness={0.5} metalness={0.4} />
            </mesh>
          </group>
        )}

        {item.kind === 'medkit' && (
          <group position={[0, 0.16, 0]}>
            <mesh castShadow>
              <boxGeometry args={[0.42, 0.3, 0.3]} />
              <meshStandardMaterial color="#cfd4ce" roughness={0.55} metalness={0.18} />
            </mesh>
            <mesh position={[0, 0, 0.155]}>
              <boxGeometry args={[0.18, 0.06, 0.02]} />
              <meshStandardMaterial color="#2f7d49" emissive="#2f7d49" emissiveIntensity={0.4} />
            </mesh>
            <mesh position={[0, 0, 0.155]}>
              <boxGeometry args={[0.06, 0.18, 0.02]} />
              <meshStandardMaterial color="#2f7d49" emissive="#2f7d49" emissiveIntensity={0.4} />
            </mesh>
          </group>
        )}

        {item.kind === 'bandage' && (
          <mesh position={[0, 0.14, 0]} rotation={[0.4, 0, Math.PI * 0.5]} castShadow>
            <cylinderGeometry args={[0.13, 0.13, 0.28, 12]} />
            <meshStandardMaterial color="#b9b5a6" roughness={0.9} metalness={0.0} />
          </mesh>
        )}

        {item.kind === 'armor' && (
          <group position={[0, 0.2, 0]}>
            <mesh castShadow>
              <capsuleGeometry args={[0.19, 0.16, 6, 12]} />
              <meshStandardMaterial color="#3c5261" roughness={0.48} metalness={0.55} />
            </mesh>
            <mesh position={[0, 0.04, 0.14]}>
              <boxGeometry args={[0.24, 0.26, 0.05]} />
              <meshStandardMaterial color="#222d36" roughness={0.4} metalness={0.72} />
            </mesh>
          </group>
        )}
      </group>
    </group>
  );
};

/** Fictional Armored Patrol Sentinel Drone (combat target with head sensor + torso armor) */
const SentinelTargetMesh: React.FC<{ target: CombatTarget }> = ({ target }) => {
  const rootRef = useRef<THREE.Group>(null);
  const ringRef = useRef<THREE.Mesh>(null);
  const hpFillRef = useRef<THREE.Mesh>(null);
  const hpGroupRef = useRef<THREE.Group>(null);
  const bodyMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const eyeMatRef = useRef<THREE.MeshStandardMaterial>(null);

  useFrame((state) => {
    const g = rootRef.current;
    if (!g) return;
    g.visible = target.alive;
    if (!target.alive) return;

    g.position.set(target.x, target.y, target.z);
    if (ringRef.current) {
      ringRef.current.rotation.y = state.clock.elapsedTime * 2.1 + target.patrolPhase;
    }

    // Hit flash feedback
    if (bodyMatRef.current) {
      bodyMatRef.current.emissive.set(target.hitFlash > 0 ? '#d98a4a' : '#000000');
      bodyMatRef.current.emissiveIntensity = target.hitFlash > 0 ? target.hitFlash * 2.0 : 0;
    }
    if (eyeMatRef.current) {
      eyeMatRef.current.emissiveIntensity = target.hitFlash > 0 ? 4.0 : 1.7;
    }

    // Diegetic HP bar faces camera when damaged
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
  });

  return (
    <group ref={rootRef} name={target.id}>
      {/* Hover thruster base shadow ring */}
      <mesh position={[0, 0.08, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.38, 0.52, 20]} />
        <meshBasicMaterial color="#c44747" transparent opacity={0.45} side={THREE.DoubleSide} />
      </mesh>

      {/* Stabilizer gyro ring */}
      <mesh ref={ringRef} position={[0, 0.72, 0]} rotation={[Math.PI * 0.5, 0, 0]}>
        <torusGeometry args={[0.56, 0.045, 8, 18]} />
        <meshStandardMaterial color="#3b4244" roughness={0.45} metalness={0.78} />
      </mesh>

      {/* Armored torso chassis */}
      <mesh position={[0, 1.05, 0]} castShadow receiveShadow>
        <capsuleGeometry args={[0.36, 0.58, 8, 14]} />
        <meshStandardMaterial ref={bodyMatRef} color="#414842" roughness={0.5} metalness={0.62} />
      </mesh>

      {/* Shoulder armor fins */}
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * 0.44, 1.24, 0]} castShadow>
          <capsuleGeometry args={[0.1, 0.28, 5, 8]} />
          <meshStandardMaterial color="#2a2f2d" roughness={0.45} metalness={0.72} />
        </mesh>
      ))}

      {/* Head / Sensor Eye turret (HEADSHOT HITBOX) */}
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

      {/* Diegetic floating health bar */}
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
        {/* Torso steel plate */}
        <mesh position={[0, 1.32, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.72, 0.78, 0.09]} />
          <meshStandardMaterial ref={plateMatRef} color="#687275" roughness={0.44} metalness={0.78} />
        </mesh>
        {/* Head bullseye disc */}
        <mesh position={[0, target.headOffsetY, 0]} rotation={[Math.PI * 0.5, 0, 0]} castShadow>
          <cylinderGeometry args={[target.headRadius, target.headRadius, 0.09, 14]} />
          <meshStandardMaterial color="#b83838" roughness={0.45} metalness={0.5} />
        </mesh>
      </group>
    </group>
  );
};

/** Live ballistic tracers, surface impact bursts & momentary muzzle point light */
const CombatVfxLayer: React.FC = () => {
  const muzzleLightRef = useRef<THREE.PointLight>(null);
  const [renderTick, setRenderTick] = useState(0);

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const now = performance.now();

    // Update muzzle light flash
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

    // Expire old tracers & impacts
    const prevT = combatRuntime.tracers.length;
    const prevI = combatRuntime.impacts.length;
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

  return (
    <group name="CombatVfx">
      <pointLight ref={muzzleLightRef} distance={9} decay={2} visible={false} />

      {/* Ballistic Tracer Streaks */}
      {combatRuntime.tracers.map((t) => {
        const start = new THREE.Vector3(t.sx, t.sy, t.sz);
        const end = new THREE.Vector3(t.ex, t.ey, t.ez);
        const diff = end.clone().sub(start);
        const len = Math.max(0.1, diff.length());
        const mid = start.clone().addScaledVector(diff, 0.5);
        const quat = new THREE.Quaternion().setFromUnitVectors(
          new THREE.Vector3(0, 1, 0),
          diff.normalize(),
        );
        const alpha = Math.max(0, 1 - (now - t.bornAt) / 110);
        return (
          <mesh key={t.id} position={mid} quaternion={quat}>
            <cylinderGeometry args={[0.018, 0.012, len, 5]} />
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

      {/* Impact Sparks & Dust Bursts */}
      {combatRuntime.impacts.map((imp) => {
        const age = Math.min(1, (now - imp.bornAt) / 280);
        const scale = 0.25 + age * 0.9;
        const isHot = imp.kind === 'metal' || imp.kind === 'target_body' || imp.kind === 'target_head';
        const col =
          imp.kind === 'target_head'
            ? '#ff4d3b'
            : imp.kind === 'target_body' || imp.kind === 'metal'
              ? '#f5c26b'
              : '#b5b0a2';
        return (
          <mesh key={imp.id} position={[imp.x, imp.y, imp.z]} scale={scale}>
            <dodecahedronGeometry args={[isHot ? 0.14 : 0.18, 0]} />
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
  const [lootSnapshot, setLootSnapshot] = useState<LootSpawn[]>(() => combatRuntime.loot.filter((l) => !l.collected));
  const [targetsReady, setTargetsReady] = useState(false);

  // Initialize combat targets once
  useEffect(() => {
    if (combatRuntime.targets.length === 0) {
      combatRuntime.targets = createInitialTargets(world);
    }
    setTargetsReady(true);
  }, [world]);

  // Animate patrol sentinels, hit-flash decay, respawns, and sync loot pickups when mutated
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

  return (
    <group name="CombatWorld">
      {/* Ground Loot Pickups */}
      {lootSnapshot.map((item) => (
        <LootPickupItem key={item.id} item={item} />
      ))}

      {/* Dynamic Targets & Fictional Sentinel Drones */}
      {targetsReady &&
        combatRuntime.targets.map((tg) =>
          tg.kind === 'sentinel' ? (
            <SentinelTargetMesh key={tg.id} target={tg} />
          ) : (
            <RangePlateMesh key={tg.id} target={tg} />
          ),
        )}

      {/* Tracers, Impact Sparks & Muzzle Flash Light */}
      <CombatVfxLayer />
    </group>
  );
};
