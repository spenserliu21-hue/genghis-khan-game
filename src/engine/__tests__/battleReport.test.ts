/**
 * Phase 3B-24 — 俘虜與戰利品 UI（戰鬥線第 5 項）。
 *
 * 邏輯層測試（不寫 DOM 快照測試）：
 * - getNewCaptives：戰鬥中新增俘虜的偵測（供即時通知橫幅）
 * - getLootDisplay：戰利品呈現（有繳獲／未繳獲原因／歸屬，與回寫一致）
 * - buildBattleSummary：戰後摘要數字（陣亡／撤退／俘虜人數／贖金總額）
 * - applyBattleResultToState 編年史：贖金總額一行
 *
 * 處置邏輯本身不重測（登庸忠誠 70／贖金 300／戰利品 50% 皆沿用既有規則，
 * 見 prisonerPool.test.ts）；本檔只驗證「呈現用的數字與回寫一致」。
 */
import { describe, expect, it } from 'vitest';
import { createInitialGameState } from '../gameEngine';
import type { GameState, Unit, UnitAptitudes, UnitType } from '../../types/game';
import {
  applyBattleResultToState,
  buildBattleSummary,
  createBattleSession,
  getLootDisplay,
  getNewCaptives,
} from '../tacticalBattleSession';
import {
  createTacticalBattle,
  duelCommanders,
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
      unitInput('a1', 'mongol_light_cav', 'mongol', 7, 5, {
        isCommander: true,
        combat: 90,
        generalId: 'gen_a1',
        generalName: '蒙古主將',
      }),
      unitInput('a2', 'mongol_light_cav', 'mongol', 9, 6, { isCommander: true, combat: 90 }),
    ],
    defenderUnits: [
      unitInput('d1', 'chinese_crossbow', 'song', 8, 5, {
        isCommander: true,
        combat: 40,
        treasureIds: ['TR-01'],
        generalId: 'gen_d1',
        generalName: '南宋主將甲',
      }),
      unitInput('d2', 'chinese_crossbow', 'song', 9, 5, {
        isCommander: true,
        combat: 40,
        treasureIds: ['TR-02'],
        generalId: 'gen_d2',
        generalName: '南宋主將乙',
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

function baseState(): GameState {
  return createInitialGameState('mongol', 'style_a', { lifespanMode: 'immortal' });
}

describe('getNewCaptives detects newly captured commanders', () => {
  it('no new captives when the pool is unchanged', () => {
    const battle = twoCommanderBattle(1);
    expect(getNewCaptives(battle, battle)).toEqual([]);
  });

  it('reports a newly captured commander', () => {
    const seed = findTwoCaptureSeed();
    const before = twoCommanderBattle(seed);
    const after = duelCommanders(before, 'a1', 'd1').battle;
    const fresh = getNewCaptives(before, after);
    expect(fresh.map((u) => u.id)).toEqual(['d1']);
  });

  it('reports both new captives in capture order, ignores disposed ones', () => {
    const seed = findTwoCaptureSeed();
    let battle = twoCommanderBattle(seed);
    const before = battle;
    battle = duelCommanders(battle, 'a1', 'd1').battle;
    battle = duelCommanders(battle, 'a2', 'd2').battle;
    expect(getNewCaptives(before, battle).map((u) => u.id)).toEqual(['d1', 'd2']);
    // d1 已處置移出池：再比對時不算新增
    const disposed: TacticalBattle = {
      ...battle,
      capturedCommanderIds: ['d2'],
    };
    expect(getNewCaptives(battle, disposed)).toEqual([]);
  });
});

describe('getLootDisplay presents loot consistently with write-back', () => {
  it('pending before the loot roll', () => {
    const state = baseState();
    const battle: TacticalBattle = {
      ...twoCommanderBattle(1),
      phase: 'attacker_won',
      winnerFactionId: 'mongol',
    };
    const display = getLootDisplay(state, battle, null);
    expect(display.status).toBe('pending');
    expect(display.treasureName).toBeNull();
  });

  it('looted: treasure name, grade, effect and winner commander as recipient', () => {
    const state = baseState();
    const battle: TacticalBattle = {
      ...twoCommanderBattle(1),
      phase: 'attacker_won',
      winnerFactionId: 'mongol',
    };
    const display = getLootDisplay(state, battle, {
      looted: true,
      treasureId: 'TR-01',
      roll: 0.1,
    });
    expect(display.status).toBe('looted');
    expect(display.treasureName).toBe('成吉思汗蘇魯錠矛');
    expect(display.treasureGrade).toBe('S');
    expect(display.treasureEffect).toBe('全軍騎兵衝鋒 +10%');
    expect(display.recipientKind).toBe('general');
    expect(display.recipientName).toBe('蒙古主將');
  });

  it('looted: falls back to the winner city when no winner commander has a general', () => {
    const state = baseState();
    const battle = twoCommanderBattle(1);
    const noGeneralBattle: TacticalBattle = {
      ...battle,
      phase: 'attacker_won',
      winnerFactionId: 'mongol',
      units: {
        ...battle.units,
        a1: { ...battle.units['a1'], generalId: undefined, generalName: undefined },
        a2: { ...battle.units['a2'], generalId: undefined, generalName: undefined },
      },
    };
    const display = getLootDisplay(state, noGeneralBattle, {
      looted: true,
      treasureId: 'TR-01',
      roll: 0.1,
    });
    const mongolCity = Object.values(state.cities).find((c) => c.factionId === 'mongol')!;
    expect(display.status).toBe('looted');
    expect(display.recipientKind).toBe('city');
    expect(display.recipientName).toBe(mongolCity.name);
  });

  it('no loot: no captives at all', () => {
    const state = baseState();
    const battle: TacticalBattle = {
      ...twoCommanderBattle(1),
      phase: 'attacker_won',
      winnerFactionId: 'mongol',
    };
    const display = getLootDisplay(state, battle, {
      looted: false,
      treasureId: null,
      roll: 0.9,
    });
    expect(display.status).toBe('none');
    expect(display.reason).toBe('本戰無俘虜可繳獲');
  });

  it('no loot: first captive holds no treasure', () => {
    const state = baseState();
    const seed = findTwoCaptureSeed();
    let battle = twoCommanderBattle(seed);
    battle = duelCommanders(battle, 'a1', 'd1').battle;
    battle = duelCommanders(battle, 'a2', 'd2').battle;
    const stripped: TacticalBattle = {
      ...battle,
      phase: 'attacker_won',
      winnerFactionId: 'mongol',
      units: { ...battle.units, d1: { ...battle.units['d1'], treasureIds: [] } },
    };
    const display = getLootDisplay(state, stripped, {
      looted: false,
      treasureId: null,
      roll: 0.1,
    });
    expect(display.status).toBe('none');
    expect(display.reason).toBe('俘虜身上無寶物');
  });

  it('no loot: captive has a treasure but the roll missed', () => {
    const state = baseState();
    const seed = findTwoCaptureSeed();
    let battle = twoCommanderBattle(seed);
    battle = duelCommanders(battle, 'a1', 'd1').battle;
    battle = duelCommanders(battle, 'a2', 'd2').battle;
    const finished: TacticalBattle = {
      ...battle,
      phase: 'attacker_won',
      winnerFactionId: 'mongol',
    };
    const display = getLootDisplay(state, finished, {
      looted: false,
      treasureId: null,
      roll: 0.9,
    });
    expect(display.status).toBe('none');
    expect(display.reason).toBe('擲骰未中（繳獲機率 50%）');
  });
});

describe('buildBattleSummary numbers match write-back', () => {
  function finishedBattle(): TacticalBattle {
    const battle = twoCommanderBattle(1);
    return {
      ...battle,
      round: 5,
      phase: 'attacker_won',
      winnerFactionId: 'mongol',
      capturedCommanderIds: ['d2'],
      units: {
        ...battle.units,
        a1: { ...battle.units['a1'], hp: 150 },
        a2: { ...battle.units['a2'], hp: 0 },
        d1: { ...battle.units['d1'], hp: 120, retreated: true },
        d2: { ...battle.units['d2'], hp: 1 },
      },
    };
  }

  it('killed, retreated, survivors, captive count and ransom total', () => {
    const state = baseState();
    const summary = buildBattleSummary(state, finishedBattle(), { d2: 'ransom' }, null);
    expect(summary.winnerName).toBe(
      state.factions['mongol']?.name ?? 'mongol'
    );
    expect(summary.rounds).toBe(5);
    expect(summary.killedNames).toEqual(['a2']);
    expect(summary.retreatedNames).toEqual(['d1']);
    expect(summary.survivorNames).toEqual([
      { name: 'a1', hp: 150 },
      { name: 'd2', hp: 1 },
    ]);
    expect(summary.captiveCount).toBe(1);
    expect(summary.captiveNames).toEqual(['南宋主將乙']);
    expect(summary.ransomGold).toBe(300);
    expect(summary.loot.status).toBe('pending');
  });

  it('two ransoms total 600; winner-not-player ransoms total 0', () => {
    const state = baseState();
    const seed = findTwoCaptureSeed();
    let battle = twoCommanderBattle(seed);
    battle = duelCommanders(battle, 'a1', 'd1').battle;
    battle = duelCommanders(battle, 'a2', 'd2').battle;
    const finished: TacticalBattle = {
      ...battle,
      phase: 'attacker_won',
      winnerFactionId: 'mongol',
    };
    const summary = buildBattleSummary(
      state,
      finished,
      { d1: 'ransom', d2: 'ransom' },
      null
    );
    expect(summary.captiveCount).toBe(2);
    expect(summary.ransomGold).toBe(600);

    const lost: TacticalBattle = { ...finished, winnerFactionId: 'song' };
    const lostSummary = buildBattleSummary(
      state,
      lost,
      { d1: 'ransom', d2: 'ransom' },
      null
    );
    expect(lostSummary.ransomGold).toBe(0);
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

/** 把戰術單位擺到單挑鄰接位置：m1(7,5)-s1(8,5)、m2(9,6)-s2(9,5)。 */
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

describe('chronicle records the total ransom', () => {
  it('two ransoms write one total line of 600', () => {
    const { state } = twoCaptiveWorld();
    const seed = findWorldTwoCaptureSeed(state);
    const session = createBattleSession(state, 'm1', 's1', seed);
    if ('error' in session) throw new Error(session.error);
    let battle = placeDuelPairs(session.battle);
    battle = duelCommanders(battle, 'm1', 's1').battle;
    battle = duelCommanders(battle, 'm2', 's2').battle;
    const finished: TacticalBattle = {
      ...battle,
      phase: 'attacker_won',
      winnerFactionId: 'mongol',
    };
    const { state: next, summary } = applyBattleResultToState(state, finished, {
      captiveChoices: { s1: 'ransom', s2: 'ransom' },
    });
    expect(summary.goldGained).toBe(600);
    const texts = next.logs.map((l) => l.text);
    expect(texts).toContain('此戰俘虜贖金共得金 600');
  });

  it('no ransom writes no total line', () => {
    const { state } = twoCaptiveWorld();
    const seed = findWorldTwoCaptureSeed(state);
    const session = createBattleSession(state, 'm1', 's1', seed);
    if ('error' in session) throw new Error(session.error);
    let battle = placeDuelPairs(session.battle);
    battle = duelCommanders(battle, 'm1', 's1').battle;
    battle = duelCommanders(battle, 'm2', 's2').battle;
    const finished: TacticalBattle = {
      ...battle,
      phase: 'attacker_won',
      winnerFactionId: 'mongol',
    };
    const { state: next, summary } = applyBattleResultToState(state, finished, {
      captiveChoices: { s1: 'recruit', s2: 'release' },
    });
    expect(summary.goldGained).toBe(0);
    const texts = next.logs.map((l) => l.text);
    expect(texts.filter((t) => t.includes('贖金共得金'))).toEqual([]);
  });
});
