/**
 * Phase 3B-22 — 俘虜池擴大為清單（戰鬥線追加）。
 *
 * 單一欄位 capturedCommanderId → 清單 capturedCommanderIds：
 * 一場戰鬥多位俘虜不再互相覆寫，每位逐位處置（登庸／贖金／釋放／處決）。
 * 戰利品每場只擲一次，來源為俘虜池第一位（最早被俘）。
 *
 * 測試不依賴開局戰鬥部隊（開局已無戰鬥部隊）：引擎層用
 * createTacticalBattle 自建戰鬥；回寫層用 createInitialGameState
 * 再手動補四支世界部隊（m1／m2 對 s1／s2）。
 */
import { describe, expect, it } from 'vitest';
import { createInitialGameState } from '../gameEngine';
import type { GameState, Unit, UnitAptitudes, UnitType } from '../../types/game';
import {
  applyBattleResultToState,
  createBattleSession,
} from '../tacticalBattleSession';
import {
  attackTacticalUnit,
  createTacticalBattle,
  duelCommanders,
  resolveCapturedCommander,
  rollTreasureLoot,
  type TacticalBattle,
  type TacticalUnitInput,
} from '../tacticalBattle';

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
    treasureIds: opts.treasureIds ?? [],
    generalId: opts.generalId,
    generalName: opts.generalName,
  };
}

/** 2v2 引擎戰鬥：a1／a2（蒙古主將）vs d1／d2（南宋主將）。 */
function twoCommanderBattle(seed = 1): TacticalBattle {
  return createTacticalBattle({
    kind: 'field',
    attackerFactionId: 'mongol',
    defenderFactionId: 'song',
    attackerUnits: [
      unitInput('a1', 'mongol_light_cav', 'mongol', 7, 5, { isCommander: true, combat: 90 }),
      unitInput('a2', 'mongol_light_cav', 'mongol', 9, 6, { isCommander: true, combat: 90 }),
    ],
    defenderUnits: [
      unitInput('d1', 'chinese_crossbow', 'song', 8, 5, {
        isCommander: true,
        combat: 40,
        treasureIds: ['TR-01'],
      }),
      unitInput('d2', 'chinese_crossbow', 'song', 9, 5, {
        isCommander: true,
        combat: 40,
        treasureIds: ['TR-02'],
      }),
    ],
    seed,
  });
}

/** 找一組種子：單挑俘 d1、再單挑俘 d2（兩位都進俘虜池）。 */
function findTwoCaptureSeed(): number {
  for (let seed = 1; seed <= 5000; seed++) {
    const first = duelCommanders(twoCommanderBattle(seed), 'a1', 'd1');
    if (first.duel?.capturedId !== 'd1') continue;
    const second = duelCommanders(first.battle, 'a2', 'd2');
    if (second.duel?.capturedId === 'd2') return seed;
  }
  throw new Error('找不到兩位皆俘的種子');
}

