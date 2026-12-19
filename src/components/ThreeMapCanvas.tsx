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
import { CULTURES, IMPROVEMENT_LABELS, TERRAINS, UNIT_COSTS } from '../data/cultures';
import { EURASIA_RIVERS, fbm2D, getElevationAt } from '../data/eurasiaMap';
import { SPECIALTIES } from '../data/trade';
import type {
  Caravan,
  City,
  CultureId,
  GameState,
  HexTile,
  MapFloatingEffect,
  Season,
  TerrainType,
  Unit,
} from '../types/game';
import {
  getNeighbors,
  getReachableHexes,
  hexKey,
  hexToPixel,
  pixelToHex,
  reconstructPath,
} from '../utils/hex';

interface ThreeMapCanvasProps {
  state: GameState;
  effects: MapFloatingEffect[];
  focusTarget: { col: number; row: number; nonce: number } | null;
  onSelectHex: (col: number, row: number) => void;
  onClearSelection?: () => void;
  onMoveUnit: (unitId: string, col: number, row: number) => void;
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

const HEX_SIZE = 1.0;
const SQRT3 = Math.sqrt(3);
const TEX_W = 2048;
const TEX_H = 1024;
const SEG_X = 320;
const SEG_Z = 140;
const WATER_Y = 0.06;

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function getWorldDims(cols: number, rows: number): { width: number; depth: number; originX: number; originZ: number } {
  const width = (cols + 0.5) * SQRT3 * HEX_SIZE;
  const depth = ((rows - 1) * 1.5 + 2) * HEX_SIZE;
  return {
    width,
    depth,
    originX: -width / 2,
    originZ: -depth / 2,
  };
}

function hexToWorld(col: number, row: number, cols: number, rows: number): { wx: number; wz: number } {
  const { originX, originZ } = getWorldDims(cols, rows);
  const px = hexToPixel(col, row, HEX_SIZE);
  return {
    wx: px.x + originX + HEX_SIZE * SQRT3 * 0.5,
    wz: px.y + originZ + HEX_SIZE,
  };
}

function worldToHex(wx: number, wz: number, cols: number, rows: number): { col: number; row: number } {
  const { originX, originZ } = getWorldDims(cols, rows);
  return pixelToHex(wx - originX - HEX_SIZE * SQRT3 * 0.5, wz - originZ - HEX_SIZE, HEX_SIZE);
}

function mapElevationToY(elev: number, terrain: TerrainType): number {
  if (terrain === 'ocean') {
    return clamp(elev * 2.1, -1.9, -0.26);
  }
  switch (terrain) {
    case 'plains':
      return 0.28 + Math.max(0, elev) * 1.35;
    case 'steppe':
      return 0.36 + Math.max(0, elev) * 1.55;
    case 'forest':
      return 0.42 + Math.max(0, elev) * 1.7;
    case 'desert':
      return 0.34 + Math.max(0, elev) * 1.5;
    case 'tundra':
      return 0.32 + Math.max(0, elev) * 1.3;
    case 'hills':
      return 0.92 + Math.max(0, elev) * 2.35;
    case 'mountain':
      return 2.1 + Math.max(0, elev) * 4.85;
  }
}

/**
 * Bilinear heightfield sampler matching the terrain mesh vertices.
 */
function createHeightSampler(tiles: Record<string, HexTile>, cols: number, rows: number) {
  const grid = new Float32Array(cols * rows);
  const landMask = new Float32Array(cols * rows);

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const tile = tiles[hexKey(c, r)];
      const terrain: TerrainType = tile?.terrain ?? 'ocean';
      const idx = r * cols + c;
      landMask[idx] = terrain === 'ocean' ? 0 : 1;
      const elev = getElevationAt(c, r, terrain);
      grid[idx] = mapElevationToY(elev, terrain);
    }
  }

  // Soft 1-pass box blur to create smooth organic coastlines and mountain skirts
  const smoothed = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const idx = r * cols + c;
      let sum = grid[idx] * 2.4;
      let weight = 2.4;
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (dc === 0 && dr === 0) continue;
          const nc = c + dc;
          const nr = r + dr;
          if (nc >= 0 && nc < cols && nr >= 0 && nr < rows) {
            const w = dc === 0 || dr === 0 ? 0.55 : 0.3;
            sum += grid[nr * cols + nc] * w;
            weight += w;
          }
        }
      }
      smoothed[idx] = sum / weight;
    }
  }

  const { width, depth, originX, originZ } = getWorldDims(cols, rows);

  const sampleUV = (u: number, v: number): number => {
    const fc = clamp(u * (cols - 1), 0, cols - 1.001);
    const fr = clamp(v * (rows - 1), 0, rows - 1.001);
    const c0 = Math.floor(fc);
    const r0 = Math.floor(fr);
    const c1 = Math.min(cols - 1, c0 + 1);
    const r1 = Math.min(rows - 1, r0 + 1);
    const tx = fc - c0;
    const ty = fr - r0;

    const h00 = smoothed[r0 * cols + c0];
    const h10 = smoothed[r0 * cols + c1];
    const h01 = smoothed[r1 * cols + c0];
    const h11 = smoothed[r1 * cols + c1];
    const hx0 = h00 + (h10 - h00) * tx;
    const hx1 = h01 + (h11 - h01) * tx;
    return hx0 + (hx1 - hx0) * ty;
  };

  const sampleLandMask = (u: number, v: number): number => {
    const fc = clamp(u * (cols - 1), 0, cols - 1.001);
    const fr = clamp(v * (rows - 1), 0, rows - 1.001);
    const c0 = Math.floor(fc);
    const r0 = Math.floor(fr);
    const c1 = Math.min(cols - 1, c0 + 1);
    const r1 = Math.min(rows - 1, r0 + 1);
    const tx = fc - c0;
    const ty = fr - r0;
    const m00 = landMask[r0 * cols + c0];
    const m10 = landMask[r0 * cols + c1];
    const m01 = landMask[r1 * cols + c0];
    const m11 = landMask[r1 * cols + c1];
    const mx0 = m00 + (m10 - m00) * tx;
    const mx1 = m01 + (m11 - m01) * tx;
    return mx0 + (mx1 - mx0) * ty;
  };

  const sampleWorld = (wx: number, wz: number): number => {
    const u = (wx - originX) / width;
    const v = (wz - originZ) / depth;
    return sampleUV(u, v);
  };

  return { sampleUV, sampleLandMask, sampleWorld, heightGrid: smoothed };
}

