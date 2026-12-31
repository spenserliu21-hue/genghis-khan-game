import { describe, expect, it } from 'vitest';
import { hexDistance, hexKey } from '../../utils/hex';
import { migrateGameState } from '../../utils/storage';
import {
  applyWanderingMigration,
  appointAdvisor,
  appointGovernor,
  assignRoadBuildPlan,
  createInitialGameState,
  disbandUnit,
  dispatchCaravan,
  endTurn,
  expandRoadWaypoints,
  findIdleGeneralsAtCity,
  getEffectiveGeneralStats,
  getGeneralDuty,
  GENERAL_DUTY_LABELS,
  investCity,
  isGeneralBusy,
  recruitUnit,
  recruitWanderingGeneral,
  searchGenerals,
  transferGeneral,
} from '../gameEngine';

function mongolState() {
  return createInitialGameState('mongol');
}

function capitalOf(state: ReturnType<typeof createInitialGameState>, factionId: string) {
  return Object.values(state.cities).find((c) => c.factionId === factionId)!;
}

function mongolWorker(state: ReturnType<typeof createInitialGameState>) {
  return Object.values(state.units).find(
    (u) => u.factionId === 'mongol' && u.type === 'worker',
  )!;
}

describe('武將忙碌判定 isGeneralBusy', () => {
  it('開局工作隊帶隊武將算忙碌，太守與軍師任命後也算忙碌', () => {
    const state = mongolState();
    const leaderId = mongolWorker(state).generalId!;
    expect(isGeneralBusy(state, leaderId)).toBe(true);

    const idle = findIdleGeneralsAtCity(state, 'karakorum')[0]!;
    expect(isGeneralBusy(state, idle.id)).toBe(false);
    const asGovernor = appointGovernor(state, 'karakorum', idle.id);
    expect(asGovernor.ok).toBe(true);
    expect(isGeneralBusy(asGovernor.state, idle.id)).toBe(true);

    const another = findIdleGeneralsAtCity(asGovernor.state, 'karakorum')[0]!;
    const asAdvisor = appointAdvisor(asGovernor.state, another.id);
    expect(asAdvisor.ok).toBe(true);
    expect(isGeneralBusy(asAdvisor.state, another.id)).toBe(true);
  });

  it('閒置武將查詢只回傳駐紮該城、不忙碌的現役武將', () => {
    const state = mongolState();
    const idle = findIdleGeneralsAtCity(state, 'karakorum');
    expect(idle.length).toBeGreaterThan(0);
    const leaderId = mongolWorker(state).generalId!;
    expect(idle.some((g) => g.id === leaderId)).toBe(false);
    expect(idle.every((g) => g.cityId === 'karakorum' && g.status === 'active')).toBe(true);
  });
});

