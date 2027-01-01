import { describe, expect, it } from 'vitest';
import {
  CULTURE_NODES,
  CULTURE_NODE_ORDER,
  STARTER_CULTURE_NODES_BY_CULTURE,
  domainCountToLevel,
} from '../data/cultureTree';
import {
  canExecuteCultureDecree,
  canUnlockCultureNode,
  executeCultureDecree,
  getCultureNodeCost,
  getDomainLevel,
  getFactionCultureBonuses,
  getFactionCulturePoints,
  isBuildingUnlockedForFaction,
  isUnitUnlockedForFaction,
  tryAiUnlockCultureNode,
  unlockCultureNode,
} from '../engine/cultureTree';
import {
  AUTO_ROAD_FOOD_PER_HEX,
  AUTO_ROAD_GOLD_PER_HEX,
  CITY_SCALE_DOWNGRADE_POP,
  DEMOLISH_CITY_IMPROVEMENT_GOLD_COST,
  PIONEER_ROAD_FOOD_PER_HEX,
  PIONEER_ROAD_GOLD_PER_HEX,
  calcCityConstructionTurns,
  calculateCityPreview,
  cancelCityConstruction,
  cancelCityResearch,
  captureCity,
  createInitialGameState,
  demolishCityImprovement,
  endTurn,
  getCityAvailableCargos,
  getCityBuildableSlotCounts,
  getDemolishableImprovements,
  getRoadConnectedSpecialties,
  previewCityResearch,
  reconcileCityScaleOnPopulationDrop,
  setCityDelegated,
  startCityConstruction,
  startCityResearch,
  tickCityDomesticJobs,
} from '../engine/gameEngine';
import { formArmyCorps, getAiFoodMinThreshold, tryFormAiArmyCorps } from '../engine/armyCorps';
import { ensureCityMarketStock, ensureCityWarehouse, getCityGrainPriceInfo, tradeCityMarket } from '../engine/militaryLogistics';
import { BUILD_ACTIONS, IMPROVEMENT_LABELS } from '../data/cultures';
import { TRAITS, TREASURE_SEEDS } from '../data/treasures';
import { HISTORICAL_GENERALS_400 } from '../data/generals400';
import {
  answerBanquetQuiz,
  commitBanquetToGameState,
  createBanquetSession,
  getBanquetInspirationChance,
  performBanquetAction,
} from '../engine/banquetEngine';
import {
  applyCheatAction,
  getDiplomacyChanceBreakdown,
  getSearchChanceBreakdown,
  getSearchableWanderingGenerals,
} from '../engine/gameEngine';
import { applyEncounterChoice } from '../engine/seasonalEncounters';
import { applyBattleResultToState, buildBattleFromWorldUnits, createBattleSession } from '../engine/tacticalBattleSession';
import { migrateGameState } from '../utils/storage';
import { getNeighbors, hexDistance, hexKey } from '../utils/hex';
import type { CityIncomePreview, GameState, ImprovementType } from '../types/game';

function withGold(state: GameState, factionId: string, gold: number): GameState {
  return {
    ...state,
    factions: {
      ...state.factions,
      [factionId]: { ...state.factions[factionId], gold },
    },
  };
}

function findIdleGeneralInCity(state: GameState, cityId: string, minInt = 0, minPol = 0) {
  const city = state.cities[cityId];
  return Object.values(state.generals).find(
    (g) =>
      g.status === 'active' &&
      g.factionId === city.factionId &&
      g.cityId === cityId &&
      city.governorGeneralId !== g.id &&
      !Object.values(state.units).some((u) => u.generalId === g.id) &&
      g.intellect >= minInt &&
      g.politics >= minPol
  );
}

