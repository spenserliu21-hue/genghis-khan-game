import { describe, expect, it } from 'vitest';
import { CULTURES } from '../../data/cultures';
import { CITY_SEEDS, FACTION_SEEDS } from '../../data/eurasiaMap';
import { HISTORICAL_GENERALS_400 } from '../../data/generals400';
import { SPECIALTIES } from '../../data/trade';
import { AI_CULTURE_PRIORITY_BY_CULTURE, STARTER_CULTURE_NODES_BY_CULTURE } from '../../data/cultureTree';
import { createInitialGameState, endTurn } from '../gameEngine';
import { makeGeneralLeaveFaction } from '../historicalEvents';

const byName = new Map(HISTORICAL_GENERALS_400.map((g) => [g.name, g]));

describe('Phase 3B-14 v10: Almohad + Mali (two new factions, West African circle)', () => {
  it('registers 15 factions and 42 cities', () => {
    expect(FACTION_SEEDS).toHaveLength(15);
    expect(CITY_SEEDS).toHaveLength(42);
    const state = createInitialGameState('mongol');
    expect(Object.keys(state.factions)).toHaveLength(15);
    expect(Object.keys(state.cities)).toHaveLength(42);
    expect(Object.keys(state.generals)).toHaveLength(676);
  });

  it('seeds the two new factions with the intended rulers, colours and resources', () => {
    const almohad = FACTION_SEEDS.find((f) => f.id === 'almohad')!;
    expect(almohad.color).toBe('#8c1f28');
    expect(almohad.rulerName).toBe('穆罕默德·納賽爾');
    expect(almohad.culture).toBe('islamic');
    expect(almohad.regionTag).toBe('north_africa');
    expect(almohad.gold).toBe(1300);
    expect(almohad.food).toBe(1400);
    const mali = FACTION_SEEDS.find((f) => f.id === 'mali')!;
    expect(mali.color).toBe('#2f6b3a');
    expect(mali.rulerName).toBe('松迪亞塔·凱塔');
    expect(mali.culture).toBe('west_african');
    expect(mali.regionTag).toBe('west_africa');
    expect(mali.gold).toBe(900);
    expect(mali.food).toBe(1100);
  });

  it('seeds the 8 new cities on passable terrain with distinct coordinates', () => {
    const state = createInitialGameState('mongol');
    for (const id of ['marrakech', 'fez', 'algiers', 'tunis', 'niani', 'kangaba', 'djenne', 'gao']) {
      const city = state.cities[id];
      expect(city).toBeDefined();
      const tile = state.tiles[`${city.col},${city.row}`];
      expect(tile).toBeDefined();
      expect(tile.cityId).toBe(id);
    }
    const coords = new Set(Object.values(state.cities).map((c) => `${c.col},${c.row}`));
    expect(coords.size).toBe(42);
  });

  it('adds the West African culture circle (badge green, not the draft gold)', () => {
    expect(Object.keys(CULTURES)).toHaveLength(14);
    expect(CULTURES.west_african.badgeColor).toBe('#2f6b3a');
    expect(CULTURES.west_african.badgeColor).not.toBe(CULTURES.mongol.badgeColor);
    expect(CULTURES.west_african.newCityNames).toContain('廷巴克圖');
    expect(CULTURES.islamic.newCityNames).toContain('錫吉勒馬薩');
    // 西非圈文化樹起手為商業＋農耕（不同領域）＋毒箭弓手（第三個起手，馬里開局自帶），AI 優先順序有西非行
    expect(STARTER_CULTURE_NODES_BY_CULTURE.west_african).toEqual(['merchant_guild', 'crop_rotation', 'poison_archer_node']);
    expect(AI_CULTURE_PRIORITY_BY_CULTURE.west_african[0]).toBe('poison_archer_node');
    expect(AI_CULTURE_PRIORITY_BY_CULTURE.west_african).toContain('merchant_guild');
    expect(AI_CULTURE_PRIORITY_BY_CULTURE.west_african).toContain('caravanserai_node');
  });

  it('grows the roster to 676 with 39 Almohad and 37 Mali generals, zero duplicates', () => {
    expect(HISTORICAL_GENERALS_400).toHaveLength(676);
    expect(new Set(HISTORICAL_GENERALS_400.map((g) => g.name)).size).toBe(676);
    expect(HISTORICAL_GENERALS_400.filter((g) => g.regionTag === 'north_africa')).toHaveLength(39);
    expect(HISTORICAL_GENERALS_400.filter((g) => g.regionTag === 'west_africa')).toHaveLength(37);
    // 達比安·孔代已依 Q4 移除（來源僅一部落格）；法奧尼·迪亞拉·孔代仍在
    expect(byName.get('達比安·孔代')).toBeUndefined();
    expect(byName.get('法奧尼·迪亞拉·孔代')).toBeDefined();
    // 鄰國補缺 9 位皆在名冊
    for (const name of [
      '葉海亞二世·瓦提克', '阿布·哈夫斯·奧馬爾一世', '阿布·法里斯', '伊本·馬赫福茲',
      '阿布·雅庫布·優素福·阿爾·納賽爾', '阿布·賽義德·奧斯曼·伊本·亞格穆拉森',
      '阿布·阿西達·穆罕默德二世', '扎·貝爾·法拉庫', '扎·亞西博伊',
    ]) {
      expect(byName.get(name)).toBeDefined();
    }
    // Q4：阿克薩塔夫只用此名；同名蘇丹以父名區分
    expect(byName.get('阿克薩塔夫')).toBeDefined();
    expect(byName.get('阿布·賽義德·奧斯曼一世')).toBeDefined();
    expect(byName.get('阿布·賽義德·奧斯曼·伊本·亞格穆拉森')).toBeDefined();
    // 傑內現有 2 位駐城武將（2027-01-01 移駐：多·曼薩·格內莫·迪亞拉、曼詹·貝雷特）
    expect(HISTORICAL_GENERALS_400.filter((g) => g.cityId === 'djenne')).toHaveLength(2);
  });

  it('adds 5 new specialties (44 total) with the intended seasons and values', () => {
    expect(Object.keys(SPECIALTIES)).toHaveLength(44);
    expect(SPECIALTIES.west_african_gold).toMatchObject({ baseValue: 230, peakSeason: 'winter' });
    expect(SPECIALTIES.atlas_silver).toMatchObject({ baseValue: 170, peakSeason: 'summer' });
    expect(SPECIALTIES.moroccan_leather).toMatchObject({ baseValue: 150, peakSeason: 'spring' });
    expect(SPECIALTIES.niger_salt).toMatchObject({ baseValue: 140, peakSeason: 'winter' });
    expect(SPECIALTIES.west_african_kola).toMatchObject({ baseValue: 120, peakSeason: 'autumn' });
    for (const spec of Object.values(SPECIALTIES)) {
      expect(CULTURES[spec.culture]).toBeTruthy();
    }
  });

  it('runs a full turn for both new factions without error', () => {
    for (const factionId of ['almohad', 'mali'] as const) {
      const state = createInitialGameState(factionId);
      const ruler = Object.values(state.generals).find(
        (g) => g.factionId === factionId && g.isRuler,
      )!;
      expect(ruler.status).toBe('active');
      const next = endTurn(state);
      expect(next.year).toBeGreaterThanOrEqual(state.year);
    }
  }, 20000);

  it('Mali generals do not mass-die in 1230 (death years extended 1241–1252)', () => {
    // 佔位卒年 1230 已延後：史實壽命模式下，1229 年冬末→1230 年春的年度生命週期
    // 不得讓 12 位馬里武將集體死亡（見設計稿第六節 N3）。
    const ids = [
      'gen_641', 'gen_642', 'gen_643', 'gen_644', 'gen_645', 'gen_646', 'gen_647',
      'gen_654', 'gen_655', 'gen_656', 'gen_657', 'gen_658',
    ];
    for (const id of ids) {
      const g = HISTORICAL_GENERALS_400.find((x) => x.id === id)!;
      expect(g.deathYear).toBeGreaterThan(1236);
    }
    const s = {
      ...createInitialGameState('mali'),
      year: 1229,
      season: 'winter' as const,
      month: 12,
      halfMonth: 'late' as const,
    };
    const after = endTurn(s);
    expect(after.year).toBe(1230);
    for (const id of ids) {
      expect(after.generals[id].status).not.toBe('deceased');
    }
    // 松迪亞塔（1255）與蘇馬巴（1240）亦在世
    expect(after.generals['gen_640'].status).toBe('active');
    expect(after.generals['gen_648'].status).not.toBe('deceased');
  }, 30000);
});

