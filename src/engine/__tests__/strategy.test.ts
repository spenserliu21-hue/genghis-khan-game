/**
 * Phase 3C-2 — 策略命令 10 項（引擎＋UI 邏輯層）。
 *
 * 覆蓋：基準公式四項拆解（智謀差／特技加成／忠誠防禦／上下限 10%／92%、
 * 敵方智謀三種來源、斡耳朵 -20%、暗殺 -15%、反間防禦 -10%）、10 項命令
 * 各 1 成功＋1 失敗（或拒絕）、每季限制（與外交獨立計數）、斡耳朵對
 * 離間／反間的減免、內應開門的城門 200 初始值與用掉後清除、切斷商路
 * 進商隊結算（-50% 差值驗證，與貿易 +15% 相乘）、暗殺君主拒絕與死亡
 * 後季末解散、反間計的 4 季防禦加成、關係下限 -100、同盟／停戰／附庸
 * 目標拒絕、策略永不自動宣戰。
 *
 * 種子說明（沿用外交測試的作法）：seededRandom 為 LCG，連續小種子的首擲
 * 會聚集在同一區間，故以 i*7919+7 展開種子空間找成功／失敗種子。
 */
import { describe, expect, it } from 'vitest';
import {
  calculateStrategyChance,
  countFactionCities,
  createInitialGameState,
  disbandLeaderlessUnits,
  endTurn,
  findIdleGeneralsAtCity,
  getRelation,
  getEffectiveGeneralStats,
  getSabotageTurnsLeft,
  getSiegeGateHp,
  getStrategyChanceBreakdown,
  getStrategyEnemyIntellect,
  getTradeBlockMultiplier,
  hasActiveCounterIntel,
  hasActiveTradeBlock,
  isGeneralBusy,
  performDiplomacy,
  performStrategy,
  recruitUnit,
  relationKey,
  STRATEGY_COUNTER_INTEL_TURNS,
  STRATEGY_SABOTAGE_TURNS,
  STRATEGY_TRADE_BLOCK_TURNS,
  type StrategyParams,
} from '../gameEngine';
import type { City, FactionRelation, GameState, General, Unit } from '../../types/game';
import { createBattleSession } from '../tacticalBattleSession';
import { consumeCitySabotage } from '../gameEngine';
import { getNeighbors } from '../../utils/hex';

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

/** 直接改寫一對關係（測試佈置用，不走外交／策略命令）。 */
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

/** 覆寫一位武將的欄位（測試佈置用）。 */
function patchGeneral(state: GameState, id: string, patch: Partial<General>): GameState {
  const g = state.generals[id];
  if (!g) throw new Error(`找不到武將 ${id}`);
  return { ...state, generals: { ...state.generals, [id]: { ...g, ...patch } } };
}

/** 覆寫一座都市的欄位（測試佈置用）。 */
function patchCity(state: GameState, id: string, patch: Partial<City>): GameState {
  const c = state.cities[id];
  if (!c) throw new Error(`找不到都市 ${id}`);
  return { ...state, cities: { ...state.cities, [id]: { ...c, ...patch } } };
}

function jinCity(state: GameState): City {
  return Object.values(state.cities).find((c) => c.factionId === 'jin')!;
}

function jinGeneral(state: GameState): General {
  return Object.values(state.generals).find(
    (g) => g.factionId === 'jin' && g.status === 'active' && !g.isRuler,
  )!;
}

function jinRuler(state: GameState): General {
  return Object.values(state.generals).find(
    (g) => g.factionId === 'jin' && g.isRuler,
  )!;
}

/** 在既定狀態上窮舉種子，找第一個成功／失敗的擲骰（種子 RNG，結果確定）。 */
function findSeed(
  state: GameState,
  params: Omit<StrategyParams, 'seed'>,
  wantSuccess: boolean,
): number {
  for (let i = 1; i <= 2000; i++) {
    const seed = i * 7919 + 7;
    const res = performStrategy(state, { ...params, seed });
    if (res.ok && res.success === wantSuccess) return seed;
  }
  throw new Error(`找不到 success=${wantSuccess} 的種子（${params.action}）`);
}

function baseParams(
  state: GameState,
  action: StrategyParams['action'],
  extra: Partial<StrategyParams> = {},
): Omit<StrategyParams, 'seed'> {
  const executor = idleMongolAt(state, 'karakorum');
  return {
    action,
    targetFactionId: 'jin',
    executorGeneralId: executor.id,
    ...extra,
  };
}

/** 在該勢力首城招募一支輕騎巡邏隊（須指派武將，沿用 mapEncounter 測試作法）。 */
function recruitCombatUnit(
  state: GameState,
  factionId: string,
): { state: GameState; unit: Unit } {
  const city = Object.values(state.cities).find((c) => c.factionId === factionId)!;
  const idle = findIdleGeneralsAtCity(state, city.id);
  const res = recruitUnit(state, city.id, 'scout', idle[0]?.id);
  if (!res.ok) throw new Error(`recruit combat unit failed: ${res.error}`);
  const unit = Object.values(res.state.units).find(
    (u) => u.factionId === factionId && u.type === 'scout' && u.generalId === idle[0]?.id,
  )!;
  return { state: res.state, unit };
}

/** 南宋都市攻城狀態：守軍站在城格上，蒙古攻方在其鄰格（沿用 mapEncounter 測試作法）。 */
function siegeWorldState(): {
  state: GameState;
  attacker: Unit;
  defender: Unit;
  city: City;
} {
  let state = createInitialGameState('mongol', 'style_a', { lifespanMode: 'immortal' });
  const city = Object.values(state.cities).find((c) => c.factionId === 'song')!;
  const recruitedAttacker = recruitCombatUnit(state, 'mongol');
  state = recruitedAttacker.state;
  const recruitedDefender = recruitCombatUnit(state, 'song');
  state = recruitedDefender.state;
  const attacker = recruitedAttacker.unit;
  const defender = recruitedDefender.unit;
  const spot = getNeighbors(city.col, city.row, state.mapCols, state.mapRows)[0];
  const patched: GameState = {
    ...state,
    units: {
      ...state.units,
      [attacker.id]: { ...attacker, col: spot.col, row: spot.row },
      [defender.id]: { ...defender, col: city.col, row: city.row },
    },
  };
  return {
    state: patched,
    attacker: patched.units[attacker.id],
    defender: patched.units[defender.id],
    city,
  };
}

