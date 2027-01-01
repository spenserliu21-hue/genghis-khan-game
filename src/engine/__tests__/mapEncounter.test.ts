/**
 * Phase 3B-19 — 大地圖遭遇觸發測試（邏輯層）。
 * 覆蓋：玩家移動遭遇判定（野戰／攻城／空城／無遭遇）、佔領都市、
 * 攻城勝利回寫（改屬／太守下野／發起部隊移入城格）、AI 行軍與待處理
 * 遭遇戰（玩家參戰標記／AI 對 AI 自動結算）、自動戰鬥終止性、
 * 鄰接增援上限 4 支、攻城強制種類。
 */
import { describe, expect, it } from 'vitest';
import {
  captureCity,
  createInitialGameState,
  endTurn,
  findIdleGeneralsAtCity,
  findSiegeDefender,
  getMoveEncounter,
  occupyCapturedCity,
  recruitUnit,
} from '../gameEngine';
import type { City, GameState, Unit } from '../../types/game';
import {
  applyBattleResultToState,
  autoResolveBattle,
  createBattleSession,
  resolvePendingBattle,
} from '../tacticalBattleSession';
import { getNeighbors, hexDistance } from '../../utils/hex';

/**
 * 在該勢力首城招募一支輕騎巡邏隊（須指派武將）。
 * 開局已無戰鬥部隊（Phase 3B-21），測試用的戰鬥部隊一律由此招募，
 * 不再從開局單位裡找。
 */
function recruitCombatUnit(
  state: GameState,
  factionId: string,
): { state: GameState; unit: Unit } {
  const city = Object.values(state.cities).find((c) => c.factionId === factionId)!;
  const idle = findIdleGeneralsAtCity(state, city.id);
  const res = recruitUnit(state, city.id, 'scout', idle[0]?.id);
  if (!res.ok) throw new Error(`recruit combat unit failed: ${res.error}`);
  const unit = Object.values(res.state.units).find(
    (u) => u.factionId === factionId && u.type === 'scout' && u.generalId === idle[0]?.id,
  )!;
  return { state: res.state, unit };
}

/** 蒙古戰鬥部隊（玩家）與南宋戰鬥部隊鄰接的世界狀態。 */
function adjacentWorldState(): { state: GameState; attacker: Unit; defender: Unit } {
  let state = createInitialGameState('mongol', 'style_a', {
    lifespanMode: 'immortal',
  });
  const recruitedAttacker = recruitCombatUnit(state, 'mongol');
  state = recruitedAttacker.state;
  const recruitedDefender = recruitCombatUnit(state, 'song');
  state = recruitedDefender.state;
  const attacker = recruitedAttacker.unit;
  const defender = recruitedDefender.unit;
  const patched: GameState = {
    ...state,
    units: {
      ...state.units,
      [defender.id]: {
        ...defender,
        col: attacker.col + 1,
        row: attacker.row,
      },
    },
  };
  return { state: patched, attacker: patched.units[attacker.id], defender: patched.units[defender.id] };
}

/** 南宋都市攻城狀態：守軍站在城格上，蒙古攻方在其鄰格。 */
function siegeWorldState(): {
  state: GameState;
  attacker: Unit;
  defender: Unit;
  city: City;
} {
  let state = createInitialGameState('mongol', 'style_a', {
    lifespanMode: 'immortal',
  });
  const city = Object.values(state.cities).find((c) => c.factionId === 'song')!;
  const recruitedAttacker = recruitCombatUnit(state, 'mongol');
  state = recruitedAttacker.state;
  const recruitedDefender = recruitCombatUnit(state, 'song');
  state = recruitedDefender.state;
  const attacker = recruitedAttacker.unit;
  const defender = recruitedDefender.unit;
  const spot = getNeighbors(city.col, city.row, state.mapCols, state.mapRows)[0];
  const patched: GameState = {
    ...state,
    units: {
      ...state.units,
      [attacker.id]: {
        ...attacker,
        col: spot.col,
        row: spot.row,
      },
      [defender.id]: {
        ...defender,
        col: city.col,
        row: city.row,
      },
    },
  };
  return {
    state: patched,
    attacker: patched.units[attacker.id],
    defender: patched.units[defender.id],
    city,
  };
}

