/**
 * Phase 3B-25 — 技能與寶物戰場加成測試（戰鬥線第 6 項）。
 *
 * 驗證：(a) 類每種加成類型（攻擊／防禦／士氣／移動／AP／射程）、
 * 加成疊加正確（乘法疊加、不重複計算）、(c) 類在戰場上不生效、
 * (b) 類觸發條件（背水／死守／無雙／潰逃免疫）、AI 期望傷害含新加成。
 * 無特技／無寶物時傷害與改動前完全一致（回歸守衛）。
 */
import { describe, expect, it } from 'vitest';
import type { UnitAptitudes, UnitType } from '../../types/game';
import { getNeighbors, hexKey } from '../../utils/hex';
import { createInitialGameState } from '../gameEngine';
import {
  calculateDamage,
  chargeAttack,
  createTacticalBattle,
  duelCommanders,
  endTacticalRound,
  fireAttack,
  getReachableTacticalHexes,
  siegeAttack,
  type TacticalBattle,
  type TacticalUnitInput,
} from '../tacticalBattle';
import { toTacticalUnitInput } from '../tacticalBattleSession';
import { planAiStep } from '../tacticalAI';
import {
  describeUnitBattleBonuses,
  duelWoundBonus,
  effectiveDuelCombat,
  routChance,
} from '../tacticalBonuses';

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

function meleeBattle(
  attackerOpts: Partial<TacticalUnitInput>,
  defenderOpts: Partial<TacticalUnitInput>,
  extraAttackers: TacticalUnitInput[] = [],
  extraDefenders: TacticalUnitInput[] = []
): TacticalBattle {
  const battle = createTacticalBattle({
    kind: 'field',
    attackerFactionId: 'mongol',
    defenderFactionId: 'song',
    attackerUnits: [
      unit('a1', 'mongol_light_cav', 'mongol', 7, 5, { isCommander: true, ...attackerOpts }),
      ...extraAttackers,
    ],
    defenderUnits: [
      unit('d1', 'chinese_crossbow', 'song', 8, 5, defenderOpts),
      ...extraDefenders,
    ],
    seed: 1,
  });
  flattenTerrain(battle);
  return battle;
}

