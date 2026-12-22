/**
 * Phase 3C 使用者追加決定（2026-12-20 23:52 CST）——君主／一門忠誠與帶兵規則。
 *
 * 覆蓋：
 * 1. 判定：`isLoyaltyExempt` 以當下 role 判定（ruler／royal 豁免，general／
 *    minister／wandering 不豁免）；`clampGeneralLoyalty` 豁免者一律 100。
 * 2. 開局／舊存檔：名冊忠誠 92 的一門朮赤開局即為 100；舊存檔讀入
 *    （migrateGameState）同樣校正為 100，一般武將不動。
 * 3. 賞賜：君主／一門賞賜被拒（金不扣）；一般武將賞賜照常 +10。
 * 4. 離間／反間：君主／一門目標被拒（理由含「忠誠固定」）；一般武將可離間，
 *    成功仍忠誠 -15（既有行為不變）。
 * 5. 投降改身分：城陷（captureCity）君主 → 在野、忠誠 70；一門辭官下野 →
 *    在野、忠誠 70；君主不可下野（既有規則）。改身分後登庸入隊（忠誠 82）
 *    即可賞賜（忠誠 92），被俘登庸的君主／一門 role 降為 general、忠誠 70。
 * 6. 招募兵力：輕騎巡邏隊基準 100——君主 130、一門 115、一般 100；
 *    君主＋斡耳朵 150、一門＋斡耳朵 132（乘法疊加）；工作隊 30 不受加成；
 *    既有部隊不追溯（先招的一般帶隊 100，後招的君主帶隊 130，前者仍為 100）。
 */
import { describe, expect, it } from 'vitest';
import {
  canPerformStrategy,
  captureCity,
  createInitialGameState,
  dismissGeneral,
  getRecruitStrength,
  getRecruitStrengthBreakdown,
  isGeneralBusy,
  performStrategy,
  recruitUnit,
  recruitWanderingGeneral,
  resolveCityCaptureCaptive,
  rewardGeneralGold,
  REWARD_GOLD_COST,
} from '../gameEngine';
import { clampGeneralLoyalty, isLoyaltyExempt } from '../../types/game';
import type { GameState, General } from '../../types/game';
import { migrateGameState } from '../../utils/storage';

function mongolState() {
  return createInitialGameState('mongol');
}

/** 覆寫一位武將的欄位（測試佈置用）。 */
function patchGeneral(state: GameState, id: string, patch: Partial<General>): GameState {
  const g = state.generals[id];
  if (!g) throw new Error(`找不到武將 ${id}`);
  return { ...state, generals: { ...state.generals, [id]: { ...g, ...patch } } };
}

/** 找一位駐紮指定都市的閒置蒙古武將（排除君主）。 */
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

/** 找一位駐紮指定都市的閒置蒙古一門武將。 */
function idleRoyalAt(state: GameState, cityId: string) {
  return Object.values(state.generals).find(
    (g) =>
      g.status === 'active' &&
      g.factionId === 'mongol' &&
      g.cityId === cityId &&
      g.role === 'royal' &&
      !isGeneralBusy(state, g.id),
  )!;
}

describe('isLoyaltyExempt / clampGeneralLoyalty（role 判定）', () => {
  it('君主與一門豁免，一般／重臣／在野不豁免', () => {
    const state = mongolState();
    expect(isLoyaltyExempt(state.generals['genghis'])).toBe(true); // 君主
    expect(isLoyaltyExempt(state.generals['gen_010'])).toBe(true); // 朮赤，一門
    const general = Object.values(state.generals).find(
      (g) => g.factionId === 'mongol' && g.role === 'general' && g.status === 'active',
    )!;
    expect(isLoyaltyExempt(general)).toBe(false);
    const wandering = Object.values(state.generals).find((g) => g.status === 'wandering')!;
    expect(isLoyaltyExempt(wandering)).toBe(false);
  });

  it('豁免者忠誠一律夾為 100，一般武將正常夾限 0–100', () => {
    const state = mongolState();
    expect(clampGeneralLoyalty(state.generals['genghis'], 30)).toBe(100);
    expect(clampGeneralLoyalty(state.generals['gen_010'], 120)).toBe(100);
    const general = Object.values(state.generals).find(
      (g) => g.factionId === 'mongol' && g.role === 'general' && g.status === 'active',
    )!;
    expect(clampGeneralLoyalty(general, 120)).toBe(100);
    expect(clampGeneralLoyalty(general, -5)).toBe(0);
    expect(clampGeneralLoyalty(general, 77)).toBe(77);
  });
});