describe('策略成功率基準公式', () => {
  it('智謀相等、無特技、無忠誠防禦時為基準 20%', () => {
    let state = mongolState();
    const executor = idleMongolAt(state, 'karakorum');
    const target = jinGeneral(state);
    state = patchGeneral(state, executor.id, { intellect: 70, traits: [] });
    state = patchGeneral(state, target.id, { intellect: 70, loyalty: 50 });
    const bd = getStrategyChanceBreakdown(state, 'sow_discord', 'jin', executor.id, undefined, target.id);
    expect(bd.base).toBe(20);
    expect(bd.myIntellect).toBe(70);
    expect(bd.enemyIntellect).toBe(70);
    expect(bd.intellectBonus).toBe(0);
    expect(bd.traitBonus).toBe(0);
    expect(bd.loyaltyDefense).toBe(0);
    expect(bd.total).toBe(20);
  });

  it('智謀差每 1 點 ±1.8%（+20 差 → +36%）', () => {
    let state = mongolState();
    const executor = idleMongolAt(state, 'karakorum');
    const target = jinGeneral(state);
    state = patchGeneral(state, executor.id, { intellect: 80, traits: [] });
    state = patchGeneral(state, target.id, { intellect: 60, loyalty: 50 });
    const bd = getStrategyChanceBreakdown(state, 'sow_discord', 'jin', executor.id, undefined, target.id);
    expect(bd.intellectBonus).toBe(36);
    expect(bd.total).toBe(56);
  });

  it('特技加成可疊加：策士 +10%、奇謀 +10%、外交 +5%（合計 +25%）', () => {
    let state = mongolState();
    const executor = idleMongolAt(state, 'karakorum');
    const target = jinGeneral(state);
    state = patchGeneral(state, executor.id, { intellect: 70, traits: ['策士', '奇謀', '外交'] });
    state = patchGeneral(state, target.id, { intellect: 70, loyalty: 50 });
    const bd = getStrategyChanceBreakdown(state, 'sow_discord', 'jin', executor.id, undefined, target.id);
    expect(bd.traitBonus).toBe(25);
    expect(bd.total).toBe(45);
    // 單一特技各計一次
    const onlyShi = patchGeneral(state, executor.id, { traits: ['策士'] });
    expect(getStrategyChanceBreakdown(onlyShi, 'sow_discord', 'jin', executor.id, undefined, target.id).traitBonus).toBe(10);
    const onlyWai = patchGeneral(state, executor.id, { traits: ['外交'] });
    expect(getStrategyChanceBreakdown(onlyWai, 'sow_discord', 'jin', executor.id, undefined, target.id).traitBonus).toBe(5);
  });

  it('忠誠防禦：忠誠 ≥90 時 -20%、75–89 時 -10%、74 以下 0（只用於離間／暗殺）', () => {
    let state = mongolState();
    const executor = idleMongolAt(state, 'karakorum');
    const target = jinGeneral(state);
    state = patchGeneral(state, executor.id, { intellect: 70, traits: [] });
    const at95 = patchGeneral(state, target.id, { intellect: 70, loyalty: 95 });
    expect(getStrategyChanceBreakdown(at95, 'sow_discord', 'jin', executor.id, undefined, target.id).loyaltyDefense).toBe(-20);
    const at80 = patchGeneral(state, target.id, { intellect: 70, loyalty: 80 });
    expect(getStrategyChanceBreakdown(at80, 'sow_discord', 'jin', executor.id, undefined, target.id).loyaltyDefense).toBe(-10);
    const at74 = patchGeneral(state, target.id, { intellect: 70, loyalty: 74 });
    expect(getStrategyChanceBreakdown(at74, 'sow_discord', 'jin', executor.id, undefined, target.id).loyaltyDefense).toBe(0);
    // 暗殺亦吃忠誠防禦
    expect(getStrategyChanceBreakdown(at95, 'assassinate', 'jin', executor.id, undefined, target.id).loyaltyDefense).toBe(-20);
    // 散播流言（都市目標）不吃忠誠防禦
    const city = jinCity(state);
    expect(getStrategyChanceBreakdown(at95, 'rumor', 'jin', executor.id, city.id).loyaltyDefense).toBe(0);
  });

  it('下限 10%：智謀大落後時不低於 10%', () => {
    let state = mongolState();
    const executor = idleMongolAt(state, 'karakorum');
    const target = jinGeneral(state);
    state = patchGeneral(state, executor.id, { intellect: 10, traits: [] });
    state = patchGeneral(state, target.id, { intellect: 100, loyalty: 95 });
    const bd = getStrategyChanceBreakdown(state, 'sow_discord', 'jin', executor.id, undefined, target.id);
    expect(bd.total).toBe(10);
    expect(calculateStrategyChance(state, 'sow_discord', 'jin', executor.id, undefined, target.id)).toBe(10);
  });

  it('上限 92%：智謀大領先＋特技全滿時不超過 92%', () => {
    let state = mongolState();
    const executor = idleMongolAt(state, 'karakorum');
    const target = jinGeneral(state);
    state = patchGeneral(state, executor.id, { intellect: 115, traits: ['策士', '奇謀', '外交'] });
    state = patchGeneral(state, target.id, { intellect: 10, loyalty: 50 });
    const bd = getStrategyChanceBreakdown(state, 'spy', 'jin', executor.id);
    expect(bd.total).toBe(92);
  });

  it('暗殺額外 -15%（本就最難）', () => {
    let state = mongolState();
    const executor = idleMongolAt(state, 'karakorum');
    const target = jinGeneral(state);
    state = patchGeneral(state, executor.id, { intellect: 70, traits: [] });
    state = patchGeneral(state, target.id, { intellect: 70, loyalty: 50 });
    const bd = getStrategyChanceBreakdown(state, 'assassinate', 'jin', executor.id, undefined, target.id);
    expect(bd.assassinPenalty).toBe(-15);
    expect(bd.total).toBe(10); // 20 - 15 = 5 → 夾到下限 10
    expect(bd.total).toBe(10);
    const bd2 = getStrategyChanceBreakdown(state, 'sow_discord', 'jin', executor.id, undefined, target.id);
    expect(bd2.assassinPenalty).toBe(0);
    expect(bd2.total).toBe(20);
  });

  it('敵方智謀來源：武將目標用該武將智謀', () => {
    const state = mongolState();
    const target = jinGeneral(state);
    const patched = patchGeneral(state, target.id, { intellect: 63 });
    expect(getStrategyEnemyIntellect(patched, 'sow_discord', 'jin', undefined, target.id)).toBe(63);
  });

  it('敵方智謀來源：都市目標用太守智謀，無太守用君主智謀', () => {
    let state = mongolState();
    const executor = idleMongolAt(state, 'karakorum');
    const city = jinCity(state);
    const governor = jinGeneral(state);
    state = patchGeneral(state, governor.id, { intellect: 77 });
    state = patchCity(state, city.id, { governorGeneralId: governor.id });
    expect(getStrategyEnemyIntellect(state, 'rumor', 'jin', city.id)).toBe(77);
    // 撤除太守 → 改用君主智謀
    const noGov = patchCity(state, city.id, { governorGeneralId: null });
    const ruler = jinRuler(noGov);
    expect(getStrategyEnemyIntellect(noGov, 'rumor', 'jin', city.id)).toBe(
      getEffectiveGeneralStats(noGov, ruler).intellect,
    );
    void executor;
  });

  it('敵方智謀來源：勢力目標用軍師智謀，無軍師用君主智謀', () => {
    let state = mongolState();
    const advisor = jinGeneral(state);
    state = patchGeneral(state, advisor.id, { intellect: 88 });
    state = {
      ...state,
      factions: {
        ...state.factions,
        jin: { ...state.factions.jin, advisorGeneralId: advisor.id },
      },
    };
    expect(getStrategyEnemyIntellect(state, 'spy', 'jin')).toBe(88);
    const noAdvisor: GameState = {
      ...state,
      factions: {
        ...state.factions,
        jin: { ...state.factions.jin, advisorGeneralId: null },
      },
    };
    const rulerIntel = getStrategyEnemyIntellect(noAdvisor, 'spy', 'jin');
    expect(rulerIntel).toBeGreaterThan(0);
  });

  it('斡耳朵：離間／反間的目標具斡耳朵時成功率 -20%，其餘命令不受影響', () => {
    let state = mongolState();
    const executor = idleMongolAt(state, 'karakorum');
    const target = jinGeneral(state);
    state = patchGeneral(state, executor.id, { intellect: 70, traits: [] });
    state = patchGeneral(state, target.id, { intellect: 70, loyalty: 50, traits: ['斡耳朵'] });
    const bd = getStrategyChanceBreakdown(state, 'sow_discord', 'jin', executor.id, undefined, target.id);
    expect(bd.ordoPenalty).toBe(-20);
    expect(bd.total).toBe(10); // 20 - 20 → 夾到下限 10
    const bdSpy = getStrategyChanceBreakdown(state, 'counter_spy', 'jin', executor.id, undefined, target.id);
    expect(bdSpy.ordoPenalty).toBe(-20);
    const bdAss = getStrategyChanceBreakdown(state, 'assassinate', 'jin', executor.id, undefined, target.id);
    expect(bdAss.ordoPenalty).toBe(0);
  });
});