describe('Trait attack bonuses', () => {
  it('突擊：騎兵衝鋒傷害 +20%', () => {
    const base = calculateDamage(meleeBattle({}, {}), 'a1', 'd1', { kind: 'charge' })!;
    const buffed = calculateDamage(meleeBattle({ traits: ['突擊'] }, {}), 'a1', 'd1', {
      kind: 'charge',
    })!;
    expectRatio(buffed.damage, base.damage, 1.2);
    expect(buffed.bonusSources.some((s) => s.label.includes('突擊'))).toBe(true);
    // 非衝鋒時不生效：同為近戰，有無突擊傷害相同
    const meleeBase = calculateDamage(meleeBattle({}, {}), 'a1', 'd1', {
      kind: 'melee',
    })!;
    const melee = calculateDamage(meleeBattle({ traits: ['突擊'] }, {}), 'a1', 'd1', {
      kind: 'melee',
    })!;
    expect(melee.damage).toBe(meleeBase.damage);
  });

  it('突擊：衝鋒命中額外削弱敵方士氣 -8', () => {
    const battle = createTacticalBattle({
      kind: 'field',
      attackerFactionId: 'mongol',
      defenderFactionId: 'song',
      attackerUnits: [
        unit('a1', 'mongol_light_cav', 'mongol', 7, 5, { traits: ['突擊'] }),
      ],
      defenderUnits: [unit('d1', 'chinese_crossbow', 'song', 9, 5)],
      seed: 1,
    });
    flattenTerrain(battle);
    const result = chargeAttack(battle, 'a1', 'd1');
    expect(result.ok).toBe(true);
    expect(result.battle.units['d1'].morale).toBe(80 - 8);
    expect(result.battle.log.join('')).toContain('突擊：敵方士氣 -8');
  });

  it('神射：弓兵遠程攻擊 +20%，近戰不生效', () => {
    const ranged = (traits: string[]) => {
      const battle = createTacticalBattle({
        kind: 'field',
        attackerFactionId: 'mongol',
        defenderFactionId: 'song',
        attackerUnits: [
          unit('a1', 'chinese_crossbow', 'mongol', 7, 5, { traits }),
        ],
        defenderUnits: [unit('d1', 'chinese_heavy_inf', 'song', 9, 5)],
        seed: 1,
      });
      flattenTerrain(battle);
      return calculateDamage(battle, 'a1', 'd1', { kind: 'ranged' })!;
    };
    const base = ranged([]);
    const buffed = ranged(['神射']);
    expectRatio(buffed.damage, base.damage, 1.2);
    // 神射只對弓兵（archer）生效：騎兵帶神射無效
    const cav = calculateDamage(
      meleeBattle({ traits: ['神射'] }, {}),
      'a1',
      'd1',
      { kind: 'ranged' }
    )!;
    const cavBase = calculateDamage(meleeBattle({}, {}), 'a1', 'd1', { kind: 'ranged' })!;
    expect(cav.damage).toBe(cavBase.damage);
  });

  it('背水：兵力低於 40% 時攻擊 +25%，40% 時不觸發', () => {
    const base = calculateDamage(meleeBattle({ hp: 79, maxHp: 200 }, {}), 'a1', 'd1')!;
    const low = calculateDamage(
      meleeBattle({ hp: 79, maxHp: 200, traits: ['背水'] }, {}),
      'a1',
      'd1'
    )!;
    expectRatio(low.damage, base.damage, 1.25);
    const edge = calculateDamage(
      meleeBattle({ hp: 80, maxHp: 200, traits: ['背水'] }, {}),
      'a1',
      'd1'
    )!;
    expect(edge.damage).toBe(base.damage);
  });

  it('武士道：鎌倉武士攻防 +15%', () => {
    // 以武士對武士比較攻防兩端：攻擊方武士道 +15%、守方武士道防禦抵銷
    const samuraiBattle = (aTraits: string[], dTraits: string[]) => {
      const b = createTacticalBattle({
        kind: 'field',
        attackerFactionId: 'mongol',
        defenderFactionId: 'song',
        attackerUnits: [
          unit('a1', 'kamakura_samurai', 'mongol', 7, 5, { traits: aTraits }),
        ],
        defenderUnits: [
          unit('d1', 'kamakura_samurai', 'song', 8, 5, { traits: dTraits }),
        ],
        seed: 1,
      });
      flattenTerrain(b);
      return calculateDamage(b, 'a1', 'd1')!;
    };
    const base = samuraiBattle([], []);
    const atk = samuraiBattle(['武士道'], []);
    expectRatio(atk.damage, base.damage, 1.15);
    const def = samuraiBattle([], ['武士道']);
    expectRatio(def.damage, base.damage, 1 / 1.15);
  });

  it('象兵踐踏：印度戰象攻防 +20%', () => {
    const mk = (aTraits: string[], dTraits: string[]) => {
      const b = createTacticalBattle({
        kind: 'field',
        attackerFactionId: 'mongol',
        defenderFactionId: 'song',
        attackerUnits: [
          unit('a1', 'indian_war_elephant', 'mongol', 7, 5, { traits: aTraits }),
        ],
        defenderUnits: [
          unit('d1', 'indian_war_elephant', 'song', 8, 5, { traits: dTraits }),
        ],
        seed: 1,
      });
      flattenTerrain(b);
      return calculateDamage(b, 'a1', 'd1')!;
    };
    const base = mk([], []);
    expectRatio(mk(['象兵踐踏'], []).damage, base.damage, 1.2);
    expectRatio(mk([], ['象兵踐踏']).damage, base.damage, 1 / 1.2);
  });

  it('奇謀：火攻傷害 +25%，一般攻擊不生效', () => {
    const mk = (traits: string[]) => {
      const b = meleeBattle({ traits }, {});
      return calculateDamage(b, 'a1', 'd1', { kind: 'fire' })!;
    };
    expectRatio(mk(['奇謀']).damage, mk([]).damage, 1.25);
    const melee = calculateDamage(meleeBattle({ traits: ['奇謀'] }, {}), 'a1', 'd1')!;
    const meleeBase = calculateDamage(meleeBattle({}, {}), 'a1', 'd1')!;
    expect(melee.damage).toBe(meleeBase.damage);
  });

  it('水戰：戰船在渡河格攻防 +25%', () => {
    const mk = (aTraits: string[], dTraits: string[]) => {
      const b = createTacticalBattle({
        kind: 'field',
        attackerFactionId: 'mongol',
        defenderFactionId: 'song',
        attackerUnits: [unit('a1', 'warship', 'mongol', 7, 5, { traits: aTraits })],
        defenderUnits: [unit('d1', 'warship', 'song', 8, 5, { traits: dTraits })],
        seed: 1,
      });
      // (7,5) 本就是渡河格（棋盤中央河道），其餘壓平
      flattenTerrain(b);
      b.cells[5][7].terrain = 'river';
      b.cells[5][8].terrain = 'river';
      return calculateDamage(b, 'a1', 'd1')!;
    };
    const base = mk([], []);
    expectRatio(mk(['水戰'], []).damage, base.damage, 1.25);
    expectRatio(mk([], ['水戰']).damage, base.damage, 0.8);
  });

  it('天命可汗光環：3 格內友軍攻防 +10%，4 格外不生效', () => {
    const mk = (commanderCol: number) => {
      const b = createTacticalBattle({
        kind: 'field',
        attackerFactionId: 'mongol',
        defenderFactionId: 'song',
        attackerUnits: [
          unit('a1', 'mongol_light_cav', 'mongol', commanderCol, 5, {
            isCommander: true,
            traits: ['天命可汗'],
          }),
          unit('a2', 'mongol_light_cav', 'mongol', 8, 5),
        ],
        defenderUnits: [unit('d1', 'chinese_crossbow', 'song', 9, 5)],
        seed: 1,
      });
      flattenTerrain(b);
      return calculateDamage(b, 'a2', 'd1')!;
    };
    const inAura = mk(5); // 距離 3
    const outAura = mk(4); // 距離 4
    expect(inAura.damage).toBeGreaterThan(outAura.damage);
    expectRatio(inAura.damage, outAura.damage, 1.1);
    expect(inAura.bonusSources.some((s) => s.label.includes('天命可汗'))).toBe(true);
    expect(outAura.bonusSources.some((s) => s.label.includes('天命可汗'))).toBe(false);
  });
});

