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
import { MAP_STYLE_PICKER_ORDER, MAP_STYLES } from '../data/assets';
import { CULTURES, IMPROVEMENT_LABELS, TERRAINS, UNIT_COSTS } from '../data/cultures';
import { decodeBakedElevation } from '../data/eurasiaBakedData';
import { SPECIALTIES } from '../data/trade';
import { getCityWorkingRadius, getMoveEncounter, type MoveEncounter } from '../engine/gameEngine';
import { getCultureArtImage, getCultureArtMedallion, isCultureArtReady, preloadCultureArt, removeCultureArtListener } from '../utils/cultureArt';
import {
  ensureImprovementArt,
  getImprovementArtImage,
  getImprovementArtVariant,
  getImprovementCultureId,
  isImprovementArtReady,
  preloadImprovementArt,
  removeImprovementArtListener,
} from '../utils/improvementArt';
import type { ImprovementArtVariant } from '../utils/improvementArt';
import {
  getUnitArtImage,
  getUnitIconId,
  isUnitArtReady,
  preloadUnitArt,
  removeUnitArtListener,
  type UnitIconId,
} from '../utils/unitArt';
import { getCultureAt } from '../utils/cultureMap';
import {
  IMPROVEMENT_BOARD_BASE_SIZE,
  buildImprovementBoardCanvas,
  getImprovementBoardCenterY,
  getImprovementBoardSize,
  getImprovementBoardTextureKey,
  getImprovementGroundY,
  isImprovementSelected,
} from '../utils/improvementBoard';
import type { ImprovementArtType } from '../utils/improvementBoard';
import {
  CITY_GROUND_ART_SIZE,
  CITY_LABEL_BASE_Y,
  CITY_WALL_HEIGHT,
  CITY_WALL_RADIUS,
  buildCityBoardCanvas,
  buildSelectionRingCanvas,
  getCityBoardCenterY,
  getCityBoardSize,
  getCityBoardTextureKey,
  getCityLabelY,
  getSelectionRingSize,
  isCitySelected,
  shouldShowCityBoard,
} from '../utils/cityBoard';
import {
  CITY_ROAD_END_RADIUS,
  IMPROVEMENT_ROAD_END_RADIUS,
  roadPullbackPx,
  shortenRoadSegment,
} from '../utils/styleETerrain';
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
import { clampCameraTarget, computeCameraPanBounds } from '../utils/mapCameraBounds';
import {
  DIORAMA_SKIRT_BOTTOM_Y,
  buildTerrainSkirtGeometry,
  createDioramaPlinth,
  updateTerrainSkirtGeometry,
} from '../utils/dioramaBorder';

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