describe('Prisoner pool is a list', () => {
  it('two duel captures both enter the pool in order, no overwrite', () => {
    const seed = findTwoCaptureSeed();
    const first = duelCommanders(twoCommanderBattle(seed), 'a1', 'd1');
    expect(first.duel?.capturedId).toBe('d1');
    expect(first.battle.capturedCommanderIds).toEqual(['d1']);
    const second = duelCommanders(first.battle, 'a2', 'd2');
    expect(second.duel?.capturedId).toBe('d2');
    expect(second.battle.capturedCommanderIds).toEqual(['d1', 'd2']);
    // 主將未死（被俘），戰鬥繼續
    expect(second.battle.phase).toBe('ongoing');
  });

  it('resolveCapturedCommander disposes one captive at a time', () => {
    const seed = findTwoCaptureSeed();
    let battle = twoCommanderBattle(seed);
    battle = duelCommanders(battle, 'a1', 'd1').battle;
    battle = duelCommanders(battle, 'a2', 'd2').battle;
    expect(battle.capturedCommanderIds).toEqual(['d1', 'd2']);

    const recruit = resolveCapturedCommander(battle, 'd1', 'recruit');
    expect(recruit.ok).toBe(true);
    expect(recruit.loyalty).toBe(70);
    expect(recruit.battle.capturedCommanderIds).toEqual(['d2']);

    const ransom = resolveCapturedCommander(recruit.battle, 'd2', 'ransom');
    expect(ransom.ok).toBe(true);
    expect(ransom.gold).toBe(300);
    expect(ransom.battle.capturedCommanderIds).toEqual([]);

    // 已處置的俘虜不可再處置
    const again = resolveCapturedCommander(ransom.battle, 'd1', 'release');
    expect(again.ok).toBe(false);
  });

  it('resolving a captive that is not in the pool is refused', () => {
    const battle = twoCommanderBattle(1);
    expect(battle.capturedCommanderIds).toEqual([]);
    const none = resolveCapturedCommander(battle, 'd1', 'recruit');
    expect(none.ok).toBe(false);
  });

  it('commander killed in battle joins the pool without overwriting a duel captive', () => {
    const seed = findTwoCaptureSeed();
    let battle = twoCommanderBattle(seed);
    battle = duelCommanders(battle, 'a1', 'd1').battle;
    expect(battle.capturedCommanderIds).toEqual(['d1']);
    // d2 兵力設為 1，一擊打死即被俘（主將戰死路徑）
    battle = {
      ...battle,
      units: {
        ...battle.units,
        d2: { ...battle.units['d2'], hp: 1, maxHp: 1 },
      },
    };
    const killed = attackTacticalUnit(battle, 'a2', 'd2');
    expect(killed.ok).toBe(true);
    expect(killed.battle.capturedCommanderIds).toEqual(['d1', 'd2']);
    // 守方主將陣亡，攻方獲勝
    expect(killed.battle.phase).toBe('attacker_won');
  });

  it('treasure loot comes from the first captive only', () => {
    const seed = findTwoCaptureSeed();
    let battle = twoCommanderBattle(seed);
    battle = duelCommanders(battle, 'a1', 'd1').battle;
    battle = duelCommanders(battle, 'a2', 'd2').battle;
    const loot = rollTreasureLoot(battle);
    // 繳獲的寶物只能是第一位俘虜（d1）身上的 TR-01，絕不是 d2 的 TR-02
    if (loot.looted) expect(loot.treasureId).toBe('TR-01');
    expect(loot.treasureId).not.toBe('TR-02');

    // 第一位俘虜身上無寶物時一定繳獲不到（即使第二位有寶物）
    let lootBattle: TacticalBattle | null = null;
    for (let s = 1; s <= 5000 && !lootBattle; s++) {
      const b = twoCommanderBattle(s);
      const stripped: TacticalBattle = {
        ...b,
        units: { ...b.units, d1: { ...b.units['d1'], treasureIds: [] } },
      };
      const r = duelCommanders(stripped, 'a1', 'd1');
      if (r.duel?.capturedId === 'd1') lootBattle = r.battle;
    }
    expect(lootBattle).not.toBeNull();
    const noLoot = rollTreasureLoot(lootBattle!);
    expect(noLoot.looted).toBe(false);
    expect(noLoot.treasureId).toBeNull();
  });
});

/** 2v2 世界狀態：m1／m2（蒙古）對 s1／s2（南宋），四支部隊擺成相鄰 2x2 方塊。 */
function twoCaptiveWorld(): {
  state: GameState;
  m1: Unit;
  m2: Unit;
  s1: Unit;
  s2: Unit;
} {
  const base = createInitialGameState('mongol', 'style_a', { lifespanMode: 'immortal' });
  const mongolCity = Object.values(base.cities).find((c) => c.factionId === 'mongol')!;
  const songCity = Object.values(base.cities).find((c) => c.factionId === 'song')!;
  const mongolGens = Object.values(base.generals).filter(
    (g) => g.factionId === 'mongol' && g.status === 'active'
  );
  const songGens = Object.values(base.generals).filter(
    (g) => g.factionId === 'song' && g.status === 'active'
  );
  const mk = (
    id: string,
    factionId: string,
    generalId: string,
    homeCityId: string,
    col: number,
    row: number
  ): Unit => ({
    id,
    name: id,
    type: 'scout',
    factionId,
    generalId,
    homeCityId,
    col,
    row,
    ap: 9,
    maxAp: 9,
    strength: 100,
  });
  const m1 = mk('m1', 'mongol', mongolGens[0].id, mongolCity.id, 10, 10);
  const m2 = mk('m2', 'mongol', mongolGens[1].id, mongolCity.id, 10, 11);
  const s1 = mk('s1', 'song', songGens[0].id, songCity.id, 11, 10);
  const s2 = mk('s2', 'song', songGens[1].id, songCity.id, 11, 11);
  const state: GameState = {
    ...base,
    units: { ...base.units, m1, m2, s1, s2 },
  };
  return { state, m1, m2, s1, s2 };
}

