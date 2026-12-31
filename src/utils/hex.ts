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

export function getMoveCost(tile: HexTile, season: Season, canCrossOcean = false): number {
  if (tile.terrain === 'ocean') {
    return canCrossOcean ? 1.0 : Infinity;
  }
  if (tile.terrain === 'mountain') {
    return Infinity;
  }

  // Roads and Silk Road caravanserais dramatically improve Eurasian travel speed
  if (tile.hasRoad || tile.cityId !== null || tile.improvement === 'caravanserai') {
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

  const heap: Array<{ key: string; cost: number }> = [{ key: startKey, cost: 0 }];
  const pushHeap = (item: { key: string; cost: number }) => {
    heap.push(item);
    let idx = heap.length - 1;
    while (idx > 0) {
      const parentIdx = (idx - 1) >> 1;
      if (heap[parentIdx].cost <= heap[idx].cost) break;
      const tmp = heap[parentIdx];
      heap[parentIdx] = heap[idx];
      heap[idx] = tmp;
      idx = parentIdx;
    }
  };
  const popHeap = () => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length > 0) {
      heap[0] = last;
      let idx = 0;
      const len = heap.length;
      while (true) {
        let smallest = idx;
        const left = (idx << 1) + 1;
        const right = left + 1;
        if (left < len && heap[left].cost < heap[smallest].cost) smallest = left;
        if (right < len && heap[right].cost < heap[smallest].cost) smallest = right;
        if (smallest === idx) break;
        const tmp = heap[idx];
        heap[idx] = heap[smallest];
        heap[smallest] = tmp;
        idx = smallest;
      }
    }
    return top;
  };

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

  const canCrossOcean = unit.type === 'warship' || Boolean(unit.canCrossOcean);

  while (heap.length > 0) {
    const current = popHeap();
    const best = result.get(current.key);
    if (!best || current.cost > best.cost) continue;

    const { col, row } = parseHexKey(current.key);
    const neighbors = getNeighbors(col, row, state.mapCols, state.mapRows);

    for (const n of neighbors) {
      const nKey = hexKey(n.col, n.row);
      if (blockedKeys.has(nKey)) continue;

      const tile = state.tiles[nKey];
      if (!tile) continue;

      const stepCost = getMoveCost(tile, state.season, canCrossOcean);
      if (!Number.isFinite(stepCost)) continue;

      const nextCost = Math.round((current.cost + stepCost) * 100) / 100;
      if (nextCost > unit.ap) continue;

      const existing = result.get(nKey);
      if (!existing || nextCost < existing.cost) {
        result.set(nKey, { cost: nextCost, parent: current.key });
        pushHeap({ key: nKey, cost: nextCost });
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

/**
 * Virtual maritime ferry sea-lanes allowing caravans to cross narrow historic straits
 * (e.g. Tsushima Strait between Korea and Japan) without turning ocean tiles into land.
 */
export const MARITIME_FERRY_LINKS: Array<{
  a: HexCoord;
  b: HexCoord;
  cost: number;
  name: string;
}> = [
  {
    a: { col: 205, row: 62 },
    b: { col: 212, row: 62 },
    cost: 3.0,
    name: '對馬海峽航線',
  },
];

function getFerryNeighbors(col: number, row: number): Array<{ coord: HexCoord; cost: number }> {
  const out: Array<{ coord: HexCoord; cost: number }> = [];
  for (const link of MARITIME_FERRY_LINKS) {
    if (link.a.col === col && link.a.row === row) {
      out.push({ coord: link.b, cost: link.cost });
    } else if (link.b.col === col && link.b.row === row) {
      out.push({ coord: link.a, cost: link.cost });
    }
  }
  return out;
}

/**
 * Weighted A* over passable land tiles (plus virtual maritime ferry sea-lanes),
 * preferring paved roads & caravanserais. Used by long-distance Eurasian trade caravans.
 */
export function findBestPath(
  state: GameState,
  from: HexCoord,
  to: HexCoord
): HexCoord[] {
  const startKey = hexKey(from.col, from.row);
  const goalKey = hexKey(to.col, to.row);
  if (startKey === goalKey) return [from];

  const startTile = state.tiles[startKey];
  const goalTile = state.tiles[goalKey];
  if (
    !startTile ||
    !goalTile ||
    !Number.isFinite(getMoveCost(startTile, 'spring')) ||
    !Number.isFinite(getMoveCost(goalTile, 'spring'))
  ) {
    return [];
  }

  const gScore = new Map<string, number>([[startKey, 0]]);
  const cameFrom = new Map<string, string | null>([[startKey, null]]);
  const closed = new Set<string>();

  // Simple binary min-heap for fast 240x100 A*
  const heap: Array<{ key: string; f: number }> = [
    { key: startKey, f: hexDistance(from, to) * 0.505 },
  ];

  const pushHeap = (item: { key: string; f: number }) => {
    heap.push(item);
    let idx = heap.length - 1;
    while (idx > 0) {
      const parentIdx = (idx - 1) >> 1;
      if (heap[parentIdx].f <= heap[idx].f) break;
      const tmp = heap[parentIdx];
      heap[parentIdx] = heap[idx];
      heap[idx] = tmp;
      idx = parentIdx;
    }
  };

  const popHeap = () => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length > 0) {
      heap[0] = last;
      let idx = 0;
      while (true) {
        const left = idx * 2 + 1;
        const right = idx * 2 + 2;
        let smallest = idx;
        if (left < heap.length && heap[left].f < heap[smallest].f) smallest = left;
        if (right < heap.length && heap[right].f < heap[smallest].f) smallest = right;
        if (smallest === idx) break;
        const tmp = heap[idx];
        heap[idx] = heap[smallest];
        heap[smallest] = tmp;
        idx = smallest;
      }
    }
    return top;
  };

  while (heap.length > 0) {
    const current = popHeap();
    if (current.key === goalKey) {
      const path: HexCoord[] = [];
      let cursor: string | null = goalKey;
      while (cursor) {
        path.unshift(parseHexKey(cursor));
        cursor = cameFrom.get(cursor) ?? null;
      }
      return path;
    }

    if (closed.has(current.key)) continue;
    closed.add(current.key);

    const curG = gScore.get(current.key) ?? Infinity;
    const { col, row } = parseHexKey(current.key);
    const neighbors = getNeighbors(col, row, state.mapCols, state.mapRows);

    for (const n of neighbors) {
      const nKey = hexKey(n.col, n.row);
      if (closed.has(nKey)) continue;
      const nt = state.tiles[nKey];
      if (!nt) continue;

      const stepCost = getMoveCost(nt, 'spring');
      if (!Number.isFinite(stepCost)) continue;

      const tentativeG = curG + stepCost;
      if (tentativeG < (gScore.get(nKey) ?? Infinity)) {
        cameFrom.set(nKey, current.key);
        gScore.set(nKey, tentativeG);
        pushHeap({ key: nKey, f: tentativeG + hexDistance(n, to) * 0.505 });
      }
    }

    for (const ferry of getFerryNeighbors(col, row)) {
      const nKey = hexKey(ferry.coord.col, ferry.coord.row);
      if (closed.has(nKey)) continue;
      const nt = state.tiles[nKey];
      if (!nt || !Number.isFinite(getMoveCost(nt, 'spring'))) continue;

      const tentativeG = curG + ferry.cost;
      if (tentativeG < (gScore.get(nKey) ?? Infinity)) {
        cameFrom.set(nKey, current.key);
        gScore.set(nKey, tentativeG);
        pushHeap({ key: nKey, f: tentativeG + hexDistance(ferry.coord, to) * 0.505 });
      }
    }
  }

  return [];
}

/**
 * Weighted A* strictly over passable land hexes owned by `factionId` or unowned.
 * Never crosses ocean, mountains, enemy territory, or maritime ferry sea-lanes.
 * Prefers low-cost terrain and existing roads/cities/caravanserais (cost 0.5).
 */
export function findRoadBuildPath(
  state: GameState,
  from: HexCoord,
  to: HexCoord,
  factionId: string
): HexCoord[] {
  const startKey = hexKey(from.col, from.row);
  const goalKey = hexKey(to.col, to.row);

  const isBuildableTile = (tile: HexTile | undefined): boolean => {
    if (!tile) return false;
    if (tile.terrain === 'ocean' || tile.terrain === 'mountain') return false;
    if (tile.ownerFactionId && tile.ownerFactionId !== factionId) return false;
    if (tile.cityId && state.cities[tile.cityId]?.factionId !== factionId) return false;
    return true;
  };

  const startTile = state.tiles[startKey];
  const goalTile = state.tiles[goalKey];
  if (!isBuildableTile(startTile) || !isBuildableTile(goalTile)) {
    return [];
  }
  if (startKey === goalKey) return [{ col: from.col, row: from.row }];

  const gScore = new Map<string, number>([[startKey, 0]]);
  const cameFrom = new Map<string, string | null>([[startKey, null]]);
  const closed = new Set<string>();
  const heap: Array<{ key: string; f: number }> = [
    { key: startKey, f: hexDistance(from, to) * 0.5 },
  ];

  const pushHeap = (item: { key: string; f: number }) => {
    heap.push(item);
    let idx = heap.length - 1;
    while (idx > 0) {
      const parentIdx = (idx - 1) >> 1;
      if (heap[parentIdx].f <= heap[idx].f) break;
      const tmp = heap[parentIdx];
      heap[parentIdx] = heap[idx];
      heap[idx] = tmp;
      idx = parentIdx;
    }
  };

  const popHeap = () => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length > 0) {
      heap[0] = last;
      let idx = 0;
      while (true) {
        const left = idx * 2 + 1;
        const right = idx * 2 + 2;
        let smallest = idx;
        if (left < heap.length && heap[left].f < heap[smallest].f) smallest = left;
        if (right < heap.length && heap[right].f < heap[smallest].f) smallest = right;
        if (smallest === idx) break;
        const tmp = heap[idx];
        heap[idx] = heap[smallest];
        heap[smallest] = tmp;
        idx = smallest;
      }
    }
    return top;
  };

  while (heap.length > 0) {
    const current = popHeap();
    if (current.key === goalKey) {
      const path: HexCoord[] = [];
      let cursor: string | null = goalKey;
      while (cursor) {
        path.unshift(parseHexKey(cursor));
        cursor = cameFrom.get(cursor) ?? null;
      }
      return path;
    }

    if (closed.has(current.key)) continue;
    closed.add(current.key);

    const curG = gScore.get(current.key) ?? Infinity;
    const { col, row } = parseHexKey(current.key);
    const neighbors = getNeighbors(col, row, state.mapCols, state.mapRows);

    for (const n of neighbors) {
      const nKey = hexKey(n.col, n.row);
      if (closed.has(nKey)) continue;
      const nt = state.tiles[nKey];
      if (!isBuildableTile(nt)) continue;

      const stepCost =
        nt.hasRoad || nt.cityId !== null || nt.improvement === 'caravanserai'
          ? 0.5
          : getMoveCost(nt, 'spring');
      if (!Number.isFinite(stepCost)) continue;

      const tentativeG = curG + stepCost;
      if (tentativeG < (gScore.get(nKey) ?? Infinity)) {
        cameFrom.set(nKey, current.key);
        gScore.set(nKey, tentativeG);
        pushHeap({ key: nKey, f: tentativeG + hexDistance(n, to) * 0.5 });
      }
    }
  }

  return [];
}
