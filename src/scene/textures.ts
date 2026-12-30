import * as THREE from 'three';
import { createRng, fbm2D } from '../utils/rng';

export interface PBRSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  emissiveMap?: THREE.CanvasTexture;
}

export interface TextureLibrary {
  concreteDark: PBRSet;
  concreteWarm: PBRSet;
  tileDark: PBRSet;
  tileSlate: PBRSet;
  corrugatedMetal: PBRSet;
  sidewalkPaving: PBRSet;
  tactileYellow: PBRSet;
  windowResidential: PBRSet;
  windowCyberOffice: PBRSet;
  windowDarkGlass: PBRSet;
  roadAsphalt: {
    map: THREE.CanvasTexture;
    normalMap: THREE.CanvasTexture;
    puddleMap: THREE.CanvasTexture;
  };
  signs: Record<string, THREE.CanvasTexture>;
  lanterns: THREE.CanvasTexture[];
  noren: THREE.CanvasTexture;
  vendingFrontBlue: THREE.CanvasTexture;
  vendingFrontRed: THREE.CanvasTexture;
  martInterior: THREE.CanvasTexture;
  ramenInterior: THREE.CanvasTexture;
  ramenMenu: THREE.CanvasTexture;
  bambooLeaf: THREE.CanvasTexture;
  transitMap: THREE.CanvasTexture;
  rooftopHolo: THREE.CanvasTexture;
  carPlate: THREE.CanvasTexture;
  vanLogo: THREE.CanvasTexture;
  dispose: () => void;
}

const JP_FONT = `'Noto Sans JP', 'Yu Gothic UI', 'Meiryo', 'MS Gothic', sans-serif`;
const DISPLAY_FONT = `'Space Grotesk', 'Inter', 'Segoe UI', sans-serif`;

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function toTex(
  canvas: HTMLCanvasElement,
  options: { color?: boolean; repeatX?: number; repeatY?: number; maxAniso?: number; clamp?: boolean } = {}
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = options.color === false ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  if (options.clamp) {
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
  } else {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  }
  if (options.repeatX || options.repeatY) {
    tex.repeat.set(options.repeatX ?? 1, options.repeatY ?? 1);
  }
  tex.anisotropy = options.maxAniso ?? 8;
  tex.needsUpdate = true;
  return tex;
}

