import type {
  Caravan,
  City,
  CultureId,
  Faction,
  General,
  HexTile,
  SpecialtyId,
  TerrainType,
  Unit,
} from '../types/game';
import { getNeighbors, hexDistance, hexKey, parseHexKey } from '../utils/hex';
import { CULTURES } from './cultures';
import {
  BAKED_COLS,
  BAKED_ROWS,
  BAKED_TERRAIN_ROWS,
  decodeBakedElevation,
} from './eurasiaBakedData';
import { resolveRegionalSpecialty, SPECIALTIES } from './trade';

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
  carvePass(118, 52, 134, 50, 'steppe');
  carvePass(134, 50, 152, 48, 'desert');
  // Hexi Corridor (Dunhuang <-> Xingqing <-> Taiyuan)
  carvePass(152, 48, 171, 47, 'steppe');
  carvePass(171, 47, 184, 49, 'hills');
  // Sichuan / Qinling corridor (Chengdu <-> Xiangyang)
  carvePass(176, 61, 186, 60, 'hills');

  return terrains;
}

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
    gold: 1050,
    food: 1300,
    description: '1206 年鐵木真於斡難河畔統一各部稱成吉思汗，雄踞草原，蓄勢席捲歐亞。',
  },
  {
    id: 'jin',
    name: '大金帝國',
    rulerName: '完顏璟',
    culture: 'chinese',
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
    culture: 'chinese',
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
    culture: 'chinese',
    color: '#5f7e43',
    accentColor: '#c4dea8',
    gold: 900,
    food: 1050,
    description: '扼守河西走廊與絲路咽喉，東西商旅必經之地，戰略地位極為關鍵。',
  },
  {
    id: 'khwarazm',
    name: '花剌子模',
    rulerName: '摩訶末',
    culture: 'islamic',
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
    culture: 'european',
    color: '#345e8e',
    accentColor: '#a8ccf5',
    gold: 1350,
    food: 1400,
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
  specialtyId: SpecialtyId;
}

