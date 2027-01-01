import { describe, expect, it } from 'vitest';
import { migrateGameState } from '../../utils/storage';
import {
  AI_RUMOR_MIN_CITY_LOYALTY,
  decideAiDiplomacy,
  decideAiStrategy,
  findAiDiplomacyExecutor,
  findAiStrategyExecutor,
  getNearestFactions,
  runAiDiplomacy,
} from '../aiDiplomacy';
import {
  countFactionCities,
  createInitialGameState,
  DIPLOMACY_JOINT_WAR_STRONG_ALLY_BONUS,
  DIPLOMACY_JOINT_WAR_WEAK_ALLY_PENALTY,
  endTurn,
  getDiplomacyChanceBreakdown,
  getEffectiveGeneralStats,
  getFactionPower,
  getRelation,
  isGeneralBusy,
  performDiplomacy,
  recruitUnit,
  relationKey,
  resolveTruceProposal,
  type DiplomacyParams,
} from '../gameEngine';
import type { FactionRelation, GameState, General } from '../../types/game';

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
function setRel(state: GameState, a: string, b: string, rel: FactionRelation): GameState {
  return {
    ...state,
    relations: { ...(state.relations ?? {}), [relationKey(a, b)]: rel },
  };
}

/** 覆寫若干都市的所屬勢力（測試佈置用）。 */
function reassignCities(state: GameState, assignments: Record<string, string>): GameState {
  const cities = { ...state.cities };
  for (const [cityId, factionId] of Object.entries(assignments)) {
    if (cities[cityId]) cities[cityId] = { ...cities[cityId], factionId };
  }
  return { ...state, cities };
}

/** 覆寫某勢力的國庫金／糧（測試佈置用）。 */
function setTreasury(
  state: GameState,
  factionId: string,
  patch: { gold?: number; food?: number },
): GameState {
  const faction = state.factions[factionId];
  if (!faction) return state;
  return {
    ...state,
    factions: { ...state.factions, [factionId]: { ...faction, ...patch } },
  };
}

/** 覆寫某武將的忠誠（測試佈置用；直接寫值，不走 clamp）。 */
function setLoyalty(state: GameState, generalId: string, loyalty: number): GameState {
  const general = state.generals[generalId];
  if (!general) return state;
  return {
    ...state,
    generals: { ...state.generals, [generalId]: { ...general, loyalty } },
  };
}

/** 把某勢力全部現役武將的忠誠設為同一值（測試佈置用）。 */
function setAllLoyalty(state: GameState, factionId: string, loyalty: number): GameState {
  let next = state;
  for (const g of Object.values(state.generals)) {
    if (g.factionId === factionId && g.status === 'active') {
      next = setLoyalty(next, g.id, loyalty);
    }
  }
  return next;
}

/** 覆寫某勢力全部都市的民忠（測試佈置用）。 */
function setAllCityLoyalty(state: GameState, factionId: string, loyalty: number): GameState {
  const cities = { ...state.cities };
  for (const [id, city] of Object.entries(cities)) {
    if (city.factionId === factionId) cities[id] = { ...city, loyalty };
  }
  return { ...state, cities };
}

/** 把某勢力全部現役武將移駐到他國都市（測試佈置用：製造「無執行武將」）。 */
function moveAllGeneralsAbroad(state: GameState, factionId: string, cityId: string): GameState {
  const generals = { ...state.generals };
  for (const [id, g] of Object.entries(generals)) {
    if (g.factionId === factionId && g.status === 'active') {
      generals[id] = { ...g, cityId };
    }
  }
  return { ...state, generals };
}

function aiExecutor(state: GameState, factionId: string): General {
  const executor = findAiDiplomacyExecutor(state, factionId);
  expect(executor, `${factionId} 應有閒置執行武將`).not.toBeNull();
  return executor!;
}

function aiStrategyExecutor(state: GameState, factionId: string): General {
  const executor = findAiStrategyExecutor(state, factionId);
  expect(executor, `${factionId} 應有閒置策略執行武將`).not.toBeNull();
  return executor!;
}

/**
 * 窮舉 seedBase，找第一個讓 runAiDiplomacy 達到預期 predicate 的種子
 *（AI 外交擲骰由 seedBase＋回合＋勢力＋命令衍生，結果確定）。
 */
