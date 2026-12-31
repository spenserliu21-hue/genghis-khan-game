import { describe, expect, it } from 'vitest';
import {
  calcDivisionEquipmentCost,
  calcTransportShipsNeeded,
  detectArmySynergies,
  formArmyCorps,
  getArmyStrategistCp,
  getDivisionMaxSoldiers,
  previewArmyFormation,
  processArmyCorpsTurnMaintenance,
  tryFormAiArmyCorps,
} from '../engine/armyCorps';
import {
  createInitialGameState,
  endTurn,
  enterFriendlyCity,
  findIdleGeneralsAtCity,
  getGeneralDuty,
  isGeneralBusy,
} from '../engine/gameEngine';
import { ensureCityWarehouse } from '../engine/militaryLogistics';
import { CULTURE_NODE_ORDER } from '../data/cultureTree';
import { getReachableHexes, hexKey } from '../utils/hex';
import type { GameState } from '../types/game';

function richMongolWithStock(): GameState {
  const base = createInitialGameState('mongol', 'style_a');
  const k = base.cities.karakorum;
  return {
    ...base,
    factions: {
      ...base.factions,
      mongol: {
        ...base.factions.mongol,
        gold: 50000,
        food: 50000,
        unlockedCultureNodes: [...CULTURE_NODE_ORDER],
      },
    },
    cities: {
      ...base.cities,
      karakorum: {
        ...k,
        cultureLevels: {
          ...k.cultureLevels,
          pasture: 85,
          weapons: 85,
          tactics: 85,
          architecture: 85,
          craft: 85,
          agriculture: 85,
        },
        warehouse: {
          soldiers: 30000,
          horses: 30000,
          elephants: 500,
          bows: 30000,
          siegeEngines: 100,
          warships: 200,
          specialties: {},
        },
      },
    },
  };
}

