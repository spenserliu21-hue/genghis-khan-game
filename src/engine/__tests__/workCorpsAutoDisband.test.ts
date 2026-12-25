import { describe, expect, it } from 'vitest';
import { hexDistance } from '../../utils/hex';
import { migrateGameState } from '../../utils/storage';
import {
  disbandLeaderlessUnits,
  calculateCityPreview,
  CITY_MAX_POP_BY_SCALE,
  createInitialGameState,
  disbandUnit,
  dismissGeneral,
  endTurn,
  findIdleGeneralsAtCity,
  recruitUnit,
  DISBAND_POPULATION_RETURN,
} from '../gameEngine';

type TestState = ReturnType<typeof createInitialGameState>;

function richMongolState(): TestState {
  const state = createInitialGameState('mongol');
  return {
    ...state,
    factions: {
      ...state.factions,
      mongol: { ...state.factions.mongol, gold: 3000, food: 3000 },
    },
  };
}

/** 在哈拉和林招募一支帶隊工作隊（人口 -400，出發城市為哈拉和林）。 */
function recruitWorkerAtKarakorum(state: TestState) {
  const leader = findIdleGeneralsAtCity(state, 'karakorum')[0]!;
  const res = recruitUnit(state, 'karakorum', 'worker', leader.id);
  expect(res.ok).toBe(true);
  const workerId = Object.keys(res.state.units).find(
    (id) => !state.units[id] && res.state.units[id].type === 'worker'
  )!;
  return { state: res.state, workerId, leaderId: leader.id };
}

function mongolWorker(state: TestState) {
  return Object.values(state.units).find(
    (u) => u.factionId === 'mongol' && u.type === 'worker'
  )!;
}

describe('工作隊出發城市 homeCityId', () => {
  it('recruitUnit 寫入招募城市為 homeCityId', () => {
    const { state, workerId } = recruitWorkerAtKarakorum(richMongolState());
    expect(state.units[workerId].homeCityId).toBe('karakorum');
  });

  it('開局工作隊的 homeCityId 為都城（Phase 3B-21：開局無戰鬥部隊）', () => {
    const state = richMongolState();
    const worker = mongolWorker(state);
    expect(worker.homeCityId).toBe('karakorum');
    expect(worker.generalId).toBeTruthy();
    expect(
      Object.values(state.units).some((u) => u.factionId === 'mongol' && u.type !== 'worker')
    ).toBe(false);
  });
});

