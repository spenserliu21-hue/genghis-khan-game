import type {
  City,
  CultureId,
  Faction,
  General,
  HexTile,
  ImprovementType,
  TerrainType,
  Unit,
} from '../types/game';
import { hexKey, getNeighbors } from '../utils/hex';
import { CULTURES } from './cultures';

export const MAP_COLS = 38;
export const MAP_ROWS = 18;

/**
 * 38x18 compact Eurasia map legend:
 * '~' = ocean
 * 'T' = tundra
 * 'S' = steppe
 * 'P' = plains
 * 'F' = forest
 * 'D' = desert
 * 'H' = hills
 * '^' = mountain
 *
 * Rows 0..17, each string length 38.
 * Geographic layout (West -> East):
 * - Cols 0..10: Atlantic, Western Europe, Mediterranean, North Africa
 * - Cols 11..18: Eastern Europe, Anatolia, Levant/Egypt, Caspian/Mesopotamia
 * - Cols 19..24: Central Asia (Samarkand), Tarim/Hexi (Dunhuang), Himalayas
 * - Cols 25..31: Mongolian Steppe, Western Xia, North China, South China
 * - Cols 32..37: East Coast, Korea/Japan Sea, Pacific
 */
const MAP_TEMPLATE: string[] = [
  '~~~TTTTTTT~~~~TTTTTTTTTTTTTTTTTTTTTT~~', // 0: Arctic / Tundra
  '~~FFTTTTTTT~~TTTTTTTTTTTTTTTTTTTTT~~~~', // 1: Northern Forests & Siberia
  '~PFFFTTTTTTFFSSSSSSSSSSSSSSSSSSFFF~~~~', // 2: Northern Europe & Steppe Belt
  '~~PPFFFFPFFSSSSSSSSSSSSSSSSSSSSSFFF~~~', // 3: France/Germany -> Eurasian Steppe
  '~~PPPFFPPPSSSSSSSSSSSSSSSSSSSSSSSF~F~~', // 4: Paris/Europe -> Karakorum / Kerulen
  '~~PPPPFFPPPSSSSSS~~SSSSSSSSSSSSSSF~F~~', // 5: Europe -> Caspian North -> Mongolia
  '~~PPP^^PPPPPHHHSS~~SSSDDSSSSSSSSPF~P~~', // 6: Alps -> Steppe -> Jin Zhongdu
  '~~HH^PP^^PPPHHHSS~~SSSDDDHHSSSSPPF~~~~', // 7: Italy/Balkans -> Central Asia -> Xingqing
  '~~~PPPP^PPPPHHHH~~~~SDDDDD^SSSPPPP~~~~', // 8: Venice/Byzantium -> Samarkand -> Dunhuang -> North China
  '~~PP~~PP~~PPPHHH~~~SSDDD^^^SSPPPPPP~~~', // 9: Med Sea -> Anatolia -> Bianjing
  '~~S~~~~~~~~~HHH^^~~SDDD^^^^PPPPPPPP~~~', // 10: Med Sea -> Caucasus -> Tianshan -> Central China
  '~~DDD~~~DDDDHHHHHDDDDD^^^^^PPPPPPPF~~~', // 11: N.Africa -> Levant -> Persia -> Chengdu/Xiangyang/Linan
  '~~DDDD~~DDDDDDDDDDDDD~~^^^HPPPPPPPP~~~', // 12: Sahara -> Cairo -> Baghdad -> South China
  '~~DDDDD~DDDDDDDDDDDD~~~~^^HHPPPPP~~~~~', // 13: Red Sea / Arabia / India / South Sea
  '~~~DDDD~~DDDD~DDDDD~~~~~~PPPPPP~~~~~~~', // 14: Arabia -> Indian Peninsula -> Indochina
  '~~~~~~~~~DDD~~~DDD~~~~~~~~~PP~~~~~~~~~', // 15: Southern Seas
  '~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~', // 16: Ocean
  '~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~', // 17: Ocean
];

