import { describe, expect, it } from 'vitest';
import { getNeighbors, hexKey } from '../../utils/hex';
import {
  applyWanderingMigration,
  calculateSearchChance,
  createInitialGameState,
  endTurn,
  getSearchableGenerals,
  getSearchableWanderingGenerals,
  getSearchChanceBreakdown,
  isGeneralBusy,
  recruitWanderingGeneral,
  SEARCH_GENERAL_COST,
  searchGenerals,
} from '../gameEngine';

function mongolState() {
  return createInitialGameState('mongol');
}

function activeMongolAt(state: ReturnType<typeof createInitialGameState>, cityId: string) {
  // 尋訪執行武將須為閒置武將（開局工作隊帶隊武將已算忙碌，不可再指派）
  return Object.values(state.generals).find(
    (g) =>
      g.status === 'active' &&
      g.factionId === 'mongol' &&
      g.cityId === cityId &&
      !g.isRuler &&
      !isGeneralBusy(state, g.id),
  )!;
}

describe('尋訪武將 searchGenerals', () => {
  it('charges 80 gold and limits each city to once per season', () => {
    const state = mongolState();
    const goldBefore = state.factions.mongol.gold;
    const executor = activeMongolAt(state, 'karakorum');
    const first = searchGenerals(state, { cityId: 'karakorum', executorGeneralId: executor.id, seed: 1 });
    expect(first.ok).toBe(true);
    expect(first.state.factions.mongol.gold).toBe(goldBefore - SEARCH_GENERAL_COST);
    expect(first.state.cities.karakorum.searchedThisTurn).toBe(true);
    const second = searchGenerals(first.state, { cityId: 'karakorum', executorGeneralId: executor.id, seed: 1 });
    expect(second.ok).toBe(false);
    expect(second.error).toContain('已執行過尋訪');
    // A different city is unaffected by the first city's limit
    const otherExecutor = activeMongolAt(first.state, 'kerulen');
    const other = searchGenerals(first.state, { cityId: 'kerulen', executorGeneralId: otherExecutor.id, seed: 1 });
    expect(other.ok).toBe(true);
  });

  it('rejects searching without an executor general', () => {
    const state = mongolState();
    const goldBefore = state.factions.mongol.gold;
    // @ts-expect-error testing the no-executor guard at runtime
    const res = searchGenerals(state, { cityId: 'karakorum', seed: 1 });
    expect(res.ok).toBe(false);
    expect(res.error).toContain('須指派');
    expect(res.state.factions.mongol.gold).toBe(goldBefore);
  });

  it('rejects searching a non-player city without charging', () => {
    const state = mongolState();
    const goldBefore = state.factions.mongol.gold;
    const executor = activeMongolAt(state, 'karakorum');
    const res = searchGenerals(state, { cityId: 'linan', executorGeneralId: executor.id, seed: 1 });
    expect(res.ok).toBe(false);
    expect(res.state.factions.mongol.gold).toBe(goldBefore);
  });

  it('rejects searching with insufficient gold', () => {
    const state = mongolState();
    const poor = {
      ...state,
      factions: {
        ...state.factions,
        mongol: { ...state.factions.mongol, gold: 10 },
      },
    };
    const executor = activeMongolAt(poor, 'karakorum');
    const res = searchGenerals(poor, { cityId: 'karakorum', executorGeneralId: executor.id, seed: 1 });
    expect(res.ok).toBe(false);
    expect(res.error).toContain('資金不足');
  });

  it('rejects an executor who is not stationed in the search city', () => {
    const state = mongolState();
    const executor = activeMongolAt(state, 'kerulen');
    const res = searchGenerals(state, { cityId: 'karakorum', executorGeneralId: executor.id, seed: 1 });
    expect(res.ok).toBe(false);
    expect(res.error).toContain('駐紮於該城');
  });

  it('computes the search chance: base 35 + intellect/10*5 + ruler 5, capped at 70', () => {
    const state = mongolState();
    // Kerulen: no ruler, no executor, no academy yet -> base 35
    expect(calculateSearchChance(state, 'kerulen')).toBe(35);
    // Karakorum: ruler 鐵木真 stationed here -> 35 + 5
    expect(calculateSearchChance(state, 'karakorum')).toBe(40);
    const executor = activeMongolAt(state, 'karakorum');
    const expected = Math.min(
      70,
      35 + Math.floor(executor.intellect / 10) * 5 + 5,
    );
    expect(calculateSearchChance(state, 'karakorum', executor.id)).toBe(expected);
    expect(expected).toBeGreaterThan(40);
  });

  it('adds +10% when an academy stands within 2 hexes of the city', () => {
    const state = mongolState();
    const base = calculateSearchChance(state, 'kerulen');
    const city = state.cities.kerulen;
    const neighbor = getNeighbors(city.col, city.row, state.mapCols, state.mapRows)[0];
    const withAcademy = {
      ...state,
      tiles: {
        ...state.tiles,
        [hexKey(neighbor.col, neighbor.row)]: {
          ...state.tiles[hexKey(neighbor.col, neighbor.row)],
          improvement: 'academy' as const,
        },
      },
    };
    expect(calculateSearchChance(withAcademy, 'kerulen')).toBe(base + 10);
  });

  it('on success turns the found general wandering in the search city (stats untouched)', () => {
    const state = mongolState();
    const executor = activeMongolAt(state, 'karakorum');
    const before = Object.fromEntries(
      Object.values(state.generals).map((g) => [
        g.id,
        [g.leadership, g.combat, g.intellect, g.politics],
      ]),
    );
    const res = searchGenerals(state, {
      cityId: 'karakorum',
      executorGeneralId: executor.id,
      seed: 1,
    });
    expect(res.ok).toBe(true);
    expect(res.found).toBe(true);
    expect(res.general).toBeDefined();
    const found = res.state.generals[res.general!.id];
    expect(found.status).toBe('wandering');
    expect(found.factionId).toBeNull();
    expect(found.cityId).toBe('karakorum');
    expect([found.leadership, found.combat, found.intellect, found.politics]).toEqual(
      before[found.id],
    );
    // Search alone does not recruit: the general stays wandering until recruited
    const rec = recruitWanderingGeneral(res.state, found.id);
    expect(rec.ok).toBe(true);
    expect(rec.state.generals[found.id].status).toBe('active');
    expect(rec.state.generals[found.id].factionId).toBe('mongol');
  });

  it('on failure only deducts the fee and logs 一無所獲', () => {
    const state = mongolState();
    const goldBefore = state.factions.mongol.gold;
    const wanderingBefore = Object.values(state.generals).filter(
      (g) => g.status === 'wandering',
    ).length;
    // Seed 1585: first LCG roll ≈ 0.850, above even the capped 70% chance
    const executor = activeMongolAt(state, 'kerulen');
    const res = searchGenerals(state, { cityId: 'kerulen', executorGeneralId: executor.id, seed: 1585 });
    expect(res.ok).toBe(true);
    expect(res.found).toBe(false);
    expect(res.general).toBeUndefined();
    expect(res.state.factions.mongol.gold).toBe(goldBefore - SEARCH_GENERAL_COST);
    expect(
      Object.values(res.state.generals).filter((g) => g.status === 'wandering').length,
    ).toBe(wanderingBefore);
    expect(res.state.logs[0].text).toContain('一無所獲');
  });

  it('search pool excludes father-linked children and underage generals until adulthood', () => {
    const state = mongolState();
    const pool = getSearchableGenerals(state);
    const names = pool.map((g) => g.name);
    expect(names).toContain('完顏仲德'); // 21 歲，1206 年已成年
    expect(names).not.toContain('陳守度'); // 12 歲，未成年不可被尋訪出來
    expect(names).not.toContain('楊妙真'); // 13 歲，未成年不可被尋訪出來
    expect(names).not.toContain('完顏陳和尚'); // 14 歲，1206 年尚未滿 15 歲
    expect(names).not.toContain('拖雷'); // has fatherId: scripted father-son debut
    expect(pool.every((g) => g.status === 'unborn' && !g.fatherId && !g.isRuler)).toBe(true);
    expect(pool.every((g) => state.year - g.birthYear >= 15)).toBe(true);
    // v10：池由 1 位增至 11 位（新增 10 位穆瓦希德／馬里在野成年無父子連結者）
    expect(pool.length).toBe(11);
    for (const name of [
      '阿卜杜·瓦希德一世', '阿卜杜拉·阿迪勒', '伊德里斯一世·馬蒙', '阿卜杜·拉·巴亞西',
      '扎揚·伊本·馬爾達尼什', '巴拉·法塞凱', '法科利·科羅馬',
      '蒂拉馬坎·特拉奧雷', '曼丁·博里', '娜娜·特里班',
    ]) {
      expect(names).toContain(name);
    }

    // 推進至 1207 年，滿 15 歲者解鎖進入可尋訪池
    const nextYearPool = getSearchableGenerals({ ...state, year: 1207 });
    const nextNames = nextYearPool.map((g) => g.name);
    expect(nextNames).toContain('完顏陳和尚');
    expect(nextNames).toContain('李治');
    expect(nextNames).not.toContain('陳守度'); // 1207 年僅 13 歲
    expect(nextYearPool.every((g) => 1207 - g.birthYear >= 15)).toBe(true);
  });

  it('errors without charging when no hidden talent remains', () => {
    const state = mongolState();
    const poolIds = new Set(getSearchableGenerals(state).map((g) => g.id));
    const drained = {
      ...state,
      generals: Object.fromEntries(
        Object.entries(state.generals).map(([id, g]) =>
          poolIds.has(id) || (g.status === 'wandering' && g.cityId !== 'karakorum')
            ? [id, { ...g, status: 'active' as const }]
            : [id, g],
        ),
      ),
      treasures: Object.fromEntries(
        Object.entries(state.treasures).map(([id, t]) => [
          id,
          t.ownerGeneralId === null ? { ...t, ownerGeneralId: 'genghis' } : t,
        ]),
      ),
    };
    const goldBefore = drained.factions.mongol.gold;
    const executor = activeMongolAt(drained, 'karakorum');
    const res = searchGenerals(drained, { cityId: 'karakorum', executorGeneralId: executor.id, seed: 1 });
    expect(res.ok).toBe(false);
    expect(res.error).toContain('已無可尋訪');
    expect(res.state.factions.mongol.gold).toBe(goldBefore);
  });

  it('does not change any active general’s stats', () => {
    const state = mongolState();
    const before = Object.fromEntries(
      Object.values(state.generals)
        .filter((g) => g.status === 'active')
        .map((g) => [g.id, [g.leadership, g.combat, g.intellect, g.politics]]),
    );
    const executor = activeMongolAt(state, 'karakorum');
    const res = searchGenerals(state, { cityId: 'karakorum', executorGeneralId: executor.id, seed: 1 });
    expect(res.ok).toBe(true);
    for (const [id, stats] of Object.entries(before)) {
      const g = res.state.generals[id];
      expect([g.leadership, g.combat, g.intellect, g.politics]).toEqual(stats);
    }
  });

  it('resets the per-city search limit after endTurn', () => {
    const state = mongolState();
    const executor = activeMongolAt(state, 'karakorum');
    const first = searchGenerals(state, { cityId: 'karakorum', executorGeneralId: executor.id, seed: 1 });
    expect(first.ok).toBe(true);
    let after = first.state;
    // 推進 6 個半月回合至換季（每城每季限 1 次尋訪）
    for (let i = 0; i < 6; i++) after = endTurn(after);
    expect(after.cities.karakorum.searchedThisTurn).toBe(false);
    const again = searchGenerals(after, { cityId: 'karakorum', executorGeneralId: executor.id, seed: 1 });
    expect(again.ok).toBe(true);
  }, 20000); // 僅測試逾時放寬（本測試跑 1 次 endTurn，13 勢力 AI）：Phase 3B-13 後現役武將 159→193，單機跑測超過預設 5 秒，非邏輯放寬
});

