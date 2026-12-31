/**
 * Phase 3B-20 — 單挑平手與戰敗被俘規則測試。
 *
 * 規則（用戶 2026-12-20 定案）：
 * - 平手（分數差 < 0.5）：雙方各自退出，沒有勝負——士氣不變、不受傷，AP 照扣 2。
 * - 戰敗被俘：未達戰死條件 15%，戰死條件觸發（30% 傷害會把兵力扣到歸零）70%，
 *   被俘就不用死。被俘武將進俘虜池，戰後走既有四選一處置；其部隊戰後就地解散
 *   （Phase 3B-21：主將被俘，部隊解散，400 人口加回出發城市），不再留為無將之兵。
 * 測試用種子搜尋（引擎為種子 RNG，同一種子結果確定）：在 1..5000 內找符合
 * 條件的種子，而非硬寫某個種子的擲值。
 */
import { describe, expect, it } from 'vitest';
import {
  createInitialGameState,
  DISBAND_POPULATION_RETURN,
  findIdleGeneralsAtCity,
  recruitUnit,
} from '../gameEngine';
import type { GameState, Unit } from '../../types/game';
import {
  createTacticalBattle,
  duelCommanders,
  rallyMorale,
  type TacticalBattle,
  type TacticalUnitInput,
} from '../tacticalBattle';
import { applyBattleResultToState } from '../tacticalBattleSession';

const APT = { cavalry: 'B', archery: 'B', infantry: 'B', siege: 'B', naval: 'C' } as const;

