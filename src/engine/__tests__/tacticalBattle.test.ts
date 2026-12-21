import { describe, expect, it } from 'vitest';
import type { UnitAptitudes, UnitType } from '../../types/game';
import { getNeighbors, hexKey } from '../../utils/hex';
import {
  attackTacticalUnit,
  calculateDamage,
  chargeAttack,
  createTacticalBattle,
  defendStance,
  duelCommanders,
  endTacticalRound,
  fireAttack,
  flankAttack,
  getReachableTacticalHexes,
  getTacticalMoveCost,
  moveTacticalUnit,
  rallyMorale,
  resolveCapturedCommander,
  rollTreasureLoot,
  siegeAttack,
  type TacticalBattle,
  type TacticalUnitInput,
} from '../tacticalBattle';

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
    leadership: opts.leadership ?? 80,
    combat: opts.combat ?? 80,
    aptitudes: APT,
    isCommander: opts.isCommander ?? false,
    morale: opts.morale ?? 80,
    treasureIds: opts.treasureIds ?? [],
    generalId: opts.generalId,
  };
}

function fieldBattle(seed = 1): TacticalBattle {
  return createTacticalBattle({
    kind: 'field',
    attackerFactionId: 'mongol',
    defenderFactionId: 'song',
    attackerUnits: [unit('a1', 'mongol_light_cav', 'mongol', 7, 5, { isCommander: true })],
    defenderUnits: [unit('d1', 'chinese_crossbow', 'song', 8, 5)],
    seed,
  });
}

describe('Tactical Battle Board', () => {
  it('creates a 15x11 field board with no siege structures', () => {
    const battle = fieldBattle();
    expect(battle.cols).toBe(15);
    expect(battle.rows).toBe(11);
    expect(battle.cells).toHaveLength(11);
    expect(battle.cells[0]).toHaveLength(15);
    expect(battle.cells.flat().some((c) => c.structure)).toBe(false);
    expect(battle.maxRounds).toBe(12);
    expect(battle.round).toBe(1);
    expect(battle.phase).toBe('ongoing');
  });

  it('creates a siege board with wall, gate and towers', () => {
    const battle = createTacticalBattle({
      kind: 'siege',
      attackerFactionId: 'mongol',
      defenderFactionId: 'song',
      attackerUnits: [unit('a1', 'siege_trebuchet', 'mongol', 10, 5)],
      defenderUnits: [unit('d1', 'chinese_heavy_inf', 'song', 13, 5, { isCommander: true })],
      seed: 1,
    });
    const structures = battle.cells.flat().filter((c) => c.structure);
    expect(structures.filter((c) => c.structure === 'wall')).toHaveLength(6);
    expect(structures.filter((c) => c.structure === 'gate')).toHaveLength(1);
    expect(structures.filter((c) => c.structure === 'tower')).toHaveLength(2);
    const gate = battle.cells.flat().find((c) => c.structure === 'gate')!;
    expect(gate.col).toBe(11);
    expect(gate.row).toBe(5);
    expect(gate.structureHp).toBe(300);
  });
});

describe('Movement & Terrain', () => {
  it('charges terrain move costs: plains 1, forest/hills/desert/river 2, wall impassable', () => {
    expect(getTacticalMoveCost({ col: 0, row: 0, terrain: 'plains', elevation: 0 })).toBe(1);
    expect(getTacticalMoveCost({ col: 0, row: 0, terrain: 'steppe', elevation: 0 })).toBe(1);
    expect(getTacticalMoveCost({ col: 0, row: 0, terrain: 'forest', elevation: 0 })).toBe(2);
    expect(getTacticalMoveCost({ col: 0, row: 0, terrain: 'hills', elevation: 1 })).toBe(2);
    expect(getTacticalMoveCost({ col: 0, row: 0, terrain: 'desert', elevation: 0 })).toBe(2);
    expect(getTacticalMoveCost({ col: 0, row: 0, terrain: 'river', elevation: 0 })).toBe(2);
    expect(
      getTacticalMoveCost({
        col: 0,
        row: 0,
        terrain: 'plains',
        elevation: 0,
        structure: 'wall',
        structureHp: 200,
        structureMaxHp: 200,
      })
    ).toBe(Infinity);
  });

  it('moves a unit and deducts AP by terrain cost', () => {
    const battle = fieldBattle();
    const reachable = getReachableTacticalHexes(battle, 'a1');
    expect(reachable.size).toBeGreaterThan(1);
    // 找一個消耗 1 AP 的鄰格（平原／草原）
    const neighbors = getNeighbors(7, 5, 15, 11);
    const cheap = neighbors.find(
      (n) => reachable.get(hexKey(n.col, n.row)) === 1
    );
    expect(cheap).toBeDefined();
    const before = battle.units['a1'].ap;
    const result = moveTacticalUnit(battle, 'a1', cheap!.col, cheap!.row);
    expect(result.ok).toBe(true);
    expect(result.battle.units['a1'].col).toBe(cheap!.col);
    expect(result.battle.units['a1'].ap).toBe(before - 1);
    // 原戰場不可變
    expect(battle.units['a1'].col).toBe(7);
    expect(battle.units['a1'].ap).toBe(before);
  });
});

