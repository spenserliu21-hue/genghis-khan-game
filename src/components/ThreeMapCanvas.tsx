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
import { getMoveEncounter, type MoveEncounter } from '../engine/gameEngine';
import { getCultureArtMedallion, preloadCultureArt, removeCultureArtListener } from '../utils/cultureArt';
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
  findRoadBuildPath,
  getNeighbors,
  getReachableHexes,
  hexDistance,
  hexKey,
  reconstructPath,
} from '../utils/hex';

export interface RoadPlanDraftOverlay {
  unitId: string;
  waypoints: Array<{ col: number; row: number }>;
  previewPath: Array<{ col: number; row: number }>;
  newRoadCount: number;
}

interface ThreeMapCanvasProps {
  state: GameState;
  effects: MapFloatingEffect[];
  focusTarget: { col: number; row: number; nonce: number } | null;
  roadPlanDraft?: RoadPlanDraftOverlay | null;
  onAddRoadWaypoint?: (col: number, row: number) => void;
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

// Exact 16:9 enlarged world dimensions (1.6x) for generous architectural space & crisp detail
const WORLD_W = 568.8889;
const WORLD_D = 320.0;
const TEX_W = 4096;
const NORM_W = 2048;
const NORM_H = 1152;
const SEG_X = 360;
const SEG_Z = 202;
const WATER_Y = 0.04;

// Cached micro-detail grain tile for sharp close-up terrain texture
let cachedDetailCanvas: HTMLCanvasElement | null = null;
function getMicroDetailCanvas(): HTMLCanvasElement {
  if (cachedDetailCanvas) return cachedDetailCanvas;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d')!;
  const img = g.createImageData(128, 128);
  const d = img.data;
  for (let i = 0; i < 128 * 128; i++) {
    const x = i & 127;
    const y = i >> 7;
    // Deterministic crisp painterly tooth (zero runtime flicker)
    const n1 = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
    const h1 = n1 - Math.floor(n1);
    const n2 = Math.sin((x >> 1) * 39.346 + (y >> 1) * 11.135) * 24634.6345;
    const h2 = n2 - Math.floor(n2);
    const v = Math.round(112 + (h1 * 0.58 + h2 * 0.42) * 36);
    const off = i * 4;
    d[off] = v;
    d[off + 1] = v;
    d[off + 2] = v;
    d[off + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  cachedDetailCanvas = c;
  return c;
}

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
  // Subtle lowlands, dramatic hills & towering Himalayan relief harmonized to 1.6x world
  const shaped = Math.pow(t, 1.32) * 18.5 * reliefScale;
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
  season: Season,
  maxTexSize = 4096,
  maxAniso = 8
): THREE.CanvasTexture {
  const tw = Math.min(TEX_W, maxTexSize);
  const th = Math.round(tw * (9 / 16));
  const canvas = document.createElement('canvas');
  canvas.width = tw;
  canvas.height = th;
  const ctx = canvas.getContext('2d')!;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, tw, th);

  // Subtle tiled micro-detail terrain grain so close-up zooming feels crisp & tactile
  const grainPat = ctx.createPattern(getMicroDetailCanvas(), 'repeat');
  if (grainPat) {
    ctx.save();
    ctx.globalCompositeOperation = 'soft-light';
    ctx.globalAlpha = 0.24;
    ctx.fillStyle = grainPat;
    ctx.fillRect(0, 0, tw, th);
    ctx.restore();
  }

  // Style-specific artistic color grading so all 4 options stand apart clearly
  if (style === 'style_b') {
    // Antique medieval parchment & sepia vellum glaze
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = 'rgba(232, 206, 160, 0.34)';
    ctx.fillRect(0, 0, tw, th);
    ctx.globalCompositeOperation = 'soft-light';
    ctx.fillStyle = 'rgba(182, 138, 76, 0.25)';
    ctx.fillRect(0, 0, tw, th);
    ctx.globalCompositeOperation = 'source-over';
  } else if (style === 'style_c') {
    // Classical Song-dynasty Blue-Green Shanshui mineral pigment (石綠／石青＋絹本)
    ctx.globalCompositeOperation = 'color';
    ctx.fillStyle = 'rgba(64, 136, 118, 0.22)';
    ctx.fillRect(0, 0, tw, th);
    ctx.globalCompositeOperation = 'soft-light';
    ctx.fillStyle = 'rgba(220, 210, 178, 0.28)';
    ctx.fillRect(0, 0, tw, th);
    ctx.globalCompositeOperation = 'source-over';
  } else if (style === 'style_d') {
    // Imperial war-room carved walnut/bronze diorama contrast boost
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = 'rgba(196, 168, 128, 0.28)';
    ctx.fillRect(0, 0, tw, th);
    ctx.globalCompositeOperation = 'overlay';
    ctx.fillStyle = 'rgba(148, 112, 68, 0.22)';
    ctx.fillRect(0, 0, tw, th);
    ctx.globalCompositeOperation = 'source-over';
  }

  // Subtle seasonal atmosphere tint (kept gentle so artwork stays crisp)
  if (season === 'winter') {
    ctx.fillStyle = 'rgba(214, 230, 244, 0.19)';
    ctx.fillRect(0, 0, tw, th);
  } else if (season === 'autumn') {
    ctx.globalCompositeOperation = 'soft-light';
    ctx.fillStyle = 'rgba(212, 146, 72, 0.18)';
    ctx.fillRect(0, 0, tw, th);
    ctx.globalCompositeOperation = 'source-over';
  } else if (season === 'summer') {
    ctx.globalCompositeOperation = 'soft-light';
    ctx.fillStyle = 'rgba(255, 242, 200, 0.08)';
    ctx.fillRect(0, 0, tw, th);
    ctx.globalCompositeOperation = 'source-over';
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(16, maxAniso);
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
  showResources: boolean,
  maxTexSize = 4096,
  maxAniso = 8
): THREE.CanvasTexture {
  const tw = Math.min(TEX_W, maxTexSize);
  const th = Math.round(tw * (9 / 16));
  const sc = tw / 2048;
  const canvas = document.createElement('canvas');
  canvas.width = tw;
  canvas.height = th;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, tw, th);

  const cols = state.mapCols;
  const rows = state.mapRows;
  const toCanvas = (col: number, row: number) => {
    const { u, v } = hexToUV(col, row, cols, rows);
    return { x: u * tw, y: v * th };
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

  const mxScale = 512 / tw;
  const myScale = 288 / th;

  for (const [factionId, tiles] of factionTiles.entries()) {
    const faction = state.factions[factionId];
    if (!faction) continue;

    mctx.clearRect(0, 0, 512, 288);
    mctx.filter = 'blur(3.0px)';
    mctx.fillStyle = faction.color;
    for (const t of tiles) {
      const p = toCanvas(t.col, t.row);
      mctx.beginPath();
      mctx.arc(p.x * mxScale, p.y * myScale, 3.6, 0, Math.PI * 2);
      mctx.fill();
    }
    mctx.filter = 'none';

    ctx.save();
    ctx.globalAlpha = 0.2;
    ctx.drawImage(maskCanvas, 0, 0, tw, th);

    ctx.globalAlpha = 0.42;
    ctx.shadowColor = faction.accentColor ?? faction.color;
    ctx.shadowBlur = 10 * sc;
    ctx.drawImage(maskCanvas, 0, 0, tw, th);
    ctx.restore();
  }

  // 2. Crisp double-bordered stone overland roads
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

  ctx.strokeStyle = 'rgba(34, 22, 12, 0.65)';
  ctx.lineWidth = 4.2 * sc;
  ctx.beginPath();
  for (const s of roadPairs) {
    ctx.moveTo(s.ax, s.ay);
    ctx.lineTo(s.bx, s.by);
  }
  ctx.stroke();

  ctx.strokeStyle = 'rgba(242, 214, 152, 0.92)';
  ctx.lineWidth = 1.9 * sc;
  ctx.beginPath();
  for (const s of roadPairs) {
    ctx.moveTo(s.ax, s.ay);
    ctx.lineTo(s.bx, s.by);
  }
  ctx.stroke();

  ctx.setLineDash([4 * sc, 5 * sc]);
  ctx.strokeStyle = 'rgba(130, 92, 42, 0.45)';
  ctx.lineWidth = 0.9 * sc;
  ctx.beginPath();
  for (const s of roadPairs) {
    ctx.moveTo(s.ax, s.ay);
    ctx.lineTo(s.bx, s.by);
  }
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();

  // 3. Crisp high-DPI wild regional specialty medallions
  if (showResources) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const tile of Object.values(state.tiles)) {
      if (!tile.resourceSpecialtyId || tile.cityId) continue;
      const spec = SPECIALTIES[tile.resourceSpecialtyId];
      if (!spec) continue;
      const p = toCanvas(tile.col, tile.row);

      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.65)';
      ctx.shadowBlur = 4 * sc;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 7.6 * sc, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(18, 13, 9, 0.92)';
      ctx.fill();
      ctx.restore();

      ctx.lineWidth = 1.5 * sc;
      ctx.strokeStyle = spec.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 7.6 * sc, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = spec.color;
      ctx.font = `bold ${Math.round(9.2 * sc)}px "Noto Serif TC", sans-serif`;
      ctx.fillText(spec.shortSymbol, p.x, p.y + 0.5 * sc);
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(16, maxAniso);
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

// Shared cached materials for fast high-craft 3D architectural miniatures
const sharedMatCache = new Map<string, THREE.MeshStandardMaterial>();
function getSharedMat(color: string, roughness = 0.72, metalness = 0.08, extra?: { transparent?: boolean; opacity?: number }): THREE.MeshStandardMaterial {
  const key = `${color}|${roughness}|${metalness}|${extra?.opacity ?? 1}`;
  let mat = sharedMatCache.get(key);
  if (!mat) {
    mat = new THREE.MeshStandardMaterial({
      color,
      roughness,
      metalness,
      ...(extra?.transparent ? { transparent: true, opacity: extra.opacity ?? 1 } : {}),
    });
    mat.userData.shared = true;
    sharedMatCache.set(key, mat);
  }
  return mat;
}

/**
 * Rich multi-part 3D architectural miniature models for all 9 domestic & cultural improvements.
 */
function createImprovementModel(
  improvement: HexTile['improvement'],
  culture: CultureId,
  factionColor: string
): THREE.Group | null {
  if (improvement === 'none') return null;
  const g = new THREE.Group();
  const s = 1.42;

  const stoneMat = getSharedMat('#d8cfb9', 0.78);
  const darkStoneMat = getSharedMat('#8b8374', 0.82);
  const woodMat = getSharedMat('#7a5230', 0.85);
  const roofRedMat = getSharedMat('#a8422d', 0.7);
  const roofBlueMat = getSharedMat('#2e5f87', 0.55, 0.12);
  const roofTileMat = getSharedMat('#5b4638', 0.75);
  const plasterMat = getSharedMat('#efe6cf', 0.82);
  const goldMat = getSharedMat('#e5b84f', 0.35, 0.58);
  const wheatMat = getSharedMat('#dbb54d', 0.85);
  const cropMat = getSharedMat('#5f9c42', 0.85);
  const earthMat = getSharedMat('#7a5e3c', 0.9);
  const grassMat = getSharedMat('#6c9e49', 0.88);
  const treeFoliageMat = getSharedMat('#3e7a3a', 0.86);
  const waterMat = getSharedMat('#2fa5c9', 0.18, 0.35, { transparent: true, opacity: 0.9 });
  const bannerMat = getSharedMat(factionColor, 0.48, 0.15);

  const addTree = (x: number, y: number, z: number, ts = 1) => {
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.04 * ts, 0.055 * ts, 0.24 * ts, 6), woodMat);
    trunk.position.set(x, y + 0.12 * ts, z);
    g.add(trunk);
    const crown = new THREE.Mesh(new THREE.ConeGeometry(0.18 * ts, 0.42 * ts, 7), treeFoliageMat);
    crown.position.set(x, y + 0.36 * ts, z);
    crown.castShadow = true;
    g.add(crown);
  };

