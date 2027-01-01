import { describe, expect, it } from 'vitest';
import { migrateGameState } from '../../utils/storage';
import { findBattleOpponents } from '../tacticalBattleSession';
import {
  applyAttackDeclaration,
  buildDefaultRelations,
  canAttackFaction,
  countFactionCities,
  createInitialGameState,
  DIPLOMACY_ALLY_MIN_RELATION,
  DIPLOMACY_MARRIAGE_MIN_RELATION,
  DIPLOMACY_TRADE_MIN_RELATION,
  DIPLOMACY_TRUCE_TURNS,
  DIPLOMACY_VASSAL_TRIBUTE,
  endTurn,
  findNearestEnemyTarget,
  getAttackBlockReason,
  getDiplomacyChanceBreakdown,
  getRelation,
  getVassalSuzerain,
  getMoveEncounter,
  isGeneralBusy,
  performDiplomacy,
  recruitUnit,
  relationKey,
  type DiplomacyParams,
} from '../gameEngine';
import type { FactionRelation, GameState } from '../../types/game';

function mongolState() {
  return createInitialGameState('mongol');
}

function idleMongolAt(state: GameState, cityId: string) {
  return Object.values(state.generals).find(
    (g) =>
      g.status === 'active' &&
      g.factionId === 'mongol' &&
      g.cityId === cityId &&
      !g.isRuler &&
      !isGeneralBusy(state, g.id),
  )!;
}

/** 直接改寫一對關係（測試佈置用，不走外交命令）。 */
function setRel(
  state: GameState,
  a: string,
  b: string,
  rel: FactionRelation,
): GameState {
  return {
    ...state,
    relations: { ...(state.relations ?? {}), [relationKey(a, b)]: rel },
  };
}

/** 覆寫若干都市的所屬勢力（測試佈置用，例如湊勸降的城數條件）。 */
function reassignCities(
  state: GameState,
  assignments: Record<string, string>,
): GameState {
  const cities = { ...state.cities };
  for (const [cityId, factionId] of Object.entries(assignments)) {
    if (cities[cityId]) cities[cityId] = { ...cities[cityId], factionId };
  }
  return { ...state, cities };
}

/** 在既定狀態上窮舉種子，找第一個成功／失敗的擲骰（種子 RNG，結果確定）。
 * 注意：seededRandom 為 LCG，連續小種子的首擲會聚集在同一區間，
 * 故以 i*7919+7 展開種子空間，否則高成功率命令永遠找不到失敗種子。 */
function findSeed(
  state: GameState,
  params: Omit<DiplomacyParams, 'seed'>,
  wantSuccess: boolean,
): number {
  for (let i = 1; i <= 2000; i++) {
    const seed = i * 7919 + 7;
    const res = performDiplomacy(state, { ...params, seed });
    if (res.ok && res.success === wantSuccess) return seed;
  }
  throw new Error(`找不到 success=${wantSuccess} 的種子（${params.action}）`);
}

describe('外交關係層 relations', () => {
  it('開局全數中立、關係值 0（15 勢力共 105 對）', () => {
    const state = mongolState();
    const factionIds = Object.keys(state.factions);
    expect(factionIds.length).toBe(15);
    expect(Object.keys(state.relations).length).toBe(105);
    for (const rel of Object.values(state.relations)) {
      expect(rel.status).toBe('neutral');
      expect(rel.value).toBe(0);
    }
    expect(getRelation(state, 'mongol', 'jin')).toEqual({ value: 0, status: 'neutral' });
  });

  it('缺對的關係讀取時視為預設中立，不報錯', () => {
    const state = mongolState();
    const stripped = { ...state, relations: {} };
    expect(getRelation(stripped, 'mongol', 'jin')).toEqual({
      value: 0,
      status: 'neutral',
    });
    expect(canAttackFaction(stripped, 'mongol', 'jin').autoDeclareWar).toBe(true);
  });

  it('舊存檔遷移：缺 relations 補預設值，已有關係保留且數值夾在 ±100', () => {
    const state = mongolState();
    const noRel = { ...state, relations: undefined } as unknown as GameState;
    const migrated = migrateGameState(noRel);
    expect(Object.keys(migrated.relations).length).toBe(105);
    expect(getRelation(migrated, 'mongol', 'jin').status).toBe('neutral');

    const withRel = setRel(state, 'mongol', 'jin', {
      value: 250,
      status: 'allied',
    });
    const migrated2 = migrateGameState(withRel);
    expect(getRelation(migrated2, 'mongol', 'jin')).toEqual({
      value: 100,
      status: 'allied',
    });
  });

  it('buildDefaultRelations 只建上三角對，不含自己', () => {
    const rels = buildDefaultRelations(['a', 'b', 'c']);
    expect(Object.keys(rels).sort()).toEqual(['a|b', 'a|c', 'b|c']);
  });
});