describe('帶隊武將沒了：無將部隊統一解散、人口加回出發城市', () => {
  it('帶隊武將死亡後工作隊自動解散，出發城市人口 +400，編年史有記載', () => {
    const recruited = recruitWorkerAtKarakorum(richMongolState());
    const popBefore = recruited.state.cities.karakorum.population;
    const leaderName = recruited.state.generals[recruited.leaderId].name;
    const dead = {
      ...recruited.state,
      generals: {
        ...recruited.state.generals,
        [recruited.leaderId]: {
          ...recruited.state.generals[recruited.leaderId],
          status: 'deceased' as const,
        },
      },
    };
    const after = disbandLeaderlessUnits(dead);
    expect(after.units[recruited.workerId]).toBeUndefined();
    expect(after.cities.karakorum.population).toBe(popBefore + DISBAND_POPULATION_RETURN);
    const logText = after.logs.map((l) => l.text).join('\n');
    expect(logText).toContain(leaderName);
    expect(logText).toContain('就地解散');
    expect(logText).toContain('400 人口返回「哈拉和林」');
  });

  it('帶隊武將壽終（經 endTurn 年度生命週期）後工作隊也在季末自動解散', () => {
    const recruited = recruitWorkerAtKarakorum(richMongolState());
    const workerId = recruited.workerId;
    const leaderName = recruited.state.generals[recruited.leaderId].name;
    // 冬季結束即進入春季，年度生命週期結算壽命：deathYear 1206 者於 1207 年春去世
    let state: TestState = {
      ...recruited.state,
      month: 12,
      halfMonth: 'late',
      season: 'winter',
      generals: {
        ...recruited.state.generals,
        [recruited.leaderId]: {
          ...recruited.state.generals[recruited.leaderId],
          deathYear: 1206,
        },
      },
    };
    const popBefore = state.cities.karakorum.population;
    const growth = calculateCityPreview(state, 'karakorum').popGrowth;
    const after = endTurn(state);
    expect(after.generals[recruited.leaderId].status).toBe('deceased');
    expect(after.units[workerId]).toBeUndefined();
    // 季末先結算歲入人口成長，再加回工作隊 400 人
    const maxPop = CITY_MAX_POP_BY_SCALE[after.cities.karakorum.scale];
    const grown = Math.min(Math.max(popBefore + growth, 1000), maxPop);
    expect(after.cities.karakorum.population).toBe(grown + DISBAND_POPULATION_RETURN);
    expect(after.logs.map((l) => l.text).join('\n')).toContain(leaderName);
  }, 20000); // 跑完整 endTurn（含 13 勢力 AI）：平行跑測時常超過預設 5 秒，單獨跑約 4 秒通過；僅測試逾時放寬，非邏輯放寬

  it('帶隊武將辭官下野後，下一季末工作隊自動解散、人口加回', () => {
    const recruited = recruitWorkerAtKarakorum(richMongolState());
    const dismissed = dismissGeneral(recruited.state, recruited.leaderId);
    expect(dismissed.ok).toBe(true);
    expect(dismissed.state.generals[recruited.leaderId].status).toBe('wandering');
    const popBefore = dismissed.state.cities.karakorum.population;
    const after = disbandLeaderlessUnits(dismissed.state);
    expect(after.units[recruited.workerId]).toBeUndefined();
    expect(after.cities.karakorum.population).toBe(popBefore + DISBAND_POPULATION_RETURN);
  });

  it('帶隊武將投靠他國後工作隊同樣自動解散', () => {
    const recruited = recruitWorkerAtKarakorum(richMongolState());
    const popBefore = recruited.state.cities.karakorum.population;
    const poached = {
      ...recruited.state,
      generals: {
        ...recruited.state.generals,
        [recruited.leaderId]: {
          ...recruited.state.generals[recruited.leaderId],
          factionId: 'jin',
        },
      },
    };
    const after = disbandLeaderlessUnits(poached);
    expect(after.units[recruited.workerId]).toBeUndefined();
    expect(after.cities.karakorum.population).toBe(popBefore + DISBAND_POPULATION_RETURN);
  });

  it('非玩家勢力的工作隊也適用（大金帶隊武將死亡即解散加回人口）', () => {
    const state = richMongolState();
    const jinWorker = Object.values(state.units).find(
      (u) => u.factionId === 'jin' && u.type === 'worker'
    )!;
    const homeId = jinWorker.homeCityId;
    const popBefore = state.cities[homeId].population;
    const leaderId = jinWorker.generalId!;
    const dead = {
      ...state,
      generals: {
        ...state.generals,
        [leaderId]: { ...state.generals[leaderId], status: 'deceased' as const },
      },
    };
    const after = disbandLeaderlessUnits(dead);
    expect(after.units[jinWorker.id]).toBeUndefined();
    expect(after.cities[homeId].population).toBe(popBefore + DISBAND_POPULATION_RETURN);
  });

  it('出發城市已失守時，人口加到離工作隊最近的自家城市', () => {
    const recruited = recruitWorkerAtKarakorum(richMongolState());
    const worker = recruited.state.units[recruited.workerId];
    // 把工作隊移到克魯倫旁邊，再讓哈拉和林失守（改屬大金）
    const kerulen = recruited.state.cities.kerulen;
    let state: TestState = {
      ...recruited.state,
      units: {
        ...recruited.state.units,
        [worker.id]: { ...worker, col: kerulen.col, row: kerulen.row },
      },
      cities: {
        ...recruited.state.cities,
        karakorum: { ...recruited.state.cities.karakorum, factionId: 'jin' },
      },
      generals: {
        ...recruited.state.generals,
        [recruited.leaderId]: {
          ...recruited.state.generals[recruited.leaderId],
          status: 'deceased' as const,
        },
      },
    };
    // 驗證克魯倫確實是離工作隊最近的蒙古城市
    const ownCities = Object.values(state.cities).filter((c) => c.factionId === 'mongol');
    const nearest = ownCities.reduce((best, c) =>
      hexDistance({ col: worker.col, row: worker.row }, { col: c.col, row: c.row }) <
      hexDistance({ col: worker.col, row: worker.row }, { col: best.col, row: best.row })
        ? c
        : best
    );
    expect(nearest.id).toBe('kerulen');
    const kerulenPopBefore = state.cities.kerulen.population;
    const karakorumPopBefore = state.cities.karakorum.population;
    const after = disbandLeaderlessUnits(state);
    expect(after.units[worker.id]).toBeUndefined();
    expect(after.cities.kerulen.population).toBe(kerulenPopBefore + DISBAND_POPULATION_RETURN);
    expect(after.cities.karakorum.population).toBe(karakorumPopBefore);
    expect(after.logs.map((l) => l.text).join('\n')).toContain('400 人口返回「克魯倫」');
  });

  it('連自家城市都沒有時人口散失、不報錯', () => {
    const recruited = recruitWorkerAtKarakorum(richMongolState());
    const cities = { ...recruited.state.cities };
    for (const c of Object.values(cities)) {
      if (c.factionId === 'mongol') cities[c.id] = { ...c, factionId: 'jin' };
    }
    const state: TestState = {
      ...recruited.state,
      cities,
      generals: {
        ...recruited.state.generals,
        [recruited.leaderId]: {
          ...recruited.state.generals[recruited.leaderId],
          status: 'deceased' as const,
        },
      },
    };
    const after = disbandLeaderlessUnits(state);
    expect(after.units[recruited.workerId]).toBeUndefined();
    expect(after.logs.map((l) => l.text).join('\n')).toContain('人口就此散失');
  });

  it('解散時工作隊的道路計畫一併取消', () => {
    const recruited = recruitWorkerAtKarakorum(richMongolState());
    const worker = recruited.state.units[recruited.workerId];
    const state: TestState = {
      ...recruited.state,
      units: {
        ...recruited.state.units,
        [worker.id]: {
          ...worker,
          roadPlan: { path: [{ col: worker.col, row: worker.row }], nextIndex: 0 },
        },
      },
      generals: {
        ...recruited.state.generals,
        [recruited.leaderId]: {
          ...recruited.state.generals[recruited.leaderId],
          status: 'deceased' as const,
        },
      },
    };
    const after = disbandLeaderlessUnits(state);
    expect(after.units[worker.id]).toBeUndefined();
  });

  it('戰鬥部隊帶隊武將死亡同樣解散、人口加回（Phase 3B-21：無將即解散）', () => {
    const state = richMongolState();
    const leader = findIdleGeneralsAtCity(state, 'karakorum')[0]!;
    const recruited = recruitUnit(state, 'karakorum', 'scout', leader.id);
    expect(recruited.ok).toBe(true);
    const unitId = Object.keys(recruited.state.units).find(
      (id) => !state.units[id] && recruited.state.units[id].type === 'scout'
    )!;
    const popBefore = recruited.state.cities.karakorum.population;
    const withDeadLeader: TestState = {
      ...recruited.state,
      generals: {
        ...recruited.state.generals,
        [leader.id]: { ...recruited.state.generals[leader.id], status: 'deceased' as const },
      },
    };
    const after = disbandLeaderlessUnits(withDeadLeader);
    expect(after.units[unitId]).toBeUndefined();
    expect(after.cities.karakorum.population).toBe(popBefore + DISBAND_POPULATION_RETURN);
  });

  it('從未指派帶隊武將的工作隊同樣解散（Phase 3B-21：無將即解散）', () => {
    const state = richMongolState();
    const worker = mongolWorker(state);
    const popBefore = state.cities.karakorum.population;
    const unled: TestState = {
      ...state,
      units: {
        ...state.units,
        [worker.id]: { ...worker, generalId: undefined },
      },
    };
    const after = disbandLeaderlessUnits(unled);
    expect(after.units[worker.id]).toBeUndefined();
    expect(after.cities.karakorum.population).toBe(popBefore + DISBAND_POPULATION_RETURN);
  });

  it('全數有將時掃描不改狀態（回傳同一 state）', () => {
    const state = richMongolState();
    expect(disbandLeaderlessUnits(state)).toBe(state);
  });

  it('手動解散工作隊不加人口（與自動解散區分）', () => {
    const recruited = recruitWorkerAtKarakorum(richMongolState());
    const popAfterRecruit = recruited.state.cities.karakorum.population;
    const res = disbandUnit(recruited.state, recruited.workerId);
    expect(res.ok).toBe(true);
    expect(res.state.units[recruited.workerId]).toBeUndefined();
    expect(res.state.cities.karakorum.population).toBe(popAfterRecruit);
  });
});

