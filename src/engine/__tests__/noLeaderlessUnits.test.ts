/**
 * Phase 3B-21 — 無將即解散測試。
 * 覆蓋：開局每勢力 1 支帶隊工作隊、無戰鬥部隊（邊疆聯盟由斯特凡·尼曼雅二世
 * 移駐薩萊帶隊）；自創勢力有／無家臣的兩種開局；季末解散＋400 人口加回
 * （戰鬥部隊主將死亡、兩支同城＋800、商隊不受影響）；更換帶隊武將
 * replaceUnitLeader（成功與各項拒絕）；手動解散不加人口。
 */
import { describe, expect, it } from 'vitest';
import { CUSTOM_PORTRAITS } from '../../data/assets';
import {
  createInitialGameState,
  disbandLeaderlessUnits,
  disbandUnit,
  dispatchCaravan,
  endTurn,
  findIdleGeneralsAtCity,
  isGeneralBusy,
  recruitUnit,
  replaceUnitLeader,
  DISBAND_POPULATION_RETURN,
} from '../gameEngine';
import type {
  CustomFactionDraft,
  CustomGeneralDraft,
  GameState,
} from '../../types/game';

function immortalMongolState(): GameState {
  return createInitialGameState('mongol', 'style_a', { lifespanMode: 'immortal' });
}

function karakorum(state: GameState) {
  return state.cities['karakorum'];
}

/** 在哈拉和林招募一支輕騎巡邏隊（須指派武將），回傳更新後的狀態與部隊。 */
function recruitMongolScout(state: GameState): { state: GameState; unitId: string } {
  const idle = findIdleGeneralsAtCity(state, 'karakorum');
  const res = recruitUnit(state, 'karakorum', 'scout', idle[0]?.id);
  if (!res.ok) throw new Error(`recruit scout failed: ${res.error}`);
  const unit = Object.values(res.state.units).find(
    (u) => u.factionId === 'mongol' && u.type === 'scout' && u.generalId === idle[0]?.id,
  )!;
  return { state: res.state, unitId: unit.id };
}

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
  combat: 85,
  intellect: 80,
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

function customFactionDraft(retainerIds: string[]): CustomFactionDraft {
  return {
    name: '天策新朝',
    culture: 'north_chinese',
    regionTag: 'chinese',
    color: '#d4a13d',
    accentColor: '#fae19e',
    rulerId: rulerDraft.id,
    retainerIds,
    startMode: 'new_city',
    startCol: 180,
    startRow: 77,
    capitalName: '昇龍城',
  };
}

describe('開局：每勢力 1 支帶隊工作隊、無戰鬥部隊', () => {
  it('13 勢力各 1 支工作隊，皆有帶隊武將（現役、非君主、駐紮都城）', () => {
    const state = immortalMongolState();
    const units = Object.values(state.units);
    expect(units).toHaveLength(Object.keys(state.factions).length);
    expect(units.every((u) => u.type === 'worker')).toBe(true);
    for (const unit of units) {
      expect(unit.generalId).toBeDefined();
      const leader = state.generals[unit.generalId!];
      expect(leader.status).toBe('active');
      expect(leader.isRuler).toBe(false);
      expect(leader.factionId).toBe(unit.factionId);
      const capital = Object.values(state.cities).find(
        (c) => c.factionId === unit.factionId,
      )!;
      expect(leader.cityId).toBe(capital.id);
      expect(unit.homeCityId).toBe(capital.id);
    }
  });

  it('邊疆聯盟工作隊帶隊為聖薩瓦，移駐薩萊', () => {
    const state = immortalMongolState();
    const frontierWorker = Object.values(state.units).find(
      (u) => u.factionId === 'frontier' && u.type === 'worker',
    )!;
    expect(frontierWorker).toBeDefined();
    const leader = state.generals[frontierWorker.generalId!];
    // 都城薩萊開局無人駐紮，取最近的現役非君主武將移駐：
    // 基輔眾將距薩萊皆 26 格，以政治決勝（聖薩瓦政治 90 最高）
    expect(leader.name).toBe('聖薩瓦');
    expect(leader.cityId).toBe('sarai');
    expect(frontierWorker.homeCityId).toBe('sarai');
    expect(frontierWorker.col).toBe(state.cities['sarai'].col);
    expect(frontierWorker.row).toBe(state.cities['sarai'].row);
  });
});

