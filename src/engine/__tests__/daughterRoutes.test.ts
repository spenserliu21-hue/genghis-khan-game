import { describe, expect, it } from 'vitest';
import type { GameState, General } from '../../types/game';
import { createInitialGameState, endTurn } from '../gameEngine';
import {
  decideDaughterRoute,
  getFactionCapital,
  getRulerGeneral,
  resolveDaughterChoice,
} from '../royalFamily';

function mongolState(): GameState {
  return createInitialGameState('mongol');
}

/** 構造一名未成年王室公主（直接寫入狀態，測試佈置用）。 */
function makeRoyalDaughter(
  state: GameState,
  overrides: Partial<General> = {}
): General {
  const ruler = getRulerGeneral(state, 'mongol')!;
  return {
    id: 'royal_test_daughter',
    name: '測試公主',
    factionId: 'mongol',
    cityId: 'karakorum',
    homeCityId: 'karakorum',
    regionTag: 'mongol',
    gender: 'female',
    birthYear: 1192,
    deathYear: 1270,
    fatherId: ruler.id,
    role: 'royal',
    status: 'unborn',
    leadership: 70,
    combat: 60,
    intellect: 80,
    politics: 70,
    loyalty: 95,
    isRuler: false,
    title: '王室公主',
    aptitudes: { cavalry: 'A', archery: 'B', infantry: 'B', siege: 'C', naval: 'C' },
    traits: ['奔襲'],
    traitNote: '王室血脈（華南混血）',
    portraitUrl: '/assets/portraits/custom/custom_02.svg',
    treasureIds: [],
    motherCulture: 'south_chinese',
    mentorGeneralId: null,
    isRoyalChild: true,
    ...overrides,
  };
}

function withGeneral(state: GameState, general: General): GameState {
  return { ...state, generals: { ...state.generals, [general.id]: general } };
}

/** 連跑 4 季 endTurn，推進到下一年的春季（年度生命週期觸發點）。 */
function runToNextSpring(state: GameState): GameState {
  let s = state;
  for (let i = 0; i < 4; i++) s = endTurn(s);
  return s;
}