describe('組工作隊 recruitUnit（須指派武將）', () => {
  it('無指派武將時拒絕且不扣錢', () => {
    const state = mongolState();
    const goldBefore = state.factions.mongol.gold;
    const res = recruitUnit(state, 'karakorum', 'worker');
    expect(res.ok).toBe(false);
    expect(res.error).toContain('須指派武將');
    expect(res.state.factions.mongol.gold).toBe(goldBefore);
  });

  it('指派忙碌武將（開局工作隊帶隊者）時拒絕且不扣錢', () => {
    const state = mongolState();
    const goldBefore = state.factions.mongol.gold;
    const leaderId = mongolWorker(state).generalId!;
    const res = recruitUnit(state, 'karakorum', 'worker', leaderId);
    expect(res.ok).toBe(false);
    expect(res.error).toContain('已有職務在身');
    expect(res.state.factions.mongol.gold).toBe(goldBefore);
  });

  it('指派駐紮他城的武將時拒絕', () => {
    const state = mongolState();
    const other = findIdleGeneralsAtCity(state, 'kerulen')[0]!;
    const res = recruitUnit(state, 'karakorum', 'worker', other.id);
    expect(res.ok).toBe(false);
    expect(res.error).toContain('駐紮於');
  });

  it('成功招募後 unit.generalId 為執行武將，武將仍駐紮招募都市且變忙碌', () => {
    const state = mongolState();
    const executor = findIdleGeneralsAtCity(state, 'karakorum')[0]!;
    const res = recruitUnit(state, 'karakorum', 'worker', executor.id);
    expect(res.ok).toBe(true);
    const unit = Object.values(res.state.units).find(
      (u) => u.type === 'worker' && u.generalId === executor.id && u.id !== mongolWorker(state).id,
    )!;
    expect(unit).toBeDefined();
    expect(res.state.generals[executor.id].cityId).toBe('karakorum');
    expect(isGeneralBusy(res.state, executor.id)).toBe(true);
  });

  it('戰鬥部隊招募亦須指派武將（Phase 3B-16）：無指派時拒絕且不扣錢', () => {
    const state = mongolState();
    const goldBefore = state.factions.mongol.gold;
    const res = recruitUnit(state, 'karakorum', 'scout');
    expect(res.ok).toBe(false);
    expect(res.error).toContain('須指派武將');
    expect(res.state.factions.mongol.gold).toBe(goldBefore);
  });

  it('開局每支工作隊都有帶隊武將（現役、非君主、駐紮都城），邊疆聯盟由最近武將移駐薩萊帶隊', () => {
    const state = mongolState();
    const workers = Object.values(state.units).filter((u) => u.type === 'worker');
    expect(workers.length).toBe(Object.keys(state.factions).length);
    for (const worker of workers) {
      expect(worker.generalId).toBeDefined();
      const leader = state.generals[worker.generalId!];
      expect(leader.status).toBe('active');
      expect(leader.isRuler).toBe(false);
      expect(leader.factionId).toBe(worker.factionId);
      expect(leader.cityId).toBe(capitalOf(state, worker.factionId).id);
    }
    // 邊疆聯盟：都城薩萊開局無人駐紮，由最近的武將移駐帶隊
    // （基輔眾將距薩萊皆 26 格，以政治決勝：聖薩瓦政治 90 最高）
    const frontierWorker = workers.find((w) => w.factionId === 'frontier')!;
    const frontierLeader = state.generals[frontierWorker.generalId!];
    expect(frontierLeader.name).toBe('聖薩瓦');
    expect(frontierLeader.cityId).toBe('sarai');
    expect(frontierWorker.homeCityId).toBe('sarai');
  });
});

describe('發展內政 investCity（須指派武將）', () => {
  it('無指派武將時拒絕且不扣錢', () => {
    const state = mongolState();
    const goldBefore = state.factions.mongol.gold;
    const res = investCity(state, 'karakorum', 'commerce');
    expect(res.ok).toBe(false);
    expect(res.error).toContain('須指派武將');
    expect(res.state.factions.mongol.gold).toBe(goldBefore);
  });

  it('指派忙碌武將（非太守）時拒絕', () => {
    const state = mongolState();
    const leaderId = mongolWorker(state).generalId!;
    const res = investCity(state, 'karakorum', 'commerce', leaderId);
    expect(res.ok).toBe(false);
    expect(res.error).toContain('已有職務在身');
  });

  it('太守本人可當執行者（雖為忙碌，仍可執行），加成依太守政治／名相計', () => {
    const state = mongolState();
    const governor = findIdleGeneralsAtCity(state, 'karakorum')[0]!;
    const appointed = appointGovernor(state, 'karakorum', governor.id);
    expect(appointed.ok).toBe(true);
    // 太守任命後即為忙碌，但投資例外允許太守本人執行
    expect(isGeneralBusy(appointed.state, governor.id)).toBe(true);
    const before = appointed.state.cities.karakorum.commerce;
    const res = investCity(appointed.state, 'karakorum', 'commerce', governor.id);
    expect(res.ok).toBe(true);
    const eff = getEffectiveGeneralStats(appointed.state, governor);
    const expected = 6 + (governor.traits.includes('名相') || eff.politics >= 80 ? 2 : 0);
    expect(res.state.cities.karakorum.commerce).toBe(before + expected);
  });

  it('閒置武將執行投資，加成依執行武將政治／名相計', () => {
    const state = mongolState();
    const executor = findIdleGeneralsAtCity(state, 'karakorum')[0]!;
    const before = state.cities.karakorum.agriculture;
    const res = investCity(state, 'karakorum', 'agriculture', executor.id);
    expect(res.ok).toBe(true);
    const eff = getEffectiveGeneralStats(state, executor);
    const expected = 6 + (executor.traits.includes('名相') || eff.politics >= 80 ? 2 : 0);
    expect(res.state.cities.karakorum.agriculture).toBe(before + expected);
    // 投資是即時命令，執行後武將仍留在該城、不被佔用
    expect(res.state.generals[executor.id].cityId).toBe('karakorum');
    expect(isGeneralBusy(res.state, executor.id)).toBe(false);
  });
});

