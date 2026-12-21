/**
 * Phase 3B-27 — (b) 類 4 項（戰鬥線第 6 項留下的「需新機制」項目）。
 *
 * 邏輯層測試（不寫 DOM 快照測試）：
 * 1. 築城：攻城戰城牆每回合自動修復（每格最大 HP 的 10%）。
 * 2. 斡耳朵：招募時戰鬥部隊最大兵力 +15%。
 * 3. TR-11 孫子兵法：世界地圖遭遇伏擊（25% 機率、伏兵方先手、AP +2、
 *    對方士氣 -10）。
 * 4. TR-19 雙龍虎符：遠征糧耗（非自家領土每季 20 糧，持有者 -15% 為 17 糧）。
 */
import { describe, expect, it } from 'vitest';
import {
  AMBUSH_CHANCE,
  ambushRoll,
  calcExpeditionFoodCost,
  createInitialGameState,
  deriveBattleSeed,
  endTurn,
  findIdleGeneralsAtCity,
  getAmbushForEncounter,
  getMoveEncounter,
  getRecruitStrength,
  getUnitExpeditionFoodInfo,
  recruitUnit,
} from '../gameEngine';
import type { GameState, Unit, UnitAptitudes, UnitType } from '../../types/game';
import { createBattleSession, resolvePendingBattle } from '../tacticalBattleSession';
import {
  createTacticalBattle,
  endTacticalRound,
  SIEGE_WALL_MAX_HP,
  type TacticalBattle,
  type TacticalUnitInput,
} from '../tacticalBattle';
import { getNeighbors, hexDistance } from '../../utils/hex';

const APT: UnitAptitudes = { cavalry: 'B', archery: 'B', infantry: 'B', siege: 'B', naval: 'C' };

function unitInput(
  id: string,
  type: UnitType,
  factionId: string,
  col: number,
  row: number,
  opts: Partial<TacticalUnitInput> = {}
): TacticalUnitInput {
  return {
    id,
    name: id,
    type,
    factionId,
    col,
    row,
    hp: opts.hp ?? 200,
    leadership: opts.leadership ?? 80,
    combat: opts.combat ?? 80,
    aptitudes: APT,
    isCommander: opts.isCommander ?? false,
    morale: opts.morale ?? 80,
    traits: opts.traits ?? [],
    treasureIds: opts.treasureIds ?? [],
    generalId: opts.generalId,
    generalName: opts.generalName,
  };
}

/** 攻城戰：蒙古攻方 vs 南宋守方（守方主將可帶築城特技）。 */
function siegeBattle(defenderTraits: string[]): TacticalBattle {
  return createTacticalBattle({
    kind: 'siege',
    attackerFactionId: 'mongol',
    defenderFactionId: 'song',
    attackerUnits: [
      unitInput('a1', 'mongol_light_cav', 'mongol', 7, 5, { isCommander: true }),
    ],
    defenderUnits: [
      unitInput('d1', 'chinese_heavy_inf', 'song', 13, 5, {
        isCommander: true,
        traits: defenderTraits,
      }),
    ],
    seed: 1,
  });
}

/** 損壞指定列的城牆格（col 11，城牆在 row 2、3、4、6、7、8）。 */
function damageWall(battle: TacticalBattle, row: number, hp: number): void {
  const cell = battle.cells[row][11];
  cell.structure = 'wall';
  cell.structureHp = hp;
}

function baseState(): GameState {
  return createInitialGameState('mongol');
}

function firstCityOf(state: GameState, factionId: string) {
  return Object.values(state.cities).find((c) => c.factionId === factionId)!;
}

/** 招募一支戰鬥部隊（scout），回傳更新後狀態與部隊。 */
function recruitScout(
  state: GameState,
  cityId: string
): { state: GameState; unit: Unit; generalId: string } {
  const idle = findIdleGeneralsAtCity(state, cityId);
  expect(idle.length).toBeGreaterThan(0);
  const generalId = idle[0].id;
  const res = recruitUnit(state, cityId, 'scout', generalId);
  expect(res.ok).toBe(true);
  const unit = Object.values(res.state.units).find(
    (u) => u.factionId === state.cities[cityId].factionId && u.type === 'scout'
  )!;
  return { state: res.state, unit, generalId };
}