describe('密探偵察 spy', () => {
  it('成功：回傳完整情報（都市數／金／糧／部隊數／關係），成功不扣關係', () => {
    const state = mongolState();
    const params = baseParams(state, 'spy');
    const seed = findSeed(state, params, true);
    const res = performStrategy(state, { ...params, seed });
    expect(res.ok).toBe(true);
    expect(res.success).toBe(true);
    expect(res.intel).toBeDefined();
    expect(res.intel!.vague).toBe(false);
    expect(res.intel!.cities).toBe(countFactionCities(state, 'jin'));
    expect(res.intel!.gold).toBe(state.factions.jin.gold);
    expect(res.intel!.food).toBe(state.factions.jin.food);
    expect(res.intel!.units).toBe(
      Object.values(state.units).filter((u) => u.factionId === 'jin').length,
    );
    expect(res.intel!.relationValue).toBe(0);
    expect(getRelation(res.state, 'mongol', 'jin').value).toBe(0);
    expect(res.state.factions.mongol.gold).toBe(state.factions.mongol.gold - 80);
    expect(res.state.logs.some((l) => l.text.includes('密探偵察'))).toBe(true);
  });

  it('失敗：只得模糊情報（僅都市數），關係 −5', () => {
    const state = mongolState();
    const params = baseParams(state, 'spy');
    const seed = findSeed(state, params, false);
    const res = performStrategy(state, { ...params, seed });
    expect(res.ok).toBe(true);
    expect(res.success).toBe(false);
    expect(res.intel!.vague).toBe(true);
    expect(res.intel!.cities).toBe(countFactionCities(state, 'jin'));
    expect(res.intel!.gold).toBeUndefined();
    expect(getRelation(res.state, 'mongol', 'jin').value).toBe(-5);
  });
});

describe('散播流言 rumor', () => {
  it('成功：該城市民忠 −8，關係 −10', () => {
    const state = mongolState();
    const city = jinCity(state);
    const params = baseParams(state, 'rumor', { targetCityId: city.id });
    const seed = findSeed(state, params, true);
    const res = performStrategy(state, { ...params, seed });
    expect(res.success).toBe(true);
    expect(res.state.cities[city.id].loyalty).toBe(city.loyalty - 8);
    expect(getRelation(res.state, 'mongol', 'jin').value).toBe(-10);
    expect(res.state.factions.mongol.gold).toBe(state.factions.mongol.gold - 100);
  });

  it('失敗：敗露，關係 −15，民忠不變', () => {
    const state = mongolState();
    const city = jinCity(state);
    const params = baseParams(state, 'rumor', { targetCityId: city.id });
    const seed = findSeed(state, params, false);
    const res = performStrategy(state, { ...params, seed });
    expect(res.success).toBe(false);
    expect(res.state.cities[city.id].loyalty).toBe(city.loyalty);
    expect(getRelation(res.state, 'mongol', 'jin').value).toBe(-15);
  });
});