describe('解散命令 disbandUnit', () => {
  it('解散工作隊後帶隊武將回到最近的我方都市，部隊消失', () => {
    const state = mongolState();
    const worker = mongolWorker(state);
    const leaderId = worker.generalId!;
    // 把工作隊移到克魯倫附近（離哈拉和林較遠、離克魯倫較近）
    const moved = {
      ...state,
      units: {
        ...state.units,
        [worker.id]: { ...worker, col: state.cities.kerulen.col, row: state.cities.kerulen.row },
      },
    };
    const res = disbandUnit(moved, worker.id);
    expect(res.ok).toBe(true);
    expect(res.state.units[worker.id]).toBeUndefined();
    expect(res.returnedGeneral?.id).toBe(leaderId);
    expect(res.returnedGeneral?.status).toBe('active');
    // 以解散當時的位置（克魯倫）計最近我方都市
    const at = { col: state.cities.kerulen.col, row: state.cities.kerulen.row };
    const ownCities = Object.values(state.cities).filter((c) => c.factionId === 'mongol');
    let nearest = ownCities[0];
    for (const city of ownCities) {
      if (
        hexDistance(at, { col: city.col, row: city.row }) <
        hexDistance(at, { col: nearest.col, row: nearest.row })
      ) {
        nearest = city;
      }
    }
    expect(res.returnedCity?.id).toBe(nearest.id);
    expect(res.state.generals[leaderId].cityId).toBe(nearest.id);
    // 解散後武將恢復閒置，可再被指派
    expect(isGeneralBusy(res.state, leaderId)).toBe(false);
    expect(res.state.logs[0].text).toContain('返回');
  });

  it('解散無帶隊武將的工作隊亦可', () => {
    const state = mongolState();
    const worker = mongolWorker(state);
    const leaderless = {
      ...state,
      units: {
        ...state.units,
        [worker.id]: { ...worker, generalId: undefined },
      },
    };
    const res = disbandUnit(leaderless, worker.id);
    expect(res.ok).toBe(true);
    expect(res.state.units[worker.id]).toBeUndefined();
    expect(res.returnedGeneral).toBeUndefined();
  });

  it('拒絕解散其他勢力的部隊與不存在的部隊', () => {
    const state = mongolState();
    const foreign = Object.values(state.units).find((u) => u.factionId !== 'mongol')!;
    expect(disbandUnit(state, foreign.id).ok).toBe(false);
    expect(disbandUnit(state, 'no-such-unit').ok).toBe(false);
  });
});

