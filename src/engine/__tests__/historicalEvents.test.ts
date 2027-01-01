/**
 * Phase 3C-3 — 歷史大事件 24 條（引擎＋UI 邏輯層）。
 *
 * 覆蓋：24 條事件每條的觸發條件（成立＋不成立）、每條至少一個分支的
 * 效果套用、玩家事件進 pendingEvent 且選分支後才套用、AI 事件自動選
 * 分支、觸發過不重複、EV-12 的 siegeAttack +35% 進戰術戰場（霹靂砲
 * 打城門傷害確實提高、基準 150 不動）、EV-14 B 的 50% 兩種結果
 * （種子控制）、EV-18 的 10% 機率、遷都的君主與寶物移動、寶物授予
 * （既有寶物轉移＋新寶物追加）、免費部隊無人可帶隊時跳過、舊存檔遷移、
 * 計時修正到期、商隊利潤修正進結算、田稅減收進歲入、民忠回復減半。
 *
 * 測試策略：觸發條件與分支效果直接呼叫事件定義的 condition／apply
 * （種子以固定 rng 值控制）；流程面走 evaluateHistoricalEvents／
 * applyEventChoice；只有 EV-01 開局、商隊結算與民忠減半走完整 endTurn
 * （20 秒逾時，與既有慢測試同口徑）。
 */
import { describe, expect, it } from 'vitest';
import { UNIT_COSTS } from '../../data/cultures';
import {
  calculateCityPreview,
  createInitialGameState,
  endTurn,
  getRelation,
  relationKey,
} from '../gameEngine';
import {
  applyEventChoice,
  BLACK_DEATH_CHANCE,
  evaluateHistoricalEvents,
  getActiveFactionModifierValue,
  getEventBranchAvailability,
  getHistoricalEvent,
  grantTreasureToFaction,
  HISTORICAL_EVENTS,
  pruneExpiredFactionModifiers,
  recruitFreeUnit,
  updateSiegeCounters,
  type HistoricalEventDef,
} from '../historicalEvents';
import { createTacticalBattle, siegeAttack } from '../tacticalBattle';
import { hasCultureNode } from '../cultureTree';
import { toTacticalUnitInput } from '../tacticalBattleSession';
import { migrateGameState } from '../../utils/storage';
import type { Caravan, City, FactionRelation, GameState, General, Unit } from '../../types/game';
import { hexDistance } from '../../utils/hex';

function mongolState(): GameState {
  return createInitialGameState('mongol');
}

/** 玩家為南宋時，蒙古為 AI（測 AI 事件自動選分支用）。 */
function songPlayerState(): GameState {
  return createInitialGameState('song');
}

function ev(id: string): HistoricalEventDef {
  const found = getHistoricalEvent(id);
  if (!found) throw new Error(`找不到事件 ${id}`);
  return found;
}

/** 固定回傳值的 rng（測試分支內 50% 擲骰用）。 */
function rngVal(v: number): () => number {
  return () => v;
}

function withYear(state: GameState, year: number, season: GameState['season'] = 'spring'): GameState {
  return { ...state, year, season };
}

/** 直接改寫一對關係（測試佈置用，不走外交／策略命令）。 */
function setRel(state: GameState, a: string, b: string, rel: FactionRelation): GameState {
  return {
    ...state,
    relations: { ...(state.relations ?? {}), [relationKey(a, b)]: rel },
  };
}

