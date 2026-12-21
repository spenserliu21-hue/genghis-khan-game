/**
 * 世界地圖戰鬥傷害結算測試（Phase 3B-13／3B-25「下一步」）。
 *
 * 覆蓋：
 * - 傷害乘法鏈與戰術戰場同一條（經 `calculateDamage`，技能／寶物加成
 *   唯一來源 `tacticalBonuses.ts`）；無加成時與 `calculateDamage`
 *   同條件結果一致，遠程另 ×0.85（與 `rangedVolley` 同一折扣）。
 * - 分級已移除：不同武將、同統率／武勇／適性，帶隊傷害一律相同。
 * - 技能加成（天命可汗／神射／鐵壁）、寶物加成（金狼弓）。
 * - 包抄判定（世界地圖位置）與包抄傷害。
 * - `quickResolveBattle`：分出勝負、兵力減少、敗方主將被俘、士氣變化、
 *   同一種子結果可重現、輸入戰場不被修改。
 * - `resolvePendingBattle` 分流：AI 對 AI 野戰走快速結算、攻城戰與
 *   玩家參戰走整套戰術引擎；兩路之後的狀態回寫語義相同。
 */
import { describe, expect, it } from 'vitest';
import type { UnitAptitudes, UnitType } from '../../types/game';
import type { City, GameState, Unit } from '../../types/game';
import { getNeighbors } from '../../utils/hex';
import {
  createInitialGameState,
  findIdleGeneralsAtCity,
  recruitUnit,
} from '../gameEngine';
import {
  calculateDamage,
  createTacticalBattle,
  rangedVolley,
  type TacticalBattle,
  type TacticalUnitInput,
} from '../tacticalBattle';
import { resolvePendingBattle } from '../tacticalBattleSession';
import {
  calculateWorldMapDamage,
  isFlankedOnWorldMap,
  quickResolveBattle,
  WORLD_MAP_RANGED_DAMAGE_FACTOR,
} from '../worldMapBattle';

const APT: UnitAptitudes = { cavalry: 'B', archery: 'B', infantry: 'B', siege: 'B', naval: 'C' };

function unit(
  id: string,
  type: UnitType,
  factionId: string,
  col: number,
  row: number,
  opts: Partial<TacticalUnitInput> = {}
): TacticalUnitInput {
  return {
    id,
    name: opts.name ?? id,
    type: opts.type ?? type,
    factionId,
    col,
    row,
    hp: opts.hp ?? 200,
    maxHp: opts.maxHp,
    leadership: opts.leadership ?? 80,
    combat: opts.combat ?? 80,
    aptitudes: APT,
    isCommander: opts.isCommander ?? false,
    morale: opts.morale ?? 80,
    traits: opts.traits ?? [],
    treasureIds: opts.treasureIds ?? [],
    generalId: opts.generalId,
  };
}

/** 把全棋盤地形壓平成平原（消除高低差對傷害比較的干擾；攻城結構保留）。 */
function flattenTerrain(battle: TacticalBattle): void {
  for (const row of battle.cells) {
    for (const c of row) {
      c.terrain = 'plains';
      c.elevation = 0;
    }
  }
}

/** 傷害比值在捨入誤差內等於預期倍率。 */
function expectRatio(actual: number, base: number, ratio: number): void {
  expect(Math.abs(actual - base * ratio)).toBeLessThanOrEqual(1);
}

function makeBattle(
  kind: 'field' | 'siege',
  attackerOpts: Partial<TacticalUnitInput>,
  defenderOpts: Partial<TacticalUnitInput>,
  extraAttackers: TacticalUnitInput[] = [],
  extraDefenders: TacticalUnitInput[] = []
): TacticalBattle {
  const battle = createTacticalBattle({
    kind,
    attackerFactionId: 'mongol',
    defenderFactionId: 'song',
    attackerUnits: [
      unit('a1', 'mongol_light_cav', 'mongol', 7, 5, { isCommander: true, ...attackerOpts }),
      ...extraAttackers,
    ],
    defenderUnits: [
      unit('d1', 'chinese_crossbow', 'song', 8, 5, { isCommander: true, ...defenderOpts }),
      ...extraDefenders,
    ],
    seed: 1,
  });
  flattenTerrain(battle);
  return battle;
}