describe('開局與舊存檔的忠誠 100 校正', () => {
  it('名冊忠誠 92 的一門朮赤開局即為 100', () => {
    const state = mongolState();
    // 資料檔 gen_010 朮赤忠誠 92（建檔參考值），開局以 100 計。
    expect(state.generals['gen_010'].loyalty).toBe(100);
    expect(state.generals['genghis'].loyalty).toBe(100);
  });

  it('舊存檔讀入時君主／一門校正為 100，一般武將不動', () => {
    let state = mongolState();
    state = patchGeneral(state, 'gen_010', { loyalty: 90 });
    const general = Object.values(state.generals).find(
      (g) => g.factionId === 'mongol' && g.role === 'general' && g.status === 'active',
    )!;
    state = patchGeneral(state, general.id, { loyalty: 90 });
    const migrated = migrateGameState(state);
    expect(migrated.generals['gen_010'].loyalty).toBe(100);
    expect(migrated.generals[general.id].loyalty).toBe(90);
  });
});

describe('賞賜（rewardGeneralGold）', () => {
  it('君主與一門賞賜被拒，金不扣；一般武將賞賜 +10', () => {
    const state = mongolState();
    const goldBefore = state.factions['mongol'].gold;
    const rulerRes = rewardGeneralGold(state, 'genghis');
    expect(rulerRes.ok).toBe(false);
    expect(rulerRes.error).toContain('忠誠固定');
    expect(rulerRes.state.factions['mongol'].gold).toBe(goldBefore);
    const royalRes = rewardGeneralGold(state, 'gen_010');
    expect(royalRes.ok).toBe(false);
    expect(royalRes.error).toContain('忠誠固定');
    expect(royalRes.state.factions['mongol'].gold).toBe(goldBefore);

    const general = Object.values(state.generals).find(
      (g) => g.factionId === 'mongol' && g.role === 'general' && g.status === 'active',
    )!;
    const loyaltyBefore = general.loyalty;
    const res = rewardGeneralGold(state, general.id);
    expect(res.ok).toBe(true);
    expect(res.state.generals[general.id].loyalty).toBe(Math.min(100, loyaltyBefore + 10));
    expect(res.state.factions['mongol'].gold).toBe(goldBefore - REWARD_GOLD_COST);
  });
});

