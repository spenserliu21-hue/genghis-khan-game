import { describe, expect, it } from 'vitest';
import {
  createInitialGameState,
  endTurn,
  evaluateCityDefensePosture,
  findIdleGeneralsAtCity,
  relationKey,
} from '../engine/gameEngine';
import type { GameState, Unit } from '../types/game';
import { getNeighbors, hexDistance } from '../utils/hex';

function addThreatUnit(
  state: GameState,
  id: string,
  factionId: string,
  col: number,
  row: number,
  strength: number,
  type: Unit['type'] = 'mongol_light_cav'
): GameState {
  const cap = Object.values(state.cities).find((c) => c.factionId === factionId)!;
  const gen = findIdleGeneralsAtCity(state, cap.id)[0] ?? Object.values(state.generals).find((g) => g.factionId === factionId)!;
  return {
    ...state,
    units: {
      ...state.units,
      [id]: {
        id,
        name: `威脅部隊_${id}`,
        type,
        factionId,
        generalId: gen.id,
        homeCityId: cap.id,
        col,
        row,
        ap: 6,
        maxAp: 6,
        strength,
      },
    },
  };
}

describe('AI 智慧守城態勢判斷（集中兵力守城 vs 出城野戰）與真實攻城戰觸發', () => {
  it('強敵（無攻城械）逼近高城防大城或兵力處劣勢時，判斷為 hold_siege', () => {
    let state = createInitialGameState('mongol', 'style_a', { lifespanMode: 'immortal' });
    const zd = state.cities.zhongdu;
    state = {
      ...state,
      relations: {
        ...state.relations,
        [relationKey('jin', 'mongol')]: { value: -60, status: 'war' },
      },
    };
    state = addThreatUnit(state, 't_big_1', 'mongol', zd.col - 4, zd.row, 15000, 'mongol_light_cav');
    state = addThreatUnit(state, 't_big_2', 'mongol', zd.col - 5, zd.row, 12000, 'kheshig_guard');

    const evalRes = evaluateCityDefensePosture(state, 'zhongdu');
    expect(evalRes.posture).toBe('hold_siege');
    expect(evalRes.enemyHasSiege).toBe(false);
    expect(evalRes.siegeScore).toBeGreaterThanOrEqual(evalRes.fieldScore);
  });

  it('僅有小股斥候或壓倒性優勢時，判斷為 field_sortie', () => {
    let state = createInitialGameState('mongol', 'style_a', { lifespanMode: 'immortal' });
    const zd = state.cities.zhongdu;
    state = addThreatUnit(state, 't_scout', 'mongol', zd.col - 4, zd.row, 100, 'scout');

    const evalRes = evaluateCityDefensePosture(state, 'zhongdu');
    expect(evalRes.posture).toBe('field_sortie');
    expect(evalRes.fieldScore).toBeGreaterThan(evalRes.siegeScore);
  });

  it('hold_siege 模式下 AI 集中多部曲守軍並固守城門 1 格內，不派出「迎擊軍團」亂衝', () => {
    let state = createInitialGameState('mongol', 'style_a', { lifespanMode: 'immortal' });
    const zd = state.cities.zhongdu;
    state = {
      ...state,
      factions: {
        ...state.factions,
        jin: { ...state.factions.jin, gold: 5000, food: 5000 },
      },
      relations: {
        ...state.relations,
        [relationKey('jin', 'mongol')]: { value: -60, status: 'war' },
      },
    };
    state = addThreatUnit(state, 't_strong_1', 'mongol', zd.col - 5, zd.row, 16000, 'kheshig_guard');
    state = addThreatUnit(state, 't_strong_2', 'mongol', zd.col - 6, zd.row, 12000, 'mongol_light_cav');
    expect(evaluateCityDefensePosture(state, 'zhongdu').posture).toBe('hold_siege');

    const after = endTurn(state);
    const jinNearby = Object.values(after.units).filter(
      (u) =>
        u.factionId === 'jin' &&
        u.type !== 'worker' &&
        u.type !== 'warship' &&
        u.homeCityId === 'zhongdu'
    );
    expect(jinNearby.length).toBeGreaterThanOrEqual(1);
    expect(jinNearby.some((u) => u.name.includes('迎擊軍團'))).toBe(false);
    expect(jinNearby.every((u) => hexDistance(u, after.cities.zhongdu) <= 1)).toBe(true);
    // 多部曲集中守城軍團
    const mainGar = jinNearby.find((u) => u.armyCorps);
    expect(mainGar).toBeDefined();
    expect(mainGar!.armyCorps!.divisions.length).toBeGreaterThanOrEqual(2);
  });

  it('3 格外的友軍野戰部隊在城池進入 hold_siege 時會回防城旁集中兵力', () => {
    let state = createInitialGameState('song', 'style_a', { lifespanMode: 'immortal' });
    const zd = state.cities.zhongdu;
    state = {
      ...state,
      factions: {
        ...state.factions,
        jin: { ...state.factions.jin, gold: 5000, food: 5000 },
      },
      relations: {
        ...state.relations,
        [relationKey('jin', 'mongol')]: { value: -60, status: 'war' },
      },
    };
    state = addThreatUnit(state, 't_west_1', 'mongol', zd.col - 6, zd.row, 18000, 'kheshig_guard');
    state = addThreatUnit(state, 't_west_2', 'mongol', zd.col - 7, zd.row, 14000, 'mongol_light_cav');

    const jinGen = findIdleGeneralsAtCity(state, 'bianjing')[0];
    state = {
      ...state,
      units: {
        ...state.units,
        jin_field: {
          id: 'jin_field',
          name: '金軍野戰隊',
          type: 'chinese_heavy_inf',
          factionId: 'jin',
          generalId: jinGen.id,
          homeCityId: 'bianjing',
          col: zd.col + 3,
          row: zd.row,
          ap: 5,
          maxAp: 5,
          strength: 4000,
        },
      },
    };

    const beforeDist = hexDistance(state.units.jin_field, zd);
    expect(beforeDist).toBe(3);

    const after = endTurn(state);
    const moved = after.units.jin_field;
    expect(moved).toBeDefined();
    expect(hexDistance(moved, after.cities.zhongdu)).toBeLessThan(beforeDist);
  });

  it('AI 攻打駐守己方都市城格的敵軍時，pendingBattle.targetCityId 會正確設為該城（觸發真實攻城戰）', () => {
    let state = createInitialGameState('song', 'style_a', { lifespanMode: 'immortal' });
    const zd = state.cities.zhongdu;
    const adj = getNeighbors(zd.col, zd.row, state.mapCols, state.mapRows)[0];
    const jinGen = findIdleGeneralsAtCity(state, 'zhongdu')[0];
    const monGen = findIdleGeneralsAtCity(state, 'karakorum')[0];
    state = {
      ...state,
      relations: {
        ...state.relations,
        [relationKey('jin', 'mongol')]: { value: -60, status: 'war' },
      },
      units: {
        ...state.units,
        jin_gate: {
          id: 'jin_gate',
          name: '中都守軍',
          type: 'chinese_heavy_inf',
          factionId: 'jin',
          generalId: jinGen.id,
          homeCityId: 'zhongdu',
          col: zd.col,
          row: zd.row,
          ap: 4,
          maxAp: 4,
          strength: 4000,
        },
        mon_atk: {
          id: 'mon_atk',
          name: '蒙古攻城軍',
          type: 'mongol_light_cav',
          factionId: 'mongol',
          generalId: monGen.id,
          homeCityId: 'karakorum',
          col: adj.col,
          row: adj.row,
          ap: 6,
          maxAp: 6,
          strength: 5000,
        },
      },
    };
    const after = endTurn(state);
    expect(after.pendingBattle).not.toBeNull();
    expect(after.pendingBattle!.targetCityId).toBe('zhongdu');
  });
});