/** 把戰術單位擺到單挑鄰接位置：m1(7,5)-s1(8,5)、m2(9,6)-s2(9,5)。
 * 會話建立時每方只有第一支部隊是主將，測試用補丁把 m2／s2 也設為主將，
 * 才能單挑第二位俘虜。 */
function placeDuelPairs(battle: TacticalBattle): TacticalBattle {
  return {
    ...battle,
    units: {
      ...battle.units,
      m1: { ...battle.units['m1'], col: 7, row: 5 },
      s1: { ...battle.units['s1'], col: 8, row: 5 },
      m2: { ...battle.units['m2'], col: 9, row: 6, isCommander: true },
      s2: { ...battle.units['s2'], col: 9, row: 5, isCommander: true },
    },
  };
}

/** 找一組種子：m1 單挑俘 s1、m2 單挑俘 s2。 */
function findWorldTwoCaptureSeed(state: GameState): number {
  for (let seed = 1; seed <= 5000; seed++) {
    const session = createBattleSession(state, 'm1', 's1', seed);
    if ('error' in session) continue;
    const placed = placeDuelPairs(session.battle);
    const first = duelCommanders(placed, 'm1', 's1');
    if (first.duel?.capturedId !== 's1') continue;
    const second = duelCommanders(first.battle, 'm2', 's2');
    if (second.duel?.capturedId === 's2') return seed;
  }
  throw new Error('找不到世界戰鬥兩位皆俘的種子');
}