describe('Trait defense bonuses', () => {
  it('鐵壁：守城戰守方減傷 20%，野戰非固守時不生效', () => {
    const siege = createTacticalBattle({
      kind: 'siege',
      attackerFactionId: 'mongol',
      defenderFactionId: 'song',
      attackerUnits: [unit('a1', 'mongol_light_cav', 'mongol', 12, 5)],
      defenderUnits: [
        unit('d1', 'chinese_heavy_inf', 'song', 13, 5, { traits: ['鐵壁'] }),
      ],
      seed: 1,
    });
    flattenTerrain(siege);
    const siegeBase = createTacticalBattle({
      kind: 'siege',
      attackerFactionId: 'mongol',
      defenderFactionId: 'song',
      attackerUnits: [unit('a1', 'mongol_light_cav', 'mongol', 12, 5)],
      defenderUnits: [unit('d1', 'chinese_heavy_inf', 'song', 13, 5)],
      seed: 1,
    });
    flattenTerrain(siegeBase);
    expectRatio(
      calculateDamage(siege, 'a1', 'd1')!.damage,
      calculateDamage(siegeBase, 'a1', 'd1')!.damage,
      0.8
    );
    // 野戰、未固守：不生效
    const field = calculateDamage(meleeBattle({}, { traits: ['鐵壁'] }), 'a1', 'd1')!;
    const fieldBase = calculateDamage(meleeBattle({}, {}), 'a1', 'd1')!;
    expect(field.damage).toBe(fieldBase.damage);
  });

  it('死守：守城戰守方減傷 15%，野戰不生效', () => {
    const mk = (kind: 'field' | 'siege', traits: string[]) => {
      const b =
        kind === 'siege'
          ? createTacticalBattle({
              kind: 'siege',
              attackerFactionId: 'mongol',
              defenderFactionId: 'song',
              attackerUnits: [unit('a1', 'mongol_light_cav', 'mongol', 12, 5)],
              defenderUnits: [
                unit('d1', 'chinese_heavy_inf', 'song', 13, 5, { traits }),
              ],
              seed: 1,
            })
          : meleeBattle({}, { traits });
      flattenTerrain(b);
      return calculateDamage(b, 'a1', 'd1')!;
    };
    expectRatio(mk('siege', ['死守']).damage, mk('siege', []).damage, 0.85);
    expect(mk('field', ['死守']).damage).toBe(mk('field', []).damage);
  });
});

