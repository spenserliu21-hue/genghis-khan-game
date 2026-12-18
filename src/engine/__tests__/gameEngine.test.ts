import { describe, expect, it } from 'vitest';
import { TERRAINS } from '../../data/cultures';
import { FACTION_SEEDS, MAP_COLS, MAP_ROWS } from '../../data/eurasiaMap';
import {
  getNeighbors,
  getReachableHexes,
  hexDistance,
  hexKey,
  hexToPixel,
  pixelToHex,
} from '../../utils/hex';
import { exportSaveToJson, importSaveFromJson } from '../../utils/storage';
import {
  buildImprovement,
  calculateCityPreview,
  canPerformBuildAction,
  createInitialGameState,
  endTurn,
  findRoadConnectedCities,
  investCity,
  moveUnit,
  recruitUnit,
} from '../gameEngine';

describe('Hex Grid Math', () => {
  it('converts hexToPixel and pixelToHex back accurately', () => {
    const size = 34;
    for (let row = 0; row < 10; row++) {
      for (let col = 0; col < 10; col++) {
        const px = hexToPixel(col, row, size);
        const back = pixelToHex(px.x, px.y, size);
        expect(back).toEqual({ col, row });
      }
    }
  });

  it('maintains symmetric neighbor relationships and valid hex distances', () => {
    const neighbors = getNeighbors(10, 5, MAP_COLS, MAP_ROWS);
    expect(neighbors).toHaveLength(6);
    for (const n of neighbors) {
      expect(hexDistance({ col: 10, row: 5 }, n)).toBe(1);
      const back = getNeighbors(n.col, n.row, MAP_COLS, MAP_ROWS);
      expect(back.some((b) => b.col === 10 && b.row === 5)).toBe(true);
    }
  });
});

describe('Initial Eurasian World', () => {
  it('initializes 100x50 map (5,000 tiles), 6 factions, 19 cities on passable land, and starting units', () => {
    expect(MAP_COLS).toBe(100);
    expect(MAP_ROWS).toBe(50);

    const state = createInitialGameState('mongol');
    expect(Object.keys(state.tiles)).toHaveLength(5000);
    expect(Object.keys(state.factions)).toHaveLength(FACTION_SEEDS.length);
    expect(Object.keys(state.cities)).toHaveLength(19);

    for (const city of Object.values(state.cities)) {
      const tile = state.tiles[hexKey(city.col, city.row)];
      expect(tile).toBeDefined();
      expect(TERRAINS[tile.terrain].passable).toBe(true);
      expect(tile.cityId).toBe(city.id);

      const passableNeighbors = getNeighbors(city.col, city.row, MAP_COLS, MAP_ROWS).filter(
        (n) => TERRAINS[state.tiles[hexKey(n.col, n.row)].terrain].passable
      );
      expect(passableNeighbors.length).toBeGreaterThanOrEqual(2);
    }

    const playerUnits = Object.values(state.units).filter(
      (u) => u.factionId === 'mongol'
    );
    expect(playerUnits.length).toBeGreaterThanOrEqual(2);
  });
});