describe('calculateWorldMapDamage：與戰術戰場同一乘法鏈', () => {
  it('無加成時近戰傷害與 calculateDamage 同條件結果一致', () => {
    const battle = makeBattle('field', {}, {});
    const world = calculateWorldMapDamage(battle, 'a1', 'd1', { flanked: false })!;
    const tactical = calculateDamage(battle, 'a1', 'd1', { kind: 'melee', flanked: false })!;
    expect(world.damage).toBe(tactical.damage);
    expect(world.traitMultiplier).toBe(1);
    expect(world.treasureMultiplier).toBe(1);
    expect(world.defenseMultiplier).toBe(1);
  });

  it('遠程傷害為 calculateDamage 的 85%，與 rangedVolley 同一折扣', () => {
    expect(WORLD_MAP_RANGED_DAMAGE_FACTOR).toBe(0.85);
    const battle = makeBattle(
      'field',
      { type: 'chinese_crossbow' },
      {},
      [],
      []
    );
    // 弓兵在 (7,5)，守軍在 (8,5)：改放 2 格外以符合齊射射程。
    battle.units['a1'].col = 6;
    const world = calculateWorldMapDamage(battle, 'a1', 'd1')!;
    const calc = calculateDamage(battle, 'a1', 'd1', { kind: 'ranged' })!;
    expect(world.damage).toBe(Math.max(1, Math.round(calc.damage * 0.85)));
    const volley = rangedVolley(battle, 'a1', 'd1');
    expect(volley.ok).toBe(true);
    expect(world.damage).toBe(volley.damage);
  });

  it('帶隊傷害一律相同：不同武將、同統率／武勇／適性，傷害相同（分級已移除）', () => {
    const battle = makeBattle(
      'field',
      { generalId: 'gen_a', name: '甲將' },
      {},
      [unit('a2', 'mongol_light_cav', 'mongol', 7, 6, { generalId: 'gen_b', name: '乙將' })]
    );
    const dmgA = calculateWorldMapDamage(battle, 'a1', 'd1', { flanked: false })!;
    const dmgB = calculateWorldMapDamage(battle, 'a2', 'd1', { flanked: false })!;
    expect(dmgA.damage).toBe(dmgB.damage);
  });

  it('天命可汗：主將持有時攻擊 +10%', () => {
    const base = calculateWorldMapDamage(makeBattle('field', {}, {}), 'a1', 'd1', {
      flanked: false,
    })!;
    const buffed = calculateWorldMapDamage(
      makeBattle('field', { traits: ['天命可汗'] }, {}),
      'a1',
      'd1',
      { flanked: false }
    )!;
    expectRatio(buffed.damage, base.damage, 1.1);
    expect(buffed.bonusSources.some((s) => s.label.includes('天命可汗'))).toBe(true);
  });

  it('神射：弓兵遠程 +20%', () => {
    const base = calculateWorldMapDamage(
      makeBattle('field', { type: 'chinese_crossbow' }, {}),
      'a1',
      'd1',
      { flanked: false }
    )!;
    const buffed = calculateWorldMapDamage(
      makeBattle('field', { type: 'chinese_crossbow', traits: ['神射'] }, {}),
      'a1',
      'd1',
      { flanked: false }
    )!;
    expectRatio(buffed.damage, base.damage, 1.2);
    expect(buffed.bonusSources.some((s) => s.label.includes('神射'))).toBe(true);
  });

  it('鐵壁：攻城戰守方減傷 20%', () => {
    const base = calculateWorldMapDamage(makeBattle('siege', {}, {}), 'a1', 'd1', {
      flanked: false,
    })!;
    const buffed = calculateWorldMapDamage(
      makeBattle('siege', {}, { traits: ['鐵壁'] }),
      'a1',
      'd1',
      { flanked: false }
    )!;
    expectRatio(buffed.damage, base.damage, 0.8);
    expect(buffed.bonusSources.some((s) => s.label.includes('鐵壁'))).toBe(true);
  });

  it('寶物：金狼弓遠程 +15%', () => {
    const base = calculateWorldMapDamage(
      makeBattle('field', { type: 'chinese_crossbow' }, {}),
      'a1',
      'd1',
      { flanked: false }
    )!;
    const buffed = calculateWorldMapDamage(
      makeBattle('field', { type: 'chinese_crossbow', treasureIds: ['TR-06'] }, {}),
      'a1',
      'd1',
      { flanked: false }
    )!;
    expectRatio(buffed.damage, base.damage, 1.15);
    expect(buffed.bonusSources.some((s) => s.label.includes('金狼弓'))).toBe(true);
  });

  it('找不到單位時回傳 null', () => {
    const battle = makeBattle('field', {}, {});
    expect(calculateWorldMapDamage(battle, 'nope', 'd1')).toBeNull();
    expect(calculateWorldMapDamage(battle, 'a1', 'nope')).toBeNull();
  });
});