describe('Damage & Counters', () => {
  it('applies cavalry-vs-archer counter over cavalry-vs-infantry', () => {
    const battle = fieldBattle();
    const vsArcher = calculateDamage(battle, 'a1', 'd1')!;
    const vsInfantryBattle = createTacticalBattle({
      kind: 'field',
      attackerFactionId: 'mongol',
      defenderFactionId: 'song',
      attackerUnits: [unit('a1', 'mongol_light_cav', 'mongol', 7, 5)],
      defenderUnits: [unit('d1', 'chinese_heavy_inf', 'song', 8, 5)],
      seed: 1,
    });
    const vsInfantry = calculateDamage(vsInfantryBattle, 'a1', 'd1')!;
    expect(vsArcher.counterMultiplier).toBe(1.3);
    expect(vsInfantry.counterMultiplier).toBe(0.85);
    expect(vsArcher.damage).toBeGreaterThan(vsInfantry.damage);
  });

  it('charge into a pike square deals recoil damage to the charger', () => {
    const battle = createTacticalBattle({
      kind: 'field',
      attackerFactionId: 'mongol',
      defenderFactionId: 'song',
      attackerUnits: [unit('a1', 'european_knight', 'mongol', 5, 5, { hp: 200 })],
      defenderUnits: [unit('d1', 'european_pikeman', 'song', 7, 5, { hp: 200 })],
      seed: 1,
    });
    const result = chargeAttack(battle, 'a1', 'd1');
    expect(result.ok).toBe(true);
    // 衝鋒者撞長槍方陣，自身 HP 應下降（反傷）
    expect(result.battle.units['a1'].hp).toBeLessThan(200);
    expect(result.battle.units['d1'].hp).toBeLessThan(200);
  });

  it('flanking adds +30% damage', () => {
    const battle = fieldBattle();
    const normal = calculateDamage(battle, 'a1', 'd1', { flanked: false })!;
    const flanked = calculateDamage(battle, 'a1', 'd1', { flanked: true })!;
    expect(flanked.flankMultiplier).toBe(1.3);
    // 包抄傷害是原始值 ×1.3 後四捨五入，與已四捨五入的 normal 相差至多 1
    expect(Math.abs(flanked.damage - normal.damage * 1.3)).toBeLessThanOrEqual(1);
    expect(flanked.damage).toBeGreaterThan(normal.damage);
    // flankAttack 函式本身也帶包抄加成
    const result = flankAttack(battle, 'a1', 'd1');
    expect(result.ok).toBe(true);
    expect(result.damage).toBe(flanked.damage);
  });

  it('defending reduces damage by 35%', () => {
    const battle = fieldBattle();
    const undefended = calculateDamage(battle, 'a1', 'd1')!;
    const defended = defendStance(battle, 'd1');
    expect(defended.ok).toBe(true);
    const reduced = calculateDamage(defended.battle, 'a1', 'd1')!;
    expect(reduced.defendingMultiplier).toBe(0.65);
    expect(reduced.damage).toBe(Math.round(undefended.damage * 0.65));
  });

  // 分級制度已於 2026-12-21 由使用者決定移除（帶隊傷害一律相同）：
  // 原三項分級加成測試（傳奇 ×1.10、名將 ×1.03、一般 ×1.00）改為本項——
  // 同一配置下，帶隊武將不論是誰，傷害皆相同；DamageBreakdown 不再回傳 tierMultiplier。
  it('all commanders deal the same damage regardless of leader (tier system removed 2026-12-21)', () => {
    const mkBattle = (generalId: string) =>
      createTacticalBattle({
        kind: 'field',
        attackerFactionId: 'mongol',
        defenderFactionId: 'song',
        attackerUnits: [
          unit('a1', 'mongol_light_cav', 'mongol', 7, 5, {
            isCommander: true, generalId,
          }),
          // 同軍第二支部隊由另一武將帶隊：傷害只由各自帶隊武將的統率等決定，不因武將身分而加成
          unit('a2', 'mongol_light_cav', 'mongol', 7, 6, { generalId: 'gen_002' }),
        ],
        defenderUnits: [unit('d1', 'chinese_crossbow', 'song', 8, 5)],
        seed: 1,
      });
    const temujin = calculateDamage(mkBattle('gen_001'), 'a1', 'd1')!;
    const jebe = calculateDamage(mkBattle('gen_003'), 'a1', 'd1')!;
    const other = calculateDamage(mkBattle('gen_004'), 'a1', 'd1')!;
    expect('tierMultiplier' in temujin).toBe(false);
    expect(temujin.damage).toBe(jebe.damage);
    expect(temujin.damage).toBe(other.damage);
    // 正面進攻指令亦同：傷害與 calculateDamage 一致
    const result = attackTacticalUnit(mkBattle('gen_001'), 'a1', 'd1');
    expect(result.ok).toBe(true);
    expect(result.damage).toBe(temujin.damage);
  });

  it('rally restores morale to nearby allies', () => {
    const battle = createTacticalBattle({
      kind: 'field',
      attackerFactionId: 'mongol',
      defenderFactionId: 'song',
      attackerUnits: [
        unit('a1', 'mongol_light_cav', 'mongol', 7, 5, { isCommander: true, morale: 50 }),
        unit('a2', 'mongol_light_cav', 'mongol', 7, 6, { morale: 50 }),
      ],
      defenderUnits: [unit('d1', 'chinese_crossbow', 'song', 10, 5)],
      seed: 1,
    });
    const result = rallyMorale(battle, 'a1');
    expect(result.ok).toBe(true);
    expect(result.battle.units['a1'].morale).toBe(65);
    expect(result.battle.units['a2'].morale).toBe(65);
  });
});

