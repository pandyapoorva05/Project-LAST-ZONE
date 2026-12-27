import * as THREE from 'three';
import { OperativeSkin } from '../types/game';
import { PlayerMoveState } from '../store/gameStore';

export interface CharacterRig {
  root: THREE.Group;
  hips: THREE.Group;
  spine: THREE.Group;
  chest: THREE.Group;
  neck: THREE.Group;
  head: THREE.Group;
  leftShoulder: THREE.Group;
  leftElbow: THREE.Group;
  rightShoulder: THREE.Group;
  rightElbow: THREE.Group;
  leftHip: THREE.Group;
  leftKnee: THREE.Group;
  leftAnkle: THREE.Group;
  rightHip: THREE.Group;
  rightKnee: THREE.Group;
  rightAnkle: THREE.Group;
  materials: {
    uniform: THREE.MeshStandardMaterial;
    vest: THREE.MeshStandardMaterial;
    helmet: THREE.MeshStandardMaterial;
    pants: THREE.MeshStandardMaterial;
    boots: THREE.MeshStandardMaterial;
    accent: THREE.MeshStandardMaterial;
    visor: THREE.MeshStandardMaterial;
    skin: THREE.MeshStandardMaterial;
  };
  animState: {
    phase: number;
    prevSin: number;
    crouchBlend: number;
    moveBlend: number;
    sprintBlend: number;
    walkBlend: number;
    airBlend: number;
    landSquash: number;
    idleTime: number;
  };
  applySkin: (skin: OperativeSkin) => void;
  dispose: () => void;
}

/** Enable shadow casting & receiving across a group subtree */
function configureShadows(obj: THREE.Object3D) {
  obj.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });
}

/**
 * Builds an articulated, realistic tactical military operative (NO primitive cubes!).
 * Oriented facing -Z so `root.rotation.y = yaw` aligns cleanly with Three.js forward.
 * Total standing height ≈ 1.82m, feet resting precisely at y = 0.
 */