describe('isFlankedOnWorldMap：世界地圖包抄判定', () => {
  function flankBattle(): TacticalBattle {
    return makeBattle(
      'field',
      {},
      {},
      [unit('a2', 'mongol_light_cav', 'mongol', 7, 6, {})]
    );
  }

  it('另有同勢力存活部隊鄰接守方所在格即包抄', () => {
    const battle = flankBattle();
    const positions = {
      a1: { col: 10, row: 10 },
      a2: { col: 12, row: 10 },
      d1: { col: 11, row: 10 },
    };
    expect(isFlankedOnWorldMap(battle, 'a1', 'd1', positions)).toBe(true);
  });

  it('無友軍鄰接守方時不包抄（攻擊方本人鄰接不算）', () => {
    const battle = flankBattle();
    const positions = {
      a1: { col: 10, row: 10 },
      d1: { col: 11, row: 10 },
    };
    expect(isFlankedOnWorldMap(battle, 'a1', 'd1', positions)).toBe(false);
  });

  it('友軍已潰逃或陣亡時不包抄；無守方位置資料時不包抄', () => {
    const battle = flankBattle();
    const positions = {
      a1: { col: 10, row: 10 },
      a2: { col: 12, row: 10 },
      d1: { col: 11, row: 10 },
    };
    battle.units['a2'].retreated = true;
    expect(isFlankedOnWorldMap(battle, 'a1', 'd1', positions)).toBe(false);
    battle.units['a2'].retreated = false;
    battle.units['a2'].hp = 0;
    expect(isFlankedOnWorldMap(battle, 'a1', 'd1', positions)).toBe(false);
    battle.units['a2'].hp = 200;
    expect(isFlankedOnWorldMap(battle, 'a1', 'd1', { a1: { col: 10, row: 10 } })).toBe(false);
  });

  it('包抄時傷害 ×1.3（與 calculateDamage 的 flankMultiplier 同源）', () => {
    const battle = makeBattle('field', {}, {});
    const plain = calculateWorldMapDamage(battle, 'a1', 'd1', { flanked: false })!;
    const flanked = calculateWorldMapDamage(battle, 'a1', 'd1', { flanked: true })!;
    expectRatio(flanked.damage, plain.damage, 1.3);
  });
});

describe('quickResolveBattle：世界地圖快速結算', () => {
  it('分出勝負、兵力減少、敗方主將被俘，且不修改輸入戰場', () => {
    const battle = makeBattle('field', { hp: 400 }, { hp: 60 });
    const { battle: done, strikes, rounds } = quickResolveBattle(battle, 42);
    expect(done.phase).not.toBe('ongoing');
    expect(done.winnerFactionId).toBe('mongol');
    expect(rounds).toBeGreaterThanOrEqual(1);
    expect(strikes.length).toBeGreaterThan(0);
    expect(strikes.every((s) => s.damage >= 1)).toBe(true);
    // 敗方主將兵力歸零即被俘進俘虜池（與戰術戰場同一規則）。
    expect(done.units['d1'].hp).toBe(0);
    expect(done.capturedCommanderIds).toContain('d1');
    // 守方有還擊，攻方兵力亦減少。
    expect(done.units['a1'].hp).toBeLessThan(400);
    // 輸入戰場不被修改。
    expect(battle.phase).toBe('ongoing');
    expect(battle.units['d1'].hp).toBe(60);
    expect(battle.units['a1'].hp).toBe(400);
  });

  it('士氣變化：兵力低於 30% 後每次受擊士氣 -10', () => {
    const battle = makeBattle('field', { hp: 400 }, { hp: 100, maxHp: 400 });
    const { battle: done } = quickResolveBattle(battle, 42);
    // 守方首擊後兵力 100→約 86，已低於 maxHp 的 30%（120），士氣 -10。
    expect(done.units['d1'].morale).toBeLessThan(80);
    // 攻方兵力始終高於 30%，士氣不變。
    expect(done.units['a1'].morale).toBe(80);
  });

  it('同一種子兩次結果相同（打擊紀錄與最終狀態皆一致）', () => {
    const first = quickResolveBattle(makeBattle('field', { hp: 400 }, { hp: 60 }), 42);
    const second = quickResolveBattle(makeBattle('field', { hp: 400 }, { hp: 60 }), 42);
    expect(JSON.stringify(second.strikes)).toBe(JSON.stringify(first.strikes));
    expect(second.battle.units['a1'].hp).toBe(first.battle.units['a1'].hp);
    expect(second.battle.units['d1'].hp).toBe(first.battle.units['d1'].hp);
    expect(second.battle.winnerFactionId).toBe(first.battle.winnerFactionId);
    expect(second.rounds).toBe(first.rounds);
  });

  it('包抄位置帶入快速結算：有友軍鄰接守方時首擊傷害含包抄加成', () => {
    const battle = makeBattle(
      'field',
      { hp: 400 },
      { hp: 400 },
      [unit('a2', 'mongol_light_cav', 'mongol', 7, 6, { hp: 400 })]
    );
    const plain = quickResolveBattle(battle, 42);
    const flanked = quickResolveBattle(battle, 42, {
      worldPositions: {
        a1: { col: 10, row: 10 },
        a2: { col: 12, row: 10 },
        d1: { col: 11, row: 10 },
      },
    });
    // 友軍 a2 鄰接守方 d1：攻方首擊為包抄，傷害高於無包抄的首擊。
    expect(flanked.strikes[0].damage).toBeGreaterThan(plain.strikes[0].damage);
  });
});