describe('Treasure battle bonuses', () => {
  it('村正太刀：攻擊 +15%', () => {
    const base = calculateDamage(meleeBattle({}, {}), 'a1', 'd1')!;
    const buffed = calculateDamage(
      meleeBattle({ treasureIds: ['TR-05'] }, {}),
      'a1',
      'd1'
    )!;
    expectRatio(buffed.damage, base.damage, 1.15);
  });

  it('金狼弓：遠程攻擊 +15%，近戰不生效', () => {
    const mk = (treasures: string[]) => {
      const b = createTacticalBattle({
        kind: 'field',
        attackerFactionId: 'mongol',
        defenderFactionId: 'song',
        attackerUnits: [
          unit('a1', 'chinese_crossbow', 'mongol', 7, 5, { treasureIds: treasures }),
        ],
        defenderUnits: [unit('d1', 'chinese_heavy_inf', 'song', 9, 5)],
        seed: 1,
      });
      flattenTerrain(b);
      return calculateDamage(b, 'a1', 'd1', { kind: 'ranged' })!;
    };
    expectRatio(mk(['TR-06']).damage, mk([]).damage, 1.15);
  });

  it('薩拉丁聖刃：對歐洲騎士 +15%，對其他兵種不生效', () => {
    const mk = (defType: UnitType, treasures: string[]) => {
      const b = createTacticalBattle({
        kind: 'field',
        attackerFactionId: 'mongol',
        defenderFactionId: 'song',
        attackerUnits: [
          unit('a1', 'mongol_light_cav', 'mongol', 7, 5, { treasureIds: treasures }),
        ],
        defenderUnits: [unit('d1', defType, 'song', 8, 5)],
        seed: 1,
      });
      flattenTerrain(b);
      return calculateDamage(b, 'a1', 'd1')!;
    };
    expectRatio(mk('european_knight', ['TR-27']).damage, mk('european_knight', []).damage, 1.15);
    expect(mk('chinese_crossbow', ['TR-27']).damage).toBe(mk('chinese_crossbow', []).damage);
  });

  it('杜蘭朵聖劍：重裝騎士攻防 +8%', () => {
    const mk = (aTreasures: string[], dTreasures: string[]) => {
      const b = createTacticalBattle({
        kind: 'field',
        attackerFactionId: 'mongol',
        defenderFactionId: 'song',
        attackerUnits: [
          unit('a1', 'european_knight', 'mongol', 7, 5, { treasureIds: aTreasures }),
        ],
        defenderUnits: [
          unit('d1', 'european_knight', 'song', 8, 5, { treasureIds: dTreasures }),
        ],
        seed: 1,
      });
      flattenTerrain(b);
      return calculateDamage(b, 'a1', 'd1')!;
    };
    const base = mk([], []);
    expectRatio(mk(['TR-03'], []).damage, base.damage, 1.08);
    expectRatio(mk([], ['TR-03']).damage, base.damage, 1 / 1.08);
  });

  it('蘇魯錠矛：同勢力任一單位持有，全軍騎兵衝鋒 +10%', () => {
    const mk = (holderHasTreasure: boolean) => {
      const b = createTacticalBattle({
        kind: 'field',
        attackerFactionId: 'mongol',
        defenderFactionId: 'song',
        attackerUnits: [
          unit('a1', 'mongol_light_cav', 'mongol', 7, 5),
          unit('a2', 'mongol_light_cav', 'mongol', 5, 5, {
            treasureIds: holderHasTreasure ? ['TR-01'] : [],
          }),
        ],
        defenderUnits: [unit('d1', 'chinese_crossbow', 'song', 9, 5)],
        seed: 1,
      });
      flattenTerrain(b);
      return calculateDamage(b, 'a1', 'd1', { kind: 'charge' })!;
    };
    expectRatio(mk(true).damage, mk(false).damage, 1.1);
  });

  it('童子切安綱：鎌倉武士攻擊 +20%', () => {
    const mk = (treasures: string[]) => {
      const b = createTacticalBattle({
        kind: 'field',
        attackerFactionId: 'mongol',
        defenderFactionId: 'song',
        attackerUnits: [
          unit('a1', 'kamakura_samurai', 'mongol', 7, 5, { treasureIds: treasures }),
        ],
        defenderUnits: [unit('d1', 'chinese_heavy_inf', 'song', 8, 5)],
        seed: 1,
      });
      flattenTerrain(b);
      return calculateDamage(b, 'a1', 'd1')!;
    };
    expectRatio(mk(['TR-28']).damage, mk([]).damage, 1.2);
  });
});

