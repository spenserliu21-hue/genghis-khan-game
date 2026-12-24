import { describe, expect, it } from 'vitest';
import {
  calculateCityPreview,
  createInitialGameState,
  endTurn,
  fastForwardTurns,
  getSearchableTreasures,
  runAiAnnualTalentDiscovery,
  SEARCH_TREASURE_MAX_CHANCE,
  searchGenerals,
} from '../engine/gameEngine';
import { BANQUET_PREGNANCY_COOLDOWN_TURNS } from '../engine/banquetEngine';
import {
  advanceHalfMonth,
  isAutumnHarvestTurn,
  isSeasonStartTurn,
  isSummerRiceHarvestTurn,
  seasonForMonth,
  TURNS_PER_YEAR,
} from '../utils/calendar';
import { migrateGameState } from '../utils/storage';
import type { GameState } from '../types/game';

describe('Phase W0 — 半月制曆法與全局節奏換算', () => {
  it('1. 曆法循環：1206年1月上旬經 24 回合精準進入 1207年1月上旬，舊存檔自動補齊欄位', () => {
    expect(TURNS_PER_YEAR).toBe(24);
    expect(BANQUET_PREGNANCY_COOLDOWN_TURNS).toBe(18);

    let y = 1206;
    let m = 1;
    let hm: 'early' | 'late' = 'early';
    const seenSeasons = new Set<string>();
    for (let i = 0; i < 24; i++) {
      seenSeasons.add(seasonForMonth(m));
      const next = advanceHalfMonth(y, m, hm);
      y = next.year;
      m = next.month;
      hm = next.halfMonth;
    }
    expect(y).toBe(1207);
    expect(m).toBe(1);
    expect(hm).toBe('early');
    expect(seenSeasons.size).toBe(4);

    // 舊存檔遷移
    const base = createInitialGameState('mongol', 'style_a');
    const oldSave = JSON.parse(JSON.stringify(base)) as Record<string, unknown>;
    delete oldSave.month;
    delete oldSave.halfMonth;
    delete oldSave.aiLastTalentDiscoveryYear;
    oldSave.season = 'autumn';
    const migrated = migrateGameState(oldSave as unknown as GameState);
    expect(migrated.month).toBe(7);
    expect(migrated.halfMonth).toBe('early');
    expect(migrated.aiLastTalentDiscoveryYear).toEqual({});
  });

  it('2. 半月稅與糧食收成：9 月秋收大糧、南方 5 月下旬夏收、非收成回合不出農田大糧', () => {
    const base = createInitialGameState('mongol', 'style_a');
    // 1 月上旬（非收成期）
    const jan = calculateCityPreview({ ...base, month: 1, halfMonth: 'early', season: 'spring' }, 'karakorum');
    // 9 月上旬（秋收大糧）
    const sep = calculateCityPreview({ ...base, month: 9, halfMonth: 'early', season: 'autumn' }, 'karakorum');
    expect(jan.isHarvestTurn).toBe(false);
    expect(sep.isHarvestTurn).toBe(true);
    expect(sep.foodIncome).toBeGreaterThan(jan.foodIncome * 5);
    expect(jan.goldIncome).toBeGreaterThanOrEqual(15);

    // 華南臨安 5 月下旬夏收稻作
    expect(isAutumnHarvestTurn(9, 'early')).toBe(true);
    expect(isAutumnHarvestTurn(9, 'late')).toBe(true);
    expect(isSummerRiceHarvestTurn(5, 'late', 'south_chinese')).toBe(true);
    expect(isSummerRiceHarvestTurn(5, 'late', 'mongol')).toBe(false);
    const linanMay = calculateCityPreview(
      { ...base, month: 5, halfMonth: 'late', season: 'summer' },
      'linan'
    );
    const linanFeb = calculateCityPreview(
      { ...base, month: 2, halfMonth: 'early', season: 'spring' },
      'linan'
    );
    expect(linanMay.isHarvestTurn).toBe(true);
    expect(linanMay.harvestNote).toBe('稻作夏收');
    expect(linanMay.foodIncome).toBeGreaterThan(linanFeb.foodIncome * 3);
  });

  it('3. 換季評估節奏：歷史事件與季節奇遇僅在 1/4/7/10 月上旬評估', () => {
    expect(isSeasonStartTurn(1, 'early')).toBe(true);
    expect(isSeasonStartTurn(1, 'late')).toBe(false);
    expect(isSeasonStartTurn(2, 'early')).toBe(false);
    expect(isSeasonStartTurn(4, 'early')).toBe(true);
    expect(isSeasonStartTurn(7, 'early')).toBe(true);
    expect(isSeasonStartTurn(10, 'early')).toBe(true);

    // 從 1 月下旬（非換季）推進時不應觸發 EV-01
    const midJan: GameState = {
      ...createInitialGameState('mongol', 'style_a'),
      month: 1,
      halfMonth: 'late',
      season: 'spring',
      triggeredEvents: [],
      pendingEvent: null,
    };
    const afterMidJan = endTurn(midJan);
    expect(afterMidJan.month).toBe(2);
    expect(afterMidJan.halfMonth).toBe('early');
    expect(afterMidJan.pendingEvent).toBeNull();
  });

  it('4. 快進月底／下季：正常推進，且遇待決事項立即自動暫停', () => {
    const cleanBase: GameState = {
      ...createInitialGameState('mongol', 'style_a'),
      month: 2,
      halfMonth: 'early',
      season: 'spring',
    };
    const ffMonth = fastForwardTurns(cleanBase, 'month_end');
    expect(ffMonth.turnsAdvanced).toBeGreaterThanOrEqual(1);
    expect(ffMonth.turnsAdvanced).toBeLessThanOrEqual(2);
    if (!ffMonth.stoppedBy) {
      expect(ffMonth.state.month).toBe(3);
      expect(ffMonth.state.halfMonth).toBe('early');
    }

    // 預先存在 pendingEvent 時立即暫停
    const blocked: GameState = {
      ...cleanBase,
      pendingEvent: { eventId: 'EV-01', factionId: 'mongol' },
    };
    const ffBlocked = fastForwardTurns(blocked, 'season_start');
    expect(ffBlocked.turnsAdvanced).toBe(0);
    expect(ffBlocked.stoppedBy).toBe('歷史大事件待抉擇');
  });

  it('5. AI 年度舉賢：每年每 AI 勢力至多舉賢 1 次並扣 150 金', () => {
    const base = createInitialGameState('mongol', 'style_a');
    const jinGoldBefore = base.factions.jin.gold;
    const jinGenBefore = Object.values(base.generals).filter(
      (g) => g.factionId === 'jin' && g.status === 'active'
    ).length;

    const prepared: GameState = {
      ...base,
      factions: {
        ...base.factions,
        jin: { ...base.factions.jin, gold: Math.max(jinGoldBefore, 500) },
      },
      aiLastTalentDiscoveryYear: {},
    };
    const afterFirst = runAiAnnualTalentDiscovery(prepared);
    const jinYear = afterFirst.aiLastTalentDiscoveryYear?.jin;
    if (jinYear === prepared.year) {
      expect(afterFirst.factions.jin.gold).toBe(prepared.factions.jin.gold - 150);
      const jinGenAfter = Object.values(afterFirst.generals).filter(
        (g) => g.factionId === 'jin' && g.status === 'active'
      ).length;
      expect(jinGenAfter).toBe(jinGenBefore + 1);
      // 同年再呼叫一次不再重複舉賢
      const afterSecond = runAiAnnualTalentDiscovery(afterFirst);
      expect(afterSecond.factions.jin.gold).toBe(afterFirst.factions.jin.gold);
    } else {
      // 若開局金國武將已達上限 (>= 25 且 >= 城數*4)，至少確認不崩潰且不扣金
      expect(afterFirst.factions.jin.gold).toBe(prepared.factions.jin.gold);
    }
  });

  it('6. 尋訪人才低機率順帶尋獲無主寶物（機率 ≤ 6%，不重複被尋獲）', () => {
    const base = createInitialGameState('mongol', 'style_a');
    const idleGen = Object.values(base.generals).find(
      (g) =>
        g.factionId === 'mongol' &&
        g.status === 'active' &&
        !g.isRuler &&
        g.cityId === 'karakorum' &&
        g.id !== base.factions.mongol.advisorGeneralId &&
        !Object.values(base.units).some((u) => u.generalId === g.id)
    )!;
    expect(idleGen).toBeDefined();

    const pool = getSearchableTreasures(base, 'karakorum');
    expect(pool.local.length + pool.regional.length).toBeGreaterThan(0);

    const rich: GameState = {
      ...base,
      factions: {
        ...base.factions,
        mongol: { ...base.factions.mongol, gold: 10000 },
      },
    };

    let foundResult = null;
    for (let seed = 1; seed <= 200; seed++) {
      const r = searchGenerals(rich, {
        cityId: 'karakorum',
        executorGeneralId: idleGen.id,
        seed,
      });
      if (r.ok && (r.treasureChance ?? 0) > 0) {
        expect(r.treasureChance!).toBeLessThanOrEqual(SEARCH_TREASURE_MAX_CHANCE);
      }
      if (r.ok && r.treasure) {
        foundResult = r;
        break;
      }
    }
    expect(foundResult).not.toBeNull();
    const tid = foundResult!.treasure!.id;
    expect(foundResult!.state.treasures[tid].ownerGeneralId).not.toBeNull();
    const afterPool = getSearchableTreasures(foundResult!.state, 'karakorum');
    expect([...afterPool.local, ...afterPool.regional].some((t) => t.id === tid)).toBe(false);
  });
});
