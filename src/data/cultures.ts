import type {
  BuildActionType,
  CultureId,
  CultureLevels,
  ImprovementType,
  Season,
  TerrainType,
  UnitType,
} from '../types/game';

export interface CultureInfo {
  id: CultureId;
  name: string;
  shortName: string;
  badgeColor: string;
  architectureStyle: string;
  strengths: string;
  description: string;
  baseCultureLevels: CultureLevels;
  newCityNames: string[];
}

export const CULTURES: Record<CultureId, CultureInfo> = {
  mongol: {
    id: 'mongol',
    name: '蒙古遊牧文化圈',
    shortName: '蒙古',
    badgeColor: '#c98a2c',
    architectureStyle: '金帳斡耳朵',
    strengths: '牧畜、騎射戰術、草原機動',
    description: '馳騁歐亞草原的遊牧文明，擅長牧畜與長途奔襲，若能透過商隊吸納農耕、建築與工藝技術將所向披靡。',
    baseCultureLevels: {
      agriculture: 18,
      pasture: 74,
      weapons: 56,
      tactics: 78,
      commerce: 30,
      architecture: 24,
      scholarship: 22,
      craft: 28,
    },
    newCityNames: ['撒里怯兒', '別失八里', '阿力麻里', '斡難河城', '土拉鎮', '巴爾虎'],
  },
  chinese: {
    id: 'chinese',
    name: '中華農耕文化圈',
    shortName: '中華',
    badgeColor: '#b53a2d',
    architectureStyle: '重簷城闕',
    strengths: '農耕水利、城防建築、手工業工藝',
    description: '擁有高度發達的農業、人口規模與手工業體系，城防堅固、財稅豐厚，是歐亞東方的核心文明。',
    baseCultureLevels: {
      agriculture: 80,
      pasture: 32,
      weapons: 66,
      tactics: 58,
      commerce: 68,
      architecture: 76,
      scholarship: 76,
      craft: 78,
    },
    newCityNames: ['洛陽', '長安', '揚州', '泉州', '平陽', '幽州', '荊州', '武昌'],
  },
  islamic: {
    id: 'islamic',
    name: '伊斯蘭商貿文化圈',
    shortName: '伊斯蘭',
    badgeColor: '#1f7a63',
    architectureStyle: '穹頂宣禮塔',
    strengths: '商隊貿易、天文學術、大馬士革冶金',
    description: '橫跨絲路中樞與兩河流域的商業學術巨擘，商業與學堂收益卓越，串聯東西方物資與文化。',
    baseCultureLevels: {
      agriculture: 50,
      pasture: 56,
      weapons: 68,
      tactics: 62,
      commerce: 82,
      architecture: 68,
      scholarship: 80,
      craft: 74,
    },
    newCityNames: ['內沙布爾', '赫拉特', '大馬士革', '設拉子', '梅爾夫', '伊斯法罕'],
  },
  european: {
    id: 'european',
    name: '歐洲城堡文化圈',
    shortName: '歐洲',
    badgeColor: '#365e8d',
    architectureStyle: '石砌要塞',
    strengths: '石造建築、重裝武器、地中海商港',
    description: '城邦與王國林立的西方文明，擁有堅固石造城塞、重甲鍛造與活躍的海洋貿易據點。',
    baseCultureLevels: {
      agriculture: 58,
      pasture: 46,
      weapons: 72,
      tactics: 66,
      commerce: 64,
      architecture: 78,
      scholarship: 62,
      craft: 60,
    },
    newCityNames: ['維也納', '倫敦', '里昂', '熱那亞', '布拉格', '托萊多'],
  },
};

export interface TerrainInfo {
  id: TerrainType;
  name: string;
  fillColor: string;
  strokeColor: string;
  baseMoveCost: number;
  passable: boolean;
  foodBonus: number;
  goldBonus: number;
  description: string;
}