describe('Stacking & non-combat traits', () => {
  it('加成乘法疊加且不重複計算：神射＋金狼弓＝1.2×1.15', () => {
    const mk = (traits: string[], treasures: string[]) => {
      const b = createTacticalBattle({
        kind: 'field',
        attackerFactionId: 'mongol',
        defenderFactionId: 'song',
        attackerUnits: [
          unit('a1', 'chinese_crossbow', 'mongol', 7, 5, { traits, treasureIds: treasures }),
        ],
        defenderUnits: [unit('d1', 'chinese_heavy_inf', 'song', 9, 5)],
        seed: 1,
      });
      flattenTerrain(b);
      return calculateDamage(b, 'a1', 'd1', { kind: 'ranged' })!;
    };
    const base = mk([], []);
    const both = mk(['神射'], ['TR-06']);
    expectRatio(both.damage, base.damage, 1.2 * 1.15);
    expect(both.bonusSources.map((s) => s.label)).toEqual(
      expect.arrayContaining(['神射 +20%', '金狼弓 +15%'])
    );
  });

  it('攻防同源抵銷：雙方武士道，傷害約等於無加成', () => {
    const mk = (aTraits: string[], dTraits: string[]) => {
      const b = createTacticalBattle({
        kind: 'field',
        attackerFactionId: 'mongol',
        defenderFactionId: 'song',
        attackerUnits: [
          unit('a1', 'kamakura_samurai', 'mongol', 7, 5, { traits: aTraits }),
        ],
        defenderUnits: [
          unit('d1', 'kamakura_samurai', 'song', 8, 5, { traits: dTraits }),
        ],
        seed: 1,
      });
      flattenTerrain(b);
      return calculateDamage(b, 'a1', 'd1')!;
    };
    const base = mk([], []);
    expectRatio(mk(['武士道'], ['武士道']).damage, base.damage, 1.15 * (1 / 1.15));
  });

  it('(c) 類技能在戰場上不生效：名相／善賈／學者／外交／帝王／寒戰', () => {
    const base = calculateDamage(meleeBattle({}, {}), 'a1', 'd1')!;
    for (const trait of ['名相', '善賈', '學者', '外交', '帝王', '寒戰', '開拓', '工匠', '策士', '博聞']) {
      const b = calculateDamage(meleeBattle({ traits: [trait] }, {}), 'a1', 'd1')!;
      expect(b.damage).toBe(base.damage);
      expect(b.bonusSources).toHaveLength(0);
    }
  });

  it('無特技／無寶物時傷害與改動前一致：全部倍率為 1、無加成來源', () => {
    const b = calculateDamage(meleeBattle({}, {}), 'a1', 'd1')!;
    expect(b.traitMultiplier).toBe(1);
    expect(b.treasureMultiplier).toBe(1);
    expect(b.defenseMultiplier).toBe(1);
    expect(b.bonusSources).toHaveLength(0);
  });

  it('攻城特技：城防傷害 +30%', () => {
    const mk = (traits: string[]) => {
      const b = createTacticalBattle({
        kind: 'siege',
        attackerFactionId: 'mongol',
        defenderFactionId: 'song',
        attackerUnits: [
          unit('a1', 'siege_trebuchet', 'mongol', 10, 5, { traits }),
        ],
        defenderUnits: [unit('d1', 'chinese_heavy_inf', 'song', 13, 5)],
        seed: 1,
      });
      flattenTerrain(b);
      return siegeAttack(b, 'a1', 11, 5);
    };
    const base = mk([]);
    const buffed = mk(['攻城']);
    expect(base.ok).toBe(true);
    expect(buffed.ok).toBe(true);
    expectRatio(buffed.damage ?? 0, base.damage ?? 0, 1.3);
    expect(buffed.battle.log.join('')).toContain('攻城 +30%');
  });
});

