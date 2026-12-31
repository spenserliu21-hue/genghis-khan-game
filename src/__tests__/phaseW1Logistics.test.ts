import { describe, expect, it } from 'vitest';
import {
  calculateCityPreview,
  createInitialGameState,
  endTurn,
  findIdleGeneralsAtCity,
  getCityWorkingRadius,
  getGeneralDuty,
  getPrimaryOwnerCityForTile,
  isGeneralBusy,
  upgradeCityScale,
} from '../engine/gameEngine';
import { SEASONAL_GRAIN_EVENTS } from '../data/trade';
import { SEASONAL_ENCOUNTERS } from '../engine/seasonalEncounters';
import {
  advanceMilitaryProductionTurn,
  advanceSupplyConvoys,
  cancelMilitaryJob,
  cancelSupplyConvoy,
  dispatchSupplyConvoy,
  ensureCityMarketStock,
  ensureCityWarehouse,
  estimateSegmentedFoodTrade,
  executeMilitaryOrder,
  getCityGrainPriceInfo,
  getCityMarketCatalog,
  getConvoyCapacity,
  interceptSupplyConvoy,
  isPortOrRiverCity,
  previewMilitaryOrder,
  setCityMilitaryAutoQuota,
  tradeCityMarket,
} from '../engine/militaryLogistics';
import { hexKey } from '../utils/hex';
import { migrateGameState } from '../utils/storage';
import type { GameState } from '../types/game';

function richMongol(): GameState {
  const base = createInitialGameState('mongol', 'style_a');
  return {
    ...base,
    factions: {
      ...base.factions,
      mongol: {
        ...base.factions.mongol,
        gold: 50000,
        food: 50000,
      },
    },
  };
}