describe('makeGeneralLeaveFaction (v10, Q1 event effect)', () => {
  function stateWithActiveGeneral() {
    const state = createInitialGameState('almohad');
    const gen = Object.values(state.generals).find((g) => g.name === '穆罕默德·納賽爾')!;
    return { state, gen };
  }

  it('moves an active general to wandering with factionId null and detaches its unit', () => {
    const { state, gen } = stateWithActiveGeneral();
    // 君主帶隊：把一支單位交給他帶，再離隊
    const unit = Object.values(state.units).find(
      (u) => u.factionId === 'almohad' && u.type !== 'worker',
    );
    const withLeader = unit
      ? {
          ...state,
          units: { ...state.units, [unit.id]: { ...unit, generalId: gen.id } },
        }
      : state;
    const res = makeGeneralLeaveFaction(withLeader, gen.id);
    expect(res.ok).toBe(true);
    expect(res.note).toContain('脫離');
    const after = res.state.generals[gen.id];
    expect(after.status).toBe('wandering');
    expect(after.factionId).toBeNull();
    expect(after.role).toBe('wandering');
    expect(after.isRuler).toBe(false);
    // 君主忠誠豁免：離隊後忠誠降為 70（DEMOTED_LOYALTY）
    expect(after.loyalty).toBe(70);
    if (unit) expect(res.state.units[unit.id].generalId).toBeUndefined();
    // 原 state 不變（純函式）
    expect(state.generals[gen.id].status).toBe('active');
    expect(state.generals[gen.id].factionId).toBe('almohad');
  });

  it('refuses a non-active or missing general and leaves the state unchanged', () => {
    const { state } = stateWithActiveGeneral();
    const unborn = Object.values(state.generals).find(
      (g) => g.name === '阿布·優素福·雅庫布',
    )!;
    expect(unborn.status).toBe('unborn');
    const r1 = makeGeneralLeaveFaction(state, unborn.id);
    expect(r1.ok).toBe(false);
    expect(r1.state).toBe(state);
    const r2 = makeGeneralLeaveFaction(state, 'gen_999999');
    expect(r2.ok).toBe(false);
    expect(r2.state).toBe(state);
    // 已在野者亦拒絕
    const wandering = Object.values(state.generals).find(
      (g) => g.name === '葉海亞·伊本·加尼亞',
    )!;
    expect(wandering.status).toBe('wandering');
    const r3 = makeGeneralLeaveFaction(state, wandering.id);
    expect(r3.ok).toBe(false);
    expect(r3.state).toBe(state);
  });

  it('demotes a non-ruler active general to wandering but keeps a non-exempt loyalty', () => {
    const state = createInitialGameState('almohad');
    const gen = Object.values(state.generals).find((g) => g.name === '阿布·穆罕默德·伊本·阿比·哈夫斯')!;
    expect(gen.status).toBe('active');
    expect(gen.isRuler).toBe(false);
    const before = gen.loyalty;
    const res = makeGeneralLeaveFaction(state, gen.id);
    expect(res.ok).toBe(true);
    expect(res.state.generals[gen.id].status).toBe('wandering');
    expect(res.state.generals[gen.id].factionId).toBeNull();
    expect(res.state.generals[gen.id].loyalty).toBe(before);
  });
});