const CHAR_TO_TERRAIN: Record<string, TerrainType> = {
  '~': 'ocean',
  T: 'tundra',
  S: 'steppe',
  P: 'plains',
  F: 'forest',
  D: 'desert',
  H: 'hills',
  '^': 'mountain',
};

export interface FactionSeed {
  id: string;
  name: string;
  rulerName: string;
  culture: CultureId;
  color: string;
  accentColor: string;
  gold: number;
  food: number;
  description: string;
}

export const FACTION_SEEDS: FactionSeed[] = [
  {
    id: 'mongol',
    name: '蒙古帝國',
    rulerName: '鐵木真',
    culture: 'mongol',
    color: '#c98a2c',
    accentColor: '#f3d18a',
    gold: 950,
    food: 1200,
    description: '1206 年鐵木真於斡難河畔統一各部稱成吉思汗，雄踞草原，蓄勢席捲歐亞。',
  },
  {
    id: 'jin',
    name: '大金帝國',
    rulerName: '完顏璟',
    culture: 'chinese',
    color: '#8f4785',
    accentColor: '#e4b7de',
    gold: 1150,
    food: 1450,
    description: '統治華北與中原的強大王朝，兼具女真騎兵底蘊與中原雄厚財賦。',
  },
  {
    id: 'song',
    name: '南宋',
    rulerName: '趙擴',
    culture: 'chinese',
    color: '#b83b2e',
    accentColor: '#f5b3aa',
    gold: 1400,
    food: 1700,
    description: '坐擁江南富庶農商之地，人口稠密、商業與學術冠絕東方，但需強化邊防。',
  },
  {
    id: 'xia',
    name: '西夏',
    rulerName: '李安全',
    culture: 'chinese',
    color: '#5f7e43',
    accentColor: '#c4dea8',
    gold: 850,
    food: 950,
    description: '扼守河西走廊與絲路咽喉，東西商旅必經之地，戰略地位極為關鍵。',
  },
  {
    id: 'khwarazm',
    name: '花剌子模',
    rulerName: '摩訶末',
    culture: 'islamic',
    color: '#1d7a63',
    accentColor: '#98e2cd',
    gold: 1350,
    food: 1300,
    description: '掌控中亞與兩河流域的伊斯蘭大帝國，商貿繁盛、學府林立、都市富裕。',
  },
  {
    id: 'europe',
    name: '西歐聯邦',
    rulerName: '腓力二世',
    culture: 'european',
    color: '#345e8e',
    accentColor: '#a8ccf5',
    gold: 1250,
    food: 1350,
    description: '以法蘭西王國與地中海要港為核心的西方勢力，城塞堅固、商路暢通。',
  },
];

interface CitySeed {
  id: string;
  name: string;
  col: number;
  row: number;
  factionId: string;
  culture: CultureId;
  scale: number;
  population: number;
  agriculture: number;
  pastoral: number;
  commerce: number;
  defense: number;
  specialty: string;
  initialImprovements?: Array<{ dCol: number; dRow: number; type: ImprovementType; road?: boolean }>;
}