describe('Unit Movement & Work Corps Construction', () => {
  it('computes reachable hexes and moves player worker while deducting AP', () => {
    const state = createInitialGameState('song');
    const worker = Object.values(state.units).find(
      (u) => u.factionId === 'song' && u.type === 'worker'
    )!;
    expect(worker).toBeDefined();

    const reachable = getReachableHexes(state, worker);
    expect(reachable.size).toBeGreaterThan(1);

    const targetKey = Array.from(reachable.keys()).find(
      (k) => k !== hexKey(worker.col, worker.row)
    )!;
    const [tc, tr] = targetKey.split(',').map(Number);

    const moved = moveUnit(state, worker.id, tc, tr);
    expect(moved.ok).toBe(true);
    expect(moved.state.units[worker.id].col).toBe(tc);
    expect(moved.state.units[worker.id].row).toBe(tr);
    expect(moved.state.units[worker.id].ap).toBeLessThan(worker.ap);
  });

  it('builds roads and farms, and founds a new city >= 3 hexes away', () => {
    let state = createInitialGameState('mongol');
    state = {
      ...state,
      factions: {
        ...state.factions,
        mongol: { ...state.factions.mongol, gold: 3000, food: 3000 },
      },
    };

    const worker = Object.values(state.units).find(
      (u) => u.factionId === 'mongol' && u.type === 'worker'
    )!;

    // Move worker to a distant empty steppe tile >= 3 hexes from existing cities
    const farTile = Object.values(state.tiles).find((t) => {
      if (t.terrain !== 'steppe' && t.terrain !== 'plains') return false;
      if (t.cityId || t.hasRoad) return false;
      return Object.values(state.cities).every(
        (c) => hexDistance({ col: c.col, row: c.row }, { col: t.col, row: t.row }) >= 3
      );
    })!;
    expect(farTile).toBeDefined();

    // Place worker directly on farTile for deterministic construction test
    state = {
      ...state,
      units: {
        ...state.units,
        [worker.id]: { ...worker, col: farTile.col, row: farTile.row, ap: 4 },
      },
    };

    const roadRes = buildImprovement(state, worker.id, 'road');
    expect(roadRes.ok).toBe(true);
    expect(roadRes.state.tiles[hexKey(farTile.col, farTile.row)].hasRoad).toBe(true);

    const pastureRes = buildImprovement(roadRes.state, worker.id, 'pasture');
    expect(pastureRes.ok).toBe(true);
    expect(pastureRes.state.tiles[hexKey(farTile.col, farTile.row)].improvement).toBe('pasture');

    const cityRes = buildImprovement(pastureRes.state, worker.id, 'new_city', '烏蘭巴托');
    expect(cityRes.ok).toBe(true);
    expect(Object.keys(cityRes.state.cities)).toHaveLength(20);
    expect(cityRes.state.units[worker.id]).toBeUndefined();
    const founded = Object.values(cityRes.state.cities).find((c) => c.name === '烏蘭巴托');
    expect(founded).toBeDefined();
  });

  it('demolishes roads while preserving improvements, and rejects invalid road demolitions', () => {
    let state = createInitialGameState('mongol');
    state = {
      ...state,
      factions: {
        ...state.factions,
        mongol: { ...state.factions.mongol, gold: 2000, food: 2000 },
      },
    };
    const worker = Object.values(state.units).find(
      (u) => u.factionId === 'mongol' && u.type === 'worker'
    )!;

    // Cannot demolish road on a city hex
    const cityCheck = canPerformBuildAction(state, worker.id, 'demolish_road');
    expect(cityCheck.allowed).toBe(false);

    // Find an unroaded steppe/plains tile >= 3 hexes from cities
    const testTile = Object.values(state.tiles).find(
      (t) =>
        (t.terrain === 'steppe' || t.terrain === 'plains') &&
        !t.cityId &&
        !t.hasRoad &&
        (!t.ownerFactionId || t.ownerFactionId === 'mongol')
    )!;
    state = {
      ...state,
      units: {
        ...state.units,
        [worker.id]: { ...worker, col: testTile.col, row: testTile.row, ap: 4 },
      },
    };

    // Cannot demolish when no road exists
    expect(canPerformBuildAction(state, worker.id, 'demolish_road').allowed).toBe(false);

    // Build road & pasture, then demolish road -> road gone, pasture preserved
    const builtRoad = buildImprovement(state, worker.id, 'road');
    expect(builtRoad.ok).toBe(true);
    const builtPasture = buildImprovement(builtRoad.state, worker.id, 'pasture');
    expect(builtPasture.ok).toBe(true);

    const goldBefore = builtPasture.state.factions.mongol.gold;
    const foodBefore = builtPasture.state.factions.mongol.food;
    const apBefore = builtPasture.state.units[worker.id].ap;

    const demolished = buildImprovement(builtPasture.state, worker.id, 'demolish_road');
    expect(demolished.ok).toBe(true);
    const updatedTile = demolished.state.tiles[hexKey(testTile.col, testTile.row)];
    expect(updatedTile.hasRoad).toBe(false);
    expect(updatedTile.improvement).toBe('pasture');
    expect(demolished.state.factions.mongol.gold).toBe(goldBefore - 20);
    expect(demolished.state.factions.mongol.food).toBe(foodBefore - 10);
    expect(demolished.state.units[worker.id].ap).toBe(apBefore - 1);
  });

  it('disconnects road-linked cities when a connecting road tile is demolished', () => {
    let state = createInitialGameState('mongol');
    const karakorum = state.cities.karakorum;
    const kerulen = state.cities.kerulen;
    expect(
      findRoadConnectedCities(state, karakorum).some((c) => c.id === kerulen.id)
    ).toBe(true);

    // Find a road hex strictly between karakorum and kerulen (non-city)
    const middleRoad = Object.values(state.tiles).find(
      (t) =>
        t.hasRoad &&
        !t.cityId &&
        t.col > karakorum.col &&
        t.col < kerulen.col
    )!;
    expect(middleRoad).toBeDefined();

    const worker = Object.values(state.units).find(
      (u) => u.factionId === 'mongol' && u.type === 'worker'
    )!;
    state = {
      ...state,
      tiles: {
        ...state.tiles,
        [hexKey(middleRoad.col, middleRoad.row)]: {
          ...middleRoad,
          ownerFactionId: 'mongol',
        },
      },
      units: {
        ...state.units,
        [worker.id]: { ...worker, col: middleRoad.col, row: middleRoad.row, ap: 4 },
      },
    };

    const res = buildImprovement(state, worker.id, 'demolish_road');
    expect(res.ok).toBe(true);
    expect(
      findRoadConnectedCities(res.state, res.state.cities.karakorum).some(
        (c) => c.id === kerulen.id
      )
    ).toBe(false);
  });
});