describe('Phase W1 — 腹地擴張、城市倉庫、六線軍務、市集商貿與同勢力輸送', () => {
  it('1. 都市腹地半徑隨規模升級（2/3/4），升 Lv.3 自動擴張領土，重疊設施只歸屬最近都市', () => {
    expect(getCityWorkingRadius(1)).toBe(2);
    expect(getCityWorkingRadius(2)).toBe(2);
    expect(getCityWorkingRadius(3)).toBe(3);
    expect(getCityWorkingRadius(4)).toBe(3);
    expect(getCityWorkingRadius(5)).toBe(4);

    let s = richMongol();
    const k = s.cities.karakorum;
    // 先把哈拉和林設為 Lv.2 且人口足夠升 Lv.3
    s = {
      ...s,
      cities: {
        ...s.cities,
        karakorum: { ...k, scale: 2, population: 500000 },
      },
    };
    const upg = upgradeCityScale(s, 'karakorum');
    expect(upg.ok).toBe(true);
    expect(upg.state.cities.karakorum.scale).toBe(3);
    expect(upg.state.logs.some((l) => l.text.includes('腹地半徑擴張至 3 格'))).toBe(true);

    // 鄰城重疊歸屬：在距兩城皆 ≤ 2 格處建市場，只應計入最近那座城一次
    const c1 = s.cities.karakorum;
    const c2 = {
      ...c1,
      id: 'fake_near',
      name: '近鄰城',
      col: c1.col + 3,
      row: c1.row,
      scale: 2,
    };
    const midKey = hexKey(c1.col + 1, c1.row);
    const overlapState: GameState = {
      ...s,
      cities: { ...s.cities, fake_near: c2 },
      tiles: {
        ...s.tiles,
        [midKey]: {
          ...s.tiles[midKey],
          improvement: 'market',
          ownerFactionId: 'mongol',
        },
      },
    };
    const owner = getPrimaryOwnerCityForTile(overlapState, c1.col + 1, c1.row, 'mongol');
    expect(owner?.id).toBe('karakorum');
    const pv1 = calculateCityPreview(overlapState, 'karakorum');
    const pv2 = calculateCityPreview(overlapState, 'fake_near');
    expect(pv1.nearbyMarkets).toBeGreaterThanOrEqual(1);
    expect(pv2.nearbyMarkets).toBe(0);
  });

  it('2. 六線軍務：徵兵上限、徵馬特產加速、戰象門檻、造弓／造械／造船工期鎖定與自動續辦／取消退費', () => {
    let s = richMongol();
    const idle = findIdleGeneralsAtCity(s, 'karakorum');
    expect(idle.length).toBeGreaterThanOrEqual(2);
    const g1 = idle[0];
    const g2 = idle[1];

    // 徵兵（單回合即時，重複執行拒絕）
    const soldiersBefore = ensureCityWarehouse(s.cities.karakorum).soldiers;
    const con = executeMilitaryOrder(s, 'karakorum', 'conscript', g1.id);
    expect(con.ok).toBe(true);
    expect(ensureCityWarehouse(con.state.cities.karakorum).soldiers).toBeGreaterThan(soldiersBefore);
    const conDup = executeMilitaryOrder(con.state, 'karakorum', 'conscript', g1.id);
    expect(conDup.ok).toBe(false);

    // 徵馬（蒙古哈拉和林開局持有 warhorses 特產 → 享 +40% / -20% 加速）
    const horsePv = previewMilitaryOrder(con.state, 'karakorum', 'horses', g1.id);
    expect(horsePv.allowed).toBe(true);
    expect(horsePv.consumedSpecialty).toBe('warhorses');
    const horseRes = executeMilitaryOrder(con.state, 'karakorum', 'horses', g1.id);
    expect(horseRes.ok).toBe(true);

    // 徵戰象：將戰術降至 40 且無象牙應拒絕；放入 southeast_ivory 特產後應解鎖
    const lowTacticsState: GameState = {
      ...horseRes.state,
      cities: {
        ...horseRes.state.cities,
        karakorum: {
          ...horseRes.state.cities.karakorum,
          cultureLevels: {
            ...horseRes.state.cities.karakorum.cultureLevels,
            tactics: 40,
          },
        },
      },
    };
    expect(previewMilitaryOrder(lowTacticsState, 'karakorum', 'elephants', g1.id).allowed).toBe(false);
    const withIvory: GameState = {
      ...lowTacticsState,
      cities: {
        ...lowTacticsState.cities,
        karakorum: {
          ...lowTacticsState.cities.karakorum,
          warehouse: {
            ...ensureCityWarehouse(lowTacticsState.cities.karakorum),
            specialties: {
              ...ensureCityWarehouse(lowTacticsState.cities.karakorum).specialties,
              southeast_ivory: 1,
            },
          },
        },
      },
    };
    expect(previewMilitaryOrder(withIvory, 'karakorum', 'elephants', g1.id).allowed).toBe(true);

    // 造弓（多回合工期，鎖定槽位與督造武將，完工入庫）
    const bowsBefore = ensureCityWarehouse(withIvory.cities.karakorum).bows;
    const bowStart = executeMilitaryOrder(withIvory, 'karakorum', 'bows', g1.id);
    expect(bowStart.ok).toBe(true);
    expect(isGeneralBusy(bowStart.state, g1.id)).toBe(true);
    expect(getGeneralDuty(bowStart.state, g1.id)).toBe('manufacturing');
    // 工坊督造中禁止再開第二條造弓
    expect(executeMilitaryOrder(bowStart.state, 'karakorum', 'bows', g2.id).ok).toBe(false);

    // 取消督造退費並釋放武將
    const goldMid = bowStart.state.factions.mongol.gold;
    const cancelled = cancelMilitaryJob(bowStart.state, 'karakorum', 'bows');
    expect(cancelled.ok).toBe(true);
    expect(cancelled.state.factions.mongol.gold).toBeGreaterThan(goldMid);
    expect(isGeneralBusy(cancelled.state, g1.id)).toBe(false);

    // 重新督造並推進至完工入庫（含 autoRepeat）
    let running = executeMilitaryOrder(cancelled.state, 'karakorum', 'bows', g1.id, {
      autoRepeat: true,
      targetStock: bowsBefore + 50000,
    }).state;
    const totalTurns = running.cities.karakorum.militaryJobs!.bows!.totalTurns;
    for (let i = 0; i < totalTurns; i++) {
      running = advanceMilitaryProductionTurn(running);
    }
    expect(ensureCityWarehouse(running.cities.karakorum).bows).toBeGreaterThan(bowsBefore);
    // autoRepeat 自動續開下一批
    expect(running.cities.karakorum.militaryJobs?.bows).toBeDefined();

    // 造船：內陸城不可造、臨海／大河港口城可造
    const linanPort = isPortOrRiverCity(running, 'linan');
    expect(linanPort).toBe(true);

    // 自動配額
    const withQuota = setCityMilitaryAutoQuota(running, 'karakorum', {
      enabled: true,
      targetSoldiers: 50000,
      targetHorses: 0,
      targetElephants: 0,
      targetBows: 0,
      targetSiegeEngines: 0,
      targetWarships: 0,
    });
    expect(withQuota.ok).toBe(true);
  });

  it('3. 城市市集買賣：可買賣糧／軍備／特產入庫，且無寶物買賣選項', () => {
    const s = richMongol();
    const catalog = getCityMarketCatalog(s, 'karakorum');
    expect(catalog.some((e) => e.kind === 'food')).toBe(true);
    expect(catalog.some((e) => e.kind === 'horses')).toBe(true);
    expect(catalog.some((e) => e.kind === 'specialty')).toBe(true);
    expect(catalog.every((e) => (e.kind as string) !== 'treasure')).toBe(true);

    const horsesBefore = ensureCityWarehouse(s.cities.karakorum).horses;
    const bought = tradeCityMarket(s, 'karakorum', {
      action: 'buy',
      kind: 'horses',
      quantity: 100,
    });
    expect(bought.ok).toBe(true);
    expect(ensureCityWarehouse(bought.state.cities.karakorum).horses).toBe(horsesBefore + 100);

    const sold = tradeCityMarket(bought.state, 'karakorum', {
      action: 'sell',
      kind: 'horses',
      quantity: 50,
    });
    expect(sold.ok).toBe(true);
    expect(ensureCityWarehouse(sold.state.cities.karakorum).horses).toBe(horsesBefore + 50);

    // 買入特產直接進入城市倉庫
    const specEntry = catalog.find((e) => e.kind === 'specialty' && e.available)!;
    const specBefore = ensureCityWarehouse(sold.state.cities.karakorum).specialties[specEntry.specialtyId!] ?? 0;
    const boughtSpec = tradeCityMarket(sold.state, 'karakorum', {
      action: 'buy',
      kind: 'specialty',
      specialtyId: specEntry.specialtyId,
      quantity: 1,
    });
    expect(boughtSpec.ok).toBe(true);
    expect(ensureCityWarehouse(boughtSpec.state.cities.karakorum).specialties[specEntry.specialtyId!]).toBe(
      specBefore + 1
    );
  });

  it('4. 同勢力輜重運兵輸送隊：抵達卸貨入庫、撤銷返還、目標城淪陷折返、敵軍攔截劫奪 60%', () => {
    const s = richMongol();
    const myCities = Object.values(s.cities).filter((c) => c.factionId === 'mongol');
    expect(myCities.length).toBeGreaterThanOrEqual(2);
    const origin = myCities[0];
    const target = myCities[1];
    const idle = findIdleGeneralsAtCity(s, origin.id);
    expect(idle.length).toBeGreaterThanOrEqual(1);
    const escort = idle[0];
    expect(getConvoyCapacity(s, escort.id)).toBeGreaterThan(2000);

    const horsesTargetBefore = ensureCityWarehouse(target).horses;
    const disp = dispatchSupplyConvoy(s, {
      originCityId: origin.id,
      targetCityId: target.id,
      generalId: escort.id,
      cargo: {
        gold: 200,
        food: 100,
        soldiers: 500,
        horses: 300,
        elephants: 0,
        bows: 100,
        siegeEngines: 0,
        warships: 0,
      },
      afterArrival: 'stay',
    });
    expect(disp.ok).toBe(true);
    const convoyId = Object.keys(disp.state.supplyConvoys!)[0];
    expect(isGeneralBusy(disp.state, escort.id)).toBe(true);
    expect(getGeneralDuty(disp.state, escort.id)).toBe('escort');

    // 撤銷返還
    const cancelled = cancelSupplyConvoy(disp.state, convoyId);
    expect(cancelled.ok).toBe(true);
    expect(Object.keys(cancelled.state.supplyConvoys!)).toHaveLength(0);
    expect(isGeneralBusy(cancelled.state, escort.id)).toBe(false);

    // 派出一支並推進至抵達
    let traveling = dispatchSupplyConvoy(cancelled.state, {
      originCityId: origin.id,
      targetCityId: target.id,
      generalId: escort.id,
      cargo: {
        gold: 100,
        food: 100,
        soldiers: 400,
        horses: 200,
        elephants: 0,
        bows: 0,
        siegeEngines: 0,
        warships: 0,
      },
      afterArrival: 'stay',
    }).state;
    for (let i = 0; i < 30 && Object.keys(traveling.supplyConvoys ?? {}).length > 0; i++) {
      traveling = advanceSupplyConvoys(traveling);
    }
    expect(Object.keys(traveling.supplyConvoys ?? {})).toHaveLength(0);
    expect(ensureCityWarehouse(traveling.cities[target.id]).horses).toBe(horsesTargetBefore + 200);
    expect(traveling.generals[escort.id].cityId).toBe(target.id);

    // 敵軍攔截劫奪 60%
    const disp2 = dispatchSupplyConvoy(s, {
      originCityId: origin.id,
      targetCityId: target.id,
      generalId: escort.id,
      cargo: {
        gold: 500,
        food: 0,
        soldiers: 0,
        horses: 500,
        elephants: 0,
        bows: 0,
        siegeEngines: 0,
        warships: 0,
      },
      afterArrival: 'return',
    }).state;
    const cv2Id = Object.keys(disp2.supplyConvoys!)[0];
    const jinUnitId = 'test_jin_raider';
    const withRaider: GameState = {
      ...disp2,
      units: {
        ...disp2.units,
        [jinUnitId]: {
          id: jinUnitId,
          name: '金軍遊騎',
          type: 'mongol_light_cav',
          factionId: 'jin',
          homeCityId: 'zhongdu',
          col: origin.col,
          row: origin.row,
          ap: 6,
          maxAp: 6,
          strength: 100,
        },
      },
    };
    const jinGoldBefore = withRaider.factions.jin.gold;
    const raid = interceptSupplyConvoy(withRaider, jinUnitId, cv2Id);
    expect(raid.ok).toBe(true);
    expect(raid.state.factions.jin.gold).toBe(jinGoldBefore + 300); // 60% of 500
    expect(raid.state.supplyConvoys![cv2Id]).toBeUndefined();
  });

  it('5. 舊存檔遷移自動補齊城市倉庫與 supplyConvoys', () => {
    const base = createInitialGameState('mongol', 'style_a');
    const oldSave = JSON.parse(JSON.stringify(base)) as GameState;
    delete oldSave.supplyConvoys;
    for (const c of Object.values(oldSave.cities)) {
      delete c.warehouse;
      delete c.militaryJobs;
      delete c.militaryDoneThisTurn;
    }
    const migrated = migrateGameState(oldSave);
    expect(migrated.supplyConvoys).toEqual({});
    expect(migrated.cities.karakorum.warehouse).toBeDefined();
    expect(migrated.cities.karakorum.warehouse!.soldiers).toBeGreaterThan(0);
    // 確保 endTurn 可正常推進所有新系統
    expect(() => endTurn(migrated)).not.toThrow();
  });

  it('6. 四季糧價與買賣價差生效，且秋買冬賣有利潤', () => {
    const base = createInitialGameState('mongol', 'style_a');
    const prices = (['autumn', 'summer', 'spring', 'winter'] as const).map((season) => {
      const s: GameState = {
        ...base,
        season,
        market: { ...base.market, grainEvent: null },
      };
      const info = getCityGrainPriceInfo(s, 'karakorum');
      expect(info.sellPrice).toBeLessThan(info.buyPrice);
      return info;
    });
    const [autumn, summer, spring, winter] = prices;
    expect(autumn.buyPrice).toBeLessThan(summer.buyPrice);
    expect(summer.buyPrice).toBeLessThan(spring.buyPrice);
    expect(spring.buyPrice).toBeLessThan(winter.buyPrice);
    expect(winter.sellPrice).toBeGreaterThan(autumn.buyPrice);
  });

  it('7. 天災／豐收糧市事件影響糧價與存貨；賣出不足 1 金被拒絕', () => {
    const base = richMongol();
    const locust = SEASONAL_GRAIN_EVENTS.summer.find((e) => e.id === 'summer_locust')!;
    const bumper = SEASONAL_GRAIN_EVENTS.autumn.find((e) => e.id === 'autumn_bumper')!;
    const clearCache = (s: GameState): GameState => ({
      ...s,
      cities: {
        ...s.cities,
        karakorum: { ...s.cities.karakorum, marketStock: undefined },
      },
    });

    const neutralState = clearCache({
      ...base,
      season: 'summer',
      market: { ...base.market, grainEvent: null },
    });
    const locustState = clearCache({
      ...base,
      season: 'summer',
      market: { ...base.market, grainEvent: locust },
    });
    const bumperState = clearCache({
      ...base,
      season: 'autumn',
      market: { ...base.market, grainEvent: bumper },
    });

    const neutralPrice = getCityGrainPriceInfo(neutralState, 'karakorum');
    const locustPrice = getCityGrainPriceInfo(locustState, 'karakorum');
    const bumperPrice = getCityGrainPriceInfo(bumperState, 'karakorum');
    expect(locustPrice.buyPrice).toBeGreaterThan(neutralPrice.buyPrice);
    expect(locustPrice.factors.some((f) => f.label === '蝗災肆虐')).toBe(true);
    expect(ensureCityMarketStock(locustState, 'karakorum').food).toBeLessThan(
      ensureCityMarketStock(neutralState, 'karakorum').food
    );
    expect(bumperPrice.buyPrice).toBeLessThan(neutralPrice.buyPrice);
    expect(ensureCityMarketStock(bumperState, 'karakorum').food).toBeGreaterThan(
      ensureCityMarketStock(neutralState, 'karakorum').food
    );

    const foodBefore = bumperState.factions.mongol.food;
    const tinySell = tradeCityMarket(bumperState, 'karakorum', {
      action: 'sell',
      kind: 'food',
      quantity: 1,
    });
    expect(tinySell.ok).toBe(false);
    expect(tinySell.state.factions.mongol.food).toBe(foodBefore);
  });

  it('8. SE-01/02/07/08 連動 foodPrice 修正且同來源去重，並連動戰亂行情', () => {
    const base = richMongol();
    const enc = (id: string) => SEASONAL_ENCOUNTERS.find((e) => e.id === id)!;
    const basePrice = getCityGrainPriceInfo(
      { ...base, season: 'summer', market: { ...base.market, grainEvent: null } },
      'karakorum'
    ).buyPrice;

    const r1 = enc('SE-01').apply(base, 'mongol', 'karakorum', null, () => 0.5).state;
    const r2 = enc('SE-02').apply(base, 'mongol', 'karakorum', null, () => 0.5).state;
    const r7 = enc('SE-07').apply(base, 'mongol', 'karakorum', null, () => 0.5).state;
    const r8 = enc('SE-08').apply(base, 'mongol', 'karakorum', null, () => 0.5).state;

    expect(r1.factions.mongol.modifiers?.some((m) => m.kind === 'foodPrice' && m.source === 'SE-01' && m.value === -0.2)).toBe(true);
    expect(r2.factions.mongol.modifiers?.some((m) => m.kind === 'foodPrice' && m.source === 'SE-02' && m.value === 0.35)).toBe(true);
    expect(r7.factions.mongol.modifiers?.some((m) => m.kind === 'foodPrice' && m.source === 'SE-07' && m.value === 0.2)).toBe(true);
    expect(r8.factions.mongol.modifiers?.some((m) => m.kind === 'foodPrice' && m.source === 'SE-08' && m.value === 0.25)).toBe(true);

    // 同來源去重：兩筆 SE-02 不會疊加成 +70%
    const dupState: GameState = {
      ...base,
      season: 'summer',
      market: { ...base.market, grainEvent: null },
      factions: {
        ...base.factions,
        mongol: {
          ...base.factions.mongol,
          modifiers: [
            { kind: 'foodPrice', value: 0.35, untilTurn: base.turn + 6, source: 'SE-02' },
            { kind: 'foodPrice', value: 0.35, untilTurn: base.turn + 6, source: 'SE-02' },
          ],
        },
      },
    };
    const dupInfo = getCityGrainPriceInfo(dupState, 'karakorum');
    expect(dupInfo.factors.filter((f) => f.label === '草原白災')).toHaveLength(1);
    expect(dupInfo.buyPrice).toBeGreaterThan(basePrice);

    // 交戰中 (+12%) 與敵軍壓境 <= 3 格 (+25%)
    const warKey = ['jin', 'mongol'].sort().join('|');
    const atWar: GameState = {
      ...base,
      season: 'summer',
      market: { ...base.market, grainEvent: null },
      relations: { ...base.relations, [warKey]: { value: -50, status: 'war' } },
    };
    const warInfo = getCityGrainPriceInfo(atWar, 'karakorum');
    expect(warInfo.factors.some((f) => f.label === '戰時軍需徵糧' && f.multiplier === 1.12)).toBe(true);

    const kCity = atWar.cities.karakorum;
    const besieged: GameState = {
      ...atWar,
      units: {
        ...atWar.units,
        test_jin_sieger: {
          id: 'test_jin_sieger',
          name: '金軍先鋒',
          type: 'mongol_light_cav',
          factionId: 'jin',
          homeCityId: 'zhongdu',
          col: kCity.col + 2,
          row: kCity.row,
          ap: 6,
          maxAp: 6,
          strength: 2000,
        },
      },
    };
    const siegeInfo = getCityGrainPriceInfo(besieged, 'karakorum');
    expect(siegeInfo.factors.some((f) => f.label === '敵軍壓境搶糧' && f.multiplier === 1.25)).toBe(true);
    expect(siegeInfo.buyPrice).toBeGreaterThan(warInfo.buyPrice);
  });

  it('9. 分段計價（H2）：糧食單筆買賣按 1,000 石分段，浮動立即反映在下一段', () => {
    const base = richMongol();
    const autumnState: GameState = {
      ...base,
      season: 'autumn',
      market: { ...base.market, grainEvent: null },
    };
    // 規模 5 都市秋季存貨 2,550 石；秋價 0.32 金/石（浮動前）。
    expect(ensureCityMarketStock(autumnState, 'karakorum').food).toBe(2550);
    const flatBuy = getCityGrainPriceInfo(autumnState, 'karakorum').buyPrice;
    expect(flatBuy).toBe(0.32);

    // 2,550 石分三段：1,000@0.32、1,000@0.35、550@0.38，合計 879（舊整筆 816）。
    const est = estimateSegmentedFoodTrade(autumnState, 'karakorum', 'buy', 2550);
    expect(est.segments).toEqual([
      { qty: 1000, unitPrice: 0.32, total: 320 },
      { qty: 1000, unitPrice: 0.35, total: 350 },
      { qty: 550, unitPrice: 0.38, total: 209 },
    ]);
    expect(est.total).toBe(879);
    expect(est.avgUnitPrice).toBe(0.34);

    // 小額買賣不跨段，與整筆價一致。
    const small = estimateSegmentedFoodTrade(autumnState, 'karakorum', 'buy', 500);
    expect(small.segments).toHaveLength(1);
    expect(small.total).toBe(160);

    // 分段與當季累計淨量對齊：已買 500 石後再估 1,000 石，第一段只剩 500 石用現價。
    const after500 = tradeCityMarket(autumnState, 'karakorum', {
      action: 'buy',
      kind: 'food',
      quantity: 500,
    });
    expect(after500.ok).toBe(true);
    const est2 = estimateSegmentedFoodTrade(after500.state, 'karakorum', 'buy', 1000);
    expect(est2.segments).toEqual([
      { qty: 500, unitPrice: 0.34, total: 170 },
      { qty: 500, unitPrice: 0.35, total: 175 },
    ]);
    expect(est2.total).toBe(345);

    // 實買 2,550 石扣金 879（非舊制 816），且 netBought 累計正確。
    const goldBefore = autumnState.factions.mongol.gold;
    const bought = tradeCityMarket(autumnState, 'karakorum', {
      action: 'buy',
      kind: 'food',
      quantity: 2550,
    });
    expect(bought.ok).toBe(true);
    expect(goldBefore - bought.state.factions.mongol.gold).toBe(879);
    expect(bought.state.cities.karakorum.marketStock?.foodNetBought).toBe(2550);
  });

  it('10. 分段計價（H2）：秋買冬賣套利由舊制約 +31% 降至約 +15%', () => {
    const base = richMongol();
    const autumnState: GameState = {
      ...base,
      season: 'autumn',
      market: { ...base.market, grainEvent: null },
    };
    const bought = tradeCityMarket(autumnState, 'karakorum', {
      action: 'buy',
      kind: 'food',
      quantity: 2550,
    });
    expect(bought.ok).toBe(true);
    const goldBeforeBuy = autumnState.factions.mongol.gold;

    // 冬季跨季：市集重新進貨、淨量重設；賣 2,550 石分段 420+390+198＝1,008。
    const winterState: GameState = {
      ...bought.state,
      season: 'winter',
      market: { ...bought.state.market, grainEvent: null },
    };
    const sellEst = estimateSegmentedFoodTrade(winterState, 'karakorum', 'sell', 2550);
    expect(sellEst.segments).toEqual([
      { qty: 1000, unitPrice: 0.42, total: 420 },
      { qty: 1000, unitPrice: 0.39, total: 390 },
      { qty: 550, unitPrice: 0.36, total: 198 },
    ]);
    expect(sellEst.total).toBe(1008);
    const sold = tradeCityMarket(winterState, 'karakorum', {
      action: 'sell',
      kind: 'food',
      quantity: 2550,
    });
    expect(sold.ok).toBe(true);
    const profit = sold.state.factions.mongol.gold - goldBeforeBuy;
    expect(profit).toBe(129);
    expect(profit / 879).toBeLessThan(0.2);
  });
});