function findAiSeed(
  state: GameState,
  predicate: (result: ReturnType<typeof runAiDiplomacy>) => boolean,
): string {
  for (let i = 1; i <= 200; i++) {
    const seedBase = `probe-${i * 7919 + 7}`;
    const result = runAiDiplomacy(state, seedBase);
    if (predicate(result)) return seedBase;
  }
  throw new Error('200 個 seedBase 內找不到符合條件的 AI 行動結果');
}

describe('AI 局勢衡量', () => {
  it('鄰國＝都市最短距離最近的 3 個勢力（南宋移至長江以南後，金國前三鄰國為高麗／蒙古／西夏）', () => {
    const state = mongolState();
    const nearest = getNearestFactions(state, 'jin').map((n) => n.factionId);
    expect(nearest).toEqual(['goryeo', 'mongol', 'xia']);
  });

  it('戰力＝都市×100＋戰鬥部隊 strength（開局無戰鬥部隊時即為都市×100）', () => {
    const state = mongolState();
    expect(getFactionPower(state, 'jin')).toBe(300);
    expect(getFactionPower(state, 'khwarazm')).toBe(400);
    expect(getFactionPower(state, 'mongol')).toBe(200);
  });
});

describe('AI 外交決策：戰敗求和', () => {
  /** 金國 2 城對蒙古 3 城、交戰中：金國正在打輸。 */
  function losingJinState() {
    let state = reassignCities(mongolState(), { zhongdu: 'mongol' });
    state = setRel(state, 'mongol', 'jin', { value: -30, status: 'war' });
    return state;
  }

  it('打輸的 AI 優先議和（決策層）', () => {
    const state = losingJinState();
    const plan = decideAiDiplomacy(state, 'jin', aiExecutor(state, 'jin'));
    expect(plan).toEqual({ action: 'truce', targetFactionId: 'mongol' });
  });

  it('打輸的 AI 每季嘗試議和（執行層：記 lastDiplomacyTurn、編年史寫議和）', () => {
    const state = losingJinState();
    const res = runAiDiplomacy(state, 'fixed-seed');
    const rel = getRelation(res.state, 'jin', 'mongol');
    expect(rel.lastDiplomacyTurn).toBe(state.turn);
    expect(res.state.logs.some((l) => l.text.includes('議和'))).toBe(true);
  });

  it('打輸的 AI 提出議和後，玩家同意即改停戰 8 季', () => {
    const state = losingJinState();
    const res = runAiDiplomacy(state, 'fixed-seed');
    expect(getRelation(res.state, 'jin', 'mongol').status).toBe('war');
    const proposal = res.state.pendingTruceProposals?.[0];
    expect(proposal).toBeDefined();
    expect(proposal!.proposerFactionId).toBe('jin');
    const accepted = resolveTruceProposal(res.state, proposal!.id, true);
    expect(accepted.ok).toBe(true);
    const rel = getRelation(accepted.state, 'jin', 'mongol');
    expect(rel.status).toBe('truce');
    expect(rel.truceUntilTurn).toBe(state.turn + 8 * 6);
  });

  it('實力相當或更強的 AI 不求和（決策層：改勸降玩家，而非議和）', () => {
    // 金國 4 城對蒙古 2 城：金國不輸，且蒙古 2 城符合勸降條件。
    let state = reassignCities(mongolState(), { xingqing: 'jin' });
    state = setRel(state, 'mongol', 'jin', { value: -30, status: 'war' });
    state = { ...state, playerDeclaredWars: { jin: state.turn } };
    const plan = decideAiDiplomacy(state, 'jin', aiExecutor(state, 'jin'));
    expect(plan?.action).not.toBe('truce');
    // 金國 4 城對蒙古 2 城：改勸降都市最少的弱小勢力（西夏僅剩敦煌 1 城）。
    expect(plan).toEqual({ action: 'vassal', targetFactionId: 'xia' });
  });
});