export const TERRAINS: Record<TerrainType, TerrainInfo> = {
  ocean: {
    id: 'ocean',
    name: '海洋／大湖',
    fillColor: '#7b99a8',
    strokeColor: '#5e7d8d',
    baseMoveCost: Infinity,
    passable: false,
    foodBonus: 0,
    goldBonus: 0,
    description: '浩瀚水域，陸上部隊無法直接通行。',
  },
  plains: {
    id: 'plains',
    name: '肥沃平原',
    fillColor: '#b7c785',
    strokeColor: '#96a965',
    baseMoveCost: 1,
    passable: true,
    foodBonus: 25,
    goldBonus: 10,
    description: '最適合開墾農田、建立村落與市場的富饒土地。',
  },
  steppe: {
    id: 'steppe',
    name: '遼闊草原',
    fillColor: '#cbbd75',
    strokeColor: '#aa9c58',
    baseMoveCost: 1,
    passable: true,
    foodBonus: 15,
    goldBonus: 8,
    description: '遊牧民族的天然牧場，適合畜牧與騎兵快速機動。',
  },
  forest: {
    id: 'forest',
    name: '茂密森林',
    fillColor: '#7f9c6b',
    strokeColor: '#5f7b4d',
    baseMoveCost: 1.5,
    passable: true,
    foodBonus: 12,
    goldBonus: 12,
    description: '富含木材與獵物，可建立村落或修路改善通行。',
  },
  desert: {
    id: 'desert',
    name: '荒漠戈壁',
    fillColor: '#dec28d',
    strokeColor: '#bfa06b',
    baseMoveCost: 1.75,
    passable: true,
    foodBonus: 0,
    goldBonus: 10,
    description: '絲綢之路必經之地，修築街道或驛站能大幅降低行軍損耗。',
  },
  hills: {
    id: 'hills',
    name: '丘陵高地',
    fillColor: '#b89f78',
    strokeColor: '#977f59',
    baseMoveCost: 1.5,
    passable: true,
    foodBonus: 10,
    goldBonus: 16,
    description: '易守難攻的地形，適合放牧與修築城鎮防線。',
  },
  mountain: {
    id: 'mountain',
    name: '險峻山脈',
    fillColor: '#8d8173',
    strokeColor: '#6d6255',
    baseMoveCost: Infinity,
    passable: false,
    foodBonus: 0,
    goldBonus: 0,
    description: '天險屏障，阻隔大軍通行，僅能繞經戰略隘口。',
  },
  tundra: {
    id: 'tundra',
    name: '北境苔原',
    fillColor: '#c8cfcc',
    strokeColor: '#a2aba7',
    baseMoveCost: 2,
    passable: true,
    foodBonus: 5,
    goldBonus: 8,
    description: '寒冷的北方荒原，冬季行軍消耗極大，適合建立牧場。',
  },
};

export interface BuildActionDef {
  action: BuildActionType;
  label: string;
  goldCost: number;
  foodCost: number;
  apCost: number;
  allowedTerrains: TerrainType[];
  summary: string;
  consumesUnit?: boolean;
  isSpecial?: boolean;
}

export const BUILD_ACTIONS: Record<BuildActionType, BuildActionDef> = {
  road: {
    action: 'road',
    label: '修築街道',
    goldCost: 60,
    foodCost: 20,
    apCost: 1,
    allowedTerrains: ['plains', 'steppe', 'forest', 'desert', 'hills', 'tundra'],
    summary: '使該格移動消耗降為 0.5；串聯都市後可增加每季商業與商隊移動速度。',
  },
  demolish_road: {
    action: 'demolish_road',
    label: '拆除街道',
    goldCost: 20,
    foodCost: 10,
    apCost: 1,
    allowedTerrains: ['plains', 'steppe', 'forest', 'desert', 'hills', 'tundra'],
    summary: '拆除該格街道，恢復原始地形移動消耗；可用於重整路網或切斷通道。',
  },
  farm: {
    action: 'farm',
    label: '開墾農田',
    goldCost: 100,
    foodCost: 30,
    apCost: 1,
    allowedTerrains: ['plains', 'steppe', 'forest'],
    summary: '提升鄰近都市農業與糧食產量（秋季收成再 +40%）。',
  },
  pasture: {
    action: 'pasture',
    label: '建設牧場',
    goldCost: 90,
    foodCost: 25,
    apCost: 1,
    allowedTerrains: ['steppe', 'plains', 'hills', 'tundra'],
    summary: '提升牧畜與騎兵徵召潛力，穩定產出糧食與皮革收入。',
  },
  village: {
    action: 'village',
    label: '建立村落',
    goldCost: 130,
    foodCost: 50,
    apCost: 1,
    allowedTerrains: ['plains', 'steppe', 'forest', 'hills'],
    summary: '同時增加領地人口成長、糧食與稅收，並擴張周邊領土。',
  },
  market: {
    action: 'market',
    label: '建造市場',
    goldCost: 160,
    foodCost: 20,
    apCost: 1,
    allowedTerrains: ['plains', 'steppe', 'desert', 'hills', 'forest'],
    summary: '顯著提升鄰近都市每季金錢稅收與商業文化。',
  },
  academy: {
    action: 'academy',
    label: '興建學堂',
    goldCost: 200,
    foodCost: 30,
    apCost: 1,
    allowedTerrains: ['plains', 'steppe', 'hills', 'forest'],
    summary: '提升附近都市治安民忠與學術文化成長。',
  },
  caravanserai: {
    action: 'caravanserai',
    label: '絲路驛站',
    goldCost: 240,
    foodCost: 40,
    apCost: 1,
    allowedTerrains: ['plains', 'steppe', 'desert', 'hills', 'forest'],
    summary: '【文化建築：商業60】自動附帶街道、加速商隊並大幅提高商路與都市金錢收益。',
    isSpecial: true,
  },
  irrigation_canal: {
    action: 'irrigation_canal',
    label: '大運河水利',
    goldCost: 260,
    foodCost: 50,
    apCost: 1,
    allowedTerrains: ['plains', 'forest', 'steppe'],
    summary: '【文化建築：農耕65】大幅提升鄰近都市糧食產量與人口繁榮。',
    isSpecial: true,
  },
  horse_breeding: {
    action: 'horse_breeding',
    label: '皇家牧馬場',
    goldCost: 240,
    foodCost: 45,
    apCost: 1,
    allowedTerrains: ['steppe', 'plains', 'hills', 'tundra'],
    summary: '【文化建築：牧畜65】產出優質戰馬、糧食與金錢，強化牧畜與戰術底蘊。',
    isSpecial: true,
  },
  citadel: {
    action: 'citadel',
    label: '石造要塞',
    goldCost: 280,
    foodCost: 60,
    apCost: 1,
    allowedTerrains: ['hills', 'plains', 'steppe', 'forest', 'desert'],
    summary: '【文化建築：建築65】鞏固領土防禦與附近都市民忠，並促進建築文化。',
    isSpecial: true,
  },
  new_city: {
    action: 'new_city',
    label: '築造新都市',
    goldCost: 420,
    foodCost: 240,
    apCost: 2,
    allowedTerrains: ['plains', 'steppe', 'forest', 'hills', 'desert'],
    summary: '消耗此工作隊建立一座全新都市（須距離現有都市至少 3 格）。',
    consumesUnit: true,
  },
};