export function createOperativeRig(initialSkin: OperativeSkin): CharacterRig {
  const disposables: Array<THREE.BufferGeometry | THREE.Material> = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposables.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposables.push(m);
    return m;
  };

  // Fabric / polymer / metal PBR materials
  const matUniform = trackMat(
    new THREE.MeshStandardMaterial({
      color: initialSkin.colors.uniform,
      roughness: 0.86,
      metalness: 0.04,
    }),
  );
  const matVest = trackMat(
    new THREE.MeshStandardMaterial({
      color: initialSkin.colors.vest,
      roughness: 0.78,
      metalness: 0.12,
    }),
  );
  const matHelmet = trackMat(
    new THREE.MeshStandardMaterial({
      color: initialSkin.colors.helmet,
      roughness: 0.56,
      metalness: 0.22,
    }),
  );
  const matPants = trackMat(
    new THREE.MeshStandardMaterial({
      color: initialSkin.colors.pants,
      roughness: 0.88,
      metalness: 0.04,
    }),
  );
  const matBoots = trackMat(
    new THREE.MeshStandardMaterial({
      color: initialSkin.colors.boots,
      roughness: 0.62,
      metalness: 0.12,
    }),
  );
  const matAccent = trackMat(
    new THREE.MeshStandardMaterial({
      color: initialSkin.colors.accent,
      roughness: 0.68,
      metalness: 0.15,
    }),
  );
  const matVisor = trackMat(
    new THREE.MeshStandardMaterial({
      color: initialSkin.colors.visor,
      roughness: 0.14,
      metalness: 0.82,
    }),
  );
  const matSkin = trackMat(
    new THREE.MeshStandardMaterial({
      color: initialSkin.colors.skin,
      roughness: 0.72,
      metalness: 0.02,
    }),
  );
  const matGunMetal = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#25292a',
      roughness: 0.36,
      metalness: 0.74,
    }),
  );
  const matGunPolymer = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#1b1d1c',
      roughness: 0.58,
      metalness: 0.24,
    }),
  );
  const matGearDark = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#1c1f1d',
      roughness: 0.74,
      metalness: 0.18,
    }),
  );

  const root = new THREE.Group();
  root.name = 'OperativeRoot';

  // ---------------- HIPS / PELVIS ----------------
  const hips = new THREE.Group();
  hips.position.set(0, 0.96, 0);
  root.add(hips);

  // Sculpted pelvis using slightly flattened tapered capsule
  const pelvis = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.145, 0.12, 8, 14)), matPants);
  pelvis.rotation.z = Math.PI * 0.5;
  pelvis.scale.set(0.82, 1.0, 0.78);
  hips.add(pelvis);

  // Tactical duty belt + buckle + side holster & pouches
  const belt = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.175, 0.18, 0.068, 18)), matGearDark);
  belt.scale.set(1.06, 1, 0.76);
  belt.position.set(0, 0.055, 0);
  hips.add(belt);

  const buckle = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.032, 0.032, 0.03, 6)), matAccent);
  buckle.rotation.x = Math.PI * 0.5;
  buckle.position.set(0, 0.055, -0.138);
  hips.add(buckle);

  // Side hip pouches (rounded capsules)
  for (const side of [-1, 1]) {
    const pouch = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.038, 0.055, 4, 8)), matVest);
    pouch.position.set(side * 0.195, 0.01, -0.01);
    hips.add(pouch);
  }
  // Drop-leg holster strap on right side
  const dropHolster = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.036, 0.085, 5, 8)), matGearDark);
  dropHolster.position.set(0.205, -0.16, 0.0);
  hips.add(dropHolster);

  // ---------------- SPINE / CHEST / PLATE CARRIER ----------------
  const spine = new THREE.Group();
  spine.position.set(0, 0.08, 0);
  hips.add(spine);

  // Tapered abdomen / lower torso
  const abdomen = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.165, 0.148, 0.24, 16)), matUniform);
  abdomen.scale.set(1.06, 1, 0.74);
  abdomen.position.set(0, 0.12, 0);
  spine.add(abdomen);

  const chest = new THREE.Group();
  chest.position.set(0, 0.22, 0);
  spine.add(chest);

  // Upper athletic torso
  const upperTorso = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.168, 0.16, 8, 16)), matUniform);
  upperTorso.rotation.z = Math.PI * 0.5;
  upperTorso.scale.set(1.08, 1.0, 0.76);
  upperTorso.position.set(0, 0.18, 0);
  chest.add(upperTorso);

  const coreTorso = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.19, 0.16, 0.28, 18)), matUniform);
  coreTorso.scale.set(1.08, 1, 0.74);
  coreTorso.position.set(0, 0.08, 0);
  chest.add(coreTorso);

  // Contoured ballistic plate carrier vest (front & back sculpted armor shells)
  const vestBody = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.198, 0.175, 0.30, 16)), matVest);
  vestBody.scale.set(1.03, 1, 0.80);
  vestBody.position.set(0, 0.08, 0);
  chest.add(vestBody);

  // Front contoured ceramic plate
  const frontPlate = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.115, 0.13, 6, 12)), matVest);
  frontPlate.scale.set(1.0, 1.0, 0.38);
  frontPlate.position.set(0, 0.11, -0.132);
  chest.add(frontPlate);

  // Front MOLLE mag pouches (3 rounded magazine packs)
  [-0.078, 0, 0.078].forEach((mx) => {
    const mag = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.032, 0.08, 4, 8)), matGearDark);
    mag.scale.set(0.95, 1, 0.65);
    mag.position.set(mx, 0.025, -0.168);
    chest.add(mag);
  });

  // Shoulder straps & brass/tan accent patch
  for (const side of [-1, 1]) {
    const strap = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.032, 0.16, 4, 8)), matGearDark);
    strap.rotation.x = Math.PI * 0.5;
    strap.position.set(side * 0.115, 0.255, 0);
    chest.add(strap);

    // Shoulder armor pauldron pad
    const pauldron = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.082, 12, 10)), matVest);
    pauldron.scale.set(0.92, 0.65, 1.05);
    pauldron.position.set(side * 0.215, 0.23, 0);
    chest.add(pauldron);
  }

  // Tactical callsign patch on upper chest
  const patch = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.04, 0.04, 0.015, 6)), matAccent);
  patch.rotation.x = Math.PI * 0.5;
  patch.position.set(0.06, 0.185, -0.168);
  chest.add(patch);

  // Radio whip antenna rising behind left shoulder
  const radioBody = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.024, 0.085, 4, 8)), matGearDark);
  radioBody.position.set(-0.155, 0.11, -0.14);
  chest.add(radioBody);
  const antenna = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.004, 0.007, 0.28, 6)), matGearDark);
  antenna.position.set(-0.165, 0.29, -0.125);
  antenna.rotation.z = 0.08;
  chest.add(antenna);

  // Tactical Assault Backpack (detailed rounded field pack + rolled mat + top handle)
  const pack = new THREE.Group();
  pack.position.set(0, 0.08, 0.195);
  chest.add(pack);

  const packMain = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.118, 0.19, 8, 14)), matVest);
  packMain.scale.set(1.16, 1.0, 0.66);
  pack.add(packMain);

  const packLower = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.088, 0.16, 6, 12)), matGearDark);
  packLower.rotation.z = Math.PI * 0.5;
  packLower.scale.set(0.75, 1, 0.72);
  packLower.position.set(0, -0.105, 0.055);
  pack.add(packLower);

  // Bedroll strapped on top of pack
  const bedroll = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.048, 0.048, 0.26, 12)), matAccent);
  bedroll.rotation.z = Math.PI * 0.5;
  bedroll.position.set(0, 0.18, 0.02);
  pack.add(bedroll);

  // Vertical strap accents on pack
  [-0.08, 0.08].forEach((sx) => {
    const pStrap = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.014, 0.24, 4, 6)), matAccent);
    pStrap.scale.set(1, 1, 0.5);
    pStrap.position.set(sx, 0, 0.078);
    pack.add(pStrap);
  });

  // ---------------- NECK / HEAD / FAST HELMET ----------------
  const neck = new THREE.Group();
  neck.position.set(0, 0.285, 0);
  chest.add(neck);

  const neckMesh = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.058, 0.068, 0.10, 12)), matGearDark);
  neckMesh.position.set(0, 0.04, 0);
  neck.add(neckMesh);

  const head = new THREE.Group();
  head.position.set(0, 0.105, -0.008);
  neck.add(head);

  // Sculpted cranium/face
  const skull = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.112, 18, 14)), matSkin);
  skull.scale.set(0.88, 1.06, 0.96);
  skull.position.set(0, 0.095, 0);
  head.add(skull);

  // Balaclava / lower face gaiter wrap
  const gaiter = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.096, 0.082, 0.095, 16)), matGearDark);
  gaiter.scale.set(0.92, 1, 0.98);
  gaiter.position.set(0, 0.048, -0.004);
  head.add(gaiter);

  // Sculpted FAST Ballistic Helmet dome
  const helmetShell = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.128, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.62)),
    matHelmet,
  );
  helmetShell.scale.set(0.96, 1.02, 1.08);
  helmetShell.position.set(0, 0.115, 0.006);
  head.add(helmetShell);

  // Helmet rear nape rim
  const helmetRim = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.114, 0.015, 8, 20)), matHelmet);
  helmetRim.rotation.x = Math.PI * 0.5 + 0.14;
  helmetRim.scale.set(0.97, 1.06, 1);
  helmetRim.position.set(0, 0.105, 0.01);
  head.add(helmetRim);

  // NVG front mount shroud
  const nvgMount = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.025, 0.028, 0.022, 6)), matGearDark);
  nvgMount.rotation.x = Math.PI * 0.5;
  nvgMount.position.set(0, 0.168, -0.128);
  head.add(nvgMount);

  // Tactical goggles / visor (wraparound curved shield)
  const visor = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.112, 0.11, 0.056, 16, 1, true, Math.PI * 0.66, Math.PI * 0.68)),
    matVisor,
  );
  visor.position.set(0, 0.106, -0.012);
  head.add(visor);

  // Tactical ear comms headset cups + headband
  for (const side of [-1, 1]) {
    const cup = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.042, 0.042, 0.032, 12)), matGearDark);
    cup.rotation.z = Math.PI * 0.5;
    cup.position.set(side * 0.116, 0.088, 0.01);
    head.add(cup);
  }
  // Boom mic
  const mic = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.005, 0.005, 0.10, 6)), matGearDark);
  mic.rotation.z = Math.PI * 0.42;
  mic.rotation.y = 0.65;
  mic.position.set(-0.075, 0.068, -0.075);
  head.add(mic);

  // ---------------- ARMS ----------------
  const createArm = (side: -1 | 1) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.235, 0.20, 0);
    chest.add(shoulder);

    const deltoid = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.068, 12, 10)), matUniform);
    shoulder.add(deltoid);

    const upperArm = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.052, 0.18, 6, 12)), matUniform);
    upperArm.position.set(0, -0.14, 0);
    shoulder.add(upperArm);

    const elbow = new THREE.Group();
    elbow.position.set(0, -0.28, 0);
    shoulder.add(elbow);

    const elbowPad = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.044, 10, 8)), matGearDark);
    elbowPad.position.set(0, 0, 0.022);
    elbow.add(elbowPad);

    const forearm = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.044, 0.17, 6, 12)), matUniform);
    forearm.position.set(0, -0.125, 0);
    elbow.add(forearm);

    // Watch on left wrist
    if (side === -1) {
      const watch = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.04, 0.04, 0.022, 10)), matGearDark);
      watch.position.set(0, -0.22, 0);
      elbow.add(watch);
    }

    // Gloved tactical hand
    const hand = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.036, 0.045, 5, 10)), matGearDark);
    hand.scale.set(0.82, 1, 0.68);
    hand.position.set(0, -0.265, -0.006);
    elbow.add(hand);

    return { shoulder, elbow };
  };

  const leftArm = createArm(-1);
  const rightArm = createArm(1);

  // ---------------- SCULPTED K-14 CARBINE (attached to right hand/low-ready) ----------------
  const riflePivot = new THREE.Group();
  riflePivot.position.set(-0.02, -0.255, -0.02);
  // Undo shoulder+elbow pitch (~1.40 rad) so riflePivot local axes align horizontally facing -Z
  riflePivot.rotation.set(-1.48, 0, 0);
  rightArm.elbow.add(riflePivot);

  const rifle = new THREE.Group();
  rifle.name = 'K14Carbine';
  // Slight tactical cant inboard toward left support hand (low-ready carry)
  rifle.rotation.set(-0.08, 0.28, 0.06);
  riflePivot.add(rifle);

  // Receiver (sleek chamfered cylinder/capsule profile)
  const receiver = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.028, 0.24, 5, 8)), matGunMetal);
  receiver.rotation.x = Math.PI * 0.5;
  receiver.scale.set(0.75, 1, 1.15);
  receiver.position.set(0, 0, -0.12);
  rifle.add(receiver);

  // Handguard rail shroud
  const handguard = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.024, 0.026, 0.24, 8)), matGunPolymer);
  handguard.rotation.x = Math.PI * 0.5;
  handguard.scale.set(0.85, 1, 1.05);
  handguard.position.set(0, 0.004, -0.34);
  rifle.add(handguard);

  // Tapered steel barrel + muzzle suppressor
  const barrel = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.009, 0.011, 0.26, 8)), matGunMetal);
  barrel.rotation.x = Math.PI * 0.5;
  barrel.position.set(0, 0.006, -0.52);
  rifle.add(barrel);

  const suppressor = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.016, 0.016, 0.11, 10)), matGunPolymer);
  suppressor.rotation.x = Math.PI * 0.5;
  suppressor.position.set(0, 0.006, -0.66);
  rifle.add(suppressor);

  // Collapsible tactical stock
  const stockTube = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.013, 0.014, 0.19, 8)), matGunMetal);
  stockTube.rotation.x = Math.PI * 0.5;
  stockTube.position.set(0, 0.008, 0.09);
  rifle.add(stockTube);
  const buttPad = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.022, 0.068, 4, 8)), matGunPolymer);
  buttPad.scale.set(0.7, 1, 0.9);
  buttPad.position.set(0, -0.008, 0.19);
  rifle.add(buttPad);

  // Curved magazine
  const magMesh = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.018, 0.105, 4, 8)), matGunPolymer);
  magMesh.rotation.x = -0.22;
  magMesh.scale.set(0.78, 1, 1.35);
  magMesh.position.set(0, -0.085, -0.175);
  rifle.add(magMesh);

  // Angled pistol grip
  const grip = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.016, 0.072, 4, 8)), matGunPolymer);
  grip.rotation.x = 0.28;
  grip.scale.set(0.8, 1, 1.1);
  grip.position.set(0, -0.062, -0.045);
  rifle.add(grip);

  // Holo optic on top rail
  const opticMount = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.018, 0.02, 0.068, 8)), matGunMetal);
  opticMount.rotation.x = Math.PI * 0.5;
  opticMount.position.set(0, 0.048, -0.13);
  rifle.add(opticMount);

  // ---------------- LEGS ----------------
  const createLeg = (side: -1 | 1) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.105, -0.03, 0);
    hips.add(hip);

    const thigh = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.078, 0.28, 6, 12)), matPants);
    thigh.position.set(0, -0.20, 0);
    hip.add(thigh);

    // Side cargo pocket
    const cargo = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.028, 0.095, 4, 8)), matPants);
    cargo.scale.set(0.55, 1, 1.35);
    cargo.position.set(side * 0.072, -0.19, 0.01);
    hip.add(cargo);

    const knee = new THREE.Group();
    knee.position.set(0, -0.43, 0);
    hip.add(knee);

    // Contoured ballistic knee pad
    const kneePad = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.056, 10, 8)), matGearDark);
    kneePad.scale.set(0.88, 1.05, 0.65);
    kneePad.position.set(0, 0.01, -0.055);
    knee.add(kneePad);

    const shin = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.06, 0.28, 6, 12)), matPants);
    shin.position.set(0, -0.21, 0);
    knee.add(shin);

    // Ankle + sculpted tactical combat boot (tread sole + toe box + ankle cuff)
    const ankle = new THREE.Group();
    ankle.position.set(0, -0.425, 0);
    knee.add(ankle);

    const bootCuff = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.054, 0.058, 0.10, 12)), matBoots);
    bootCuff.position.set(0, 0.025, 0.005);
    ankle.add(bootCuff);

    const bootFoot = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.048, 0.135, 6, 10)), matBoots);
    bootFoot.rotation.x = Math.PI * 0.5;
    bootFoot.scale.set(0.95, 1, 0.68);
    bootFoot.position.set(0, -0.042, -0.052);
    ankle.add(bootFoot);

    const bootSole = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.049, 0.145, 5, 10)), matGearDark);
    bootSole.rotation.x = Math.PI * 0.5;
    bootSole.scale.set(0.98, 1, 0.28);
    bootSole.position.set(0, -0.066, -0.05);
    ankle.add(bootSole);

    return { hip, knee, ankle };
  };

  const leftLeg = createLeg(-1);
  const rightLeg = createLeg(1);

  configureShadows(root);

  const animState = {
    phase: 0,
    prevSin: 0,
    crouchBlend: 0,
    moveBlend: 0,
    sprintBlend: 0,
    walkBlend: 0,
    airBlend: 0,
    landSquash: 0,
    idleTime: 0,
  };

  const applySkin = (skin: OperativeSkin) => {
    matUniform.color.set(skin.colors.uniform);
    matVest.color.set(skin.colors.vest);
    matHelmet.color.set(skin.colors.helmet);
    matPants.color.set(skin.colors.pants);
    matBoots.color.set(skin.colors.boots);
    matAccent.color.set(skin.colors.accent);
    matVisor.color.set(skin.colors.visor);
    matSkin.color.set(skin.colors.skin);
  };

  const dispose = () => {
    disposables.forEach((d) => d.dispose());
  };

  return {
    root,
    hips,
    spine,
    chest,
    neck,
    head,
    leftShoulder: leftArm.shoulder,
    leftElbow: leftArm.elbow,
    rightShoulder: rightArm.shoulder,
    rightElbow: rightArm.elbow,
    leftHip: leftLeg.hip,
    leftKnee: leftLeg.knee,
    leftAnkle: leftLeg.ankle,
    rightHip: rightLeg.hip,
    rightKnee: rightLeg.knee,
    rightAnkle: rightLeg.ankle,
    materials: {
      uniform: matUniform,
      vest: matVest,
      helmet: matHelmet,
      pants: matPants,
      boots: matBoots,
      accent: matAccent,
      visor: matVisor,
      skin: matSkin,
    },
    animState,
    applySkin,
    dispose,
  };
}