describe('AI 外交決策：弱鄰宣戰', () => {
  /** 金國 5 城、宋國 2 城、關係 -30、金國國庫 250（勸降須 300＋200 保留金，故跳過勸降）。 */
  function weakNeighborState() {
    let state = reassignCities(mongolState(), {
      xingqing: 'jin',
      dunhuang: 'jin',
      chengdu: 'mongol',
    });
    state = setRel(state, 'jin', 'song', { value: -30, status: 'neutral' });
    state = setTreasury(state, 'jin', { gold: 250 });
    return state;
  }

  it('弱小中立鄰國且關係差時宣戰（決策層）', () => {
    const state = weakNeighborState();
    const plan = decideAiDiplomacy(state, 'jin', aiExecutor(state, 'jin'));
    expect(plan).toEqual({ action: 'declare_war', targetFactionId: 'song' });
  });

  it('弱鄰宣戰執行後關係改交戰、編年史寫宣戰', () => {
    const state = weakNeighborState();
    const res = runAiDiplomacy(state, 'fixed-seed');
    expect(getRelation(res.state, 'jin', 'song').status).toBe('war');
    expect(res.state.logs.some((l) => l.text.includes('宣戰'))).toBe(true);
  });

  it('關係不夠差時不宣戰（關係 -10 的弱鄰不打）', () => {
    const state = setRel(weakNeighborState(), 'jin', 'song', {
      value: -10,
      status: 'neutral',
    });
    const plan = decideAiDiplomacy(state, 'jin', aiExecutor(state, 'jin'));
    expect(plan?.action).not.toBe('declare_war');
  });
});

describe('AI 外交決策：親善／結盟／貿易／勸降', () => {
  it('親善強鄰：強鄰關係低時送禮（決策層：金國送禮給高麗）', () => {
    let state = mongolState();
    state = setRel(state, 'jin', 'goryeo', { value: -5, status: 'neutral' });
    state = setRel(state, 'jin', 'mongol', { value: 50, status: 'neutral' });
    state = setRel(state, 'jin', 'xia', { value: 50, status: 'neutral' });
    const plan = decideAiDiplomacy(state, 'jin', aiExecutor(state, 'jin'));
    expect(plan).toEqual({ action: 'gift', targetFactionId: 'goryeo' });
  });

  it('親善贈禮執行後關係 +15', () => {
    let state = mongolState();
    state = setRel(state, 'jin', 'goryeo', { value: -5, status: 'neutral' });
    state = setRel(state, 'jin', 'mongol', { value: 50, status: 'neutral' });
    state = setRel(state, 'jin', 'xia', { value: 50, status: 'neutral' });
    const res = runAiDiplomacy(state, 'fixed-seed');
    expect(getRelation(res.state, 'jin', 'goryeo').value).toBe(10);
  });

  it('結盟抗敵：與共同敵人的另一方關係夠好時結盟（金國與宋國結盟抗蒙）', () => {
    let state = mongolState();
    state = setRel(state, 'mongol', 'jin', { value: -30, status: 'war' });
    state = setRel(state, 'mongol', 'song', { value: -30, status: 'war' });
    state = setRel(state, 'jin', 'song', { value: 50, status: 'neutral' });
    const plan = decideAiDiplomacy(state, 'jin', aiExecutor(state, 'jin'));
    expect(plan).toEqual({ action: 'ally', targetFactionId: 'song' });
  });

  it('請求共同出兵：已有盟友尚未參戰時請其出兵（金國請宋國打蒙古）', () => {
    let state = mongolState();
    state = setRel(state, 'mongol', 'jin', { value: -30, status: 'war' });
    state = setRel(state, 'jin', 'song', { value: 50, status: 'allied' });
    const plan = decideAiDiplomacy(state, 'jin', aiExecutor(state, 'jin'));
    expect(plan).toEqual({
      action: 'joint_war',
      targetFactionId: 'song',
      jointWarTargetId: 'mongol',
    });
  });

  it('貿易協定：與中立富裕勢力簽貿易（西夏與最富的宋國簽貿易）', () => {
    let state = mongolState();
    state = setRel(state, 'xia', 'mongol', { value: 15, status: 'neutral' });
    state = setRel(state, 'xia', 'jin', { value: 15, status: 'neutral' });
    state = setRel(state, 'xia', 'song', { value: 15, status: 'neutral' });
    const plan = decideAiDiplomacy(state, 'xia', aiExecutor(state, 'xia'));
    expect(plan).toEqual({ action: 'trade', targetFactionId: 'song' });
  });

  it('勸降附庸：對 ≤2 城且我方 ≥2 倍的弱小勢力勸降（花剌子模勸降最近的邊疆聯盟）', () => {
    const state = mongolState();
    const plan = decideAiDiplomacy(state, 'khwarazm', aiExecutor(state, 'khwarazm'));
    // 2 城候選中邊疆聯盟最近（都市最短距離 10，次為東歐 17、德里 18）。
    expect(plan).toEqual({ action: 'vassal', targetFactionId: 'frontier' });
  });

  it('勸降成功時對方改附庸、關係 +40', () => {
    // 先把花剌子模—邊疆聯盟關係拉到 50：否則邊疆聯盟會先送禮給花剌子模，
    // 同一對象本季外交已用過，花剌子模的勸降會被每季限制擋下。
    let state = setRel(mongolState(), 'khwarazm', 'frontier', {
      value: 50,
      status: 'neutral',
    });
    const seedBase = findAiSeed(
      state,
      (r) => getRelation(r.state, 'khwarazm', 'frontier').status === 'vassal',
    );
    const res = runAiDiplomacy(state, seedBase);
    const rel = getRelation(res.state, 'khwarazm', 'frontier');
    expect(rel.status).toBe('vassal');
    expect(rel.vassalOf).toBe('khwarazm');
    expect(rel.value).toBe(90);
  });
});