describe('親善贈禮 gift', () => {
  it('成功：扣金 150、關係 +15、記下本季已用', () => {
    const state = mongolState();
    const executor = idleMongolAt(state, 'karakorum');
    const goldBefore = state.factions.mongol.gold;
    const res = performDiplomacy(state, {
      action: 'gift',
      targetFactionId: 'jin',
      executorGeneralId: executor.id,
    });
    expect(res.ok).toBe(true);
    expect(res.success).toBe(true);
    expect(res.chance).toBe(100);
    expect(res.roll).toBeNull();
    expect(res.state.factions.mongol.gold).toBe(goldBefore - 150);
    expect(getRelation(res.state, 'mongol', 'jin').value).toBe(15);
    expect(getRelation(res.state, 'mongol', 'jin').lastDiplomacyTurn).toBe(state.turn);
    expect(res.state.logs.some((l) => l.text.includes('親善贈禮'))).toBe(true);
  });

  it('關係值上限 100（95 → 100，不溢出）', () => {
    const state = setRel(mongolState(), 'mongol', 'jin', { value: 95, status: 'neutral' });
    const executor = idleMongolAt(state, 'karakorum');
    const res = performDiplomacy(state, {
      action: 'gift',
      targetFactionId: 'jin',
      executorGeneralId: executor.id,
    });
    expect(res.ok).toBe(true);
    expect(getRelation(res.state, 'mongol', 'jin').value).toBe(100);
  });

  it('每對象每季限 1 次：同季再贈禮／改締結同盟皆拒絕且不扣錢', () => {
    const state = mongolState();
    const executor = idleMongolAt(state, 'karakorum');
    const first = performDiplomacy(state, {
      action: 'gift',
      targetFactionId: 'jin',
      executorGeneralId: executor.id,
    });
    expect(first.ok).toBe(true);
    const goldAfterFirst = first.state.factions.mongol.gold;
    const second = performDiplomacy(first.state, {
      action: 'gift',
      targetFactionId: 'jin',
      executorGeneralId: executor.id,
    });
    expect(second.ok).toBe(false);
    expect(second.error).toContain('本季已對');
    expect(second.state.factions.mongol.gold).toBe(goldAfterFirst);
    const ally = performDiplomacy(first.state, {
      action: 'ally',
      targetFactionId: 'jin',
      executorGeneralId: executor.id,
    });
    expect(ally.ok).toBe(false);
    expect(ally.error).toContain('本季已對');
  });

  it('下一季可再對同一對象用外交命令', () => {
    const state = mongolState();
    const executor = idleMongolAt(state, 'karakorum');
    const first = performDiplomacy(state, {
      action: 'gift',
      targetFactionId: 'jin',
      executorGeneralId: executor.id,
    });
    let next = first.state;
    // 推進 6 個半月回合進入下一季
    for (let i = 0; i < 6; i++) next = endTurn(next);
    const executor2 = idleMongolAt(next, 'karakorum');
    const second = performDiplomacy(next, {
      action: 'gift',
      targetFactionId: 'jin',
      executorGeneralId: executor2.id,
    });
    expect(second.ok).toBe(true);
    expect(getRelation(second.state, 'mongol', 'jin').value).toBe(30);
  }, 20000);
});

describe('外交執行武將檢查', () => {
  it('忙碌武將（開局工作隊帶隊）不可執行外交', () => {
    const state = mongolState();
    const busy = Object.values(state.generals).find(
      (g) => g.status === 'active' && g.factionId === 'mongol' && isGeneralBusy(state, g.id),
    )!;
    expect(busy).toBeDefined();
    const res = performDiplomacy(state, {
      action: 'gift',
      targetFactionId: 'jin',
      executorGeneralId: busy.id,
    });
    expect(res.ok).toBe(false);
    expect(res.error).toContain('已有職務在身');
  });

  it('未指派執行武將、他勢力武將、駐紮在他國都市的武將皆拒絕且不扣錢', () => {
    const state = mongolState();
    const goldBefore = state.factions.mongol.gold;
    const noExec = performDiplomacy(state, {
      action: 'gift',
      targetFactionId: 'jin',
      // @ts-expect-error testing the no-executor guard at runtime
      executorGeneralId: undefined,
    });
    expect(noExec.ok).toBe(false);
    expect(noExec.error).toContain('須指派');
    expect(noExec.state.factions.mongol.gold).toBe(goldBefore);

    const jinGeneral = Object.values(state.generals).find(
      (g) =>
        g.status === 'active' &&
        g.factionId === 'jin' &&
        g.cityId === 'zhongdu' &&
        !g.isRuler &&
        !isGeneralBusy(state, g.id),
    )!;
    // 引擎以外交使者所屬勢力為行動方：金國武將是為金國行事（扣金國的錢），
    // 不是「蒙古派了金國武將」——故此舉合法，扣的是金國國庫。
    const jinGoldBefore = state.factions.jin.gold;
    const foreign = performDiplomacy(state, {
      action: 'gift',
      targetFactionId: 'song',
      executorGeneralId: jinGeneral.id,
    });
    expect(foreign.ok).toBe(true);
    expect(foreign.state.factions.jin.gold).toBe(jinGoldBefore - 150);
    expect(foreign.state.factions.mongol.gold).toBe(goldBefore);

    // 蒙古武將被改寫駐紮在金國都市：不算駐紮我方都市
    const executor = idleMongolAt(state, 'karakorum');
    const displaced = {
      ...state,
      generals: {
        ...state.generals,
        [executor.id]: { ...executor, cityId: 'zhongdu' },
      },
    };
    const res = performDiplomacy(displaced, {
      action: 'gift',
      targetFactionId: 'jin',
      executorGeneralId: executor.id,
    });
    expect(res.ok).toBe(false);
    expect(res.error).toContain('駐紮於我方都市');
  });

  it('資金不足拒絕且不扣錢', () => {
    const state = mongolState();
    const poor = {
      ...state,
      factions: { ...state.factions, mongol: { ...state.factions.mongol, gold: 100 } },
    };
    const executor = idleMongolAt(poor, 'karakorum');
    const res = performDiplomacy(poor, {
      action: 'gift',
      targetFactionId: 'jin',
      executorGeneralId: executor.id,
    });
    expect(res.ok).toBe(false);
    expect(res.error).toContain('資金不足');
    expect(res.state.factions.mongol.gold).toBe(100);
  });
});

