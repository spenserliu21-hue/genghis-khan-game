/**
 * Phase 3C-4 — 季節奇遇 13 類（引擎＋UI 邏輯層）。
 *
 * 覆蓋：13 類每類的觸發條件（成立＋不成立）、每類效果套用、SE-03／SE-09／SE-13
 * 兩分支選擇、每城每季 1 類與每勢力每季 3 類上限、SE-07 設施真實破壞、
 * SE-10 寶物授予與全有主替代、SE-06 壽命延長、SE-08 的 foodIncome 與
 * 學堂減半進結算、SE-12 兩種觸發來源、pendingEncounter 流程與舊存檔遷移、
 * SE-02 野外 AP -1 與 SE-12 王室出仕進 endTurn。
 *
 * 測試策略：觸發條件與分支效果直接呼叫奇遇定義的 condition／apply
 * （種子以固定 rng 值或 findSeed 控制）；流程面走
 * evaluateSeasonalEncounters／applyEncounterChoice／
 * maybeTriggerTombTreasure；只有 SE-02 AP、SE-08 學堂減半與 SE-12 出仕
 * 走完整 endTurn（20 秒逾時，與既有慢測試同口徑）。
 */
import { describe, expect, it } from 'vitest';
import { TURNS_PER_SEASON } from '../../utils/calendar';
import {
  buildImprovement,
  calculateCityPreview,
  createInitialGameState,
  endTurn,
  findIdleGeneralsAtCity,
  startCityConstruction,
  tickCityDomesticJobs,
} from '../gameEngine';
import {
  applyEncounterChoice,
  deriveTombSeed,
  evaluateSeasonalEncounters,
  getCulturePrimaryAxis,
  getEncounterBranchAvailability,
  getSeasonalEncounter,
  getUnownedTreasures,
  marriageCounterKey,
  maybeTriggerTombTreasure,
  recordMarriageEncounter,
  royalDebutCounterKey,
  SEASONAL_ENCOUNTERS,
  type SeasonalEncounterDef,
} from '../seasonalEncounters';
import { getActiveFactionModifierValue } from '../historicalEvents';
import { migrateGameState } from '../../utils/storage';
import type { Caravan, City, GameState, General, HexTile, Unit } from '../../types/game';
import { getNeighbors, hexKey } from '../../utils/hex';

function mongolState(): GameState {
  return createInitialGameState('mongol');
}

/** 玩家為金國時，蒙古／南宋皆為 AI（測 AI 選擇型奇遇自動選分支用）。 */
function jinPlayerState(): GameState {
  return createInitialGameState('jin');
}

/** 玩家為南宋時，蒙古為 AI；臨安為玩家沿海城（測 SE-09 待決用）。 */
function songPlayerState(): GameState {
  return createInitialGameState('song');
}

function enc(id: string): SeasonalEncounterDef {
  const found = getSeasonalEncounter(id);
  if (!found) throw new Error(`找不到奇遇 ${id}`);
  return found;
}

/** 固定回傳值的 rng（測試分支內擲骰用）。 */
function rngVal(v: number): () => number {
  return () => v;
}