describe('AI 策略決策', () => {
  /** 金國與蒙古交戰；蒙古武將忠誠全設 95（無離間目標）、糧 500（不燒糧）、都市民忠 75。 */
  function warNoDiscordState() {
    let state = setRel(mongolState(), 'mongol', 'jin', { value: -30, status: 'war' });
    state = setAllLoyalty(state, 'mongol', 95);
    state = setTreasury(state, 'mongol', { food: 500 });
    state = setAllCityLoyalty(state, 'mongol', 75);
    return state;
  }

  it('離間計只挑忠誠 <90 的非豁免目標（決策層）', () => {
    let state = setRel(mongolState(), 'mongol', 'jin', { value: -30, status: 'war' });
    state = setAllLoyalty(state, 'mongol', 95);
    const target = Object.values(state.generals).find(
      (g) => g.factionId === 'mongol' && g.status === 'active' && g.role === 'general',
    )!;
    state = setLoyalty(state, target.id, 70);
    const plan = decideAiStrategy(state, 'jin', aiStrategyExecutor(state, 'jin'));
    expect(plan?.action).toBe('sow_discord');
    expect(plan?.targetFactionId).toBe('mongol');
    expect(plan?.targetGeneralId).toBe(target.id);
  });

  it('離間不挑君主／一門（忠誠 70 的一門在場，仍挑忠誠 80 的一般武將）', () => {
    let state = setRel(mongolState(), 'mongol', 'jin', { value: -30, status: 'war' });
    state = setAllLoyalty(state, 'mongol', 95);
    const royal = Object.values(state.generals).find(
      (g) => g.factionId === 'mongol' && g.status === 'active' && g.role === 'royal',
    )!;
    const normal = Object.values(state.generals).find(
      (g) => g.factionId === 'mongol' && g.status === 'active' && g.role === 'general',
    )!;
    state = setLoyalty(state, royal.id, 70);
    state = setLoyalty(state, normal.id, 80);
    const plan = decideAiStrategy(state, 'jin', aiStrategyExecutor(state, 'jin'));
    expect(plan?.action).toBe('sow_discord');
    expect(plan?.targetGeneralId).toBe(normal.id);
    expect(plan?.targetGeneralId).not.toBe(royal.id);
  });

  it('離間成功時目標忠誠 -15、關係 -10（執行層）', () => {
    let state = setRel(mongolState(), 'mongol', 'jin', { value: -30, status: 'war' });
    state = setAllLoyalty(state, 'mongol', 95);
    const target = Object.values(state.generals).find(
      (g) => g.factionId === 'mongol' && g.status === 'active' && g.role === 'general',
    )!;
    state = setLoyalty(state, target.id, 70);
    const seedBase = findAiSeed(
      state,
      (r) => (r.state.generals[target.id]?.loyalty ?? 70) < 70,
    );
    const res = runAiDiplomacy(state, seedBase);
    expect(res.state.generals[target.id]?.loyalty).toBe(55);
    expect(getRelation(res.state, 'jin', 'mongol').value).toBe(-40);
  });

  it('燒糧奇襲：無離間目標且對方糧多時燒糧', () => {
    const state = warNoDiscordState();
    const plan = decideAiStrategy(state, 'jin', aiStrategyExecutor(state, 'jin'));
    // 蒙古糧 500 < 800 不燒糧，改散播流言（都市民忠 75 ≥ 60）
    expect(plan?.action).toBe('rumor');
    expect(plan?.targetFactionId).toBe('mongol');
  });

  it('燒糧奇襲：對方糧 ≥800 時優先燒糧', () => {
    let state = warNoDiscordState();
    state = setTreasury(state, 'mongol', { food: 1300 });
    const plan = decideAiStrategy(state, 'jin', aiStrategyExecutor(state, 'jin'));
    expect(plan?.action).toBe('burn_food');
    expect(plan?.targetFactionId).toBe('mongol');
    expect(plan?.targetCityId).toBeDefined();
  });

  it('散播流言：挑民忠最低的敵方都市', () => {
    const state = warNoDiscordState();
    const plan = decideAiStrategy(state, 'jin', aiStrategyExecutor(state, 'jin'));
    expect(plan?.action).toBe('rumor');
    const cities = Object.values(state.cities).filter((c) => c.factionId === 'mongol');
    const lowest = [...cities].sort((a, b) => a.loyalty - b.loyalty)[0];
    expect(plan?.targetCityId).toBe(lowest.id);
    expect(lowest.loyalty).toBeGreaterThanOrEqual(AI_RUMOR_MIN_CITY_LOYALTY);
  });

  it('密探偵察：無離間目標、糧不多、都市民忠皆 <60 時改派密探', () => {
    let state = warNoDiscordState();
    state = setAllCityLoyalty(state, 'mongol', 50);
    const plan = decideAiStrategy(state, 'jin', aiStrategyExecutor(state, 'jin'));
    expect(plan).toEqual({ action: 'spy', targetFactionId: 'mongol' });
  });

  it('AI 策略只用低成本四項（離間／燒糧／流言／密探），不用暗殺等高風險命令', () => {
    const state = warNoDiscordState();
    const plan = decideAiStrategy(state, 'jin', aiStrategyExecutor(state, 'jin'));
    expect(['spy', 'rumor', 'sow_discord', 'burn_food']).toContain(plan?.action);
  });

  it('每季上限：同一對象本季已用過策略時不再決策', () => {
    const state = warNoDiscordState();
    const blocked = setRel(state, 'jin', 'mongol', {
      value: -30,
      status: 'war',
      lastStrategyTurn: state.turn,
    });
    const plan = decideAiStrategy(blocked, 'jin', aiStrategyExecutor(blocked, 'jin'));
    expect(plan).toBeNull();
  });

  it('每季上限：同一對象本季已用過外交時不再決策', () => {
    let state = reassignCities(mongolState(), { zhongdu: 'mongol' });
    state = setRel(state, 'mongol', 'jin', {
      value: -30,
      status: 'war',
      lastDiplomacyTurn: state.turn,
    });
    // 堵住其他外交選項：鄰國關係皆 ≥10（不送禮）、他國國庫皆 <1000（不貿易）、
    // 無共同敵人（不結盟）、金國無盟友（不請出兵）。
    state = setRel(state, 'jin', 'song', { value: 50, status: 'neutral' });
    state = setRel(state, 'jin', 'goryeo', { value: 50, status: 'neutral' });
    state = setRel(state, 'jin', 'xia', { value: 50, status: 'neutral' });
    state = setRel(state, 'jin', 'mongol', {
      value: -30,
      status: 'war',
      lastDiplomacyTurn: state.turn,
    });
    for (const fid of Object.keys(state.factions)) {
      if (fid !== 'jin') state = setTreasury(state, fid, { gold: 500 });
    }
    const plan = decideAiDiplomacy(state, 'jin', aiExecutor(state, 'jin'));
    expect(plan).toBeNull();
  });
});