describe('離間／反間對君主／一門的拒絕', () => {
  it('離間金君主與一門被拒，一般武將可離間', () => {
    const state = mongolState();
    const executor = idleMongolAt(state, 'karakorum');
    const rulerCheck = canPerformStrategy(state, 'sow_discord', 'jin', executor.id, undefined, 'wanyanjing');
    expect(rulerCheck.allowed).toBe(false);
    expect(rulerCheck.reason).toContain('忠誠固定');

    // 把一位金國一般武將臨時改為一門（佈置用），同樣被拒。
    const jinGeneral = Object.values(state.generals).find(
      (g) => g.status === 'active' && g.factionId === 'jin' && g.role === 'general',
    )!;
    const patched = patchGeneral(state, jinGeneral.id, { role: 'royal' });
    const royalCheck = canPerformStrategy(patched, 'sow_discord', 'jin', executor.id, undefined, jinGeneral.id);
    expect(royalCheck.allowed).toBe(false);
    expect(royalCheck.reason).toContain('忠誠固定');

    const okCheck = canPerformStrategy(state, 'sow_discord', 'jin', executor.id, undefined, jinGeneral.id);
    expect(okCheck.allowed).toBe(true);
    expect(okCheck.chance).toBeGreaterThan(0);
  });

  it('反間金君主被拒；離間一般武將成功仍忠誠 -15（既有行為不變）', () => {
    const state = mongolState();
    const executor = idleMongolAt(state, 'karakorum');
    const counterCheck = canPerformStrategy(state, 'counter_spy', 'jin', executor.id, undefined, 'wanyanjing');
    expect(counterCheck.allowed).toBe(false);
    expect(counterCheck.reason).toContain('忠誠固定');

    // 把成功率墊高（執行智謀 80／目標智謀 60／忠誠 50 → 56%），再窮舉種子找成功。
    const jinGeneral = Object.values(state.generals).find(
      (g) => g.status === 'active' && g.factionId === 'jin' && g.role === 'general',
    )!;
    let patched = patchGeneral(state, executor.id, { intellect: 80, traits: [] });
    patched = patchGeneral(patched, jinGeneral.id, { intellect: 60, loyalty: 50 });
    const loyaltyBefore = 50;
    let done: ReturnType<typeof performStrategy> | null = null;
    for (let i = 1; i <= 200 && !done; i++) {
      const res = performStrategy(patched, {
        action: 'sow_discord',
        targetFactionId: 'jin',
        executorGeneralId: executor.id,
        targetGeneralId: jinGeneral.id,
        seed: i * 7919 + 7,
      });
      if (res.ok && res.success && res.state.generals[jinGeneral.id].loyalty === loyaltyBefore - 15) done = res;
    }
    expect(done).not.toBeNull();
  });
});

describe('投降改身分：忠誠 70，改身分後可賞賜', () => {
  it('滅亡城陷：金君主完顏璟必定被俘，放逐後在野且忠誠降為 70', () => {
    const base = mongolState();
    // 令中都成為大金最後一座都市
    const state = {
      ...base,
      cities: {
        ...base.cities,
        taiyuan: { ...base.cities.taiyuan, factionId: 'mongol' },
        bianjing: { ...base.cities.bianjing, factionId: 'mongol' },
      },
    };
    const res = captureCity(state, 'zhongdu', 'mongol', { seed: 42 });
    expect(res.ok).toBe(true);
    expect(res.factionEliminated).toBe(true);
    expect(res.capturedGeneralIds).toContain('wanyanjing');

    const exiled = resolveCityCaptureCaptive(res.state, 'wanyanjing', 'exile');
    expect(exiled.ok).toBe(true);
    const wanyan = exiled.state.generals['wanyanjing'];
    expect(wanyan.status).toBe('wandering');
    expect(wanyan.role).toBe('wandering');
    expect(wanyan.factionId).toBeNull();
    expect(wanyan.loyalty).toBe(70);
  });

  it('滅亡城陷君主登用入隊後可賞賜（忠誠 70 → 賞賜 80），isRuler 已清除', () => {
    const base = mongolState();
    const state = {
      ...base,
      cities: {
        ...base.cities,
        taiyuan: { ...base.cities.taiyuan, factionId: 'mongol' },
        bianjing: { ...base.cities.bianjing, factionId: 'mongol' },
      },
    };
    const captured = captureCity(state, 'zhongdu', 'mongol', { seed: 42 });
    const recruited = resolveCityCaptureCaptive(captured.state, 'wanyanjing', 'recruit');
    expect(recruited.ok).toBe(true);
    const gen = recruited.state.generals['wanyanjing'];
    expect(gen.status).toBe('active');
    expect(gen.factionId).toBe('mongol');
    expect(gen.role).toBe('general');
    expect(gen.isRuler).toBe(false);
    expect(gen.loyalty).toBe(70);
    const rewarded = rewardGeneralGold(recruited.state, 'wanyanjing');
    expect(rewarded.ok).toBe(true);
    expect(rewarded.state.generals['wanyanjing'].loyalty).toBe(80);
  });

  it('一門辭官下野：忠誠降為 70；君主不可下野（既有規則）', () => {
    const state = mongolState();
    const res = dismissGeneral(state, 'gen_010');
    expect(res.ok).toBe(true);
    const gen = res.state.generals['gen_010'];
    expect(gen.status).toBe('wandering');
    expect(gen.role).toBe('wandering');
    expect(gen.loyalty).toBe(70);
    // 下野後登庸回來即可賞賜。
    const recruited = recruitWanderingGeneral(res.state, 'gen_010');
    expect(recruited.ok).toBe(true);
    expect(recruited.state.generals['gen_010'].loyalty).toBe(82);
    expect(rewardGeneralGold(recruited.state, 'gen_010').ok).toBe(true);

    const rulerRes = dismissGeneral(state, 'genghis');
    expect(rulerRes.ok).toBe(false);
    expect(rulerRes.error).toContain('無法讓君主下野');
  });
});