/** 把兩位南宋現役武將駐紮於該城：一位任太守、一位任軍師（測下野與軍師清除）。 */
function stationSongGenerals(state: GameState, city: City): GameState {
  const candidates = Object.values(state.generals).filter(
    (g) => g.factionId === 'song' && g.status === 'active' && !g.isRuler
  );
  const governor = candidates[0];
  const advisor = candidates[1];
  const newGenerals = { ...state.generals };
  for (const g of [governor, advisor]) {
    newGenerals[g.id] = { ...g, cityId: city.id };
  }
  return {
    ...state,
    generals: newGenerals,
    cities: {
      ...state.cities,
      [city.id]: { ...city, governorGeneralId: governor.id },
    },
    factions: {
      ...state.factions,
      song: { ...state.factions.song, advisorGeneralId: advisor.id },
    },
  };
}

describe('getMoveEncounter（玩家移動遭遇判定）', () => {
  it('點選敵軍格觸發野戰，不直接移入', () => {
    const { state, attacker, defender } = adjacentWorldState();
    const enc = getMoveEncounter(state, attacker.id, defender.col, defender.row);
    expect(enc).not.toBeNull();
    expect(enc!.kind).toBe('field');
    expect(enc!.targetUnitId).toBe(defender.id);
    expect(enc!.targetCityId).toBeNull();
    expect(enc!.defenderName).toBe(defender.name);
    // 判定本身不改狀態：部隊仍在原地
    expect(state.units[attacker.id].col).toBe(attacker.col);
  });

  it('點選敵軍站在己方都市格上觸發攻城戰', () => {
    const { state, attacker, defender, city } = siegeWorldState();
    const enc = getMoveEncounter(state, attacker.id, city.col, city.row);
    expect(enc).not.toBeNull();
    expect(enc!.kind).toBe('siege');
    expect(enc!.targetUnitId).toBe(defender.id);
    expect(enc!.targetCityId).toBe(city.id);
    expect(enc!.cityName).toBe(city.name);
  });

  it('點選無守軍的敵城為空城（targetUnitId 為 null，可直接佔領）', () => {
    const { state, attacker } = siegeWorldState();
    const city = Object.values(state.cities).find((c) => c.factionId === 'song')!;
    // 把所有南宋戰鬥部隊移離該城及其鄰格
    const newUnits = { ...state.units };
    for (const u of Object.values(newUnits)) {
      if (u.factionId === 'song' && u.type !== 'worker') {
        newUnits[u.id] = { ...u, col: 10, row: 10 };
      }
    }
    const moved: GameState = { ...state, units: newUnits };
    expect(findSiegeDefender(moved, city)).toBeNull();
    const enc = getMoveEncounter(moved, attacker.id, city.col, city.row);
    expect(enc).not.toBeNull();
    expect(enc!.kind).toBe('siege');
    expect(enc!.targetUnitId).toBeNull();
    expect(enc!.targetCityId).toBe(city.id);
  });

  it('點選守軍在城旁（不在城格上）的敵城仍為攻城戰，目標為該守軍', () => {
    const { state, attacker, defender, city } = siegeWorldState();
    const spots = getNeighbors(city.col, city.row, state.mapCols, state.mapRows);
    // 守軍移到城旁，攻方移到守軍鄰格
    const defenderSpot = spots[0];
    const attackerSpot = getNeighbors(defenderSpot.col, defenderSpot.row, state.mapCols, state.mapRows).find(
      (n) => !(n.col === city.col && n.row === city.row) && hexDistance(n, city) > 1
    ) ?? spots[1];
    const patched: GameState = {
      ...state,
      units: {
        ...state.units,
        [defender.id]: { ...defender, col: defenderSpot.col, row: defenderSpot.row },
        [attacker.id]: { ...attacker, col: attackerSpot.col, row: attackerSpot.row },
      },
    };
    const enc = getMoveEncounter(patched, attacker.id, city.col, city.row);
    expect(enc).not.toBeNull();
    expect(enc!.kind).toBe('siege');
    expect(enc!.targetUnitId).toBe(defender.id);
    expect(enc!.targetCityId).toBe(city.id);
  });

  it('點選空地、友軍格或工作隊移動時不觸發', () => {
    const { state, attacker } = adjacentWorldState();
    // 空地：攻方鄰格無敵軍無敵城
    const empty = getNeighbors(attacker.col, attacker.row, state.mapCols, state.mapRows).find(
      (n) => !Object.values(state.units).some((u) => u.col === n.col && u.row === n.row)
    )!;
    expect(getMoveEncounter(state, attacker.id, empty.col, empty.row)).toBeNull();
    // 工作隊點選敵軍格也不觸發（工作隊不能開戰）
    const worker = Object.values(state.units).find(
      (u) => u.factionId === 'mongol' && u.type === 'worker'
    )!;
    const { defender } = adjacentWorldState();
    expect(getMoveEncounter(state, worker.id, defender.col, defender.row)).toBeNull();
  });
});

