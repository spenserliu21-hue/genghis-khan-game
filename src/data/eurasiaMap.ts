import type {
  Caravan,
  City,
  CultureId,
  Faction,
  General,
  HexTile,
  RegionTag,
  SpecialtyId,
  TerrainType,
  Treasure,
  Unit,
} from '../types/game';
import { isLoyaltyExempt } from '../types/game';
import { getNeighbors, hexDistance, hexKey, parseHexKey } from '../utils/hex';
import { RULER_PORTRAITS } from './assets';
import { CULTURES } from './cultures';
import {
  BAKED_COLS,
  BAKED_ROWS,
  BAKED_TERRAIN_ROWS,
  decodeBakedElevation,
} from './eurasiaBakedData';
import { HISTORICAL_GENERALS_400 } from './generals400';
import { resolveRegionalSpecialty, SPECIALTIES } from './trade';
import { TREASURE_SEEDS } from './treasures';

export const MAP_COLS = BAKED_COLS;
export const MAP_ROWS = BAKED_ROWS;

const TERRAIN_CODE_MAP: Record<string, TerrainType> = {
  o: 'ocean',
  p: 'plains',
  s: 'steppe',
  f: 'forest',
  d: 'desert',
  h: 'hills',
  m: 'mountain',
  t: 'tundra',
};

function hashNoise(col: number, row: number): number {
  let n = col * 374761393 + row * 668265263;
  n = (n ^ (n >> 13)) * 1274126177;
  return ((n ^ (n >> 16)) >>> 0) / 4294967295;
}

/**
 * Exact baked elevation in [-1.0, +1.0] sampled from public/assets/maps/eurasia_style_a.jpg.
 * Ocean values map to [-1.0, -0.15]; land rises from [0.02, +1.0] across plains, hills, and snow peaks.
 */
export function getElevationAt(col: number, row: number, terrain?: TerrainType): number {
  const c = Math.max(0, Math.min(MAP_COLS - 1, Math.round(col)));
  const r = Math.max(0, Math.min(MAP_ROWS - 1, Math.round(row)));
  const arr = decodeBakedElevation();
  const raw = arr[r * MAP_COLS + c] ?? 80;

  if (terrain === 'ocean' || raw <= 52) {
    return Math.max(-1.0, Math.min(-0.14, -1.0 + (raw / 52) * 0.86));
  }
  return Math.max(0.02, Math.min(1.0, (raw - 56) / 199));
}

/**
 * Reads exact baked 240x100 terrain classification aligned pixel-for-pixel to
 * public/assets/maps/eurasia_style_{a,b,c,d}.jpg, with minor pass carving to guarantee
 * continuous overland caravan corridors across Eurasia.
 */
function generateEurasiaTerrain(cols: number, rows: number): Record<string, TerrainType> {
  const terrains: Record<string, TerrainType> = {};

  for (let row = 0; row < rows; row++) {
    const rowStr = BAKED_TERRAIN_ROWS[row] ?? '';
    for (let col = 0; col < cols; col++) {
      const code = rowStr[col] ?? 'o';
      terrains[hexKey(col, row)] = TERRAIN_CODE_MAP[code] ?? 'ocean';
    }
  }

  // Ensure narrow historic strategic passes remain navigable for caravans & armies
  const carvePass = (col0: number, row0: number, col1: number, row1: number, t: TerrainType = 'hills') => {
    const steps = Math.max(Math.abs(col1 - col0), Math.abs(row1 - row0), 1);
    for (let i = 0; i <= steps; i++) {
      const c = Math.round(col0 + ((col1 - col0) * i) / steps);
      const r = Math.round(row0 + ((row1 - row0) * i) / steps);
      const key = hexKey(c, r);
      if (terrains[key] === 'mountain' || terrains[key] === 'ocean') {
        terrains[key] = t;
      }
    }
  };

  // Bosphorus bridge between Europe and Anatolia
  carvePass(64, 53, 67, 55, 'plains');
  // Alps Brenner pass (Venice <-> Central Europe)
  carvePass(42, 46, 44, 42, 'hills');
  // Caucasus Darial pass
  carvePass(88, 50, 91, 56, 'hills');
  // Pamir / Tianshan Silk Road pass (Samarkand <-> Dunhuang)
  carvePass(118, 52, 134, 51, 'steppe');
  carvePass(134, 51, 165, 54, 'desert');
  // Hexi Corridor (Dunhuang <-> Xingqing <-> Taiyuan)
  carvePass(165, 54, 177, 56, 'steppe');
  carvePass(177, 56, 185, 57, 'hills');
  // Sichuan / Qinling / Yangtze south corridor (Chengdu <-> Xiangyang)
  carvePass(177, 69, 185, 69, 'hills');
  // Khyber Pass (Samarkand <-> Lahore)
  carvePass(120, 52, 129, 69, 'hills');

  return terrains;
}

export interface FactionSeed {
  id: string;
  name: string;
  rulerName: string;
  culture: CultureId;
  regionTag: RegionTag;
  color: string;
  accentColor: string;
  gold: number;
  food: number;
  description: string;
  /** 開局優勢（顯示於標題畫面勢力卡；僅新勢力標註，舊勢力優勢寫於規格書） */
  advantage?: string;
}

