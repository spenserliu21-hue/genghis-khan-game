import type { GameState, HexTile, Season, Unit } from '../types/game';

export interface HexCoord {
  col: number;
  row: number;
}

export interface CubeCoord {
  q: number;
  r: number;
  s: number;
}

export interface ReachableNode {
  cost: number;
  parent: string | null;
}

const SQRT3 = Math.sqrt(3);

export function hexKey(col: number, row: number): string {
  return `${col},${row}`;
}

export function parseHexKey(key: string): HexCoord {
  const [c, r] = key.split(',').map(Number);
  return { col: c, row: r };
}

/**
 * Odd-r pointy-top hex offset to pixel center.
 */
export function hexToPixel(col: number, row: number, size: number): { x: number; y: number } {
  const x = size * SQRT3 * (col + 0.5 * (row & 1));
  const y = size * 1.5 * row;
  return { x, y };
}

/**
 * Odd-r offset to cube coordinates (q, r, s).
 */
export function offsetToCube(col: number, row: number): CubeCoord {
  const q = col - ((row - (row & 1)) >> 1);
  const r = row;
  const s = -q - r;
  return { q, r, s };
}

/**
 * Cube coordinates back to odd-r offset coordinates.
 */
export function cubeToOffset(q: number, r: number): HexCoord {
  const col = q + ((r - (r & 1)) >> 1);
  const row = r;
  return { col, row };
}

function cubeRound(qf: number, rf: number, sf: number): CubeCoord {
  let q = Math.round(qf);
  let r = Math.round(rf);
  let s = Math.round(sf);

  const qDiff = Math.abs(q - qf);
  const rDiff = Math.abs(r - rf);
  const sDiff = Math.abs(s - sf);

  if (qDiff > rDiff && qDiff > sDiff) {
    q = -r - s;
  } else if (rDiff > sDiff) {
    r = -q - s;
  } else {
    s = -q - r;
  }
  return { q, r, s };
}

/**
 * Pixel coordinates to odd-r pointy-top hex coordinate.
 */
export function pixelToHex(x: number, y: number, size: number): HexCoord {
  const qf = ((SQRT3 / 3) * x - (1 / 3) * y) / size;
  const rf = ((2 / 3) * y) / size;
  const sf = -qf - rf;
  const rounded = cubeRound(qf, rf, sf);
  return cubeToOffset(rounded.q, rounded.r);
}

/**
 * Returns valid in-bounds odd-r neighbors.
 */
export function getNeighbors(col: number, row: number, cols: number, rows: number): HexCoord[] {
  const isOdd = (row & 1) === 1;
  const deltas: Array<[number, number]> = isOdd
    ? [
        [1, 0],
        [1, -1],
        [0, -1],
        [-1, 0],
        [0, 1],
        [1, 1],
      ]
    : [
        [1, 0],
        [0, -1],
        [-1, -1],
        [-1, 0],
        [-1, 1],
        [0, 1],
      ];

  const result: HexCoord[] = [];
  for (const [dc, dr] of deltas) {
    const nc = col + dc;
    const nr = row + dr;
    if (nc >= 0 && nc < cols && nr >= 0 && nr < rows) {
      result.push({ col: nc, row: nr });
    }
  }
  return result;
}

export function hexDistance(a: HexCoord, b: HexCoord): number {
  const ac = offsetToCube(a.col, a.row);
  const bc = offsetToCube(b.col, b.row);
  return (Math.abs(ac.q - bc.q) + Math.abs(ac.r - bc.r) + Math.abs(ac.s - bc.s)) / 2;
}

export function getMoveCost(tile: HexTile, season: Season): number {
  if (tile.terrain === 'ocean' || tile.terrain === 'mountain') {
    return Infinity;
  }

  // Roads dramatically improve Eurasian travel speed
  if (tile.hasRoad || tile.cityId !== null) {
    return season === 'winter' ? 0.75 : 0.5;
  }

  let base = 1;
  switch (tile.terrain) {
    case 'plains':
    case 'steppe':
      base = 1;
      break;
    case 'forest':
    case 'hills':
      base = 1.5;
      break;
    case 'desert':
      base = 1.75;
      break;
    case 'tundra':
      base = 2;
      break;
  }

  if (season === 'winter') {
    if (tile.terrain === 'tundra' || tile.terrain === 'steppe' || tile.terrain === 'hills') {
      base += 0.5;
    } else {
      base += 0.25;
    }
  }

  return base;
}

/**
 * Dijkstra over the hex grid to find all tiles reachable within unit.ap.
 */
export function getReachableHexes(
  state: GameState,
  unit: Unit
): Map<string, ReachableNode> {
  const startKey = hexKey(unit.col, unit.row);
  const result = new Map<string, ReachableNode>();
  result.set(startKey, { cost: 0, parent: null });

  if (unit.ap <= 0) {
    return result;
  }

  const queue: Array<{ key: string; cost: number }> = [{ key: startKey, cost: 0 }];

  // Pre-index enemy cities and enemy units for fast blocking check
  const blockedKeys = new Set<string>();
  for (const city of Object.values(state.cities)) {
    if (city.factionId !== unit.factionId) {
      blockedKeys.add(hexKey(city.col, city.row));
    }
  }
  for (const other of Object.values(state.units)) {
    if (other.id !== unit.id && other.factionId !== unit.factionId) {
      blockedKeys.add(hexKey(other.col, other.row));
    }
  }

  while (queue.length > 0) {
    queue.sort((a, b) => a.cost - b.cost);
    const current = queue.shift()!;
    const best = result.get(current.key);
    if (!best || current.cost > best.cost) continue;

    const { col, row } = parseHexKey(current.key);
    const neighbors = getNeighbors(col, row, state.mapCols, state.mapRows);

    for (const n of neighbors) {
      const nKey = hexKey(n.col, n.row);
      if (blockedKeys.has(nKey)) continue;

      const tile = state.tiles[nKey];
      if (!tile) continue;

      const stepCost = getMoveCost(tile, state.season);
      if (!Number.isFinite(stepCost)) continue;

      const nextCost = Math.round((current.cost + stepCost) * 100) / 100;
      if (nextCost > unit.ap) continue;

      const existing = result.get(nKey);
      if (!existing || nextCost < existing.cost) {
        result.set(nKey, { cost: nextCost, parent: current.key });
        queue.push({ key: nKey, cost: nextCost });
      }
    }
  }

  return result;
}

export function reconstructPath(
  reachable: Map<string, ReachableNode>,
  targetKey: string
): HexCoord[] {
  if (!reachable.has(targetKey)) return [];
  const path: HexCoord[] = [];
  let cursor: string | null = targetKey;
  while (cursor) {
    path.unshift(parseHexKey(cursor));
    cursor = reachable.get(cursor)?.parent ?? null;
  }
  return path;
}