describe('在野武將流動 applyWanderingMigration', () => {
  it('is deterministic for the same seed', () => {
    const state = mongolState();
    const a = applyWanderingMigration(state, 42);
    const b = applyWanderingMigration(state, 42);
    const wanderingIds = Object.values(state.generals)
      .filter((g) => g.status === 'wandering')
      .map((g) => g.id);
    for (const id of wanderingIds) {
      expect(a.generals[id].cityId).toBe(b.generals[id].cityId);
    }
  });

  it('moves wandering generals only to real cities and logs one summary line', () => {
    const state = mongolState();
    const moved = applyWanderingMigration(state, 7);
    const wandering = Object.values(moved.generals).filter((g) => g.status === 'wandering');
    for (const g of wandering) {
      expect(moved.cities[g.cityId]).toBeDefined();
    }
    const changed = Object.values(state.generals).filter(
      (g) => g.status === 'wandering' && moved.generals[g.id].cityId !== g.cityId,
    );
    expect(changed.length).toBeGreaterThan(0);
    if (changed.length > 0) {
      expect(moved.logs[0].text).toContain('在野武將流動');
    }
  });

  it('never moves rulers (isRuler or role ruler)', () => {
    const state = mongolState();
    for (const seed of [1, 7, 42, 99, 1234]) {
      const moved = applyWanderingMigration(state, seed);
      for (const g of Object.values(state.generals)) {
        if (g.status === 'wandering' && (g.isRuler || g.role === 'ruler')) {
          expect(moved.generals[g.id].cityId).toBe(g.cityId);
        }
      }
    }
    // Sanity: the initial roster does have wandering rulers (e.g. 塔陽汗、脫斡鄰勒汗)
    const wanderingRulers = Object.values(state.generals).filter(
      (g) => g.status === 'wandering' && (g.isRuler || g.role === 'ruler'),
    );
    expect(wanderingRulers.length).toBeGreaterThan(0);
  });

  it('never moves active, unborn, or deceased generals', () => {
    const state = mongolState();
    const moved = applyWanderingMigration(state, 7);
    for (const g of Object.values(state.generals)) {
      if (g.status !== 'wandering') {
        expect(moved.generals[g.id].cityId).toBe(g.cityId);
        expect(moved.generals[g.id].status).toBe(g.status);
      }
    }
  });

  it('keeps moved generals factionless and wandering', () => {
    const state = mongolState();
    const moved = applyWanderingMigration(state, 7);
    for (const g of Object.values(moved.generals)) {
      if (g.status === 'wandering') {
        expect(g.factionId).toBeNull();
      }
    }
  });

  it('runs inside endTurn: wandering generals stay in real cities after a season', () => {
    const state = mongolState();
    const after = endTurn(state);
    for (const g of Object.values(after.generals)) {
      if (g.status === 'wandering') {
        expect(after.cities[g.cityId]).toBeDefined();
      }
    }
  });
});