describe('締結同盟 ally', () => {
  it('關係不足（<40）拒絕', () => {
    const state = mongolState();
    const executor = idleMongolAt(state, 'karakorum');
    const res = performDiplomacy(state, {
      action: 'ally',
      targetFactionId: 'jin',
      executorGeneralId: executor.id,
    });
    expect(res.ok).toBe(false);
    expect(res.error).toContain(`關係不足`);
    expect(res.error).toContain(`${DIPLOMACY_ALLY_MIN_RELATION}`);
  });

  it('成功：改 allied、關係 +10', () => {
    const state = setRel(mongolState(), 'mongol', 'jin', { value: 60, status: 'neutral' });
    const executor = idleMongolAt(state, 'karakorum');
    const seed = findSeed(state, {
      action: 'ally',
      targetFactionId: 'jin',
      executorGeneralId: executor.id,
    }, true);
    const res = performDiplomacy(state, {
      action: 'ally',
      targetFactionId: 'jin',
      executorGeneralId: executor.id,
      seed,
    });
    expect(res.ok).toBe(true);
    expect(res.success).toBe(true);
    expect(res.status).toBe('allied');
    expect(res.relationValue).toBe(70);
    expect(res.state.factions.mongol.gold).toBe(state.factions.mongol.gold - 200);
  });

  it('失敗：關係 −5、狀態維持中立、照樣扣錢', () => {
    const state = setRel(mongolState(), 'mongol', 'jin', { value: 40, status: 'neutral' });
    const executor = idleMongolAt(state, 'karakorum');
    const seed = findSeed(state, {
      action: 'ally',
      targetFactionId: 'jin',
      executorGeneralId: executor.id,
    }, false);
    const res = performDiplomacy(state, {
      action: 'ally',
      targetFactionId: 'jin',
      executorGeneralId: executor.id,
      seed,
    });
    expect(res.ok).toBe(true);
    expect(res.success).toBe(false);
    expect(res.status).toBe('neutral');
    expect(res.relationValue).toBe(35);
    expect(res.state.factions.mongol.gold).toBe(state.factions.mongol.gold - 200);
  });

  it('成功率公式：50% ＋（關係−40）＋ 政治×0.3%，上限 90%', () => {
    const state = setRel(mongolState(), 'mongol', 'jin', { value: 60, status: 'neutral' });
    const executor = idleMongolAt(state, 'karakorum');
    const bd = getDiplomacyChanceBreakdown(state, 'ally', 'jin', executor.id);
    expect(bd.base).toBe(50);
    expect(bd.relationBonus).toBe(20);
    expect(bd.cap).toBe(90);
    expect(bd.total).toBe(Math.min(90, 50 + 20 + bd.politicsBonus));
    expect(bd.politicsBonus).toBeGreaterThan(0);
  });

  it('交戰中、對象為附庸、已是同盟皆拒絕', () => {
    const state = mongolState();
    const executor = idleMongolAt(state, 'karakorum');
    const atWar = setRel(state, 'mongol', 'jin', { value: 50, status: 'war' });
    expect(
      performDiplomacy(atWar, { action: 'ally', targetFactionId: 'jin', executorGeneralId: executor.id }).ok,
    ).toBe(false);

    const allied = setRel(state, 'mongol', 'jin', { value: 80, status: 'allied' });
    const already = performDiplomacy(allied, {
      action: 'ally',
      targetFactionId: 'jin',
      executorGeneralId: executor.id,
    });
    expect(already.ok).toBe(false);
    expect(already.error).toContain('已是同盟');

    // 金為西夏附庸時，蒙古不能與金締結同盟
    const jinVassal = setRel(state, 'jin', 'xia', { value: 40, status: 'vassal', vassalOf: 'xia' });
    const vassalState = setRel(jinVassal, 'mongol', 'jin', { value: 60, status: 'neutral' });
    expect(getVassalSuzerain(vassalState, 'jin')).toBe('xia');
    const res = performDiplomacy(vassalState, {
      action: 'ally',
      targetFactionId: 'jin',
      executorGeneralId: executor.id,
    });
    expect(res.ok).toBe(false);
    expect(res.error).toContain('附庸');
  });
});

describe('聲望加成 M7（階梯式，2027-01-01 使用者定案）', () => {
  /** 只改蒙古聲望，其餘條件不變，隔離聲望加成。 */
  function withPrestige(state: GameState, prestige: number): GameState {
    return {
      ...state,
      factions: { ...state.factions, mongol: { ...state.factions.mongol, prestige } },
    };
  }

  it('外交：每 ±10 點 ±3%，階梯式（55→0、65→+3），夾 ±15%', () => {
    const state = mongolState();
    const executor = idleMongolAt(state, 'karakorum');
    const bonus = (prestige: number) =>
      getDiplomacyChanceBreakdown(withPrestige(state, prestige), 'trade', 'jin', executor.id)
        .prestigeBonus;
    expect(bonus(50)).toBe(0);
    expect(bonus(55)).toBe(0);
    expect(bonus(59)).toBe(0);
    expect(bonus(60)).toBe(3);
    expect(bonus(65)).toBe(3);
    expect(bonus(69)).toBe(3);
    expect(bonus(70)).toBe(6);
    expect(bonus(90)).toBe(12);
    expect(bonus(100)).toBe(15);
    expect(bonus(110)).toBe(15);
    expect(bonus(45)).toBe(-3);
    expect(bonus(40)).toBe(-3);
    expect(bonus(39)).toBe(-6);
    expect(bonus(30)).toBe(-6);
    expect(bonus(20)).toBe(-9);
    expect(bonus(0)).toBe(-15);
  });

  it('外交：聲望項與情勢項分開列示，total 仍含聲望加成', () => {
    const state = mongolState();
    const executor = idleMongolAt(state, 'karakorum');
    const p50 = getDiplomacyChanceBreakdown(state, 'trade', 'jin', executor.id);
    const p90 = getDiplomacyChanceBreakdown(withPrestige(state, 90), 'trade', 'jin', executor.id);
    // 貿易無情勢加成：聲望 90 也不應混進 situationalBonus
    expect(p50.situationalBonus).toBe(0);
    expect(p90.situationalBonus).toBe(0);
    expect(p90.prestigeBonus).toBe(12);
    // total 含聲望加成，但受上限 90% 夾住
    expect(p90.total).toBe(Math.min(90, p50.total + 12));
  });
});

