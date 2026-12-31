import { describe, expect, it } from 'vitest';
import {
  captureCity,
  CITY_MAX_POP_BY_SCALE,
  createInitialGameState,
  dismissPendingCityCapture,
  endTurn,
  getCityUpgradeRequirement,
  getExpectedCityScaleForPopulation,
  resolveAllCityCaptureCaptives,
  resolveCityCaptureCaptive,
} from '../engine/gameEngine';
import { migrateGameState } from '../utils/storage';
import { getNeighbors, hexDistance, hexKey } from '../utils/hex';
import type { GameState } from '../types/game';

function makeLastCityState(factionId: string, keepCityId: string): GameState {
  const s = createInitialGameState('mongol', 'style_a', { lifespanMode: 'immortal' });
  const newCities = { ...s.cities };
  for (const c of Object.values(newCities)) {
    if (c.factionId === factionId && c.id !== keepCityId) {
      newCities[c.id] = { ...c, factionId: 'mongol' };
    }
  }
  return { ...s, cities: newCities };
}

describe('城陷武將撤退、勢力消滅與君主俘虜處置', () => {
  it('還有其他都市時：駐城武將（含君主）安全撤退至最近友城，並彈出攻陷提示', () => {
    const s = createInitialGameState('mongol', 'style_a', { lifespanMode: 'immortal' });
    const zhongduGens = Object.values(s.generals).filter(
      (g) => g.factionId === 'jin' && g.status === 'active' && g.cityId === 'zhongdu'
    );
    expect(zhongduGens.length).toBeGreaterThan(0);

    const cap = captureCity(s, 'zhongdu', 'mongol');
    expect(cap.ok).toBe(true);
    expect(cap.factionEliminated).toBe(false);
    expect(cap.retreatCityId).toBeTruthy();
    const fieldedIds = new Set(
      Object.values(s.units)
        .filter((u) => u.factionId === 'jin' && u.generalId)
        .map((u) => u.generalId!)
    );
    const stationedGens = zhongduGens.filter((g) => !fieldedIds.has(g.id));
    expect(cap.retreatedGeneralNames.length).toBe(stationedGens.length);

    for (const g of stationedGens) {
      const after = cap.state.generals[g.id];
      expect(after.status).toBe('active');
      expect(after.factionId).toBe('jin');
      expect(after.cityId).toBe(cap.retreatCityId);
    }

    const notice = cap.state.pendingCityCaptures?.[0];
    expect(notice).toBeDefined();
    expect(notice!.factionEliminated).toBe(false);
    expect(notice!.requiresPlayerDisposal).toBe(false);

    const dismissed = dismissPendingCityCapture(cap.state);
    expect(dismissed.ok).toBe(true);
    expect(dismissed.state.pendingCityCaptures).toHaveLength(0);
  });

  it('L13：撤退城周邊無空格才疊城格——本城鄰格全堵時改落撤退城鄰格', () => {
    const s = createInitialGameState('mongol', 'style_a', { lifespanMode: 'immortal' });
    const jinGen = Object.values(s.generals).find(
      (g) => g.factionId === 'jin' && g.status === 'active'
    )!;
    const mongolGen = Object.values(s.generals).find(
      (g) => g.factionId === 'mongol' && g.status === 'active'
    )!;
    const zhongdu = s.cities.zhongdu;
    // 中都六個鄰格各放一支堵路部隊，使本城周邊無安全格。
    const neighbors = getNeighbors(zhongdu.col, zhongdu.row, s.mapCols, s.mapRows);
    expect(neighbors.length).toBe(6);
    const units: GameState['units'] = { ...s.units };
    neighbors.forEach((nb, i) => {
      units[`test_blocker_${i}`] = {
        id: `test_blocker_${i}`,
        name: '堵路部隊',
        type: 'mongol_light_cav',
        factionId: 'mongol',
        homeCityId: 'karakorum',
        generalId: mongolGen.id,
        col: nb.col,
        row: nb.row,
        ap: 6,
        maxAp: 6,
        strength: 100,
      };
    });
    units.test_retreat_unit = {
      id: 'test_retreat_unit',
      name: '守城騎軍',
      type: 'chinese_heavy_inf',
      factionId: 'jin',
      homeCityId: 'zhongdu',
      generalId: jinGen.id,
      col: zhongdu.col,
      row: zhongdu.row,
      ap: 6,
      maxAp: 6,
      strength: 500,
    };
    const cap = captureCity({ ...s, units }, 'zhongdu', 'mongol');
    expect(cap.ok).toBe(true);
    expect(cap.factionEliminated).toBe(false);
    const retreatCity = cap.state.cities[cap.retreatCityId!]!;
    const moved = cap.state.units.test_retreat_unit!;
    // 未疊到撤退城格，而是落在撤退城的某一鄰格（且該格非城格）。
    expect(moved.col === retreatCity.col && moved.row === retreatCity.row).toBe(false);
    expect(hexDistance(retreatCity, { col: moved.col, row: moved.row })).toBe(1);
    expect(cap.state.tiles[hexKey(moved.col, moved.row)]?.cityId).toBeFalsy();
  });

  it('最後一城陷落（勢力消滅）：君主必定被俘，其餘武將機率被俘／在野，殘留部隊商隊清除', () => {
    const s = makeLastCityState('kamakura', 'kamakura');
    const ruler = Object.values(s.generals).find(
      (g) => g.factionId === 'kamakura' && (g.isRuler || g.role === 'ruler')
    )!;
    const cap = captureCity(s, 'kamakura', 'mongol', { seed: 2026 });
    expect(cap.ok).toBe(true);
    expect(cap.factionEliminated).toBe(true);

    // 殘留部隊與商隊已清除
    expect(
      Object.values(cap.state.units).filter((u) => u.factionId === 'kamakura')
    ).toHaveLength(0);
    expect(
      Object.values(cap.state.caravans).filter((c) => c.factionId === 'kamakura')
    ).toHaveLength(0);

    // 君主必定被俘，且佇列第一位標記為君主
    expect(cap.capturedGeneralIds).toContain(ruler.id);
    const notice = cap.state.pendingCityCaptures?.[0]!;
    expect(notice.factionEliminated).toBe(true);
    expect(notice.requiresPlayerDisposal).toBe(true);
    expect(notice.captives[0].generalId).toBe(ruler.id);
    expect(notice.captives[0].isRuler).toBe(true);

    // 尚未處置完俘虜時禁止關閉視窗
    const blocked = dismissPendingCityCapture(cap.state);
    expect(blocked.ok).toBe(false);

    // 非君主武將同時存在被俘與在野（或至少在多種子下分流）
    let sawCaptured = false;
    let sawWandering = false;
    for (let seed = 1; seed <= 10; seed++) {
      const r = captureCity(s, 'kamakura', 'mongol', { seed });
      const nonRulerCap = r.capturedGeneralIds.filter((id) => id !== ruler.id);
      if (nonRulerCap.length > 0) sawCaptured = true;
      if (r.releasedGeneralNames.length > 0) sawWandering = true;
    }
    expect(sawCaptured).toBe(true);
    expect(sawWandering).toBe(true);
  });

  it('俘虜處置三選一（登用／放逐／處決）全部生效，且全數處置後才可關閉視窗', () => {
    let s = makeLastCityState('kamakura', 'kamakura');
    const ruler = Object.values(s.generals).find(
      (g) => g.factionId === 'kamakura' && (g.isRuler || g.role === 'ruler')
    )!;
    // 給君主掛一件寶物，測處決後寶物歸入城庫
    const trId = Object.keys(s.treasures)[0];
    s = {
      ...s,
      generals: { ...s.generals, [ruler.id]: { ...ruler, treasureIds: [trId] } },
      treasures: {
        ...s.treasures,
        [trId]: { ...s.treasures[trId], ownerGeneralId: ruler.id, cityId: null },
      },
    };
    const cap = captureCity(s, 'kamakura', 'mongol', { seed: 2026 });
    const notice = cap.state.pendingCityCaptures?.[0]!;
    expect(notice.captives.length).toBeGreaterThanOrEqual(2);

    let working = cap.state;
    // 第 1 位（君主）選擇處決
    const execRes = resolveCityCaptureCaptive(working, ruler.id, 'execute');
    expect(execRes.ok).toBe(true);
    working = execRes.state;
    expect(working.generals[ruler.id].status).toBe('deceased');
    expect(working.treasures[trId].ownerGeneralId).toBeNull();
    expect(working.treasures[trId].cityId).toBe('kamakura');

    // 其餘俘虜交替登用與放逐
    for (let i = 1; i < notice.captives.length; i++) {
      const c = notice.captives[i];
      const act = i % 2 === 1 ? 'recruit' : 'exile';
      const r = resolveCityCaptureCaptive(working, c.generalId, act);
      expect(r.ok).toBe(true);
      working = r.state;
      if (act === 'recruit') {
        expect(working.generals[c.generalId].status).toBe('active');
        expect(working.generals[c.generalId].factionId).toBe('mongol');
        expect(working.generals[c.generalId].loyalty).toBe(70);
      } else {
        expect(working.generals[c.generalId].status).toBe('wandering');
        expect(working.generals[c.generalId].factionId).toBeNull();
      }
    }

    const okDismiss = dismissPendingCityCapture(working);
    expect(okDismiss.ok).toBe(true);
    expect(okDismiss.state.pendingCityCaptures).toHaveLength(0);
  });

  it('AI 消滅另一勢力時自動放逐俘虜並仍通知玩家，無須玩家手動處置', () => {
    const s = makeLastCityState('kamakura', 'kamakura');
    const cap = captureCity(s, 'kamakura', 'song', { seed: 99 });
    expect(cap.ok).toBe(true);
    expect(cap.factionEliminated).toBe(true);
    const notice = cap.state.pendingCityCaptures?.[0]!;
    expect(notice.requiresPlayerDisposal).toBe(false);
    expect(notice.captives.every((c) => c.resolved === 'exile')).toBe(true);
    expect(dismissPendingCityCapture(cap.state).ok).toBe(true);
  });

  it('L12：待處置俘虜於年度壽命死亡時記為「已故」而非「已放逐」，且不可再處置', () => {
    // 歷史壽命模式（不用 makeLastCityState 的 immortal），鎌倉只剩一城。
    const base = createInitialGameState('mongol', 'style_a');
    const cities = { ...base.cities };
    for (const c of Object.values(cities)) {
      if (c.factionId === 'kamakura' && c.id !== 'kamakura') {
        cities[c.id] = { ...c, factionId: 'mongol' };
      }
    }
    const s: GameState = { ...base, cities };
    const cap = captureCity(s, 'kamakura', 'mongol', { seed: 2026 });
    expect(cap.ok).toBe(true);
    expect(cap.factionEliminated).toBe(true);
    const notice = cap.state.pendingCityCaptures?.[0]!;
    expect(notice.requiresPlayerDisposal).toBe(true);
    const victim = notice.captives.find((c) => !c.isRuler)!;
    expect(victim).toBeDefined();
    // 讓該俘虜於 1207 年壽終：把時間設到 1206 年 12 月下半月再 endTurn
    // （換年由 month/halfMonth 推進觸發，非 turn 數）。
    const dying: GameState = {
      ...cap.state,
      year: 1206,
      month: 12,
      halfMonth: 'late',
      generals: {
        ...cap.state.generals,
        [victim.generalId]: { ...cap.state.generals[victim.generalId], deathYear: 1207 },
      },
    };
    const after = endTurn(dying);
    expect(after.generals[victim.generalId].status).toBe('deceased');
    const afterNotice = after.pendingCityCaptures?.[0]!;
    const afterVictim = afterNotice.captives.find((c) => c.generalId === victim.generalId)!;
    expect(afterVictim.resolved).toBe('deceased');
    // 已故者不可再處置；其他未處置俘虜不受影響。
    expect(resolveCityCaptureCaptive(after, victim.generalId, 'recruit').ok).toBe(false);
    expect(
      afterNotice.captives.filter((c) => c.generalId !== victim.generalId && !c.resolved).length
    ).toBeGreaterThan(0);
  });

  it('migrateGameState 補齊 pendingCityCaptures 預設空陣列', () => {
    const s = createInitialGameState('mongol', 'style_a');
    const m = migrateGameState({ ...s, pendingCityCaptures: undefined });
    expect(m.pendingCityCaptures).toEqual([]);
  });

  it('勢力消滅後清除全圖所有殘餘舊勢力領土、歸零殘餘國庫並標記已滅亡，大城人口達百萬等級', () => {
    const s = makeLastCityState('kamakura', 'kamakura');
    expect(s.cities.linan.population).toBeGreaterThanOrEqual(1000000);
    expect(s.cities.bianjing.population).toBeGreaterThanOrEqual(700000);
    const cap = captureCity(s, 'kamakura', 'mongol', { seed: 42 });
    expect(cap.ok).toBe(true);
    expect(cap.factionEliminated).toBe(true);
    const orphaned = Object.values(cap.state.tiles).filter(
      (t) => t.ownerFactionId === 'kamakura'
    );
    expect(orphaned).toHaveLength(0);
    expect(cap.state.factions.kamakura.gold).toBe(0);
    expect(cap.state.factions.kamakura.food).toBe(0);
    expect(cap.state.factions.kamakura.rulerName).toBe('（已滅亡）');
  });

  it('全部 34 座初始都市規模等級與人口區間、上限及 Lv.1～Lv.5 升級門檻嚴格對齊', () => {
    const s = createInitialGameState('mongol', 'style_a');
    const cities = Object.values(s.cities);
    expect(cities.length).toBe(34);

    for (const city of cities) {
      expect(
        city.scale,
        `${city.name}(${city.id}) 人口 ${city.population} 應為 Lv.${getExpectedCityScaleForPopulation(city.population)}，實為 Lv.${city.scale}`
      ).toBe(getExpectedCityScaleForPopulation(city.population));
      expect(
        city.population,
        `${city.name}(${city.id}) 人口超過 Lv.${city.scale} 上限`
      ).toBeLessThanOrEqual(CITY_MAX_POP_BY_SCALE[city.scale]);
    }

    const base = s.cities.karakorum;
    expect(getCityUpgradeRequirement({ ...base, scale: 1, population: 249999 }).canUpgrade).toBe(false);
    expect(getCityUpgradeRequirement({ ...base, scale: 1, population: 250000 })).toMatchObject({
      canUpgrade: true,
      requiredPop: 250000,
    });
    expect(getCityUpgradeRequirement({ ...base, scale: 2, population: 499999 }).canUpgrade).toBe(false);
    expect(getCityUpgradeRequirement({ ...base, scale: 2, population: 500000 })).toMatchObject({
      canUpgrade: true,
      requiredPop: 500000,
    });
    expect(getCityUpgradeRequirement({ ...base, scale: 3, population: 749999 }).canUpgrade).toBe(false);
    expect(getCityUpgradeRequirement({ ...base, scale: 3, population: 750000 })).toMatchObject({
      canUpgrade: true,
      requiredPop: 750000,
    });
    expect(getCityUpgradeRequirement({ ...base, scale: 4, population: 999999 }).canUpgrade).toBe(false);
    expect(getCityUpgradeRequirement({ ...base, scale: 4, population: 1000000 })).toMatchObject({
      canUpgrade: true,
      requiredPop: 1000000,
    });
    expect(getCityUpgradeRequirement({ ...base, scale: 5, population: 1500000 }).canUpgrade).toBe(false);
  });

  it('resolveAllCityCaptureCaptives 可一次處置所有剩餘俘虜並允許關閉視窗', () => {
    const s = makeLastCityState('kamakura', 'kamakura');
    const cap = captureCity(s, 'kamakura', 'mongol', { seed: 2026 });
    const notice = cap.state.pendingCityCaptures?.[0]!;
    expect(notice.captives.length).toBeGreaterThanOrEqual(2);

    // 先單獨登用第 1 位（君主），剩餘交由一鍵全部登用
    const first = resolveCityCaptureCaptive(cap.state, notice.captives[0].generalId, 'recruit');
    expect(first.ok).toBe(true);
    expect(dismissPendingCityCapture(first.state).ok).toBe(false);

    const batch = resolveAllCityCaptureCaptives(first.state, 'recruit');
    expect(batch.ok).toBe(true);
    expect(
      batch.state.pendingCityCaptures?.[0]?.captives.every((c) => c.resolved === 'recruit')
    ).toBe(true);
    expect(dismissPendingCityCapture(batch.state).ok).toBe(true);
  });
});