describe('築城：攻城戰城牆自動修復', () => {
  it('守方主將持有築城時，每回合每格城牆修復最大 HP 的 10%（200 → +20）', () => {
    const battle = siegeBattle(['築城']);
    damageWall(battle, 2, 100);
    damageWall(battle, 3, 150);
    const next = endTacticalRound(battle);
    expect(next.cells[2][11].structureHp).toBe(120);
    expect(next.cells[3][11].structureHp).toBe(170);
    expect(next.log.some((l) => l.includes('城牆自動修復') && l.includes('40 點'))).toBe(true);
  });

  it('修復不超過上限（滿血不修、接近滿血只補到滿）', () => {
    const battle = siegeBattle(['築城']);
    damageWall(battle, 2, 195);
    damageWall(battle, 3, SIEGE_WALL_MAX_HP);
    const next = endTacticalRound(battle);
    expect(next.cells[2][11].structureHp).toBe(SIEGE_WALL_MAX_HP);
    expect(next.cells[3][11].structureHp).toBe(SIEGE_WALL_MAX_HP);
    expect(next.log.some((l) => l.includes('城牆自動修復') && l.includes('5 點'))).toBe(true);
  });

  it('守方無人持有築城時城牆不修復', () => {
    const battle = siegeBattle([]);
    damageWall(battle, 2, 100);
    const next = endTacticalRound(battle);
    expect(next.cells[2][11].structureHp).toBe(100);
    expect(next.log.some((l) => l.includes('城牆自動修復'))).toBe(false);
  });

  it('只修城牆格：城門與箭塔不修復', () => {
    const battle = siegeBattle(['築城']);
    damageWall(battle, 2, 100);
    battle.cells[5][11].structureHp = 100; // 城門 300 → 100
    battle.cells[1][11].structureHp = 60; // 箭塔 120 → 60
    const next = endTacticalRound(battle);
    expect(next.cells[2][11].structureHp).toBe(120);
    expect(next.cells[5][11].structureHp).toBe(100);
    expect(next.cells[1][11].structureHp).toBe(60);
  });

  it('野戰沒有城牆可修，不寫修復戰報', () => {
    const battle = createTacticalBattle({
      kind: 'field',
      attackerFactionId: 'mongol',
      defenderFactionId: 'song',
      attackerUnits: [unitInput('a1', 'mongol_light_cav', 'mongol', 7, 5, { isCommander: true })],
      defenderUnits: [
        unitInput('d1', 'chinese_heavy_inf', 'song', 8, 5, {
          isCommander: true,
          traits: ['築城'],
        }),
      ],
      seed: 1,
    });
    const next = endTacticalRound(battle);
    expect(next.log.some((l) => l.includes('城牆自動修復'))).toBe(false);
  });
});