describe('Domestic Governance, Turns & Save/Load', () => {
  it('supports city investment, unit recruitment, and seasonal turn progression', () => {
    let state = createInitialGameState('khwarazm');
    const capital = Object.values(state.cities).find((c) => c.factionId === 'khwarazm')!;

    const inv = investCity(state, capital.id, 'commerce');
    expect(inv.ok).toBe(true);
    expect(inv.state.cities[capital.id].commerce).toBe(capital.commerce + 6);

    const rec = recruitUnit(inv.state, capital.id, 'worker');
    expect(rec.ok).toBe(true);
    expect(Object.keys(rec.state.units).length).toBe(Object.keys(state.units).length + 1);

    const previewBefore = calculateCityPreview(rec.state, capital.id);
    expect(previewBefore.goldIncome).toBeGreaterThan(0);

    let afterTurn = endTurn(rec.state);
    expect(afterTurn.season).toBe('summer');
    expect(afterTurn.year).toBe(1206);
    expect(afterTurn.factions.khwarazm.gold).toBeGreaterThan(rec.state.factions.khwarazm.gold);

    // Advance through autumn, winter, and into 1207 spring
    afterTurn = endTurn(afterTurn);
    expect(afterTurn.season).toBe('autumn');
    afterTurn = endTurn(afterTurn);
    expect(afterTurn.season).toBe('winter');
    afterTurn = endTurn(afterTurn);
    expect(afterTurn.season).toBe('spring');
    expect(afterTurn.year).toBe(1207);
  });

  it('round-trips exported save JSON cleanly', () => {
    const state = endTurn(createInitialGameState('europe'));
    const json = exportSaveToJson(state);
    const imported = importSaveFromJson(json);
    expect(imported).not.toBeNull();
    expect(imported?.playerFactionId).toBe('europe');
    expect(imported?.season).toBe('summer');
    expect(Object.keys(imported?.cities ?? {})).toHaveLength(19);
  });
});