describe('離間計 sow_discord', () => {
  it('成功：該武將忠誠 −15，關係 −10', () => {
    const state = mongolState();
    const target = jinGeneral(state);
    const params = baseParams(state, 'sow_discord', { targetGeneralId: target.id });
    const seed = findSeed(state, params, true);
    const res = performStrategy(state, { ...params, seed });
    expect(res.success).toBe(true);
    expect(res.state.generals[target.id].loyalty).toBe(target.loyalty - 15);
    expect(getRelation(res.state, 'mongol', 'jin').value).toBe(-10);
  });

  it('失敗：關係 −15，忠誠不變', () => {
    const state = mongolState();
    const target = jinGeneral(state);
    const params = baseParams(state, 'sow_discord', { targetGeneralId: target.id });
    const seed = findSeed(state, params, false);
    const res = performStrategy(state, { ...params, seed });
    expect(res.success).toBe(false);
    expect(res.state.generals[target.id].loyalty).toBe(target.loyalty);
    expect(getRelation(res.state, 'mongol', 'jin').value).toBe(-15);
  });

  it('斡耳朵接點：目標具斡耳朵時成功只 −7（減半取整）', () => {
    let state = mongolState();
    const target = jinGeneral(state);
    state = patchGeneral(state, target.id, { traits: ['斡耳朵'], loyalty: 80 });
    const params = baseParams(state, 'sow_discord', { targetGeneralId: target.id });
    const seed = findSeed(state, params, true);
    const res = performStrategy(state, { ...params, seed });
    expect(res.success).toBe(true);
    expect(res.state.generals[target.id].loyalty).toBe(73);
  });

  it('忠誠不低於 0（忠誠 10 的目標成功後為 0）', () => {
    let state = mongolState();
    const target = jinGeneral(state);
    state = patchGeneral(state, target.id, { loyalty: 10 });
    const params = baseParams(state, 'sow_discord', { targetGeneralId: target.id });
    const seed = findSeed(state, params, true);
    const res = performStrategy(state, { ...params, seed });
    expect(res.success).toBe(true);
    expect(res.state.generals[target.id].loyalty).toBe(0);
  });
});

describe('內應開門 infiltrate', () => {
  it('成功：該城城防 −20，記 sabotagedUntilTurn（8 季內有效）', () => {
    const state = mongolState();
    const city = jinCity(state);
    const params = baseParams(state, 'infiltrate', { targetCityId: city.id });
    const seed = findSeed(state, params, true);
    const res = performStrategy(state, { ...params, seed });
    expect(res.success).toBe(true);
    expect(res.state.cities[city.id].defense).toBe(city.defense - 20);
    expect(res.state.cities[city.id].sabotagedUntilTurn).toBe(
      state.turn + STRATEGY_SABOTAGE_TURNS,
    );
    expect(getSabotageTurnsLeft(res.state, city.id)).toBe(STRATEGY_SABOTAGE_TURNS);
    expect(getRelation(res.state, 'mongol', 'jin').value).toBe(-10);
  });

  it('失敗：關係 −20，城防與標記不變', () => {
    const state = mongolState();
    const city = jinCity(state);
    const params = baseParams(state, 'infiltrate', { targetCityId: city.id });
    const seed = findSeed(state, params, false);
    const res = performStrategy(state, { ...params, seed });
    expect(res.success).toBe(false);
    expect(res.state.cities[city.id].defense).toBe(city.defense);
    expect(res.state.cities[city.id].sabotagedUntilTurn).toBeUndefined();
    expect(getRelation(res.state, 'mongol', 'jin').value).toBe(-20);
  });
});

describe('燒糧奇襲 burn_food', () => {
  it('成功：該勢力糧 −400，關係 −10', () => {
    const state = mongolState();
    const city = jinCity(state);
    const params = baseParams(state, 'burn_food', { targetCityId: city.id });
    const seed = findSeed(state, params, true);
    const res = performStrategy(state, { ...params, seed });
    expect(res.success).toBe(true);
    expect(res.state.factions.jin.food).toBe(state.factions.jin.food - 400);
    expect(getRelation(res.state, 'mongol', 'jin').value).toBe(-10);
  });

  it('失敗：關係 −15，糧不變', () => {
    const state = mongolState();
    const city = jinCity(state);
    const params = baseParams(state, 'burn_food', { targetCityId: city.id });
    const seed = findSeed(state, params, false);
    const res = performStrategy(state, { ...params, seed });
    expect(res.success).toBe(false);
    expect(res.state.factions.jin.food).toBe(state.factions.jin.food);
    expect(getRelation(res.state, 'mongol', 'jin').value).toBe(-15);
  });

  it('糧不扣到負數（對方糧 100 時成功只扣 100）', () => {
    let state = mongolState();
    const city = jinCity(state);
    state = {
      ...state,
      factions: { ...state.factions, jin: { ...state.factions.jin, food: 100 } },
    };
    const params = baseParams(state, 'burn_food', { targetCityId: city.id });
    const seed = findSeed(state, params, true);
    const res = performStrategy(state, { ...params, seed });
    expect(res.success).toBe(true);
    expect(res.state.factions.jin.food).toBe(0);
  });
});

