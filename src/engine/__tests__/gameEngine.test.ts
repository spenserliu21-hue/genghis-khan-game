import { describe, expect, it } from 'vitest';
import { CITY_BANNERS, RULER_PORTRAITS } from '../../data/assets';
import { TERRAINS } from '../../data/cultures';
import { EURASIA_RIVERS, FACTION_SEEDS, MAP_COLS, MAP_ROWS } from '../../data/eurasiaMap';
import { SPECIALTIES } from '../../data/trade';
import {
  findBestPath,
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
  canRecruitUnit,
  cancelCaravan,
  createInitialGameState,
  dispatchCaravan,
  endTurn,
  estimateCaravanTrade,
  findRoadConnectedCities,
  getCityAvailableCargos,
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
  it('initializes 240x100 map (24,000 tiles), 6 factions, 19 cities on passable land, and starting units', () => {
    expect(MAP_COLS).toBe(240);
    expect(MAP_ROWS).toBe(100);

    const state = createInitialGameState('mongol');
    expect(Object.keys(state.tiles)).toHaveLength(24000);
    expect(Object.keys(state.factions)).toHaveLength(FACTION_SEEDS.length);
    expect(Object.keys(state.cities)).toHaveLength(19);
    expect(state.selectedHexKey).toBeNull();
    expect(state.selectedUnitId).toBeNull();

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

describe('Phase 2: Culture, Specialties, Caravans & Unlocks', () => {
  it('assigns valid specialties to all 19 cities and routes caravans across Eurasia', () => {
    const state = createInitialGameState('mongol');
    for (const city of Object.values(state.cities)) {
      expect(SPECIALTIES[city.specialtyId]).toBeDefined();
      expect(city.cultureLevels.weapons).toBeGreaterThan(0);
      expect(city.cultureLevels.craft).toBeGreaterThan(0);
    }

    const pathToLinan = findBestPath(
      state,
      { col: state.cities.karakorum.col, row: state.cities.karakorum.row },
      { col: state.cities.linan.col, row: state.cities.linan.row }
    );
    expect(pathToLinan.length).toBeGreaterThan(5);

    const pathToSamarkand = findBestPath(
      state,
      { col: state.cities.karakorum.col, row: state.cities.karakorum.row },
      { col: state.cities.samarkand.col, row: state.cities.samarkand.row }
    );
    expect(pathToSamarkand.length).toBeGreaterThan(5);
  });

  it('estimates higher profits for cross-culture trade and diffuses culture on return trip', () => {
    const state = createInitialGameState('mongol');
    const sameCultureEst = estimateCaravanTrade(state, 'karakorum', 'kerulen');
    const crossCultureEst = estimateCaravanTrade(state, 'karakorum', 'linan');

    expect(sameCultureEst.reachable).toBe(true);
    expect(crossCultureEst.reachable).toBe(true);
    expect(crossCultureEst.isCrossCulture).toBe(true);
    expect(crossCultureEst.estimatedGoldPerTrip).toBeGreaterThan(sameCultureEst.estimatedGoldPerTrip);
    expect(crossCultureEst.cultureGains.agriculture).toBeGreaterThan(0);
    expect(crossCultureEst.cultureGains.craft).toBeGreaterThan(0);

    const disp = dispatchCaravan(state, 'karakorum', 'zhongdu');
    expect(disp.ok).toBe(true);
    const caravanId = Object.keys(disp.state.caravans)[0];
    expect(caravanId).toBeDefined();

    const startAgri = disp.state.cities.karakorum.cultureLevels.agriculture;
    const startCraft = disp.state.cities.karakorum.cultureLevels.craft;

    // Advance turns until at least 1 round trip finishes
    let sim = disp.state;
    for (let i = 0; i < 18; i++) {
      sim = endTurn(sim);
      if (sim.caravans[caravanId]?.tripsCompleted >= 1) break;
    }

    expect(sim.caravans[caravanId].tripsCompleted).toBeGreaterThanOrEqual(1);
    expect(sim.caravans[caravanId].totalGoldEarned).toBeGreaterThan(0);
    expect(sim.cities.karakorum.cultureLevels.agriculture).toBeGreaterThan(startAgri);
    expect(sim.cities.karakorum.cultureLevels.craft).toBeGreaterThan(startCraft);

    const cancelled = cancelCaravan(sim, caravanId);
    expect(cancelled.ok).toBe(true);
    expect(cancelled.state.caravans[caravanId]).toBeUndefined();
  });

  it('enforces culture unlock gates on special buildings and cultural units', () => {
    let state = createInitialGameState('mongol');
    state = {
      ...state,
      factions: {
        ...state.factions,
        mongol: { ...state.factions.mongol, gold: 4000, food: 4000 },
      },
    };

    // Mongol starts with pasture 74 & tactics 78 -> horse_breeding & mongol_horse_archer unlocked,
    // while irrigation_canal (agriculture 65) & european_knight (architecture 60/weapons 65) are locked
    expect(canRecruitUnit(state, 'karakorum', 'mongol_horse_archer').allowed).toBe(true);
    expect(canRecruitUnit(state, 'karakorum', 'european_knight').allowed).toBe(false);

    const worker = Object.values(state.units).find(
      (u) => u.factionId === 'mongol' && u.type === 'worker'
    )!;
    const steppeTile = Object.values(state.tiles).find(
      (t) =>
        t.terrain === 'steppe' &&
        !t.cityId &&
        t.improvement === 'none' &&
        (!t.ownerFactionId || t.ownerFactionId === 'mongol')
    )!;

    state = {
      ...state,
      units: {
        ...state.units,
        [worker.id]: { ...worker, col: steppeTile.col, row: steppeTile.row, ap: 4 },
      },
    };

    expect(canPerformBuildAction(state, worker.id, 'irrigation_canal').allowed).toBe(false);
    expect(canPerformBuildAction(state, worker.id, 'horse_breeding').allowed).toBe(true);

    const builtHorse = buildImprovement(state, worker.id, 'horse_breeding');
    expect(builtHorse.ok).toBe(true);
    expect(
      builtHorse.state.tiles[hexKey(steppeTile.col, steppeTile.row)].improvement
    ).toBe('horse_breeding');

    // Simulate trade absorbing European & Chinese culture
    const boostedState = {
      ...builtHorse.state,
      cities: {
        ...builtHorse.state.cities,
        karakorum: {
          ...builtHorse.state.cities.karakorum,
          cultureLevels: {
            ...builtHorse.state.cities.karakorum.cultureLevels,
            agriculture: 70,
            architecture: 65,
            weapons: 68,
            craft: 65,
          },
        },
      },
    };

    expect(canRecruitUnit(boostedState, 'karakorum', 'european_knight').allowed).toBe(true);
    const knightRes = recruitUnit(boostedState, 'karakorum', 'european_knight');
    expect(knightRes.ok).toBe(true);
    expect(
      Object.values(knightRes.state.units).some((u) => u.type === 'european_knight')
    ).toBe(true);
  });

  it('migrates legacy Phase 1 save payloads cleanly', () => {
    const state = createInitialGameState('song');
    const legacy = {
      ...state,
      version: 1,
      caravans: undefined,
      market: undefined,
    };
    const imported = importSaveFromJson(JSON.stringify(legacy));
    expect(imported).not.toBeNull();
    expect(imported?.caravans).toEqual({});
    expect(imported?.market?.trends).toHaveLength(2);
    expect(imported?.version).toBe(3);
  });

  it('seeds diverse regional wild resources, inherits regional specialties on new_city, and supports multi-cargo & dynamic market pricing', () => {
    let state = createInitialGameState('mongol');

    // Wild resource nodes across diverse regions
    const resourceTiles = Object.values(state.tiles).filter((t) => Boolean(t.resourceSpecialtyId));
    expect(resourceTiles.length).toBeGreaterThanOrEqual(25);
    const uniqueResourceSpecs = new Set(resourceTiles.map((t) => t.resourceSpecialtyId));
    expect(uniqueResourceSpecs.has('siberian_sable')).toBe(true);
    expect(uniqueResourceSpecs.has('indian_spices_gems')).toBe(true);
    expect(uniqueResourceSpecs.has('japanese_lacquer')).toBe(true);
    expect(uniqueResourceSpecs.has('arabian_frankincense')).toBe(true);

    // Market state starts populated with trends & multipliers
    expect(state.market.trends).toHaveLength(2);
    expect(state.market.priceMultipliers.indian_spices_gems).toBeGreaterThan(0.7);

    // Founding a new city in India inherits indian_spices_gems
    const indianTile = resourceTiles.find(
      (t) =>
        t.resourceSpecialtyId === 'indian_spices_gems' &&
        Object.values(state.cities).every(
          (c) => hexDistance({ col: c.col, row: c.row }, { col: t.col, row: t.row }) >= 3
        )
    )!;
    expect(indianTile).toBeDefined();

    const worker = Object.values(state.units).find(
      (u) => u.factionId === 'mongol' && u.type === 'worker'
    )!;
    state = {
      ...state,
      factions: {
        ...state.factions,
        mongol: { ...state.factions.mongol, gold: 4000, food: 4000 },
      },
      units: {
        ...state.units,
        [worker.id]: { ...worker, col: indianTile.col, row: indianTile.row, ap: 4 },
      },
    };

    const founded = buildImprovement(state, worker.id, 'new_city', '德里');
    expect(founded.ok).toBe(true);
    const delhi = Object.values(founded.state.cities).find((c) => c.name === '德里')!;
    expect(delhi).toBeDefined();
    expect(delhi.specialtyId).toBe('indian_spices_gems');

    // Multi-cargo & custom cargo dispatch (e.g. near Karakorum or Linan)
    const linanCargos = getCityAvailableCargos(founded.state, 'linan');
    expect(linanCargos[0]).toBe('silk_porcelain');

    // Add a nearby wild resource next to samarkand or check samarkand's available cargos
    const samCargos = getCityAvailableCargos(founded.state, 'samarkand');
    expect(samCargos).toContain('samarkand_paper');
    expect(samCargos.length).toBeGreaterThanOrEqual(2);

    const altCargo = samCargos.find((c) => c !== 'samarkand_paper')!;
    const dispAlt = dispatchCaravan(founded.state, 'samarkand', 'linan', altCargo);
    expect(dispAlt.ok).toBe(true);
    const createdCaravan = Object.values(dispAlt.state.caravans).find(
      (c) => c.homeCityId === 'samarkand' && c.targetCityId === 'linan'
    )!;
    expect(createdCaravan.cargoSpecialtyId).toBe(altCargo);

    // Market saturation reduces demandFactor when recentSupply has entries
    const saturatedState = {
      ...dispAlt.state,
      market: {
        ...dispAlt.state.market,
        recentSupply: { [`linan:${altCargo}`]: 2 },
      },
    };
    const estFresh = estimateCaravanTrade(dispAlt.state, 'samarkand', 'linan', altCargo);
    const estSat = estimateCaravanTrade(saturatedState, 'samarkand', 'linan', altCargo);
    expect(estSat.demandFactor).toBeLessThan(estFresh.demandFactor);
    expect(estSat.estimatedGoldPerTrip).toBeLessThan(estFresh.estimatedGoldPerTrip);

    // Advancing turn updates seasonal market
    const nextTurnState = endTurn(dispAlt.state);
    expect(nextTurnState.market.trends).toHaveLength(2);
  });

  it('marks Eurasian rivers with irrigation food bonuses and provides art assets for all cultures & factions', () => {
    const state = createInitialGameState('song');
    expect(EURASIA_RIVERS.length).toBeGreaterThanOrEqual(10);

    const riverTiles = Object.values(state.tiles).filter((t) => t.hasRiver);
    expect(riverTiles.length).toBeGreaterThan(80);

    // Compare farm food bonus on a river tile vs non-river tile near a city
    const xiangyang = state.cities.xiangyang;
    const neighborRiver = getNeighbors(xiangyang.col, xiangyang.row, MAP_COLS, MAP_ROWS).find((n) => {
      const t = state.tiles[hexKey(n.col, n.row)];
      return t && t.hasRiver && !t.cityId;
    });
    expect(neighborRiver).toBeDefined();

    const riverKey = hexKey(neighborRiver!.col, neighborRiver!.row);
    const withRiverFarm = {
      ...state,
      tiles: {
        ...state.tiles,
        [riverKey]: { ...state.tiles[riverKey], improvement: 'farm' as const, hasRiver: true },
      },
    };
    const withoutRiverFarm = {
      ...state,
      tiles: {
        ...state.tiles,
        [riverKey]: { ...state.tiles[riverKey], improvement: 'farm' as const, hasRiver: false },
      },
    };

    const previewRiver = calculateCityPreview(withRiverFarm, xiangyang.id);
    const previewDry = calculateCityPreview(withoutRiverFarm, xiangyang.id);
    expect(previewRiver.farmBonus).toBe(previewDry.farmBonus + 15);

    // Artwork paths exist for all 4 cultures and all 6 factions
    expect(Object.keys(CITY_BANNERS)).toHaveLength(4);
    for (const f of FACTION_SEEDS) {
      expect(RULER_PORTRAITS[f.id]).toBeTruthy();
    }
  });
});
