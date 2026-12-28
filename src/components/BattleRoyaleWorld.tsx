import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { OPERATIVE_SKINS, WEAPONS } from '../data/catalog';
import { audioEngine } from '../game/audio';
import { AiBot, createAiBots, stepAllAiBots } from '../game/aiBots';
import { CharacterRig, createOperativeRig, updateOperativeAnimation } from '../game/characterModel';
import { EQUIPMENT_ITEMS } from '../game/lootSystem';
import { computeMatchResult, isOutsideZone, stepZone } from '../game/matchSystem';
import { getWorldData } from '../game/worldData';
import {
  brRuntime,
  combatRuntime,
  matchStatsManager,
  playerTelemetry,
  replayManager,
  useGameStore,
} from '../store/gameStore';
import { WeaponId } from '../types/game';

/** Single articulated 3D AI Operative visual + diegetic HP bar */
const AiBotMesh: React.FC<{ bot: AiBot }> = ({ bot }) => {
  const skin = useMemo(
    () => OPERATIVE_SKINS.find((s) => s.id === bot.skinId) ?? OPERATIVE_SKINS[0],
    [bot.skinId],
  );
  const rigRef = useRef<CharacterRig | null>(null);
  const hpGroupRef = useRef<THREE.Group>(null);
  const hpFillRef = useRef<THREE.Mesh>(null);
  const lastWeaponRef = useRef<WeaponId>('k14_ar');

  if (!rigRef.current) {
    rigRef.current = createOperativeRig(skin);
    rigRef.current.equipWeapon(bot.weaponId);
    lastWeaponRef.current = bot.weaponId;
  }

  useEffect(() => {
    return () => {
      rigRef.current?.dispose();
    };
  }, []);

  useFrame((state, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const rig = rigRef.current;
    if (!rig) return;

    const isReplay = useGameStore.getState().mode === 'replay';
    rig.root.visible = bot.alive && !isReplay;
    if (!bot.alive || isReplay) {
      if (hpGroupRef.current) hpGroupRef.current.visible = false;
      return;
    }

    rig.root.position.set(bot.x, bot.y, bot.z);
    rig.root.rotation.y = bot.yaw;

    if (lastWeaponRef.current !== bot.weaponId) {
      rig.equipWeapon(bot.weaponId);
      lastWeaponRef.current = bot.weaponId;
    }

    const moveState =
      bot.speed > 5.4 ? 'sprinting' : bot.speed > 2.8 ? 'running' : bot.speed > 0.3 ? 'walking' : 'idle';
    updateOperativeAnimation(rig, {
      dt,
      speed: bot.speed,
      moveState,
      crouching: false,
      grounded: true,
      vy: 0,
      landImpactSpeed: 0,
      forwardSign: 1,
      aiming: bot.fsm === 'engage',
      aimPitch: 0,
    });

    // Subtle hit flash on vest material
    rig.materials.vest.emissive.set(bot.hitFlash > 0 ? '#d96b38' : '#000000');
    rig.materials.vest.emissiveIntensity = bot.hitFlash * 1.4;

    // Diegetic health bar visible when damaged & close enough
    if (hpGroupRef.current && hpFillRef.current) {
      const dist = Math.hypot(state.camera.position.x - bot.x, state.camera.position.z - bot.z);
      const showHp = bot.health < bot.maxHealth && dist < 85;
      hpGroupRef.current.visible = showHp;
      if (showHp) {
        hpGroupRef.current.position.set(bot.x, bot.y + 2.18, bot.z);
        hpGroupRef.current.lookAt(state.camera.position);
        const frac = Math.max(0.02, bot.health / bot.maxHealth);
        hpFillRef.current.scale.x = frac;
        hpFillRef.current.position.x = -(1 - frac) * 0.42;
      }
    }
  });

  return (
    <group name={bot.id}>
      {rigRef.current && <primitive object={rigRef.current.root} />}
      <group ref={hpGroupRef} visible={false}>
        <mesh>
          <planeGeometry args={[0.88, 0.11]} />
          <meshBasicMaterial color="#0e100f" transparent opacity={0.82} side={THREE.DoubleSide} />
        </mesh>
        <mesh ref={hpFillRef} position={[0, 0, 0.008]}>
          <planeGeometry args={[0.84, 0.07]} />
          <meshBasicMaterial color="#e04646" side={THREE.DoubleSide} />
        </mesh>
      </group>
    </group>
  );
};

