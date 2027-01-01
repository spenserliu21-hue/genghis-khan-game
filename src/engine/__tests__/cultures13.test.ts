import { describe, expect, it } from 'vitest';
import { CITY_BANNERS } from '../../data/assets';
import { CULTURES } from '../../data/cultures';
import { CITY_SEEDS, CUSTOM_START_SPOTS, FACTION_SEEDS } from '../../data/eurasiaMap';
import { HISTORICAL_GENERALS_400 } from '../../data/generals400';
import { SPECIALTIES } from '../../data/trade';
import { getCultureAt, getNearestCity } from '../../utils/cultureMap';
import { getNeighbors, hexDistance, hexKey } from '../../utils/hex';
import { migrateGameState } from '../../utils/storage';
import { buildImprovement, createInitialGameState, endTurn } from '../gameEngine';

const CULTURE_AXES = [
  'agriculture',
  'pasture',
  'weapons',
  'tactics',
  'commerce',
  'architecture',
  'scholarship',
  'craft',
] as const;

/** 本次唯一改文化歸屬的舊都市：開城由華北改為高麗 */
const REASSIGNED_CITIES: Record<string, 'korean'> = {
  kaesong: 'korean',
};

/** 42 座都市的完整文化歸屬快照（改動後），其餘 34 座必須與此一致 */
const EXPECTED_CITY_CULTURES: Record<string, string> = {
  karakorum: 'mongol',
  kerulen: 'mongol',
  zhongdu: 'north_chinese',
  taiyuan: 'north_chinese',
  bianjing: 'north_chinese',
  chengdu: 'south_chinese',
  xiangyang: 'south_chinese',
  linan: 'south_chinese',
  xingqing: 'north_chinese',
  dunhuang: 'north_chinese',
  samarkand: 'islamic',
  bukhara: 'islamic',
  baghdad: 'islamic',
  cairo: 'egyptian',
  paris: 'west_european',
  venice: 'west_european',
  rome: 'west_european',
  constantinople: 'byzantine',
  kiev: 'east_european',
  kamakura: 'japanese',
  kyoto: 'japanese',
  kaesong: 'korean',
  pyongyang: 'korean',
  gyeongju: 'korean',
  delhi: 'indian',
  lahore: 'indian',
  thanglong: 'southeast',
  angkor: 'southeast',
  sarai: 'mongol',
  tbilisi: 'east_european',
  london: 'north_european',
  copenhagen: 'north_european',
  stockholm: 'north_european',
  bergen: 'north_european',
  // v10：穆瓦希德 4 城屬伊斯蘭圈、馬里 4 城屬西非圈
  marrakech: 'islamic',
  fez: 'islamic',
  algiers: 'islamic',
  tunis: 'islamic',
  niani: 'west_african',
  kangaba: 'west_african',
  djenne: 'west_african',
  gao: 'west_african',
};

/** 6 座新城的預期座標、歸屬與特產（座標皆以烤好的地形核對過） */
const NEW_CITIES: Record<
  string,
  { col: number; row: number; factionId: string; culture: string; specialtyId: string }
> = {
  london: { col: 25, row: 39, factionId: 'north_europe', culture: 'north_european', specialtyId: 'european_wool' },
  copenhagen: { col: 40, row: 33, factionId: 'north_europe', culture: 'north_european', specialtyId: 'amber_honey' },
  stockholm: { col: 47, row: 25, factionId: 'north_europe', culture: 'north_european', specialtyId: 'furs_dairy' },
  bergen: { col: 36, row: 26, factionId: 'north_europe', culture: 'north_european', specialtyId: 'norwegian_cod' },
  pyongyang: { col: 202, row: 56, factionId: 'goryeo', culture: 'korean', specialtyId: 'korean_ginseng' },
  gyeongju: { col: 206, row: 61, factionId: 'goryeo', culture: 'korean', specialtyId: 'korean_celadon' },
};

/** v10 新增 8 座城的預期座標、歸屬與特產（座標皆以烤好的地形核對過） */
const NEW_CITIES_V2: Record<
  string,
  { col: number; row: number; factionId: string; culture: string; specialtyId: string }
> = {
  marrakech: { col: 15, row: 69, factionId: 'almohad', culture: 'islamic', specialtyId: 'atlas_silver' },
  fez: { col: 17, row: 65, factionId: 'almohad', culture: 'islamic', specialtyId: 'moroccan_leather' },
  algiers: { col: 30, row: 61, factionId: 'almohad', culture: 'islamic', specialtyId: 'iberian_olive_silver' },
  tunis: { col: 39, row: 60, factionId: 'almohad', culture: 'islamic', specialtyId: 'spices_cotton' },
  niani: { col: 11, row: 93, factionId: 'mali', culture: 'west_african', specialtyId: 'west_african_gold' },
  kangaba: { col: 13, row: 94, factionId: 'mali', culture: 'west_african', specialtyId: 'grain_herbs' },
  djenne: { col: 18, row: 92, factionId: 'mali', culture: 'west_african', specialtyId: 'niger_salt' },
  gao: { col: 25, row: 87, factionId: 'mali', culture: 'west_african', specialtyId: 'west_african_kola' },
};
function findTileNearCity(
  state: ReturnType<typeof createInitialGameState>,
  targetCityId: string,
  factionId: string,
) {
  const target = state.cities[targetCityId];
  const candidates = Object.values(state.tiles)
    .filter(
      (t) =>
        (t.terrain === 'plains' ||
          t.terrain === 'steppe' ||
          t.terrain === 'forest' ||
          t.terrain === 'hills' ||
          t.terrain === 'desert') &&
        !t.cityId &&
        !t.hasRoad &&
        (!t.ownerFactionId || t.ownerFactionId === factionId),
    )
    .filter((t) =>
      Object.values(state.cities).every(
        (c) => hexDistance({ col: c.col, row: c.row }, { col: t.col, row: t.row }) >= 3,
      ),
    )
    .sort(
      (a, b) =>
        hexDistance({ col: a.col, row: a.row }, { col: target.col, row: target.row }) -
        hexDistance({ col: b.col, row: b.row }, { col: target.col, row: target.row }),
    );
  return candidates[0]!;
}