describe('Prisoner pool write-back', () => {
  it('two captives can take different dispositions; gold and loyalty add up', () => {
    const { state, s1, s2 } = twoCaptiveWorld();
    const seed = findWorldTwoCaptureSeed(state);
    const session = createBattleSession(state, 'm1', 's1', seed);
    if ('error' in session) throw new Error(session.error);
    let battle = placeDuelPairs(session.battle);
    battle = duelCommanders(battle, 'm1', 's1').battle;
    battle = duelCommanders(battle, 'm2', 's2').battle;
    expect(battle.capturedCommanderIds).toEqual(['s1', 's2']);
    const finished: TacticalBattle = {
      ...battle,
      phase: 'attacker_won',
      winnerFactionId: 'mongol',
    };
    const goldBefore = state.factions['mongol'].gold;
    const { state: next, summary } = applyBattleResultToState(state, finished, {
      captiveChoices: { s1: 'recruit', s2: 'ransom' },
    });
    // 兩位俘虜各有處置結果
    expect(summary.captiveNames).toEqual([
      state.generals[s1.generalId!]?.name,
      state.generals[s2.generalId!]?.name,
    ]);
    expect(summary.captiveOutcomes.join('')).toContain('登庸');
    expect(summary.captiveOutcomes.join('')).toContain('贖回');
    expect(summary.goldGained).toBe(300);
    expect(next.factions['mongol'].gold).toBe(goldBefore + 300);
    // s1 登庸：改屬蒙古、忠誠 70；s2 贖回：仍屬南宋、現役
    expect(next.generals[s1.generalId!]?.factionId).toBe('mongol');
    expect(next.generals[s1.generalId!]?.loyalty).toBe(70);
    expect(next.generals[s1.generalId!]?.status).toBe('active');
    expect(next.generals[s2.generalId!]?.factionId).toBe('song');
    expect(next.generals[s2.generalId!]?.status).toBe('active');
    // 單挑被俘的兩支部隊戰後就地解散（Phase 3B-21 無將即解散）
    expect(next.units['s1']).toBeUndefined();
    expect(next.units['s2']).toBeUndefined();
    // 勝方部隊存活，兵力為戰術殘餘
    expect(next.units['m1']).toBeDefined();
    expect(next.units['m2']).toBeDefined();
    expect(next.units['m1']!.strength).toBe(battle.units['m1'].hp);
    expect(next.units['m2']!.strength).toBe(battle.units['m2'].hp);
  });

  it('loot from the first captive transfers to the winning commander', () => {
    const { state, s1 } = twoCaptiveWorld();
    const treasureId = Object.keys(state.treasures)[0];
    const withTreasure: GameState = {
      ...state,
      generals: {
        ...state.generals,
        [s1.generalId!]: {
          ...state.generals[s1.generalId!],
          treasureIds: [treasureId],
        },
      },
      treasures: {
        ...state.treasures,
        [treasureId]: {
          ...state.treasures[treasureId],
          ownerGeneralId: s1.generalId ?? null,
        },
      },
    };
    // 找一組種子：兩位皆俘，且戰利品有擲中（第一位俘虜 s1 身上有寶物）
    let seed = -1;
    let lootedBattle: TacticalBattle | null = null;
    for (let s = 1; s <= 5000 && seed < 0; s++) {
      const session = createBattleSession(withTreasure, 'm1', 's1', s);
      if ('error' in session) continue;
      let b = placeDuelPairs(session.battle);
      b = duelCommanders(b, 'm1', 's1').battle;
      if (b.capturedCommanderIds[0] !== 's1') continue;
      b = duelCommanders(b, 'm2', 's2').battle;
      if (b.capturedCommanderIds[1] !== 's2') continue;
      const loot = rollTreasureLoot(b);
      if (loot.looted && loot.treasureId === treasureId) {
        seed = s;
        lootedBattle = loot.battle;
      }
    }
    expect(seed).toBeGreaterThan(0);
    expect(lootedBattle).not.toBeNull();
    const finished: TacticalBattle = {
      ...lootedBattle!,
      phase: 'attacker_won',
      winnerFactionId: 'mongol',
    };
    const { state: next, summary } = applyBattleResultToState(withTreasure, finished, {
      captiveChoices: { s1: 'release', s2: 'release' },
      lootedTreasureId: treasureId,
    });
    expect(summary.lootedTreasureName).toBe(withTreasure.treasures[treasureId].name);
    // 寶物轉給勝方主將（m1 的帶隊武將）
    expect(next.treasures[treasureId].ownerGeneralId).toBe(
      withTreasure.units['m1'].generalId ?? null
    );
    // 從被俘武將身上移除
    expect(next.generals[s1.generalId!]?.treasureIds).not.toContain(treasureId);
  });

  it('winner-side captive is rescued, loser captive is still disposed', () => {
    const { state } = twoCaptiveWorld();
    const session = createBattleSession(state, 'm1', 's1', 1);
    if ('error' in session) throw new Error(session.error);
    // 勝方主將 m1 中途被俘（HP 歸零）、敗方主將 s1 單挑被俘（存活）
    const battle: TacticalBattle = {
      ...session.battle,
      phase: 'attacker_won',
      winnerFactionId: 'mongol',
      capturedCommanderIds: ['s1', 'm1'],
      units: {
        ...session.battle.units,
        m1: { ...session.battle.units['m1'], hp: 0 },
        s1: { ...session.battle.units['s1'], hp: 1, isCommander: false },
      },
    };
    const { state: next, summary } = applyBattleResultToState(state, battle, {
      captiveChoices: { s1: 'ransom' },
    });
    // 只有敗方俘虜 s1 被處置
    expect(summary.captiveNames).toHaveLength(1);
    expect(summary.captiveOutcomes.join('')).toContain('贖回');
    expect(summary.goldGained).toBe(300);
    // 勝方主將救回：武將仍為現役蒙古將領（部隊本身 HP 歸零，按陣亡刪除）
    expect(summary.notes.join('')).toContain('救回');
    expect(next.generals[state.units['m1'].generalId!]?.status).toBe('active');
    expect(next.generals[state.units['m1'].generalId!]?.factionId).toBe('mongol');
    expect(next.units['m1']).toBeUndefined();
  });

  it('no captives: write-back is unchanged', () => {
    const { state } = twoCaptiveWorld();
    const session = createBattleSession(state, 'm1', 's1', 1);
    if ('error' in session) throw new Error(session.error);
    const finished: TacticalBattle = {
      ...session.battle,
      phase: 'attacker_won',
      winnerFactionId: 'mongol',
    };
    const { summary } = applyBattleResultToState(state, finished, {});
    expect(summary.captiveNames).toEqual([]);
    expect(summary.captiveOutcomes).toEqual([]);
    expect(summary.goldGained).toBe(0);
  });
});