describe('斡耳朵：招募最大兵力 +15%', () => {
  /** 把指定武將的特技加上斡耳朵（其餘不動），回傳新狀態。 */
  function withOrdo(state: GameState, generalId: string): GameState {
    const g = state.generals[generalId];
    return {
      ...state,
      generals: {
        ...state.generals,
        [generalId]: { ...g, traits: [...(g.traits ?? []), '斡耳朵'] },
      },
    };
  }

  it('帶隊武將持有斡耳朵時，戰鬥部隊兵力 +15%（scout 100 → 115）', () => {
    const state = baseState();
    const city = firstCityOf(state, 'mongol');
    const idle = findIdleGeneralsAtCity(state, city.id);
    expect(idle.length).toBeGreaterThan(0);
    const ordoState = withOrdo(state, idle[0].id);
    const res = recruitUnit(ordoState, city.id, 'scout', idle[0].id);
    expect(res.ok).toBe(true);
    const unit = Object.values(res.state.units).find(
      (u) => u.factionId === 'mongol' && u.type === 'scout'
    )!;
    expect(unit.strength).toBe(115);
  });

  it('無斡耳朵時兵力不變（scout 100）', () => {
    const state = baseState();
    const city = firstCityOf(state, 'mongol');
    const idle = findIdleGeneralsAtCity(state, city.id);
    const res = recruitUnit(state, city.id, 'scout', idle[0].id);
    expect(res.ok).toBe(true);
    const unit = Object.values(res.state.units).find(
      (u) => u.factionId === 'mongol' && u.type === 'scout'
    )!;
    expect(unit.strength).toBe(100);
  });

  it('工作隊不受斡耳朵影響（30 不變）', () => {
    const state = baseState();
    const city = firstCityOf(state, 'mongol');
    const idle = findIdleGeneralsAtCity(state, city.id);
    const ordoState = withOrdo(state, idle[0].id);
    const res = recruitUnit(ordoState, city.id, 'worker', idle[0].id);
    expect(res.ok).toBe(true);
    const unit = Object.values(res.state.units).find(
      (u) => u.factionId === 'mongol' && u.type === 'worker' && u.id !== Object.values(state.units).find((w) => w.factionId === 'mongol' && w.type === 'worker')?.id
    )!;
    expect(unit.strength).toBe(30);
  });

  it('getRecruitStrength 直接計算：230 → 265（四捨五入）', () => {
    const state = baseState();
    const city = firstCityOf(state, 'mongol');
    const idle = findIdleGeneralsAtCity(state, city.id);
    expect(getRecruitStrength(state, 'indian_war_elephant', idle[0].id)).toBe(230);
    const ordoState = withOrdo(state, idle[0].id);
    expect(getRecruitStrength(ordoState, 'indian_war_elephant', idle[0].id)).toBe(265);
  });

  it('不追溯既有部隊：招募後武將才取得斡耳朵，既有部隊兵力不變', () => {
    const state = baseState();
    const city = firstCityOf(state, 'mongol');
    const idle = findIdleGeneralsAtCity(state, city.id);
    const res = recruitUnit(state, city.id, 'scout', idle[0].id);
    expect(res.ok).toBe(true);
    const unit = Object.values(res.state.units).find(
      (u) => u.factionId === 'mongol' && u.type === 'scout'
    )!;
    expect(unit.strength).toBe(100);
    const ordoState = withOrdo(res.state, idle[0].id);
    expect(ordoState.units[unit.id].strength).toBe(100);
  });
});