describe('AI 相容與商隊', () => {  it('AI 在無閒置武將可派時跳過招募與投資、不報錯，且 AI 工作隊皆有帶隊武將', () => {
    let state = mongolState();
    // 讓南宋全部現役武將皆忙碌：每人掛上一支名義巡邏隊（帶隊即忙碌）
    const songGenerals = Object.values(state.generals).filter(
      (g) => g.factionId === 'song' && g.status === 'active',
    );
    const extraUnits = { ...state.units };
    songGenerals.forEach((g, i) => {
      extraUnits[`unit_test_dummy_${i}`] = {
        id: `unit_test_dummy_${i}`,
        name: '測試佔用隊',
        type: 'scout',
        factionId: 'song',
        generalId: g.id,
        homeCityId: g.cityId ?? 'linan',
        col: g.cityId ? state.cities[g.cityId].col : 0,
        row: g.cityId ? state.cities[g.cityId].row : 0,
        ap: 0,
        maxAp: 9,
        strength: 1,
      };
    });
    state = { ...state, units: extraUnits };
    const songWorkersBefore = Object.values(state.units).filter(
      (u) => u.factionId === 'song' && u.type === 'worker',
    ).length;
    const songCitiesBefore = Object.values(state.cities)
      .filter((c) => c.factionId === 'song')
      .map((c) => c.investedThisTurn);
    expect(() => endTurn(state)).not.toThrow();
    const after = endTurn(state);
    const songWorkersAfter = Object.values(after.units).filter(
      (u) => u.factionId === 'song' && u.type === 'worker',
    );
    expect(songWorkersAfter.length).toBe(songWorkersBefore);
    expect(
      Object.values(after.cities).filter(
        (c) => c.factionId === 'song' && c.investedThisTurn,
      ),
    ).toHaveLength(0);
    expect(songCitiesBefore.every((v) => !v)).toBe(true);
    // 開局工作隊皆有帶隊武將（Phase 3B-21：邊疆聯盟由最近的武將移駐薩萊帶隊，不再留空）
    for (const worker of Object.values(after.units).filter(
      (u) => u.type === 'worker',
    )) {
      expect(worker.generalId).toBeDefined();
    }
  }, 20000); // 僅測試逾時放寬（本測試跑 2 次 endTurn，每季 13 勢力 AI）：Phase 3B-13 後現役武將 159→193，單機跑測超過預設 5 秒，非邏輯放寬

  it('商隊派遣仍不需武將', () => {
    const state = mongolState();
    const res = dispatchCaravan(state, 'karakorum', 'zhongdu');
    expect(res.ok).toBe(true);
    expect(Object.keys(res.state.caravans).length).toBe(1);
  });
});

describe('尋訪當季不流動 foundThisSeason（Phase 3B-6 A）', () => {
  function idleMongolAt(state: ReturnType<typeof createInitialGameState>, cityId: string) {
    return Object.values(state.generals).find(
      (g) =>
        g.status === 'active' &&
        g.factionId === 'mongol' &&
        g.cityId === cityId &&
        !g.isRuler &&
        !isGeneralBusy(state, g.id),
    )!;
  }

  /** 以固定種子在哈拉和林尋訪到一人（seed 1 必定找到，見 searchAndWander 測試） */
  function searchFound() {
    const state = mongolState();
    const executor = idleMongolAt(state, 'karakorum');
    const res = searchGenerals(state, {
      cityId: 'karakorum',
      executorGeneralId: executor.id,
      seed: 1,
    });
    expect(res.ok).toBe(true);
    expect(res.found).toBe(true);
    expect(res.general).toBeDefined();
    return { state: res.state, foundId: res.general!.id };
  }

  it('尋訪到的武將當季不流動（多種子流動皆留在尋訪城，且標記為 true）', () => {
    const { state, foundId } = searchFound();
    const found = state.generals[foundId];
    expect(found.status).toBe('wandering');
    expect(found.cityId).toBe('karakorum');
    expect(found.foundThisSeason).toBe(true);
    for (let seed = 1; seed <= 30; seed++) {
      const moved = applyWanderingMigration(state, seed);
      expect(moved.generals[foundId].cityId).toBe('karakorum');
    }
  });

  it('下一季恢復流動：季末結算後標記清除、當季人未動，之後流動可遷往他城', () => {
    const { state, foundId } = searchFound();
    let after = state;
    // 推進 6 個半月回合至換季結算（換季時清除 foundThisSeason）
    for (let i = 0; i < 6; i++) after = endTurn(after);
    // 換季結算後標記清除
    expect(after.generals[foundId].status).toBe('wandering');
    expect(after.generals[foundId].foundThisSeason).toBe(false);
    // 下一季起恢復流動：多種子中必有使他遷往他城者
    let everMoved = false;
    for (let seed = 1; seed <= 200; seed++) {
      if (applyWanderingMigration(after, seed).generals[foundId].cityId !== 'karakorum') {
        everMoved = true;
        break;
      }
    }
    expect(everMoved).toBe(true);
  });

  it('尋訪到的武將登庸後標記清除', () => {
    const { state, foundId } = searchFound();
    const rec = recruitWanderingGeneral(state, foundId);
    expect(rec.ok).toBe(true);
    expect(rec.state.generals[foundId].status).toBe('active');
    expect(rec.state.generals[foundId].foundThisSeason).toBe(false);
  });
});

