import * as THREE from 'three';
import { WeaponId, WeaponSkin } from '../types/game';

export interface WeaponMeshRig {
  group: THREE.Group;
  muzzle: THREE.Object3D;
  flashMesh: THREE.Mesh;
  magMesh: THREE.Object3D | null;
  magRestY: number;
  accentColor: string;
  applySkin: (skin: WeaponSkin) => void;
  dispose: () => void;
}

/**
 * Builds distinct sculpted 3D fictional weapon models oriented along -Z (muzzle forward).
 * Zero real-world models or plain primitive-block silhouettes.
 */
export function createWeaponModel(weaponId: WeaponId): WeaponMeshRig {
  const disposables: Array<THREE.BufferGeometry | THREE.Material> = [];
  const geo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposables.push(g);
    return g;
  };
  const mat = <T extends THREE.Material>(m: T): T => {
    disposables.push(m);
    return m;
  };

  const group = new THREE.Group();
  group.name = `Weapon_${weaponId}`;

  const matMetal = mat(new THREE.MeshStandardMaterial({ color: '#292e30', roughness: 0.34, metalness: 0.78 }));
  const matAlloy = mat(new THREE.MeshStandardMaterial({ color: '#454c4e', roughness: 0.42, metalness: 0.65 }));
  const matPoly = mat(new THREE.MeshStandardMaterial({ color: '#1b1e1c', roughness: 0.62, metalness: 0.22 }));
  const matLens = mat(new THREE.MeshStandardMaterial({ color: '#58b4c9', emissive: '#226575', emissiveIntensity: 0.55, roughness: 0.14, metalness: 0.9 }));

  let accentHex = '#c2a66d';
  if (weaponId === 'mk9_smg') accentHex = '#6fa89c';
  else if (weaponId === 'm24_dmr') accentHex = '#72a0cc';
  else if (weaponId === 's12_shotgun') accentHex = '#c46a49';
  else if (weaponId === 'p45_pistol') accentHex = '#9ba882';

  const matAccent = mat(
    new THREE.MeshStandardMaterial({
      color: accentHex,
      emissive: accentHex,
      emissiveIntensity: 0.45,
      roughness: 0.32,
      metalness: 0.4,
    }),
  );

  let magMesh: THREE.Object3D | null = null;
  let magRestY = -0.075;
  let muzzleZ = -0.68;
  let muzzleY = 0.01;

  if (weaponId === 'k14_ar') {
    // VEX-4 PULSE RIFLE (Assault): sleek shrouded pulse rail carbine
    const body = new THREE.Mesh(geo(new THREE.CapsuleGeometry(0.029, 0.28, 6, 10)), matMetal);
    body.rotation.x = Math.PI * 0.5;
    body.scale.set(0.76, 1, 1.18);
    body.position.set(0, 0.0, -0.14);
    group.add(body);

    const shroud = new THREE.Mesh(geo(new THREE.CylinderGeometry(0.026, 0.03, 0.28, 8)), matAlloy);
    shroud.rotation.x = Math.PI * 0.5;
    shroud.scale.set(0.84, 1, 1.1);
    shroud.position.set(0, 0.008, -0.37);
    group.add(shroud);

    // Dual pulse energy strips along shroud
    for (const s of [-1, 1]) {
      const strip = new THREE.Mesh(geo(new THREE.CapsuleGeometry(0.005, 0.16, 3, 6)), matAccent);
      strip.rotation.x = Math.PI * 0.5;
      strip.position.set(s * 0.024, 0.014, -0.36);
      group.add(strip);
    }

    const barrel = new THREE.Mesh(geo(new THREE.CylinderGeometry(0.009, 0.012, 0.24, 8)), matMetal);
    barrel.rotation.x = Math.PI * 0.5;
    barrel.position.set(0, 0.01, -0.56);
    group.add(barrel);

    const comp = new THREE.Mesh(geo(new THREE.CylinderGeometry(0.016, 0.017, 0.09, 10)), matPoly);
    comp.rotation.x = Math.PI * 0.5;
    comp.position.set(0, 0.01, -0.66);
    group.add(comp);

    // Stock
    const stockTube = new THREE.Mesh(geo(new THREE.CylinderGeometry(0.013, 0.015, 0.22, 8)), matMetal);
    stockTube.rotation.x = Math.PI * 0.5;
    stockTube.position.set(0, 0.006, 0.1);
    group.add(stockTube);
    const butt = new THREE.Mesh(geo(new THREE.CapsuleGeometry(0.024, 0.072, 4, 8)), matPoly);
    butt.scale.set(0.68, 1, 0.92);
    butt.position.set(0, -0.012, 0.21);
    group.add(butt);

    // Grip & angled foregrip
    const grip = new THREE.Mesh(geo(new THREE.CapsuleGeometry(0.016, 0.072, 4, 8)), matPoly);
    grip.rotation.x = 0.28;
    grip.position.set(0, -0.064, -0.04);
    group.add(grip);

    const foregrip = new THREE.Mesh(geo(new THREE.CylinderGeometry(0.011, 0.013, 0.075, 8)), matPoly);
    foregrip.rotation.x = -0.18;
    foregrip.position.set(0, -0.052, -0.34);
    group.add(foregrip);

    // Prism Holo Optic
    const optic = new THREE.Mesh(geo(new THREE.CylinderGeometry(0.02, 0.024, 0.075, 8)), matAlloy);
    optic.rotation.x = Math.PI * 0.5;
    optic.position.set(0, 0.052, -0.13);
    group.add(optic);
    const lens = new THREE.Mesh(geo(new THREE.CircleGeometry(0.015, 10)), matLens);
    lens.position.set(0, 0.052, -0.09);
    group.add(lens);

    // Removable Power Cell Mag
    const mag = new THREE.Mesh(geo(new THREE.CapsuleGeometry(0.018, 0.11, 4, 8)), matPoly);
    mag.rotation.x = -0.22;
    mag.scale.set(0.8, 1, 1.35);
    magRestY = -0.085;
    mag.position.set(0, magRestY, -0.18);
    group.add(mag);
    magMesh = mag;
    muzzleZ = -0.71;
  } else if (weaponId === 'mk9_smg') {
    // KESTREL-8 SHRED (Close-range compact kinetic emitter)
    const body = new THREE.Mesh(geo(new THREE.CapsuleGeometry(0.028, 0.2, 6, 10)), matPoly);
    body.rotation.x = Math.PI * 0.5;
    body.scale.set(0.82, 1, 1.25);
    body.position.set(0, 0.01, -0.12);
    group.add(body);

    const shroud = new THREE.Mesh(geo(new THREE.CylinderGeometry(0.022, 0.024, 0.18, 10)), matMetal);
    shroud.rotation.x = Math.PI * 0.5;
    shroud.position.set(0, 0.012, -0.28);
    group.add(shroud);

    const suppressor = new THREE.Mesh(geo(new THREE.CylinderGeometry(0.017, 0.017, 0.14, 12)), matAlloy);
    suppressor.rotation.x = Math.PI * 0.5;
    suppressor.position.set(0, 0.012, -0.41);
    group.add(suppressor);

    const accent = new THREE.Mesh(geo(new THREE.TorusGeometry(0.022, 0.004, 6, 12)), matAccent);
    accent.position.set(0, 0.012, -0.32);
    group.add(accent);

    const stock = new THREE.Mesh(geo(new THREE.CapsuleGeometry(0.018, 0.08, 4, 8)), matAlloy);
    stock.scale.set(0.6, 1, 1.1);
    stock.position.set(0, -0.004, 0.08);
    group.add(stock);

    const grip = new THREE.Mesh(geo(new THREE.CapsuleGeometry(0.015, 0.068, 4, 8)), matPoly);
    grip.rotation.x = 0.25;
    grip.position.set(0, -0.06, -0.04);
    group.add(grip);

    // Compact ring reflex sight
    const ring = new THREE.Mesh(geo(new THREE.TorusGeometry(0.016, 0.004, 6, 14)), matAlloy);
    ring.position.set(0, 0.056, -0.1);
    group.add(ring);

    const mag = new THREE.Mesh(geo(new THREE.CylinderGeometry(0.014, 0.015, 0.145, 8)), matMetal);
    mag.rotation.x = -0.12;
    magRestY = -0.082;
    mag.position.set(0, magRestY, -0.16);
    group.add(mag);
    magMesh = mag;
    muzzleZ = -0.49;
    muzzleY = 0.012;
  } else if (weaponId === 'm24_dmr') {
    // ORION-7 LANCE (Precision long-rail accelerator)
    const body = new THREE.Mesh(geo(new THREE.CapsuleGeometry(0.028, 0.34, 6, 10)), matMetal);
    body.rotation.x = Math.PI * 0.5;
    body.scale.set(0.72, 1, 1.2);
    body.position.set(0, 0.004, -0.16);
    group.add(body);

    const railBarrel = new THREE.Mesh(geo(new THREE.CylinderGeometry(0.012, 0.016, 0.58, 10)), matAlloy);
    railBarrel.rotation.x = Math.PI * 0.5;
    railBarrel.position.set(0, 0.01, -0.56);
    group.add(railBarrel);

    // Accelerator cooling fins
    for (let i = 0; i < 4; i++) {
      const fin = new THREE.Mesh(geo(new THREE.TorusGeometry(0.02, 0.004, 6, 10)), matAccent);
      fin.position.set(0, 0.01, -0.42 - i * 0.08);
      group.add(fin);
    }

    const brake = new THREE.Mesh(geo(new THREE.CylinderGeometry(0.018, 0.014, 0.085, 8)), matPoly);
    brake.rotation.x = Math.PI * 0.5;
    brake.position.set(0, 0.01, -0.87);
    group.add(brake);

    // Long-range variable optic scope
    const scope = new THREE.Mesh(geo(new THREE.CylinderGeometry(0.022, 0.02, 0.24, 12)), matPoly);
    scope.rotation.x = Math.PI * 0.5;
    scope.position.set(0, 0.068, -0.14);
    group.add(scope);
    const scopeLens = new THREE.Mesh(geo(new THREE.CircleGeometry(0.019, 12)), matLens);
    scopeLens.position.set(0, 0.068, -0.262);
    scopeLens.rotation.y = Math.PI;
    group.add(scopeLens);

    // Skeleton precision stock
    const stock = new THREE.Mesh(geo(new THREE.CylinderGeometry(0.016, 0.02, 0.24, 8)), matPoly);
    stock.rotation.x = Math.PI * 0.5;
    stock.position.set(0, 0.002, 0.14);
    group.add(stock);
    const butt = new THREE.Mesh(geo(new THREE.CapsuleGeometry(0.025, 0.08, 4, 8)), matPoly);
    butt.scale.set(0.6, 1, 0.9);
    butt.position.set(0, -0.016, 0.26);
    group.add(butt);

    const grip = new THREE.Mesh(geo(new THREE.CapsuleGeometry(0.016, 0.072, 4, 8)), matPoly);
    grip.rotation.x = 0.28;
    grip.position.set(0, -0.064, -0.03);
    group.add(grip);

    const mag = new THREE.Mesh(geo(new THREE.CapsuleGeometry(0.018, 0.08, 4, 8)), matAlloy);
    mag.scale.set(0.8, 1, 1.3);
    magRestY = -0.068;
    mag.position.set(0, magRestY, -0.18);
    group.add(mag);
    magMesh = mag;
    muzzleZ = -0.92;
  } else if (weaponId === 's12_shotgun') {
    // BREAKER-S FLAK (Close-range scatter cannon)
    const body = new THREE.Mesh(geo(new THREE.CapsuleGeometry(0.033, 0.26, 6, 10)), matMetal);
    body.rotation.x = Math.PI * 0.5;
    body.scale.set(0.88, 1, 1.12);
    body.position.set(0, 0.008, -0.16);
    group.add(body);

    // Dual-tube barrel stack
    const topBarrel = new THREE.Mesh(geo(new THREE.CylinderGeometry(0.018, 0.02, 0.44, 10)), matAlloy);
    topBarrel.rotation.x = Math.PI * 0.5;
    topBarrel.position.set(0, 0.02, -0.44);
    group.add(topBarrel);

    const magTube = new THREE.Mesh(geo(new THREE.CylinderGeometry(0.016, 0.016, 0.36, 10)), matMetal);
    magTube.rotation.x = Math.PI * 0.5;
    magTube.position.set(0, -0.012, -0.4);
    group.add(magTube);

    // Heavy ribbed pump grip
    const pump = new THREE.Mesh(geo(new THREE.CapsuleGeometry(0.024, 0.14, 5, 10)), matPoly);
    pump.rotation.x = Math.PI * 0.5;
    pump.position.set(0, -0.014, -0.34);
    group.add(pump);

    const muzzleAccent = new THREE.Mesh(geo(new THREE.TorusGeometry(0.022, 0.005, 6, 10)), matAccent);
    muzzleAccent.position.set(0, 0.02, -0.62);
    group.add(muzzleAccent);

    const stock = new THREE.Mesh(geo(new THREE.CapsuleGeometry(0.024, 0.22, 5, 8)), matPoly);
    stock.rotation.x = Math.PI * 0.5 + 0.14;
    stock.scale.set(0.76, 1, 1.0);
    stock.position.set(0, -0.032, 0.14);
    group.add(stock);

    const grip = new THREE.Mesh(geo(new THREE.CapsuleGeometry(0.017, 0.072, 4, 8)), matPoly);
    grip.rotation.x = 0.32;
    grip.position.set(0, -0.066, -0.02);
    group.add(grip);

    muzzleZ = -0.68;
    muzzleY = 0.02;
  } else {
    // TALON-2 SIDEARM (Compact pulse pistol)
    const slide = new THREE.Mesh(geo(new THREE.CapsuleGeometry(0.021, 0.16, 6, 10)), matMetal);
    slide.rotation.x = Math.PI * 0.5;
    slide.scale.set(0.84, 1, 1.24);
    slide.position.set(0, 0.022, -0.1);
    group.add(slide);

    const frame = new THREE.Mesh(geo(new THREE.CapsuleGeometry(0.016, 0.13, 5, 8)), matPoly);
    frame.rotation.x = Math.PI * 0.5;
    frame.position.set(0, -0.002, -0.09);
    group.add(frame);

    const comp = new THREE.Mesh(geo(new THREE.CylinderGeometry(0.014, 0.015, 0.065, 8)), matAlloy);
    comp.rotation.x = Math.PI * 0.5;
    comp.position.set(0, 0.02, -0.22);
    group.add(comp);

    const strip = new THREE.Mesh(geo(new THREE.CapsuleGeometry(0.004, 0.09, 3, 6)), matAccent);
    strip.rotation.x = Math.PI * 0.5;
    strip.position.set(0, 0.044, -0.1);
    group.add(strip);

    const grip = new THREE.Mesh(geo(new THREE.CapsuleGeometry(0.017, 0.088, 5, 8)), matPoly);
    grip.rotation.x = 0.28;
    grip.scale.set(0.82, 1, 1.15);
    grip.position.set(0, -0.056, -0.02);
    group.add(grip);

    magMesh = grip;
    magRestY = -0.056;
    muzzleZ = -0.27;
    muzzleY = 0.02;
  }

  // Exact muzzle node for flash & bullet tracer spawn
  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, muzzleY, muzzleZ);
  group.add(muzzle);

  // Momentary stylized muzzle flash star/cone (hidden by default)
  const flashMat = mat(
    new THREE.MeshBasicMaterial({
      color: accentHex,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const flashMesh = new THREE.Mesh(geo(new THREE.ConeGeometry(weaponId === 's12_shotgun' ? 0.14 : 0.08, 0.34, 6)), flashMat);
  flashMesh.rotation.x = -Math.PI * 0.5;
  flashMesh.position.set(0, 0, -0.16);
  flashMesh.visible = false;
  muzzle.add(flashMesh);

  group.traverse((child) => {
    if (child instanceof THREE.Mesh && child !== flashMesh) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });

  const applySkin = (skin: WeaponSkin) => {
    matMetal.color.set(skin.primaryColor);
    matMetal.metalness = skin.metalness;
    matMetal.roughness = skin.roughness;
    matAlloy.color.set(skin.accentColor);
    matAlloy.metalness = Math.min(0.9, skin.metalness + 0.08);
    matAlloy.roughness = Math.max(0.2, skin.roughness - 0.06);
  };

  return {
    group,
    muzzle,
    flashMesh,
    magMesh,
    magRestY,
    accentColor: accentHex,
    applySkin,
    dispose: () => disposables.forEach((d) => d.dispose()),
  };
}
