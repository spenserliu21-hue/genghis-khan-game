import { describe, expect, it } from 'vitest';
import { CITY_BANNERS, CUSTOM_PORTRAITS, RULER_PORTRAITS } from '../../data/assets';
import { TERRAINS, UNIT_COSTS } from '../../data/cultures';
import { CITY_SEEDS, EURASIA_RIVERS, FACTION_SEEDS, MAP_COLS, MAP_ROWS } from '../../data/eurasiaMap';
import { SPECIALTIES } from '../../data/trade';
import { TRAIT_LIST, TREASURE_SEEDS } from '../../data/treasures';
import type { CustomGeneralDraft } from '../../types/game';
import {
  findBestPath,
  findRoadBuildPath,
  getNeighbors,
  getReachableHexes,
  hexDistance,
  hexKey,
  hexToPixel,
  pixelToHex,
} from '../../utils/hex';
import { exportSaveToJson, importSaveFromJson } from '../../utils/storage';
import {
  applyCheatAction,
  appointAdvisor,
  appointGovernor,
  assignRoadBuildPlan,
  bestowTreasureToGeneral,
  buildImprovement,
  calculateCityPreview,
  canPerformBuildAction,
  canRecruitUnit,
  cancelCaravan,
  cancelRoadBuildPlan,
  createInitialGameState,
  discoverNewGeneral,
  dismissGeneral,
  dispatchCaravan,
  endTurn,
  estimateCaravanTrade,
  expandRoadWaypoints,
  findIdleGeneralsAtCity,
  findRoadConnectedCities,
  getCityAvailableCargos,
  getEffectiveGeneralStats,
  getMoveEncounter,
  investCity,
  isGeneralBusy,
  levyCityEmergency,
  moveUnit,
  recruitUnit,
  recruitWanderingGeneral,
  reliefCity,
  rewardGeneralGold,
  startCityConstruction,
  tickCityDomesticJobs,
  transferGeneral,
  unequipTreasure,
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
  it('initializes 240x100 map (24,000 tiles), 15 factions, 42 cities on passable land, 676 generals, and starting units', () => {
    expect(MAP_COLS).toBe(240);
    expect(MAP_ROWS).toBe(100);

    const state = createInitialGameState('mongol');
    expect(Object.keys(state.tiles)).toHaveLength(24000);
    expect(Object.keys(state.factions)).toHaveLength(FACTION_SEEDS.length);
    expect(Object.keys(state.cities)).toHaveLength(CITY_SEEDS.length);
    expect(Object.keys(state.generals)).toHaveLength(676);
    expect(state.selectedHexKey).toBeNull();
    expect(state.selectedUnitId).toBeNull();
    expect(state.lifespanMode).toBe('historical');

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

    // Phase 3B-21：開局每勢力只有 1 支有帶隊武將的工作隊，無戰鬥部隊
    const playerUnits = Object.values(state.units).filter(
      (u) => u.factionId === 'mongol'
    );
    expect(playerUnits).toHaveLength(1);
    expect(playerUnits[0].type).toBe('worker');
    expect(playerUnits[0].generalId).toBeDefined();
    expect(Object.values(state.units)).toHaveLength(Object.keys(state.factions).length);
    expect(
      Object.values(state.units).every((u) => u.type === 'worker' && u.generalId)
    ).toBe(true);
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
        [worker.id]: { ...worker, col: farTile.col, row: farTile.row, ap: 6 },
      },
    };

    const roadRes = buildImprovement(state, worker.id, 'road');
    expect(roadRes.ok).toBe(true);
    expect(roadRes.state.tiles[hexKey(farTile.col, farTile.row)].hasRoad).toBe(true);

    // M5：牧場改以夾具直接放上地塊（即時建造已封堵，設施走督建）。
    const pastureState = {
      ...roadRes.state,
      tiles: {
        ...roadRes.state.tiles,
        [hexKey(farTile.col, farTile.row)]: {
          ...roadRes.state.tiles[hexKey(farTile.col, farTile.row)],
          improvement: 'pasture' as const,
        },
      },
    };
    expect(pastureState.tiles[hexKey(farTile.col, farTile.row)].improvement).toBe('pasture');

    const cityRes = buildImprovement(pastureState, worker.id, 'new_city', '烏蘭巴托');
    expect(cityRes.ok).toBe(true);
    expect(Object.keys(cityRes.state.cities)).toHaveLength(CITY_SEEDS.length + 1);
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
        [worker.id]: { ...worker, col: testTile.col, row: testTile.row, ap: 6 },
      },
    };

    // Cannot demolish when no road exists
    expect(canPerformBuildAction(state, worker.id, 'demolish_road').allowed).toBe(false);

    // Build road & set pasture directly (M5: facilities no longer instant-built),
    // then demolish road -> road gone, pasture preserved
    const builtRoad = buildImprovement(state, worker.id, 'road');
    expect(builtRoad.ok).toBe(true);
    const builtPasture = {
      ...builtRoad.state,
      tiles: {
        ...builtRoad.state.tiles,
        [hexKey(testTile.col, testTile.row)]: {
          ...builtRoad.state.tiles[hexKey(testTile.col, testTile.row)],
          improvement: 'pasture' as const,
        },
      },
    };
    expect(builtPasture.tiles[hexKey(testTile.col, testTile.row)].improvement).toBe('pasture');

    const goldBefore = builtPasture.factions.mongol.gold;
    const foodBefore = builtPasture.factions.mongol.food;
    const apBefore = builtPasture.units[worker.id].ap;

    const demolished = buildImprovement(builtPasture, worker.id, 'demolish_road');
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
    // 內政投資與組工作隊皆須指派武將（投資是即時命令，同一位武將可先後執行兩者）
    const executor = findIdleGeneralsAtCity(state, capital.id)[0]!;

    const inv = investCity(state, capital.id, 'commerce', executor.id);
    expect(inv.ok).toBe(true);
    // 投資成長改以執行武將計：6 ＋（政治 ≥80 或名相時 +2）
    const effExecutor = getEffectiveGeneralStats(state, executor);
    const expectedGrowth =
      6 + (executor.traits.includes('名相') || effExecutor.politics >= 80 ? 2 : 0);
    expect(inv.state.cities[capital.id].commerce).toBe(capital.commerce + expectedGrowth);

    const rec = recruitUnit(inv.state, capital.id, 'worker', executor.id);
    expect(rec.ok).toBe(true);
    expect(Object.keys(rec.state.units).length).toBe(Object.keys(state.units).length + 1);

    const previewBefore = calculateCityPreview(rec.state, capital.id);
    expect(previewBefore.goldIncome).toBeGreaterThan(0);

    let afterTurn = endTurn(rec.state);
    expect(afterTurn.month).toBe(1);
    expect(afterTurn.halfMonth).toBe('late');
    expect(afterTurn.season).toBe('spring');
    expect(afterTurn.year).toBe(1206);
    expect(afterTurn.factions.khwarazm.gold).toBeGreaterThan(rec.state.factions.khwarazm.gold);

    // Advance half-months to cross into summer, autumn, winter, and 1207 spring (24 half-months = 1 year)
    for (let i = 0; i < 5; i++) afterTurn = endTurn(afterTurn);
    expect(afterTurn.month).toBe(4);
    expect(afterTurn.halfMonth).toBe('early');
    expect(afterTurn.season).toBe('summer');
    for (let i = 0; i < 6; i++) afterTurn = endTurn(afterTurn);
    expect(afterTurn.season).toBe('autumn');
    for (let i = 0; i < 6; i++) afterTurn = endTurn(afterTurn);
    expect(afterTurn.season).toBe('winter');
    for (let i = 0; i < 6; i++) afterTurn = endTurn(afterTurn);
    expect(afterTurn.season).toBe('spring');
    expect(afterTurn.month).toBe(1);
    expect(afterTurn.halfMonth).toBe('early');
    expect(afterTurn.year).toBe(1207);
  }, 45000);

  it('round-trips exported save JSON cleanly', () => {
    const state = endTurn(createInitialGameState('europe'));
    const json = exportSaveToJson(state);
    const imported = importSaveFromJson(json);
    expect(imported).not.toBeNull();
    expect(imported?.playerFactionId).toBe('europe');
    expect(imported?.month).toBe(1);
    expect(imported?.halfMonth).toBe('late');
    expect(imported?.season).toBe('spring');
    expect(Object.keys(imported?.cities ?? {})).toHaveLength(CITY_SEEDS.length);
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

  // 本測試最多跑 18 個完整回合（含全部 AI 勢力行動），單回合約 0.3 秒，
  // 全套平行跑測時易超過預設 5 秒逾時，故放寬為 20 秒（非邏輯放寬）
  it('estimates higher profits for cross-culture trade and diffuses culture on return trip', () => {
    const state = createInitialGameState('mongol');
    const sameCultureEst = estimateCaravanTrade(state, 'karakorum', 'kerulen');
    const crossCultureEst = estimateCaravanTrade(state, 'karakorum', 'linan');

    expect(sameCultureEst.reachable).toBe(true);
    expect(crossCultureEst.reachable).toBe(true);
    expect(crossCultureEst.isCrossCulture).toBe(true);
    expect(crossCultureEst.estimatedGoldPerTrip).toBeGreaterThan(sameCultureEst.estimatedGoldPerTrip);
    expect(crossCultureEst.estimatedCpReward).toBe(20);

    const disp = dispatchCaravan(state, 'karakorum', 'zhongdu');
    expect(disp.ok).toBe(true);
    const caravanId = Object.keys(disp.state.caravans)[0];
    expect(caravanId).toBeDefined();

    const startCp = disp.state.factions.mongol.culturePoints ?? 0;

    // Advance turns until at least 1 round trip finishes
    let sim = disp.state;
    for (let i = 0; i < 18; i++) {
      sim = endTurn(sim);
      if (sim.caravans[caravanId]?.tripsCompleted >= 1) break;
    }

    expect(sim.caravans[caravanId].tripsCompleted).toBeGreaterThanOrEqual(1);
    expect(sim.caravans[caravanId].totalGoldEarned).toBeGreaterThan(0);
    expect(sim.factions.mongol.culturePoints ?? 0).toBeGreaterThan(startCp);

    const cancelled = cancelCaravan(sim, caravanId);
    expect(cancelled.ok).toBe(true);
    expect(cancelled.state.caravans[caravanId]).toBeUndefined();
  }, 20000);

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
    const idleAtCapital = findIdleGeneralsAtCity(state, 'karakorum')[0]!;
    expect(
      canRecruitUnit(state, 'karakorum', 'mongol_horse_archer', idleAtCapital.id).allowed
    ).toBe(true);
    expect(
      canRecruitUnit(state, 'karakorum', 'european_knight', idleAtCapital.id).allowed
    ).toBe(false);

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
    expect(canPerformBuildAction(state, worker.id, 'horse_breeding').allowed).toBe(false);

    // Unlock horse_breeding via faction culture tree (legacy axis bypass removed per H1).
    // M5: facilities are built via supervised construction (startCityConstruction +
    // tickCityDomesticJobs), not instant buildImprovement.
    const stateWithHorseNode = {
      ...state,
      factions: {
        ...state.factions,
        mongol: {
          ...state.factions.mongol,
          unlockedCultureNodes: [
            ...(state.factions.mongol.unlockedCultureNodes ?? []),
            'horse_breeding_node' as const,
          ],
        },
      },
    };
    expect(canPerformBuildAction(stateWithHorseNode, worker.id, 'horse_breeding').allowed).toBe(
      false
    );

    const supervisor = findIdleGeneralsAtCity(stateWithHorseNode, 'karakorum')[0]!;
    const started = startCityConstruction(
      stateWithHorseNode,
      'karakorum',
      'horse_breeding',
      supervisor.id
    );
    expect(started.ok).toBe(true);
    const jobTileKey = started.state.cities.karakorum.constructionJob!.tileKey;
    expect(jobTileKey).toBeDefined();
    let builtHorse = started.state;
    for (let i = 0; i < 30 && builtHorse.cities.karakorum.constructionJob; i++) {
      builtHorse = tickCityDomesticJobs(builtHorse);
    }
    expect(builtHorse.cities.karakorum.constructionJob).toBeNull();
    expect(builtHorse.tiles[jobTileKey!].improvement).toBe('horse_breeding');

    // Simulate unlocking European knight via faction culture tree
    const boostedState = {
      ...builtHorse,
      factions: {
        ...builtHorse.factions,
        mongol: {
          ...builtHorse.factions.mongol,
          unlockedCultureNodes: [
            ...(builtHorse.factions.mongol.unlockedCultureNodes ?? []),
            'european_knight_node' as const,
          ],
        },
      },
      cities: {
        ...builtHorse.cities,
        karakorum: {
          ...builtHorse.cities.karakorum,
          cultureLevels: {
            ...builtHorse.cities.karakorum.cultureLevels,
            agriculture: 70,
            architecture: 65,
            weapons: 68,
            craft: 65,
          },
        },
      },
    };

    const knightLeader = findIdleGeneralsAtCity(boostedState, 'karakorum')[0]!;
    expect(
      canRecruitUnit(boostedState, 'karakorum', 'european_knight', knightLeader.id).allowed
    ).toBe(true);
    const knightRes = recruitUnit(boostedState, 'karakorum', 'european_knight', knightLeader.id);
    expect(knightRes.ok).toBe(true);
    expect(
      Object.values(knightRes.state.units).some(
        (u) => u.type === 'european_knight' && u.generalId === knightLeader.id
      )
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
    expect(imported?.version).toBe(4);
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

    const founded = buildImprovement(state, worker.id, 'new_city', '果阿');
    expect(founded.ok).toBe(true);
    const goa = Object.values(founded.state.cities).find((c) => c.name === '果阿')!;
    expect(goa).toBeDefined();
    expect(goa.specialtyId).toBe('indian_spices_gems');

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

    // Artwork paths exist for all 14 cultures, all 15 factions, and 43 custom portraits
    expect(Object.keys(CITY_BANNERS)).toHaveLength(14);
    expect(CUSTOM_PORTRAITS).toHaveLength(43);
    for (const f of FACTION_SEEDS) {
      expect(RULER_PORTRAITS[f.id]).toBeTruthy();
    }
    for (const g of Object.values(state.generals)) {
      expect(g.portraitUrl).toBeTruthy();
    }
  });
});

