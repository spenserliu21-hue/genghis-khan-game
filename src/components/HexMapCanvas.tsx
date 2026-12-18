import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Compass, Minus, Plus, Route } from 'lucide-react';
import { CULTURES, IMPROVEMENT_LABELS, TERRAINS, UNIT_COSTS } from '../data/cultures';
import type { Caravan, City, CultureId, GameState, HexTile, TerrainType, Unit } from '../types/game';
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

function drawTerrainDecor(
  ctx: CanvasRenderingContext2D,
  terrain: TerrainType,
  cx: number,
  cy: number,
  r: number
) {
  ctx.save();
  switch (terrain) {
    case 'ocean': {
      ctx.strokeStyle = 'rgba(255,255,255,0.18)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.35, cy - 3);
      ctx.quadraticCurveTo(cx - r * 0.15, cy - 7, cx, cy - 3);
      ctx.quadraticCurveTo(cx + r * 0.15, cy + 1, cx + r * 0.35, cy - 3);
      ctx.stroke();
      break;
    }
    case 'mountain': {
      ctx.fillStyle = '#6c6256';
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.45, cy + r * 0.28);
      ctx.lineTo(cx - r * 0.1, cy - r * 0.36);
      ctx.lineTo(cx + r * 0.2, cy + r * 0.28);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#7e7366';
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.05, cy + r * 0.3);
      ctx.lineTo(cx + r * 0.25, cy - r * 0.26);
      ctx.lineTo(cx + r * 0.48, cy + r * 0.3);
      ctx.closePath();
      ctx.fill();

      // Snow cap
      ctx.fillStyle = '#efe9dc';
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.1, cy - r * 0.36);
      ctx.lineTo(cx - r * 0.21, cy - r * 0.16);
      ctx.lineTo(cx, cy - r * 0.18);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'hills': {
      ctx.strokeStyle = 'rgba(72, 54, 34, 0.35)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(cx - 5, cy + 8, 9, Math.PI, 0);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx + 8, cy + 10, 7, Math.PI, 0);
      ctx.stroke();
      break;
    }
    case 'forest': {
      ctx.fillStyle = '#4c6d3b';
      const trees = [
        [-8, 3],
        [6, 5],
        [-1, -6],
      ];
      for (const [dx, dy] of trees) {
        ctx.beginPath();
        ctx.moveTo(cx + dx, cy + dy - 7);
        ctx.lineTo(cx + dx - 5, cy + dy + 4);
        ctx.lineTo(cx + dx + 5, cy + dy + 4);
        ctx.closePath();
        ctx.fill();
      }
      break;
    }
    case 'steppe': {
      ctx.strokeStyle = 'rgba(110, 96, 38, 0.35)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(cx - 8, cy + 5);
      ctx.lineTo(cx - 10, cy - 2);
      ctx.moveTo(cx - 5, cy + 5);
      ctx.lineTo(cx - 4, cy - 3);
      ctx.moveTo(cx + 7, cy - 2);
      ctx.lineTo(cx + 9, cy - 8);
      ctx.stroke();
      break;
    }
    case 'desert': {
      ctx.strokeStyle = 'rgba(166, 124, 62, 0.45)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(cx - 12, cy + 4);
      ctx.quadraticCurveTo(cx - 3, cy - 2, cx + 10, cy + 4);
      ctx.stroke();
      break;
    }
    case 'tundra': {
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.fillRect(cx - 9, cy - 4, 2, 2);
      ctx.fillRect(cx + 6, cy + 4, 2, 2);
      ctx.fillRect(cx + 2, cy - 8, 2, 2);
      break;
    }
    default:
      break;
  }
  ctx.restore();
}