describe('TR-11 孫子兵法：世界地圖伏擊', () => {
  function findSeed(want: boolean): number {
    for (let seed = 1; seed <= 2000; seed++) {
      if (ambushRoll(seed) === want) return seed;
    }
    throw new Error(`no seed found for ambush=${want}`);
  }

  it('伏擊機率為 25%（AMBUSH_CHANCE），擲骰具確定性', () => {
    expect(AMBUSH_CHANCE).toBe(0.25);
    const seed = findSeed(true);
    expect(ambushRoll(seed)).toBe(true);
    expect(ambushRoll(seed)).toBe(true);
    expect(ambushRoll(findSeed(false))).toBe(false);
  });

  /** 蒙古 scout（攻方）鄰接南宋 scout（守方，帶隊武將持有 TR-11）。 */
  function ambushWorldState(): { state: GameState; attacker: Unit; defender: Unit } {
    let state = baseState();
    const mongolCity = firstCityOf(state, 'mongol');
    const songCity = firstCityOf(state, 'song');
    const att = recruitScout(state, mongolCity.id);
    state = att.state;
    const def = recruitScout(state, songCity.id);
    state = def.state;
    const attacker = state.units[att.unit.id];
    const defender = state.units[def.unit.id];
    // 守方移至攻方鄰格，帶隊武將掛上孫子兵法。
    const spot = getNeighbors(attacker.col, attacker.row, state.mapCols, state.mapRows)[0];
    expect(hexDistance(attacker, { col: spot.col, row: spot.row })).toBeLessThanOrEqual(1);
    const general = state.generals[defender.generalId!];
    const patched: GameState = {
      ...state,
      generals: {
        ...state.generals,
        [general.id]: { ...general, treasureIds: [...(general.treasureIds ?? []), 'TR-11'] },
      },
      units: {
        ...state.units,
        [defender.id]: { ...defender, col: spot.col, row: spot.row },
      },
    };
    return { state: patched, attacker: patched.units[attacker.id], defender: patched.units[defender.id] };
  }

  it('守方持有孫子兵法且擲骰命中時觸發伏擊，伏擊方為守方', () => {
    const { state, attacker, defender } = ambushWorldState();
    const seed = findSeed(true);
    const result = getAmbushForEncounter(state, attacker.id, defender.id, seed);
    expect(result).toEqual({ ambushed: true, ambushFactionId: 'song' });
  });

  it('守方持有孫子兵法但擲骰未中時不觸發', () => {
    const { state, attacker, defender } = ambushWorldState();
    const seed = findSeed(false);
    const result = getAmbushForEncounter(state, attacker.id, defender.id, seed);
    expect(result).toEqual({ ambushed: false, ambushFactionId: null });
  });

  it('守方無人持有孫子兵法時，任何種子都不觸發', () => {
    const { state, attacker, defender } = ambushWorldState();
    const general = state.generals[defender.generalId!];
    const noTreasure: GameState = {
      ...state,
      generals: {
        ...state.generals,
        [general.id]: { ...general, treasureIds: [] },
      },
    };
    for (let seed = 1; seed <= 50; seed++) {
      expect(getAmbushForEncounter(noTreasure, attacker.id, defender.id, seed).ambushed).toBe(false);
    }
  });

  it('伏擊戰鬥：伏兵方先手、首回合 AP +2，對方全軍士氣 -10', () => {
    const { state, attacker, defender } = ambushWorldState();
    const session = createBattleSession(state, attacker.id, defender.id, 7, {
      ambushFactionId: 'song',
    });
    expect('error' in session).toBe(false);
    if ('error' in session) return;
    expect(session.battle.ambushFactionId).toBe('song');
    expect(session.battle.turnFactionId).toBe('song');
    const defenderUnit = session.battle.units[defender.id];
    const attackerUnit = session.battle.units[attacker.id];
    expect(defenderUnit.ap).toBe(defenderUnit.maxAp + 2);
    expect(attackerUnit.morale).toBe(70);
    expect(session.battle.log.some((l) => l.includes('伏兵發動'))).toBe(true);
  });

  it('無伏擊時先手為攻方、士氣不變、ambushFactionId 為 null', () => {
    const { state, attacker, defender } = ambushWorldState();
    const session = createBattleSession(state, attacker.id, defender.id, 7);
    expect('error' in session).toBe(false);
    if ('error' in session) return;
    expect(session.battle.ambushFactionId).toBeNull();
    expect(session.battle.turnFactionId).toBe('mongol');
    expect(session.battle.units[attacker.id].morale).toBe(80);
  });

  it('getMoveEncounter 的伏擊旗標與判定函式一致（同一種子）', () => {
    const { state, attacker, defender } = ambushWorldState();
    const encounter = getMoveEncounter(state, attacker.id, defender.col, defender.row);
    expect(encounter).not.toBeNull();
    const expected = getAmbushForEncounter(
      state,
      attacker.id,
      defender.id,
      deriveBattleSeed(state, attacker.id)
    );
    expect(encounter!.ambush).toBe(expected.ambushed);
    expect(encounter!.ambushFactionId).toBe(expected.ambushFactionId);
  });

  it('待處理遭遇戰（AI 觸發）會把伏擊帶進戰鬥', () => {
    const { state, attacker, defender } = ambushWorldState();
    const seed = findSeed(true);
    const pending: GameState = {
      ...state,
      pendingBattle: {
        attackerUnitId: attacker.id,
        targetUnitId: defender.id,
        targetCityId: null,
        seed,
        ambush: true,
      },
    };
    const res = resolvePendingBattle(pending);
    expect(res.battle).not.toBeNull();
    expect(res.battle!.ambushFactionId).toBe('song');
    // 自動結算打完整場，turnFactionId 已不是開場方；改驗伏擊 log。
    expect(res.battle!.log.some((l) => l.includes('伏兵發動'))).toBe(true);
    expect(res.summary).not.toBeNull();
  });
});