  const addCottage = (x: number, z: number, cw: number, ch: number, cd: number, roofMat: THREE.Material, rotY = 0) => {
    const house = new THREE.Group();
    house.position.set(x, 0.09 * s, z);
    house.rotation.y = rotY;
    const wall = new THREE.Mesh(new THREE.BoxGeometry(cw, ch, cd), plasterMat);
    wall.position.y = ch / 2;
    wall.castShadow = true;
    wall.receiveShadow = true;
    house.add(wall);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.max(cw, cd) * 0.82, ch * 0.88, 4), roofMat);
    roof.rotation.y = Math.PI / 4;
    roof.position.y = ch + ch * 0.42;
    roof.castShadow = true;
    house.add(roof);
    const door = new THREE.Mesh(new THREE.BoxGeometry(cw * 0.24, ch * 0.48, 0.03), woodMat);
    door.position.set(0, ch * 0.24, cd * 0.5 + 0.01);
    house.add(door);
    g.add(house);
  };

  switch (improvement) {
    case 'farm': {
      // Terraced earth base + alternating golden wheat & green rice ridges + farmhouse + tree
      const base = new THREE.Mesh(new THREE.BoxGeometry(1.45 * s, 0.1 * s, 1.35 * s), earthMat);
      base.position.y = 0.05 * s;
      base.receiveShadow = true;
      g.add(base);
      for (let i = 0; i < 6; i++) {
        const zOff = (-0.52 + i * 0.175) * s;
        const furrow = new THREE.Mesh(
          new THREE.BoxGeometry(0.95 * s, 0.08 * s, 0.11 * s),
          i % 2 === 0 ? wheatMat : cropMat
        );
        furrow.position.set(-0.18 * s, 0.11 * s, zOff);
        furrow.receiveShadow = true;
        g.add(furrow);
      }
      addCottage(0.46 * s, -0.32 * s, 0.36 * s, 0.28 * s, 0.32 * s, roofRedMat, -0.2);
      const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.06 * s, 0.22 * s, 0.06 * s), darkStoneMat);
      chimney.position.set(0.54 * s, 0.48 * s, -0.38 * s);
      g.add(chimney);
      addTree(0.5 * s, 0.1 * s, 0.36 * s, 0.9 * s);
      break;
    }

    case 'pasture': {
      // Lush meadow pad ringed by timber fence + stable/yurt + hay bales + miniature horses
      const meadow = new THREE.Mesh(new THREE.CylinderGeometry(0.78 * s, 0.84 * s, 0.09 * s, 12), grassMat);
      meadow.position.y = 0.045 * s;
      meadow.receiveShadow = true;
      g.add(meadow);
      // Fence posts & rails around meadow
      for (let i = 0; i < 10; i++) {
        const ang = (i / 10) * Math.PI * 2;
        const px = Math.cos(ang) * 0.68 * s;
        const pz = Math.sin(ang) * 0.68 * s;
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.045 * s, 0.2 * s, 0.045 * s), woodMat);
        post.position.set(px, 0.16 * s, pz);
        g.add(post);
      }
      if (culture === 'mongol') {
        const yurt = new THREE.Mesh(new THREE.CylinderGeometry(0.26 * s, 0.28 * s, 0.24 * s, 12), plasterMat);
        yurt.position.set(-0.26 * s, 0.2 * s, -0.2 * s);
        yurt.castShadow = true;
        g.add(yurt);
        const dome = new THREE.Mesh(new THREE.ConeGeometry(0.29 * s, 0.18 * s, 12), bannerMat);
        dome.position.set(-0.26 * s, 0.4 * s, -0.2 * s);
        g.add(dome);
      } else {
        addCottage(-0.28 * s, -0.22 * s, 0.48 * s, 0.28 * s, 0.34 * s, woodMat, 0.35);
      }
      // Hay bales
      for (const [hx, hz] of [[0.34, -0.26], [0.46, -0.1]]) {
        const hay = new THREE.Mesh(new THREE.CylinderGeometry(0.08 * s, 0.08 * s, 0.16 * s, 8), wheatMat);
        hay.rotation.z = Math.PI / 2;
        hay.position.set(hx * s, 0.15 * s, hz * s);
        g.add(hay);
      }
      // Miniature horses
      for (const [mx, mz, col] of [[0.1, 0.3, '#5c3c24'], [0.36, 0.26, '#e8dfd1'], [-0.14, 0.36, '#875732']] as const) {
        const horse = new THREE.Mesh(new THREE.BoxGeometry(0.16 * s, 0.1 * s, 0.07 * s), getSharedMat(col, 0.8));
        horse.position.set(mx * s, 0.16 * s, mz * s);
        horse.rotation.y = mx * 3.1;
        g.add(horse);
      }
      break;
    }

    case 'village': {
      // Cobblestone plaza + central well + shade tree + 3 varied medieval cottages
      const plaza = new THREE.Mesh(new THREE.CylinderGeometry(0.84 * s, 0.9 * s, 0.1 * s, 10), darkStoneMat);
      plaza.position.y = 0.05 * s;
      plaza.receiveShadow = true;
      g.add(plaza);
      const well = new THREE.Mesh(new THREE.CylinderGeometry(0.13 * s, 0.15 * s, 0.16 * s, 8), stoneMat);
      well.position.set(0, 0.16 * s, 0);
      g.add(well);
      const wellWater = new THREE.Mesh(new THREE.CircleGeometry(0.1 * s, 8), waterMat);
      wellWater.rotation.x = -Math.PI / 2;
      wellWater.position.set(0, 0.245 * s, 0);
      g.add(wellWater);
      addCottage(-0.42 * s, -0.26 * s, 0.38 * s, 0.28 * s, 0.32 * s, roofRedMat, 0.35);
      addCottage(0.42 * s, -0.2 * s, 0.34 * s, 0.34 * s, 0.34 * s, roofTileMat, -0.5);
      addCottage(0.05 * s, 0.44 * s, 0.42 * s, 0.26 * s, 0.3 * s, roofRedMat, 0.08);
      addTree(-0.36 * s, 0.09 * s, 0.32 * s, 0.85 * s);
      break;
    }

    case 'market': {
      // Paved bazaar square + central stone pavilion + 4 colorful merchant awning stalls + flag
      const base = new THREE.Mesh(new THREE.BoxGeometry(1.48 * s, 0.1 * s, 1.48 * s), stoneMat);
      base.position.y = 0.05 * s;
      base.receiveShadow = true;
      g.add(base);
      const pavilion = new THREE.Mesh(new THREE.BoxGeometry(0.48 * s, 0.36 * s, 0.48 * s), plasterMat);
      pavilion.position.y = 0.28 * s;
      pavilion.castShadow = true;
      g.add(pavilion);
      const pavRoof = new THREE.Mesh(new THREE.ConeGeometry(0.44 * s, 0.3 * s, 4), goldMat);
      pavRoof.rotation.y = Math.PI / 4;
      pavRoof.position.y = 0.61 * s;
      pavRoof.castShadow = true;
      g.add(pavRoof);
      const stalls: Array<[number, number, string]> = [
        [-0.45, -0.42, '#c0392b'],
        [0.45, -0.42, '#2980b9'],
        [-0.45, 0.42, '#d4a017'],
        [0.45, 0.42, '#27ae60'],
      ];
      for (const [sx, sz, scol] of stalls) {
        const table = new THREE.Mesh(new THREE.BoxGeometry(0.32 * s, 0.12 * s, 0.24 * s), woodMat);
        table.position.set(sx * s, 0.16 * s, sz * s);
        g.add(table);
        const awning = new THREE.Mesh(new THREE.BoxGeometry(0.38 * s, 0.06 * s, 0.3 * s), getSharedMat(scol, 0.68));
        awning.position.set(sx * s, 0.33 * s, sz * s);
        awning.rotation.x = sz < 0 ? 0.18 : -0.18;
        awning.castShadow = true;
        g.add(awning);
      }
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.02 * s, 0.02 * s, 0.95 * s, 5), woodMat);
      pole.position.set(0.56 * s, 0.56 * s, 0);
      g.add(pole);
      const flag = new THREE.Mesh(new THREE.BoxGeometry(0.28 * s, 0.16 * s, 0.025 * s), bannerMat);
      flag.position.set(0.7 * s, 0.92 * s, 0);
      g.add(flag);
      break;
    }

    case 'academy': {
      // Elevated marble podium + grand pillared hall + glazed indigo roof + twin wings + dome spire
      const podium = new THREE.Mesh(new THREE.BoxGeometry(1.5 * s, 0.16 * s, 1.32 * s), stoneMat);
      podium.position.y = 0.08 * s;
      podium.receiveShadow = true;
      g.add(podium);
      const hall = new THREE.Mesh(new THREE.BoxGeometry(0.84 * s, 0.5 * s, 0.7 * s), plasterMat);
      hall.position.y = 0.41 * s;
      hall.castShadow = true;
      g.add(hall);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(0.78 * s, 0.38 * s, 4), roofBlueMat);
      roof.rotation.y = Math.PI / 4;
      roof.position.y = 0.85 * s;
      roof.castShadow = true;
      g.add(roof);
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.22 * s, 10, 8), goldMat);
      dome.position.y = 1.02 * s;
      g.add(dome);
      for (const ox of [-0.52, 0.52]) {
        const wing = new THREE.Mesh(new THREE.BoxGeometry(0.32 * s, 0.34 * s, 0.48 * s), plasterMat);
        wing.position.set(ox * s, 0.33 * s, 0.14 * s);
        wing.castShadow = true;
        g.add(wing);
        const wRoof = new THREE.Mesh(new THREE.ConeGeometry(0.34 * s, 0.22 * s, 4), roofBlueMat);
        wRoof.rotation.y = Math.PI / 4;
        wRoof.position.set(ox * s, 0.61 * s, 0.14 * s);
        g.add(wRoof);
      }
      break;
    }

    case 'caravanserai': {
      // Fortified golden sandstone courtyard inn with 4 corner turrets & oasis fountain
      const sandMat = getSharedMat('#dfc085', 0.74);
      const base = new THREE.Mesh(new THREE.BoxGeometry(1.56 * s, 0.12 * s, 1.56 * s), sandMat);
      base.position.y = 0.06 * s;
      base.receiveShadow = true;
      g.add(base);
      const wallH = 0.42 * s;
      for (const [wx, wz, ww, wd] of [
        [0, -0.64, 1.38, 0.16],
        [0, 0.64, 1.38, 0.16],
        [-0.64, 0, 0.16, 1.38],
        [0.64, 0, 0.16, 1.38],
      ]) {
        const w = new THREE.Mesh(new THREE.BoxGeometry(ww * s, wallH, wd * s), sandMat);
        w.position.set(wx * s, 0.12 * s + wallH / 2, wz * s);
        w.castShadow = true;
        g.add(w);
      }
      // Corner domed turrets
      for (const [tx, tz] of [[-0.68, -0.68], [0.68, -0.68], [-0.68, 0.68], [0.68, 0.68]]) {
        const turret = new THREE.Mesh(new THREE.CylinderGeometry(0.18 * s, 0.2 * s, 0.62 * s, 8), sandMat);
        turret.position.set(tx * s, 0.4 * s, tz * s);
        turret.castShadow = true;
        g.add(turret);
        const cap = new THREE.Mesh(new THREE.SphereGeometry(0.19 * s, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.6), getSharedMat('#1f8a75', 0.35, 0.2));
        cap.position.set(tx * s, 0.7 * s, tz * s);
        g.add(cap);
      }
      // Grand arched iwan gate
      const iwan = new THREE.Mesh(new THREE.BoxGeometry(0.54 * s, 0.68 * s, 0.22 * s), getSharedMat('#c9994a', 0.62));
      iwan.position.set(0, 0.46 * s, 0.68 * s);
      iwan.castShadow = true;
      g.add(iwan);
      // Courtyard oasis fountain
      const pool = new THREE.Mesh(new THREE.CylinderGeometry(0.32 * s, 0.34 * s, 0.08 * s, 12), waterMat);
      pool.position.y = 0.14 * s;
      g.add(pool);
      break;
    }

    case 'irrigation_canal': {
      // Lush terraced banks + turquoise stone canal + arched stone bridge + wooden waterwheel
      const bank = new THREE.Mesh(new THREE.BoxGeometry(1.56 * s, 0.14 * s, 1.38 * s), cropMat);
      bank.position.y = 0.07 * s;
      bank.receiveShadow = true;
      g.add(bank);
      const canal = new THREE.Mesh(new THREE.BoxGeometry(1.6 * s, 0.08 * s, 0.48 * s), waterMat);
      canal.position.y = 0.14 * s;
      g.add(canal);
      for (const sz of [-0.27, 0.27]) {
        const curb = new THREE.Mesh(new THREE.BoxGeometry(1.6 * s, 0.1 * s, 0.07 * s), stoneMat);
        curb.position.set(0, 0.16 * s, sz * s);
        g.add(curb);
      }
      // Curved stone arch bridge
      const bridge = new THREE.Mesh(new THREE.CylinderGeometry(0.34 * s, 0.34 * s, 0.34 * s, 10, 1, false, 0, Math.PI), stoneMat);
      bridge.rotation.z = Math.PI / 2;
      bridge.rotation.y = Math.PI / 2;
      bridge.position.set(-0.18 * s, 0.1 * s, 0);
      bridge.castShadow = true;
      g.add(bridge);
      // Wooden waterwheel
      const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.24 * s, 0.04 * s, 6, 12), woodMat);
      wheel.position.set(0.46 * s, 0.32 * s, 0.28 * s);
      wheel.castShadow = true;
      g.add(wheel);
      addTree(-0.56 * s, 0.14 * s, -0.46 * s, 0.85 * s);
      addTree(0.56 * s, 0.14 * s, -0.46 * s, 0.78 * s);
      break;
    }

    case 'horse_breeding': {
      // Grand royal paddock + twin crimson-gold stables + arched banner gate + royal horses
      const paddock = new THREE.Mesh(new THREE.CylinderGeometry(0.86 * s, 0.92 * s, 0.1 * s, 14), wheatMat);
      paddock.position.y = 0.05 * s;
      paddock.receiveShadow = true;
      g.add(paddock);
      for (const ox of [-0.42, 0.42]) {
        const stable = new THREE.Mesh(new THREE.BoxGeometry(0.44 * s, 0.34 * s, 0.72 * s), getSharedMat('#963228', 0.65));
        stable.position.set(ox * s, 0.26 * s, -0.18 * s);
        stable.castShadow = true;
        g.add(stable);
        const roof = new THREE.Mesh(new THREE.ConeGeometry(0.48 * s, 0.26 * s, 4), goldMat);
        roof.rotation.y = Math.PI / 4;
        roof.position.set(ox * s, 0.56 * s, -0.18 * s);
        roof.castShadow = true;
        g.add(roof);
      }
      // Entrance gate posts + banner
      for (const gx of [-0.24, 0.24]) {
        const p = new THREE.Mesh(new THREE.BoxGeometry(0.08 * s, 0.54 * s, 0.08 * s), goldMat);
        p.position.set(gx * s, 0.34 * s, 0.56 * s);
        g.add(p);
      }
      const beam = new THREE.Mesh(new THREE.BoxGeometry(0.64 * s, 0.09 * s, 0.1 * s), bannerMat);
      beam.position.set(0, 0.58 * s, 0.56 * s);
      g.add(beam);
      for (const [hx, hz, col] of [[0, 0.18, '#f0e7d8'], [-0.12, -0.05, '#59331b'], [0.14, 0.02, '#c89b52']] as const) {
        const horse = new THREE.Mesh(new THREE.BoxGeometry(0.18 * s, 0.12 * s, 0.08 * s), getSharedMat(col, 0.7));
        horse.position.set(hx * s, 0.16 * s, hz * s);
        g.add(horse);
      }
      break;
    }

    case 'citadel': {
      // Imposing ashlar stone fortress + 4 corner round bastion towers + central keep + faction flag
      const base = new THREE.Mesh(new THREE.BoxGeometry(1.52 * s, 0.18 * s, 1.52 * s), darkStoneMat);
      base.position.y = 0.09 * s;
      base.receiveShadow = true;
      g.add(base);
      const curtain = new THREE.Mesh(new THREE.BoxGeometry(1.22 * s, 0.44 * s, 1.22 * s), stoneMat);
      curtain.position.y = 0.38 * s;
      curtain.castShadow = true;
      g.add(curtain);
      for (const [tx, tz] of [[-0.64, -0.64], [0.64, -0.64], [-0.64, 0.64], [0.64, 0.64]]) {
        const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.2 * s, 0.24 * s, 0.88 * s, 10), stoneMat);
        tower.position.set(tx * s, 0.58 * s, tz * s);
        tower.castShadow = true;
        g.add(tower);
        const roof = new THREE.Mesh(new THREE.ConeGeometry(0.26 * s, 0.38 * s, 10), roofTileMat);
        roof.position.set(tx * s, 1.18 * s, tz * s);
        g.add(roof);
      }
      const keep = new THREE.Mesh(new THREE.BoxGeometry(0.6 * s, 0.96 * s, 0.6 * s), darkStoneMat);
      keep.position.y = 0.82 * s;
      keep.castShadow = true;
      g.add(keep);
      const keepRoof = new THREE.Mesh(new THREE.ConeGeometry(0.5 * s, 0.42 * s, 4), bannerMat);
      keepRoof.rotation.y = Math.PI / 4;
      keepRoof.position.y = 1.5 * s;
      g.add(keepRoof);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.02 * s, 0.02 * s, 0.55 * s, 5), woodMat);
      pole.position.set(0, 1.88 * s, 0);
      g.add(pole);
      const flag = new THREE.Mesh(new THREE.BoxGeometry(0.32 * s, 0.18 * s, 0.025 * s), bannerMat);
      flag.position.set(0.16 * s, 2.04 * s, 0);
      g.add(flag);
      break;
    }

    default:
      return null;
  }

  return g;
}