/* ------------------------------------------------------------------ */
/* resolvePendingBattle 分流（GameState 層）                           */
/* ------------------------------------------------------------------ */

/**
 * 在該勢力首城招募一支輕騎巡邏隊（須指派武將）。
 * 開局已無戰鬥部隊（Phase 3B-21），測試用的戰鬥部隊一律由此招募。
 */
function recruitCombatUnit(
  state: GameState,
  factionId: string
): { state: GameState; unit: Unit } {
  const city = Object.values(state.cities).find((c) => c.factionId === factionId)!;
  const idle = findIdleGeneralsAtCity(state, city.id);
  const res = recruitUnit(state, city.id, 'scout', idle[0]?.id);
  if (!res.ok) throw new Error(`recruit combat unit failed: ${res.error}`);
  const unit = Object.values(res.state.units).find(
    (u) => u.factionId === factionId && u.type === 'scout' && u.generalId === idle[0]?.id
  )!;
  return { state: res.state, unit };
}

function baseState(): GameState {
  return createInitialGameState('mongol', 'style_a', { lifespanMode: 'immortal' });
}

/** 找一格無都市的野戰格及其鄰格（皆無都市），供 AI 對 AI 野戰用。 */
function findFieldSpot(state: GameState): { col: number; row: number; nCol: number; nRow: number } {
  for (const tile of Object.values(state.tiles)) {
    if (tile.cityId) continue;
    const n = getNeighbors(tile.col, tile.row, state.mapCols, state.mapRows).find(
      (nb) => !state.tiles[`${nb.col},${nb.row}`]?.cityId
    );
    if (n) return { col: tile.col, row: tile.row, nCol: n.col, nRow: n.row };
  }
  throw new Error('no field spot');
}

/** 兩支 AI 部隊在野戰格鄰接（皆不在都市格上）。 */
function fieldWorldState(): { state: GameState; attacker: Unit; defender: Unit } {
  let state = baseState();
  const rSong = recruitCombatUnit(state, 'song');
  state = rSong.state;
  const rJin = recruitCombatUnit(state, 'jin');
  state = rJin.state;
  const spot = findFieldSpot(state);
  const patched: GameState = {
    ...state,
    units: {
      ...state.units,
      [rSong.unit.id]: { ...rSong.unit, col: spot.col, row: spot.row },
      [rJin.unit.id]: { ...rJin.unit, col: spot.nCol, row: spot.nRow },
    },
  };
  return {
    state: patched,
    attacker: patched.units[rJin.unit.id],
    defender: patched.units[rSong.unit.id],
  };
}

/** 南宋都市攻城狀態：守軍站在城格上，蒙古攻方在其鄰格。 */
function siegeWorldState(): {
  state: GameState;
  attacker: Unit;
  defender: Unit;
  city: City;
} {
  let state = baseState();
  const city = Object.values(state.cities).find((c) => c.factionId === 'song')!;
  const rAttacker = recruitCombatUnit(state, 'jin');
  state = rAttacker.state;
  const rDefender = recruitCombatUnit(state, 'song');
  state = rDefender.state;
  const spot = getNeighbors(city.col, city.row, state.mapCols, state.mapRows)[0];
  const patched: GameState = {
    ...state,
    units: {
      ...state.units,
      [rAttacker.unit.id]: { ...rAttacker.unit, col: spot.col, row: spot.row },
      [rDefender.unit.id]: { ...rDefender.unit, col: city.col, row: city.row },
    },
  };
  return {
    state: patched,
    attacker: patched.units[rAttacker.unit.id],
    defender: patched.units[rDefender.unit.id],
    city,
  };
}