export const FACTION_SEEDS: FactionSeed[] = [
  {
    id: 'mongol',
    name: '蒙古帝國',
    rulerName: '鐵木真',
    culture: 'mongol',
    regionTag: 'mongol',
    color: '#c98a2c',
    accentColor: '#f3d18a',
    gold: 1050,
    food: 1300,
    description: '1206 年鐵木真於斡難河畔統一各部稱成吉思汗，雄踞草原，蓄勢席捲歐亞。',
  },
  {
    id: 'jin',
    name: '大金帝國',
    rulerName: '完顏璟',
    culture: 'north_chinese',
    regionTag: 'chinese',
    color: '#8f4785',
    accentColor: '#e4b7de',
    gold: 1200,
    food: 1500,
    description: '統治華北與中原的強大王朝，兼具女真騎兵底蘊與中原雄厚財賦。',
  },
  {
    id: 'song',
    name: '南宋',
    rulerName: '趙擴',
    culture: 'south_chinese',
    regionTag: 'chinese',
    color: '#b83b2e',
    accentColor: '#f5b3aa',
    gold: 1450,
    food: 1750,
    description: '坐擁江南富庶農商之地，人口稠密、商業與學術冠絕東方，但需強化邊防。',
  },
  {
    id: 'xia',
    name: '西夏',
    rulerName: '李安全',
    culture: 'north_chinese',
    regionTag: 'chinese',
    color: '#5f7e43',
    accentColor: '#c4dea8',
    gold: 1000,
    food: 1150,
    description: '扼守河西走廊與絲路咽喉，東西商旅必經之地，戰略地位極為關鍵。',
  },
  {
    id: 'kamakura',
    name: '鎌倉幕府',
    rulerName: '源實朝',
    culture: 'japanese',
    regionTag: 'japanese',
    color: '#c74b68',
    accentColor: '#f7b6c6',
    gold: 1100,
    food: 1300,
    description: '雄踞東瀛群島的武家政權，坐擁精銳鎌倉武士與太刀漆器名產，可經海路經略朝鮮與大陸。',
  },
  {
    id: 'goryeo',
    name: '高麗王朝',
    rulerName: '高麗高宗',
    culture: 'korean',
    regionTag: 'korean',
    color: '#2d8c9e',
    accentColor: '#a6e5f0',
    gold: 1000,
    food: 1200,
    description: '扼守東北亞海陸要衝的半島王國，以高麗青瓷與百年野山蔘聞名於世。',
  },
  {
    id: 'delhi',
    name: '德里蘇丹國',
    rulerName: '庫特布·丁·艾巴克',
    culture: 'indian',
    regionTag: 'indian',
    color: '#d97324',
    accentColor: '#ffd29e',
    gold: 1350,
    food: 1550,
    description: '統一北印恆河與印度河流域的強權，坐擁重裝戰象、香料寶石與光之山鑽石。',
  },
  {
    id: 'khwarazm',
    name: '花剌子模',
    rulerName: '摩訶末',
    culture: 'islamic',
    regionTag: 'islamic',
    color: '#1d7a63',
    accentColor: '#98e2cd',
    gold: 1400,
    food: 1350,
    description: '掌控中亞與兩河流域的伊斯蘭大帝國，商貿繁盛、學府林立、都市富裕。',
  },
  {
    id: 'europe',
    name: '西歐聯邦',
    rulerName: '腓力二世',
    culture: 'west_european',
    regionTag: 'west_europe',
    color: '#345e8e',
    accentColor: '#a8ccf5',
    gold: 1350,
    food: 1400,
    description: '以巴黎、威尼斯與羅馬為核心的西方王國與城邦聯盟，重裝騎士與地中海航貿冠絕西方。',
  },
  {
    id: 'east_europe',
    name: '東歐勢力',
    rulerName: '姆斯季斯拉夫',
    culture: 'east_european',
    regionTag: 'east_europe',
    color: '#596db5',
    accentColor: '#c3cef7',
    gold: 1150,
    food: 1300,
    description: '橫跨基輔羅斯與君士坦丁堡的東歐強權，坐擁千年紫都城牆與北方寒地雄師。',
  },
  {
    id: 'southeast',
    name: '東南亞聯盟',
    rulerName: '李朝高宗',
    culture: 'southeast',
    regionTag: 'southeast_asia',
    color: '#8fae3e',
    accentColor: '#dcefae',
    gold: 1000,
    food: 1250,
    description:
      '紅河三角洲與湄公河流域諸國的聯盟：大越李朝坐鎮昇龍，吳哥高棉扼守中南半島，象兵與水軍縱橫江河叢林。',
    advantage: '水戰／叢林：水域與森林地形作戰與行軍優勢，吳哥城防堅固。',
  },
  {
    id: 'frontier',
    name: '邊疆聯盟',
    rulerName: '塔瑪爾女王',
    culture: 'east_european',
    regionTag: 'frontier',
    color: '#7a5ea8',
    accentColor: '#d5c8f0',
    gold: 1000,
    food: 1200,
    description:
      '從伏爾加草原到高加索山地的邊疆諸邦聯盟：欽察汗國控扼草原商路，喬治亞女王坐鎮提比里斯，山地重騎與草原奔襲並立。',
    advantage: '草原騎兵／山地：草原奔襲與山地防禦優勢，薩萊牧畜豐饒。',
  },
  {
    id: 'north_europe',
    name: '北歐聯盟',
    rulerName: '亨利三世',
    culture: 'north_european',
    regionTag: 'north_europe',
    color: '#5b7fa6',
    accentColor: '#c3d5e8',
    gold: 950,
    food: 1100,
    description:
      '北海與波羅的海沿岸諸國的聯盟：英格蘭國王亨利三世坐鎮倫敦，丹麥、挪威、瑞典諸王共治北方，長船艦隊與重裝步兵縱橫北海。',
    advantage: '航海／重步兵：沿海與水域作戰優勢，長船艦隊航速提升，重裝步兵善戰。',
  },
  {
    id: 'almohad',
    name: '穆瓦希德王朝',
    rulerName: '穆罕默德·納賽爾',
    culture: 'islamic',
    regionTag: 'north_africa',
    color: '#8c1f28',
    accentColor: '#f0a8a8',
    gold: 1300,
    food: 1400,
    description:
      '統治摩洛哥、阿爾及利亞、突尼斯與安達盧斯的北非大帝國，哈里發穆罕默德·納賽爾坐鎮馬拉喀什，極盛一時，然繼承內戰與外敵環伺已埋下衰敗之種。',
    advantage: '撒哈拉商隊／重步兵：商隊收益提升，馬斯穆達重步兵善戰。',
  },
  {
    id: 'mali',
    name: '馬里帝國',
    rulerName: '松迪亞塔·凱塔',
    culture: 'west_african',
    regionTag: 'west_africa',
    color: '#2f6b3a',
    accentColor: '#a8d8a8',
    gold: 900,
    food: 1100,
    description:
      '尼日河畔的新興曼登王國，松迪亞塔·凱塔坐鎮尼亞尼，金鹽貿易貫通撒哈拉；然索索霸主索馬奧羅尾大不掉，叛亂一觸即發。',
    advantage: '金鹽貿易：金礦與鹽貿易收入提升；griot 史詩提升穩定。',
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
  specialtyId: SpecialtyId;
}

export const CITY_SEEDS: CitySeed[] = [
  // Mongol Empire (Mongolian Steppe)
  {
    id: 'karakorum',
    name: '哈拉和林',
    col: 172,
    row: 44,
    factionId: 'mongol',
    culture: 'mongol',
    scale: 5,
    population: 1200000,
    agriculture: 28,
    pastoral: 84,
    commerce: 46,
    defense: 55,
    specialtyId: 'warhorses',
  },
  {
    id: 'kerulen',
    name: '克魯倫',
    col: 183,
    row: 45,
    factionId: 'mongol',
    culture: 'mongol',
    scale: 5,
    population: 1000000,
    agriculture: 24,
    pastoral: 80,
    commerce: 36,
    defense: 48,
    specialtyId: 'steppe_dairy',
  },

  // Jin Dynasty (North China)
  {
    id: 'zhongdu',
    name: '中都',
    col: 190,
    row: 55,
    factionId: 'jin',
    culture: 'north_chinese',
    scale: 3,
    population: 620000,
    agriculture: 70,
    pastoral: 50,
    commerce: 68,
    defense: 75,
    specialtyId: 'iron_weapons',
  },
  {
    id: 'taiyuan',
    name: '太原',
    col: 185,
    row: 57,
    factionId: 'jin',
    culture: 'north_chinese',
    scale: 2,
    population: 320000,
    agriculture: 64,
    pastoral: 46,
    commerce: 60,
    defense: 78,
    specialtyId: 'fen_liquor_iron',
  },
  {
    id: 'bianjing',
    name: '汴京',
    col: 188,
    row: 61,
    factionId: 'jin',
    culture: 'north_chinese',
    scale: 4,
    population: 780000,
    agriculture: 78,
    pastoral: 36,
    commerce: 72,
    defense: 68,
    specialtyId: 'central_brocade',
  },

  // Southern Song (Central & South China)
  {
    id: 'chengdu',
    name: '成都',
    col: 177,
    row: 69,
    factionId: 'song',
    culture: 'south_chinese',
    scale: 2,
    population: 480000,
    agriculture: 80,
    pastoral: 30,
    commerce: 66,
    defense: 72,
    specialtyId: 'shu_tea',
  },
  {
    id: 'xiangyang',
    name: '襄陽',
    col: 185,
    row: 69,
    factionId: 'song',
    culture: 'south_chinese',
    scale: 2,
    population: 380000,
    agriculture: 72,
    pastoral: 28,
    commerce: 62,
    defense: 82,
    specialtyId: 'grain_herbs',
  },
  {
    id: 'linan',
    name: '臨安',
    col: 196,
    row: 68,
    factionId: 'song',
    culture: 'south_chinese',
    scale: 5,
    population: 1050000,
    agriculture: 85,
    pastoral: 24,
    commerce: 88,
    defense: 70,
    specialtyId: 'silk_porcelain',
  },

  // Western Xia (Hexi Corridor)
  {
    id: 'xingqing',
    name: '興慶',
    col: 177,
    row: 56,
    factionId: 'xia',
    culture: 'north_chinese',
    scale: 1,
    population: 195000,
    agriculture: 55,
    pastoral: 64,
    commerce: 58,
    defense: 68,
    specialtyId: 'salt_cashmere',
  },
  {
    id: 'dunhuang',
    name: '敦煌',
    col: 165,
    row: 54,
    factionId: 'xia',
    culture: 'north_chinese',
    scale: 1,
    population: 140000,
    agriculture: 38,
    pastoral: 52,
    commerce: 76,
    defense: 58,
    specialtyId: 'jade_scrolls',
  },

  // Khwarazmian Empire (Central Asia & Middle East)
  {
    id: 'samarkand',
    name: '撒馬爾罕',
    col: 120,
    row: 52,
    factionId: 'khwarazm',
    culture: 'islamic',
    scale: 2,
    population: 480000,
    agriculture: 58,
    pastoral: 56,
    commerce: 86,
    defense: 72,
    specialtyId: 'samarkand_paper',
  },
  {
    id: 'bukhara',
    name: '布哈拉',
    col: 114,
    row: 53,
    factionId: 'khwarazm',
    culture: 'islamic',
    scale: 2,
    population: 310000,
    agriculture: 52,
    pastoral: 50,
    commerce: 80,
    defense: 64,
    specialtyId: 'carpets_books',
  },
  {
    id: 'baghdad',
    name: '巴格達',
    col: 88,
    row: 63,
    factionId: 'khwarazm',
    culture: 'islamic',
    scale: 4,
    population: 750000,
    agriculture: 64,
    pastoral: 46,
    commerce: 84,
    defense: 70,
    specialtyId: 'damascus_steel',
  },
  {
    id: 'cairo',
    name: '開羅',
    col: 72,
    row: 71,
    factionId: 'khwarazm',
    culture: 'egyptian',
    scale: 3,
    population: 650000,
    agriculture: 68,
    pastoral: 40,
    commerce: 78,
    defense: 66,
    specialtyId: 'nile_linen',
  },

  // Europe & Eastern Europe
  {
    id: 'paris',
    name: '巴黎',
    col: 28,
    row: 45,
    factionId: 'europe',
    culture: 'west_european',
    scale: 2,
    population: 330000,
    agriculture: 72,
    pastoral: 48,
    commerce: 74,
    defense: 76,
    specialtyId: 'wine_wool',
  },
  {
    id: 'venice',
    name: '威尼斯',
    col: 45,
    row: 48,
    factionId: 'europe',
    culture: 'west_european',
    scale: 2,
    population: 255000,
    agriculture: 52,
    pastoral: 36,
    commerce: 86,
    defense: 72,
    specialtyId: 'venetian_glass',
  },
  {
    id: 'rome',
    name: '羅馬',
    col: 46,
    row: 53,
    factionId: 'europe',
    culture: 'west_european',
    scale: 1,
    population: 240000,
    agriculture: 60,
    pastoral: 42,
    commerce: 70,
    defense: 74,
    specialtyId: 'marble_relics',
  },
  // Eastern Europe (Split from Western Europe in Phase 3A)
  {
    id: 'constantinople',
    name: '君士坦丁堡',
    col: 65,
    row: 54,
    factionId: 'east_europe',
    culture: 'byzantine',
    scale: 3,
    population: 680000,
    agriculture: 60,
    pastoral: 44,
    commerce: 82,
    defense: 86,
    specialtyId: 'imperial_purple',
  },
  {
    id: 'kiev',
    name: '基輔',
    col: 68,
    row: 39,
    factionId: 'east_europe',
    culture: 'east_european',
    scale: 1,
    population: 220000,
    agriculture: 64,
    pastoral: 54,
    commerce: 66,
    defense: 68,
    specialtyId: 'amber_honey',
  },

  // North Europe Alliance (London, Copenhagen, Stockholm, Bergen)
  // Coordinates verified against the baked terrain: London (14,40) and
  // Copenhagen (30,30) as first drafted were ocean, so both moved to the
  // nearest land hex (14,39) plains and (35,28) plains; Stockholm (38,24)
  // hills and Bergen (22,30) hills were land as drafted. Gyeongju (207,61)
  // was ocean, moved to (204,62) plains; Pyongyang (200,55) forest as drafted.
  {
    id: 'london',
    name: '倫敦',
    col: 25,
    row: 39,
    factionId: 'north_europe',
    culture: 'north_european',
    scale: 2,
    population: 340000,
    agriculture: 68,
    pastoral: 46,
    commerce: 80,
    defense: 76,
    specialtyId: 'european_wool',
  },
  {
    id: 'copenhagen',
    name: '哥本哈根',
    col: 40,
    row: 33,
    factionId: 'north_europe',
    culture: 'north_european',
    scale: 1,
    population: 240000,
    agriculture: 62,
    pastoral: 44,
    commerce: 76,
    defense: 72,
    specialtyId: 'amber_honey',
  },
  {
    id: 'stockholm',
    name: '斯德哥爾摩',
    col: 47,
    row: 25,
    factionId: 'north_europe',
    culture: 'north_european',
    scale: 1,
    population: 220000,
    agriculture: 58,
    pastoral: 52,
    commerce: 70,
    defense: 74,
    specialtyId: 'furs_dairy',
  },
  {
    id: 'bergen',
    name: '卑爾根',
    col: 36,
    row: 26,
    factionId: 'north_europe',
    culture: 'north_european',
    scale: 1,
    population: 210000,
    agriculture: 56,
    pastoral: 50,
    commerce: 78,
    defense: 70,
    specialtyId: 'norwegian_cod',
  },

  // Kamakura Shogunate (Japan)
  {
    id: 'kamakura',
    name: '鎌倉',
    col: 221,
    row: 61,
    factionId: 'kamakura',
    culture: 'japanese',
    scale: 1,
    population: 240000,
    agriculture: 62,
    pastoral: 34,
    commerce: 68,
    defense: 76,
    specialtyId: 'japanese_katana',
  },
  {
    id: 'kyoto',
    name: '京都',
    col: 215,
    row: 62,
    factionId: 'kamakura',
    culture: 'japanese',
    scale: 2,
    population: 330000,
    agriculture: 68,
    pastoral: 28,
    commerce: 78,
    defense: 70,
    specialtyId: 'japanese_lacquer',
  },

  // Goryeo Dynasty (Korea)
  {
    id: 'kaesong',
    name: '開城',
    col: 204,
    row: 58,
    factionId: 'goryeo',
    culture: 'korean',
    scale: 2,
    population: 250000,
    agriculture: 70,
    pastoral: 38,
    commerce: 72,
    defense: 74,
    specialtyId: 'korean_ginseng',
  },
  {
    id: 'pyongyang',
    name: '平壤',
    col: 202,
    row: 56,
    factionId: 'goryeo',
    culture: 'korean',
    scale: 1,
    population: 230000,
    agriculture: 68,
    pastoral: 36,
    commerce: 66,
    defense: 76,
    specialtyId: 'korean_ginseng',
  },
  {
    id: 'gyeongju',
    name: '慶州',
    col: 206,
    row: 61,
    factionId: 'goryeo',
    culture: 'korean',
    scale: 1,
    population: 200000,
    agriculture: 66,
    pastoral: 34,
    commerce: 64,
    defense: 72,
    specialtyId: 'korean_celadon',
  },

  // Delhi Sultanate (India)
  {
    id: 'delhi',
    name: '德里',
    col: 138,
    row: 71,
    factionId: 'delhi',
    culture: 'indian',
    scale: 3,
    population: 600000,
    agriculture: 76,
    pastoral: 48,
    commerce: 80,
    defense: 78,
    specialtyId: 'indian_spices_gems',
  },
  {
    id: 'lahore',
    name: '拉合爾',
    col: 129,
    row: 69,
    factionId: 'delhi',
    culture: 'indian',
    scale: 2,
    population: 260000,
    agriculture: 68,
    pastoral: 54,
    commerce: 74,
    defense: 70,
    specialtyId: 'indian_gems',
  },

  // Southeast Asia Alliance (Thang Long & Angkor)
  {
    id: 'thanglong',
    name: '昇龍',
    col: 175,
    row: 79,
    factionId: 'southeast',
    culture: 'southeast',
    scale: 2,
    population: 260000,
    agriculture: 78,
    pastoral: 30,
    commerce: 72,
    defense: 70,
    specialtyId: 'southeast_agarwood',
  },
  {
    id: 'angkor',
    name: '吳哥',
    col: 173,
    row: 85,
    factionId: 'southeast',
    culture: 'southeast',
    scale: 2,
    population: 340000,
    agriculture: 70,
    pastoral: 28,
    commerce: 68,
    defense: 80,
    specialtyId: 'southeast_ivory',
  },

  // Frontier Alliance (Sarai & Tbilisi)
  {
    id: 'sarai',
    name: '薩萊',
    col: 90,
    row: 42,
    factionId: 'frontier',
    culture: 'mongol',
    scale: 1,
    population: 220000,
    agriculture: 45,
    pastoral: 82,
    commerce: 70,
    defense: 66,
    specialtyId: 'siberian_sable',
  },
  {
    id: 'tbilisi',
    name: '提比里斯',
    col: 90,
    row: 52,
    factionId: 'frontier',
    culture: 'east_european',
    scale: 1,
    population: 230000,
    agriculture: 62,
    pastoral: 48,
    commerce: 72,
    defense: 78,
    specialtyId: 'caucasian_wine',
  },

  // Almohad Caliphate (Morocco / Algeria / Tunisia)
  // Coordinates verified against the baked terrain (v2 design §5); Marrakech
  // draft (13,69) was desert, moved 2 east to hills (15,69). Final check
  // against the style-A base image is in the v10 verification step.
  {
    id: 'marrakech',
    name: '馬拉喀什',
    col: 15,
    row: 69,
    factionId: 'almohad',
    culture: 'islamic',
    scale: 4,
    population: 800000,
    agriculture: 55,
    pastoral: 60,
    commerce: 82,
    defense: 72,
    specialtyId: 'atlas_silver',
  },
  {
    id: 'fez',
    name: '非斯',
    col: 17,
    row: 65,
    factionId: 'almohad',
    culture: 'islamic',
    scale: 3,
    population: 500000,
    agriculture: 62,
    pastoral: 45,
    commerce: 78,
    defense: 68,
    specialtyId: 'moroccan_leather',
  },
  {
    id: 'algiers',
    name: '阿爾及爾',
    col: 30,
    row: 61,
    factionId: 'almohad',
    culture: 'islamic',
    scale: 2,
    population: 250000,
    agriculture: 58,
    pastoral: 40,
    commerce: 70,
    defense: 66,
    specialtyId: 'iberian_olive_silver',
  },
  {
    id: 'tunis',
    name: '突尼斯',
    col: 39,
    row: 60,
    factionId: 'almohad',
    culture: 'islamic',
    scale: 3,
    population: 500000,
    agriculture: 66,
    pastoral: 42,
    commerce: 80,
    defense: 70,
    specialtyId: 'spices_cotton',
  },

  // Mali Empire (Niger River valley)
  {
    id: 'niani',
    name: '尼亞尼',
    col: 11,
    row: 93,
    factionId: 'mali',
    culture: 'west_african',
    scale: 2,
    population: 300000,
    agriculture: 70,
    pastoral: 65,
    commerce: 72,
    defense: 62,
    specialtyId: 'west_african_gold',
  },
  {
    id: 'kangaba',
    name: '康加巴',
    col: 13,
    row: 94,
    factionId: 'mali',
    culture: 'west_african',
    scale: 1,
    population: 150000,
    agriculture: 68,
    pastoral: 60,
    commerce: 60,
    defense: 60,
    specialtyId: 'grain_herbs',
  },
  {
    id: 'djenne',
    name: '傑內',
    col: 18,
    row: 92,
    factionId: 'mali',
    culture: 'west_african',
    scale: 2,
    population: 250000,
    agriculture: 72,
    pastoral: 50,
    commerce: 78,
    defense: 58,
    specialtyId: 'niger_salt',
  },
  {
    id: 'gao',
    name: '加奧',
    col: 25,
    row: 87,
    factionId: 'mali',
    culture: 'west_african',
    scale: 1,
    population: 200000,
    agriculture: 60,
    pastoral: 45,
    commerce: 82,
    defense: 60,
    specialtyId: 'west_african_kola',
  },
];

export const GENERAL_SEEDS: General[] = HISTORICAL_GENERALS_400;

const STARTER_ROAD_LINKS: Array<[string, string]> = [
  ['karakorum', 'kerulen'],
  ['zhongdu', 'taiyuan'],
  ['taiyuan', 'bianjing'],
  ['linan', 'xiangyang'],
  ['xiangyang', 'chengdu'],
  ['xingqing', 'dunhuang'],
  ['samarkand', 'bukhara'],
  ['paris', 'venice'],
  ['venice', 'rome'],
  ['kiev', 'constantinople'],
  ['kamakura', 'kyoto'],
  ['lahore', 'delhi'],
  ['thanglong', 'angkor'],
  ['sarai', 'tbilisi'],
  // Almohad: Marrakech–Fez–Algiers–Tunis along the North African coast;
  // Mali: Niani–Kangaba–Djenné–Gao along the Niger. The Sahara corridor
  // between the two blocs (Fez/Algiers <-> Gao) is desert caravan terrain,
  // crossed by armies and caravans without a starter road.
  ['marrakech', 'fez'],
  ['fez', 'algiers'],
  ['algiers', 'tunis'],
  ['niani', 'kangaba'],
  ['kangaba', 'djenne'],
  ['djenne', 'gao'],
  // London–Copenhagen has no overland route (English Channel / North Sea
  // separate Britain from the mainland, and Bergen sits on a detached
  // Norwegian coastal landmass), so only the land-reachable pair is linked:
  // Copenhagen–Stockholm. London and Bergen are reached by sea (warship).
  ['copenhagen', 'stockholm'],
];

function connectStarterRoad(
  tiles: Record<string, HexTile>,
  from: { col: number; row: number },
  to: { col: number; row: number },
  cols: number,
  rows: number
) {
  const startKey = hexKey(from.col, from.row);
  const endKey = hexKey(to.col, to.row);
  const parent = new Map<string, string | null>([[startKey, null]]);
  const queue: string[] = [startKey];

  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (cur === endKey) break;
    const { col, row } = parseHexKey(cur);
    const neighbors = getNeighbors(col, row, cols, rows);
    neighbors.sort((a, b) => hexDistance(a, to) - hexDistance(b, to));
    for (const n of neighbors) {
      const nk = hexKey(n.col, n.row);
      if (parent.has(nk)) continue;
      const nt = tiles[nk];
      if (!nt || nt.terrain === 'ocean' || nt.terrain === 'mountain') continue;
      parent.set(nk, cur);
      queue.push(nk);
    }
  }

  if (!parent.has(endKey)) return;
  let cursor: string | null = endKey;
  while (cursor) {
    const tile = tiles[cursor];
    if (tile) tile.hasRoad = true;
    cursor = parent.get(cursor) ?? null;
  }
}