function heightToNormal(height: Float32Array, w: number, h: number, strength = 2.5): HTMLCanvasElement {
  const [canvas, ctx] = makeCanvas(w, h);
  const img = ctx.createImageData(w, h);
  const d = img.data;
  for (let y = 0; y < h; y++) {
    const ym = (y - 1 + h) % h;
    const yp = (y + 1) % h;
    for (let x = 0; x < w; x++) {
      const xm = (x - 1 + w) % w;
      const xp = (x + 1) % w;
      const dx = (height[y * w + xp] - height[y * w + xm]) * strength;
      const dy = (height[yp * w + x] - height[ym * w + x]) * strength;
      let nx = -dx;
      let ny = -dy;
      let nz = 1.0;
      const invLen = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;
      const idx = (y * w + x) * 4;
      d[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      d[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      d[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

function createConcretePBR(baseRGB: [number, number, number], seed: number, maxAniso: number): PBRSet {
  const size = 512;
  const rng = createRng(seed);
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);
  const height = new Float32Array(size * size);

  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const nx = x / size;
      const ny = y / size;
      const n1 = fbm2D(nx * 6 + seed, ny * 6, 4);
      const n2 = fbm2D(nx * 24 + seed * 2, ny * 24, 3);
      const streak = fbm2D(nx * 18 + seed, ny * 2.2, 3);
      // Panel seams (2x2 architectural panels)
      const seamX = x % 256 < 3 || x % 256 > 253 ? 1 : 0;
      const seamY = y % 128 < 3 || y % 128 > 125 ? 1 : 0;
      const seam = Math.max(seamX, seamY);
      const grime = Math.max(0, (streak - 0.52) * 1.45) * (0.4 + 0.6 * ((y % 128) / 128));
      const shade = 0.78 + (n1 - 0.5) * 0.28 + (n2 - 0.5) * 0.14 - grime * 0.26 - seam * 0.38;

      const idx = (y * size + x) * 4;
      aImg.data[idx] = Math.max(0, Math.min(255, baseRGB[0] * shade));
      aImg.data[idx + 1] = Math.max(0, Math.min(255, baseRGB[1] * shade));
      aImg.data[idx + 2] = Math.max(0, Math.min(255, baseRGB[2] * shade));
      aImg.data[idx + 3] = 255;

      // Wet rain streaks lower roughness
      const rough = Math.max(0.18, Math.min(0.95, 0.76 + (n2 - 0.5) * 0.22 - grime * 0.38 + seam * 0.15));
      const rv = Math.round(rough * 255);
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;

      height[y * size + x] = n1 * 0.35 + n2 * 0.25 - seam * 0.75;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  // Tie holes
  aCtx.fillStyle = 'rgba(8, 10, 14, 0.65)';
  rCtx.fillStyle = 'rgb(140,140,140)';
  for (let py = 0; py < 4; py++) {
    for (let px = 0; px < 2; px++) {
      for (const hx of [28, 228]) {
        for (const hy of [24, 104]) {
          const cx = px * 256 + hx;
          const cy = py * 128 + hy;
          aCtx.beginPath();
          aCtx.arc(cx, cy, 3.2, 0, Math.PI * 2);
          aCtx.fill();
          height[cy * size + cx] = -0.8;
        }
      }
    }
  }

  // Subtle grime drips from top seams
  for (let i = 0; i < 42; i++) {
    const dx = Math.floor(rng() * size);
    const dy = Math.floor(rng() * 4) * 128;
    const len = 20 + rng() * 90;
    const grad = aCtx.createLinearGradient(dx, dy, dx, dy + len);
    grad.addColorStop(0, 'rgba(6, 9, 14, 0.32)');
    grad.addColorStop(1, 'rgba(6, 9, 14, 0)');
    aCtx.fillStyle = grad;
    aCtx.fillRect(dx - 2, dy, 4 + rng() * 6, len);
  }

  const normalC = heightToNormal(height, size, size, 3.2);
  return {
    map: toTex(albedoC, { color: true, maxAniso }),
    normalMap: toTex(normalC, { color: false, maxAniso }),
    roughnessMap: toTex(roughC, { color: false, maxAniso }),
  };
}

function createTilePBR(baseRGB: [number, number, number], cols: number, rows: number, seed: number, maxAniso: number): PBRSet {
  const size = 512;
  const rng = createRng(seed);
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);
  const height = new Float32Array(size * size);

  const tw = size / cols;
  const th = size / rows;

  // Grout background
  aCtx.fillStyle = `rgb(${Math.round(baseRGB[0] * 0.42)}, ${Math.round(baseRGB[1] * 0.42)}, ${Math.round(baseRGB[2] * 0.45)})`;
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = 'rgb(218, 218, 218)';
  rCtx.fillRect(0, 0, size, size);

  for (let r = 0; r < rows; r++) {
    const offset = (r % 2) * (tw * 0.5);
    for (let c = -1; c <= cols; c++) {
      const tx = Math.round(c * tw + offset);
      const ty = Math.round(r * th);
      const tint = 0.78 + rng() * 0.4;
      const wetPatch = fbm2D(c * 0.45 + seed, r * 0.3, 3);
      const rr = Math.round(Math.min(255, baseRGB[0] * tint));
      const gg = Math.round(Math.min(255, baseRGB[1] * tint));
      const bb = Math.round(Math.min(255, baseRGB[2] * tint));
      aCtx.fillStyle = `rgb(${rr},${gg},${bb})`;
      aCtx.fillRect(tx + 2, ty + 2, Math.ceil(tw - 3), Math.ceil(th - 3));

      // Wet rain gloss varies across ceramic tiles
      const rough = Math.round(Math.max(45, Math.min(180, (0.34 + (rng() - 0.5) * 0.16 - (wetPatch - 0.5) * 0.32) * 255)));
      rCtx.fillStyle = `rgb(${rough},${rough},${rough})`;
      rCtx.fillRect(tx + 2, ty + 2, Math.ceil(tw - 3), Math.ceil(th - 3));

      for (let py = Math.max(0, ty + 2); py < Math.min(size, ty + Math.ceil(th - 1)); py++) {
        for (let px = Math.max(0, tx + 2); px < Math.min(size, tx + Math.ceil(tw - 1)); px++) {
          height[py * size + px] = 0.65 + (wetPatch - 0.5) * 0.08;
        }
      }
    }
  }

  // Subtle vertical rain sheen streaks
  for (let i = 0; i < 28; i++) {
    const sx = rng() * size;
    const sw = 8 + rng() * 24;
    const g = aCtx.createLinearGradient(0, 0, 0, size);
    g.addColorStop(0, 'rgba(6, 10, 18, 0.24)');
    g.addColorStop(0.5, 'rgba(6, 10, 18, 0.06)');
    g.addColorStop(1, 'rgba(6, 10, 18, 0.2)');
    aCtx.fillStyle = g;
    aCtx.fillRect(sx, 0, sw, size);
    rCtx.fillStyle = 'rgba(52, 52, 52, 0.28)';
    rCtx.fillRect(sx, 0, sw, size);
  }

  const normalC = heightToNormal(height, size, size, 3.6);
  return {
    map: toTex(albedoC, { color: true, maxAniso }),
    normalMap: toTex(normalC, { color: false, maxAniso }),
    roughnessMap: toTex(roughC, { color: false, maxAniso }),
  };
}

function createCorrugatedMetalPBR(maxAniso: number): PBRSet {
  const size = 512;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);
  const height = new Float32Array(size * size);
  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const ridge = Math.sin((y / size) * Math.PI * 2 * 24) * 0.5 + 0.5;
    const grimeBottom = Math.pow(y / size, 2.2) * 0.35;
    for (let x = 0; x < size; x++) {
      const wear = fbm2D((x / size) * 8, (y / size) * 8, 3);
      const val = (0.28 + ridge * 0.16) * (1 - grimeBottom * 0.5) + (wear - 0.5) * 0.08;
      const idx = (y * size + x) * 4;
      aImg.data[idx] = Math.round(Math.max(0, Math.min(255, val * 185 + grimeBottom * 28)));
      aImg.data[idx + 1] = Math.round(Math.max(0, Math.min(255, val * 195 + grimeBottom * 14)));
      aImg.data[idx + 2] = Math.round(Math.max(0, Math.min(255, val * 220)));
      aImg.data[idx + 3] = 255;

      const rv = Math.round(Math.max(60, Math.min(210, (0.42 + (1 - ridge) * 0.18 + grimeBottom * 0.35) * 255)));
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;

      height[y * size + x] = ridge * 0.85 + wear * 0.12;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  const normalC = heightToNormal(height, size, size, 4.2);

  return {
    map: toTex(albedoC, { color: true, maxAniso }),
    normalMap: toTex(normalC, { color: false, maxAniso }),
    roughnessMap: toTex(roughC, { color: false, maxAniso }),
  };
}

function createSidewalkPBR(maxAniso: number): PBRSet {
  const size = 512;
  const rng = createRng(909);
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);
  const height = new Float32Array(size * size);
  const cols = 4;
  const rows = 4;
  const tw = size / cols;
  const th = size / rows;

  aCtx.fillStyle = '#141922';
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = 'rgb(160,160,160)';
  rCtx.fillRect(0, 0, size, size);

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const tx = c * tw;
      const ty = r * th;
      const base = 36 + Math.floor(rng() * 14);
      aCtx.fillStyle = `rgb(${base}, ${base + 3}, ${base + 10})`;
      aCtx.fillRect(tx + 3, ty + 3, tw - 6, th - 6);

      // Puddle wet spots make parts super glossy
      const wet = fbm2D(c * 0.9 + 2, r * 0.9 + 4, 3);
      const rough = Math.round(Math.max(24, Math.min(185, (0.22 + wet * 0.42) * 255)));
      rCtx.fillStyle = `rgb(${rough},${rough},${rough})`;
      rCtx.fillRect(tx + 3, ty + 3, tw - 6, th - 6);

      for (let i = 0; i < 120; i++) {
        const px = tx + 4 + rng() * (tw - 8);
        const py = ty + 4 + rng() * (th - 8);
        const speck = base + Math.floor((rng() - 0.5) * 18);
        aCtx.fillStyle = `rgb(${speck},${speck + 2},${speck + 7})`;
        aCtx.fillRect(px, py, 2, 2);
      }

      for (let py = ty + 3; py < ty + th - 3; py++) {
        for (let px = tx + 3; px < tx + tw - 3; px++) {
          height[py * size + px] = 0.7 + (rng() - 0.5) * 0.08;
        }
      }
    }
  }

  // Soft dark puddle pools across sidewalk
  for (let i = 0; i < 5; i++) {
    const cx = rng() * size;
    const cy = rng() * size;
    const rad = 50 + rng() * 90;
    const g = rCtx.createRadialGradient(cx, cy, 4, cx, cy, rad);
    g.addColorStop(0, 'rgba(18,18,18,0.85)');
    g.addColorStop(1, 'rgba(18,18,18,0)');
    rCtx.fillStyle = g;
    rCtx.beginPath();
    rCtx.arc(cx, cy, rad, 0, Math.PI * 2);
    rCtx.fill();

    const ag = aCtx.createRadialGradient(cx, cy, 4, cx, cy, rad);
    ag.addColorStop(0, 'rgba(10,13,20,0.42)');
    ag.addColorStop(1, 'rgba(10,13,20,0)');
    aCtx.fillStyle = ag;
    aCtx.beginPath();
    aCtx.arc(cx, cy, rad, 0, Math.PI * 2);
    aCtx.fill();
  }

  const normalC = heightToNormal(height, size, size, 3.8);
  return {
    map: toTex(albedoC, { color: true, maxAniso }),
    normalMap: toTex(normalC, { color: false, maxAniso }),
    roughnessMap: toTex(roughC, { color: false, maxAniso }),
  };
}

function createTactileYellowPBR(maxAniso: number): PBRSet {
  const size = 256;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);
  const height = new Float32Array(size * size);

  aCtx.fillStyle = '#c4981e';
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = 'rgb(110,110,110)';
  rCtx.fillRect(0, 0, size, size);

  // Classic Japanese raised blister dots
  for (let gy = 0; gy < 6; gy++) {
    for (let gx = 0; gx < 6; gx++) {
      const cx = (gx + 0.5) * (size / 6);
      const cy = (gy + 0.5) * (size / 6);
      const g = aCtx.createRadialGradient(cx - 2, cy - 2, 1, cx, cy, 10);
      g.addColorStop(0, '#e3ba3b');
      g.addColorStop(1, '#9c7712');
      aCtx.fillStyle = g;
      aCtx.beginPath();
      aCtx.arc(cx, cy, 9.5, 0, Math.PI * 2);
      aCtx.fill();

      for (let py = Math.max(0, Math.floor(cy - 10)); py < Math.min(size, Math.ceil(cy + 10)); py++) {
        for (let px = Math.max(0, Math.floor(cx - 10)); px < Math.min(size, Math.ceil(cx + 10)); px++) {
          const dist = Math.hypot(px - cx, py - cy);
          if (dist < 10) height[py * size + px] = Math.cos((dist / 10) * Math.PI * 0.5) * 0.9;
        }
      }
    }
  }
  aCtx.strokeStyle = 'rgba(40, 32, 12, 0.55)';
  aCtx.lineWidth = 4;
  aCtx.strokeRect(2, 2, size - 4, size - 4);

  const normalC = heightToNormal(height, size, size, 4.5);
  return {
    map: toTex(albedoC, { color: true, maxAniso }),
    normalMap: toTex(normalC, { color: false, maxAniso }),
    roughnessMap: toTex(roughC, { color: false, maxAniso }),
  };
}