describe('captureCity（佔領都市）', () => {
  it('原勢力仍有其他都市時：城內太守與駐軍撤退至最近友城，保留寶物與忠誠', () => {
    const { state, city } = siegeWorldState();
    const withGov = stationSongGenerals(state, city);
    const governorId = withGov.cities[city.id].governorGeneralId!;
    const advisorId = withGov.factions.song.advisorGeneralId!;
    const governor = withGov.generals[governorId];
    const treasureId = Object.keys(withGov.treasures)[0];
    const patched: GameState = {
      ...withGov,
      generals: {
        ...withGov.generals,
        [governorId]: { ...governor, treasureIds: [treasureId] },
      },
      treasures: {
        ...withGov.treasures,
        [treasureId]: {
          ...withGov.treasures[treasureId],
          ownerGeneralId: governorId,
          cityId: null,
        },
      },
    };
    const cap = captureCity(patched, city.id, 'mongol');
    expect(cap.ok).toBe(true);
    expect(cap.factionEliminated).toBe(false);
    expect(cap.retreatCityId).toBeTruthy();
    expect(cap.state.cities[city.id].factionId).toBe('mongol');
    expect(cap.state.cities[city.id].governorGeneralId).toBeNull();
    // 城格地塊領土一併改屬
    expect(cap.state.tiles[`${city.col},${city.row}`].ownerFactionId).toBe('mongol');
    // 太守與軍師皆撤退至友城，維持現役與寶物
    const govAfter = cap.state.generals[governorId];
    expect(govAfter.status).toBe('active');
    expect(govAfter.factionId).toBe('song');
    expect(govAfter.cityId).toBe(cap.retreatCityId);
    expect(govAfter.treasureIds).toEqual([treasureId]);
    expect(cap.state.treasures[treasureId].ownerGeneralId).toBe(governorId);
    const advisorFielded = Object.values(patched.units).some(
      (u) => u.factionId === 'song' && u.generalId === advisorId
    );
    const advisorAfter = cap.state.generals[advisorId];
    expect(advisorAfter.status).toBe('active');
    expect(advisorAfter.cityId).toBe(advisorFielded ? city.id : cap.retreatCityId);
    expect(cap.retreatedGeneralNames).toContain(governor.name);
    expect(cap.state.pendingCityCaptures?.length).toBe(1);
    expect(cap.state.pendingCityCaptures?.[0].factionEliminated).toBe(false);
    expect(cap.state.logs[0].text).toContain(city.name);
    // 未參戰的原勢力部隊留在原地
    expect(cap.state.units).toBeDefined();
  });

  it('已屬該勢力或不存在的都市拒絕佔領', () => {
    const { state, city } = siegeWorldState();
    expect(captureCity(state, city.id, 'song').ok).toBe(false);
    expect(captureCity(state, 'no_such_city', 'mongol').ok).toBe(false);
  });

  it('occupyCapturedCity：鄰格部隊移入城格（城格有敵方工作隊時亦可進入），遠處部隊拒絕', () => {
    const { state, attacker, city } = siegeWorldState();
    // 先佔領（不經戰鬥），攻方在城鄰格
    const cap = captureCity(state, city.id, 'mongol');
    expect(cap.ok).toBe(true);
    const occ = occupyCapturedCity(cap.state, attacker.id, city.id);
    expect(occ.ok).toBe(true);
    expect(occ.state.units[attacker.id].col).toBe(city.col);
    expect(occ.state.units[attacker.id].row).toBe(city.row);
    expect(occ.state.units[attacker.id].ap).toBe(attacker.ap - 1);
    // 遠處的同勢力部隊拒絕（距離原因）
    const farId = 'test_far_unit';
    const farState: GameState = {
      ...cap.state,
      units: {
        ...cap.state.units,
        [farId]: { ...attacker, id: farId, name: '遠方部隊', col: 10, row: 10 },
      },
    };
    expect(occupyCapturedCity(farState, farId, city.id).ok).toBe(false);
    // 都市未改屬時拒絕
    expect(occupyCapturedCity(state, attacker.id, city.id).ok).toBe(false);
  });
});