describe('自創勢力開局', () => {
  it('有家臣：自創勢力開局 1 支帶隊工作隊（家臣帶隊），無戰鬥部隊', () => {
    const state = createInitialGameState('custom_player', 'style_a', {
      lifespanMode: 'immortal',
      customGenerals: [rulerDraft, retainerDraft],
      customFaction: customFactionDraft([retainerDraft.id]),
    });
    const units = Object.values(state.units).filter(
      (u) => u.factionId === 'custom_player',
    );
    expect(units).toHaveLength(1);
    expect(units[0].type).toBe('worker');
    expect(units[0].generalId).toBe(retainerDraft.id);
    const leader = state.generals[retainerDraft.id];
    expect(leader.status).toBe('active');
    expect(leader.factionId).toBe('custom_player');
    expect(leader.cityId).toBe('custom_capital');
  });

  it('無家臣：自創勢力開局沒有任何部隊（絕不留無將之兵）', () => {
    const state = createInitialGameState('custom_player', 'style_a', {
      lifespanMode: 'immortal',
      customGenerals: [rulerDraft],
      customFaction: customFactionDraft([]),
    });
    const units = Object.values(state.units).filter(
      (u) => u.factionId === 'custom_player',
    );
    expect(units).toHaveLength(0);
    expect(state.factions['custom_player'].isPlayer).toBe(true);
    expect(state.cities['custom_capital']).toBeDefined();
  });
});

describe('季末解散＋人口加回', () => {
  it(
    '戰鬥部隊主將死亡：季末就地解散，400 人口加回出發城市',
    () => {
      const recruited = recruitMongolScout(immortalMongolState());
      let state = recruited.state;
      const unit = state.units[recruited.unitId];
      const leaderId = unit.generalId!;
      // 對照組：主將活著跑一季（都市人口自然成長相同），差值應正好是 400
      const control = endTurn(state);
      // 主將戰死（季末結算前）
      state = {
        ...state,
        generals: {
          ...state.generals,
          [leaderId]: { ...state.generals[leaderId], status: 'deceased' },
        },
      };
      const after = endTurn(state);
      expect(after.units[recruited.unitId]).toBeUndefined();
      expect(karakorum(after).population).toBe(
        karakorum(control).population + DISBAND_POPULATION_RETURN,
      );
      expect(after.logs.some((l) => l.text.includes('就地解散'))).toBe(true);
    },
    20000,
  );

  it('兩支同城部隊主將皆亡：各加回 400，共＋800', () => {
    const first = recruitMongolScout(immortalMongolState());
    const second = recruitMongolScout(first.state);
    let state = second.state;
    const popBefore = karakorum(state).population;
    const generals = { ...state.generals };
    for (const unitId of [first.unitId, second.unitId]) {
      const leaderId = state.units[unitId].generalId!;
      generals[leaderId] = { ...generals[leaderId], status: 'deceased' };
    }
    state = { ...state, generals };
    const after = disbandLeaderlessUnits(state);
    expect(after.units[first.unitId]).toBeUndefined();
    expect(after.units[second.unitId]).toBeUndefined();
    expect(karakorum(after).population).toBe(
      popBefore + DISBAND_POPULATION_RETURN * 2,
    );
  });

  it(
    '商隊不受解散掃描影響：主將死亡的部隊解散，商隊仍在',
    () => {
      const dispatched = dispatchCaravan(immortalMongolState(), 'karakorum', 'zhongdu');
      expect(dispatched.ok).toBe(true);
      const caravanIds = Object.keys(dispatched.state.caravans);
      expect(caravanIds.length).toBe(1);
      const recruited = recruitMongolScout(dispatched.state);
      let state = recruited.state;
      const leaderId = state.units[recruited.unitId].generalId!;
      state = {
        ...state,
        generals: {
          ...state.generals,
          [leaderId]: { ...state.generals[leaderId], status: 'deceased' },
        },
      };
      const after = endTurn(state);
      expect(after.units[recruited.unitId]).toBeUndefined();
      // AI 各勢力在季末也會派商隊，只斷言我方商隊仍在（解散掃描不動商隊）
      expect(after.caravans[caravanIds[0]]).toBeDefined();
    },
    20000,
  );
});