export const CITY_SEEDS: CitySeed[] = [
  // Mongol Empire (North-East Steppe)
  {
    id: 'karakorum',
    name: '哈拉和林',
    col: 25,
    row: 4,
    factionId: 'mongol',
    culture: 'mongol',
    scale: 3,
    population: 18000,
    agriculture: 28,
    pastoral: 82,
    commerce: 45,
    defense: 55,
    specialty: '良駒戰馬',
  },
  {
    id: 'kerulen',
    name: '克魯倫',
    col: 29,
    row: 4,
    factionId: 'mongol',
    culture: 'mongol',
    scale: 2,
    population: 12500,
    agriculture: 22,
    pastoral: 78,
    commerce: 34,
    defense: 46,
    specialty: '毛皮乳酪',
  },

  // Jin Dynasty (North China)
  {
    id: 'zhongdu',
    name: '中都',
    col: 31,
    row: 6,
    factionId: 'jin',
    culture: 'chinese',
    scale: 4,
    population: 34000,
    agriculture: 70,
    pastoral: 50,
    commerce: 68,
    defense: 75,
    specialty: '精鐵兵器',
  },
  {
    id: 'bianjing',
    name: '汴京',
    col: 31,
    row: 9,
    factionId: 'jin',
    culture: 'chinese',
    scale: 4,
    population: 36000,
    agriculture: 78,
    pastoral: 36,
    commerce: 72,
    defense: 68,
    specialty: '中原錦緞',
  },

  // Southern Song (Central & South China)
  {
    id: 'chengdu',
    name: '成都',
    col: 28,
    row: 11,
    factionId: 'song',
    culture: 'chinese',
    scale: 3,
    population: 29000,
    agriculture: 80,
    pastoral: 30,
    commerce: 66,
    defense: 72,
    specialty: '蜀錦茶葉',
  },
  {
    id: 'xiangyang',
    name: '襄陽',
    col: 31,
    row: 11,
    factionId: 'song',
    culture: 'chinese',
    scale: 3,
    population: 26000,
    agriculture: 72,
    pastoral: 28,
    commerce: 62,
    defense: 82,
    specialty: '糧米藥材',
  },
  {
    id: 'linan',
    name: '臨安',
    col: 34,
    row: 11,
    factionId: 'song',
    culture: 'chinese',
    scale: 5,
    population: 48000,
    agriculture: 85,
    pastoral: 24,
    commerce: 88,
    defense: 70,
    specialty: '絲綢瓷器',
  },

  // Western Xia (Hexi Corridor)
  {
    id: 'xingqing',
    name: '興慶',
    col: 27,
    row: 7,
    factionId: 'xia',
    culture: 'chinese',
    scale: 3,
    population: 19000,
    agriculture: 55,
    pastoral: 64,
    commerce: 58,
    defense: 68,
    specialty: '鹽礦羊絨',
  },
  {
    id: 'dunhuang',
    name: '敦煌',
    col: 23,
    row: 8,
    factionId: 'xia',
    culture: 'chinese',
    scale: 2,
    population: 13500,
    agriculture: 38,
    pastoral: 52,
    commerce: 74,
    defense: 58,
    specialty: '玉石經卷',
  },

  // Khwarazmian Empire (Central Asia & Middle East)
  {
    id: 'samarkand',
    name: '撒馬爾罕',
    col: 19,
    row: 8,
    factionId: 'khwarazm',
    culture: 'islamic',
    scale: 4,
    population: 33000,
    agriculture: 58,
    pastoral: 56,
    commerce: 86,
    defense: 72,
    specialty: '撒馬爾罕紙',
  },
  {
    id: 'baghdad',
    name: '巴格達',
    col: 16,
    row: 12,
    factionId: 'khwarazm',
    culture: 'islamic',
    scale: 4,
    population: 38000,
    agriculture: 64,
    pastoral: 46,
    commerce: 84,
    defense: 70,
    specialty: '大馬士革鋼',
  },
  {
    id: 'cairo',
    name: '開羅',
    col: 11,
    row: 12,
    factionId: 'khwarazm',
    culture: 'islamic',
    scale: 3,
    population: 30000,
    agriculture: 68,
    pastoral: 40,
    commerce: 78,
    defense: 66,
    specialty: '香料棉花',
  },

  // Western Europe & Byzantium
  {
    id: 'paris',
    name: '巴黎',
    col: 4,
    row: 4,
    factionId: 'europe',
    culture: 'european',
    scale: 4,
    population: 32000,
    agriculture: 72,
    pastoral: 48,
    commerce: 74,
    defense: 76,
    specialty: '葡萄酒毛織',
  },
  {
    id: 'venice',
    name: '威尼斯',
    col: 7,
    row: 8,
    factionId: 'europe',
    culture: 'european',
    scale: 3,
    population: 25000,
    agriculture: 52,
    pastoral: 36,
    commerce: 86,
    defense: 72,
    specialty: '威尼斯玻璃',
  },
  {
    id: 'constantinople',
    name: '君士坦丁堡',
    col: 12,
    row: 8,
    factionId: 'europe',
    culture: 'european',
    scale: 4,
    population: 35000,
    agriculture: 60,
    pastoral: 44,
    commerce: 82,
    defense: 86,
    specialty: '紫袍金器',
  },
];

