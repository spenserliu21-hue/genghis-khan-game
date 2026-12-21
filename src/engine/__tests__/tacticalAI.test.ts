import { describe, expect, it } from 'vitest';
import type { UnitAptitudes, UnitType } from '../../types/game';
import { hexDistance } from '../../utils/hex';
import {
  createTacticalBattle,
  endTacticalRound,
  type TacticalBattle,
  type TacticalUnitInput,
} from '../tacticalBattle';
import { autoResolveBattle } from '../tacticalBattleSession';
import { planAiStep, runAiFactionTurn } from '../tacticalAI';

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
    name: id,
    type,
    factionId,
    col,
    row,
    hp: opts.hp ?? 200,
    maxHp: opts.maxHp ?? opts.hp ?? 200,
    leadership: opts.leadership ?? 80,
    combat: opts.combat ?? 80,
    aptitudes: APT,
    isCommander: opts.isCommander ?? false,
    morale: opts.morale ?? 80,
    treasureIds: opts.treasureIds ?? [],
    generalId: opts.generalId,
  };
}

function makeBattle(
  attackerUnits: TacticalUnitInput[],
  defenderUnits: TacticalUnitInput[],
  opts: { kind?: 'field' | 'siege'; seed?: number } = {}
): TacticalBattle {
  return createTacticalBattle({
    kind: opts.kind ?? 'field',
    attackerFactionId: 'mongol',
    defenderFactionId: 'song',
    attackerUnits,
    defenderUnits,
    seed: opts.seed ?? 1,
  });
}

/** 戰場投影（去 log 以外的可比狀態）：單位 HP／位置／士氣／AP／撤退與回合資訊。 */
function project(battle: TacticalBattle): string {
  return JSON.stringify({
    round: battle.round,
    phase: battle.phase,
    turn: battle.turnFactionId,
    winner: battle.winnerFactionId,
    log: battle.log,
    units: Object.values(battle.units)
      .map((u) => ({
        id: u.id,
        hp: u.hp,
        col: u.col,
        row: u.row,
        morale: u.morale,
        ap: u.ap,
        retreated: u.retreated,
        defending: u.defending,
      }))
      .sort((a, b) => a.id.localeCompare(b.id)),
  });
}

describe('AI 進攻：相剋與擊殺優先', () => {
  it('鄰接弱敵時進攻（包抄），敵軍兵力減少', () => {
    const battle = makeBattle(
      [unit('a1', 'mongol_light_cav', 'mongol', 7, 5, { isCommander: true })],
      [unit('d1', 'chinese_crossbow', 'song', 8, 5)]
    );
    const step = planAiStep(battle, 'mongol', []);
    expect(step.action.commandId).toBe('flank');
    expect(step.battle.units['d1'].hp).toBeLessThan(200);
    expect(step.turnDone).toBe(false);
  });

  it('鄰接兩敵時先打可擊殺者', () => {
    const battle = makeBattle(
      [unit('a1', 'mongol_light_cav', 'mongol', 7, 5, { isCommander: true })],
      [
        unit('d1', 'chinese_crossbow', 'song', 8, 5, { hp: 10 }),
        unit('d2', 'chinese_heavy_inf', 'song', 7, 6, { hp: 200 }),
      ]
    );
    const step = planAiStep(battle, 'mongol', []);
    expect(step.action.targetUnitId).toBe('d1');
    expect(step.battle.units['d1'].hp).toBe(0);
    expect(step.battle.units['d2'].hp).toBe(200);
  });

  it('騎兵直線 2 格外敵軍時衝鋒（非長槍方陣）', () => {
    const battle = makeBattle(
      [unit('a1', 'mongol_light_cav', 'mongol', 7, 5, { isCommander: true })],
      [unit('d1', 'chinese_crossbow', 'song', 9, 5)]
    );
    const step = planAiStep(battle, 'mongol', []);
    expect(step.action.commandId).toBe('charge');
    expect(step.battle.units['d1'].hp).toBeLessThan(200);
  });

  it('衝鋒撞長槍方陣、反傷會重創自己時不衝鋒', () => {
    const battle = makeBattle(
      [unit('a1', 'mongol_light_cav', 'mongol', 7, 5, { isCommander: true, hp: 60, maxHp: 200 })],
      // 敵軍 100 兵：己方 60 不構成「明顯劣勢」（< 55%），撤退不觸發，才能測到衝鋒判定本身。
      [unit('d1', 'european_pikeman', 'song', 9, 5, { hp: 100, maxHp: 200 })]
    );
    const step = planAiStep(battle, 'mongol', []);
    expect(step.action.commandId).not.toBe('charge');
  });

  it('射程外敵軍時朝敵軍移動、距離縮短', () => {
    const battle = makeBattle(
      [unit('a1', 'mongol_light_cav', 'mongol', 3, 5, { isCommander: true })],
      [unit('d1', 'chinese_crossbow', 'song', 10, 5)]
    );
    const step = planAiStep(battle, 'mongol', []);
    expect(step.action.type).toBe('move');
    expect(hexDistance(step.battle.units['a1'], step.battle.units['d1'])).toBeLessThan(7);
  });
});