describe('更換帶隊武將 replaceUnitLeader', () => {
  /** 把一支蒙古巡邏隊移到哈拉和林城格上（工作隊先讓位到鄰格）。 */
  function scoutOnCapital(): { state: GameState; unitId: string } {
    const recruited = recruitMongolScout(immortalMongolState());
    let state = recruited.state;
    const unit = state.units[recruited.unitId];
    const worker = Object.values(state.units).find(
      (u) => u.factionId === 'mongol' && u.type === 'worker',
    )!;
    const city = karakorum(state);
    const neighbor = { col: city.col + 1, row: city.row };
    state = {
      ...state,
      units: {
        ...state.units,
        [worker.id]: { ...worker, col: neighbor.col, row: neighbor.row },
        [unit.id]: { ...unit, col: city.col, row: city.row },
      },
    };
    return { state, unitId: unit.id };
  }

  it('成功更換：新將接手，舊將回城恢復閒置，部隊不解散', () => {
    const { state, unitId } = scoutOnCapital();
    const unit = state.units[unitId];
    const oldLeaderId = unit.generalId!;
    const idle = findIdleGeneralsAtCity(state, 'karakorum').filter(
      (g) => g.id !== oldLeaderId,
    );
    expect(idle.length).toBeGreaterThan(0);
    const res = replaceUnitLeader(state, unitId, idle[0].id);
    expect(res.ok).toBe(true);
    expect(res.state.units[unitId].generalId).toBe(idle[0].id);
    expect(res.state.generals[oldLeaderId].cityId).toBe('karakorum');
    expect(isGeneralBusy(res.state, oldLeaderId)).toBe(false);
    expect(isGeneralBusy(res.state, idle[0].id)).toBe(true);
    expect(res.state.logs[0].text).toContain('更換帶隊武將');
  });

  it('工作隊不可更換帶隊武將', () => {
    const state = immortalMongolState();
    const worker = Object.values(state.units).find(
      (u) => u.factionId === 'mongol' && u.type === 'worker',
    )!;
    const idle = findIdleGeneralsAtCity(state, 'karakorum').filter(
      (g) => g.id !== worker.generalId,
    );
    const res = replaceUnitLeader(state, worker.id, idle[0]?.id ?? 'nope');
    expect(res.ok).toBe(false);
    expect(res.error).toContain('工作隊');
  });

  it('部隊不在都市格上時拒絕更換', () => {
    const recruited = recruitMongolScout(immortalMongolState());
    const state = recruited.state;
    const unit = state.units[recruited.unitId];
    const idle = findIdleGeneralsAtCity(state, 'karakorum').filter(
      (g) => g.id !== unit.generalId,
    );
    const res = replaceUnitLeader(state, recruited.unitId, idle[0]?.id ?? 'nope');
    expect(res.ok).toBe(false);
    expect(res.error).toContain('都市格');
  });

  it('接任武將忙碌、非駐紮該城、同一人、部隊不存在時皆拒絕', () => {
    const { state, unitId } = scoutOnCapital();
    const unit = state.units[unitId];
    const oldLeaderId = unit.generalId!;
    // 忙碌：開局工作隊的帶隊武將
    const worker = Object.values(state.units).find(
      (u) => u.factionId === 'mongol' && u.type === 'worker',
    )!;
    const busy = replaceUnitLeader(state, unitId, worker.generalId!);
    expect(busy.ok).toBe(false);
    expect(busy.error).toContain('已有職務');
    // 非駐紮該城：蒙古現役武將但不在哈拉和林
    const elsewhere = Object.values(state.generals).find(
      (g) =>
        g.factionId === 'mongol' &&
        g.status === 'active' &&
        g.cityId !== 'karakorum' &&
        !isGeneralBusy(state, g.id),
    );
    if (elsewhere) {
      const res = replaceUnitLeader(state, unitId, elsewhere.id);
      expect(res.ok).toBe(false);
      expect(res.error).toContain('駐紮於');
    }
    // 同一人
    const same = replaceUnitLeader(state, unitId, oldLeaderId);
    expect(same.ok).toBe(false);
    expect(same.error).toContain('已經是');
    // 部隊不存在
    const missing = replaceUnitLeader(state, 'no_such_unit', oldLeaderId);
    expect(missing.ok).toBe(false);
    expect(missing.error).toContain('找不到指定部隊');
  });
});

describe('手動解散不加人口', () => {
  it('手動解散開局工作隊：人口不變，帶隊武將回最近自家城市', () => {
    const state = immortalMongolState();
    const worker = Object.values(state.units).find(
      (u) => u.factionId === 'mongol' && u.type === 'worker',
    )!;
    const leaderId = worker.generalId!;
    const popBefore = karakorum(state).population;
    const res = disbandUnit(state, worker.id);
    expect(res.ok).toBe(true);
    expect(res.state.units[worker.id]).toBeUndefined();
    expect(karakorum(res.state).population).toBe(popBefore);
    expect(res.state.generals[leaderId].status).toBe('active');
    expect(res.state.generals[leaderId].cityId).toBe('karakorum');
    expect(res.returnedGeneral?.id).toBe(leaderId);
  });
});
