import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  Compass,
  Gem,
  Minus,
  Plus,
  RotateCcw,
  Route,
} from 'lucide-react';
import { MAP_STYLE_ORDER, MAP_STYLES } from '../data/assets';
import { CULTURES, IMPROVEMENT_LABELS, TERRAINS, UNIT_COSTS } from '../data/cultures';
import { decodeBakedElevation } from '../data/eurasiaBakedData';
import { SPECIALTIES } from '../data/trade';
import type {
  Caravan,
  City,
  CultureId,
  GameState,
  HexTile,
  MapFloatingEffect,
  MapStyleId,
  Season,
  Unit,
} from '../types/game';
import {
  getNeighbors,
  getReachableHexes,
  hexKey,
  reconstructPath,
} from '../utils/hex';

interface ThreeMapCanvasProps {
  state: GameState;
  effects: MapFloatingEffect[];
  focusTarget: { col: number; row: number; nonce: number } | null;
  onSelectHex: (col: number, row: number) => void;
  onClearSelection?: () => void;
  onMoveUnit: (unitId: string, col: number, row: number) => void;
  onChangeMapStyle?: (style: MapStyleId) => void;
}

interface TweenPos {
  fromX: number;
  fromZ: number;
  toX: number;
  toZ: number;
  startTime: number;
  duration: number;
}

interface PopupScreenItem {
  id: string;
  x: number;
  y: number;
  text: string;
  color: string;
  alpha: number;
}

// Exact 16:9 world dimensions matching the 1344x756 master maps with zero stretching
const WORLD_W = 355.5556;
const WORLD_D = 200.0;
const TEX_W = 2048;
const TEX_H = 1152;
const NORM_W = 1024;
const NORM_H = 576;
const SEG_X = 320;
const SEG_Z = 180;
const WATER_Y = 0.04;

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

/**
 * Maps odd-r hex (col, row) to normalized [0, 1] UV and centered 3D world coords (wx, wz),
 * aligned pixel-for-pixel with BAKED_TERRAIN_ROWS in eurasiaBakedData.ts.
 */
function hexToUV(col: number, row: number, cols: number, rows: number): { u: number; v: number } {
  return {
    u: (col + 0.5 * (row & 1) + 0.5) / (cols + 0.5),
    v: (row + 0.5) / rows,
  };
}

function hexToWorld(col: number, row: number, cols: number, rows: number): { wx: number; wz: number } {
  const { u, v } = hexToUV(col, row, cols, rows);
  return {
    wx: (u - 0.5) * WORLD_W,
    wz: (v - 0.5) * WORLD_D,
  };
}

function worldToHex(wx: number, wz: number, cols: number, rows: number): { col: number; row: number } {
  const u = clamp(wx / WORLD_W + 0.5, 0, 1);
  const v = clamp(wz / WORLD_D + 0.5, 0, 1);
  const estRow = clamp(Math.floor(v * rows), 0, rows - 1);
  const estCol = clamp(Math.floor(u * (cols + 0.5) - 0.5 * (estRow & 1)), 0, cols - 1);

  let bestCol = estCol;
  let bestRow = estRow;
  let bestDist = Infinity;

  for (let dr = -1; dr <= 1; dr++) {
    const nr = estRow + dr;
    if (nr < 0 || nr >= rows) continue;
    for (let dc = -1; dc <= 1; dc++) {
      const nc = estCol + dc;
      if (nc < 0 || nc >= cols) continue;
      const h = hexToUV(nc, nr, cols, rows);
      const dx = (h.u - u) * WORLD_W;
      const dz = (h.v - v) * WORLD_D;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestDist) {
        bestDist = d2;
        bestCol = nc;
        bestRow = nr;
      }
    }
  }
  return { col: bestCol, row: bestRow };
}

function byteToWorldY(rawByte: number, reliefScale: number): number {
  if (rawByte <= 52) {
    // Ocean bathymetry slightly below water plane
    return -1.4 + (rawByte / 52) * 1.18;
  }
  const t = clamp((rawByte - 56) / 199, 0, 1);
  // Subtle lowlands, dramatic hills & towering Himalayan relief
  const shaped = Math.pow(t, 1.32) * 13.5 * reliefScale;
  return 0.16 + shaped;
}

/**
 * Builds a smoothed bilinear heightfield sampler directly from the baked 240x100 elevation bytes.
 */
function createBakedHeightSampler(cols: number, rows: number) {
  const raw = decodeBakedElevation();
  const baseGrid = new Float32Array(cols * rows);
  for (let i = 0; i < cols * rows; i++) {
    baseGrid[i] = raw[i] ?? 80;
  }

  // Gentle 1-pass box blur to smooth vertex transitions along ridges and coastlines
  const smoothBytes = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const idx = r * cols + c;
      let sum = baseGrid[idx] * 2.5;
      let w = 2.5;
      for (let dr = -1; dr <= 1; dr++) {
        const nr = r + dr;
        if (nr < 0 || nr >= rows) continue;
        for (let dc = -1; dc <= 1; dc++) {
          if (dc === 0 && dr === 0) continue;
          const nc = c + dc;
          if (nc < 0 || nc >= cols) continue;
          const kw = dc === 0 || dr === 0 ? 0.55 : 0.3;
          sum += baseGrid[nr * cols + nc] * kw;
          w += kw;
        }
      }
      smoothBytes[idx] = sum / w;
    }
  }

  const sampleByteUV = (u: number, v: number): number => {
    const fc = clamp(u * (cols - 1), 0, cols - 1.001);
    const fr = clamp(v * (rows - 1), 0, rows - 1.001);
    const c0 = Math.floor(fc);
    const r0 = Math.floor(fr);
    const c1 = Math.min(cols - 1, c0 + 1);
    const r1 = Math.min(rows - 1, r0 + 1);
    const tx = fc - c0;
    const ty = fr - r0;

    const h00 = smoothBytes[r0 * cols + c0];
    const h10 = smoothBytes[r0 * cols + c1];
    const h01 = smoothBytes[r1 * cols + c0];
    const h11 = smoothBytes[r1 * cols + c1];
    const hx0 = h00 + (h10 - h00) * tx;
    const hx1 = h01 + (h11 - h01) * tx;
    return hx0 + (hx1 - hx0) * ty;
  };

  const sampleWorldY = (wx: number, wz: number, reliefScale: number): number => {
    const u = wx / WORLD_W + 0.5;
    const v = wz / WORLD_D + 0.5;
    return byteToWorldY(sampleByteUV(u, v), reliefScale);
  };

  return { sampleByteUV, sampleWorldY };
}

/**
 * Generates an albedo CanvasTexture from the loaded 16:9 artwork, applying subtle
 * style-specific artistic finishing and seasonal tinting so A/B/C/D remain vividly distinct.
 */
