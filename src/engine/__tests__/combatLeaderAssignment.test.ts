import { describe, expect, it } from 'vitest';
import {
  assignGeneralToUnit,
  createInitialGameState,
  disbandLeaderlessUnits,
  DISBAND_POPULATION_RETURN,
  endTurn,
  findIdleGeneralsAtCity,
  isGeneralBusy,
} from '../gameEngine';
import type { GameState, Unit } from '../../types/game';

/**
 * 戰鬥部隊指派帶隊武將（Phase 3B-16）與無將即解散（Phase 3B-21）：
 * assignGeneralToUnit，以及 disbandLeaderlessUnits（戰鬥部隊與工作隊統一解散）、
 * endTurn 的季末掃描。單獨卸任已取消，改為 replaceUnitLeader 更換帶隊武將，
 * 另見 noLeaderlessUnits.test.ts。玩家招募時指派與事後指派的另一條路
 * （assignUnitLeader）另見 combatUnitLeader.test.ts；兩者共用 isGeneralBusy
 * 忙碌判定。
 */

function leaderlessCombatUnit(state: GameState, unitId = 'u_test_cav'): GameState {
  const city = state.cities.karakorum;
  const unit: Unit = {
    id: unitId,
    name: '測試輕騎',
    type: 'mongol_light_cav',
    factionId: 'mongol',
    homeCityId: 'karakorum',
    col: city.col,
    row: city.row,
    ap: 5,
    maxAp: 5,
    strength: 100,
  };
  return { ...state, units: { ...state.units, [unit.id]: unit } };
}

function idleGeneralAtKarakorum(state: GameState) {
  const idle = findIdleGeneralsAtCity(state, 'karakorum');
  expect(idle.length).toBeGreaterThan(0);
  return idle[0];
}

describe('assignGeneralToUnit', () => {
  it('指派成功：unit.generalId 正確，武將變忙碌，cityId 維持該城', () => {
    const base = leaderlessCombatUnit(createInitialGameState());
    const general = idleGeneralAtKarakorum(base);
    const res = assignGeneralToUnit(base, 'u_test_cav', general.id);
    expect(res.ok).toBe(true);
    const unit = res.state.units.u_test_cav;
    expect(unit.generalId).toBe(general.id);
    expect(isGeneralBusy(res.state, general.id)).toBe(true);
    expect(res.state.generals[general.id].cityId).toBe('karakorum');
  });

  it('忙碌武將不可指派（開局工作隊帶隊者）', () => {
    const base = leaderlessCombatUnit(createInitialGameState());
    const worker = Object.values(base.units).find(
      (u) => u.type === 'worker' && u.factionId === 'mongol' && u.generalId,
    );
    expect(worker?.generalId).toBeTruthy();
    const res = assignGeneralToUnit(base, 'u_test_cav', worker!.generalId!);
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/已有職務在身/);
    expect(res.state.units.u_test_cav.generalId).toBeUndefined();
  });

  it('非駐紮該城的武將不可指派', () => {
    const base = leaderlessCombatUnit(createInitialGameState());
    const other = Object.values(base.generals).find(
      (g) => g.status === 'active' && g.factionId === 'mongol' && g.cityId !== 'karakorum',
    );
    expect(other).toBeTruthy();
    const res = assignGeneralToUnit(base, 'u_test_cav', other!.id);
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/駐紮於「哈拉和林」/);
    expect(res.state.units.u_test_cav.generalId).toBeUndefined();
  });

  it('他勢力武將不可指派', () => {
    const base = leaderlessCombatUnit(createInitialGameState());
    const song = Object.values(base.generals).find(
      (g) => g.status === 'active' && g.factionId === 'song',
    );
    expect(song).toBeTruthy();
    const res = assignGeneralToUnit(base, 'u_test_cav', song!.id);
    expect(res.ok).toBe(false);
    expect(res.state.units.u_test_cav.generalId).toBeUndefined();
  });

  it('部隊已有帶隊武將時不可再指派', () => {
    const base = leaderlessCombatUnit(createInitialGameState());
    const first = idleGeneralAtKarakorum(base);
    const ok = assignGeneralToUnit(base, 'u_test_cav', first.id);
    expect(ok.ok).toBe(true);
    const second = findIdleGeneralsAtCity(ok.state, 'karakorum')[0];
    expect(second).toBeTruthy();
    const res = assignGeneralToUnit(ok.state, 'u_test_cav', second.id);
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/已有帶隊武將/);
    expect(res.state.units.u_test_cav.generalId).toBe(first.id);
  });

  it('部隊不在自家都市格上時不可指派', () => {
    const base = leaderlessCombatUnit(createInitialGameState());
    const city = base.cities.karakorum;
    // 找一個相鄰且無都市的格子
    let target: { col: number; row: number } | undefined;
    for (const [dc, dr] of [[1, 0], [0, 1], [-1, 0], [0, -1], [2, 0], [0, 2]]) {
      const key = `${city.col + dc},${city.row + dr}`;
      const tile = base.tiles[key];
      if (tile && !tile.cityId) {
        target = { col: city.col + dc, row: city.row + dr };
        break;
      }
    }
    expect(target).toBeTruthy();
    const moved: GameState = {
      ...base,
      units: {
        ...base.units,
        u_test_cav: { ...base.units.u_test_cav, col: target!.col, row: target!.row },
      },
    };
    const general = idleGeneralAtKarakorum(moved);
    const res = assignGeneralToUnit(moved, 'u_test_cav', general.id);
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/都市格/);
  });

  it('工作隊不可事後指派／更換帶隊武將', () => {
    const base = createInitialGameState();
    const worker = Object.values(base.units).find(
      (u) => u.type === 'worker' && u.factionId === 'mongol',
    );
    expect(worker).toBeTruthy();
    const general = idleGeneralAtKarakorum(base);
    const res = assignGeneralToUnit(base, worker!.id, general.id);
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/工作隊/);
  });

  it('不存在的部隊／武將拒絕且不改狀態', () => {
    const base = leaderlessCombatUnit(createInitialGameState());
    const general = idleGeneralAtKarakorum(base);
    expect(assignGeneralToUnit(base, 'no_such_unit', general.id).ok).toBe(false);
    expect(assignGeneralToUnit(base, 'u_test_cav', 'no_such_general').ok).toBe(false);
    expect(base.units.u_test_cav.generalId).toBeUndefined();
  });
});