describe('舊存檔缺 homeCityId 時的遷移', () => {
  it('以帶隊武將的 homeCityId 補填', () => {
    const state = richMongolState();
    const worker = mongolWorker(state);
    const leader = state.generals[worker.generalId!]!;
    const raw = JSON.parse(JSON.stringify(state)) as TestState;
    delete (raw.units[worker.id] as unknown as Record<string, unknown>).homeCityId;
    const migrated = migrateGameState(raw);
    expect(migrated.units[worker.id].homeCityId).toBe(leader.homeCityId);
  });

  it('無帶隊武將時以離部隊最近的自家城市補填', () => {
    const state = richMongolState();
    const worker = mongolWorker(state);
    const raw = JSON.parse(JSON.stringify(state)) as TestState;
    const rawWorker = raw.units[worker.id] as unknown as Record<string, unknown>;
    delete rawWorker.homeCityId;
    delete rawWorker.generalId;
    const migrated = migrateGameState(raw);
    // 開局工作隊駐紮哈拉和林，最近的自家城市即哈拉和林
    expect(migrated.units[worker.id].homeCityId).toBe('karakorum');
  });

  it('已有 homeCityId 的部隊不受遷移影響', () => {
    const state = richMongolState();
    const migrated = migrateGameState(JSON.parse(JSON.stringify(state)) as TestState);
    expect(migrated.units[mongolWorker(state).id].homeCityId).toBe('karakorum');
  });
});