describe('AI 執行武將與資金守門', () => {
  it('沒有合適執行武將時該季跳過（金國武將全駐他國，不行動、不扣錢）', () => {
    const state = moveAllGeneralsAbroad(mongolState(), 'jin', 'linan');
    expect(findAiDiplomacyExecutor(state, 'jin')).toBeNull();
    expect(findAiStrategyExecutor(state, 'jin')).toBeNull();
    const res = runAiDiplomacy(state, 'fixed-seed');
    expect(res.state.factions['jin']?.gold).toBe(state.factions['jin']?.gold);
    expect(
      res.state.logs.some((l) => l.text.startsWith('「金國」')),
    ).toBe(false);
  });

  it('金不夠時跳過（金國國庫 0：外交與策略皆無決策）', () => {
    let state = reassignCities(mongolState(), { zhongdu: 'mongol' });
    state = setRel(state, 'mongol', 'jin', { value: -30, status: 'war' });
    state = setTreasury(state, 'jin', { gold: 0 });
    expect(decideAiDiplomacy(state, 'jin', aiExecutor(state, 'jin'))).toBeNull();
    expect(decideAiStrategy(state, 'jin', aiStrategyExecutor(state, 'jin'))).toBeNull();
    const res = runAiDiplomacy(state, 'fixed-seed');
    expect(res.state.factions['jin']?.gold).toBe(0);
  });

  it('每季每 AI 勢力至多 1 次外交＋1 次策略（執行層：數編年史行動行數）', () => {
    const state = mongolState();
    const res = runAiDiplomacy(state, 'fixed-seed');
    // 外交／策略編年史皆以「「某國」」開頭（行動方）；數每個 AI 勢力
    // 的行動行數，外交與策略各至多 1 行。
    const diplomacyMarks = ['親善贈禮', '締結同盟', '議和', '貿易協定', '勸降', '聯姻', '共同出兵', '宣戰'];
    const strategyMarks = ['密探偵察', '散播流言', '離間', '燒燬', '反間'];
    for (const faction of Object.values(state.factions)) {
      if (faction.id === state.playerFactionId) continue;
      const actorLines = res.state.logs.filter((l) =>
        l.text.startsWith(`「${faction.name}」`),
      );
      const dipCount = actorLines.filter((l) =>
        diplomacyMarks.some((m) => l.text.includes(m)),
      ).length;
      const stratCount = actorLines.filter((l) =>
        strategyMarks.some((m) => l.text.includes(m)),
      ).length;
      expect(dipCount).toBeLessThanOrEqual(1);
      expect(stratCount).toBeLessThanOrEqual(1);
    }
  });
});