function createWindowFacadePBR(mode: 'residential' | 'office' | 'dark', seed: number, maxAniso: number): PBRSet {
  const size = 512;
  const rng = createRng(seed);
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [emisC, eCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);
  const height = new Float32Array(size * size);

  const cols = mode === 'office' ? 6 : 4;
  const rows = mode === 'office' ? 6 : 4;
  const cw = size / cols;
  const ch = size / rows;

  // Frame base
  aCtx.fillStyle = mode === 'office' ? '#121824' : '#1b202b';
  aCtx.fillRect(0, 0, size, size);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = 'rgb(165,165,165)';
  rCtx.fillRect(0, 0, size, size);

  const palettes =
    mode === 'office'
      ? ['#68e6ff', '#d4f6ff', '#ffd99e', '#8bb4ff', '#ff70b8']
      : ['#ffca7a', '#ffad54', '#ffe5b8', '#6be0ff', '#ff76a8', '#c6d8ff'];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const mx = mode === 'office' ? 6 : 9;
      const my = mode === 'office' ? 8 : 11;
      const wx = c * cw + mx;
      const wy = r * ch + my;
      const ww = cw - mx * 2;
      const wh = ch - my * 2;

      const litChance = mode === 'dark' ? 0.16 : mode === 'office' ? 0.56 : 0.44;
      const isLit = rng() < litChance;

      // Glass base dark reflection
      const gGrad = aCtx.createLinearGradient(wx, wy, wx, wy + wh);
      gGrad.addColorStop(0, '#101d30');
      gGrad.addColorStop(0.55, '#0b1422');
      gGrad.addColorStop(1, '#182438');
      aCtx.fillStyle = gGrad;
      aCtx.fillRect(wx, wy, ww, wh);

      // Glossy glass roughness
      rCtx.fillStyle = 'rgb(26, 26, 26)';
      rCtx.fillRect(wx, wy, ww, wh);

      if (isLit) {
        const col = palettes[Math.floor(rng() * palettes.length)];
        const strength = 0.45 + rng() * 0.55;
        const ig = eCtx.createLinearGradient(wx, wy, wx, wy + wh);
        ig.addColorStop(0, col);
        ig.addColorStop(1, '#16111c');
        eCtx.globalAlpha = strength;
        eCtx.fillStyle = ig;
        eCtx.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);

        // Interior Venetian blinds or desk/shelf silhouettes
        eCtx.globalAlpha = 0.55;
        eCtx.fillStyle = '#07090f';
        if (rng() < 0.55) {
          const blindsH = wh * (0.2 + rng() * 0.42);
          for (let by = wy + 3; by < wy + blindsH; by += 5) {
            eCtx.fillRect(wx + 2, by, ww - 4, 2.2);
          }
        }
        // Furniture/person/monitor silhouette at bottom
        eCtx.globalAlpha = 0.72;
        if (mode === 'office') {
          eCtx.fillRect(wx + 4, wy + wh * 0.72, ww - 8, wh * 0.28);
          eCtx.fillStyle = col;
          eCtx.globalAlpha = 0.85;
          eCtx.fillRect(wx + ww * 0.18, wy + wh * 0.56, ww * 0.22, wh * 0.12);
          eCtx.fillRect(wx + ww * 0.56, wy + wh * 0.54, ww * 0.26, wh * 0.13);
        } else {
          const silX = wx + rng() * ww * 0.35;
          eCtx.fillRect(silX, wy + wh * 0.55, ww * (0.25 + rng() * 0.3), wh * 0.45);
          // Warm curtains on sides
          if (rng() < 0.5) {
            eCtx.globalAlpha = 0.5;
            eCtx.fillRect(wx + 1, wy + 1, ww * 0.16, wh - 2);
            eCtx.fillRect(wx + ww * 0.84, wy + 1, ww * 0.16, wh - 2);
          }
        }
        eCtx.globalAlpha = 1;

        aCtx.fillStyle = col;
        aCtx.globalAlpha = 0.28;
        aCtx.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);
        aCtx.globalAlpha = 1;
      }

      // Inner mullion divider
      aCtx.fillStyle = '#0e131d';
      eCtx.fillStyle = '#000000';
      aCtx.fillRect(wx + ww * 0.5 - 1.5, wy, 3, wh);
      eCtx.fillRect(wx + ww * 0.5 - 1.5, wy, 3, wh);
      if (mode === 'residential') {
        aCtx.fillRect(wx, wy + wh * 0.62 - 1.5, ww, 3);
        eCtx.fillRect(wx, wy + wh * 0.62 - 1.5, ww, 3);
      }

      // Recessed height for normal map
      for (let py = Math.floor(wy); py < Math.ceil(wy + wh); py++) {
        for (let px = Math.floor(wx); px < Math.ceil(wx + ww); px++) {
          height[py * size + px] = 0.15;
        }
      }
      // Raised outer sill
      for (let py = Math.max(0, Math.floor(wy - 4)); py < Math.floor(wy); py++) {
        for (let px = Math.floor(wx - 2); px < Math.ceil(wx + ww + 2); px++) {
          height[py * size + px] = 0.9;
        }
      }
    }
  }

  const normalC = heightToNormal(height, size, size, 3.8);
  return {
    map: toTex(albedoC, { color: true, maxAniso }),
    emissiveMap: toTex(emisC, { color: true, maxAniso }),
    normalMap: toTex(normalC, { color: false, maxAniso }),
    roughnessMap: toTex(roughC, { color: false, maxAniso }),
  };
}

/**
 * Generates the 1024x1024 world-mapped road asphalt texture (x in [-18,18], z in [-18,18]).
 * Crossroad: E-W avenue z in [1.5, 11.5], N-S street x in [1.5, 10.5].
 */
