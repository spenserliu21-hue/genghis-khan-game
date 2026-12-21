import { describe, expect, it } from 'vitest';
import type { GameState, General } from '../../types/game';
import { createInitialGameState, endTurn } from '../gameEngine';
import {
  applyMentorTraining,
  assignMentor,
  getFactionCapital,
  getRulerGeneral,
  removeMentor,
} from '../royalFamily';

function mongolState(): GameState {
  return createInitialGameState('mongol');
}

/** 構造一名未成年王室子嗣（直接寫入狀態，測試佈置用）。 */
function makeRoyalChild(state: GameState, overrides: Partial<General> = {}): General {
  const ruler = getRulerGeneral(state, 'mongol')!;
  return {
    id: 'royal_test_child',
    name: '測試王子',
    factionId: 'mongol',
    cityId: 'karakorum',
    homeCityId: 'karakorum',
    regionTag: 'mongol',
    gender: 'male',
    birthYear: 1206,
    deathYear: 1270,
    fatherId: ruler.id,
    role: 'royal',
    status: 'unborn',
    leadership: 70,
    combat: 70,
    intellect: 70,
    politics: 70,
    loyalty: 95,
    isRuler: false,
    title: '王室王子',
    aptitudes: { cavalry: 'A', archery: 'B', infantry: 'B', siege: 'C', naval: 'C' },
    traits: ['奔襲'],
    traitNote: '王室血脈（華南混血）',
    portraitUrl: '/assets/portraits/custom/custom_01.svg',
    treasureIds: [],
    motherCulture: 'south_chinese',
    mentorGeneralId: null,
    isRoyalChild: true,
    ...overrides,
  };
}

function withChild(state: GameState, child: General): GameState {
  return { ...state, generals: { ...state.generals, [child.id]: child } };
}

/** 找一名可任導師的現役蒙古重臣（非君主、有子嗣未擁有的特技可傳授）。 */
function findMentor(state: GameState): General {
  return Object.values(state.generals).find(
    (g) =>
      g.status === 'active' &&
      g.factionId === 'mongol' &&
      !g.isRuler &&
      g.traits.some((t) => t !== '奔襲')
  )!;
}

/** 連跑 4 季 endTurn，推進到下一年的春季（年度生命週期觸發點）。 */
function runToNextSpring(state: GameState): GameState {
  let s = state;
  for (let i = 0; i < 4; i++) s = endTurn(s);
  return s;
}