function withSeason(state: GameState, season: GameState['season'], year = state.year): GameState {
  return { ...state, year, season };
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

/** 覆寫一個勢力的欄位（測試佈置用）。 */
function patchFaction(
  state: GameState,
  id: string,
  patch: Partial<GameState['factions'][string]>
): GameState {
  const f = state.factions[id];
  if (!f) throw new Error(`找不到勢力 ${id}`);
  return { ...state, factions: { ...state.factions, [id]: { ...f, ...patch } } };
}

/** 直接改寫一格地塊（測試佈置用）。 */
function setTile(state: GameState, col: number, row: number, patch: Partial<HexTile>): GameState {
  const key = hexKey(col, row);
  const t = state.tiles[key];
  if (!t) throw new Error(`找不到地塊 ${key}`);
  return { ...state, tiles: { ...state.tiles, [key]: { ...t, ...patch } } };
}

/** 在都市周邊偏移格佈置設施（測試佈置用，偏移皆在領土半徑內）。 */
function placeNearCity(
  state: GameState,
  cityId: string,
  offsets: Array<[number, number]>,
  patch: Partial<HexTile>
): GameState {
  const city = state.cities[cityId];
  if (!city) throw new Error(`找不到都市 ${cityId}`);
  let s = state;
  for (const [dc, dr] of offsets) {
    s = setTile(s, city.col + dc, city.row + dr, patch);
  }
  return s;
}

/** 將都市周邊的海洋格改為平原（測試佈置用：克魯倫天生鄰接海洋，SE-09 會搶先觸發）。 */
function makeCityInland(state: GameState, cityId: string): GameState {
  const city = state.cities[cityId];
  if (!city) throw new Error(`找不到都市 ${cityId}`);
  let s = state;
  for (const n of getNeighbors(city.col, city.row, s.mapCols, s.mapRows)) {
    const tile = s.tiles[hexKey(n.col, n.row)];
    if (tile?.terrain === 'ocean') {
      s = setTile(s, n.col, n.row, { terrain: 'plains' });
    }
  }
  return s;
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

/** 直接放入一支商隊（測試佈置用）。 */
function addCaravan(
  state: GameState,
  fields: Pick<Caravan, 'factionId' | 'homeCityId' | 'targetCityId'> &
    Partial<Pick<Caravan, 'col' | 'row' | 'tripsCompleted' | 'totalGoldEarned'>>
): { state: GameState; caravan: Caravan } {
  const id = `caravan_test_${Object.keys(state.caravans).length}`;
  const home = state.cities[fields.homeCityId];
  const caravan: Caravan = {
    id,
    name: '測試商隊',
    factionId: fields.factionId,
    homeCityId: fields.homeCityId,
    targetCityId: fields.targetCityId,
    col: fields.col ?? home?.col ?? 0,
    row: fields.row ?? home?.row ?? 0,
    direction: 'outbound',
    cargoSpecialtyId: home?.specialtyId ?? 'wine_wool',
    pendingCultureGain: {},
    path: [
      { col: home?.col ?? 0, row: home?.row ?? 0 },
      { col: state.cities[fields.targetCityId]?.col ?? 0, row: state.cities[fields.targetCityId]?.row ?? 0 },
    ],
    pathIndex: 0,
    speed: 6,
    tripsCompleted: fields.tripsCompleted ?? 0,
    totalGoldEarned: fields.totalGoldEarned ?? 0,
  };
  return {
    state: { ...state, caravans: { ...state.caravans, [id]: caravan } },
    caravan,
  };
}

/** 與 gameEngine 的 seededRandom 同源 LCG（找機率種子用）。 */
function lcgSeq(seed: number, n: number): number[] {
  let s = Math.abs(Math.floor(seed)) >>> 0;
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    s = (s * 1664525 + 1013904223) >>> 0;
    out.push(s / 4294967296);
  }
  return out;
}

function lcgFirst(seed: number): number {
  return lcgSeq(seed, 1)[0];
}

function findSeed(predicate: (first: number) => boolean): number {
  for (let i = 1; i < 100000; i++) {
    const seed = i * 7919 + 7;
    if (predicate(lcgFirst(seed))) return seed;
  }
  throw new Error('找不到符合條件的種子');
}

/** 機率型奇遇皆命中的種子（首擲 < 0.08，低於 SE-10 的 8%）。 */
function hitSeed(): number {
  return findSeed((f) => f < 0.08);
}

/** 機率型奇遇皆不命中的種子（首擲 ≥ 0.25，高於所有季末機率 25%／15%）。 */
function missSeed(): number {
  return findSeed((f) => f >= 0.25);
}

/** 機率 15%／25% 的奇遇命中、SE-13（12%）與 SE-10（8%）不命中的種子（首擲 ∈ [0.12, 0.25)）。 */
function midSeed(): number {
  return findSeed((f) => f >= 0.12 && f < 0.25);
}

/** 哈拉和林周邊三格農田（領土半徑 3 內），供 SE-01 佈置用。 */
function withKarakorumFarms(state: GameState): GameState {
  return placeNearCity(state, 'karakorum', [[1, 0], [-1, 0], [0, 1]], {
    improvement: 'farm',
    ownerFactionId: 'mongol',
  });
}

describe('奇遇表完整性', () => {
  it('共 13 類，SE-01～SE-13 無缺漏、無重複', () => {
    expect(SEASONAL_ENCOUNTERS).toHaveLength(13);
    const ids = SEASONAL_ENCOUNTERS.map((e) => e.id);
    expect(new Set(ids).size).toBe(13);
    for (let i = 1; i <= 13; i++) {
      expect(ids).toContain(`SE-${String(i).padStart(2, '0')}`);
    }
  });

  it('每類皆有名稱／敘述／觸發條件／效果；選擇型 SE-03／SE-09／SE-13 有 A/B 兩分支，非選擇型無分支', () => {
    for (const e of SEASONAL_ENCOUNTERS) {
      expect(e.name.length).toBeGreaterThan(0);
      expect(e.narrative.length).toBeGreaterThan(0);
      expect(typeof e.condition).toBe('function');
      expect(typeof e.apply).toBe('function');
      if (e.id === 'SE-03' || e.id === 'SE-09' || e.id === 'SE-13') {
        expect(e.choice).toBe(true);
        expect(e.branches).toHaveLength(2);
        expect(e.branches![0].id).toBe('A');
        expect(e.branches![1].id).toBe('B');
        for (const b of e.branches!) {
          expect(b.effectText(mongolState(), 'mongol', 'karakorum').length).toBeGreaterThan(0);
        }
      } else {
        expect(e.choice).toBe(false);
        expect(e.branches).toBeUndefined();
      }
    }
    expect(enc('SE-10').evaluation).toBe('build');
    for (const e of SEASONAL_ENCOUNTERS) {
      if (e.id !== 'SE-10') expect(e.evaluation).toBe('seasonal');
    }
  });
});

describe('SE-01 五穀豐登', () => {
  it('條件：秋季領土農田 ≥3 成立；夏季、農田 2 處、他勢力都市、災害都市皆不成立', () => {
    const autumn = withSeason(withKarakorumFarms(mongolState()), 'autumn');
    expect(enc('SE-01').condition(autumn, 'mongol', 'karakorum')).toBe(true);
    const twoFarms = placeNearCity(mongolState(), 'karakorum', [[1, 0], [-1, 0]], {
      improvement: 'farm',
      ownerFactionId: 'mongol',
    });
    expect(enc('SE-01').condition(withSeason(twoFarms, 'autumn'), 'mongol', 'karakorum')).toBe(false);
    expect(enc('SE-01').condition(withSeason(withKarakorumFarms(mongolState()), 'summer'), 'mongol', 'karakorum')).toBe(false);
    expect(enc('SE-01').condition(autumn, 'jin', 'karakorum')).toBe(false);
    // 「非荒災」：該城本季已有 SE-02／SE-08 觸發（disasterCities）時不成立。
    expect(
      enc('SE-01').condition(autumn, 'mongol', 'karakorum', {
        disasterCities: new Set(['karakorum']),
      })
    ).toBe(false);
    // 他城災害不影響本城。
    expect(
      enc('SE-01').condition(autumn, 'mongol', 'karakorum', {
        disasterCities: new Set(['kerulen']),
      })
    ).toBe(true);
  });

  it('效果：糧 +35%（以本季糧食收入計）、民忠 +5', () => {
    const s = withSeason(withKarakorumFarms(mongolState()), 'autumn');
    const preview = calculateCityPreview(s, 'karakorum');
    const expectedBonus = Math.round(preview.foodIncome * 0.35);
    const res = enc('SE-01').apply(s, 'mongol', 'karakorum', null, rngVal(0.5));
    expect(res.state.factions['mongol'].food).toBe(s.factions['mongol'].food + expectedBonus);
    expect(res.state.cities['karakorum'].loyalty).toBe(
      Math.min(100, s.cities['karakorum'].loyalty + 5)
    );
    expect(res.notes.join('')).toContain(`糧 +${expectedBonus}`);
  });
});

describe('SE-02 草原白災', () => {
  it('條件：冬季草原／苔原都市成立；冬季平原、夏季草原、他勢力都市皆不成立', () => {
    const winter = withSeason(mongolState(), 'winter');
    const steppe = setTile(winter, 166, 36, { terrain: 'steppe' });
    expect(enc('SE-02').condition(steppe, 'mongol', 'karakorum')).toBe(true);
    const tundra = setTile(winter, 166, 36, { terrain: 'tundra' });
    expect(enc('SE-02').condition(tundra, 'mongol', 'karakorum')).toBe(true);
    expect(enc('SE-02').condition(winter, 'mongol', 'karakorum')).toBe(false); // 哈拉和林為森林
    expect(enc('SE-02').condition(withSeason(setTile(mongolState(), 166, 36, { terrain: 'steppe' }), 'summer'), 'mongol', 'karakorum')).toBe(false);
    expect(enc('SE-02').condition(steppe, 'jin', 'karakorum')).toBe(false);
  });

  it('效果：糧 -30%（以本季糧食收入計，扣到 0 為止）', () => {
    const s = withSeason(setTile(mongolState(), 166, 36, { terrain: 'steppe' }), 'winter');
    const preview = calculateCityPreview(s, 'karakorum');
    const expectedLoss = Math.round(preview.foodIncome * 0.3);
    const res = enc('SE-02').apply(s, 'mongol', 'karakorum', null, rngVal(0.5));
    expect(res.state.factions['mongol'].food).toBe(s.factions['mongol'].food - expectedLoss);
    const poor = patchFaction(s, 'mongol', { food: Math.max(0, expectedLoss - 1) });
    const res2 = enc('SE-02').apply(poor, 'mongol', 'karakorum', null, rngVal(0.5));
    expect(res2.state.factions['mongol'].food).toBe(0);
  });

  it(
    'endTurn：冬季觸發後野外部隊 AP -1、都市格上部隊不扣',
    async () => {
      const base = withSeason(setTile(mongolState(), 166, 36, { terrain: 'steppe' }), 'winter');
      // 野外：蒙古工作隊（現有部隊，領隊 gen_044）移至哈拉和林外兩格的平原。
      const worker = Object.values(base.units).find((u) => u.factionId === 'mongol')!;
      const field = setTile(base, 168, 36, { terrain: 'plains' });
      const moved: GameState = {
        ...field,
        units: { ...field.units, [worker.id]: { ...worker, col: 168, row: 36 } },
      };
      // 都市格上：另派一支部隊駐守哈拉和林（領隊為成吉思汗）。
      const { state: ready, unit: cityUnit } = spawnUnit(moved, {
        factionId: 'mongol',
        type: 'worker',
        col: 166,
        row: 36,
        generalId: 'genghis',
      });
      const after = endTurn(ready);
      const fieldAfter = after.units[worker.id];
      const cityAfter = after.units[cityUnit.id];
      expect(fieldAfter).toBeDefined();
      expect(cityAfter).toBeDefined();
      expect(fieldAfter!.ap).toBe(fieldAfter!.maxAp - 1);
      expect(cityAfter!.ap).toBe(cityAfter!.maxAp);
    },
    20000
  );
});

describe('SE-03 絲路商隊遇劫', () => {
  /** 無主荒漠格上的蒙古商隊（冬季；蒙古城市民忠調低，排除 SE-11 干擾）。 */
  function robberySetup(state: GameState): { state: GameState; caravan: Caravan } {
    let s = patchCity(state, 'karakorum', { loyalty: 50 });
    s = patchCity(s, 'kerulen', { loyalty: 50 });
    // 克魯倫天生鄰接海洋（SE-09 會搶先觸發），先改為內陸。
    s = makeCityInland(s, 'kerulen');
    s = makeCityInland(s, 'karakorum');
    const { state: s2, caravan } = addCaravan(s, {
      factionId: 'mongol',
      homeCityId: 'karakorum',
      targetCityId: 'paris',
      col: 150,
      row: 40,
      totalGoldEarned: 850,
    });
    s = setTile(s2, 150, 40, { terrain: 'desert', ownerFactionId: null });
    return { state: s, caravan };
  }

  it('條件：無主荒漠／山道格成立；平原、有主荒漠皆不成立', () => {
    const { state, caravan } = robberySetup(mongolState());
    expect(enc('SE-03').condition(state, 'mongol', caravan.id)).toBe(true);
    const mountain = setTile(state, 150, 40, { terrain: 'mountain', ownerFactionId: null });
    expect(enc('SE-03').condition(mountain, 'mongol', caravan.id)).toBe(true);
    const plains = setTile(state, 150, 40, { terrain: 'plains', ownerFactionId: null });
    expect(enc('SE-03').condition(plains, 'mongol', caravan.id)).toBe(false);
    const owned = setTile(state, 150, 40, { terrain: 'desert', ownerFactionId: 'jin' });
    expect(enc('SE-03').condition(owned, 'mongol', caravan.id)).toBe(false);
    // 機率 25%：首擲 <0.25 命中、≥0.25 不命中。
    expect(enc('SE-03').chance!(state, 'mongol', caravan.id, rngVal(0.24))).toBe(true);
    expect(enc('SE-03').chance!(state, 'mongol', caravan.id, rngVal(0.25))).toBe(false);
  });

  it('A：損失（累計利潤＋150）的 35% 取整，扣到 0 為止', () => {
    const { state, caravan } = robberySetup(mongolState());
    const res = enc('SE-03').apply(state, 'mongol', caravan.id, 'A', rngVal(0.5));
    expect(res.state.factions['mongol'].gold).toBe(1050 - Math.round((850 + 150) * 0.35));
    const poor = patchFaction(state, 'mongol', { gold: 100 });
    const res2 = enc('SE-03').apply(poor, 'mongol', caravan.id, 'A', rngVal(0.5));
    expect(res2.state.factions['mongol'].gold).toBe(0);
  });

  it('B：花金 80 僱傭護衛免損；國庫 <80 時分支停用並寫原因', () => {
    const { state, caravan } = robberySetup(mongolState());
    const res = enc('SE-03').apply(state, 'mongol', caravan.id, 'B', rngVal(0.5));
    expect(res.state.factions['mongol'].gold).toBe(1050 - 80);
    const avail = getEncounterBranchAvailability(state, 'mongol', enc('SE-03'));
    expect(avail.A.available).toBe(true);
    expect(avail.B.available).toBe(true);
    const poor = patchFaction(state, 'mongol', { gold: 79 });
    const avail2 = getEncounterBranchAvailability(poor, 'mongol', enc('SE-03'));
    expect(avail2.B.available).toBe(false);
    expect(avail2.B.reason).toContain('80');
    const res2 = applyEncounterChoice(
      { ...poor, pendingEncounter: { encounterId: 'SE-03', factionId: 'mongol', caravanId: caravan.id } },
      'SE-03',
      'mongol',
      'B'
    );
    expect(res2.ok).toBe(false);
    expect(res2.state.pendingEncounter).not.toBeNull();
  });

  it('玩家流程：評估後進 pendingEncounter 且未扣款；選 A 扣款並清除待決', () => {
    const { state, caravan } = robberySetup(withSeason(mongolState(), 'winter'));
    const ev = evaluateSeasonalEncounters(state, midSeed());
    expect(ev.state.pendingEncounter).toEqual({
      encounterId: 'SE-03',
      factionId: 'mongol',
      caravanId: caravan.id,
    });
    expect(ev.state.factions['mongol'].gold).toBe(1050);
    const res = applyEncounterChoice(ev.state, 'SE-03', 'mongol', 'A');
    expect(res.ok).toBe(true);
    expect(res.state.factions['mongol'].gold).toBe(1050 - Math.round((850 + 150) * 0.35));
    expect(res.state.pendingEncounter).toBeNull();
    expect(res.notes!.join('')).toContain('35%');
    // 與待決不符的選擇被拒絕。
    const bad = applyEncounterChoice(ev.state, 'SE-09', 'mongol', 'A');
    expect(bad.ok).toBe(false);
  });

  it('玩家流程：選 B 花金 80 免損', () => {
    const { state } = robberySetup(withSeason(mongolState(), 'winter'));
    const ev = evaluateSeasonalEncounters(state, midSeed());
    const res = applyEncounterChoice(ev.state, 'SE-03', 'mongol', 'B');
    expect(res.ok).toBe(true);
    expect(res.state.factions['mongol'].gold).toBe(1050 - 80);
    expect(res.state.pendingEncounter).toBeNull();
  });

  it('AI：金 ≥500 選 B，否則選 A；不進 pendingEncounter', () => {
    const { state: rich } = robberySetup(withSeason(jinPlayerState(), 'winter'));
    const evRich = evaluateSeasonalEncounters(rich, midSeed());
    expect(evRich.state.pendingEncounter).toBeNull();
    expect(evRich.state.factions['mongol'].gold).toBe(1050 - 80);
    const { state: poorBase } = robberySetup(withSeason(jinPlayerState(), 'winter'));
    const poor = patchFaction(poorBase, 'mongol', { gold: 400 });
    const evPoor = evaluateSeasonalEncounters(poor, midSeed());
    expect(evPoor.state.pendingEncounter).toBeNull();
    expect(evPoor.state.factions['mongol'].gold).toBe(400 - Math.round((850 + 150) * 0.35));
  });
});

describe('SE-04 異國工匠投效', () => {
  /** 往返哈拉和林（蒙古）與巴黎（西歐）的蒙古商隊，已跑 3 趟。 */
  function craftsmanSetup(state: GameState): { state: GameState; caravan: Caravan } {
    const { state: s, caravan } = addCaravan(state, {
      factionId: 'mongol',
      homeCityId: 'karakorum',
      targetCityId: 'paris',
      tripsCompleted: 3,
    });
    return { state: s, caravan };
  }

  it('條件：≥3 趟且往返文化圈不同成立；2 趟、同文化圈皆不成立', () => {
    const { state, caravan } = craftsmanSetup(mongolState());
    expect(enc('SE-04').condition(state, 'mongol', caravan.id)).toBe(true);
    const twoTrips = addCaravan(mongolState(), {
      factionId: 'mongol',
      homeCityId: 'karakorum',
      targetCityId: 'paris',
      tripsCompleted: 2,
    });
    expect(enc('SE-04').condition(twoTrips.state, 'mongol', twoTrips.caravan.id)).toBe(false);
    const sameCulture = addCaravan(mongolState(), {
      factionId: 'mongol',
      homeCityId: 'karakorum',
      targetCityId: 'kerulen',
      tripsCompleted: 3,
    });
    expect(enc('SE-04').condition(sameCulture.state, 'mongol', sameCulture.caravan.id)).toBe(false);
    // 機率 25%。
    expect(enc('SE-04').chance!(state, 'mongol', caravan.id, rngVal(0.24))).toBe(true);
    expect(enc('SE-04').chance!(state, 'mongol', caravan.id, rngVal(0.25))).toBe(false);
  });

  it('效果：勢力文化點 +35；30% 機率獲贈特產金 +200', () => {
    const { state, caravan } = craftsmanSetup(mongolState());
    const cpBefore = state.factions['mongol'].culturePoints ?? 0;
    const res = enc('SE-04').apply(state, 'mongol', caravan.id, null, rngVal(0.2));
    expect(res.state.factions['mongol'].culturePoints).toBe(cpBefore + 35);
    expect(res.state.factions['mongol'].gold).toBe(1050 + 200);
    const res2 = enc('SE-04').apply(state, 'mongol', caravan.id, null, rngVal(0.5));
    expect(res2.state.factions['mongol'].culturePoints).toBe(cpBefore + 35);
    expect(res2.state.factions['mongol'].gold).toBe(1050);
  });

  it('計入出發城額度：出發城本季已有奇遇時不觸發', () => {
    // 秋季：哈拉和林農田 ≥3 觸發 SE-01（用掉本城額度），商隊 SE-04 須跳過。
    let s = withSeason(withKarakorumFarms(mongolState()), 'autumn');
    s = patchCity(s, 'karakorum', { loyalty: 50 });
    s = patchCity(s, 'kerulen', { loyalty: 50 });
    const { state: s2, caravan } = addCaravan(s, {
      factionId: 'mongol',
      homeCityId: 'karakorum',
      targetCityId: 'paris',
      tripsCompleted: 3,
      col: 160,
      row: 36,
    });
    // 商隊置於平原格（SE-03 不成立），只剩 SE-04 可考慮。
    const s3 = setTile(s2, 160, 36, { terrain: 'plains', ownerFactionId: null });
    const ev = evaluateSeasonalEncounters(s3, hitSeed());
    expect(ev.state.cities['karakorum'].cultureLevels.craft).toBe(
      s2.cities['karakorum'].cultureLevels.craft
    );
    expect(ev.state.cities['karakorum'].loyalty).toBe(
      Math.min(100, s2.cities['karakorum'].loyalty + 5)
    );
    expect(caravan.id).toBeDefined();
  });
});

describe('SE-05 汗血名馬獻貢', () => {
  it('條件：春季蒙古成立；夏季蒙古、非蒙古無牧馬場不成立；有牧馬場成立', () => {
    const spring = withSeason(mongolState(), 'spring');
    expect(enc('SE-05').condition(spring, 'mongol', 'karakorum')).toBe(true);
    expect(enc('SE-05').condition(withSeason(mongolState(), 'summer'), 'mongol', 'karakorum')).toBe(false);
    const songSpring = withSeason(songPlayerState(), 'spring');
    expect(enc('SE-05').condition(songSpring, 'song', 'linan')).toBe(false);
    const withStable = placeNearCity(songSpring, 'linan', [[1, 0]], {
      improvement: 'horse_breeding',
      ownerFactionId: 'song',
    });
    expect(enc('SE-05').condition(withStable, 'song', 'linan')).toBe(true);
    // 機率 25%。
    expect(enc('SE-05').chance!(spring, 'mongol', 'karakorum', rngVal(0.24))).toBe(true);
    expect(enc('SE-05').chance!(spring, 'mongol', 'karakorum', rngVal(0.25))).toBe(false);
  });

  it('效果：汗血寶馬已有主（摩訶末持有）時金 +200', () => {
    const s = withSeason(mongolState(), 'spring');
    expect(s.treasures['TR-07'].ownerGeneralId).toBe('muhammad');
    const res = enc('SE-05').apply(s, 'mongol', 'karakorum', null, rngVal(0.5));
    expect(res.state.factions['mongol'].gold).toBe(1050 + 200);
  });

  it('效果：無主且君主已有寶物時入首都城庫', () => {
    let s = withSeason(mongolState(), 'spring');
    s = {
      ...s,
      treasures: {
        ...s.treasures,
        'TR-07': { ...s.treasures['TR-07'], ownerGeneralId: null, cityId: 'samarkand' },
      },
    };
    expect(s.generals['genghis'].treasureIds).toContain('TR-01');
    const res = enc('SE-05').apply(s, 'mongol', 'karakorum', null, rngVal(0.5));
    expect(res.state.treasures['TR-07'].ownerGeneralId).toBeNull();
    expect(res.state.treasures['TR-07'].cityId).toBe('karakorum');
    expect(res.state.generals['genghis'].treasureIds).not.toContain('TR-07');
    expect(res.state.factions['mongol'].gold).toBe(1050);
  });

  it('效果：無主且君主無寶物時君主持有', () => {
    let s = withSeason(mongolState(), 'spring');
    s = patchGeneral(s, 'genghis', { treasureIds: [] });
    s = {
      ...s,
      treasures: {
        ...s.treasures,
        'TR-01': { ...s.treasures['TR-01'], ownerGeneralId: null, cityId: 'karakorum' },
        'TR-07': { ...s.treasures['TR-07'], ownerGeneralId: null, cityId: 'samarkand' },
      },
    };
    const res = enc('SE-05').apply(s, 'mongol', 'karakorum', null, rngVal(0.5));
    expect(res.state.generals['genghis'].treasureIds).toContain('TR-07');
    expect(res.state.treasures['TR-07'].ownerGeneralId).toBe('genghis');
    expect(res.state.factions['mongol'].gold).toBe(1050);
  });
});

describe('SE-06 名醫學者過訪', () => {
  /** 哈拉和林領土有學堂；哲別改為 65 歲駐哈拉和林（deathYear 1250）。 */
  function scholarSetup(state: GameState): GameState {
    let s = placeNearCity(state, 'karakorum', [[1, 0]], {
      improvement: 'academy',
      ownerFactionId: 'mongol',
    });
    s = patchGeneral(s, 'jebe', { birthYear: 1141, deathYear: 1250, cityId: 'karakorum' });
    return s;
  }

  it('條件：領土有學堂成立；無學堂不成立', () => {
    const s = scholarSetup(mongolState());
    expect(enc('SE-06').condition(s, 'mongol', 'karakorum')).toBe(true);
    expect(enc('SE-06').condition(mongolState(), 'mongol', 'karakorum')).toBe(false);
    expect(enc('SE-06').chance!(s, 'mongol', 'karakorum', rngVal(0.24))).toBe(true);
    expect(enc('SE-06').chance!(s, 'mongol', 'karakorum', rngVal(0.25))).toBe(false);
  });

  it('效果：民忠 +6、勢力文化點 +20；駐城高齡將領 deathYear +1（rng<0.5）或 +2（rng≥0.5）', () => {
    const s = scholarSetup(mongolState());
    const cpBefore = s.factions['mongol'].culturePoints ?? 0;
    const res = enc('SE-06').apply(s, 'mongol', 'karakorum', null, rngVal(0.2));
    expect(res.state.cities['karakorum'].loyalty).toBe(
      Math.min(100, s.cities['karakorum'].loyalty + 6)
    );
    expect(res.state.factions['mongol'].culturePoints).toBe(cpBefore + 20);
    expect(res.state.generals['jebe'].deathYear).toBe(1251);
    const res2 = enc('SE-06').apply(s, 'mongol', 'karakorum', null, rngVal(0.7));
    expect(res2.state.generals['jebe'].deathYear).toBe(1252);
    // 60 歲以下將領不受影響。
    expect(res.state.generals['genghis'].deathYear).toBe(s.generals['genghis'].deathYear);
  });

  it('架空長壽模式下照樣加壽命、編年史註明死亡年本就無效', () => {
    const s = { ...scholarSetup(mongolState()), lifespanMode: 'immortal' as const };
    const res = enc('SE-06').apply(s, 'mongol', 'karakorum', null, rngVal(0.2));
    expect(res.state.generals['jebe'].deathYear).toBe(1251);
    expect(res.notes.join('')).toContain('架空長壽');
  });

  it('駐城無高齡將領時只加民忠與勢力文化點', () => {
    const s = placeNearCity(mongolState(), 'karakorum', [[1, 0]], {
      improvement: 'academy',
      ownerFactionId: 'mongol',
    });
    const cpBefore = s.factions['mongol'].culturePoints ?? 0;
    const res = enc('SE-06').apply(s, 'mongol', 'karakorum', null, rngVal(0.2));
    expect(res.notes.join('')).not.toContain('延壽');
    expect(res.state.factions['mongol'].culturePoints).toBe(cpBefore + 20);
  });
});

describe('SE-07 重稅民變', () => {
  /** 清除哈拉和林領土內既有設施，避免開局預設農田／村莊干擾單一設施破壞測試。 */
  function clearKarakorumImprovements(state: GameState): GameState {
    const tiles = { ...state.tiles };
    for (const [k, t] of Object.entries(tiles)) {
      if (t.ownerFactionId === 'mongol' && t.improvement !== 'none') {
        const d = Math.max(
          Math.abs(t.col - state.cities['karakorum'].col),
          Math.abs(t.row - state.cities['karakorum'].row)
        );
        if (d <= 4) {
          tiles[k] = { ...t, improvement: 'none' };
        }
      }
    }
    return { ...state, tiles };
  }

  /** 民忠 40、重稅的哈拉和林；領土內一處農田（有道路、屬蒙古）。 */
  function revoltSetup(state: GameState): GameState {
    let s = clearKarakorumImprovements(state);
    s = patchCity(s, 'karakorum', { loyalty: 40, taxRate: 'high' });
    s = placeNearCity(s, 'karakorum', [[1, 0]], {
      improvement: 'farm',
      ownerFactionId: 'mongol',
      hasRoad: true,
    });
    return s;
  }

  it('條件：民忠 <45 且重稅成立；民忠 ≥45、稅率一般皆不成立', () => {
    const s = revoltSetup(mongolState());
    expect(enc('SE-07').condition(s, 'mongol', 'karakorum')).toBe(true);
    expect(enc('SE-07').condition(patchCity(s, 'karakorum', { loyalty: 45 }), 'mongol', 'karakorum')).toBe(false);
    expect(enc('SE-07').condition(patchCity(s, 'karakorum', { taxRate: 'normal' }), 'mongol', 'karakorum')).toBe(false);
  });

  it('效果：人口 -8%（下限 1000）、領土內設施真實破壞一處且道路保留', () => {
    const s = revoltSetup(mongolState());
    const popBefore = s.cities['karakorum'].population;
    const res = enc('SE-07').apply(s, 'mongol', 'karakorum', null, rngVal(0.5));
    expect(res.state.cities['karakorum'].population).toBe(Math.round(popBefore * 0.92));
    const tile = res.state.tiles[hexKey(167, 36)];
    expect(tile.improvement).toBe('none');
    expect(tile.hasRoad).toBe(true);
    expect(res.notes.join('')).toContain('農田');
  });

  it('領土內無設施時只扣人口', () => {
    // 先清除哈拉和林領土內所有既有設施（含 Lv.4 預設鄰近村莊與農田）才算「無設施」。
    let s = clearKarakorumImprovements(mongolState());
    s = patchCity(s, 'karakorum', { loyalty: 40, taxRate: 'high' });
    const popBefore = s.cities['karakorum'].population;
    const res = enc('SE-07').apply(s, 'mongol', 'karakorum', null, rngVal(0.5));
    expect(res.state.cities['karakorum'].population).toBe(Math.round(popBefore * 0.92));
    expect(res.notes.join('')).toContain('無設施可毀');
  });
});

describe('SE-08 邊境疫病', () => {
  it('條件：夏季人口 ≥35000 成立；人口不足、冬季皆不成立', () => {
    const summer = withSeason(patchCity(mongolState(), 'karakorum', { population: 40000 }), 'summer');
    expect(enc('SE-08').condition(summer, 'mongol', 'karakorum')).toBe(true);
    expect(enc('SE-08').condition(patchCity(summer, 'karakorum', { population: 34999 }), 'mongol', 'karakorum')).toBe(false);
    expect(enc('SE-08').condition(withSeason(patchCity(mongolState(), 'karakorum', { population: 40000 }), 'winter'), 'mongol', 'karakorum')).toBe(false);
    expect(enc('SE-08').condition(summer, 'jin', 'karakorum')).toBe(false);
  });

  it('效果：人口 -5%（下限 1000）、foodIncome 修正 -0.15、untilTurn turn+2 季（12 回合）、糧食收入下降', () => {
    const s = withSeason(patchCity(mongolState(), 'karakorum', { population: 40000 }), 'summer');
    const previewBefore = calculateCityPreview(s, 'karakorum');
    const res = enc('SE-08').apply(s, 'mongol', 'karakorum', null, rngVal(0.5));
    expect(res.state.cities['karakorum'].population).toBe(38000);
    expect(getActiveFactionModifierValue(res.state, 'mongol', 'foodIncome')).toBe(-0.15);
    const mod = (res.state.factions['mongol'].modifiers ?? []).find(
      (m) => m.kind === 'foodIncome' && m.source === 'SE-08'
    );
    expect(mod).toBeDefined();
    expect(mod!.untilTurn).toBe(s.turn + 2 * TURNS_PER_SEASON);
    const previewAfter = calculateCityPreview(res.state, 'karakorum');
    expect(previewAfter.foodIncome).toBeLessThan(previewBefore.foodIncome);
    // 兩次取整可能差 1（先取整再 ×0.85 vs 直接 ×0.85 後取整）。
    expect(Math.abs(previewAfter.foodIncome - Math.round(previewBefore.foodIncome * 0.85))).toBeLessThanOrEqual(1);
    // 修正到期：turn + 2 * TURNS_PER_SEASON（12 回合）時歸零。
    expect(getActiveFactionModifierValue({ ...res.state, turn: s.turn + 2 * TURNS_PER_SEASON }, 'mongol', 'foodIncome')).toBe(0);
  });

  it(
    '學堂減半進結算：有 foodIncome 修正時學堂學術增益減半（取整）',
    async () => {
      // 哈拉和林規模改為 1（領土半徑 1），學堂置於 2 格外：歲入掃描（半徑 2）
      // 計入學堂，SE-06 領土判定（半徑 1）不計入，避免 SE-06 額外加學術。
      function setup(withPlague: boolean): GameState {
        let s = withSeason(mongolState(), 'autumn');
        s = patchCity(s, 'karakorum', { scale: 1 });
        s = placeNearCity(s, 'karakorum', [[2, 0], [-2, 0]], {
          improvement: 'academy',
          ownerFactionId: 'mongol',
        });
        if (withPlague) {
          s = patchFaction(s, 'mongol', {
            modifiers: [
              { kind: 'foodIncome', value: -0.15, untilTurn: s.turn + 2, source: 'SE-08' },
            ],
          });
        }
        return s;
      }
      const baseCp = setup(false).factions['mongol'].culturePoints ?? 0;
      const normal = endTurn(setup(false));
      const halved = endTurn(setup(true));
      expect((normal.factions['mongol'].culturePoints ?? 0) - baseCp).toBeGreaterThan(
        (halved.factions['mongol'].culturePoints ?? 0) - baseCp
      );
    },
    20000
  );
});

describe('SE-09 海盜侵擾商港', () => {
  it('條件：具名四城成立；內陸城不成立；鄰接海洋的都市亦成立', () => {
    const s = songPlayerState();
    expect(enc('SE-09').condition(s, 'song', 'linan')).toBe(true);
    expect(enc('SE-09').condition(s, 'song', 'chengdu')).toBe(false);
    const m = mongolState();
    expect(enc('SE-09').condition(m, 'mongol', 'karakorum')).toBe(false);
    const coastal = setTile(m, 167, 36, { terrain: 'ocean' });
    expect(enc('SE-09').condition(coastal, 'mongol', 'karakorum')).toBe(true);
    // 機率 25%。
    expect(enc('SE-09').chance!(s, 'song', 'linan', rngVal(0.24))).toBe(true);
    expect(enc('SE-09').chance!(s, 'song', 'linan', rngVal(0.25))).toBe(false);
  });

  it('A：金 -國庫 10%（至少 150），國庫不足時扣到 0 為止', () => {
    const s = songPlayerState();
    const res = enc('SE-09').apply(s, 'song', 'linan', 'A', rngVal(0.5));
    expect(res.state.factions['song'].gold).toBe(1450 - 150);
    const rich = patchFaction(s, 'song', { gold: 5000 });
    const resRich = enc('SE-09').apply(rich, 'song', 'linan', 'A', rngVal(0.5));
    expect(resRich.state.factions['song'].gold).toBe(5000 - 500);
    const poor = patchFaction(s, 'song', { gold: 100 });
    const res2 = enc('SE-09').apply(poor, 'song', 'linan', 'A', rngVal(0.5));
    expect(res2.state.factions['song'].gold).toBe(0);
  });

  it('B：有戰船時金 +300、第一支戰船 strength -10%（取整）；無戰船時分支停用並寫原因', () => {
    const s0 = songPlayerState();
    const avail0 = getEncounterBranchAvailability(s0, 'song', enc('SE-09'));
    expect(avail0.A.available).toBe(true);
    expect(avail0.B.available).toBe(false);
    expect(avail0.B.reason).toContain('戰船');
    const { state: s1, unit: ship } = spawnUnit(s0, {
      factionId: 'song',
      type: 'warship',
      col: 176,
      row: 61,
      strength: 100,
      name: '測試戰船',
    });
    const avail1 = getEncounterBranchAvailability(s1, 'song', enc('SE-09'));
    expect(avail1.B.available).toBe(true);
    const res = enc('SE-09').apply(s1, 'song', 'linan', 'B', rngVal(0.5));
    expect(res.state.factions['song'].gold).toBe(1450 + 300);
    expect(res.state.units[ship.id].strength).toBe(90);
    // 無戰船時直接套用 B 亦不生效。
    const res2 = enc('SE-09').apply(s0, 'song', 'linan', 'B', rngVal(0.5));
    expect(res2.state.factions['song'].gold).toBe(1450);
    expect(res2.notes.join('')).toContain('無戰船');
  });

  it('玩家流程：評估後進 pendingEncounter；選 B 獲金 +300 且戰船 -10%', () => {
    let s = withSeason(songPlayerState(), 'spring');
    s = patchCity(s, 'linan', { loyalty: 50 });
    // 成都／襄陽規模壓到 1，避免 SE-13 先搶 pending（本測試只測 SE-09）。
    s = patchCity(s, 'chengdu', { loyalty: 50, scale: 1 });
    s = patchCity(s, 'xiangyang', { loyalty: 50, scale: 1 });
    const { state: s2, unit: ship } = spawnUnit(s, {
      factionId: 'song',
      type: 'warship',
      col: 176,
      row: 61,
      strength: 100,
      name: '測試戰船',
    });
    const ev = evaluateSeasonalEncounters(s2, hitSeed());
    expect(ev.state.pendingEncounter).toEqual({
      encounterId: 'SE-09',
      factionId: 'song',
      cityId: 'linan',
    });
    expect(ev.state.factions['song'].gold).toBe(1450);
    const res = applyEncounterChoice(ev.state, 'SE-09', 'song', 'B');
    expect(res.ok).toBe(true);
    expect(res.state.factions['song'].gold).toBe(1450 + 300);
    expect(res.state.units[ship.id].strength).toBe(90);
    expect(res.state.pendingEncounter).toBeNull();
  });

  it('玩家流程：無戰船時選 B 被拒絕、待決不清除；選 A 扣國庫 10%（至少 150）', () => {
    let s = withSeason(songPlayerState(), 'spring');
    s = patchCity(s, 'linan', { loyalty: 50 });
    // 成都／襄陽規模壓到 1，避免 SE-13 先搶 pending（本測試只測 SE-09）。
    s = patchCity(s, 'chengdu', { loyalty: 50, scale: 1 });
    s = patchCity(s, 'xiangyang', { loyalty: 50, scale: 1 });
    const ev = evaluateSeasonalEncounters(s, hitSeed());
    expect(ev.state.pendingEncounter?.encounterId).toBe('SE-09');
    const bad = applyEncounterChoice(ev.state, 'SE-09', 'song', 'B');
    expect(bad.ok).toBe(false);
    expect(bad.error).toContain('戰船');
    expect(bad.state.pendingEncounter).not.toBeNull();
    const res = applyEncounterChoice(ev.state, 'SE-09', 'song', 'A');
    expect(res.ok).toBe(true);
    expect(res.state.factions['song'].gold).toBe(1450 - 150);
  });

  it('AI：有戰船選 B，否則選 A（A 扣國庫 10%，至少 150）；不進 pendingEncounter', () => {
    let base = withSeason(jinPlayerState(), 'spring');
    // 成都／襄陽規模壓到 1，避免 SE-13 介入（本測試只測 SE-09）。
    base = patchCity(base, 'chengdu', { scale: 1 });
    base = patchCity(base, 'xiangyang', { scale: 1 });
    const withShip = spawnUnit(base, {
      factionId: 'song',
      type: 'warship',
      col: 176,
      row: 61,
      strength: 105,
      name: '測試戰船',
    });
    const evShip = evaluateSeasonalEncounters(withShip.state, midSeed());
    expect(evShip.state.pendingEncounter).toBeNull();
    expect(evShip.state.factions['song'].gold).toBe(1450 + 300);
    expect(evShip.state.units[withShip.unit.id].strength).toBe(Math.floor(105 * 0.9));
    const evNoShip = evaluateSeasonalEncounters(base, midSeed());
    expect(evNoShip.state.pendingEncounter).toBeNull();
    expect(evNoShip.state.factions['song'].gold).toBe(1450 - 150);
  });
});

describe('SE-13 城市大火', () => {
  it('條件：規模 ≥2 的自家都市成立；規模 1／他勢力都市不成立；機率 12%', () => {
    const s = songPlayerState();
    expect(enc('SE-13').condition(s, 'song', 'chengdu')).toBe(true);
    const small = patchCity(s, 'chengdu', { scale: 1 });
    expect(enc('SE-13').condition(small, 'song', 'chengdu')).toBe(false);
    expect(enc('SE-13').condition(s, 'jin', 'chengdu')).toBe(false);
    expect(enc('SE-13').chance!(s, 'song', 'chengdu', rngVal(0.11))).toBe(true);
    expect(enc('SE-13').chance!(s, 'song', 'chengdu', rngVal(0.12))).toBe(false);
  });

  it('A：撥款救災——金 -國庫 10%（至少 150），人口 -2%，設施保住', () => {
    const s = songPlayerState();
    const res = enc('SE-13').apply(s, 'song', 'chengdu', 'A', rngVal(0.5));
    expect(res.state.factions['song'].gold).toBe(1450 - 150);
    expect(res.state.cities['chengdu'].population).toBe(480000 - 9600);
    expect(res.state.tiles[hexKey(178, 69)].improvement).toBe('market');
    expect(res.notes.join('')).toContain('救災與財損');
    const rich = patchFaction(s, 'song', { gold: 5000 });
    const resRich = enc('SE-13').apply(rich, 'song', 'chengdu', 'A', rngVal(0.5));
    expect(resRich.state.factions['song'].gold).toBe(5000 - 500);
    const poor = patchFaction(s, 'song', { gold: 100 });
    const resPoor = enc('SE-13').apply(poor, 'song', 'chengdu', 'A', rngVal(0.5));
    expect(resPoor.state.factions['song'].gold).toBe(0);
  });

  it('B：放任火勢——不花錢，領土內唯一市集焚毀，人口 -8%', () => {
    const s = songPlayerState();
    const res = enc('SE-13').apply(s, 'song', 'chengdu', 'B', rngVal(0.5));
    expect(res.state.factions['song'].gold).toBe(1450);
    expect(res.state.cities['chengdu'].population).toBe(480000 - 38400);
    expect(res.state.tiles[hexKey(178, 69)].improvement).toBe('none');
    expect(res.notes.join('')).toContain('焚毀');
  });

  it('B：領土內無設施時只扣人口', () => {
    const s0 = songPlayerState();
    const s = setTile(s0, 178, 69, { improvement: 'none' });
    const res = enc('SE-13').apply(s, 'song', 'chengdu', 'B', rngVal(0.5));
    expect(res.state.cities['chengdu'].population).toBe(480000 - 38400);
    expect(res.notes.join('')).toContain('無設施可毀');
  });

  it('玩家流程：評估後進 pendingEncounter；選 A 撥款救災', () => {
    let s = withSeason(songPlayerState(), 'spring');
    // 只留成都可觸發 SE-13：襄陽規模壓到 1；臨安民忠 40＋重稅，先觸發 SE-07 佔住該城
    // （臨安為具名沿海城，改地形也避不開 SE-09，須用編號更小的 SE-07 先佔）。
    s = patchCity(s, 'chengdu', { loyalty: 50 });
    s = patchCity(s, 'xiangyang', { loyalty: 50, scale: 1 });
    s = patchCity(s, 'linan', { loyalty: 40, scale: 1, taxRate: 'high' });
    const ev = evaluateSeasonalEncounters(s, hitSeed());
    expect(ev.state.pendingEncounter).toEqual({
      encounterId: 'SE-13',
      factionId: 'song',
      cityId: 'chengdu',
    });
    expect(ev.state.factions['song'].gold).toBe(1450);
    const res = applyEncounterChoice(ev.state, 'SE-13', 'song', 'A');
    expect(res.ok).toBe(true);
    expect(res.state.factions['song'].gold).toBe(1450 - 150);
    expect(res.state.cities['chengdu'].population).toBe(480000 - 9600);
    expect(res.state.tiles[hexKey(178, 69)].improvement).toBe('market');
    expect(res.state.pendingEncounter).toBeNull();
  });

  it('AI：國庫 ≥2000 選 A（撥款救災），否則選 B（放任火勢）；不進 pendingEncounter', () => {
    // 只留成都可觸發 SE-13（襄陽規模壓到 1；臨安民忠 40＋重稅，先觸發 SE-07 佔住該城——
    // 臨安為具名沿海城，改地形也避不開 SE-09，須用編號更小的 SE-07 先佔）。
    // 玩家用蒙古：春季 SE-05 先佔住蒙古兩城，不會另排 pending（金國三城皆 ≥2 規模會搶 pending）。
    let rich = withSeason(mongolState(), 'spring');
    rich = patchCity(rich, 'xiangyang', { scale: 1 });
    rich = patchCity(rich, 'linan', { scale: 1, loyalty: 40, taxRate: 'high' });
    rich = patchFaction(rich, 'song', { gold: 5000 });
    const evRich = evaluateSeasonalEncounters(rich, hitSeed());
    expect(evRich.state.pendingEncounter).toBeNull();
    expect(evRich.state.factions['song'].gold).toBe(5000 - 500);
    expect(evRich.state.cities['chengdu'].population).toBe(480000 - 9600);
    expect(evRich.state.tiles[hexKey(178, 69)].improvement).toBe('market');

    let poor = withSeason(mongolState(), 'spring');
    poor = patchCity(poor, 'xiangyang', { scale: 1 });
    poor = patchCity(poor, 'linan', { scale: 1, loyalty: 40, taxRate: 'high' });
    const evPoor = evaluateSeasonalEncounters(poor, hitSeed());
    expect(evPoor.state.pendingEncounter).toBeNull();
    expect(evPoor.state.factions['song'].gold).toBe(1450);
    expect(evPoor.state.cities['chengdu'].population).toBe(480000 - 38400);
    expect(evPoor.state.tiles[hexKey(178, 69)].improvement).toBe('none');
  });
});

describe('SE-10 古墓寶物出土', () => {
  /** 蒙古工作隊（現有部隊）在哈拉和林旁的平原格上。 */
  it('命中種子時授予一件尚無主寶物（入首都城庫，抽中哪件由第二擲決定）', () => {
    const s = mongolState();
    const seed = hitSeed();
    const worker = Object.values(s.units).find((u) => u.factionId === 'mongol')!;
    const unowned = getUnownedTreasures(s);
    expect(unowned).toHaveLength(16);
    const draws = lcgSeq(deriveTombSeed(s, 'mongol', worker, seed), 2);
    expect(draws[0]).toBeLessThan(0.08);
    const expected = unowned[Math.floor(draws[1] * unowned.length)];
    const res = maybeTriggerTombTreasure(s, 'mongol', worker, seed);
    expect(res.triggered).toBe(true);
    expect(res.state.treasures[expected.id].ownerGeneralId).toBeNull();
    expect(res.state.treasures[expected.id].cityId).toBe('karakorum');
    expect(res.note).toContain(expected.name);
    expect(getUnownedTreasures(res.state)).toHaveLength(16);
  });

  it('未命中種子時不觸發', () => {
    const s = mongolState();
    const worker = Object.values(s.units).find((u) => u.factionId === 'mongol')!;
    const res = maybeTriggerTombTreasure(s, 'mongol', worker, missSeed());
    expect(res.triggered).toBe(false);
    expect(res.state.treasures).toEqual(s.treasures);
    expect(res.state.factions['mongol'].gold).toBe(1050);
  });

  it('全數寶物皆有主時改獲金 +300', () => {
    const s0 = mongolState();
    const treasures = Object.fromEntries(
      Object.entries(s0.treasures).map(([id, t]) => [
        id,
        { ...t, ownerGeneralId: t.ownerGeneralId ?? 'genghis', cityId: t.cityId ?? 'karakorum' },
      ])
    );
    const s = { ...s0, treasures };
    expect(getUnownedTreasures(s)).toHaveLength(0);
    const worker = Object.values(s.units).find((u) => u.factionId === 'mongol')!;
    const res = maybeTriggerTombTreasure(s, 'mongol', worker, hitSeed());
    expect(res.triggered).toBe(true);
    expect(res.state.factions['mongol'].gold).toBe(1050 + 300);
    expect(res.note).toContain('金 +300');
  });

  it('督建完工：命中種子建農田時出土寶物；未命中時無；拆除街道不觸發', () => {
    // M5：農田改走督建路徑（startCityConstruction＋tickCityDomesticJobs），
    // 完工時仍觸發 SE-10 古墓寶物；種子覆寫直通完工擲骰。
    const buildFarmViaSupervision = (seed: number) => {
      const s = mongolState();
      const supervisor = findIdleGeneralsAtCity(s, 'karakorum')![0];
      const started = startCityConstruction(s, 'karakorum', 'farm', supervisor.id);
      expect(started.ok).toBe(true);
      const jobTileKey = started.state.cities.karakorum.constructionJob!.tileKey!;
      let built = started.state;
      for (let i = 0; i < 30 && built.cities.karakorum.constructionJob; i++) {
        built = tickCityDomesticJobs(built, seed);
      }
      expect(built.cities.karakorum.constructionJob).toBeNull();
      return { built, jobTileKey };
    };

    const { built, jobTileKey } = buildFarmViaSupervision(hitSeed());
    expect(built.tiles[jobTileKey].improvement).toBe('farm');
    const granted = Object.values(built.treasures).find(
      (t) => t.ownerGeneralId === null && t.cityId === 'karakorum'
    );
    expect(granted).toBeDefined();
    expect(built.logs.some((l) => l.text.includes('古墓寶物出土'))).toBe(true);

    const { built: built2 } = buildFarmViaSupervision(missSeed());
    expect(built2.logs.some((l) => l.text.includes('古墓寶物出土'))).toBe(false);

    const roadState = setTile(mongolState(), 167, 36, {
      terrain: 'plains',
      improvement: 'none',
      ownerFactionId: null,
      hasRoad: true,
    });
    const roadWorker = Object.values(roadState.units).find((u) => u.factionId === 'mongol')!;
    const roadMoved: GameState = {
      ...roadState,
      units: { ...roadState.units, [roadWorker.id]: { ...roadWorker, col: 167, row: 36 } },
    };
    const demolished = buildImprovement(roadMoved, roadWorker.id, 'demolish_road', undefined, hitSeed());
    expect(demolished.ok).toBe(true);
    expect(demolished.state.logs.some((l) => l.text.includes('古墓寶物出土'))).toBe(false);
  });
});

describe('SE-11 祥瑞奇兆', () => {
  it('條件：民忠 ≥90 成立；<90 不成立；機率 15%', () => {
    const s = patchCity(mongolState(), 'karakorum', { loyalty: 90 });
    expect(enc('SE-11').condition(s, 'mongol', 'karakorum')).toBe(true);
    expect(enc('SE-11').condition(patchCity(s, 'karakorum', { loyalty: 89 }), 'mongol', 'karakorum')).toBe(false);
    expect(enc('SE-11').chance!(s, 'mongol', 'karakorum', rngVal(0.14))).toBe(true);
    expect(enc('SE-11').chance!(s, 'mongol', 'karakorum', rngVal(0.15))).toBe(false);
  });

  it('效果：該勢力聲望 +10（夾 0–100）、所有現役將領忠誠 +3；他勢力不變', () => {
    const s = patchCity(mongolState(), 'karakorum', { loyalty: 95 });
    const jebeBefore = s.generals['jebe'].loyalty;
    const res = enc('SE-11').apply(s, 'mongol', 'karakorum', null, rngVal(0.5));
    expect(res.state.factions['mongol'].prestige).toBe(60);
    expect(res.state.factions['jin'].prestige).toBe(s.factions['jin'].prestige);
    expect(res.state.generals['jebe'].loyalty).toBe(Math.min(100, jebeBefore + 3));
    expect(res.state.generals['genghis'].loyalty).toBe(
      Math.min(100, s.generals['genghis'].loyalty + 3)
    );
    // 聲望上限 100。
    const capped = patchFaction(s, 'mongol', { prestige: 95 });
    const res2 = enc('SE-11').apply(capped, 'mongol', 'karakorum', null, rngVal(0.5));
    expect(res2.state.factions['mongol'].prestige).toBe(100);
  });

  it('評估：民忠 ≥90 的城市以 15% 機率觸發', () => {
    // 秋季：排除春季 SE-05 搶先用掉本城額度。
    const s = withSeason(patchCity(mongolState(), 'karakorum', { loyalty: 95 }), 'autumn');
    const hit = evaluateSeasonalEncounters(s, findSeed((f) => f < 0.15));
    expect(hit.state.factions['mongol'].prestige).toBe(60);
    const miss = evaluateSeasonalEncounters(s, findSeed((f) => f >= 0.15));
    expect(miss.state.factions['mongol'].prestige).toBe(50);
  });
});

describe('SE-12 王室大婚／慶典', () => {
  it('主軸：文化圈基礎文化等級最高軸（蒙古→戰術、北華→建築、南華→農耕）', () => {
    expect(getCulturePrimaryAxis('mongol')).toBe('tactics');
    expect(getCulturePrimaryAxis('north_chinese')).toBe('architecture');
    expect(getCulturePrimaryAxis('south_chinese')).toBe('agriculture');
  });

  it('條件：王子本季出仕、聯姻上季成功成立；聯姻本季／兩季前、無記錄、金 <150 皆不成立', () => {
    const base = mongolState();
    const debut = {
      ...base,
      encounterCounters: { [royalDebutCounterKey('mongol')]: base.turn },
    };
    expect(enc('SE-12').condition(debut, 'mongol')).toBe(true);
    const marriage = {
      ...base,
      encounterCounters: { [marriageCounterKey('mongol')]: base.turn - 1 },
    };
    expect(enc('SE-12').condition(marriage, 'mongol')).toBe(true);
    const marriageThisSeason = {
      ...base,
      encounterCounters: { [marriageCounterKey('mongol')]: base.turn },
    };
    expect(enc('SE-12').condition(marriageThisSeason, 'mongol')).toBe(false);
    const marriageTwoSeasonsAgo = {
      ...base,
      encounterCounters: { [marriageCounterKey('mongol')]: base.turn - 2 },
    };
    expect(enc('SE-12').condition(marriageTwoSeasonsAgo, 'mongol')).toBe(false);
    expect(enc('SE-12').condition(base, 'mongol')).toBe(false);
    const poor = patchFaction(debut, 'mongol', { gold: 149 });
    expect(enc('SE-12').condition(poor, 'mongol')).toBe(false);
  });

  it('效果：金 -150、全城民忠 +8、主軸（戰術）+3', () => {
    const base = mongolState();
    const s = {
      ...base,
      encounterCounters: { [royalDebutCounterKey('mongol')]: base.turn },
    };
    const beforeKara = s.cities['karakorum'];
    const beforeKeru = s.cities['kerulen'];
    const cpBefore = s.factions['mongol'].culturePoints ?? 0;
    const res = enc('SE-12').apply(s, 'mongol', undefined, null, rngVal(0.5));
    expect(res.state.factions['mongol'].gold).toBe(1050 - 150);
    expect(res.state.cities['karakorum'].loyalty).toBe(Math.min(100, beforeKara.loyalty + 8));
    expect(res.state.cities['kerulen'].loyalty).toBe(Math.min(100, beforeKeru.loyalty + 8));
    expect(res.state.factions['mongol'].culturePoints).toBe(cpBefore + 25);
    // 國庫不足時不舉行。
    const poor = patchFaction(s, 'mongol', { gold: 100 });
    const res2 = enc('SE-12').apply(poor, 'mongol', undefined, null, rngVal(0.5));
    expect(res2.state.factions['mongol'].gold).toBe(100);
    expect(res2.state.cities['karakorum'].loyalty).toBe(beforeKara.loyalty);
  });

  it('聯姻記錄：雙方勢力皆記下成功當季回合數', () => {
    const s = recordMarriageEncounter(mongolState(), 'mongol', 'song', 7);
    expect(s.encounterCounters![marriageCounterKey('mongol')]).toBe(7);
    expect(s.encounterCounters![marriageCounterKey('song')]).toBe(7);
    expect(s.encounterCounters![marriageCounterKey('jin')]).toBeUndefined();
  });

  it(
    'endTurn：王子滿 15 歲出仕記入 encounterCounters，次季評估觸發 SE-12',
    async () => {
      // 虛構蒙古王子（1192 年生），12 月下旬結束跨入 1207 年 1 月上旬滿 15 歲出仕。
      const base = { ...withSeason(mongolState(), 'winter'), month: 12, halfMonth: 'late' as const };
      const template = base.generals['jebe'];
      const prince: General = {
        ...template,
        id: 'test_prince',
        name: '測試王子',
        status: 'unborn',
        role: 'royal',
        gender: 'male',
        factionId: 'mongol',
        fatherId: undefined,
        birthYear: 1192,
        deathYear: 1250,
        homeCityId: 'karakorum',
        cityId: 'karakorum',
        loyalty: 80,
        treasureIds: [],
      };
      const ready: GameState = {
        ...base,
        generals: { ...base.generals, test_prince: prince },
      };
      const after = endTurn(ready);
      // 新回合為 2，出仕記錄與新回合一致。
      expect(after.turn).toBe(2);
      expect(after.generals['test_prince'].status).toBe('active');
      expect(after.encounterCounters![royalDebutCounterKey('mongol')]).toBe(2);
      // 次季（春季）評估：以不命中機率種子排除 SE-05／SE-11 干擾，只剩 SE-12。
      const karaLoyalty = after.cities['karakorum'].loyalty;
      const cpBefore = after.factions['mongol'].culturePoints ?? 0;
      const gold = after.factions['mongol'].gold;
      const ev = evaluateSeasonalEncounters(after, missSeed());
      expect(ev.state.cities['karakorum'].loyalty).toBe(Math.min(100, karaLoyalty + 8));
      expect(ev.state.factions['mongol'].culturePoints).toBe(cpBefore + 25);
      expect(ev.state.factions['mongol'].gold).toBe(gold - 150);
    },
    20000
  );
});

describe('上限與季末摘要', () => {
  it('每城每季 1 類：同一城同時符合 SE-01 與 SE-11 時只觸發 SE-01', () => {
    let s = withSeason(withKarakorumFarms(mongolState()), 'autumn');
    s = patchCity(s, 'karakorum', { loyalty: 95 });
    s = patchCity(s, 'kerulen', { loyalty: 50 });
    const ev = evaluateSeasonalEncounters(s, hitSeed());
    const preview = calculateCityPreview(s, 'karakorum');
    expect(ev.state.factions['mongol'].food).toBe(
      s.factions['mongol'].food + Math.round(preview.foodIncome * 0.35)
    );
    expect(ev.state.cities['karakorum'].loyalty).toBe(100);
    // SE-11 未觸發：聲望不變、將領忠誠不變。
    expect(ev.state.factions['mongol'].prestige).toBe(50);
    expect(ev.state.generals['jebe'].loyalty).toBe(s.generals['jebe'].loyalty);
  });

  it('每勢力每季 3 類：2 城＋2 商隊只觸發 3 類，第二支商隊的 SE-03 被跳過', () => {
    let s = withSeason(mongolState(), 'autumn');
    s = withKarakorumFarms(s);
    s = placeNearCity(s, 'kerulen', [[1, 0], [-1, 0], [0, 1]], {
      improvement: 'farm',
      ownerFactionId: 'mongol',
    });
    s = patchCity(s, 'karakorum', { loyalty: 50 });
    s = patchCity(s, 'kerulen', { loyalty: 50 });
    const { state: s2, caravan: c1 } = addCaravan(s, {
      factionId: 'mongol',
      homeCityId: 'karakorum',
      targetCityId: 'paris',
      col: 150,
      row: 40,
      totalGoldEarned: 100,
    });
    const { state: s3, caravan: c2 } = addCaravan(s2, {
      factionId: 'mongol',
      homeCityId: 'karakorum',
      targetCityId: 'paris',
      col: 152,
      row: 40,
      totalGoldEarned: 100,
    });
    let s4 = setTile(s3, 150, 40, { terrain: 'desert', ownerFactionId: null });
    s4 = setTile(s4, 152, 40, { terrain: 'desert', ownerFactionId: null });
    const ev = evaluateSeasonalEncounters(s4, midSeed());
    // 2 城 SE-01 已用 2 額度，第一支商隊 SE-03 進待決（第 3 額度），第二支被跳過。
    expect(ev.state.pendingEncounter).toEqual({
      encounterId: 'SE-03',
      factionId: 'mongol',
      caravanId: c1.id,
    });
    expect(ev.state.cities['karakorum'].loyalty).toBe(55);
    expect(ev.state.cities['kerulen'].loyalty).toBe(55);
    // 兩則 SE-03 皆未套用（第一則待決、第二則跳過），國庫不變。
    expect(ev.state.factions['mongol'].gold).toBe(1050);
    expect(c2.id).toBeDefined();
  });

  it('季末合併一條奇遇摘要（玩家勢力優先、列出各則）', () => {
    let s = withSeason(mongolState(), 'summer');
    s = patchCity(s, 'karakorum', { population: 40000 });
    s = patchCity(s, 'kerulen', { population: 40000 });
    const ev = evaluateSeasonalEncounters(s, hitSeed());
    // 編年史為新者置前，整份搜尋摘要行（評估前尚無此行）。
    const summary = ev.state.logs.find((l) => l.text.startsWith('季節奇遇：'));
    expect(summary).toBeDefined();
    expect(summary!.text).toContain('邊境疫病');
    expect(summary!.text).toContain('哈拉和林');
    expect(summary!.text).toContain('克魯倫');
    // 每則非選擇型奇遇皆有逐條紀錄（SE-08 的人口減少），摘要另計一條。
    expect(ev.state.cities['karakorum'].population).toBe(38000);
    expect(ev.state.cities['kerulen'].population).toBe(38000);
  });
});

describe('pendingEncounter 流程與舊存檔遷移', () => {
  it('玩家同季兩則選擇型奇遇：第一則待決，第二則按 AI 規則當場套用', () => {
    let s = withSeason(mongolState(), 'winter');
    s = patchCity(s, 'karakorum', { loyalty: 50 });
    s = patchCity(s, 'kerulen', { loyalty: 50 });
    s = makeCityInland(s, 'kerulen');
    s = makeCityInland(s, 'karakorum');
    const { state: s2, caravan: c1 } = addCaravan(s, {
      factionId: 'mongol',
      homeCityId: 'karakorum',
      targetCityId: 'paris',
      col: 150,
      row: 40,
      totalGoldEarned: 100,
    });
    const { state: s3, caravan: c2 } = addCaravan(s2, {
      factionId: 'mongol',
      homeCityId: 'karakorum',
      targetCityId: 'paris',
      col: 152,
      row: 40,
      totalGoldEarned: 100,
    });
    let s4 = setTile(s3, 150, 40, { terrain: 'desert', ownerFactionId: null });
    s4 = setTile(s4, 152, 40, { terrain: 'desert', ownerFactionId: null });
    const ev = evaluateSeasonalEncounters(s4, midSeed());
    expect(ev.state.pendingEncounter).toEqual({
      encounterId: 'SE-03',
      factionId: 'mongol',
      caravanId: c1.id,
    });
    // 第二則按 AI 規則（金 1050 ≥500 選 B）當場花金 80；第一則尚未扣款。
    expect(ev.state.factions['mongol'].gold).toBe(1050 - 80);
    expect(ev.state.logs.some((l) => l.text.includes('等候君主決斷'))).toBe(true);
    expect(c2.id).toBeDefined();
  });

  it('已有待決奇遇時，新的選擇型奇遇不再排隊、直接按 AI 規則套用', () => {
    let s = withSeason(mongolState(), 'winter');
    s = patchCity(s, 'karakorum', { loyalty: 50 });
    s = patchCity(s, 'kerulen', { loyalty: 50 });
    s = makeCityInland(s, 'kerulen');
    s = makeCityInland(s, 'karakorum');
    s = {
      ...s,
      pendingEncounter: { encounterId: 'SE-09', factionId: 'mongol', cityId: 'karakorum' },
    };
    const { state: s2, caravan } = addCaravan(s, {
      factionId: 'mongol',
      homeCityId: 'karakorum',
      targetCityId: 'paris',
      col: 150,
      row: 40,
      totalGoldEarned: 100,
    });
    const s3 = setTile(s2, 150, 40, { terrain: 'desert', ownerFactionId: null });
    const ev = evaluateSeasonalEncounters(s3, hitSeed());
    expect(ev.state.pendingEncounter).toEqual({
      encounterId: 'SE-09',
      factionId: 'mongol',
      cityId: 'karakorum',
    });
    // 新的 SE-03 按 AI 規則選 B（金 ≥500）當場花金 80。
    expect(ev.state.factions['mongol'].gold).toBe(1050 - 80);
    expect(caravan.id).toBeDefined();
  });

  it('目標已不存在時 applyEncounterChoice 直接失效並清除待決、不卡住', () => {
    const s = mongolState();
    const pending: GameState = {
      ...s,
      pendingEncounter: { encounterId: 'SE-03', factionId: 'mongol', caravanId: 'caravan_gone' },
    };
    const res = applyEncounterChoice(pending, 'SE-03', 'mongol', 'A');
    expect(res.ok).toBe(true);
    expect(res.state.pendingEncounter).toBeNull();
    expect(res.state.factions['mongol'].gold).toBe(1050);
    expect(res.notes!.join('')).toContain('目標已不存在');
  });

  it('舊存檔遷移：缺 pendingEncounter／encounterCounters 時補 null／{}，已有值保留', () => {
    const fresh = mongolState();
    const oldSave = { ...fresh } as unknown as Record<string, unknown>;
    delete oldSave.pendingEncounter;
    delete oldSave.encounterCounters;
    const migrated = migrateGameState(oldSave as never);
    expect(migrated.pendingEncounter).toBeNull();
    expect(migrated.encounterCounters).toEqual({});
    const withValues = {
      ...fresh,
      pendingEncounter: { encounterId: 'SE-03', factionId: 'mongol', caravanId: 'c1' },
      encounterCounters: { 'marriage:mongol': 5 },
    };
    const kept = migrateGameState(withValues as never);
    expect(kept.pendingEncounter).toEqual({
      encounterId: 'SE-03',
      factionId: 'mongol',
      caravanId: 'c1',
    });
    expect(kept.encounterCounters).toEqual({ 'marriage:mongol': 5 });
  });
});