/**
 * Sculpted multi-part 3D miniature models for Work Corps (工作隊), cavalry,
 * infantry squads, war elephants, siege trebuchets, and ocean warships.
 */
function createUnitModel(
  unitType: Unit['type'],
  factionColor: string,
  accentColor: string
): THREE.Group {
  const g = new THREE.Group();
  const woodMat = getSharedMat('#7a502c', 0.85);
  const darkWoodMat = getSharedMat('#4a2f1a', 0.88);
  const stoneMat = getSharedMat('#d8cfb9', 0.78);
  const ironMat = getSharedMat('#6b727a', 0.42, 0.55);
  const skinMat = getSharedMat('#e2b890', 0.8);
  const creamMat = getSharedMat('#f2e8cf', 0.82);
  const goldMat = getSharedMat('#e6b852', 0.35, 0.62);
  const factionMat = getSharedMat(factionColor, 0.45, 0.18);
  const accentMat = getSharedMat(accentColor, 0.45, 0.25);

  // Sleek low-profile gold-trimmed plinth base (replaces the chunky puck!)
  const plinth = new THREE.Mesh(
    new THREE.CylinderGeometry(0.76, 0.85, 0.14, 20),
    getSharedMat('#2c241b', 0.72, 0.15)
  );
  plinth.position.y = 0.07;
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  g.add(plinth);

  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(0.78, 0.045, 6, 22),
    accentMat
  );
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.12;
  g.add(rim);

  const addWheel = (x: number, y: number, z: number, r = 0.2) => {
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(r, 0.036, 6, 12), darkWoodMat);
    wheel.rotation.y = Math.PI / 2;
    wheel.position.set(x, y, z);
    wheel.castShadow = true;
    g.add(wheel);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.28, r * 0.28, 0.06, 6), goldMat);
    hub.rotation.z = Math.PI / 2;
    hub.position.set(x, y, z);
    g.add(hub);
  };

  const addBanner = (x: number, z: number, h = 1.45) => {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.028, h, 5), darkWoodMat);
    pole.position.set(x, 0.14 + h / 2, z);
    pole.castShadow = true;
    g.add(pole);
    const flag = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.24, 0.03), factionMat);
    flag.position.set(x + 0.21, 0.14 + h - 0.16, z);
    flag.castShadow = true;
    g.add(flag);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.14, 5), goldMat);
    tip.position.set(x, 0.14 + h + 0.06, z);
    g.add(tip);
  };

  const addSoldier = (x: number, z: number, helmColor = '#6b727a', hasShield = false, spear = false) => {
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.44, 7), factionMat);
    body.position.set(x, 0.36, z);
    body.castShadow = true;
    g.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.095, 8, 7), skinMat);
    head.position.set(x, 0.65, z);
    g.add(head);
    const helm = new THREE.Mesh(new THREE.ConeGeometry(0.115, 0.14, 7), getSharedMat(helmColor, 0.45, 0.45));
    helm.position.set(x, 0.74, z);
    g.add(helm);
    if (hasShield) {
      const sh = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.28, 0.04), accentMat);
      sh.position.set(x + 0.12, 0.4, z + 0.1);
      g.add(sh);
    }
    if (spear) {
      const sp = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.02, 0.92, 5), darkWoodMat);
      sp.position.set(x - 0.12, 0.58, z + 0.05);
      sp.rotation.z = 0.08;
      g.add(sp);
      const blade = new THREE.Mesh(new THREE.ConeGeometry(0.036, 0.14, 4), ironMat);
      blade.position.set(x - 0.16, 1.06, z + 0.05);
      g.add(blade);
    }
  };

  if (unitType === 'worker') {
    // Work Corps (工作隊): timber supply cart + 2 spoked wheels + logs & cut stones + artisan w/ mallet + pennant
    const bed = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.1, 0.72), woodMat);
    bed.position.set(-0.14, 0.34, 0);
    bed.castShadow = true;
    g.add(bed);
    for (const [sx, sz, sw, sd] of [
      [-0.4, 0, 0.05, 0.72],
      [0.12, 0, 0.05, 0.72],
      [-0.14, -0.34, 0.56, 0.05],
    ]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(sw, 0.16, sd), darkWoodMat);
      rail.position.set(sx, 0.45, sz);
      g.add(rail);
    }
    addWheel(-0.46, 0.3, 0, 0.21);
    addWheel(0.18, 0.3, 0, 0.21);
    // Pull shafts
    for (const px of [-0.3, 0.02]) {
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.44, 5), darkWoodMat);
      shaft.rotation.x = Math.PI / 2;
      shaft.position.set(px, 0.34, 0.52);
      g.add(shaft);
    }
    // Stacked timber logs in cart bed
    for (const [lx, ly] of [[-0.28, 0.46], [-0.14, 0.46], [-0.21, 0.56]]) {
      const log = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.54, 7), getSharedMat('#9c6a3e', 0.85));
      log.rotation.x = Math.PI / 2;
      log.position.set(lx, ly, -0.04);
      log.castShadow = true;
      g.add(log);
    }
    // Cut masonry stone block
    const block = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.18, 0.22), stoneMat);
    block.position.set(0.0, 0.48, -0.14);
    block.castShadow = true;
    g.add(block);

    // Artisan builder figure standing beside cart with conical straw hat & raised mallet
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 0.48, 8), factionMat);
    body.position.set(0.42, 0.38, 0.12);
    body.castShadow = true;
    g.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.105, 8, 7), skinMat);
    head.position.set(0.42, 0.7, 0.12);
    g.add(head);
    const hat = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.14, 10), getSharedMat('#e0c078', 0.82));
    hat.position.set(0.42, 0.81, 0.12);
    hat.castShadow = true;
    g.add(hat);
    // Raised mallet/pickaxe
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.022, 0.5, 5), darkWoodMat);
    handle.position.set(0.58, 0.66, 0.26);
    handle.rotation.z = -0.38;
    handle.rotation.x = 0.28;
    g.add(handle);
    const malletHead = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.09, 0.09), ironMat);
    malletHead.position.set(0.66, 0.86, 0.32);
    malletHead.rotation.z = -0.38;
    g.add(malletHead);

    addBanner(-0.46, -0.4, 1.38);
    return g;
  }

  if (
    unitType === 'scout' ||
    unitType === 'mongol_light_cav' ||
    unitType === 'mongol_horse_archer' ||
    unitType === 'kheshig_guard' ||
    unitType === 'islamic_mamluk' ||
    unitType === 'european_knight' ||
    unitType === 'desert_camel'
  ) {
    // Sculpted steed / camel + armored rider + lance/bow + fluttering banner
    const horseColor =
      unitType === 'desert_camel' ? '#c8a165' : unitType === 'european_knight' ? '#e8e0d2' : '#6e472b';
    const hMat = getSharedMat(horseColor, 0.78);
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.26, 0.68), hMat);
    torso.position.set(0.05, 0.46, 0);
    torso.castShadow = true;
    g.add(torso);
    for (const [lx, lz] of [[-0.06, 0.24], [0.16, 0.24], [-0.06, -0.24], [0.16, -0.24]]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.032, 0.3, 6), hMat);
      leg.position.set(lx, 0.26, lz);
      g.add(leg);
    }
    const neck = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.32, 0.16), hMat);
    neck.position.set(0.05, 0.66, 0.3);
    neck.rotation.x = 0.45;
    g.add(neck);
    const hHead = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.13, 0.26), hMat);
    hHead.position.set(0.05, 0.8, 0.42);
    g.add(hHead);
    // Rider
    const rBody = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.15, 0.42, 8), factionMat);
    rBody.position.set(0.05, 0.78, -0.02);
    rBody.castShadow = true;
    g.add(rBody);
    const rHead = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 7), skinMat);
    rHead.position.set(0.05, 1.04, -0.02);
    g.add(rHead);
    const rHelm = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.16, 8), ironMat);
    rHelm.position.set(0.05, 1.15, -0.02);
    g.add(rHelm);
    if (unitType === 'mongol_horse_archer') {
      const bow = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.02, 5, 10, Math.PI * 1.1), darkWoodMat);
      bow.rotation.y = Math.PI / 2;
      bow.position.set(0.22, 0.86, 0.14);
      g.add(bow);
    } else {
      const lance = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.024, 1.25, 5), darkWoodMat);
      lance.rotation.x = 0.65;
      lance.position.set(0.24, 0.86, 0.26);
      g.add(lance);
    }
    addBanner(-0.34, -0.26, 1.48);
    return g;
  }

  if (unitType === 'indian_war_elephant') {
    const eleMat = getSharedMat('#6b6e75', 0.82);
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.52, 0.86), eleMat);
    body.position.set(0, 0.56, 0);
    body.castShadow = true;
    g.add(body);
    for (const [lx, lz] of [[-0.2, 0.28], [0.2, 0.28], [-0.2, -0.28], [0.2, -0.28]]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.095, 0.34, 7), eleMat);
      leg.position.set(lx, 0.28, lz);
      g.add(leg);
    }
    const eHead = new THREE.Mesh(new THREE.SphereGeometry(0.26, 9, 8), eleMat);
    eHead.position.set(0, 0.72, 0.44);
    eHead.castShadow = true;
    g.add(eHead);
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.04, 0.42, 6), eleMat);
    trunk.rotation.x = 0.42;
    trunk.position.set(0, 0.5, 0.66);
    g.add(trunk);
    for (const tx of [-0.14, 0.14]) {
      const tusk = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.32, 6), creamMat);
      tusk.rotation.x = Math.PI * 0.42;
      tusk.position.set(tx, 0.6, 0.66);
      g.add(tusk);
    }
    const blanket = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.26, 0.62), factionMat);
    blanket.position.set(0, 0.64, -0.02);
    g.add(blanket);
    const howdah = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.34, 0.46), goldMat);
    howdah.position.set(0, 0.98, -0.04);
    howdah.castShadow = true;
    g.add(howdah);
    addBanner(-0.24, -0.26, 1.56);
    return g;
  }

  if (unitType === 'siege_trebuchet' || unitType === 'fire_bomb_squad') {
    const baseFrame = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.12, 0.86), woodMat);
    baseFrame.position.y = 0.3;
    baseFrame.castShadow = true;
    g.add(baseFrame);
    addWheel(-0.38, 0.26, 0.26, 0.17);
    addWheel(0.38, 0.26, 0.26, 0.17);
    addWheel(-0.38, 0.26, -0.26, 0.17);
    addWheel(0.38, 0.26, -0.26, 0.17);
    for (const ax of [-0.26, 0.26]) {
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.78, 0.08), darkWoodMat);
      strut.position.set(ax, 0.7, 0);
      strut.castShadow = true;
      g.add(strut);
    }
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 1.15), darkWoodMat);
    arm.position.set(0, 0.98, 0.02);
    arm.rotation.x = -0.35;
    arm.castShadow = true;
    g.add(arm);
    const cw = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.26, 0.26), stoneMat);
    cw.position.set(0, 0.72, 0.42);
    g.add(cw);
    addBanner(-0.36, -0.34, 1.38);
    return g;
  }

  if (unitType === 'warship') {
    const hull = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.28, 1.24), woodMat);
    hull.position.set(0, 0.3, 0);
    hull.castShadow = true;
    g.add(hull);
    const prow = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.42, 4), darkWoodMat);
    prow.rotation.x = Math.PI / 2;
    prow.rotation.z = Math.PI / 4;
    prow.position.set(0, 0.32, 0.74);
    g.add(prow);
    const stern = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.32, 0.38), factionMat);
    stern.position.set(0, 0.54, -0.42);
    g.add(stern);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 1.25, 6), darkWoodMat);
    mast.position.set(0, 0.98, 0.06);
    g.add(mast);
    const sail = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.62, 0.06), creamMat);
    sail.position.set(0, 1.06, 0.14);
    sail.castShadow = true;
    g.add(sail);
    const emblem = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.28, 0.075), factionMat);
    emblem.position.set(0, 1.06, 0.14);
    g.add(emblem);
    return g;
  }

  // Infantry formation: 3 armored soldiers + shields/spears + tall central banner
  addSoldier(-0.28, 0.16, '#7a828a', true, true);
  addSoldier(0.28, 0.16, '#7a828a', true, true);
  addSoldier(0, -0.2, '#b08b43', false, true);
  addBanner(0.02, -0.34, 1.52);
  return g;
}

