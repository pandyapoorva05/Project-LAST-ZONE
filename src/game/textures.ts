import * as THREE from 'three';

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  repeatX = 1,
  repeatY = 1,
  colorSpace: THREE.ColorSpace = THREE.SRGBColorSpace,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = colorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

export interface ProceduralTexturePack {
  concrete: THREE.CanvasTexture;
  concreteBump: THREE.CanvasTexture;
  corrugated: THREE.CanvasTexture;
  wood: THREE.CanvasTexture;
  asphalt: THREE.CanvasTexture;
  sandbag: THREE.CanvasTexture;
  terrainDetail: THREE.CanvasTexture;
  helipad: THREE.CanvasTexture;
  bark: THREE.CanvasTexture;
}

let cachedPack: ProceduralTexturePack | null = null;

export function getProceduralTextures(): ProceduralTexturePack {
  if (cachedPack) return cachedPack;

  // 1. Concrete panel texture (bunker/military walls)
  const [cCanvas, cCtx] = makeCanvas(256, 256);
  cCtx.fillStyle = '#6f736e';
  cCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 4800; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const v = 90 + Math.floor(Math.random() * 44);
    cCtx.fillStyle = `rgba(${v},${v + 2},${v - 2},0.18)`;
    cCtx.fillRect(x, y, 2, 2);
  }
  // Panel seam lines & vertical weathering streaks
  cCtx.strokeStyle = 'rgba(30,32,30,0.42)';
  cCtx.lineWidth = 2;
  cCtx.strokeRect(1, 1, 254, 126);
  cCtx.strokeRect(1, 129, 254, 126);
  cCtx.beginPath();
  cCtx.moveTo(128, 0);
  cCtx.lineTo(128, 128);
  cCtx.moveTo(64, 128);
  cCtx.lineTo(64, 256);
  cCtx.stroke();
  for (let i = 0; i < 18; i++) {
    const sx = Math.random() * 256;
    const grad = cCtx.createLinearGradient(sx, 0, sx, 90 + Math.random() * 140);
    grad.addColorStop(0, 'rgba(32,36,28,0.28)');
    grad.addColorStop(1, 'rgba(32,36,28,0)');
    cCtx.fillStyle = grad;
    cCtx.fillRect(sx, 0, 4 + Math.random() * 10, 220);
  }
  // Tie rod holes
  cCtx.fillStyle = 'rgba(25,28,25,0.55)';
  [24, 104, 152, 232].forEach((tx) => {
    [32, 96, 160, 224].forEach((ty) => {
      cCtx.beginPath();
      cCtx.arc(tx, ty, 2.2, 0, Math.PI * 2);
      cCtx.fill();
    });
  });

  // 2. Concrete bump
  const [cbCanvas, cbCtx] = makeCanvas(256, 256);
  cbCtx.fillStyle = '#808080';
  cbCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 4500; i++) {
    const v = 95 + Math.floor(Math.random() * 65);
    cbCtx.fillStyle = `rgb(${v},${v},${v})`;
    cbCtx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
  }
  cbCtx.strokeStyle = '#383838';
  cbCtx.lineWidth = 3;
  cbCtx.strokeRect(1, 1, 254, 126);
  cbCtx.strokeRect(1, 129, 254, 126);

  // 3. Corrugated steel (warehouses & containers)
  const [mCanvas, mCtx] = makeCanvas(256, 256);
  for (let x = 0; x < 256; x++) {
    const ridge = Math.sin((x / 256) * Math.PI * 28) * 0.5 + 0.5;
    const base = Math.floor(105 + ridge * 62);
    mCtx.fillStyle = `rgb(${base - 3},${base},${base + 2})`;
    mCtx.fillRect(x, 0, 1, 256);
  }
  // Subtle rust flecks near bottom
  for (let i = 0; i < 900; i++) {
    const y = 160 + Math.random() * 96;
    mCtx.fillStyle = `rgba(92,52,32,${0.08 + Math.random() * 0.14})`;
    mCtx.fillRect(Math.random() * 256, y, 2 + Math.random() * 4, 2 + Math.random() * 6);
  }

  // 4. Military crate wood
  const [wCanvas, wCtx] = makeCanvas(256, 256);
  wCtx.fillStyle = '#5c4b37';
  wCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 8; i++) {
    const y = i * 32;
    wCtx.fillStyle = i % 2 === 0 ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.03)';
    wCtx.fillRect(0, y, 256, 31);
    wCtx.fillStyle = 'rgba(24,18,12,0.55)';
    wCtx.fillRect(0, y + 31, 256, 1);
  }
  for (let i = 0; i < 1200; i++) {
    wCtx.fillStyle = 'rgba(40,30,18,0.12)';
    wCtx.fillRect(Math.random() * 256, Math.random() * 256, 14 + Math.random() * 28, 1);
  }
  wCtx.strokeStyle = 'rgba(30,24,16,0.65)';
  wCtx.lineWidth = 10;
  wCtx.strokeRect(5, 5, 246, 246);

  // 5. Asphalt road with faded dashed center line
  const [aCanvas, aCtx] = makeCanvas(256, 256);
  aCtx.fillStyle = '#333634';
  aCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 7000; i++) {
    const v = 35 + Math.floor(Math.random() * 40);
    aCtx.fillStyle = `rgba(${v},${v + 1},${v},0.45)`;
    aCtx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
  }
  // Faded edge lines
  aCtx.fillStyle = 'rgba(176,166,138,0.38)';
  aCtx.fillRect(10, 0, 4, 256);
  aCtx.fillRect(242, 0, 4, 256);
  // Dashed center line
  aCtx.fillStyle = 'rgba(196,174,116,0.48)';
  aCtx.fillRect(125, 16, 6, 78);
  aCtx.fillRect(125, 144, 6, 78);

  // 6. Sandbag woven burlap
  const [sCanvas, sCtx] = makeCanvas(128, 128);
  sCtx.fillStyle = '#8b7b60';
  sCtx.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 4) {
    sCtx.fillStyle = y % 8 === 0 ? 'rgba(42,34,22,0.12)' : 'rgba(255,245,220,0.06)';
    sCtx.fillRect(0, y, 128, 2);
  }
  for (let x = 0; x < 128; x += 4) {
    sCtx.fillStyle = x % 8 === 0 ? 'rgba(42,34,22,0.1)' : 'rgba(255,245,220,0.05)';
    sCtx.fillRect(x, 0, 2, 128);
  }

  // 7. Terrain high-frequency detail overlay (neutral mid-grey multiplied over vertex colors)
  const [tCanvas, tCtx] = makeCanvas(256, 256);
  tCtx.fillStyle = '#e0e0e0';
  tCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 8000; i++) {
    const v = 185 + Math.floor(Math.random() * 68);
    tCtx.fillStyle = `rgba(${v},${v},${v},0.45)`;
    tCtx.fillRect(Math.random() * 256, Math.random() * 256, 2 + Math.random() * 2, 2 + Math.random() * 2);
  }
  for (let i = 0; i < 650; i++) {
    const v = 135 + Math.floor(Math.random() * 40);
    tCtx.fillStyle = `rgba(${v},${v + 5},${v - 5},0.3)`;
    tCtx.fillRect(Math.random() * 256, Math.random() * 256, 6, 3);
  }

  // 8. Helipad marking
  const [hCanvas, hCtx] = makeCanvas(512, 512);
  hCtx.fillStyle = '#474a47';
  hCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 5000; i++) {
    const v = 60 + Math.floor(Math.random() * 28);
    hCtx.fillStyle = `rgba(${v},${v},${v},0.25)`;
    hCtx.fillRect(Math.random() * 512, Math.random() * 512, 3, 3);
  }
  hCtx.strokeStyle = 'rgba(196,178,128,0.8)';
  hCtx.lineWidth = 18;
  hCtx.beginPath();
  hCtx.arc(256, 256, 188, 0, Math.PI * 2);
  hCtx.stroke();
  hCtx.strokeStyle = 'rgba(168,48,48,0.72)';
  hCtx.lineWidth = 8;
  hCtx.beginPath();
  hCtx.arc(256, 256, 212, 0, Math.PI * 2);
  hCtx.stroke();
  // H
  hCtx.fillStyle = 'rgba(220,214,196,0.82)';
  hCtx.fillRect(182, 146, 36, 220);
  hCtx.fillRect(294, 146, 36, 220);
  hCtx.fillRect(182, 238, 148, 36);

  // 9. Bark texture
  const [bCanvas, bCtx] = makeCanvas(128, 256);
  bCtx.fillStyle = '#3f3429';
  bCtx.fillRect(0, 0, 128, 256);
  for (let i = 0; i < 240; i++) {
    const x = Math.random() * 128;
    bCtx.fillStyle = Math.random() < 0.5 ? 'rgba(24,18,12,0.45)' : 'rgba(90,74,56,0.3)';
    bCtx.fillRect(x, Math.random() * 256, 2 + Math.random() * 4, 14 + Math.random() * 40);
  }

  cachedPack = {
    concrete: finalizeTexture(cCanvas, 1, 1),
    concreteBump: finalizeTexture(cbCanvas, 1, 1, THREE.NoColorSpace),
    corrugated: finalizeTexture(mCanvas, 2, 1),
    wood: finalizeTexture(wCanvas, 1, 1),
    asphalt: finalizeTexture(aCanvas, 1, 4),
    sandbag: finalizeTexture(sCanvas, 2, 1),
    terrainDetail: finalizeTexture(tCanvas, 36, 36),
    helipad: finalizeTexture(hCanvas, 1, 1),
    bark: finalizeTexture(bCanvas, 1, 2),
  };
  return cachedPack;
}