describe('AI 撤退：劣勢保存實力', () => {
  it('兵力明顯劣勢且主將有危險時有序撤退', () => {
    const battle = makeBattle(
      [unit('a1', 'mongol_light_cav', 'mongol', 3, 5, { isCommander: true, hp: 100, maxHp: 200 })],
      [
        unit('d1', 'chinese_crossbow', 'song', 10, 5, { hp: 200 }),
        unit('d2', 'chinese_heavy_inf', 'song', 11, 5, { hp: 200 }),
      ]
    );
    const step = planAiStep(battle, 'mongol', []);
    expect(step.action.commandId).toBe('retreat');
    expect(step.battle.units['a1'].retreated).toBe(true);
  });

  it('兵力均勢時不撤退，改為移動接敵', () => {
    const battle = makeBattle(
      [unit('a1', 'mongol_light_cav', 'mongol', 3, 5, { isCommander: true })],
      [unit('d1', 'chinese_crossbow', 'song', 10, 5)]
    );
    const step = planAiStep(battle, 'mongol', []);
    expect(step.battle.units['a1'].retreated).toBe(false);
    expect(step.action.type).toBe('move');
  });

  it('攻城戰守方即使劣勢也不撤退（守城）', () => {
    let battle = makeBattle(
      [unit('a1', 'mongol_light_cav', 'mongol', 9, 5, { hp: 200 })],
      [unit('d1', 'chinese_heavy_inf', 'song', 13, 5, { isCommander: true, hp: 100 })],
      { kind: 'siege' }
    );
    battle = endTacticalRound(battle);
    const step = planAiStep(battle, 'song', []);
    expect(step.battle.units['d1'].retreated).toBe(false);
    expect(step.action.commandId).not.toBe('retreat');
  });
});