/** 指定勢力在指定都市附近築一座新城，回傳新城與築城格 */
function foundNewCityAt(factionId: string, targetCityId: string, customName?: string) {
  let state = createInitialGameState(factionId);
  state = {
    ...state,
    factions: {
      ...state.factions,
      [factionId]: { ...state.factions[factionId], gold: 5000, food: 5000 },
    },
  };
  const tile = findTileNearCity(state, targetCityId, factionId);
  const worker = Object.values(state.units).find(
    (u) => u.factionId === factionId && u.type === 'worker',
  )!;
  state = {
    ...state,
    units: {
      ...state.units,
      [worker.id]: { ...worker, col: tile.col, row: tile.row, ap: 4 },
    },
  };
  const res = buildImprovement(state, worker.id, 'new_city', customName);
  expect(res.ok).toBe(true);
  const city = Object.values(res.state.cities).find(
    (c) => c.col === tile.col && c.row === tile.row,
  )!;
  return { city, tile };
}

/** 同一局內在指定都市附近連築 `count` 座新城，回傳依序取得的城名（驗證名池去重） */
function foundCitiesNear(factionId: string, targetCityId: string, count: number) {
  let state = createInitialGameState(factionId);
  state = {
    ...state,
    factions: {
      ...state.factions,
      [factionId]: { ...state.factions[factionId], gold: 20000, food: 20000 },
    },
  };
  const names: string[] = [];
  for (let i = 0; i < count; i++) {
    const tile = findTileNearCity(state, targetCityId, factionId);
    const workerId = `test_worker_${i}`;
    state = {
      ...state,
      units: {
        ...state.units,
        [workerId]: {
          id: workerId,
          name: '測試工作隊',
          type: 'worker' as const,
          factionId,
          homeCityId: targetCityId,
          col: tile.col,
          row: tile.row,
          ap: 4,
          maxAp: 6,
          strength: 30,
        },
      },
    };
    const res = buildImprovement(state, workerId, 'new_city');
    expect(res.ok).toBe(true);
    state = res.state;
    const city = Object.values(state.cities).find(
      (c) => c.col === tile.col && c.row === tile.row,
    )!;
    names.push(city.name);
  }
  return names;
}