describe('AP, range & movement bonuses', () => {
  it('奔襲：最大 AP +2、丘陵移動 2→1', () => {
    const mk = (traits: string[]) => {
      const b = createTacticalBattle({
        kind: 'field',
        attackerFactionId: 'mongol',
        defenderFactionId: 'song',
        attackerUnits: [unit('a1', 'mongol_light_cav', 'mongol', 5, 5, { traits })],
        defenderUnits: [unit('d1', 'chinese_crossbow', 'song', 13, 5)],
        seed: 1,
      });
      flattenTerrain(b);
      const n = getNeighbors(5, 5, 15, 11)[0];
      b.cells[n.row][n.col].terrain = 'hills';
      b.cells[n.row][n.col].elevation = 1;
      return { battle: b, neighbor: n };
    };
    const plain = mk([]);
    expect(plain.battle.units['a1'].maxAp).toBe(10);
    expect(plain.battle.units['a1'].ap).toBe(10);
    expect(
      getReachableTacticalHexes(plain.battle, 'a1').get(hexKey(plain.neighbor.col, plain.neighbor.row))
    ).toBe(2);
    const swift = mk(['奔襲']);
    expect(swift.battle.units['a1'].maxAp).toBe(12);
    expect(
      getReachableTacticalHexes(swift.battle, 'a1').get(hexKey(swift.neighbor.col, swift.neighbor.row))
    ).toBe(1);
  });

  it('汗血寶馬／羅盤：最大 AP +2，可與奔襲疊加', () => {
    const mk = (traits: string[], treasures: string[], type: UnitType) => {
      const b = createTacticalBattle({
        kind: 'field',
        attackerFactionId: 'mongol',
        defenderFactionId: 'song',
        attackerUnits: [unit('a1', type, 'mongol', 5, 5, { traits, treasureIds: treasures })],
        defenderUnits: [unit('d1', 'chinese_crossbow', 'song', 13, 5)],
        seed: 1,
      });
      return b.units['a1'].maxAp;
    };
    expect(mk([], ['TR-07'], 'mongol_light_cav')).toBe(12);
    expect(mk(['奔襲'], ['TR-07'], 'mongol_light_cav')).toBe(14);
    expect(mk([], ['TR-15'], 'warship')).toBe(10);
    expect(mk([], ['TR-15'], 'mongol_light_cav')).toBe(10); // 羅盤只對戰船生效
  });

  it('火器：火藥部隊射程 +1', () => {
    const mk = (traits: string[]) => {
      const b = createTacticalBattle({
        kind: 'field',
        attackerFactionId: 'mongol',
        defenderFactionId: 'song',
        attackerUnits: [unit('a1', 'fire_bomb_squad', 'mongol', 5, 5, { traits })],
        defenderUnits: [unit('d1', 'chinese_crossbow', 'song', 13, 5)],
        seed: 1,
      });
      return b.units['a1'].range;
    };
    expect(mk([])).toBe(2);
    expect(mk(['火器'])).toBe(3);
  });

  it('沙行／純血駒：沙漠移動 2→1；水戰：戰船渡河移動 2→1', () => {
    const mk = (
      type: UnitType,
      traits: string[],
      treasures: string[],
      terrain: 'desert' | 'river'
    ) => {
      const b = createTacticalBattle({
        kind: 'field',
        attackerFactionId: 'mongol',
        defenderFactionId: 'song',
        attackerUnits: [unit('a1', type, 'mongol', 5, 5, { traits, treasureIds: treasures })],
        defenderUnits: [unit('d1', 'chinese_crossbow', 'song', 13, 5)],
        seed: 1,
      });
      flattenTerrain(b);
      const n = getNeighbors(5, 5, 15, 11)[0];
      b.cells[n.row][n.col].terrain = terrain;
      return getReachableTacticalHexes(b, 'a1').get(hexKey(n.col, n.row));
    };
    expect(mk('mongol_light_cav', [], [], 'desert')).toBe(2);
    expect(mk('mongol_light_cav', ['沙行'], [], 'desert')).toBe(1);
    expect(mk('mongol_light_cav', [], ['TR-09'], 'desert')).toBe(1);
    expect(mk('warship', [], [], 'river')).toBe(2);
    expect(mk('warship', ['水戰'], [], 'river')).toBe(1);
  });

  it('火器：火攻濺射鄰近敵軍 50% 傷害', () => {
    const mk = (traits: string[]) => {
      const b = createTacticalBattle({
        kind: 'field',
        attackerFactionId: 'mongol',
        defenderFactionId: 'song',
        attackerUnits: [unit('a1', 'fire_bomb_squad', 'mongol', 7, 5, { traits })],
        defenderUnits: [
          unit('d1', 'chinese_crossbow', 'song', 9, 5),
          unit('d2', 'chinese_crossbow', 'song', 9, 4),
        ],
        seed: 1,
      });
      flattenTerrain(b);
      return fireAttack(b, 'a1', 9, 5);
    };
    const plain = mk([]);
    const splash = mk(['火器']);
    expect(plain.ok).toBe(true);
    expect(splash.ok).toBe(true);
    // 無火器時鄰近敵軍不受傷，有火器時受 50% 主傷害
    expect(plain.battle.units['d2'].hp).toBe(200);
    const mainDamage = 200 - splash.battle.units['d1'].hp;
    expect(splash.battle.units['d2'].hp).toBe(200 - Math.max(1, Math.round(mainDamage * 0.5)));
    expect(splash.battle.log.join('')).toContain('火器濺射');
  });
});