export const IMPROVEMENT_LABELS: Record<ImprovementType, string> = {
  none: '無建設',
  farm: '農田',
  pasture: '牧場',
  village: '村落',
  market: '市場',
  academy: '學堂',
  caravanserai: '絲路驛站',
  irrigation_canal: '大運河水利',
  horse_breeding: '皇家牧馬場',
  citadel: '石造要塞',
};

export const SEASON_LABELS: Record<Season, string> = {
  spring: '春',
  summer: '夏',
  autumn: '秋',
  winter: '冬',
};

export const SEASON_ORDER: Season[] = ['spring', 'summer', 'autumn', 'winter'];

export interface UnitSpec {
  type: UnitType;
  label: string;
  shortGlyph: string;
  gold: number;
  food: number;
  maxAp: number;
  strength: number;
  cultureTag: string;
  unlockReq?: Partial<CultureLevels>;
  description: string;
}

export const UNIT_COSTS: Record<UnitType, UnitSpec> = {
  worker: {
    type: 'worker',
    label: '工作隊',
    shortGlyph: '工',
    gold: 150,
    food: 100,
    maxAp: 6,
    strength: 30,
    cultureTag: '基礎',
    description: '可於大地圖修築／拆除街道、開墾農牧村落、興建文化建築與築造新都市。',
  },
  scout: {
    type: 'scout',
    label: '輕騎巡邏隊',
    shortGlyph: '斥',
    gold: 180,
    food: 120,
    maxAp: 9,
    strength: 100,
    cultureTag: '基礎',
    description: '機動力高，擅長長距離勘察歐亞地形與開拓無主邊境領土。',
  },
  mongol_horse_archer: {
    type: 'mongol_horse_archer',
    label: '蒙古弓騎兵',
    shortGlyph: '弓',
    gold: 260,
    food: 180,
    maxAp: 11,
    strength: 180,
    cultureTag: '蒙古特色',
    unlockReq: { pasture: 65, tactics: 65 },
    description: '草原機動之王，具備極高機動力與遠程齊射戰力。',
  },
  chinese_crossbow: {
    type: 'chinese_crossbow',
    label: '神臂連弩兵',
    shortGlyph: '弩',
    gold: 240,
    food: 160,
    maxAp: 6,
    strength: 165,
    cultureTag: '中華特色',
    unlockReq: { weapons: 60, craft: 65 },
    description: '精密機括連弩部隊，防禦與遠程穿透火力極為強大。',
  },
  siege_trebuchet: {
    type: 'siege_trebuchet',
    label: '回回霹靂砲',
    shortGlyph: '砲',
    gold: 340,
    food: 200,
    maxAp: 5,
    strength: 220,
    cultureTag: '融合攻城',
    unlockReq: { architecture: 65, weapons: 65, craft: 60 },
    description: '匯聚建築力學與工匠精藝的重型攻城器械，威力冠絕歐亞。',
  },
  islamic_mamluk: {
    type: 'islamic_mamluk',
    label: '馬穆魯克重騎',
    shortGlyph: '穆',
    gold: 280,
    food: 180,
    maxAp: 9,
    strength: 190,
    cultureTag: '伊斯蘭特色',
    unlockReq: { commerce: 65, pasture: 55, weapons: 55 },
    description: '裝備精良鎖子甲與大馬士革彎刀的菁英騎兵，兼顧機動力與衝擊力。',
  },
  european_knight: {
    type: 'european_knight',
    label: '西歐重裝騎士',
    shortGlyph: '騎',
    gold: 300,
    food: 190,
    maxAp: 8,
    strength: 205,
    cultureTag: '歐洲特色',
    unlockReq: { architecture: 60, weapons: 65, tactics: 60 },
    description: '全身板甲衝鋒的西方重裝騎兵，正面突破力極強。',
  },
};

export const CULTURAL_UNIT_ORDER: UnitType[] = [
  'mongol_horse_archer',
  'chinese_crossbow',
  'islamic_mamluk',
  'european_knight',
  'siege_trebuchet',
];