function drawImprovementGlyph(
  ctx: CanvasRenderingContext2D,
  tile: HexTile,
  cx: number,
  cy: number
) {
  if (tile.improvement === 'none' || tile.cityId) return;
  ctx.save();

  ctx.fillStyle = 'rgba(28, 21, 14, 0.78)';
  ctx.strokeStyle = '#e5bd6e';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.roundRect(cx - 11, cy - 10, 22, 18, 4);
  ctx.fill();
  ctx.stroke();

  ctx.font = 'bold 11px "Microsoft JhengHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  switch (tile.improvement) {
    case 'farm':
      ctx.fillStyle = '#f3d16c';
      ctx.fillText('田', cx, cy - 1);
      break;
    case 'pasture':
      ctx.fillStyle = '#9be08a';
      ctx.fillText('牧', cx, cy - 1);
      break;
    case 'village':
      ctx.fillStyle = '#f2b880';
      ctx.fillText('村', cx, cy - 1);
      break;
    case 'market':
      ctx.fillStyle = '#7cd7ec';
      ctx.fillText('市', cx, cy - 1);
      break;
    case 'academy':
      ctx.fillStyle = '#d3b5f8';
      ctx.fillText('學', cx, cy - 1);
      break;
    case 'caravanserai':
      ctx.fillStyle = '#ffcb6b';
      ctx.fillText('驛', cx, cy - 1);
      break;
    case 'irrigation_canal':
      ctx.fillStyle = '#6bd8ff';
      ctx.fillText('渠', cx, cy - 1);
      break;
    case 'horse_breeding':
      ctx.fillStyle = '#79f09f';
      ctx.fillText('馬', cx, cy - 1);
      break;
    case 'citadel':
      ctx.fillStyle = '#dce6f2';
      ctx.fillText('堡', cx, cy - 1);
      break;
  }
  ctx.restore();
}