describe('共同出兵請求：AI 依關係與實力決定接受', () => {
  function jointWarSetup() {
    let state = setRel(mongolState(), 'mongol', 'jin', { value: -30, status: 'war' });
    state = setRel(state, 'mongol', 'song', { value: 50, status: 'allied' });
    return state;
  }

  it('實力加成三檔：盟友 ≥ 目標 +15%、盟友 < 目標×0.8 為 -20%、中間為 0', () => {
    const state = jointWarSetup();
    const executor = idleMongolAt(state, 'karakorum');
    // 宋 300 vs 金 300：盟友不弱於目標 → +15
    const strong = getDiplomacyChanceBreakdown(state, 'joint_war', 'song', executor.id, 'jin');
    expect(strong.strengthBonus).toBe(DIPLOMACY_JOINT_WAR_STRONG_ALLY_BONUS);
    // 金 5 城（500）vs 宋 300：300 < 400 → -20
    const weakState = reassignCities(state, { xingqing: 'jin', dunhuang: 'jin' });
    const weak = getDiplomacyChanceBreakdown(weakState, 'joint_war', 'song', executor.id, 'jin');
    expect(weak.strengthBonus).toBe(DIPLOMACY_JOINT_WAR_WEAK_ALLY_PENALTY);
    // 金 5 城（500）vs 宋 300＋輕騎 1 支（帶隊武將身分加成後戰力 400–499 之間）→ 0
    let middleState = weakState;
    const songGeneral = Object.values(middleState.generals).find(
      (g) =>
        g.status === 'active' &&
        g.factionId === 'song' &&
        g.cityId === 'linan' &&
        !isGeneralBusy(middleState, g.id),
    )!;
    const rec = recruitUnit(middleState, 'linan', 'scout', songGeneral.id);
    expect(rec.ok).toBe(true);
    middleState = rec.state;
    const songPower = getFactionPower(middleState, 'song');
    expect(songPower).toBeGreaterThanOrEqual(400);
    expect(songPower).toBeLessThan(500);
    const middle = getDiplomacyChanceBreakdown(
      middleState,
      'joint_war',
      'song',
      executor.id,
      'jin',
    );
    expect(middle.strengthBonus).toBe(0);
  });

  it('成功率明細含實力加成（強盟友：50＋5＋政治×0.3%＋15%）', () => {
    const state = jointWarSetup();
    const executor = idleMongolAt(state, 'karakorum');
    const politics = getEffectiveGeneralStats(state, executor).politics;
    const bd = getDiplomacyChanceBreakdown(state, 'joint_war', 'song', executor.id, 'jin');
    expect(bd.base).toBe(50);
    expect(bd.relationBonus).toBe(5);
    expect(bd.politicsBonus).toBeCloseTo(politics * 0.3, 6);
    expect(bd.strengthBonus).toBe(15);
    expect(bd.total).toBe(Math.min(90, 50 + 5 + politics * 0.3 + 15));
  });

  it('接受：盟友對目標宣戰、關係上記 jointWarTarget', () => {
    const state = jointWarSetup();
    const executor = idleMongolAt(state, 'karakorum');
    const params: Omit<DiplomacyParams, 'seed'> = {
      action: 'joint_war',
      targetFactionId: 'song',
      jointWarTargetId: 'jin',
      executorGeneralId: executor.id,
    };
    let seed = -1;
    for (let i = 1; i <= 2000; i++) {
      const s = i * 7919 + 7;
      const res = performDiplomacy(state, { ...params, seed: s });
      if (res.ok && res.success) {
        seed = s;
        break;
      }
    }
    expect(seed).toBeGreaterThan(0);
    const res = performDiplomacy(state, { ...params, seed });
    expect(res.ok).toBe(true);
    expect(res.success).toBe(true);
    expect(getRelation(res.state, 'song', 'jin').status).toBe('war');
    expect(getRelation(res.state, 'mongol', 'song').jointWarTarget).toBe('jin');
  });

  it('拒絕：盟友不宣戰、與盟友關係 -10', () => {
    const state = jointWarSetup();
    const executor = idleMongolAt(state, 'karakorum');
    const params: Omit<DiplomacyParams, 'seed'> = {
      action: 'joint_war',
      targetFactionId: 'song',
      jointWarTargetId: 'jin',
      executorGeneralId: executor.id,
    };
    let seed = -1;
    for (let i = 1; i <= 2000; i++) {
      const s = i * 7919 + 7;
      const res = performDiplomacy(state, { ...params, seed: s });
      if (res.ok && !res.success) {
        seed = s;
        break;
      }
    }
    expect(seed).toBeGreaterThan(0);
    const res = performDiplomacy(state, { ...params, seed });
    expect(res.ok).toBe(true);
    expect(res.success).toBe(false);
    expect(getRelation(res.state, 'song', 'jin').status).toBe('neutral');
    expect(getRelation(res.state, 'mongol', 'song').value).toBe(40);
  });
});