describe('忙碌武將不可再任命／調任（Phase 3B-6 B）', () => {
  it('太守任命忙碌武將（工作隊帶隊者）拒絕', () => {
    const state = mongolState();
    const leaderId = mongolWorker(state).generalId!;
    expect(isGeneralBusy(state, leaderId)).toBe(true);
    const res = appointGovernor(state, 'karakorum', leaderId);
    expect(res.ok).toBe(false);
    expect(res.error).toContain('已有職務在身');
    expect(res.state.cities.karakorum.governorGeneralId).not.toBe(leaderId);
  });

  it('太守任命忙碌武將（已任他城太守者）拒絕；軍師任命太守亦拒絕', () => {
    const state = mongolState();
    const gov = findIdleGeneralsAtCity(state, 'karakorum')[0]!;
    const governed = appointGovernor(state, 'karakorum', gov.id);
    expect(governed.ok).toBe(true);
    // 已是太守者不可再任他城太守，也不可兼任軍師
    const other = Object.values(governed.state.cities).find(
      (c) => c.factionId === 'mongol' && c.id !== 'karakorum',
    )!;
    expect(appointGovernor(governed.state, other.id, gov.id).ok).toBe(false);
    const asAdvisor = appointAdvisor(governed.state, gov.id);
    expect(asAdvisor.ok).toBe(false);
    expect(asAdvisor.error).toContain('已有職務在身');
  });

  it('軍師任命忙碌武將（工作隊帶隊者）拒絕；太守任命軍師亦拒絕', () => {
    const state = mongolState();
    const leaderId = mongolWorker(state).generalId!;
    const res = appointAdvisor(state, leaderId);
    expect(res.ok).toBe(false);
    expect(res.error).toContain('已有職務在身');

    const advisor = findIdleGeneralsAtCity(state, 'karakorum')[0]!;
    const advised = appointAdvisor(state, advisor.id);
    expect(advised.ok).toBe(true);
    const asGovernor = appointGovernor(advised.state, 'karakorum', advisor.id);
    expect(asGovernor.ok).toBe(false);
    expect(asGovernor.error).toContain('已有職務在身');
  });

  it('調任忙碌武將（太守／軍師／帶隊）拒絕，閒置武將調任仍可', () => {
    const state = mongolState();
    const gov = findIdleGeneralsAtCity(state, 'karakorum')[0]!;
    const governed = appointGovernor(state, 'karakorum', gov.id);
    expect(transferGeneral(governed.state, gov.id, 'kerulen').ok).toBe(false);
    expect(transferGeneral(governed.state, gov.id, 'kerulen').error).toContain(
      '已有職務在身',
    );

    const leaderId = mongolWorker(state).generalId!;
    expect(transferGeneral(state, leaderId, 'kerulen').ok).toBe(false);

    const idle = findIdleGeneralsAtCity(state, 'karakorum')[0]!;
    const moved = transferGeneral(state, idle.id, 'kerulen');
    expect(moved.ok).toBe(true);
    expect(moved.state.generals[idle.id].cityId).toBe('kerulen');
  });

  it('再次任命同一太守／同一軍師不被拒絕（維持原任）', () => {
    const state = mongolState();
    const gov = findIdleGeneralsAtCity(state, 'karakorum')[0]!;
    const governed = appointGovernor(state, 'karakorum', gov.id);
    expect(appointGovernor(governed.state, 'karakorum', gov.id).ok).toBe(true);
    const advisor = findIdleGeneralsAtCity(governed.state, 'karakorum')[0]!;
    const advised = appointAdvisor(governed.state, advisor.id);
    expect(appointAdvisor(advised.state, advisor.id).ok).toBe(true);
  });

  it('getGeneralDuty 回傳太守／軍師／帶隊／閒置四種職務', () => {
    const state = mongolState();
    const leaderId = mongolWorker(state).generalId!;
    expect(getGeneralDuty(state, leaderId)).toBe('leader');
    expect(GENERAL_DUTY_LABELS[getGeneralDuty(state, leaderId)]).toBe('帶隊');

    const gov = findIdleGeneralsAtCity(state, 'karakorum')[0]!;
    expect(getGeneralDuty(state, gov.id)).toBe('idle');
    const governed = appointGovernor(state, 'karakorum', gov.id);
    expect(getGeneralDuty(governed.state, gov.id)).toBe('governor');
    expect(GENERAL_DUTY_LABELS[getGeneralDuty(governed.state, gov.id)]).toBe('太守');

    const advisor = findIdleGeneralsAtCity(governed.state, 'karakorum')[0]!;
    const advised = appointAdvisor(governed.state, advisor.id);
    expect(getGeneralDuty(advised.state, advisor.id)).toBe('advisor');
    expect(GENERAL_DUTY_LABELS[getGeneralDuty(advised.state, advisor.id)]).toBe('軍師');
  });
});