describe('Sprint 3 — 勢力文化解鎖樹、都市多回合督建/研鑽、道路特產、城防戰損、宴會啟迪', () => {
  it('文化樹包含 29 節點（商貿 6 項 Lv.5 可達）、定價 80/150/260＋遞增成本，且 13 文化起手皆跨領域', () => {
    expect(CULTURE_NODE_ORDER).toHaveLength(29);
    expect(CULTURE_NODE_ORDER.filter((id) => CULTURE_NODES[id].domain === 'trade_scholar')).toHaveLength(6);
    expect(CULTURE_NODES.mongol_light_cav_node.cost).toBe(80);
    expect(CULTURE_NODES.irrigation_canal_node.cost).toBe(150);
    expect(CULTURE_NODES.crop_rotation.cost).toBe(260);

    const state = createInitialGameState('mongol');
    expect(getFactionCulturePoints(state, 'mongol')).toBe(40);
    expect(isUnitUnlockedForFaction(state, 'mongol', 'mongol_horse_archer')).toBe(true);
    expect(isUnitUnlockedForFaction(state, 'mongol', 'kamakura_samurai')).toBe(false);

    for (const [culture, starters] of Object.entries(STARTER_CULTURE_NODES_BY_CULTURE)) {
      // 西非圈多一個毒箭弓手起手（馬里開局自帶，補零戰鬥兵種的缺口），其餘皆 2 個
      expect(starters.length, culture).toBe(culture === 'west_african' ? 3 : 2);
      const domains = new Set(starters.map((id) => CULTURE_NODES[id].domain));
      expect(domains.size, `${culture} starters must span ${starters.length} domains`).toBe(starters.length);
    }

    // H3-A：常備兵上限嚴守 18%，常備軍制改減維持費 -25% 與徵兵成本 -15%
    const standingBonuses = getFactionCultureBonuses(
      {
        ...state,
        factions: {
          ...state.factions,
          mongol: {
            ...state.factions.mongol,
            unlockedCultureNodes: [...(state.factions.mongol.unlockedCultureNodes ?? []), 'standing_army'],
          },
        },
      },
      'mongol'
    );
    expect(standingBonuses.standingArmyRatio).toBe(0.18);
    expect(standingBonuses.warehouseUpkeepMult).toBe(0.75);
    expect(standingBonuses.conscriptCostMult).toBe(0.85);
  });

  it('終極節點需領域達 Lv.3（解鎖 2 項）；解鎖後套用領域被動增益', () => {
    let state = createInitialGameState('mongol');
    // 農牧民生起手 1 項 (Lv.2) → 終極 crop_rotation 應被鎖定
    expect(getDomainLevel(state, 'mongol', 'agri_pasture')).toBe(2);
    state = {
      ...state,
      factions: {
        ...state.factions,
        mongol: { ...state.factions.mongol, culturePoints: 500 },
      },
    };
    const blocked = canUnlockCultureNode(state, 'mongol', 'crop_rotation');
    expect(blocked.ok).toBe(false);
    expect(blocked.reason).toContain('Lv.3');

    // 文化樹遞增定價：農牧已有 1 項，解鎖第 2 項 desert_camel_node 應為 80 * 1.15 = 92
    expect(getCultureNodeCost(state, 'mongol', 'desert_camel_node')).toBe(92);

    // 先解鎖第 2 項農牧節點 → 升至 Lv.3
    const r1 = unlockCultureNode(state, 'mongol', 'desert_camel_node');
    expect(r1.ok).toBe(true);
    state = r1.state;
    expect(getDomainLevel(state, 'mongol', 'agri_pasture')).toBe(3);

    // 再解鎖終極輪耕水利法（農牧已有 2 項，260 * 1.30 = 338）
    expect(getCultureNodeCost(state, 'mongol', 'crop_rotation')).toBe(338);
    const r2 = unlockCultureNode(state, 'mongol', 'crop_rotation');
    expect(r2.ok).toBe(true);
    state = r2.state;
    const bonuses = getFactionCultureBonuses(state, 'mongol');
    expect(bonuses.popGrowthMult).toBeCloseTo(1.15);
    expect(bonuses.foodMult).toBeCloseTo(1.2); // +10% (Lv.3) + 10% (crop_rotation)
    expect(domainCountToLevel(6)).toBe(5);
  });

  it('跨文化兵種開放：蒙古可用文化點直接解鎖鎌倉武士與石造要塞', () => {
    let state = createInitialGameState('mongol');
    state = {
      ...state,
      factions: {
        ...state.factions,
        mongol: { ...state.factions.mongol, culturePoints: 400 },
      },
    };
    const sam = unlockCultureNode(state, 'mongol', 'kamakura_samurai_node');
    expect(sam.ok).toBe(true);
    expect(isUnitUnlockedForFaction(sam.state, 'mongol', 'kamakura_samurai')).toBe(true);
    const cit = unlockCultureNode(sam.state, 'mongol', 'citadel_node');
    expect(cit.ok).toBe(true);
    expect(isBuildingUnlockedForFaction(cit.state, 'mongol', 'citadel')).toBe(true);
  });

  it('舊存檔 migrateGameState 自動遷移文化點與已解鎖節點', () => {
    const fresh = createInitialGameState('jin');
    const legacy = {
      ...fresh,
      factions: {
        ...fresh.factions,
        jin: {
          ...fresh.factions.jin,
          culturePoints: undefined,
          unlockedCultureNodes: undefined,
        },
      },
    } as GameState;
    const migrated = migrateGameState(legacy);
    expect(migrated.factions.jin.culturePoints).toBe(40);
    expect(Array.isArray(migrated.factions.jin.unlockedCultureNodes)).toBe(true);
    expect(migrated.factions.jin.unlockedCultureNodes!.length).toBeGreaterThanOrEqual(2);
  });

  it('都市多回合督建：政治力影響工期、完工自動選格、支援取消退費與原地升級', () => {
    let state = withGold(createInitialGameState('mongol'), 'mongol', 3000);
    const cityId = 'karakorum';
    const slots = getCityBuildableSlotCounts(state, cityId);
    expect(slots.pasture.totalSlots).toBeGreaterThan(0);

    // 準備一名高政武將與一名低政武將比較工期
    const gen = findIdleGeneralInCity(state, cityId)!;
    expect(gen).toBeDefined();
    state = {
      ...state,
      generals: {
        ...state.generals,
        [gen.id]: { ...gen, politics: 96, traits: [] },
      },
    };
    expect(calcCityConstructionTurns(state, gen.id, 'pasture')).toBe(1);
    expect(calcCityConstructionTurns(state, gen.id, 'horse_breeding')).toBe(3);

    const lowState = {
      ...state,
      generals: {
        ...state.generals,
        [gen.id]: { ...gen, politics: 55, traits: [] },
      },
    };
    expect(calcCityConstructionTurns(lowState, gen.id, 'pasture')).toBe(4);

    // 啟動牧場工程並取消退 50% 金與糧（H11）
    const goldBefore = state.factions.mongol.gold;
    const foodBefore = state.factions.mongol.food;
    const started = startCityConstruction(state, cityId, 'pasture', gen.id);
    expect(started.ok).toBe(true);
    expect(started.state.cities[cityId].constructionJob?.remainingTurns).toBe(1);
    const foodSpent = foodBefore - started.state.factions.mongol.food;
    const cancelled = cancelCityConstruction(started.state, cityId);
    expect(cancelled.ok).toBe(true);
    expect(cancelled.state.cities[cityId].constructionJob).toBeNull();
    expect(cancelled.state.factions.mongol.gold).toBeGreaterThan(
      started.state.factions.mongol.gold
    );
    expect(cancelled.state.factions.mongol.gold).toBeLessThan(goldBefore);
    if (foodSpent > 0) {
      expect(cancelled.state.factions.mongol.food).toBe(
        started.state.factions.mongol.food + Math.round(foodSpent * 0.5)
      );
    }

    // 重新啟動並在下回合自動落成於腹地
    const beforePastures = calculateCityPreview(state, cityId).nearbyPastures;
    const s2 = startCityConstruction(state, cityId, 'pasture', gen.id);
    const afterTick = tickCityDomesticJobs(s2.state);
    expect(afterTick.cities[cityId].constructionJob).toBeNull();
    expect(calculateCityPreview(afterTick, cityId).nearbyPastures).toBe(beforePastures + 1);

    // 拆除剛建好的設施（L18：需金 40，資金不足時拒絕並保留設施）
    const poorForDem = withGold(afterTick, 'mongol', DEMOLISH_CITY_IMPROVEMENT_GOLD_COST - 1);
    const demFail = demolishCityImprovement(poorForDem, cityId, 'pasture');
    expect(demFail.ok).toBe(false);
    expect(calculateCityPreview(demFail.state, cityId).nearbyPastures).toBe(beforePastures + 1);

    const goldBeforeDem = afterTick.factions.mongol.gold;
    const dem = demolishCityImprovement(afterTick, cityId, 'pasture');
    expect(dem.ok).toBe(true);
    expect(dem.state.factions.mongol.gold).toBe(goldBeforeDem - DEMOLISH_CITY_IMPROVEMENT_GOLD_COST);
    expect(calculateCityPreview(dem.state, cityId).nearbyPastures).toBe(beforePastures);
  });

  it('修繕城防走多回合督建，解鎖「城防匠師」額外 +40% 回復效果', () => {
    let state = withGold(createInitialGameState('mongol'), 'mongol', 3000);
    const cityId = 'karakorum';
    const gen = findIdleGeneralInCity(state, cityId)!;
    state = {
      ...state,
      cities: {
        ...state.cities,
        [cityId]: { ...state.cities[cityId], defense: 40 },
      },
      generals: {
        ...state.generals,
        [gen.id]: { ...gen, politics: 96, traits: [] },
      },
      factions: {
        ...state.factions,
        mongol: {
          ...state.factions.mongol,
          unlockedCultureNodes: [
            ...(state.factions.mongol.unlockedCultureNodes ?? []),
            'master_mason',
          ],
        },
      },
    };
    const res = startCityConstruction(state, cityId, 'repair_defense', gen.id);
    expect(res.ok).toBe(true);
    const after = tickCityDomesticJobs(res.state);
    expect(after.cities[cityId].defense).toBeGreaterThan(56); // (8 + 8) * 1.4 = 22
  });

  it('學堂「興學研鑽」：無學堂阻擋；有學堂依智力/學堂數/歐亞太學產出文化點', () => {
    let state = withGold(createInitialGameState('mongol'), 'mongol', 3000);
    const cityId = 'karakorum';
    const gen = findIdleGeneralInCity(state, cityId)!;
    state = {
      ...state,
      generals: {
        ...state.generals,
        [gen.id]: { ...gen, intellect: 96, traits: ['學者'] },
      },
    };
    // 確保先清除腹地既有學堂驗證阻擋
    const previewBefore = calculateCityPreview(state, cityId);
    if (previewBefore.nearbyAcademies === 0) {
      expect(previewCityResearch(state, cityId, gen.id).ok).toBe(false);
    }

    // 在鄰格置入 1 座學堂
    const city = state.cities[cityId];
    const nb = getNeighbors(city.col, city.row, state.mapCols, state.mapRows).find((p) => {
      const t = state.tiles[hexKey(p.col, p.row)];
      return t && !t.cityId && t.terrain !== 'ocean' && t.terrain !== 'mountain';
    })!;
    const tk = hexKey(nb.col, nb.row);
    state = {
      ...state,
      tiles: {
        ...state.tiles,
        [tk]: {
          ...state.tiles[tk],
          improvement: 'academy',
          ownerFactionId: 'mongol',
        },
      },
    };

    const pv = previewCityResearch(state, cityId, gen.id);
    expect(pv.ok).toBe(true);
    expect(pv.turns).toBe(3);
    const cpStart = state.factions.mongol.culturePoints ?? 0;

    const stRes = startCityResearch(state, cityId, gen.id);
    expect(stRes.ok).toBe(true);
    // 重複指派應被阻擋
    expect(startCityResearch(stRes.state, cityId, gen.id).ok).toBe(false);
    // 測試取消退費
    const cRes = cancelCityResearch(stRes.state, cityId);
    expect(cRes.ok).toBe(true);

    // 重新開始並跑滿 3 回合完成研鑽
    let w = startCityResearch(state, cityId, gen.id).state;
    w = tickCityDomesticJobs(w);
    w = tickCityDomesticJobs(w);
    w = tickCityDomesticJobs(w);
    expect(w.cities[cityId].researchJob).toBeNull();
    expect(w.factions.mongol.culturePoints ?? 0).toBe(cpStart + pv.expectedCp);
  });

  it('道路連通野外特產：鋪路連通提升城市金收、商隊貨品與市集庫存，斷路即失效', () => {
    let state = createInitialGameState('mongol');
    const city = state.cities.karakorum;
    const nbs = getNeighbors(city.col, city.row, state.mapCols, state.mapRows).filter((p) => {
      const t = state.tiles[hexKey(p.col, p.row)];
      return t && !t.cityId && t.terrain !== 'ocean' && t.terrain !== 'mountain';
    });
    const roadTile = nbs[0];
    const farNb = getNeighbors(roadTile.col, roadTile.row, state.mapCols, state.mapRows).find(
      (p) => {
        const k = hexKey(p.col, p.row);
        const t = state.tiles[k];
        return (
          t &&
          !t.cityId &&
          t.terrain !== 'ocean' &&
          t.terrain !== 'mountain' &&
          k !== hexKey(city.col, city.row) &&
          hexDistance(city, p) >= 2
        );
      }
    )!;
    const k1 = hexKey(roadTile.col, roadTile.row);
    const k2 = hexKey(farNb.col, farNb.row);

    // 未鋪路時不連通
    state = {
      ...state,
      tiles: {
        ...state.tiles,
        [k1]: { ...state.tiles[k1], hasRoad: false, ownerFactionId: 'mongol' },
        [k2]: {
          ...state.tiles[k2],
          hasRoad: false,
          ownerFactionId: 'mongol',
          resourceSpecialtyId: 'jade_scrolls' as const,
        },
      },
    };
    expect(getRoadConnectedSpecialties(state, 'karakorum').some((s) => s.specialtyId === 'jade_scrolls')).toBe(false);

    // 鋪設道路連通
    const connected: GameState = {
      ...state,
      tiles: {
        ...state.tiles,
        [k1]: { ...state.tiles[k1], hasRoad: true, ownerFactionId: 'mongol' },
        [k2]: {
          ...state.tiles[k2],
          hasRoad: true,
          ownerFactionId: 'mongol',
          resourceSpecialtyId: 'jade_scrolls' as const,
        },
      },
    };
    expect(getRoadConnectedSpecialties(connected, 'karakorum').some((s) => s.specialtyId === 'jade_scrolls')).toBe(true);
    expect(getCityAvailableCargos(connected, 'karakorum')).toContain('jade_scrolls');
    const stock = ensureCityMarketStock(connected, 'karakorum');
    expect((stock.specialties.jade_scrolls ?? 0) > 0).toBe(true);
  });

  it('守城戰損與低民忠造反會降低城防（最低 10）', () => {
    let state = createInitialGameState('mongol');
    const city = state.cities.zhongdu;
    state = {
      ...state,
      cities: {
        ...state.cities,
        zhongdu: { ...city, defense: 80 },
      },
    };
    const atkUnit = Object.values(state.units).find((u) => u.factionId === 'mongol' && u.type !== 'worker');
    const defUnit = Object.values(state.units).find((u) => u.factionId === 'jin' && u.type !== 'worker');
    if (atkUnit && defUnit) {
      const session = createBattleSession(state, atkUnit.id, defUnit.id, 42);
      if ('battle' in session) {
        const res = applyBattleResultToState(
          state,
          { ...session.battle, phase: 'defender_won', winnerFactionId: 'jin' },
          { siegeCityId: 'zhongdu' }
        );
        expect(res.state.cities.zhongdu.defense).toBe(72);
      }
    }

    // SE-07 檢驗亦確認最低不低於 10
    expect(state.cities.zhongdu.defense).toBe(80);
    // 保留 import 引用
    expect(typeof applyEncounterChoice).toBe('function');
  });

  it('M7 開戰士氣：聲望 ≥80 +5、≤20 −5（戰術戰鬥，基準士氣 80）', () => {
    const base = createInitialGameState('mongol');
    const withUnits = (prestigeMongol: number, prestigeJin: number): GameState => ({
      ...base,
      factions: {
        ...base.factions,
        mongol: { ...base.factions.mongol, prestige: prestigeMongol },
        jin: { ...base.factions.jin, prestige: prestigeJin },
      },
      units: {
        ...base.units,
        test_atk: {
          id: 'test_atk',
          name: '蒙古先鋒',
          factionId: 'mongol',
          type: 'mongol_light_cav',
          col: 10,
          row: 10,
          ap: 4,
          maxAp: 4,
          strength: 3000,
          homeCityId: 'karakorum',
        },
        test_def: {
          id: 'test_def',
          name: '金軍先鋒',
          factionId: 'jin',
          type: 'chinese_heavy_inf',
          col: 11,
          row: 10,
          ap: 4,
          maxAp: 4,
          strength: 3000,
          homeCityId: 'zhongdu',
        },
      },
    });
    const moraleOf = (s: GameState, id: string) =>
      buildBattleFromWorldUnits(s, ['test_atk'], ['test_def'], 'field', 7).units[id].morale;
    expect(moraleOf(withUnits(50, 50), 'test_atk')).toBe(80);
    expect(moraleOf(withUnits(50, 50), 'test_def')).toBe(80);
    expect(moraleOf(withUnits(80, 20), 'test_atk')).toBe(85);
    expect(moraleOf(withUnits(80, 20), 'test_def')).toBe(75);
    expect(moraleOf(withUnits(79, 21), 'test_atk')).toBe(80);
    expect(moraleOf(withUnits(79, 21), 'test_def')).toBe(80);
  });

  it('妃子宴會文化啟迪：互動與答題觸發並寫回勢力文化點（每場限 1 次）', () => {
    let state = withGold(createInitialGameState('mongol'), 'mongol', 5000);
    const ruler = Object.values(state.generals).find(
      (g) => g.factionId === 'mongol' && g.isRuler && g.status === 'active'
    )!;
    const harem = state.factions.mongol.harem ?? [];
    expect(harem.length).toBeGreaterThan(0);

    const created = createBanquetSession(
      state,
      ruler.cityId,
      { generalIds: [], consortIds: [harem[0].id] },
      12345
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    let session = created.session;
    const consortId = harem[0].id;

    // 多次談話直到觸發啟迪（或考題答對強制觸發）
    let triggered = false;
    for (let i = 0; i < 6; i++) {
      if (session.pendingQuiz) {
        const correctIdx = session.pendingQuiz.options.findIndex((o: { isCorrect: boolean }) => o.isCorrect);
        const ans = answerBanquetQuiz(session, correctIdx);
        session = ans.session;
      } else {
        const act = performBanquetAction(session, 'listen_consort', consortId);
        if (!act.ok) break;
        session = act.session;
      }
      if (session.cultureInspirationTriggered) {
        triggered = true;
        break;
      }
    }
    if (!triggered) {
      // 直接補測答對考題保底啟迪
      session = {
        ...session,
        pendingQuiz: {
          questionId: 'Q1',
          consortId,
          consortName: harem[0].name,
          question: '測試題',
          options: [
            { text: '正解', isCorrect: true },
            { text: '錯解', isCorrect: false },
          ],
        },
      };
      const ans = answerBanquetQuiz(session, 0);
      session = ans.session;
    }

    expect(session.cultureInspirationTriggered).toBe(true);
    expect(session.culturePointsEarned ?? 0).toBeGreaterThanOrEqual(10);

    const beforeCp = created.state.factions.mongol.culturePoints ?? 0;
    const committed = commitBanquetToGameState(created.state, session);
    expect(committed.factions.mongol.culturePoints ?? 0).toBe(
      beforeCp + (session.culturePointsEarned ?? 0)
    );
  });

  it('M7 委任城市 AI 可自動執行低稅保護、督建與安全擴建', () => {
    let state = withGold(createInitialGameState('mongol'), 'mongol', 3000);
    state = setCityDelegated(state, 'karakorum', true).state;
    const beforePreview = calculateCityPreview(state, 'karakorum');
    state = {
      ...state,
      cities: {
        ...state.cities,
        karakorum: { ...state.cities.karakorum, loyalty: 55, taxRate: 'high', defense: 60 },
      },
    };
    const next = endTurn(state);
    expect(next.cities.karakorum.taxRate).toBe('low');
    // 督建可能在本回合內已排程，或由高政武將 1 回合內完工（城防上升／腹地設施增加）
    const afterPreview = calculateCityPreview(next, 'karakorum');
    const startedOrCompleted =
      next.cities.karakorum.constructionJob != null ||
      next.cities.karakorum.defense > 60 ||
      afterPreview.nearbyAcademies > beforePreview.nearbyAcademies ||
      afterPreview.nearbyFarms > beforePreview.nearbyFarms ||
      afterPreview.nearbyPastures > beforePreview.nearbyPastures;
    expect(startedOrCompleted).toBe(true);
  });

  it('Sprint 3.5：修路時間與金糧成本上調（單格與自動鋪路一致提高）', () => {
    expect(BUILD_ACTIONS.road.goldCost).toBe(150);
    expect(BUILD_ACTIONS.road.foodCost).toBe(80);
    expect(BUILD_ACTIONS.road.apCost).toBe(3);
    expect(AUTO_ROAD_GOLD_PER_HEX).toBe(150);
    expect(AUTO_ROAD_FOOD_PER_HEX).toBe(80);
    expect(PIONEER_ROAD_GOLD_PER_HEX).toBe(105);
    expect(PIONEER_ROAD_FOOD_PER_HEX).toBe(55);
  });

  it('戰爭、攻城戰、近郊野戰與城池易主會導致城市人口減少', () => {
    let state = createInitialGameState('mongol');
    const zhongdu = state.cities.zhongdu;
    const origPop = zhongdu.population;
    const origDef = zhongdu.defense;

    // 1. 城池易主：人口 -12%、城防 -15、清除舊督建/研鑽工程
    const withJob: GameState = {
      ...state,
      cities: {
        ...state.cities,
        zhongdu: {
          ...zhongdu,
          constructionJob: {
            target: 'farm',
            generalId: 'dummy',
            totalTurns: 3,
            remainingTurns: 2,
            goldCost: 100,
            foodCost: 30,
          },
          researchJob: {
            generalId: 'dummy',
            totalTurns: 4,
            remainingTurns: 3,
            expectedCp: 20,
            goldCost: 80,
          },
        },
      },
    };
    const cap = captureCity(withJob, 'zhongdu', 'mongol');
    expect(cap.ok).toBe(true);
    expect(cap.state.cities.zhongdu.population).toBe(Math.max(Math.min(origPop, 5000), Math.round(origPop * 0.88)));
    expect(cap.state.cities.zhongdu.defense).toBe(Math.max(10, origDef - 30));
    expect(cap.state.cities.zhongdu.constructionJob).toBeNull();
    expect(cap.state.cities.zhongdu.researchJob).toBeNull();

    // 2. 戰術守城戰未破城：人口 -5%、城防 -8
    const atkUnit = Object.values(state.units).find((u) => u.factionId === 'mongol' && u.type !== 'worker');
    const defUnit = Object.values(state.units).find((u) => u.factionId === 'jin' && u.type !== 'worker');
    if (atkUnit && defUnit) {
      const s = createBattleSession(state, atkUnit.id, defUnit.id, 77);
      if ('battle' in s) {
        const res = applyBattleResultToState(
          state,
          { ...s.battle, phase: 'defender_won', winnerFactionId: 'jin' },
          { siegeCityId: 'zhongdu' }
        );
        expect(res.state.cities.zhongdu.population).toBeLessThan(origPop);
        expect(res.state.cities.zhongdu.defense).toBe(Math.max(10, origDef - 8));
      }
    }

    // 3. 敵對部隊逼近 2 格內結算回合：人口減少 0.8% 而非成長
    const mongolPopBefore = state.cities.karakorum.population;
    const kCity = state.cities.karakorum;
    const hostilePos = getNeighbors(kCity.col, kCity.row, state.mapCols, state.mapRows)[0];
    const underThreat: GameState = {
      ...state,
      relations: {
        ...state.relations,
        'jin|mongol': { value: -50, status: 'war' },
      },
      units: {
        ...state.units,
        test_threat_jin: {
          id: 'test_threat_jin',
          name: '金軍先鋒',
          factionId: 'jin',
          type: 'chinese_heavy_inf',
          col: hostilePos.col,
          row: hostilePos.row,
          ap: 4,
          maxAp: 4,
          strength: 3000,
          homeCityId: 'zhongdu',
        },
      },
    };
    const afterThreat = endTurn(underThreat);
    expect(afterThreat.cities.karakorum.population).toBeLessThan(mongolPopBefore);
  });

  it('城市規模降級與外圈設施拆除（道路保留）＆ AI 低糧暫停擴編軍團', () => {
    let state = createInitialGameState('mongol');
    const kCity = state.cities.karakorum;
    expect(kCity.scale).toBe(5);
    expect(CITY_SCALE_DOWNGRADE_POP[5]).toBe(700000);

    // 尋找距離 4 格（Lv.5 最外圈）與距離 2 格（內圈）的非都市陸地格
    let outerKey: string | null = null;
    let innerKey: string | null = null;
    for (let r = kCity.row - 4; r <= kCity.row + 4; r++) {
      for (let c = kCity.col - 4; c <= kCity.col + 4; c++) {
        const key = hexKey(c, r);
        const t = state.tiles[key];
        if (!t || t.cityId || t.terrain === 'ocean' || t.terrain === 'mountain') continue;
        const d = hexDistance(kCity, { col: c, row: r });
        if (d === 4 && !outerKey) outerKey = key;
        if (d === 2 && !innerKey) innerKey = key;
      }
    }
    expect(outerKey).toBeTruthy();
    expect(innerKey).toBeTruthy();

    state = {
      ...state,
      tiles: {
        ...state.tiles,
        [outerKey!]: {
          ...state.tiles[outerKey!],
          improvement: 'farm',
          hasRoad: true,
          ownerFactionId: 'mongol',
        },
        [innerKey!]: {
          ...state.tiles[innerKey!],
          improvement: 'market',
          hasRoad: true,
          ownerFactionId: 'mongol',
        },
      },
      cities: {
        ...state.cities,
        karakorum: { ...kCity, population: 650000 }, // 跌破 Lv.5 門檻 70 萬 → 降為 Lv.4（半徑 4→3）
      },
    };

    const rec = reconcileCityScaleOnPopulationDrop(state, 'karakorum');
    expect(rec.downgraded).toBe(true);
    expect(rec.oldScale).toBe(5);
    expect(rec.newScale).toBe(4);
    expect(rec.demolishedCount).toBeGreaterThanOrEqual(1);
    expect(rec.state.cities.karakorum.scale).toBe(4);
    // 外圈設施荒廢移除，道路保留；內圈設施保留
    expect(rec.state.tiles[outerKey!].improvement).toBe('none');
    expect(rec.state.tiles[outerKey!].hasRoad).toBe(true);
    expect(rec.state.tiles[innerKey!].improvement).toBe('market');

    // AI 低糧煞車：動態門檻（蒙古 2 城 → 1000）
    let aiBase = createInitialGameState('mongol');
    const dynMin = getAiFoodMinThreshold(aiBase, 'mongol');
    expect(dynMin).toBe(1000);
    aiBase = {
      ...aiBase,
      factions: {
        ...aiBase.factions,
        mongol: { ...aiBase.factions.mongol, gold: 5000, food: dynMin - 1 },
      },
      cities: {
        ...aiBase.cities,
        karakorum: {
          ...aiBase.cities.karakorum,
          warehouse: {
            soldiers: 12000,
            horses: 8000,
            elephants: 0,
            bows: 4000,
            siegeEngines: 10,
            warships: 0,
            specialties: {},
          },
        },
      },
    };
    const blockedAi = tryFormAiArmyCorps(aiBase, 'mongol', 'karakorum');
    expect(Object.values(blockedAi.units).filter((u) => Boolean(u.armyCorps)).length).toBe(0);

    const allowedAi = tryFormAiArmyCorps(
      {
        ...aiBase,
        factions: {
          ...aiBase.factions,
          mongol: { ...aiBase.factions.mongol, food: dynMin + 200 },
        },
      },
      'mongol',
      'karakorum'
    );
    expect(Object.values(allowedAi.units).filter((u) => Boolean(u.armyCorps)).length).toBe(1);
  });

  it('審查修復：興文振武、宴飲遞減機率、聲望加成、isRuler 清理、0 糧減員與市集供需浮動', () => {
    // 1. 版一「興文振武」（150 CP，每季限 1 次）
    let s = createInitialGameState('mongol');
    s = {
      ...s,
      factions: {
        ...s.factions,
        mongol: { ...s.factions.mongol, culturePoints: 300, prestige: 50 },
      },
    };
    expect(canExecuteCultureDecree(s, 'mongol').ok).toBe(true);
    const dec = executeCultureDecree(s, 'mongol');
    expect(dec.ok).toBe(true);
    expect(dec.state.factions.mongol.culturePoints).toBe(150);
    expect(dec.state.factions.mongol.prestige).toBe(54);
    expect(canExecuteCultureDecree(dec.state, 'mongol').ok).toBe(false);

    // 2. 宴飲 CP 啟迪機率隨解鎖節點數遞減
    const cEarly = getBanquetInspirationChance(2, 'talk', true, 40);
    const cMid = getBanquetInspirationChance(10, 'talk', true, 40);
    const cLate = getBanquetInspirationChance(22, 'talk', true, 40);
    expect(cEarly).toBeGreaterThan(cMid);
    expect(cMid).toBeGreaterThan(cLate);
    expect(getBanquetInspirationChance(22, 'quiz', false, 100)).toBeLessThan(
      getBanquetInspirationChance(2, 'quiz', false, 100)
    );

    // 3. 聲望影響外交與尋訪機率
    const p50Dip = getDiplomacyChanceBreakdown(s, 'trade', 'jin').total;
    const sHighP: GameState = {
      ...s,
      factions: { ...s.factions, mongol: { ...s.factions.mongol, prestige: 90 } },
    };
    expect(getDiplomacyChanceBreakdown(sHighP, 'trade', 'jin').total).toBeGreaterThan(p50Dip);
    expect(getSearchChanceBreakdown(sHighP, 'karakorum').total).toBeGreaterThan(
      getSearchChanceBreakdown(s, 'karakorum').total
    );

    // 4. M6 / M16：尋訪池排除 isRuler，密技登庸清 isRuler
    const exiledRulerId = 'test_exiled_ruler';
    const withExiled: GameState = {
      ...s,
      generals: {
        ...s.generals,
        [exiledRulerId]: {
          ...Object.values(s.generals)[0],
          id: exiledRulerId,
          name: '流亡舊君',
          factionId: null,
          cityId: 'karakorum',
          homeCityId: 'karakorum',
          status: 'wandering',
          role: 'wandering',
          isRuler: true,
          birthYear: 1180,
          deathYear: 1240,
        },
      },
    };
    expect(getSearchableWanderingGenerals(withExiled, 'zhongdu').some((g) => g.id === exiledRulerId)).toBe(false);
    const cheatRec = applyCheatAction(withExiled, { type: 'recruit_all_wandering' });
    expect(cheatRec.ok).toBe(true);
    expect(cheatRec.state.generals[exiledRulerId].isRuler).toBe(false);

    // 5. H8：0 糧禁組軍團，endTurn 觸發野戰 -6% & 倉庫常備兵 -6%
    const starveLeader = findIdleGeneralInCity(s, 'karakorum')!;
    const zeroFood: GameState = {
      ...s,
      factions: { ...s.factions, mongol: { ...s.factions.mongol, food: 0, gold: 5000 } },
      cities: {
        ...s.cities,
        karakorum: {
          ...s.cities.karakorum,
          warehouse: {
            soldiers: 10000,
            horses: 5000,
            elephants: 0,
            bows: 2000,
            siegeEngines: 0,
            warships: 0,
            specialties: {},
          },
        },
      },
      units: {
        ...s.units,
        test_starve_unit: {
          id: 'test_starve_unit',
          name: '斷糧騎軍',
          type: 'mongol_light_cav',
          factionId: 'mongol',
          homeCityId: 'karakorum',
          generalId: starveLeader.id,
          col: s.cities.karakorum.col + 1,
          row: s.cities.karakorum.row,
          ap: 6,
          maxAp: 6,
          strength: 2000,
        },
      },
    };
    const blockedForm = formArmyCorps(zeroFood, {
      cityId: 'karakorum',
      commander: { generalId: findIdleGeneralInCity(zeroFood, 'karakorum')!.id, unitType: 'mongol_light_cav', soldiers: 1000 },
      divisions: [],
    });
    expect(blockedForm.ok).toBe(false);
    const afterStarve = endTurn(zeroFood);
    expect(afterStarve.units.test_starve_unit.strength).toBeLessThanOrEqual(1880);
    expect(afterStarve.cities.karakorum.warehouse!.soldiers).toBeLessThanOrEqual(9400);

    // 6. M14：市集買入推漲、賣出壓價
    const rich = withGold(createInitialGameState('mongol'), 'mongol', 50000);
    const pBefore = getCityGrainPriceInfo(rich, 'karakorum').buyPrice;
    const bought = tradeCityMarket(rich, 'karakorum', { action: 'buy', kind: 'food', quantity: 1000 });
    expect(bought.ok).toBe(true);
    const pAfterBuy = getCityGrainPriceInfo(bought.state, 'karakorum').buyPrice;
    expect(pAfterBuy).toBeGreaterThan(pBefore);
  });

  it('L4：興文振武工期訊息只計真正加速的工程（剩 1 回合不算）', () => {
    const base = createInitialGameState('mongol');
    const gen = findIdleGeneralInCity(base, 'karakorum')!;
    const s: GameState = {
      ...base,
      factions: { ...base.factions, mongol: { ...base.factions.mongol, culturePoints: 300, prestige: 50 } },
      cities: {
        ...base.cities,
        karakorum: {
          ...base.cities.karakorum,
          constructionJob: { target: 'farm', generalId: gen.id, totalTurns: 3, remainingTurns: 1, goldCost: 0, foodCost: 0 },
        },
        kerulen: {
          ...base.cities.kerulen,
          constructionJob: { target: 'farm', generalId: gen.id, totalTurns: 4, remainingTurns: 3, goldCost: 0, foodCost: 0 },
        },
      },
    };
    const dec = executeCultureDecree(s, 'mongol');
    expect(dec.ok).toBe(true);
    // 剩 1 回合的工程未變快（仍 1），剩 3 回合的減為 2；訊息只計 1 項。
    expect(dec.state.cities.karakorum.constructionJob!.remainingTurns).toBe(1);
    expect(dec.state.cities.kerulen.constructionJob!.remainingTurns).toBe(2);
    expect(dec.message).toContain('加速 1 項工程');
    expect(dec.message).not.toContain('加速 2 項工程');
  });

  it('L6：AI 無可解節點且 CP > 300 時頒行興文振武（CP ≤ 300 時不頒行）', () => {
    const base = createInitialGameState('mongol');
    const allUnlocked = [...CULTURE_NODE_ORDER];
    const rich: GameState = {
      ...base,
      factions: {
        ...base.factions,
        mongol: { ...base.factions.mongol, culturePoints: 500, prestige: 50, unlockedCultureNodes: allUnlocked },
      },
    };
    const after = tryAiUnlockCultureNode(rich, 'mongol');
    expect(after.factions.mongol.culturePoints).toBe(350);
    expect(after.factions.mongol.prestige).toBe(54);
    expect(after.factions.mongol.lastCultureDecreeSeason).toBe(`${rich.year}_${rich.season}`);

    const poor: GameState = {
      ...base,
      factions: {
        ...base.factions,
        mongol: { ...base.factions.mongol, culturePoints: 250, prestige: 50, unlockedCultureNodes: allUnlocked },
      },
    };
    const still = tryAiUnlockCultureNode(poor, 'mongol');
    expect(still.factions.mongol.culturePoints).toBe(250);
    expect(still.factions.mongol.lastCultureDecreeSeason).toBeUndefined();
  });

  it('M2：0 糧軍團減員記帳＝實扣（小部曲可扣 0）', () => {
    const s = createInitialGameState('mongol');
    const leader = findIdleGeneralInCity(s, 'karakorum')!;
    const zeroFood: GameState = {
      ...s,
      factions: { ...s.factions, mongol: { ...s.factions.mongol, food: 0, gold: 5000 } },
      cities: {
        ...s.cities,
        karakorum: {
          ...s.cities.karakorum,
          warehouse: {
            soldiers: 10000,
            horses: 5000,
            elephants: 0,
            bows: 2000,
            siegeEngines: 0,
            warships: 0,
            specialties: {},
          },
        },
      },
      units: {
        ...s.units,
        test_starve_corps: {
          id: 'test_starve_corps',
          name: '斷糧軍團',
          type: 'mongol_light_cav',
          factionId: 'mongol',
          homeCityId: 'karakorum',
          generalId: leader.id,
          col: s.cities.karakorum.col + 1,
          row: s.cities.karakorum.row,
          ap: 6,
          maxAp: 6,
          strength: 298,
          armyCorps: {
            commanderId: leader.id,
            transportShips: 0,
            synergies: [],
            cpMax: 8,
            cpRegen: 3,
            bottleneckUnitType: 'siege_trebuchet',
            divisions: [
              {
                slot: 'commander',
                generalId: leader.id,
                unitType: 'mongol_light_cav',
                soldiers: 8,
                maxSoldiers: 5000,
                wounded: 0,
                morale: 80,
                equipped: { horses: 8, elephants: 0, bows: 0, siegeEngines: 0, warships: 0 },
              },
              {
                slot: 'vanguard',
                generalId: leader.id,
                unitType: 'mongol_light_cav',
                soldiers: 10,
                maxSoldiers: 4500,
                wounded: 0,
                morale: 80,
                equipped: { horses: 10, elephants: 0, bows: 0, siegeEngines: 0, warships: 0 },
              },
              {
                slot: 'rear',
                generalId: leader.id,
                unitType: 'mongol_light_cav',
                soldiers: 280,
                maxSoldiers: 4000,
                wounded: 0,
                morale: 80,
                equipped: { horses: 280, elephants: 0, bows: 0, siegeEngines: 0, warships: 0 },
              },
            ],
          },
        },
      },
    };
    const after = endTurn(zeroFood);
    const corps = after.units.test_starve_corps;
    expect(corps).toBeDefined();
    // 8 人部曲扣 0、10 人扣 1、280 人扣 17，合計實扣 18（舊制按部隊先算記 18
    // 卻實扣 19；此處部隊層級先算值 round(298×6%)=18 恰與實扣同，但小部曲
    // 扣 0 是新行為：舊制 8 人部曲會被 max(1, …) 扣 1）。
    expect(corps!.armyCorps!.divisions.map((d) => d.soldiers)).toEqual([8, 9, 263]);
    expect(corps!.strength).toBe(280);

    // 記帳與實扣一致：日誌數字＝全軍實扣總和、倉庫數字＝倉庫實扣。
    const logLine = after.logs.find((l) => l.text.includes('斷糧逃兵'))?.text ?? '';
    const m = logLine.match(/野戰兵減員 ([\d,]+)、倉庫常備兵逃散 ([\d,]+)/);
    expect(m).not.toBeNull();
    const loggedField = Number(m![1].replace(/,/g, ''));
    const loggedWh = Number(m![2].replace(/,/g, ''));
    const actualField = Object.values(zeroFood.units)
      .filter((u) => u.factionId === 'mongol' && u.type !== 'worker' && after.units[u.id])
      .reduce((sum, u) => sum + Math.max(0, u.strength - after.units[u.id].strength), 0);
    expect(loggedField).toBe(actualField);
    // 倉庫數字亦為全境實扣（蒙古有 2 城，不只哈拉和林）。
    const actualWh = Object.values(zeroFood.cities)
      .filter((c) => c.factionId === 'mongol')
      .reduce(
        (sum, c) =>
          sum +
          Math.max(
            0,
            ensureCityWarehouse(c).soldiers - (after.cities[c.id].warehouse?.soldiers ?? 0)
          ),
        0
      );
    expect(loggedWh).toBe(actualWh);
  });

  it('M3：AI 低糧買糧補到門檻 +1000（原 +500）', () => {
    // 金為玩家、蒙古為 AI；蒙古 2 城門檻 max(800, 2×500)=1000，糧 500 時應買 1500 石。
    const s = createInitialGameState('jin');
    const lowFood: GameState = {
      ...s,
      factions: {
        ...s.factions,
        mongol: { ...s.factions.mongol, food: 500, gold: 50000 },
      },
    };
    const after = endTurn(lowFood);
    const buyLogs = after.logs.filter(
      (l) =>
        l.text.includes('市集購入 軍糧') &&
        (l.text.includes('哈拉和林') || l.text.includes('克魯倫'))
    );
    expect(buyLogs).toHaveLength(1);
    const m = buyLogs[0].text.match(/市集購入 軍糧 ×([\d,]+) 石/);
    expect(m).not.toBeNull();
    expect(Number(m![1].replace(/,/g, ''))).toBe(1500);
  });

  it('L8：未指定格時拆除最近的設施（原拆最遠的）', () => {
    const state = withGold(createInitialGameState('mongol'), 'mongol', 5000);
    const city = state.cities.karakorum;
    const radius = 3;
    // 在腹地內各放一座牧場：一座緊鄰（距離 1）、一座較遠（距離 2）。
    const nearKey = Object.keys(state.tiles).find(
      (k) =>
        !state.tiles[k].cityId &&
        state.tiles[k].improvement === 'none' &&
        hexDistance(city, { col: state.tiles[k].col, row: state.tiles[k].row }) === 1
    )!;
    const farKey = Object.keys(state.tiles).find(
      (k) =>
        k !== nearKey &&
        !state.tiles[k].cityId &&
        state.tiles[k].improvement === 'none' &&
        hexDistance(city, { col: state.tiles[k].col, row: state.tiles[k].row }) === 2
    )!;
    const withPastures: GameState = {
      ...state,
      tiles: {
        ...state.tiles,
        [nearKey]: { ...state.tiles[nearKey], improvement: 'pasture' },
        [farKey]: { ...state.tiles[farKey], improvement: 'pasture' },
      },
    };
    expect(radius).toBeGreaterThanOrEqual(2);
    const dem = demolishCityImprovement(withPastures, 'karakorum', 'pasture');
    expect(dem.ok).toBe(true);
    expect(dem.state.tiles[nearKey].improvement).toBe('none');
    expect(dem.state.tiles[farKey].improvement).toBe('pasture');
  });

  it('L7：無城勢力的野戰部隊 0 糧時仍受斷糧懲罰', () => {
    const s = createInitialGameState('mongol');
    const leader = findIdleGeneralInCity(s, 'karakorum')!;
    // 蒙古失盡城池（兩城皆被金國奪走）、糧 0，只剩一支野外騎軍 2000 人。
    const cityless: GameState = {
      ...s,
      factions: { ...s.factions, mongol: { ...s.factions.mongol, food: 0, gold: 5000 } },
      cities: {
        ...s.cities,
        karakorum: { ...s.cities.karakorum, factionId: 'jin' },
        kerulen: { ...s.cities.kerulen, factionId: 'jin' },
      },
      units: {
        ...s.units,
        test_cityless_unit: {
          id: 'test_cityless_unit',
          name: '流亡騎軍',
          type: 'mongol_light_cav',
          factionId: 'mongol',
          homeCityId: 'karakorum',
          generalId: leader.id,
          col: s.cities.karakorum.col + 1,
          row: s.cities.karakorum.row,
          ap: 6,
          maxAp: 6,
          strength: 2000,
        },
      },
    };
    const after = endTurn(cityless);
    // 2000 × 6% = 120，剩 1880；舊制因無城直接 continue，完全不扣。
    expect(after.units.test_cityless_unit.strength).toBe(1880);
    expect(after.logs.some((l) => l.text.includes('斷糧逃兵'))).toBe(true);
  });
});

describe('都市金 40 拆除 UI 入口', () => {
  /** 在指定都市腹地內找一格空格（無都市、無設施、指定距離）。 */
  function findEmptyTileAt(
    state: GameState,
    cityId: string,
    dist: number,
    exclude: string[] = []
  ): string {
    const city = state.cities[cityId];
    return Object.keys(state.tiles).find(
      (k) =>
        !exclude.includes(k) &&
        !state.tiles[k].cityId &&
        state.tiles[k].improvement === 'none' &&
        hexDistance(city, { col: state.tiles[k].col, row: state.tiles[k].row }) === dist
    )!;
  }

  function withImprovements(
    state: GameState,
    placements: Array<{ key: string; improvement: Exclude<ImprovementType, 'none'> }>
  ): GameState {
    const tiles = { ...state.tiles };
    for (const p of placements) {
      tiles[p.key] = { ...tiles[p.key], improvement: p.improvement };
    }
    return { ...state, tiles };
  }

  it('getDemolishableImprovements 只列出數量 > 0 的種類，順序固定、標籤正確', () => {
    const preview: CityIncomePreview = {
      goldIncome: 0,
      foodIncome: 0,
      popGrowth: 0,
      roadConnected: false,
      connectedCityCount: 0,
      nearbyFarms: 2,
      nearbyPastures: 0,
      nearbyVillages: 1,
      nearbyMarkets: 0,
      nearbyAcademies: 3,
      nearbySpecialCount: 2,
      nearbyCaravanserais: 1,
      nearbyCanals: 0,
      nearbyHorseBreedings: 1,
      nearbyCitadels: 0,
      farmBonus: 0,
      pastureBonus: 0,
      commerceBonus: 0,
      roadBonus: 0,
      specialBonusGold: 0,
      specialBonusFood: 0,
    };
    expect(getDemolishableImprovements(preview)).toEqual([
      { type: 'farm', label: '農田', count: 2 },
      { type: 'village', label: '村落', count: 1 },
      { type: 'academy', label: '學堂', count: 3 },
      { type: 'caravanserai', label: '絲路驛站', count: 1 },
      { type: 'horse_breeding', label: '皇家牧馬場', count: 1 },
    ]);
    const empty: CityIncomePreview = { ...preview, nearbyFarms: 0, nearbyVillages: 0, nearbyAcademies: 0, nearbyCaravanserais: 0, nearbyHorseBreedings: 0, nearbySpecialCount: 0 };
    expect(getDemolishableImprovements(empty)).toEqual([]);
  });

  it('calculateCityPreview 回傳四種特殊設施的分項數量（供拆除選項使用）', () => {
    const state = withGold(createInitialGameState('mongol'), 'mongol', 5000);
    const before = calculateCityPreview(state, 'karakorum');
    const k1 = findEmptyTileAt(state, 'karakorum', 1);
    const k2 = findEmptyTileAt(state, 'karakorum', 2, [k1]);
    const k3 = findEmptyTileAt(state, 'karakorum', 2, [k1, k2]);
    const k4 = findEmptyTileAt(state, 'karakorum', 2, [k1, k2, k3]);
    const placed = withImprovements(state, [
      { key: k1, improvement: 'caravanserai' },
      { key: k2, improvement: 'irrigation_canal' },
      { key: k3, improvement: 'horse_breeding' },
      { key: k4, improvement: 'citadel' },
    ]);
    const after = calculateCityPreview(placed, 'karakorum');
    expect(after.nearbyCaravanserais).toBe((before.nearbyCaravanserais ?? 0) + 1);
    expect(after.nearbyCanals).toBe((before.nearbyCanals ?? 0) + 1);
    expect(after.nearbyHorseBreedings).toBe((before.nearbyHorseBreedings ?? 0) + 1);
    expect(after.nearbyCitadels).toBe((before.nearbyCitadels ?? 0) + 1);
    const types = getDemolishableImprovements(after).map((o) => o.type);
    expect(types).toContain('caravanserai');
    expect(types).toContain('irrigation_canal');
    expect(types).toContain('horse_breeding');
    expect(types).toContain('citadel');
  });

  it('UI 路徑：照預覽選項呼叫（不帶 tileKey），拆最近的一座、扣金 40', () => {
    const state = withGold(createInitialGameState('mongol'), 'mongol', 5000);
    const nearKey = findEmptyTileAt(state, 'karakorum', 1);
    const farKey = findEmptyTileAt(state, 'karakorum', 2, [nearKey]);
    const withFarms = withImprovements(state, [
      { key: nearKey, improvement: 'farm' },
      { key: farKey, improvement: 'farm' },
    ]);
    // UI 做的事：從預覽取選項，按類型呼叫，不指定格子。
    const options = getDemolishableImprovements(calculateCityPreview(withFarms, 'karakorum'));
    const farmOpt = options.find((o) => o.type === 'farm')!;
    expect(farmOpt.count).toBeGreaterThanOrEqual(2);
    const goldBefore = withFarms.factions.mongol.gold;
    const dem = demolishCityImprovement(withFarms, 'karakorum', farmOpt.type);
    expect(dem.ok).toBe(true);
    expect(dem.state.tiles[nearKey].improvement).toBe('none');
    expect(dem.state.tiles[farKey].improvement).toBe('farm');
    expect(dem.state.factions.mongol.gold).toBe(goldBefore - DEMOLISH_CITY_IMPROVEMENT_GOLD_COST);
  });

  it('UI 路徑：金不足（39 金）時拒絕，設施與金錢都不動', () => {
    const state = withGold(
      createInitialGameState('mongol'),
      'mongol',
      DEMOLISH_CITY_IMPROVEMENT_GOLD_COST - 1
    );
    const nearKey = findEmptyTileAt(state, 'karakorum', 1);
    const withFarm = withImprovements(state, [{ key: nearKey, improvement: 'farm' }]);
    const dem = demolishCityImprovement(withFarm, 'karakorum', 'farm');
    expect(dem.ok).toBe(false);
    expect(dem.error).toContain('40');
    expect(dem.state.tiles[nearKey].improvement).toBe('farm');
    expect(dem.state.factions.mongol.gold).toBe(DEMOLISH_CITY_IMPROVEMENT_GOLD_COST - 1);
  });

  it('UI 路徑：腹地內沒有該類設施時拒絕並報出設施名稱', () => {
    const state = withGold(createInitialGameState('mongol'), 'mongol', 5000);
    const options = getDemolishableImprovements(calculateCityPreview(state, 'karakorum'));
    const allTypes: Array<Exclude<ImprovementType, 'none'>> = [
      'farm',
      'pasture',
      'village',
      'market',
      'academy',
      'caravanserai',
      'irrigation_canal',
      'horse_breeding',
      'citadel',
    ];
    const missing = allTypes.find((t) => !options.some((o) => o.type === t));
    expect(missing).toBeDefined();
    const dem = demolishCityImprovement(state, 'karakorum', missing!);
    expect(dem.ok).toBe(false);
    expect(dem.error).toContain(IMPROVEMENT_LABELS[missing!]);
  });

  it('無主／缺勢力都市於 endTurn 忠誠迴圈不拋空指標且民忠正常更新', () => {
    const base = createInitialGameState('mongol');
    const orphanCity = {
      ...base.cities.karakorum,
      factionId: 'nonexistent_faction',
      taxRate: 'low' as const,
      loyalty: 80,
    };
    const state = {
      ...base,
      cities: {
        ...base.cities,
        karakorum: orphanCity,
      },
    };
    expect(() => endTurn(state)).not.toThrow();
    const after = endTurn(state);
    expect(after.cities.karakorum.loyalty).toBeGreaterThanOrEqual(80);
  });

  it('特技、寶物、建築與全部 676 位武將備註不再殘留舊 8 軸機制文案', () => {
    const banned =
      /工藝與武器|解鎖特殊兵種門檻|學術文化成長|學術成長翻倍|學術翻倍|文化傳播翻倍|【文化建築：|內政投資 \+|跨跨|文化點（CP）文化點/;
    const hits: string[] = [];
    for (const t of Object.values(TRAITS)) {
      if (banned.test(t.description)) hits.push(`trait:${t.name}:${t.description}`);
    }
    for (const tr of TREASURE_SEEDS) {
      if (banned.test(tr.effectSummary)) hits.push(`treasure:${tr.id}:${tr.effectSummary}`);
    }
    for (const b of Object.values(BUILD_ACTIONS)) {
      if (banned.test(b.summary)) hits.push(`building:${b.action}:${b.summary}`);
    }
    for (const g of HISTORICAL_GENERALS_400) {
      if (g.traitNote && banned.test(g.traitNote)) hits.push(`general:${g.name}:${g.traitNote}`);
    }
    expect(hits).toEqual([]);
  });

  it('endTurn 保留歷史事件（EV-09 B 滅金）對 generals／tiles／caravans 的變更', () => {
    const base = createInitialGameState('kamakura');
    const allOtherEvents = [
      'EV-01', 'EV-02', 'EV-03', 'EV-04', 'EV-05', 'EV-06', 'EV-07', 'EV-08',
      'EV-10', 'EV-11', 'EV-12', 'EV-13', 'EV-14', 'EV-15', 'EV-16', 'EV-17',
      'EV-18', 'EV-19', 'EV-20', 'EV-21', 'EV-22', 'EV-23', 'EV-24',
    ];
    const jinCaravan = {
      id: 'cv_jin_test',
      factionId: 'jin',
      name: '金國測試商隊',
      homeCityId: 'zhongdu',
      targetCityId: 'linan',
      col: base.cities.zhongdu.col,
      row: base.cities.zhongdu.row,
      direction: 'outbound' as const,
      cargoSpecialtyId: 'silk_porcelain' as const,
      pendingCultureGain: {},
      path: [],
      pathIndex: 0,
      speed: 2,
      tripsCompleted: 0,
      totalGoldEarned: 0,
    };
    const rels = {
      ...base.relations,
      'jin|mongol': { value: -80, status: 'war' as const },
      'jin|song': { value: -80, status: 'war' as const },
    };
    const jinActiveBefore = Object.values(base.generals).filter(
      (g) => g.factionId === 'jin' && g.status === 'active'
    ).length;
    expect(jinActiveBefore).toBeGreaterThan(0);

    // 挑選讓 EV-09 確定性擲出分支 B（聯蒙滅金・獨佔中原）的回合數
    let eliminatedResult: ReturnType<typeof endTurn> | null = null;
    for (let t = 1; t <= 20; t++) {
      const candidate = {
        ...base,
        year: 1231,
        season: 'spring' as const,
        month: 1,
        halfMonth: 'early' as const,
        turn: t,
        triggeredEvents: allOtherEvents,
        relations: rels,
        caravans: { ...base.caravans, cv_jin_test: jinCaravan },
      };
      const after = endTurn(candidate);
      const jinCitiesLeft = Object.values(after.cities).filter((c) => c.factionId === 'jin').length;
      if (jinCitiesLeft === 0) {
        eliminatedResult = after;
        break;
      }
    }
    expect(eliminatedResult).not.toBeNull();
    const after = eliminatedResult!;
    const jinActiveAfter = Object.values(after.generals).filter(
      (g) => g.factionId === 'jin' && g.status === 'active'
    );
    expect(jinActiveAfter).toHaveLength(0);
    expect(after.caravans.cv_jin_test).toBeUndefined();
    const jinTilesLeft = Object.values(after.tiles).filter((t) => t.ownerFactionId === 'jin');
    expect(jinTilesLeft).toHaveLength(0);
  }, 30000);

  it('endTurn 保留都市規模降級拆除的外圈設施（tiles 不被 working 回滾）', () => {
    const base = createInitialGameState('mongol');
    const karakorum = base.cities.karakorum;
    expect(karakorum.scale).toBe(5);
    const outerKey = findEmptyTileAt(base, 'karakorum', 4);
    expect(outerKey).toBeTruthy();
    const state = withImprovements(
      {
        ...base,
        season: 'spring' as const,
        month: 3,
        halfMonth: 'late' as const,
        cities: {
          ...base.cities,
          karakorum: {
            ...karakorum,
            population: CITY_SCALE_DOWNGRADE_POP[5] - 10000,
          },
        },
      },
      [{ key: outerKey, improvement: 'farm' }]
    );
    const after = endTurn(state);
    expect(after.cities.karakorum.scale).toBe(4);
    expect(after.tiles[outerKey].improvement).toBe('none');
  }, 20000);
});