function damp(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

/**
 * Updates smooth procedural skeletal animations for idle, walk, run, sprint, crouch, jump, and landing.
 * Returns `footstep: boolean` when a foot plants on the ground so audio stays synced!
 */
export function updateOperativeAnimation(
  rig: CharacterRig,
  params: {
    dt: number;
    speed: number;
    moveState: PlayerMoveState;
    crouching: boolean;
    grounded: boolean;
    vy: number;
    landImpactSpeed: number;
    forwardSign: number; // +1 moving forward, -1 backing up
  },
): { footstep: boolean; sprinting: boolean } {
  const { dt, speed, moveState, crouching, grounded, vy, landImpactSpeed } = params;
  const s = rig.animState;

  if (landImpactSpeed > 2.0) {
    s.landSquash = Math.min(1, landImpactSpeed / 12);
  }
  s.landSquash = damp(s.landSquash, 0, 10, dt);

  const isMoving = grounded && speed > 0.25;
  const targetMove = isMoving ? Math.min(1, speed / 4.2) : 0;
  const targetSprint = moveState === 'sprinting' && isMoving ? 1 : 0;
  const targetWalk = moveState === 'walking' && isMoving ? 1 : 0;
  const targetCrouch = crouching ? 1 : 0;
  const targetAir = grounded ? 0 : 1;

  s.moveBlend = damp(s.moveBlend, targetMove, 11, dt);
  s.sprintBlend = damp(s.sprintBlend, targetSprint, 9, dt);
  s.walkBlend = damp(s.walkBlend, targetWalk, 10, dt);
  s.crouchBlend = damp(s.crouchBlend, targetCrouch, 12, dt);
  s.airBlend = damp(s.airBlend, targetAir, 13, dt);
  s.idleTime += dt;

  // Stride cycle speed matched to real ground speed (no foot sliding!)
  const freq =
    moveState === 'sprinting'
      ? 11.4
      : crouching
        ? 5.8
        : moveState === 'walking'
          ? 6.4
          : 9.0;
  let footstep = false;
  if (isMoving) {
    s.phase += dt * freq * Math.min(1.25, Math.max(0.55, speed / (moveState === 'sprinting' ? 7.8 : crouching ? 2.2 : moveState === 'walking' ? 2.7 : 5.1)));
    const curSin = Math.sin(s.phase);
    // Zero-crossing fires twice per full stride cycle (left foot, right foot)
    if ((s.prevSin < 0 && curSin >= 0) || (s.prevSin > 0 && curSin <= 0)) {
      footstep = true;
    }
    s.prevSin = curSin;
  }

  const p = s.phase;
  const sinP = Math.sin(p);
  const cosP = Math.cos(p);

  // Stride amplitude scales cleanly across walk, crouch-walk, run, sprint
  const strideAmp = (0.38 + s.sprintBlend * 0.42 - s.walkBlend * 0.14 - s.crouchBlend * 0.10) * s.moveBlend;

  // Idle breathing
  const breath = Math.sin(s.idleTime * 1.9) * 0.015;
  const headScan = Math.sin(s.idleTime * 0.55) * 0.08 * (1 - s.moveBlend);

  // ---------------- HIPS ----------------
  const bob = Math.abs(sinP) * (0.042 + s.sprintBlend * 0.038) * s.moveBlend;
  const crouchDrop = s.crouchBlend * 0.30;
  const landDrop = s.landSquash * 0.16;
  rig.hips.position.y = 0.96 - crouchDrop - landDrop - bob * 0.35 + Math.sin(p * 2) * 0.025 * s.moveBlend;
  rig.hips.rotation.y = sinP * (0.09 + s.sprintBlend * 0.07) * s.moveBlend;
  rig.hips.rotation.z = cosP * 0.03 * s.moveBlend;

  // ---------------- SPINE / CHEST ----------------
  // Facing -Z: negative X rotation leans torso forward (-Z); positive leans back (+Z)
  const forwardLean =
    s.crouchBlend * 0.34 +
    s.moveBlend * (0.09 + s.sprintBlend * 0.22) +
    s.landSquash * 0.18 +
    s.airBlend * 0.12;
  rig.spine.rotation.x = -forwardLean - breath * 0.35;
  rig.chest.rotation.y = -sinP * (0.12 + s.sprintBlend * 0.08) * s.moveBlend;
  rig.chest.rotation.x = -breath * 0.6;
  rig.chest.position.y = 0.22 + breath * 0.25;

  // Keep head level relative to horizon even when leaning/crouching
  rig.neck.rotation.x = forwardLean * 0.72;
  rig.head.rotation.y = headScan + sinP * 0.04 * s.moveBlend;

  // ---------------- LEGS ----------------
  // Ground stride + crouch bend + airborne tuck
  const crouchHipFlex = s.crouchBlend * 0.88;
  const crouchKneeFlex = s.crouchBlend * 1.48;
  const landHipFlex = s.landSquash * 0.42;
  const landKneeFlex = s.landSquash * 0.72;

  const airL = s.airBlend * (vy > 0 ? 0.52 : 0.28);
  const airR = s.airBlend * (vy > 0 ? -0.18 : 0.42);
  const airKneeL = s.airBlend * (vy > 0 ? 0.85 : 0.48);
  const airKneeR = s.airBlend * (vy > 0 ? 0.45 : 0.72);

  // Left leg
  const legL = sinP * strideAmp;
  const kneeL = Math.max(0, -cosP * 0.75 + 0.12) * (strideAmp * 1.35 + 0.05) * s.moveBlend;
  rig.leftHip.rotation.x = legL + crouchHipFlex + landHipFlex + airL;
  rig.leftKnee.rotation.x = -(kneeL + crouchKneeFlex + landKneeFlex + airKneeL);
  rig.leftAnkle.rotation.x = -rig.leftHip.rotation.x * 0.45 - rig.leftKnee.rotation.x * 0.45;

  // Right leg (opposite phase)
  const legR = -sinP * strideAmp;
  const kneeR = Math.max(0, cosP * 0.75 + 0.12) * (strideAmp * 1.35 + 0.05) * s.moveBlend;
  rig.rightHip.rotation.x = legR + crouchHipFlex + landHipFlex + airR;
  rig.rightKnee.rotation.x = -(kneeR + crouchKneeFlex + landKneeFlex + airKneeR);
  rig.rightAnkle.rotation.x = -rig.rightHip.rotation.x * 0.45 - rig.rightKnee.rotation.x * 0.45;

  // ---------------- ARMS (low-ready rifle carry + sprint pump) ----------------
  // Left arm stabilizes rifle across chest during idle/walk/run, pumps slightly while sprinting
  const leftSwing = -sinP * (0.22 + s.sprintBlend * 0.36) * s.moveBlend;
  rig.leftShoulder.rotation.x = damp(
    rig.leftShoulder.rotation.x,
    0.58 - s.sprintBlend * 0.34 + leftSwing - s.airBlend * 0.35,
    12,
    dt,
  );
  rig.leftShoulder.rotation.z = damp(rig.leftShoulder.rotation.z, 0.24 - s.sprintBlend * 0.14, 10, dt);
  rig.leftShoulder.rotation.y = damp(rig.leftShoulder.rotation.y, -0.36 + s.sprintBlend * 0.28, 10, dt);
  rig.leftElbow.rotation.x = damp(rig.leftElbow.rotation.x, 0.78 + s.sprintBlend * 0.36, 12, dt);

  // Right arm holds K-14 Carbine in realistic low-ready tactical stance
  const rightSwing = sinP * (0.14 + s.sprintBlend * 0.32) * s.moveBlend;
  rig.rightShoulder.rotation.x = damp(
    rig.rightShoulder.rotation.x,
    0.52 - s.sprintBlend * 0.12 + rightSwing - s.crouchBlend * 0.06,
    12,
    dt,
  );
  rig.rightShoulder.rotation.z = damp(rig.rightShoulder.rotation.z, -0.14, 10, dt);
  rig.rightShoulder.rotation.y = damp(rig.rightShoulder.rotation.y, 0.12, 10, dt);
  rig.rightElbow.rotation.x = damp(rig.rightElbow.rotation.x, 0.88 + s.sprintBlend * 0.22, 12, dt);

  return { footstep, sprinting: moveState === 'sprinting' };
}