describe('議和停戰 truce', () => {
  it('非交戰狀態拒絕議和', () => {
    const state = mongolState();
    const executor = idleMongolAt(state, 'karakorum');
    const res = performDiplomacy(state, {
      action: 'truce',
      targetFactionId: 'jin',
      executorGeneralId: executor.id,
    });
    expect(res.ok).toBe(false);
    expect(res.error).toContain('交戰');
  });

  it('成功：改 truce 8 季、truceUntilTurn = turn+8、關係 +10', () => {
    const state = setRel(mongolState(), 'mongol', 'jin', { value: -30, status: 'war' });
    const executor = idleMongolAt(state, 'karakorum');
    const seed = findSeed(state, {
      action: 'truce',
      targetFactionId: 'jin',
      executorGeneralId: executor.id,
    }, true);
    const res = performDiplomacy(state, {
      action: 'truce',
      targetFactionId: 'jin',
      executorGeneralId: executor.id,
      seed,
    });
    expect(res.ok).toBe(true);
    expect(res.success).toBe(true);
    expect(res.status).toBe('truce');
    expect(res.relationValue).toBe(-20);
    const rel = getRelation(res.state, 'mongol', 'jin');
    expect(rel.truceUntilTurn).toBe(state.turn + DIPLOMACY_TRUCE_TURNS);
  });

  it('失敗：關係 −5、維持交戰', () => {
    const state = setRel(mongolState(), 'mongol', 'jin', { value: -30, status: 'war' });
    const executor = idleMongolAt(state, 'karakorum');
    const seed = findSeed(state, {
      action: 'truce',
      targetFactionId: 'jin',
      executorGeneralId: executor.id,
    }, false);
    const res = performDiplomacy(state, {
      action: 'truce',
      targetFactionId: 'jin',
      executorGeneralId: executor.id,
      seed,
    });
    expect(res.ok).toBe(true);
    expect(res.success).toBe(false);
    expect(res.status).toBe('war');
    expect(res.relationValue).toBe(-35);
  });

  it('對方都市少於我方時成功率 +10%（情勢加成）', () => {
    // 蒙古 2 城、金 3 城：無加成；把金兩城劃給他國後金剩 1 城：有加成
    const state = mongolState();
    const executor = idleMongolAt(state, 'karakorum');
    const atWar = setRel(state, 'mongol', 'jin', { value: -30, status: 'war' });
    const noBonus = getDiplomacyChanceBreakdown(atWar, 'truce', 'jin', executor.id);
    expect(noBonus.situationalBonus).toBe(0);
    const fewer = reassignCities(atWar, { zhongdu: 'song', taiyuan: 'song' });
    expect(countFactionCities(fewer, 'jin')).toBe(1);
    const withBonus = getDiplomacyChanceBreakdown(fewer, 'truce', 'jin', executor.id);
    expect(withBonus.situationalBonus).toBe(10);
  });

  it('停戰到期自動回 neutral（季末結算檢查）', () => {
    const state = setRel(mongolState(), 'mongol', 'jin', {
      value: 10,
      status: 'truce',
      truceUntilTurn: mongolState().turn + 1,
    });
    const next = endTurn(state);
    expect(getRelation(next, 'mongol', 'jin').status).toBe('neutral');
    expect(getRelation(next, 'mongol', 'jin').truceUntilTurn).toBeUndefined();
    expect(next.logs.some((l) => l.text.includes('停戰期滿'))).toBe(true);
  }, 20000);

  it('停戰未到期前仍為 truce，不提前回 neutral', () => {
    const state = setRel(mongolState(), 'mongol', 'jin', {
      value: 10,
      status: 'truce',
      truceUntilTurn: mongolState().turn + 8,
    });
    const next = endTurn(state);
    expect(getRelation(next, 'mongol', 'jin').status).toBe('truce');
  }, 20000);
});

describe('貿易協定 trade', () => {
  it('關係 <0 拒絕、交戰中拒絕', () => {
    const state = mongolState();
    const executor = idleMongolAt(state, 'karakorum');
    const negative = setRel(state, 'mongol', 'jin', { value: -10, status: 'neutral' });
    const res = performDiplomacy(negative, {
      action: 'trade',
      targetFactionId: 'jin',
      executorGeneralId: executor.id,
    });
    expect(res.ok).toBe(false);
    expect(res.error).toContain(`關係不足`);
    expect(res.error).toContain(`${DIPLOMACY_TRADE_MIN_RELATION}`);

    const atWar = setRel(state, 'mongol', 'jin', { value: 10, status: 'war' });
    expect(
      performDiplomacy(atWar, { action: 'trade', targetFactionId: 'jin', executorGeneralId: executor.id }).ok,
    ).toBe(false);
  });

  it('成功：貿易加成 12 季（tradeBonusUntilTurn = turn+12）', () => {
    const state = setRel(mongolState(), 'mongol', 'jin', { value: 20, status: 'neutral' });
    const executor = idleMongolAt(state, 'karakorum');
    const seed = findSeed(state, {
      action: 'trade',
      targetFactionId: 'jin',
      executorGeneralId: executor.id,
    }, true);
    const res = performDiplomacy(state, {
      action: 'trade',
      targetFactionId: 'jin',
      executorGeneralId: executor.id,
      seed,
    });
    expect(res.ok).toBe(true);
    expect(res.success).toBe(true);
    expect(getRelation(res.state, 'mongol', 'jin').tradeBonusUntilTurn).toBe(state.turn + 12 * 6);
  });

  it('失敗：關係 −5、無貿易加成', () => {
    const state = setRel(mongolState(), 'mongol', 'jin', { value: 0, status: 'neutral' });
    const executor = idleMongolAt(state, 'karakorum');
    const seed = findSeed(state, {
      action: 'trade',
      targetFactionId: 'jin',
      executorGeneralId: executor.id,
    }, false);
    const res = performDiplomacy(state, {
      action: 'trade',
      targetFactionId: 'jin',
      executorGeneralId: executor.id,
      seed,
    });
    expect(res.ok).toBe(true);
    expect(res.success).toBe(false);
    expect(res.relationValue).toBe(-5);
    expect(getRelation(res.state, 'mongol', 'jin').tradeBonusUntilTurn).toBeUndefined();
  });

  it('貿易加成進商隊結算：有協定者單程利潤為無協定者的 1.15 倍', () => {
    const buildCaravanState = (withBonus: boolean) => {
      let s = mongolState();
      if (withBonus) {
        s = setRel(s, 'mongol', 'jin', {
          value: 20,
          status: 'neutral',
          tradeBonusUntilTurn: s.turn + 12,
        });
      }
      const home = s.cities.karakorum;
      const target = s.cities.zhongdu;
      return {
        ...s,
        caravans: {
          test_caravan: {
            id: 'test_caravan',
            name: '測試商隊',
            factionId: 'mongol',
            homeCityId: home.id,
            targetCityId: target.id,
            col: home.col,
            row: home.row,
            direction: 'outbound' as const,
            cargoSpecialtyId: home.specialtyId,
            pendingCultureGain: {},
            path: [
              { col: home.col, row: home.row },
              { col: target.col, row: target.row },
            ],
            pathIndex: 0,
            speed: 6,
            tripsCompleted: 0,
            totalGoldEarned: 0,
          },
        },
      };
    };
    const without = endTurn(buildCaravanState(false));
    const withTrade = endTurn(buildCaravanState(true));
    const earnedWithout = without.caravans.test_caravan.totalGoldEarned;
    const earnedWith = withTrade.caravans.test_caravan.totalGoldEarned;
    expect(earnedWithout).toBeGreaterThan(0);
    expect(earnedWith).toBe(Math.round(earnedWithout * 1.15));
  }, 20000);
});

