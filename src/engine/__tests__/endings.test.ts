import { describe, expect, it } from 'vitest';
import { migrateGameState } from '../../utils/storage';
import type { FactionRelation, GameState } from '../../types/game';
import {
  countFactionCities,
  createInitialGameState,
  relationKey,
} from '../gameEngine';
import {
  checkEnding,
  checkEndings,
  dismissEnding,
  updatePeaceCounters,
} from '../royalFamily';

function mongolState(): GameState {
  return createInitialGameState('mongol');
}

/** 覆寫若干都市的所屬勢力（測試佈置用）。 */
function reassignCities(
  state: GameState,
  assignments: Record<string, string>
): GameState {
  const cities = { ...state.cities };
  for (const [cityId, factionId] of Object.entries(assignments)) {
    if (cities[cityId]) cities[cityId] = { ...cities[cityId], factionId };
  }
  return { ...state, cities };
}

/** 將蒙古都市數精確設為 n 座（其餘都市全歸金國，避免原持有數干擾計數）。 */
function setMongolCityCount(state: GameState, n: number): GameState {
  const assignments: Record<string, string> = {};
  const ids = Object.keys(state.cities);
  for (const id of ids) assignments[id] = 'jin';
  for (const id of ids.slice(0, n)) assignments[id] = 'mongol';
  return reassignCities(state, assignments);
}
/** 只留蒙古都市（其餘都市記錄刪除＝他國皆無都市＝滅亡，測試佈置用）。 */
function onlyMongolCities(state: GameState): GameState {
  const cities = { ...state.cities };
  const kept: Record<string, (typeof cities)[string]> = {};
  for (const c of Object.values(cities)) {
    if (c.factionId === 'mongol') kept[c.id] = c;
  }
  return { ...state, cities: kept };
}

function allyEveryone(state: GameState): GameState {
  const relations = { ...(state.relations ?? {}) };
  const ids = Object.keys(state.factions);
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      const rel: FactionRelation = { value: 80, status: 'allied' };
      relations[relationKey(ids[i], ids[j])] = rel;
    }
  }
  return { ...state, relations };
}