export interface RiverDef {
  id: string;
  name: string;
  points: Array<{ col: number; row: number }>;
}

export const EURASIA_RIVERS: RiverDef[] = [
  {
    id: 'yellow_river',
    name: '黃河',
    points: [
      { col: 170, row: 59 },
      { col: 177, row: 56 },
      { col: 180, row: 53 },
      { col: 184, row: 56 },
      { col: 184, row: 60 },
      { col: 188, row: 61 },
      { col: 194, row: 58 },
    ],
  },
  {
    id: 'yangtze',
    name: '長江',
    points: [
      { col: 174, row: 69 },
      { col: 178, row: 67 },
      { col: 182, row: 68 },
      { col: 187, row: 68 },
      { col: 192, row: 65 },
      { col: 196, row: 66 },
    ],
  },
  {
    id: 'onon_kerulen',
    name: '斡難－克魯倫河',
    points: [
      { col: 168, row: 44 },
      { col: 172, row: 44 },
      { col: 178, row: 45 },
      { col: 183, row: 45 },
      { col: 188, row: 44 },
    ],
  },
  {
    id: 'tigris_euphrates',
    name: '兩河流域',
    points: [
      { col: 82, row: 55 },
      { col: 87, row: 59 },
      { col: 90, row: 62 },
      { col: 96, row: 67 },
    ],
  },
  {
    id: 'nile',
    name: '尼羅河',
    points: [
      { col: 69, row: 85 },
      { col: 69, row: 78 },
      { col: 69, row: 71 },
      { col: 69, row: 66 },
    ],
  },
  {
    id: 'danube',
    name: '多瑙河',
    points: [
      { col: 42, row: 44 },
      { col: 50, row: 46 },
      { col: 58, row: 49 },
      { col: 66, row: 50 },
    ],
  },
  {
    id: 'dnieper',
    name: '第聶伯河',
    points: [
      { col: 67, row: 31 },
      { col: 68, row: 39 },
      { col: 72, row: 45 },
      { col: 75, row: 49 },
    ],
  },
  {
    id: 'volga',
    name: '伏爾加河',
    points: [
      { col: 90, row: 28 },
      { col: 94, row: 36 },
      { col: 98, row: 44 },
    ],
  },
  {
    id: 'amu_darya',
    name: '阿姆河',
    points: [
      { col: 125, row: 55 },
      { col: 118, row: 53 },
      { col: 112, row: 50 },
      { col: 109, row: 45 },
    ],
  },
  {
    id: 'indus',
    name: '印度河',
    points: [
      { col: 125, row: 61 },
      { col: 122, row: 66 },
      { col: 120, row: 71 },
    ],
  },
  {
    id: 'ganges',
    name: '恆河',
    points: [
      { col: 130, row: 66 },
      { col: 138, row: 69 },
      { col: 146, row: 71 },
      { col: 152, row: 73 },
    ],
  },
];