describe('勸降附庸 vassal', () => {
  it('對方都市 >2 座拒絕（金 3 城）', () => {
    const state = mongolState();
    expect(countFactionCities(state, 'jin')).toBe(3);
    const executor = idleMongolAt(state, 'karakorum');
    const res = performDiplomacy(state, {
      action: 'vassal',
      targetFactionId: 'jin',
      executorGeneralId: executor.id,
    });
    expect(res.ok).toBe(false);
    expect(res.error).toContain('都市過多');
  });

  it('我方都市不足對方 2 倍拒絕（西夏 2 城、蒙古 2 城）', () => {
    const state = mongolState();
    expect(countFactionCities(state, 'xia')).toBe(2);
    expect(countFactionCities(state, 'mongol')).toBe(2);
    const executor = idleMongolAt(state, 'karakorum');
    const res = performDiplomacy(state, {
      action: 'vassal',
      targetFactionId: 'xia',
      executorGeneralId: executor.id,
    });
    expect(res.ok).toBe(false);
    expect(res.error).toContain('都市不足');
  });

  it('成功：改 vassal、vassalOf 為我方、關係 +40', () => {
    // 蒙古 4 城（併入中都、太原）、金剩 1 城（汴京）
    let state = reassignCities(mongolState(), { zhongdu: 'mongol', taiyuan: 'mongol' });
    state = setRel(state, 'mongol', 'jin', { value: 10, status: 'neutral' });
    expect(countFactionCities(state, 'mongol')).toBe(4);
    expect(countFactionCities(state, 'jin')).toBe(1);
    const executor = idleMongolAt(state, 'karakorum');
    const seed = findSeed(state, {
      action: 'vassal',
      targetFactionId: 'jin',
      executorGeneralId: executor.id,
    }, true);
    const res = performDiplomacy(state, {
      action: 'vassal',
      targetFactionId: 'jin',
      executorGeneralId: executor.id,
      seed,
    });
    expect(res.ok).toBe(true);
    expect(res.success).toBe(true);
    expect(res.status).toBe('vassal');
    expect(res.relationValue).toBe(50);
    const rel = getRelation(res.state, 'mongol', 'jin');
    expect(rel.vassalOf).toBe('mongol');
    expect(getVassalSuzerain(res.state, 'jin')).toBe('mongol');
  });

  it('失敗：關係 −15、維持中立', () => {
    let state = reassignCities(mongolState(), { zhongdu: 'mongol', taiyuan: 'mongol' });
    state = setRel(state, 'mongol', 'jin', { value: 0, status: 'neutral' });
    const executor = idleMongolAt(state, 'karakorum');
    const seed = findSeed(state, {
      action: 'vassal',
      targetFactionId: 'jin',
      executorGeneralId: executor.id,
    }, false);
    const res = performDiplomacy(state, {
      action: 'vassal',
      targetFactionId: 'jin',
      executorGeneralId: executor.id,
      seed,
    });
    expect(res.ok).toBe(true);
    expect(res.success).toBe(false);
    expect(res.status).toBe('neutral');
    expect(res.relationValue).toBe(-15);
  });

  it('附庸每季納貢金 50（與無附庸的對照組差值驗證）', () => {
    let state = reassignCities(mongolState(), { zhongdu: 'mongol', taiyuan: 'mongol' });
    const vassalState = setRel(state, 'mongol', 'jin', {
      value: 50,
      status: 'vassal',
      vassalOf: 'mongol',
    });
    const controlState = setRel(state, 'mongol', 'jin', { value: 50, status: 'neutral' });
    const afterVassal = endTurn(vassalState);
    const afterControl = endTurn(controlState);
    expect(afterVassal.factions.mongol.gold - afterControl.factions.mongol.gold).toBe(
      DIPLOMACY_VASSAL_TRIBUTE,
    );
    expect(afterControl.factions.jin.gold - afterVassal.factions.jin.gold).toBe(
      DIPLOMACY_VASSAL_TRIBUTE,
    );
    expect(afterVassal.logs.some((l) => l.text.includes('附庸納貢：金 +50'))).toBe(true);
  }, 20000);
});

describe('王室聯姻 marriage', () => {
  it('關係不足（<30）拒絕', () => {
    const state = mongolState();
    const executor = idleMongolAt(state, 'karakorum');
    const res = performDiplomacy(state, {
      action: 'marriage',
      targetFactionId: 'jin',
      executorGeneralId: executor.id,
    });
    expect(res.ok).toBe(false);
    expect(res.error).toContain(`${DIPLOMACY_MARRIAGE_MIN_RELATION}`);
  });

  it('成功：關係 +40', () => {
    const state = setRel(mongolState(), 'mongol', 'jin', { value: 30, status: 'neutral' });
    const executor = idleMongolAt(state, 'karakorum');
    const seed = findSeed(state, {
      action: 'marriage',
      targetFactionId: 'jin',
      executorGeneralId: executor.id,
    }, true);
    const res = performDiplomacy(state, {
      action: 'marriage',
      targetFactionId: 'jin',
      executorGeneralId: executor.id,
      seed,
    });
    expect(res.ok).toBe(true);
    expect(res.success).toBe(true);
    expect(res.relationValue).toBe(70);
    expect(res.status).toBe('neutral');
  });

  it('交戰中成功：關係 +40 且同時停戰 12 季', () => {
    const state = setRel(mongolState(), 'mongol', 'jin', { value: 30, status: 'war' });
    const executor = idleMongolAt(state, 'karakorum');
    const seed = findSeed(state, {
      action: 'marriage',
      targetFactionId: 'jin',
      executorGeneralId: executor.id,
    }, true);
    const res = performDiplomacy(state, {
      action: 'marriage',
      targetFactionId: 'jin',
      executorGeneralId: executor.id,
      seed,
    });
    expect(res.ok).toBe(true);
    expect(res.success).toBe(true);
    expect(res.status).toBe('truce');
    expect(getRelation(res.state, 'mongol', 'jin').truceUntilTurn).toBe(state.turn + 12 * 6);
  });

  it('失敗：關係 −5', () => {
    const state = setRel(mongolState(), 'mongol', 'jin', { value: 30, status: 'neutral' });
    const executor = idleMongolAt(state, 'karakorum');
    const seed = findSeed(state, {
      action: 'marriage',
      targetFactionId: 'jin',
      executorGeneralId: executor.id,
    }, false);
    const res = performDiplomacy(state, {
      action: 'marriage',
      targetFactionId: 'jin',
      executorGeneralId: executor.id,
      seed,
    });
    expect(res.ok).toBe(true);
    expect(res.success).toBe(false);
    expect(res.relationValue).toBe(25);
  });
});