function createRoadAsphaltTextures(maxAniso: number): {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  puddleMap: THREE.CanvasTexture;
} {
  const size = 1024;
  const rng = createRng(2077);
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [puddleC, pCtx] = makeCanvas(size, size);
  const height = new Float32Array(size * size);

  const aImg = aCtx.createImageData(size, size);
  const pImg = pCtx.createImageData(size, size);

  const wxToPx = (wx: number) => ((wx + 18) / 36) * size;
  const wzToPx = (wz: number) => ((wz + 18) / 36) * size;

  for (let y = 0; y < size; y++) {
    const wz = (y / size) * 36 - 18;
    for (let x = 0; x < size; x++) {
      const wx = (x / size) * 36 - 18;
      const g1 = fbm2D(x / 85, y / 85, 4);
      const g2 = fbm2D(x / 18 + 11, y / 18 + 7, 3);
      const grain = (rng() - 0.5) * 0.08;

      // Tire wear tracks along lanes
      const ewWear =
        Math.exp(-Math.pow(wz - 3.3, 2) / 0.45) +
        Math.exp(-Math.pow(wz - 4.7, 2) / 0.45) +
        Math.exp(-Math.pow(wz - 8.3, 2) / 0.45) +
        Math.exp(-Math.pow(wz - 9.7, 2) / 0.45);
      const nsWear =
        Math.exp(-Math.pow(wx - 3.2, 2) / 0.45) +
        Math.exp(-Math.pow(wx - 4.5, 2) / 0.45) +
        Math.exp(-Math.pow(wx - 7.5, 2) / 0.45) +
        Math.exp(-Math.pow(wx - 8.8, 2) / 0.45);
      const wear = Math.min(1, (ewWear + nsWear) * 0.42);

      // Puddles favor curbs, intersection apron, and organic depressions
      const macroPuddle = fbm2D(wx * 0.24 + 4.3, wz * 0.24 + 2.1, 4);
      const curbEW = Math.exp(-Math.pow(Math.min(Math.abs(wz - 1.5), Math.abs(wz - 11.5)), 2) / 2.6);
      const curbNS = Math.exp(-Math.pow(Math.min(Math.abs(wx - 1.5), Math.abs(wx - 10.5)), 2) / 2.6);
      const heroCornerPool = Math.exp(-((wx - 2.4) ** 2 + (wz - 9.2) ** 2) / 26) * 0.42;
      const centerPool = Math.exp(-((wx - 6.0) ** 2 + (wz - 6.4) ** 2) / 22) * 0.34;
      const eastPool = Math.exp(-((wx - 12.2) ** 2 + (wz - 5.2) ** 2) / 18) * 0.35;
      const puddleVal = Math.max(
        0,
        Math.min(1, (macroPuddle - 0.38) * 2.5 + curbEW * 0.34 + curbNS * 0.32 + heroCornerPool + centerPool + eastPool + wear * 0.22)
      );

      // Base wet asphalt color (darker in puddles)
      const base = (24 + g1 * 18 + g2 * 10 + grain * 18) * (1 - puddleVal * 0.34) * (1 - wear * 0.14);
      const idx = (y * size + x) * 4;
      aImg.data[idx] = Math.max(8, Math.min(255, base * 0.96));
      aImg.data[idx + 1] = Math.max(9, Math.min(255, base * 1.0));
      aImg.data[idx + 2] = Math.max(12, Math.min(255, base * 1.14));
      aImg.data[idx + 3] = 255;

      const pv = Math.round(puddleVal * 255);
      pImg.data[idx] = pv;
      pImg.data[idx + 1] = Math.round(wear * 255);
      pImg.data[idx + 2] = Math.round((0.5 + grain) * 255);
      pImg.data[idx + 3] = 255;

      height[y * size + x] = (g2 * 0.65 + grain * 0.8 + g1 * 0.25) * (1 - puddleVal * 0.88);
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  pCtx.putImageData(pImg, 0, 0);

  // Subtle dark cracks in asphalt
  aCtx.strokeStyle = 'rgba(8, 10, 14, 0.55)';
  for (let i = 0; i < 24; i++) {
    let cx = rng() * size;
    let cy = rng() * size;
    aCtx.lineWidth = 0.8 + rng() * 1.2;
    aCtx.beginPath();
    aCtx.moveTo(cx, cy);
    for (let s = 0; s < 10; s++) {
      cx += (rng() - 0.5) * 46;
      cy += (rng() - 0.5) * 46;
      aCtx.lineTo(cx, cy);
    }
    aCtx.stroke();
  }

  // Painted Japanese Road Markings
  aCtx.save();
  // Softly worn paint helper
  const paintLine = (x1: number, z1: number, x2: number, z2: number, color: string, widthM: number, dashed = false) => {
    aCtx.strokeStyle = color;
    aCtx.lineWidth = (widthM / 36) * size;
    aCtx.setLineDash(dashed ? [24, 22] : []);
    aCtx.beginPath();
    aCtx.moveTo(wxToPx(x1), wzToPx(z1));
    aCtx.lineTo(wxToPx(x2), wzToPx(z2));
    aCtx.stroke();
  };

  // E-W Avenue double yellow center line (skipping intersection x in [1.1, 10.9])
  paintLine(-18, 6.32, 0.2, 6.32, 'rgba(218, 162, 42, 0.86)', 0.14);
  paintLine(-18, 6.68, 0.2, 6.68, 'rgba(218, 162, 42, 0.86)', 0.14);
  paintLine(11.8, 6.32, 18, 6.32, 'rgba(218, 162, 42, 0.86)', 0.14);
  paintLine(11.8, 6.68, 18, 6.68, 'rgba(218, 162, 42, 0.86)', 0.14);

  // N-S Street center dashed white/amber line
  paintLine(6.0, -18, 6.0, 0.2, 'rgba(220, 226, 236, 0.72)', 0.16, true);
  paintLine(6.0, 12.8, 6.0, 18, 'rgba(220, 226, 236, 0.72)', 0.16, true);

  // White edge lines
  paintLine(-18, 1.95, 1.2, 1.95, 'rgba(225, 230, 240, 0.55)', 0.14);
  paintLine(-18, 11.05, 1.2, 11.05, 'rgba(225, 230, 240, 0.55)', 0.14);
  paintLine(10.8, 1.95, 18, 1.95, 'rgba(225, 230, 240, 0.55)', 0.14);
  paintLine(10.8, 11.05, 18, 11.05, 'rgba(225, 230, 240, 0.55)', 0.14);

  // Stop bars (authentic Japan LEFT-HAND drive!)
  aCtx.setLineDash([]);
  paintLine(-2.2, 1.9, -2.2, 6.3, 'rgba(235, 240, 246, 0.86)', 0.38);
  paintLine(14.2, 6.7, 14.2, 11.1, 'rgba(235, 240, 246, 0.86)', 0.38);
  paintLine(6.1, -2.0, 10.1, -2.0, 'rgba(235, 240, 246, 0.86)', 0.38);
  paintLine(1.9, 14.9, 5.9, 14.9, 'rgba(235, 240, 246, 0.86)', 0.38);

  // Crisp Japanese Zebra Crosswalks
  aCtx.fillStyle = 'rgba(228, 234, 242, 0.82)';
  const drawZebraEW = (xCenter: number) => {
    for (let z = 2.0; z <= 10.8; z += 0.92) {
      aCtx.fillRect(wxToPx(xCenter - 1.35), wzToPx(z), (2.7 / 36) * size, (0.46 / 36) * size);
    }
  };
  const drawZebraNS = (zCenter: number) => {
    for (let x = 2.0; x <= 9.8; x += 0.92) {
      aCtx.fillRect(wxToPx(x), wzToPx(zCenter - 1.3), (0.46 / 36) * size, (2.6 / 36) * size);
    }
  };
  drawZebraEW(0.0);
  drawZebraEW(12.0);
  drawZebraNS(0.0);
  drawZebraNS(12.8);

  // Painted directional arrows (matching Japan left-hand traffic!)
  const drawArrow = (wx: number, wz: number, rotRad: number) => {
    aCtx.save();
    aCtx.translate(wxToPx(wx), wzToPx(wz));
    aCtx.rotate(rotRad);
    aCtx.fillStyle = 'rgba(222, 228, 238, 0.65)';
    aCtx.beginPath();
    aCtx.moveTo(0, -28);
    aCtx.lineTo(13, -6);
    aCtx.lineTo(5, -6);
    aCtx.lineTo(5, 28);
    aCtx.lineTo(-5, 28);
    aCtx.lineTo(-5, -6);
    aCtx.lineTo(-13, -6);
    aCtx.closePath();
    aCtx.fill();
    aCtx.restore();
  };
  drawArrow(-8.5, 4.0, Math.PI * 0.5);   // Eastbound (+X)
  drawArrow(-12.5, 9.0, -Math.PI * 0.5); // Westbound (-X)
  drawArrow(14.5, 4.0, Math.PI * 0.5);   // Eastbound (+X)
  drawArrow(8.2, -7.5, Math.PI);         // Southbound (+Z)
  drawArrow(3.8, -10.5, 0);              // Northbound (-Z)

  // Subtle Japanese pavement stencil "止まれ" near stop bars
  aCtx.fillStyle = 'rgba(225, 232, 240, 0.48)';
  aCtx.font = `900 22px ${JP_FONT}`;
  aCtx.textAlign = 'center';
  aCtx.textBaseline = 'middle';
  aCtx.save();
  aCtx.translate(wxToPx(-3.8), wzToPx(4.0));
  aCtx.rotate(Math.PI * 0.5);
  aCtx.fillText('止まれ', 0, 0);
  aCtx.restore();

  // Subtle wear scuffing over paint so it doesn't look sticker-clean
  for (let i = 0; i < 420; i++) {
    const px = rng() * size;
    const py = rng() * size;
    aCtx.fillStyle = `rgba(18, 22, 30, ${0.14 + rng() * 0.22})`;
    aCtx.fillRect(px, py, 2 + rng() * 8, 1 + rng() * 4);
  }
  aCtx.restore();

  // Subtle oil/drain shadow along manholes
  for (const [mx, mz] of [[6.0, 6.5], [-4.5, 4.0], [3.5, 14.5], [14.0, 8.8]]) {
    const px = wxToPx(mx);
    const pz = wzToPx(mz);
    aCtx.fillStyle = '#202630';
    aCtx.beginPath();
    aCtx.arc(px, pz, 11, 0, Math.PI * 2);
    aCtx.fill();
    aCtx.strokeStyle = '#384252';
    aCtx.lineWidth = 2;
    aCtx.stroke();
  }

  const normalC = heightToNormal(height, size, size, 2.2);
  return {
    map: toTex(albedoC, { color: true, clamp: true, maxAniso }),
    normalMap: toTex(normalC, { color: false, clamp: true, maxAniso }),
    puddleMap: toTex(puddleC, { color: false, clamp: true, maxAniso }),
  };
}

interface SignSpec {
  w: number;
  h: number;
  bg: string;
  bg2?: string;
  border: string;
  glow: string;
  textColor: string;
  lines: string[];
  vertical?: boolean;
  sub?: string;
  accent?: string;
  style?: 'solid' | 'outlined' | 'cyber';
  maxAniso: number;
}

function createNeonSignTex(spec: SignSpec): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(spec.w, spec.h);
  const { w, h } = spec;

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, spec.bg);
  grad.addColorStop(1, spec.bg2 ?? spec.bg);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle diagonal halftone/scanlines
  ctx.fillStyle = 'rgba(255,255,255,0.035)';
  for (let y = 0; y < h; y += 6) {
    ctx.fillRect(0, y, w, 1.5);
  }

  // Outer glowing border
  ctx.save();
  ctx.strokeStyle = spec.border;
  ctx.lineWidth = Math.max(6, Math.min(w, h) * 0.042);
  ctx.shadowColor = spec.glow;
  ctx.shadowBlur = 22;
  ctx.strokeRect(12, 12, w - 24, h - 24);
  ctx.restore();

  // Inner fine border line
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 2;
  ctx.strokeRect(24, 24, w - 48, h - 48);

  if (spec.vertical) {
    const chars = spec.lines.join('').split('');
    const usableH = h - 92;
    const step = usableH / Math.max(1, chars.length);
    const fontSize = Math.min(w * 0.62, step * 0.86);
    ctx.font = `900 ${fontSize}px ${JP_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    chars.forEach((ch, i) => {
      const cy = 50 + step * (i + 0.5);
      ctx.save();
      ctx.shadowColor = spec.glow;
      ctx.shadowBlur = 26;
      ctx.fillStyle = spec.glow;
      ctx.fillText(ch, w / 2, cy);
      ctx.shadowBlur = 10;
      ctx.fillStyle = spec.textColor;
      ctx.fillText(ch, w / 2, cy);
      ctx.restore();
    });

    if (spec.sub) {
      ctx.fillStyle = spec.accent ?? spec.border;
      ctx.font = `700 ${Math.round(w * 0.12)}px ${DISPLAY_FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText(spec.sub, w / 2, h - 32);
    }
  } else {
    const count = spec.lines.length;
    const blockH = spec.sub ? h * 0.66 : h * 0.78;
    const startY = spec.sub ? h * 0.14 : (h - blockH) / 2;
    const step = blockH / Math.max(1, count);

    spec.lines.forEach((line, i) => {
      const cy = startY + step * (i + 0.5);
      const isLatin = /^[A-Z0-9\s\-./·]+$/.test(line);
      const maxCharSize = (w - 64) / Math.max(2, line.length * (isLatin ? 0.62 : 0.96));
      const fSize = Math.min(step * 0.78, maxCharSize);
      ctx.font = isLatin ? `700 ${fSize}px ${DISPLAY_FONT}` : `900 ${fSize}px ${JP_FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      ctx.save();
      ctx.shadowColor = spec.glow;
      ctx.shadowBlur = 28;
      ctx.fillStyle = spec.glow;
      ctx.fillText(line, w / 2, cy);
      ctx.shadowBlur = 9;
      ctx.fillStyle = spec.textColor;
      ctx.fillText(line, w / 2, cy);
      ctx.restore();
    });

    if (spec.sub) {
      ctx.fillStyle = spec.accent ?? spec.border;
      ctx.fillRect(42, h * 0.78, w - 84, 3);
      ctx.font = `600 ${Math.round(h * 0.095)}px ${DISPLAY_FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = spec.textColor;
      ctx.fillText(spec.sub, w / 2, h * 0.875);
    }
  }

  return toTex(c, { color: true, clamp: true, maxAniso: spec.maxAniso });
}

function createLanternTex(char: string, baseColor: string, glowColor: string, maxAniso: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, '#3a090d');
  g.addColorStop(0.18, baseColor);
  g.addColorStop(0.5, glowColor);
  g.addColorStop(0.82, baseColor);
  g.addColorStop(1, '#32070b');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);

  // Horizontal bamboo ribs
  ctx.strokeStyle = 'rgba(20, 6, 6, 0.45)';
  ctx.lineWidth = 4;
  for (let y = 20; y < 256; y += 26) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }

  // Kanji character on both sides
  ctx.font = `900 108px ${JP_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#180608';
  ctx.fillText(char, 64, 130);
  ctx.fillText(char, 192, 130);

  return toTex(c, { color: true, maxAniso });
}

function createNorenTex(maxAniso: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 256);
  ctx.fillStyle = '#121b38';
  ctx.fillRect(0, 0, 512, 256);

  // Subtle indigo cloth weave
  ctx.fillStyle = 'rgba(255,255,255,0.03)';
  for (let y = 0; y < 256; y += 4) ctx.fillRect(0, y, 512, 1);

  // Red stripe accent at bottom
  ctx.fillStyle = '#a82230';
  ctx.fillRect(0, 206, 512, 12);

  // Kanji panels
  const chars = ['黒', '猫', '麺', '処'];
  ctx.font = `900 72px ${JP_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  chars.forEach((ch, i) => {
    const cx = i * 128 + 64;
    if (i > 0) {
      ctx.fillStyle = '#04060b';
      ctx.fillRect(i * 128 - 4, 34, 8, 222);
    }
    ctx.fillStyle = '#f2ede4';
    ctx.fillText(ch, cx, 118);
  });

  return toTex(c, { color: true, clamp: true, maxAniso });
}

