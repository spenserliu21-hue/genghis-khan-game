import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Compass, Gem, Minus, Plus, Route } from 'lucide-react';
import { CULTURES, IMPROVEMENT_LABELS, TERRAINS, UNIT_COSTS } from '../data/cultures';
import { SPECIALTIES } from '../data/trade';
import type {
  Caravan,
  City,
  CultureId,
  GameState,
  HexTile,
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

interface HexMapCanvasProps {
  state: GameState;
  focusTarget: { col: number; row: number; nonce: number } | null;
  onSelectHex: (col: number, row: number) => void;
  onMoveUnit: (unitId: string, col: number, row: number) => void;
}

const HEX_SIZE = 34;
const SQRT3 = Math.sqrt(3);

function tileHash(col: number, row: number): number {
  let n = col * 374761393 + row * 668265263;
  n = (n ^ (n >> 13)) * 1274126177;
  return ((n ^ (n >> 16)) >>> 0) / 4294967295;
}

function getHexVertices(cx: number, cy: number, radius: number): Array<{ x: number; y: number }> {
  const pts: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 180) * (60 * i - 30);
    pts.push({
      x: cx + radius * Math.cos(angle),
      y: cy + radius * Math.sin(angle),
    });
  }
  return pts;
}

function drawHexPath(ctx: CanvasRenderingContext2D, cx: number, cy: number, radius: number) {
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 180) * (60 * i - 30);
    const px = cx + radius * Math.cos(angle);
    const py = cy + radius * Math.sin(angle);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function getSeasonalFill(terrain: TerrainType, season: Season, col: number, row: number): string {
  const v = (tileHash(col, row) - 0.5) * 14;
  const shift = (hex: string, dr: number, dg: number, db: number) => {
    const r = Math.max(0, Math.min(255, parseInt(hex.slice(1, 3), 16) + Math.round(dr + v)));
    const g = Math.max(0, Math.min(255, parseInt(hex.slice(3, 5), 16) + Math.round(dg + v)));
    const b = Math.max(0, Math.min(255, parseInt(hex.slice(5, 7), 16) + Math.round(db + v * 0.7)));
    return `rgb(${r},${g},${b})`;
  };

  const base = TERRAINS[terrain].fillColor;
  if (terrain === 'ocean') {
    return shift('#6c8b9c', -4, -2, 4);
  }
  if (season === 'autumn') {
    if (terrain === 'plains') return shift(base, 14, -4, -10);
    if (terrain === 'forest') return shift(base, 26, -6, -16);
    if (terrain === 'steppe') return shift(base, 12, -6, -8);
  } else if (season === 'winter') {
    const northFrost = row < 20 ? 1 : row < 28 ? 0.45 : 0;
    if (northFrost > 0 && terrain !== 'desert') {
      return shift(base, 28 * northFrost, 30 * northFrost, 34 * northFrost);
    }
  } else if (season === 'summer') {
    if (terrain === 'plains' || terrain === 'steppe') return shift(base, 4, 8, -4);
  }
  return shift(base, 0, 0, 0);
}