describe('請求共同出兵 joint_war', () => {
  function jointWarSetup() {
    let state = setRel(mongolState(), 'mongol', 'jin', { value: -30, status: 'war' });
    state = setRel(state, 'mongol', 'song', { value: 50, status: 'allied' });
    return state;
  }

  it('非同盟拒絕', () => {
    const state = setRel(mongolState(), 'mongol', 'jin', { value: -30, status: 'war' });
    const executor = idleMongolAt(state, 'karakorum');
    const res = performDiplomacy(state, {
      action: 'joint_war',
      targetFactionId: 'song',
      jointWarTargetId: 'jin',
      executorGeneralId: executor.id,
    });
    expect(res.ok).toBe(false);
    expect(res.error).toContain('同盟');
  });

  it('我方未與目標交戰拒絕', () => {
    const state = setRel(mongolState(), 'mongol', 'song', { value: 50, status: 'allied' });
    const executor = idleMongolAt(state, 'karakorum');
    const res = performDiplomacy(state, {
      action: 'joint_war',
      targetFactionId: 'song',
      jointWarTargetId: 'jin',
      executorGeneralId: executor.id,
    });
    expect(res.ok).toBe(false);
    expect(res.error).toContain('交戰');
  });

  it('成功：盟友對目標宣戰、關係上記 jointWarTarget', () => {
    const state = jointWarSetup();
    const executor = idleMongolAt(state, 'karakorum');
    const seed = findSeed(state, {
      action: 'joint_war',
      targetFactionId: 'song',
      jointWarTargetId: 'jin',
      executorGeneralId: executor.id,
    }, true);
    const res = performDiplomacy(state, {
      action: 'joint_war',
      targetFactionId: 'song',
      jointWarTargetId: 'jin',
      executorGeneralId: executor.id,
      seed,
    });
    expect(res.ok).toBe(true);
    expect(res.success).toBe(true);
    expect(getRelation(res.state, 'song', 'jin').status).toBe('war');
    expect(getRelation(res.state, 'mongol', 'song').jointWarTarget).toBe('jin');
    expect(getRelation(res.state, 'mongol', 'song').status).toBe('allied');
  });

  it('失敗：與盟友關係 −10、盟友不宣戰', () => {
    const state = jointWarSetup();
    const executor = idleMongolAt(state, 'karakorum');
    const seed = findSeed(state, {
      action: 'joint_war',
      targetFactionId: 'song',
      jointWarTargetId: 'jin',
      executorGeneralId: executor.id,
    }, false);
    const res = performDiplomacy(state, {
      action: 'joint_war',
      targetFactionId: 'song',
      jointWarTargetId: 'jin',
      executorGeneralId: executor.id,
      seed,
    });
    expect(res.ok).toBe(true);
    expect(res.success).toBe(false);
    expect(getRelation(res.state, 'mongol', 'song').value).toBe(40);
    expect(getRelation(res.state, 'song', 'jin').status).toBe('neutral');
  });
});

describe('正式宣戰 declare_war', () => {
  it('免費、必定成功：改 war、關係 −40、寫編年史', () => {
    const state = mongolState();
    const executor = idleMongolAt(state, 'karakorum');
    const goldBefore = state.factions.mongol.gold;
    const res = performDiplomacy(state, {
      action: 'declare_war',
      targetFactionId: 'jin',
      executorGeneralId: executor.id,
    });
    expect(res.ok).toBe(true);
    expect(res.success).toBe(true);
    expect(res.chance).toBe(100);
    expect(res.status).toBe('war');
    expect(res.relationValue).toBe(-40);
    expect(res.state.factions.mongol.gold).toBe(goldBefore);
    expect(res.state.logs.some((l) => l.text.includes('正式宣戰'))).toBe(true);
  });

  it('已交戰時拒絕再次宣戰', () => {
    const state = setRel(mongolState(), 'mongol', 'jin', { value: -30, status: 'war' });
    const executor = idleMongolAt(state, 'karakorum');
    const res = performDiplomacy(state, {
      action: 'declare_war',
      targetFactionId: 'jin',
      executorGeneralId: executor.id,
    });
    expect(res.ok).toBe(false);
    expect(res.error).toContain('交戰');
  });

  it('背盟懲罰：對同盟宣戰關係 −60、貿易協定失效、其餘對象關係各 −5', () => {
    let state = setRel(mongolState(), 'mongol', 'jin', {
      value: 50,
      status: 'allied',
      tradeBonusUntilTurn: mongolState().turn + 12,
    });
    state = setRel(state, 'mongol', 'song', { value: 20, status: 'neutral' });
    state = setRel(state, 'mongol', 'xia', { value: -10, status: 'neutral' });
    const executor = idleMongolAt(state, 'karakorum');
    const res = performDiplomacy(state, {
      action: 'declare_war',
      targetFactionId: 'jin',
      executorGeneralId: executor.id,
    });
    expect(res.ok).toBe(true);
    expect(res.status).toBe('war');
    expect(res.relationValue).toBe(-10); // 50 − 60
    const rel = getRelation(res.state, 'mongol', 'jin');
    expect(rel.tradeBonusUntilTurn).toBeUndefined();
    expect(getRelation(res.state, 'mongol', 'song').value).toBe(15);
    expect(getRelation(res.state, 'mongol', 'xia').value).toBe(-15);
    expect(res.message).toContain('背盟');
  });

  it('背盟懲罰下限：關係值不低於 −100', () => {
    const state = setRel(mongolState(), 'mongol', 'jin', { value: -50, status: 'allied' });
    const executor = idleMongolAt(state, 'karakorum');
    const res = performDiplomacy(state, {
      action: 'declare_war',
      targetFactionId: 'jin',
      executorGeneralId: executor.id,
    });
    expect(res.relationValue).toBe(-100);
  });

  it('對停戰期對象宣戰亦視為毀約（−60）', () => {
    const state = setRel(mongolState(), 'mongol', 'jin', {
      value: 10,
      status: 'truce',
      truceUntilTurn: mongolState().turn + 8,
    });
    const executor = idleMongolAt(state, 'karakorum');
    const res = performDiplomacy(state, {
      action: 'declare_war',
      targetFactionId: 'jin',
      executorGeneralId: executor.id,
    });
    expect(res.relationValue).toBe(-50);
    expect(res.message).toContain('毀約');
  });
});