describe('createBattleSession 攻城強制種類', () => {
  it('守軍不在城格上時，forceKind 可強制攻城戰並記下目標都市', () => {
    const { state, attacker, defender, city } = siegeWorldState();
    const spots = getNeighbors(city.col, city.row, state.mapCols, state.mapRows);
    const defenderSpot = spots[0];
    const attackerSpot =
      getNeighbors(defenderSpot.col, defenderSpot.row, state.mapCols, state.mapRows).find(
        (n) => !(n.col === city.col && n.row === city.row) && hexDistance(n, city) > 1
      ) ?? spots[1];
    const patched: GameState = {
      ...state,
      units: {
        ...state.units,
        [defender.id]: { ...defender, col: defenderSpot.col, row: defenderSpot.row },
        [attacker.id]: { ...attacker, col: attackerSpot.col, row: attackerSpot.row },
      },
    };
    const plain = createBattleSession(patched, attacker.id, defender.id, 1);
    expect('error' in plain).toBe(false);
    if (!('error' in plain)) expect(plain.kind).toBe('field');
    const forced = createBattleSession(patched, attacker.id, defender.id, 1, {
      forceKind: 'siege',
      targetCityId: city.id,
    });
    expect('error' in forced).toBe(false);
    if (!('error' in forced)) {
      expect(forced.kind).toBe('siege');
      expect(forced.targetCityId).toBe(city.id);
    }
  });

  it('鄰接增援每方至多 4 支', () => {
    const { state, attacker, defender } = adjacentWorldState();
    const newUnits = { ...state.units };
    // 在攻方鄰格再擺 5 支蒙古戰鬥部隊（取真實鄰格，六角格鄰格共 6 格）
    const spots = getNeighbors(attacker.col, attacker.row, state.mapCols, state.mapRows);
    for (let i = 0; i < 5; i++) {
      const id = `test_extra_${i}`;
      newUnits[id] = {
        ...attacker,
        id,
        name: `增援${i}`,
        col: spots[i].col,
        row: spots[i].row,
      };
    }
    const patched: GameState = { ...state, units: newUnits };
    const session = createBattleSession(patched, attacker.id, defender.id, 1);
    expect('error' in session).toBe(false);
    if (!('error' in session)) {
      expect(session.attackerUnitIds.length).toBe(4);
      expect(session.attackerUnitIds[0]).toBe(attacker.id);
    }
  });
});