describe('尋訪成功率明細 getSearchChanceBreakdown（UI 共用）', () => {
  it('no executor: base 35, no bonuses; karakorum ruler adds 5', () => {
    const state = mongolState();
    const kerulen = getSearchChanceBreakdown(state, 'kerulen');
    expect(kerulen).toEqual({
      base: 35,
      executorIntellect: 0,
      intellectBonus: 0,
      academyBonus: 0,
      rulerBonus: 0,
      total: 35,
    });
    const karakorum = getSearchChanceBreakdown(state, 'karakorum');
    expect(karakorum.rulerBonus).toBe(5);
    expect(karakorum.total).toBe(40);
  });

  it('executor intellect bonus matches calculateSearchChance and caps at 70', () => {
    const state = mongolState();
    const executor = activeMongolAt(state, 'karakorum');
    const breakdown = getSearchChanceBreakdown(state, 'karakorum', executor.id);
    expect(breakdown.executorIntellect).toBe(executor.intellect);
    expect(breakdown.intellectBonus).toBe(Math.floor(executor.intellect / 10) * 5);
    expect(breakdown.total).toBe(calculateSearchChance(state, 'karakorum', executor.id));
    expect(breakdown.total).toBeLessThanOrEqual(70);
  });

  it('academy within 2 hexes adds exactly 10 to the breakdown', () => {
    const state = mongolState();
    const city = state.cities.kerulen;
    const neighbor = getNeighbors(city.col, city.row, state.mapCols, state.mapRows)[0];
    const withAcademy = {
      ...state,
      tiles: {
        ...state.tiles,
        [hexKey(neighbor.col, neighbor.row)]: {
          ...state.tiles[hexKey(neighbor.col, neighbor.row)],
          improvement: 'academy' as const,
        },
      },
    };
    const breakdown = getSearchChanceBreakdown(withAcademy, 'kerulen');
    expect(breakdown.academyBonus).toBe(10);
    expect(breakdown.total).toBe(45);
  });

  it('unknown city returns total 0', () => {
    const state = mongolState();
    expect(getSearchChanceBreakdown(state, 'no-such-city').total).toBe(0);
  });

  it('M7 聲望：高於 50 每 +10 點 +2%，上限 +10%；50 以下不加', () => {
    const state = mongolState();
    const withPrestige = (prestige: number) => ({
      ...state,
      factions: { ...state.factions, mongol: { ...state.factions.mongol, prestige } },
    });
    // kerulen、無執行武將：基準 35，其餘加成皆為 0，只剩聲望差
    expect(getSearchChanceBreakdown(withPrestige(50), 'kerulen').total).toBe(35);
    expect(getSearchChanceBreakdown(withPrestige(55), 'kerulen').total).toBe(35);
    expect(getSearchChanceBreakdown(withPrestige(60), 'kerulen').total).toBe(37);
    expect(getSearchChanceBreakdown(withPrestige(90), 'kerulen').total).toBe(43);
    expect(getSearchChanceBreakdown(withPrestige(100), 'kerulen').total).toBe(45);
    expect(getSearchChanceBreakdown(withPrestige(40), 'kerulen').total).toBe(35);
  });
});