describe('攻擊守門與自動宣戰', () => {
  it('同盟／停戰／附庸皆擋：附庸雙向皆擋', () => {
    const state = mongolState();
    const allied = setRel(state, 'mongol', 'jin', { value: 50, status: 'allied' });
    expect(getAttackBlockReason(allied, 'mongol', 'jin')).toContain('同盟');
    expect(canAttackFaction(allied, 'mongol', 'jin').allowed).toBe(false);

    const truce = setRel(state, 'mongol', 'jin', {
      value: 10,
      status: 'truce',
      truceUntilTurn: state.turn + 8,
    });
    expect(getAttackBlockReason(truce, 'mongol', 'jin')).toContain('停戰');

    const vassal = setRel(state, 'mongol', 'jin', {
      value: 40,
      status: 'vassal',
      vassalOf: 'mongol',
    });
    expect(getAttackBlockReason(vassal, 'mongol', 'jin')).toContain('宗主與附庸');
    expect(getAttackBlockReason(vassal, 'jin', 'mongol')).toContain('宗主與附庸');
  });

  it('中立可攻擊（自動宣戰）、已交戰照常', () => {
    const state = mongolState();
    expect(getAttackBlockReason(state, 'mongol', 'jin')).toBeNull();
    expect(canAttackFaction(state, 'mongol', 'jin')).toEqual({
      allowed: true,
      autoDeclareWar: true,
    });
    const atWar = setRel(state, 'mongol', 'jin', { value: -30, status: 'war' });
    expect(canAttackFaction(atWar, 'mongol', 'jin')).toEqual({
      allowed: true,
      autoDeclareWar: false,
    });
  });

  it('停戰到期未清理時不擋攻擊（視為已結束）', () => {
    const state = setRel(mongolState(), 'mongol', 'jin', {
      value: 10,
      status: 'truce',
      truceUntilTurn: mongolState().turn, // 本回合即到期
    });
    expect(getAttackBlockReason(state, 'mongol', 'jin')).toBeNull();
  });

  it('applyAttackDeclaration：中立 → war、−30、寫編年史；已交戰／被擋者不變', () => {
    const state = mongolState();
    const decl = applyAttackDeclaration(state, 'mongol', 'jin');
    expect(decl.declared).toBe(true);
    expect(getRelation(decl.state, 'mongol', 'jin').status).toBe('war');
    expect(getRelation(decl.state, 'mongol', 'jin').value).toBe(-30);
    expect(decl.state.logs.some((l) => l.text.includes('正式宣戰'))).toBe(true);

    const again = applyAttackDeclaration(decl.state, 'mongol', 'jin');
    expect(again.declared).toBe(false);

    const allied = setRel(state, 'mongol', 'jin', { value: 50, status: 'allied' });
    expect(applyAttackDeclaration(allied, 'mongol', 'jin').declared).toBe(false);
    expect(getRelation(applyAttackDeclaration(allied, 'mongol', 'jin').state, 'mongol', 'jin').status).toBe('allied');
  });

  it('getMoveEncounter：同盟目標帶 blockedReason，中立目標不帶', () => {
    const state = mongolState();
    const executor = idleMongolAt(state, 'karakorum');
    const rec = recruitUnit(state, 'karakorum', 'scout', executor.id);
    expect(rec.ok).toBe(true);
    const attackerId = Object.values(rec.state.units).find(
      (u) => u.factionId === 'mongol' && u.type === 'scout',
    )!.id;
    const attacker = rec.state.units[attackerId];
    const enemy = {
      id: 'test_jin_scout',
      name: '金國巡邏隊',
      type: 'scout' as const,
      factionId: 'jin',
      homeCityId: 'zhongdu',
      col: attacker.col + 1,
      row: attacker.row,
      ap: 6,
      maxAp: 6,
      strength: 100,
    };
    const withEnemy = { ...rec.state, units: { ...rec.state.units, [enemy.id]: enemy } };
    const neutral = getMoveEncounter(withEnemy, attackerId, enemy.col, enemy.row);
    expect(neutral).not.toBeNull();
    expect(neutral!.blockedReason).toBeNull();
    expect(neutral!.targetFactionId).toBe('jin');

    const allied = setRel(withEnemy, 'mongol', 'jin', { value: 50, status: 'allied' });
    const blocked = getMoveEncounter(allied, attackerId, enemy.col, enemy.row);
    expect(blocked).not.toBeNull();
    expect(blocked!.blockedReason).toContain('同盟');
  });

  it('findBattleOpponents：同盟鄰接敵軍不列為開戰對象，中立者列出', () => {
    const state = mongolState();
    const executor = idleMongolAt(state, 'karakorum');
    const rec = recruitUnit(state, 'karakorum', 'scout', executor.id);
    const attackerId = Object.values(rec.state.units).find(
      (u) => u.factionId === 'mongol' && u.type === 'scout',
    )!.id;
    const attacker = rec.state.units[attackerId];
    const enemy = {
      id: 'test_jin_scout',
      name: '金國巡邏隊',
      type: 'scout' as const,
      factionId: 'jin',
      homeCityId: 'zhongdu',
      col: attacker.col + 1,
      row: attacker.row,
      ap: 6,
      maxAp: 6,
      strength: 100,
    };
    const withEnemy = { ...rec.state, units: { ...rec.state.units, [enemy.id]: enemy } };
    expect(findBattleOpponents(withEnemy, attackerId).map((u) => u.id)).toEqual(['test_jin_scout']);
    const allied = setRel(withEnemy, 'mongol', 'jin', { value: 50, status: 'allied' });
    expect(findBattleOpponents(allied, attackerId)).toEqual([]);
  });
});