function createVendingTex(theme: 'blue' | 'red', maxAniso: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 512);
  ctx.fillStyle = theme === 'blue' ? '#122744' : '#3a1019';
  ctx.fillRect(0, 0, 256, 512);

  // Lit glass display window
  ctx.fillStyle = theme === 'blue' ? '#d9f4ff' : '#ffe8e0';
  ctx.fillRect(16, 22, 224, 240);

  // 3 rows of colorful Japanese drink cans/bottles
  const canColors = ['#e0324a', '#2684ff', '#2cc47c', '#f5c034', '#ff7b29', '#7f5af0', '#ffffff', '#1d1f29'];
  const rng = createRng(theme === 'blue' ? 44 : 88);
  for (let row = 0; row < 3; row++) {
    const sy = 36 + row * 76;
    // Shelf bar
    ctx.fillStyle = '#253244';
    ctx.fillRect(16, sy + 50, 224, 8);
    // Hot/Cold bar
    ctx.fillStyle = row === 2 ? '#e63946' : '#00a8e8';
    ctx.fillRect(20, sy + 52, 216, 4);

    for (let col = 0; col < 7; col++) {
      const cx = 24 + col * 30;
      const colHex = canColors[Math.floor(rng() * canColors.length)];
      ctx.fillStyle = colHex;
      ctx.fillRect(cx, sy + 6 + (row === 1 ? 0 : 8), 20, row === 1 ? 42 : 34);
      // Label highlight
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.fillRect(cx + 3, sy + 14, 5, 22);
      // Selection button
      ctx.fillStyle = '#1d2430';
      ctx.fillRect(cx + 2, sy + 59, 16, 10);
      ctx.fillStyle = row === 2 ? '#ff6b6b' : '#58e1ff';
      ctx.fillRect(cx + 4, sy + 61, 12, 4);
    }
  }

  // Brand strip
  ctx.fillStyle = theme === 'blue' ? '#00d8ff' : '#ff3366';
  ctx.fillRect(16, 274, 224, 48);
  ctx.font = `900 28px ${JP_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#09111c';
  ctx.fillText(theme === 'blue' ? '電脳飲料' : '極冷茶房', 128, 298);

  // Coin panel + LED screen
  ctx.fillStyle = '#151c27';
  ctx.fillRect(148, 336, 92, 58);
  ctx.fillStyle = '#2cf2ff';
  ctx.fillRect(158, 346, 44, 16);
  ctx.fillStyle = '#c0cbd9';
  ctx.fillRect(210, 346, 18, 22);

  // Pickup flap
  ctx.fillStyle = '#070a10';
  ctx.fillRect(26, 412, 204, 68);
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.lineWidth = 3;
  ctx.strokeRect(26, 412, 204, 68);

  return toTex(c, { color: true, clamp: true, maxAniso });
}

function createMartInteriorTex(maxAniso: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 256);
  // Warm-meets-cool Tokyo conbini depth gradient (not blown-out flat cyan)
  const bg = ctx.createLinearGradient(0, 0, 0, 256);
  bg.addColorStop(0, '#1a2f3d');
  bg.addColorStop(0.18, '#5ea8be');
  bg.addColorStop(0.55, '#3b7388');
  bg.addColorStop(1, '#12222c');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 256);

  // Subtle recessed ceiling grid + fluorescent tubes
  ctx.fillStyle = '#0e1d26';
  ctx.fillRect(0, 0, 512, 28);
  ctx.fillStyle = '#e8fbff';
  for (let i = 0; i < 4; i++) ctx.fillRect(28 + i * 124, 18, 86, 8);

  // Shelves filled with shaded colorful packages
  const colors = ['#d64852', '#e8b93a', '#6fb838', '#2a7eb8', '#dde6ee', '#e88240'];
  const rng = createRng(55);
  for (let aisle = 0; aisle < 3; aisle++) {
    const ax = 22 + aisle * 164;
    ctx.fillStyle = '#14202b';
    ctx.fillRect(ax, 84, 134, 158);
    // Warm glow on shelf backs
    ctx.fillStyle = 'rgba(255, 240, 210, 0.14)';
    ctx.fillRect(ax + 4, 88, 126, 138);
    for (let s = 0; s < 4; s++) {
      const sy = 98 + s * 34;
      ctx.fillStyle = '#9bb2c2';
      ctx.fillRect(ax + 4, sy + 24, 126, 3);
      for (let p = 0; p < 10; p++) {
        ctx.fillStyle = colors[Math.floor(rng() * colors.length)];
        ctx.fillRect(ax + 8 + p * 12, sy + 5 + (p % 2) * 3, 9, 19 - (p % 2) * 3);
      }
    }
    // Dark floor shadow at base
    const fGrad = ctx.createLinearGradient(0, 216, 0, 256);
    fGrad.addColorStop(0, 'rgba(6, 12, 18, 0)');
    fGrad.addColorStop(1, 'rgba(6, 12, 18, 0.72)');
    ctx.fillStyle = fGrad;
    ctx.fillRect(ax, 216, 134, 40);
  }

  // Register & aisle banners
  ctx.fillStyle = '#e02878';
  ctx.fillRect(16, 46, 118, 22);
  ctx.font = `700 13px ${JP_FONT}`;
  ctx.fillStyle = '#ffffff';
  ctx.fillText('レジ · ATM', 30, 62);

  ctx.fillStyle = '#00b8d8';
  ctx.fillRect(194, 46, 128, 22);
  ctx.fillStyle = '#071220';
  ctx.fillText('弁当 · ドリンク', 206, 62);

  // Subtle green/orange classic Tokyo conbini window stripe at bottom
  ctx.fillStyle = 'rgba(0, 216, 255, 0.55)';
  ctx.fillRect(0, 232, 512, 6);
  ctx.fillStyle = 'rgba(255, 46, 136, 0.65)';
  ctx.fillRect(0, 238, 512, 4);

  // Window poster stickers on far right
  ctx.fillStyle = 'rgba(255, 248, 230, 0.85)';
  ctx.fillRect(420, 128, 56, 72);
  ctx.fillStyle = '#c82040';
  ctx.font = `900 15px ${JP_FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText('珈琲', 448, 158);
  ctx.fillStyle = '#182430';
  ctx.font = `700 13px ${DISPLAY_FONT}`;
  ctx.fillText('¥180', 448, 184);

  return toTex(c, { color: true, clamp: true, maxAniso });
}