function buildStyledAlbedoTexture(
  img: HTMLImageElement,
  style: MapStyleId,
  season: Season
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = TEX_W;
  canvas.height = TEX_H;
  const ctx = canvas.getContext('2d')!;

  ctx.drawImage(img, 0, 0, TEX_W, TEX_H);

  // Style-specific artistic color grading so all 4 options stand apart clearly
  if (style === 'style_b') {
    // Antique medieval parchment & sepia vellum glaze
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = 'rgba(232, 206, 160, 0.34)';
    ctx.fillRect(0, 0, TEX_W, TEX_H);
    ctx.globalCompositeOperation = 'soft-light';
    ctx.fillStyle = 'rgba(182, 138, 76, 0.25)';
    ctx.fillRect(0, 0, TEX_W, TEX_H);
    ctx.globalCompositeOperation = 'source-over';
  } else if (style === 'style_c') {
    // Classical Song-dynasty Blue-Green Shanshui mineral pigment (石綠／石青＋絹本)
    ctx.globalCompositeOperation = 'color';
    ctx.fillStyle = 'rgba(64, 136, 118, 0.22)';
    ctx.fillRect(0, 0, TEX_W, TEX_H);
    ctx.globalCompositeOperation = 'soft-light';
    ctx.fillStyle = 'rgba(220, 210, 178, 0.28)';
    ctx.fillRect(0, 0, TEX_W, TEX_H);
    ctx.globalCompositeOperation = 'source-over';
  } else if (style === 'style_d') {
    // Imperial war-room carved walnut/bronze diorama contrast boost
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = 'rgba(196, 168, 128, 0.28)';
    ctx.fillRect(0, 0, TEX_W, TEX_H);
    ctx.globalCompositeOperation = 'overlay';
    ctx.fillStyle = 'rgba(148, 112, 68, 0.22)';
    ctx.fillRect(0, 0, TEX_W, TEX_H);
    ctx.globalCompositeOperation = 'source-over';
  }

  // Subtle seasonal atmosphere tint (kept gentle so artwork stays crisp)
  if (season === 'winter') {
    ctx.fillStyle = 'rgba(214, 230, 244, 0.19)';
    ctx.fillRect(0, 0, TEX_W, TEX_H);
  } else if (season === 'autumn') {
    ctx.globalCompositeOperation = 'soft-light';
    ctx.fillStyle = 'rgba(212, 146, 72, 0.18)';
    ctx.fillRect(0, 0, TEX_W, TEX_H);
    ctx.globalCompositeOperation = 'source-over';
  } else if (season === 'summer') {
    ctx.globalCompositeOperation = 'soft-light';
    ctx.fillStyle = 'rgba(255, 242, 200, 0.08)';
    ctx.fillRect(0, 0, TEX_W, TEX_H);
    ctx.globalCompositeOperation = 'source-over';
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Generates a real Sobel tangent-space Normal Map from the artwork luminance + baked elevation
 * so directional 3D sunlight carves crisp mountain ridges & valleys matching the painting.
 */
function buildNormalMapTexture(
  img: HTMLImageElement,
  sampler: ReturnType<typeof createBakedHeightSampler>,
  strength: number
): THREE.CanvasTexture {
  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = NORM_W;
  srcCanvas.height = NORM_H;
  const sctx = srcCanvas.getContext('2d')!;
  sctx.drawImage(img, 0, 0, NORM_W, NORM_H);
  const srcData = sctx.getImageData(0, 0, NORM_W, NORM_H).data;

  // Build combined luminance + elevation scalar buffer
  const heightBuf = new Float32Array(NORM_W * NORM_H);
  for (let y = 0; y < NORM_H; y++) {
    const v = y / (NORM_H - 1);
    for (let x = 0; x < NORM_W; x++) {
      const u = x / (NORM_W - 1);
      const idx = y * NORM_W + x;
      const off = idx * 4;
      const lum = (0.299 * srcData[off] + 0.587 * srcData[off + 1] + 0.114 * srcData[off + 2]) / 255;
      const baked = sampler.sampleByteUV(u, v) / 255;
      heightBuf[idx] = baked * 0.72 + lum * 0.28;
    }
  }

  const outCanvas = document.createElement('canvas');
  outCanvas.width = NORM_W;
  outCanvas.height = NORM_H;
  const octx = outCanvas.getContext('2d')!;
  const outImg = octx.createImageData(NORM_W, NORM_H);
  const outData = outImg.data;

  for (let y = 0; y < NORM_H; y++) {
    const y0 = Math.max(0, y - 1);
    const y1 = Math.min(NORM_H - 1, y + 1);
    for (let x = 0; x < NORM_W; x++) {
      const x0 = Math.max(0, x - 1);
      const x1 = Math.min(NORM_W - 1, x + 1);

      const tl = heightBuf[y0 * NORM_W + x0];
      const t = heightBuf[y0 * NORM_W + x];
      const tr = heightBuf[y0 * NORM_W + x1];
      const l = heightBuf[y * NORM_W + x0];
      const r = heightBuf[y * NORM_W + x1];
      const bl = heightBuf[y1 * NORM_W + x0];
      const b = heightBuf[y1 * NORM_W + x];
      const br = heightBuf[y1 * NORM_W + x1];

      const gx = (tr + 2 * r + br) - (tl + 2 * l + bl);
      const gy = (bl + 2 * b + br) - (tl + 2 * t + tr);

      let nx = -gx * strength;
      let ny = -gy * strength;
      let nz = 1.0;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len;
      ny /= len;
      nz /= len;

      const off = (y * NORM_W + x) * 4;
      outData[off] = Math.round((nx * 0.5 + 0.5) * 255);
      outData[off + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      outData[off + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      outData[off + 3] = 255;
    }
  }

  octx.putImageData(outImg, 0, 0);
  const texture = new THREE.CanvasTexture(outCanvas);
  texture.needsUpdate = true;
  return texture;
}

/**
 * Generates smooth, non-jagged overlay CanvasTexture with soft blurred faction territory auras,
 * organic golden-stone roads, and optional wild specialty medallions — NO hex grid lines!
 */
function buildSmoothOverlayTexture(
  state: GameState,
  showResources: boolean
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = TEX_W;
  canvas.height = TEX_H;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, TEX_W, TEX_H);

  const cols = state.mapCols;
  const rows = state.mapRows;
  const toCanvas = (col: number, row: number) => {
    const { u, v } = hexToUV(col, row, cols, rows);
    return { x: u * TEX_W, y: v * TEX_H };
  };

  // 1. Soft organic faction territory glow (drawn per faction on offscreen canvas -> zero hex zigzags!)
  const factionTiles = new Map<string, HexTile[]>();
  for (const tile of Object.values(state.tiles)) {
    if (!tile.ownerFactionId || tile.terrain === 'ocean') continue;
    let list = factionTiles.get(tile.ownerFactionId);
    if (!list) {
      list = [];
      factionTiles.set(tile.ownerFactionId, list);
    }
    list.push(tile);
  }

  const maskCanvas = document.createElement('canvas');
  maskCanvas.width = 512;
  maskCanvas.height = 288;
  const mctx = maskCanvas.getContext('2d')!;

  const mxScale = 512 / TEX_W;
  const myScale = 288 / TEX_H;

  for (const [factionId, tiles] of factionTiles.entries()) {
    const faction = state.factions[factionId];
    if (!faction) continue;

    mctx.clearRect(0, 0, 512, 288);
    mctx.filter = 'blur(3.2px)';
    mctx.fillStyle = faction.color;
    for (const t of tiles) {
      const p = toCanvas(t.col, t.row);
      mctx.beginPath();
      mctx.arc(p.x * mxScale, p.y * myScale, 3.8, 0, Math.PI * 2);
      mctx.fill();
    }
    mctx.filter = 'none';

    // Gentle translucent inner fill
    ctx.save();
    ctx.globalAlpha = 0.22;
    ctx.drawImage(maskCanvas, 0, 0, TEX_W, TEX_H);

    // Subtle soft glowing outline via drop-shadowed pass
    ctx.globalAlpha = 0.42;
    ctx.shadowColor = faction.accentColor ?? faction.color;
    ctx.shadowBlur = 10;
    ctx.drawImage(maskCanvas, 0, 0, TEX_W, TEX_H);
    ctx.restore();
  }

  // 2. Smooth golden-stone overland roads
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const roadPairs: Array<{ ax: number; ay: number; bx: number; by: number }> = [];
  for (const tile of Object.values(state.tiles)) {
    if (!tile.hasRoad && !tile.cityId && tile.improvement !== 'caravanserai') continue;
    const pA = toCanvas(tile.col, tile.row);
    for (const n of getNeighbors(tile.col, tile.row, cols, rows)) {
      if (n.row < tile.row || (n.row === tile.row && n.col <= tile.col)) continue;
      const nt = state.tiles[hexKey(n.col, n.row)];
      if (!nt || (!nt.hasRoad && !nt.cityId && nt.improvement !== 'caravanserai')) continue;
      const pB = toCanvas(n.col, n.row);
      roadPairs.push({ ax: pA.x, ay: pA.y, bx: pB.x, by: pB.y });
    }
  }

  ctx.strokeStyle = 'rgba(38, 24, 12, 0.55)';
  ctx.lineWidth = 4.6;
  ctx.beginPath();
  for (const s of roadPairs) {
    ctx.moveTo(s.ax, s.ay);
    ctx.lineTo(s.bx, s.by);
  }
  ctx.stroke();

  ctx.strokeStyle = 'rgba(238, 206, 138, 0.85)';
  ctx.lineWidth = 2.0;
  ctx.setLineDash([7, 4]);
  ctx.beginPath();
  for (const s of roadPairs) {
    ctx.moveTo(s.ax, s.ay);
    ctx.lineTo(s.bx, s.by);
  }
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();

  // 3. Optional wild regional specialty medallions
  if (showResources) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const tile of Object.values(state.tiles)) {
      if (!tile.resourceSpecialtyId || tile.cityId) continue;
      const spec = SPECIALTIES[tile.resourceSpecialtyId];
      if (!spec) continue;
      const p = toCanvas(tile.col, tile.row);

      ctx.beginPath();
      ctx.arc(p.x, p.y, 8.2, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(18, 13, 9, 0.86)';
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = spec.color;
      ctx.stroke();

      ctx.fillStyle = spec.color;
      ctx.font = 'bold 9.5px "Noto Serif TC", sans-serif';
      ctx.fillText(spec.shortSymbol, p.x, p.y + 0.5);
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

function createTextSprite(
  text: string,
  opts: {
    color?: string;
    bg?: string;
    border?: string;
    fontSize?: number;
    dotColor?: string;
    scale?: number;
  } = {}
): THREE.Sprite {
  const {
    color = '#fff6df',
    bg = 'rgba(18, 14, 10, 0.84)',
    border = 'rgba(229, 185, 92, 0.78)',
    fontSize = 26,
    dotColor,
    scale = 1,
  } = opts;

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  const font = `700 ${fontSize}px "Noto Serif TC", "Microsoft JhengHei", sans-serif`;
  ctx.font = font;
  const metrics = ctx.measureText(text);
  const padX = dotColor ? 34 : 18;
  const padY = 12;
  canvas.width = Math.max(64, Math.ceil(metrics.width + padX + 16));
  canvas.height = Math.ceil(fontSize + padY * 2);

  const radius = 10;
  ctx.fillStyle = bg;
  ctx.strokeStyle = border;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(2, 2, canvas.width - 4, canvas.height - 4, radius);
  ctx.fill();
  ctx.stroke();

  if (dotColor) {
    ctx.beginPath();
    ctx.arc(20, canvas.height / 2, 7.5, 0, Math.PI * 2);
    ctx.fillStyle = dotColor;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#fff3d6';
    ctx.stroke();
  }

  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(text, dotColor ? 34 : 14, canvas.height / 2 + 1);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;

  const mat = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(mat);
  const aspect = canvas.width / canvas.height;
  const worldH = 1.95 * scale;
  sprite.scale.set(worldH * aspect, worldH, 1);
  sprite.renderOrder = 25;
  return sprite;
}

function createCityModel(culture: CultureId, factionColor: string, cityScale: number): THREE.Group {
  const group = new THREE.Group();
  const s = 0.72 + cityScale * 0.12;
  const accentMat = new THREE.MeshStandardMaterial({ color: factionColor, roughness: 0.45, metalness: 0.2 });
  const stoneMat = new THREE.MeshStandardMaterial({ color: '#d8ceb8', roughness: 0.75 });
  const roofDarkMat = new THREE.MeshStandardMaterial({ color: '#473428', roughness: 0.7 });
  const goldMat = new THREE.MeshStandardMaterial({ color: '#e6b852', roughness: 0.35, metalness: 0.58 });

  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(1.15 * s, 1.32 * s, 0.35 * s, 10),
    stoneMat
  );
  base.position.y = 0.17 * s;
  base.castShadow = true;
  base.receiveShadow = true;
  group.add(base);

  if (culture === 'mongol') {
    const mainWall = new THREE.Mesh(new THREE.CylinderGeometry(0.66 * s, 0.7 * s, 0.5 * s, 12), stoneMat);
    mainWall.position.y = 0.6 * s;
    mainWall.castShadow = true;
    group.add(mainWall);

    const dome = new THREE.Mesh(new THREE.ConeGeometry(0.76 * s, 0.48 * s, 12), accentMat);
    dome.position.y = 1.08 * s;
    dome.castShadow = true;
    group.add(dome);

    const finial = new THREE.Mesh(new THREE.SphereGeometry(0.12 * s, 8, 8), goldMat);
    finial.position.y = 1.35 * s;
    group.add(finial);

    for (const [ox, oz] of [[-0.65, 0.42], [0.68, 0.32]]) {
      const gw = new THREE.Mesh(new THREE.CylinderGeometry(0.26 * s, 0.28 * s, 0.28 * s, 8), stoneMat);
      gw.position.set(ox * s, 0.46 * s, oz * s);
      group.add(gw);
      const gd = new THREE.Mesh(new THREE.ConeGeometry(0.3 * s, 0.22 * s, 8), roofDarkMat);
      gd.position.set(ox * s, 0.7 * s, oz * s);
      group.add(gd);
    }
  } else if (culture === 'chinese') {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(1.55 * s, 0.52 * s, 1.45 * s), stoneMat);
    wall.position.y = 0.55 * s;
    wall.castShadow = true;
    group.add(wall);

    const roof1 = new THREE.Mesh(new THREE.ConeGeometry(1.22 * s, 0.42 * s, 4), accentMat);
    roof1.rotation.y = Math.PI / 4;
    roof1.position.y = 1.0 * s;
    roof1.castShadow = true;
    group.add(roof1);

    const tier2 = new THREE.Mesh(new THREE.BoxGeometry(0.72 * s, 0.48 * s, 0.72 * s), new THREE.MeshStandardMaterial({ color: '#9f3327', roughness: 0.6 }));
    tier2.position.y = 1.25 * s;
    group.add(tier2);

    const roof2 = new THREE.Mesh(new THREE.ConeGeometry(0.78 * s, 0.4 * s, 4), goldMat);
    roof2.rotation.y = Math.PI / 4;
    roof2.position.y = 1.66 * s;
    roof2.castShadow = true;
    group.add(roof2);
  } else if (culture === 'islamic') {
    const hall = new THREE.Mesh(new THREE.BoxGeometry(1.35 * s, 0.55 * s, 1.35 * s), stoneMat);
    hall.position.y = 0.55 * s;
    hall.castShadow = true;
    group.add(hall);

    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(0.58 * s, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.62),
      new THREE.MeshStandardMaterial({ color: '#1f8a75', roughness: 0.35, metalness: 0.25 })
    );
    dome.position.y = 0.85 * s;
    dome.castShadow = true;
    group.add(dome);

    const spire = new THREE.Mesh(new THREE.ConeGeometry(0.1 * s, 0.35 * s, 6), goldMat);
    spire.position.y = 1.56 * s;
    group.add(spire);

    for (const [ox, oz] of [[-0.68, -0.58], [0.68, -0.58]]) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.11 * s, 0.14 * s, 1.45 * s, 8), stoneMat);
      m.position.set(ox * s, 1.0 * s, oz * s);
      m.castShadow = true;
      group.add(m);
      const top = new THREE.Mesh(new THREE.ConeGeometry(0.14 * s, 0.32 * s, 8), accentMat);
      top.position.set(ox * s, 1.85 * s, oz * s);
      group.add(top);
    }
  } else {
    const keep = new THREE.Mesh(new THREE.BoxGeometry(1.1 * s, 1.05 * s, 1.1 * s), new THREE.MeshStandardMaterial({ color: '#b4afa4', roughness: 0.78 }));
    keep.position.y = 0.8 * s;
    keep.castShadow = true;
    group.add(keep);

    const keepRoof = new THREE.Mesh(new THREE.ConeGeometry(0.88 * s, 0.72 * s, 4), accentMat);
    keepRoof.rotation.y = Math.PI / 4;
    keepRoof.position.y = 1.66 * s;
    keepRoof.castShadow = true;
    group.add(keepRoof);

    for (const [ox, oz] of [[-0.62, 0.56], [0.62, 0.56]]) {
      const tw = new THREE.Mesh(new THREE.CylinderGeometry(0.2 * s, 0.22 * s, 0.9 * s, 8), stoneMat);
      tw.position.set(ox * s, 0.74 * s, oz * s);
      tw.castShadow = true;
      group.add(tw);
      const tr = new THREE.Mesh(new THREE.ConeGeometry(0.25 * s, 0.42 * s, 8), roofDarkMat);
      tr.position.set(ox * s, 1.38 * s, oz * s);
      group.add(tr);
    }
  }

  return group;
}