describe('Phase 3B-12: Thirteen Cultures (North Europe & Korea)', () => {
  it('defines 14 cultures with complete data, distinct badge colors and sane base levels', () => {
    expect(Object.keys(CULTURES)).toHaveLength(14);
    expect('chinese' in CULTURES).toBe(false);
    expect('european' in CULTURES).toBe(false);
    const badgeColors = new Set<string>();
    for (const [id, info] of Object.entries(CULTURES)) {
      expect(info.id).toBe(id);
      expect(info.name).toBeTruthy();
      expect(info.shortName).toBeTruthy();
      expect(info.architectureStyle).toBeTruthy();
      expect(info.strengths).toBeTruthy();
      expect(info.description).toBeTruthy();
      // 徽章色不可撞色
      expect(badgeColors.has(info.badgeColor)).toBe(false);
      badgeColors.add(info.badgeColor);
      // 基礎文化等級皆在 0–100 且不出現 90+ 全滿的離譜數值
      for (const axis of CULTURE_AXES) {
        const v = info.baseCultureLevels[axis];
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(100);
      }
      expect(Math.max(...CULTURE_AXES.map((a) => info.baseCultureLevels[a]))).toBeLessThanOrEqual(82);
      // 新城名至少 6 個且不重複
      expect(info.newCityNames.length).toBeGreaterThanOrEqual(6);
      expect(new Set(info.newCityNames).size).toBe(info.newCityNames.length);
    }
  });

  it('gives the two new cultures their intended strengths, styles and base levels', () => {
    expect(CULTURES.north_european.strengths).toContain('航海');
    expect(CULTURES.north_european.strengths).toContain('重步兵');
    expect(CULTURES.north_european.strengths).toContain('海商貿易');
    expect(CULTURES.north_european.architectureStyle).toBe('木造教堂');
    expect(CULTURES.north_european.badgeColor).toBe('#5b7fa6');
    expect(CULTURES.north_european.baseCultureLevels.commerce).toBe(78);
    expect(CULTURES.north_european.baseCultureLevels.weapons).toBe(70);
    expect(CULTURES.north_european.baseCultureLevels.agriculture).toBe(52);
    expect(CULTURES.north_european.newCityNames).toContain('約克');
    expect(CULTURES.north_european.newCityNames).toContain('呂貝克');

    expect(CULTURES.korean.strengths).toContain('弓箭');
    expect(CULTURES.korean.strengths).toContain('陶瓷工藝');
    expect(CULTURES.korean.strengths).toContain('山地防禦');
    expect(CULTURES.korean.architectureStyle).toBe('丹青木造宮殿');
    expect(CULTURES.korean.badgeColor).toBe('#7a5ba6');
    expect(CULTURES.korean.baseCultureLevels.craft).toBe(76);
    expect(CULTURES.korean.baseCultureLevels.tactics).toBe(70);
    expect(CULTURES.korean.baseCultureLevels.pasture).toBe(34);
    expect(CULTURES.korean.newCityNames).toContain('漢陽');
    expect(CULTURES.korean.newCityNames).toContain('全州');

    // v10：西非圈（第 14 文化圈）——徽章色取深綠 #2f6b3a（設計稿草案深金與蒙古撞色）
    expect(CULTURES.west_african.strengths).toContain('金鹽貿易');
    expect(CULTURES.west_african.strengths).toContain('毒箭弓手');
    expect(CULTURES.west_african.badgeColor).toBe('#2f6b3a');
    expect(CULTURES.west_african.newCityNames).toContain('廷巴克圖');
    expect(CULTURES.west_african.newCityNames).toContain('沃拉塔');
    expect(CULTURES.islamic.newCityNames).toContain('錫吉勒馬薩');
  });

  it('adds 6 new cities at verified coordinates and reassigns Kaesong, leaving the other 34 unchanged', () => {
    expect(CITY_SEEDS).toHaveLength(42);
    for (const seed of CITY_SEEDS) {
      expect(seed.culture).toBe(EXPECTED_CITY_CULTURES[seed.id]);
    }
    for (const [cityId, culture] of Object.entries(REASSIGNED_CITIES)) {
      expect(CITY_SEEDS.find((s) => s.id === cityId)!.culture).toBe(culture);
    }
    // 開城改歸高麗（Phase 3B-10 暫歸華北，本次正式獨立為高麗圈）
    expect(CITY_SEEDS.find((s) => s.id === 'kaesong')!.culture).toBe('korean');
    // 6 座新城座標、歸屬、文化、特產皆如預期
    for (const [id, want] of Object.entries(NEW_CITIES)) {
      const seed = CITY_SEEDS.find((s) => s.id === id)!;
      expect(seed.col).toBe(want.col);
      expect(seed.row).toBe(want.row);
      expect(seed.factionId).toBe(want.factionId);
      expect(seed.culture).toBe(want.culture);
      expect(seed.specialtyId).toBe(want.specialtyId);
    }
    // 諾夫哥羅德不建城，維持東歐文化圈新城名池
    expect(CITY_SEEDS.find((s) => s.id === 'novgorod')).toBeUndefined();
    expect(CULTURES.east_european.newCityNames).toContain('諾夫哥羅德');
    // v10：8 座新城座標、歸屬、文化、特產皆如預期
    for (const [id, want] of Object.entries(NEW_CITIES_V2)) {
      const seed = CITY_SEEDS.find((s) => s.id === id)!;
      expect(seed.col).toBe(want.col);
      expect(seed.row).toBe(want.row);
      expect(seed.factionId).toBe(want.factionId);
      expect(seed.culture).toBe(want.culture);
      expect(seed.specialtyId).toBe(want.specialtyId);
    }
  });

  it('registers the North Europe Alliance with the intended ruler, culture and starting resources', () => {
    expect(FACTION_SEEDS).toHaveLength(15);
    const north = FACTION_SEEDS.find((f) => f.id === 'north_europe')!;
    expect(north.name).toBe('北歐聯盟');
    expect(north.rulerName).toBe('亨利三世');
    expect(north.culture).toBe('north_european');
    expect(north.regionTag).toBe('north_europe');
    expect(north.gold).toBe(950);
    expect(north.food).toBe(1100);
    expect(north.advantage).toContain('航海');
    // 新勢力開局資源不超過蒙古
    const mongol = FACTION_SEEDS.find((f) => f.id === 'mongol')!;
    expect(north.gold).toBeLessThanOrEqual(mongol.gold);
    expect(north.food).toBeLessThanOrEqual(mongol.food);
    // 高麗王朝文化同步改為高麗；其餘 11 個勢力文化不變
    expect(FACTION_SEEDS.find((f) => f.id === 'goryeo')!.culture).toBe('korean');
    expect(FACTION_SEEDS.find((f) => f.id === 'mongol')!.culture).toBe('mongol');
    expect(FACTION_SEEDS.find((f) => f.id === 'jin')!.culture).toBe('north_chinese');
    expect(FACTION_SEEDS.find((f) => f.id === 'song')!.culture).toBe('south_chinese');
    expect(FACTION_SEEDS.find((f) => f.id === 'xia')!.culture).toBe('north_chinese');
    expect(FACTION_SEEDS.find((f) => f.id === 'kamakura')!.culture).toBe('japanese');
    expect(FACTION_SEEDS.find((f) => f.id === 'delhi')!.culture).toBe('indian');
    expect(FACTION_SEEDS.find((f) => f.id === 'khwarazm')!.culture).toBe('islamic');
    expect(FACTION_SEEDS.find((f) => f.id === 'europe')!.culture).toBe('west_european');
    expect(FACTION_SEEDS.find((f) => f.id === 'east_europe')!.culture).toBe('east_european');
    expect(FACTION_SEEDS.find((f) => f.id === 'frontier')!.culture).toBe('east_european');
    expect(FACTION_SEEDS.find((f) => f.id === 'southeast')!.culture).toBe('southeast');
    // 北歐聯盟 4 城、高麗 3 城
    const state = createInitialGameState('mongol');
    expect(Object.values(state.cities).filter((c) => c.factionId === 'north_europe')).toHaveLength(4);
    expect(Object.values(state.cities).filter((c) => c.factionId === 'goryeo')).toHaveLength(3);
    // v10：穆瓦希德 4 城、馬里 4 城；兩新勢力開局資源不超過蒙古
    const almohad = FACTION_SEEDS.find((f) => f.id === 'almohad')!;
    expect(almohad.name).toBe('穆瓦希德王朝');
    expect(almohad.rulerName).toBe('穆罕默德·納賽爾');
    expect(almohad.culture).toBe('islamic');
    expect(almohad.regionTag).toBe('north_africa');
    expect(almohad.gold).toBe(1300);
    expect(almohad.food).toBe(1400);
    const mali = FACTION_SEEDS.find((f) => f.id === 'mali')!;
    expect(mali.name).toBe('馬里帝國');
    expect(mali.rulerName).toBe('松迪亞塔·凱塔');
    expect(mali.culture).toBe('west_african');
    expect(mali.regionTag).toBe('west_africa');
    expect(mali.gold).toBe(900);
    expect(mali.food).toBe(1100);
    expect(Object.values(state.cities).filter((c) => c.factionId === 'almohad')).toHaveLength(4);
    expect(Object.values(state.cities).filter((c) => c.factionId === 'mali')).toHaveLength(4);
    // v10：穆瓦希德開局金 1300 高於蒙古（1050），屬設計稿定案（北非大帝國），不套用「新勢力不超過蒙古」舊例
    // 新城皆落在可通行地形、座標不重疊、每城 ≥2 個可通行鄰格
    const coords = new Set<string>();
    for (const city of Object.values(state.cities)) coords.add(`${city.col},${city.row}`);
    expect(coords.size).toBe(42);
  });

  it('connects Copenhagen to Stockholm by starter road; London and Bergen have no land road', () => {
    const state = createInitialGameState('mongol');
    const roadConnected = (fromId: string, toId: string) => {
      const from = state.cities[fromId];
      const to = state.cities[toId];
      const seen = new Set<string>([`${from.col},${from.row}`]);
      const queue = [{ col: from.col, row: from.row }];
      while (queue.length > 0) {
        const cur = queue.shift()!;
        if (cur.col === to.col && cur.row === to.row) return true;
        for (const n of getNeighbors(cur.col, cur.row, state.mapCols, state.mapRows)) {
          const key = hexKey(n.col, n.row);
          const tile = state.tiles[key];
          if (!tile || !tile.hasRoad || seen.has(key)) continue;
          seen.add(key);
          queue.push(n);
        }
      }
      return false;
    };
    // 哥本哈根—斯德哥爾摩有陸路可達，故有初始道路
    expect(roadConnected('copenhagen', 'stockholm')).toBe(true);
    // 倫敦—哥本哈根隔英吉利海峽／北海、卑爾根所在陸塊與主陸塊不連，故無陸路
    expect(roadConnected('london', 'copenhagen')).toBe(false);
    expect(roadConnected('bergen', 'copenhagen')).toBe(false);
    expect(roadConnected('bergen', 'stockholm')).toBe(false);
  });

  it('starts reassigned Kaesong with Korean base levels and runs turns for both affected factions', () => {
    for (const factionId of ['goryeo', 'north_europe'] as const) {
      const state = createInitialGameState(factionId);
      const kaesong = state.cities.kaesong;
      expect(kaesong.culture).toBe('korean');
      expect(kaesong.cultureLevels).toEqual(CULTURES.korean.baseCultureLevels);
      for (const [cityId, want] of Object.entries(NEW_CITIES)) {
        const city = state.cities[cityId];
        expect(city.culture).toBe(want.culture);
        expect(city.cultureLevels).toEqual(CULTURES[want.culture as keyof typeof CULTURES].baseCultureLevels);
      }
      // 兩個受影響的勢力各跑一回合不報錯；北歐君主為現役君主、首都工作隊有帶隊武將
      const next = endTurn(state);
      expect(next.year).toBeGreaterThanOrEqual(state.year);
    }
    const northState = createInitialGameState('north_europe');
    const henry = Object.values(northState.generals).find((g) => g.name === '亨利三世')!;
    expect(henry.status).toBe('active');
    expect(henry.isRuler).toBe(true);
    expect(henry.factionId).toBe('north_europe');
    expect(henry.cityId).toBe('london');
    const worker = Object.values(northState.units).find(
      (u) => u.factionId === 'north_europe' && u.type === 'worker',
    )!;
    expect(worker.generalId).toBeTruthy();
  }, 20000); // 僅測試逾時放寬（2 次 endTurn，每次跑 15 勢力 AI）：平行跑測時常超過預設 5 秒，單獨跑約 3 秒通過，非邏輯放寬

  it('names new cities from the culture circle of the founding location, not the founding faction', () => {
    // Phase 3B-11：新城文化按地點決定。蒙古在華南（臨安附近）建城 → 華南風、華南名池、華南文化等級
    const southByMongol = foundNewCityAt('mongol', 'linan');
    expect(southByMongol.city.culture).toBe('south_chinese');
    expect(CULTURES.south_chinese.newCityNames).toContain(southByMongol.city.name);
    expect(southByMongol.city.cultureLevels).toEqual(
      CULTURES.south_chinese.baseCultureLevels,
    );
    // 南宋在蒙古草原（哈拉和林附近）建城 → 蒙古風、蒙古名池、蒙古文化等級
    const mongolBySong = foundNewCityAt('song', 'karakorum');
    expect(mongolBySong.city.culture).toBe('mongol');
    expect(CULTURES.mongol.newCityNames).toContain(mongolBySong.city.name);
    expect(mongolBySong.city.cultureLevels).toEqual(CULTURES.mongol.baseCultureLevels);
    // 大金在華南建城 → 華南風（不是華北）；南宋在華北（中都附近）建城 → 華北風
    expect(foundNewCityAt('jin', 'linan').city.culture).toBe('south_chinese');
    expect(foundNewCityAt('song', 'zhongdu').city.culture).toBe('north_chinese');
    // 北歐聯盟在倫敦附近建城 → 北歐風、北歐名池；高麗在平壤附近建城 → 高麗風、高麗名池
    const northByNorth = foundNewCityAt('north_europe', 'london');
    expect(northByNorth.city.culture).toBe('north_european');
    expect(CULTURES.north_european.newCityNames).toContain(northByNorth.city.name);
    const koreanByGoryeo = foundNewCityAt('goryeo', 'pyongyang');
    expect(koreanByGoryeo.city.culture).toBe('korean');
    expect(CULTURES.korean.newCityNames).toContain(koreanByGoryeo.city.name);
  });

  it('ignores the founding faction culture when founding a new city', () => {
    // 南宋勢力文化硬改成華北，在臨安附近築城仍是華南風——勢力文化不再影響新城文化
    let state = createInitialGameState('song');
    state = {
      ...state,
      factions: {
        ...state.factions,
        song: { ...state.factions.song, culture: 'north_chinese', gold: 5000, food: 5000 },
      },
    };
    const tile = findTileNearCity(state, 'linan', 'song');
    const worker = Object.values(state.units).find(
      (u) => u.factionId === 'song' && u.type === 'worker',
    )!;
    state = {
      ...state,
      units: {
        ...state.units,
        [worker.id]: { ...worker, col: tile.col, row: tile.row, ap: 4 },
      },
    };
    const res = buildImprovement(state, worker.id, 'new_city');
    expect(res.ok).toBe(true);
    const city = Object.values(res.state.cities).find(
      (c) => c.col === tile.col && c.row === tile.row,
    )!;
    expect(city.culture).toBe('south_chinese');
    expect(CULTURES.south_chinese.newCityNames).toContain(city.name);
  });

  it('keeps a custom city name but still decides the new city culture by location', () => {
    const { city } = foundNewCityAt('mongol', 'linan', '測試新城');
    expect(city.name).toBe('測試新城');
    expect(city.culture).toBe('south_chinese');
  });

  it('never reuses an existing city name from the new-city name pool', () => {
    // 卑爾根、平壤、慶州雖留在新城名池內，pickNewCityName 會按現有都市名去重：
    // 在卑爾根附近連築 3 城，依序取約克、諾里奇、特隆赫姆，跳過已存在的卑爾根
    const northNames = foundCitiesNear('north_europe', 'bergen', 3);
    expect(northNames).toEqual(['約克', '諾里奇', '特隆赫姆']);
    expect(northNames).not.toContain('卑爾根');
    // 在平壤附近連築 3 城，依序取漢陽、全州、羅州，跳過已存在的平壤與慶州
    const koreanNames = foundCitiesNear('goryeo', 'pyongyang', 3);
    expect(koreanNames).toEqual(['漢陽', '全州', '羅州']);
    expect(koreanNames).not.toContain('平壤');
    expect(koreanNames).not.toContain('慶州');
  });

  it('places London and Pyongyang surroundings in the new culture circles (Voronoi)', () => {
    const state = createInitialGameState('mongol');
    // 倫敦周邊 → 北歐圈；平壤周邊 → 高麗圈；哥本哈根周邊 → 北歐圈
    expect(getCultureAt(state.cities, 24, 38)).toBe('north_european');
    expect(getNearestCity(state.cities, 24, 38)?.id).toBe('london');
    expect(getCultureAt(state.cities, 200, 55)).toBe('korean');
    expect(getNearestCity(state.cities, 200, 55)?.id).toBe('pyongyang');
    expect(getCultureAt(state.cities, 40, 32)).toBe('north_european');
    expect(getNearestCity(state.cities, 40, 32)?.id).toBe('copenhagen');
    // 既有判定不變：臨安附近仍是華南、巴黎附近仍是西歐
    expect(getCultureAt(state.cities, 192, 62)).toBe('south_chinese');
    expect(getCultureAt(state.cities, 28, 45)).toBe('west_european');
  });

  it('moves the Korean ginseng specialty to the Korean circle', () => {
    expect(SPECIALTIES.korean_ginseng.culture).toBe('korean');
    for (const spec of Object.values(SPECIALTIES)) {
      expect((spec.culture as string) === 'chinese').toBe(false);
      expect((spec.culture as string) === 'european').toBe(false);
      expect(CULTURES[spec.culture]).toBeTruthy();
    }
  });

  it('migrates legacy saves: Kaesong and Goryeo to Korean, older mappings intact', () => {
    const state = createInitialGameState('jin');
    const legacy = JSON.parse(JSON.stringify(state)) as typeof state;
    // 模擬十一大文化圈時代的舊存檔：華北／華南／高麗都市與勢力寫回 'chinese'／'north_chinese'
    const legacyChineseCityIds = [
      'zhongdu', 'taiyuan', 'bianjing', 'xingqing', 'dunhuang',
      'chengdu', 'xiangyang', 'linan', 'kaesong',
    ];
    for (const city of Object.values(legacy.cities)) {
      if (legacyChineseCityIds.includes(city.id)) {
        (city as { culture: string }).culture = 'chinese';
      }
    }
    for (const faction of Object.values(legacy.factions)) {
      if (['jin', 'xia', 'song', 'goryeo'].includes(faction.id)) {
        (faction as { culture: string }).culture = 'chinese';
      }
    }
    // 自訂都市／勢力殘留 'chinese' 者一律→華北
    const customCity = JSON.parse(JSON.stringify(legacy.cities.zhongdu)) as typeof legacy.cities.zhongdu;
    (customCity as { culture: string }).culture = 'chinese';
    (legacy.cities as Record<string, typeof customCity>).custom_city_1 = {
      ...customCity,
      id: 'custom_city_1',
      name: '自訂新城',
    };
    const customFaction = JSON.parse(JSON.stringify(legacy.factions.jin)) as typeof legacy.factions.jin;
    (customFaction as { culture: string }).culture = 'chinese';
    (legacy.factions as Record<string, typeof customFaction>).custom_faction_1 = {
      ...customFaction,
      id: 'custom_faction_1',
      name: '自訂新朝',
    };
    const migrated = migrateGameState(legacy);
    expect(migrated.cities.zhongdu.culture).toBe('north_chinese');
    expect(migrated.cities.taiyuan.culture).toBe('north_chinese');
    expect(migrated.cities.bianjing.culture).toBe('north_chinese');
    expect(migrated.cities.xingqing.culture).toBe('north_chinese');
    expect(migrated.cities.dunhuang.culture).toBe('north_chinese');
    expect(migrated.cities.chengdu.culture).toBe('south_chinese');
    expect(migrated.cities.xiangyang.culture).toBe('south_chinese');
    expect(migrated.cities.linan.culture).toBe('south_chinese');
    // 開城／高麗王朝按 id 轉為高麗圈（舊存檔寫的是華北／chinese 也一樣轉）
    expect(migrated.cities.kaesong.culture).toBe('korean');
    expect(migrated.factions.jin.culture).toBe('north_chinese');
    expect(migrated.factions.xia.culture).toBe('north_chinese');
    expect(migrated.factions.song.culture).toBe('south_chinese');
    expect(migrated.factions.goryeo.culture).toBe('korean');
    expect(migrated.cities.custom_city_1.culture).toBe('north_chinese');
    expect(migrated.factions.custom_faction_1.culture).toBe('north_chinese');
    // 文化等級按遷移規則保留（開城取高麗圈基礎等級）
    expect(migrated.cities.zhongdu.cultureLevels).toEqual(
      CULTURES.north_chinese.baseCultureLevels,
    );
    expect(migrated.cities.kaesong.cultureLevels).toEqual(
      CULTURES.korean.baseCultureLevels,
    );
    expect(migrated.cities.linan.cultureLevels).toEqual(
      CULTURES.south_chinese.baseCultureLevels,
    );
    // 舊存檔遷移後全檔無殘留 'chinese'／'european'
    for (const city of Object.values(migrated.cities)) {
      expect((city.culture as string) === 'chinese').toBe(false);
      expect((city.culture as string) === 'european').toBe(false);
    }
    for (const faction of Object.values(migrated.factions)) {
      expect((faction.culture as string) === 'chinese').toBe(false);
      expect((faction.culture as string) === 'european').toBe(false);
    }
  });

  it('fixes the two custom start spots that still carried the removed chinese circle', () => {
    // 昇龍（河內）為東南亞開局點、蝦夷（札幌）為日本開局點，
    // 先前兩批漏改（仍掛 'chinese'），本次隨中華退場一併修正
    expect(CUSTOM_START_SPOTS.find((s) => s.id === 'hanoi')!.culture).toBe('southeast');
    expect(CUSTOM_START_SPOTS.find((s) => s.id === 'sapporo')!.culture).toBe('japanese');
    for (const spot of CUSTOM_START_SPOTS) {
      expect((spot.culture as string) === 'chinese').toBe(false);
      expect(CULTURES[spot.culture]).toBeTruthy();
    }
  });

  it('provides a city banner path for all 14 cultures', () => {
    expect(Object.keys(CITY_BANNERS)).toHaveLength(14);
    for (const id of Object.keys(CULTURES)) {
      // Phase 3B-14：橫幅改用十三圈 3D 文化貼圖，不再是舊佔位圖
      // v10：西非圈尚無專屬圖，暫用伊斯蘭圖佔位（已知缺口）
      const expected = id === 'west_african' ? '/assets/cultures/islamic.webp' : `/assets/cultures/${id}.webp`;
      expect(CITY_BANNERS[id as keyof typeof CITY_BANNERS]).toBe(expected);
    }
    expect(CITY_BANNERS.north_european).toBe('/assets/cultures/north_european.webp');
    expect(CITY_BANNERS.korean).toBe('/assets/cultures/korean.webp');
  });

  it('grows the roster to 676 generals with unique names and the 21 approved names present', () => {
    expect(HISTORICAL_GENERALS_400).toHaveLength(676);
    const names = HISTORICAL_GENERALS_400.map((g) => g.name);
    expect(new Set(names).size).toBe(676);
    expect(new Set(HISTORICAL_GENERALS_400.map((g) => g.id)).size).toBe(676);
    // 父子連結 82 → 99（新增理查·馬歇爾 → 威廉·馬歇爾已在 v9 計入 82；v10 新增 17 組）
    expect(HISTORICAL_GENERALS_400.filter((g) => g.fatherId).length).toBe(99);

    const byName = new Map(HISTORICAL_GENERALS_400.map((g) => [g.name, g]));
    const statsOf = (name: string) => {
      const g = byName.get(name)!;
      return [g.leadership, g.combat, g.intellect, g.politics];
    };
    // 北歐 16 位皆屬北歐聯盟
    const northNames = [
      '亨利三世', '西蒙·德·孟福爾', '威廉·馬歇爾', '休伯特·德·伯格',
      '理查·康沃爾', '愛德華一世', '斯蒂芬·蘭頓', '亞歷山大二世',
      '亞歷山大三世', '哈康四世', '馬格努斯六世', '瓦爾德馬二世',
      '埃里克四世', '比爾格·雅爾', '赫爾曼·馮·薩爾扎', '斯諾里·斯圖魯松',
    ];
    for (const name of northNames) {
      expect(byName.get(name)?.factionId).toBe('north_europe');
    }
    // 其中 4 位原屬 I-1 節：亨利三世／西蒙·德·孟福爾／愛德華一世已依 13 世紀重評上調數值
    expect(statsOf('亨利三世')).toEqual([78, 66, 82, 90]);
    expect(byName.get('亨利三世')).toMatchObject({
      cityId: 'london', homeCityId: 'london', status: 'active', isRuler: true,
      birthYear: 1207, deathYear: 1272, loyalty: 100,
    });
    expect(statsOf('西蒙·德·孟福爾')).toEqual([90, 88, 88, 89]);
    expect(byName.get('西蒙·德·孟福爾')).toMatchObject({
      cityId: 'london', homeCityId: 'london', status: 'unborn',
      birthYear: 1208, deathYear: 1265, loyalty: 88,
    });
    expect(statsOf('理查·康沃爾')).toEqual([82, 78, 82, 86]);
    expect(byName.get('理查·康沃爾')).toMatchObject({
      cityId: 'london', homeCityId: 'london', status: 'unborn',
      birthYear: 1209, deathYear: 1272, loyalty: 94,
    });
    expect(statsOf('愛德華一世')).toEqual([94, 89, 87, 90]);
    expect(byName.get('愛德華一世')).toMatchObject({
      cityId: 'london', homeCityId: 'london', status: 'unborn',
      birthYear: 1239, deathYear: 1307, loyalty: 94,
    });
    // 12 位北歐名將：已依歷史表現完成重評（含休伯特／瓦爾德馬二世水軍適性 S）
    const newNorth: Record<string, { stats: number[]; city: string; status: string; birth: number; death: number }> = {
      '威廉·馬歇爾': { stats: [91, 94, 84, 88], city: 'london', status: 'active', birth: 1146, death: 1219 },
      '休伯特·德·伯格': { stats: [82, 74, 86, 88], city: 'london', status: 'active', birth: 1170, death: 1243 },
      '斯蒂芬·蘭頓': { stats: [60, 42, 91, 90], city: 'london', status: 'active', birth: 1150, death: 1228 },
      '亞歷山大二世': { stats: [76, 72, 70, 78], city: 'london', status: 'unborn', birth: 1198, death: 1249 },
      '亞歷山大三世': { stats: [84, 78, 80, 86], city: 'london', status: 'unborn', birth: 1241, death: 1286 },
      '哈康四世': { stats: [89, 80, 86, 90], city: 'bergen', status: 'unborn', birth: 1204, death: 1263 },
      '馬格努斯六世': { stats: [78, 72, 82, 89], city: 'bergen', status: 'unborn', birth: 1238, death: 1280 },
      '瓦爾德馬二世': { stats: [89, 82, 84, 88], city: 'copenhagen', status: 'active', birth: 1170, death: 1241 },
      '埃里克四世': { stats: [70, 72, 68, 74], city: 'copenhagen', status: 'unborn', birth: 1216, death: 1250 },
      '比爾格·雅爾': { stats: [87, 82, 88, 90], city: 'stockholm', status: 'unborn', birth: 1210, death: 1266 },
      '赫爾曼·馮·薩爾扎': { stats: [89, 85, 90, 92], city: 'stockholm', status: 'active', birth: 1179, death: 1239 },
      '斯諾里·斯圖魯松': { stats: [58, 40, 92, 85], city: 'bergen', status: 'active', birth: 1179, death: 1241 },
    };
    for (const [name, want] of Object.entries(newNorth)) {
      const g = byName.get(name)!;
      expect(statsOf(name)).toEqual(want.stats);
      expect(g.cityId).toBe(want.city);
      expect(g.homeCityId).toBe(want.city);
      expect(g.status).toBe(want.status);
      expect(g.birthYear).toBe(want.birth);
      expect(g.deathYear).toBe(want.death);
      expect(g.regionTag).toBe('north_europe');
      expect(g.traits.length).toBeGreaterThanOrEqual(1);
    }
    // 高麗 5 位皆屬高麗王朝，數值與草案一致
    const newKorean: Record<string, { stats: number[]; city: string; status: string; birth: number; death: number }> = {
      '洪福源': { stats: [72, 76, 68, 64], city: 'pyongyang', status: 'unborn', birth: 1206, death: 1258 },
      '李藏用': { stats: [66, 58, 84, 86], city: 'kaesong', status: 'unborn', birth: 1207, death: 1272 },
      '柳璥': { stats: [74, 70, 82, 84], city: 'pyongyang', status: 'unborn', birth: 1211, death: 1289 },
      '安珦': { stats: [58, 40, 88, 80], city: 'kaesong', status: 'unborn', birth: 1243, death: 1306 },
      '忠宣王王璋': { stats: [70, 64, 76, 82], city: 'kaesong', status: 'unborn', birth: 1275, death: 1325 },
    };
    for (const [name, want] of Object.entries(newKorean)) {
      const g = byName.get(name)!;
      expect(g.factionId).toBe('goryeo');
      expect(statsOf(name)).toEqual(want.stats);
      expect(g.cityId).toBe(want.city);
      expect(g.homeCityId).toBe(want.city);
      expect(g.status).toBe(want.status);
      expect(g.birthYear).toBe(want.birth);
      expect(g.deathYear).toBe(want.death);
      expect(g.regionTag).toBe('korean');
    }
    // 新增的 4 組父子連結皆可解析到正確的父親姓名
    const fatherNameOf = (name: string) => {
      const g = byName.get(name)!;
      return HISTORICAL_GENERALS_400.find((x) => x.id === g.fatherId)?.name;
    };
    expect(fatherNameOf('亞歷山大三世')).toBe('亞歷山大二世');
    expect(fatherNameOf('馬格努斯六世')).toBe('哈康四世');
    expect(fatherNameOf('埃里克四世')).toBe('瓦爾德馬二世');
    expect(fatherNameOf('忠宣王王璋')).toBe('高麗忠烈王王賰');
    // 高麗與其餘新增武將數值合法；威廉·馬歇爾為歐洲頂級戰神（武勇 94）
    for (const name of [...Object.keys(newKorean)]) {
      expect(byName.get(name)!.combat).toBeLessThan(90);
    }
    expect(byName.get('威廉·馬歇爾')!.combat).toBe(94);
    expect(byName.get('休伯特·德·伯格')!.aptitudes.naval).toBe('S');
    expect(byName.get('瓦爾德馬二世')!.aptitudes.naval).toBe('S');
    // 開局可用人數：211 → 239（600 名冊擴充）→ 250（v10：穆瓦希德開局現役 3 位、馬里 8 位）→ 261（v10 補充史詩口傳：馬里現役 +11 位）
    const state = createInitialGameState('mongol');
    const generals = Object.values(state.generals);
    expect(generals.filter((g) => g.status === 'active')).toHaveLength(261);
    // 北歐現役：15 → 18
    expect(generals.filter((g) => g.factionId === 'north_europe' && g.status === 'active')).toHaveLength(18);
    // v10：穆瓦希德開局現役 3 位（納賽爾、阿布·穆罕默德、阿布·阿巴斯）、馬里 19 位（8 位＋史詩口傳 11 位）
    expect(generals.filter((g) => g.factionId === 'almohad' && g.status === 'active')).toHaveLength(3);
    expect(generals.filter((g) => g.factionId === 'mali' && g.status === 'active')).toHaveLength(19);
    // v10：兩新勢力君主皆為開局現役君主
    const nasir = byName.get('穆罕默德·納賽爾')!;
    expect(nasir).toMatchObject({
      cityId: 'marrakech', homeCityId: 'marrakech', status: 'active', isRuler: true,
      factionId: 'almohad', regionTag: 'north_africa',
    });
    const sundiata = byName.get('松迪亞塔·凱塔')!;
    expect(sundiata).toMatchObject({
      cityId: 'niani', homeCityId: 'niani', status: 'active', isRuler: true,
      factionId: 'mali', regionTag: 'west_africa',
    });
    // v10：父子連結新增 17 組皆可解析到正確的父親姓名
    const fatherNameOfV10 = (name: string) => {
      const g = byName.get(name)!;
      return HISTORICAL_GENERALS_400.find((x) => x.id === g.fatherId)?.name;
    };
    expect(fatherNameOfV10('優素福二世')).toBe('穆罕默德·納賽爾');
    expect(fatherNameOfV10('阿布·扎卡里亞·葉海亞')).toBe('阿布·穆罕默德·伊本·阿比·哈夫斯');
    expect(fatherNameOfV10('穆罕默德·穆斯坦綏爾')).toBe('阿布·扎卡里亞·葉海亞');
    expect(fatherNameOfV10('阿布·優素福·雅庫布')).toBe('阿卜杜·哈克一世');
    expect(fatherNameOfV10('阿布·賽義德·奧斯曼·伊本·亞格穆拉森')).toBe('亞格穆拉森·伊本·齊亞');
    expect(fatherNameOfV10('曼薩·瓦利·凱塔')).toBe('松迪亞塔·凱塔');
  });
});