describe('disbandLeaderlessUnits（戰鬥部隊，Phase 3B-21）', () => {
  function stateWithDeadLeader(): { state: GameState; leaderId: string } {
    const base = leaderlessCombatUnit(createInitialGameState());
    const general = idleGeneralAtKarakorum(base);
    const assigned = assignGeneralToUnit(base, 'u_test_cav', general.id);
    expect(assigned.ok).toBe(true);
    const state: GameState = {
      ...assigned.state,
      generals: {
        ...assigned.state.generals,
        [general.id]: { ...assigned.state.generals[general.id], status: 'deceased' },
      },
    };
    return { state, leaderId: general.id };
  }

  it('帶隊武將已故時部隊就地解散、400 人口加回出發城市，不留死連結', () => {
    const { state } = stateWithDeadLeader();
    const popBefore = state.cities.karakorum.population;
    const next = disbandLeaderlessUnits(state);
    expect(next.units.u_test_cav).toBeUndefined();
    expect(next.cities.karakorum.population).toBe(popBefore + DISBAND_POPULATION_RETURN);
    expect(next.logs.map((l) => l.text).join('\n')).toContain('就地解散');
  });

  it('工作隊帶隊武將已故時同樣解散（統一規則，不再分開處理）', () => {
    const { state, leaderId } = stateWithDeadLeader();
    const worker = Object.values(state.units).find(
      (u) => u.type === 'worker' && u.factionId === 'mongol' && u.generalId,
    );
    expect(worker?.generalId).toBeTruthy();
    const withDeadWorkerLeader: GameState = {
      ...state,
      generals: {
        ...state.generals,
        [worker!.generalId!]: {
          ...state.generals[worker!.generalId!],
          status: 'deceased',
        },
      },
    };
    const next = disbandLeaderlessUnits(withDeadWorkerLeader);
    expect(next.units.u_test_cav).toBeUndefined();
    expect(next.units[worker!.id]).toBeUndefined();
    expect(leaderId).toBeTruthy();
  });

  it('endTurn 整合：帶隊武將已故時，結算後部隊已解散', () => {
    const { state } = stateWithDeadLeader();
    const next = endTurn(state);
    expect(next.units.u_test_cav).toBeUndefined();
  }, 20000);
});

describe('AI 不再為無將戰鬥部隊指派（Phase 3B-21）', () => {
  it('endTurn 不報錯，且無將的 AI 戰鬥部隊於季末解散、不補指派', () => {
    const base = createInitialGameState();
    // 找一個有閒置武將駐紮的宋城
    let songCity = Object.values(base.cities).find(
      (c) => c.factionId === 'song' && findIdleGeneralsAtCity(base, c.id).length > 0,
    );
    expect(songCity).toBeTruthy();
    const unit: Unit = {
      id: 'u_ai_test',
      name: '測試宋軍',
      type: 'chinese_crossbow',
      factionId: 'song',
      homeCityId: songCity!.id,
      col: songCity!.col,
      row: songCity!.row,
      ap: 5,
      maxAp: 5,
      strength: 100,
    };
    const state: GameState = {
      ...base,
      units: { ...base.units, [unit.id]: unit },
    };
    const next = endTurn(state);
    expect(next.units.u_ai_test).toBeUndefined();
    expect(songCity!.id).toBeTruthy();
  }, 20000);
});