/** Translucent animated 3D shrinking safe-zone containment wall */
const SafeZoneWall: React.FC = () => {
  const meshRef = useRef<THREE.Mesh>(null);

  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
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
            float stripe = sin(vUv.x * 160.0 + uTime * 0.6) * 0.5 + 0.5;
            float groundGlow = 1.0 - smoothstep(0.0, 0.22, vUv.y);
            float fadeTop = 1.0 - smoothstep(0.65, 1.0, vUv.y);
            vec3 col = mix(uColor, uRim, groundGlow * 0.6 + scan * 0.14);
            float alpha = (0.14 + scan * 0.07 + stripe * 0.03 + groundGlow * 0.26) * fadeTop;
            gl_FragColor = vec4(col, alpha);
          }
        `,
      }),
    [],
  );

  useEffect(() => () => mat.dispose(), [mat]);

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    mat.uniforms.uTime.value += dt;
    const z = brRuntime.zoneRuntime.state;
    const isReplay = useGameStore.getState().mode === 'replay';
    if (meshRef.current) {
      meshRef.current.visible = !isReplay && brRuntime.active && z.radius > 0.2;
      meshRef.current.position.set(z.centerX, 34, z.centerZ);
      meshRef.current.scale.set(z.radius, 1, z.radius);
    }
  });

  return (
    <mesh ref={meshRef} name="SafeZoneWall" visible={false}>
      <cylinderGeometry args={[1, 1, 76, 64, 1, true]} />
      <primitive object={mat} attach="material" />
    </mesh>
  );
};

export const BattleRoyaleWorld: React.FC = () => {
  const world = useMemo(() => getWorldData(), []);
  const [botVersion, setBotVersion] = useState(0);
  const hudTimerRef = useRef(0);

  // Simulation tick during active Battle Royale match (bot spawning handled cleanly in subscribe below!)
  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const store = useGameStore.getState();
    const { mode } = store;

    // Only simulate active Battle Royale match during playing / inventory
    if (!brRuntime.active || (mode !== 'playing' && mode !== 'inventory')) return;

    brRuntime.elapsedTime += dt;
    matchStatsManager.syncTime(brRuntime.elapsedTime);

    // 1. Step shrinking safe zone
    const zoneEvt = stepZone(brRuntime.zoneRuntime, dt);
    const zState = brRuntime.zoneRuntime.state;
    const playerOutside = isOutsideZone(playerTelemetry.x, playerTelemetry.z, zState);
    if (zoneEvt.shrinkingStarted) {
      matchStatsManager.recordZoneChange(zState.phase, true);
      replayManager.recorder.recordEvent({
        t: brRuntime.elapsedTime,
        type: 'zone_shift',
        label: `Zone Phase ${zState.phase} Shrinking`,
        detail: `Move inside safe perimeter`,
      });
      store.pushNotification({
        title: `ZONE PHASE ${zState.phase} SHRINKING`,
        detail: `Move inside the safe circle (${zState.damagePerSec} dmg/s)`,
        rarity: 'veteran',
        kind: 'warn',
      });
    } else if (zoneEvt.phaseChanged) {
      matchStatsManager.recordZoneChange(zState.phase, false);
      replayManager.recorder.recordEvent({
        t: brRuntime.elapsedTime,
        type: 'zone_shift',
        label: `Safe Zone Phase ${zState.phase}`,
        detail: `Next shrink in ${Math.round(zState.timer)}s`,
      });
      if (zState.phase === 2 && !playerOutside) {
        matchStatsManager.recordObjectiveCompleted('phase1_zone', 'Survived Zone Phase 1');
      }
      store.pushNotification({
        title: `NEW SAFE ZONE // PHASE ${zState.phase}`,
        detail: `Next shrink in ${Math.round(zState.timer)}s`,
        rarity: 'elite',
        kind: 'info',
      });
    }

    // 2. Apply safe-zone hazard damage to player
    if (playerOutside && brRuntime.playerAlive) {
      const zoneDmg = zState.damagePerSec * dt;
      playerTelemetry.health = Math.max(0, playerTelemetry.health - zoneDmg);
      matchStatsManager.recordDamageReceived(zoneDmg, 'zone');
      playerTelemetry.pendingHurtFlash = Math.max(playerTelemetry.pendingHurtFlash, 0.25);
      if (playerTelemetry.health <= 0) {
        brRuntime.playerAlive = false;
        brRuntime.lastKillerName = 'SAFE ZONE HAZARD';
        store.pushKillFeed({
          killer: 'ZONE',
          victim: 'WARDEN-1',
          weapon: 'HAZARD',
          headshot: false,
          isPlayerInvolved: true,
        });
      }
    }

    // 3. Step all AI operatives (looting, rotating, LOS fighting, bot-vs-bot combat!)
    const aiOut = stepAllAiBots({
      bots: brRuntime.bots,
      dt,
      world,
      loot: combatRuntime.loot,
      zone: zState,
      player: {
        x: playerTelemetry.x,
        y: playerTelemetry.y,
        z: playerTelemetry.z,
        alive: brRuntime.playerAlive,
      },
      onLootCollected: () => {
        combatRuntime.lootDirty = true;
      },
    });

    const nowMs = performance.now();
    // Spawn tracers & resolve AI shots hitting player
    for (let i = 0; i < aiOut.shots.length; i++) {
      const sh = aiOut.shots[i];
      const distToPlayer = Math.hypot(sh.sx - playerTelemetry.x, sh.sz - playerTelemetry.z);
      if (distToPlayer < 130) {
        combatRuntime.tracers.push({
          id: combatRuntime.nextVfxId++,
          sx: sh.sx,
          sy: sh.sy,
          sz: sh.sz,
          ex: sh.ex,
          ey: sh.ey,
          ez: sh.ez,
          color: '#ff7052',
          bornAt: nowMs,
        });
        audioEngine.playGunshot(WEAPONS[sh.weaponId].category, distToPlayer);
      }
      replayManager.recorder.recordEvent({
        t: brRuntime.elapsedTime,
        type: 'shot',
        label: `${sh.shooterName} fired`,
        actorName: sh.shooterName,
        weaponId: sh.weaponId,
        sx: sh.sx,
        sy: sh.sy,
        sz: sh.sz,
        ex: sh.ex,
        ey: sh.ey,
        ez: sh.ez,
        color: '#ff7052',
        isPlayerInvolved: sh.hitPlayer,
      });

      if (sh.hitPlayer && brRuntime.playerAlive) {
        // Apply helmet headshot mitigation + ballistic vest armor absorption!
        let dmg = sh.damage;
        const eq = store.inventory.equipment;
        if (sh.headshot && eq.helmet) {
          const red = EQUIPMENT_ITEMS[eq.helmet].headReduction ?? 0;
          dmg = Math.round(dmg * (1 - red));
        }
        const armorAbsorb = Math.min(playerTelemetry.armor, Math.round(dmg * 0.55));
        playerTelemetry.armor = Math.max(0, playerTelemetry.armor - armorAbsorb);
        playerTelemetry.health = Math.max(0, playerTelemetry.health - (dmg - armorAbsorb));
        matchStatsManager.recordDamageReceived(dmg, 'enemy');
        replayManager.recorder.recordEvent({
          t: brRuntime.elapsedTime,
          type: 'damage',
          label: `Hit by ${sh.shooterName}`,
          detail: `-${dmg} dmg${sh.headshot ? ' (Headshot)' : ''}`,
          actorName: sh.shooterName,
          targetId: 'player',
          targetName: store.progression.callsign,
          weaponId: sh.weaponId,
          damage: dmg,
          headshot: sh.headshot,
          isPlayerInvolved: true,
        });
        playerTelemetry.pendingHurtFlash = 0.85;

        if (playerTelemetry.health <= 0) {
          brRuntime.playerAlive = false;
          brRuntime.lastKillerName = sh.shooterName;
          replayManager.recorder.recordEvent({
            t: brRuntime.elapsedTime,
            type: 'elimination',
            label: `${sh.shooterName} eliminated ${store.progression.callsign}`,
            actorName: sh.shooterName,
            targetId: 'player',
            targetName: store.progression.callsign,
            weaponId: sh.weaponId,
            headshot: sh.headshot,
            isPlayerInvolved: true,
          });
          store.pushKillFeed({
            killer: sh.shooterName,
            victim: 'WARDEN-1',
            weapon: WEAPONS[sh.weaponId].code,
            headshot: sh.headshot,
            isPlayerInvolved: true,
          });
        }
      }
    }

    // Push bot eliminations to kill feed & replay timeline
    for (let i = 0; i < aiOut.eliminations.length; i++) {
      const el = aiOut.eliminations[i];
      if (!el.isPlayerKiller) {
        replayManager.recorder.recordEvent({
          t: brRuntime.elapsedTime,
          type: 'elimination',
          label: `${el.killerName} eliminated ${el.victimName}`,
          actorName: el.killerName,
          targetName: el.victimName,
          headshot: el.headshot,
          isPlayerInvolved: false,
        });
      }
      store.pushKillFeed({
        killer: el.killerName,
        victim: el.victimName,
        weapon: el.weaponCode,
        headshot: el.headshot,
        isPlayerInvolved: el.isPlayerKiller,
      });
    }

    // 4. Compute alive count & check match end (Victory or Defeat!)
    const aliveBots = brRuntime.bots.reduce((acc, b) => acc + (b.alive ? 1 : 0), 0);
    const aliveTotal = aliveBots + (brRuntime.playerAlive ? 1 : 0);

    // Sample compact replay snapshot (~10 Hz throttled internally)
    const activeSlot = store.combat.slots[store.combat.activeSlot];
    replayManager.recorder.sampleFrame({
      elapsedSec: brRuntime.elapsedTime,
      player: {
        x: playerTelemetry.x,
        y: playerTelemetry.y,
        z: playerTelemetry.z,
        yaw: playerTelemetry.yaw,
        pitch: playerTelemetry.pitch,
        charYaw: playerTelemetry.charYaw,
        speed: playerTelemetry.speed,
        vy: playerTelemetry.vy,
        grounded: playerTelemetry.grounded,
        crouching: playerTelemetry.stance === 'crouching',
        aiming: playerTelemetry.aiming,
        moveState: playerTelemetry.moveState,
        weaponId: playerTelemetry.activeWeaponId,
        ammoInMag: activeSlot?.ammoInMag ?? 0,
        reloading: store.combat.reloading,
        health: playerTelemetry.health,
        armor: playerTelemetry.armor,
        alive: brRuntime.playerAlive,
      },
      bots: brRuntime.bots,
      zone: zState,
      aliveCount: aliveTotal,
    });

    if (!brRuntime.playerAlive) {
      const placement = aliveBots + 1;
      store.finishMatch(
        computeMatchResult({
          victory: false,
          placement,
          totalSurvivors: brRuntime.totalSurvivors,
          kills: brRuntime.playerKills,
          damageDealt: brRuntime.playerDamageDealt,
          survivalTime: brRuntime.elapsedTime,
          lootCollected: brRuntime.lootCollected,
          headshots: brRuntime.playerHeadshots,
          reason:
            brRuntime.lastKillerName === 'SAFE ZONE HAZARD'
              ? 'Eliminated outside the safe zone.'
              : `Eliminated by ${brRuntime.lastKillerName}.`,
        }),
      );
      return;
    }

    if (aliveBots === 0 && brRuntime.bots.length > 0) {
      store.finishMatch(
        computeMatchResult({
          victory: true,
          placement: 1,
          totalSurvivors: brRuntime.totalSurvivors,
          kills: brRuntime.playerKills,
          damageDealt: brRuntime.playerDamageDealt,
          survivalTime: brRuntime.elapsedTime,
          lootCollected: brRuntime.lootCollected,
          headshots: brRuntime.playerHeadshots,
          reason: 'Last operative standing on IRON ISLE.',
        }),
      );
      return;
    }

    // Throttled HUD match sync (~10Hz)
    hudTimerRef.current += dt;
    if (hudTimerRef.current >= 0.1) {
      hudTimerRef.current = 0;
      store.updateMatch({
        active: brRuntime.active,
        elapsedTime: brRuntime.elapsedTime,
        totalSurvivors: brRuntime.totalSurvivors,
        aliveCount: aliveTotal,
        playerKills: brRuntime.playerKills,
        playerDamageDealt: Math.round(brRuntime.playerDamageDealt),
        playerHeadshots: brRuntime.playerHeadshots,
        lootCollected: brRuntime.lootCollected,
        outsideZone: playerOutside,
        zone: { ...zState },
      });
    }
  });

  // Expose helper to re-mount cleanly on match restart
  useEffect(() => {
    const unsub = useGameStore.subscribe((state, prev) => {
      if (state.mode === 'countdown' && prev.mode !== 'countdown') {
        brRuntime.bots = createAiBots(state.settings.botCount, state.settings.botDifficulty, world);
        setBotVersion((v) => v + 1);
      }
      if (state.mode === 'playing' && prev.mode === 'countdown' && brRuntime.active) {
        const activeSlot = state.combat.slots[state.combat.activeSlot];
        replayManager.recorder.start({
          matchId: matchStatsManager.getMatchId() || `match_${Date.now().toString(36)}`,
          mapId: 'iron_isle',
          mapName: 'IRON ISLE',
          mode: 'battle_royale',
          playerCallsign: state.progression.callsign,
          playerSkinId: state.progression.equippedSkinId,
          playerWeaponSkinId: state.progression.equippedWeaponSkinId,
          playerAccessoryId: state.progression.equippedAccessoryId,
          totalSurvivors: brRuntime.totalSurvivors,
          botDifficulty: state.settings.botDifficulty,
          bots: brRuntime.bots,
          initialPlayer: {
            x: playerTelemetry.x,
            y: playerTelemetry.y,
            z: playerTelemetry.z,
            yaw: playerTelemetry.yaw,
            pitch: playerTelemetry.pitch,
            charYaw: playerTelemetry.charYaw,
            speed: playerTelemetry.speed,
            vy: playerTelemetry.vy,
            grounded: playerTelemetry.grounded,
            crouching: playerTelemetry.stance === 'crouching',
            aiming: playerTelemetry.aiming,
            moveState: playerTelemetry.moveState,
            weaponId: playerTelemetry.activeWeaponId,
            ammoInMag: activeSlot?.ammoInMag ?? 0,
            reloading: state.combat.reloading,
            health: playerTelemetry.health,
            armor: playerTelemetry.armor,
            alive: brRuntime.playerAlive,
          },
          initialZone: brRuntime.zoneRuntime.state,
        });
      }
      if (state.mode === 'title' && prev.mode !== 'title') {
        replayManager.recorder.abort();
        brRuntime.active = false;
        brRuntime.bots = [];
        setBotVersion((v) => v + 1);
      }
    });
    return unsub;
  }, [world]);

  return (
    <group name="BattleRoyaleWorld">
      <SafeZoneWall />
      <group key={`bots_${botVersion}`}>
        {brRuntime.bots.map((bot) => (
          <AiBotMesh key={bot.id} bot={bot} />
        ))}
      </group>
    </group>
  );
};