describe('破城破壞 wreck_city', () => {
  it('成功：該城城防 −15、人口 −5%，關係 −10', () => {
    const state = mongolState();
    const city = jinCity(state);
    const params = baseParams(state, 'wreck_city', { targetCityId: city.id });
    const seed = findSeed(state, params, true);
    const res = performStrategy(state, { ...params, seed });
    expect(res.success).toBe(true);
    expect(res.state.cities[city.id].defense).toBe(city.defense - 15);
    expect(res.state.cities[city.id].population).toBe(Math.round(city.population * 0.95));
    expect(getRelation(res.state, 'mongol', 'jin').value).toBe(-10);
  });

  it('失敗：關係 −15，城防與人口不變', () => {
    const state = mongolState();
    const city = jinCity(state);
    const params = baseParams(state, 'wreck_city', { targetCityId: city.id });
    const seed = findSeed(state, params, false);
    const res = performStrategy(state, { ...params, seed });
    expect(res.success).toBe(false);
    expect(res.state.cities[city.id].defense).toBe(city.defense);
    expect(res.state.cities[city.id].population).toBe(city.population);
    expect(getRelation(res.state, 'mongol', 'jin').value).toBe(-15);
  });

  it('人口不低於 1000（人口 1050 的城成功後為 1000）', () => {
    let state = mongolState();
    const city = jinCity(state);
    state = patchCity(state, city.id, { population: 1050 });
    const params = baseParams(state, 'wreck_city', { targetCityId: city.id });
    const seed = findSeed(state, params, true);
    const res = performStrategy(state, { ...params, seed });
    expect(res.success).toBe(true);
    expect(res.state.cities[city.id].population).toBe(1000);
  });
});

describe('煽動民變 incite_revolt', () => {
  it('成功但民忠仍 ≥45：僅民忠 −12，關係 −10', () => {
    let state = mongolState();
    const city = jinCity(state);
    state = patchCity(state, city.id, { loyalty: 80 });
    const params = baseParams(state, 'incite_revolt', { targetCityId: city.id });
    const seed = findSeed(state, params, true);
    const res = performStrategy(state, { ...params, seed });
    expect(res.success).toBe(true);
    expect(res.state.cities[city.id].loyalty).toBe(68);
    expect(res.state.cities[city.id].population).toBe(city.population);
    expect(res.state.cities[city.id].defense).toBe(city.defense);
    expect(getRelation(res.state, 'mongol', 'jin').value).toBe(-10);
  });

  it('成功後民忠 <45：額外觸發民變（人口 −8%、城防再 −5）', () => {
    let state = mongolState();
    const city = jinCity(state);
    state = patchCity(state, city.id, { loyalty: 50 });
    const params = baseParams(state, 'incite_revolt', { targetCityId: city.id });
    const seed = findSeed(state, params, true);
    const res = performStrategy(state, { ...params, seed });
    expect(res.success).toBe(true);
    expect(res.state.cities[city.id].loyalty).toBe(38);
    expect(res.state.cities[city.id].population).toBe(Math.round(city.population * 0.92));
    expect(res.state.cities[city.id].defense).toBe(city.defense - 5);
    expect(res.message).toContain('民變');
  });

  it('失敗：關係 −15，民忠不變', () => {
    const state = mongolState();
    const city = jinCity(state);
    const params = baseParams(state, 'incite_revolt', { targetCityId: city.id });
    const seed = findSeed(state, params, false);
    const res = performStrategy(state, { ...params, seed });
    expect(res.success).toBe(false);
    expect(res.state.cities[city.id].loyalty).toBe(city.loyalty);
    expect(getRelation(res.state, 'mongol', 'jin').value).toBe(-15);
  });
});