describe('招募兵力：君主／一門帶兵加成', () => {
  it('輕騎巡邏隊基準 100：君主 130、一門 115、一般 100', () => {
    const state = mongolState();
    expect(getRecruitStrength(state, 'scout', 'genghis')).toBe(130);
    const royal = idleRoyalAt(state, 'karakorum');
    expect(getRecruitStrength(state, 'scout', royal.id)).toBe(115);
    const general = idleMongolAt(state, 'karakorum');
    expect(getRecruitStrength(state, 'scout', general.id)).toBe(100);
  });

  it('與斡耳朵乘法疊加：君主＋斡耳朵 150、一門＋斡耳朵 132、一般＋斡耳朵 115', () => {
    let state = mongolState();
    state = patchGeneral(state, 'genghis', { traits: ['斡耳朵'] });
    expect(getRecruitStrength(state, 'scout', 'genghis')).toBe(150);
    const royal = idleRoyalAt(state, 'karakorum');
    state = patchGeneral(state, royal.id, { traits: ['斡耳朵'] });
    expect(getRecruitStrength(state, 'scout', royal.id)).toBe(132);
    // 斡耳朵一般武將維持既有 115。
    const general = idleMongolAt(state, 'karakorum');
    state = patchGeneral(state, general.id, { traits: ['斡耳朵'] });
    expect(getRecruitStrength(state, 'scout', general.id)).toBe(115);
  });

  it('工作隊不適用身分加成；無執行武將取表定值', () => {
    const state = mongolState();
    expect(getRecruitStrength(state, 'worker', 'genghis')).toBe(30);
    expect(getRecruitStrength(state, 'scout')).toBe(100);
    expect(getRecruitStrength(state, 'scout', 'nonexistent')).toBe(100);
  });

  it('招募介面加成來源：君主＋斡耳朵列出兩項', () => {
    let state = mongolState();
    state = patchGeneral(state, 'genghis', { traits: ['斡耳朵'] });
    const bd = getRecruitStrengthBreakdown(state, 'scout', 'genghis');
    expect(bd.strength).toBe(150);
    expect(bd.sources).toEqual(['君主 +30%', '斡耳朵 +15%']);
    const general = idleMongolAt(state, 'karakorum');
    expect(getRecruitStrengthBreakdown(state, 'scout', general.id)).toEqual({ strength: 100, sources: [] });
  });

  it('既有部隊不追溯：先招一般帶隊 100，後招君主帶隊 130，前者仍為 100', () => {
    const state = mongolState();
    const general = idleMongolAt(state, 'karakorum');
    const first = recruitUnit(state, 'karakorum', 'scout', general.id);
    expect(first.ok).toBe(true);
    const firstUnit = Object.values(first.state.units).find((u) => u.generalId === general.id)!;
    expect(firstUnit.strength).toBe(100);
    const second = recruitUnit(first.state, 'karakorum', 'scout', 'genghis');
    expect(second.ok).toBe(true);
    const secondUnit = Object.values(second.state.units).find((u) => u.generalId === 'genghis')!;
    expect(secondUnit.strength).toBe(130);
    expect(second.state.units[firstUnit.id].strength).toBe(100);
  });
});