describe('王室子嗣與導師（Phase 4，SPEC §2.4.1 第 2 項）', () => {
  it('導師指派後每季四維各 +1、扣金 60', () => {
    const state = mongolState();
    const child = makeRoyalChild(state);
    const mentor = findMentor(state);
    let s = withChild(state, child);
    const assigned = assignMentor(s, child.id, mentor.id);
    expect(assigned.ok).toBe(true);
    s = assigned.state;
    const goldBefore = s.factions.mongol.gold;
    s = applyMentorTraining(s);
    expect(s.factions.mongol.gold).toBe(goldBefore - 60);
    const trained = s.generals[child.id];
    expect(trained.leadership).toBe(71);
    expect(trained.combat).toBe(71);
    expect(trained.intellect).toBe(71);
    expect(trained.politics).toBe(71);
    expect(trained.mentorGeneralId).toBe(mentor.id);
  });

  it('導師四維加成上限 100', () => {
    const state = mongolState();
    const child = makeRoyalChild(state, {
      leadership: 100,
      combat: 100,
      intellect: 100,
      politics: 100,
    });
    const mentor = findMentor(state);
    let s = withChild(state, child);
    s = assignMentor(s, child.id, mentor.id).state;
    s = applyMentorTraining(s);
    const trained = s.generals[child.id];
    expect(trained.leadership).toBe(100);
    expect(trained.combat).toBe(100);
    expect(trained.intellect).toBe(100);
    expect(trained.politics).toBe(100);
  });

  it('導師 20% 機率傳授特技：掃描子嗣 id 可找到習得與未習得兩種結果', () => {
    const state = mongolState();
    const mentor = findMentor(state);
    // 導師至少有一項子嗣未擁有的特技（子嗣只有「奔襲」）。
    const teachable = mentor.traits.filter((t) => t !== '奔襲');
    expect(teachable.length).toBeGreaterThan(0);
    let learnedId: string | null = null;
    let unlearnedId: string | null = null;
    for (let i = 1; i <= 60; i++) {
      const child = makeRoyalChild(state, { id: `mentor_scan_${i}` });
      let s = withChild(state, child);
      s = assignMentor(s, child.id, mentor.id).state;
      s = applyMentorTraining(s);
      const trained = s.generals[child.id];
      if (trained.traits.length === 2 && learnedId === null) learnedId = child.id;
      if (trained.traits.length === 1 && unlearnedId === null) unlearnedId = child.id;
      if (learnedId && unlearnedId) break;
    }
    expect(learnedId).not.toBeNull();
    expect(unlearnedId).not.toBeNull();
    // 習得的特技必為導師所有、且總數不超過 2 項。
    const child = makeRoyalChild(state, { id: learnedId! });
    let s = withChild(state, child);
    s = assignMentor(s, child.id, mentor.id).state;
    s = applyMentorTraining(s);
    const learned = s.generals[child.id].traits.filter((t) => t !== '奔襲');
    expect(learned).toHaveLength(1);
    expect(mentor.traits).toContain(learned[0]);
  });

  it('國庫不足（金 <60）時解除導師、不扣費、四維不提升', () => {
    const state = mongolState();
    const child = makeRoyalChild(state);
    const mentor = findMentor(state);
    let s = withChild(state, child);
    s = assignMentor(s, child.id, mentor.id).state;
    s = {
      ...s,
      factions: { ...s.factions, mongol: { ...s.factions.mongol, gold: 30 } },
    };
    s = applyMentorTraining(s);
    expect(s.factions.mongol.gold).toBe(30);
    expect(s.generals[child.id].mentorGeneralId).toBeNull();
    expect(s.generals[child.id].leadership).toBe(70);
  });

  it('導師離開本勢力時解除導師、不扣費', () => {
    const state = mongolState();
    const child = makeRoyalChild(state);
    const mentor = findMentor(state);
    let s = withChild(state, child);
    s = assignMentor(s, child.id, mentor.id).state;
    const goldBefore = s.factions.mongol.gold;
    // 導師改投他國（離開本勢力）。
    s = {
      ...s,
      generals: {
        ...s.generals,
        [mentor.id]: { ...mentor, factionId: 'jin' },
      },
    };
    s = applyMentorTraining(s);
    expect(s.factions.mongol.gold).toBe(goldBefore);
    expect(s.generals[child.id].mentorGeneralId).toBeNull();
  });

  it('解除導師後不再扣費、不再提升', () => {
    const state = mongolState();
    const child = makeRoyalChild(state);
    const mentor = findMentor(state);
    let s = withChild(state, child);
    s = assignMentor(s, child.id, mentor.id).state;
    const removed = removeMentor(s, child.id);
    expect(removed.ok).toBe(true);
    s = removed.state;
    const goldBefore = s.factions.mongol.gold;
    s = applyMentorTraining(s);
    expect(s.factions.mongol.gold).toBe(goldBefore);
    expect(s.generals[child.id].leadership).toBe(70);
  });

  it('指派導師的拒絕條件：非王室子嗣、已成年、非現役、非同勢力', () => {
    const state = mongolState();
    const child = makeRoyalChild(state);
    const mentor = findMentor(state);
    const s = withChild(state, child);
    // 非王室子嗣（歷史武將）不可指派導師。
    const historical = Object.values(state.generals).find(
      (g) => g.status === 'active' && !g.isRoyalChild
    )!;
    expect(assignMentor(s, historical.id, mentor.id).ok).toBe(false);
    // 已成年子嗣不可指派。
    const adult = makeRoyalChild(state, { id: 'royal_adult', status: 'active' });
    expect(assignMentor(withChild(state, adult), adult.id, mentor.id).ok).toBe(false);
    // 導師須為現役。
    const wandering = Object.values(state.generals).find((g) => g.status === 'wandering');
    if (wandering) {
      expect(assignMentor(s, child.id, wandering.id).ok).toBe(false);
    }
    // 導師須為同勢力。
    const foreign = Object.values(state.generals).find(
      (g) => g.status === 'active' && g.factionId && g.factionId !== 'mongol'
    )!;
    expect(assignMentor(s, child.id, foreign.id).ok).toBe(false);
  });

  it('標準模式：王子滿 15 歲出仕（出生年 1192，1207 年春季）', () => {
    const state = mongolState();
    const child = makeRoyalChild(state, { birthYear: 1192 });
    const s = runToNextSpring(withChild(state, child));
    expect(s.year).toBe(1207);
    expect(s.season).toBe('spring');
    const debuted = s.generals[child.id];
    expect(debuted.status).toBe('active');
    expect(debuted.factionId).toBe('mongol');
    expect(debuted.loyalty).toBe(100);
  }, 20000);

  it('標準模式：6 歲子嗣未滿 15 歲不出仕', () => {
    const state = mongolState();
    const child = makeRoyalChild(state, { birthYear: 1201 });
    const s = runToNextSpring(withChild(state, child));
    expect(s.generals[child.id].status).toBe('unborn');
  }, 20000);

  it('快速成長模式：6 歲子嗣即出仕（出生年 1201，1207 年春季）', () => {
    const state = mongolState();
    const fast = { ...state, growthMode: 'fast' as const };
    const child = makeRoyalChild(fast, { birthYear: 1201 });
    const s = runToNextSpring(withChild(fast, child));
    expect(s.generals[child.id].status).toBe('active');
    expect(s.generals[child.id].factionId).toBe('mongol');
  }, 20000);

  it('快速成長模式：5 歲子嗣未滿 6 歲不出仕', () => {
    const state = mongolState();
    const fast = { ...state, growthMode: 'fast' as const };
    const child = makeRoyalChild(fast, { birthYear: 1202 });
    const s = runToNextSpring(withChild(fast, child));
    expect(s.generals[child.id].status).toBe('unborn');
  }, 20000);

  it('新生王子父已故仍隨出生勢力出仕（父不在本勢力亦然）', () => {
    const state = mongolState();
    // 犧牲者：不帶隊、非太守、非軍師的現役蒙古將領，充當已故父親。
    const units = Object.values(state.units ?? {});
    const cities = Object.values(state.cities);
    const sacrifice = Object.values(state.generals).find(
      (g) =>
        g.status === 'active' &&
        g.factionId === 'mongol' &&
        !g.isRuler &&
        !units.some((u) => u.generalId === g.id) &&
        !cities.some((c) => c.governorGeneralId === g.id) &&
        state.factions.mongol.advisorGeneralId !== g.id
    )!;
    const child = makeRoyalChild(state, { birthYear: 1192, fatherId: sacrifice.id });
    const generals = { ...state.generals, [child.id]: child };
    delete generals[sacrifice.id];
    const s = runToNextSpring({ ...state, generals });
    const debuted = s.generals[child.id];
    expect(debuted.status).toBe('active');
    expect(debuted.factionId).toBe('mongol');
    // 父已故，派駐首都。
    expect(debuted.cityId).toBe(getFactionCapital(s, 'mongol')!.id);
  }, 20000);

  it('新生子嗣不與歷史父子出仕衝突：歷史名冊武將皆保留、未成年者仍未出仕', () => {
    const state = mongolState();
    const child = makeRoyalChild(state, { birthYear: 1192 });
    const historicalBefore = Object.values(state.generals).filter((g) => !g.isRoyalChild);
    const unbornHistorical = historicalBefore.find(
      (g) => g.status === 'unborn' && g.birthYear > 1192
    );
    const s = runToNextSpring(withChild(state, child));
    // 歷史武將一個不少（無覆寫、無刪除）。
    for (const g of historicalBefore) {
      expect(s.generals[g.id]).toBeDefined();
    }
    expect(s.generals[child.id].status).toBe('active');
    // 未到成年年齡的歷史子嗣仍為未出仕狀態。
    if (unbornHistorical) {
      expect(s.generals[unbornHistorical.id].status).toBe('unborn');
    }
  }, 20000);
});
