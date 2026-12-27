import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import {
  COMPOUNDS,
  ISLAND_RADIUS,
  ROAD_SEGMENTS,
  WATER_LEVEL,
  WORLD_SIZE,
  WORLD_VEGETATION,
  createRng,
  getRiverCenterZ,
  getRiverHalfWidth,
  getRoadFactor,
  getTerrainHeight,
} from '../data/islandLayout';
import { getProceduralTextures } from '../game/textures';
import { MaterialTag, WorldData, WorldRamp, getWorldData } from '../game/worldData';
import { playerTelemetry, useGameStore } from '../store/gameStore';

const SUN_DIRECTION = new THREE.Vector3(68, 52, -44).normalize();

/** Build custom vertex-colored IRON ISLE terrain geometry */
function createTerrainGeometry(): THREE.BufferGeometry {
  const segs = 132;
  const geo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, segs, segs);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  const count = pos.count;
  const colors = new Float32Array(count * 3);

  for (let i = 0; i < count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    pos.setY(i, getTerrainHeight(x, z));
  }
  geo.computeVertexNormals();
  const norm = geo.attributes.normal as THREE.BufferAttribute;

  const cTmp = new THREE.Color();
  const cDeep = new THREE.Color('#282b23');
  const cShore = new THREE.Color('#69604c');
  const cGrassA = new THREE.Color('#4a5637');
  const cGrassB = new THREE.Color('#5d6140');
  const cGrassDark = new THREE.Color('#3b462d');
  const cForest = new THREE.Color('#353425');
  const cRock = new THREE.Color('#555852');
  const cGravel = new THREE.Color('#5b584e');
  const cCompound = new THREE.Color('#525148');

  for (let i = 0; i < count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ny = norm.getY(i);

    // Deterministic mottling for natural organic variation
    const n1 = Math.sin(x * 0.08 + z * 0.06) * Math.cos(z * 0.09 - x * 0.04) * 0.5 + 0.5;
    const n2 = Math.sin(x * 0.21 - z * 0.17) * 0.5 + 0.5;

    if (y < -0.6) {
      cTmp.copy(cDeep);
    } else if (y < 0.95) {
      const t = Math.max(0, Math.min(1, (y + 0.6) / 1.55));
      cTmp.copy(cDeep).lerp(cShore, t);
    } else {
      cTmp.copy(cGrassA).lerp(cGrassB, n1);
      cTmp.lerp(cGrassDark, n2 * 0.35);

      // Blend wet shore transition near water
      if (y < 1.85) {
        cTmp.lerp(cShore, 1 - (y - 0.95) / 0.9);
      }

      // Forest floor pine needle humus in NW & SE woods
      const inNW = x < -18 && z < -16;
      const inSE = x > 18 && z > 20;
      if (inNW || inSE) {
        cTmp.lerp(cForest, 0.36 + n2 * 0.18);
      }

      // Dry ridge highlight
      if (y > 8.5) {
        cTmp.lerp(cRock, Math.min(0.45, (y - 8.5) / 9));
      }

      // Steep cliff/slope rock exposure
      if (ny < 0.89) {
        const rockT = Math.max(0, Math.min(1, (0.89 - ny) / 0.24));
        cTmp.lerp(cRock, rockT);
      }

      // Subtle compacted dirt/gravel pads inside compounds
      for (let k = 0; k < COMPOUNDS.length; k++) {
        const c = COMPOUNDS[k];
        const d = Math.hypot(x - c.centerX, z - c.centerZ);
        if (d < c.radius * 0.92) {
          const padT = Math.max(0, Math.min(1, 1 - d / (c.radius * 0.92)));
          cTmp.lerp(cCompound, Math.min(0.62, padT * 1.15));
        }
      }

      // Gravel shoulders along roads
      const rf = getRoadFactor(x, z);
      if (rf > 0.05) {
        cTmp.lerp(cGravel, rf * 0.72);
      }
    }

    colors[i * 3] = cTmp.r;
    colors[i * 3 + 1] = cTmp.g;
    colors[i * 3 + 2] = cTmp.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

/** Build terrain-conforming road ribbon geometries (skipping over river bridge spans) */
function createRoadGeometries(): THREE.BufferGeometry[] {
  const geos: THREE.BufferGeometry[] = [];
  const step = 2.6;

  ROAD_SEGMENTS.forEach(([x1, z1, x2, z2, width]) => {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    const dirX = dx / len;
    const dirZ = dz / len;
    const perpX = -dirZ;
    const perpZ = dirX;
    const halfW = width * 0.5;
    const steps = Math.max(2, Math.ceil(len / step));

    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    let curVert = 0;
    let prevValid = false;

    for (let i = 0; i <= steps; i++) {
      const dist = (i / steps) * len;
      const cx = x1 + dirX * dist;
      const cz = z1 + dirZ * dist;
      const rz = getRiverCenterZ(cx);
      const riverHalf = getRiverHalfWidth(cx);
      // Skip segments crossing water channel (covered by bridges)
      const overRiver = Math.abs(cz - rz) < riverHalf + 4.5;
      if (overRiver) {
        prevValid = false;
        continue;
      }

      const lx = cx - perpX * halfW;
      const lz = cz - perpZ * halfW;
      const rx = cx + perpX * halfW;
      const rz2 = cz + perpZ * halfW;

      const hyL = getTerrainHeight(lx, lz);
      const hyR = getTerrainHeight(rx, rz2);
      const hyC = getTerrainHeight(cx, cz);
      const yBase = Math.max(hyL, hyR, hyC) + 0.085;

      positions.push(lx, yBase, lz, rx, yBase, rz2);
      uvs.push(0, dist / 10, 1, dist / 10);

      if (prevValid) {
        indices.push(curVert - 2, curVert - 1, curVert, curVert - 1, curVert + 1, curVert);
      }
      curVert += 2;
      prevValid = true;
    }

    if (indices.length > 0) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      g.setIndex(indices);
      g.computeVertexNormals();
      geos.push(g);
    }
  });

  return geos;
}