function getDynamicBounds(distance: number, pitch: number, yaw: number, aspect: number) {
  return computeCameraPanBounds({
    worldW: WORLD_W,
    worldD: WORLD_D,
    distance,
    pitch,
    yaw,
    fovDeg: 44,
    aspect,
    lookAtY: 0.8,
  });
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
  // (Skip on indexed 256-color styles G/H to keep stepped pixel colors razor sharp)
  if (style !== 'style_g' && style !== 'style_h') {
    const grainPat = ctx.createPattern(getMicroDetailCanvas(), 'repeat');
    if (grainPat) {
      ctx.save();
      ctx.globalCompositeOperation = 'soft-light';
      ctx.globalAlpha = 0.24;
      ctx.fillStyle = grainPat;
      ctx.fillRect(0, 0, tw, th);
      ctx.restore();
    }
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
  }
  // style_d uses the full-resolution 4096×2048 13-culture painted composite directly without dark glaze.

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
  // 道路端點收到城市／設施地塊邊緣（風格 E 接合修正）：格心到格心的
  // 直線經過城市／設施格時會鑽進石座底下、看起來從圖下面穿過斷掉；
  // 改為在城市格收到城牆底環邊緣、在設施格收到小石座邊緣，道路接到
  // 建築地塊邊緣、不鑽進建築底下（去背後立牌透明處另讓出身後道路）。
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const roadPairs: Array<{ ax: number; ay: number; bx: number; by: number }> = [];
  const roadPull = (tile: HexTile): number => {
    const radius = tile.cityId
      ? CITY_ROAD_END_RADIUS
      : tile.improvement !== 'none'
        ? IMPROVEMENT_ROAD_END_RADIUS
        : 0;
    return radius === 0 ? 0 : roadPullbackPx(radius, tw, WORLD_W);
  };
  for (const tile of Object.values(state.tiles)) {
    if (!tile.hasRoad && !tile.cityId && tile.improvement !== 'caravanserai') continue;
    const pA = toCanvas(tile.col, tile.row);
    for (const n of getNeighbors(tile.col, tile.row, cols, rows)) {
      if (n.row < tile.row || (n.row === tile.row && n.col <= tile.col)) continue;
      const nt = state.tiles[hexKey(n.col, n.row)];
      if (!nt || (!nt.hasRoad && !nt.cityId && nt.improvement !== 'caravanserai')) continue;
      const pB = toCanvas(n.col, n.row);
      const seg = shortenRoadSegment(pA.x, pA.y, pB.x, pB.y, roadPull(tile), roadPull(nt));
      roadPairs.push({ ax: seg.ax, ay: seg.ay, bx: seg.bx, by: seg.by });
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

// 城市看板紋理快取：文化＋勢力色為鍵。圖片已就緒的紋理共用、
// 永不由 disposeObject3D 銷毀（取用端把材質標為 shared）；
// 圖片未載入時的備援畫布不快取，圖片載好後重建效果會換成正式圖。
const cityBoardTextureCache = new Map<string, THREE.CanvasTexture>();
function getCityBoardTexture(
  culture: CultureId,
  factionColor: string,
  cityName: string,
): THREE.CanvasTexture | null {
  const img = getCultureArtImage(culture);
  const key = getCityBoardTextureKey(culture, factionColor);
  const cached = cityBoardTextureCache.get(key);
  if (cached) return cached;
  const canvas = buildCityBoardCanvas(img, factionColor, cityName);
  if (!canvas) return null;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  if (img) cityBoardTextureCache.set(key, texture);
  return texture;
}

// 設施看板紋理快取：設施種類＋擁有者勢力色為鍵。圖片已就緒的紋理
// 共用、永不由 disposeObject3D 銷毀（取用端把材質標為 shared）；
// 圖片未載入時的備援畫布不快取，圖片載好後重建效果會換成正式圖。
const improvementBoardTextureCache = new Map<string, THREE.CanvasTexture>();
function getImprovementBoardTexture(
  type: ImprovementArtType,
  ownerColor: string,
  fallbackLabel: string,
  variant: ImprovementArtVariant = 'scene',
  cultureId?: CultureId,
): THREE.CanvasTexture | null {
  const img = getImprovementArtImage(type, variant, cultureId);
  const key = getImprovementBoardTextureKey(type, ownerColor, variant, cultureId);
  const cached = improvementBoardTextureCache.get(key);
  if (cached) return cached;
  const canvas = buildImprovementBoardCanvas(img, ownerColor, fallbackLabel);
  if (!canvas) return null;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  if (img) improvementBoardTextureCache.set(key, texture);
  return texture;
}

// 選取環紋理快取：顏色為鍵；環是獨立 Sprite，只在點選立牌時掛上，
// 圖片紋理本身永遠無邊框（2026-12-21 無縫修正）。
const selectionRingTextureCache = new Map<string, THREE.CanvasTexture>();
function getSelectionRingTexture(color: string): THREE.CanvasTexture | null {
  const cached = selectionRingTextureCache.get(color);
  if (cached) return cached;
  const canvas = buildSelectionRingCanvas(color);
  if (!canvas) return null;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  selectionRingTextureCache.set(color, texture);
  return texture;
}

// 方案 C 戰棋底座雕像紋理快取（12 款透明 WebP）；共用快取永不由 disposeObject3D 銷毀。
const unitSpriteTextureCache = new Map<UnitIconId, THREE.Texture>();
function getUnitSpriteTexture(iconId: UnitIconId): THREE.Texture | null {
  const cached = unitSpriteTextureCache.get(iconId);
  if (cached) return cached;
  const img = getUnitArtImage(iconId);
  if (!img) return null;
  const texture = new THREE.Texture(img);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  unitSpriteTextureCache.set(iconId, texture);
  return texture;
}

/**
 * 方案 C（戰棋底座雕像風）單位／商隊 3D Token：
 * 底部為勢力色立體圓環外框＋亮色倒角邊環＋深色內凹槽，
 * 上方置入透明去背的 512×512 戰棋雕像 Sprite（底座已對齊底部 y=496）。
 */
function createUnitTokenGroup(
  iconId: UnitIconId,
  factionColor: string,
  accentColor: string,
  compact = false,
): THREE.Group | null {
  const tex = getUnitSpriteTexture(iconId);
  if (!tex) return null;

  const g = new THREE.Group();
  const outerR = compact ? 1.06 : 1.18;
  const innerR = compact ? 0.88 : 0.98;

  // 勢力色底座外框（實體圓盤）
  const basePlate = new THREE.Mesh(
    new THREE.CylinderGeometry(outerR, outerR + 0.1, 0.16, 28),
    getSharedMat(factionColor, 0.35, 0.25),
  );
  basePlate.position.y = 0.08;
  basePlate.receiveShadow = true;
  basePlate.castShadow = true;
  g.add(basePlate);

  // 勢力亮色外環倒角
  const outerRing = new THREE.Mesh(
    new THREE.TorusGeometry(outerR + 0.04, 0.06, 8, 28),
    getSharedMat(accentColor, 0.28, 0.45),
  );
  outerRing.rotation.x = Math.PI / 2;
  outerRing.position.y = 0.15;
  g.add(outerRing);

  // 深色內凹承台（襯托雕像銅邊大理石底座）
  const recess = new THREE.Mesh(
    new THREE.CylinderGeometry(innerR, innerR + 0.02, 0.175, 24),
    getSharedMat('#26211c', 0.72, 0.12),
  );
  recess.position.y = 0.088;
  g.add(recess);

  // 方案 C 透明戰棋雕像立牌（永遠面向鏡頭，不進 raycast）
  const spriteMat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
  });
  spriteMat.userData.shared = true;
  const sprite = new THREE.Sprite(spriteMat);
  const size = compact ? 2.35 : 2.6;
  sprite.scale.set(size, size, 1);
  sprite.position.set(0, compact ? 1.16 : 1.28, 0);
  sprite.renderOrder = 14;
  g.add(sprite);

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
  const [improvementArtTick, setImprovementArtTick] = useState(0);
  const [unitArtTick, setUnitArtTick] = useState(0);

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
    skirtMesh: THREE.Mesh;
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
    hoverRing: THREE.Mesh;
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

  // 預載 9 種設施 3D 貼圖（場景版與風格 F 單棟版兩組都預載，
  // 切換風格時不用等）；任一種載入完成／失敗即 bump tick，
  // 觸發下方設施同步 effect 重建設施看板
  useEffect(() => {
    const bump = () => setImprovementArtTick((t) => t + 1);
    preloadImprovementArt(bump, 'scene');
    preloadImprovementArt(bump, 'single');
    return () => removeImprovementArtListener(bump);
  }, []);

  // 預載方案 C（12 款細分兵種／工作隊／商隊）戰棋雕像貼圖
  useEffect(() => {
    const bump = () => setUnitArtTick((t) => t + 1);
    preloadUnitArt(bump);
    return () => removeUnitArtListener(bump);
  }, []);

  const jumpCameraToHex = useCallback(
    (col: number, row: number, dist?: number) => {
      const w = hexToWorld(col, row, stateRef.current.mapCols, stateRef.current.mapRows);
      const rig = camRigRef.current;
      if (typeof dist === 'number') {
        rig.desiredDistance = clamp(dist, 18, 360);
      }
      const aspect = threeRef.current?.camera.aspect ?? 16 / 9;
      const bounds = getDynamicBounds(rig.desiredDistance, rig.desiredPitch, rig.desiredYaw, aspect);
      const clamped = clampCameraTarget(w.wx, w.wz, bounds);
      rig.desiredTargetX = clamped.x;
      rig.desiredTargetZ = clamped.z;
    },
    []
  );

  const resetCamera = useCallback(() => {
    const rig = camRigRef.current;
    rig.desiredPitch = 0.96;
    rig.desiredYaw = 0;
    rig.desiredDistance = 275;
    const aspect = threeRef.current?.camera.aspect ?? 16 / 9;
    const bounds = getDynamicBounds(rig.desiredDistance, rig.desiredPitch, rig.desiredYaw, aspect);
    const clamped = clampCameraTarget(0, 0, bounds);
    rig.desiredTargetX = clamped.x;
    rig.desiredTargetZ = clamped.z;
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

    // Subtle semi-transparent 3D Water Plane fitted exactly to map footprint
    const waterGeo = new THREE.PlaneGeometry(WORLD_W, WORLD_D);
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

    // 3D terrain cutaway skirt & walnut/bronze diorama plinth sealing all 4 edges
    const skirtGeo = buildTerrainSkirtGeometry({
      worldW: WORLD_W,
      worldD: WORLD_D,
      segX: SEG_X,
      segZ: SEG_Z,
      waterY: WATER_Y,
      reliefScale: initStyle.reliefScale,
      sampleWorldY: heightSampler.sampleWorldY,
      waterTintHex: initStyle.waterTint,
    });
    const skirtMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.06,
    });
    const skirtMesh = new THREE.Mesh(skirtGeo, skirtMat);
    skirtMesh.receiveShadow = true;
    skirtMesh.castShadow = false;
    scene.add(skirtMesh);

    const plinthGroup = createDioramaPlinth(WORLD_W, WORLD_D, DIORAMA_SKIRT_BOTTOM_Y);
    scene.add(plinthGroup);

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

    // 懸停環：滑過城市／設施格時，在地面圖外緣顯示一圈細白環；
    // 與六角格選取圈區分：白色、細、不脈衝、只出現在有城市或設施
    // 的格子；與已選格子重疊時隱藏（該格的選取提示以立牌選取環為主）。
    // 幾何內外半徑 0.94–1.06，以 scale 對上地面圖半徑（城市 1.25／設施 1.1）。
    const hoverRingGeo = new THREE.RingGeometry(0.94, 1.06, 32);
    hoverRingGeo.rotateX(-Math.PI / 2);
    const hoverRingMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.75,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const hoverRing = new THREE.Mesh(hoverRingGeo, hoverRingMat);
    hoverRing.visible = false;
    hoverRing.renderOrder = 13;
    scene.add(hoverRing);

    // Start viewing the full gorgeous Eurasia+Japan panorama so player immediately sees the artwork!
    const cap = Object.values(stateRef.current.cities).find(
      (c) => c.factionId === stateRef.current.playerFactionId
    );
    if (cap) {
      const cw = hexToWorld(cap.col, cap.row, cols, rows);
      const initDist = 95;
      const initBounds = getDynamicBounds(
        initDist,
        camRigRef.current.pitch,
        camRigRef.current.yaw,
        camera.aspect
      );
      const clampedInit = clampCameraTarget(cw.wx * 0.75, cw.wz * 0.75, initBounds);
      camRigRef.current.targetX = clampedInit.x;
      camRigRef.current.targetZ = clampedInit.z;
      camRigRef.current.desiredTargetX = clampedInit.x;
      camRigRef.current.desiredTargetZ = clampedInit.z;
      camRigRef.current.distance = initDist;
      camRigRef.current.desiredDistance = initDist;
    }

    threeRef.current = {
      renderer,
      scene,
      camera,
      terrainMesh,
      overlayMesh,
      waterMesh,
      skirtMesh,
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
      hoverRing,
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

    // 懸停環：滑過城市／設施格時，在地面圖外緣顯示一圈細白環。
    // 只出現在有城市或設施的格子；與已選格子重疊時隱藏（該格的
    // 選取提示以立牌選取環＋六角格選取圈為主，不疊兩種框）。
    // 直接操作既有 mesh，不觸發 React 重繪、不重建看板。
    const updateHoverRing = (hx: { col: number; row: number } | null) => {
      const api = threeRef.current;
      if (!api) return;
      if (!hx) {
        api.hoverRing.visible = false;
        return;
      }
      const curState = stateRef.current;
      const key = hexKey(hx.col, hx.row);
      const tile = curState.tiles[key];
      const isCity = !!tile?.cityId;
      const isImprovement = !!tile && tile.improvement !== 'none' && !tile.cityId;
      if (!tile || (!isCity && !isImprovement) || key === curState.selectedHexKey) {
        api.hoverRing.visible = false;
        return;
      }
      const w = hexToWorld(hx.col, hx.row, curState.mapCols, curState.mapRows);
      const rs = reliefScaleRef.current;
      const wy = Math.max(WATER_Y + 0.18, heightSampler.sampleWorldY(w.wx, w.wz, rs) + 0.34);
      const radius = isCity ? CITY_GROUND_ART_SIZE / 2 : IMPROVEMENT_BOARD_BASE_SIZE / 2;
      api.hoverRing.position.set(w.wx, wy, w.wz);
      api.hoverRing.scale.setScalar(radius);
      api.hoverRing.visible = true;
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
        updateHoverRing(null);
        const panScale = rig.distance * 0.00145;
        const cosY = Math.cos(rig.yaw);
        const sinY = Math.sin(rig.yaw);
        const bounds = getDynamicBounds(rig.desiredDistance, rig.desiredPitch, rig.desiredYaw, camera.aspect);
        const next = clampCameraTarget(
          rig.desiredTargetX - (dx * cosY + dy * sinY) * panScale,
          rig.desiredTargetZ - (-dx * sinY + dy * cosY) * panScale,
          bounds
        );
        rig.desiredTargetX = next.x;
        rig.desiredTargetZ = next.z;
      } else if (dragMode === 'orbit') {
        updateHoverRing(null);
        rig.desiredYaw = clamp(rig.desiredYaw - dx * 0.0055, -0.66, 0.66);
        rig.desiredPitch = clamp(rig.desiredPitch + dy * 0.0055, 0.56, 1.38);
      } else {
        if (e.target !== renderer.domElement) {
          setHoverInfo(null);
          updateHoverRing(null);
          if (hoverHexRef.current !== null) {
            hoverHexRef.current = null;
            rebuildPathPreview(null);
            rebuildRoadHoverPreview(null);
          }
          return;
        }
        const hit = getRaycastHit(e.clientX, e.clientY);
        if (!hit) {
          setHoverInfo(null);
          updateHoverRing(null);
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
        updateHoverRing(tile ? hx : null);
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

    const onPointerLeave = () => {
      setHoverInfo(null);
      updateHoverRing(null);
      if (hoverHexRef.current !== null) {
        hoverHexRef.current = null;
        rebuildPathPreview(null);
        rebuildRoadHoverPreview(null);
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerleave', onPointerLeave);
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
        rig.desiredTargetX += (moveX * cosY + moveZ * sinY) * keySpeed;
        rig.desiredTargetZ += (-moveX * sinY + moveZ * cosY) * keySpeed;
      }
      if (keysDown.has('q')) rig.desiredYaw = clamp(rig.desiredYaw + dt * 1.1, -0.66, 0.66);
      if (keysDown.has('e')) rig.desiredYaw = clamp(rig.desiredYaw - dt * 1.1, -0.66, 0.66);

      // Keep desired target inside dynamic frustum bounds across zoom, orbit, and resize
      const frameBounds = getDynamicBounds(
        rig.desiredDistance,
        rig.desiredPitch,
        rig.desiredYaw,
        camera.aspect
      );
      const clampedDesired = clampCameraTarget(rig.desiredTargetX, rig.desiredTargetZ, frameBounds);
      rig.desiredTargetX = clampedDesired.x;
      rig.desiredTargetZ = clampedDesired.z;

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
      renderer.domElement.removeEventListener('pointerleave', onPointerLeave);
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

    updateTerrainSkirtGeometry(api.skirtMesh.geometry, {
      worldW: WORLD_W,
      worldD: WORLD_D,
      segX: SEG_X,
      segZ: SEG_Z,
      waterY: WATER_Y,
      reliefScale: def.reliefScale,
      sampleWorldY: api.sampler.sampleWorldY,
      waterTintHex: def.waterTint,
    });

    // Update Albedo + Normal Map (4K crisp w/ GPU max cap)
    const mat = api.terrainMesh.material as THREE.MeshStandardMaterial;
    const newAlbedo = buildStyledAlbedoTexture(loadedStyleImg, styleId, state.season, api.maxTexSize, api.maxAniso);
    const newNormal = buildNormalMapTexture(
      loadedStyleImg,
      api.sampler,
      styleId === 'style_b' ? 5.2 : 4.4
    );

    if (mat.map) mat.map.dispose();
    if (mat.normalMap) mat.normalMap.dispose();
    mat.map = newAlbedo;
    mat.normalMap = newNormal;
    mat.roughness = styleId === 'style_b' ? 0.92 : 0.84;
    mat.metalness = 0.04;
    mat.normalScale.set(1.3, 1.3);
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

  // Sync 3D City Walls & Culture Art & Nameplates
  // 城市本體＝石質底座＋城牆環＋城門樓＋瞭望塔＋貼在城內地面主體上
  // 的文化圖（圓形徽章）：城牆城門讓城市一眼看得出是城市，文化圖
  // 是城市的主視覺，兩者結合、不互相遮掉。幾何拼裝模型
  //（createCityModel，已刪除）不再掛上地圖；點選該城格子時，
  // 整張文化圖以立牌形式彈出放大 2.5 倍（同一張圖），取消選取
  // 時收起。立牌只掛在 citiesGroup，從不進入拾取 raycast
  //（getRaycastHit 只對 terrainMesh 做 intersectObject），放大後
  // 也不擋格子點擊。
  useEffect(() => {
    const api = threeRef.current;
    if (!api) return;
    const rs = MAP_STYLES[state.mapStyle ?? 'style_a'].reliefScale;
    disposeObject3D(api.citiesGroup);
    api.citiesGroup.clear();

    for (const city of Object.values(state.cities) as City[]) {
      const faction = state.factions[city.factionId];
      const factionColor = faction?.color ?? '#c98a2c';
      const w = hexToWorld(city.col, city.row, state.mapCols, state.mapRows);
      const wy = Math.max(WATER_Y + 0.08, api.sampler.sampleWorldY(w.wx, w.wz, rs));
      const selected = isCitySelected(state.selectedHexKey, city.col, city.row);

      // 石質底座＋勢力色底環：城市坐在格子上的落點。
      const base = new THREE.Mesh(
        new THREE.CylinderGeometry(1.5, 1.65, 0.18, 24),
        getSharedMat('#d8ceb8', 0.75),
      );
      base.position.set(w.wx, wy + 0.09, w.wz);
      base.castShadow = true;
      base.receiveShadow = true;
      api.citiesGroup.add(base);
      const rim = new THREE.Mesh(
        new THREE.CylinderGeometry(1.68, 1.68, 0.07, 24),
        getSharedMat(factionColor, 0.45, 0.2),
      );
      rim.position.set(w.wx, wy + 0.035, w.wz);
      api.citiesGroup.add(rim);

      // 城牆環（石質，雙面可見）＋城門樓（門柱＋橫樑＋深色城門）
      // ＋兩側瞭望塔（勢力色錐頂）＋後方兩座角塔。
      const wallMat = new THREE.MeshStandardMaterial({
        color: '#aca28e',
        roughness: 0.82,
        side: THREE.DoubleSide,
      });
      const wall = new THREE.Mesh(
        new THREE.CylinderGeometry(CITY_WALL_RADIUS, CITY_WALL_RADIUS + 0.05, CITY_WALL_HEIGHT, 24, 1, true),
        wallMat,
      );
      wall.position.set(w.wx, wy + 0.18 + CITY_WALL_HEIGHT / 2, w.wz);
      wall.castShadow = true;
      api.citiesGroup.add(wall);
      const gateZ = w.wz + CITY_WALL_RADIUS - 0.05;
      const postMat = getSharedMat('#8b8374', 0.82);
      for (const dx of [-0.38, 0.38]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.75, 0.16), postMat);
        post.position.set(w.wx + dx, wy + 0.18 + 0.375, gateZ);
        post.castShadow = true;
        api.citiesGroup.add(post);
      }
      const lintel = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.14, 0.18), postMat);
      lintel.position.set(w.wx, wy + 0.18 + 0.78, gateZ);
      api.citiesGroup.add(lintel);
      const door = new THREE.Mesh(
        new THREE.BoxGeometry(0.6, 0.62, 0.06),
        getSharedMat('#473428', 0.7),
      );
      door.position.set(w.wx, wy + 0.18 + 0.31, gateZ - 0.03);
      api.citiesGroup.add(door);
      for (const [tx, tz] of [
        [-0.62, CITY_WALL_RADIUS - 0.12],
        [0.62, CITY_WALL_RADIUS - 0.12],
        [-1.05, -1.05],
        [1.05, -1.05],
      ] as const) {
        const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.19, 0.85, 8), postMat);
        tower.position.set(w.wx + tx, wy + 0.18 + 0.425, w.wz + tz);
        tower.castShadow = true;
        api.citiesGroup.add(tower);
        const roof = new THREE.Mesh(
          new THREE.ConeGeometry(0.21, 0.3, 8),
          getSharedMat(factionColor, 0.45, 0.2),
        );
        roof.position.set(w.wx + tx, wy + 0.18 + 1.0, w.wz + tz);
        api.citiesGroup.add(roof);
      }

      // 地面文化圖：圓形徽章貼在城內地面主體上（城牆環內），是城市
      // 的主視覺。圖片未載入時先用勢力色圓盤備援，絕不留空白。
      const medallion = getCultureArtMedallion(city.culture);
      if (medallion) {
        const texture = new THREE.CanvasTexture(medallion);
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.needsUpdate = true;
        const disc = new THREE.Mesh(
          new THREE.PlaneGeometry(CITY_GROUND_ART_SIZE, CITY_GROUND_ART_SIZE),
          new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false }),
        );
        disc.rotation.x = -Math.PI / 2;
        disc.position.set(w.wx, wy + 0.19, w.wz);
        disc.renderOrder = 5;
        api.citiesGroup.add(disc);
      } else {
        const disc = new THREE.Mesh(
          new THREE.CircleGeometry(CITY_GROUND_ART_SIZE / 2, 24),
          getSharedMat(factionColor, 0.6, 0.1),
        );
        disc.rotation.x = -Math.PI / 2;
        disc.position.set(w.wx, wy + 0.19, w.wz);
        api.citiesGroup.add(disc);
      }

      // 點選時彈出大立牌：整張文化圖（無邊框）＋獨立細選取環，Sprite
      // 永遠朝向鏡頭。未選取時不彈出，只留城牆＋地面圖；名牌平時在
      // 城牆上方再抬高（CITY_LABEL_BASE_Y，避開鄰格設施圖），點選時
      // 移到立牌頂端之上固定淨空。選取環與地面六角格選取圈不打架：
      // 一個是立牌外緣的圓環（朝向鏡頭），一個是地面上的六角環。
      let labelY = wy + CITY_LABEL_BASE_Y;
      if (shouldShowCityBoard(selected)) {
        const size = getCityBoardSize(city.scale, true);
        const texture = getCityBoardTexture(city.culture, factionColor, city.name);
        if (texture) {
          const mat = new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false });
          // 圖片已就緒的紋理共用快取，標 shared 避免重建時被銷毀；
          // 備援畫布不共用，重建時由 disposeObject3D 正常銷毀。
          if (isCultureArtReady(city.culture)) mat.userData.shared = true;
          const board = new THREE.Sprite(mat);
          board.scale.set(size, size, 1);
          board.position.set(w.wx, wy + getCityBoardCenterY(size), w.wz);
          board.renderOrder = 20;
          api.citiesGroup.add(board);
          // 細選取環：套住立牌外緣，只有點選時出現。環紋理共用快取，
          // 材質標 shared，避免重建時被 disposeObject3D 銷毀。
          const ringTexture = getSelectionRingTexture(factionColor);
          if (ringTexture) {
            const ringSize = getSelectionRingSize(size);
            const ringMat = new THREE.SpriteMaterial({ map: ringTexture, transparent: true, depthWrite: false });
            ringMat.userData.shared = true;
            const ring = new THREE.Sprite(ringMat);
            ring.scale.set(ringSize, ringSize, 1);
            ring.position.set(w.wx, wy + getCityBoardCenterY(size), w.wz);
            ring.renderOrder = 21;
            api.citiesGroup.add(ring);
          }
        }
        labelY = wy + getCityLabelY(size, true);
      }

      const label = createTextSprite(`${city.name} Lv.${city.scale}`, {
        dotColor: factionColor,
        border: faction?.accentColor ?? '#e5b95c',
        fontSize: 24,
        scale: 0.96 + city.scale * 0.06,
      });
      label.position.set(w.wx, labelY, w.wz);
      api.citiesGroup.add(label);
    }
  }, [state.cities, state.factions, state.mapCols, state.mapRows, state.mapStyle, state.selectedHexKey, cultureArtTick]);

  // Sync 3D Improvement Boards
  // 設施本體＝一張設施圖平貼在格子地面上（與地同一平面，像城市
  // 地面文化圖一樣），不再立起來、也不再有小石座：平鋪沒有立牌
  // 邊緣，去背羽化後的邊緣直接融進地形（2026-12-21 無縫修正）。
  // 點選該設施格子時，整張圖才以立牌彈出放大 2.5 倍（同一張圖）
  // ＋一圈細選取環；取消選取時立牌與選取環收起，只留地面圖。
  // 立牌是 Sprite，只掛在 improvementsGroup，從不進入拾取 raycast
  //（getRaycastHit 只對 terrainMesh 做 intersectObject），放大後
  // 也不擋格子點擊。
  useEffect(() => {
    const api = threeRef.current;
    if (!api) return;
    const rs = MAP_STYLES[state.mapStyle ?? 'style_a'].reliefScale;
    // 設施圖版本按風格切換：風格 F 用單棟圖，其餘用場景圖。
    // 本 effect 已依賴 state.mapStyle，切換風格時重建看板。
    const artVariant = getImprovementArtVariant(state.mapStyle ?? 'style_a');
    disposeObject3D(api.improvementsGroup);
    api.improvementsGroup.clear();

    for (const tile of Object.values(state.tiles)) {
      if (tile.improvement === 'none' || tile.cityId) continue;
      const ownerFaction = tile.ownerFactionId ? state.factions[tile.ownerFactionId] : null;
      const ownerColor = ownerFaction?.color ?? '#c98a2c';
      const selected = isImprovementSelected(state.selectedHexKey, tile.col, tile.row);
      const w = hexToWorld(tile.col, tile.row, state.mapCols, state.mapRows);
      const wy = Math.max(WATER_Y + 0.05, api.sampler.sampleWorldY(w.wx, w.wz, rs));

      // 該格文化圈（Voronoi 分區，getCultureAt）：風格 F 單棟圖按文化
      // 分版的擴充口——有專屬圖時用該文化圖，沒有時載入器自動退回
      // 通用版；農田不列入分版（getImprovementCultureId 排除）。
      // 本輪還沒有任何文化專屬圖，全部走通用版，行為與基礎版相同；
      // ensure 先觸發載入（專屬圖／通用版），載好後 tick 會重建看板。
      const tileCulture = getImprovementCultureId(
        tile.improvement,
        getCultureAt(state.cities, tile.col, tile.row),
        artVariant,
      );
      ensureImprovementArt(tile.improvement, artVariant, tileCulture);

      // 設施圖本體：整張圖（無邊框）平貼地面；圖片未載入時先用
      // 勢力色＋設施名的備援畫布，絕不留空白。
      const texture = getImprovementBoardTexture(
        tile.improvement,
        ownerColor,
        IMPROVEMENT_LABELS[tile.improvement],
        artVariant,
        tileCulture,
      );
      if (!texture) continue;
      const groundMat = new THREE.MeshBasicMaterial({
        map: texture,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      });
      // 圖片已就緒的紋理共用快取，標 shared 避免重建時被銷毀；
      // 備援畫布不共用，重建時由 disposeObject3D 正常銷毀。
      if (isImprovementArtReady(tile.improvement, artVariant, tileCulture)) groundMat.userData.shared = true;
      const ground = new THREE.Mesh(
        new THREE.PlaneGeometry(IMPROVEMENT_BOARD_BASE_SIZE, IMPROVEMENT_BOARD_BASE_SIZE),
        groundMat,
      );
      ground.rotation.x = -Math.PI / 2;
      ground.position.set(w.wx, getImprovementGroundY(wy), w.wz);
      ground.renderOrder = 6;
      api.improvementsGroup.add(ground);

      // 點選時彈出大立牌：整張圖（無邊框）＋獨立細選取環，Sprite
      // 永遠朝向鏡頭；未選取時不彈出，只留地面圖。
      if (!selected) continue;
      const size = getImprovementBoardSize(true);
      const mat = new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false });
      // 圖片已就緒的紋理共用快取，標 shared 避免重建時被銷毀；
      // 備援畫布不共用，重建時由 disposeObject3D 正常銷毀。
      if (isImprovementArtReady(tile.improvement, artVariant, tileCulture)) mat.userData.shared = true;
      const board = new THREE.Sprite(mat);
      board.scale.set(size, size, 1);
      board.position.set(w.wx, wy + getImprovementBoardCenterY(size), w.wz);
      board.renderOrder = 19;
      api.improvementsGroup.add(board);
      // 細選取環：套住立牌外緣，只有點選時出現。環紋理共用快取，
      // 材質標 shared，避免重建時被 disposeObject3D 銷毀。
      const ringTexture = getSelectionRingTexture(ownerColor);
      if (ringTexture) {
        const ringSize = getSelectionRingSize(size);
        const ringMat = new THREE.SpriteMaterial({ map: ringTexture, transparent: true, depthWrite: false });
        ringMat.userData.shared = true;
        const ring = new THREE.Sprite(ringMat);
        ring.scale.set(ringSize, ringSize, 1);
        ring.position.set(w.wx, wy + getImprovementBoardCenterY(size), w.wz);
        ring.renderOrder = 20;
        api.improvementsGroup.add(ring);
      }
    }
  }, [state.tiles, state.factions, state.mapCols, state.mapRows, state.mapStyle, state.selectedHexKey, improvementArtTick]);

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
      const factionColor = faction?.color ?? '#c98a2c';
      const accentColor = faction?.accentColor ?? '#ffe59c';
      const spec = UNIT_COSTS[unit.type];
      const iconId = getUnitIconId(unit.type);
      const artReady = isUnitArtReady(iconId);
      const isWorker = unit.type === 'worker';
      const w = hexToWorld(unit.col, unit.row, state.mapCols, state.mapRows);
      const wy = Math.max(WATER_Y + 0.12, api.sampler.sampleWorldY(w.wx, w.wz, rs));

      let group = api.unitMeshes.get(unit.id);
      const corpsTag = unit.armyCorps
        ? unit.armyCorps.divisions.every((d) => d.unitType === 'warship')
          ? `艦${unit.strength >= 10000 ? `${(unit.strength / 10000).toFixed(1)}萬` : `${Math.round(unit.strength / 1000)}千`}`
          : `軍${unit.strength >= 10000 ? `${(unit.strength / 10000).toFixed(1)}萬` : `${Math.round(unit.strength / 1000)}千`}`
        : spec.shortGlyph;
      const needsRebuild =
        !group ||
        group.userData.artReady !== artReady ||
        group.userData.factionColor !== factionColor ||
        group.userData.iconId !== iconId ||
        group.userData.corpsTag !== corpsTag;

      if (needsRebuild || !group) {
        const prevX = group ? group.position.x : w.wx;
        const prevZ = group ? group.position.z : w.wz;
        if (group) {
          disposeObject3D(group);
          api.unitsGroup.remove(group);
        }

        group =
          createUnitTokenGroup(iconId, factionColor, accentColor, isWorker) ??
          createUnitModel(unit.type, factionColor, accentColor);
        group.userData.artReady = artReady;
        group.userData.factionColor = factionColor;
        group.userData.iconId = iconId;
        group.userData.corpsTag = corpsTag;

        const badge = createTextSprite(corpsTag, {
          bg: factionColor,
          border: unit.armyCorps ? '#ffe28a' : '#fff1cc',
          color: '#fffdf5',
          fontSize: unit.armyCorps ? 24 : 28,
          scale: unit.armyCorps ? 0.72 : 0.62,
        });
        badge.position.set(0, artReady ? (isWorker ? 2.52 : 2.75) : 2.08, 0);
        badge.renderOrder = 16;
        group.add(badge);

        group.position.set(prevX, wy + 0.08, prevZ);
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
  }, [state.units, state.factions, state.selectedUnitId, state.mapCols, state.mapRows, state.mapStyle, unitArtTick]);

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
      const factionColor = faction?.color ?? '#c98a2c';
      const accentColor = faction?.accentColor ?? '#ffd670';
      const artReady = isUnitArtReady('caravan');
      const w = hexToWorld(caravan.col, caravan.row, state.mapCols, state.mapRows);
      const wy = Math.max(WATER_Y + 0.12, api.sampler.sampleWorldY(w.wx, w.wz, rs));

      let group = api.caravanMeshes.get(caravan.id);
      const needsRebuild =
        !group ||
        group.userData.artReady !== artReady ||
        group.userData.factionColor !== factionColor;

      if (needsRebuild || !group) {
        const prevX = group ? group.position.x : w.wx;
        const prevZ = group ? group.position.z : w.wz;
        if (group) {
          disposeObject3D(group);
          api.caravansGroup.remove(group);
        }

        group =
          createUnitTokenGroup('caravan', factionColor, accentColor, true) ??
          createCaravanModel(factionColor);
        group.userData.artReady = artReady;
        group.userData.factionColor = factionColor;

        const tag = createTextSprite('商', {
          bg: '#6d4b15',
          border: '#ffd670',
          color: '#fff8de',
          fontSize: 26,
          scale: 0.56,
        });
        tag.position.set(0, artReady ? 2.48 : 1.65, 0);
        tag.renderOrder = 16;
        group.add(tag);

        group.position.set(prevX, wy + 0.08, prevZ);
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

    // Phase W1：同步渲染同勢力輜重運兵輸送隊與路線
    for (const cv of Object.values(state.supplyConvoys ?? {})) {
      const faction = state.factions[cv.factionId];
      const cw = hexToWorld(cv.col, cv.row, state.mapCols, state.mapRows);
      const cy = Math.max(WATER_Y + 0.16, api.sampler.sampleWorldY(cw.wx, cw.wz, rs) + 0.55);
      const tag = createTextSprite('輸', {
        bg: '#1c4d59',
        border: '#7de4ff',
        color: '#e8fbff',
        fontSize: 26,
        scale: 0.58,
      });
      tag.position.set(cw.wx, cy + 1.4, cw.wz);
      tag.renderOrder = 17;
      api.routesGroup.add(tag);

      if (showTradeRoutes && cv.path.length >= 2) {
        const pts: THREE.Vector3[] = [];
        const step = Math.max(1, Math.floor(cv.path.length / 22));
        for (let i = 0; i < cv.path.length; i += step) {
          const p = cv.path[i];
          const pw = hexToWorld(p.col, p.row, state.mapCols, state.mapRows);
          pts.push(
            new THREE.Vector3(
              pw.wx,
              Math.max(WATER_Y + 0.22, api.sampler.sampleWorldY(pw.wx, pw.wz, rs) + 0.5),
              pw.wz
            )
          );
        }
        if (pts.length >= 2) {
          const curve = new THREE.CatmullRomCurve3(pts);
          const geo = new THREE.TubeGeometry(curve, Math.max(12, pts.length * 3), 0.09, 5, false);
          const mat = new THREE.MeshBasicMaterial({
            color: faction ? '#7de4ff' : '#9eefff',
            transparent: true,
            opacity: 0.65,
          });
          const ribbon = new THREE.Mesh(geo, mat);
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
  }, [state.caravans, state.supplyConvoys, state.factions, state.mapCols, state.mapRows, state.mapStyle, showTradeRoutes, unitArtTick]);

  // Rebuild Command Hex Grid ONLY when a player unit is selected (HIDDEN by default!)
  useEffect(() => {
    const api = threeRef.current;
    if (!api) return;
    const rs = MAP_STYLES[state.mapStyle ?? 'style_a'].reliefScale;
    disposeObject3D(api.commandGridGroup);
    api.commandGridGroup.clear();
    disposeObject3D(api.pathPreviewGroup);
    api.pathPreviewGroup.clear();

    // Phase W1：選中己方都市時，顯示該城隨規模變動的腹地半徑淡光圈（Lv.1-2=2、Lv.3-4=3、Lv.5=4）
    if (!selectedUnit && state.selectedHexKey) {
      const selTile = state.tiles[state.selectedHexKey];
      const selCity = selTile?.cityId ? state.cities[selTile.cityId] : undefined;
      if (selCity && selCity.factionId === state.playerFactionId) {
        const radius = getCityWorkingRadius(selCity.scale);
        const centerW = hexToWorld(selCity.col, selCity.row, state.mapCols, state.mapRows);
        const hexStep = WORLD_W / state.mapCols;
        const rWorld = (radius + 0.45) * hexStep;
        const cy = Math.max(WATER_Y + 0.25, api.sampler.sampleWorldY(centerW.wx, centerW.wz, rs) + 0.42);
        const ringGeo = new THREE.RingGeometry(rWorld - 0.18, rWorld, 48);
        ringGeo.rotateX(-Math.PI / 2);
        const ringMat = new THREE.MeshBasicMaterial({
          color: '#ffd975',
          transparent: true,
          opacity: 0.42,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const ring = new THREE.Mesh(ringGeo, ringMat);
        ring.position.set(centerW.wx, cy, centerW.wz);
        ring.renderOrder = 7;
        api.commandGridGroup.add(ring);
      }
    }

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
            top: Math.min(
              window.innerHeight - 110,
              Math.max(
                (containerRef.current?.getBoundingClientRect().top ?? 58) + 8,
                hoverInfo.y + 18
              )
            ),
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
            {MAP_STYLE_PICKER_ORDER.map((id) => (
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