describe('Phase W2 — 「一軍六部」軍團編制、隨軍軍師 CP、木桶行軍與水陸渡海', () => {
  it('1. 彈性編組（1主帥可出征、禁無名副官與重複指派、扣除倉庫兵力與軍備）', () => {
    const s = richMongolWithStock();
    const idles = findIdleGeneralsAtCity(s, 'karakorum');
    expect(idles.length).toBeGreaterThanOrEqual(4);

    // 嚴禁無名主帥
    expect(
      previewArmyFormation(s, {
        cityId: 'karakorum',
        commander: { generalId: '', unitType: 'mongol_light_cav', soldiers: 1000 },
        divisions: [],
      }).allowed
    ).toBe(false);

    // 嚴禁同一武將重複編入兩槽
    expect(
      previewArmyFormation(s, {
        cityId: 'karakorum',
        commander: { generalId: idles[0].id, unitType: 'mongol_light_cav', soldiers: 1000 },
        divisions: [
          { slot: 'vanguard', generalId: idles[0].id, unitType: 'chinese_heavy_inf', soldiers: 1000 },
        ],
      }).allowed
    ).toBe(false);

    // 1 主帥單獨出征
    const solo = formArmyCorps(s, {
      cityId: 'karakorum',
      commander: { generalId: idles[0].id, unitType: 'mongol_light_cav', soldiers: 1500 },
      divisions: [],
    });
    expect(solo.ok).toBe(true);
    const soloUnit = solo.state.units[solo.unitId!]!;
    expect(soloUnit.strength).toBe(1500);
    expect(ensureCityWarehouse(solo.state.cities.karakorum).soldiers).toBe(28500);
    expect(ensureCityWarehouse(solo.state.cities.karakorum).horses).toBe(28500);

    // 滿編（1主帥＋1軍師＋多部曲）並驗證軍備換算
    const eqBowCav = calcDivisionEquipmentCost('mongol_horse_archer', 2000);
    expect(eqBowCav.horses).toBe(2000);
    expect(eqBowCav.bows).toBe(2000);
    expect(calcDivisionEquipmentCost('indian_war_elephant', 1000).elephants).toBe(100);
    expect(calcDivisionEquipmentCost('siege_trebuchet', 1000).siegeEngines).toBe(8);
    expect(calcDivisionEquipmentCost('warship', 1000).warships).toBe(10);

    const maxCmd = getDivisionMaxSoldiers(s, idles[0].id, true);
    const maxSub = getDivisionMaxSoldiers(s, idles[0].id, false);
    expect(maxCmd).toBeGreaterThanOrEqual(maxSub);
    expect(maxCmd).toBeLessThanOrEqual(5500);
  });

  it('2. 木桶效應移動力：純騎兵軍團 AP 6 vs 混編投石車軍團 AP 3', () => {
    const s = richMongolWithStock();
    const idles = findIdleGeneralsAtCity(s, 'karakorum');

    const cavOnly = formArmyCorps(s, {
      cityId: 'karakorum',
      commander: { generalId: idles[0].id, unitType: 'mongol_light_cav', soldiers: 1000 },
      divisions: [
        { slot: 'vanguard', generalId: idles[1].id, unitType: 'mongol_horse_archer', soldiers: 1000 },
      ],
    });
    expect(cavOnly.ok).toBe(true);

    const withSiege = formArmyCorps(s, {
      cityId: 'karakorum',
      commander: { generalId: idles[0].id, unitType: 'mongol_light_cav', soldiers: 1000 },
      divisions: [
        { slot: 'rear', generalId: idles[1].id, unitType: 'siege_trebuchet', soldiers: 1000 },
      ],
    });
    expect(withSiege.ok).toBe(true);
    expect(withSiege.state.units[withSiege.unitId!]!.maxAp).toBeLessThan(
      cavOnly.state.units[cavOnly.unitId!]!.maxAp
    );
    expect(withSiege.state.units[withSiege.unitId!]!.armyCorps!.bottleneckUnitType).toBe('siege_trebuchet');
  });

  it('3. 隨軍軍師 CP 上限／奇謀解鎖與武將羈絆（父子／一門／歷史四傑）', () => {
    const s = richMongolWithStock();
    const noStrat = getArmyStrategistCp(s, null);
    expect(noStrat.cpMax).toBe(3);
    expect(noStrat.cpRegen).toBe(1);

    const highIntGen = Object.values(s.generals)
      .filter((g) => g.factionId === 'mongol' && g.status === 'active')
      .sort((a, b) => b.intellect - a.intellect)[0]!;
    const withStrat = getArmyStrategistCp(s, highIntGen.id);
    expect(withStrat.cpMax).toBeGreaterThanOrEqual(7);
    expect(withStrat.unlockedTactics).toContain('火攻焚林');

    // 蒙古四傑歷史羈絆
    const muqali = Object.values(s.generals).find((g) => g.name === '木華黎');
    const boorchu = Object.values(s.generals).find((g) => g.name === '博爾朮');
    if (muqali && boorchu) {
      const syns = detectArmySynergies(s, [muqali.id, boorchu.id]);
      expect(syns.some((x) => x.kind === 'historical' && x.label === '蒙古四傑')).toBe(true);
    }

    // 父子羈絆
    const genWithFather = Object.values(s.generals).find(
      (g) => g.fatherId && s.generals[g.fatherId]
    );
    if (genWithFather) {
      const syns = detectArmySynergies(s, [genWithFather.id, genWithFather.fatherId!]);
      expect(syns.some((x) => x.kind === 'family')).toBe(true);
    }
  });

  it('4. 水陸渡海與颱風季風險：配運兵船可跨海洋移動，7–9 月海洋航行觸發風險維護', () => {
    const base = createInitialGameState('song', 'style_a');
    const linan = base.cities.linan;
    const s: GameState = {
      ...base,
      month: 8,
      halfMonth: 'early',
      season: 'autumn',
      factions: {
        ...base.factions,
        song: { ...base.factions.song, gold: 50000, food: 50000 },
      },
      cities: {
        ...base.cities,
        linan: {
          ...linan,
          cultureLevels: { ...linan.cultureLevels, agriculture: 80, weapons: 80, craft: 80 },
          warehouse: {
            soldiers: 10000,
            horses: 5000,
            elephants: 0,
            bows: 5000,
            siegeEngines: 20,
            warships: 100,
            specialties: {},
          },
        },
      },
    };
    const idles = findIdleGeneralsAtCity(s, 'linan');
    expect(idles.length).toBeGreaterThanOrEqual(1);
    const shipsNeed = calcTransportShipsNeeded([{ unitType: 'chinese_heavy_inf', soldiers: 1000 }]);
    expect(shipsNeed).toBe(5);

    const res = formArmyCorps(s, {
      cityId: 'linan',
      commander: { generalId: idles[0].id, unitType: 'chinese_heavy_inf', soldiers: 1000 },
      divisions: [],
      equipTransportShips: true,
    });
    expect(res.ok).toBe(true);
    const corps = res.state.units[res.unitId!]!;
    expect(corps.canCrossOcean).toBe(true);

    // 確認在鄰接 ocean 的格位上可踏入海洋
    const oceanTile = Object.values(res.state.tiles).find((t) => t.terrain === 'ocean')!;
    const seaUnit = { ...corps, col: oceanTile.col, row: oceanTile.row };
    const reach = getReachableHexes(res.state, seaUnit);
    expect(reach.has(hexKey(oceanTile.col, oceanTile.row))).toBe(true);

    // 海洋格颱風維護可正常運作並標記 isSeaTransporting
    const onSea: GameState = {
      ...res.state,
      units: { ...res.state.units, [corps.id]: seaUnit },
    };
    const maintained = processArmyCorpsTurnMaintenance(onSea, 1);
    expect(maintained.units[corps.id].isSeaTransporting).toBe(true);
  });

  it('5. 軍團鎖定全體成員、進城歸還全數武將與兵力軍備，以及 AI 軍團組建', () => {
    const s = richMongolWithStock();
    const idles = findIdleGeneralsAtCity(s, 'karakorum');
    const cmd = idles[0];
    const strat = idles[1];
    const van = idles[2];

    const formed = formArmyCorps(s, {
      cityId: 'karakorum',
      commander: { generalId: cmd.id, unitType: 'mongol_light_cav', soldiers: 2000 },
      strategistId: strat.id,
      divisions: [{ slot: 'vanguard', generalId: van.id, unitType: 'chinese_heavy_inf', soldiers: 1500 }],
    });
    expect(formed.ok).toBe(true);
    const cid = formed.unitId!;

    // 全體成員皆標記為忙碌帶隊
    expect(isGeneralBusy(formed.state, cmd.id)).toBe(true);
    expect(isGeneralBusy(formed.state, strat.id)).toBe(true);
    expect(isGeneralBusy(formed.state, van.id)).toBe(true);
    expect(getGeneralDuty(formed.state, strat.id)).toBe('leader');

    // 進城歸庫
    const entered = enterFriendlyCity(formed.state, cid, 'karakorum');
    expect(entered.ok).toBe(true);
    expect(entered.state.units[cid]).toBeUndefined();
    expect(isGeneralBusy(entered.state, cmd.id)).toBe(false);
    expect(isGeneralBusy(entered.state, strat.id)).toBe(false);
    expect(isGeneralBusy(entered.state, van.id)).toBe(false);
    expect(ensureCityWarehouse(entered.state.cities.karakorum).soldiers).toBe(30000);
    expect(ensureCityWarehouse(entered.state.cities.karakorum).horses).toBe(30000);

    // 經 endTurn 不崩潰
    expect(() => endTurn(formed.state)).not.toThrow();

    // AI 軍團組建
    const aiState = tryFormAiArmyCorps(s, 'mongol', 'karakorum');
    const aiCorps = Object.values(aiState.units).find((u) => Boolean(u.armyCorps));
    expect(aiCorps).toBeDefined();
    expect(aiCorps!.armyCorps!.divisions.length).toBeGreaterThanOrEqual(2);
  });
});