describe('Duel, Fire & Victory', () => {
  it('duel winner gains +25 morale, loser loses 25', () => {
    const battle = createTacticalBattle({
      kind: 'field',
      attackerFactionId: 'mongol',
      defenderFactionId: 'song',
      attackerUnits: [
        unit('a1', 'mongol_light_cav', 'mongol', 7, 5, {
          isCommander: true,
          leadership: 99,
          combat: 99,
          morale: 70,
        }),
      ],
      defenderUnits: [
        unit('d1', 'chinese_crossbow', 'song', 8, 5, {
          isCommander: true,
          leadership: 40,
          combat: 40,
          morale: 70,
        }),
      ],
      seed: 7,
    });
    const result = duelCommanders(battle, 'a1', 'd1');
    expect(result.ok).toBe(true);
    // 強者必勝（數值差距大於任何隨機浮動）
    expect(result.battle.units['a1'].morale).toBe(95);
    expect(result.battle.units['d1'].morale).toBe(45);
    expect(result.battle.units['d1'].hp).toBeLessThan(200);
  });

  it('fire attack ignites the cell and burning damages units at round end', () => {
    const battle = fieldBattle();
    const result = fireAttack(battle, 'a1', 8, 5);
    expect(result.ok).toBe(true);
    expect(result.battle.cells[5][8].burning).toBe(true);
    const hpBefore = result.battle.units['d1'].hp;
    const after = endTacticalRound(result.battle);
    expect(after.units['d1'].hp).toBe(hpBefore - 10);
  });

  it('defender wins by holding out for 12 rounds', () => {
    let battle = createTacticalBattle({
      kind: 'field',
      attackerFactionId: 'mongol',
      defenderFactionId: 'song',
      attackerUnits: [unit('a1', 'mongol_light_cav', 'mongol', 0, 0)],
      defenderUnits: [unit('d1', 'chinese_crossbow', 'song', 14, 10)],
      seed: 1,
    });
    for (let i = 0; i < 11; i++) {
      battle = endTacticalRound(battle);
      expect(battle.phase).toBe('ongoing');
    }
    battle = endTacticalRound(battle);
    expect(battle.phase).toBe('defender_won');
    expect(battle.winnerFactionId).toBe('song');
  });

  it('attacker wins by annihilating the defenders', () => {
    const battle = createTacticalBattle({
      kind: 'field',
      attackerFactionId: 'mongol',
      defenderFactionId: 'song',
      attackerUnits: [unit('a1', 'mongol_light_cav', 'mongol', 7, 5)],
      defenderUnits: [unit('d1', 'chinese_crossbow', 'song', 8, 5, { hp: 10 })],
      seed: 1,
    });
    const result = attackTacticalUnit(battle, 'a1', 'd1');
    expect(result.ok).toBe(true);
    expect(result.battle.units['d1'].hp).toBe(0);
    expect(result.battle.phase).toBe('attacker_won');
  });

  it('attacker wins by breaching the gate in a siege', () => {
    let battle = createTacticalBattle({
      kind: 'siege',
      attackerFactionId: 'mongol',
      defenderFactionId: 'song',
      attackerUnits: [unit('a1', 'siege_trebuchet', 'mongol', 10, 5)],
      defenderUnits: [unit('d1', 'chinese_heavy_inf', 'song', 13, 5, { isCommander: true })],
      seed: 1,
    });
    // 霹靂砲射程 3，城門在 (11,5)；每回合 2 發，AP 回合結束重置
    for (let round = 0; round < 4 && battle.phase === 'ongoing'; round++) {
      for (let shot = 0; shot < 2 && battle.phase === 'ongoing'; shot++) {
        const r = siegeAttack(battle, 'a1', 11, 5);
        expect(r.ok).toBe(true);
        battle = r.battle;
      }
      if (battle.phase === 'ongoing') battle = endTacticalRound(battle);
    }
    expect(battle.cells[5][11].structureHp).toBe(0);
    expect(battle.phase).toBe('attacker_won');
  });
});