describe('AI 回應玩家宣戰（endTurn 整合）', () => {
  it('弱者求和：玩家宣戰後，弱勢 AI 下季議和（玩家宣戰有紀錄）', () => {
    // 金國 2 城對蒙古 3 城：玩家宣戰後，金國下季（第 2 次 endTurn）議和。
    let state = reassignCities(mongolState(), { zhongdu: 'mongol' });
    const executor = idleMongolAt(state, 'karakorum');
    const decl = performDiplomacy(state, {
      action: 'declare_war',
      targetFactionId: 'jin',
      executorGeneralId: executor.id,
    });
    expect(decl.ok).toBe(true);
    expect(decl.state.playerDeclaredWars?.['jin']).toBe(1);
    expect(getRelation(decl.state, 'mongol', 'jin').status).toBe('war');
    let cur = decl.state;
    // 第 1 季（回合 1→7）AI 無法回應（該對象本季已用過外交），關係仍為交戰。
    for (let i = 0; i < 6; i++) {
      cur = endTurn(cur);
      expect(getRelation(cur, 'mongol', 'jin').status).toBe('war');
    }
    expect(cur.turn).toBe(7);
    // 執行第 2 季首回合（turn 7，4 月上旬）結算：AI 進行外交並提出議和。
    const afterNextSeason = endTurn(cur);
    expect(afterNextSeason.turn).toBe(8);
    expect(getRelation(afterNextSeason, 'jin', 'mongol').lastDiplomacyTurn).toBe(7);
    expect(afterNextSeason.logs.some((l) => l.text.includes('議和'))).toBe(true);
  }, 20000);

  it('強者不求和：玩家宣戰後，強勢 AI 兩季內不議和', () => {
    // 金國 4 城對蒙古 2 城：金國不輸，不議和。
    let state = reassignCities(mongolState(), { xingqing: 'jin' });
    const executor = idleMongolAt(state, 'karakorum');
    const decl = performDiplomacy(state, {
      action: 'declare_war',
      targetFactionId: 'jin',
      executorGeneralId: executor.id,
    });
    expect(decl.ok).toBe(true);
    const afterSecond = endTurn(endTurn(decl.state));
    expect(afterSecond.turn).toBe(3);
    expect(getRelation(afterSecond, 'jin', 'mongol').status).not.toBe('truce');
    expect(
      afterSecond.logs.some((l) => l.text.includes('議和') && l.text.includes('金國')),
    ).toBe(false);
  }, 20000);
});