function createRamenInteriorTex(maxAniso: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 256);
  // Rich warm izakaya/ramen shop interior with deep shadows and Edison glow
  const bg = ctx.createLinearGradient(0, 0, 0, 256);
  bg.addColorStop(0, '#140b08');
  bg.addColorStop(0.28, '#381e12');
  bg.addColorStop(0.68, '#542a15');
  bg.addColorStop(1, '#1c0e08');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 256);

  // Vertical cedar wood slat backdrop
  for (let x = 0; x < 512; x += 14) {
    ctx.fillStyle = x % 28 === 0 ? 'rgba(22, 10, 6, 0.55)' : 'rgba(130, 74, 34, 0.16)';
    ctx.fillRect(x, 0, 6, 175);
  }

  // Hanging white calligraphy menu plaques (tan-zaku) across back wall
  const dishes = ['黒猫', '味噌', '担々', '叉焼', '餃子', '生麦'];
  dishes.forEach((d, i) => {
    const px = 42 + i * 74;
    ctx.fillStyle = '#e8d8ba';
    ctx.fillRect(px, 34, 32, 68);
    ctx.strokeStyle = '#3c2414';
    ctx.lineWidth = 2;
    ctx.strokeRect(px, 34, 32, 68);
    ctx.fillStyle = '#1d120a';
    ctx.font = `900 18px ${JP_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(d[0], px + 16, 54);
    ctx.fillText(d[1], px + 16, 82);
  });

  // Back kitchen shelf with stacked ramen bowls, bottles & steam haze
  ctx.fillStyle = '#22130b';
  ctx.fillRect(26, 132, 460, 10);
  for (let i = 0; i < 6; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#a83024' : '#f0e2c8';
    ctx.beginPath();
    ctx.arc(62 + i * 44, 126, 11, 0, Math.PI, false);
    ctx.fill();
  }
  // Drink fridge on right side glowing cool-warm
  ctx.fillStyle = '#ffe6b8';
  ctx.fillRect(390, 96, 86, 110);
  ctx.strokeStyle = '#2c221b';
  ctx.lineWidth = 5;
  ctx.strokeRect(390, 96, 86, 110);
  for (let ry = 122; ry < 195; ry += 22) {
    ctx.fillStyle = '#40342c';
    ctx.fillRect(394, ry, 78, 3);
    for (let bx = 400; bx < 464; bx += 13) {
      ctx.fillStyle = (bx + ry) % 2 === 0 ? '#2b8a3e' : '#d9480f';
      ctx.fillRect(bx, ry - 14, 8, 13);
    }
  }

  // Chef silhouette softly lit in center kitchen
  ctx.fillStyle = 'rgba(18, 10, 6, 0.72)';
  ctx.beginPath();
  ctx.arc(215, 146, 19, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillRect(198, 124, 34, 10); // headband / cap
  ctx.fillRect(184, 166, 62, 62);

  // Warm hanging pendant Edison lamps with soft radial halos
  for (const lx of [118, 256, 355]) {
    ctx.strokeStyle = '#0f0906';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(lx, 0);
    ctx.lineTo(lx, 62);
    ctx.stroke();

    const g = ctx.createRadialGradient(lx, 68, 2, lx, 68, 86);
    g.addColorStop(0, 'rgba(255, 224, 148, 0.92)');
    g.addColorStop(0.22, 'rgba(255, 164, 72, 0.42)');
    g.addColorStop(1, 'rgba(255, 120, 32, 0.0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(lx, 68, 86, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#241812';
    ctx.beginPath();
    ctx.arc(lx, 62, 11, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = '#fff6d8';
    ctx.beginPath();
    ctx.arc(lx, 67, 5.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Wooden counter front edge shadow at bottom
  ctx.fillStyle = '#24140c';
  ctx.fillRect(0, 206, 512, 50);
  ctx.fillStyle = '#6c3c22';
  ctx.fillRect(0, 202, 512, 8);

  return toTex(c, { color: true, clamp: true, maxAniso });
}

function createBambooLeafTex(maxAniso: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.clearRect(0, 0, 256, 256);
  // Central twig
  ctx.strokeStyle = '#335a38';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(128, 240);
  ctx.quadraticCurveTo(124, 130, 128, 28);
  ctx.stroke();

  const drawBlade = (ox: number, oy: number, ang: number, len: number, wid: number, tone: string) => {
    ctx.save();
    ctx.translate(ox, oy);
    ctx.rotate(ang);
    ctx.fillStyle = tone;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(wid, -len * 0.35, 0, -len);
    ctx.quadraticCurveTo(-wid, -len * 0.35, 0, 0);
    ctx.fill();
    ctx.restore();
  };

  drawBlade(128, 200, -0.95, 92, 13, '#2d6338');
  drawBlade(128, 196, 0.9, 88, 12, '#24542e');
  drawBlade(126, 154, -0.78, 104, 14, '#367542');
  drawBlade(128, 148, 0.72, 102, 13, '#2d6638');
  drawBlade(127, 108, -0.58, 96, 13, '#40884e');
  drawBlade(128, 102, 0.52, 94, 12, '#347341');
  drawBlade(128, 72, -0.25, 78, 11, '#4d9858');
  drawBlade(128, 70, 0.28, 74, 10, '#3e844a');
  drawBlade(128, 52, 0.0, 68, 10, '#58a862');

  return toTex(c, { color: true, clamp: true, maxAniso });
}

function createRamenMenuTex(maxAniso: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 384);
  ctx.fillStyle = '#18110d';
  ctx.fillRect(0, 0, 256, 384);
  ctx.strokeStyle = '#ffaa44';
  ctx.lineWidth = 6;
  ctx.strokeRect(10, 10, 236, 364);

  ctx.fillStyle = '#ffbe66';
  ctx.font = `900 30px ${JP_FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText('お品書き', 128, 56);

  const items = [
    ['黒猫ラーメン', '¥980'],
    ['味噌サイバー', '¥1120'],
    ['辛口担々麺', '¥1080'],
    ['餃子（六個）', '¥480'],
    ['半チャーハン', '¥550'],
    ['生ビール', '¥620'],
  ];
  ctx.font = `600 22px ${JP_FONT}`;
  items.forEach(([name, price], i) => {
    const y = 108 + i * 44;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#f5ead6';
    ctx.fillText(name, 26, y);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#ff8844';
    ctx.fillText(price, 230, y);
    ctx.fillStyle = 'rgba(255,190,120,0.16)';
    ctx.fillRect(26, y + 12, 204, 1);
  });

  return toTex(c, { color: true, clamp: true, maxAniso });
}

function createTransitMapTex(maxAniso: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 256);
  ctx.fillStyle = '#09111f';
  ctx.fillRect(0, 0, 512, 256);
  ctx.strokeStyle = '#2cf2ff';
  ctx.lineWidth = 4;
  ctx.strokeRect(8, 8, 496, 240);

  ctx.fillStyle = '#2cf2ff';
  ctx.font = `700 20px ${JP_FONT}`;
  ctx.fillText('新宿南口・路線案内', 24, 42);
  ctx.fillStyle = 'rgba(220,235,255,0.68)';
  ctx.font = `600 13px ${DISPLAY_FONT}`;
  ctx.fillText('SHINJUKU TRANSIT · LINE 07', 24, 64);

  const lines: Array<{ color: string; pts: Array<[number, number]> }> = [
    { color: '#2cf2ff', pts: [[40, 140], [160, 140], [260, 110], [460, 110]] },
    { color: '#ff2e88', pts: [[80, 210], [190, 165], [260, 110], [380, 205], [470, 205]] },
    { color: '#ffbe44', pts: [[40, 96], [190, 165], [340, 165], [470, 145]] },
  ];
  for (const ln of lines) {
    ctx.strokeStyle = ln.color;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ln.pts.forEach(([x, y], idx) => (idx === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.stroke();
    for (const [x, y] of ln.pts) {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(x, y, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = ln.color;
      ctx.lineWidth = 3;
      ctx.stroke();
    }
  }

  return toTex(c, { color: true, clamp: true, maxAniso });
}

function createRooftopHoloTex(maxAniso: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(1024, 512);
  ctx.clearRect(0, 0, 1024, 512);

  const bg = ctx.createLinearGradient(0, 0, 1024, 512);
  bg.addColorStop(0, 'rgba(6, 18, 42, 0.86)');
  bg.addColorStop(0.5, 'rgba(38, 10, 48, 0.82)');
  bg.addColorStop(1, 'rgba(10, 28, 52, 0.86)');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1024, 512);

  // Retro cyber sun circle on right
  const sunG = ctx.createLinearGradient(740, 72, 740, 392);
  sunG.addColorStop(0, '#ffdf78');
  sunG.addColorStop(0.45, '#ff4d88');
  sunG.addColorStop(1, '#7a1fff');
  ctx.fillStyle = sunG;
  ctx.beginPath();
  ctx.arc(740, 240, 152, 0, Math.PI * 2);
  ctx.fill();

  // Horizontal slice cutouts across the sun
  ctx.fillStyle = 'rgba(20, 12, 36, 0.85)';
  for (let i = 0; i < 6; i++) {
    ctx.fillRect(570, 250 + i * 24, 340, 4 + i * 2.2);
  }

  // Border frame
  ctx.strokeStyle = '#2cf2ff';
  ctx.lineWidth = 10;
  ctx.strokeRect(18, 18, 988, 476);
  ctx.strokeStyle = '#ff2e88';
  ctx.lineWidth = 3;
  ctx.strokeRect(36, 36, 952, 440);

  // Main Japanese typography
  ctx.save();
  ctx.shadowColor = '#2cf2ff';
  ctx.shadowBlur = 34;
  ctx.fillStyle = '#e8fbff';
  ctx.font = `900 132px ${JP_FONT}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('東京', 84, 178);
  ctx.shadowColor = '#ff2e88';
  ctx.fillStyle = '#ff98c8';
  ctx.font = `900 84px ${JP_FONT}`;
  ctx.fillText('未来都市', 88, 304);
  ctx.restore();

  ctx.fillStyle = '#2cf2ff';
  ctx.font = `700 44px ${DISPLAY_FONT}`;
  ctx.fillText('SECTOR 07 // 2077', 92, 396);

  // Fine horizontal scanlines
  ctx.fillStyle = 'rgba(255,255,255,0.06)';
  for (let y = 0; y < 512; y += 6) ctx.fillRect(0, y, 1024, 2);

  return toTex(c, { color: true, clamp: true, maxAniso });
}

function createCarPlateTex(maxAniso: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 128);
  ctx.fillStyle = '#e6f2e8';
  ctx.fillRect(0, 0, 256, 128);
  ctx.strokeStyle = '#1f5e3b';
  ctx.lineWidth = 8;
  ctx.strokeRect(6, 6, 244, 116);
  ctx.fillStyle = '#124a2b';
  ctx.font = `700 28px ${JP_FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText('新宿 300', 128, 44);
  ctx.font = `900 54px ${DISPLAY_FONT}`;
  ctx.fillText('あ 20-77', 128, 96);
  return toTex(c, { color: true, clamp: true, maxAniso });
}

function createVanLogoTex(maxAniso: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 256);
  ctx.fillStyle = '#1c2330';
  ctx.fillRect(0, 0, 512, 256);
  ctx.fillStyle = '#00e5ff';
  ctx.fillRect(0, 178, 512, 22);
  ctx.fillStyle = '#ff2e88';
  ctx.fillRect(0, 200, 512, 10);
  ctx.fillStyle = '#f2f7ff';
  ctx.font = `900 66px ${JP_FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText('電脳急便', 256, 104);
  ctx.fillStyle = '#2cf2ff';
  ctx.font = `700 28px ${DISPLAY_FONT}`;
  ctx.fillText('CYBER EXPRESS', 256, 152);
  return toTex(c, { color: true, clamp: true, maxAniso });
}

export function createTextureLibrary(maxAniso = 8): TextureLibrary {
  const concreteDark = createConcretePBR([46, 52, 64], 101, maxAniso);
  const concreteWarm = createConcretePBR([56, 52, 56], 202, maxAniso);
  const tileDark = createTilePBR([36, 44, 58], 8, 12, 303, maxAniso);
  const tileSlate = createTilePBR([46, 40, 54], 6, 10, 404, maxAniso);
  const corrugatedMetal = createCorrugatedMetalPBR(maxAniso);
  const sidewalkPaving = createSidewalkPBR(maxAniso);
  const tactileYellow = createTactileYellowPBR(maxAniso);
  const windowResidential = createWindowFacadePBR('residential', 505, maxAniso);
  const windowCyberOffice = createWindowFacadePBR('office', 606, maxAniso);
  const windowDarkGlass = createWindowFacadePBR('dark', 707, maxAniso);
  const roadAsphalt = createRoadAsphaltTextures(maxAniso);

  const signs: Record<string, THREE.CanvasTexture> = {
    v_ramen: createNeonSignTex({
      w: 256, h: 768,
      bg: '#1c060c', bg2: '#330816',
      border: '#ff3b5c', glow: '#ff2e63', textColor: '#fff2e8',
      lines: ['ラーメン黒猫'], vertical: true, sub: '24H OPEN', accent: '#ffba52', maxAniso,
    }),
    v_neogai: createNeonSignTex({
      w: 256, h: 896,
      bg: '#041224', bg2: '#081d38',
      border: '#2cf2ff', glow: '#00e5ff', textColor: '#f2ffff',
      lines: ['ネオ街電脳'], vertical: true, sub: '2077', accent: '#ff2e88', maxAniso,
    }),
    v_bar: createNeonSignTex({
      w: 256, h: 768,
      bg: '#1f0628', bg2: '#12031a',
      border: '#ff2e9c', glow: '#ff1f8a', textColor: '#ffeef8',
      lines: ['酒場・深夜'], vertical: true, sub: 'BAR MIDNIGHT', accent: '#ffae42', maxAniso,
    }),
    v_arcade: createNeonSignTex({
      w: 256, h: 896,
      bg: '#051a1c', bg2: '#082628',
      border: '#3dffb5', glow: '#20ffa8', textColor: '#ebfff7',
      lines: ['電脳遊戯館'], vertical: true, sub: 'ARCADE 3F', accent: '#2cf2ff', maxAniso,
    }),
    v_capsule: createNeonSignTex({
      w: 256, h: 768,
      bg: '#110a2b', bg2: '#08051a',
      border: '#9d6aff', glow: '#884dff', textColor: '#f2ecff',
      lines: ['未来宿舎'], vertical: true, sub: 'CAPSULE', accent: '#2cf2ff', maxAniso,
    }),
    v_pharmacy: createNeonSignTex({
      w: 224, h: 640,
      bg: '#061a26', bg2: '#091f2e',
      border: '#5ce1ff', glow: '#26d4ff', textColor: '#ffffff',
      lines: ['電脳薬局'], vertical: true, sub: 'DRUG 24', accent: '#ff4f7a', maxAniso,
    }),
    v_izakaya: createNeonSignTex({
      w: 256, h: 768,
      bg: '#241106', bg2: '#180a04',
      border: '#ffaa3b', glow: '#ff8a1f', textColor: '#fff6e0',
      lines: ['居酒屋・蛍'], vertical: true, sub: 'B1F-2F', accent: '#ff4261', maxAniso,
    }),
    h_ramen_main: createNeonSignTex({
      w: 1024, h: 256,
      bg: '#1f080d', bg2: '#140508',
      border: '#ffaa44', glow: '#ff4058', textColor: '#fff6e8',
      lines: ['黒猫ラーメン · 営業中'], sub: 'RAMEN KURO-NEKO · OPEN UNTIL 05:00', accent: '#ffba52', maxAniso,
    }),
    h_mart: createNeonSignTex({
      w: 1024, h: 224,
      bg: '#062030', bg2: '#091826',
      border: '#2cf2ff', glow: '#00e5ff', textColor: '#f2ffff',
      lines: ['サイバー・マート 24H'], sub: 'CYBER MART · ATM · COFFEE · BENTO', accent: '#ff2e88', maxAniso,
    }),
    h_bridge: createNeonSignTex({
      w: 1024, h: 256,
      bg: '#0d0720', bg2: '#1d0826',
      border: '#ff2e88', glow: '#ff1f7a', textColor: '#ffeef8',
      lines: ['新宿ネオン街'], sub: 'SHINJUKU DISTRICT 07', accent: '#2cf2ff', maxAniso,
    }),
    h_cyber_tower: createNeonSignTex({
      w: 1024, h: 256,
      bg: '#051526', bg2: '#030d18',
      border: '#2cf2ff', glow: '#00d8ff', textColor: '#eafcff',
      lines: ['新宿サイバー'], sub: 'SHINJUKU CYBER CORP.', accent: '#ffaa44', maxAniso,
    }),
    h_hotel_banner: createNeonSignTex({
      w: 768, h: 224,
      bg: '#140a2b', bg2: '#0b0518',
      border: '#a46bff', glow: '#8d4dff', textColor: '#f4eeff',
      lines: ['カプセル・ミライ'], sub: 'MIRAI POD HOTEL · CHECK-IN 24H', accent: '#2cf2ff', maxAniso,
    }),
  };

  const lanterns = [
    createLanternTex('麺', '#c8202c', '#ff5a3c', maxAniso),
    createLanternTex('酒', '#d44b18', '#ff9838', maxAniso),
    createLanternTex('宵', '#b81c36', '#ff477e', maxAniso),
  ];

  const noren = createNorenTex(maxAniso);
  const vendingFrontBlue = createVendingTex('blue', maxAniso);
  const vendingFrontRed = createVendingTex('red', maxAniso);
  const martInterior = createMartInteriorTex(maxAniso);
  const ramenInterior = createRamenInteriorTex(maxAniso);
  const ramenMenu = createRamenMenuTex(maxAniso);
  const bambooLeaf = createBambooLeafTex(maxAniso);
  const transitMap = createTransitMapTex(maxAniso);
  const rooftopHolo = createRooftopHoloTex(maxAniso);
  const carPlate = createCarPlateTex(maxAniso);
  const vanLogo = createVanLogoTex(maxAniso);

  const allTex: THREE.Texture[] = [];
  const pushSet = (s: PBRSet) => {
    allTex.push(s.map, s.normalMap, s.roughnessMap);
    if (s.emissiveMap) allTex.push(s.emissiveMap);
  };
  [concreteDark, concreteWarm, tileDark, tileSlate, corrugatedMetal, sidewalkPaving, tactileYellow, windowResidential, windowCyberOffice, windowDarkGlass].forEach(pushSet);
  allTex.push(roadAsphalt.map, roadAsphalt.normalMap, roadAsphalt.puddleMap);
  Object.values(signs).forEach((t) => allTex.push(t));
  allTex.push(...lanterns, noren, vendingFrontBlue, vendingFrontRed, martInterior, ramenInterior, ramenMenu, bambooLeaf, transitMap, rooftopHolo, carPlate, vanLogo);

  return {
    concreteDark,
    concreteWarm,
    tileDark,
    tileSlate,
    corrugatedMetal,
    sidewalkPaving,
    tactileYellow,
    windowResidential,
    windowCyberOffice,
    windowDarkGlass,
    roadAsphalt,
    signs,
    lanterns,
    noren,
    vendingFrontBlue,
    vendingFrontRed,
    martInterior,
    ramenInterior,
    ramenMenu,
    bambooLeaf,
    transitMap,
    rooftopHolo,
    carPlate,
    vanLogo,
    dispose: () => {
      for (const t of allTex) t.dispose();
    },
  };
}