describe('AI 行軍外交守門 findNearestEnemyTarget', () => {
  function marchState() {
    const state = mongolState();
    const unit = {
      id: 'test_jin_unit',
      name: '金軍',
      type: 'scout' as const,
      factionId: 'jin',
      homeCityId: 'zhongdu',
      // 遠北荒原（230,8 附近數十格內無任何都市），避免最近敵城搶贏最近敵軍
      col: 230,
      row: 8,
      ap: 6,
      maxAp: 6,
      strength: 100,
    };
    const mongolUnit = {
      id: 'test_mongol_unit',
      name: '蒙古軍',
      type: 'scout' as const,
      factionId: 'mongol',
      homeCityId: 'karakorum',
      col: 231,
      row: 8,
      ap: 6,
      maxAp: 6,
      strength: 100,
    };
    const songUnit = {
      id: 'test_song_unit',
      name: '宋軍',
      type: 'scout' as const,
      factionId: 'song',
      homeCityId: 'linan',
      col: 233,
      row: 8,
      ap: 6,
      maxAp: 6,
      strength: 100,
    };
    // 西夏軍離宋軍 2 格（最近的可攻擊敵軍，供共同出兵焦點失效對照用）
    const xiaUnit = {
      id: 'test_xia_unit',
      name: '西夏軍',
      type: 'scout' as const,
      factionId: 'xia',
      homeCityId: 'xingqing',
      col: 235,
      row: 8,
      ap: 6,
      maxAp: 6,
      strength: 100,
    };
    return {
      state: {
        ...state,
        units: {
          ...state.units,
          [unit.id]: unit,
          [mongolUnit.id]: mongolUnit,
          [songUnit.id]: songUnit,
          [xiaUnit.id]: xiaUnit,
        },
      },
      unit,
    };
  }

  it('跳過同盟對象，改打較遠的中立對象', () => {
    const { state, unit } = marchState();
    const allied = setRel(state, 'jin', 'mongol', { value: 50, status: 'allied' });
    const target = findNearestEnemyTarget(allied, allied.units[unit.id]);
    expect(target?.kind).toBe('unit');
    if (target?.kind === 'unit') expect(target.unit.id).toBe('test_song_unit');
  });

  it('跳過停戰與附庸對象', () => {
    const { state, unit } = marchState();
    const truce = setRel(state, 'jin', 'mongol', {
      value: 10,
      status: 'truce',
      truceUntilTurn: state.turn + 8,
    });
    const t1 = findNearestEnemyTarget(truce, truce.units[unit.id]);
    expect(t1?.kind).toBe('unit');
    if (t1?.kind === 'unit') expect(t1.unit.id).toBe('test_song_unit');

    const vassal = setRel(state, 'jin', 'mongol', {
      value: 40,
      status: 'vassal',
      vassalOf: 'jin',
    });
    const t2 = findNearestEnemyTarget(vassal, vassal.units[unit.id]);
    expect(t2?.kind).toBe('unit');
    if (t2?.kind === 'unit') expect(t2.unit.id).toBe('test_song_unit');
  });

  it('共同出兵焦點：有 jointWarTarget 且交戰中時，優先以該目標為敵', () => {
    const { state } = marchState();
    // 金與宋同盟，蒙古請宋打金：宋軍的焦點為金（即使蒙古軍較近）
    let s = setRel(state, 'song', 'jin', { value: -30, status: 'war' });
    s = setRel(s, 'mongol', 'song', {
      value: 50,
      status: 'allied',
      jointWarTarget: 'jin',
    });
    const songUnit = s.units.test_song_unit;
    const target = findNearestEnemyTarget(s, songUnit);
    expect(target?.kind).toBe('unit');
    if (target?.kind === 'unit') expect(target.unit.id).toBe('test_jin_unit');
  });

  it('共同出兵焦點：盟友與目標停戰後焦點失效，恢復最近敵人', () => {
    const { state } = marchState();
    let s = setRel(state, 'song', 'jin', {
      value: 10,
      status: 'truce',
      truceUntilTurn: state.turn + 8,
    });
    s = setRel(s, 'mongol', 'song', {
      value: 50,
      status: 'allied',
      jointWarTarget: 'jin',
    });
    const songUnit = s.units.test_song_unit;
    const target = findNearestEnemyTarget(s, songUnit);
    // 焦點失效：蒙古軍是宋的盟友（不可打）、金軍停戰中（不可打），
    // 最近的可攻擊敵軍為 2 格外的西夏軍。
    expect(target?.kind).toBe('unit');
    if (target?.kind === 'unit') expect(target.unit.id).toBe('test_xia_unit');
  });
});

describe('AI 行軍整回合（endTurn）', () => {
  function aiEncounterState(allied: boolean) {
    const state = mongolState();
    const executor = idleMongolAt(state, 'karakorum');
    const rec = recruitUnit(state, 'karakorum', 'scout', executor.id);
    const mongolUnit = Object.values(rec.state.units).find(
      (u) => u.factionId === 'mongol' && u.type === 'scout',
    )!;
    const jinUnit = {
      id: 'test_jin_scout',
      name: '金國巡邏隊',
      type: 'scout' as const,
      factionId: 'jin',
      homeCityId: 'zhongdu',
      col: mongolUnit.col + 1,
      row: mongolUnit.row,
      ap: 6,
      maxAp: 6,
      strength: 100,
    };
    let s: GameState = {
      ...rec.state,
      units: { ...rec.state.units, [jinUnit.id]: jinUnit },
    };
    if (allied) {
      s = setRel(s, 'mongol', 'jin', { value: 50, status: 'allied' });
    }
    return s;
  }

  it('AI 鄰接中立玩家部隊：記待處理遭遇戰並自動宣戰', () => {
    const state = aiEncounterState(false);
    const next = endTurn(state);
    expect(next.pendingBattle).not.toBeNull();
    expect(next.pendingBattle!.attackerUnitId).toBe('test_jin_scout');
    expect(getRelation(next, 'mongol', 'jin').status).toBe('war');
    // Phase 3C-5 調整：自動宣戰 −30 之外，同一季末步驟 3g 金國還會對蒙古
    // 用一次策略（此局為離間郭寶玉，擲骰失敗、關係 −15），故合計 −45。
    // 本測試的核心（待處理遭遇戰、交戰狀態）不變，只改關係值期望。
    expect(getRelation(next, 'mongol', 'jin').value).toBeLessThanOrEqual(-30);
  }, 20000);

  it('AI 鄰接同盟玩家部隊：不記遭遇戰、不宣戰、關係維持同盟', () => {
    const state = aiEncounterState(true);
    const next = endTurn(state);
    expect(next.pendingBattle).toBeNull();
    expect(getRelation(next, 'mongol', 'jin').status).toBe('allied');
  }, 20000);
});
