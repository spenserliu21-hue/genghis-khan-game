import { describe, expect, it } from 'vitest';
import { marriageCounterKey } from '../seasonalEncounters';
import {
  createInitialGameState,
  DIPLOMACY_MARRIAGE_MIN_RELATION,
  getRelation,
  isGeneralBusy,
  performDiplomacy,
  relationKey,
  type DiplomacyParams,
} from '../gameEngine';
import {
  getMarriageCandidates,
  getRulerGeneral,
  marryPrincessToGeneral,
  ROYAL_MARRIAGE_COST,
} from '../royalFamily';
import type { FactionRelation, GameState, Princess } from '../../types/game';

function mongolState(): GameState {
  return createInitialGameState('mongol');
}

function makePrincess(overrides: Partial<Princess> = {}): Princess {
  return {
    id: 'princess_test',
    name: '測試公主',
    birthYear: 1192,
    fatherId: 'genghis',
    motherCulture: 'south_chinese',
    leadership: 70,
    combat: 60,
    intellect: 80,
    politics: 70,
    aptitudes: { cavalry: 'A', archery: 'B', infantry: 'B', siege: 'C', naval: 'C' },
    traits: ['奔襲'],
    portraitUrl: '/assets/portraits/custom/custom_02.svg',
    ...overrides,
  };
}

function withPrincess(state: GameState, princess: Princess): GameState {
  return {
    ...state,
    factions: {
      ...state.factions,
      mongol: {
        ...state.factions.mongol,
        princesses: [...(state.factions.mongol.princesses ?? []), princess],
      },
    },
  };
}

/** 找一名可許配公主的將領（現役、忠誠 ≥70、非君主／一門）。 */
function findCandidate(state: GameState, minLoyalty = 70) {
  return getMarriageCandidates(state, 'mongol').find((g) => g.loyalty >= minLoyalty)!;
}

function idleMongolAt(state: GameState, cityId: string) {
  return Object.values(state.generals).find(
    (g) =>
      g.status === 'active' &&
      g.factionId === 'mongol' &&
      g.cityId === cityId &&
      !g.isRuler &&
      !isGeneralBusy(state, g.id)
  )!;
}

/** 直接改寫一對關係（測試佈置用，不走外交命令）。 */
function setRel(state: GameState, a: string, b: string, rel: FactionRelation): GameState {
  return {
    ...state,
    relations: { ...(state.relations ?? {}), [relationKey(a, b)]: rel },
  };
}

/** 在既定狀態上窮舉種子，找第一個成功／失敗的外交擲骰（種子 RNG，結果確定）。 */
function findSeed(
  state: GameState,
  params: Omit<DiplomacyParams, 'seed'>,
  wantSuccess: boolean
): number {
  for (let i = 1; i <= 2000; i++) {
    const seed = i * 7919 + 7;
    const res = performDiplomacy(state, { ...params, seed });
    if (res.ok && res.success === wantSuccess) return seed;
  }
  throw new Error(`找不到${wantSuccess ? '成功' : '失敗'}種子：${JSON.stringify(params)}`);
}