describe('攻城勝利回寫（applyBattleResultToState）', () => {
  function wonSiegeBattle(state: GameState, attacker: Unit, defender: Unit, city: City) {
    const session = createBattleSession(state, attacker.id, defender.id, 1, {
      forceKind: 'siege',
      targetCityId: city.id,
    });
    if ('error' in session) throw new Error(session.error);
    // 直接做一場攻方獲勝的戰場：守方 HP 歸零、攻方存活
    const units = { ...session.battle.units };
    for (const u of Object.values(units)) {
      units[u.id] =
        u.factionId === attacker.factionId
          ? { ...u, hp: Math.max(1, u.hp - 10) }
          : { ...u, hp: 0 };
    }
    return {
      ...session.battle,
      units,
      phase: 'attacker_won' as const,
      winnerFactionId: attacker.factionId,
    };
  }

  it('攻城勝利：都市改屬攻方、太守下野、發起部隊移入城格', () => {
    const { state, attacker, defender, city } = siegeWorldState();
    const withGov = stationSongGenerals(state, city);
    const battle = wonSiegeBattle(withGov, attacker, defender, city);
    const { state: next, summary } = applyBattleResultToState(withGov, battle, {
      siegeCityId: city.id,
      siegeAttackerUnitId: attacker.id,
    });
    expect(next.cities[city.id].factionId).toBe('mongol');
    expect(next.cities[city.id].governorGeneralId).toBeNull();
    expect(summary.capturedCityName).toBe(city.name);
    expect(next.units[attacker.id].col).toBe(city.col);
    expect(next.units[attacker.id].row).toBe(city.row);
    // 守方部隊陣亡刪除
    expect(next.units[defender.id]).toBeUndefined();
    // 原勢力仍有其他都市，太守撤退至友城維持現役
    const governorId = withGov.cities[city.id].governorGeneralId!;
    expect(next.generals[governorId].status).toBe('active');
    expect(next.generals[governorId].cityId).not.toBe(city.id);
    expect(next.logs.some((l) => l.text.includes(`攻陷「${city.name}」`))).toBe(true);
  });

  it('攻城失敗：都市不動', () => {
    const { state, attacker, defender, city } = siegeWorldState();
    const session = createBattleSession(state, attacker.id, defender.id, 1, {
      forceKind: 'siege',
      targetCityId: city.id,
    });
    if ('error' in session) throw new Error(session.error);
    const lostBattle = {
      ...session.battle,
      phase: 'defender_won' as const,
      winnerFactionId: defender.factionId,
    };
    const { state: next, summary } = applyBattleResultToState(state, lostBattle, {
      siegeCityId: city.id,
      siegeAttackerUnitId: attacker.id,
    });
    expect(next.cities[city.id].factionId).toBe('song');
    expect(summary.capturedCityName).toBeNull();
  });

  it('野戰勝利不影響都市歸屬', () => {
    const { state, attacker, defender } = adjacentWorldState();
    const city = Object.values(state.cities).find((c) => c.factionId === 'song')!;
    const session = createBattleSession(state, attacker.id, defender.id, 1);
    if ('error' in session) throw new Error(session.error);
    expect(session.kind).toBe('field');
    const units = { ...session.battle.units };
    for (const u of Object.values(units)) {
      units[u.id] =
        u.factionId === attacker.factionId ? { ...u, hp: Math.max(1, u.hp - 5) } : { ...u, hp: 0 };
    }
    const wonBattle = {
      ...session.battle,
      units,
      phase: 'attacker_won' as const,
      winnerFactionId: attacker.factionId,
    };
    const { state: next } = applyBattleResultToState(state, wonBattle, {});
    expect(next.cities[city.id].factionId).toBe('song');
  });
});

describe('autoResolveBattle（AI 對 AI 真引擎自動戰鬥）', () => {
  it('自動戰鬥必有勝負（12 回合上限內結束），不拋錯', () => {
    const { state, attacker, defender } = adjacentWorldState();
    const session = createBattleSession(state, attacker.id, defender.id, 42);
    if ('error' in session) throw new Error(session.error);
    const final = autoResolveBattle(session.battle);
    expect(final.phase).not.toBe('ongoing');
    expect(final.winnerFactionId).toBeTruthy();
    expect(final.round).toBeLessThanOrEqual(13);
  });

  it('同一種子自動戰鬥結果確定', () => {
    const { state, attacker, defender } = adjacentWorldState();
    const s1 = createBattleSession(state, attacker.id, defender.id, 7);
    const s2 = createBattleSession(state, attacker.id, defender.id, 7);
    if ('error' in s1 || 'error' in s2) throw new Error('session error');
    const f1 = autoResolveBattle(s1.battle);
    const f2 = autoResolveBattle(s2.battle);
    expect(f1.phase).toBe(f2.phase);
    expect(f1.winnerFactionId).toBe(f2.winnerFactionId);
  });
});