describe('AI 單挑：只打有把握的仗', () => {
  it('武勇明顯高於鄰接敵方主將時單挑', () => {
    const battle = makeBattle(
      [unit('a1', 'mongol_light_cav', 'mongol', 7, 5, { isCommander: true, combat: 95, leadership: 90 })],
      [unit('d1', 'chinese_crossbow', 'song', 8, 5, { isCommander: true, combat: 50, leadership: 50 })]
    );
    const step = planAiStep(battle, 'mongol', []);
    expect(step.action.commandId).toBe('duel');
    expect(step.duel).toBeDefined();
  });

  it('武勇明顯低於鄰接敵方主將時不單挑，改為進攻', () => {
    const battle = makeBattle(
      [unit('a1', 'mongol_light_cav', 'mongol', 7, 5, { isCommander: true, combat: 50, leadership: 50 })],
      [unit('d1', 'chinese_crossbow', 'song', 8, 5, { isCommander: true, combat: 95, leadership: 90 })]
    );
    const step = planAiStep(battle, 'mongol', []);
    expect(step.action.commandId).not.toBe('duel');
    expect(step.battle.units['d1'].hp).toBeLessThan(200);
  });

  it('敗北會戰死、分差不夠大時不單挑', () => {
    const battle = makeBattle(
      [
        unit('a1', 'mongol_light_cav', 'mongol', 7, 5, {
          isCommander: true,
          combat: 90,
          leadership: 80,
          hp: 50,
          maxHp: 200,
        }),
      ],
      [
        unit('d1', 'chinese_crossbow', 'song', 8, 5, {
          isCommander: true,
          combat: 80,
          leadership: 80,
          hp: 60,
          maxHp: 200,
        }),
      ]
    );
    const step = planAiStep(battle, 'mongol', []);
    expect(step.action.commandId).not.toBe('duel');
  });

  it('敗北會戰死、但分差夠大時仍單挑', () => {
    const battle = makeBattle(
      [
        unit('a1', 'mongol_light_cav', 'mongol', 7, 5, {
          isCommander: true,
          combat: 100,
          leadership: 100,
          hp: 50,
          maxHp: 200,
        }),
      ],
      [
        unit('d1', 'chinese_crossbow', 'song', 8, 5, {
          isCommander: true,
          combat: 80,
          leadership: 100,
          hp: 60,
          maxHp: 200,
        }),
      ]
    );
    const step = planAiStep(battle, 'mongol', []);
    expect(step.action.commandId).toBe('duel');
  });
});

describe('AI 攻城與士氣', () => {
  it('攻城戰攻方、城門在射程內時優先砲擊城門', () => {
    const battle = makeBattle(
      [unit('a1', 'siege_trebuchet', 'mongol', 9, 5, { isCommander: true })],
      [unit('d1', 'chinese_heavy_inf', 'song', 13, 8, { isCommander: true })],
      { kind: 'siege' }
    );
    const step = planAiStep(battle, 'mongol', []);
    expect(step.action.commandId).toBe('siege');
    const gate = step.battle.cells.flat().find((c) => c.structure === 'gate')!;
    expect(gate.structureHp!).toBeLessThan(300);
  });

  it('主將且 2 支以上友軍士氣低落時鼓舞', () => {
    const battle = makeBattle(
      [
        unit('a1', 'mongol_light_cav', 'mongol', 5, 5, { isCommander: true, morale: 80 }),
        unit('a2', 'mongol_light_cav', 'mongol', 6, 5, { morale: 60 }),
        unit('a3', 'mongol_light_cav', 'mongol', 5, 6, { morale: 60 }),
      ],
      [unit('d1', 'chinese_crossbow', 'song', 12, 5)]
    );
    const step = planAiStep(battle, 'mongol', []);
    expect(step.action.commandId).toBe('rally');
    expect(step.battle.units['a2'].morale).toBe(75);
    expect(step.battle.units['a3'].morale).toBe(75);
  });

  it('重傷部隊無攻擊可用時拉開距離或固守', () => {
    // 敵軍在距離 4：超出衝鋒（3 格）與火攻（2 格）範圍，輕騎射程 1 亦打不到，
    // 才是「無攻擊可用」的情境。
    const battle = makeBattle(
      [unit('a1', 'mongol_light_cav', 'mongol', 7, 5, { isCommander: true, hp: 40, maxHp: 200 })],
      [unit('d1', 'chinese_crossbow', 'song', 11, 5, { hp: 60, maxHp: 200 })]
    );
    const step = planAiStep(battle, 'mongol', []);
    const after = step.battle.units['a1'];
    const fled = hexDistance(after, step.battle.units['d1']) > 4;
    expect(fled || after.defending).toBe(true);
    expect(step.action.commandId).not.toBe('retreat');
  });
});

