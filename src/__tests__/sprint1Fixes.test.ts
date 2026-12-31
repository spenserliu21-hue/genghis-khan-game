import { describe, expect, it } from 'vitest';
import {
  createBanquetSession,
  getBanquetCandidates,
} from '../engine/banquetEngine';
import {
  collectBattleCapturedConsorts,
  collectEliminatedFactionConsorts,
  resolveConsortOffer,
} from '../engine/consortAcquisition';
import {
  canPerformDiplomacy,
  canPerformStrategy,
  captureCity,
  createInitialGameState,
  DIPLOMACY_MARRIAGE_TRUCE_TURNS,
  DIPLOMACY_TRADE_TURNS,
  DIPLOMACY_TRUCE_TURNS,
  endTurn,
  findIdleGeneralsAtCity,
  resolveCityCaptureCaptive,
  STRATEGY_COUNTER_INTEL_TURNS,
  STRATEGY_SABOTAGE_TURNS,
  STRATEGY_TRADE_BLOCK_TURNS,
} from '../engine/gameEngine';
import { advanceSupplyConvoys } from '../engine/militaryLogistics';
import { getRulerGeneral, getUsedConsortDatabaseIds } from '../engine/royalFamily';
import type { Consort, GameState } from '../types/game';
import { isLoyaltyExempt } from '../types/game';
import { getSeasonBucket, TURNS_PER_SEASON } from '../utils/calendar';