describe('待處理遭遇戰（pendingBattle）', () => {
  it(
    'AI 部隊鄰接玩家部隊時，endTurn 記下待處理遭遇戰（玩家參戰，不自動結算）',
    () => {
      const { state, attacker, defender } = adjacentWorldState();
      // attacker 為蒙古玩家部隊，defender 為南宋 AI 部隊，兩者已鄰接
      expect(state.pendingBattle).toBeFalsy();
      const next = endTurn(state);
      expect(next.pendingBattle).not.toBeNull();
      expect(next.pendingBattle!.targetUnitId).toBe(attacker.id);
      expect(next.pendingBattle!.attackerUnitId).toBe(defender.id);
      // 觸發戰鬥的 AI 部隊未移入玩家格
      expect(next.units[defender.id].col).toBe(defender.col);
      expect(next.units[defender.id].row).toBe(defender.row);
    },
    20000
  );

  it(
    'AI 對 AI 遭遇：endTurn 記下待處理戰鬥，resolvePendingBattle 自動結算且不彈 UI',
    () => {
      let state = createInitialGameState('mongol', 'style_a', {
        lifespanMode: 'immortal',
      });
      const recruitedSong = recruitCombatUnit(state, 'song');
      state = recruitedSong.state;
      const recruitedJin = recruitCombatUnit(state, 'jin');
      state = recruitedJin.state;
      const songUnit = recruitedSong.unit;
      const jinUnit = recruitedJin.unit;
      const patched: GameState = {
        ...state,
        units: {
          ...state.units,
          [jinUnit.id]: { ...jinUnit, col: songUnit.col + 1, row: songUnit.row },
        },
      };
      const afterTurn = endTurn(patched);
      expect(afterTurn.pendingBattle).not.toBeNull();
      const pair = new Set([
        afterTurn.pendingBattle!.attackerUnitId,
        afterTurn.pendingBattle!.targetUnitId,
      ]);
      expect(pair.has(songUnit.id)).toBe(true);
      expect(pair.has(jinUnit.id)).toBe(true);
      const res = resolvePendingBattle(afterTurn, 123);
      expect(res.battle).not.toBeNull();
      expect(res.summary).not.toBeNull();
      expect(res.summary!.winnerFactionId).toBeTruthy();
      expect(res.state.pendingBattle).toBeNull();
      expect(
        res.state.logs.some((l) => l.text.includes('戰術戰場'))
      ).toBe(true);
    },
    20000
  );

  it('無待處理戰鬥時 resolvePendingBattle 回傳略過，不改狀態', () => {
    const state = createInitialGameState('mongol', 'style_a', {
      lifespanMode: 'immortal',
    });
    const res = resolvePendingBattle(state);
    expect(res.battle).toBeNull();
    expect(res.summary).toBeNull();
    expect(res.skippedReason).toBeTruthy();
    expect(res.state).toBe(state);
  });

  it(
    'AI 空城直接佔領：AI 部隊鄰接無守軍敵城時，endTurn 後該城改屬且部隊移入',
    () => {
      let state = createInitialGameState('mongol', 'style_a', {
        lifespanMode: 'immortal',
      });
      // 找一座南宋都市，移走南宋部隊並將南宋現役武將暫設為在野，隔離同回合襄陽成軍反攻
      const city = Object.values(state.cities).find((c) => c.factionId === 'song')!;
      const newUnits = { ...state.units };
      for (const u of Object.values(newUnits)) {
        if (u.factionId === 'song' && u.type !== 'worker') {
          newUnits[u.id] = { ...u, col: 10, row: 10 };
        }
      }
      const newGenerals = { ...state.generals };
      for (const g of Object.values(newGenerals)) {
        if (g.factionId === 'song' && g.status === 'active') {
          newGenerals[g.id] = { ...g, status: 'wandering', factionId: null };
        }
      }
      // 把一支大金戰鬥部隊放到該城鄰格
      const recruitedJin = recruitCombatUnit(
        { ...state, units: newUnits, generals: newGenerals },
        'jin'
      );
      const jinUnit = recruitedJin.unit;
      const spot = getNeighbors(city.col, city.row, state.mapCols, state.mapRows)[0];
      const patched: GameState = {
        ...recruitedJin.state,
        units: {
          ...recruitedJin.state.units,
          [jinUnit.id]: { ...jinUnit, col: spot.col, row: spot.row },
        },
      };
      expect(findSiegeDefender(patched, city)).toBeNull();
      const next = endTurn(patched);
      // 空城直接佔領，不記待處理戰鬥
      expect(next.pendingBattle).toBeNull();
      expect(next.cities[city.id].factionId).toBe('jin');
      expect(next.units[jinUnit.id].col).toBe(city.col);
      expect(next.units[jinUnit.id].row).toBe(city.row);
    },
    20000
  );
});