describe('2 大結局（Phase 4，SPEC §4.6）', () => {
  describe('霸王統一', () => {
    it('未滅亡所有敵國不觸發（即使控制 15 城）', () => {
      const state = mongolState();
      const s = setMongolCityCount(state, 15);
      expect(countFactionCities(s, 'mongol')).toBe(15);
      expect(checkEnding(s, 'mongol', 'unification')).toBe(false);
    });

    it('滅亡所有主要敵國（他國皆無都市）觸發', () => {
      const state = mongolState();
      const s = onlyMongolCities(state);
      const mongolCities = Object.values(s.cities).filter((c) => c.factionId === 'mongol');
      expect(mongolCities.length).toBeGreaterThan(0);
      expect(countFactionCities(s, 'mongol')).toBe(mongolCities.length);
      expect(checkEnding(s, 'mongol', 'unification')).toBe(true);
    });
  });

  describe('萬國來朝', () => {
    it('所有存活勢力皆為同盟、和平維持 8 季觸發', () => {
      let s = allyEveryone(mongolState());
      for (let i = 0; i < 8; i++) s = updatePeaceCounters(s);
      expect(s.factions.mongol.peaceSeasons).toBe(8);
      expect(checkEnding(s, 'mongol', 'tribute')).toBe(true);
    });

    it('和平 7 季未滿 8 季不觸發', () => {
      let s = allyEveryone(mongolState());
      for (let i = 0; i < 7; i++) s = updatePeaceCounters(s);
      expect(s.factions.mongol.peaceSeasons).toBe(7);
      expect(checkEnding(s, 'mongol', 'tribute')).toBe(false);
    });

    it('任一勢力關係破裂即歸零', () => {
      let s = allyEveryone(mongolState());
      for (let i = 0; i < 5; i++) s = updatePeaceCounters(s);
      expect(s.factions.mongol.peaceSeasons).toBe(5);
      // 蒙古與金改為中立：和平破壞。
      s = {
        ...s,
        relations: {
          ...(s.relations ?? {}),
          [relationKey('mongol', 'jin')]: { value: 0, status: 'neutral' },
        },
      };
      s = updatePeaceCounters(s);
      expect(s.factions.mongol.peaceSeasons).toBe(0);
      expect(checkEnding(s, 'mongol', 'tribute')).toBe(false);
    });

    it('存活勢力不足 3 個（僅己方與另一國）不計和平', () => {
      const state = mongolState();
      // 只留蒙古與金兩國存活：其餘勢力都市全數改歸蒙古（滅亡）。
      const assignments: Record<string, string> = {};
      for (const city of Object.values(state.cities)) {
        if (city.factionId !== 'mongol' && city.factionId !== 'jin') {
          assignments[city.id] = 'mongol';
        }
      }
      let s = reassignCities(state, assignments);
      s = allyEveryone(s);
      s = updatePeaceCounters(s);
      expect(s.factions.mongol.peaceSeasons).toBe(0);
      expect(checkEnding(s, 'mongol', 'tribute')).toBe(false);
    });
  });

  describe('結局檢查與繼續遊玩', () => {
    it('新達成結局寫入 pendingEnding 與 endingsAchieved；關閉後可繼續、不重複觸發', () => {
      const state = mongolState();
      const big = onlyMongolCities(state);
      const first = checkEndings(big, 'mongol');
      expect(first.newlyAchieved).toContain('unification');
      expect(first.state.pendingEnding?.kind).toBe('unification');
      expect(first.state.endingsAchieved).toContain('unification');
      // 關閉結局畫面：只清除待顯示結局，已達成紀錄保留。
      const continued = dismissEnding(first.state);
      expect(continued.pendingEnding).toBeNull();
      expect(continued.endingsAchieved).toContain('unification');
      // 再次檢查不重複觸發。
      const second = checkEndings(continued, 'mongol');
      expect(second.newlyAchieved).toHaveLength(0);
      expect(second.state.pendingEnding).toBeNull();
    });

    it('無新結局時 checkEndings 不寫入 pendingEnding', () => {
      const state = mongolState();
      const res = checkEndings(state, 'mongol');
      expect(res.newlyAchieved).toHaveLength(0);
      expect(res.state.pendingEnding).toBeNull();
      expect(res.state.endingsAchieved).toEqual([]);
    });
  });

  describe('舊存檔遷移（migrateGameState）', () => {
    it('缺新欄位的舊存檔補齊 Phase 4 預設值', () => {
      const state = mongolState();
      // 模擬舊存檔：刪去 Phase 4 全部新欄位。
      const legacy = JSON.parse(JSON.stringify(state)) as Record<string, unknown>;
      delete legacy.growthMode;
      delete legacy.pendingDaughterChoice;
      delete legacy.endingsAchieved;
      delete legacy.pendingEnding;
      for (const faction of Object.values(legacy.factions as Record<string, Record<string, unknown>>)) {
        delete faction.harem;
        delete faction.princesses;
        delete faction.successionCount;
        delete faction.crossCultureCaravanTrips;
        delete faction.lastBanquetTurn;
        delete faction.peaceSeasons;
      }
      const migrated = migrateGameState(legacy as unknown as GameState);
      expect(migrated.growthMode).toBe('normal');
      expect(migrated.pendingDaughterChoice).toBeNull();
      expect(migrated.endingsAchieved).toEqual([]);
      expect(migrated.pendingEnding).toBeNull();
      for (const faction of Object.values(migrated.factions)) {
        expect(faction.harem).toEqual([]);
        expect(faction.princesses).toEqual([]);
        expect(faction.successionCount).toBe(0);
        expect(faction.crossCultureCaravanTrips).toBe(0);
        expect(faction.peaceSeasons).toBe(0);
      }
      // 舊資料本身不受影響。
      expect(migrated.year).toBe(state.year);
      expect(Object.keys(migrated.generals).length).toBe(Object.keys(state.generals).length);
    });
  });
});
