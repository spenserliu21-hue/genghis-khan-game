import { describe, expect, it } from 'vitest';
import { CULTURES } from '../../data/cultures';
import type { CultureId, GameState } from '../../types/game';
import { createInitialGameState } from '../gameEngine';
import {
  BANQUET_COST,
  computeInheritedStats,
  getMotherStats,
  getRulerGeneral,
  holdBanquet,
  inheritStat,
  MOTHER_CULTURE_APTITUDES,
  pickChildAptitudes,
  pickChildTraits,
} from '../royalFamily';

function mongolState(): GameState {
  return createInitialGameState('mongol');
}

/** 蒙古本國文化圈以外的任一文化圈（妃子須為異文化圈）。 */
const FOREIGN_CULTURE: CultureId = 'south_chinese';

describe('後宮宴飲（Phase 4，SPEC §2.4.1 第 1 項）', () => {
  it('宴飲扣金 100、妃子入後宮名單', () => {
    const state = mongolState();
    const goldBefore = state.factions.mongol.gold;
    const haremBefore = state.factions.mongol.harem?.length ?? 0;
    const res = holdBanquet(state, 'mongol', FOREIGN_CULTURE, 12345);
    expect(res.ok).toBe(true);
    expect(res.state.factions.mongol.gold).toBe(goldBefore - BANQUET_COST);
    expect(res.state.factions.mongol.harem).toHaveLength(haremBefore + 1);
    expect(res.state.factions.mongol.harem![haremBefore].culture).toBe(FOREIGN_CULTURE);
    expect(res.state.factions.mongol.lastBanquetTurn).toBe(state.turn);
    expect(res.consort).toBeDefined();
  });

  it('每季限 1 次：同季第二次宴飲被拒且不扣金', () => {
    const state = mongolState();
    const haremBefore = state.factions.mongol.harem?.length ?? 0;
    const first = holdBanquet(state, 'mongol', FOREIGN_CULTURE, 12345);
    expect(first.ok).toBe(true);
    const second = holdBanquet(first.state, 'mongol', 'japanese', 999);
    expect(second.ok).toBe(false);
    expect(second.state.factions.mongol.gold).toBe(first.state.factions.mongol.gold);
    expect(second.state.factions.mongol.harem).toHaveLength(haremBefore + 1);
  });

  it('妃子須為異文化圈：選本國文化圈被拒', () => {
    const state = mongolState();
    const haremBefore = state.factions.mongol.harem?.length ?? 0;
    const res = holdBanquet(state, 'mongol', state.factions.mongol.culture, 12345);
    expect(res.ok).toBe(false);
    expect(res.state.factions.mongol.gold).toBe(state.factions.mongol.gold);
    expect(res.state.factions.mongol.harem).toHaveLength(haremBefore);
  });

  it('資金不足（金 <100）被拒且不扣金', () => {
    const state = mongolState();
    const poor = {
      ...state,
      factions: {
        ...state.factions,
        mongol: { ...state.factions.mongol, gold: 50 },
      },
    };
    const res = holdBanquet(poor, 'mongol', FOREIGN_CULTURE, 12345);
    expect(res.ok).toBe(false);
    expect(res.state.factions.mongol.gold).toBe(50);
  });

  it('君主不在位被拒', () => {
    const state = mongolState();
    const haremBefore = state.factions.mongol.harem?.length ?? 0;
    const ruler = getRulerGeneral(state, 'mongol')!;
    const noRuler = {
      ...state,
      generals: {
        ...state.generals,
        [ruler.id]: { ...ruler, isRuler: false },
      },
    };
    const res = holdBanquet(noRuler, 'mongol', FOREIGN_CULTURE, 12345);
    expect(res.ok).toBe(false);
    expect(res.state.factions.mongol.harem).toHaveLength(haremBefore);
  });

  it('懷上與未懷上兩種結果皆可能發生（60% 懷孕機率，種子掃描）', () => {
    const state = mongolState();
    let conceivedSeed: number | null = null;
    let barrenSeed: number | null = null;
    for (let seed = 1; seed <= 300; seed++) {
      const res = holdBanquet(state, 'mongol', FOREIGN_CULTURE, seed);
      if (res.ok && res.child && conceivedSeed === null) conceivedSeed = seed;
      if (res.ok && !res.child && barrenSeed === null) barrenSeed = seed;
      if (conceivedSeed !== null && barrenSeed !== null) break;
    }
    expect(conceivedSeed).not.toBeNull();
    expect(barrenSeed).not.toBeNull();
  });

  it('懷上的子嗣為真實新武將：status unborn、王室血脈、不佔歷史名冊位置', () => {
    const state = mongolState();
    let childState: GameState | null = null;
    let childId = '';
    for (let seed = 1; seed <= 300; seed++) {
      const res = holdBanquet(state, 'mongol', FOREIGN_CULTURE, seed);
      if (res.ok && res.child) {
        childState = res.state;
        childId = res.child.id;
        break;
      }
    }
    expect(childState).not.toBeNull();
    const child = childState!.generals[childId];
    expect(child).toBeDefined();
    expect(child.status).toBe('unborn');
    expect(child.isRoyalChild).toBe(true);
    expect(child.id).toBe(`royal_mongol_${state.turn}`);
    expect(child.fatherId).toBe(getRulerGeneral(state, 'mongol')!.id);
    expect(child.motherCulture).toBe(FOREIGN_CULTURE);
    expect(child.birthYear).toBe(state.year);
    expect(child.deathYear).toBeGreaterThanOrEqual(state.year + 55);
    expect(child.deathYear).toBeLessThanOrEqual(state.year + 75);
    // 不佔歷史名冊位置：名冊 400 位皆在，子嗣為額外的新武將。
    expect(Object.keys(childState!.generals).length).toBe(
      Object.keys(state.generals).length + 1
    );
    expect(child.name).not.toBe('');
  });

  it('遺傳公式：round(0.45×父方 + 0.35×母方資質 + 0.20×隨機波動[45–95])', () => {
    // 80×0.45=36、60×0.35=21、70×0.20=14，合計 71。
    expect(inheritStat(80, 60, 70)).toBe(71);
    // 隨機波動下限 45：36+21+9=66；上限 95：36+21+19=76。
    expect(inheritStat(80, 60, 45)).toBe(66);
    expect(inheritStat(80, 60, 95)).toBe(76);
    // 公式最大值：100×0.45 + 100×0.35 + 95×0.20 = 45+35+19 = 99（夾限 100 為防護）。
    expect(inheritStat(100, 100, 95)).toBe(99);
    expect(inheritStat(1, 1, 45)).toBeGreaterThanOrEqual(1);
  });

  it('computeInheritedStats 與 inheritStat 一致（固定隨機波動 70）', () => {
    const state = mongolState();
    const father = getRulerGeneral(state, 'mongol')!;
    const mother = getMotherStats(FOREIGN_CULTURE);
    // randRange(rng, 45, 95) 在 rng()=0.5 時為 70（兩種常見實作皆為 70）。
    const stats = computeInheritedStats(father, FOREIGN_CULTURE, () => 0.5);
    expect(stats.leadership).toBe(inheritStat(father.leadership, mother.leadership, 70));
    expect(stats.combat).toBe(inheritStat(father.combat, mother.combat, 70));
    expect(stats.intellect).toBe(inheritStat(father.intellect, mother.intellect, 70));
    expect(stats.politics).toBe(inheritStat(father.politics, mother.politics, 70));
  });

  it('母方資質取妃子文化圈基礎等級對映：統率←戰術、武勇←武器、智謀←學術、政治←商業', () => {
    const levels = CULTURES[FOREIGN_CULTURE].baseCultureLevels;
    const mother = getMotherStats(FOREIGN_CULTURE);
    expect(mother.leadership).toBe(levels.tactics);
    expect(mother.combat).toBe(levels.weapons);
    expect(mother.intellect).toBe(levels.scholarship);
    expect(mother.politics).toBe(levels.commerce);
  });

  it('混血適性逐項取高：父方與母方文化適性取較高者', () => {
    const state = mongolState();
    const father = getRulerGeneral(state, 'mongol')!;
    const apt = pickChildAptitudes(father, FOREIGN_CULTURE);
    const mother = MOTHER_CULTURE_APTITUDES[FOREIGN_CULTURE];
    const rank = { S: 5, A: 4, B: 3, C: 2, D: 1 } as const;
    for (const axis of ['cavalry', 'archery', 'infantry', 'siege', 'naval'] as const) {
      const expected = rank[father.aptitudes[axis]] >= rank[mother[axis]]
        ? father.aptitudes[axis]
        : mother[axis];
      expect(apt[axis]).toBe(expected);
    }
  });

  it('子嗣特技 1–2 項、不重複', () => {
    const state = mongolState();
    const father = getRulerGeneral(state, 'mongol')!;
    for (let seed = 1; seed <= 50; seed++) {
      let s = seed;
      const rng = () => {
        s = (s * 1103515245 + 12345) % 2147483648;
        return s / 2147483648;
      };
      const traits = pickChildTraits(father, FOREIGN_CULTURE, rng);
      expect(traits.length).toBeGreaterThanOrEqual(1);
      expect(traits.length).toBeLessThanOrEqual(2);
      expect(new Set(traits).size).toBe(traits.length);
    }
  });
});