function drawCitySprite(
  ctx: CanvasRenderingContext2D,
  city: City,
  factionColor: string,
  cx: number,
  cy: number
) {
  ctx.save();

  // Base platform
  ctx.fillStyle = '#241b13';
  ctx.strokeStyle = factionColor;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(cx, cy - 2, 15, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#f7e5bc';
  const drawCultureIcon = (culture: CultureId) => {
    switch (culture) {
      case 'mongol':
        // Yurt dome
        ctx.beginPath();
        ctx.arc(cx, cy + 1, 8, Math.PI, 0);
        ctx.lineTo(cx + 8, cy + 5);
        ctx.lineTo(cx - 8, cy + 5);
        ctx.closePath();
        ctx.fill();
        ctx.fillRect(cx - 1.5, cy - 10, 3, 4);
        break;
      case 'chinese':
        // Pagoda / gate roof
        ctx.beginPath();
        ctx.moveTo(cx - 10, cy - 1);
        ctx.lineTo(cx, cy - 10);
        ctx.lineTo(cx + 10, cy - 1);
        ctx.closePath();
        ctx.fill();
        ctx.fillRect(cx - 6, cy - 1, 12, 7);
        break;
      case 'islamic':
        // Dome + minaret
        ctx.beginPath();
        ctx.arc(cx - 2, cy - 1, 6, Math.PI, 0);
        ctx.lineTo(cx + 4, cy + 5);
        ctx.lineTo(cx - 8, cy + 5);
        ctx.closePath();
        ctx.fill();
        ctx.fillRect(cx + 5, cy - 9, 3, 14);
        break;
      case 'european':
        // Battlement castle
        ctx.fillRect(cx - 7, cy - 5, 14, 10);
        ctx.fillRect(cx - 7, cy - 9, 3, 4);
        ctx.fillRect(cx - 1.5, cy - 9, 3, 4);
        ctx.fillRect(cx + 4, cy - 9, 3, 4);
        break;
    }
  };
  drawCultureIcon(city.culture);

  // City Nameplate
  const label = `${city.name} Lv.${city.scale}`;
  ctx.font = 'bold 11.5px "Microsoft JhengHei", sans-serif';
  const metrics = ctx.measureText(label);
  const padX = 7;
  const bw = metrics.width + padX * 2;
  const bh = 18;
  const bx = cx - bw / 2;
  const by = cy + 16;

  ctx.fillStyle = 'rgba(20, 15, 11, 0.9)';
  ctx.strokeStyle = factionColor;
  ctx.lineWidth = 1.5;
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
  const ux = hasCityHere ? cx + 15 : cx;
  const uy = hasCityHere ? cy - 13 : cy - 1;

  if (isSelected) {
    ctx.strokeStyle = '#ffe17d';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(ux, uy, 14, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.fillStyle = factionColor;
  ctx.strokeStyle = '#1b140d';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(ux - 10, uy - 10, 20, 20, 5);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#fff8e8';
  ctx.font = 'bold 11px "Microsoft JhengHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(UNIT_COSTS[unit.type]?.shortGlyph ?? '兵', ux, uy + 0.5);

  // AP indicator dot
  ctx.fillStyle = unit.ap >= 1 ? '#72f09a' : '#888';
  ctx.beginPath();
  ctx.arc(ux + 9, uy - 9, 3.2, 0, Math.PI * 2);
  ctx.fill();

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

  // Diamond caravan token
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
  const [camera, setCamera] = useState({ x: 0, y: 0, zoom: 0.85 });
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [showTradeRoutes, setShowTradeRoutes] = useState(true);

  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    camX: number;
    camY: number;
  }>({ active: false, moved: false, startX: 0, startY: 0, camX: 0, camY: 0 });

  // Measure container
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

  // Center on focusTarget whenever it changes
  useEffect(() => {
    if (!focusTarget || size.width <= 0) return;
    centerOnHex(focusTarget.col, focusTarget.row);
  }, [focusTarget, centerOnHex, size.width]);

  // Keyboard panning (WASD / Arrow keys)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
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
    bgGrad.addColorStop(0, '#6a8796');
    bgGrad.addColorStop(1, '#587280');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, size.width, size.height);

    ctx.save();
    ctx.translate(camera.x, camera.y);
    ctx.scale(camera.zoom, camera.zoom);

    // Compute visible hex bounds (viewport culling for 100x50 performance)
    const wx0 = -camera.x / camera.zoom;
    const wy0 = -camera.y / camera.zoom;
    const wx1 = (size.width - camera.x) / camera.zoom;
    const wy1 = (size.height - camera.y) / camera.zoom;

    const minRow = Math.max(0, Math.floor(wy0 / (HEX_SIZE * 1.5)) - 2);
    const maxRow = Math.min(state.mapRows - 1, Math.ceil(wy1 / (HEX_SIZE * 1.5)) + 2);
    const minCol = Math.max(0, Math.floor(wx0 / (HEX_SIZE * SQRT3)) - 2);
    const maxCol = Math.min(state.mapCols - 1, Math.ceil(wx1 / (HEX_SIZE * SQRT3)) + 2);
    const showMicroDecor = camera.zoom >= 0.52;

    // 1. Draw hex fills, territory overlays, terrain decor (culled)
    for (let row = minRow; row <= maxRow; row++) {
      for (let col = minCol; col <= maxCol; col++) {
        const key = hexKey(col, row);
        const tile = state.tiles[key];
        if (!tile) continue;
        const { x, y } = hexToPixel(col, row, HEX_SIZE);
        const tInfo = TERRAINS[tile.terrain];

        drawHexPath(ctx, x, y, HEX_SIZE);
        ctx.fillStyle = tInfo.fillColor;
        ctx.fill();

        // Faction territory subtle tint
        if (tile.ownerFactionId && tile.terrain !== 'ocean') {
          const faction = state.factions[tile.ownerFactionId];
          if (faction) {
            ctx.fillStyle = `${faction.color}38`;
            ctx.fill();
          }
        }

        // Base grid stroke
        ctx.strokeStyle = tInfo.strokeColor;
        ctx.lineWidth = 0.9;
        ctx.stroke();

        // Reachable highlight
        if (reachable?.has(key) && !(selectedUnit && selectedUnit.col === col && selectedUnit.row === row)) {
          drawHexPath(ctx, x, y, HEX_SIZE - 2);
          ctx.fillStyle = 'rgba(247, 219, 120, 0.25)';
          ctx.fill();
          ctx.strokeStyle = 'rgba(255, 226, 130, 0.8)';
          ctx.lineWidth = 1.4;
          ctx.stroke();
        }

        if (showMicroDecor) {
          drawTerrainDecor(ctx, tile.terrain, x, y, HEX_SIZE);
        }
      }
    }

    // 2. Draw territory borders on edges bordering other owners or unowned (culled)
    for (let row = minRow; row <= maxRow; row++) {
      for (let col = minCol; col <= maxCol; col++) {
        const tile = state.tiles[hexKey(col, row)];
        if (!tile?.ownerFactionId || tile.terrain === 'ocean') continue;
        const faction = state.factions[tile.ownerFactionId];
        if (!faction) continue;
        const { x, y } = hexToPixel(col, row, HEX_SIZE);
        drawHexPath(ctx, x, y, HEX_SIZE - 1.5);
        ctx.strokeStyle = `${faction.color}aa`;
        ctx.lineWidth = 1.8;
        ctx.stroke();
      }
    }

    // 3. Draw road network connecting adjacent road/city tiles (culled)
    ctx.save();
    ctx.lineCap = 'round';
    for (let row = minRow; row <= maxRow; row++) {
      for (let col = minCol; col <= maxCol; col++) {
        const tile = state.tiles[hexKey(col, row)];
        if (!tile || (!tile.hasRoad && !tile.cityId)) continue;
        const a = hexToPixel(tile.col, tile.row, HEX_SIZE);
        const neighbors = getNeighbors(tile.col, tile.row, state.mapCols, state.mapRows);
        let hasAdjacentRoad = false;
        for (const n of neighbors) {
          const nt = state.tiles[hexKey(n.col, n.row)];
          if (!nt || (!nt.hasRoad && !nt.cityId)) continue;
          hasAdjacentRoad = true;
          if (n.row > tile.row || (n.row === tile.row && n.col > tile.col)) {
            const b = hexToPixel(n.col, n.row, HEX_SIZE);
            ctx.strokeStyle = '#5c4228';
            ctx.lineWidth = 5.5;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();

            ctx.strokeStyle = '#d9be8b';
            ctx.lineWidth = 2.6;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
          }
        }
        if (!hasAdjacentRoad && tile.hasRoad && !tile.cityId) {
          ctx.fillStyle = '#d9be8b';
          ctx.strokeStyle = '#5c4228';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(a.x, a.y, 4.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }
    }
    ctx.restore();

    // 4. Draw hovered path preview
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

    // 4b. Draw player trade route lines
    if (showTradeRoutes) {
      ctx.save();
      ctx.lineWidth = 2.2;
      ctx.setLineDash([7, 5]);
      for (const caravan of Object.values(state.caravans)) {
        if (caravan.factionId !== state.playerFactionId || caravan.path.length < 2) continue;
        ctx.strokeStyle =
          caravan.direction === 'outbound'
            ? 'rgba(247, 206, 102, 0.78)'
            : 'rgba(116, 224, 179, 0.78)';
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

    // 5. Draw improvements (culled)
    for (let row = minRow; row <= maxRow; row++) {
      for (let col = minCol; col <= maxCol; col++) {
        const tile = state.tiles[hexKey(col, row)];
        if (!tile || tile.improvement === 'none' || tile.cityId) continue;
        const { x, y } = hexToPixel(tile.col, tile.row, HEX_SIZE);
        drawImprovementGlyph(ctx, tile, x, y);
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
      ctx.strokeStyle = 'rgba(255,255,255,0.5)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }

    // 7. Draw cities (drawn after tiles/roads so labels sit cleanly on top)
    for (const city of Object.values(state.cities)) {
      const faction = state.factions[city.factionId];
      const { x, y } = hexToPixel(city.col, city.row, HEX_SIZE);
      drawCitySprite(ctx, city, faction?.color ?? '#c98a2c', x, y);
    }

    // 8. Draw units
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

    // 9. Draw active caravans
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
  }, [state, size, camera, reachable, selectedUnit, hoveredKey, hoveredPath, showTradeRoutes]);

  // Offscreen Minimap Terrain + City Cache (rebuilt only when map/cities/factions change)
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

  // Visible Minimap Composite (blits cached base + viewport rectangle)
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

    // If a player unit is selected and user clicks a reachable tile (not own tile), move it!
    if (
      selectedUnit &&
      selectedUnit.factionId === state.playerFactionId &&
      reachable?.has(clickedKey) &&
      !(selectedUnit.col === coord.col && selectedUnit.row === coord.row)
    ) {
      // Allow clicking friendly city/unit tile if they clearly meant to move onto it OR select?
      // If there's another player unit on the target hex, select that hex instead of stacking confusingly unless empty.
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

  const jumpToCapital = () => {
    const cap = Object.values(state.cities).find((c) => c.factionId === state.playerFactionId);
    if (cap) centerOnHex(cap.col, cap.row, 0.9);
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
      </div>

      {hoveredTile && (
        <div className="map-hint-bar">
          ({hoveredTile.col}, {hoveredTile.row}) {TERRAINS[hoveredTile.terrain].name}
          {hoveredCity && ` ｜ ${hoveredCity.name} (${CULTURES[hoveredCity.culture].shortName})`}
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