/**
 * Sculpted Silk Road covered merchant wagon with 4 wheels, cargo, and lead pack animal.
 */
function createCaravanModel(factionColor: string): THREE.Group {
  const g = new THREE.Group();
  const woodMat = getSharedMat('#7a502c', 0.85);
  const darkWoodMat = getSharedMat('#4a2f1a', 0.88);
  const canvasMat = getSharedMat('#f5ecd2', 0.8);
  const goldMat = getSharedMat('#e5b84f', 0.35, 0.55);
  const factionMat = getSharedMat(factionColor, 0.45, 0.18);

  const bed = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.16, 0.98), woodMat);
  bed.position.set(0, 0.34, -0.14);
  bed.castShadow = true;
  g.add(bed);

  const canopy = new THREE.Mesh(
    new THREE.CylinderGeometry(0.36, 0.36, 0.94, 10, 1, false, 0, Math.PI),
    canvasMat
  );
  canopy.rotation.z = Math.PI / 2;
  canopy.rotation.y = Math.PI / 2;
  canopy.position.set(0, 0.44, -0.14);
  canopy.castShadow = true;
  g.add(canopy);

  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.08, 0.16), factionMat);
  stripe.position.set(0, 0.72, -0.14);
  g.add(stripe);

  for (const [wx, wz] of [[-0.38, 0.18], [0.38, 0.18], [-0.38, -0.44], [0.38, -0.44]]) {
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.036, 6, 12), darkWoodMat);
    wheel.rotation.y = Math.PI / 2;
    wheel.position.set(wx, 0.22, wz);
    g.add(wheel);
  }

  // Lead pack camel/horse pulling the wagon
  const camelMat = getSharedMat('#c8a165', 0.8);
  const cBody = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.22, 0.48), camelMat);
  cBody.position.set(0, 0.38, 0.62);
  cBody.castShadow = true;
  g.add(cBody);
  const cHead = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.16, 0.18), camelMat);
  cHead.position.set(0, 0.56, 0.86);
  g.add(cHead);
  const pack = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.14, 0.22), goldMat);
  pack.position.set(0, 0.5, 0.58);
  g.add(pack);

  return g;
}