export function buildEurasiaWorld(playerFactionId: string): {
  tiles: Record<string, HexTile>;
  factions: Record<string, Faction>;
  cities: Record<string, City>;
  generals: Record<string, General>;
  treasures: Record<string, Treasure>;
  units: Record<string, Unit>;
  caravans: Record<string, Caravan>;
} {
  const terrainMap = generateEurasiaTerrain(MAP_COLS, MAP_ROWS);
  const tiles: Record<string, HexTile> = {};

  for (let row = 0; row < MAP_ROWS; row++) {
    for (let col = 0; col < MAP_COLS; col++) {
      const key = hexKey(col, row);
      tiles[key] = {
        col,
        row,
        terrain: terrainMap[key] ?? 'ocean',
        hasRoad: false,
        improvement: 'none',
        ownerFactionId: null,
        cityId: null,
        hasRiver: false,
      };
    }
  }

  // Mark tiles along Eurasian major river courses
  for (const river of EURASIA_RIVERS) {
    for (let i = 0; i < river.points.length - 1; i++) {
      const a = river.points[i];
      const b = river.points[i + 1];
      const steps = Math.max(Math.abs(b.col - a.col), Math.abs(b.row - a.row), 1) * 2;
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const c = Math.round(a.col + (b.col - a.col) * t);
        const r = Math.round(a.row + (b.row - a.row) * t);
        const tile = tiles[hexKey(c, r)];
        if (tile && tile.terrain !== 'ocean' && tile.terrain !== 'mountain') {
          tile.hasRiver = true;
        }
      }
    }
  }

  const factions: Record<string, Faction> = {};
  for (const seed of FACTION_SEEDS) {
    factions[seed.id] = {
      ...seed,
      rulerPortraitUrl: RULER_PORTRAITS[seed.id],
      isPlayer: seed.id === playerFactionId,
      // Phase 3C-3：聲望開局預設 50。
      prestige: 50,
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
    const specDef = SPECIALTIES[seed.specialtyId];
    tile.cityId = seed.id;
    tile.hasRoad = true;
    tile.ownerFactionId = seed.factionId;
    tile.specialty = specDef.name;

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
      specialtyId: seed.specialtyId,
      specialty: specDef.name,
      cultureLevels: { ...cultureInfo.baseCultureLevels },
      investedThisTurn: false,
      searchedThisTurn: false,
    };

    // Ensure at least 2 passable neighbors around coastal/mountain-edge cities
    const neighbors = getNeighbors(seed.col, seed.row, MAP_COLS, MAP_ROWS);
    let passableNeighbors = neighbors.filter((n) => {
      const nt = tiles[hexKey(n.col, n.row)];
      return nt && nt.terrain !== 'ocean' && nt.terrain !== 'mountain';
    });
    if (passableNeighbors.length < 2) {
      for (const n of neighbors) {
        const nt = tiles[hexKey(n.col, n.row)];
        if (nt && (nt.terrain === 'ocean' || nt.terrain === 'mountain')) {
          nt.terrain = 'plains';
          passableNeighbors = neighbors.filter((nb) => {
            const nbt = tiles[hexKey(nb.col, nb.row)];
            return nbt && nbt.terrain !== 'ocean' && nbt.terrain !== 'mountain';
          });
          if (passableNeighbors.length >= 2) break;
        }
      }
    }

    // Claim territory around city (radius 3 for scale >= 4, radius 2 otherwise)
    const claimRadius = seed.scale >= 4 ? 3 : 2;
    for (
      let r = Math.max(0, seed.row - claimRadius);
      r <= Math.min(MAP_ROWS - 1, seed.row + claimRadius);
      r++
    ) {
      for (
        let c = Math.max(0, seed.col - claimRadius);
        c <= Math.min(MAP_COLS - 1, seed.col + claimRadius);
        c++
      ) {
        if (hexDistance({ col: seed.col, row: seed.row }, { col: c, row: r }) > claimRadius) {
          continue;
        }
        const nt = tiles[hexKey(c, r)];
        if (nt && nt.terrain !== 'ocean' && nt.terrain !== 'mountain' && !nt.ownerFactionId) {
          nt.ownerFactionId = seed.factionId;
        }
      }
    }

    // Seed 1-2 initial improvements adjacent to city
    let seededPrimary = false;
    let seededSecondary = false;
    for (const n of neighbors) {
      const nt = tiles[hexKey(n.col, n.row)];
      if (!nt || nt.terrain === 'ocean' || nt.terrain === 'mountain') continue;
      if (!nt.cityId && nt.improvement === 'none') {
        if (!seededPrimary) {
          if (
            seed.culture === 'mongol' &&
            (nt.terrain === 'steppe' || nt.terrain === 'plains' || nt.terrain === 'hills')
          ) {
            nt.improvement = 'pasture';
            seededPrimary = true;
          } else if (
            nt.terrain === 'plains' ||
            nt.terrain === 'steppe' ||
            nt.terrain === 'forest'
          ) {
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

  // Seed ~65 well-spaced wild regional specialty resource nodes aligned to the real Eurasia+Japan map
  const seededResources: Array<{ col: number; row: number }> = [];
  const prioritySpots: Array<[number, number]> = [
    [218, 61], // Japan (japanese_lacquer)
    [204, 59], // Korea (korean_ginseng)
    [135, 76], // India (indian_spices_gems)
    [170, 82], // Indochina (southeast_ivory)
    [92, 74],  // Arabia (arabian_frankincense)
    [105, 64], // Persia (persian_turquoise)
    [20, 55],  // Iberia (iberian_olive_silver)
    [45, 22],  // Scandinavia / Baltic (amber_honey)
    [130, 18], // Western Siberia (siberian_sable)
    [175, 18], // Eastern Siberia (siberian_sable)
    [170, 45], // Near Karakorum (wild horses)
    [193, 67], // Near Linan (silk)
    [175, 70], // Near Chengdu (tea)
    [30, 44],  // Near Paris (wine/wool)
    [120, 54], // Within 2 hexes of Samarkand (120, 52) -> resolves to persian_turquoise
  ];

  const tryPlaceResource = (col: number, row: number) => {
    const t = tiles[hexKey(col, row)];
    if (!t || t.terrain === 'ocean' || t.terrain === 'mountain' || t.cityId || t.resourceSpecialtyId) {
      return false;
    }
    const resId = resolveRegionalSpecialty(col, row, t.terrain, MAP_COLS, MAP_ROWS);
    t.resourceSpecialtyId = resId;
    t.specialty = SPECIALTIES[resId].name;
    seededResources.push({ col, row });
    return true;
  };

  for (const [col, row] of prioritySpots) {
    if (!tryPlaceResource(col, row)) {
      const nb = getNeighbors(col, row, MAP_COLS, MAP_ROWS).find((n) => {
        const nt = tiles[hexKey(n.col, n.row)];
        return nt && nt.terrain !== 'ocean' && nt.terrain !== 'mountain' && !nt.cityId;
      });
      if (nb) tryPlaceResource(nb.col, nb.row);
    }
  }

  // Dedicated wild nodes for the 8 split standalone specialties
  const splitSpecialtySpots: Array<[number, number, SpecialtyId]> = [
    [138, 72, 'indian_gems'],
    [88, 70, 'arabian_steed'],
    [174, 86, 'southeast_agarwood'],
    [186, 65, 'jingdezhen_porcelain'],
    [28, 41, 'european_wool'],
    [201, 61, 'korean_celadon'],
    [215, 62, 'japanese_katana'],
    [156, 37, 'steppe_dairy'],
  ];
  for (const [col, row, specId] of splitSpecialtySpots) {
    const placeExplicit = (c: number, r: number) => {
      const t = tiles[hexKey(c, r)];
      if (!t || t.terrain === 'ocean' || t.terrain === 'mountain' || t.cityId || t.resourceSpecialtyId) {
        return false;
      }
      t.resourceSpecialtyId = specId;
      t.specialty = SPECIALTIES[specId].name;
      seededResources.push({ col: c, row: r });
      return true;
    };
    if (!placeExplicit(col, row)) {
      const nb = getNeighbors(col, row, MAP_COLS, MAP_ROWS).find((n) => {
        const nt = tiles[hexKey(n.col, n.row)];
        return nt && nt.terrain !== 'ocean' && nt.terrain !== 'mountain' && !nt.cityId && !nt.resourceSpecialtyId;
      });
      if (nb) placeExplicit(nb.col, nb.row);
    }
  }

  for (let row = 8; row < MAP_ROWS - 12; row += 4) {
    for (let col = 12; col < MAP_COLS - 10; col += 6) {
      if (seededResources.length >= 65) break;
      const noise = hashNoise(col * 3 + 5, row * 7 + 11);
      if (noise < 0.34) continue;
      const tooClose = seededResources.some((p) => hexDistance(p, { col, row }) < 10);
      if (tooClose) continue;
      tryPlaceResource(col, row);
    }
  }

  // Connect intra-faction starter road networks
  for (const [fromId, toId] of STARTER_ROAD_LINKS) {
    const fromCity = cities[fromId];
    const toCity = cities[toId];
    if (fromCity && toCity) {
      connectStarterRoad(tiles, fromCity, toCity, MAP_COLS, MAP_ROWS);
    }
  }

  const generals: Record<string, General> = {};
  for (const g of GENERAL_SEEDS) {
    let cityId = g.cityId;
    let homeCityId = g.homeCityId;
    // 防呆校正：開局現役武將的駐城若不屬於所屬勢力，自動改派回該勢力首座都市。
    if (
      g.status === 'active' &&
      g.factionId &&
      (!cities[cityId] || cities[cityId].factionId !== g.factionId)
    ) {
      const fallbackCity = Object.values(cities).find((c) => c.factionId === g.factionId);
      if (fallbackCity) {
        cityId = fallbackCity.id;
        homeCityId = fallbackCity.id;
      }
    }
    generals[g.id] = {
      ...g,
      cityId,
      homeCityId,
      aptitudes: { ...g.aptitudes },
      traits: [...g.traits],
      treasureIds: [...g.treasureIds],
      // Phase 3C 使用者追加決定：君主／一門忠誠固定 100（名冊表列數值為
      // 建檔參考值，開局即以 100 計；武將數值檔本身不動）。
      loyalty: isLoyaltyExempt(g) ? 100 : g.loyalty,
    };
  }

  const treasures: Record<string, Treasure> = {};
  for (const tr of TREASURE_SEEDS) {
    treasures[tr.id] = {
      ...tr,
      statBonus: { ...tr.statBonus },
    };
    if (tr.ownerGeneralId && generals[tr.ownerGeneralId]) {
      generals[tr.ownerGeneralId].treasureIds.push(tr.id);
    }
  }

  // Create one starting Work Corps at each faction's capital (first city).
  // No combat units at start (Phase 3B-21): every unit on the map must have
  // a leading general, so the opening is workers only, each led.
  // Each starting worker is led by a retainer stationed in the capital
  // (highest politics, non-ruler, active). If the capital truly has no one
  // assignable (Frontier League: no general is stationed at Sarai), fall
  // back to the nearest active non-ruler general of the faction (hex distance
  // to the capital; ties broken by politics, then leadership, then combat,
  // then id) and move that general to the capital as the work corps leader
  // — e.g. Frontier takes 聖薩瓦 from Kyiv to Sarai (nearest, politics 90).
  // If no general can be assigned at all, no opening unit is spawned —
  // never an unled one. The leader counts as busy (see isGeneralBusy).
  const units: Record<string, Unit> = {};
  let unitCounter = 1;
  for (const faction of Object.values(factions)) {
    const factionCities = Object.values(cities).filter((c) => c.factionId === faction.id);
    const capital = factionCities[0];
    if (!capital) continue;

    let workerLeader = Object.values(generals)
      .filter(
        (g) =>
          g.status === 'active' &&
          g.factionId === faction.id &&
          g.cityId === capital.id &&
          !g.isRuler
      )
      .sort((a, b) => b.politics - a.politics)[0];

    if (!workerLeader) {
      const fallback = Object.values(generals)
        .filter((g) => g.status === 'active' && g.factionId === faction.id && !g.isRuler)
        .map((g) => {
          const home = cities[g.cityId];
          return {
            general: g,
            distance: home
              ? hexDistance(
                  { col: capital.col, row: capital.row },
                  { col: home.col, row: home.row }
                )
              : Infinity,
          };
        })
        .sort((a, b) =>
          a.distance !== b.distance
            ? a.distance - b.distance
            : a.general.politics !== b.general.politics
              ? b.general.politics - a.general.politics
              : a.general.leadership !== b.general.leadership
                ? b.general.leadership - a.general.leadership
                : a.general.combat !== b.general.combat
                  ? b.general.combat - a.general.combat
                  : a.general.id.localeCompare(b.general.id)
        )[0]?.general;
      if (fallback) {
        generals[fallback.id] = { ...fallback, cityId: capital.id };
        workerLeader = generals[fallback.id];
      }
    }
    if (!workerLeader) continue;

    const workerId = `unit_${unitCounter++}`;
    units[workerId] = {
      id: workerId,
      name: `${faction.name.slice(0, 2)}第一工作隊`,
      type: 'worker',
      factionId: faction.id,
      generalId: workerLeader.id,
      homeCityId: capital.id,
      col: capital.col,
      row: capital.row,
      ap: 6,
      maxAp: 6,
      strength: 30,
    };
  }

  return { tiles, factions, cities, generals, treasures, units, caravans: {} };
}

export const CUSTOM_START_SPOTS: Array<{
  id: string;
  name: string;
  col: number;
  row: number;
  regionTag: RegionTag;
  culture: CultureId;
  description: string;
}> = [
  { id: 'hanoi', name: '昇龍（河內）', col: 180, row: 77, regionTag: 'southeast_asia', culture: 'southeast', description: '紅河三角洲要衝，連接中華南疆與東南亞。' },
  { id: 'vienna', name: '維也納', col: 48, row: 43, regionTag: 'west_europe', culture: 'west_european', description: '多瑙河中歐樞紐，東西歐貿易交匯之地。' },
  { id: 'bishbalik', name: '別失八里', col: 139, row: 44, regionTag: 'mongol', culture: 'mongol', description: '天山北麓絲路名城，可西窺中亞東連河西。' },
  { id: 'damascus', name: '大馬士革', col: 78, row: 63, regionTag: 'islamic', culture: 'islamic', description: '黎凡特古城，連通兩河、尼羅河與地中海。' },
  { id: 'toledo', name: '托萊多', col: 19, row: 55, regionTag: 'west_europe', culture: 'west_european', description: '伊比利半島名城，盛產銀礦、橄欖與精良鋼刃。' },
  { id: 'sapporo', name: '蝦夷（札幌）', col: 223, row: 52, regionTag: 'japanese', culture: 'japanese', description: '北方海島據點，遠離戰火適合穩步興起。' },
];