describe('Phase 3A: 13 Factions, 500 Generals, Lifecycle, Talent & Custom Factions', () => {
  it('supports 18 unit types, 28 traits, 28 historical treasures, Tsushima maritime ferry & warship ocean crossing', () => {
    expect(Object.keys(UNIT_COSTS)).toHaveLength(18);
    expect(TRAIT_LIST).toHaveLength(28);
    expect(TREASURE_SEEDS).toHaveLength(28);

    const state = createInitialGameState('kamakura');
    // Maritime ferry lets Japan trade with Korea & Eurasia
    const estToKorea = estimateCaravanTrade(state, 'kamakura', 'kaesong');
    expect(estToKorea.reachable).toBe(true);
    expect(estToKorea.pathLength).toBeGreaterThan(3);

    // Warship can move across ocean hexes
    const oceanTile = Object.values(state.tiles).find(
      (t) => t.terrain === 'ocean' && getNeighbors(t.col, t.row, MAP_COLS, MAP_ROWS).some((n) => state.tiles[hexKey(n.col, n.row)]?.terrain === 'ocean')
    )!;
    const warship = {
      id: 'test_ship',
      name: '測試艦隊',
      type: 'warship' as const,
      factionId: 'kamakura',
      homeCityId: 'kamakura',
      col: oceanTile.col,
      row: oceanTile.row,
      ap: 8,
      maxAp: 8,
      strength: 175,
    };
    const shipReach = getReachableHexes(state, warship);
    expect(shipReach.size).toBeGreaterThan(1);
  });

  it('applies the Father–Son Age-15 auto-service rule for active vs wandering fathers', () => {
    let state = createInitialGameState('mongol');
    // Add a synthetic father (active) and son turning 15 in 1207
    // plus a synthetic father (wandering) and son turning 15 in 1207
    state = {
      ...state,
      generals: {
        ...state.generals,
        active_father: {
          id: 'active_father',
          name: '在任將軍',
          factionId: 'mongol',
          cityId: 'karakorum',
          homeCityId: 'karakorum',
          regionTag: 'mongol',
          gender: 'male',
          birthYear: 1170,
          deathYear: 1240,
          role: 'general',
          status: 'active',
          leadership: 80,
          combat: 80,
          intellect: 70,
          politics: 70,
          loyalty: 95,
          isRuler: false,
          title: '將軍',
          aptitudes: { cavalry: 'A', archery: 'A', infantry: 'B', siege: 'B', naval: 'C' },
          traits: [],
          portraitUrl: CUSTOM_PORTRAITS[0].url,
          treasureIds: [],
        },
        son_of_active: {
          id: 'son_of_active',
          name: '隨父少將',
          factionId: null,
          cityId: 'karakorum',
          homeCityId: 'karakorum',
          regionTag: 'mongol',
          gender: 'male',
          birthYear: 1192, // turns 15 in 1207
          deathYear: 1255,
          fatherId: 'active_father',
          role: 'general',
          status: 'unborn',
          leadership: 78,
          combat: 76,
          intellect: 70,
          politics: 68,
          loyalty: 85,
          isRuler: false,
          title: '將門虎子',
          aptitudes: { cavalry: 'A', archery: 'A', infantry: 'B', siege: 'C', naval: 'C' },
          traits: [],
          portraitUrl: CUSTOM_PORTRAITS[1].url,
          treasureIds: [],
        },
        wandering_father: {
          id: 'wandering_father',
          name: '在野隱士',
          factionId: null,
          cityId: 'zhongdu',
          homeCityId: 'zhongdu',
          regionTag: 'chinese',
          gender: 'male',
          birthYear: 1168,
          deathYear: 1240,
          role: 'wandering',
          status: 'wandering',
          leadership: 65,
          combat: 60,
          intellect: 85,
          politics: 85,
          loyalty: 80,
          isRuler: false,
          title: '隱士',
          aptitudes: { cavalry: 'C', archery: 'C', infantry: 'B', siege: 'B', naval: 'C' },
          traits: [],
          portraitUrl: CUSTOM_PORTRAITS[5].url,
          treasureIds: [],
        },
        son_of_wandering: {
          id: 'son_of_wandering',
          name: '在野之子',
          factionId: null,
          cityId: 'zhongdu',
          homeCityId: 'zhongdu',
          regionTag: 'chinese',
          gender: 'male',
          birthYear: 1192, // turns 15 in 1207
          deathYear: 1255,
          fatherId: 'wandering_father',
          role: 'general',
          status: 'unborn',
          leadership: 72,
          combat: 68,
          intellect: 82,
          politics: 80,
          loyalty: 80,
          isRuler: false,
          title: '書香子弟',
          aptitudes: { cavalry: 'C', archery: 'B', infantry: 'B', siege: 'C', naval: 'C' },
          traits: [],
          portraitUrl: CUSTOM_PORTRAITS[6].url,
          treasureIds: [],
        },
      },
    };

    // Advance from 1206 late Dec into 1207 early Jan
    state = endTurn({ ...state, year: 1206, month: 12, halfMonth: 'late', season: 'winter' });
    expect(state.year).toBe(1207);
    expect(state.month).toBe(1);
    expect(state.halfMonth).toBe('early');
    expect(state.season).toBe('spring');
    expect(state.generals.son_of_active.status).toBe('active');
    expect(state.generals.son_of_active.factionId).toBe('mongol');
    expect(state.generals.son_of_active.cityId).toBe('karakorum');

    expect(state.generals.son_of_wandering.status).toBe('wandering');
    expect(state.generals.son_of_wandering.factionId).toBeNull();
  }, 20000); // 僅測試逾時放寬（本測試跑多季 endTurn，每季 13 勢力 AI）：Phase 3B-13 後現役武將 159→193，單機跑測超過預設 5 秒，非邏輯放寬

  it('handles historical lifespan death & succession vs immortal mode', () => {
    const histState = createInitialGameState('mongol', 'style_a', { lifespanMode: 'historical' });
    const immState = createInitialGameState('mongol', 'style_a', { lifespanMode: 'immortal' });

    const setExpiringRuler = (s: typeof histState): typeof histState => ({
      ...s,
      generals: {
        ...s.generals,
        genghis: { ...s.generals.genghis, deathYear: 1207 },
      },
    });

    let h = endTurn({ ...setExpiringRuler(histState), year: 1206, month: 12, halfMonth: 'late', season: 'winter' });
    let m = endTurn({ ...setExpiringRuler(immState), year: 1206, month: 12, halfMonth: 'late', season: 'winter' });
    expect(h.generals.genghis.status).toBe('deceased');
    expect(h.factions.mongol.rulerName).not.toBe('鐵木真');

    expect(m.generals.genghis.status).toBe('active');
    expect(m.factions.mongol.rulerName).toBe('鐵木真');
  }, 20000); // 僅測試逾時放寬（本測試跑 8 次 endTurn，每次 13 勢力 AI）：平行跑測時常超過預設 5 秒，單獨跑約 3 秒通過，非邏輯放寬

  it('enforces annual talent discovery (1x/year, 150 gold) and wandering general recruitment', () => {
    let state = createInitialGameState('mongol');
    const goldBefore = state.factions.mongol.gold;

    const first = discoverNewGeneral(state, {
      cityId: 'karakorum',
      focus: 'military',
      gender: 'male',
      name: '阿勒坦新將',
      seed: 42,
    });
    expect(first.ok).toBe(true);
    expect(first.general?.name).toBe('阿勒坦新將');
    expect(first.state.factions.mongol.gold).toBe(goldBefore - 150);
    expect(first.state.lastTalentDiscoveryYear).toBe(1206);

    // Second attempt in same year fails
    const second = discoverNewGeneral(first.state, {
      cityId: 'karakorum',
      focus: 'domestic',
      gender: 'female',
      seed: 99,
    });
    expect(second.ok).toBe(false);

    // Advance to 1207 Jan early -> quota resets
    const nextYear = endTurn({ ...first.state, year: 1206, month: 12, halfMonth: 'late', season: 'winter' });
    expect(nextYear.year).toBe(1207);
    const third = discoverNewGeneral(nextYear, {
      cityId: 'karakorum',
      focus: 'domestic',
      gender: 'female',
      seed: 123,
    });
    expect(third.ok).toBe(true);

    // Recruit a wandering general stationed in player's city
    const wanderingInPlayer = Object.values(third.state.generals).find(
      (g) => g.status === 'wandering' && third.state.cities[g.cityId]?.factionId === 'mongol'
    );
    expect(wanderingInPlayer).toBeDefined();
    const recRes = recruitWanderingGeneral(third.state, wanderingInPlayer!.id);
    expect(recRes.ok).toBe(true);
    expect(recRes.state.generals[wanderingInPlayer!.id].status).toBe('active');
    expect(recRes.state.generals[wanderingInPlayer!.id].factionId).toBe('mongol');
  }, 20000); // 僅測試逾時放寬（本測試跑多季 endTurn，每季 13 勢力 AI）：平行跑測時常超過預設 5 秒，單獨跑約 2.9 秒通過，非邏輯放寬

  it('starts a game with custom generals and a custom new faction', () => {
    const rulerDraft: CustomGeneralDraft = {
      id: 'cust_ruler_1',
      name: '龍翔天',
      gender: 'male',
      title: '開國神武帝',
      regionTag: 'chinese',
      portraitUrl: CUSTOM_PORTRAITS[6].url,
      birthYear: 1180,
      deathYear: 1245,
      leadership: 90,
      combat: 88,
      intellect: 82,
      politics: 85,
      aptitudes: { cavalry: 'S', archery: 'A', infantry: 'A', siege: 'A', naval: 'B' },
      traits: ['帝王', '奔襲'],
    };
    const retainerDraft: CustomGeneralDraft = {
      id: 'cust_ret_1',
      name: '林素衣',
      gender: 'female',
      title: '軍師女相',
      regionTag: 'chinese',
      portraitUrl: CUSTOM_PORTRAITS[7].url,
      birthYear: 1186,
      deathYear: 1250,
      leadership: 70,
      combat: 60,
      intellect: 94,
      politics: 92,
      aptitudes: { cavalry: 'B', archery: 'B', infantry: 'A', siege: 'A', naval: 'B' },
      traits: ['名相', '奇謀'],
    };

    const state = createInitialGameState('custom_player', 'style_a', {
      lifespanMode: 'historical',
      customGenerals: [rulerDraft, retainerDraft],
      customFaction: {
        name: '天策新朝',
        culture: 'north_chinese',
        regionTag: 'chinese',
        color: '#d4a13d',
        accentColor: '#fae19e',
        rulerId: rulerDraft.id,
        retainerIds: [retainerDraft.id],
        startMode: 'new_city',
        startCol: 180,
        startRow: 77,
        capitalName: '昇龍城',
      },
    });

    expect(state.playerFactionId).toBe('custom_player');
    expect(state.factions.custom_player.name).toBe('天策新朝');
    expect(state.factions.custom_player.rulerName).toBe('龍翔天');
    expect(state.cities.custom_capital.name).toBe('昇龍城');
    expect(state.generals.cust_ruler_1.isRuler).toBe(true);
    expect(state.generals.cust_ret_1.factionId).toBe('custom_player');
    expect(state.generals.cust_ret_1.status).toBe('active');
  });

  it('applies secret playtest cheat actions cleanly', () => {
    let state = createInitialGameState('mongol');
    const goldBefore = state.factions.mongol.gold;

    // add_resources
    state = applyCheatAction(state, { type: 'add_resources', gold: 10000, food: 5000 }).state;
    expect(state.factions.mongol.gold).toBe(goldBefore + 10000);

    // max_culture（M1 清理後：解鎖全部 28 節點並補 9,999 CP）
    state = applyCheatAction(state, { type: 'max_culture' }).state;
    expect(state.factions.mongol.unlockedCultureNodes).toHaveLength(28);
    expect(state.factions.mongol.culturePoints).toBeGreaterThanOrEqual(9999);
    const warshipLeader = findIdleGeneralsAtCity(state, 'karakorum')[0]!;
    expect(canRecruitUnit(state, 'karakorum', 'warship', warshipLeader.id).allowed).toBe(true);

    // refill_ap
    const worker = Object.values(state.units).find((u) => u.factionId === 'mongol')!;
    state = {
      ...state,
      units: { ...state.units, [worker.id]: { ...worker, ap: 0 } },
    };
    state = applyCheatAction(state, { type: 'refill_ap' }).state;
    expect(state.units[worker.id].ap).toBe(worker.maxAp);

    // spawn_unit
    const unitCountBefore = Object.keys(state.units).length;
    state = applyCheatAction(state, { type: 'spawn_unit', unitType: 'indian_war_elephant' }).state;
    expect(Object.keys(state.units).length).toBe(unitCountBefore + 1);
    expect(Object.values(state.units).some((u) => u.type === 'indian_war_elephant')).toBe(true);

    // reset_talent_quota
    state = { ...state, lastTalentDiscoveryYear: 1206 };
    state = applyCheatAction(state, { type: 'reset_talent_quota' }).state;
    expect(state.lastTalentDiscoveryYear).toBe(0);

    // toggle_lifespan
    expect(state.lifespanMode).toBe('historical');
    state = applyCheatAction(state, { type: 'toggle_lifespan' }).state;
    expect(state.lifespanMode).toBe('immortal');

    // annex_city
    state = applyCheatAction(state, { type: 'annex_city', cityId: 'zhongdu' }).state;
    expect(state.cities.zhongdu.factionId).toBe('mongol');

    // fast_forward_year
    state = applyCheatAction(state, { type: 'fast_forward_year' }).state;
    expect(state.year).toBe(1207);
    expect(state.season).toBe('spring');
  }, 20000); // 僅測試逾時放寬（本測試含 fast_forward_year，多季 endTurn，每季 13 勢力 AI）：Phase 3B-13 後現役武將 159→193，單機跑測超過預設 5 秒，非邏輯放寬

  it('supports personnel commands: reward gold, bestow/unequip treasures, transfer, governor, advisor, dismiss, relief & emergency levy', () => {
    let state = createInitialGameState('mongol');

    // Grant all 28 treasures into capital vault via cheat action
    state = applyCheatAction(state, { type: 'grant_all_treasures' }).state;
    expect(state.treasures['TR-02'].cityId).toBe('karakorum');
    expect(state.treasures['TR-02'].ownerGeneralId).toBeNull();

    // Lower subutai loyalty to test gold reward
    state = {
      ...state,
      generals: {
        ...state.generals,
        subutai: { ...state.generals.subutai, loyalty: 70 },
      },
    };
    const goldBefore = state.factions.mongol.gold;
    const rewarded = rewardGeneralGold(state, 'subutai');
    expect(rewarded.ok).toBe(true);
    expect(rewarded.state.generals.subutai.loyalty).toBe(80);
    expect(rewarded.state.factions.mongol.gold).toBe(goldBefore - 100);

    // Bestow TR-02 (combat +10, loyaltyBonus +20) -> subutai loyalty 100 & effective combat +10
    const bestowed = bestowTreasureToGeneral(rewarded.state, 'subutai', 'TR-02');
    expect(bestowed.ok).toBe(true);
    expect(bestowed.state.generals.subutai.loyalty).toBe(100);
    const eff = getEffectiveGeneralStats(bestowed.state, bestowed.state.generals.subutai);
    expect(eff.combat).toBe(bestowed.state.generals.subutai.combat + 10);

    // Unequip TR-02 returns it to vault and reduces loyalty by 6
    const unequipped = unequipTreasure(bestowed.state, 'TR-02');
    expect(unequipped.ok).toBe(true);
    expect(unequipped.state.treasures['TR-02'].ownerGeneralId).toBeNull();
    expect(unequipped.state.generals.subutai.loyalty).toBe(94);

    // Appoint governor improves city income preview
    const previewNoGov = calculateCityPreview(unequipped.state, 'karakorum');
    const governed = appointGovernor(unequipped.state, 'karakorum', 'subutai');
    expect(governed.ok).toBe(true);
    const previewWithGov = calculateCityPreview(governed.state, 'karakorum');
    expect(previewWithGov.goldIncome).toBeGreaterThan(previewNoGov.goldIncome);

    // Busy generals cannot take another post: governor subutai cannot become advisor
    const advisorBusy = appointAdvisor(governed.state, 'subutai');
    expect(advisorBusy.ok).toBe(false);
    expect(advisorBusy.error).toContain('已有職務在身');

    // Appoint advisor from another idle general
    const advisorCandidate = Object.values(governed.state.generals).find(
      (g) =>
        g.status === 'active' &&
        g.factionId === 'mongol' &&
        g.cityId === 'karakorum' &&
        !isGeneralBusy(governed.state, g.id)
    )!;
    const advised = appointAdvisor(governed.state, advisorCandidate.id);
    expect(advised.ok).toBe(true);
    expect(advised.state.factions.mongol.advisorGeneralId).toBe(advisorCandidate.id);

    // Transfer refuses a busy general (governor subutai); after dismissing the
    // governorship the transfer succeeds
    const transferBusy = transferGeneral(advised.state, 'subutai', 'kerulen');
    expect(transferBusy.ok).toBe(false);
    expect(transferBusy.error).toContain('已有職務在身');
    const ungov = appointGovernor(advised.state, 'karakorum', null);
    expect(ungov.ok).toBe(true);
    const transferred = transferGeneral(ungov.state, 'subutai', 'kerulen');
    expect(transferred.ok).toBe(true);
    expect(transferred.state.generals.subutai.cityId).toBe('kerulen');
    expect(transferred.state.cities.karakorum.governorGeneralId).toBeNull();

    // Relief & emergency levy
    const relieved = reliefCity(transferred.state, 'karakorum');
    expect(relieved.ok).toBe(true);
    const levied = levyCityEmergency(relieved.state, 'karakorum', 'gold');
    expect(levied.ok).toBe(true);
    expect(levied.state.factions.mongol.gold).toBe(relieved.state.factions.mongol.gold + 280);
    // Second emergency levy same turn fails
    expect(levyCityEmergency(levied.state, 'karakorum', 'food').ok).toBe(false);

    // Dismiss non-ruler returns general to wandering & clears advisor
    // (subutai is idle after the transfer, so he can be appointed advisor first)
    const advisedAgain = appointAdvisor(levied.state, 'subutai');
    expect(advisedAgain.ok).toBe(true);
    const dismissed = dismissGeneral(advisedAgain.state, 'subutai');
    expect(dismissed.ok).toBe(true);
    expect(dismissed.state.generals.subutai.status).toBe('wandering');
    expect(dismissed.state.generals.subutai.factionId).toBeNull();
    expect(dismissed.state.factions.mongol.advisorGeneralId).toBeNull();
  });

  it('supports multi-waypoint road planning, pioneer discount, multi-turn auto-paving & cancellation', () => {
    let state = createInitialGameState('mongol');
    state = {
      ...state,
      factions: {
        ...state.factions,
        mongol: { ...state.factions.mongol, gold: 5000, food: 5000 },
      },
    };

    const worker = Object.values(state.units).find(
      (u) => u.factionId === 'mongol' && u.type === 'worker'
    )!;
    expect(worker).toBeDefined();

    // Place worker in open unroaded steppe near Karakorum (using guaranteed clear neighbors)
    const startCol = state.cities.karakorum.col;
    const startRow = state.cities.karakorum.row + 4;
    const newTiles = { ...state.tiles };
    for (let r = startRow - 1; r <= startRow + 3; r++) {
      for (let c = startCol - 1; c <= startCol + 8; c++) {
        const k = hexKey(c, r);
        if (newTiles[k]) {
          newTiles[k] = {
            ...newTiles[k],
            terrain: 'steppe',
            hasRoad: false,
            cityId: null,
            ownerFactionId: null,
          };
        }
      }
    }
    state = {
      ...state,
      tiles: newTiles,
      units: {
        ...state.units,
        [worker.id]: { ...worker, col: startCol, row: startRow, ap: 6, maxAp: 6 },
      },
    };

    // Waypoint bends L-shape: (startCol, startRow) -> (startCol+4, startRow) -> (startCol+4, startRow+2)
    const wp1 = { col: startCol + 4, row: startRow };
    const wp2 = { col: startCol + 4, row: startRow + 2 };

    // findRoadBuildPath refuses ocean tiles (never uses ferry links)
    const oceanTile = Object.values(state.tiles).find((t) => t.terrain === 'ocean')!;
    expect(
      findRoadBuildPath(state, { col: startCol, row: startRow }, { col: oceanTile.col, row: oceanTile.row }, 'mongol')
    ).toHaveLength(0);

    const regularPreview = expandRoadWaypoints(state, 'mongol', [
      { col: startCol, row: startRow },
      wp1,
      wp2,
    ]);
    expect(regularPreview.valid).toBe(true);
    expect(regularPreview.newRoadCount).toBeGreaterThanOrEqual(7);
    expect(regularPreview.goldPerHex).toBe(150);

    // Give subutai the '開拓' trait and make him the work corps leader ->
    // 15% discount (42g / 12f per hex) + faster speed, applied automatically
    // (no separate supervision appointment since Phase 3B-6)
    state = {
      ...state,
      generals: {
        ...state.generals,
        subutai: {
          ...state.generals.subutai,
          traits: ['開拓'],
        },
      },
      units: {
        ...state.units,
        [worker.id]: { ...state.units[worker.id], generalId: 'subutai' },
      },
    };
    const pioneerPreview = expandRoadWaypoints(
      state,
      'mongol',
      [{ col: startCol, row: startRow }, wp1, wp2],
      state.units[worker.id]
    );
    expect(pioneerPreview.valid).toBe(true);
    expect(pioneerPreview.goldPerHex).toBe(105);
    expect(pioneerPreview.foodPerHex).toBe(55);
    expect(pioneerPreview.goldCost).toBeLessThan(regularPreview.goldCost);

    // Assign plan (no supervision general anymore) -> immediately starts paving in current turn
    const assigned = assignRoadBuildPlan(state, worker.id, [wp1, wp2]);
    expect(assigned.ok).toBe(true);
    expect(assigned.state.tiles[hexKey(startCol, startRow)].hasRoad).toBe(true);
    // No road plan in the new state may carry a supervision general
    // (this plan may already have completed and cleared itself in the same turn)
    for (const u of Object.values(assigned.state.units)) {
      if (u.roadPlan) {
        expect(
          (u.roadPlan as unknown as Record<string, unknown>).generalId,
        ).toBeUndefined();
      }
    }

    // Advance turns until multi-turn plan completes and clears roadPlan
    let sim = assigned.state;
    for (let i = 0; i < 6; i++) {
      if (!sim.units[worker.id]?.roadPlan) break;
      sim = endTurn(sim);
    }
    expect(sim.units[worker.id].roadPlan).toBeNull();
    expect(sim.tiles[hexKey(wp1.col, wp1.row)].hasRoad).toBe(true);
    expect(sim.tiles[hexKey(wp2.col, wp2.row)].hasRoad).toBe(true);

    // Test cancellation mid-plan
    const wp3 = { col: startCol + 8, row: startRow + 2 };
    const longPlan = assignRoadBuildPlan(sim, worker.id, [wp3]);
    expect(longPlan.ok).toBe(true);
    const cancelled = cancelRoadBuildPlan(longPlan.state, worker.id);
    expect(cancelled.ok).toBe(true);
    expect(cancelled.state.units[worker.id].roadPlan).toBeNull();
  });

  it('assigns an active leader in cheat spawn_unit (even when all generals are busy) so units survive endTurn', () => {
    let state = createInitialGameState('mongol', 'style_a', { lifespanMode: 'immortal' });

    // Case 1: normal idle general available
    const res1 = applyCheatAction(state, {
      type: 'spawn_unit',
      unitType: 'kheshig_guard',
      cityId: 'karakorum',
    });
    expect(res1.ok).toBe(true);
    const spawnedId1 = res1.state.selectedUnitId!;
    const spawned1 = res1.state.units[spawnedId1];
    expect(spawned1).toBeDefined();
    expect(spawned1.generalId).toBeTruthy();
    expect(res1.state.generals[spawned1.generalId!].status).toBe('active');
    const afterTurn1 = endTurn(res1.state);
    expect(afterTurn1.units[spawnedId1]).toBeDefined();

    // Case 2: all existing Mongol generals are marked busy (leading dummy units)
    const busyUnits = { ...afterTurn1.units };
    let seq = 1;
    for (const g of Object.values(afterTurn1.generals)) {
      if (g.factionId === 'mongol' && g.status === 'active' && !isGeneralBusy(afterTurn1, g.id)) {
        const did = `dummy_busy_${seq++}`;
        busyUnits[did] = {
          id: did,
          name: `busy_${g.id}`,
          type: 'scout',
          factionId: 'mongol',
          generalId: g.id,
          homeCityId: 'karakorum',
          col: state.cities.karakorum.col,
          row: state.cities.karakorum.row,
          ap: 4,
          maxAp: 4,
          strength: 100,
        };
      }
    }
    state = { ...afterTurn1, units: busyUnits };
    const res2 = applyCheatAction(state, {
      type: 'spawn_unit',
      unitType: 'scout',
      cityId: 'karakorum',
    });
    expect(res2.ok).toBe(true);
    const spawnedId2 = res2.state.selectedUnitId!;
    const spawned2 = res2.state.units[spawnedId2];
    expect(spawned2.generalId).toBeTruthy();
    expect(res2.state.generals[spawned2.generalId!].status).toBe('active');
    expect(res2.state.generals[spawned2.generalId!].factionId).toBe('mongol');
    const afterTurn2 = endTurn(res2.state);
    expect(afterTurn2.units[spawnedId2]).toBeDefined();
  });

  it('returns an empty-city siege encounter (targetUnitId: null) for undefended enemy cities', () => {
    let state = createInitialGameState('mongol', 'style_a', { lifespanMode: 'immortal' });
    const idle = findIdleGeneralsAtCity(state, 'karakorum')[0];
    const rec = recruitUnit(state, 'karakorum', 'scout', idle.id);
    expect(rec.ok).toBe(true);
    state = rec.state;
    const scout = Object.values(state.units).find(
      (u) => u.factionId === 'mongol' && u.type === 'scout' && u.generalId === idle.id
    )!;
    const enemyCity = state.cities.zhongdu;

    // Remove any units stationed at or adjacent to enemyCity belonging to enemyCity.factionId
    const cleanedUnits = Object.fromEntries(
      Object.entries(state.units).filter(
        ([, u]) =>
          !(
            u.factionId === enemyCity.factionId &&
            hexDistance({ col: u.col, row: u.row }, { col: enemyCity.col, row: enemyCity.row }) <= 1
          )
      )
    );
    cleanedUnits[scout.id] = {
      ...scout,
      col: enemyCity.col - 1,
      row: enemyCity.row,
    };
    state = { ...state, units: cleanedUnits };

    const enc = getMoveEncounter(state, scout.id, enemyCity.col, enemyCity.row);
    expect(enc).not.toBeNull();
    expect(enc!.kind).toBe('siege');
    expect(enc!.targetCityId).toBe(enemyCity.id);
    expect(enc!.targetUnitId).toBeNull();
    expect(enc!.cityName).toBe(enemyCity.name);
  });
});