export const CITY_SEEDS: CitySeed[] = [
  // Mongol Empire (Mongolian Steppe)
  {
    id: 'karakorum',
    name: '哈拉和林',
    col: 166,
    row: 36,
    factionId: 'mongol',
    culture: 'mongol',
    scale: 3,
    population: 18500,
    agriculture: 28,
    pastoral: 84,
    commerce: 46,
    defense: 55,
    specialtyId: 'warhorses',
  },
  {
    id: 'kerulen',
    name: '克魯倫',
    col: 180,
    row: 35,
    factionId: 'mongol',
    culture: 'mongol',
    scale: 2,
    population: 13000,
    agriculture: 24,
    pastoral: 80,
    commerce: 36,
    defense: 48,
    specialtyId: 'furs_dairy',
  },

  // Jin Dynasty (North China)
  {
    id: 'zhongdu',
    name: '中都',
    col: 193,
    row: 45,
    factionId: 'jin',
    culture: 'chinese',
    scale: 4,
    population: 35000,
    agriculture: 70,
    pastoral: 50,
    commerce: 68,
    defense: 75,
    specialtyId: 'iron_weapons',
  },
  {
    id: 'taiyuan',
    name: '太原',
    col: 184,
    row: 49,
    factionId: 'jin',
    culture: 'chinese',
    scale: 3,
    population: 24000,
    agriculture: 64,
    pastoral: 46,
    commerce: 60,
    defense: 78,
    specialtyId: 'fen_liquor_iron',
  },
  {
    id: 'bianjing',
    name: '汴京',
    col: 187,
    row: 54,
    factionId: 'jin',
    culture: 'chinese',
    scale: 4,
    population: 37000,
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
    col: 176,
    row: 61,
    factionId: 'song',
    culture: 'chinese',
    scale: 3,
    population: 29500,
    agriculture: 80,
    pastoral: 30,
    commerce: 66,
    defense: 72,
    specialtyId: 'shu_tea',
  },
  {
    id: 'xiangyang',
    name: '襄陽',
    col: 186,
    row: 60,
    factionId: 'song',
    culture: 'chinese',
    scale: 3,
    population: 26500,
    agriculture: 72,
    pastoral: 28,
    commerce: 62,
    defense: 82,
    specialtyId: 'grain_herbs',
  },
  {
    id: 'linan',
    name: '臨安',
    col: 192,
    row: 62,
    factionId: 'song',
    culture: 'chinese',
    scale: 5,
    population: 49000,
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
    col: 171,
    row: 47,
    factionId: 'xia',
    culture: 'chinese',
    scale: 3,
    population: 19500,
    agriculture: 55,
    pastoral: 64,
    commerce: 58,
    defense: 68,
    specialtyId: 'salt_cashmere',
  },
  {
    id: 'dunhuang',
    name: '敦煌',
    col: 152,
    row: 48,
    factionId: 'xia',
    culture: 'chinese',
    scale: 2,
    population: 14000,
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
    scale: 4,
    population: 34000,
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
    scale: 3,
    population: 26000,
    agriculture: 52,
    pastoral: 50,
    commerce: 80,
    defense: 64,
    specialtyId: 'carpets_books',
  },
  {
    id: 'baghdad',
    name: '巴格達',
    col: 90,
    row: 62,
    factionId: 'khwarazm',
    culture: 'islamic',
    scale: 4,
    population: 39000,
    agriculture: 64,
    pastoral: 46,
    commerce: 84,
    defense: 70,
    specialtyId: 'damascus_steel',
  },
  {
    id: 'cairo',
    name: '開羅',
    col: 69,
    row: 71,
    factionId: 'khwarazm',
    culture: 'islamic',
    scale: 3,
    population: 31000,
    agriculture: 68,
    pastoral: 40,
    commerce: 78,
    defense: 66,
    specialtyId: 'spices_cotton',
  },

  // Europe & Eastern Europe
  {
    id: 'paris',
    name: '巴黎',
    col: 28,
    row: 45,
    factionId: 'europe',
    culture: 'european',
    scale: 4,
    population: 33000,
    agriculture: 72,
    pastoral: 48,
    commerce: 74,
    defense: 76,
    specialtyId: 'wine_wool',
  },
  {
    id: 'venice',
    name: '威尼斯',
    col: 42,
    row: 48,
    factionId: 'europe',
    culture: 'european',
    scale: 3,
    population: 25500,
    agriculture: 52,
    pastoral: 36,
    commerce: 86,
    defense: 72,
    specialtyId: 'venetian_glass',
  },
  {
    id: 'rome',
    name: '羅馬',
    col: 45,
    row: 53,
    factionId: 'europe',
    culture: 'european',
    scale: 3,
    population: 24000,
    agriculture: 60,
    pastoral: 42,
    commerce: 70,
    defense: 74,
    specialtyId: 'marble_relics',
  },
  {
    id: 'constantinople',
    name: '君士坦丁堡',
    col: 65,
    row: 54,
    factionId: 'europe',
    culture: 'european',
    scale: 4,
    population: 36000,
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
    factionId: 'europe',
    culture: 'european',
    scale: 3,
    population: 22000,
    agriculture: 64,
    pastoral: 54,
    commerce: 66,
    defense: 68,
    specialtyId: 'amber_honey',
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
  { id: 'wanyancs', name: '完顏陳和尚', factionId: 'jin', cityId: 'taiyuan', leadership: 91, combat: 92, intellect: 80, politics: 68, loyalty: 96, isRuler: false, title: '忠孝軍統帥' },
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
  { id: 'khujandi', name: '法赫爾丁', factionId: 'khwarazm', cityId: 'bukhara', leadership: 78, combat: 74, intellect: 88, politics: 86, loyalty: 90, isRuler: false, title: '布哈拉長官' },
  { id: 'jalal', name: '札蘭丁', factionId: 'khwarazm', cityId: 'baghdad', leadership: 93, combat: 94, intellect: 84, politics: 76, loyalty: 95, isRuler: false, title: '皇儲名將' },
  { id: 'temurmalik', name: '帖木兒滅里', factionId: 'khwarazm', cityId: 'cairo', leadership: 87, combat: 89, intellect: 80, politics: 72, loyalty: 93, isRuler: false, title: '守備總督' },

  // Europe
  { id: 'philip2', name: '腓力二世', factionId: 'europe', cityId: 'paris', leadership: 87, combat: 79, intellect: 88, politics: 91, loyalty: 100, isRuler: true, title: '法蘭西國王' },
  { id: 'dandolo', name: '丹多洛', factionId: 'europe', cityId: 'venice', leadership: 80, combat: 68, intellect: 92, politics: 93, loyalty: 91, isRuler: false, title: '威尼斯總督' },
  { id: 'innocent', name: '奧諾里烏斯', factionId: 'europe', cityId: 'rome', leadership: 72, combat: 58, intellect: 88, politics: 90, loyalty: 92, isRuler: false, title: '羅馬執政官' },
  { id: 'baldwin', name: '鮑德溫', factionId: 'europe', cityId: 'constantinople', leadership: 84, combat: 86, intellect: 77, politics: 76, loyalty: 90, isRuler: false, title: '拉丁騎士團長' },
  { id: 'mstislav', name: '姆斯季斯拉夫', factionId: 'europe', cityId: 'kiev', leadership: 86, combat: 85, intellect: 76, politics: 74, loyalty: 90, isRuler: false, title: '羅斯公爵' },
];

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
      { col: 164, row: 50 },
      { col: 171, row: 47 },
      { col: 178, row: 47 },
      { col: 187, row: 54 },
      { col: 194, row: 50 },
    ],
  },
  {
    id: 'yangtze',
    name: '長江',
    points: [
      { col: 169, row: 64 },
      { col: 176, row: 61 },
      { col: 182, row: 61 },
      { col: 186, row: 60 },
      { col: 192, row: 62 },
    ],
  },
  {
    id: 'onon_kerulen',
    name: '斡難－克魯倫河',
    points: [
      { col: 162, row: 37 },
      { col: 166, row: 36 },
      { col: 174, row: 36 },
      { col: 180, row: 35 },
      { col: 188, row: 34 },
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
    [164, 38], // Near Karakorum (wild horses)
    [190, 61], // Near Linan (silk)
    [175, 63], // Near Chengdu (tea)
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
      ap: 6,
      maxAp: 6,
      strength: 30,
    };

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
      ap: 9,
      maxAp: 9,
      strength: 100,
    };
  }

  return { tiles, factions, cities, generals, units, caravans: {} };
}