describe('切斷商路 cut_trade', () => {
  it('成功：記 tradeBlockUntilTurn（4 季）與受害方，關係 −10', () => {
    const state = mongolState();
    const params = baseParams(state, 'cut_trade');
    const seed = findSeed(state, params, true);
    const res = performStrategy(state, { ...params, seed });
    expect(res.success).toBe(true);
    const rel = getRelation(res.state, 'mongol', 'jin');
    expect(rel.tradeBlockUntilTurn).toBe(state.turn + STRATEGY_TRADE_BLOCK_TURNS);
    expect(rel.tradeBlockTarget).toBe('jin');
    expect(hasActiveTradeBlock(res.state, 'jin')).toBe(true);
    expect(getTradeBlockMultiplier(res.state, 'jin')).toBe(0.5);
    expect(getTradeBlockMultiplier(res.state, 'mongol')).toBe(1);
    expect(getRelation(res.state, 'mongol', 'jin').value).toBe(-10);
  });

  it('失敗：關係 −15，不記商路切斷', () => {
    const state = mongolState();
    const params = baseParams(state, 'cut_trade');
    const seed = findSeed(state, params, false);
    const res = performStrategy(state, { ...params, seed });
    expect(res.success).toBe(false);
    expect(getRelation(res.state, 'mongol', 'jin').tradeBlockUntilTurn).toBeUndefined();
    expect(hasActiveTradeBlock(res.state, 'jin')).toBe(false);
    expect(getRelation(res.state, 'mongol', 'jin').value).toBe(-15);
  });

  it('切斷商路進商隊結算：被切斷方單程利潤為無切斷者的 0.5 倍', () => {
    const buildCaravanState = (withBlock: boolean) => {
      let s = mongolState();
      if (withBlock) {
        s = setRel(s, 'mongol', 'jin', {
          value: 0,
          status: 'neutral',
          tradeBlockUntilTurn: s.turn + STRATEGY_TRADE_BLOCK_TURNS,
          tradeBlockTarget: 'jin',
        });
      }
      const home = s.cities.zhongdu;
      const target = s.cities.karakorum;
      return {
        ...s,
        caravans: {
          test_caravan: {
            id: 'test_caravan',
            name: '測試商隊',
            factionId: 'jin',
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
    const withBlock = endTurn(buildCaravanState(true));
    const earnedWithout = without.caravans.test_caravan.totalGoldEarned;
    const earnedWith = withBlock.caravans.test_caravan.totalGoldEarned;
    expect(earnedWithout).toBeGreaterThan(0);
    expect(earnedWith).toBe(Math.round(earnedWithout * 0.5));
  }, 20000);

  it('與貿易協定 +15% 同時存在時兩者相乘（1.15 × 0.5）', () => {
    const buildCaravanState = (withBoth: boolean) => {
      let s = mongolState();
      if (withBoth) {
        s = setRel(s, 'mongol', 'jin', {
          value: 20,
          status: 'neutral',
          tradeBonusUntilTurn: s.turn + 12,
          tradeBlockUntilTurn: s.turn + STRATEGY_TRADE_BLOCK_TURNS,
          tradeBlockTarget: 'jin',
        });
      }
      const home = s.cities.zhongdu;
      const target = s.cities.karakorum;
      return {
        ...s,
        caravans: {
          test_caravan: {
            id: 'test_caravan',
            name: '測試商隊',
            factionId: 'jin',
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
    const withBoth = endTurn(buildCaravanState(true));
    const earnedWithout = without.caravans.test_caravan.totalGoldEarned;
    const earnedWith = withBoth.caravans.test_caravan.totalGoldEarned;
    expect(earnedWithout).toBeGreaterThan(0);
    // 浮點相乘的捨入誤差至多 1（引擎為一次 Math.round(legGold × 1.15 × 0.5)）。
    expect(Math.abs(earnedWith - Math.round(earnedWithout * 1.15 * 0.5))).toBeLessThanOrEqual(1);
    expect(earnedWith).toBeLessThan(earnedWithout);
  }, 20000);
});

describe('暗殺行動 assassinate', () => {
  it('成功：目標武將死亡（status deceased、deathYear 為當年），關係 −20', () => {
    const state = mongolState();
    const target = jinGeneral(state);
    const params = baseParams(state, 'assassinate', { targetGeneralId: target.id });
    const seed = findSeed(state, params, true);
    const res = performStrategy(state, { ...params, seed });
    expect(res.success).toBe(true);
    expect(res.state.generals[target.id].status).toBe('deceased');
    expect(res.state.generals[target.id].deathYear).toBe(state.year);
    expect(getRelation(res.state, 'mongol', 'jin').value).toBe(-20);
  });

  it('失敗：敗露，關係 −25（最重），目標不死', () => {
    const state = mongolState();
    const target = jinGeneral(state);
    const params = baseParams(state, 'assassinate', { targetGeneralId: target.id });
    const seed = findSeed(state, params, false);
    const res = performStrategy(state, { ...params, seed });
    expect(res.success).toBe(false);
    expect(res.state.generals[target.id].status).toBe('active');
    expect(getRelation(res.state, 'mongol', 'jin').value).toBe(-25);
  });

  it('君主免疫：目標為君主時拒絕且不扣錢', () => {
    const state = mongolState();
    const ruler = jinRuler(state);
    const executor = idleMongolAt(state, 'karakorum');
    const goldBefore = state.factions.mongol.gold;
    const res = performStrategy(state, {
      action: 'assassinate',
      targetFactionId: 'jin',
      executorGeneralId: executor.id,
      targetGeneralId: ruler.id,
    });
    expect(res.ok).toBe(false);
    expect(res.error).toContain('君主不可暗殺');
    expect(res.state.factions.mongol.gold).toBe(goldBefore);
    expect(res.state.generals[ruler.id].status).toBe('active');
  });

  it('死亡後季末解散：被暗殺的帶隊武將所屬部隊由季末掃描解散、人口加回出發城', () => {
    let state = mongolState();
    const recruited = recruitCombatUnit(state, 'jin');
    state = recruited.state;
    const unit = recruited.unit;
    // 招募到的帶隊武將若為君主（君主不可暗殺），改由一位非君主武將帶隊，
    // 再暗殺該帶隊武將（測試重點是死後季末解散，非招募人選）。
    let leader = state.generals[unit.generalId!]!;
    if (leader.isRuler) {
      const alt = Object.values(state.generals).find(
        (g) =>
          g.factionId === 'jin' &&
          g.status === 'active' &&
          !g.isRuler &&
          !isGeneralBusy(state, g.id),
      )!;
      state = {
        ...state,
        units: { ...state.units, [unit.id]: { ...unit, generalId: alt.id } },
      };
      leader = state.generals[alt.id]!;
    }
    const homeCity = state.cities[unit.homeCityId];
    const popBefore = homeCity.population;
    const params = baseParams(state, 'assassinate', { targetGeneralId: leader.id });
    const seed = findSeed(state, params, true);
    const res = performStrategy(state, { ...params, seed });
    expect(res.success).toBe(true);
    // 本函式內不直接解散：暗殺當下部隊仍在
    expect(res.state.units[unit.id]).toBeDefined();
    // 季末掃描解散無將部隊
    const after = disbandLeaderlessUnits(res.state);
    expect(after.units[unit.id]).toBeUndefined();
    expect(after.cities[unit.homeCityId].population).toBe(popBefore + 400);
  });

  it('暗殺太守／軍師時一併撤除其職務', () => {
    let state = mongolState();
    const city = jinCity(state);
    const target = jinGeneral(state);
    state = patchCity(state, city.id, { governorGeneralId: target.id });
    state = {
      ...state,
      factions: {
        ...state.factions,
        jin: { ...state.factions.jin, advisorGeneralId: target.id },
      },
    };
    const params = baseParams(state, 'assassinate', { targetGeneralId: target.id });
    const seed = findSeed(state, params, true);
    const res = performStrategy(state, { ...params, seed });
    expect(res.success).toBe(true);
    expect(res.state.cities[city.id].governorGeneralId).toBeNull();
    expect(res.state.factions.jin.advisorGeneralId).toBeNull();
  });
});

describe('反間計 counter_spy', () => {
  it('成功：該武將忠誠 −12，對方 4 季內對我方策略 −10%，關係 −10', () => {
    const state = mongolState();
    const target = jinGeneral(state);
    const params = baseParams(state, 'counter_spy', { targetGeneralId: target.id });
    const seed = findSeed(state, params, true);
    const res = performStrategy(state, { ...params, seed });
    expect(res.success).toBe(true);
    expect(res.state.generals[target.id].loyalty).toBe(target.loyalty - 12);
    const rel = getRelation(res.state, 'mongol', 'jin');
    expect(rel.counterIntelUntilTurn).toBe(state.turn + STRATEGY_COUNTER_INTEL_TURNS);
    expect(rel.counterIntelDefender).toBe('jin');
    expect(hasActiveCounterIntel(res.state, 'mongol', 'jin')).toBe(true);
    // 防禦生效中：再對金用策略，成功率 −10%
    const bd = getStrategyChanceBreakdown(
      res.state,
      'spy',
      'jin',
      idleMongolAt(res.state, 'karakorum').id,
    );
    expect(bd.counterIntelPenalty).toBe(-10);
    expect(getRelation(res.state, 'mongol', 'jin').value).toBe(-10);
  });

  it('失敗：關係 −15，不記反間防禦', () => {
    const state = mongolState();
    const target = jinGeneral(state);
    const params = baseParams(state, 'counter_spy', { targetGeneralId: target.id });
    const seed = findSeed(state, params, false);
    const res = performStrategy(state, { ...params, seed });
    expect(res.success).toBe(false);
    expect(getRelation(res.state, 'mongol', 'jin').counterIntelUntilTurn).toBeUndefined();
    expect(getRelation(res.state, 'mongol', 'jin').value).toBe(-15);
  });

  it('斡耳朵接點：目標具斡耳朵時成功只 −6（減半取整）', () => {
    let state = mongolState();
    const target = jinGeneral(state);
    state = patchGeneral(state, target.id, { traits: ['斡耳朵'], loyalty: 80 });
    const params = baseParams(state, 'counter_spy', { targetGeneralId: target.id });
    const seed = findSeed(state, params, true);
    const res = performStrategy(state, { ...params, seed });
    expect(res.success).toBe(true);
    expect(res.state.generals[target.id].loyalty).toBe(74);
  });

  it('防禦 4 季後失效：turn+4 時成功率不再 −10%', () => {
    let state = mongolState();
    state = setRel(state, 'mongol', 'jin', {
      value: 0,
      status: 'neutral',
      counterIntelUntilTurn: state.turn + STRATEGY_COUNTER_INTEL_TURNS,
      counterIntelDefender: 'jin',
    });
    const executor = idleMongolAt(state, 'karakorum');
    expect(
      getStrategyChanceBreakdown(state, 'spy', 'jin', executor.id).counterIntelPenalty,
    ).toBe(-10);
    const later: GameState = { ...state, turn: state.turn + STRATEGY_COUNTER_INTEL_TURNS };
    expect(
      getStrategyChanceBreakdown(later, 'spy', 'jin', executor.id).counterIntelPenalty,
    ).toBe(0);
    expect(hasActiveCounterIntel(later, 'mongol', 'jin')).toBe(false);
  });
});

describe('策略共通規則', () => {
  it('每對象每季限 1 次策略命令（成敗皆計次），同季再用拒絕且不扣錢', () => {
    const state = mongolState();
    const first = performStrategy(state, baseParams(state, 'spy'));
    expect(first.ok).toBe(true);
    const goldAfterFirst = first.state.factions.mongol.gold;
    const second = performStrategy(first.state, baseParams(first.state, 'rumor', {
      targetCityId: jinCity(first.state).id,
    }));
    expect(second.ok).toBe(false);
    expect(second.error).toContain('本季已對');
    expect(second.state.factions.mongol.gold).toBe(goldAfterFirst);
    expect(getRelation(first.state, 'mongol', 'jin').lastStrategyTurn).toBe(state.turn);
  });

  it('每季限制按對象計：同季對另一勢力可用策略', () => {
    const state = mongolState();
    const first = performStrategy(state, baseParams(state, 'spy'));
    expect(first.ok).toBe(true);
    const second = performStrategy(first.state, baseParams(first.state, 'spy', {
      targetFactionId: 'song',
    }));
    expect(second.ok).toBe(true);
  });

  it('與外交的每季限制獨立計數：同季同對象先外交再策略皆可', () => {
    const state = mongolState();
    const executor = idleMongolAt(state, 'karakorum');
    const dip = performDiplomacy(state, {
      action: 'gift',
      targetFactionId: 'jin',
      executorGeneralId: executor.id,
    });
    expect(dip.ok).toBe(true);
    const strat = performStrategy(dip.state, baseParams(dip.state, 'spy'));
    expect(strat.ok).toBe(true);
    expect(getRelation(strat.state, 'mongol', 'jin').lastDiplomacyTurn).toBe(state.turn);
    expect(getRelation(strat.state, 'mongol', 'jin').lastStrategyTurn).toBe(state.turn);
  });

  it('同盟目標拒絕（寫明原因，不扣錢）', () => {
    const state = setRel(mongolState(), 'mongol', 'jin', { value: 50, status: 'allied' });
    const res = performStrategy(state, baseParams(state, 'spy'));
    expect(res.ok).toBe(false);
    expect(res.error).toContain('同盟');
    expect(res.state.factions.mongol.gold).toBe(state.factions.mongol.gold);
  });

  it('停戰期目標拒絕', () => {
    let state = mongolState();
    state = setRel(state, 'mongol', 'jin', {
      value: 10,
      status: 'truce',
      truceUntilTurn: state.turn + 8,
    });
    const res = performStrategy(state, baseParams(state, 'spy'));
    expect(res.ok).toBe(false);
    expect(res.error).toContain('停戰');
  });

  it('附庸關係拒絕：宗主對附庸、附庸對宗主皆不可用', () => {
    const vassal = setRel(mongolState(), 'mongol', 'jin', {
      value: 40,
      status: 'vassal',
      vassalOf: 'mongol',
    });
    expect(performStrategy(vassal, baseParams(vassal, 'spy')).ok).toBe(false);
    expect(performStrategy(vassal, baseParams(vassal, 'spy')).error).toContain('宗主與附庸');
  });

  it('交戰中與中立目標可用', () => {
    const atWar = setRel(mongolState(), 'mongol', 'jin', { value: -30, status: 'war' });
    expect(performStrategy(atWar, baseParams(atWar, 'spy')).ok).toBe(true);
    expect(performStrategy(mongolState(), baseParams(mongolState(), 'spy')).ok).toBe(true);
  });

  it('策略永不自動宣戰：成功與失敗皆維持原狀態', () => {
    const state = mongolState();
    const okParams = baseParams(state, 'spy');
    const okSeed = findSeed(state, okParams, true);
    const okRes = performStrategy(state, { ...okParams, seed: okSeed });
    expect(okRes.success).toBe(true);
    expect(getRelation(okRes.state, 'mongol', 'jin').status).toBe('neutral');
    const failSeed = findSeed(state, okParams, false);
    const failRes2 = performStrategy(state, { ...okParams, seed: failSeed });
    expect(failRes2.success).toBe(false);
    expect(getRelation(failRes2.state, 'mongol', 'jin').status).toBe('neutral');
  });

  it('關係下限 −100：關係 −95 時失敗 −15 只扣到 −100', () => {
    let state = setRel(mongolState(), 'mongol', 'jin', { value: -95, status: 'neutral' });
    const city = jinCity(state);
    const params = baseParams(state, 'rumor', { targetCityId: city.id });
    const seed = findSeed(state, params, false);
    const res = performStrategy(state, { ...params, seed });
    expect(res.success).toBe(false);
    expect(getRelation(res.state, 'mongol', 'jin').value).toBe(-100);
  });

  it('執行武將須為駐紮我方都市的閒置武將：忙碌武將（工作隊帶隊）拒絕', () => {
    const state = mongolState();
    const busy = Object.values(state.units).find((u) => u.generalId)?.generalId!;
    expect(isGeneralBusy(state, busy)).toBe(true);
    const res = performStrategy(state, {
      action: 'spy',
      targetFactionId: 'jin',
      executorGeneralId: busy,
    });
    expect(res.ok).toBe(false);
    expect(res.error).toContain('已有職務在身');
  });

  it('資金不足拒絕且不扣錢', () => {
    let state = mongolState();
    state = {
      ...state,
      factions: { ...state.factions, mongol: { ...state.factions.mongol, gold: 50 } },
    };
    const res = performStrategy(state, baseParams(state, 'spy'));
    expect(res.ok).toBe(false);
    expect(res.error).toContain('資金不足');
    expect(res.state.factions.mongol.gold).toBe(50);
  });

  it('目標都市須屬於目標勢力：拿我方都市當目標拒絕', () => {
    const state = mongolState();
    const myCity = Object.values(state.cities).find((c) => c.factionId === 'mongol')!;
    const res = performStrategy(state, baseParams(state, 'rumor', { targetCityId: myCity.id }));
    expect(res.ok).toBe(false);
    expect(res.error).toContain('不屬於');
  });

  it('目標武將須為目標勢力的現役武將：拿我方武將當目標拒絕', () => {
    const state = mongolState();
    const mine = idleMongolAt(state, 'karakorum');
    const res = performStrategy(state, baseParams(state, 'sow_discord', { targetGeneralId: mine.id }));
    expect(res.ok).toBe(false);
  });

  it('費用成敗皆扣：失敗也扣金', () => {
    const state = mongolState();
    const city = jinCity(state);
    const params = baseParams(state, 'rumor', { targetCityId: city.id });
    const seed = findSeed(state, params, false);
    const res = performStrategy(state, { ...params, seed });
    expect(res.success).toBe(false);
    expect(res.state.factions.mongol.gold).toBe(state.factions.mongol.gold - 100);
  });
});

describe('內應開門與攻城銜接', () => {
  it('買通的城下一次攻城戰城門初始 HP 為 200（基準 300 不動）', () => {
    const { state, attacker, defender, city } = siegeWorldState();
    const sabotaged: GameState = {
      ...state,
      cities: {
        ...state.cities,
        [city.id]: { ...city, sabotagedUntilTurn: state.turn + STRATEGY_SABOTAGE_TURNS },
      },
    };
    expect(getSiegeGateHp(sabotaged, city.id)).toBe(200);
    const session = createBattleSession(sabotaged, attacker.id, defender.id, 1, {
      forceKind: 'siege',
      targetCityId: city.id,
    });
    expect('error' in session).toBe(false);
    if (!('error' in session)) {
      const gate = session.battle.cells.flat().find((c) => c.structure === 'gate');
      expect(gate?.structureHp).toBe(200);
      expect(gate?.structureMaxHp).toBe(200);
    }
  });

  it('未買通的城攻城戰城門初始 HP 為基準 300', () => {
    const { state, attacker, defender, city } = siegeWorldState();
    expect(getSiegeGateHp(state, city.id)).toBe(300);
    const session = createBattleSession(state, attacker.id, defender.id, 1, {
      forceKind: 'siege',
      targetCityId: city.id,
    });
    expect('error' in session).toBe(false);
    if (!('error' in session)) {
      const gate = session.battle.cells.flat().find((c) => c.structure === 'gate');
      expect(gate?.structureHp).toBe(300);
    }
  });

  it('用掉後清除：consumeCitySabotage 後下一次攻城城門回到 300', () => {
    const { state, attacker, defender, city } = siegeWorldState();
    const sabotaged: GameState = {
      ...state,
      cities: {
        ...state.cities,
        [city.id]: { ...city, sabotagedUntilTurn: state.turn + STRATEGY_SABOTAGE_TURNS },
      },
    };
    const first = createBattleSession(sabotaged, attacker.id, defender.id, 1, {
      forceKind: 'siege',
      targetCityId: city.id,
    });
    expect('error' in first).toBe(false);
    const consumed = consumeCitySabotage(sabotaged, city.id);
    expect(consumed.cities[city.id].sabotagedUntilTurn).toBeUndefined();
    expect(getSiegeGateHp(consumed, city.id)).toBe(300);
    const second = createBattleSession(consumed, attacker.id, defender.id, 1, {
      forceKind: 'siege',
      targetCityId: city.id,
    });
    expect('error' in second).toBe(false);
    if (!('error' in second)) {
      const gate = second.battle.cells.flat().find((c) => c.structure === 'gate');
      expect(gate?.structureHp).toBe(300);
    }
  });

  it('買通到期後失效：sabotagedUntilTurn 已過時城門回到 300', () => {
    const { state, city } = siegeWorldState();
    const expired: GameState = {
      ...state,
      cities: {
        ...state.cities,
        [city.id]: { ...city, sabotagedUntilTurn: state.turn },
      },
    };
    expect(getSiegeGateHp(expired, city.id)).toBe(300);
    expect(getSabotageTurnsLeft(expired, city.id)).toBe(0);
  });
});