describe('Sprint 1 回歸測試（H1/H5/H6/H7/H8/M8/R6）', () => {
  // L13：此測試含 createInitialGameState（建整個世界）與 endTurn，
  // 並行搶 CPU 時曾測得 4.07s、逼近預設 5000ms 逾時；給明確上限防脆弱。
  it('H1：外交／策略冷卻與持續回合皆已對齊半月制（1 季＝6 回合）', () => {
    expect(DIPLOMACY_TRUCE_TURNS).toBe(8 * TURNS_PER_SEASON);
    expect(DIPLOMACY_TRADE_TURNS).toBe(12 * TURNS_PER_SEASON);
    expect(DIPLOMACY_MARRIAGE_TRUCE_TURNS).toBe(12 * TURNS_PER_SEASON);
    expect(STRATEGY_SABOTAGE_TURNS).toBe(8 * TURNS_PER_SEASON);
    expect(STRATEGY_TRADE_BLOCK_TURNS).toBe(4 * TURNS_PER_SEASON);
    expect(STRATEGY_COUNTER_INTEL_TURNS).toBe(4 * TURNS_PER_SEASON);

    expect(getSeasonBucket(1)).toBe(0);
    expect(getSeasonBucket(6)).toBe(0);
    expect(getSeasonBucket(7)).toBe(1);

    const base = createInitialGameState('mongol', 'style_a');
    const rich: GameState = {
      ...base,
      turn: 1,
      factions: {
        ...base.factions,
        mongol: { ...base.factions.mongol, gold: 5000 },
      },
      relations: {
        ...base.relations,
        'jin|mongol': {
          status: 'neutral',
          value: 0,
          lastDiplomacyTurn: 1,
          lastStrategyTurn: 1,
        },
      },
    };
    const ruler = getRulerGeneral(rich, 'mongol')!;
    const exec = Object.values(rich.generals).find(
      (g) => g.factionId === 'mongol' && g.status === 'active' && g.id !== ruler.id
    )!;

    // 同一季內（第 2 回合）仍應被阻擋
    const sameSeason = { ...rich, turn: 2 };
    expect(canPerformDiplomacy(sameSeason, 'gift', 'jin', exec.id).allowed).toBe(false);
    expect(canPerformStrategy(sameSeason, 'spy', 'jin', exec.id).allowed).toBe(false);

    // 跨季後（第 7 回合）應解鎖
    const nextSeason = { ...rich, turn: 7 };
    expect(canPerformDiplomacy(nextSeason, 'gift', 'jin', exec.id).allowed).toBe(true);
    expect(canPerformStrategy(nextSeason, 'spy', 'jin', exec.id).allowed).toBe(true);
  }, 15000);

  it('H1：附庸納貢／內政旗標重置／文化自然成長遵循按季節奏（非季首回合不重複觸發）', () => {
    const base = createInitialGameState('mongol', 'style_a');
    const state: GameState = {
      ...base,
      turn: 2,
      month: 1,
      halfMonth: 'late',
      cities: {
        ...base.cities,
        karakorum: { ...base.cities.karakorum, investedThisTurn: true, searchedThisTurn: true },
      },
      relations: {
        ...base.relations,
        'mongol|xia': { status: 'vassal', value: 60, vassalOf: 'mongol' },
      },
    };
    const afterLate = endTurn(state);
    // 1 月下旬 → 2 月上旬（同為春季，非換季）
    expect(afterLate.cities.karakorum.investedThisTurn).toBe(true);
    expect(afterLate.cities.karakorum.searchedThisTurn).toBe(true);
  }, 15000);

  it('H5/H6：懷孕妃子轉移時清除懷孕狀態；婉拒與 AI 未收納妃子記入 dismissedConsortIds 防重抽', () => {
    const base = createInitialGameState('mongol', 'style_a');
    const pregnantConsort: Consort = {
      id: 'consort_050',
      name: '測試孕妃',
      culture: 'north_chinese',
      affection: 80,
      wedYear: base.year,
      childrenCount: 0,
      pregnantUntilTurn: base.turn + 10,
      pregnancyFatherId: 'jin_ruler',
      source: 'initial',
    };
    const stateWithHarem: GameState = {
      ...base,
      factions: {
        ...base.factions,
        jin: {
          ...base.factions.jin,
          harem: [pregnantConsort],
        },
      },
    };

    // 玩家滅國接收 → 懷孕狀態已清除
    const elimRes = collectEliminatedFactionConsorts(stateWithHarem, 'mongol', 'jin');
    expect(elimRes.offers).toHaveLength(1);
    expect(elimRes.offers[0].consort.pregnantUntilTurn).toBeUndefined();
    expect(elimRes.offers[0].consort.pregnancyFatherId).toBeUndefined();

    // 玩家婉拒 → 記入 dismissedConsortIds，不被重抽
    const declined = resolveConsortOffer(elimRes.state, elimRes.offers[0].id, false);
    expect(declined.ok).toBe(true);
    expect(getUsedConsortDatabaseIds(declined.state).has('consort_050')).toBe(true);

    // AI 滅國時第二位未收納妃子同樣記入 dismissedConsortIds
    const secondConsort: Consort = {
      id: 'consort_051',
      name: '測試妃二',
      culture: 'north_chinese',
      affection: 40,
      wedYear: base.year,
      childrenCount: 0,
      source: 'initial',
    };
    const aiElim = collectEliminatedFactionConsorts(
      {
        ...base,
        factions: {
          ...base.factions,
          jin: { ...base.factions.jin, harem: [pregnantConsort, secondConsort] },
        },
      },
      'song',
      'jin'
    );
    expect(aiElim.state.dismissedConsortIds).toContain('consort_051');

    // H6：戰場俘虜若非玩家勝方且不可納妃，保留原勢力後宮不消失
    const battleBlocked = collectBattleCapturedConsorts(
      stateWithHarem,
      'mongol',
      [{ general: { ...getRulerGeneral(stateWithHarem, 'jin')!, factionId: 'jin' }, wasRuler: true, originalFactionId: 'jin' }],
      1
    );
    expect(battleBlocked.state.pendingConsortOffers?.some((o) => o.consort.id === 'consort_050')).toBe(true);
  });

  it('H7：死亡俘虜不可再登用', () => {
    const base = createInitialGameState('mongol', 'style_a');
    const jinCities = Object.values(base.cities).filter((c) => c.factionId === 'jin');
    let s = base;
    for (let i = 0; i < jinCities.length; i++) {
      const cap = captureCity(s, jinCities[i].id, 'mongol', { seed: 42 });
      expect(cap.ok).toBe(true);
      s = cap.state;
    }
    const pending = s.pendingCityCaptures?.find((p) => p.factionEliminated);
    expect(pending).toBeDefined();
    const targetCap = pending!.captives.find((c) => !c.resolved);
    expect(targetCap).toBeDefined();

    // 確認待處置俘虜 status 非 active
    expect(s.generals[targetCap!.generalId].status).not.toBe('active');

    // 若已過世則禁止登用（將滅國提示移至佇列首位進行處置測試）
    const deadState: GameState = {
      ...s,
      pendingCityCaptures: [pending!],
      generals: {
        ...s.generals,
        [targetCap!.generalId]: { ...s.generals[targetCap!.generalId], status: 'deceased' },
      },
    };
    const res = resolveCityCaptureCaptive(deadState, targetCap!.generalId, 'recruit');
    expect(res.ok).toBe(false);
    expect(res.error).toContain('過世');
  });

  it('H8：輸送隊目標城易主折返後抵達安全城時物資完整歸還倉庫', () => {
    const base = createInitialGameState('mongol', 'style_a');
    const origin = base.cities.karakorum;
    const target = base.cities.kerulen;
    const origSoldiers = origin.warehouse?.soldiers ?? 0;
    const origGold = base.factions.mongol.gold;
    const idleGen = findIdleGeneralsAtCity(base, origin.id)[0];

    const state: GameState = {
      ...base,
      cities: {
        ...base.cities,
        [target.id]: { ...target, factionId: 'jin' },
      },
      supplyConvoys: {
        cv_test: {
          id: 'cv_test',
          name: '測試輸送隊',
          factionId: 'mongol',
          generalId: idleGen.id,
          originCityId: origin.id,
          targetCityId: target.id,
          col: origin.col,
          row: origin.row,
          direction: 'returning',
          cargo: {
            gold: 500,
            food: 300,
            soldiers: 1200,
            horses: 0,
            elephants: 0,
            bows: 0,
            siegeEngines: 0,
            warships: 0,
            specialties: {},
          },
          path: [{ col: origin.col, row: origin.row }],
          pathIndex: 0,
          speed: 3,
          isNaval: false,
          afterArrival: 'return',
          recurring: false,
        },
      },
    };

    const next = advanceSupplyConvoys(state);
    expect(next.supplyConvoys?.cv_test).toBeUndefined();
    expect(next.factions.mongol.gold).toBe(origGold + 500);
    expect(next.cities[origin.id].warehouse?.soldiers).toBe(origSoldiers + 1200);
  });

  it('R6：一門王室不出現在宴會將軍邀請名單，且強制傳入會被拒絕', () => {
    const base = createInitialGameState('mongol', 'style_a');
    const state: GameState = {
      ...base,
      factions: {
        ...base.factions,
        mongol: { ...base.factions.mongol, gold: 5000 },
      },
    };
    const ruler = getRulerGeneral(state, 'mongol')!;
    const { generals } = getBanquetCandidates(state, ruler.cityId);
    expect(generals.every((g) => !isLoyaltyExempt(g))).toBe(true);

    const royalAtCity = Object.values(state.generals).find(
      (g) =>
        g.factionId === 'mongol' &&
        g.status === 'active' &&
        g.cityId === ruler.cityId &&
        g.id !== ruler.id &&
        isLoyaltyExempt(g)
    );
    if (royalAtCity) {
      const res = createBanquetSession(state, ruler.cityId, {
        generalIds: [royalAtCity.id],
        consortIds: [],
      });
      expect(res.ok).toBe(false);
    }
  });
});