describe('AI 回合流程與確定性', () => {
  it('每支部隊各行動一次後換邊、回合 +1', () => {
    const battle = makeBattle(
      [
        unit('a1', 'mongol_light_cav', 'mongol', 2, 5, { isCommander: true }),
        unit('a2', 'mongol_light_cav', 'mongol', 2, 6),
      ],
      [unit('d1', 'chinese_crossbow', 'song', 12, 5)]
    );
    const after = runAiFactionTurn(battle, 'mongol');
    expect(after.turnFactionId).toBe('song');
    expect(after.round).toBe(2);
    expect(after.phase).toBe('ongoing');
  });

  it('planAiStep 逐步執行：2 支 AI 部隊共 3 步結束回合', () => {
    const battle = makeBattle(
      [
        unit('a1', 'mongol_light_cav', 'mongol', 2, 5, { isCommander: true }),
        unit('a2', 'mongol_light_cav', 'mongol', 2, 6),
      ],
      [unit('d1', 'chinese_crossbow', 'song', 12, 5)]
    );
    let current = battle;
    let actedIds: string[] = [];
    let steps = 0;
    while (steps < 10) {
      steps++;
      const step = planAiStep(current, 'mongol', actedIds);
      current = step.battle;
      actedIds = step.actedIds;
      if (step.turnDone) break;
    }
    expect(steps).toBe(3);
    expect(current.turnFactionId).toBe('song');
    expect(current.round).toBe(2);
  });

  it('同一種子、同一戰場，AI 回合結果完全確定', () => {
    const build = () =>
      makeBattle(
        [
          unit('a1', 'mongol_light_cav', 'mongol', 2, 5, { isCommander: true }),
          unit('a2', 'mongol_light_cav', 'mongol', 2, 6),
        ],
        [
          unit('d1', 'chinese_crossbow', 'song', 12, 5, { isCommander: true }),
          unit('d2', 'chinese_heavy_inf', 'song', 12, 6),
        ],
        { seed: 7 }
      );
    expect(project(runAiFactionTurn(build(), 'mongol'))).toBe(
      project(runAiFactionTurn(build(), 'mongol'))
    );
  });

  it('autoResolveBattle 必有勝負、同一種子結果確定', () => {
    const build = () =>
      makeBattle(
        [
          unit('a1', 'mongol_light_cav', 'mongol', 2, 5, { isCommander: true }),
          unit('a2', 'mongol_horse_archer', 'mongol', 2, 6),
          unit('a3', 'chinese_heavy_inf', 'mongol', 2, 4),
        ],
        [
          unit('d1', 'chinese_crossbow', 'song', 12, 5, { isCommander: true }),
          unit('d2', 'chinese_heavy_inf', 'song', 12, 6),
          unit('d3', 'genoese_crossbow', 'song', 12, 4),
        ],
        { seed: 42 }
      );
    const first = autoResolveBattle(build());
    const second = autoResolveBattle(build());
    expect(first.phase).not.toBe('ongoing');
    expect(first.winnerFactionId).toBe(second.winnerFactionId);
    expect(project(first)).toBe(project(second));
  });

  it('autoResolveBattle 攻城戰必有勝負', () => {
    const battle = makeBattle(
      [
        unit('a1', 'siege_trebuchet', 'mongol', 9, 5, { isCommander: true }),
        unit('a2', 'mongol_light_cav', 'mongol', 9, 6),
        unit('a3', 'chinese_heavy_inf', 'mongol', 9, 4),
      ],
      [
        unit('d1', 'chinese_heavy_inf', 'song', 13, 5, { isCommander: true }),
        unit('d2', 'chinese_crossbow', 'song', 13, 6),
      ],
      { kind: 'siege', seed: 3 }
    );
    const final = autoResolveBattle(battle);
    expect(final.phase).not.toBe('ongoing');
    expect(final.winnerFactionId).not.toBeNull();
  });
});