describe('Duel bonuses', () => {
  it('effectiveDuelCombat：無雙／背水低兵力／武士道各 +10', () => {
    const mk = (opts: Partial<TacticalUnitInput>) => {
      const b = meleeBattle(opts, {});
      return b.units['a1'];
    };
    expect(effectiveDuelCombat(mk({ traits: ['無雙'] }))).toBe(90);
    expect(effectiveDuelCombat(mk({ traits: ['背水'], hp: 79, maxHp: 200 }))).toBe(90);
    expect(effectiveDuelCombat(mk({ traits: ['背水'], hp: 80, maxHp: 200 }))).toBe(80);
    expect(effectiveDuelCombat(mk({ traits: ['武士道'] }))).toBe(90);
    expect(effectiveDuelCombat(mk({ traits: ['名相'] }))).toBe(80);
  });

  it('duelWoundBonus：無雙／背水低兵力 +25%、月牙彎刀 +20%，可疊加', () => {
    const mk = (opts: Partial<TacticalUnitInput>) => {
      const b = meleeBattle(opts, {});
      return duelWoundBonus(b.units['a1']);
    };
    expect(mk({ traits: ['無雙'] }).multiplier).toBe(1.25);
    expect(mk({ treasureIds: ['TR-02'] }).multiplier).toBe(1.2);
    expect(mk({ traits: ['無雙'], treasureIds: ['TR-02'] }).multiplier).toBe(1.25 * 1.2);
    expect(mk({}).multiplier).toBe(1);
  });

  it('單挑實戰：無雙勝方受傷為 30%×1.25', () => {
    const mk = (seed: number, traits: string[]) => {
      const b = createTacticalBattle({
        kind: 'field',
        attackerFactionId: 'mongol',
        defenderFactionId: 'song',
        attackerUnits: [
          unit('a1', 'mongol_light_cav', 'mongol', 7, 5, {
            isCommander: true,
            traits,
          }),
        ],
        defenderUnits: [
          unit('d1', 'chinese_heavy_inf', 'song', 8, 5, { isCommander: true }),
        ],
        seed,
      });
      flattenTerrain(b);
      return duelCommanders(b, 'a1', 'd1');
    };
    // 找一個攻擊方獲勝且未被俘的種子（同一種子結果確定）
    let seed = 1;
    let result = mk(seed, ['無雙']);
    while (
      seed < 5000 &&
      !(result.ok && result.duel && !result.duel.tied && result.duel.winnerId === 'a1' && !result.duel.capturedId)
    ) {
      seed++;
      result = mk(seed, ['無雙']);
    }
    expect(seed).toBeLessThan(5000);
    expect(result.duel!.wound).toBe(Math.round(200 * 0.3 * 1.25));
    expect(result.battle.units['d1'].hp).toBe(200 - result.duel!.wound);
    // 同一種子、無無雙時受傷為 30%
    const plain = mk(seed, []);
    expect(plain.duel!.wound).toBe(Math.round(200 * 0.3));
  });
});

describe('Rout & supply', () => {
  it('士氣潰逃：士氣 ≤20 且兵力低於 50% 時可能潰逃（種子搜尋）', () => {
    const mk = (seed: number) => {
      const b = createTacticalBattle({
        kind: 'field',
        attackerFactionId: 'mongol',
        defenderFactionId: 'song',
        attackerUnits: [
          unit('a1', 'mongol_light_cav', 'mongol', 7, 5, { hp: 40, maxHp: 200, morale: 15 }),
        ],
        defenderUnits: [unit('d1', 'chinese_crossbow', 'song', 9, 5)],
        seed,
      });
      flattenTerrain(b);
      return endTacticalRound(b);
    };
    let seed = 1;
    let routed = mk(seed);
    while (seed < 500 && !routed.units['a1'].retreated) {
      seed++;
      routed = mk(seed);
    }
    expect(seed).toBeLessThan(500);
    expect(routed.log.join('')).toContain('潰逃');
  });

  it('忠魂／武士道／守城死守不潰逃（多種子皆不潰逃）', () => {
    for (const traits of [['忠魂'], ['武士道']]) {
      for (let seed = 1; seed <= 50; seed++) {
        const b = createTacticalBattle({
          kind: 'field',
          attackerFactionId: 'mongol',
          defenderFactionId: 'song',
          attackerUnits: [
            unit('a1', 'mongol_light_cav', 'mongol', 7, 5, {
              hp: 40,
              maxHp: 200,
              morale: 0,
              traits,
            }),
          ],
          defenderUnits: [unit('d1', 'chinese_crossbow', 'song', 9, 5)],
          seed,
        });
        flattenTerrain(b);
        expect(endTacticalRound(b).units['a1'].retreated).toBe(false);
      }
    }
    // 死守：守城戰守方不潰逃
    for (let seed = 1; seed <= 50; seed++) {
      const b = createTacticalBattle({
        kind: 'siege',
        attackerFactionId: 'mongol',
        defenderFactionId: 'song',
        attackerUnits: [unit('a1', 'mongol_light_cav', 'mongol', 10, 5)],
        defenderUnits: [
          unit('d1', 'chinese_heavy_inf', 'song', 13, 5, {
            hp: 40,
            maxHp: 200,
            morale: 0,
            traits: ['死守'],
          }),
        ],
        seed,
      });
      flattenTerrain(b);
      expect(endTacticalRound(b).units['d1'].retreated).toBe(false);
    }
  });

  it('routChance：士氣 15 時 15%、天命可汗光環內減半、條件不符為 0', () => {
    const mk = (opts: Partial<TacticalUnitInput>, aura: boolean) => {
      const b = createTacticalBattle({
        kind: 'field',
        attackerFactionId: 'mongol',
        defenderFactionId: 'song',
        attackerUnits: [
          unit('a1', 'mongol_light_cav', 'mongol', 7, 5, { hp: 40, maxHp: 200, morale: 15, ...opts }),
          ...(aura
            ? [
                unit('a2', 'mongol_light_cav', 'mongol', 6, 5, {
                  isCommander: true,
                  traits: ['天命可汗'],
                }),
              ]
            : []),
        ],
        defenderUnits: [unit('d1', 'chinese_crossbow', 'song', 9, 5)],
        seed: 1,
      });
      flattenTerrain(b);
      return routChance(b, b.units['a1']);
    };
    expect(mk({}, false)).toBeCloseTo(0.15, 10);
    expect(mk({}, true)).toBeCloseTo(0.075, 10);
    expect(mk({ morale: 25 }, false)).toBe(0);
    expect(mk({ hp: 120, maxHp: 200 }, false)).toBe(0);
  });

  it('鐵壁：缺糧士氣損失 -5 改為 -4', () => {
    const mk = (traits: string[]) => {
      const b = createTacticalBattle({
        kind: 'field',
        attackerFactionId: 'mongol',
        defenderFactionId: 'song',
        attackerUnits: [
          unit('a1', 'mongol_light_cav', 'mongol', 7, 5, { traits }),
        ],
        defenderUnits: [unit('d1', 'chinese_crossbow', 'song', 9, 5)],
        seed: 1,
        lowSupplyAttacker: true,
      });
      flattenTerrain(b);
      return endTacticalRound(b);
    };
    expect(mk([]).units['a1'].morale).toBe(75);
    expect(mk(['鐵壁']).units['a1'].morale).toBe(76);
  });
});