function drawTerrainDecor(
  ctx: CanvasRenderingContext2D,
  terrain: TerrainType,
  season: Season,
  cx: number,
  cy: number,
  r: number,
  col: number,
  row: number
) {
  const h = tileHash(col + 19, row + 7);
  ctx.save();
  switch (terrain) {
    case 'ocean': {
      if (h > 0.45) {
        ctx.strokeStyle = 'rgba(235, 246, 252, 0.22)';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(cx - r * 0.34, cy - 2);
        ctx.quadraticCurveTo(cx - r * 0.14, cy - 6, cx, cy - 2);
        ctx.quadraticCurveTo(cx + r * 0.14, cy + 2, cx + r * 0.34, cy - 2);
        ctx.stroke();
      }
      break;
    }
    case 'mountain': {
      // Shaded twin peaks with ridgeline and snow caps
      ctx.fillStyle = '#655a4e';
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.48, cy + r * 0.3);
      ctx.lineTo(cx - r * 0.12, cy - r * 0.42);
      ctx.lineTo(cx + r * 0.22, cy + r * 0.3);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#857869';
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.12, cy - r * 0.42);
      ctx.lineTo(cx + r * 0.05, cy + r * 0.3);
      ctx.lineTo(cx + r * 0.22, cy + r * 0.3);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#73675a';
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.04, cy + r * 0.32);
      ctx.lineTo(cx + r * 0.26, cy - r * 0.3);
      ctx.lineTo(cx + r * 0.5, cy + r * 0.32);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#f3ede1';
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.12, cy - r * 0.42);
      ctx.lineTo(cx - r * 0.24, cy - r * 0.18);
      ctx.lineTo(cx - r * 0.09, cy - r * 0.22);
      ctx.lineTo(cx, cy - r * 0.17);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'hills': {
      ctx.fillStyle = 'rgba(130, 108, 74, 0.28)';
      ctx.beginPath();
      ctx.ellipse(cx - 5, cy + 7, 11, 6, 0, Math.PI, 0);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(cx + 8, cy + 9, 9, 5, 0, Math.PI, 0);
      ctx.fill();

      ctx.strokeStyle = 'rgba(72, 54, 34, 0.45)';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.arc(cx - 5, cy + 7, 9, Math.PI, 0);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx + 8, cy + 9, 7, Math.PI, 0);
      ctx.stroke();
      break;
    }
    case 'forest': {
      const treeFill =
        season === 'autumn' ? '#8c6931' : season === 'winter' && row < 20 ? '#5c7566' : '#436534';
      const highlightFill =
        season === 'autumn' ? '#b8883b' : '#577c45';
      const trees = [
        [-9, 4],
        [7, 6],
        [-1, -7],
      ];
      for (const [dx, dy] of trees) {
        ctx.fillStyle = treeFill;
        ctx.beginPath();
        ctx.moveTo(cx + dx, cy + dy - 8);
        ctx.lineTo(cx + dx - 5.5, cy + dy + 4);
        ctx.lineTo(cx + dx + 5.5, cy + dy + 4);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = highlightFill;
        ctx.beginPath();
        ctx.moveTo(cx + dx, cy + dy - 8);
        ctx.lineTo(cx + dx, cy + dy + 4);
        ctx.lineTo(cx + dx + 5.5, cy + dy + 4);
        ctx.closePath();
        ctx.fill();
      }
      break;
    }
    case 'steppe': {
      ctx.strokeStyle = 'rgba(104, 88, 36, 0.4)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(cx - 9, cy + 6);
      ctx.lineTo(cx - 11, cy - 1);
      ctx.moveTo(cx - 6, cy + 6);
      ctx.lineTo(cx - 5, cy - 2);
      ctx.moveTo(cx + 7, cy - 2);
      ctx.lineTo(cx + 9, cy - 8);
      ctx.stroke();
      break;
    }
    case 'plains': {
      if (h > 0.55) {
        ctx.fillStyle = 'rgba(90, 114, 46, 0.28)';
        ctx.beginPath();
        ctx.arc(cx - 8, cy + 4, 2, 0, Math.PI * 2);
        ctx.arc(cx + 9, cy - 5, 1.8, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'desert': {
      ctx.strokeStyle = 'rgba(166, 120, 56, 0.5)';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(cx - 13, cy + 5);
      ctx.quadraticCurveTo(cx - 3, cy - 2, cx + 11, cy + 5);
      ctx.stroke();
      if (h > 0.6) {
        ctx.beginPath();
        ctx.moveTo(cx - 8, cy - 5);
        ctx.quadraticCurveTo(cx, cy - 9, cx + 8, cy - 5);
        ctx.stroke();
      }
      break;
    }
    case 'tundra': {
      ctx.fillStyle = 'rgba(255,255,255,0.65)';
      ctx.fillRect(cx - 9, cy - 4, 2.2, 2.2);
      ctx.fillRect(cx + 6, cy + 4, 2.2, 2.2);
      ctx.fillRect(cx + 2, cy - 8, 2.2, 2.2);
      break;
    }
  }
  ctx.restore();
}

function drawCompassRose(ctx: CanvasRenderingContext2D, cx: number, cy: number) {
  ctx.save();
  ctx.globalAlpha = 0.5;
  ctx.strokeStyle = '#efe0bb';
  ctx.fillStyle = '#efe0bb';
  ctx.lineWidth = 1.3;

  ctx.beginPath();
  ctx.arc(cx, cy, 28, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, 22, 0, Math.PI * 2);
  ctx.stroke();

  const pts = [
    [0, -34],
    [7, -7],
    [34, 0],
    [7, 7],
    [0, 34],
    [-7, 7],
    [-34, 0],
    [-7, -7],
  ];
  ctx.beginPath();
  pts.forEach(([dx, dy], idx) => {
    if (idx === 0) ctx.moveTo(cx + dx, cy + dy);
    else ctx.lineTo(cx + dx, cy + dy);
  });
  ctx.closePath();
  ctx.stroke();

  ctx.font = 'bold 11px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('N', cx, cy - 42);
  ctx.fillText('S', cx, cy + 42);
  ctx.fillText('W', cx - 42, cy);
  ctx.fillText('E', cx + 42, cy);
  ctx.restore();
}

function drawImprovementSprite(
  ctx: CanvasRenderingContext2D,
  tile: HexTile,
  cx: number,
  cy: number,
  zoom: number
) {
  if (tile.improvement === 'none' || tile.cityId) return;
  ctx.save();

  // Ground shadow base
  ctx.fillStyle = 'rgba(26, 19, 12, 0.35)';
  ctx.beginPath();
  ctx.ellipse(cx, cy + 7, 13, 6, 0, 0, Math.PI * 2);
  ctx.fill();

  switch (tile.improvement) {
    case 'farm': {
      // Golden terraced wheat strips + tiny barn
      ctx.fillStyle = '#d9b44a';
      ctx.fillRect(cx - 12, cy - 2, 16, 10);
      ctx.strokeStyle = '#8b6820';
      ctx.lineWidth = 1.2;
      for (let i = 0; i <= 3; i++) {
        ctx.beginPath();
        ctx.moveTo(cx - 12, cy - 2 + i * 3.3);
        ctx.lineTo(cx + 4, cy - 2 + i * 3.3);
        ctx.stroke();
      }
      ctx.fillStyle = '#a83c2b';
      ctx.beginPath();
      ctx.moveTo(cx + 3, cy - 3);
      ctx.lineTo(cx + 8, cy - 9);
      ctx.lineTo(cx + 13, cy - 3);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#e7d5b3';
      ctx.fillRect(cx + 4, cy - 3, 8, 7);
      break;
    }
    case 'pasture': {
      // Wooden fence corral + grazing horses
      ctx.strokeStyle = '#6f4b27';
      ctx.lineWidth = 1.6;
      ctx.strokeRect(cx - 12, cy - 5, 24, 13);
      ctx.fillStyle = '#f5ecd9';
      ctx.fillRect(cx - 7, cy - 1, 5, 4);
      ctx.fillRect(cx - 8, cy - 3, 2, 3);
      ctx.fillStyle = '#8a522a';
      ctx.fillRect(cx + 2, cy, 6, 4);
      ctx.fillRect(cx + 7, cy - 2, 2, 3);
      break;
    }
    case 'village': {
      // Cozy pitched-roof cottages
      const houses = [
        [-8, 1],
        [4, 2],
        [-2, -6],
      ];
      for (const [dx, dy] of houses) {
        ctx.fillStyle = '#eadac0';
        ctx.fillRect(cx + dx - 4, cy + dy - 1, 8, 6);
        ctx.fillStyle = '#9e4735';
        ctx.beginPath();
        ctx.moveTo(cx + dx - 5, cy + dy - 1);
        ctx.lineTo(cx + dx, cy + dy - 6);
        ctx.lineTo(cx + dx + 5, cy + dy - 1);
        ctx.closePath();
        ctx.fill();
      }
      break;
    }
    case 'market': {
      // Merchant awnings
      ctx.fillStyle = '#f0e2c4';
      ctx.fillRect(cx - 11, cy - 2, 22, 9);
      ctx.fillStyle = '#c44233';
      ctx.beginPath();
      ctx.moveTo(cx - 13, cy - 2);
      ctx.lineTo(cx - 8, cy - 9);
      ctx.lineTo(cx + 8, cy - 9);
      ctx.lineTo(cx + 13, cy - 2);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#f2c15a';
      ctx.fillRect(cx - 4, cy - 9, 3, 7);
      ctx.fillRect(cx + 2, cy - 9, 3, 7);
      break;
    }
    case 'academy': {
      // Classical scholar pavilion / library
      ctx.fillStyle = '#e7ddc7';
      ctx.fillRect(cx - 10, cy - 3, 20, 10);
      ctx.fillStyle = '#5f4b82';
      ctx.beginPath();
      ctx.moveTo(cx - 12, cy - 3);
      ctx.lineTo(cx, cy - 11);
      ctx.lineTo(cx + 12, cy - 3);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#473a2a';
      ctx.fillRect(cx - 7, cy - 2, 2, 9);
      ctx.fillRect(cx - 1, cy - 2, 2, 9);
      ctx.fillRect(cx + 5, cy - 2, 2, 9);
      break;
    }
    case 'caravanserai': {
      // Golden arched silk-road inn
      ctx.fillStyle = '#d9b578';
      ctx.fillRect(cx - 12, cy - 4, 24, 11);
      ctx.fillStyle = '#e8b343';
      ctx.beginPath();
      ctx.arc(cx, cy - 4, 7, Math.PI, 0);
      ctx.fill();
      ctx.fillStyle = '#3b2817';
      ctx.beginPath();
      ctx.arc(cx, cy + 7, 4.5, Math.PI, 0);
      ctx.fill();
      ctx.strokeStyle = '#ffdf87';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(cx - 12, cy - 4, 24, 11);
      break;
    }
    case 'irrigation_canal': {
      // Shimmering turquoise aqueduct & stone arch
      ctx.fillStyle = '#4cbbe0';
      ctx.beginPath();
      ctx.roundRect(cx - 13, cy - 4, 26, 9, 3);
      ctx.fill();
      ctx.strokeStyle = '#d6ecf5';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(cx - 9, cy);
      ctx.lineTo(cx + 9, cy);
      ctx.stroke();
      ctx.fillStyle = '#cfc3ad';
      ctx.fillRect(cx - 5, cy - 7, 10, 4);
      break;
    }
    case 'horse_breeding': {
      // Grand royal paddock + scarlet pennant
      ctx.strokeStyle = '#f2c15a';
      ctx.lineWidth = 1.6;
      ctx.fillStyle = 'rgba(40, 82, 49, 0.78)';
      ctx.fillRect(cx - 12, cy - 5, 24, 12);
      ctx.strokeRect(cx - 12, cy - 5, 24, 12);
      ctx.fillStyle = '#f7e6c4';
      ctx.fillRect(cx - 5, cy - 1, 8, 4);
      ctx.fillRect(cx + 2, cy - 4, 3, 4);
      ctx.fillStyle = '#d14334';
      ctx.fillRect(cx - 10, cy - 11, 2, 7);
      ctx.fillRect(cx - 8, cy - 11, 6, 4);
      break;
    }
    case 'citadel': {
      // Twin-towered stone fortress
      ctx.fillStyle = '#b4bcc2';
      ctx.strokeStyle = '#2d353b';
      ctx.lineWidth = 1.2;
      ctx.fillRect(cx - 11, cy - 5, 22, 12);
      ctx.strokeRect(cx - 11, cy - 5, 22, 12);
      ctx.fillRect(cx - 12, cy - 10, 6, 17);
      ctx.strokeRect(cx - 12, cy - 10, 6, 17);
      ctx.fillRect(cx + 6, cy - 10, 6, 17);
      ctx.strokeRect(cx + 6, cy - 10, 6, 17);
      ctx.fillStyle = '#d14334';
      ctx.fillRect(cx, cy - 12, 2, 7);
      ctx.fillRect(cx + 2, cy - 12, 5, 3);
      break;
    }
  }

  if (zoom >= 1.15) {
    const label = IMPROVEMENT_LABELS[tile.improvement];
    ctx.font = 'bold 9.5px "Microsoft JhengHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = 'rgba(20, 15, 10, 0.8)';
    const w = ctx.measureText(label).width + 6;
    ctx.fillRect(cx - w / 2, cy + 10, w, 12);
    ctx.fillStyle = '#f5e2ba';
    ctx.fillText(label, cx, cy + 11);
  }

  ctx.restore();
}

function drawResourceNode(
  ctx: CanvasRenderingContext2D,
  tile: HexTile,
  cx: number,
  cy: number,
  zoom: number
) {
  if (!tile.resourceSpecialtyId || tile.cityId) return;
  const spec = SPECIALTIES[tile.resourceSpecialtyId];
  if (!spec) return;

  ctx.save();
  const rx = tile.improvement !== 'none' ? cx + 13 : cx;
  const ry = tile.improvement !== 'none' ? cy - 12 : cy;

  ctx.fillStyle = 'rgba(22, 16, 11, 0.88)';
  ctx.strokeStyle = spec.color;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(rx, ry, 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = spec.color;
  ctx.font = 'bold 10px "Microsoft JhengHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(spec.shortSymbol, rx, ry + 0.5);

  if (zoom >= 1.25 && tile.improvement === 'none') {
    ctx.font = 'bold 9px "Microsoft JhengHei", sans-serif';
    ctx.fillStyle = 'rgba(20, 15, 10, 0.78)';
    const tw = ctx.measureText(spec.name).width + 6;
    ctx.fillRect(rx - tw / 2, ry + 11, tw, 11);
    ctx.fillStyle = spec.color;
    ctx.fillText(spec.name, rx, ry + 16.5);
  }
  ctx.restore();
}

function drawCitySprite(
  ctx: CanvasRenderingContext2D,
  city: City,
  factionColor: string,
  cx: number,
  cy: number,
  zoom: number
) {
  ctx.save();

  const radius = 14 + Math.min(3, city.scale - 1);
  // Drop shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
  ctx.beginPath();
  ctx.arc(cx + 1.5, cy, radius + 1.5, 0, Math.PI * 2);
  ctx.fill();

  // Outer stone/palisade ring
  ctx.fillStyle = '#241b13';
  ctx.strokeStyle = factionColor;
  ctx.lineWidth = 2.8;
  ctx.beginPath();
  ctx.arc(cx, cy - 2, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.strokeStyle = 'rgba(247, 224, 168, 0.5)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx, cy - 2, radius - 3, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = '#f7e5bc';
  const drawCultureIcon = (culture: CultureId) => {
    switch (culture) {
      case 'mongol':
        ctx.beginPath();
        ctx.arc(cx, cy + 1, 8, Math.PI, 0);
        ctx.lineTo(cx + 8, cy + 5);
        ctx.lineTo(cx - 8, cy + 5);
        ctx.closePath();
        ctx.fill();
        ctx.fillRect(cx - 1.5, cy - 10, 3, 4);
        break;
      case 'chinese':
        ctx.beginPath();
        ctx.moveTo(cx - 10, cy - 1);
        ctx.lineTo(cx, cy - 10);
        ctx.lineTo(cx + 10, cy - 1);
        ctx.closePath();
        ctx.fill();
        ctx.fillRect(cx - 6, cy - 1, 12, 7);
        break;
      case 'islamic':
        ctx.beginPath();
        ctx.arc(cx - 2, cy - 1, 6, Math.PI, 0);
        ctx.lineTo(cx + 4, cy + 5);
        ctx.lineTo(cx - 8, cy + 5);
        ctx.closePath();
        ctx.fill();
        ctx.fillRect(cx + 5, cy - 9, 3, 14);
        break;
      case 'european':
        ctx.fillRect(cx - 7, cy - 5, 14, 10);
        ctx.fillRect(cx - 7, cy - 9, 3, 4);
        ctx.fillRect(cx - 1.5, cy - 9, 3, 4);
        ctx.fillRect(cx + 4, cy - 9, 3, 4);
        break;
    }
  };
  drawCultureIcon(city.culture);

  // City Nameplate
  const spec = SPECIALTIES[city.specialtyId];
  const label =
    zoom >= 1.05 && spec
      ? `${city.name} Lv.${city.scale} · ${spec.shortSymbol}`
      : `${city.name} Lv.${city.scale}`;
  ctx.font = 'bold 11.5px "Microsoft JhengHei", sans-serif';
  const metrics = ctx.measureText(label);
  const padX = 7;
  const bw = metrics.width + padX * 2;
  const bh = 18;
  const bx = cx - bw / 2;
  const by = cy + 16;

  ctx.fillStyle = 'rgba(20, 15, 11, 0.92)';
  ctx.strokeStyle = factionColor;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.roundRect(bx, by, bw, bh, 4);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#fff3d6';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, cx, by + bh / 2 + 0.5);

  ctx.restore();
}

function drawUnitToken(
  ctx: CanvasRenderingContext2D,
  unit: Unit,
  factionColor: string,
  cx: number,
  cy: number,
  isSelected: boolean,
  hasCityHere: boolean
) {
  ctx.save();
  const ux = hasCityHere ? cx + 16 : cx;
  const uy = hasCityHere ? cy - 14 : cy - 1;

  if (isSelected) {
    ctx.strokeStyle = '#ffe17d';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(ux, uy, 14.5, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Heraldic shield token
  ctx.fillStyle = factionColor;
  ctx.strokeStyle = '#1b140d';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(ux - 10, uy - 10);
  ctx.lineTo(ux + 10, uy - 10);
  ctx.lineTo(ux + 10, uy + 3);
  ctx.lineTo(ux, uy + 12);
  ctx.lineTo(ux - 10, uy + 3);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#fff8e8';
  ctx.font = 'bold 11px "Microsoft JhengHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(UNIT_COSTS[unit.type]?.shortGlyph ?? '兵', ux, uy - 1);

  // AP bar underneath
  const ratio = Math.max(0, Math.min(1, unit.ap / Math.max(1, unit.maxAp)));
  ctx.fillStyle = 'rgba(0,0,0,0.75)';
  ctx.fillRect(ux - 9, uy + 13, 18, 3.2);
  ctx.fillStyle = unit.ap >= 1 ? '#72f09a' : '#888';
  ctx.fillRect(ux - 9, uy + 13, 18 * ratio, 3.2);

  ctx.restore();
}

function drawCaravanToken(
  ctx: CanvasRenderingContext2D,
  caravan: Caravan,
  factionColor: string,
  cx: number,
  cy: number,
  offsetIdx: number
) {
  ctx.save();
  const x = cx - 12 + offsetIdx * 8;
  const y = cy + 8 + offsetIdx * 4;
  const cargoSpec = SPECIALTIES[caravan.cargoSpecialtyId];

  ctx.fillStyle = '#d6972e';
  ctx.strokeStyle = factionColor;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x, y - 10);
  ctx.lineTo(x + 10, y);
  ctx.lineTo(x, y + 10);
  ctx.lineTo(x - 10, y);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#1b140d';
  ctx.font = 'bold 10px "Microsoft JhengHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(caravan.direction === 'outbound' ? '商' : '歸', x, y + 0.5);

  if (cargoSpec) {
    ctx.fillStyle = cargoSpec.color;
    ctx.strokeStyle = '#1b140d';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(x + 8, y - 8, 3.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  ctx.restore();
}

export const HexMapCanvas: React.FC<HexMapCanvasProps> = ({
  state,
  focusTarget,
  onSelectHex,
  onMoveUnit,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const minimapRef = useRef<HTMLCanvasElement | null>(null);
  const minimapBaseRef = useRef<HTMLCanvasElement | null>(null);

  const [size, setSize] = useState({ width: 900, height: 600 });
  const [camera, setCamera] = useState({ x: 0, y: 0, zoom: 0.9 });
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [showTradeRoutes, setShowTradeRoutes] = useState(true);
  const [showResources, setShowResources] = useState(true);

  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    camX: number;
    camY: number;
  }>({ active: false, moved: false, startX: 0, startY: 0, camX: 0, camY: 0 });

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      setSize({ width: el.clientWidth, height: el.clientHeight });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const centerOnHex = useCallback(
    (col: number, row: number, zoomOverride?: number) => {
      const world = hexToPixel(col, row, HEX_SIZE);
      setCamera((prev) => {
        const z = zoomOverride ?? prev.zoom;
        return {
          zoom: z,
          x: size.width / 2 - world.x * z,
          y: size.height / 2 - world.y * z,
        };
      });
    },
    [size.width, size.height]
  );

  useEffect(() => {
    if (!focusTarget || size.width <= 0) return;
    centerOnHex(focusTarget.col, focusTarget.row);
  }, [focusTarget, centerOnHex, size.width]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const step = 48;
      switch (e.key) {
        case 'ArrowLeft':
        case 'a':
        case 'A':
          setCamera((c) => ({ ...c, x: c.x + step }));
          break;
        case 'ArrowRight':
        case 'd':
        case 'D':
          setCamera((c) => ({ ...c, x: c.x - step }));
          break;
        case 'ArrowUp':
        case 'w':
        case 'W':
          setCamera((c) => ({ ...c, y: c.y + step }));
          break;
        case 'ArrowDown':
        case 's':
        case 'S':
          setCamera((c) => ({ ...c, y: c.y - step }));
          break;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const selectedUnit = state.selectedUnitId ? state.units[state.selectedUnitId] : null;
  const reachable = useMemo(() => {
    if (!selectedUnit || selectedUnit.factionId !== state.playerFactionId) {
      return null;
    }
    return getReachableHexes(state, selectedUnit);
  }, [state, selectedUnit]);

  const hoveredPath = useMemo(() => {
    if (!reachable || !hoveredKey || !reachable.has(hoveredKey)) return [];
    return reconstructPath(reachable, hoveredKey);
  }, [reachable, hoveredKey]);

  // Main Canvas Render
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.floor(size.width * dpr));
    canvas.height = Math.max(1, Math.floor(size.height * dpr));

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Antique sea background
    const bgGrad = ctx.createLinearGradient(0, 0, 0, size.height);
    bgGrad.addColorStop(0, '#5f7d8d');
    bgGrad.addColorStop(1, '#4c6775');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, size.width, size.height);

    ctx.save();
    ctx.translate(camera.x, camera.y);
    ctx.scale(camera.zoom, camera.zoom);

    const wx0 = -camera.x / camera.zoom;
    const wy0 = -camera.y / camera.zoom;
    const wx1 = (size.width - camera.x) / camera.zoom;
    const wy1 = (size.height - camera.y) / camera.zoom;

    const minRow = Math.max(0, Math.floor(wy0 / (HEX_SIZE * 1.5)) - 2);
    const maxRow = Math.min(state.mapRows - 1, Math.ceil(wy1 / (HEX_SIZE * 1.5)) + 2);
    const minCol = Math.max(0, Math.floor(wx0 / (HEX_SIZE * SQRT3)) - 2);
    const maxCol = Math.min(state.mapCols - 1, Math.ceil(wx1 / (HEX_SIZE * SQRT3)) + 2);
    const showMicroDecor = camera.zoom >= 0.5;

    // 0. Vintage cartographic lat/long grid lines
    ctx.save();
    ctx.strokeStyle = 'rgba(235, 224, 195, 0.08)';
    ctx.lineWidth = 1;
    for (let r = 0; r < state.mapRows; r += 8) {
      const y = r * HEX_SIZE * 1.5;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(state.mapCols * HEX_SIZE * SQRT3, y);
      ctx.stroke();
    }
    for (let c = 0; c < state.mapCols; c += 10) {
      const x = c * HEX_SIZE * SQRT3;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, state.mapRows * HEX_SIZE * 1.5);
      ctx.stroke();
    }
    ctx.restore();

    // 1. Hex fills, territory tints, shoreline glow, terrain decor
    for (let row = minRow; row <= maxRow; row++) {
      for (let col = minCol; col <= maxCol; col++) {
        const key = hexKey(col, row);
        const tile = state.tiles[key];
        if (!tile) continue;
        const { x, y } = hexToPixel(col, row, HEX_SIZE);

        drawHexPath(ctx, x, y, HEX_SIZE);
        ctx.fillStyle = getSeasonalFill(tile.terrain, state.season, col, row);
        ctx.fill();

        // Shallow shoreline tint on ocean hexes adjacent to land
        if (tile.terrain === 'ocean') {
          const touchesLand = getNeighbors(col, row, state.mapCols, state.mapRows).some((n) => {
            const nt = state.tiles[hexKey(n.col, n.row)];
            return nt && nt.terrain !== 'ocean';
          });
          if (touchesLand) {
            ctx.fillStyle = 'rgba(138, 191, 206, 0.28)';
            ctx.fill();
          }
        }

        // Faction territory subtle tint
        if (tile.ownerFactionId && tile.terrain !== 'ocean') {
          const faction = state.factions[tile.ownerFactionId];
          if (faction) {
            ctx.fillStyle = `${faction.color}36`;
            ctx.fill();
          }
        }

        // Subtle grid stroke
        ctx.strokeStyle =
          tile.terrain === 'ocean' ? 'rgba(65, 92, 107, 0.35)' : 'rgba(72, 58, 40, 0.28)';
        ctx.lineWidth = 0.8;
        ctx.stroke();

        // Reachable highlight
        if (
          reachable?.has(key) &&
          !(selectedUnit && selectedUnit.col === col && selectedUnit.row === row)
        ) {
          drawHexPath(ctx, x, y, HEX_SIZE - 2);
          ctx.fillStyle = 'rgba(247, 219, 120, 0.26)';
          ctx.fill();
          ctx.strokeStyle = 'rgba(255, 226, 130, 0.85)';
          ctx.lineWidth = 1.4;
          ctx.stroke();
        }

        if (showMicroDecor) {
          drawTerrainDecor(ctx, tile.terrain, state.season, x, y, HEX_SIZE, col, row);
        }
      }
    }

    // 2. Outer-frontier territory borders (only stroke edges facing different owner)
    // Edge i (0..5) of pointy-top odd-r hex corresponds to specific neighbor offset
    const oddEdgeNeighbors: Array<[number, number]> = [
      [1, 0],   // edge 0: -30°..30° (East)
      [1, 1],   // edge 1: 30°..90° (SE)
      [0, 1],   // edge 2: 90°..150° (SW)
      [-1, 0],  // edge 3: 150°..210° (West)
      [0, -1],  // edge 4: 210°..270° (NW)
      [1, -1],  // edge 5: 270°..330° (NE)
    ];
    const evenEdgeNeighbors: Array<[number, number]> = [
      [1, 0],   // East
      [0, 1],   // SE
      [-1, 1],  // SW
      [-1, 0],  // West
      [-1, -1], // NW
      [0, -1],  // NE
    ];

    ctx.save();
    ctx.lineCap = 'round';
    for (let row = minRow; row <= maxRow; row++) {
      const edgeOffsets = (row & 1) === 1 ? oddEdgeNeighbors : evenEdgeNeighbors;
      for (let col = minCol; col <= maxCol; col++) {
        const tile = state.tiles[hexKey(col, row)];
        if (!tile?.ownerFactionId || tile.terrain === 'ocean') continue;
        const faction = state.factions[tile.ownerFactionId];
        if (!faction) continue;

        const { x, y } = hexToPixel(col, row, HEX_SIZE);
        const verts = getHexVertices(x, y, HEX_SIZE - 1);

        ctx.strokeStyle = faction.color;
        ctx.lineWidth = 2.6;

        for (let e = 0; e < 6; e++) {
          const [dc, dr] = edgeOffsets[e];
          const nc = col + dc;
          const nr = row + dr;
          const nt =
            nc >= 0 && nc < state.mapCols && nr >= 0 && nr < state.mapRows
              ? state.tiles[hexKey(nc, nr)]
              : null;
          if (!nt || nt.ownerFactionId !== tile.ownerFactionId || nt.terrain === 'ocean') {
            const v1 = verts[e];
            const v2 = verts[(e + 1) % 6];
            ctx.beginPath();
            ctx.moveTo(v1.x, v1.y);
            ctx.lineTo(v2.x, v2.y);
            ctx.stroke();
          }
        }
      }
    }
    ctx.restore();

    // 2b. Decorative Compass Rose in the southwestern ocean
    const compassPos = hexToPixel(14, 44, HEX_SIZE);
    drawCompassRose(ctx, compassPos.x, compassPos.y);

    // 3. Road network connecting adjacent road/city/caravanserai tiles
    ctx.save();
    ctx.lineCap = 'round';
    const isRoadLike = (t?: HexTile) =>
      Boolean(t && (t.hasRoad || t.cityId !== null || t.improvement === 'caravanserai'));

    for (let row = minRow; row <= maxRow; row++) {
      for (let col = minCol; col <= maxCol; col++) {
        const tile = state.tiles[hexKey(col, row)];
        if (!isRoadLike(tile)) continue;
        const a = hexToPixel(tile.col, tile.row, HEX_SIZE);
        const neighbors = getNeighbors(tile.col, tile.row, state.mapCols, state.mapRows);
        let hasAdjacentRoad = false;
        for (const n of neighbors) {
          const nt = state.tiles[hexKey(n.col, n.row)];
          if (!isRoadLike(nt)) continue;
          hasAdjacentRoad = true;
          if (n.row > tile.row || (n.row === tile.row && n.col > tile.col)) {
            const b = hexToPixel(n.col, n.row, HEX_SIZE);
            ctx.strokeStyle = '#583f25';
            ctx.lineWidth = 5.4;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();

            ctx.strokeStyle = '#dec493';
            ctx.lineWidth = 2.4;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
          }
        }
        if (!hasAdjacentRoad && tile.hasRoad && !tile.cityId) {
          ctx.fillStyle = '#dec493';
          ctx.strokeStyle = '#583f25';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(a.x, a.y, 4.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }
    }
    ctx.restore();

    // 4. Hovered movement path preview
    if (hoveredPath.length > 1) {
      ctx.save();
      ctx.strokeStyle = '#ffe985';
      ctx.lineWidth = 3;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      hoveredPath.forEach((pt, idx) => {
        const p = hexToPixel(pt.col, pt.row, HEX_SIZE);
        if (idx === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      ctx.stroke();
      ctx.restore();
    }

    // 4b. Player trade route lines
    if (showTradeRoutes) {
      ctx.save();
      ctx.lineWidth = 2.2;
      ctx.setLineDash([7, 5]);
      for (const caravan of Object.values(state.caravans)) {
        if (caravan.factionId !== state.playerFactionId || caravan.path.length < 2) continue;
        ctx.strokeStyle =
          caravan.direction === 'outbound'
            ? 'rgba(247, 206, 102, 0.82)'
            : 'rgba(116, 224, 179, 0.82)';
        ctx.beginPath();
        caravan.path.forEach((pt, idx) => {
          const p = hexToPixel(pt.col, pt.row, HEX_SIZE);
          if (idx === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        });
        ctx.stroke();
      }
      ctx.restore();
    }

    // 5. Improvements & wild regional resource nodes (culled)
    for (let row = minRow; row <= maxRow; row++) {
      for (let col = minCol; col <= maxCol; col++) {
        const tile = state.tiles[hexKey(col, row)];
        if (!tile || tile.cityId) continue;
        const { x, y } = hexToPixel(tile.col, tile.row, HEX_SIZE);
        if (tile.improvement !== 'none') {
          drawImprovementSprite(ctx, tile, x, y, camera.zoom);
        }
        if (showResources && tile.resourceSpecialtyId) {
          drawResourceNode(ctx, tile, x, y, camera.zoom);
        }
      }
    }

    // 6. Selected hex & hovered hex outlines
    if (state.selectedHexKey && state.tiles[state.selectedHexKey]) {
      const sel = state.tiles[state.selectedHexKey];
      const { x, y } = hexToPixel(sel.col, sel.row, HEX_SIZE);
      drawHexPath(ctx, x, y, HEX_SIZE - 1);
      ctx.strokeStyle = '#fff5bd';
      ctx.lineWidth = 3;
      ctx.stroke();
    }

    if (hoveredKey && hoveredKey !== state.selectedHexKey && state.tiles[hoveredKey]) {
      const hov = state.tiles[hoveredKey];
      const { x, y } = hexToPixel(hov.col, hov.row, HEX_SIZE);
      drawHexPath(ctx, x, y, HEX_SIZE - 1);
      ctx.strokeStyle = 'rgba(255,255,255,0.52)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }

    // 7. Cities
    for (const city of Object.values(state.cities)) {
      const faction = state.factions[city.factionId];
      const { x, y } = hexToPixel(city.col, city.row, HEX_SIZE);
      drawCitySprite(ctx, city, faction?.color ?? '#c98a2c', x, y, camera.zoom);
    }

    // 8. Units
    const unitsByKey = new Map<string, Unit[]>();
    for (const unit of Object.values(state.units)) {
      const k = hexKey(unit.col, unit.row);
      const arr = unitsByKey.get(k) ?? [];
      arr.push(unit);
      unitsByKey.set(k, arr);
    }

    for (const [key, list] of unitsByKey.entries()) {
      const tile = state.tiles[key];
      const hasCityHere = Boolean(tile?.cityId);
      list.forEach((unit, idx) => {
        const faction = state.factions[unit.factionId];
        const { x, y } = hexToPixel(unit.col, unit.row, HEX_SIZE);
        drawUnitToken(
          ctx,
          unit,
          faction?.color ?? '#c98a2c',
          x - idx * 14,
          y + idx * 6,
          unit.id === state.selectedUnitId,
          hasCityHere
        );
      });
    }

    // 9. Active caravans
    const caravansByKey = new Map<string, Caravan[]>();
    for (const caravan of Object.values(state.caravans)) {
      const k = hexKey(caravan.col, caravan.row);
      const arr = caravansByKey.get(k) ?? [];
      arr.push(caravan);
      caravansByKey.set(k, arr);
    }
    for (const list of caravansByKey.values()) {
      list.forEach((caravan, idx) => {
        const faction = state.factions[caravan.factionId];
        const { x, y } = hexToPixel(caravan.col, caravan.row, HEX_SIZE);
        drawCaravanToken(ctx, caravan, faction?.color ?? '#c98a2c', x, y, idx);
      });
    }

    ctx.restore();
  }, [state, size, camera, reachable, selectedUnit, hoveredKey, hoveredPath, showTradeRoutes, showResources]);

  // Offscreen Minimap Terrain + City Cache
  useEffect(() => {
    const w = 240;
    const h = 120;
    if (!minimapBaseRef.current) {
      minimapBaseRef.current = document.createElement('canvas');
    }
    const base = minimapBaseRef.current;
    base.width = w;
    base.height = h;
    const ctx = base.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#536d7a';
    ctx.fillRect(0, 0, w, h);

    const cellW = w / state.mapCols;
    const cellH = h / state.mapRows;

    for (let r = 0; r < state.mapRows; r++) {
      for (let c = 0; c < state.mapCols; c++) {
        const tile = state.tiles[hexKey(c, r)];
        if (!tile) continue;
        ctx.fillStyle = tile.ownerFactionId
          ? state.factions[tile.ownerFactionId]?.color ?? TERRAINS[tile.terrain].fillColor
          : TERRAINS[tile.terrain].fillColor;
        ctx.fillRect(c * cellW, r * cellH, Math.ceil(cellW), Math.ceil(cellH));
      }
    }

    for (const city of Object.values(state.cities)) {
      ctx.fillStyle = '#fff5cc';
      ctx.fillRect(
        city.col * cellW - 0.5,
        city.row * cellH - 0.5,
        Math.max(3, cellW + 1),
        Math.max(3, cellH + 1)
      );
    }
  }, [state.tiles, state.cities, state.factions, state.mapCols, state.mapRows]);

  // Visible Minimap Composite
  useEffect(() => {
    const mini = minimapRef.current;
    const base = minimapBaseRef.current;
    if (!mini || !base) return;
    const ctx = mini.getContext('2d');
    if (!ctx) return;

    const w = mini.width;
    const h = mini.height;
    ctx.drawImage(base, 0, 0, w, h);

    const worldWidth = state.mapCols * HEX_SIZE * SQRT3;
    const worldHeight = state.mapRows * HEX_SIZE * 1.5;
    const viewLeft = (-camera.x / camera.zoom / worldWidth) * w;
    const viewTop = (-camera.y / camera.zoom / worldHeight) * h;
    const viewW = (size.width / camera.zoom / worldWidth) * w;
    const viewH = (size.height / camera.zoom / worldHeight) * h;

    ctx.strokeStyle = '#ffd778';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(viewLeft, viewTop, viewW, viewH);
  }, [state.tiles, state.cities, state.factions, state.mapCols, state.mapRows, camera, size]);

  const screenToHex = (clientX: number, clientY: number) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return null;
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const wx = (sx - camera.x) / camera.zoom;
    const wy = (sy - camera.y) / camera.zoom;
    const coord = pixelToHex(wx, wy, HEX_SIZE);
    if (
      coord.col < 0 ||
      coord.col >= state.mapCols ||
      coord.row < 0 ||
      coord.row >= state.mapRows
    ) {
      return null;
    }
    return coord;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    dragRef.current = {
      active: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      camX: camera.x,
      camY: camera.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragRef.current.active) {
      const dx = e.clientX - dragRef.current.startX;
      const dy = e.clientY - dragRef.current.startY;
      if (Math.hypot(dx, dy) > 5) {
        dragRef.current.moved = true;
      }
      if (dragRef.current.moved) {
        setCamera((prev) => ({
          ...prev,
          x: dragRef.current.camX + dx,
          y: dragRef.current.camY + dy,
        }));
      }
      return;
    }

    const coord = screenToHex(e.clientX, e.clientY);
    setHoveredKey(coord ? hexKey(coord.col, coord.row) : null);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const wasMoved = dragRef.current.moved;
    dragRef.current.active = false;
    if (wasMoved) return;

    const coord = screenToHex(e.clientX, e.clientY);
    if (!coord) return;
    const clickedKey = hexKey(coord.col, coord.row);

    if (
      selectedUnit &&
      selectedUnit.factionId === state.playerFactionId &&
      reachable?.has(clickedKey) &&
      !(selectedUnit.col === coord.col && selectedUnit.row === coord.row)
    ) {
      const otherPlayerUnitHere = Object.values(state.units).some(
        (u) =>
          u.id !== selectedUnit.id &&
          u.factionId === state.playerFactionId &&
          u.col === coord.col &&
          u.row === coord.row
      );
      if (!otherPlayerUnitHere) {
        onMoveUnit(selectedUnit.id, coord.col, coord.row);
        return;
      }
    }

    onSelectHex(coord.col, coord.row);
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;

    const factor = e.deltaY < 0 ? 1.12 : 0.9;
    setCamera((prev) => {
      const nextZoom = Math.min(2.2, Math.max(0.35, prev.zoom * factor));
      const wx = (mx - prev.x) / prev.zoom;
      const wy = (my - prev.y) / prev.zoom;
      return {
        zoom: nextZoom,
        x: mx - wx * nextZoom,
        y: my - wy * nextZoom,
      };
    });
  };

  const handleMinimapClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const mini = minimapRef.current;
    if (!mini) return;
    const rect = mini.getBoundingClientRect();
    const col = Math.floor(((e.clientX - rect.left) / rect.width) * state.mapCols);
    const row = Math.floor(((e.clientY - rect.top) / rect.height) * state.mapRows);
    centerOnHex(
      Math.max(0, Math.min(state.mapCols - 1, col)),
      Math.max(0, Math.min(state.mapRows - 1, row))
    );
  };

  const hoveredTile = hoveredKey ? state.tiles[hoveredKey] : null;
  const hoveredCity = hoveredTile?.cityId ? state.cities[hoveredTile.cityId] : null;
  const hoveredResSpec = hoveredTile?.resourceSpecialtyId
    ? SPECIALTIES[hoveredTile.resourceSpecialtyId]
    : null;
  const hoveredResMult = hoveredResSpec
    ? state.market?.priceMultipliers[hoveredResSpec.id] ?? 1
    : 1;

  const jumpToCapital = () => {
    const cap = Object.values(state.cities).find((c) => c.factionId === state.playerFactionId);
    if (cap) centerOnHex(cap.col, cap.row, 0.95);
  };

  return (
    <div ref={containerRef} className="map-stage">
      <canvas
        ref={canvasRef}
        className="hex-canvas"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={() => {
          dragRef.current.active = false;
          setHoveredKey(null);
        }}
        onWheel={handleWheel}
      />

      <div className="map-floating-controls">
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => setCamera((c) => ({ ...c, zoom: Math.min(2.2, c.zoom * 1.15) }))}
          title="放大"
        >
          <Plus size={14} />
        </button>
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => setCamera((c) => ({ ...c, zoom: Math.max(0.35, c.zoom * 0.85) }))}
          title="縮小"
        >
          <Minus size={14} />
        </button>
        <button type="button" className="btn btn-sm" onClick={jumpToCapital}>
          <Compass size={14} />
          回到首都
        </button>
        <button
          type="button"
          className={`btn btn-sm ${showTradeRoutes ? 'btn-primary' : ''}`}
          onClick={() => setShowTradeRoutes((v) => !v)}
          title="顯示或隱藏我方商隊路線"
        >
          <Route size={14} />
          商路顯示
        </button>
        <button
          type="button"
          className={`btn btn-sm ${showResources ? 'btn-primary' : ''}`}
          onClick={() => setShowResources((v) => !v)}
          title="顯示或隱藏各地特產產區標記"
        >
          <Gem size={14} />
          特產顯示
        </button>
      </div>

      {hoveredTile && (
        <div className="map-hint-bar">
          ({hoveredTile.col}, {hoveredTile.row}) {TERRAINS[hoveredTile.terrain].name}
          {hoveredCity && ` ｜ ${hoveredCity.name} (${CULTURES[hoveredCity.culture].shortName})`}
          {hoveredResSpec &&
            ` ｜ 物產：${hoveredResSpec.name} (${hoveredResMult.toFixed(2)}x)`}
          {hoveredTile.hasRoad && !hoveredCity && ' ｜ 街道'}
          {hoveredTile.improvement !== 'none' &&
            ` ｜ ${IMPROVEMENT_LABELS[hoveredTile.improvement]}`}
          {selectedUnit &&
            reachable?.has(hoveredKey!) &&
            hoveredKey !== hexKey(selectedUnit.col, selectedUnit.row) &&
            ` ｜ 點擊行軍（消耗 AP ${reachable.get(hoveredKey!)?.cost}）`}
        </div>
      )}

      <div className="minimap-card">
        <div className="minimap-header">
          <span>歐亞全圖</span>
          <span>點擊跳轉</span>
        </div>
        <canvas
          ref={minimapRef}
          width={240}
          height={120}
          className="minimap-canvas"
          onClick={handleMinimapClick}
        />
      </div>
    </div>
  );
};