describe('Post-battle Settlement', () => {
  function capturedBattle(): TacticalBattle {
    const battle = createTacticalBattle({
      kind: 'field',
      attackerFactionId: 'mongol',
      defenderFactionId: 'song',
      attackerUnits: [unit('a1', 'mongol_light_cav', 'mongol', 7, 5)],
      defenderUnits: [
        unit('d1', 'chinese_crossbow', 'song', 8, 5, {
          hp: 10,
          isCommander: true,
          treasureIds: ['TR-01'],
        }),
      ],
      seed: 1,
    });
    const result = attackTacticalUnit(battle, 'a1', 'd1');
    expect(result.battle.phase).toBe('attacker_won');
    expect(result.battle.capturedCommanderIds).toEqual(['d1']);
    return result.battle;
  }

  it('captured commander has four settlement choices with distinct effects', () => {
    const recruit = resolveCapturedCommander(capturedBattle(), 'd1', 'recruit');
    expect(recruit.ok).toBe(true);
    expect(recruit.loyalty).toBe(70);

    const ransom = resolveCapturedCommander(capturedBattle(), 'd1', 'ransom');
    expect(ransom.ok).toBe(true);
    expect(ransom.gold).toBe(300);

    const release = resolveCapturedCommander(capturedBattle(), 'd1', 'release');
    expect(release.ok).toBe(true);
    expect(release.moraleEffect).toBe(-10);

    const execute = resolveCapturedCommander(capturedBattle(), 'd1', 'execute');
    expect(execute.ok).toBe(true);
    expect(execute.moraleEffect).toBe(5);

    const none = resolveCapturedCommander(fieldBattle(), 'd1', 'recruit');
    expect(none.ok).toBe(false);
  });

  it('treasure loot uses a seeded RNG and is reproducible', () => {
    const first = rollTreasureLoot(capturedBattle());
    const second = rollTreasureLoot(capturedBattle());
    expect(first.roll).toBe(second.roll);
    expect(first.looted).toBe(second.looted);
    // 機率 50%：roll < 0.5 才繳獲，且只能繳獲主將身上的寶物
    expect(first.looted).toBe(first.roll < 0.5);
    if (first.looted) expect(first.treasureId).toBe('TR-01');
    // 身上無寶物的主將一定繳獲不到
    const noTreasure = createTacticalBattle({
      kind: 'field',
      attackerFactionId: 'mongol',
      defenderFactionId: 'song',
      attackerUnits: [unit('a1', 'mongol_light_cav', 'mongol', 7, 5)],
      defenderUnits: [unit('d1', 'chinese_crossbow', 'song', 8, 5, { hp: 10, isCommander: true })],
      seed: 1,
    });
    const killed = attackTacticalUnit(noTreasure, 'a1', 'd1');
    const loot = rollTreasureLoot(killed.battle);
    expect(loot.looted).toBe(false);
    expect(loot.treasureId).toBeNull();
  });
});