describe('一門聯姻與外交聯姻嫁出公主（Phase 4，SPEC §2.4.1 第 3 項＋§2.4.2）', () => {
  it('一門聯姻：金 180、將領晉升一門（忠誠 100、統率 +3）、公主消耗', () => {
    const state = mongolState();
    const princess = makePrincess();
    const candidate = findCandidate(state);
    const leadershipBefore = candidate.leadership;
    const goldBefore = state.factions.mongol.gold;
    const res = marryPrincessToGeneral(
      withPrincess(state, princess),
      'mongol',
      princess.id,
      candidate.id
    );
    expect(res.ok).toBe(true);
    expect(res.state.factions.mongol.gold).toBe(goldBefore - ROYAL_MARRIAGE_COST);
    const promoted = res.state.generals[candidate.id];
    expect(promoted.role).toBe('royal');
    expect(promoted.loyalty).toBe(100);
    expect(promoted.leadership).toBe(Math.min(100, leadershipBefore + 3));
    expect(res.state.factions.mongol.princesses).toHaveLength(0);
  });

  it('一門聯姻記入 SE-12 聯姻計數（與外交聯姻同一口徑）', () => {
    const state = mongolState();
    const princess = makePrincess();
    const candidate = findCandidate(state);
    const res = marryPrincessToGeneral(
      withPrincess(state, princess),
      'mongol',
      princess.id,
      candidate.id
    );
    expect(res.ok).toBe(true);
    expect(res.state.encounterCounters?.[marriageCounterKey('mongol')]).toBe(state.turn);
  });

  it('一門聯姻拒絕條件：忠誠 <70、君主／一門、資金不足、公主不存在——皆不扣金', () => {
    const state = mongolState();
    const princess = makePrincess();
    const s = withPrincess(state, princess);
    const goldBefore = s.factions.mongol.gold;
    // 忠誠 <70。
    const disloyal = { ...findCandidate(state), loyalty: 69 };
    const lowLoyaltyState = {
      ...s,
      generals: { ...s.generals, [disloyal.id]: disloyal },
    };
    const low = marryPrincessToGeneral(lowLoyaltyState, 'mongol', princess.id, disloyal.id);
    expect(low.ok).toBe(false);
    expect(low.state.factions.mongol.gold).toBe(goldBefore);
    expect(low.state.factions.mongol.princesses).toHaveLength(1);
    // 君主不可再許配。
    const ruler = getRulerGeneral(state, 'mongol')!;
    expect(marryPrincessToGeneral(s, 'mongol', princess.id, ruler.id).ok).toBe(false);
    // 資金不足。
    const poor = {
      ...s,
      factions: { ...s.factions, mongol: { ...s.factions.mongol, gold: 100 } },
    };
    expect(
      marryPrincessToGeneral(poor, 'mongol', princess.id, findCandidate(state).id).ok
    ).toBe(false);
    // 公主不存在。
    expect(
      marryPrincessToGeneral(s, 'mongol', 'no_such_princess', findCandidate(state).id).ok
    ).toBe(false);
    expect(s.factions.mongol.gold).toBe(goldBefore);
  });

  it('候選將領限同勢力現役、忠誠 ≥70、非君主／一門', () => {
    const state = mongolState();
    const candidates = getMarriageCandidates(state, 'mongol');
    expect(candidates.length).toBeGreaterThan(0);
    for (const g of candidates) {
      expect(g.factionId).toBe('mongol');
      expect(g.status).toBe('active');
      expect(g.loyalty).toBeGreaterThanOrEqual(70);
      expect(g.role).not.toBe('ruler');
      expect(g.role).not.toBe('royal');
    }
    // 君主不在候選名單內。
    expect(candidates.some((g) => g.id === getRulerGeneral(state, 'mongol')!.id)).toBe(false);
  });

  it('外交聯姻嫁出公主：關係 +50、雙方聲望 +5、公主消耗', () => {
    const state = mongolState();
    const princess = makePrincess();
    let s = withPrincess(state, princess);
    // 關係值夾限 ±100：取門檻值 30，嫁出公主後 30+50=80（不觸夾限）。
    s = setRel(s, 'mongol', 'jin', {
      value: 30,
      status: 'neutral',
    });
    const executor = idleMongolAt(s, 'karakorum');
    const params: Omit<DiplomacyParams, 'seed'> = {
      action: 'marriage',
      targetFactionId: 'jin',
      executorGeneralId: executor.id,
      princessId: princess.id,
    };
    const seed = findSeed(s, params, true);
    const res = performDiplomacy(s, { ...params, seed });
    expect(res.ok).toBe(true);
    expect(res.success).toBe(true);
    expect(getRelation(res.state, 'mongol', 'jin').value).toBe(30 + 50);
    expect(res.state.factions.mongol.prestige).toBe(state.factions.mongol.prestige + 5);
    expect(res.state.factions.jin.prestige).toBe(state.factions.jin.prestige + 5);
    expect(res.state.factions.mongol.princesses).toHaveLength(0);
  });

  it('外交聯姻無公主版：關係 +40、聲望不變、公主名單不受影響', () => {
    const state = mongolState();
    const princess = makePrincess();
    let s = withPrincess(state, princess);
    // 關係值夾限 ±100：取門檻值 30，無公主版 30+40=70（不觸夾限）。
    s = setRel(s, 'mongol', 'jin', { value: 30, status: 'neutral' });
    const executor = idleMongolAt(s, 'karakorum');
    const params: Omit<DiplomacyParams, 'seed'> = {
      action: 'marriage',
      targetFactionId: 'jin',
      executorGeneralId: executor.id,
    };
    const seed = findSeed(s, params, true);
    const res = performDiplomacy(s, { ...params, seed });
    expect(res.ok).toBe(true);
    expect(res.success).toBe(true);
    expect(getRelation(res.state, 'mongol', 'jin').value).toBe(30 + 40);
    expect(res.state.factions.mongol.prestige).toBe(state.factions.mongol.prestige);
    expect(res.state.factions.jin.prestige).toBe(state.factions.jin.prestige);
    expect(res.state.factions.mongol.princesses).toHaveLength(1);
  });

  it('外交聯姻指定不存在的公主被拒且不扣費、不改關係', () => {
    const state = mongolState();
    let s = setRel(state, 'mongol', 'jin', { value: 60, status: 'neutral' });
    const executor = idleMongolAt(s, 'karakorum');
    const goldBefore = s.factions.mongol.gold;
    const res = performDiplomacy(s, {
      action: 'marriage',
      targetFactionId: 'jin',
      executorGeneralId: executor.id,
      princessId: 'no_such_princess',
      seed: 12345,
    });
    expect(res.ok).toBe(false);
    expect(res.state.factions.mongol.gold).toBe(goldBefore);
    expect(getRelation(res.state, 'mongol', 'jin').value).toBe(60);
    expect(DIPLOMACY_MARRIAGE_MIN_RELATION).toBe(30);
  });
});