describe('Session trait flow & UI labels', () => {
  it('toTacticalUnitInput 把帶隊武將特技傳進戰術單位', () => {
    const state = createInitialGameState('mongol', 'style_a');
    const led = Object.values(state.units).find((u) => u.generalId);
    expect(led).toBeDefined();
    const general = state.generals[led!.generalId!];
    expect(general.traits.length).toBeGreaterThan(0);
    const input = toTacticalUnitInput(state, led!, 1, 1, true);
    expect(input.traits).toEqual(general.traits);
    expect(input.treasureIds).toEqual(general.treasureIds ?? []);
  });

  it('describeUnitBattleBonuses 列出特技／寶物／光環說明', () => {
    const b = createTacticalBattle({
      kind: 'field',
      attackerFactionId: 'mongol',
      defenderFactionId: 'song',
      attackerUnits: [
        unit('a1', 'mongol_light_cav', 'mongol', 7, 5, {
          traits: ['奔襲', '名相'],
          treasureIds: ['TR-07'],
        }),
      ],
      defenderUnits: [unit('d1', 'chinese_crossbow', 'song', 9, 5)],
      seed: 1,
    });
    flattenTerrain(b);
    const labels = describeUnitBattleBonuses(b, b.units['a1']);
    expect(labels.join('')).toContain('奔襲');
    expect(labels.join('')).toContain('汗血寶馬');
    expect(labels.join('')).not.toContain('名相');
  });
});

describe('AI reads new bonuses', () => {
  it('AI 單挑決策計入無雙：無特技不單挑、有無雙則單挑', () => {
    const mk = (traits: string[]) => {
      const b = createTacticalBattle({
        kind: 'field',
        attackerFactionId: 'mongol',
        defenderFactionId: 'song',
        attackerUnits: [
          unit('a1', 'mongol_light_cav', 'mongol', 7, 5, {
            isCommander: true,
            combat: 80,
          }),
        ],
        defenderUnits: [
          unit('d1', 'chinese_heavy_inf', 'song', 8, 5, {
            isCommander: true,
            combat: 78,
            traits,
          }),
        ],
        seed: 1,
      });
      flattenTerrain(b);
      return planAiStep(b, 'song', []);
    };
    // 無無雙：期望分差 78+40-(80+40) = -2 < 8，不單挑
    expect(mk([]).action.commandId).not.toBe('duel');
    // 有無雙：期望分差 (78+10)+40-(80+40) = 8 ≥ 8，單挑
    expect(mk(['無雙']).action.commandId).toBe('duel');
  });

  it('AI 遠程攻擊傷害含神射加成', () => {
    const mk = (traits: string[]) => {
      const b = createTacticalBattle({
        kind: 'field',
        attackerFactionId: 'mongol',
        defenderFactionId: 'song',
        attackerUnits: [unit('a1', 'mongol_light_cav', 'mongol', 7, 5)],
        defenderUnits: [
          unit('d1', 'chinese_crossbow', 'song', 9, 5, { traits }),
        ],
        seed: 1,
      });
      flattenTerrain(b);
      const expected = calculateDamage(b, 'd1', 'a1', { kind: 'ranged' })!;
      const after = planAiStep(b, 'song', []);
      const dealt = 200 - after.battle.units['a1'].hp;
      expect(dealt).toBe(Math.max(1, Math.round(expected.damage * 0.85)));
      return dealt;
    };
    const plain = mk([]);
    const buffed = mk(['神射']);
    expect(buffed).toBeGreaterThan(plain);
  });
});