interface GeneralSeed {
  id: string;
  name: string;
  factionId: string;
  cityId: string;
  leadership: number;
  combat: number;
  intellect: number;
  politics: number;
  loyalty: number;
  isRuler: boolean;
  title: string;
}

export const GENERAL_SEEDS: GeneralSeed[] = [
  // Mongol
  { id: 'genghis', name: '鐵木真', factionId: 'mongol', cityId: 'karakorum', leadership: 99, combat: 92, intellect: 90, politics: 88, loyalty: 100, isRuler: true, title: '成吉思汗' },
  { id: 'subutai', name: '速不台', factionId: 'mongol', cityId: 'karakorum', leadership: 97, combat: 90, intellect: 91, politics: 70, loyalty: 98, isRuler: false, title: '大那顏' },
  { id: 'jebe', name: '哲別', factionId: 'mongol', cityId: 'kerulen', leadership: 93, combat: 94, intellect: 82, politics: 62, loyalty: 96, isRuler: false, title: '神射手' },
  { id: 'muqali', name: '木華黎', factionId: 'mongol', cityId: 'kerulen', leadership: 92, combat: 86, intellect: 84, politics: 80, loyalty: 97, isRuler: false, title: '太師國王' },

  // Jin
  { id: 'wanyanjing', name: '完顏璟', factionId: 'jin', cityId: 'zhongdu', leadership: 78, combat: 72, intellect: 82, politics: 84, loyalty: 100, isRuler: true, title: '金章宗' },
  { id: 'puxianwannu', name: '蒲鮮萬奴', factionId: 'jin', cityId: 'bianjing', leadership: 82, combat: 84, intellect: 75, politics: 74, loyalty: 82, isRuler: false, title: '宣撫使' },

  // Song
  { id: 'zhaokuo', name: '趙擴', factionId: 'song', cityId: 'linan', leadership: 62, combat: 54, intellect: 68, politics: 72, loyalty: 100, isRuler: true, title: '宋寧宗' },
  { id: 'xinqiji', name: '辛棄疾', factionId: 'song', cityId: 'xiangyang', leadership: 88, combat: 85, intellect: 90, politics: 86, loyalty: 96, isRuler: false, title: '龍圖閣待制' },
  { id: 'yuelin', name: '孟宗政', factionId: 'song', cityId: 'chengdu', leadership: 86, combat: 84, intellect: 80, politics: 76, loyalty: 94, isRuler: false, title: '荊鄂統制' },

  // Xia
  { id: 'lianquan', name: '李安全', factionId: 'xia', cityId: 'xingqing', leadership: 76, combat: 74, intellect: 77, politics: 78, loyalty: 100, isRuler: true, title: '夏襄宗' },
  { id: 'weimingleg', name: '嵬名令公', factionId: 'xia', cityId: 'dunhuang', leadership: 84, combat: 82, intellect: 79, politics: 75, loyalty: 92, isRuler: false, title: '河西守將' },

  // Khwarazm
  { id: 'muhammad', name: '摩訶末', factionId: 'khwarazm', cityId: 'samarkand', leadership: 84, combat: 80, intellect: 78, politics: 82, loyalty: 100, isRuler: true, title: '沙阿蘇丹' },
  { id: 'jalal', name: '札蘭丁', factionId: 'khwarazm', cityId: 'baghdad', leadership: 93, combat: 94, intellect: 84, politics: 76, loyalty: 95, isRuler: false, title: '皇儲名將' },
  { id: 'temurmalik', name: '帖木兒滅里', factionId: 'khwarazm', cityId: 'cairo', leadership: 87, combat: 89, intellect: 80, politics: 72, loyalty: 93, isRuler: false, title: '守備總督' },

  // Europe
  { id: 'philip2', name: '腓力二世', factionId: 'europe', cityId: 'paris', leadership: 87, combat: 79, intellect: 88, politics: 91, loyalty: 100, isRuler: true, title: '法蘭西國王' },
  { id: 'baldwin', name: '鮑德溫', factionId: 'europe', cityId: 'constantinople', leadership: 84, combat: 86, intellect: 77, politics: 76, loyalty: 90, isRuler: false, title: '拉丁騎士團長' },
  { id: 'dandolo', name: '丹多洛', factionId: 'europe', cityId: 'venice', leadership: 80, combat: 68, intellect: 92, politics: 93, loyalty: 91, isRuler: false, title: '威尼斯總督' },
];