describe('AI 外交可見性：編年史與玩家提示', () => {
  it('對玩家宣戰時記入 alerts（toast 用）', () => {
    let state = reassignCities(mongolState(), {
      xingqing: 'jin',
      dunhuang: 'jin',
      kerulen: 'jin',
    });
    state = setRel(state, 'jin', 'mongol', { value: -30, status: 'neutral' });
    state = setTreasury(state, 'jin', { gold: 250 });
    const res = runAiDiplomacy(state, 'fixed-seed');
    expect(getRelation(res.state, 'jin', 'mongol').status).toBe('war');
    expect(res.alerts.length).toBeGreaterThanOrEqual(1);
    expect(res.alerts.some((a) => a.includes('宣戰') && a.includes('蒙古'))).toBe(true);
  });

  it('對玩家提出議和時記入 pendingTruceProposals 與 alerts，等待玩家裁決', () => {
    let state = reassignCities(mongolState(), { zhongdu: 'mongol' });
    state = setRel(state, 'mongol', 'jin', { value: -30, status: 'war' });
    const res = runAiDiplomacy(state, 'fixed-seed');
    expect(getRelation(res.state, 'jin', 'mongol').status).toBe('war');
    expect((res.state.pendingTruceProposals ?? []).length).toBeGreaterThanOrEqual(1);
    const proposal = res.state.pendingTruceProposals![0];
    expect(proposal.proposerFactionId).toBe('jin');
    expect(res.alerts.some((a) => a.includes('議和') && a.includes('蒙古'))).toBe(true);
  });

  it('對玩家用謀略成功時記入 alerts（離間成功）', () => {
    let state = setRel(mongolState(), 'mongol', 'jin', { value: -30, status: 'war' });
    state = setAllLoyalty(state, 'mongol', 95);
    const target = Object.values(state.generals).find(
      (g) => g.factionId === 'mongol' && g.status === 'active' && g.role === 'general',
    )!;
    state = setLoyalty(state, target.id, 70);
    const seedBase = findAiSeed(
      state,
      (r) => (r.state.generals[target.id]?.loyalty ?? 70) < 70,
    );
    const res = runAiDiplomacy(state, seedBase);
    expect(res.alerts.some((a) => a.includes('離間') && a.includes(target.name))).toBe(true);
  });

  it('AI 彼此的外交不進 alerts（不打擾玩家）', () => {
    const state = mongolState();
    const res = runAiDiplomacy(state, 'fixed-seed');
    for (const alert of res.alerts) {
      expect(alert.includes('蒙古')).toBe(true);
    }
  });
});

describe('endTurn 整合與舊存檔遷移', () => {
  it('開局跑一季 endTurn 不報錯：AI 外交／策略寫入編年史，alerts 為陣列', () => {
    const state = mongolState();
    const next = endTurn(state);
    expect(next.turn).toBe(2);
    expect(Array.isArray(next.aiDiplomacyAlerts)).toBe(true);
    expect(
      next.logs.some((l) => /親善贈禮|貿易協定|議和|宣戰|密探|流言|離間|燒糧/.test(l.text)),
    ).toBe(true);
  }, 20000);

  it('舊存檔遷移：aiDiplomacyAlerts 一律清空、playerDeclaredWars 保留', () => {
    const state = mongolState();
    const withAlerts = {
      ...state,
      aiDiplomacyAlerts: ['舊提示'],
      playerDeclaredWars: { jin: 3 },
    };
    const migrated = migrateGameState(withAlerts);
    expect(migrated.aiDiplomacyAlerts).toEqual([]);
    expect(migrated.playerDeclaredWars).toEqual({ jin: 3 });

    const legacy = { ...state, aiDiplomacyAlerts: undefined, playerDeclaredWars: undefined };
    const migrated2 = migrateGameState(legacy as unknown as GameState);
    expect(migrated2.aiDiplomacyAlerts).toEqual([]);
    expect(migrated2.playerDeclaredWars).toEqual({});
  });

  it('都市數為 0 的勢力不參與 AI 外交（不報錯）', () => {
    const state = reassignCities(mongolState(), {
      xingqing: 'jin',
      dunhuang: 'jin',
    });
    expect(countFactionCities(state, 'xia')).toBe(0);
    const res = runAiDiplomacy(state, 'fixed-seed');
    expect(res.state.factions['xia']).toBeDefined();
  });
});