function getBiomeRGB(terrain: TerrainType, season: Season): [number, number, number] {
  if (season === 'winter') {
    switch (terrain) {
      case 'ocean': return [15, 44, 72];
      case 'plains': return [142, 152, 138];
      case 'steppe': return [162, 165, 154];
      case 'forest': return [70, 92, 82];
      case 'desert': return [192, 168, 126];
      case 'hills': return [124, 122, 114];
      case 'mountain': return [196, 202, 208];
      case 'tundra': return [204, 214, 220];
    }
  }
  if (season === 'autumn') {
    switch (terrain) {
      case 'ocean': return [14, 47, 74];
      case 'plains': return [124, 128, 60];
      case 'steppe': return [166, 132, 64];
      case 'forest': return [84, 78, 42];
      case 'desert': return [198, 162, 102];
      case 'hills': return [128, 108, 76];
      case 'mountain': return [116, 106, 94];
      case 'tundra': return [150, 158, 152];
    }
  }
  if (season === 'summer') {
    switch (terrain) {
      case 'ocean': return [12, 48, 78];
      case 'plains': return [72, 122, 48];
      case 'steppe': return [156, 142, 68];
      case 'forest': return [40, 82, 42];
      case 'desert': return [208, 174, 112];
      case 'hills': return [118, 106, 74];
      case 'mountain': return [112, 104, 94];
      case 'tundra': return [134, 146, 142];
    }
  }
  // Spring default — lush Style-A realistic satellite relief palette
  switch (terrain) {
    case 'ocean': return [12, 46, 76];
    case 'plains': return [82, 128, 56];
    case 'steppe': return [150, 142, 74];
    case 'forest': return [46, 86, 48];
    case 'desert': return [200, 166, 108];
    case 'hills': return [116, 106, 76];
    case 'mountain': return [108, 100, 90];
    case 'tundra': return [142, 152, 148];
  }
}

/**
 * Generates high-resolution 2048x1024 Style-A realistic satellite albedo texture with rivers,
 * shallow coastal shelves, mountain snow caps, and organic fbm terrain micro-detail.
 */