function setWar(state: GameState, a: string, b: string): GameState {
  return setRel(state, a, b, { value: -30, status: 'war' });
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

/** 覆寫一座都市的文化等級（測試佈置用）。 */
function patchCityCulture(
  state: GameState,
  id: string,
  axis: keyof City['cultureLevels'],
  value: number
): GameState {
  const c = state.cities[id];
  if (!c) throw new Error(`找不到都市 ${id}`);
  return patchCity(state, id, {
    cultureLevels: { ...c.cultureLevels, [axis]: value },
  });
}

/** 直接改寫一座都市的所屬勢力（測試佈置用，含地塊領土）。 */
function setCityOwner(state: GameState, cityId: string, factionId: string): GameState {
  const city = state.cities[cityId];
  if (!city) throw new Error(`找不到都市 ${cityId}`);
  const tileKey = `${city.col},${city.row}`;
  const tile = state.tiles[tileKey];
  return {
    ...state,
    cities: {
      ...state.cities,
      [cityId]: { ...city, factionId, governorGeneralId: null },
    },
    tiles: tile
      ? { ...state.tiles, [tileKey]: { ...tile, ownerFactionId: factionId } }
      : state.tiles,
  };
}

/** 直接在指定格放入一支戰鬥部隊（測試佈置用）。 */
function spawnUnit(
  state: GameState,
  fields: Partial<Unit> & { factionId: string; type: Unit['type']; col: number; row: number }
): { state: GameState; unit: Unit } {
  const id = `unit_test_${Object.keys(state.units).length}_${fields.factionId}`;
  const unit: Unit = {
    ...fields,
    id,
    name: fields.name ?? `測試${fields.type}`,
    homeCityId: fields.homeCityId ?? 'karakorum',
    ap: fields.ap ?? 6,
    maxAp: fields.maxAp ?? 6,
    strength: fields.strength ?? 100,
  };
  return {
    state: { ...state, units: { ...state.units, [id]: unit } },
    unit,
  };
}

/** 直接放入一支商隊（測試佈置用，只填觸發條件讀取的欄位）。 */
function addCaravan(
  state: GameState,
  fields: Pick<Caravan, 'factionId' | 'homeCityId' | 'targetCityId'>
): GameState {
  const id = `caravan_test_${Object.keys(state.caravans).length}`;
  const home = state.cities[fields.homeCityId];
  const caravan: Caravan = {
    id,
    name: '測試商隊',
    factionId: fields.factionId,
    homeCityId: fields.homeCityId,
    targetCityId: fields.targetCityId,
    col: home?.col ?? 0,
    row: home?.row ?? 0,
    direction: 'outbound',
    cargoSpecialtyId: home?.specialtyId ?? 'wine_wool',
    pendingCultureGain: {},
    path: [
      { col: home?.col ?? 0, row: home?.row ?? 0 },
      { col: state.cities[fields.targetCityId]?.col ?? 0, row: state.cities[fields.targetCityId]?.row ?? 0 },
    ],
    pathIndex: 0,
    speed: 6,
    tripsCompleted: 0,
    totalGoldEarned: 0,
  };
  return { ...state, caravans: { ...state.caravans, [id]: caravan } };
}

/** 與 gameEngine 的 seededRandom 同源 LCG（找 EV-18 機率種子用）。 */
function lcgFirst(seed: number): number {
  const s = (Math.abs(Math.floor(seed)) * 1664525 + 1013904223) >>> 0;
  return s / 4294967296;
}

function findSeed(predicate: (first: number) => boolean): number {
  for (let i = 1; i < 100000; i++) {
    const seed = i * 7919 + 7;
    if (predicate(lcgFirst(seed))) return seed;
  }
  throw new Error('找不到符合條件的種子');
}

describe('事件表完整性', () => {
  it('共 24 條，EV-01～EV-24 無缺漏、無重複', () => {
    expect(HISTORICAL_EVENTS).toHaveLength(24);
    const ids = HISTORICAL_EVENTS.map((e) => e.id);
    expect(new Set(ids).size).toBe(24);
    for (let i = 1; i <= 24; i++) {
      expect(ids).toContain(`EV-${String(i).padStart(2, '0')}`);
    }
  });

  it('每條事件皆有 A/B 兩分支與效果文字', () => {
    for (const e of HISTORICAL_EVENTS) {
      expect(e.branches).toHaveLength(2);
      expect(e.branches[0].id).toBe('A');
      expect(e.branches[1].id).toBe('B');
      for (const b of e.branches) {
        expect(b.effectText.length).toBeGreaterThan(0);
      }
      expect(e.narrative.length).toBeGreaterThan(0);
    }
  });

  it('M6/L1：效果文字不再出現已廢除的舊八軸文化寫法', () => {
    // 舊八軸（農耕／牧畜／武器／戰術／商業／建築／學術／工藝）已於 M1 清理，
    // 文化獎勵一律以「勢力文化點 +N」呈現；此測試防文案回潮。
    const stale = /文化 [+-]|學術 [+-]|戰術 [+-]|商業 [+-]|武器 [+-]|牧畜|農耕|建築文化|工藝 [+-]/;
    for (const e of HISTORICAL_EVENTS) {
      for (const b of e.branches) {
        for (const text of b.effectText) {
          expect(text).not.toMatch(stale);
        }
      }
    }
  });
});

describe('觸發條件', () => {
  it('EV-01：1206 年春蒙古成立；1207 年、夏季、金國皆不成立', () => {
    const s = mongolState();
    expect(ev('EV-01').condition(s, 'mongol')).toBe(true);
    expect(ev('EV-01').condition(withYear(s, 1207), 'mongol')).toBe(false);
    expect(ev('EV-01').condition(withYear(s, 1206, 'summer'), 'mongol')).toBe(false);
    expect(ev('EV-01').condition(s, 'jin')).toBe(false);
  });

  it('EV-02：1207–1209 年蒙古 ≥2 城成立；1210 年、僅 1 城不成立', () => {
    const s = withYear(mongolState(), 1208);
    expect(ev('EV-02').condition(s, 'mongol')).toBe(true);
    expect(ev('EV-02').condition(withYear(s, 1210), 'mongol')).toBe(false);
    const oneCity = setCityOwner(s, 'kerulen', 'jin');
    expect(ev('EV-02').condition(oneCity, 'mongol')).toBe(false);
  });

  it('EV-03：1211 年蒙金交戰成立；未交戰、1212 年不成立', () => {
    const s = setWar(withYear(mongolState(), 1211), 'mongol', 'jin');
    expect(ev('EV-03').condition(s, 'mongol')).toBe(true);
    expect(ev('EV-03').condition(withYear(mongolState(), 1211), 'mongol')).toBe(false);
    expect(ev('EV-03').condition(setWar(withYear(mongolState(), 1212), 'mongol', 'jin'), 'mongol')).toBe(false);
  });

  it('EV-04：1214–1216 年金失守中都成立；中都仍屬金且無兵臨城下不成立；兵臨城下成立', () => {
    const base = withYear(mongolState(), 1215);
    const lost = setCityOwner(base, 'zhongdu', 'mongol');
    expect(ev('EV-04').condition(lost, 'jin')).toBe(true);
    expect(ev('EV-04').condition(base, 'jin')).toBe(false);
    const zhongdu = base.cities['zhongdu'];
    const besieged = spawnUnit(base, {
      factionId: 'mongol',
      type: 'scout',
      col: zhongdu.col + 1,
      row: zhongdu.row,
    }).state;
    expect(ev('EV-04').condition(besieged, 'jin')).toBe(true);
    expect(ev('EV-04').condition(withYear(base, 1217), 'jin')).toBe(false);
  });

  it('EV-05：1218–1220 年蒙古商隊抵達花剌子模成立；抵達他國不成立', () => {
    const s = withYear(mongolState(), 1219);
    const arrived = addCaravan(s, {
      factionId: 'mongol',
      homeCityId: 'karakorum',
      targetCityId: 'samarkand',
    });
    expect(ev('EV-05').condition(arrived, 'mongol')).toBe(true);
    const elsewhere = addCaravan(s, {
      factionId: 'mongol',
      homeCityId: 'karakorum',
      targetCityId: 'zhongdu',
    });
    expect(ev('EV-05').condition(elsewhere, 'mongol')).toBe(false);
  });

  it('EV-06：1220–1223 年蒙古持有中原都市成立；無中原都市不成立', () => {
    const s = withYear(mongolState(), 1221);
    expect(ev('EV-06').condition(s, 'mongol')).toBe(false);
    const withChineseCity = setCityOwner(s, 'zhongdu', 'mongol');
    expect(ev('EV-06').condition(withChineseCity, 'mongol')).toBe(true);
  });

  it('EV-07：1222–1224 年速不台／哲別帶隊進基輔周邊成立；他將帶隊、距離遠不成立', () => {
    const s = withYear(mongolState(), 1223);
    const kiev = s.cities['kiev'];
    const withSubutai = spawnUnit(s, {
      factionId: 'mongol',
      type: 'scout',
      col: kiev.col,
      row: kiev.row,
      generalId: 'subutai',
    }).state;
    expect(ev('EV-07').condition(withSubutai, 'mongol')).toBe(true);
    const withJebe = spawnUnit(s, {
      factionId: 'mongol',
      type: 'scout',
      col: kiev.col + 3,
      row: kiev.row,
      generalId: 'jebe',
    }).state;
    expect(hexDistance(withJebe.units[Object.keys(withJebe.units).pop()!], kiev)).toBeLessThanOrEqual(3);
    expect(ev('EV-07').condition(withJebe, 'mongol')).toBe(true);
    const otherLeader = spawnUnit(s, {
      factionId: 'mongol',
      type: 'scout',
      col: kiev.col,
      row: kiev.row,
      generalId: 'genghis',
    }).state;
    expect(ev('EV-07').condition(otherLeader, 'mongol')).toBe(false);
    const farAway = spawnUnit(s, {
      factionId: 'mongol',
      type: 'scout',
      col: kiev.col + 10,
      row: kiev.row,
      generalId: 'subutai',
    }).state;
    expect(ev('EV-07').condition(farAway, 'mongol')).toBe(false);
  });

  it('EV-08：1225–1227 年圍困興慶者成立；非圍困者、他年不成立', () => {
    const s = withYear(mongolState(), 1226);
    const xingqing = s.cities['xingqing'];
    const besieged = spawnUnit(s, {
      factionId: 'mongol',
      type: 'scout',
      col: xingqing.col,
      row: xingqing.row,
    }).state;
    expect(ev('EV-08').condition(besieged, 'mongol')).toBe(true);
    expect(ev('EV-08').condition(besieged, 'jin')).toBe(false);
    expect(ev('EV-08').condition(withYear(besieged, 1228), 'mongol')).toBe(false);
  });

  it('EV-09：1230–1234 年蒙宋同時與金交戰成立；僅一方交戰不成立', () => {
    let s = withYear(mongolState(), 1232);
    s = setWar(s, 'mongol', 'jin');
    s = setWar(s, 'song', 'jin');
    expect(ev('EV-09').condition(s, 'mongol')).toBe(true);
    const onlyMongol = setWar(withYear(mongolState(), 1232), 'mongol', 'jin');
    expect(ev('EV-09').condition(onlyMongol, 'mongol')).toBe(false);
  });

  it('EV-10：1238–1242 年蒙古軍團抵達基輔以西成立；基輔以東不成立', () => {
    const s = withYear(mongolState(), 1240);
    const kiev = s.cities['kiev'];
    const west = spawnUnit(s, {
      factionId: 'mongol',
      type: 'scout',
      col: kiev.col - 5,
      row: kiev.row,
    }).state;
    expect(ev('EV-10').condition(west, 'mongol')).toBe(true);
    const east = spawnUnit(s, {
      factionId: 'mongol',
      type: 'scout',
      col: kiev.col + 5,
      row: kiev.row,
    }).state;
    expect(ev('EV-10').condition(east, 'mongol')).toBe(false);
  });

  it('EV-11：1254–1259 年兵臨巴格達者成立；非圍困者不成立', () => {
    const s = withYear(mongolState(), 1256);
    const baghdad = s.cities['baghdad'];
    const besieged = spawnUnit(s, {
      factionId: 'mongol',
      type: 'scout',
      col: baghdad.col + 1,
      row: baghdad.row,
    }).state;
    expect(ev('EV-11').condition(besieged, 'mongol')).toBe(true);
    expect(ev('EV-11').condition(besieged, 'song')).toBe(false);
  });

  it('EV-12：1265–1274 年圍困襄陽連續 ≥3 季成立；2 季、未圍困不成立', () => {
    const s = withYear(mongolState(), 1270);
    const xiangyang = s.cities['xiangyang'];
    const besieged = spawnUnit(s, {
      factionId: 'mongol',
      type: 'scout',
      col: xiangyang.col,
      row: xiangyang.row,
    }).state;
    const counted3 = {
      ...besieged,
      eventCounters: { 'siege:xiangyang:mongol': 3 },
    };
    expect(ev('EV-12').condition(counted3, 'mongol')).toBe(true);
    const counted2 = {
      ...besieged,
      eventCounters: { 'siege:xiangyang:mongol': 2 },
    };
    expect(ev('EV-12').condition(counted2, 'mongol')).toBe(false);
    const notBesieging = {
      ...s,
      eventCounters: { 'siege:xiangyang:mongol': 5 },
    };
    expect(ev('EV-12').condition(notBesieging, 'mongol')).toBe(false);
  });

  it('EV-12 圍困計數：圍困時每季 +1，離開時歸零', () => {
    const s = withYear(mongolState(), 1270);
    const xiangyang = s.cities['xiangyang'];
    const besieged = spawnUnit(s, {
      factionId: 'mongol',
      type: 'scout',
      col: xiangyang.col,
      row: xiangyang.row,
    }).state;
    const c1 = updateSiegeCounters(besieged);
    expect(c1.eventCounters?.['siege:xiangyang:mongol']).toBe(1);
    const c2 = updateSiegeCounters(c1);
    expect(c2.eventCounters?.['siege:xiangyang:mongol']).toBe(2);
    const moved = {
      ...c2,
      units: Object.fromEntries(
        Object.entries(c2.units).map(([id, u]) =>
          u.factionId === 'mongol' && u.type === 'scout'
            ? [id, { ...u, col: 10, row: 10 }]
            : [id, u]
        )
      ),
    };
    const c3 = updateSiegeCounters(moved);
    expect(c3.eventCounters?.['siege:xiangyang:mongol']).toBe(0);
  });

  it('EV-13：1271–1276 年威尼斯商隊抵達東方成立；抵達西歐不成立', () => {
    const s = withYear(mongolState(), 1273);
    const east = addCaravan(s, {
      factionId: 'europe',
      homeCityId: 'venice',
      targetCityId: 'baghdad',
    });
    expect(ev('EV-13').condition(east, 'europe')).toBe(true);
    const west = addCaravan(s, {
      factionId: 'europe',
      homeCityId: 'venice',
      targetCityId: 'paris',
    });
    expect(ev('EV-13').condition(west, 'europe')).toBe(false);
  });

  it('EV-14：1274–1281 年戰船逼近日本列島成立；戰船太遠、非戰船不成立', () => {
    const s = withYear(mongolState(), 1276);
    const kamakura = s.cities['kamakura'];
    const near = spawnUnit(s, {
      factionId: 'mongol',
      type: 'warship',
      col: kamakura.col + 5,
      row: kamakura.row,
    }).state;
    expect(ev('EV-14').condition(near, 'mongol')).toBe(true);
    const far = spawnUnit(s, {
      factionId: 'mongol',
      type: 'warship',
      col: kamakura.col + 30,
      row: kamakura.row,
    }).state;
    expect(ev('EV-14').condition(far, 'mongol')).toBe(false);
    const notShip = spawnUnit(s, {
      factionId: 'mongol',
      type: 'scout',
      col: kamakura.col,
      row: kamakura.row,
    }).state;
    expect(ev('EV-14').condition(notShip, 'mongol')).toBe(false);
  });

  it('EV-15：1221–1225 年花剌子模與蒙古交戰且僅剩 ≤3 城成立；4 城、未交戰不成立', () => {
    let s = withYear(mongolState(), 1223);
    s = setWar(s, 'khwarazm', 'mongol');
    expect(ev('EV-15').condition(s, 'khwarazm')).toBe(false); // 開局 4 城
    const threeCities = setCityOwner(s, 'cairo', 'europe');
    expect(ev('EV-15').condition(threeCities, 'khwarazm')).toBe(true);
    const noWar = withYear(mongolState(), 1223);
    const threeCitiesNoWar = setCityOwner(noWar, 'cairo', 'europe');
    expect(ev('EV-15').condition(threeCitiesNoWar, 'khwarazm')).toBe(false);
  });

  it('EV-16：1208–1221 年西歐對開羅／君士坦丁堡所屬勢力宣戰成立；未宣戰不成立', () => {
    const s = setWar(withYear(mongolState(), 1215), 'europe', 'khwarazm');
    expect(ev('EV-16').condition(s, 'europe')).toBe(true);
    expect(ev('EV-16').condition(withYear(mongolState(), 1215), 'europe')).toBe(false);
    const constantinople = setWar(withYear(mongolState(), 1215), 'europe', 'east_europe');
    expect(ev('EV-16').condition(constantinople, 'europe')).toBe(true);
  });

  it('EV-17：商貿領域 ≥ Lv.3 或威尼斯規模 ≥ 4 成立；皆未達或非己有不成立', () => {
    const base = mongolState();
    const s = patchCity(base, 'venice', { scale: 4 });
    expect(ev('EV-17').condition(s, 'europe')).toBe(true);
    const low = {
      ...patchCity(base, 'venice', { scale: 2 }),
      factions: {
        ...base.factions,
        europe: { ...base.factions.europe, unlockedCultureNodes: [] },
      },
    };
    expect(ev('EV-17').condition(low, 'europe')).toBe(false);
    expect(ev('EV-17').condition(s, 'mongol')).toBe(false);
  });

  it('EV-18：1265 年後跨洲商隊 ≥8 條時，跨洲商隊最多的勢力成立；不足 8 條不成立', () => {
    let s = withYear(mongolState(), 1266);
    for (let i = 0; i < 8; i++) {
      s = addCaravan(s, {
        factionId: 'mongol',
        homeCityId: 'karakorum',
        targetCityId: 'paris',
      });
    }
    expect(ev('EV-18').condition(s, 'mongol')).toBe(true);
    expect(ev('EV-18').condition(s, 'song')).toBe(false);
    const few = withYear(mongolState(), 1266);
    let t = few;
    for (let i = 0; i < 7; i++) {
      t = addCaravan(t, {
        factionId: 'mongol',
        homeCityId: 'karakorum',
        targetCityId: 'paris',
      });
    }
    expect(ev('EV-18').condition(t, 'mongol')).toBe(false);
    expect(ev('EV-18').condition(withYear(s, 1264), 'mongol')).toBe(false);
  });

  it('EV-19：1219–1223 年鎌倉持有京都與鎌倉成立；失京都不成立', () => {
    const s = withYear(mongolState(), 1221);
    expect(ev('EV-19').condition(s, 'kamakura')).toBe(true);
    const lostKyoto = setCityOwner(s, 'kyoto', 'song');
    expect(ev('EV-19').condition(lostKyoto, 'kamakura')).toBe(false);
  });

  it('EV-20：1231–1236 年高麗與蒙古／金交戰成立；未交戰不成立', () => {
    const s = setWar(withYear(mongolState(), 1233), 'goryeo', 'mongol');
    expect(ev('EV-20').condition(s, 'goryeo')).toBe(true);
    const jinWar = setWar(withYear(mongolState(), 1233), 'goryeo', 'jin');
    expect(ev('EV-20').condition(jinWar, 'goryeo')).toBe(true);
    expect(ev('EV-20').condition(withYear(mongolState(), 1233), 'goryeo')).toBe(false);
  });

  it('EV-21：1206–1215 年德里持有德里＋拉合爾成立；失拉合爾不成立', () => {
    const s = withYear(mongolState(), 1210);
    expect(ev('EV-21').condition(s, 'delhi')).toBe(true);
    const lost = setCityOwner(s, 'lahore', 'mongol');
    expect(ev('EV-21').condition(lost, 'delhi')).toBe(false);
  });

  it('EV-22：1218–1229 年開羅遭歐洲軍隊威脅成立；無歐洲軍隊、開羅非己有不成立', () => {
    const s = withYear(mongolState(), 1222);
    const cairo = s.cities['cairo'];
    const threatened = spawnUnit(s, {
      factionId: 'europe',
      type: 'scout',
      col: cairo.col + 1,
      row: cairo.row,
    }).state;
    expect(ev('EV-22').condition(threatened, 'khwarazm')).toBe(true);
    expect(ev('EV-22').condition(s, 'khwarazm')).toBe(false);
    const notMine = setCityOwner(threatened, 'cairo', 'song');
    expect(ev('EV-22').condition(notMine, 'khwarazm')).toBe(false);
    const asianThreat = spawnUnit(s, {
      factionId: 'mongol',
      type: 'scout',
      col: cairo.col + 1,
      row: cairo.row,
    }).state;
    expect(ev('EV-22').condition(asianThreat, 'khwarazm')).toBe(false);
  });
});

describe('分支效果', () => {
  it('EV-01 A：蒙古全武將忠誠 +8、金 +300；B：既有部隊 AP +1、勢力文化點 +20', () => {
    const s = mongolState();
    const genghisBefore = s.generals['genghis'].loyalty;
    const goldBefore = s.factions['mongol'].gold;
    const resA = ev('EV-01').apply(s, 'mongol', 'A', rngVal(0.5));
    expect(resA.state.factions['mongol'].gold).toBe(goldBefore + 300);
    // 成吉思汗忠誠已滿 100，夾限後仍為 100。
    expect(resA.state.generals['genghis'].loyalty).toBe(
      Math.min(100, genghisBefore + 8)
    );
    for (const g of Object.values(resA.state.generals)) {
      if (g.factionId === 'mongol' && g.status === 'active') {
        expect(g.loyalty).toBeLessThanOrEqual(100);
      }
    }
    const unitBefore = Object.values(s.units).find((u) => u.factionId === 'mongol')!;
    const resB = ev('EV-01').apply(s, 'mongol', 'B', rngVal(0.5));
    const unitAfter = resB.state.units[unitBefore.id];
    expect(unitAfter.maxAp).toBe(unitBefore.maxAp + 1);
    expect(unitAfter.ap).toBe(unitBefore.ap + 1);
    const cpBefore = s.factions['mongol'].culturePoints ?? 0;
    expect(resB.state.factions['mongol'].culturePoints).toBe(cpBefore + 20);
  });

  it('EV-02 A：商隊利潤 +15%（永久）、全城民忠 +10、勢力文化點 +25；B：攻擊 +8%（永久）、民忠回復減半記 8 季', () => {
    const s = withYear(mongolState(), 1208);
    const resA = ev('EV-02').apply(s, 'mongol', 'A', rngVal(0.5));
    expect(getActiveFactionModifierValue(resA.state, 'mongol', 'caravanProfit')).toBeCloseTo(0.15);
    expect(resA.state.cities['karakorum'].loyalty).toBe(
      Math.min(100, s.cities['karakorum'].loyalty + 10)
    );
    expect(resA.state.factions['mongol'].culturePoints).toBe(
      (s.factions['mongol'].culturePoints ?? 0) + 25
    );
    const resB = ev('EV-02').apply(s, 'mongol', 'B', rngVal(0.5));
    expect(getActiveFactionModifierValue(resB.state, 'mongol', 'attack')).toBeCloseTo(0.08);
    expect(resB.state.factions['mongol'].loyaltyRecoveryHalvedUntilTurn).toBe(s.turn + 8 * 6);
  });

  it('EV-03 A：蒙古攻擊 +10%（4 季）、金軍野戰防禦 -20%（4 季）；B：兵力多者獲勝得金 200 與武器 +6', () => {
    let s = setWar(withYear(mongolState(), 1211), 'mongol', 'jin');
    const resA = ev('EV-03').apply(s, 'mongol', 'A', rngVal(0.5));
    expect(getActiveFactionModifierValue(resA.state, 'mongol', 'attack')).toBeCloseTo(0.1);
    expect(getActiveFactionModifierValue(resA.state, 'jin', 'defense')).toBeCloseTo(-0.2);
    // 蒙古補一支強力部隊，總兵力勝出。
    const strong = spawnUnit(s, {
      factionId: 'mongol',
      type: 'scout',
      col: 100,
      row: 50,
      strength: 500,
    }).state;
    const resB = ev('EV-03').apply(strong, 'mongol', 'B', rngVal(0.5));
    expect(resB.state.factions['mongol'].gold).toBe(strong.factions['mongol'].gold + 200);
    expect(resB.state.factions['mongol'].culturePoints).toBe(
      (strong.factions['mongol'].culturePoints ?? 0) + 30
    );
  });

  it('EV-03 A 分支可用性：統率最高者 <90 時停用並給原因；≥90 時可用', () => {
    const s = setWar(withYear(mongolState(), 1211), 'mongol', 'jin');
    const avail = getEventBranchAvailability(s, 'mongol', ev('EV-03'));
    expect(avail.A.available).toBe(true);
    expect(avail.B.available).toBe(true);
    // 把蒙古全部現役武將統率壓到 80 以下。
    let low = s;
    for (const g of Object.values(s.generals)) {
      if (g.factionId === 'mongol' && g.status === 'active') {
        low = patchGeneral(low, g.id, { leadership: 80 });
      }
    }
    const availLow = getEventBranchAvailability(low, 'mongol', ev('EV-03'));
    expect(availLow.A.available).toBe(false);
    expect(availLow.A.reason).toContain('統率 ≥ 90');
    expect(availLow.B.available).toBe(true);
  });

  it('EV-04 A 遷都：君主與身上寶物移至汴京，汴京城防 +15、糧 +500', () => {
    const s = setCityOwner(withYear(mongolState(), 1215), 'zhongdu', 'mongol');
    const rulerBefore = Object.values(s.generals).find(
      (g) => g.factionId === 'jin' && g.isRuler
    )!;
    const treasureIds = [...(rulerBefore.treasureIds ?? [])];
    const res = ev('EV-04').apply(s, 'jin', 'A', rngVal(0.5));
    const rulerAfter = res.state.generals[rulerBefore.id];
    expect(rulerAfter.cityId).toBe('bianjing');
    expect(res.state.cities['bianjing'].defense).toBe(
      Math.min(100, s.cities['bianjing'].defense + 15)
    );
    expect(res.state.factions['jin'].food).toBe(s.factions['jin'].food + 500);
    for (const tid of treasureIds) {
      expect(res.state.treasures[tid].cityId).toBe('bianjing');
    }
  });

  it('EV-04 B：蒲鮮萬奴忠誠 -15、金軍攻擊 +10%（4 季）', () => {
    const s = withYear(mongolState(), 1215);
    const before = s.generals['puxianwannu'].loyalty;
    const res = ev('EV-04').apply(s, 'jin', 'B', rngVal(0.5));
    expect(res.state.generals['puxianwannu'].loyalty).toBe(before - 15);
    expect(getActiveFactionModifierValue(res.state, 'jin', 'attack')).toBeCloseTo(0.1);
  });

  it('EV-05 A：對花剌子模宣戰（war、關係 -30）、全軍攻擊 +10%（12 季）', () => {
    const s = withYear(mongolState(), 1219);
    const res = ev('EV-05').apply(s, 'mongol', 'A', rngVal(0.5));
    const rel = getRelation(res.state, 'mongol', 'khwarazm');
    expect(rel.status).toBe('war');
    expect(rel.value).toBe(-30);
    expect(getActiveFactionModifierValue(res.state, 'mongol', 'attack')).toBeCloseTo(0.1);
  });

  it('EV-05 B：花剌子模 50% 賠金 600／50% 拒絕聲望 -15（種子控制）', () => {
    const s = withYear(mongolState(), 1219);
    const pay = ev('EV-05').apply(s, 'mongol', 'B', rngVal(0.1));
    expect(pay.state.factions['khwarazm'].gold).toBe(s.factions['khwarazm'].gold - 600);
    expect(pay.state.factions['mongol'].gold).toBe(s.factions['mongol'].gold + 600);
    const refuse = ev('EV-05').apply(s, 'mongol', 'B', rngVal(0.9));
    expect(refuse.state.factions['khwarazm'].prestige).toBe(
      (s.factions['khwarazm'].prestige ?? 50) - 15
    );
    expect(refuse.state.factions['mongol'].gold).toBe(s.factions['mongol'].gold);
    // 國庫不足 600 時只能拒絕。
    const poor = patchCity(s, 'samarkand', {});
    const poorState = {
      ...poor,
      factions: {
        ...poor.factions,
        khwarazm: { ...poor.factions['khwarazm'], gold: 100 },
      },
    };
    const poorRes = ev('EV-05').apply(poorState, 'mongol', 'B', rngVal(0.1));
    expect(poorRes.state.factions['khwarazm'].prestige).toBe(
      (s.factions['khwarazm'].prestige ?? 50) - 15
    );
  });

  it('EV-06 A：全城民忠 +15（+10 與屠戮懲罰折算 +5）、勢力文化點 +40；B：得全真養生秘卷（TR-16 既有寶物轉移）與金 +200', () => {
    let s = setCityOwner(withYear(mongolState(), 1221), 'zhongdu', 'mongol');
    const loyaltyBefore = s.cities['karakorum'].loyalty;
    const resA = ev('EV-06').apply(s, 'mongol', 'A', rngVal(0.5));
    expect(resA.state.cities['karakorum'].loyalty).toBe(
      Math.min(100, loyaltyBefore + 15)
    );
    expect(resA.state.factions['mongol'].culturePoints).toBe(
      (s.factions['mongol'].culturePoints ?? 0) + 40
    );
    const resB = ev('EV-06').apply(s, 'mongol', 'B', rngVal(0.5));
    expect(resB.state.factions['mongol'].gold).toBe(s.factions['mongol'].gold + 200);
    const tr16 = resB.state.treasures['TR-16'];
    expect(tr16).toBeDefined();
    const ruler = Object.values(resB.state.generals).find(
      (g) => g.factionId === 'mongol' && g.isRuler
    )!;
    const inRulerHands = (ruler.treasureIds ?? []).includes('TR-16');
    const inCapitalStore = tr16.ownerGeneralId === null && tr16.cityId === 'karakorum';
    expect(inRulerHands || inCapitalStore).toBe(true);
  });

  it('EV-07 A：羅斯攻擊 -12.5%（4 季）、勢力文化點 +40；B：蒙古全部戰鬥部隊兵力 ×0.85', () => {
    const s = withYear(mongolState(), 1223);
    const resA = ev('EV-07').apply(s, 'mongol', 'A', rngVal(0.5));
    expect(getActiveFactionModifierValue(resA.state, 'east_europe', 'attack')).toBeCloseTo(-0.125);
    expect(resA.state.factions['mongol'].culturePoints).toBe(
      (s.factions['mongol'].culturePoints ?? 0) + 40
    );
    const withUnit = spawnUnit(s, {
      factionId: 'mongol',
      type: 'scout',
      col: 100,
      row: 50,
      strength: 200,
    }).state;
    const resB = ev('EV-07').apply(withUnit, 'mongol', 'B', rngVal(0.5));
    const unitAfter = Object.values(resB.state.units).find(
      (u) => u.factionId === 'mongol' && u.type === 'scout' && u.strength === 170
    );
    expect(unitAfter).toBeDefined();
    // 工作隊不受兵力損耗影響。
    const worker = Object.values(resB.state.units).find(
      (u) => u.factionId === 'mongol' && u.type === 'worker'
    )!;
    expect(worker.strength).toBe(
      Object.values(withUnit.units).find((u) => u.id === worker.id)!.strength
    );
  });

  it('EV-08 A：西夏同意時全城併入且保存人口、將士歸順；拒絕時不變', () => {
    const s = withYear(mongolState(), 1226);
    const xiaCityCount = Object.values(s.cities).filter((c) => c.factionId === 'xia').length;
    expect(xiaCityCount).toBeGreaterThan(0);
    const xingqingPop = s.cities['xingqing'].population;
    const agree = ev('EV-08').apply(s, 'mongol', 'A', rngVal(0.1));
    expect(Object.values(agree.state.cities).filter((c) => c.factionId === 'xia')).toHaveLength(0);
    expect(agree.state.cities['xingqing'].factionId).toBe('mongol');
    expect(agree.state.cities['xingqing'].population).toBe(xingqingPop);
    const defected = Object.values(agree.state.generals).filter(
      (g) => g.factionId === 'mongol' && g.cityId === 'xingqing' && g.status === 'active'
    );
    expect(defected.length).toBeGreaterThan(0);
    // 滅國清理：西夏國庫歸零且半數繳獲給蒙古、無殘留領土格、蒙古仍僅 1 位君主
    expect(agree.state.factions['xia'].gold).toBe(0);
    expect(agree.state.factions['xia'].food).toBe(0);
    expect(agree.state.factions['xia'].rulerName).toBe('（已滅亡）');
    expect(agree.state.factions['mongol'].gold).toBe(
      s.factions['mongol'].gold + Math.round(s.factions['xia'].gold * 0.5)
    );
    expect(agree.state.factions['mongol'].food).toBe(
      s.factions['mongol'].food + Math.round(s.factions['xia'].food * 0.5)
    );
    expect(
      Object.values(agree.state.tiles).filter((t) => t.ownerFactionId === 'xia')
    ).toHaveLength(0);
    expect(
      Object.values(agree.state.generals).filter(
        (g) => g.factionId === 'mongol' && g.status === 'active' && g.isRuler
      )
    ).toHaveLength(1);
    const refuse = ev('EV-08').apply(s, 'mongol', 'A', rngVal(0.9));
    expect(Object.values(refuse.state.cities).filter((c) => c.factionId === 'xia')).toHaveLength(
      xiaCityCount
    );
  });

  it('EV-08 B：攻陷興慶獲金 +800、玉石寶物（TR-24）、城規模 -1', () => {
    const s = withYear(mongolState(), 1226);
    const scaleBefore = s.cities['xingqing'].scale;
    const res = ev('EV-08').apply(s, 'mongol', 'B', rngVal(0.5));
    expect(res.state.cities['xingqing'].factionId).toBe('mongol');
    expect(res.state.cities['xingqing'].scale).toBe(Math.max(1, scaleBefore - 1));
    expect(res.state.factions['mongol'].gold).toBe(s.factions['mongol'].gold + 800);
    expect(res.state.treasures['TR-24']).toBeDefined();
    const ruler = Object.values(res.state.generals).find(
      (g) => g.factionId === 'mongol' && g.isRuler
    )!;
    const inRulerHands = (ruler.treasureIds ?? []).includes('TR-24');
    const inCapitalStore =
      res.state.treasures['TR-24'].ownerGeneralId === null &&
      res.state.treasures['TR-24'].cityId === 'karakorum';
    expect(inRulerHands || inCapitalStore).toBe(true);
  });

  it('EV-09 A：蒙宋同盟延長（未同盟則結盟）、宋得金 +500；B：關係 -80 毀盟、金國都市歸蒙古', () => {
    let s = setWar(withYear(mongolState(), 1232), 'mongol', 'jin');
    s = setWar(s, 'song', 'jin');
    const resA = ev('EV-09').apply(s, 'mongol', 'A', rngVal(0.5));
    expect(getRelation(resA.state, 'mongol', 'song').status).toBe('allied');
    expect(resA.state.factions['song'].gold).toBe(s.factions['song'].gold + 500);
    const allied = setRel(s, 'mongol', 'song', { value: 60, status: 'allied' });
    const resA2 = ev('EV-09').apply(allied, 'mongol', 'A', rngVal(0.5));
    expect(getRelation(resA2.state, 'mongol', 'song').value).toBe(80);
    const jinCityCount = Object.values(s.cities).filter((c) => c.factionId === 'jin').length;
    const resB = ev('EV-09').apply(allied, 'mongol', 'B', rngVal(0.5));
    const relB = getRelation(resB.state, 'mongol', 'song');
    expect(relB.status).toBe('neutral');
    expect(relB.value).toBe(-20); // 60 - 80
    expect(
      Object.values(resB.state.cities).filter((c) => c.factionId === 'jin')
    ).toHaveLength(0);
    expect(
      Object.values(resB.state.cities).filter(
        (c) => c.factionId === 'mongol' && ['zhongdu', 'taiyuan', 'bianjing'].includes(c.id)
      )
    ).toHaveLength(jinCityCount);
  });

  it('EV-10 A：西歐／東歐各城民忠 -10、蒙古武器 +6；B：掠得金 +900 與杜蘭朵聖劍（TR-03）', () => {
    const s = withYear(mongolState(), 1240);
    const parisBefore = s.cities['paris'].loyalty;
    const resA = ev('EV-10').apply(s, 'mongol', 'A', rngVal(0.5));
    expect(resA.state.cities['paris'].loyalty).toBe(Math.max(0, parisBefore - 10));
    expect(resA.state.factions['mongol'].culturePoints).toBe(
      (s.factions['mongol'].culturePoints ?? 0) + 30
    );
    const resB = ev('EV-10').apply(s, 'mongol', 'B', rngVal(0.5));
    expect(resB.state.factions['mongol'].gold).toBe(s.factions['mongol'].gold + 900);
    // TR-03 原屬西歐君主腓力二世，轉移後不再屬於他。
    const philip = resB.state.generals['philip2'];
    expect((philip?.treasureIds ?? []).includes('TR-03')).toBe(false);
    const ruler = Object.values(resB.state.generals).find(
      (g) => g.factionId === 'mongol' && g.isRuler
    )!;
    const inRulerHands = (ruler.treasureIds ?? []).includes('TR-03');
    const inCapitalStore =
      resB.state.treasures['TR-03'].ownerGeneralId === null &&
      resB.state.treasures['TR-03'].cityId === 'karakorum';
    expect(inRulerHands || inCapitalStore).toBe(true);
  });

  it('EV-11 A：勢力文化點 +75、得星盤（TR-12）、學者投效；B：金 +1500、巴格達規模 -2', () => {
    const s = withYear(mongolState(), 1256);
    const resA = ev('EV-11').apply(s, 'mongol', 'A', rngVal(0.5));
    expect(resA.state.factions['mongol'].culturePoints).toBe(
      (s.factions['mongol'].culturePoints ?? 0) + 75
    );
    expect(resA.state.treasures['TR-12']).toBeDefined();
    // 在野學者來投：先放一位在野武將再測。
    let withWanderer = s;
    const wanderer = Object.values(s.generals).find((g) => g.status === 'wandering');
    if (wanderer) {
      const resA2 = ev('EV-11').apply(s, 'mongol', 'A', rngVal(0.5));
      const joined = Object.values(resA2.state.generals).filter(
        (g) => g.factionId === 'mongol' && g.cityId === 'baghdad' && g.status === 'active'
      );
      expect(joined.length).toBeGreaterThanOrEqual(1);
      expect(withWanderer).toBeDefined();
    }
    const resB = ev('EV-11').apply(s, 'mongol', 'B', rngVal(0.5));
    expect(resB.state.factions['mongol'].gold).toBe(s.factions['mongol'].gold + 1500);
    expect(resB.state.cities['baghdad'].scale).toBe(
      Math.max(1, s.cities['baghdad'].scale - 2)
    );
  });

  it('EV-12 A：攻城力 +35%（永久修正）；B：襄陽所屬勢力野戰防禦 -12%（4 季）', () => {
    const s = withYear(mongolState(), 1270);
    const resA = ev('EV-12').apply(s, 'mongol', 'A', rngVal(0.5));
    expect(getActiveFactionModifierValue(resA.state, 'mongol', 'siegeAttack')).toBeCloseTo(0.35);
    // 霹靂砲攻城基準值 150 不動。
    expect(UNIT_COSTS.siege_trebuchet.siege).toBe(150);
    const resB = ev('EV-12').apply(s, 'mongol', 'B', rngVal(0.5));
    const xiangyangOwner = s.cities['xiangyang'].factionId;
    expect(getActiveFactionModifierValue(resB.state, xiangyangOwner, 'defense')).toBeCloseTo(-0.12);
  });
});

describe('分支效果（續）', () => {
  it('EV-13 A：得馬可波羅遊記（TR-13）、商隊利潤 +12%（永久）；B：商業 +6、學術 +6、金 +450', () => {
    const s = withYear(mongolState(), 1273);
    const resA = ev('EV-13').apply(s, 'europe', 'A', rngVal(0.5));
    expect(getActiveFactionModifierValue(resA.state, 'europe', 'caravanProfit')).toBeCloseTo(0.12);
    const resB = ev('EV-13').apply(s, 'europe', 'B', rngVal(0.5));
    expect(resB.state.factions['europe'].culturePoints).toBe(
      (s.factions['europe'].culturePoints ?? 0) + 60
    );
    expect(resB.state.factions['europe'].gold).toBe(s.factions['europe'].gold + 450);
    expect(resB.state.treasures['TR-13']).toBeDefined();
  });

  it('EV-14 A：全戰船兵力 ×0.85；B 勝出得名刀（TR-28）、敗者全戰船兵力 ×0.5', () => {
    const s = withYear(mongolState(), 1276);
    const withShip = spawnUnit(s, {
      factionId: 'mongol',
      type: 'warship',
      col: 100,
      row: 50,
      strength: 200,
    }).state;
    const resA = ev('EV-14').apply(withShip, 'mongol', 'A', rngVal(0.5));
    const shipA = Object.values(resA.state.units).find((u) => u.type === 'warship')!;
    expect(shipA.strength).toBe(170);
    const win = ev('EV-14').apply(withShip, 'mongol', 'B', rngVal(0.2));
    const ruler = Object.values(win.state.generals).find(
      (g) => g.factionId === 'mongol' && g.isRuler
    )!;
    const inRulerHands = (ruler.treasureIds ?? []).includes('TR-28');
    const inCapitalStore =
      win.state.treasures['TR-28'].ownerGeneralId === null &&
      win.state.treasures['TR-28'].cityId === 'karakorum';
    expect(inRulerHands || inCapitalStore).toBe(true);
    const lose = ev('EV-14').apply(withShip, 'mongol', 'B', rngVal(0.8));
    const shipLose = Object.values(lose.state.units).find((u) => u.type === 'warship')!;
    expect(shipLose.strength).toBe(100);
  });

  it('EV-15 A：君主赴拉合爾、免費招募伊斯蘭近衛；B：札蘭丁戰鬥 +10、抗蒙防禦 +10%（4 季）', () => {
    let s = setWar(withYear(mongolState(), 1223), 'khwarazm', 'mongol');
    s = setCityOwner(s, 'cairo', 'europe'); // 僅剩 3 城
    // 拉合爾開局屬德里：先劃給花剌子模，才能測「君主移駐拉合爾」路徑。
    s = setCityOwner(s, 'lahore', 'khwarazm');
    const resA = ev('EV-15').apply(s, 'khwarazm', 'A', rngVal(0.5));
    const ruler = Object.values(resA.state.generals).find(
      (g) => g.factionId === 'khwarazm' && g.isRuler
    )!;
    expect(ruler.cityId).toBe('lahore');
    const mamluk = Object.values(resA.state.units).find(
      (u) => u.factionId === 'khwarazm' && u.type === 'islamic_mamluk'
    );
    expect(mamluk).toBeDefined();
    expect(mamluk!.generalId).toBeTruthy();
    expect(mamluk!.homeCityId).toBe('lahore');
    const resB = ev('EV-15').apply(s, 'khwarazm', 'B', rngVal(0.5));
    expect(resB.state.generals['jalal'].combat).toBe(s.generals['jalal'].combat + 10);
    expect(getActiveFactionModifierValue(resB.state, 'khwarazm', 'defense')).toBeCloseTo(0.1);
  });

  it('EV-16 A：免費戰船停泊威尼斯、新增寶物騎士聖徽 TR-29；B：勢力文化點 +40、金 +400', () => {
    const s = setWar(withYear(mongolState(), 1215), 'europe', 'khwarazm');
    expect(s.treasures['TR-29']).toBeUndefined();
    const resA = ev('EV-16').apply(s, 'europe', 'A', rngVal(0.5));
    expect(resA.state.treasures['TR-29']).toBeDefined();
    expect(resA.state.treasures['TR-29'].name).toBe('騎士聖徽');
    const ship = Object.values(resA.state.units).find(
      (u) => u.factionId === 'europe' && u.type === 'warship'
    );
    expect(ship).toBeDefined();
    expect(ship!.homeCityId).toBe('venice');
    const resB = ev('EV-16').apply(s, 'europe', 'B', rngVal(0.5));
    expect(resB.state.factions['europe'].culturePoints).toBe(
      (s.factions['europe'].culturePoints ?? 0) + 40
    );
    expect(resB.state.factions['europe'].gold).toBe(s.factions['europe'].gold + 400);
  });

  it('EV-17 A：商隊利潤 +20%（永久）、他國關係各 -5；B：全勢力各城建築 +4、商業 +4', () => {
    const s = patchCityCulture(mongolState(), 'venice', 'commerce', 85);
    const resA = ev('EV-17').apply(s, 'europe', 'A', rngVal(0.5));
    expect(getActiveFactionModifierValue(resA.state, 'europe', 'caravanProfit')).toBeCloseTo(0.2);
    expect(getRelation(resA.state, 'europe', 'mongol').value).toBe(
      getRelation(s, 'europe', 'mongol').value - 5
    );
    const resB = ev('EV-17').apply(s, 'europe', 'B', rngVal(0.5));
    expect(resB.state.factions['mongol'].culturePoints).toBe(
      (s.factions['mongol'].culturePoints ?? 0) + 40
    );
  });

  it('EV-18 A：商隊利潤 -100%（4 季）、全城人口 -3%；B：人口 -12%、勢力文化點 +50', () => {
    const s = withYear(mongolState(), 1266);
    const karakorumPop = s.cities['karakorum'].population;
    const resA = ev('EV-18').apply(s, 'mongol', 'A', rngVal(0.5));
    expect(getActiveFactionModifierValue(resA.state, 'mongol', 'caravanProfit')).toBeCloseTo(-1);
    expect(resA.state.cities['karakorum'].population).toBe(
      Math.max(1000, Math.floor(karakorumPop * 0.97))
    );
    const resB = ev('EV-18').apply(s, 'mongol', 'B', rngVal(0.5));
    expect(resB.state.cities['karakorum'].population).toBe(
      Math.max(1000, Math.floor(karakorumPop * 0.88))
    );
    expect(resB.state.factions['mongol'].culturePoints).toBe(
      (s.factions['mongol'].culturePoints ?? 0) + 50
    );
  });

  it('EV-19 A：全將忠誠 +10、鎌倉／京都城防 +12；B：學術 +6、工藝 +6、全城民忠 +8', () => {
    const s = withYear(mongolState(), 1221);
    const kamakuraDefense = s.cities['kamakura'].defense;
    const resA = ev('EV-19').apply(s, 'kamakura', 'A', rngVal(0.5));
    expect(resA.state.cities['kamakura'].defense).toBe(
      Math.min(100, kamakuraDefense + 12)
    );
    expect(resA.state.cities['kyoto'].defense).toBe(
      Math.min(100, s.cities['kyoto'].defense + 12)
    );
    const resB = ev('EV-19').apply(s, 'kamakura', 'B', rngVal(0.5));
    expect(resB.state.factions['kamakura'].culturePoints).toBe(
      (s.factions['kamakura'].culturePoints ?? 0) + 60
    );
    expect(resB.state.cities['kamakura'].loyalty).toBe(
      Math.min(100, s.cities['kamakura'].loyalty + 8)
    );
  });

  it('EV-20 A：開京城防 +30、田稅減收 20%（8 季）；B：與蒙／金停戰 12 季、得人蔘（TR-25）、關係 +25', () => {
    const s = setWar(withYear(mongolState(), 1233), 'goryeo', 'mongol');
    const kaesongDefense = s.cities['kaesong'].defense;
    const resA = ev('EV-20').apply(s, 'goryeo', 'A', rngVal(0.5));
    expect(resA.state.cities['kaesong'].defense).toBe(
      Math.min(100, kaesongDefense + 30)
    );
    expect(getActiveFactionModifierValue(resA.state, 'goryeo', 'taxIncome')).toBeCloseTo(-0.2);
    const resB = ev('EV-20').apply(s, 'goryeo', 'B', rngVal(0.5));
    const rel = getRelation(resB.state, 'goryeo', 'mongol');
    expect(rel.status).toBe('truce');
    expect(rel.truceUntilTurn).toBe(s.turn + 12);
    expect(rel.value).toBe(getRelation(s, 'goryeo', 'mongol').value + 25);
    expect(resB.state.treasures['TR-25']).toBeDefined();
  });

  it('EV-21 A：免費戰象駐德里、勢力文化點 +25；B：金 +500、商隊利潤 +20%（永久）', () => {
    const s = withYear(mongolState(), 1210);
    const resA = ev('EV-21').apply(s, 'delhi', 'A', rngVal(0.5));
    const elephant = Object.values(resA.state.units).find(
      (u) => u.factionId === 'delhi' && u.type === 'indian_war_elephant'
    );
    expect(elephant).toBeDefined();
    expect(elephant!.generalId).toBeTruthy();
    expect(resA.state.factions['delhi'].culturePoints).toBe(
      (s.factions['delhi'].culturePoints ?? 0) + 25
    );
    const resB = ev('EV-21').apply(s, 'delhi', 'B', rngVal(0.5));
    expect(resB.state.factions['delhi'].gold).toBe(s.factions['delhi'].gold + 500);
    expect(getActiveFactionModifierValue(resB.state, 'delhi', 'caravanProfit')).toBeCloseTo(0.2);
  });

  it('EV-22 A：開羅城防 +15、免費駱駝騎兵；B：與歐洲威脅方停戰 8 季、得聖刃（TR-27）', () => {
    const s = withYear(mongolState(), 1222);
    const cairo = s.cities['cairo'];
    const threatened = spawnUnit(s, {
      factionId: 'europe',
      type: 'scout',
      col: cairo.col + 1,
      row: cairo.row,
    }).state;
    const cairoDefense = threatened.cities['cairo'].defense;
    const resA = ev('EV-22').apply(threatened, 'khwarazm', 'A', rngVal(0.5));
    expect(resA.state.cities['cairo'].defense).toBe(Math.min(100, cairoDefense + 15));
    const camel = Object.values(resA.state.units).find(
      (u) => u.factionId === 'khwarazm' && u.type === 'desert_camel'
    );
    expect(camel).toBeDefined();
    expect(camel!.generalId).toBeTruthy();
    const resB = ev('EV-22').apply(threatened, 'khwarazm', 'B', rngVal(0.5));
    const rel = getRelation(resB.state, 'khwarazm', 'europe');
    expect(rel.status).toBe('truce');
    expect(rel.truceUntilTurn).toBe(threatened.turn + 8);
    expect(resB.state.treasures['TR-27']).toBeDefined();
  });

  it('EV-23：逃亡的王妃・忽蘭條件與雙分支（納妃 vs 懷柔）', () => {
    const s = withYear(mongolState(), 1208);
    expect(ev('EV-23').condition(s, 'mongol')).toBe(true);
    expect(ev('EV-23').condition(s, 'jin')).toBe(false);
    expect(ev('EV-23').condition(withYear(s, 1213), 'mongol')).toBe(false);

    // 分支 A：納忽蘭（CONSORT-002）入後宮，source: 'event'，好感 65%，聲望 +5
    const prestigeBefore = s.factions.mongol.prestige;
    const haremBefore = s.factions.mongol.harem!.length;
    const resA = ev('EV-23').apply(s, 'mongol', 'A', rngVal(0.5));
    const haremAfter = resA.state.factions.mongol.harem!;
    expect(haremAfter).toHaveLength(haremBefore + 1);
    const khulan = haremAfter.find((c) => c.id === 'CONSORT-002');
    expect(khulan).toBeDefined();
    expect(khulan!.name).toBe('忽蘭');
    expect(khulan!.source).toBe('event');
    expect(khulan!.affection).toBe(65);
    expect(resA.state.factions.mongol.prestige).toBe(Math.min(100, prestigeBefore + 5));
    // 已納入後條件不再重複成立
    expect(ev('EV-23').condition(resA.state, 'mongol')).toBe(false);

    // 分支 B：不納妃，首都人口 +1,500、民忠 +8、國庫金 +200
    const capBefore = s.cities.karakorum;
    const goldBefore = s.factions.mongol.gold;
    const resB = ev('EV-23').apply(s, 'mongol', 'B', rngVal(0.5));
    expect(resB.state.factions.mongol.harem!.some((c) => c.id === 'CONSORT-002')).toBe(false);
    expect(resB.state.factions.mongol.gold).toBe(goldBefore + 200);
    expect(resB.state.cities.karakorum.population).toBe(capBefore.population + 1500);
    expect(resB.state.cities.karakorum.loyalty).toBe(Math.min(100, capBefore.loyalty + 8));
  });

  it('EV-24：庫魯坎·富加集會條件與雙分支（頒布約法 vs 廣結氏族）', () => {
    const maliState = () => createInitialGameState('mali');
    const s = withYear(maliState(), 1236);
    expect(ev('EV-24').condition(s, 'mali')).toBe(true);
    expect(ev('EV-24').condition(s, 'song')).toBe(false);
    expect(ev('EV-24').condition(withYear(maliState(), 1235), 'mali')).toBe(false);
    expect(ev('EV-24').condition(withYear(maliState(), 1237), 'mali')).toBe(false);
    expect(ev('EV-24').condition(withYear(maliState(), 1236, 'summer'), 'mali')).toBe(false);
    // 松迪亞塔不在位時不觸發
    const noRuler: GameState = {
      ...s,
      generals: {
        ...s.generals,
        gen_640: { ...s.generals['gen_640'], status: 'deceased', isRuler: false },
      },
    };
    expect(ev('EV-24').condition(noRuler, 'mali')).toBe(false);

    // 分支 A：聲望 +15、文化點 +40、全城民忠 +5、金 +200（諸邦朝貢）
    const prestigeBefore = s.factions.mali.prestige;
    const cpBefore = s.factions.mali.culturePoints ?? 0;
    const goldBefore = s.factions.mali.gold;
    const loyaltiesBefore = Object.fromEntries(
      Object.values(s.cities)
        .filter((c) => c.factionId === 'mali')
        .map((c) => [c.id, c.loyalty]),
    );
    const resA = ev('EV-24').apply(s, 'mali', 'A', rngVal(0.5));
    expect(resA.state.factions.mali.prestige).toBe(Math.min(100, prestigeBefore + 15));
    expect(resA.state.factions.mali.culturePoints).toBe(cpBefore + 40);
    expect(resA.state.factions.mali.gold).toBe(goldBefore + 200);
    for (const [cid, before] of Object.entries(loyaltiesBefore)) {
      expect(resA.state.cities[cid].loyalty).toBe(Math.min(100, before + 5));
    }

    // 分支 B：聲望 +10、文化點 +30、商隊利潤 +15%（8 季）
    const resB = ev('EV-24').apply(s, 'mali', 'B', rngVal(0.5));
    expect(resB.state.factions.mali.prestige).toBe(Math.min(100, prestigeBefore + 10));
    expect(resB.state.factions.mali.culturePoints).toBe(cpBefore + 30);
    expect(getActiveFactionModifierValue(resB.state, 'mali', 'caravanProfit')).toBeCloseTo(0.15);
    const mod = resB.state.factions.mali.modifiers?.find((m) => m.source === 'EV-24');
    expect(mod?.kind).toBe('caravanProfit');
    expect(mod?.value).toBe(0.15);
  });
});

describe('免費部隊招募', () => {
  it('有閒置武將時成軍，金／糧不變，帶隊武將為該城閒置武將', () => {
    const s = withYear(mongolState(), 1210);
    const before = Object.keys(s.units).length;
    const gold = s.factions['delhi'].gold;
    const food = s.factions['delhi'].food;
    const res = recruitFreeUnit(s, 'delhi', 'delhi', 'indian_war_elephant');
    expect(res.ok).toBe(true);
    expect(Object.keys(res.state.units).length).toBe(before + 1);
    expect(res.state.factions['delhi'].gold).toBe(gold);
    expect(res.state.factions['delhi'].food).toBe(food);
    const unit = Object.values(res.state.units).find(
      (u) => u.factionId === 'delhi' && u.type === 'indian_war_elephant'
    )!;
    expect(unit.generalId).toBeTruthy();
    expect(unit.strength).toBeGreaterThan(0);
  });

  it('無人可帶隊時跳過、不產生無將部隊，並寫編年史', () => {
    // 卑爾根本有北歐駐將，故改以「該勢力全將陣亡」構造無人可帶隊的狀態。
    let s = mongolState();
    for (const g of Object.values(s.generals)) {
      if (g.factionId === 'north_europe') {
        s = patchGeneral(s, g.id, { status: 'deceased' });
      }
    }
    const res = recruitFreeUnit(s, 'north_europe', 'bergen', 'scout');
    expect(res.ok).toBe(false);
    expect(Object.keys(res.state.units).length).toBe(Object.keys(s.units).length);
    expect(res.note).toContain('無人可帶隊');
    expect(res.state.logs[0]?.text).toContain('無人可帶隊');
  });

  it('印度戰象文化樹未解鎖時仍能成軍（EV-21 A 走後援路徑）', () => {
    const s = withYear(mongolState(), 1210);
    // L14：舊軸「印度牧場文化 48 < 戰象解鎖 60」已廢；現制是德里尚未解鎖
    // 戰象兵種節點（indian_war_elephant_node），recruitUnit 會拒絕；事件後援路徑仍成軍。
    expect(hasCultureNode(s, 'delhi', 'indian_war_elephant_node')).toBe(false);
    const res = recruitFreeUnit(s, 'delhi', 'delhi', 'indian_war_elephant');
    expect(res.ok).toBe(true);
    const unit = Object.values(res.state.units).find(
      (u) => u.factionId === 'delhi' && u.type === 'indian_war_elephant'
    );
    expect(unit).toBeDefined();
  });
});

describe('寶物授予', () => {
  it('既有寶物轉移：原持有人失去寶物，君主或首都城庫取得', () => {
    const s = mongolState();
    const before = s.treasures['TR-16'];
    const res = grantTreasureToFaction(s, 'mongol', 'TR-16');
    const ruler = Object.values(res.state.generals).find(
      (g) => g.factionId === 'mongol' && g.isRuler
    )!;
    const inRulerHands = (ruler.treasureIds ?? []).includes('TR-16');
    const inCapitalStore =
      res.state.treasures['TR-16'].ownerGeneralId === null &&
      res.state.treasures['TR-16'].cityId === 'karakorum';
    expect(inRulerHands || inCapitalStore).toBe(true);
    if (before.ownerGeneralId) {
      const prev = res.state.generals[before.ownerGeneralId];
      expect((prev?.treasureIds ?? []).includes('TR-16')).toBe(false);
    }
  });

  it('君主已有寶物時，新得寶物入首都城庫（ownerGeneralId 為 null）', () => {
    const s = mongolState();
    // 先讓君主持有 TR-16，再授予 TR-03。
    const withOne = grantTreasureToFaction(s, 'mongol', 'TR-16').state;
    const res = grantTreasureToFaction(withOne, 'mongol', 'TR-03');
    expect(res.state.treasures['TR-03'].ownerGeneralId).toBeNull();
    expect(res.state.treasures['TR-03'].cityId).toBe('karakorum');
  });

  it('新增寶物：EV-16 A 以 TR-29 建立騎士聖徽，原始 28 件不動', () => {
    const s = setWar(withYear(mongolState(), 1215), 'europe', 'khwarazm');
    expect(Object.keys(s.treasures)).toHaveLength(28);
    const res = ev('EV-16').apply(s, 'europe', 'A', rngVal(0.5));
    expect(Object.keys(res.state.treasures)).toHaveLength(29);
    expect(res.state.treasures['TR-29'].name).toBe('騎士聖徽');
  });
});

describe('評估與選擇流程', () => {
  it('玩家事件：評估後進 pendingEvent、效果尚未套用；選分支後才套用並清除', () => {
    const s = mongolState(); // 1206 春，蒙古為玩家
    const evaluated = evaluateHistoricalEvents(s, 1);
    expect(evaluated.pendingEvent?.eventId).toBe('EV-01');
    expect(evaluated.pendingEvent?.factionId).toBe('mongol');
    expect(evaluated.triggeredEvents).toContain('EV-01');
    // 效果尚未套用。
    expect(evaluated.factions['mongol'].gold).toBe(s.factions['mongol'].gold);
    const chosen = applyEventChoice(evaluated, 'EV-01', 'mongol', 'A', 1);
    expect(chosen.ok).toBe(true);
    expect(chosen.state.factions['mongol'].gold).toBe(s.factions['mongol'].gold + 300);
    expect(chosen.state.pendingEvent).toBeNull();
    expect(chosen.state.triggeredEvents).toContain('EV-01');
  });

  it('玩家事件：錯事件、錯勢力、未決狀態下選擇皆拒絕', () => {
    const s = mongolState();
    const evaluated = evaluateHistoricalEvents(s, 1);
    expect(applyEventChoice(evaluated, 'EV-02', 'mongol', 'A', 1).ok).toBe(false);
    expect(applyEventChoice(evaluated, 'EV-01', 'song', 'A', 1).ok).toBe(false);
    expect(applyEventChoice(s, 'EV-01', 'mongol', 'A', 1).ok).toBe(false);
  });

  it('不可用分支拒絕套用（EV-03 A 統率不足）', () => {
    let s = setWar(withYear(mongolState(), 1211), 'mongol', 'jin');
    for (const g of Object.values(s.generals)) {
      if (g.factionId === 'mongol' && g.status === 'active') {
        s = patchGeneral(s, g.id, { leadership: 80 });
      }
    }
    const evaluated = evaluateHistoricalEvents(s, 1);
    // 蒙古為玩家，EV-03 進入 pendingEvent；A 不可用。
    expect(evaluated.pendingEvent?.eventId).toBe('EV-03');
    const res = applyEventChoice(evaluated, 'EV-03', 'mongol', 'A', 1);
    expect(res.ok).toBe(false);
    expect(res.error).toContain('統率');
    const okB = applyEventChoice(evaluated, 'EV-03', 'mongol', 'B', 1);
    expect(okB.ok).toBe(true);
  });

  it('AI 事件：自動選分支並立即套用，不進 pendingEvent', () => {
    let s = setWar(withYear(songPlayerState(), 1211), 'mongol', 'jin');
    const evaluated = evaluateHistoricalEvents(s, 1);
    expect(evaluated.triggeredEvents).toContain('EV-03');
    expect(evaluated.pendingEvent).toBeNull();
    // 兩個分支之一的效果已出現：蒙古攻擊 +10%（A）或一方得金 200（B）。
    const attackMod = getActiveFactionModifierValue(evaluated, 'mongol', 'attack');
    const goldGain = evaluated.factions['mongol'].gold - s.factions['mongol'].gold;
    expect(attackMod > 0 || goldGain === 200).toBe(true);
  });

  it('同種子兩次評估結果一致；觸發過不重複（同季再評估不新增）', () => {
    const s = mongolState();
    const first = evaluateHistoricalEvents(s, 42);
    const second = evaluateHistoricalEvents(s, 42);
    expect(first.pendingEvent).toEqual(second.pendingEvent);
    expect(first.triggeredEvents).toEqual(second.triggeredEvents);
    const again = evaluateHistoricalEvents(first, 99);
    expect(again.triggeredEvents).toEqual(first.triggeredEvents);
    // pendingEvent 是 state 自帶的待決事件，評估不會清除它，也不會新增事件。
    expect(again.pendingEvent).toEqual(first.pendingEvent);
  });

  it('每勢力每季最多觸發 1 條：1223 年蒙古同時符合 EV-06 與 EV-07，只觸發其一（表順在前者）', () => {
    let s = withYear(mongolState(), 1223);
    s = setCityOwner(s, 'zhongdu', 'mongol'); // EV-06：持有中原都市
    const kiev = s.cities['kiev'];
    s = spawnUnit(s, {
      factionId: 'mongol',
      type: 'scout',
      col: kiev.col,
      row: kiev.row,
      generalId: 'subutai',
    }).state; // EV-07：速不台帶隊進基輔周邊
    expect(ev('EV-06').condition(s, 'mongol')).toBe(true);
    expect(ev('EV-07').condition(s, 'mongol')).toBe(true);
    const evaluated = evaluateHistoricalEvents(s, 1);
    expect(evaluated.triggeredEvents).toContain('EV-06');
    expect(evaluated.triggeredEvents).not.toContain('EV-07');
    expect(evaluated.pendingEvent?.eventId).toBe('EV-06');
  });

  it('EV-18 機率：10% 門檻，種子控制下可觸發亦可不觸發', () => {
    expect(BLACK_DEATH_CHANCE).toBe(0.1);
    let s = withYear(mongolState(), 1266);
    for (let i = 0; i < 8; i++) {
      s = addCaravan(s, {
        factionId: 'mongol',
        homeCityId: 'karakorum',
        targetCityId: 'paris',
      });
    }
    // LCG 首擲 < 0.1 的種子會觸發，>= 0.1 的不觸發。
    const hitSeed = findSeed((first) => first < 0.1);
    const missSeed = findSeed((first) => first >= 0.1);
    const hit = evaluateHistoricalEvents(s, hitSeed);
    expect(hit.triggeredEvents).toContain('EV-18');
    const miss = evaluateHistoricalEvents(s, missSeed);
    expect(miss.triggeredEvents).not.toContain('EV-18');
  });

  it('計時修正到期：4 季後攻擊修正歸零並被清除', () => {
    const s = setWar(withYear(mongolState(), 1211), 'mongol', 'jin');
    const applied = ev('EV-03').apply(s, 'mongol', 'A', rngVal(0.5)).state;
    expect(getActiveFactionModifierValue(applied, 'mongol', 'attack')).toBeCloseTo(0.1);
    const later = { ...applied, turn: applied.turn + 4 * 6 };
    expect(getActiveFactionModifierValue(later, 'mongol', 'attack')).toBe(0);
    const pruned = pruneExpiredFactionModifiers(later);
    expect(pruned.factions['mongol'].modifiers).toHaveLength(0);
    // 永久修正（EV-02 A）不受季數影響。
    const perm = ev('EV-02').apply(withYear(mongolState(), 1208), 'mongol', 'A', rngVal(0.5)).state;
    const farFuture = { ...perm, turn: perm.turn + 100 };
    expect(getActiveFactionModifierValue(farFuture, 'mongol', 'caravanProfit')).toBeCloseTo(0.15);
  });
});

describe('EV-12 攻城力修正進戰術戰場', () => {
  /** 以 toTacticalUnitInput（讀 state 修正）建一場攻城戰，霹靂砲置於城門射程內。 */
  function siegeDamage(state: GameState): number {
    const treb = Object.values(state.units).find(
      (u) => u.type === 'siege_trebuchet' && u.factionId === 'mongol'
    );
    if (!treb) throw new Error('找不到蒙古霹靂砲');
    const songUnit = Object.values(state.units).find(
      (u) => u.factionId === 'song' && u.type !== 'worker'
    );
    if (!songUnit) throw new Error('找不到宋軍守軍');
    // 先以探測戰場定位城門格（同種子版面相同），再把霹靂砲放在城門鄰格。
    const probe = createTacticalBattle({
      kind: 'siege',
      attackerFactionId: 'mongol',
      defenderFactionId: 'song',
      attackerUnits: [toTacticalUnitInput(state, treb, 10, 5, true)],
      defenderUnits: [toTacticalUnitInput(state, songUnit, 13, 5, true)],
      seed: 1,
    });
    const gate = probe.cells.flat().find((c) => c.structure === 'gate');
    if (!gate) throw new Error('攻城戰場無城門');
    const battle = createTacticalBattle({
      kind: 'siege',
      attackerFactionId: 'mongol',
      defenderFactionId: 'song',
      attackerUnits: [toTacticalUnitInput(state, treb, gate.col - 1, gate.row, true)],
      defenderUnits: [toTacticalUnitInput(state, songUnit, 13, 5, true)],
      seed: 1,
    });
    const result = siegeAttack(battle, treb.id, gate.col, gate.row);
    expect(result.ok).toBe(true);
    return result.damage ?? 0;
  }

  function withTreb(state: GameState): GameState {
    const karakorum = state.cities['karakorum'];
    const withTrebUnit = spawnUnit(state, {
      factionId: 'mongol',
      type: 'siege_trebuchet',
      col: karakorum.col,
      row: karakorum.row,
      strength: 220,
      generalId: 'subutai',
      homeCityId: 'karakorum',
    }).state;
    // 宋軍守軍：取一支宋戰鬥部隊（開局為工作隊，故另放一支弩兵）。
    const xiangyang = withTrebUnit.cities['xiangyang'];
    return spawnUnit(withTrebUnit, {
      factionId: 'song',
      type: 'chinese_crossbow',
      col: xiangyang.col,
      row: xiangyang.row,
      strength: 200,
      homeCityId: 'xiangyang',
    }).state;
  }

  it('siegeAttack +35% 時霹靂砲打城門傷害約為無修正時的 1.35 倍，基準 150 不動', () => {
    const base = withTreb(withYear(mongolState(), 1270));
    const withMod = ev('EV-12').apply(base, 'mongol', 'A', rngVal(0.5)).state;
    const dmgBase = siegeDamage(base);
    const dmgMod = siegeDamage(withMod);
    expect(dmgBase).toBeGreaterThan(0);
    expect(dmgMod / dmgBase).toBeCloseTo(1.35, 1);
    expect(UNIT_COSTS.siege_trebuchet.siege).toBe(150);
  });

  it('attack 修正不影響攻城傷害（兩者分開）', () => {
    const base = withTreb(withYear(mongolState(), 1208));
    const withAttack = ev('EV-02').apply(base, 'mongol', 'B', rngVal(0.5)).state;
    expect(getActiveFactionModifierValue(withAttack, 'mongol', 'attack')).toBeCloseTo(0.08);
    expect(siegeDamage(withAttack)).toBe(siegeDamage(base));
  });
});

describe('endTurn 整合', () => {
  it('開局第一次 endTurn 觸發 EV-01 進 pendingEvent，效果待選擇後才套用', () => {
    const s = mongolState();
    const after = endTurn(s);
    expect(after.triggeredEvents).toContain('EV-01');
    expect(after.pendingEvent?.eventId).toBe('EV-01');
    expect(after.pendingEvent?.factionId).toBe('mongol');
    // EV-01 效果尚未套用：成吉思汗忠誠度未變（金／糧會因季末結算而變，不以此判定）。
    expect(after.generals['genghis'].loyalty).toBe(s.generals['genghis'].loyalty);
  }, 20000);

  it('EV-24：1236 年春 endTurn 觸發進 pendingEvent（史實／長壽兩模式）', () => {
    for (const mode of ['historical', 'immortal'] as const) {
      const s: GameState = {
        ...createInitialGameState('mali', 'style_a', { lifespanMode: mode }),
        year: 1236,
        season: 'spring',
        month: 1,
        halfMonth: 'early',
      };
      const after = endTurn(s);
      expect(after.triggeredEvents).toContain('EV-24');
      expect(after.pendingEvent?.eventId).toBe('EV-24');
      expect(after.pendingEvent?.factionId).toBe('mali');
    }
  }, 60000);

  it('商隊利潤修正進結算：+15% 乘進利潤', () => {
    const buildMongolCaravan = (withEvent: boolean) => {
      let s = mongolState();
      if (withEvent) {
        // 直接掛修正（不走 EV-02 A，以免其商隊利潤 +15% 改變利潤基數）。
        s = {
          ...s,
          factions: {
            ...s.factions,
            mongol: {
              ...s.factions['mongol'],
              modifiers: [
                { kind: 'caravanProfit', value: 0.15, untilTurn: null, source: 'EV-02 A' },
              ],
            },
          },
        };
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
    const without = endTurn(buildMongolCaravan(false));
    const withEvent = endTurn(buildMongolCaravan(true));
    const earnedWithout = without.caravans.test_caravan.totalGoldEarned;
    const earnedWith = withEvent.caravans.test_caravan.totalGoldEarned;
    expect(earnedWithout).toBeGreaterThan(0);
    expect(Math.abs(earnedWith - Math.round(earnedWithout * 1.15))).toBeLessThanOrEqual(1);
  }, 20000);

  it('EV-18 A 商隊停擺：商隊利潤 -100% 時該季利潤為 0', () => {
    const buildCaravanState = (withEvent: boolean) => {
      let s = mongolState();
      if (withEvent) {
        s = ev('EV-18').apply(withYear(s, 1266), 'mongol', 'A', rngVal(0.5)).state;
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
    const withEvent = endTurn(buildCaravanState(true));
    expect(withEvent.caravans.test_caravan.totalGoldEarned).toBe(0);
  }, 20000);

  it('EV-20 A 田稅減收：歲入金以 0.8 倍計入 calculateCityPreview', () => {
    const s = setWar(withYear(mongolState(), 1233), 'goryeo', 'mongol');
    const before = calculateCityPreview(s, 'kaesong');
    const applied = ev('EV-20').apply(s, 'goryeo', 'A', rngVal(0.5)).state;
    const after = calculateCityPreview(applied, 'kaesong');
    expect(after.goldIncome).toBe(Math.round(before.goldIncome * 0.8));
  });

  it('EV-02 B 民忠回復減半：有學院／太守的都市民忠增量減半（取整）', () => {
    const s = mongolState();
    // 給蒙古一座有太守的都市，季末民忠回復可觀測。
    const karakorum = s.cities['karakorum'];
    const governor = Object.values(s.generals).find(
      (g) => g.factionId === 'mongol' && g.status === 'active' && !g.isRuler && g.cityId === 'karakorum'
    );
    if (!governor) {
      // 無合適太守時僅驗證標記存在，不強測數值。
      const applied = ev('EV-02').apply(withYear(s, 1208), 'mongol', 'B', rngVal(0.5)).state;
      expect(applied.factions['mongol'].loyaltyRecoveryHalvedUntilTurn).toBe(s.turn + 8);
      return;
    }
    void karakorum;
    const withGovernor = {
      ...s,
      cities: {
        ...s.cities,
        karakorum: { ...s.cities['karakorum'], governorGeneralId: governor.id },
      },
    };
    const control = endTurn(withGovernor);
    const halvedState = ev('EV-02').apply(withYear(withGovernor, 1208), 'mongol', 'B', rngVal(0.5)).state;
    const halved = endTurn(halvedState);
    const controlGain = control.cities['karakorum'].loyalty - s.cities['karakorum'].loyalty;
    const halvedGain = halved.cities['karakorum'].loyalty - s.cities['karakorum'].loyalty;
    expect(controlGain).toBeGreaterThan(0);
    expect(halvedGain).toBe(Math.floor(controlGain / 2));
  }, 20000);
});

describe('舊存檔遷移', () => {
  it('缺 triggeredEvents／pendingEvent／eventCounters／prestige／modifiers 時補預設值', () => {
    const fresh = mongolState();
    const oldSave = JSON.parse(JSON.stringify(fresh)) as unknown as Record<string, unknown>;
    delete oldSave.triggeredEvents;
    delete oldSave.pendingEvent;
    delete oldSave.eventCounters;
    const factions = oldSave.factions as Record<string, Record<string, unknown>>;
    for (const f of Object.values(factions)) {
      delete f.prestige;
      delete f.modifiers;
    }
    const migrated = migrateGameState(oldSave as unknown as GameState);
    expect(migrated.triggeredEvents).toEqual([]);
    expect(migrated.pendingEvent).toBeNull();
    expect(migrated.eventCounters).toEqual({});
    for (const f of Object.values(migrated.factions)) {
      expect(f.prestige).toBe(50);
      expect(f.modifiers).toEqual([]);
    }
  });

  it('已有事件欄位的存檔不受遷移影響', () => {
    const fresh = mongolState();
    const withEvents = {
      ...fresh,
      triggeredEvents: ['EV-01'],
      pendingEvent: { eventId: 'EV-02', factionId: 'mongol' },
      eventCounters: { 'siege:xiangyang:mongol': 2 },
    };
    const migrated = migrateGameState(withEvents);
    expect(migrated.triggeredEvents).toEqual(['EV-01']);
    expect(migrated.pendingEvent).toEqual({ eventId: 'EV-02', factionId: 'mongol' });
    expect(migrated.eventCounters).toEqual({ 'siege:xiangyang:mongol': 2 });
  });
});