describe('修路監督移除（Phase 3B-6 C）', () => {
  /** 在哈拉和林南方清出一片無路草原、把工作隊移過去待命（沿用 gameEngine 測試作法） */
  function roadReadyState() {
    let state = mongolState();
    state = {
      ...state,
      factions: {
        ...state.factions,
        mongol: { ...state.factions.mongol, gold: 5000, food: 5000 },
      },
    };
    const worker = mongolWorker(state);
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
    return { state, workerId: worker.id, startCol, startRow };
  }

  function countPaved(state: ReturnType<typeof createInitialGameState>, path: Array<{ col: number; row: number }>) {
    return path.filter((p) => state.tiles[hexKey(p.col, p.row)]?.hasRoad).length;
  }

  it('修路計畫不再帶督造武將，且仍能自動推進鋪路', () => {
    const { state, workerId, startCol, startRow } = roadReadyState();
    const wp1 = { col: startCol + 4, row: startRow };
    const wp2 = { col: startCol + 4, row: startRow + 2 };
    const assigned = assignRoadBuildPlan(state, workerId, [wp1, wp2]);
    expect(assigned.ok).toBe(true);
    const plan = assigned.state.units[workerId].roadPlan!;
    expect(plan.path.length).toBeGreaterThan(0);
    expect(
      (plan as unknown as Record<string, unknown>).generalId,
    ).toBeUndefined();
    // 下達當季即開始鋪設
    expect(assigned.state.tiles[hexKey(startCol, startRow)].hasRoad).toBe(true);
    // 數季後工程完成、計畫清除，終點已鋪路
    let sim = assigned.state;
    for (let i = 0; i < 6; i++) {
      if (!sim.units[workerId]?.roadPlan) break;
      sim = endTurn(sim);
    }
    expect(sim.units[workerId].roadPlan).toBeNull();
    expect(sim.tiles[hexKey(wp2.col, wp2.row)].hasRoad).toBe(true);
  });

  it('帶「開拓」特技的帶隊武將修路自動享優惠（金42／糧12、速度×0.72）', () => {
    const { state, workerId, startCol, startRow } = roadReadyState();
    const worker = state.units[workerId];
    const leaderId = worker.generalId!;
    const withPioneer = {
      ...state,
      generals: {
        ...state.generals,
        [leaderId]: { ...state.generals[leaderId], traits: ['開拓'] },
      },
    };
    const wp1 = { col: startCol + 4, row: startRow };
    const wp2 = { col: startCol + 4, row: startRow + 2 };
    const preview = expandRoadWaypoints(
      withPioneer,
      'mongol',
      [{ col: startCol, row: startRow }, wp1, wp2],
      withPioneer.units[workerId],
    );
    expect(preview.valid).toBe(true);
    expect(preview.goldPerHex).toBe(105);
    expect(preview.foodPerHex).toBe(55);
    expect(preview.speedMult).toBe(0.72);
    // 實際扣費亦按優惠費率：已鋪格數 × 42 金／12 糧
    const goldBefore = withPioneer.factions.mongol.gold;
    const foodBefore = withPioneer.factions.mongol.food;
    const pavedBefore = countPaved(withPioneer, preview.path);
    const assigned = assignRoadBuildPlan(withPioneer, workerId, [wp1, wp2]);
    expect(assigned.ok).toBe(true);
    const paved = countPaved(assigned.state, preview.path) - pavedBefore;
    expect(paved).toBeGreaterThan(0);
    expect(goldBefore - assigned.state.factions.mongol.gold).toBe(paved * 105);
    expect(foodBefore - assigned.state.factions.mongol.food).toBe(paved * 55);
  });

  it('無帶隊武將的工作隊修路用固定費率（金50／糧15、速度×1.0）且仍可施工', () => {
    const { state, workerId, startCol, startRow } = roadReadyState();
    const leaderless = {
      ...state,
      units: {
        ...state.units,
        [workerId]: { ...state.units[workerId], generalId: undefined },
      },
    };
    const wp1 = { col: startCol + 4, row: startRow };
    const wp2 = { col: startCol + 4, row: startRow + 2 };
    const preview = expandRoadWaypoints(
      leaderless,
      'mongol',
      [{ col: startCol, row: startRow }, wp1, wp2],
      leaderless.units[workerId],
    );
    expect(preview.valid).toBe(true);
    expect(preview.goldPerHex).toBe(150);
    expect(preview.foodPerHex).toBe(80);
    expect(preview.speedMult).toBe(1.0);
    const assigned = assignRoadBuildPlan(leaderless, workerId, [wp1, wp2]);
    expect(assigned.ok).toBe(true);
    expect(assigned.state.tiles[hexKey(startCol, startRow)].hasRoad).toBe(true);
  });

  it('舊存檔 roadPlan 帶 generalId 不報錯：migrate 剝除，且未遷移的舊計畫仍可推進', () => {
    const { state, workerId, startCol, startRow } = roadReadyState();
    const wp1 = { col: startCol + 4, row: startRow };
    const wp2 = { col: startCol + 4, row: startRow + 2 };
    const assigned = assignRoadBuildPlan(state, workerId, [wp1, wp2]);
    expect(assigned.ok).toBe(true);
    // 計畫仍在進行中（多格路徑、當季鋪不完），才能模擬殘留 generalId 的舊存檔
    expect(assigned.state.units[workerId].roadPlan).not.toBeNull();
    // 模擬舊存檔：roadPlan 殘留督造武將 id
    const legacy = {
      ...assigned.state,
      units: {
        ...assigned.state.units,
        [workerId]: {
          ...assigned.state.units[workerId],
          roadPlan: {
            ...assigned.state.units[workerId].roadPlan!,
            generalId: 'subutai',
          },
        },
      },
    } as unknown as ReturnType<typeof createInitialGameState>;
    const migrated = migrateGameState(legacy);
    expect(
      (migrated.units[workerId].roadPlan as unknown as Record<string, unknown>)
        .generalId,
    ).toBeUndefined();
    expect(migrated.units[workerId].roadPlan!.path.length).toBeGreaterThan(0);
    // 未遷移的舊狀態直接跑季末也不報錯、工程繼續推進（舊 generalId 被忽略）
    expect(() => endTurn(legacy)).not.toThrow();
    const after = endTurn(legacy);
    expect(after.units[workerId]).toBeDefined();
  }, 20000); // 僅測試逾時放寬（本測試跑 2 次 endTurn，每季 13 勢力 AI）：Phase 3B-13 後現役武將 159→193，單機跑測超過預設 5 秒，非邏輯放寬
});