function buildTerrainAlbedoTexture(
  state: GameState,
  sampler: ReturnType<typeof createHeightSampler>
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = TEX_W;
  canvas.height = TEX_H;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(TEX_W, TEX_H);
  const data = img.data;

  const cols = state.mapCols;
  const rows = state.mapRows;
  const { width, depth, originX, originZ } = getWorldDims(cols, rows);

  // Precompute integer biome RGB table to avoid allocations per pixel
  const biomeTable: Record<TerrainType, [number, number, number]> = {
    ocean: getBiomeRGB('ocean', state.season),
    plains: getBiomeRGB('plains', state.season),
    steppe: getBiomeRGB('steppe', state.season),
    forest: getBiomeRGB('forest', state.season),
    desert: getBiomeRGB('desert', state.season),
    hills: getBiomeRGB('hills', state.season),
    mountain: getBiomeRGB('mountain', state.season),
    tundra: getBiomeRGB('tundra', state.season),
  };

  for (let py = 0; py < TEX_H; py++) {
    const v = py / (TEX_H - 1);
    const wz = originZ + v * depth;
    for (let px = 0; px < TEX_W; px++) {
      const u = px / (TEX_W - 1);
      const wx = originX + u * width;

      const hx = worldToHex(wx, wz, cols, rows);
      const col = clamp(hx.col, 0, cols - 1);
      const row = clamp(hx.row, 0, rows - 1);
      const tile = state.tiles[hexKey(col, row)];
      const terrain: TerrainType = tile?.terrain ?? 'ocean';

      const landMask = sampler.sampleLandMask(u, v);
      const heightY = sampler.sampleUV(u, v);
      const micro = fbm2D(u * 68 + 2.1, v * 34 + 6.7, 3);
      const ridge = fbm2D(u * 32 + 12.3, v * 16 + 3.4, 2);

      let r = 0;
      let g = 0;
      let b = 0;

      if (landMask < 0.42) {
        // Ocean: deep abyss -> mid sapphire -> turquoise continental shelf
        const shelf = clamp((landMask + 0.08) / 0.5, 0, 1);
        const depthShade = clamp((heightY + 1.8) / 1.5, 0, 1);
        const deepR = 8;
        const deepG = 32;
        const deepB = 58;
        const shallowR = 36;
        const shallowG = 114;
        const shallowB = 136;
        const mix = clamp(shelf * 0.72 + depthShade * 0.28 + micro * 0.07, 0, 1);
        r = deepR + (shallowR - deepR) * mix;
        g = deepG + (shallowG - deepG) * mix;
        b = deepB + (shallowB - deepB) * mix;

        // Subtle shoreline surf highlight
        if (landMask > 0.34) {
          const foam = (landMask - 0.34) / 0.08;
          r += foam * 48;
          g += foam * 58;
          b += foam * 54;
        }
      } else {
        const base = biomeTable[terrain === 'ocean' ? 'plains' : terrain];
        r = base[0];
        g = base[1];
        b = base[2];

        // Organic satellite detail shading
        const variation = micro * 24 + ridge * 14;
        r += variation * 0.9;
        g += variation;
        b += variation * 0.7;

        // Sand ripples in desert
        if (terrain === 'desert') {
          const dune = Math.sin(u * 210 + v * 75 + micro * 3.5) * 10;
          r += dune;
          g += dune * 0.85;
          b += dune * 0.55;
        }

        // Lush valley tint along lowlands & elevation-based mountain snow caps
        if (heightY > 2.2) {
          // Rock -> Alpine Scree -> Snow Cap
          const rockT = clamp((heightY - 2.2) / 1.8, 0, 1);
          r = r + (116 - r) * rockT;
          g = g + (108 - g) * rockT;
          b = b + (98 - b) * rockT;

          const snowLine = state.season === 'winter' ? 2.65 : state.season === 'autumn' ? 3.5 : 3.9;
          if (heightY > snowLine - micro * 0.55) {
            const snowT = clamp((heightY - (snowLine - micro * 0.55)) / 0.95, 0, 1);
            r = r + (236 - r) * snowT;
            g = g + (242 - g) * snowT;
            b = b + (248 - b) * snowT;
          }
        } else if (landMask < 0.68) {
          // Warm coastal sand/beach edge
          const beach = (0.68 - landMask) / 0.26;
          r = r + (182 - r) * beach * 0.35;
          g = g + (168 - g) * beach * 0.35;
          b = b + (122 - b) * beach * 0.35;
        }

        // Ambient shading near steep slopes (pseudo hillshade enhancement)
        const hRight = sampler.sampleUV(Math.min(1, u + 0.0025), v);
        const hDown = sampler.sampleUV(u, Math.min(1, v + 0.004));
        const slope = (heightY - hRight) * 28 + (heightY - hDown) * 20;
        r += slope * 9;
        g += slope * 8.5;
        b += slope * 7.5;
      }

      const off = (py * TEX_W + px) * 4;
      data[off] = clamp(Math.round(r), 0, 255);
      data[off + 1] = clamp(Math.round(g), 0, 255);
      data[off + 2] = clamp(Math.round(b), 0, 255);
      data[off + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);

  // Draw smooth azure rivers with fertile valley halos
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const river of EURASIA_RIVERS) {
    if (river.points.length < 2) continue;
    const pts = river.points.map((p) => {
      const w = hexToWorld(p.col, p.row, cols, rows);
      return {
        x: ((w.wx - originX) / width) * TEX_W,
        y: ((w.wz - originZ) / depth) * TEX_H,
      };
    });

    const traceRiver = () => {
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length - 1; i++) {
        const mx = (pts[i].x + pts[i + 1].x) * 0.5;
        const my = (pts[i].y + pts[i + 1].y) * 0.5;
        ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
      }
      ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
    };

    // Fertile riverbank glow
    traceRiver();
    ctx.strokeStyle = 'rgba(72, 128, 66, 0.36)';
    ctx.lineWidth = 10;
    ctx.stroke();

    // Riverbank shadow edge
    traceRiver();
    ctx.strokeStyle = 'rgba(18, 62, 86, 0.55)';
    ctx.lineWidth = 5;
    ctx.stroke();

    // Bright water channel
    traceRiver();
    ctx.strokeStyle = state.season === 'winter' ? '#92b6c8' : '#3ba2c9';
    ctx.lineWidth = 2.6;
    ctx.stroke();
  }
  ctx.restore();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Generates transparent overlay texture containing ONLY faction tints, outer borders,
 * paved roads, and optional wild resource medallions — NO hex grid lines by default!
 */
function buildOverlayTexture(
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
  const { width, depth, originX, originZ } = getWorldDims(cols, rows);
  const scaleX = TEX_W / width;
  const scaleZ = TEX_H / depth;

  const toCanvas = (wx: number, wz: number) => ({
    x: (wx - originX) * scaleX,
    y: (wz - originZ) * scaleZ,
  });

  // 1. Subtle faction territory fill + crisp outer national border edges
  const hexCornersOffset = (size: number) => {
    const pts: Array<{ dx: number; dz: number }> = [];
    for (let i = 0; i < 6; i++) {
      const ang = (Math.PI / 180) * (60 * i - 30);
      pts.push({ dx: Math.cos(ang) * size, dz: Math.sin(ang) * size });
    }
    return pts;
  };
  const corners = hexCornersOffset(HEX_SIZE * 1.03);

  // Mapping from getNeighbors order to corresponding hex edge corner pairs
  // Odd-r neighbor order in hex.ts: [E, NE, NW, W, SW, SE]
  const drawTerritoryEdges = (col: number, row: number, color: string) => {
    const isOdd = (row & 1) === 1;
    const deltas: Array<[number, number, number, number]> = isOdd
      ? [
          [1, 0, 0, 1],    // E
          [1, -1, 5, 0],   // NE
          [0, -1, 4, 5],   // NW
          [-1, 0, 3, 4],   // W
          [0, 1, 2, 3],    // SW
          [1, 1, 1, 2],    // SE
        ]
      : [
          [1, 0, 0, 1],    // E
          [0, -1, 5, 0],   // NE
          [-1, -1, 4, 5],  // NW
          [-1, 0, 3, 4],   // W
          [-1, 1, 2, 3],   // SW
          [0, 1, 1, 2],    // SE
        ];

    const center = hexToWorld(col, row, cols, rows);
    const tile = state.tiles[hexKey(col, row)];
    if (!tile || !tile.ownerFactionId) return;

    ctx.strokeStyle = color;
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';

    for (const [dc, dr, cA, cB] of deltas) {
      const nc = col + dc;
      const nr = row + dr;
      const neighbor = nc >= 0 && nc < cols && nr >= 0 && nr < rows ? state.tiles[hexKey(nc, nr)] : undefined;
      if (neighbor?.ownerFactionId === tile.ownerFactionId) continue;

      const pA = toCanvas(center.wx + corners[cA].dx, center.wz + corners[cA].dz);
      const pB = toCanvas(center.wx + corners[cB].dx, center.wz + corners[cB].dz);
      ctx.beginPath();
      ctx.moveTo(pA.x, pA.y);
      ctx.lineTo(pB.x, pB.y);
      ctx.stroke();
    }
  };

  for (const tile of Object.values(state.tiles)) {
    if (!tile.ownerFactionId) continue;
    const faction = state.factions[tile.ownerFactionId];
    if (!faction) continue;

    const w = hexToWorld(tile.col, tile.row, cols, rows);
    const p = toCanvas(w.wx, w.wz);

    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const cp = toCanvas(w.wx + corners[i].dx, w.wz + corners[i].dz);
      if (i === 0) ctx.moveTo(cp.x, cp.y);
      else ctx.lineTo(cp.x, cp.y);
    }
    ctx.closePath();
    ctx.globalAlpha = 0.14;
    ctx.fillStyle = faction.color;
    ctx.fill();

    ctx.globalAlpha = 0.85;
    drawTerritoryEdges(tile.col, tile.row, faction.accentColor ?? faction.color);
    // Avoid unused warning for p
    void p;
  }

  // 2. Stone-paved Eurasian roads connecting adjacent road/city/caravanserai tiles
  ctx.globalAlpha = 1;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const tile of Object.values(state.tiles)) {
    if (!tile.hasRoad && !tile.cityId && tile.improvement !== 'caravanserai') continue;
    const wA = hexToWorld(tile.col, tile.row, cols, rows);
    const pA = toCanvas(wA.wx, wA.wz);

    const neighbors = getNeighbors(tile.col, tile.row, cols, rows);
    for (const n of neighbors) {
      if (n.row < tile.row || (n.row === tile.row && n.col <= tile.col)) continue;
      const nt = state.tiles[hexKey(n.col, n.row)];
      if (!nt || (!nt.hasRoad && !nt.cityId && nt.improvement !== 'caravanserai')) continue;

      const wB = hexToWorld(n.col, n.row, cols, rows);
      const pB = toCanvas(wB.wx, wB.wz);

      ctx.beginPath();
      ctx.moveTo(pA.x, pA.y);
      ctx.lineTo(pB.x, pB.y);
      ctx.strokeStyle = 'rgba(42, 28, 16, 0.72)';
      ctx.lineWidth = 4.2;
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(pA.x, pA.y);
      ctx.lineTo(pB.x, pB.y);
      ctx.strokeStyle = '#e7c98e';
      ctx.lineWidth = 2.1;
      ctx.stroke();
    }
  }

  // 3. Optional wild regional specialty medallions
  if (showResources) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const tile of Object.values(state.tiles)) {
      if (!tile.resourceSpecialtyId || tile.cityId) continue;
      const spec = SPECIALTIES[tile.resourceSpecialtyId];
      if (!spec) continue;
      const w = hexToWorld(tile.col, tile.row, cols, rows);
      const p = toCanvas(w.wx, w.wz);

      ctx.beginPath();
      ctx.arc(p.x, p.y, 7.5, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(20, 14, 10, 0.85)';
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = spec.color;
      ctx.stroke();

      ctx.fillStyle = spec.color;
      ctx.font = 'bold 8.5px "Noto Serif TC", sans-serif';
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
    bg = 'rgba(18, 14, 10, 0.82)',
    border = 'rgba(229, 185, 92, 0.72)',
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

  // Rounded badge background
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
  const worldH = 1.9 * scale;
  sprite.scale.set(worldH * aspect, worldH, 1);
  sprite.renderOrder = 25;
  return sprite;
}

function createCityModel(culture: CultureId, factionColor: string, cityScale: number): THREE.Group {
  const group = new THREE.Group();
  const s = 0.72 + cityScale * 0.12;
  const accentMat = new THREE.MeshStandardMaterial({ color: factionColor, roughness: 0.45, metalness: 0.18 });
  const stoneMat = new THREE.MeshStandardMaterial({ color: '#d8ceb8', roughness: 0.75 });
  const roofDarkMat = new THREE.MeshStandardMaterial({ color: '#473428', roughness: 0.7 });
  const goldMat = new THREE.MeshStandardMaterial({ color: '#e6b852', roughness: 0.35, metalness: 0.55 });

  // Shared circular stone plinth
  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(1.15 * s, 1.32 * s, 0.35 * s, 10),
    stoneMat
  );
  base.position.y = 0.17 * s;
  base.castShadow = true;
  base.receiveShadow = true;
  group.add(base);

  if (culture === 'mongol') {
    // Royal golden-ivory yurt encampment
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

    // Side smaller gers
    for (const [ox, oz] of [[-0.65, 0.42], [0.68, 0.32]]) {
      const gw = new THREE.Mesh(new THREE.CylinderGeometry(0.26 * s, 0.28 * s, 0.28 * s, 8), stoneMat);
      gw.position.set(ox * s, 0.46 * s, oz * s);
      group.add(gw);
      const gd = new THREE.Mesh(new THREE.ConeGeometry(0.3 * s, 0.22 * s, 8), roofDarkMat);
      gd.position.set(ox * s, 0.7 * s, oz * s);
      group.add(gd);
    }
  } else if (culture === 'chinese') {
    // Walled city with tiered pagoda palace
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
    // Turquoise dome mosque with flanking minarets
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
    // European stone keep with corner towers & spires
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
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const minimapRef = useRef<HTMLCanvasElement | null>(null);

  const [showResources, setShowResources] = useState(true);
  const [showTradeRoutes, setShowTradeRoutes] = useState(true);
  const [hoverInfo, setHoverInfo] = useState<{
    col: number;
    row: number;
    x: number;
    y: number;
    tile: HexTile;
  } | null>(null);
  const [popups, setPopups] = useState<PopupScreenItem[]>([]);

  // Refs holding mutable latest props/state for animation loop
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

  // Camera rig state
  const camRigRef = useRef({
    targetX: 48,
    targetZ: -20,
    desiredTargetX: 48,
    desiredTargetZ: -20,
    distance: 76,
    desiredDistance: 76,
    pitch: 0.92, // radians from horizontal (~53°)
    desiredPitch: 0.92,
    yaw: 0,
    desiredYaw: 0,
  });

  // Three.js scene object refs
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
    sampler: ReturnType<typeof createHeightSampler>;
    unitMeshes: Map<string, THREE.Group>;
    caravanMeshes: Map<string, THREE.Group>;
    unitTweens: Map<string, TweenPos>;
    caravanTweens: Map<string, TweenPos>;
  } | null>(null);

  // Reachable hexes for currently selected player unit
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
  const lastSeasonRef = useRef<Season | null>(null);

  // Reusable height sampler (computed once per map dimensions / initial world load)
  const heightSampler = useMemo(
    () => createHeightSampler(state.tiles, state.mapCols, state.mapRows),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state.mapCols, state.mapRows, state.started]
  );

  // Focus camera helper
  const jumpCameraToHex = useCallback(
    (col: number, row: number, dist?: number) => {
      const w = hexToWorld(col, row, stateRef.current.mapCols, stateRef.current.mapRows);
      const rig = camRigRef.current;
      const dims = getWorldDims(stateRef.current.mapCols, stateRef.current.mapRows);
      rig.desiredTargetX = clamp(w.wx, -dims.width * 0.44, dims.width * 0.44);
      rig.desiredTargetZ = clamp(w.wz, -dims.depth * 0.42, dims.depth * 0.42);
      if (typeof dist === 'number') {
        rig.desiredDistance = clamp(dist, 16, 155);
      }
    },
    []
  );

  const resetCamera = useCallback(() => {
    const cap = Object.values(stateRef.current.cities).find(
      (c) => c.factionId === stateRef.current.playerFactionId
    );
    const rig = camRigRef.current;
    rig.desiredPitch = 0.9;
    rig.desiredYaw = 0;
    rig.desiredDistance = 78;
    if (cap) {
      jumpCameraToHex(cap.col, cap.row, 68);
    } else {
      rig.desiredTargetX = 0;
      rig.desiredTargetZ = 0;
    }
  }, [jumpCameraToHex]);

  // Apply focus target changes from App
  useEffect(() => {
    if (!focusTarget) return;
    jumpCameraToHex(focusTarget.col, focusTarget.row, Math.min(camRigRef.current.desiredDistance, 56));
  }, [focusTarget, jumpCameraToHex]);

  // Initialize Three.js WebGL scene once
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const cols = stateRef.current.mapCols;
    const rows = stateRef.current.mapRows;
    const { width, depth, originX, originZ } = getWorldDims(cols, rows);

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#6b8ea6');
    scene.fog = new THREE.FogExp2('#88a8bd', 0.0021);

    const camera = new THREE.PerspectiveCamera(
      44,
      container.clientWidth / Math.max(1, container.clientHeight),
      0.5,
      620
    );

    // Cinematic warm sunlight + sky/ground hemisphere bounce
    const hemiLight = new THREE.HemisphereLight('#d6ecff', '#5e4c36', 0.72);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight('#ffe4ba', 1.68);
    sunLight.position.set(110, 145, 85);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.set(2048, 2048);
    sunLight.shadow.camera.left = -220;
    sunLight.shadow.camera.right = 220;
    sunLight.shadow.camera.top = 110;
    sunLight.shadow.camera.bottom = -110;
    sunLight.shadow.camera.near = 20;
    sunLight.shadow.camera.far = 360;
    sunLight.shadow.bias = -0.0006;
    scene.add(sunLight);

    const fillLight = new THREE.DirectionalLight('#7da7cc', 0.35);
    fillLight.position.set(-140, 70, -90);
    scene.add(fillLight);

    // Build displaced 3D terrain mesh
    const terrainGeo = new THREE.PlaneGeometry(width, depth, SEG_X, SEG_Z);
    terrainGeo.rotateX(-Math.PI / 2);
    const posAttr = terrainGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < posAttr.count; i++) {
      const wx = posAttr.getX(i);
      const wz = posAttr.getZ(i);
      const y = heightSampler.sampleWorld(wx, wz);
      posAttr.setY(i, y);
    }
    terrainGeo.computeVertexNormals();

    const albedoTex = buildTerrainAlbedoTexture(stateRef.current, heightSampler);
    lastSeasonRef.current = stateRef.current.season;
    const terrainMat = new THREE.MeshStandardMaterial({
      map: albedoTex,
      roughness: 0.88,
      metalness: 0.04,
    });
    const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
    terrainMesh.receiveShadow = true;
    terrainMesh.castShadow = false;
    scene.add(terrainMesh);

    // Elevated transparent overlay mesh (territory borders + roads + optional wild resources)
    const overlayGeo = terrainGeo.clone();
    const oPos = overlayGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < oPos.count; i++) {
      oPos.setY(i, oPos.getY(i) + 0.08);
    }
    overlayGeo.computeVertexNormals();

    const overlayTex = buildOverlayTexture(stateRef.current, true);
    const overlayMat = new THREE.MeshBasicMaterial({
      map: overlayTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const overlayMesh = new THREE.Mesh(overlayGeo, overlayMat);
    overlayMesh.renderOrder = 3;
    scene.add(overlayMesh);

    // Semi-transparent 3D Water Plane
    const waterGeo = new THREE.PlaneGeometry(width * 1.45, depth * 1.65);
    waterGeo.rotateX(-Math.PI / 2);
    const waterMat = new THREE.MeshStandardMaterial({
      color: '#1b6d8f',
      transparent: true,
      opacity: 0.42,
      roughness: 0.16,
      metalness: 0.48,
      depthWrite: false,
    });
    const waterMesh = new THREE.Mesh(waterGeo, waterMat);
    waterMesh.position.y = WATER_Y;
    waterMesh.renderOrder = 1;
    scene.add(waterMesh);

    // Winter Snow Particle System
    const snowCount = 900;
    const snowPositions = new Float32Array(snowCount * 3);
    for (let i = 0; i < snowCount; i++) {
      snowPositions[i * 3] = (Math.random() - 0.5) * width;
      snowPositions[i * 3 + 1] = 2 + Math.random() * 44;
      snowPositions[i * 3 + 2] = (Math.random() - 0.5) * depth;
    }
    const snowGeo = new THREE.BufferGeometry();
    snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPositions, 3));
    const snowMat = new THREE.PointsMaterial({
      color: '#f2f7fc',
      size: 0.72,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });
    const snowPoints = new THREE.Points(snowGeo, snowMat);
    snowPoints.visible = stateRef.current.season === 'winter';
    scene.add(snowPoints);

    // Dynamic entity groups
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

    // Selection ring around active selectedHexKey
    const ringGeo = new THREE.RingGeometry(0.95, 1.24, 32);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: '#ffe078',
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const selectionRing = new THREE.Mesh(ringGeo, ringMat);
    selectionRing.visible = false;
    selectionRing.renderOrder = 14;
    scene.add(selectionRing);

    // Initialize camera centered on player's capital
    const cap = Object.values(stateRef.current.cities).find(
      (c) => c.factionId === stateRef.current.playerFactionId
    );
    if (cap) {
      const cw = hexToWorld(cap.col, cap.row, cols, rows);
      camRigRef.current.targetX = cw.wx;
      camRigRef.current.targetZ = cw.wz;
      camRigRef.current.desiredTargetX = cw.wx;
      camRigRef.current.desiredTargetZ = cw.wz;
      camRigRef.current.distance = 62;
      camRigRef.current.desiredDistance = 62;
    } else {
      camRigRef.current.targetX = originX + width * 0.5;
      camRigRef.current.targetZ = originZ + depth * 0.5;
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

    // --- Input Handling (Pan / Tilt / Zoom / Raycast Click) ---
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

      const pts = path.map((p) => {
        const w = hexToWorld(p.col, p.row, curState.mapCols, curState.mapRows);
        const y = Math.max(WATER_Y + 0.2, heightSampler.sampleWorld(w.wx, w.wz) + 0.36);
        return new THREE.Vector3(w.wx, y, w.wz);
      });
      const curve = new THREE.CatmullRomCurve3(pts);
      const tubeGeo = new THREE.TubeGeometry(curve, Math.max(12, path.length * 4), 0.22, 6, false);
      const tubeMat = new THREE.MeshBasicMaterial({
        color: '#ffe375',
        transparent: true,
        opacity: 0.92,
      });
      const tube = new THREE.Mesh(tubeGeo, tubeMat);
      tube.renderOrder = 16;
      pathPreviewGroup.add(tube);

      const dest = pts[pts.length - 1];
      const dot = new THREE.Mesh(
        new THREE.SphereGeometry(0.42, 10, 10),
        new THREE.MeshBasicMaterial({ color: '#fff3a6' })
      );
      dot.position.copy(dest);
      dot.renderOrder = 17;
      pathPreviewGroup.add(dot);
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button === 2) {
        dragMode = 'orbit';
      } else if (e.button === 0) {
        dragMode = 'pan';
      }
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
          -width * 0.46,
          width * 0.46
        );
        rig.desiredTargetZ = clamp(
          rig.desiredTargetZ - (-dx * sinY + dy * cosY) * panScale,
          -depth * 0.44,
          depth * 0.44
        );
      } else if (dragMode === 'orbit') {
        rig.desiredYaw = clamp(rig.desiredYaw - dx * 0.0055, -0.66, 0.66);
        rig.desiredPitch = clamp(rig.desiredPitch + dy * 0.0055, 0.56, 1.36);
      } else {
        // Hover tooltip & movement path preview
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
        if (hx.col < 0 || hx.col >= cols || hx.row < 0 || hx.row >= rows) {
          setHoverInfo(null);
          return;
        }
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
      if (hx.col < 0 || hx.col >= cols || hx.row < 0 || hx.row >= rows) {
        onClearSelectionRef.current?.();
        return;
      }
      const key = hexKey(hx.col, hx.row);
      const curState = stateRef.current;
      const tile = curState.tiles[key];
      if (!tile) return;

      // If clicking empty ocean without a city/unit -> close contextual panel
      if (tile.terrain === 'ocean' && !tile.cityId) {
        onClearSelectionRef.current?.();
        return;
      }

      // If a player unit is selected and clicked hex is reachable (and not its own spot) -> issue move!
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
      const rig = camRigRef.current;
      rig.desiredDistance = clamp(rig.desiredDistance + e.deltaY * 0.045, 16, 155);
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
      camera.aspect = container.clientWidth / Math.max(1, container.clientHeight);
      camera.updateProjectionMatrix();
      renderer.setSize(container.clientWidth, container.clientHeight);
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('wheel', onWheel, { passive: false });
    renderer.domElement.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('resize', onResize);

    // --- Main Animation Loop ---
    let animId = 0;
    let lastTime = performance.now();
    const tmpVec = new THREE.Vector3();

    const animate = (now: number) => {
      animId = requestAnimationFrame(animate);
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      const rig = camRigRef.current;

      // Keyboard WASD/Arrow pan & Q/E yaw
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
          -width * 0.46,
          width * 0.46
        );
        rig.desiredTargetZ = clamp(
          rig.desiredTargetZ + (-moveX * sinY + moveZ * cosY) * keySpeed,
          -depth * 0.44,
          depth * 0.44
        );
      }
      if (keysDown.has('q')) rig.desiredYaw = clamp(rig.desiredYaw + dt * 1.1, -0.66, 0.66);
      if (keysDown.has('e')) rig.desiredYaw = clamp(rig.desiredYaw - dt * 1.1, -0.66, 0.66);

      // Smooth exponential damping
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
      camera.lookAt(rig.targetX, 0.5, rig.targetZ);

      // Subtle water shimmer
      waterMesh.position.y = WATER_Y + Math.sin(now * 0.0014) * 0.035;

      // Pulse selection ring
      if (selectionRing.visible) {
        const pulse = 1 + Math.sin(now * 0.0055) * 0.09;
        selectionRing.scale.set(pulse, 1, pulse);
      }

      // Animate drifting winter snow
      if (snowPoints.visible) {
        const sAttr = snowPoints.geometry.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < sAttr.count; i++) {
          let sy = sAttr.getY(i) - dt * 4.5;
          let sx = sAttr.getX(i) + Math.sin(now * 0.001 + i) * dt * 0.8;
          if (sy < 0.5) {
            sy = 42 + Math.random() * 8;
            sx = (Math.random() - 0.5) * width;
          }
          sAttr.setX(i, sx);
          sAttr.setY(i, sy);
        }
        sAttr.needsUpdate = true;
      }

      // Tween unit & caravan positions smoothly over the 3D relief
      const api = threeRef.current;
      if (api) {
        for (const [uid, mesh] of api.unitMeshes.entries()) {
          const tw = api.unitTweens.get(uid);
          if (tw) {
            const p = clamp((now - tw.startTime) / tw.duration, 0, 1);
            const ease = 1 - Math.pow(1 - p, 3);
            const wx = tw.fromX + (tw.toX - tw.fromX) * ease;
            const wz = tw.fromZ + (tw.toZ - tw.fromZ) * ease;
            const wy = Math.max(WATER_Y + 0.1, api.sampler.sampleWorld(wx, wz));
            mesh.position.set(wx, wy + 0.35 + Math.sin(p * Math.PI) * 0.65, wz);
            if (p >= 1) api.unitTweens.delete(uid);
          } else {
            mesh.position.y = Math.max(WATER_Y + 0.1, api.sampler.sampleWorld(mesh.position.x, mesh.position.z)) + 0.35 + Math.sin(now * 0.004) * 0.08;
          }
        }

        for (const [cid, mesh] of api.caravanMeshes.entries()) {
          const tw = api.caravanTweens.get(cid);
          if (tw) {
            const p = clamp((now - tw.startTime) / tw.duration, 0, 1);
            const ease = 1 - Math.pow(1 - p, 3);
            const wx = tw.fromX + (tw.toX - tw.fromX) * ease;
            const wz = tw.fromZ + (tw.toZ - tw.fromZ) * ease;
            const wy = Math.max(WATER_Y + 0.1, api.sampler.sampleWorld(wx, wz));
            mesh.position.set(wx, wy + 0.38, wz);
            if (p >= 1) api.caravanTweens.delete(cid);
          }
        }
      }

      // Project floating world popups to screen coords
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
          const wy = heightSampler.sampleWorld(w.wx, w.wz) + 2.6 + p * 4.5;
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

      disposeObject3D(scene);
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      threeRef.current = null;
    };
  }, [heightSampler]);

  // Rebuild seasonal albedo texture only when season changes
  useEffect(() => {
    const api = threeRef.current;
    if (!api) return;
    if (lastSeasonRef.current === state.season) return;
    lastSeasonRef.current = state.season;

    const newTex = buildTerrainAlbedoTexture(state, api.sampler);
    const mat = api.terrainMesh.material as THREE.MeshStandardMaterial;
    if (mat.map) mat.map.dispose();
    mat.map = newTex;
    mat.needsUpdate = true;
    api.snowPoints.visible = state.season === 'winter';
  }, [state.season, state]);

  // Rebuild overlay texture (territory borders + roads + optional wild resources)
  useEffect(() => {
    const api = threeRef.current;
    if (!api) return;
    const newOverlay = buildOverlayTexture(state, showResources);
    const mat = api.overlayMesh.material as THREE.MeshBasicMaterial;
    if (mat.map) mat.map.dispose();
    mat.map = newOverlay;
    mat.needsUpdate = true;
  }, [state.tiles, state.factions, showResources, state]);

  // Sync 3D City Landmarks & Nameplates
  useEffect(() => {
    const api = threeRef.current;
    if (!api) return;
    disposeObject3D(api.citiesGroup);
    api.citiesGroup.clear();

    for (const city of Object.values(state.cities) as City[]) {
      const faction = state.factions[city.factionId];
      const w = hexToWorld(city.col, city.row, state.mapCols, state.mapRows);
      const wy = Math.max(WATER_Y + 0.08, api.sampler.sampleWorld(w.wx, w.wz));

      const model = createCityModel(city.culture, faction?.color ?? '#c98a2c', city.scale);
      model.position.set(w.wx, wy - 0.08, w.wz);
      api.citiesGroup.add(model);

      const label = createTextSprite(`${city.name} Lv.${city.scale}`, {
        dotColor: faction?.color ?? '#e5b95c',
        border: faction?.accentColor ?? '#e5b95c',
        fontSize: 24,
        scale: 0.92 + city.scale * 0.05,
      });
      label.position.set(w.wx, wy + 2.9 + city.scale * 0.28, w.wz);
      api.citiesGroup.add(label);
    }
  }, [state.cities, state.factions, state.mapCols, state.mapRows]);

  // Sync 3D Improvement Miniatures
  useEffect(() => {
    const api = threeRef.current;
    if (!api) return;
    disposeObject3D(api.improvementsGroup);
    api.improvementsGroup.clear();

    const makeImpMesh = (tile: HexTile) => {
      switch (tile.improvement) {
        case 'farm':
        case 'irrigation_canal':
          return new THREE.Mesh(
            new THREE.BoxGeometry(0.95, 0.14, 0.95),
            new THREE.MeshStandardMaterial({
              color: tile.improvement === 'irrigation_canal' ? '#39a3cc' : '#85b34f',
              roughness: 0.72,
            })
          );
        case 'pasture':
        case 'horse_breeding':
          return new THREE.Mesh(
            new THREE.CylinderGeometry(0.45, 0.5, 0.22, 6),
            new THREE.MeshStandardMaterial({
              color: tile.improvement === 'horse_breeding' ? '#c98a2c' : '#a99e5b',
              roughness: 0.78,
            })
          );
        case 'village':
        case 'market':
        case 'caravanserai':
          return new THREE.Mesh(
            new THREE.BoxGeometry(0.62, 0.42, 0.62),
            new THREE.MeshStandardMaterial({
              color: tile.improvement === 'caravanserai' ? '#e0b04e' : '#c8a87e',
              roughness: 0.65,
            })
          );
        case 'academy':
        case 'citadel':
          return new THREE.Mesh(
            new THREE.ConeGeometry(0.42, 0.85, 6),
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
      const wy = Math.max(WATER_Y + 0.05, api.sampler.sampleWorld(w.wx, w.wz));
      mesh.position.set(w.wx, wy + 0.16, w.wz);
      mesh.castShadow = true;
      api.improvementsGroup.add(mesh);
    }
  }, [state.tiles, state.mapCols, state.mapRows]);

  // Sync 3D Units with smooth tweening
  useEffect(() => {
    const api = threeRef.current;
    if (!api) return;
    const now = performance.now();
    const aliveIds = new Set<string>();

    for (const unit of Object.values(state.units) as Unit[]) {
      aliveIds.add(unit.id);
      const faction = state.factions[unit.factionId];
      const spec = UNIT_COSTS[unit.type];
      const w = hexToWorld(unit.col, unit.row, state.mapCols, state.mapRows);
      const wy = Math.max(WATER_Y + 0.1, api.sampler.sampleWorld(w.wx, w.wz));

      let group = api.unitMeshes.get(unit.id);
      if (!group) {
        group = new THREE.Group();
        const disc = new THREE.Mesh(
          new THREE.CylinderGeometry(0.76, 0.86, 0.28, 18),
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
          scale: 0.82,
        });
        badge.position.set(0, 1.35, 0);
        group.add(badge);

        group.position.set(w.wx, wy + 0.35, w.wz);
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

      // Highlight ring on selected player unit
      const isSelected = unit.id === state.selectedUnitId;
      group.scale.setScalar(isSelected ? 1.18 : 1.0);
    }

    for (const [id, mesh] of api.unitMeshes.entries()) {
      if (!aliveIds.has(id)) {
        disposeObject3D(mesh);
        api.unitsGroup.remove(mesh);
        api.unitMeshes.delete(id);
        api.unitTweens.delete(id);
      }
    }
  }, [state.units, state.factions, state.selectedUnitId, state.mapCols, state.mapRows]);

  // Sync 3D Trade Caravans & Glowing Trade Route Ribbons
  useEffect(() => {
    const api = threeRef.current;
    if (!api) return;
    const now = performance.now();
    const aliveIds = new Set<string>();

    disposeObject3D(api.routesGroup);
    api.routesGroup.clear();

    for (const caravan of Object.values(state.caravans) as Caravan[]) {
      aliveIds.add(caravan.id);
      const faction = state.factions[caravan.factionId];
      const w = hexToWorld(caravan.col, caravan.row, state.mapCols, state.mapRows);
      const wy = Math.max(WATER_Y + 0.1, api.sampler.sampleWorld(w.wx, w.wz));

      let group = api.caravanMeshes.get(caravan.id);
      if (!group) {
        group = new THREE.Group();
        const wagon = new THREE.Mesh(
          new THREE.BoxGeometry(0.95, 0.52, 0.65),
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

        group.position.set(w.wx, wy + 0.38, w.wz);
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
          const py = Math.max(WATER_Y + 0.25, api.sampler.sampleWorld(pw.wx, pw.wz) + 0.48);
          pts.push(new THREE.Vector3(pw.wx, py, pw.wz));
        }
        const lastP = caravan.path[caravan.path.length - 1];
        const lw = hexToWorld(lastP.col, lastP.row, state.mapCols, state.mapRows);
        pts.push(new THREE.Vector3(lw.wx, Math.max(WATER_Y + 0.25, api.sampler.sampleWorld(lw.wx, lw.wz) + 0.48), lw.wz));

        if (pts.length >= 2) {
          const curve = new THREE.CatmullRomCurve3(pts);
          const lineGeo = new THREE.TubeGeometry(curve, Math.max(16, pts.length * 3), 0.14, 5, false);
          const lineMat = new THREE.MeshBasicMaterial({
            color: faction?.accentColor ?? '#ffd670',
            transparent: true,
            opacity: caravan.direction === 'outbound' ? 0.65 : 0.45,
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
  }, [state.caravans, state.factions, state.mapCols, state.mapRows, showTradeRoutes]);

  // Rebuild Command Hex Grid ONLY when a player unit is selected (HIDDEN by default!)
  useEffect(() => {
    const api = threeRef.current;
    if (!api) return;
    disposeObject3D(api.commandGridGroup);
    api.commandGridGroup.clear();
    disposeObject3D(api.pathPreviewGroup);
    api.pathPreviewGroup.clear();

    if (!selectedUnit || reachable.size <= 1) return;

    const hexPoints: Array<[number, number]> = [];
    for (let i = 0; i < 6; i++) {
      const ang = (Math.PI / 180) * (60 * i - 30);
      hexPoints.push([Math.cos(ang) * HEX_SIZE * 0.94, Math.sin(ang) * HEX_SIZE * 0.94]);
    }

    const fillMat = new THREE.MeshBasicMaterial({
      color: '#4de39f',
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const borderMat = new THREE.LineBasicMaterial({
      color: '#f7d87c',
      transparent: true,
      opacity: 0.85,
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
      const wy = Math.max(WATER_Y + 0.14, api.sampler.sampleWorld(w.wx, w.wz) + 0.22);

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
  }, [selectedUnit, reachable, state.mapCols, state.mapRows]);

  // Update Selection Ring position when selectedHexKey changes
  useEffect(() => {
    const api = threeRef.current;
    if (!api) return;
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
    const wy = Math.max(WATER_Y + 0.16, api.sampler.sampleWorld(w.wx, w.wz) + 0.3);
    api.selectionRing.position.set(w.wx, wy, w.wz);
    api.selectionRing.visible = true;
  }, [state.selectedHexKey, state.tiles, state.mapCols, state.mapRows]);

  // Render interactive 2D Eurasia minimap (bottom-right)
  useEffect(() => {
    const canvas = minimapRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    ctx.fillStyle = '#0e2d49';
    ctx.fillRect(0, 0, w, h);

    const cellW = w / state.mapCols;
    const cellH = h / state.mapRows;

    for (let r = 0; r < state.mapRows; r += 2) {
      for (let c = 0; c < state.mapCols; c += 2) {
        const tile = state.tiles[hexKey(c, r)];
        if (!tile || tile.terrain === 'ocean') continue;
        if (tile.ownerFactionId && state.factions[tile.ownerFactionId]) {
          ctx.fillStyle = state.factions[tile.ownerFactionId].color;
        } else {
          ctx.fillStyle = TERRAINS[tile.terrain].fillColor;
        }
        ctx.fillRect(c * cellW, r * cellH, cellW * 2.1, cellH * 2.1);
      }
    }

    // Cities
    for (const city of Object.values(state.cities)) {
      const f = state.factions[city.factionId];
      ctx.fillStyle = '#fff5d4';
      ctx.beginPath();
      ctx.arc(city.col * cellW, city.row * cellH, 2.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = f?.color ?? '#000';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // Player units
    for (const unit of Object.values(state.units)) {
      if (unit.factionId !== state.playerFactionId) continue;
      ctx.fillStyle = '#73f0b3';
      ctx.fillRect(unit.col * cellW - 1.5, unit.row * cellH - 1.5, 3, 3);
    }
  }, [state.tiles, state.cities, state.units, state.factions, state.playerFactionId, state.mapCols, state.mapRows]);

  const handleMinimapClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const u = clamp((e.clientX - rect.left) / rect.width, 0, 1);
    const v = clamp((e.clientY - rect.top) / rect.height, 0, 1);
    const col = Math.floor(u * state.mapCols);
    const row = Math.floor(v * state.mapRows);
    jumpCameraToHex(col, row);
  };

  const hoverTileCity = hoverInfo?.tile.cityId ? state.cities[hoverInfo.tile.cityId] : null;
  const hoverSpec = hoverInfo?.tile.resourceSpecialtyId
    ? SPECIALTIES[hoverInfo.tile.resourceSpecialtyId]
    : null;

  return (
    <div ref={containerRef} className="three-map-viewport">
      {/* Floating World-Space Popups */}
      <div className="map-popups-layer">
        {popups.map((p) => (
          <div
            key={p.id}
            className="map-popup-chip"
            style={{
              left: p.x,
              top: p.y,
              color: p.color,
              opacity: p.alpha,
            }}
          >
            {p.text}
          </div>
        ))}
      </div>

      {/* Compact Hover Tooltip */}
      {hoverInfo && hoverInfo.tile.terrain !== 'ocean' && (
        <div
          className="map-hover-tooltip"
          style={{
            left: Math.min(window.innerWidth - 220, hoverInfo.x + 16),
            top: Math.max(58, hoverInfo.y - 12),
          }}
        >
          <strong>
            {hoverTileCity ? `${hoverTileCity.name} (Lv.${hoverTileCity.scale})` : TERRAINS[hoverInfo.tile.terrain].name}
          </strong>
          <span>
            ({hoverInfo.col}, {hoverInfo.row})
            {hoverInfo.tile.hasRiver ? ' · 河流' : ''}
            {hoverInfo.tile.hasRoad ? ' · 街道' : ''}
            {hoverInfo.tile.improvement !== 'none'
              ? ` · ${IMPROVEMENT_LABELS[hoverInfo.tile.improvement]}`
              : ''}
          </span>
          {hoverSpec && (
            <span style={{ color: hoverSpec.color }}>特產：{hoverSpec.name}</span>
          )}
          {selectedUnit && reachable.has(hexKey(hoverInfo.col, hoverInfo.row)) && (
            <span style={{ color: '#82f0b8' }}>
              左鍵點擊移動至此（消耗 AP {reachable.get(hexKey(hoverInfo.col, hoverInfo.row))?.cost}）
            </span>
          )}
        </div>
      )}

      {/* Map Control Buttons (top-right inside map) */}
      <div className="map-controls-bar">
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
            camRigRef.current.desiredDistance = clamp(camRigRef.current.desiredDistance - 16, 16, 155);
          }}
          title="拉近視角"
        >
          <Plus size={13} />
        </button>
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => {
            camRigRef.current.desiredDistance = clamp(camRigRef.current.desiredDistance + 16, 16, 155);
          }}
          title="拉遠視角"
        >
          <Minus size={13} />
        </button>
        <button
          type="button"
          className="btn btn-sm"
          onClick={resetCamera}
          title="重置 3D 視角並回到首都"
        >
          <RotateCcw size={13} />
          重置視角
        </button>
      </div>

      {/* Subtle Compass Hint (top-left inside map when no drawer open) */}
      <div className="map-hint-badge">
        <Compass size={13} color="#f0c067" />
        <span>左鍵選取／拖曳平移 · 右鍵拖曳旋轉俯仰 · 滾輪縮放 · WASD / Q E</span>
      </div>

      {/* Bottom-right Interactive 2D Minimap */}
      <div className="minimap-wrap">
        <canvas
          ref={minimapRef}
          width={220}
          height={96}
          className="minimap-canvas"
          onClick={handleMinimapClick}
          title="點擊小地圖快速跳轉視角"
        />
        <div className="minimap-caption">
          歐亞 3D 寫實沙盤（240 × 100）· {selectedUnit ? '行軍選格顯示中' : '點擊目標下達指令'}
        </div>
      </div>

      {/* Subtle Culture Legend when no popup selected */}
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