function duelUnit(
  id: string,
  type: TacticalUnitInput['type'],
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
    maxHp: opts.maxHp,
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

/**
 * 單挑戰場：攻方主將（武 99／統 99）vs 守方主將（武 40／統 40），鄰接。
 * 攻方分數必高於守方（148.5+20r vs 80-20r），勝負確定，只差俘虜擲值。
 * equal=true 時雙方同為 99／99，用來找平手種子。
 */
function duelBattle(
  seed: number,
  opts: { defenderHp?: number; defenderMaxHp?: number; equal?: boolean } = {}
): TacticalBattle {
  const def = opts.equal ? { combat: 99, leadership: 99 } : { combat: 40, leadership: 40 };
  return createTacticalBattle({
    kind: 'field',
    attackerFactionId: 'mongol',
    defenderFactionId: 'song',
    attackerUnits: [
      duelUnit('a1', 'mongol_light_cav', 'mongol', 7, 5, {
        isCommander: true,
        combat: 99,
        leadership: 99,
        generalId: 'g-att',
        generalName: '攻方主將',
      }),
    ],
    defenderUnits: [
      duelUnit('d1', 'chinese_crossbow', 'song', 8, 5, {
        isCommander: true,
        ...def,
        hp: opts.defenderHp ?? 200,
        maxHp: opts.defenderMaxHp ?? opts.defenderHp ?? 200,
        generalId: 'g-def',
        generalName: '守方主將',
      }),
    ],
    seed,
  });
}

function findSeed(
  pred: (r: ReturnType<typeof duelCommanders>) => boolean,
  make: (seed: number) => TacticalBattle,
  limit = 5000,
  ids: [string, string] = ['a1', 'd1']
): number {
  for (let seed = 1; seed <= limit; seed++) {
    const r = duelCommanders(make(seed), ids[0], ids[1]);
    if (r.ok && pred(r)) return seed;
  }
  throw new Error(`no seed found within ${limit}`);
}

describe('Duel tie', () => {
  it('tie: no morale/hp change, AP still spent, no captive, battle continues', () => {
    const seed = findSeed(
      (r) => r.duel?.tied === true,
      (s) => duelBattle(s, { equal: true })
    );
    const before = duelBattle(seed, { equal: true });
    const result = duelCommanders(before, 'a1', 'd1');
    expect(result.ok).toBe(true);
    expect(result.duel?.tied).toBe(true);
    expect(result.duel?.winnerId).toBeNull();
    expect(result.duel?.loserId).toBeNull();
    expect(result.duel?.capturedId).toBeNull();
    expect(result.battle.units['a1'].morale).toBe(80);
    expect(result.battle.units['d1'].morale).toBe(80);
    expect(result.battle.units['a1'].hp).toBe(200);
    expect(result.battle.units['d1'].hp).toBe(200);
    // AP 照扣 2（單挑已經發生）
    expect(result.battle.units['a1'].ap).toBe(before.units['a1'].ap - 2);
    expect(result.battle.capturedCommanderIds).toEqual([]);
    expect(result.battle.phase).toBe('ongoing');
    expect(result.battle.log.join('')).toContain('平手');
  });
});

describe('Duel capture (non-lethal, 15%)', () => {
  it('captured: loser hp reduced, no longer commander, enters captive pool, battle continues', () => {
    const seed = findSeed(
      (r) => r.duel?.capturedId === 'd1',
      (s) => duelBattle(s)
    );
    const result = duelCommanders(duelBattle(seed), 'a1', 'd1');
    expect(result.ok).toBe(true);
    expect(result.duel?.tied).toBe(false);
    expect(result.duel?.winnerId).toBe('a1');
    expect(result.duel?.loserId).toBe('d1');
    expect(result.duel?.capturedId).toBe('d1');
    expect(result.duel?.captureChance).toBe(0.15);
    expect(result.duel?.captureRoll).not.toBeNull();
    expect(result.duel!.captureRoll!).toBeLessThan(0.15);
    expect(result.duel?.wound).toBe(60);
    // 敗方：士氣 -25、兵力 200→140、變為無將之兵、武將進俘虜池
    expect(result.battle.units['d1'].morale).toBe(55);
    expect(result.battle.units['d1'].hp).toBe(140);
    expect(result.battle.units['d1'].isCommander).toBe(false);
    expect(result.battle.units['d1'].generalId).toBe('g-def');
    expect(result.battle.capturedCommanderIds).toEqual(['d1']);
    // 勝方士氣 +25、戰鬥繼續（主將未死，只是被俘）
    expect(result.battle.units['a1'].morale).toBe(100);
    expect(result.battle.phase).toBe('ongoing');
    expect(result.battle.log.join('')).toContain('被俘');
  });

  it('not captured: loser hp reduced, still commander, no captive', () => {
    const seed = findSeed(
      (r) => r.duel?.capturedId === null && r.duel?.tied === false,
      (s) => duelBattle(s)
    );
    const result = duelCommanders(duelBattle(seed), 'a1', 'd1');
    expect(result.ok).toBe(true);
    expect(result.duel?.captureChance).toBe(0.15);
    expect(result.duel!.captureRoll!).toBeGreaterThanOrEqual(0.15);
    expect(result.battle.units['d1'].hp).toBe(140);
    expect(result.battle.units['d1'].isCommander).toBe(true);
    expect(result.battle.capturedCommanderIds).toEqual([]);
    expect(result.battle.phase).toBe('ongoing');
  });

  it('captured unit can no longer use commander-only commands', () => {
    const seed = findSeed(
      (r) => r.duel?.capturedId === 'd1',
      (s) => duelBattle(s)
    );
    const captured = duelCommanders(duelBattle(seed), 'a1', 'd1').battle;
    const rally = rallyMorale(captured, 'd1');
    expect(rally.ok).toBe(false);
    expect(rally.error).toContain('主將');
    // 被俘部隊也不能再單挑（不再是主將）
    const duelAgain = duelCommanders(captured, 'd1', 'a1');
    expect(duelAgain.ok).toBe(false);
    expect(duelAgain.error).toContain('主將');
  });
});

describe('Duel capture (lethal, 70%)', () => {
  // 敗方 hp 50／maxHp 200：30% 傷害為 60，hp - 60 <= 0，戰死條件觸發。
  it('captured instead of dying: hp floored at 1, no longer commander, battle continues', () => {
    const seed = findSeed(
      (r) => r.duel?.capturedId === 'd1',
      (s) => duelBattle(s, { defenderHp: 50, defenderMaxHp: 200 })
    );
    const result = duelCommanders(duelBattle(seed, { defenderHp: 50, defenderMaxHp: 200 }), 'a1', 'd1');
    expect(result.ok).toBe(true);
    expect(result.duel?.captureChance).toBe(0.7);
    expect(result.duel!.captureRoll!).toBeLessThan(0.7);
    expect(result.battle.units['d1'].hp).toBe(1);
    expect(result.battle.units['d1'].isCommander).toBe(false);
    expect(result.battle.capturedCommanderIds).toEqual(['d1']);
    // 主將未死（被俘），戰鬥不因主將戰死而結束
    expect(result.battle.phase).toBe('ongoing');
    expect(result.battle.log.join('')).toContain('本應戰死，改為被俘');
  });

  it('not captured when lethal: hp 0, commander dead, attacker wins (existing rule)', () => {
    const seed = findSeed(
      (r) => r.duel?.capturedId === null && r.duel?.tied === false,
      (s) => duelBattle(s, { defenderHp: 50, defenderMaxHp: 200 })
    );
    const result = duelCommanders(duelBattle(seed, { defenderHp: 50, defenderMaxHp: 200 }), 'a1', 'd1');
    expect(result.ok).toBe(true);
    expect(result.duel?.captureChance).toBe(0.7);
    expect(result.duel!.captureRoll!).toBeGreaterThanOrEqual(0.7);
    expect(result.battle.units['d1'].hp).toBe(0);
    // 既有路徑：HP 歸零的主將進俘虜池待處置
    expect(result.battle.capturedCommanderIds).toEqual(['d1']);
    expect(result.battle.phase).toBe('attacker_won');
  });
});

/** 單挑被俘的戰後回寫：用真實初始狀態建一場戰鬥，敗方武將進俘虜池。 */
function worldDuelSetup(): { state: GameState; attacker: Unit; defender: Unit } {
  // 開局已無戰鬥部隊（Phase 3B-21），招募兩支帶隊戰鬥部隊作為單挑雙方；
  // 戰術戰場的武將數值以 99／40 固定，使單挑勝負確定、只差俘虜擲值。
  const base = createInitialGameState('mongol', 'style_a', { lifespanMode: 'immortal' });
  const mongolLeader = findIdleGeneralsAtCity(base, 'karakorum')[0]!;
  const recA = recruitUnit(base, 'karakorum', 'mongol_light_cav', mongolLeader.id);
  expect(recA.ok).toBe(true);
  const attacker = Object.values(recA.state.units).find(
    (u) => u.factionId === 'mongol' && u.type === 'mongol_light_cav'
  )!;
  const songLeader = findIdleGeneralsAtCity(recA.state, 'chengdu')[0]!;
  const recD = recruitUnit(recA.state, 'chengdu', 'chinese_heavy_inf', songLeader.id);
  expect(recD.ok).toBe(true);
  const defender = Object.values(recD.state.units).find(
    (u) => u.factionId === 'song' && u.type === 'chinese_heavy_inf'
  )!;
  return { state: recD.state, attacker, defender };
}

function worldDuelBattle(state: GameState, attacker: Unit, defender: Unit, seed: number): TacticalBattle {
  const battle = createTacticalBattle({
    kind: 'field',
    attackerFactionId: 'mongol',
    defenderFactionId: 'song',
    attackerUnits: [
      {
        id: attacker.id,
        name: attacker.name,
        type: attacker.type,
        factionId: 'mongol',
        col: 7,
        row: 5,
        hp: attacker.strength,
        leadership: 99,
        combat: 99,
        aptitudes: APT,
        isCommander: true,
        morale: 80,
        treasureIds: [],
        generalId: attacker.generalId,
        generalName: state.generals[attacker.generalId!]?.name,
      },
    ],
    defenderUnits: [
      {
        id: defender.id,
        name: defender.name,
        type: defender.type,
        factionId: 'song',
        col: 8,
        row: 5,
        hp: defender.strength,
        leadership: 40,
        combat: 40,
        aptitudes: APT,
        isCommander: true,
        morale: 80,
        treasureIds: [],
        generalId: defender.generalId,
        generalName: state.generals[defender.generalId!]?.name,
      },
    ],
    seed,
  });
  return battle;
}

describe('Duel capture writeback', () => {
  it('captive general goes through the four dispositions; loser unit disbands (Phase 3B-21)', () => {
    const { state, attacker, defender } = worldDuelSetup();
    const seed = findSeed(
      (r) => r.duel?.capturedId === defender.id,
      (s) => worldDuelBattle(state, attacker, defender, s),
      5000,
      [attacker.id, defender.id]
    );
    const dueled = duelCommanders(worldDuelBattle(state, attacker, defender, seed), attacker.id, defender.id);
    expect(dueled.duel?.capturedId).toBe(defender.id);
    const finished: TacticalBattle = {
      ...dueled.battle,
      phase: 'attacker_won',
      winnerFactionId: 'mongol',
    };
    const homeCityId = defender.homeCityId;
    const popBefore = state.cities[homeCityId].population;

    // 登庸：武將改屬勝方、忠誠 70；敗方部隊就地解散，400 人口加回出發城市
    const recruited = applyBattleResultToState(state, finished, { captiveChoices: { [defender.id]: 'recruit' } });
    expect(recruited.summary.captiveNames).toContain(state.generals[defender.generalId!]?.name);
    expect(recruited.summary.captiveOutcomes.join('')).toContain('登庸');
    expect(recruited.state.units[defender.id]).toBeUndefined();
    expect(recruited.state.cities[homeCityId].population).toBe(
      popBefore + DISBAND_POPULATION_RETURN
    );
    expect(recruited.summary.notes.join('\n')).toContain('就地解散');
    expect(recruited.state.generals[defender.generalId!]?.factionId).toBe('mongol');
    expect(recruited.state.generals[defender.generalId!]?.loyalty).toBe(70);

    // 贖金：勝方金 +300；部隊同樣解散
    const ransomed = applyBattleResultToState(state, finished, { captiveChoices: { [defender.id]: 'ransom' } });
    expect(ransomed.summary.goldGained).toBe(300);
    expect(ransomed.state.factions['mongol'].gold).toBe(state.factions['mongol'].gold + 300);
    expect(ransomed.state.units[defender.id]).toBeUndefined();

    // 處決：武將改已故；部隊解散
    const executed = applyBattleResultToState(state, finished, { captiveChoices: { [defender.id]: 'execute' } });
    expect(executed.state.generals[defender.generalId!]?.status).toBe('deceased');
    expect(executed.state.units[defender.id]).toBeUndefined();

    // 釋放：武將不變（仍屬宋、現役），但部隊仍解散（主將被俘，部隊解散）
    const released = applyBattleResultToState(state, finished, { captiveChoices: { [defender.id]: 'release' } });
    expect(released.state.generals[defender.generalId!]?.factionId).toBe('song');
    expect(released.state.generals[defender.generalId!]?.status).toBe('active');
    expect(released.state.units[defender.id]).toBeUndefined();
  });

  it('captive of the winning side is rescued: unit keeps its general', () => {
    const { state, attacker, defender } = worldDuelSetup();
    const seed = findSeed(
      (r) => r.duel?.capturedId === defender.id,
      (s) => worldDuelBattle(state, attacker, defender, s),
      5000,
      [attacker.id, defender.id]
    );
    const dueled = duelCommanders(worldDuelBattle(state, attacker, defender, seed), attacker.id, defender.id);
    expect(dueled.duel?.capturedId).toBe(defender.id);
    // 敗方武將被俘，但其勢力最終獲勝 → 戰後由勝方救回，不處置
    const finished: TacticalBattle = {
      ...dueled.battle,
      phase: 'defender_won',
      winnerFactionId: 'song',
    };
    const { state: next, summary } = applyBattleResultToState(state, finished);
    expect(next.units[defender.id].generalId).toBe(defender.generalId);
    expect(next.generals[defender.generalId!]?.factionId).toBe('song');
    expect(summary.captiveOutcomes).toEqual([]);
    expect(summary.notes.join('')).toContain('救回');
  });
});