function createCityModel(culture: CultureId, factionColor: string, cityScale: number): THREE.Group {
  const group = new THREE.Group();
  const s = 0.95 + cityScale * 0.16;
  const accentMat = new THREE.MeshStandardMaterial({ color: factionColor, roughness: 0.45, metalness: 0.2 });
  const stoneMat = new THREE.MeshStandardMaterial({ color: '#d8ceb8', roughness: 0.75 });
  const wallMat = new THREE.MeshStandardMaterial({ color: '#aca28e', roughness: 0.82 });
  const roofDarkMat = new THREE.MeshStandardMaterial({ color: '#473428', roughness: 0.7 });
  const goldMat = new THREE.MeshStandardMaterial({ color: '#e6b852', roughness: 0.35, metalness: 0.58 });

  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(1.32 * s, 1.52 * s, 0.35 * s, 12),
    stoneMat
  );
  base.position.y = 0.17 * s;
  base.castShadow = true;
  base.receiveShadow = true;
  group.add(base);

  // Outer defensive watchtowers for larger cities (scale >= 3)
  if (cityScale >= 3) {
    for (const [tx, tz] of [[-0.95, -0.82], [0.95, -0.82], [-0.95, 0.82], [0.95, 0.82]]) {
      const tw = new THREE.Mesh(new THREE.CylinderGeometry(0.16 * s, 0.19 * s, 0.65 * s, 8), wallMat);
      tw.position.set(tx * s, 0.52 * s, tz * s);
      tw.castShadow = true;
      group.add(tw);
      const tr = new THREE.Mesh(new THREE.ConeGeometry(0.2 * s, 0.28 * s, 8), accentMat);
      tr.position.set(tx * s, 0.96 * s, tz * s);
      group.add(tr);
    }
  }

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
  } else if (culture === 'north_chinese') {
    // 華北：灰磚城牆＋重簷城門樓（灰磚牆身、深灰瓦頂）
    const wall = new THREE.Mesh(new THREE.BoxGeometry(1.55 * s, 0.52 * s, 1.45 * s), stoneMat);
    wall.position.y = 0.55 * s;
    wall.castShadow = true;
    group.add(wall);

    const roof1 = new THREE.Mesh(new THREE.ConeGeometry(1.22 * s, 0.42 * s, 4), roofDarkMat);
    roof1.rotation.y = Math.PI / 4;
    roof1.position.y = 1.0 * s;
    roof1.castShadow = true;
    group.add(roof1);

    const tier2 = new THREE.Mesh(new THREE.BoxGeometry(0.72 * s, 0.48 * s, 0.72 * s), new THREE.MeshStandardMaterial({ color: '#6e6a63', roughness: 0.75 }));
    tier2.position.y = 1.25 * s;
    group.add(tier2);

    const roof2 = new THREE.Mesh(new THREE.ConeGeometry(0.78 * s, 0.4 * s, 4), roofDarkMat);
    roof2.rotation.y = Math.PI / 4;
    roof2.position.y = 1.66 * s;
    roof2.castShadow = true;
    group.add(roof2);
  } else if (culture === 'south_chinese') {
    // 華南：白牆黛瓦水鄉（白牆主體、黛瓦重簷、石拱橋）
    const wallMat = new THREE.MeshStandardMaterial({ color: '#efe9dc', roughness: 0.7 });
    const hall = new THREE.Mesh(new THREE.BoxGeometry(1.35 * s, 0.5 * s, 1.25 * s), wallMat);
    hall.position.y = 0.52 * s;
    hall.castShadow = true;
    group.add(hall);

    const roof1 = new THREE.Mesh(new THREE.ConeGeometry(1.05 * s, 0.36 * s, 4), roofDarkMat);
    roof1.rotation.y = Math.PI / 4;
    roof1.position.y = 0.92 * s;
    roof1.castShadow = true;
    group.add(roof1);

    const pavilion = new THREE.Mesh(new THREE.BoxGeometry(0.55 * s, 0.4 * s, 0.55 * s), wallMat);
    pavilion.position.set(0.45 * s, 1.28 * s, 0.4 * s);
    group.add(pavilion);

    const roof2 = new THREE.Mesh(new THREE.ConeGeometry(0.5 * s, 0.32 * s, 4), goldMat);
    roof2.rotation.y = Math.PI / 4;
    roof2.position.set(0.45 * s, 1.62 * s, 0.4 * s);
    roof2.castShadow = true;
    group.add(roof2);

    // 石拱橋：半圓拱橫跨門前水道
    const bridge = new THREE.Mesh(new THREE.TorusGeometry(0.42 * s, 0.09 * s, 8, 12, Math.PI), stoneMat);
    bridge.position.set(-0.5 * s, 0.32 * s, 0.68 * s);
    bridge.castShadow = true;
    group.add(bridge);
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
  } else if (culture === 'indian') {
    // 紅砂岩神廟：紅砂岩基座＋階梯式神廟高塔＋小圓頂
    const sandstoneMat = new THREE.MeshStandardMaterial({ color: '#b65a3c', roughness: 0.7 });
    const hall = new THREE.Mesh(new THREE.BoxGeometry(1.35 * s, 0.5 * s, 1.35 * s), sandstoneMat);
    hall.position.y = 0.52 * s;
    hall.castShadow = true;
    group.add(hall);

    // 階梯式高塔（三層遞減）
    const tierSizes = [0.95, 0.68, 0.44];
    tierSizes.forEach((w, i) => {
      const tier = new THREE.Mesh(new THREE.BoxGeometry(w * s, 0.34 * s, w * s), sandstoneMat);
      tier.position.y = (0.94 + i * 0.34) * s;
      tier.castShadow = true;
      group.add(tier);
    });
    const finial = new THREE.Mesh(new THREE.ConeGeometry(0.16 * s, 0.4 * s, 4), goldMat);
    finial.rotation.y = Math.PI / 4;
    finial.position.y = 2.1 * s;
    group.add(finial);

    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(0.3 * s, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55),
      new THREE.MeshStandardMaterial({ color: '#e6b852', roughness: 0.4, metalness: 0.4 })
    );
    dome.position.set(0.55 * s, 0.78 * s, 0.45 * s);
    dome.castShadow = true;
    group.add(dome);
  } else if (culture === 'japanese') {
    // 五重塔：三層遞減塔身＋翹角屋簷（四角錐屋頂）
    const vermilionMat = new THREE.MeshStandardMaterial({ color: '#9f3327', roughness: 0.6 });
    const tierWidths = [1.15, 0.85, 0.58];
    tierWidths.forEach((w, i) => {
      const body = new THREE.Mesh(new THREE.BoxGeometry(w * s, 0.34 * s, w * s), vermilionMat);
      body.position.y = (0.55 + i * 0.52) * s;
      body.castShadow = true;
      group.add(body);
      const roof = new THREE.Mesh(new THREE.ConeGeometry((w + 0.28) * s, 0.26 * s, 4), roofDarkMat);
      roof.rotation.y = Math.PI / 4;
      roof.position.y = (0.85 + i * 0.52) * s;
      roof.castShadow = true;
      group.add(roof);
    });
    const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.05 * s, 0.05 * s, 0.3 * s, 6), goldMat);
    spire.position.y = 2.2 * s;
    group.add(spire);
  } else if (culture === 'southeast') {
    // 蓮花塔／佛塔：石基座＋蓮花圓頂＋高尖塔
    const hall = new THREE.Mesh(new THREE.BoxGeometry(1.3 * s, 0.5 * s, 1.3 * s), stoneMat);
    hall.position.y = 0.52 * s;
    hall.castShadow = true;
    group.add(hall);

    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(0.55 * s, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.6),
      new THREE.MeshStandardMaterial({ color: '#c9a24b', roughness: 0.5, metalness: 0.3 })
    );
    dome.position.y = 0.78 * s;
    dome.castShadow = true;
    group.add(dome);

    const spire = new THREE.Mesh(new THREE.ConeGeometry(0.14 * s, 0.75 * s, 8), goldMat);
    spire.position.y = 1.65 * s;
    group.add(spire);

    for (const [ox, oz] of [[-0.62, 0.55], [0.62, 0.55]]) {
      const hut = new THREE.Mesh(new THREE.BoxGeometry(0.42 * s, 0.3 * s, 0.42 * s), wallMat);
      hut.position.set(ox * s, 0.42 * s, oz * s);
      group.add(hut);
      const hutRoof = new THREE.Mesh(new THREE.ConeGeometry(0.36 * s, 0.26 * s, 4), roofDarkMat);
      hutRoof.rotation.y = Math.PI / 4;
      hutRoof.position.set(ox * s, 0.7 * s, oz * s);
      group.add(hutRoof);
    }
  } else if (culture === 'west_european') {
    // 哥德式教堂：高聳尖塔＋長形教堂主體＋尖拱側牆
    const nave = new THREE.Mesh(new THREE.BoxGeometry(1.5 * s, 0.55 * s, 0.9 * s), stoneMat);
    nave.position.y = 0.55 * s;
    nave.castShadow = true;
    group.add(nave);

    const spire = new THREE.Mesh(new THREE.ConeGeometry(0.42 * s, 1.15 * s, 4), accentMat);
    spire.rotation.y = Math.PI / 4;
    spire.position.set(-0.45 * s, 1.4 * s, 0);
    spire.castShadow = true;
    group.add(spire);

    const tower = new THREE.Mesh(new THREE.BoxGeometry(0.5 * s, 0.85 * s, 0.5 * s), wallMat);
    tower.position.set(-0.45 * s, 0.7 * s, 0);
    tower.castShadow = true;
    group.add(tower);

    const roof = new THREE.Mesh(new THREE.ConeGeometry(0.85 * s, 0.35 * s, 4), roofDarkMat);
    roof.rotation.y = Math.PI / 4;
    roof.position.set(0.35 * s, 1.0 * s, 0);
    roof.castShadow = true;
    group.add(roof);
  } else if (culture === 'east_european') {
    // 金色圓頂與洋蔥頂：木造教堂＋三座金頂（中大兩小）
    const church = new THREE.Mesh(new THREE.BoxGeometry(1.3 * s, 0.55 * s, 1.1 * s), new THREE.MeshStandardMaterial({ color: '#8a6b45', roughness: 0.8 }));
    church.position.y = 0.55 * s;
    church.castShadow = true;
    group.add(church);

    const domes: Array<[number, number, number]> = [[0, 0.62, 1.05], [-0.45, 0.4, 1.5], [0.45, 0.4, 1.5]];
    for (const [dx, r, y] of domes) {
      const dome = new THREE.Mesh(new THREE.SphereGeometry(r * s, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.62), goldMat);
      dome.position.set(dx * s, y * s, 0);
      dome.castShadow = true;
      group.add(dome);
      const cross = new THREE.Mesh(new THREE.CylinderGeometry(0.03 * s, 0.03 * s, 0.28 * s, 6), goldMat);
      cross.position.set(dx * s, (y + r * 0.62 + 0.12) * s, 0);
      group.add(cross);
    }
  } else if (culture === 'byzantine') {
    // 大金頂教堂：聖索菲亞式大圓頂＋環繞小圓頂＋石造主體
    const hall = new THREE.Mesh(new THREE.BoxGeometry(1.5 * s, 0.6 * s, 1.4 * s), new THREE.MeshStandardMaterial({ color: '#cbb9a0', roughness: 0.7 }));
    hall.position.y = 0.58 * s;
    hall.castShadow = true;
    group.add(hall);

    const bigDome = new THREE.Mesh(
      new THREE.SphereGeometry(0.72 * s, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55),
      goldMat
    );
    bigDome.position.y = 0.9 * s;
    bigDome.castShadow = true;
    group.add(bigDome);

    const finial = new THREE.Mesh(new THREE.CylinderGeometry(0.04 * s, 0.04 * s, 0.3 * s, 6), goldMat);
    finial.position.y = 1.75 * s;
    group.add(finial);

    for (const [ox, oz] of [[-0.62, 0.5], [0.62, 0.5]]) {
      const small = new THREE.Mesh(
        new THREE.SphereGeometry(0.26 * s, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55),
        new THREE.MeshStandardMaterial({ color: '#7fa08a', roughness: 0.4, metalness: 0.3 })
      );
      small.position.set(ox * s, 0.9 * s, oz * s);
      small.castShadow = true;
      group.add(small);
    }
  } else if (culture === 'egyptian') {
    // 馬穆魯克石造清真寺：砂岩主體＋石造圓頂＋兩座高聳細宣禮塔
    const sandMat = new THREE.MeshStandardMaterial({ color: '#c9a77a', roughness: 0.75 });
    const hall = new THREE.Mesh(new THREE.BoxGeometry(1.35 * s, 0.55 * s, 1.35 * s), sandMat);
    hall.position.y = 0.55 * s;
    hall.castShadow = true;
    group.add(hall);

    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(0.5 * s, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.6),
      new THREE.MeshStandardMaterial({ color: '#b8ab90', roughness: 0.6 })
    );
    dome.position.y = 0.85 * s;
    dome.castShadow = true;
    group.add(dome);

    for (const [ox, oz] of [[-0.68, -0.58], [0.68, -0.58]]) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.09 * s, 0.12 * s, 1.6 * s, 8), sandMat);
      m.position.set(ox * s, 1.05 * s, oz * s);
      m.castShadow = true;
      group.add(m);
      const top = new THREE.Mesh(new THREE.ConeGeometry(0.13 * s, 0.3 * s, 8), goldMat);
      top.position.set(ox * s, 1.98 * s, oz * s);
      group.add(top);
    }
  } else if (culture === 'north_european') {
    // 木造教堂＋長屋＋長船：木造尖頂教堂、橫向長屋、船首龍首長船
    const woodMat = new THREE.MeshStandardMaterial({ color: '#6b4a2f', roughness: 0.8 });
    const church = new THREE.Mesh(new THREE.BoxGeometry(0.9 * s, 0.7 * s, 0.9 * s), woodMat);
    church.position.set(-0.25 * s, 0.62 * s, -0.2 * s);
    church.castShadow = true;
    group.add(church);

    const steeple = new THREE.Mesh(new THREE.ConeGeometry(0.55 * s, 0.9 * s, 4), roofDarkMat);
    steeple.rotation.y = Math.PI / 4;
    steeple.position.set(-0.25 * s, 1.42 * s, -0.2 * s);
    steeple.castShadow = true;
    group.add(steeple);

    // 長屋：橫向木屋＋陡斜屋頂
    const longhouse = new THREE.Mesh(new THREE.BoxGeometry(1.15 * s, 0.42 * s, 0.6 * s), woodMat);
    longhouse.position.set(0.35 * s, 0.48 * s, 0.55 * s);
    longhouse.castShadow = true;
    group.add(longhouse);

    const longRoof = new THREE.Mesh(new THREE.ConeGeometry(0.72 * s, 0.4 * s, 4), roofDarkMat);
    longRoof.rotation.y = Math.PI / 4;
    longRoof.scale.set(1.6, 1, 0.85);
    longRoof.position.set(0.35 * s, 0.88 * s, 0.55 * s);
    longRoof.castShadow = true;
    group.add(longRoof);

    // 長船：細長船身＋龍首船頭
    const hull = new THREE.Mesh(new THREE.BoxGeometry(1.0 * s, 0.18 * s, 0.22 * s), woodMat);
    hull.position.set(0.15 * s, 0.44 * s, -0.85 * s);
    group.add(hull);
    const dragonHead = new THREE.Mesh(new THREE.ConeGeometry(0.12 * s, 0.3 * s, 6), goldMat);
    dragonHead.rotation.z = -Math.PI / 2;
    dragonHead.position.set(0.72 * s, 0.52 * s, -0.85 * s);
    group.add(dragonHead);
  } else if (culture === 'korean') {
    // 丹青宮殿＋石塔：丹青重簷宮殿、青瓦屋頂、三層石塔
    const dancheongMat = new THREE.MeshStandardMaterial({ color: '#2e6b4f', roughness: 0.55 });
    const redMat = new THREE.MeshStandardMaterial({ color: '#a33327', roughness: 0.6 });
    const hall = new THREE.Mesh(new THREE.BoxGeometry(1.45 * s, 0.5 * s, 1.2 * s), redMat);
    hall.position.y = 0.52 * s;
    hall.castShadow = true;
    group.add(hall);

    const roof1 = new THREE.Mesh(new THREE.ConeGeometry(1.12 * s, 0.36 * s, 4), dancheongMat);
    roof1.rotation.y = Math.PI / 4;
    roof1.position.y = 0.92 * s;
    roof1.castShadow = true;
    group.add(roof1);

    const tier2 = new THREE.Mesh(new THREE.BoxGeometry(0.7 * s, 0.42 * s, 0.7 * s), redMat);
    tier2.position.y = 1.22 * s;
    group.add(tier2);

    const roof2 = new THREE.Mesh(new THREE.ConeGeometry(0.72 * s, 0.34 * s, 4), dancheongMat);
    roof2.rotation.y = Math.PI / 4;
    roof2.position.y = 1.6 * s;
    roof2.castShadow = true;
    group.add(roof2);

    // 三層石塔
    const pagodaSizes = [0.42, 0.32, 0.22];
    pagodaSizes.forEach((w, i) => {
      const tier = new THREE.Mesh(new THREE.BoxGeometry(w * s, 0.22 * s, w * s), stoneMat);
      tier.position.set(0.62 * s, (0.46 + i * 0.28) * s, 0.55 * s);
      tier.castShadow = true;
      group.add(tier);
    });
    const pagodaTop = new THREE.Mesh(new THREE.ConeGeometry(0.12 * s, 0.26 * s, 4), goldMat);
    pagodaTop.rotation.y = Math.PI / 4;
    pagodaTop.position.set(0.62 * s, 1.38 * s, 0.55 * s);
    group.add(pagodaTop);
  } else {
    // 安全兜底：十三大文化圈皆已有專屬分支，此處僅防未知文化值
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
        if (m.userData?.shared) return;
        const sm = m as THREE.SpriteMaterial;
        if (sm.map) sm.map.dispose();
        m.dispose();
      });
    } else if (mat && !mat.userData?.shared) {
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
  roadPlanDraft,
  onAddRoadWaypoint,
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
  // 文化貼圖載入進度：任一圈貼圖載入完成／失敗時重建城市徽章
  const [cultureArtTick, setCultureArtTick] = useState(0);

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
  const roadPlanDraftRef = useRef(roadPlanDraft ?? null);
  roadPlanDraftRef.current = roadPlanDraft ?? null;
  const onAddRoadWaypointRef = useRef(onAddRoadWaypoint);
  onAddRoadWaypointRef.current = onAddRoadWaypoint;
  const reliefScaleRef = useRef(MAP_STYLES[state.mapStyle ?? 'style_a'].reliefScale);
  reliefScaleRef.current = MAP_STYLES[state.mapStyle ?? 'style_a'].reliefScale;

  const camRigRef = useRef({
    targetX: 85,
    targetZ: -25,
    desiredTargetX: 85,
    desiredTargetZ: -25,
    distance: 95,
    desiredDistance: 95,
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
    forestsGroup: THREE.Group;
    unitsGroup: THREE.Group;
    caravansGroup: THREE.Group;
    routesGroup: THREE.Group;
    commandGridGroup: THREE.Group;
    pathPreviewGroup: THREE.Group;
    roadPlanGroup: THREE.Group;
    roadHoverGroup: THREE.Group;
    selectionRing: THREE.Mesh;
    sampler: ReturnType<typeof createBakedHeightSampler>;
    maxTexSize: number;
    maxAniso: number;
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

  const attackableTargets = useMemo(() => {
    const map = new Map<string, MoveEncounter>();
    if (!selectedUnit || selectedUnit.type === 'worker') return map;
    for (const n of getNeighbors(selectedUnit.col, selectedUnit.row, state.mapCols, state.mapRows)) {
      const enc = getMoveEncounter(state, selectedUnit.id, n.col, n.row);
      if (enc) {
        map.set(hexKey(n.col, n.row), enc);
      }
    }
    return map;
  }, [state, selectedUnit]);

  const attackableRef = useRef(attackableTargets);
  attackableRef.current = attackableTargets;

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

  // 預載十三圈 3D 文化貼圖；任一圈載入完成／失敗即 bump tick，
  // 觸發下方城市同步 effect 重建徽章（模型本體不受影響）
  useEffect(() => {
    const bump = () => setCultureArtTick((t) => t + 1);
    preloadCultureArt(bump);
    return () => removeCultureArtListener(bump);
  }, []);

  const jumpCameraToHex = useCallback(
    (col: number, row: number, dist?: number) => {
      const w = hexToWorld(col, row, stateRef.current.mapCols, stateRef.current.mapRows);
      const rig = camRigRef.current;
      rig.desiredTargetX = clamp(w.wx, -WORLD_W * 0.45, WORLD_W * 0.45);
      rig.desiredTargetZ = clamp(w.wz, -WORLD_D * 0.44, WORLD_D * 0.44);
      if (typeof dist === 'number') {
        rig.desiredDistance = clamp(dist, 18, 360);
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
    rig.desiredDistance = 275;
  }, []);

  useEffect(() => {
    if (!focusTarget) return;
    jumpCameraToHex(focusTarget.col, focusTarget.row, Math.min(camRigRef.current.desiredDistance, 72));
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
      1250
    );

    const maxTexSize = Math.min(4096, renderer.capabilities.maxTextureSize || 2048);
    const maxAniso = Math.min(16, renderer.capabilities.getMaxAnisotropy() || 8);

    const hemiLight = new THREE.HemisphereLight('#e6f2ff', '#5d4a34', 0.92);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight('#ffe8c4', 1.5);
    sunLight.position.set(190, 240, 150);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.set(2048, 2048);
    sunLight.shadow.camera.left = -330;
    sunLight.shadow.camera.right = 330;
    sunLight.shadow.camera.top = 190;
    sunLight.shadow.camera.bottom = -190;
    sunLight.shadow.camera.near = 20;
    sunLight.shadow.camera.far = 680;
    sunLight.shadow.bias = -0.0005;
    scene.add(sunLight);

    const fillLight = new THREE.DirectionalLight('#93b5d6', 0.38);
    fillLight.position.set(-220, 120, -170);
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
    const forestsGroup = new THREE.Group();
    const unitsGroup = new THREE.Group();
    const caravansGroup = new THREE.Group();
    const routesGroup = new THREE.Group();
    const commandGridGroup = new THREE.Group();
    const pathPreviewGroup = new THREE.Group();
    const roadPlanGroup = new THREE.Group();
    const roadHoverGroup = new THREE.Group();
    scene.add(
      forestsGroup,
      improvementsGroup,
      routesGroup,
      commandGridGroup,
      roadPlanGroup,
      roadHoverGroup,
      pathPreviewGroup,
      citiesGroup,
      unitsGroup,
      caravansGroup
    );

    // Lightweight instanced 3D pine/forest canopies (2 draw calls total!)
    const forestSpots: Array<{ wx: number; wz: number; scale: number; rot: number }> = [];
    for (const tile of Object.values(stateRef.current.tiles)) {
      if (tile.terrain !== 'forest' || tile.cityId) continue;
      // Deterministic sparse sampling (~1200 trees across Eurasia)
      const h = ((tile.col * 73856093) ^ (tile.row * 19349663)) >>> 0;
      if ((h % 100) >= 32) continue;
      if (forestSpots.length >= 1200) break;
      const w = hexToWorld(tile.col, tile.row, cols, rows);
      const jx = (((h >> 4) % 100) / 100 - 0.5) * 1.1;
      const jz = (((h >> 10) % 100) / 100 - 0.5) * 1.1;
      forestSpots.push({
        wx: w.wx + jx,
        wz: w.wz + jz,
        scale: 0.72 + ((h >> 16) % 50) / 100,
        rot: ((h >> 2) % 360) * (Math.PI / 180),
      });
    }
    if (forestSpots.length > 0) {
      const trunkGeo = new THREE.CylinderGeometry(0.08, 0.11, 0.45, 5);
      const trunkMat = new THREE.MeshStandardMaterial({ color: '#5b3f28', roughness: 0.9 });
      const crownGeo = new THREE.ConeGeometry(0.42, 1.05, 6);
      const crownMat = new THREE.MeshStandardMaterial({ color: '#2f6132', roughness: 0.85 });
      const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, forestSpots.length);
      const crowns = new THREE.InstancedMesh(crownGeo, crownMat, forestSpots.length);
      const dummy = new THREE.Object3D();
      forestSpots.forEach((sp, i) => {
        const wy = Math.max(WATER_Y + 0.1, heightSampler.sampleWorldY(sp.wx, sp.wz, initStyle.reliefScale));
        dummy.position.set(sp.wx, wy + 0.2 * sp.scale, sp.wz);
        dummy.rotation.set(0, sp.rot, 0);
        dummy.scale.setScalar(sp.scale);
        dummy.updateMatrix();
        trunks.setMatrixAt(i, dummy.matrix);
        dummy.position.set(sp.wx, wy + 0.75 * sp.scale, sp.wz);
        dummy.updateMatrix();
        crowns.setMatrixAt(i, dummy.matrix);
      });
      trunks.instanceMatrix.needsUpdate = true;
      crowns.instanceMatrix.needsUpdate = true;
      forestsGroup.add(trunks, crowns);
    }

    const ringGeo = new THREE.RingGeometry(1.35, 1.75, 32);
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
      camRigRef.current.targetX = cw.wx * 0.75;
      camRigRef.current.targetZ = cw.wz * 0.75;
      camRigRef.current.desiredTargetX = cw.wx * 0.75;
      camRigRef.current.desiredTargetZ = cw.wz * 0.75;
      camRigRef.current.distance = 95;
      camRigRef.current.desiredDistance = 95;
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
      forestsGroup,
      unitsGroup,
      caravansGroup,
      routesGroup,
      commandGridGroup,
      pathPreviewGroup,
      roadPlanGroup,
      roadHoverGroup,
      selectionRing,
      sampler: heightSampler,
      maxTexSize,
      maxAniso,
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

    const rebuildRoadHoverPreview = (targetHex: { col: number; row: number } | null) => {
      disposeObject3D(roadHoverGroup);
      roadHoverGroup.clear();
      const draft = roadPlanDraftRef.current;
      if (!draft || !targetHex) return;
      const curState = stateRef.current;
      const unit = curState.units[draft.unitId];
      if (!unit) return;
      const anchor =
        draft.waypoints.length > 0
          ? draft.waypoints[draft.waypoints.length - 1]
          : { col: unit.col, row: unit.row };
      if (anchor.col === targetHex.col && anchor.row === targetHex.row) return;

      const tTile = curState.tiles[hexKey(targetHex.col, targetHex.row)];
      const blocked =
        !tTile ||
        tTile.terrain === 'ocean' ||
        tTile.terrain === 'mountain' ||
        (tTile.ownerFactionId !== null && tTile.ownerFactionId !== unit.factionId);

      const rs = reliefScaleRef.current;
      let seg: Array<{ col: number; row: number }> = [];
      if (!blocked && hexDistance(anchor, targetHex) <= 22) {
        seg = findRoadBuildPath(curState, anchor, targetHex, unit.factionId);
      }

      const pts =
        seg.length >= 2
          ? seg.map((p) => {
              const w = hexToWorld(p.col, p.row, curState.mapCols, curState.mapRows);
              const y = Math.max(WATER_Y + 0.28, heightSampler.sampleWorldY(w.wx, w.wz, rs) + 0.44);
              return new THREE.Vector3(w.wx, y, w.wz);
            })
          : [anchor, targetHex].map((p) => {
              const w = hexToWorld(p.col, p.row, curState.mapCols, curState.mapRows);
              const y = Math.max(WATER_Y + 0.35, heightSampler.sampleWorldY(w.wx, w.wz, rs) + 0.65);
              return new THREE.Vector3(w.wx, y, w.wz);
            });

      const lineColor = blocked || seg.length === 0 && hexDistance(anchor, targetHex) <= 22 ? '#ff6f61' : '#fff08a';
      const lineGeo = new THREE.BufferGeometry().setFromPoints(pts);
      const lineMat = new THREE.LineBasicMaterial({
        color: lineColor,
        transparent: true,
        opacity: 0.88,
      });
      const line = new THREE.Line(lineGeo, lineMat);
      line.renderOrder = 18;
      roadHoverGroup.add(line);

      const tip = new THREE.Mesh(
        new THREE.SphereGeometry(0.42, 10, 10),
        new THREE.MeshBasicMaterial({ color: lineColor, transparent: true, opacity: 0.9 })
      );
      tip.position.copy(pts[pts.length - 1]);
      tip.renderOrder = 19;
      roadHoverGroup.add(tip);
    };

    const rebuildPathPreview = (targetKey: string | null) => {
      disposeObject3D(pathPreviewGroup);
      pathPreviewGroup.clear();
      if (roadPlanDraftRef.current) return;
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
            rebuildRoadHoverPreview(null);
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
          if (roadPlanDraftRef.current) {
            rebuildPathPreview(null);
            rebuildRoadHoverPreview(hx);
          } else {
            rebuildRoadHoverPreview(null);
            rebuildPathPreview(key);
          }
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

      if (roadPlanDraftRef.current) {
        if (tile.terrain !== 'ocean') {
          onAddRoadWaypointRef.current?.(hx.col, hx.row);
        }
        return;
      }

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
        (reachableRef.current.has(key) || attackableRef.current.has(key))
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
        camRigRef.current.desiredDistance + e.deltaY * 0.08,
        18,
        360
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
            const wy = Math.max(WATER_Y + 0.08, api.sampler.sampleWorldY(wx, wz, rs));
            mesh.position.set(wx, wy + 0.08 + Math.sin(p * Math.PI) * 0.65, wz);
            if (p >= 1) api.unitTweens.delete(uid);
          } else {
            mesh.position.y = Math.max(WATER_Y + 0.08, api.sampler.sampleWorldY(mesh.position.x, mesh.position.z, rs)) + 0.08;
          }
        }

        for (const [cid, mesh] of api.caravanMeshes.entries()) {
          const tw = api.caravanTweens.get(cid);
          if (tw) {
            const p = clamp((now - tw.startTime) / tw.duration, 0, 1);
            const ease = 1 - Math.pow(1 - p, 3);
            const wx = tw.fromX + (tw.toX - tw.fromX) * ease;
            const wz = tw.fromZ + (tw.toZ - tw.fromZ) * ease;
            const wy = Math.max(WATER_Y + 0.08, api.sampler.sampleWorldY(wx, wz, rs));
            mesh.position.set(wx, wy + 0.08, wz);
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

    // Update Albedo + Normal Map (4K crisp w/ GPU max cap)
    const mat = api.terrainMesh.material as THREE.MeshStandardMaterial;
    const newAlbedo = buildStyledAlbedoTexture(loadedStyleImg, styleId, state.season, api.maxTexSize, api.maxAniso);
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
    const newOverlay = buildSmoothOverlayTexture(state, showResources, api.maxTexSize, api.maxAniso);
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
        fontSize: 24,
        scale: 0.96 + city.scale * 0.06,
      });
      label.position.set(w.wx, wy + 3.6 + city.scale * 0.42, w.wz);
      api.citiesGroup.add(label);

      // 文化貼圖圓形徽章：浮在城市模型上方、名牌下方的文化主視覺。
      // 3D 模型本體不動；貼圖未載入／載入失敗時不掛徽章，只留模型與名牌。
      const medallion = getCultureArtMedallion(city.culture);
      if (medallion) {
        const texture = new THREE.CanvasTexture(medallion);
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.needsUpdate = true;
        const mat = new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false });
        const sprite = new THREE.Sprite(mat);
        const medallionSize = 1.5 + city.scale * 0.08;
        sprite.scale.set(medallionSize, medallionSize, 1);
        sprite.position.set(w.wx, wy + 3.1 + city.scale * 0.42, w.wz);
        sprite.renderOrder = 20;
        api.citiesGroup.add(sprite);
      }
    }
  }, [state.cities, state.factions, state.mapCols, state.mapRows, state.mapStyle, cultureArtTick]);

  // Sync 3D Detailed Architectural Improvement Models
  useEffect(() => {
    const api = threeRef.current;
    if (!api) return;
    const rs = MAP_STYLES[state.mapStyle ?? 'style_a'].reliefScale;
    disposeObject3D(api.improvementsGroup);
    api.improvementsGroup.clear();

    for (const tile of Object.values(state.tiles)) {
      if (tile.improvement === 'none' || tile.cityId) continue;
      const ownerFaction = tile.ownerFactionId ? state.factions[tile.ownerFactionId] : null;
      const model = createImprovementModel(
        tile.improvement,
        ownerFaction?.culture ?? 'north_chinese',
        ownerFaction?.color ?? '#c98a2c'
      );
      if (!model) continue;
      const w = hexToWorld(tile.col, tile.row, state.mapCols, state.mapRows);
      const wy = Math.max(WATER_Y + 0.05, api.sampler.sampleWorldY(w.wx, w.wz, rs));
      model.position.set(w.wx, wy + 0.04, w.wz);
      api.improvementsGroup.add(model);
    }
  }, [state.tiles, state.factions, state.mapCols, state.mapRows, state.mapStyle]);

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
        group = createUnitModel(
          unit.type,
          faction?.color ?? '#c98a2c',
          faction?.accentColor ?? '#ffe59c'
        );

        const badge = createTextSprite(spec.shortGlyph, {
          bg: faction?.color ?? '#c98a2c',
          border: '#fff1cc',
          color: '#fffdf5',
          fontSize: 28,
          scale: 0.62,
        });
        badge.position.set(0, 2.08, 0);
        group.add(badge);

        group.position.set(w.wx, wy + 0.08, w.wz);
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
        group = createCaravanModel(faction?.color ?? '#c98a2c');

        const tag = createTextSprite('商', {
          bg: '#6d4b15',
          border: '#ffd670',
          color: '#fff8de',
          fontSize: 26,
          scale: 0.56,
        });
        tag.position.set(0, 1.65, 0);
        group.add(tag);

        group.position.set(w.wx, wy + 0.08, w.wz);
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
          const lineGeo = new THREE.TubeGeometry(curve, Math.max(16, pts.length * 3), 0.11, 5, false);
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

    if (roadPlanDraft || !selectedUnit || (reachable.size <= 1 && attackableTargets.size === 0)) return;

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

    if (attackableTargets.size > 0) {
      const atkFillMat = new THREE.MeshBasicMaterial({
        color: '#ff5a4e',
        transparent: true,
        opacity: 0.38,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const atkBorderMat = new THREE.LineBasicMaterial({
        color: '#ff9c8a',
        transparent: true,
        opacity: 0.95,
      });
      const atkBorderVertices: number[] = [];
      for (const key of attackableTargets.keys()) {
        const [cStr, rStr] = key.split(',');
        const c = Number(cStr);
        const r = Number(rStr);
        const w = hexToWorld(c, r, state.mapCols, state.mapRows);
        const wy = Math.max(WATER_Y + 0.17, api.sampler.sampleWorldY(w.wx, w.wz, rs) + 0.31);

        const tileMesh = new THREE.Mesh(sharedFillGeo, atkFillMat);
        tileMesh.position.set(w.wx, wy, w.wz);
        tileMesh.renderOrder = 12;
        api.commandGridGroup.add(tileMesh);

        for (let i = 0; i < 6; i++) {
          const a = hexPoints[i];
          const b = hexPoints[(i + 1) % 6];
          atkBorderVertices.push(w.wx + a[0], wy + 0.025, w.wz + a[1]);
          atkBorderVertices.push(w.wx + b[0], wy + 0.025, w.wz + b[1]);
        }
      }
      if (atkBorderVertices.length > 0) {
        const atkLineGeo = new THREE.BufferGeometry();
        atkLineGeo.setAttribute('position', new THREE.Float32BufferAttribute(atkBorderVertices, 3));
        const atkLines = new THREE.LineSegments(atkLineGeo, atkBorderMat);
        atkLines.renderOrder = 13;
        api.commandGridGroup.add(atkLines);
      }
    }
  }, [selectedUnit, reachable, attackableTargets, roadPlanDraft, state.mapCols, state.mapRows, state.mapStyle]);

  // Render glowing golden road planning draft & active ongoing multi-turn road construction plans
  useEffect(() => {
    const api = threeRef.current;
    if (!api) return;
    const rs = MAP_STYLES[state.mapStyle ?? 'style_a'].reliefScale;
    disposeObject3D(api.roadPlanGroup);
    api.roadPlanGroup.clear();
    if (!roadPlanDraft) {
      disposeObject3D(api.roadHoverGroup);
      api.roadHoverGroup.clear();
    }

    const hexRadiusX = (WORLD_W / state.mapCols) * 0.52;
    const hexRadiusZ = (WORLD_D / state.mapRows) * 0.58;
    const hexShape = new THREE.Shape();
    for (let i = 0; i < 6; i++) {
      const ang = (Math.PI / 180) * (60 * i - 30);
      const px = Math.cos(ang) * hexRadiusX;
      const pz = Math.sin(ang) * hexRadiusZ;
      if (i === 0) hexShape.moveTo(px, -pz);
      else hexShape.lineTo(px, -pz);
    }
    hexShape.closePath();
    const padGeo = new THREE.ShapeGeometry(hexShape);
    padGeo.rotateX(-Math.PI / 2);

    const newPadMat = new THREE.MeshBasicMaterial({
      color: '#ffd83b',
      transparent: true,
      opacity: 0.58,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const existingPadMat = new THREE.MeshBasicMaterial({
      color: '#ffe994',
      transparent: true,
      opacity: 0.3,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const activePadMat = new THREE.MeshBasicMaterial({
      color: '#f5b041',
      transparent: true,
      opacity: 0.44,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    // 1. Ongoing active unit road plans (visible even outside planning mode)
    for (const unit of Object.values(state.units)) {
      if (unit.type !== 'worker' || !unit.roadPlan || unit.roadPlan.path.length === 0) continue;
      if (roadPlanDraft && roadPlanDraft.unitId === unit.id) continue;
      const rem = unit.roadPlan.path.slice(unit.roadPlan.nextIndex);
      if (rem.length === 0) continue;

      const pts: THREE.Vector3[] = [];
      const curW = hexToWorld(unit.col, unit.row, state.mapCols, state.mapRows);
      pts.push(new THREE.Vector3(curW.wx, Math.max(WATER_Y + 0.24, api.sampler.sampleWorldY(curW.wx, curW.wz, rs) + 0.38), curW.wz));

      for (const p of rem) {
        const w = hexToWorld(p.col, p.row, state.mapCols, state.mapRows);
        const wy = Math.max(WATER_Y + 0.22, api.sampler.sampleWorldY(w.wx, w.wz, rs) + 0.3);
        const tile = state.tiles[hexKey(p.col, p.row)];
        if (tile && !tile.hasRoad && !tile.cityId) {
          const pad = new THREE.Mesh(padGeo, activePadMat);
          pad.position.set(w.wx, wy, w.wz);
          pad.scale.setScalar(0.82);
          pad.renderOrder = 12;
          api.roadPlanGroup.add(pad);
        }
        pts.push(new THREE.Vector3(w.wx, wy + 0.08, w.wz));
      }

      if (pts.length >= 2) {
        const curve = new THREE.CatmullRomCurve3(pts);
        const tubeGeo = new THREE.TubeGeometry(curve, Math.max(8, pts.length * 2), 0.14, 5, false);
        const tubeMat = new THREE.MeshBasicMaterial({
          color: '#ffbf3f',
          transparent: true,
          opacity: 0.72,
        });
        const tube = new THREE.Mesh(tubeGeo, tubeMat);
        tube.renderOrder = 13;
        api.roadPlanGroup.add(tube);
      }

      const endPt = rem[rem.length - 1];
      const ew = hexToWorld(endPt.col, endPt.row, state.mapCols, state.mapRows);
      const ey = Math.max(WATER_Y + 0.24, api.sampler.sampleWorldY(ew.wx, ew.wz, rs) + 1.55);
      const badge = createTextSprite('工終', {
        bg: 'rgba(130, 82, 12, 0.92)',
        border: '#ffd84d',
        color: '#fff8de',
        fontSize: 22,
        scale: 0.56,
      });
      badge.position.set(ew.wx, ey, ew.wz);
      api.roadPlanGroup.add(badge);
    }

    // 2. Interactive draft preview path (bright glowing Tendou-style yellow road ribbon + waypoint pins)
    if (roadPlanDraft) {
      const worker = state.units[roadPlanDraft.unitId];
      if (worker) {
        const preview = roadPlanDraft.previewPath;
        if (preview.length > 0) {
          const pts: THREE.Vector3[] = [];
          const seen = new Set<string>();
          for (const p of preview) {
            const k = hexKey(p.col, p.row);
            const w = hexToWorld(p.col, p.row, state.mapCols, state.mapRows);
            const wy = Math.max(WATER_Y + 0.22, api.sampler.sampleWorldY(w.wx, w.wz, rs) + 0.34);
            if (!seen.has(k)) {
              seen.add(k);
              const tile = state.tiles[k];
              const needsRoad = Boolean(tile && !tile.hasRoad && !tile.cityId);
              const pad = new THREE.Mesh(padGeo, needsRoad ? newPadMat : existingPadMat);
              pad.position.set(w.wx, wy, w.wz);
              pad.renderOrder = 14;
              api.roadPlanGroup.add(pad);
            }
            pts.push(new THREE.Vector3(w.wx, wy + 0.14, w.wz));
          }

          if (pts.length >= 2) {
            const curve = new THREE.CatmullRomCurve3(pts);
            const tubeGeo = new THREE.TubeGeometry(curve, Math.max(12, pts.length * 3), 0.28, 6, false);
            const tubeMat = new THREE.MeshBasicMaterial({
              color: '#fff06a',
              transparent: true,
              opacity: 0.94,
            });
            const tube = new THREE.Mesh(tubeGeo, tubeMat);
            tube.renderOrder = 15;
            api.roadPlanGroup.add(tube);
          }
        }

        // Waypoint markers: 起, 1, 2, ..., 終
        const allMarks = [{ col: worker.col, row: worker.row }, ...roadPlanDraft.waypoints];
        allMarks.forEach((wp, idx) => {
          const isStart = idx === 0;
          const isEnd = idx === allMarks.length - 1 && allMarks.length > 1;
          const label = isStart ? '起' : isEnd ? '終' : String(idx);
          const w = hexToWorld(wp.col, wp.row, state.mapCols, state.mapRows);
          const wy = Math.max(WATER_Y + 0.24, api.sampler.sampleWorldY(w.wx, w.wz, rs) + 1.9);
          const pin = createTextSprite(label, {
            bg: isStart ? '#2471a3' : isEnd ? '#c0392b' : '#b9770e',
            border: '#fff2a6',
            color: '#fffdf0',
            fontSize: 26,
            scale: 0.65,
          });
          pin.position.set(w.wx, wy, w.wz);
          api.roadPlanGroup.add(pin);
        });
      }
    }
  }, [roadPlanDraft, state.units, state.tiles, state.mapCols, state.mapRows, state.mapStyle]);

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
          {roadPlanDraft && (
            <span style={{ color: '#ffe866' }}>
              左鍵點擊加入街道途徑／終點
            </span>
          )}
          {!roadPlanDraft && selectedUnit && (() => {
            const hKey = hexKey(hoverInfo.col, hoverInfo.row);
            const enc = attackableTargets.get(hKey);
            if (enc) {
              if (enc.blockedReason) {
                return <span style={{ color: '#f5a599' }}>無法攻擊：{enc.blockedReason}</span>;
              }
              return (
                <span style={{ color: '#ff9c8a', fontWeight: 700 }}>
                  {enc.targetUnitId
                    ? `⚔ 左鍵點擊開戰（${enc.kind === 'siege' ? '攻城戰' : '野戰'}）`
                    : `⚑ 左鍵點擊直接佔領空城「${enc.cityName ?? ''}」`}
                </span>
              );
            }
            if (reachable.has(hKey)) {
              return (
                <span style={{ color: '#82f0b8' }}>
                  左鍵點擊移動至此（消耗 AP {reachable.get(hKey)?.cost}）
                </span>
              );
            }
            return null;
          })()}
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
            camRigRef.current.desiredDistance = clamp(camRigRef.current.desiredDistance - 30, 18, 360);
          }}
          title="拉近視角"
        >
          <Plus size={13} />
        </button>
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => {
            camRigRef.current.desiredDistance = clamp(camRigRef.current.desiredDistance + 30, 18, 360);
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

      {roadPlanDraft ? (
        <div className="command-mode-banner road-plan-banner">
          <span>
            街道規劃模式：左鍵依序點選途徑與終點（已選 <strong>{roadPlanDraft.waypoints.length}</strong> 個路徑點，需新鋪 <strong>{roadPlanDraft.newRoadCount}</strong> 格）· 右鍵可旋轉視角 · ESC 取消
          </span>
        </div>
      ) : selectedUnit && (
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