/** Build a solid wedge/sloped ramp mesh matching physics WorldRamp exactly */
function createRampGeometry(r: WorldRamp): THREE.BufferGeometry {
  const hw = r.width * 0.5;
  const hl = r.length * 0.5;
  const ys = r.yStart;
  const ye = r.yEnd;
  const t = r.thickness;

  // 8 vertices of sloped slab: top face slopes from ys (-hl) to ye (+hl)
  const verts = new Float32Array([
    // Top face
    -hw, ys, -hl, hw, ys, -hl, hw, ye, hl, -hw, ye, hl,
    // Bottom face
    -hw, ys - t, -hl, hw, ys - t, -hl, hw, ye - t, hl, -hw, ye - t, hl,
  ]);
  const indices = [
    // Top
    0, 3, 2, 0, 2, 1,
    // Bottom
    4, 5, 6, 4, 6, 7,
    // -Z end
    0, 1, 5, 0, 5, 4,
    // +Z end
    3, 7, 6, 3, 6, 2,
    // -X side
    0, 4, 7, 0, 7, 3,
    // +X side
    1, 2, 6, 1, 6, 5,
  ];
  const uvs = new Float32Array([
    0, 0, 1, 0, 1, 1, 0, 1,
    0, 0, 1, 0, 1, 1, 0, 1,
  ]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(verts, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

/** Build displaced natural granite boulder geometry (no plain spheres!) */
function createBoulderGeometry(): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(1.0, 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const n =
      1.0 +
      Math.sin(x * 3.1 + z * 2.3) * 0.16 +
      Math.cos(y * 4.2 - x * 2.8) * 0.12 +
      Math.sin(z * 5.0 + y * 1.9) * 0.08;
    pos.setXYZ(i, x * n, y * n * (y < 0 ? 0.72 : 0.94), z * n);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Build crossed wild grass tuft geometry for instancing */
function createGrassTuftGeometry(): THREE.BufferGeometry {
  const verts: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  let vIdx = 0;

  const bladeAngles = [0, 1.05, 2.09, 0.52];
  for (let b = 0; b < bladeAngles.length; b++) {
    const a = bladeAngles[b];
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const w = 0.24;
    const h = 0.62 + (b % 2) * 0.18;
    const ox = (b - 1.5) * 0.08;
    const oz = ((b % 2) - 0.5) * 0.12;

    verts.push(
      ox - ca * w, 0, oz - sa * w,
      ox + ca * w, 0, oz + sa * w,
      ox + ca * w * 0.35 + sa * 0.05, h, oz + sa * w * 0.35 - ca * 0.05,
      ox - ca * w * 0.35 + sa * 0.05, h, oz - sa * w * 0.35 - ca * 0.05,
    );
    uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
    indices.push(vIdx, vIdx + 1, vIdx + 2, vIdx, vIdx + 2, vIdx + 3);
    vIdx += 4;
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

/** Sky Dome Shader: overcast late-afternoon military survival atmosphere */
function SkyDome() {
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: {
          uSunDir: { value: SUN_DIRECTION.clone() },
          uZenithColor: { value: new THREE.Color('#425a6e') },
          uMidColor: { value: new THREE.Color('#738896') },
          uHorizonColor: { value: new THREE.Color('#b6b8b0') },
          uSunColor: { value: new THREE.Color('#f4dfbd') },
        },
        vertexShader: `
          varying vec3 vWorldDir;
          void main() {
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorldDir = normalize(position);
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: `
          uniform vec3 uSunDir;
          uniform vec3 uZenithColor;
          uniform vec3 uMidColor;
          uniform vec3 uHorizonColor;
          uniform vec3 uSunColor;
          varying vec3 vWorldDir;

          float hash(vec2 p) {
            return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
          }
          float noise(vec2 p) {
            vec2 i = floor(p);
            vec2 f = fract(p);
            f = f * f * (3.0 - 2.0 * f);
            return mix(
              mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
              mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
              f.y
            );
          }

          void main() {
            vec3 dir = normalize(vWorldDir);
            float h = clamp(dir.y, 0.0, 1.0);
            vec3 col = mix(uHorizonColor, uMidColor, smoothstep(0.0, 0.34, h));
            col = mix(col, uZenithColor, smoothstep(0.28, 0.92, h));

            // Soft layered overcast stratus clouds
            if (dir.y > 0.015) {
              vec2 cloudUv = dir.xz / (dir.y + 0.22) * 1.45;
              float c1 = noise(cloudUv * 1.2 + vec2(2.1, 0.7));
              float c2 = noise(cloudUv * 2.8 - vec2(1.3, 3.2));
              float cloud = smoothstep(0.42, 0.82, c1 * 0.65 + c2 * 0.35);
              vec3 cloudCol = mix(vec3(0.76, 0.79, 0.80), uSunColor * 0.95, pow(max(0.0, dot(dir, uSunDir)), 4.0) * 0.55);
              col = mix(col, cloudCol, cloud * 0.42 * smoothstep(0.015, 0.22, dir.y));
            }

            // Warm low atmospheric solar scatter
            float sunDot = max(0.0, dot(dir, uSunDir));
            col += uSunColor * pow(sunDot, 12.0) * 0.28;
            col += vec3(1.0, 0.96, 0.88) * pow(sunDot, 280.0) * 1.1;

            // Ground haze skirt
            if (dir.y < 0.0) {
              col = mix(uHorizonColor, vec3(0.38, 0.43, 0.44), clamp(-dir.y * 4.0, 0.0, 1.0));
            }
            gl_FragColor = vec4(col, 1.0);
          }
        `,
      }),
    [],
  );

  useEffect(() => () => mat.dispose(), [mat]);

  return (
    <mesh name="SkyDome" scale={[380, 380, 380]}>
      <sphereGeometry args={[1, 32, 20]} />
      <primitive object={mat} attach="material" />
    </mesh>
  );
}

/** Realistic animated slate-teal water surface for river and surrounding ocean */
function WaterSurface() {
  const matRef = useRef<THREE.ShaderMaterial>(null);

  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        uniforms: {
          uTime: { value: 0 },
          uSunDir: { value: SUN_DIRECTION.clone() },
          uDeepColor: { value: new THREE.Color('#20343a') },
          uShallowColor: { value: new THREE.Color('#3b5558') },
          uSkyColor: { value: new THREE.Color('#97a7ad') },
        },
        vertexShader: `
          varying vec3 vWorldPos;
          void main() {
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorldPos = wp.xyz;
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: `
          uniform float uTime;
          uniform vec3 uSunDir;
          uniform vec3 uDeepColor;
          uniform vec3 uShallowColor;
          uniform vec3 uSkyColor;
          varying vec3 vWorldPos;

          void main() {
            vec2 p = vWorldPos.xz;
            float w1 = sin(p.x * 0.42 + uTime * 1.1 + p.y * 0.25);
            float w2 = cos(p.y * 0.56 - uTime * 0.85 + p.x * 0.18);
            float w3 = sin((p.x - p.y) * 1.1 + uTime * 1.9);
            vec3 normal = normalize(vec3((w1 + w3 * 0.4) * 0.04, 1.0, (w2 - w3 * 0.4) * 0.04));

            vec3 viewDir = normalize(cameraPosition - vWorldPos);
            float fresnel = pow(1.0 - max(0.0, dot(viewDir, normal)), 3.2);

            float distFromIsland = length(p);
            float shallow = 1.0 - smoothstep(130.0, 210.0, distFromIsland);
            vec3 waterCol = mix(uDeepColor, uShallowColor, shallow * 0.55 + (w1 * 0.5 + 0.5) * 0.12);
            waterCol = mix(waterCol, uSkyColor, clamp(fresnel * 0.68, 0.0, 0.72));

            // Crisp diffused sun sparkle
            vec3 halfVec = normalize(uSunDir + viewDir);
            float spec = pow(max(0.0, dot(normal, halfVec)), 90.0);
            waterCol += vec3(0.95, 0.88, 0.75) * spec * 0.55;

            gl_FragColor = vec4(waterCol, 0.88);
          }
        `,
      }),
    [],
  );

  useFrame((_, delta) => {
    mat.uniforms.uTime.value += Math.min(delta, 0.05);
  });

  useEffect(() => () => mat.dispose(), [mat]);

  return (
    <mesh
      name="WaterPlane"
      position={[0, WATER_LEVEL, 0]}
      rotation={[-Math.PI / 2, 0, 0]}
      receiveShadow
    >
      <planeGeometry args={[920, 920, 1, 1]} />
      <primitive object={mat} ref={matRef} attach="material" />
    </mesh>
  );
}

/** Instanced forest (pines, broadleafs, boulders, scrub bushes & wind-swaying wild grass) */
function IslandVegetation() {
  const textures = useMemo(() => getProceduralTextures(), []);
  const pineTrunkRef = useRef<THREE.InstancedMesh>(null);
  const pineTier1Ref = useRef<THREE.InstancedMesh>(null);
  const pineTier2Ref = useRef<THREE.InstancedMesh>(null);
  const pineTier3Ref = useRef<THREE.InstancedMesh>(null);
  const pineTier4Ref = useRef<THREE.InstancedMesh>(null);

  const broadTrunkRef = useRef<THREE.InstancedMesh>(null);
  const broadCanopy1Ref = useRef<THREE.InstancedMesh>(null);
  const broadCanopy2Ref = useRef<THREE.InstancedMesh>(null);

  const rockRef = useRef<THREE.InstancedMesh>(null);
  const bushRef = useRef<THREE.InstancedMesh>(null);
  const grassRef = useRef<THREE.InstancedMesh>(null);

  const pines = useMemo(() => WORLD_VEGETATION.trees.filter((t) => t.kind === 'pine'), []);
  const broads = useMemo(() => WORLD_VEGETATION.trees.filter((t) => t.kind === 'broadleaf'), []);
  const rocks = WORLD_VEGETATION.rocks;
  const bushes = WORLD_VEGETATION.bushes;

  const boulderGeo = useMemo(() => createBoulderGeometry(), []);
  const grassGeo = useMemo(() => createGrassTuftGeometry(), []);

  // Generate ~1,500 wild grass clumps around grasslands & roads (avoiding compounds/water)
  const grassPlacements = useMemo(() => {
    const rng = createRng(559911);
    const list: Array<{ x: number; y: number; z: number; s: number; r: number }> = [];
    for (let i = 0; i < 3600; i++) {
      const angle = rng() * Math.PI * 2;
      const rad = Math.sqrt(rng()) * (ISLAND_RADIUS - 18);
      const x = Math.cos(angle) * rad;
      const z = Math.sin(angle) * rad;
      if (getRoadFactor(x, z) > 0.22) continue;
      let insideComp = false;
      for (const c of COMPOUNDS) {
        if (Math.hypot(x - c.centerX, z - c.centerZ) < c.radius * 0.85) {
          insideComp = true;
          break;
        }
      }
      if (insideComp) continue;
      const rz = getRiverCenterZ(x);
      if (Math.abs(z - rz) < getRiverHalfWidth(x) + 1.8) continue;
      const y = getTerrainHeight(x, z);
      if (y < 0.85) continue;
      list.push({ x, y: y - 0.06, z, s: 0.72 + rng() * 0.75, r: rng() * Math.PI * 2 });
      if (list.length >= 1500) break;
    }
    return list;
  }, []);

  // Wind-swaying grass material
  const grassUniforms = useMemo(() => ({ uTime: { value: 0 } }), []);
  const grassMat = useMemo(() => {
    const m = new THREE.MeshStandardMaterial({
      color: '#5c6642',
      roughness: 0.94,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = grassUniforms.uTime;
      shader.vertexShader = shader.vertexShader.replace(
        '#include <common>',
        `#include <common>
        uniform float uTime;`,
      );
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float sway = sin(uTime * 1.8 + instanceMatrix[3][0] * 0.28 + instanceMatrix[3][2] * 0.24) * 0.14;
        transformed.x += sway * uv.y * uv.y;
        transformed.z += sway * 0.55 * uv.y * uv.y;`,
      );
    };
    return m;
  }, [grassUniforms]);

  useFrame((_, delta) => {
    grassUniforms.uTime.value += Math.min(delta, 0.05);
  });

  useEffect(() => {
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    const rng = createRng(133742);

    // Populate Pine trees (4 tiered organic conifer cones + tapered bark trunk)
    pines.forEach((t, i) => {
      const s = t.scale;
      dummy.position.set(t.x, t.y + 3.6 * s, t.z);
      dummy.rotation.set(0, t.rotY, 0);
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      pineTrunkRef.current?.setMatrixAt(i, dummy.matrix);

      const tiers = [
        { ref: pineTier1Ref.current, y: 3.3, r: 2.35, h: 3.0 },
        { ref: pineTier2Ref.current, y: 5.0, r: 1.92, h: 2.8 },
        { ref: pineTier3Ref.current, y: 6.5, r: 1.45, h: 2.4 },
        { ref: pineTier4Ref.current, y: 7.9, r: 0.92, h: 2.0 },
      ];
      const tint = rng();
      const baseGreen = color.setHSL(0.29 + (tint - 0.5) * 0.04, 0.26 + tint * 0.08, 0.17 + tint * 0.07);

      tiers.forEach((tier, ti) => {
        if (!tier.ref) return;
        dummy.position.set(t.x, t.y + tier.y * s, t.z);
        dummy.rotation.set(0, t.rotY + ti * 0.5, 0);
        dummy.scale.set(s, s, s);
        dummy.updateMatrix();
        tier.ref.setMatrixAt(i, dummy.matrix);
        const shade = 0.88 + ti * 0.06;
        tier.ref.setColorAt(i, baseGreen.clone().multiplyScalar(shade));
      });
    });

    [pineTrunkRef, pineTier1Ref, pineTier2Ref, pineTier3Ref, pineTier4Ref].forEach((r) => {
      if (r.current) {
        r.current.instanceMatrix.needsUpdate = true;
        if (r.current.instanceColor) r.current.instanceColor.needsUpdate = true;
      }
    });

    // Populate Broadleaf trees
    broads.forEach((t, i) => {
      const s = t.scale;
      dummy.position.set(t.x, t.y + 2.6 * s, t.z);
      dummy.rotation.set(0, t.rotY, 0);
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      broadTrunkRef.current?.setMatrixAt(i, dummy.matrix);

      const tint = rng();
      const canopyCol = color.setHSL(0.22 + (tint - 0.5) * 0.08, 0.24, 0.22 + tint * 0.07);

      dummy.position.set(t.x, t.y + 5.3 * s, t.z);
      dummy.scale.set(s * 1.15, s * 0.88, s * 1.05);
      dummy.updateMatrix();
      broadCanopy1Ref.current?.setMatrixAt(i, dummy.matrix);
      broadCanopy1Ref.current?.setColorAt(i, canopyCol);

      dummy.position.set(t.x + Math.cos(t.rotY) * 1.15 * s, t.y + 4.8 * s, t.z + Math.sin(t.rotY) * 1.15 * s);
      dummy.scale.set(s * 0.82, s * 0.72, s * 0.82);
      dummy.updateMatrix();
      broadCanopy2Ref.current?.setMatrixAt(i, dummy.matrix);
      broadCanopy2Ref.current?.setColorAt(i, canopyCol.clone().multiplyScalar(0.9));
    });

    [broadTrunkRef, broadCanopy1Ref, broadCanopy2Ref].forEach((r) => {
      if (r.current) {
        r.current.instanceMatrix.needsUpdate = true;
        if (r.current.instanceColor) r.current.instanceColor.needsUpdate = true;
      }
    });

    // Populate Boulders
    rocks.forEach((rk, i) => {
      dummy.position.set(rk.x, rk.y + rk.sy * 0.35, rk.z);
      dummy.rotation.set(0.12 * Math.sin(rk.rotY), rk.rotY, 0.1 * Math.cos(rk.rotY));
      dummy.scale.set(rk.sx, rk.sy, rk.sz);
      dummy.updateMatrix();
      rockRef.current?.setMatrixAt(i, dummy.matrix);
      const shade = 0.78 + rng() * 0.3;
      color.setRGB(0.36 * shade, 0.37 * shade, 0.35 * shade);
      rockRef.current?.setColorAt(i, color);
    });
    if (rockRef.current) {
      rockRef.current.instanceMatrix.needsUpdate = true;
      if (rockRef.current.instanceColor) rockRef.current.instanceColor.needsUpdate = true;
    }

    // Populate Scrub Bushes
    bushes.forEach((b, i) => {
      dummy.position.set(b.x, b.y + 0.42 * b.scale, b.z);
      dummy.rotation.set(0, b.rotY, 0);
      dummy.scale.set(b.scale * 1.18, b.scale * 0.72, b.scale);
      dummy.updateMatrix();
      bushRef.current?.setMatrixAt(i, dummy.matrix);
      const g = 0.8 + rng() * 0.32;
      color.setRGB(0.24 * g, 0.3 * g, 0.18 * g);
      bushRef.current?.setColorAt(i, color);
    });
    if (bushRef.current) {
      bushRef.current.instanceMatrix.needsUpdate = true;
      if (bushRef.current.instanceColor) bushRef.current.instanceColor.needsUpdate = true;
    }

    // Populate Wild Grass Tufts
    grassPlacements.forEach((g, i) => {
      dummy.position.set(g.x, g.y, g.z);
      dummy.rotation.set(0, g.r, 0);
      dummy.scale.set(g.s, g.s, g.s);
      dummy.updateMatrix();
      grassRef.current?.setMatrixAt(i, dummy.matrix);
      const v = 0.82 + rng() * 0.32;
      color.setRGB(v * 0.94, v, v * 0.82);
      grassRef.current?.setColorAt(i, color);
    });
    if (grassRef.current) {
      grassRef.current.instanceMatrix.needsUpdate = true;
      if (grassRef.current.instanceColor) grassRef.current.instanceColor.needsUpdate = true;
    }
  }, [pines, broads, rocks, bushes, grassPlacements]);

  useEffect(() => {
    return () => {
      boulderGeo.dispose();
      grassGeo.dispose();
      grassMat.dispose();
    };
  }, [boulderGeo, grassGeo, grassMat]);

  return (
    <group name="IslandVegetation">
      {/* Pines */}
      <instancedMesh ref={pineTrunkRef} args={[undefined, undefined, pines.length]} castShadow receiveShadow>
        <cylinderGeometry args={[0.16, 0.36, 7.2, 7]} />
        <meshStandardMaterial map={textures.bark} roughness={0.95} metalness={0.02} />
      </instancedMesh>
      <instancedMesh ref={pineTier1Ref} args={[undefined, undefined, pines.length]} castShadow receiveShadow>
        <coneGeometry args={[2.35, 3.0, 8]} />
        <meshStandardMaterial roughness={0.92} metalness={0.0} />
      </instancedMesh>
      <instancedMesh ref={pineTier2Ref} args={[undefined, undefined, pines.length]} castShadow receiveShadow>
        <coneGeometry args={[1.92, 2.8, 8]} />
        <meshStandardMaterial roughness={0.92} metalness={0.0} />
      </instancedMesh>
      <instancedMesh ref={pineTier3Ref} args={[undefined, undefined, pines.length]} castShadow receiveShadow>
        <coneGeometry args={[1.45, 2.4, 7]} />
        <meshStandardMaterial roughness={0.92} metalness={0.0} />
      </instancedMesh>
      <instancedMesh ref={pineTier4Ref} args={[undefined, undefined, pines.length]} castShadow receiveShadow>
        <coneGeometry args={[0.92, 2.0, 7]} />
        <meshStandardMaterial roughness={0.92} metalness={0.0} />
      </instancedMesh>

      {/* Broadleaf Trees */}
      <instancedMesh ref={broadTrunkRef} args={[undefined, undefined, broads.length]} castShadow receiveShadow>
        <cylinderGeometry args={[0.22, 0.44, 5.2, 8]} />
        <meshStandardMaterial map={textures.bark} roughness={0.95} metalness={0.02} />
      </instancedMesh>
      <instancedMesh ref={broadCanopy1Ref} args={[undefined, undefined, broads.length]} castShadow receiveShadow>
        <dodecahedronGeometry args={[2.45, 1]} />
        <meshStandardMaterial roughness={0.92} metalness={0.0} />
      </instancedMesh>
      <instancedMesh ref={broadCanopy2Ref} args={[undefined, undefined, broads.length]} castShadow receiveShadow>
        <dodecahedronGeometry args={[1.85, 1]} />
        <meshStandardMaterial roughness={0.92} metalness={0.0} />
      </instancedMesh>

      {/* Granite Boulders */}
      <instancedMesh ref={rockRef} args={[boulderGeo, undefined, rocks.length]} castShadow receiveShadow>
        <meshStandardMaterial roughness={0.92} metalness={0.04} />
      </instancedMesh>

      {/* Low Scrub Bushes */}
      <instancedMesh ref={bushRef} args={[undefined, undefined, bushes.length]} receiveShadow>
        <dodecahedronGeometry args={[0.92, 0]} />
        <meshStandardMaterial roughness={0.95} metalness={0.0} />
      </instancedMesh>

      {/* Wind-swaying wild grass clumps */}
      <instancedMesh ref={grassRef} args={[grassGeo, grassMat, grassPlacements.length]} receiveShadow />
    </group>
  );
}

/** Static & lightly animated architectural structures driven by single-source worldData */
function WorldStructures({ world }: { world: WorldData }) {
  const textures = useMemo(() => getProceduralTextures(), []);
  const radarRef = useRef<THREE.Group>(null);
  const beaconMatRef = useRef<THREE.MeshStandardMaterial>(null);

  const materials = useMemo<Record<MaterialTag, THREE.MeshStandardMaterial>>(() => {
    const t = textures;
    return {
      concrete: new THREE.MeshStandardMaterial({
        map: t.concrete,
        bumpMap: t.concreteBump,
        bumpScale: 0.04,
        color: '#9b9f97',
        roughness: 0.9,
        metalness: 0.04,
      }),
      concrete_dark: new THREE.MeshStandardMaterial({
        map: t.concrete,
        bumpMap: t.concreteBump,
        bumpScale: 0.04,
        color: '#5f635e',
        roughness: 0.92,
        metalness: 0.06,
      }),
      corrugated_rust: new THREE.MeshStandardMaterial({
        map: t.corrugated,
        color: '#6b4737',
        roughness: 0.72,
        metalness: 0.42,
      }),
      corrugated_slate: new THREE.MeshStandardMaterial({
        map: t.corrugated,
        color: '#555d62',
        roughness: 0.68,
        metalness: 0.45,
      }),
      corrugated_olive: new THREE.MeshStandardMaterial({
        map: t.corrugated,
        color: '#525b43',
        roughness: 0.74,
        metalness: 0.34,
      }),
      wood: new THREE.MeshStandardMaterial({
        map: t.wood,
        color: '#8f7556',
        roughness: 0.9,
        metalness: 0.02,
      }),
      wood_dark: new THREE.MeshStandardMaterial({
        map: t.wood,
        color: '#544332',
        roughness: 0.92,
        metalness: 0.02,
      }),
      steel: new THREE.MeshStandardMaterial({
        color: '#5c6468',
        roughness: 0.48,
        metalness: 0.72,
      }),
      steel_dark: new THREE.MeshStandardMaterial({
        color: '#2e3336',
        roughness: 0.52,
        metalness: 0.7,
      }),
      asphalt: new THREE.MeshStandardMaterial({
        map: t.asphalt,
        color: '#737673',
        roughness: 0.92,
        metalness: 0.04,
      }),
      sandbag: new THREE.MeshStandardMaterial({
        map: t.sandbag,
        color: '#9c8c70',
        roughness: 0.96,
        metalness: 0.0,
      }),
      plaster_warm: new THREE.MeshStandardMaterial({
        map: t.concrete,
        color: '#8f8473',
        roughness: 0.94,
        metalness: 0.02,
      }),
      plaster_grey: new THREE.MeshStandardMaterial({
        map: t.concrete,
        color: '#7c7e7b',
        roughness: 0.94,
        metalness: 0.02,
      }),
      plaster_olive: new THREE.MeshStandardMaterial({
        map: t.concrete,
        color: '#6e7361',
        roughness: 0.94,
        metalness: 0.02,
      }),
      roof_slate: new THREE.MeshStandardMaterial({
        map: t.corrugated,
        color: '#43494d',
        roughness: 0.76,
        metalness: 0.36,
      }),
      roof_rust: new THREE.MeshStandardMaterial({
        map: t.corrugated,
        color: '#663f30',
        roughness: 0.8,
        metalness: 0.34,
      }),
      window_dark: new THREE.MeshStandardMaterial({
        color: '#171d21',
        roughness: 0.22,
        metalness: 0.65,
      }),
      container_rust: new THREE.MeshStandardMaterial({
        map: t.corrugated,
        color: '#73382c',
        roughness: 0.68,
        metalness: 0.48,
      }),
      container_blue: new THREE.MeshStandardMaterial({
        map: t.corrugated,
        color: '#344c5e',
        roughness: 0.68,
        metalness: 0.44,
      }),
      container_olive: new THREE.MeshStandardMaterial({
        map: t.corrugated,
        color: '#495439',
        roughness: 0.72,
        metalness: 0.38,
      }),
      container_ochre: new THREE.MeshStandardMaterial({
        map: t.corrugated,
        color: '#826a3c',
        roughness: 0.72,
        metalness: 0.36,
      }),
      barrel_red: new THREE.MeshStandardMaterial({
        color: '#7a2f2a',
        roughness: 0.56,
        metalness: 0.48,
      }),
      barrel_olive: new THREE.MeshStandardMaterial({
        color: '#434f34',
        roughness: 0.6,
        metalness: 0.44,
      }),
      dirt_berm: new THREE.MeshStandardMaterial({
        map: t.terrainDetail,
        color: '#665b46',
        roughness: 0.98,
        metalness: 0.0,
      }),
      helipad: new THREE.MeshStandardMaterial({
        map: t.helipad,
        roughness: 0.92,
        metalness: 0.06,
      }),
      beacon_red: new THREE.MeshStandardMaterial({
        color: '#cc3333',
        emissive: '#ff2b2b',
        emissiveIntensity: 1.8,
        roughness: 0.3,
      }),
      light_warm: new THREE.MeshStandardMaterial({
        color: '#e9dfc2',
        emissive: '#f5dba0',
        emissiveIntensity: 0.75,
        roughness: 0.3,
      }),
    };
  }, [textures]);

  const rampGeos = useMemo(() => world.ramps.map((r) => createRampGeometry(r)), [world.ramps]);

  useEffect(() => {
    return () => {
      Object.values(materials).forEach((m) => m.dispose());
      rampGeos.forEach((g) => g.dispose());
    };
  }, [materials, rampGeos]);

  useFrame((state, delta) => {
    if (radarRef.current) {
      radarRef.current.rotation.y += Math.min(delta, 0.05) * 0.65;
    }
    if (beaconMatRef.current) {
      beaconMatRef.current.emissiveIntensity = 0.4 + (Math.sin(state.clock.elapsedTime * 3.8) * 0.5 + 0.5) * 2.4;
    }
  });

  return (
    <group name="WorldStructures">
      {/* All architectural boxes */}
      {world.boxes.map((b, i) => (
        <mesh
          key={`b_${i}`}
          position={[b.cx, b.cy, b.cz]}
          rotation={[0, b.rotY ?? 0, 0]}
          castShadow={b.castShadow}
          receiveShadow={b.receiveShadow}
          material={materials[b.material]}
        >
          <boxGeometry args={[b.sx, b.sy, b.sz]} />
        </mesh>
      ))}

      {/* Smooth sloped bridge approach ramps & watchtower stairs */}
      {world.ramps.map((r, i) => (
        <mesh
          key={`r_${i}`}
          position={[r.cx, 0, r.cz]}
          rotation={[0, r.rotY, 0]}
          geometry={rampGeos[i]}
          material={materials[r.material]}
          castShadow
          receiveShadow
        />
      ))}

      {/* Cylinders (bridge piers, light masts, barrels, logs, radio tower, bollards) */}
      {world.cylinders.map((c, i) => {
        const h = c.yTop - c.yBottom;
        return (
          <mesh
            key={`c_${i}`}
            position={[c.x, c.yBottom + h * 0.5, c.z]}
            castShadow
            receiveShadow
            material={materials[c.material]}
          >
            <cylinderGeometry args={[c.radiusTop, c.radiusBottom, h, c.segments ?? 10]} />
          </mesh>
        );
      })}
      {/* Rotating Radar Dish on Aegis Command Bunker */}
      <group
        ref={radarRef}
        position={[world.radarPosition[0], world.radarPosition[1] + 1.85, world.radarPosition[2]]}
      >
        <mesh material={materials.steel_dark} castShadow>
          <boxGeometry args={[3.4, 0.72, 0.22]} />
        </mesh>
        <mesh position={[0, 0, 0.48]} rotation={[Math.PI * 0.5, 0, 0]} material={materials.steel} castShadow>
          <cylinderGeometry args={[0.12, 0.16, 0.9, 8]} />
        </mesh>
      </group>

      {/* Aviation Beacons */}
      {world.beaconLights.map(([bx, by, bz], i) => (
        <mesh key={`bc_${i}`} position={[bx, by, bz]}>
          <sphereGeometry args={[0.26, 10, 8]} />
          <meshStandardMaterial
            ref={i === 0 ? beaconMatRef : undefined}
            color="#d93030"
            emissive="#ff2a2a"
            emissiveIntensity={2.0}
            roughness={0.25}
          />
        </mesh>
      ))}

      {/* Firing Range steel silhouette targets */}
      {world.firingTargets.map(([tx, ty, tz], i) => (
        <group key={`ft_${i}`} position={[tx, ty, tz]}>
          <mesh position={[0, 1.32, 0]} material={materials.steel} castShadow>
            <boxGeometry args={[0.62, 0.74, 0.08]} />
          </mesh>
          <mesh position={[0, 1.84, 0]} material={materials.steel} castShadow>
            <cylinderGeometry args={[0.18, 0.18, 0.08, 12]} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/** Atmospheric floating dust / pollen motes near camera */
function AtmosphericMotes() {
  const ref = useRef<THREE.Points>(null);
  const count = 220;

  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 90;
      pos[i * 3 + 1] = 0.5 + Math.random() * 14;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 90;
    }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    return g;
  }, []);

  useFrame((state) => {
    if (!ref.current) return;
    ref.current.position.set(
      Math.floor(playerTelemetry.x / 20) * 20,
      Math.sin(state.clock.elapsedTime * 0.25) * 0.4,
      Math.floor(playerTelemetry.z / 20) * 20,
    );
    ref.current.rotation.y = state.clock.elapsedTime * 0.012;
  });

  useEffect(() => () => geo.dispose(), [geo]);

  return (
    <points ref={ref} geometry={geo}>
      <pointsMaterial color="#d9d5c6" size={0.14} transparent opacity={0.34} depthWrite={false} />
    </points>
  );
}

/** Dynamic texel-snapped Directional Sunlight following player so shadows stay crisp across entire island */
function DynamicSunLight() {
  const lightRef = useRef<THREE.DirectionalLight>(null);
  const shadowsEnabled = useGameStore((s) => s.settings.shadowsEnabled);
  const quality = useGameStore((s) => s.settings.graphicsQuality);
  const shadowSize = quality === 'high' ? 2048 : quality === 'medium' ? 1024 : 512;

  useFrame(() => {
    const light = lightRef.current;
    if (!light) return;
    // Snap shadow camera center to 1m grid to prevent shadow edge shimmering
    const tx = Math.round(playerTelemetry.x);
    const ty = Math.round(playerTelemetry.y);
    const tz = Math.round(playerTelemetry.z);
    light.target.position.set(tx, ty, tz);
    light.target.updateMatrixWorld();
    light.position.set(
      tx + SUN_DIRECTION.x * 86,
      ty + SUN_DIRECTION.y * 86,
      tz + SUN_DIRECTION.z * 86,
    );
  });

  return (
    <directionalLight
      ref={lightRef}
      color="#f5e3c4"
      intensity={2.35}
      castShadow={shadowsEnabled}
      shadow-mapSize={[shadowSize, shadowSize]}
      shadow-camera-left={-58}
      shadow-camera-right={58}
      shadow-camera-top={58}
      shadow-camera-bottom={-58}
      shadow-camera-near={12}
      shadow-camera-far={190}
      shadow-bias={-0.00045}
      shadow-normalBias={0.038}
    />
  );
}

export const IronIsleWorld: React.FC = () => {
  const world = useMemo(() => getWorldData(), []);
  const textures = useMemo(() => getProceduralTextures(), []);
  const terrainGeo = useMemo(() => createTerrainGeometry(), []);
  const roadGeos = useMemo(() => createRoadGeometries(), []);
  const roadAsphaltTex = useMemo(() => {
    const clone = textures.asphalt.clone();
    clone.repeat.set(1, 1);
    clone.needsUpdate = true;
    return clone;
  }, [textures]);

  useEffect(() => {
    return () => {
      terrainGeo.dispose();
      roadGeos.forEach((g) => g.dispose());
      roadAsphaltTex.dispose();
    };
  }, [terrainGeo, roadGeos, roadAsphaltTex]);

  return (
    <group name="IronIsleWorld">
      {/* Atmospheric fog & sky */}
      <color attach="background" args={['#93a1a6']} />
      <fogExp2 attach="fog" args={['#93a1a6', 0.0052]} />
      <SkyDome />

      {/* Realistic overcast daylight rig */}
      <hemisphereLight args={['#a6bccd', '#4c4939', 0.85]} />
      <DynamicSunLight />
      <directionalLight position={[-60, 28, 55]} color="#88a3b8" intensity={0.48} />

      {/* Terrain */}
      <mesh geometry={terrainGeo} receiveShadow castShadow name="TerrainMesh">
        <meshStandardMaterial
          vertexColors
          map={textures.terrainDetail}
          roughness={0.96}
          metalness={0.02}
        />
      </mesh>

      {/* Roads */}
      {roadGeos.map((geo, i) => (
        <mesh key={`road_${i}`} geometry={geo} receiveShadow name={`Road_${i}`}>
          <meshStandardMaterial
            map={roadAsphaltTex}
            color="#6e706c"
            roughness={0.94}
            metalness={0.03}
            polygonOffset
            polygonOffsetFactor={-1}
            polygonOffsetUnits={-1}
          />
        </mesh>
      ))}

      {/* River & Ocean Water */}
      <WaterSurface />

      {/* Architecture, Bridges, Warehouses, Containers, Props */}
      <WorldStructures world={world} />

      {/* Forests, Boulders, Bushes & Grass */}
      <IslandVegetation />

      {/* Subtle Floating Dust Motes */}
      <AtmosphericMotes />
    </group>
  );
};