describe('方案 A：隱藏人才池保留與延攬他城在野賢士', () => {
  it('跨年春季結算後，無父連結且無固定勢力歸屬的剛成年歷史人才留在 unborn 尋訪池', () => {
    let state = {
      ...mongolState(),
      year: 1206,
      month: 12,
      halfMonth: 'late' as const,
      season: 'winter' as const,
    };
    const freeUnborn = Object.values(state.generals).filter(
      (g) => g.status === 'unborn' && !g.fatherId && !g.factionId && !g.isRuler && g.birthYear === 1192
    );
    expect(freeUnborn.length).toBeGreaterThan(0);

    const after = endTurn(state);
    expect(after.year).toBe(1207);
    const afterPoolIds = new Set(getSearchableGenerals(after).map((g) => g.id));
    for (const g of freeUnborn) {
      expect(after.generals[g.id].status).toBe('unborn');
      expect(afterPoolIds.has(g.id)).toBe(true);
    }
  }, 20000);

  it('隱藏人才池已空時，searchGenerals 可延攬流落他城的成年在野武將前來本城', () => {
    const state = mongolState();
    const hiddenIds = new Set(getSearchableGenerals(state).map((g) => g.id));
    const drained = {
      ...state,
      generals: Object.fromEntries(
        Object.entries(state.generals).map(([id, g]) =>
          hiddenIds.has(id) ? [id, { ...g, status: 'active' as const }] : [id, g],
        ),
      ),
    };
    expect(getSearchableGenerals(drained)).toHaveLength(0);
    const remoteWandering = getSearchableWanderingGenerals(drained, 'karakorum');
    expect(remoteWandering.length).toBeGreaterThan(0);

    const executor = activeMongolAt(drained, 'karakorum');
    const res = searchGenerals(drained, {
      cityId: 'karakorum',
      executorGeneralId: executor.id,
      seed: 1,
    });
    expect(res.ok).toBe(true);
    expect(res.found).toBe(true);
    expect(res.general).toBeDefined();
    expect(res.state.generals[res.general!.id].status).toBe('wandering');
    expect(res.state.generals[res.general!.id].cityId).toBe('karakorum');
    expect(res.state.generals[res.general!.id].foundThisSeason).toBe(true);
    expect(res.state.logs[0].text).toContain('延攬到流落他地的在野賢士');
  });
});