/** 玩家（蒙古）部隊與南宋部隊在野戰格鄰接。 */
function playerFieldWorldState(): { state: GameState; attacker: Unit; defender: Unit } {
  let state = baseState();
  const rPlayer = recruitCombatUnit(state, 'mongol');
  state = rPlayer.state;
  const rSong = recruitCombatUnit(state, 'song');
  state = rSong.state;
  const spot = findFieldSpot(state);
  const patched: GameState = {
    ...state,
    units: {
      ...state.units,
      [rPlayer.unit.id]: { ...rPlayer.unit, col: spot.col, row: spot.row },
      [rSong.unit.id]: { ...rSong.unit, col: spot.nCol, row: spot.nRow },
    },
  };
  return {
    state: patched,
    attacker: patched.units[rPlayer.unit.id],
    defender: patched.units[rSong.unit.id],
  };
}

describe('resolvePendingBattle 分流', () => {
  it(
    'AI 對 AI 野戰走快速結算：戰報有快速結算標記，狀態回寫（兵力減少、待處理清除）',
    () => {
      const { state, attacker, defender } = fieldWorldState();
      const beforeTotal = attacker.strength + defender.strength;
      const pending: GameState = {
        ...state,
        pendingBattle: {
          attackerUnitId: attacker.id,
          targetUnitId: defender.id,
          targetCityId: null,
          seed: 123,
          ambush: false,
        },
      };
      const res = resolvePendingBattle(pending, 123);
      expect(res.battle).not.toBeNull();
      expect(res.battle!.kind).toBe('field');
      expect(res.battle!.log.some((l) => l.includes('世界地圖快速結算開始'))).toBe(true);
      expect(res.summary).not.toBeNull();
      expect(res.summary!.winnerFactionId).toBeTruthy();
      expect(res.state.pendingBattle).toBeNull();
      // 寫回：參戰部隊兵力總和減少（陣亡刪除計 0）。
      const afterTotal =
        (res.state.units[attacker.id]?.strength ?? 0) +
        (res.state.units[defender.id]?.strength ?? 0);
      expect(afterTotal).toBeLessThan(beforeTotal);
      // 敗方部隊處理：敗方主將被俘或兵力減少（敗方部隊不憑空保留滿編）。
      const loserId =
        res.summary!.winnerFactionId === attacker.factionId ? defender.id : attacker.id;
      const loserBefore = loserId === attacker.id ? attacker.strength : defender.strength;
      const loserAfter = res.state.units[loserId]?.strength ?? 0;
      expect(loserAfter).toBeLessThan(loserBefore);
    },
    20000
  );

  it(
    '攻城戰走整套戰術引擎：無快速結算標記，戰報含戰術 AI 指令',
    () => {
      const { state, attacker, defender, city } = siegeWorldState();
      const pending: GameState = {
        ...state,
        pendingBattle: {
          attackerUnitId: attacker.id,
          targetUnitId: defender.id,
          targetCityId: city.id,
          seed: 123,
          ambush: false,
        },
      };
      const res = resolvePendingBattle(pending, 123);
      expect(res.battle).not.toBeNull();
      expect(res.battle!.kind).toBe('siege');
      expect(res.battle!.log.some((l) => l.includes('世界地圖快速結算開始'))).toBe(false);
      // 整套引擎：戰術 AI 指令會寫入戰報（正面進攻／遠程齊射／攻城等）。
      expect(
        res.battle!.log.some((l) =>
          ['正面進攻', '遠程齊射', '騎兵衝鋒', '攻城', '固守', '鼓舞', '火攻', '單挑', '撤退'].some(
            (k) => l.includes(k)
          )
        )
      ).toBe(true);
      expect(res.summary).not.toBeNull();
      expect(res.summary!.winnerFactionId).toBeTruthy();
      expect(res.state.pendingBattle).toBeNull();
    },
    20000
  );

  it(
    '玩家參戰的野戰走整套戰術引擎（防禦性分支：App 正常改彈 UI，不送進此函式）',
    () => {
      const { state, attacker, defender } = playerFieldWorldState();
      const pending: GameState = {
        ...state,
        pendingBattle: {
          attackerUnitId: attacker.id,
          targetUnitId: defender.id,
          targetCityId: null,
          seed: 123,
          ambush: false,
        },
      };
      const res = resolvePendingBattle(pending, 123);
      expect(res.battle).not.toBeNull();
      expect(res.battle!.kind).toBe('field');
      expect(res.battle!.log.some((l) => l.includes('世界地圖快速結算開始'))).toBe(false);
      expect(res.summary).not.toBeNull();
      expect(res.summary!.winnerFactionId).toBeTruthy();
      expect(res.state.pendingBattle).toBeNull();
    },
    20000
  );
});