describe('TR-19 雙龍虎符：遠征糧耗', () => {
  /** 找一格無主地（離所有都市 15 格以上，避免季末 AI 干擾）。 */
  function remoteUnownedTile(state: GameState): { col: number; row: number } {
    const cities = Object.values(state.cities);
    let best: { col: number; row: number } | null = null;
    let bestDist = 0;
    for (const tile of Object.values(state.tiles)) {
      if (tile.ownerFactionId) continue;
      const d = Math.min(...cities.map((c) => hexDistance(tile, c)));
      if (d > bestDist) {
        bestDist = d;
        best = { col: tile.col, row: tile.row };
      }
    }
    expect(best).not.toBeNull();
    expect(bestDist).toBeGreaterThan(10);
    return best!;
  }

  it('自家領土內部隊遠征糧耗為 0', () => {
    const state = baseState();
    const worker = Object.values(state.units).find(
      (u) => u.factionId === 'mongol' && u.type === 'worker'
    )!;
    const info = getUnitExpeditionFoodInfo(state, worker);
    expect(info).toEqual({ cost: 0, abroad: false, discounted: false });
  });

  it('非自家領土每季耗糧 20，帶隊武將持有雙龍虎符時 -15% 為 17', () => {
    let state = baseState();
    const worker = Object.values(state.units).find(
      (u) => u.factionId === 'mongol' && u.type === 'worker'
    )!;
    const tile = remoteUnownedTile(state);
    const abroad: GameState = {
      ...state,
      units: { ...state.units, [worker.id]: { ...worker, col: tile.col, row: tile.row } },
    };
    expect(getUnitExpeditionFoodInfo(abroad, abroad.units[worker.id])).toEqual({
      cost: 20,
      abroad: true,
      discounted: false,
    });
    const general = abroad.generals[worker.generalId!];
    const discounted: GameState = {
      ...abroad,
      generals: {
        ...abroad.generals,
        [general.id]: { ...general, treasureIds: [...(general.treasureIds ?? []), 'TR-19'] },
      },
    };
    expect(getUnitExpeditionFoodInfo(discounted, discounted.units[worker.id])).toEqual({
      cost: 17,
      abroad: true,
      discounted: true,
    });
  });

  it('calcExpeditionFoodCost 匯總正確（含折扣計數）', () => {
    let state = baseState();
    const worker = Object.values(state.units).find(
      (u) => u.factionId === 'mongol' && u.type === 'worker'
    )!;
    const tile = remoteUnownedTile(state);
    const general = state.generals[worker.generalId!];
    const patched: GameState = {
      ...state,
      generals: {
        ...state.generals,
        [general.id]: { ...general, treasureIds: [...(general.treasureIds ?? []), 'TR-19'] },
      },
      units: { ...state.units, [worker.id]: { ...worker, col: tile.col, row: tile.row } },
    };
    const cost = calcExpeditionFoodCost(patched, 'mongol');
    expect(cost.total).toBe(17);
    expect(cost.unitCount).toBe(1);
    expect(cost.discountedCount).toBe(1);
  });

  it('endTurn 扣除遠征糧耗（與對照組差值正好等於耗糧）', () => {
    let state = baseState();
    const worker = Object.values(state.units).find(
      (u) => u.factionId === 'mongol' && u.type === 'worker'
    )!;
    const tile = remoteUnownedTile(state);
    const abroad: GameState = {
      ...state,
      units: { ...state.units, [worker.id]: { ...worker, col: tile.col, row: tile.row } },
    };
    const afterAbroad = endTurn(abroad);
    const afterHome = endTurn(state);
    const foodAbroad = afterAbroad.factions['mongol'].food;
    const foodHome = afterHome.factions['mongol'].food;
    expect(foodHome - foodAbroad).toBe(20);
    expect(foodAbroad).toBeGreaterThanOrEqual(0);
    expect(
      afterAbroad.logs.some((l) => l.text.includes('遠征糧耗') && l.text.includes('-20'))
    ).toBe(true);
  });
});