function disposeObject3D(obj: THREE.Object3D) {
  obj.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.geometry) {
      mesh.geometry.dispose();
    }
    const mat = mesh.material;
    if (Array.isArray(mat)) {
      mat.forEach((m) => {
        const sm = m as THREE.SpriteMaterial;
        if (sm.map) sm.map.dispose();
        m.dispose();
      });
    } else if (mat) {
      const sm = mat as THREE.SpriteMaterial;
      if (sm.map) sm.map.dispose();
      mat.dispose();
    }
  });
}

export const ThreeMapCanvas: React.FC<ThreeMapCanvasProps> = ({
  state,
  effects,
  focusTarget,
  onSelectHex,
  onClearSelection,
  onMoveUnit,
  onChangeMapStyle,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const minimapRef = useRef<HTMLCanvasElement | null>(null);

  const [showResources, setShowResources] = useState(true);
  const [showTradeRoutes, setShowTradeRoutes] = useState(true);
  const [loadedStyleImg, setLoadedStyleImg] = useState<HTMLImageElement | null>(null);
  const [hoverInfo, setHoverInfo] = useState<{
    col: number;
    row: number;
    x: number;
    y: number;
    tile: HexTile;
  } | null>(null);
  const [popups, setPopups] = useState<PopupScreenItem[]>([]);

  const imgCacheRef = useRef<Map<MapStyleId, HTMLImageElement>>(new Map());
  const stateRef = useRef(state);
  stateRef.current = state;
  const effectsRef = useRef(effects);
  effectsRef.current = effects;
  const onSelectHexRef = useRef(onSelectHex);
  onSelectHexRef.current = onSelectHex;
  const onClearSelectionRef = useRef(onClearSelection);
  onClearSelectionRef.current = onClearSelection;
  const onMoveUnitRef = useRef(onMoveUnit);
  onMoveUnitRef.current = onMoveUnit;
  const reliefScaleRef = useRef(MAP_STYLES[state.mapStyle ?? 'style_a'].reliefScale);
  reliefScaleRef.current = MAP_STYLES[state.mapStyle ?? 'style_a'].reliefScale;

  const camRigRef = useRef({
    targetX: 65,
    targetZ: -20,
    desiredTargetX: 65,
    desiredTargetZ: -20,
    distance: 108,
    desiredDistance: 108,
    pitch: 0.96,
    desiredPitch: 0.96,
    yaw: 0,
    desiredYaw: 0,
  });

  const threeRef = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    terrainMesh: THREE.Mesh;
    overlayMesh: THREE.Mesh;
    waterMesh: THREE.Mesh;
    snowPoints: THREE.Points;
    citiesGroup: THREE.Group;
    improvementsGroup: THREE.Group;
    unitsGroup: THREE.Group;
    caravansGroup: THREE.Group;
    routesGroup: THREE.Group;
    commandGridGroup: THREE.Group;
    pathPreviewGroup: THREE.Group;
    selectionRing: THREE.Mesh;
    sampler: ReturnType<typeof createBakedHeightSampler>;
    unitMeshes: Map<string, THREE.Group>;
    caravanMeshes: Map<string, THREE.Group>;
    unitTweens: Map<string, TweenPos>;
    caravanTweens: Map<string, TweenPos>;
  } | null>(null);

  const selectedUnit: Unit | null = useMemo(() => {
    if (!state.selectedUnitId) return null;
    const u = state.units[state.selectedUnitId];
    if (!u || u.factionId !== state.playerFactionId) return null;
    return u;
  }, [state.selectedUnitId, state.units, state.playerFactionId]);

  const reachable = useMemo(() => {
    if (!selectedUnit) return new Map();
    return getReachableHexes(state, selectedUnit);
  }, [state, selectedUnit]);

  const reachableRef = useRef(reachable);
  reachableRef.current = reachable;

  const hoverHexRef = useRef<string | null>(null);

  const heightSampler = useMemo(
    () => createBakedHeightSampler(state.mapCols, state.mapRows),
    [state.mapCols, state.mapRows]
  );

  // Preload & cache the selected 16:9 style texture
  useEffect(() => {
    const styleId: MapStyleId = state.mapStyle ?? 'style_a';
    const cached = imgCacheRef.current.get(styleId);
    if (cached) {
      setLoadedStyleImg(cached);
      return;
    }

    let cancelled = false;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      imgCacheRef.current.set(styleId, img);
      if (!cancelled) setLoadedStyleImg(img);
    };
    img.src = MAP_STYLES[styleId].texturePath;

    return () => {
      cancelled = true;
    };
  }, [state.mapStyle]);

  const jumpCameraToHex = useCallback(
    (col: number, row: number, dist?: number) => {
      const w = hexToWorld(col, row, stateRef.current.mapCols, stateRef.current.mapRows);
      const rig = camRigRef.current;
      rig.desiredTargetX = clamp(w.wx, -WORLD_W * 0.45, WORLD_W * 0.45);
      rig.desiredTargetZ = clamp(w.wz, -WORLD_D * 0.44, WORLD_D * 0.44);
      if (typeof dist === 'number') {
        rig.desiredDistance = clamp(dist, 22, 235);
      }
    },
    []
  );

  const resetCamera = useCallback(() => {
    const rig = camRigRef.current;
    rig.desiredPitch = 0.96;
    rig.desiredYaw = 0;
    rig.desiredTargetX = 0;
    rig.desiredTargetZ = 0;
    rig.desiredDistance = 178;
  }, []);

  useEffect(() => {
    if (!focusTarget) return;
    jumpCameraToHex(focusTarget.col, focusTarget.row, Math.min(camRigRef.current.desiredDistance, 78));
  }, [focusTarget, jumpCameraToHex]);

  // Initialize Three.js scene
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const cols = stateRef.current.mapCols;
    const rows = stateRef.current.mapRows;
    const initStyle = MAP_STYLES[stateRef.current.mapStyle ?? 'style_a'];

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    const initW = Math.max(1, container.clientWidth);
    const initH = Math.max(1, container.clientHeight);
    renderer.setSize(initW, initH, false);
    renderer.domElement.style.position = 'absolute';
    renderer.domElement.style.inset = '0';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(initStyle.bgColor);
    scene.fog = new THREE.FogExp2(initStyle.fogColor, 0.0014);

    const camera = new THREE.PerspectiveCamera(
      44,
      container.clientWidth / Math.max(1, container.clientHeight),
      0.5,
      820
    );

    const hemiLight = new THREE.HemisphereLight('#e6f2ff', '#5d4a34', 0.85);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight('#ffe6be', 1.45);
    sunLight.position.set(120, 150, 95);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.set(2048, 2048);
    sunLight.shadow.camera.left = -210;
    sunLight.shadow.camera.right = 210;
    sunLight.shadow.camera.top = 120;
    sunLight.shadow.camera.bottom = -120;
    sunLight.shadow.camera.near = 20;
    sunLight.shadow.camera.far = 420;
    sunLight.shadow.bias = -0.0005;
    scene.add(sunLight);

    const fillLight = new THREE.DirectionalLight('#93b5d6', 0.35);
    fillLight.position.set(-140, 80, -110);
    scene.add(fillLight);

    // Build 320x180 displaced 16:9 terrain mesh
    const terrainGeo = new THREE.PlaneGeometry(WORLD_W, WORLD_D, SEG_X, SEG_Z);
    terrainGeo.rotateX(-Math.PI / 2);
    const posAttr = terrainGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < posAttr.count; i++) {
      const wx = posAttr.getX(i);
      const wz = posAttr.getZ(i);
      posAttr.setY(i, heightSampler.sampleWorldY(wx, wz, initStyle.reliefScale));
    }
    terrainGeo.computeVertexNormals();

    const terrainMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.86,
      metalness: 0.05,
      normalScale: new THREE.Vector2(1.4, 1.4),
    });
    const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
    terrainMesh.receiveShadow = true;
    terrainMesh.castShadow = false;
    scene.add(terrainMesh);

    // Elevated transparent overlay mesh (soft territory auras + smooth roads + optional resource badges)
    const overlayGeo = terrainGeo.clone();
    const oPos = overlayGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < oPos.count; i++) {
      oPos.setY(i, oPos.getY(i) + 0.14);
    }
    overlayGeo.computeVertexNormals();

    const overlayMat = new THREE.MeshBasicMaterial({
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const overlayMesh = new THREE.Mesh(overlayGeo, overlayMat);
    overlayMesh.renderOrder = 3;
    scene.add(overlayMesh);

    // Subtle semi-transparent 3D Water Plane for specular sheen
    const waterGeo = new THREE.PlaneGeometry(WORLD_W * 1.45, WORLD_D * 1.55);
    waterGeo.rotateX(-Math.PI / 2);
    const waterMat = new THREE.MeshStandardMaterial({
      color: initStyle.waterTint,
      transparent: true,
      opacity: 0.2,
      roughness: 0.14,
      metalness: 0.55,
      depthWrite: false,
    });
    const waterMesh = new THREE.Mesh(waterGeo, waterMat);
    waterMesh.position.y = WATER_Y;
    waterMesh.renderOrder = 1;
    scene.add(waterMesh);

    // Winter Snow Particles
    const snowCount = 950;
    const snowPositions = new Float32Array(snowCount * 3);
    for (let i = 0; i < snowCount; i++) {
      snowPositions[i * 3] = (Math.random() - 0.5) * WORLD_W;
      snowPositions[i * 3 + 1] = 2 + Math.random() * 54;
      snowPositions[i * 3 + 2] = (Math.random() - 0.5) * WORLD_D;
    }
    const snowGeo = new THREE.BufferGeometry();
    snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPositions, 3));
    const snowMat = new THREE.PointsMaterial({
      color: '#f2f7fc',
      size: 0.78,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });
    const snowPoints = new THREE.Points(snowGeo, snowMat);
    snowPoints.visible = stateRef.current.season === 'winter';
    scene.add(snowPoints);

    const citiesGroup = new THREE.Group();
    const improvementsGroup = new THREE.Group();
    const unitsGroup = new THREE.Group();
    const caravansGroup = new THREE.Group();
    const routesGroup = new THREE.Group();
    const commandGridGroup = new THREE.Group();
    const pathPreviewGroup = new THREE.Group();
    scene.add(
      improvementsGroup,
      routesGroup,
      commandGridGroup,
      pathPreviewGroup,
      citiesGroup,
      unitsGroup,
      caravansGroup
    );

    const ringGeo = new THREE.RingGeometry(0.95, 1.28, 32);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: '#ffe078',
      transparent: true,
      opacity: 0.94,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const selectionRing = new THREE.Mesh(ringGeo, ringMat);
    selectionRing.visible = false;
    selectionRing.renderOrder = 14;
    scene.add(selectionRing);

    // Start viewing the full gorgeous Eurasia+Japan panorama so player immediately sees the artwork!
    const cap = Object.values(stateRef.current.cities).find(
      (c) => c.factionId === stateRef.current.playerFactionId
    );
    if (cap) {
      const cw = hexToWorld(cap.col, cap.row, cols, rows);
      camRigRef.current.targetX = cw.wx * 0.65;
      camRigRef.current.targetZ = cw.wz * 0.65;
      camRigRef.current.desiredTargetX = cw.wx * 0.65;
      camRigRef.current.desiredTargetZ = cw.wz * 0.65;
      camRigRef.current.distance = 112;
      camRigRef.current.desiredDistance = 112;
    }

    threeRef.current = {
      renderer,
      scene,
      camera,
      terrainMesh,
      overlayMesh,
      waterMesh,
      snowPoints,
      citiesGroup,
      improvementsGroup,
      unitsGroup,
      caravansGroup,
      routesGroup,
      commandGridGroup,
      pathPreviewGroup,
      selectionRing,
      sampler: heightSampler,
      unitMeshes: new Map(),
      caravanMeshes: new Map(),
      unitTweens: new Map(),
      caravanTweens: new Map(),
    };

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const keysDown = new Set<string>();
    let dragMode: 'none' | 'pan' | 'orbit' = 'none';
    let downX = 0;
    let downY = 0;
    let lastX = 0;
    let lastY = 0;
    let movedDist = 0;

    const getRaycastHit = (clientX: number, clientY: number): { wx: number; wz: number } | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObject(terrainMesh, false);
      if (hits.length === 0) return null;
      return { wx: hits[0].point.x, wz: hits[0].point.z };
    };

    const rebuildPathPreview = (targetKey: string | null) => {
      disposeObject3D(pathPreviewGroup);
      pathPreviewGroup.clear();
      if (!targetKey || !reachableRef.current.has(targetKey)) return;
      const curState = stateRef.current;
      const path = reconstructPath(reachableRef.current, targetKey);
      if (path.length < 2) return;

      const rs = reliefScaleRef.current;
      const pts = path.map((p) => {
        const w = hexToWorld(p.col, p.row, curState.mapCols, curState.mapRows);
        const y = Math.max(WATER_Y + 0.25, heightSampler.sampleWorldY(w.wx, w.wz, rs) + 0.42);
        return new THREE.Vector3(w.wx, y, w.wz);
      });
      const curve = new THREE.CatmullRomCurve3(pts);
      const tubeGeo = new THREE.TubeGeometry(curve, Math.max(12, path.length * 4), 0.24, 6, false);
      const tubeMat = new THREE.MeshBasicMaterial({ color: '#ffe375', transparent: true, opacity: 0.92 });
      const tube = new THREE.Mesh(tubeGeo, tubeMat);
      tube.renderOrder = 16;
      pathPreviewGroup.add(tube);

      const dot = new THREE.Mesh(
        new THREE.SphereGeometry(0.42, 10, 10),
        new THREE.MeshBasicMaterial({ color: '#fff3a6' })
      );
      dot.position.copy(pts[pts.length - 1]);
      dot.renderOrder = 17;
      pathPreviewGroup.add(dot);
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button === 2) dragMode = 'orbit';
      else if (e.button === 0) dragMode = 'pan';
      downX = e.clientX;
      downY = e.clientY;
      lastX = e.clientX;
      lastY = e.clientY;
      movedDist = 0;
    };

    const onPointerMove = (e: PointerEvent) => {
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      movedDist += Math.hypot(dx, dy);

      const rig = camRigRef.current;
      if (dragMode === 'pan') {
        const panScale = rig.distance * 0.00145;
        const cosY = Math.cos(rig.yaw);
        const sinY = Math.sin(rig.yaw);
        rig.desiredTargetX = clamp(
          rig.desiredTargetX - (dx * cosY + dy * sinY) * panScale,
          -WORLD_W * 0.46,
          WORLD_W * 0.46
        );
        rig.desiredTargetZ = clamp(
          rig.desiredTargetZ - (-dx * sinY + dy * cosY) * panScale,
          -WORLD_D * 0.44,
          WORLD_D * 0.44
        );
      } else if (dragMode === 'orbit') {
        rig.desiredYaw = clamp(rig.desiredYaw - dx * 0.0055, -0.66, 0.66);
        rig.desiredPitch = clamp(rig.desiredPitch + dy * 0.0055, 0.56, 1.38);
      } else {
        const hit = getRaycastHit(e.clientX, e.clientY);
        if (!hit) {
          setHoverInfo(null);
          if (hoverHexRef.current !== null) {
            hoverHexRef.current = null;
            rebuildPathPreview(null);
          }
          return;
        }
        const hx = worldToHex(hit.wx, hit.wz, cols, rows);
        const key = hexKey(hx.col, hx.row);
        const tile = stateRef.current.tiles[key];
        if (tile) {
          setHoverInfo({ col: hx.col, row: hx.row, x: e.clientX, y: e.clientY, tile });
        }
        if (hoverHexRef.current !== key) {
          hoverHexRef.current = key;
          rebuildPathPreview(key);
        }
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      const wasClick = dragMode === 'pan' && movedDist < 6 && Math.hypot(e.clientX - downX, e.clientY - downY) < 6;
      dragMode = 'none';
      if (!wasClick) return;

      const hit = getRaycastHit(e.clientX, e.clientY);
      if (!hit) {
        onClearSelectionRef.current?.();
        return;
      }
      const hx = worldToHex(hit.wx, hit.wz, cols, rows);
      const key = hexKey(hx.col, hx.row);
      const curState = stateRef.current;
      const tile = curState.tiles[key];
      if (!tile) return;

      if (tile.terrain === 'ocean' && !tile.cityId) {
        onClearSelectionRef.current?.();
        return;
      }

      const selUnitId = curState.selectedUnitId;
      const selUnit = selUnitId ? curState.units[selUnitId] : null;
      if (
        selUnit &&
        selUnit.factionId === curState.playerFactionId &&
        !(selUnit.col === hx.col && selUnit.row === hx.row) &&
        reachableRef.current.has(key)
      ) {
        onMoveUnitRef.current(selUnit.id, hx.col, hx.row);
        rebuildPathPreview(null);
        return;
      }

      onSelectHexRef.current(hx.col, hx.row);
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      camRigRef.current.desiredDistance = clamp(
        camRigRef.current.desiredDistance + e.deltaY * 0.055,
        22,
        235
      );
    };

    const onContextMenu = (e: MouseEvent) => e.preventDefault();

    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'Escape') {
        onClearSelectionRef.current?.();
        return;
      }
      keysDown.add(e.key.toLowerCase());
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysDown.delete(e.key.toLowerCase());
    };

    const onResize = () => {
      if (!container) return;
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    };

    const resizeObserver = new ResizeObserver(onResize);
    resizeObserver.observe(container);

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('wheel', onWheel, { passive: false });
    renderer.domElement.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('resize', onResize);

    let animId = 0;
    let lastTime = performance.now();
    const tmpVec = new THREE.Vector3();

    const animate = (now: number) => {
      animId = requestAnimationFrame(animate);
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      const rig = camRigRef.current;
      const rs = reliefScaleRef.current;

      const keySpeed = rig.distance * 0.72 * dt;
      const cosY = Math.cos(rig.yaw);
      const sinY = Math.sin(rig.yaw);
      let moveX = 0;
      let moveZ = 0;
      if (keysDown.has('w') || keysDown.has('arrowup')) moveZ -= 1;
      if (keysDown.has('s') || keysDown.has('arrowdown')) moveZ += 1;
      if (keysDown.has('a') || keysDown.has('arrowleft')) moveX -= 1;
      if (keysDown.has('d') || keysDown.has('arrowright')) moveX += 1;
      if (moveX !== 0 || moveZ !== 0) {
        rig.desiredTargetX = clamp(
          rig.desiredTargetX + (moveX * cosY + moveZ * sinY) * keySpeed,
          -WORLD_W * 0.46,
          WORLD_W * 0.46
        );
        rig.desiredTargetZ = clamp(
          rig.desiredTargetZ + (-moveX * sinY + moveZ * cosY) * keySpeed,
          -WORLD_D * 0.44,
          WORLD_D * 0.44
        );
      }
      if (keysDown.has('q')) rig.desiredYaw = clamp(rig.desiredYaw + dt * 1.1, -0.66, 0.66);
      if (keysDown.has('e')) rig.desiredYaw = clamp(rig.desiredYaw - dt * 1.1, -0.66, 0.66);

      const lerpFactor = 1 - Math.exp(-10 * dt);
      rig.targetX += (rig.desiredTargetX - rig.targetX) * lerpFactor;
      rig.targetZ += (rig.desiredTargetZ - rig.targetZ) * lerpFactor;
      rig.distance += (rig.desiredDistance - rig.distance) * lerpFactor;
      rig.pitch += (rig.desiredPitch - rig.pitch) * lerpFactor;
      rig.yaw += (rig.desiredYaw - rig.yaw) * lerpFactor;

      const horiz = rig.distance * Math.cos(rig.pitch);
      const camY = rig.distance * Math.sin(rig.pitch);
      camera.position.set(
        rig.targetX + Math.sin(rig.yaw) * horiz,
        camY,
        rig.targetZ + Math.cos(rig.yaw) * horiz
      );
      camera.lookAt(rig.targetX, 0.8, rig.targetZ);

      waterMesh.position.y = WATER_Y + Math.sin(now * 0.0014) * 0.03;

      if (selectionRing.visible) {
        const pulse = 1 + Math.sin(now * 0.0055) * 0.09;
        selectionRing.scale.set(pulse, 1, pulse);
      }

      if (snowPoints.visible) {
        const sAttr = snowPoints.geometry.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < sAttr.count; i++) {
          let sy = sAttr.getY(i) - dt * 4.5;
          let sx = sAttr.getX(i) + Math.sin(now * 0.001 + i) * dt * 0.8;
          if (sy < 0.5) {
            sy = 48 + Math.random() * 8;
            sx = (Math.random() - 0.5) * WORLD_W;
          }
          sAttr.setX(i, sx);
          sAttr.setY(i, sy);
        }
        sAttr.needsUpdate = true;
      }

      const api = threeRef.current;
      if (api) {
        for (const [uid, mesh] of api.unitMeshes.entries()) {
          const tw = api.unitTweens.get(uid);
          if (tw) {
            const p = clamp((now - tw.startTime) / tw.duration, 0, 1);
            const ease = 1 - Math.pow(1 - p, 3);
            const wx = tw.fromX + (tw.toX - tw.fromX) * ease;
            const wz = tw.fromZ + (tw.toZ - tw.fromZ) * ease;
            const wy = Math.max(WATER_Y + 0.12, api.sampler.sampleWorldY(wx, wz, rs));
            mesh.position.set(wx, wy + 0.42 + Math.sin(p * Math.PI) * 0.75, wz);
            if (p >= 1) api.unitTweens.delete(uid);
          } else {
            mesh.position.y = Math.max(WATER_Y + 0.12, api.sampler.sampleWorldY(mesh.position.x, mesh.position.z, rs)) + 0.42 + Math.sin(now * 0.004) * 0.08;
          }
        }

        for (const [cid, mesh] of api.caravanMeshes.entries()) {
          const tw = api.caravanTweens.get(cid);
          if (tw) {
            const p = clamp((now - tw.startTime) / tw.duration, 0, 1);
            const ease = 1 - Math.pow(1 - p, 3);
            const wx = tw.fromX + (tw.toX - tw.fromX) * ease;
            const wz = tw.fromZ + (tw.toZ - tw.fromZ) * ease;
            const wy = Math.max(WATER_Y + 0.12, api.sampler.sampleWorldY(wx, wz, rs));
            mesh.position.set(wx, wy + 0.44, wz);
            if (p >= 1) api.caravanTweens.delete(cid);
          }
        }
      }

      const activeEffects = effectsRef.current;
      if (activeEffects.length > 0) {
        const nowWall = Date.now();
        const cw = container.clientWidth;
        const ch = container.clientHeight;
        const projected: PopupScreenItem[] = [];
        for (const ef of activeEffects) {
          const age = nowWall - ef.createdAt;
          if (age > 2200) continue;
          const p = age / 2200;
          const w = hexToWorld(ef.col, ef.row, cols, rows);
          const wy = heightSampler.sampleWorldY(w.wx, w.wz, rs) + 2.8 + p * 4.5;
          tmpVec.set(w.wx, wy, w.wz).project(camera);
          if (tmpVec.z > 1) continue;
          projected.push({
            id: ef.id,
            x: (tmpVec.x * 0.5 + 0.5) * cw,
            y: (-tmpVec.y * 0.5 + 0.5) * ch,
            text: ef.text,
            color: ef.color,
            alpha: p > 0.7 ? (1 - p) / 0.3 : 1,
          });
        }
        setPopups(projected);
      } else {
        setPopups((prev) => (prev.length === 0 ? prev : []));
      }

      renderer.render(scene, camera);
    };

    animId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(animId);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('wheel', onWheel);
      renderer.domElement.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('resize', onResize);
      resizeObserver.disconnect();

      disposeObject3D(scene);
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      threeRef.current = null;
    };
  }, [heightSampler]);

  // Apply loaded style texture, procedural normal map, lighting & vertical relief exaggeration
  useEffect(() => {
    const api = threeRef.current;
    if (!api || !loadedStyleImg) return;
    const styleId: MapStyleId = state.mapStyle ?? 'style_a';
    const def = MAP_STYLES[styleId];

    // Update scene mood
    api.scene.background = new THREE.Color(def.bgColor);
    api.scene.fog = new THREE.FogExp2(def.fogColor, styleId === 'style_c' ? 0.0018 : 0.0014);
    (api.waterMesh.material as THREE.MeshStandardMaterial).color.set(def.waterTint);

    // Update vertex Y relief exaggeration (e.g. Style D diorama uses 1.38x!)
    const posAttr = api.terrainMesh.geometry.attributes.position as THREE.BufferAttribute;
    const oPosAttr = api.overlayMesh.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < posAttr.count; i++) {
      const wx = posAttr.getX(i);
      const wz = posAttr.getZ(i);
      const y = api.sampler.sampleWorldY(wx, wz, def.reliefScale);
      posAttr.setY(i, y);
      oPosAttr.setY(i, y + 0.14);
    }
    posAttr.needsUpdate = true;
    oPosAttr.needsUpdate = true;
    api.terrainMesh.geometry.computeVertexNormals();
    api.overlayMesh.geometry.computeVertexNormals();

    // Update Albedo + Normal Map
    const mat = api.terrainMesh.material as THREE.MeshStandardMaterial;
    const newAlbedo = buildStyledAlbedoTexture(loadedStyleImg, styleId, state.season);
    const newNormal = buildNormalMapTexture(
      loadedStyleImg,
      api.sampler,
      styleId === 'style_d' ? 7.2 : styleId === 'style_b' ? 5.2 : 4.4
    );

    if (mat.map) mat.map.dispose();
    if (mat.normalMap) mat.normalMap.dispose();
    mat.map = newAlbedo;
    mat.normalMap = newNormal;
    mat.roughness = styleId === 'style_d' ? 0.56 : styleId === 'style_b' ? 0.92 : 0.84;
    mat.metalness = styleId === 'style_d' ? 0.18 : 0.04;
    mat.normalScale.set(styleId === 'style_d' ? 1.85 : 1.3, styleId === 'style_d' ? 1.85 : 1.3);
    mat.needsUpdate = true;

    api.snowPoints.visible = state.season === 'winter';
  }, [loadedStyleImg, state.mapStyle, state.season]);

  // Rebuild smooth organic overlay texture (territory aura + roads + optional wild resources)
  useEffect(() => {
    const api = threeRef.current;
    if (!api) return;
    const newOverlay = buildSmoothOverlayTexture(state, showResources);
    const mat = api.overlayMesh.material as THREE.MeshBasicMaterial;
    if (mat.map) mat.map.dispose();
    mat.map = newOverlay;
    mat.needsUpdate = true;
  }, [state.tiles, state.factions, showResources, state]);

  // Sync 3D City Landmarks & Nameplates
  useEffect(() => {
    const api = threeRef.current;
    if (!api) return;
    const rs = MAP_STYLES[state.mapStyle ?? 'style_a'].reliefScale;
    disposeObject3D(api.citiesGroup);
    api.citiesGroup.clear();

    for (const city of Object.values(state.cities) as City[]) {
      const faction = state.factions[city.factionId];
      const w = hexToWorld(city.col, city.row, state.mapCols, state.mapRows);
      const wy = Math.max(WATER_Y + 0.08, api.sampler.sampleWorldY(w.wx, w.wz, rs));

      const model = createCityModel(city.culture, faction?.color ?? '#c98a2c', city.scale);
      model.position.set(w.wx, wy - 0.06, w.wz);
      api.citiesGroup.add(model);

      const label = createTextSprite(`${city.name} Lv.${city.scale}`, {
        dotColor: faction?.color ?? '#e5b95c',
        border: faction?.accentColor ?? '#e5b95c',
        fontSize: 23,
        scale: 0.88 + city.scale * 0.05,
      });
      label.position.set(w.wx, wy + 2.8 + city.scale * 0.28, w.wz);
      api.citiesGroup.add(label);
    }
  }, [state.cities, state.factions, state.mapCols, state.mapRows, state.mapStyle]);

  // Sync 3D Improvement Miniatures
  useEffect(() => {
    const api = threeRef.current;
    if (!api) return;
    const rs = MAP_STYLES[state.mapStyle ?? 'style_a'].reliefScale;
    disposeObject3D(api.improvementsGroup);
    api.improvementsGroup.clear();

    const makeImpMesh = (tile: HexTile) => {
      switch (tile.improvement) {
        case 'farm':
        case 'irrigation_canal':
          return new THREE.Mesh(
            new THREE.BoxGeometry(0.92, 0.14, 0.92),
            new THREE.MeshStandardMaterial({
              color: tile.improvement === 'irrigation_canal' ? '#39a3cc' : '#85b34f',
              roughness: 0.72,
            })
          );
        case 'pasture':
        case 'horse_breeding':
          return new THREE.Mesh(
            new THREE.CylinderGeometry(0.42, 0.48, 0.22, 6),
            new THREE.MeshStandardMaterial({
              color: tile.improvement === 'horse_breeding' ? '#c98a2c' : '#a99e5b',
              roughness: 0.78,
            })
          );
        case 'village':
        case 'market':
        case 'caravanserai':
          return new THREE.Mesh(
            new THREE.BoxGeometry(0.6, 0.42, 0.6),
            new THREE.MeshStandardMaterial({
              color: tile.improvement === 'caravanserai' ? '#e0b04e' : '#c8a87e',
              roughness: 0.65,
            })
          );
        case 'academy':
        case 'citadel':
          return new THREE.Mesh(
            new THREE.ConeGeometry(0.4, 0.85, 6),
            new THREE.MeshStandardMaterial({
              color: tile.improvement === 'citadel' ? '#a6acb2' : '#7a63a8',
              roughness: 0.55,
            })
          );
        default:
          return null;
      }
    };

    for (const tile of Object.values(state.tiles)) {
      if (tile.improvement === 'none' || tile.cityId) continue;
      const mesh = makeImpMesh(tile);
      if (!mesh) continue;
      const w = hexToWorld(tile.col, tile.row, state.mapCols, state.mapRows);
      const wy = Math.max(WATER_Y + 0.05, api.sampler.sampleWorldY(w.wx, w.wz, rs));
      mesh.position.set(w.wx, wy + 0.16, w.wz);
      mesh.castShadow = true;
      api.improvementsGroup.add(mesh);
    }
  }, [state.tiles, state.mapCols, state.mapRows, state.mapStyle]);

  // Sync 3D Units with smooth tweening
  useEffect(() => {
    const api = threeRef.current;
    if (!api) return;
    const rs = MAP_STYLES[state.mapStyle ?? 'style_a'].reliefScale;
    const now = performance.now();
    const aliveIds = new Set<string>();

    for (const unit of Object.values(state.units) as Unit[]) {
      aliveIds.add(unit.id);
      const faction = state.factions[unit.factionId];
      const spec = UNIT_COSTS[unit.type];
      const w = hexToWorld(unit.col, unit.row, state.mapCols, state.mapRows);
      const wy = Math.max(WATER_Y + 0.12, api.sampler.sampleWorldY(w.wx, w.wz, rs));

      let group = api.unitMeshes.get(unit.id);
      if (!group) {
        group = new THREE.Group();
        const disc = new THREE.Mesh(
          new THREE.CylinderGeometry(0.72, 0.82, 0.28, 18),
          new THREE.MeshStandardMaterial({
            color: faction?.color ?? '#c98a2c',
            roughness: 0.4,
            metalness: 0.35,
          })
        );
        disc.castShadow = true;
        group.add(disc);

        const badge = createTextSprite(spec.shortGlyph, {
          bg: faction?.color ?? '#c98a2c',
          border: '#fff1cc',
          color: '#fffdf5',
          fontSize: 30,
          scale: 0.8,
        });
        badge.position.set(0, 1.35, 0);
        group.add(badge);

        group.position.set(w.wx, wy + 0.42, w.wz);
        api.unitsGroup.add(group);
        api.unitMeshes.set(unit.id, group);
      } else {
        const dist = Math.hypot(group.position.x - w.wx, group.position.z - w.wz);
        if (dist > 0.2) {
          api.unitTweens.set(unit.id, {
            fromX: group.position.x,
            fromZ: group.position.z,
            toX: w.wx,
            toZ: w.wz,
            startTime: now,
            duration: 360,
          });
        }
      }

      group.scale.setScalar(unit.id === state.selectedUnitId ? 1.18 : 1.0);
    }

    for (const [id, mesh] of api.unitMeshes.entries()) {
      if (!aliveIds.has(id)) {
        disposeObject3D(mesh);
        api.unitsGroup.remove(mesh);
        api.unitMeshes.delete(id);
        api.unitTweens.delete(id);
      }
    }
  }, [state.units, state.factions, state.selectedUnitId, state.mapCols, state.mapRows, state.mapStyle]);

  // Sync 3D Trade Caravans & Glowing Trade Route Ribbons
  useEffect(() => {
    const api = threeRef.current;
    if (!api) return;
    const rs = MAP_STYLES[state.mapStyle ?? 'style_a'].reliefScale;
    const now = performance.now();
    const aliveIds = new Set<string>();

    disposeObject3D(api.routesGroup);
    api.routesGroup.clear();

    for (const caravan of Object.values(state.caravans) as Caravan[]) {
      aliveIds.add(caravan.id);
      const faction = state.factions[caravan.factionId];
      const w = hexToWorld(caravan.col, caravan.row, state.mapCols, state.mapRows);
      const wy = Math.max(WATER_Y + 0.12, api.sampler.sampleWorldY(w.wx, w.wz, rs));

      let group = api.caravanMeshes.get(caravan.id);
      if (!group) {
        group = new THREE.Group();
        const wagon = new THREE.Mesh(
          new THREE.BoxGeometry(0.92, 0.5, 0.62),
          new THREE.MeshStandardMaterial({ color: '#f3cf72', roughness: 0.45, metalness: 0.28 })
        );
        wagon.castShadow = true;
        group.add(wagon);

        const tag = createTextSprite('商', {
          bg: '#6d4b15',
          border: '#ffd670',
          color: '#fff8de',
          fontSize: 28,
          scale: 0.72,
        });
        tag.position.set(0, 1.15, 0);
        group.add(tag);

        group.position.set(w.wx, wy + 0.44, w.wz);
        api.caravansGroup.add(group);
        api.caravanMeshes.set(caravan.id, group);
      } else {
        const dist = Math.hypot(group.position.x - w.wx, group.position.z - w.wz);
        if (dist > 0.2) {
          api.caravanTweens.set(caravan.id, {
            fromX: group.position.x,
            fromZ: group.position.z,
            toX: w.wx,
            toZ: w.wz,
            startTime: now,
            duration: 520,
          });
        }
      }

      if (showTradeRoutes && caravan.path.length >= 2) {
        const pts: THREE.Vector3[] = [];
        const step = Math.max(1, Math.floor(caravan.path.length / 26));
        for (let i = 0; i < caravan.path.length; i += step) {
          const p = caravan.path[i];
          const pw = hexToWorld(p.col, p.row, state.mapCols, state.mapRows);
          const py = Math.max(WATER_Y + 0.25, api.sampler.sampleWorldY(pw.wx, pw.wz, rs) + 0.55);
          pts.push(new THREE.Vector3(pw.wx, py, pw.wz));
        }
        const lastP = caravan.path[caravan.path.length - 1];
        const lw = hexToWorld(lastP.col, lastP.row, state.mapCols, state.mapRows);
        pts.push(new THREE.Vector3(lw.wx, Math.max(WATER_Y + 0.25, api.sampler.sampleWorldY(lw.wx, lw.wz, rs) + 0.55), lw.wz));

        if (pts.length >= 2) {
          const curve = new THREE.CatmullRomCurve3(pts);
          const lineGeo = new THREE.TubeGeometry(curve, Math.max(16, pts.length * 3), 0.14, 5, false);
          const lineMat = new THREE.MeshBasicMaterial({
            color: faction?.accentColor ?? '#ffd670',
            transparent: true,
            opacity: caravan.direction === 'outbound' ? 0.68 : 0.45,
          });
          const ribbon = new THREE.Mesh(lineGeo, lineMat);
          ribbon.renderOrder = 8;
          api.routesGroup.add(ribbon);
        }
      }
    }

    for (const [id, mesh] of api.caravanMeshes.entries()) {
      if (!aliveIds.has(id)) {
        disposeObject3D(mesh);
        api.caravansGroup.remove(mesh);
        api.caravanMeshes.delete(id);
        api.caravanTweens.delete(id);
      }
    }
  }, [state.caravans, state.factions, state.mapCols, state.mapRows, state.mapStyle, showTradeRoutes]);

  // Rebuild Command Hex Grid ONLY when a player unit is selected (HIDDEN by default!)
  useEffect(() => {
    const api = threeRef.current;
    if (!api) return;
    const rs = MAP_STYLES[state.mapStyle ?? 'style_a'].reliefScale;
    disposeObject3D(api.commandGridGroup);
    api.commandGridGroup.clear();
    disposeObject3D(api.pathPreviewGroup);
    api.pathPreviewGroup.clear();

    if (!selectedUnit || reachable.size <= 1) return;

    const hexRadiusX = (WORLD_W / state.mapCols) * 0.55;
    const hexRadiusZ = (WORLD_D / state.mapRows) * 0.62;
    const hexPoints: Array<[number, number]> = [];
    for (let i = 0; i < 6; i++) {
      const ang = (Math.PI / 180) * (60 * i - 30);
      hexPoints.push([Math.cos(ang) * hexRadiusX, Math.sin(ang) * hexRadiusZ]);
    }

    const fillMat = new THREE.MeshBasicMaterial({
      color: '#4de39f',
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const borderMat = new THREE.LineBasicMaterial({
      color: '#ffe082',
      transparent: true,
      opacity: 0.9,
    });

    const fillShape = new THREE.Shape();
    fillShape.moveTo(hexPoints[0][0], -hexPoints[0][1]);
    for (let i = 1; i < 6; i++) {
      fillShape.lineTo(hexPoints[i][0], -hexPoints[i][1]);
    }
    fillShape.closePath();
    const sharedFillGeo = new THREE.ShapeGeometry(fillShape);
    sharedFillGeo.rotateX(-Math.PI / 2);

    const borderVertices: number[] = [];

    for (const key of reachable.keys()) {
      const [cStr, rStr] = key.split(',');
      const c = Number(cStr);
      const r = Number(rStr);
      if (c === selectedUnit.col && r === selectedUnit.row) continue;

      const w = hexToWorld(c, r, state.mapCols, state.mapRows);
      const wy = Math.max(WATER_Y + 0.16, api.sampler.sampleWorldY(w.wx, w.wz, rs) + 0.28);

      const tileMesh = new THREE.Mesh(sharedFillGeo, fillMat);
      tileMesh.position.set(w.wx, wy, w.wz);
      tileMesh.renderOrder = 11;
      api.commandGridGroup.add(tileMesh);

      for (let i = 0; i < 6; i++) {
        const a = hexPoints[i];
        const b = hexPoints[(i + 1) % 6];
        borderVertices.push(w.wx + a[0], wy + 0.02, w.wz + a[1]);
        borderVertices.push(w.wx + b[0], wy + 0.02, w.wz + b[1]);
      }
    }

    if (borderVertices.length > 0) {
      const lineGeo = new THREE.BufferGeometry();
      lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(borderVertices, 3));
      const lines = new THREE.LineSegments(lineGeo, borderMat);
      lines.renderOrder = 12;
      api.commandGridGroup.add(lines);
    }
  }, [selectedUnit, reachable, state.mapCols, state.mapRows, state.mapStyle]);

  // Update Selection Ring position
  useEffect(() => {
    const api = threeRef.current;
    if (!api) return;
    const rs = MAP_STYLES[state.mapStyle ?? 'style_a'].reliefScale;
    if (!state.selectedHexKey) {
      api.selectionRing.visible = false;
      return;
    }
    const tile = state.tiles[state.selectedHexKey];
    if (!tile) {
      api.selectionRing.visible = false;
      return;
    }
    const w = hexToWorld(tile.col, tile.row, state.mapCols, state.mapRows);
    const wy = Math.max(WATER_Y + 0.18, api.sampler.sampleWorldY(w.wx, w.wz, rs) + 0.34);
    api.selectionRing.position.set(w.wx, wy, w.wz);
    api.selectionRing.visible = true;
  }, [state.selectedHexKey, state.tiles, state.mapCols, state.mapRows, state.mapStyle]);

  // Render real-map 16:9 interactive minimap
  useEffect(() => {
    const canvas = minimapRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    ctx.fillStyle = '#0e2d49';
    ctx.fillRect(0, 0, w, h);

    if (loadedStyleImg) {
      ctx.drawImage(loadedStyleImg, 0, 0, w, h);
    }

    for (const city of Object.values(state.cities)) {
      const f = state.factions[city.factionId];
      const { u, v } = hexToUV(city.col, city.row, state.mapCols, state.mapRows);
      ctx.fillStyle = '#fff6d8';
      ctx.beginPath();
      ctx.arc(u * w, v * h, 2.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = f?.color ?? '#000';
      ctx.lineWidth = 1.1;
      ctx.stroke();
    }

    for (const unit of Object.values(state.units)) {
      if (unit.factionId !== state.playerFactionId) continue;
      const { u, v } = hexToUV(unit.col, unit.row, state.mapCols, state.mapRows);
      ctx.fillStyle = '#73f0b3';
      ctx.fillRect(u * w - 1.5, v * h - 1.5, 3, 3);
    }
  }, [loadedStyleImg, state.cities, state.units, state.factions, state.playerFactionId, state.mapCols, state.mapRows]);

  const handleMinimapClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const u = clamp((e.clientX - rect.left) / rect.width, 0, 1);
    const v = clamp((e.clientY - rect.top) / rect.height, 0, 1);
    const col = clamp(Math.floor(u * state.mapCols), 0, state.mapCols - 1);
    const row = clamp(Math.floor(v * state.mapRows), 0, state.mapRows - 1);
    jumpCameraToHex(col, row);
  };

  const hoverTileCity = hoverInfo?.tile.cityId ? state.cities[hoverInfo.tile.cityId] : null;
  const hoverSpec = hoverInfo?.tile.resourceSpecialtyId
    ? SPECIALTIES[hoverInfo.tile.resourceSpecialtyId]
    : null;
  const currentStyle: MapStyleId = state.mapStyle ?? 'style_a';

  return (
    <div ref={containerRef} className="three-map-viewport">
      <div className="map-popups-layer">
        {popups.map((p) => (
          <div
            key={p.id}
            className="map-popup-chip"
            style={{ left: p.x, top: p.y, color: p.color, opacity: p.alpha }}
          >
            {p.text}
          </div>
        ))}
      </div>

      {hoverInfo && hoverInfo.tile.terrain !== 'ocean' && (
        <div
          className="map-hover-tooltip"
          style={{
            left: Math.min(window.innerWidth - 220, hoverInfo.x + 16),
            top: Math.max(58, hoverInfo.y - 12),
          }}
        >
          <strong>
            {hoverTileCity
              ? `${hoverTileCity.name} (Lv.${hoverTileCity.scale})`
              : TERRAINS[hoverInfo.tile.terrain].name}
          </strong>
          <span>
            ({hoverInfo.col}, {hoverInfo.row})
            {hoverInfo.tile.hasRiver ? ' · 河流' : ''}
            {hoverInfo.tile.hasRoad ? ' · 街道' : ''}
            {hoverInfo.tile.improvement !== 'none'
              ? ` · ${IMPROVEMENT_LABELS[hoverInfo.tile.improvement]}`
              : ''}
          </span>
          {hoverSpec && <span style={{ color: hoverSpec.color }}>特產：{hoverSpec.name}</span>}
          {selectedUnit && reachable.has(hexKey(hoverInfo.col, hoverInfo.row)) && (
            <span style={{ color: '#82f0b8' }}>
              左鍵點擊移動至此（消耗 AP {reachable.get(hexKey(hoverInfo.col, hoverInfo.row))?.cost}）
            </span>
          )}
        </div>
      )}

      {/* Map Control Buttons + Live 4-Style Switcher */}
      <div className="map-controls-bar">
        {onChangeMapStyle && (
          <div className="style-switcher-group" title="即時切換 3D 歐亞地圖風格">
            {MAP_STYLE_ORDER.map((id) => (
              <button
                key={id}
                type="button"
                className={`style-switcher-btn ${currentStyle === id ? 'active' : ''}`}
                onClick={() => onChangeMapStyle(id)}
              >
                {MAP_STYLES[id].shortName}
              </button>
            ))}
          </div>
        )}
        <button
          type="button"
          className={`btn btn-sm ${showTradeRoutes ? 'btn-active-pill' : ''}`}
          onClick={() => setShowTradeRoutes((v) => !v)}
          title="顯示／隱藏跨城商路光帶"
        >
          <Route size={13} />
          商路
        </button>
        <button
          type="button"
          className={`btn btn-sm ${showResources ? 'btn-active-pill' : ''}`}
          onClick={() => setShowResources((v) => !v)}
          title="顯示／隱藏野外地區特產標記"
        >
          <Gem size={13} />
          特產
        </button>
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => {
            camRigRef.current.desiredDistance = clamp(camRigRef.current.desiredDistance - 20, 22, 235);
          }}
          title="拉近視角"
        >
          <Plus size={13} />
        </button>
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => {
            camRigRef.current.desiredDistance = clamp(camRigRef.current.desiredDistance + 20, 22, 235);
          }}
          title="拉遠視角"
        >
          <Minus size={13} />
        </button>
        <button
          type="button"
          className="btn btn-sm"
          onClick={resetCamera}
          title="重置為歐亞全圖視角"
        >
          <RotateCcw size={13} />
          全圖
        </button>
      </div>

      <div className="map-hint-badge">
        <Compass size={13} color="#f0c067" />
        <span>左鍵選取／拖曳平移 · 右鍵旋轉俯仰 · 滾輪縮放 · WASD / Q E</span>
      </div>

      <div className="minimap-wrap">
        <canvas
          ref={minimapRef}
          width={224}
          height={126}
          className="minimap-canvas"
          onClick={handleMinimapClick}
          title="點擊小地圖快速跳轉視角"
        />
        <div className="minimap-caption">
          {MAP_STYLES[currentStyle].shortName} · 歐亞＋日本全圖（240 × 100）
        </div>
      </div>

      {selectedUnit && (
        <div className="command-mode-banner">
          <span>
            正在指揮：<strong>{selectedUnit.name}</strong>（AP {selectedUnit.ap}/{selectedUnit.maxAp}）
            · {CULTURES[state.factions[selectedUnit.factionId]?.culture ?? 'mongol'].shortName}軍 · 點擊綠色六角格移動
          </span>
        </div>
      )}
    </div>
  );
};