describe('女兒雙路線冊封（Phase 4，SPEC §2.4.2）', () => {
  it('AI 自動選路線：智謀／武勇較高者 ≥78 走路線 A，否則走路線 B', () => {
    const base = mongolState();
    const high = makeRoyalDaughter(base, { intellect: 80, combat: 60 });
    expect(decideDaughterRoute(high)).toBe('A');
    const highCombat = makeRoyalDaughter(base, { intellect: 50, combat: 85 });
    expect(decideDaughterRoute(highCombat)).toBe('A');
    // 邊界：78 走 A、77 走 B。
    expect(decideDaughterRoute(makeRoyalDaughter(base, { intellect: 78, combat: 10 }))).toBe(
      'A'
    );
    expect(decideDaughterRoute(makeRoyalDaughter(base, { intellect: 77, combat: 77 }))).toBe(
      'B'
    );
    expect(decideDaughterRoute(makeRoyalDaughter(base, { intellect: 40, combat: 50 }))).toBe(
      'B'
    );
  });

  it('玩家女兒滿 15 歲寫入待決冊封（pendingDaughterChoice），本人仍為未出仕', () => {
    const state = mongolState();
    const daughter = makeRoyalDaughter(state);
    const s = runToNextSpring(withGeneral(state, daughter));
    expect(s.pendingDaughterChoice).toEqual({ childId: daughter.id, factionId: 'mongol' });
    expect(s.generals[daughter.id].status).toBe('unborn');
  }, 20000);

  it('路線 A：登錄為一門女武將（role royal、忠誠 100、派駐首都、稱號一門女將）', () => {
    const state = mongolState();
    const daughter = makeRoyalDaughter(state);
    const pending = {
      ...withGeneral(state, daughter),
      pendingDaughterChoice: { childId: daughter.id, factionId: 'mongol' },
    };
    const res = resolveDaughterChoice(pending, daughter.id, 'A');
    expect(res.ok).toBe(true);
    const general = res.state.generals[daughter.id];
    expect(general.status).toBe('active');
    expect(general.role).toBe('royal');
    expect(general.loyalty).toBe(100);
    expect(general.title).toBe('一門女將');
    expect(general.cityId).toBe(getFactionCapital(res.state, 'mongol')!.id);
    expect(general.mentorGeneralId).toBeNull();
    expect(res.state.pendingDaughterChoice).toBeNull();
    expect(res.route).toBe('A');
  });

  it('路線 B：自武將表移除、加入待嫁公主名單、不佔部隊欄位', () => {
    const state = mongolState();
    const daughter = makeRoyalDaughter(state);
    const pending = {
      ...withGeneral(state, daughter),
      pendingDaughterChoice: { childId: daughter.id, factionId: 'mongol' },
    };
    const res = resolveDaughterChoice(pending, daughter.id, 'B');
    expect(res.ok).toBe(true);
    expect(res.state.generals[daughter.id]).toBeUndefined();
    const princesses = res.state.factions.mongol.princesses ?? [];
    expect(princesses).toHaveLength(1);
    const princess = princesses[0];
    expect(princess.id).toBe(daughter.id);
    expect(princess.name).toBe(daughter.name);
    expect(princess.intellect).toBe(daughter.intellect);
    expect(princess.motherCulture).toBe('south_chinese');
    expect(princess.traits).toEqual(daughter.traits);
    expect(res.state.pendingDaughterChoice).toBeNull();
    expect(res.route).toBe('B');
  });

  it('AI 女兒高智謀自動走路線 A：滿 15 歲直接登錄為女武將', () => {
    const state = mongolState();
    const daughter = makeRoyalDaughter(state, {
      id: 'royal_jin_daughter_a',
      name: '金國公主甲',
      factionId: 'jin',
      cityId: 'zhongdu',
      homeCityId: 'zhongdu',
      intellect: 82,
      combat: 55,
    });
    const s = runToNextSpring(withGeneral(state, daughter));
    const general = s.generals[daughter.id];
    expect(general.status).toBe('active');
    expect(general.role).toBe('royal');
    expect(general.loyalty).toBe(100);
    expect(general.title).toBe('一門女將');
    // AI 女兒不寫入玩家待決冊封。
    expect(s.pendingDaughterChoice).toBeNull();
  }, 20000);

  it('AI 女兒低四維自動走路線 B：滿 15 歲冊封為待嫁公主', () => {
    const state = mongolState();
    const daughter = makeRoyalDaughter(state, {
      id: 'royal_jin_daughter_b',
      name: '金國公主乙',
      factionId: 'jin',
      cityId: 'zhongdu',
      homeCityId: 'zhongdu',
      intellect: 50,
      combat: 45,
    });
    const s = runToNextSpring(withGeneral(state, daughter));
    expect(s.generals[daughter.id]).toBeUndefined();
    const princesses = s.factions.jin.princesses ?? [];
    expect(princesses.some((p) => p.id === daughter.id)).toBe(true);
  }, 20000);

  it('同春多位玩家女兒鏈式接續：選完一位立即待決下一位', () => {
    const state = mongolState();
    // 出生年 1191：以當年 1206 年計已滿 15 歲，符合鏈式接續的年齡條件
    // （實戰中冊封發生於 1207 年春季生命週期後，年份已推進）。
    const d1 = makeRoyalDaughter(state, { id: 'royal_d1', name: '長公主', birthYear: 1191 });
    const d2 = makeRoyalDaughter(state, { id: 'royal_d2', name: '次公主', birthYear: 1191 });
    let s = withGeneral(withGeneral(state, d1), d2);
    s = {
      ...s,
      pendingDaughterChoice: { childId: d1.id, factionId: 'mongol' },
    };
    const first = resolveDaughterChoice(s, d1.id, 'B');
    expect(first.ok).toBe(true);
    expect(first.state.pendingDaughterChoice).toEqual({
      childId: d2.id,
      factionId: 'mongol',
    });
    const second = resolveDaughterChoice(first.state, d2.id, 'A');
    expect(second.ok).toBe(true);
    expect(second.state.pendingDaughterChoice).toBeNull();
    expect(second.state.generals[d2.id].status).toBe('active');
  });

  it('冊封拒絕條件：非王室子嗣、男性、已冊封者', () => {
    const state = mongolState();
    const daughter = makeRoyalDaughter(state);
    const s = withGeneral(state, daughter);
    const historical = Object.values(state.generals).find(
      (g) => g.status === 'active' && !g.isRoyalChild
    )!;
    expect(resolveDaughterChoice(s, historical.id, 'A').ok).toBe(false);
    const son = makeRoyalDaughter(state, { id: 'royal_son', gender: 'male', name: '王子' });
    expect(resolveDaughterChoice(withGeneral(state, son), son.id, 'A').ok).toBe(false);
    const done = resolveDaughterChoice(s, daughter.id, 'A');
    expect(done.ok).toBe(true);
    expect(resolveDaughterChoice(done.state, daughter.id, 'B').ok).toBe(false);
  });
});