// Starter road segments linking capitals & key Silk Road nodes
const INITIAL_ROAD_COORDS: Array<[number, number]> = [
  [25, 4], [26, 4], [27, 4], [28, 4], [29, 4], // Mongol steppe trail
  [31, 6], [31, 7], [31, 8], [31, 9], // Zhongdu - Bianjing
  [31, 11], [32, 11], [33, 11], [34, 11], // Xiangyang - Linan
  [27, 7], [26, 7], [25, 8], [24, 8], [23, 8], // Xingqing - Dunhuang
  [19, 8], [18, 9], [17, 10], [16, 11], [16, 12], // Samarkand - Baghdad
  [4, 4], [5, 5], [6, 6], [6, 7], [7, 8], // Paris - Venice
];

export function buildEurasiaWorld(playerFactionId: string): {
  tiles: Record<string, HexTile>;
  factions: Record<string, Faction>;
  cities: Record<string, City>;
  generals: Record<string, General>;
  units: Record<string, Unit>;
} {
  const tiles: Record<string, HexTile> = {};

  for (let row = 0; row < MAP_ROWS; row++) {
    const rowStr = MAP_TEMPLATE[row] ?? '';
    for (let col = 0; col < MAP_COLS; col++) {
      const ch = rowStr[col] ?? '~';
      const terrain = CHAR_TO_TERRAIN[ch] ?? 'ocean';
      tiles[hexKey(col, row)] = {
        col,
        row,
        terrain,
        hasRoad: false,
        improvement: 'none',
        ownerFactionId: null,
        cityId: null,
      };
    }
  }

  // Ensure initial road coordinates are passable and marked
  for (const [col, row] of INITIAL_ROAD_COORDS) {
    const t = tiles[hexKey(col, row)];
    if (t && t.terrain !== 'ocean' && t.terrain !== 'mountain') {
      t.hasRoad = true;
    }
  }

  const factions: Record<string, Faction> = {};
  for (const seed of FACTION_SEEDS) {
    factions[seed.id] = {
      ...seed,
      isPlayer: seed.id === playerFactionId,
    };
  }

  const cities: Record<string, City> = {};
  for (const seed of CITY_SEEDS) {
    const key = hexKey(seed.col, seed.row);
    const tile = tiles[key];
    if (!tile) continue;

    // Guarantee city hex is valid land
    if (tile.terrain === 'ocean' || tile.terrain === 'mountain') {
      tile.terrain = 'plains';
    }
    tile.cityId = seed.id;
    tile.hasRoad = true;
    tile.ownerFactionId = seed.factionId;
    tile.specialty = seed.specialty;

    const cultureInfo = CULTURES[seed.culture];
    cities[seed.id] = {
      id: seed.id,
      name: seed.name,
      col: seed.col,
      row: seed.row,
      factionId: seed.factionId,
      culture: seed.culture,
      scale: seed.scale,
      population: seed.population,
      gold: Math.round(seed.scale * 160),
      food: Math.round(seed.scale * 220),
      loyalty: 82,
      agriculture: seed.agriculture,
      pastoral: seed.pastoral,
      commerce: seed.commerce,
      defense: seed.defense,
      taxRate: 'normal',
      specialty: seed.specialty,
      cultureLevels: { ...cultureInfo.baseCultureLevels },
      investedThisTurn: false,
    };

    // Claim immediate neighbors and seed 1-2 natural initial improvements around capital/cities
    const neighbors = getNeighbors(seed.col, seed.row, MAP_COLS, MAP_ROWS);
    let seededPrimary = false;
    let seededSecondary = false;
    for (const n of neighbors) {
      const nt = tiles[hexKey(n.col, n.row)];
      if (!nt || nt.terrain === 'ocean' || nt.terrain === 'mountain') continue;
      if (!nt.ownerFactionId) {
        nt.ownerFactionId = seed.factionId;
      }
      if (!nt.cityId && nt.improvement === 'none') {
        if (!seededPrimary) {
          if (seed.culture === 'mongol' && (nt.terrain === 'steppe' || nt.terrain === 'plains' || nt.terrain === 'hills')) {
            nt.improvement = 'pasture';
            seededPrimary = true;
          } else if (nt.terrain === 'plains' || nt.terrain === 'steppe' || nt.terrain === 'forest') {
            nt.improvement = 'farm';
            seededPrimary = true;
          } else if (nt.terrain === 'desert' || nt.terrain === 'hills') {
            nt.improvement = 'market';
            seededPrimary = true;
          }
        } else if (!seededSecondary && seed.scale >= 4) {
          if (nt.terrain === 'plains' || nt.terrain === 'steppe' || nt.terrain === 'hills') {
            nt.improvement = 'village';
            seededSecondary = true;
          }
        }
      }
    }
  }

  const generals: Record<string, General> = {};
  for (const g of GENERAL_SEEDS) {
    generals[g.id] = { ...g };
  }

  // Create starting Work Corps & Scout unit at each faction's capital (first city)
  const units: Record<string, Unit> = {};
  let unitCounter = 1;
  for (const faction of Object.values(factions)) {
    const factionCities = Object.values(cities).filter((c) => c.factionId === faction.id);
    const capital = factionCities[0];
    if (!capital) continue;

    const workerId = `unit_${unitCounter++}`;
    units[workerId] = {
      id: workerId,
      name: `${faction.name.slice(0, 2)}第一工作隊`,
      type: 'worker',
      factionId: faction.id,
      col: capital.col,
      row: capital.row,
      ap: 4,
      maxAp: 4,
      strength: 30,
    };

    // Place a scout cavalry on an adjacent passable hex (or second city)
    const secondCity = factionCities[1];
    const scoutTarget = secondCity
      ? { col: secondCity.col, row: secondCity.row }
      : getNeighbors(capital.col, capital.row, MAP_COLS, MAP_ROWS).find((n) => {
          const nt = tiles[hexKey(n.col, n.row)];
          return nt && nt.terrain !== 'ocean' && nt.terrain !== 'mountain';
        }) ?? { col: capital.col, row: capital.row };

    const scoutId = `unit_${unitCounter++}`;
    units[scoutId] = {
      id: scoutId,
      name: `${faction.name.slice(0, 2)}巡邏騎兵`,
      type: 'scout',
      factionId: faction.id,
      col: scoutTarget.col,
      row: scoutTarget.row,
      ap: 6,
      maxAp: 6,
      strength: 100,
    };
  }

  return { tiles, factions, cities, generals, units };
}
