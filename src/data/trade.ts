import type {
  CommodityCategory,
  CultureAxis,
  CultureId,
  CultureLevels,
  GrainMarketEvent,
  ImprovementType,
  MarketState,
  MarketTrend,
  Season,
  SpecialtyId,
  TerrainType,
} from '../types/game';

export const CULTURE_AXIS_ORDER: CultureAxis[] = [
  'agriculture',
  'pasture',
  'weapons',
  'tactics',
  'commerce',
  'architecture',
  'scholarship',
  'craft',
];

export const CULTURE_AXIS_LABELS: Record<CultureAxis, string> = {
  agriculture: '農耕',
  pasture: '牧畜',
  weapons: '武器',
  tactics: '戰術',
  commerce: '商業',
  architecture: '建築',
  scholarship: '學術',
  craft: '工藝',
};

export const COMMODITY_CATEGORY_ORDER: CommodityCategory[] = [
  'livestock',
  'textile',
  'metal_craft',
  'luxury',
  'agriculture',
  'knowledge',
];

export const COMMODITY_CATEGORY_LABELS: Record<CommodityCategory, string> = {
  livestock: '畜牧名馬',
  textile: '絲織錦緞',
  metal_craft: '金工軍械',
  luxury: '珍寶香料',
  agriculture: '茶酒農產',
  knowledge: '紙墨典籍',
};

export const COMMODITY_CATEGORY_COLORS: Record<CommodityCategory, string> = {
  livestock: '#8ee089',
  textile: '#f28b9c',
  metal_craft: '#a6c4e6',
  luxury: '#f7ca65',
  agriculture: '#b9db72',
  knowledge: '#cba8f7',
};

export interface SpecialtyDef {
  id: SpecialtyId;
  name: string;
  shortSymbol: string;
  category: CommodityCategory;
  culture: CultureId;
  baseValue: number;
  peakSeason?: Season;
  color: string;
  cultureBoosts: CultureAxis[];
  description: string;
}

export const SPECIALTIES: Record<SpecialtyId, SpecialtyDef> = {
  warhorses: {
    id: 'warhorses',
    name: '良駒戰馬',
    shortSymbol: '馬',
    category: 'livestock',
    culture: 'mongol',
    baseValue: 150,
    peakSeason: 'spring',
    color: '#8ee089',
    cultureBoosts: ['pasture', 'tactics'],
    description: '蒙古草原馳名天下的駿馬，深受中原與西域各國爭購。',
  },
  furs_dairy: {
    id: 'furs_dairy',
    name: '北境毛皮',
    shortSymbol: '裘',
    category: 'livestock',
    culture: 'mongol',
    baseValue: 120,
    peakSeason: 'winter',
    color: '#b8d9a3',
    cultureBoosts: ['pasture', 'craft'],
    description: '北境珍貴裘皮，寒冬行商與軍隊禦寒極為搶手。',
  },
  iron_weapons: {
    id: 'iron_weapons',
    name: '精鐵兵器',
    shortSymbol: '鐵',
    category: 'metal_craft',
    culture: 'north_chinese',
    baseValue: 165,
    peakSeason: 'autumn',
    color: '#a6c4e6',
    cultureBoosts: ['weapons', 'craft'],
    description: '燕雲重鎮冶煉的精良鐵甲與刀劍，提升軍械工藝。',
  },
  fen_liquor_iron: {
    id: 'fen_liquor_iron',
    name: '汾酒鐵礦',
    shortSymbol: '酒',
    category: 'metal_craft',
    culture: 'north_chinese',
    baseValue: 135,
    peakSeason: 'winter',
    color: '#8eb2d9',
    cultureBoosts: ['weapons', 'agriculture'],
    description: '晉地佳釀與優質生鐵，兼具軍需與商路價值。',
  },
  central_brocade: {
    id: 'central_brocade',
    name: '中原錦緞',
    shortSymbol: '錦',
    category: 'textile',
    culture: 'north_chinese',
    baseValue: 175,
    peakSeason: 'autumn',
    color: '#f28b9c',
    cultureBoosts: ['craft', 'commerce'],
    description: '汴梁織造坊精工紡織的華麗錦緞，沿絲路遠銷西方。',
  },
  shu_tea: {
    id: 'shu_tea',
    name: '蜀錦茶葉',
    shortSymbol: '茶',
    category: 'agriculture',
    culture: 'south_chinese',
    baseValue: 170,
    peakSeason: 'spring',
    color: '#b9db72',
    cultureBoosts: ['agriculture', 'craft'],
    description: '天府之國盛產的名茶與蜀錦，是茶馬古道核心貨品。',
  },
  grain_herbs: {
    id: 'grain_herbs',
    name: '糧米藥材',
    shortSymbol: '藥',
    category: 'agriculture',
    culture: 'south_chinese',
    baseValue: 130,
    peakSeason: 'autumn',
    color: '#9fd46c',
    cultureBoosts: ['agriculture', 'scholarship'],
    description: '江漢平原精米與珍稀藥材，兼顧民生與醫藥知識。',
  },
  silk_porcelain: {
    id: 'silk_porcelain',
    name: '江南絲綢',
    shortSymbol: '絲',
    category: 'textile',
    culture: 'south_chinese',
    baseValue: 220,
    peakSeason: 'summer',
    color: '#f79ab0',
    cultureBoosts: ['craft', 'commerce', 'agriculture'],
    description: '江南極品湖絲與錦繡綢緞，沿絲路與海路遠銷全歐亞。',
  },
  salt_cashmere: {
    id: 'salt_cashmere',
    name: '鹽礦羊絨',
    shortSymbol: '鹽',
    category: 'livestock',
    culture: 'north_chinese',
    baseValue: 140,
    peakSeason: 'winter',
    color: '#a3d9b5',
    cultureBoosts: ['pasture', 'commerce'],
    description: '賀蘭山麓優質池鹽與細軟羊絨，河西商隊必備貨源。',
  },
  jade_scrolls: {
    id: 'jade_scrolls',
    name: '玉石經卷',
    shortSymbol: '玉',
    category: 'knowledge',
    culture: 'north_chinese',
    baseValue: 160,
    peakSeason: 'spring',
    color: '#cba8f7',
    cultureBoosts: ['scholarship', 'commerce'],
    description: '絲路咽喉流轉的和田美玉與多語佛道典籍。',
  },
  samarkand_paper: {
    id: 'samarkand_paper',
    name: '撒馬爾罕紙',
    shortSymbol: '紙',
    category: 'knowledge',
    culture: 'islamic',
    baseValue: 190,
    peakSeason: 'autumn',
    color: '#d8b7ff',
    cultureBoosts: ['scholarship', 'craft', 'commerce'],
    description: '中亞名聞遐邇的精細紙張與天文手稿，帶動學術工藝傳播。',
  },
  carpets_books: {
    id: 'carpets_books',
    name: '地毯藏書',
    shortSymbol: '毯',
    category: 'textile',
    culture: 'islamic',
    baseValue: 170,
    peakSeason: 'winter',
    color: '#e887a7',
    cultureBoosts: ['craft', 'scholarship'],
    description: '布哈拉手工波斯掛毯與星象哲學抄本。',
  },
  damascus_steel: {
    id: 'damascus_steel',
    name: '大馬士革鋼',
    shortSymbol: '鋼',
    category: 'metal_craft',
    culture: 'islamic',
    baseValue: 210,
    peakSeason: 'summer',
    color: '#88c5f7',
    cultureBoosts: ['weapons', 'craft', 'tactics'],
    description: '閃耀水波花紋的傳奇鋼刃，各國武將夢寐以求的神兵材料。',
  },
  spices_cotton: {
    id: 'spices_cotton',
    name: '香料棉花',
    shortSymbol: '香',
    category: 'luxury',
    culture: 'islamic',
    baseValue: 185,
    peakSeason: 'summer',
    color: '#f7ca65',
    cultureBoosts: ['commerce', 'agriculture'],
    description: '紅海轉運的珍稀東方香料與尼羅河長絨棉。',
  },
  wine_wool: {
    id: 'wine_wool',
    name: '法蘭西葡萄酒',
    shortSymbol: '葡',
    category: 'agriculture',
    culture: 'west_european',
    baseValue: 165,
    peakSeason: 'autumn',
    color: '#c7d96f',
    cultureBoosts: ['agriculture', 'craft'],
    description: '西歐法蘭西醇厚葡萄酒，歐洲宮廷宴席珍品。',
  },
  venetian_glass: {
    id: 'venetian_glass',
    name: '威尼斯玻璃',
    shortSymbol: '琉',
    category: 'luxury',
    culture: 'west_european',
    baseValue: 205,
    peakSeason: 'summer',
    color: '#7ee6e2',
    cultureBoosts: ['craft', 'commerce', 'scholarship'],
    description: '晶瑩剔透的穆拉諾玻璃器皿與遠洋航貿帳簿。',
  },
  marble_relics: {
    id: 'marble_relics',
    name: '大理石聖器',
    shortSymbol: '石',
    category: 'knowledge',
    culture: 'west_european',
    baseValue: 175,
    peakSeason: 'spring',
    color: '#d4c3f5',
    cultureBoosts: ['architecture', 'scholarship'],
    description: '亞平寧精雕石材與古典建築測繪圖卷。',
  },
  imperial_purple: {
    id: 'imperial_purple',
    name: '紫袍金器',
    shortSymbol: '紫',
    category: 'luxury',
    culture: 'byzantine',
    baseValue: 200,
    peakSeason: 'spring',
    color: '#dfa3f5',
    cultureBoosts: ['architecture', 'commerce', 'weapons'],
    description: '東羅馬帝都傳承千年的皇家紫綢、金飾與攻城工程術。',
  },
  amber_honey: {
    id: 'amber_honey',
    name: '琥珀蜂蜜',
    shortSymbol: '珀',
    category: 'luxury',
    culture: 'east_european',
    baseValue: 145,
    peakSeason: 'summer',
    color: '#f7b955',
    cultureBoosts: ['commerce', 'pasture'],
    description: '北方森林與波羅的海沿岸匯聚的琥珀原石與蜂蠟。',
  },
  frontier_goods: {
    id: 'frontier_goods',
    name: '開拓物資',
    shortSymbol: '貨',
    category: 'livestock',
    culture: 'mongol',
    baseValue: 95,
    color: '#c9b489',
    cultureBoosts: ['commerce'],
    description: '新興開拓都市所產的皮革、木材與基礎手工業品。',
  },
  // --- 8 Additional Regional Eurasian Specialties ---
  siberian_sable: {
    id: 'siberian_sable',
    name: '西伯利亞貂皮',
    shortSymbol: '貂',
    category: 'livestock',
    culture: 'mongol',
    baseValue: 185,
    peakSeason: 'winter',
    color: '#9ee8c7',
    cultureBoosts: ['pasture', 'commerce'],
    description: '極北針葉林獵獲的頂級黑貂裘皮，歐亞宮廷冬季禦寒珍寶。',
  },
  indian_spices_gems: {
    id: 'indian_spices_gems',
    name: '天竺胡椒',
    shortSymbol: '椒',
    category: 'luxury',
    culture: 'indian',
    baseValue: 230,
    peakSeason: 'summer',
    color: '#ffbc5e',
    cultureBoosts: ['commerce', 'scholarship', 'craft'],
    description: '印度半島盛產的黑胡椒與香料，海陸商隊搶購的黃金貨品。',
  },
  arabian_frankincense: {
    id: 'arabian_frankincense',
    name: '阿拉伯乳香',
    shortSymbol: '乳',
    category: 'luxury',
    culture: 'islamic',
    baseValue: 195,
    peakSeason: 'spring',
    color: '#f7cf79',
    cultureBoosts: ['commerce', 'scholarship'],
    description: '阿拉伯沙漠綠洲產出的神聖乳香樹脂，供宗教祭儀與薰香使用。',
  },
  persian_turquoise: {
    id: 'persian_turquoise',
    name: '波斯青金寶石',
    shortSymbol: '翠',
    category: 'luxury',
    culture: 'islamic',
    baseValue: 190,
    peakSeason: 'autumn',
    color: '#63d9d2',
    cultureBoosts: ['craft', 'architecture', 'commerce'],
    description: '呼羅珊高原開採的青金石與綠松石寶石，用於彩釉壁畫與宮廷珠寶。',
  },
  japanese_lacquer: {
    id: 'japanese_lacquer',
    name: '東瀛漆器',
    shortSymbol: '漆',
    category: 'luxury',
    culture: 'japanese',
    baseValue: 205,
    peakSeason: 'autumn',
    color: '#f29cb8',
    cultureBoosts: ['craft', 'commerce'],
    description: '海東群島匠人製作的華美金蒔繪漆器，工藝精巧絕倫。',
  },
  korean_ginseng: {
    id: 'korean_ginseng',
    name: '高麗人蔘',
    shortSymbol: '蔘',
    category: 'agriculture',
    culture: 'korean',
    baseValue: 180,
    peakSeason: 'autumn',
    color: '#9ee07c',
    cultureBoosts: ['agriculture', 'scholarship'],
    description: '半島深山採集的百年野山蔘，名聞東亞的滋補藥材。',
  },
  iberian_olive_silver: {
    id: 'iberian_olive_silver',
    name: '伊比利銀礦橄欖',
    shortSymbol: '銀',
    category: 'metal_craft',
    culture: 'west_european',
    baseValue: 175,
    peakSeason: 'summer',
    color: '#b7d4f2',
    cultureBoosts: ['commerce', 'agriculture', 'architecture'],
    description: '西歐南端山脈開採的精純白銀與地中海冷壓橄欖油。',
  },
  southeast_ivory: {
    id: 'southeast_ivory',
    name: '南洋象牙',
    shortSymbol: '象',
    category: 'luxury',
    culture: 'southeast',
    baseValue: 215,
    peakSeason: 'spring',
    color: '#f5d487',
    cultureBoosts: ['craft', 'tactics', 'commerce'],
    description: '中南半島與熱帶雨林珍貴象牙，可用於宮廷雕件與解鎖馴養戰象。',
  },
  // --- 8 Split Standalone Regional Specialties (Total 36) ---
  indian_gems: {
    id: 'indian_gems',
    name: '天竺寶石',
    shortSymbol: '寶',
    category: 'luxury',
    culture: 'indian',
    baseValue: 220,
    peakSeason: 'autumn',
    color: '#ff96b2',
    cultureBoosts: ['commerce', 'craft'],
    description: '印度半島開採的璀璨紅藍寶石與原石，各國皇室競相收藏。',
  },
  arabian_steed: {
    id: 'arabian_steed',
    name: '阿拉伯名駒',
    shortSymbol: '駒',
    category: 'livestock',
    culture: 'islamic',
    baseValue: 200,
    peakSeason: 'spring',
    color: '#9ee897',
    cultureBoosts: ['pasture', 'tactics'],
    description: '耐渴且疾馳如風的阿拉伯純血名馬，可大幅強化徵馬與騎兵素質。',
  },
  southeast_agarwood: {
    id: 'southeast_agarwood',
    name: '南洋沉香',
    shortSymbol: '沉',
    category: 'luxury',
    culture: 'southeast',
    baseValue: 210,
    peakSeason: 'summer',
    color: '#dfb874',
    cultureBoosts: ['commerce', 'scholarship'],
    description: '熱帶密林孕育的水沉奇楠香木，既是頂級薰香亦是名貴藥材。',
  },
  jingdezhen_porcelain: {
    id: 'jingdezhen_porcelain',
    name: '景德青瓷',
    shortSymbol: '瓷',
    category: 'luxury',
    culture: 'south_chinese',
    baseValue: 225,
    peakSeason: 'autumn',
    color: '#8ce0e8',
    cultureBoosts: ['craft', 'commerce'],
    description: '江南窯場燒製的溫潤極品青瓷與白瓷，海上絲路最具代表性的珍品。',
  },
  european_wool: {
    id: 'european_wool',
    name: '西歐毛織',
    shortSymbol: '織',
    category: 'textile',
    culture: 'west_european',
    baseValue: 160,
    peakSeason: 'winter',
    color: '#f0b8c9',
    cultureBoosts: ['craft', 'commerce'],
    description: '佛蘭德斯與法蘭西工坊織造的厚實羊毛絨布，歐陸市集大宗貨物。',
  },
  korean_celadon: {
    id: 'korean_celadon',
    name: '高麗青瓷',
    shortSymbol: '青',
    category: 'luxury',
    culture: 'korean',
    baseValue: 190,
    peakSeason: 'autumn',
    color: '#7edcc4',
    cultureBoosts: ['craft', 'scholarship'],
    description: '以翡色釉彩聞名天下的高麗青瓷，曲線優雅、釉色如玉。',
  },
  japanese_katana: {
    id: 'japanese_katana',
    name: '東瀛太刀',
    shortSymbol: '刀',
    category: 'metal_craft',
    culture: 'japanese',
    baseValue: 210,
    peakSeason: 'autumn',
    color: '#93c8f7',
    cultureBoosts: ['weapons', 'craft', 'tactics'],
    description: '日本刀匠百煉折疊鍛造的弧形鋼刃，鋒利異常，助益軍械鍛造。',
  },
  steppe_dairy: {
    id: 'steppe_dairy',
    name: '草原乳酪',
    shortSymbol: '酪',
    category: 'livestock',
    culture: 'mongol',
    baseValue: 115,
    peakSeason: 'winter',
    color: '#d8e3a8',
    cultureBoosts: ['pasture', 'agriculture'],
    description: '耐儲藏的草原乾酪與馬奶酒製品，遠征軍隊極佳的隨身乾糧。',
  },
  // --- 3 New Cultural Specialties (Total 39) ---
  nile_linen: {
    id: 'nile_linen',
    name: '尼羅河亞麻',
    shortSymbol: '麻',
    category: 'textile',
    culture: 'egyptian',
    baseValue: 180,
    peakSeason: 'spring',
    color: '#f0d8a8',
    cultureBoosts: ['agriculture', 'craft', 'commerce'],
    description: '尼羅河三角洲肥沃淤泥孕育的潔白細亞麻布，炎夏行軍與宮廷華服首選。',
  },
  norwegian_cod: {
    id: 'norwegian_cod',
    name: '挪威乾鱈',
    shortSymbol: '鱈',
    category: 'agriculture',
    culture: 'north_european',
    baseValue: 150,
    peakSeason: 'winter',
    color: '#8fd4e8',
    cultureBoosts: ['commerce', 'pasture'],
    description: '北歐峽灣風乾保存的鱈魚乾糧，遠洋航行與嚴冬貿易的大宗貨物。',
  },
  caucasian_wine: {
    id: 'caucasian_wine',
    name: '高加索葡萄酒',
    shortSymbol: '釀',
    category: 'agriculture',
    culture: 'east_european',
    baseValue: 170,
    peakSeason: 'autumn',
    color: '#d98aa6',
    cultureBoosts: ['agriculture', 'commerce'],
    description: '外高加索古法陶甕陳釀的醇厚紅酒，絲路北道與黑海港口珍品。',
  },
};

export const SPECIALTY_ORDER = Object.keys(SPECIALTIES) as SpecialtyId[];

function pickFromPool(pool: SpecialtyId[], col: number, row: number): SpecialtyId {
  // Deterministic regional hash that ensures canonical priority spots still resolve cleanly.
  return pool[Math.abs(Math.floor(col / 3) * 3 + Math.floor(row / 3) * 5) % pool.length];
}

/**
 * Resolves authentic regional specialty based on normalized Eurasian+Japan coordinates & terrain.
 * Uses deterministic regional pools so every specialty in SPECIALTY_ORDER is obtainable.
 */
export function resolveRegionalSpecialty(
  col: number,
  row: number,
  terrain: TerrainType,
  cols = 240,
  rows = 100
): SpecialtyId {
  const u = col / Math.max(1, cols);
  const v = row / Math.max(1, rows);

  // 1. Far East Islands & Peninsulas
  if (u >= 0.87 && v >= 0.48 && v <= 0.68) {
    return pickFromPool(['japanese_lacquer', 'japanese_katana'], col, row);
  }
  if (u >= 0.825 && u < 0.87 && v >= 0.54 && v <= 0.64) {
    return pickFromPool(['korean_ginseng', 'korean_celadon'], col, row);
  }

  // 2. Siberia / Northern Taiga
  if (v <= 0.24) {
    return pickFromPool(['siberian_sable', 'norwegian_cod'], col, row);
  }

  // 3. Southern Asia & Indochina
  if (u >= 0.5 && u <= 0.65 && v >= 0.66) {
    return pickFromPool(['indian_spices_gems', 'indian_gems'], col, row);
  }
  if (u >= 0.66 && u <= 0.8 && v >= 0.72) {
    return pickFromPool(['southeast_ivory', 'southeast_agarwood'], col, row);
  }

  // 4. Arabia, Egypt & Persia / Levant
  if (u >= 0.32 && u <= 0.47 && v >= 0.66) {
    return pickFromPool(['arabian_frankincense', 'arabian_steed'], col, row);
  }
  if (u >= 0.39 && u <= 0.525 && v >= 0.535 && v <= 0.68) {
    return pickFromPool(['persian_turquoise', 'damascus_steel', 'carpets_books'], col, row);
  }
  if (u >= 0.25 && u <= 0.35 && v >= 0.64) {
    return pickFromPool(['nile_linen', 'spices_cotton'], col, row);
  }

  // 5. Europe & Mediterranean
  if (u <= 0.14 && v >= 0.5) {
    return pickFromPool(['iberian_olive_silver', 'wine_wool'], col, row);
  }
  if (u >= 0.16 && u <= 0.36 && v <= 0.42) {
    return pickFromPool(['amber_honey', 'norwegian_cod', 'european_wool'], col, row);
  }
  if (u <= 0.24 && v >= 0.48) {
    return pickFromPool(['marble_relics', 'venetian_glass'], col, row);
  }
  if (u <= 0.26 && v <= 0.49) {
    return pickFromPool(['wine_wool', 'european_wool'], col, row);
  }
  if (u >= 0.24 && u <= 0.36 && v >= 0.48 && v <= 0.6) {
    return pickFromPool(['imperial_purple', 'caucasian_wine'], col, row);
  }

  // 6. Central Asia & Caucasus / Silk Road
  if (u >= 0.36 && u < 0.46 && v >= 0.47 && v < 0.535) {
    return pickFromPool(['caucasian_wine', 'amber_honey'], col, row);
  }
  if (u >= 0.46 && u <= 0.55 && v >= 0.47 && v < 0.535) {
    return pickFromPool(['samarkand_paper', 'persian_turquoise'], col, row);
  }
  if (u >= 0.56 && u <= 0.72 && v >= 0.42 && v <= 0.54) {
    return pickFromPool(['jade_scrolls', 'salt_cashmere'], col, row);
  }

  // 7. Mongolian Steppe
  if (u >= 0.56 && u <= 0.82 && v >= 0.25 && v <= 0.42) {
    return u >= 0.73
      ? pickFromPool(['furs_dairy', 'steppe_dairy'], col, row)
      : pickFromPool(['warhorses', 'steppe_dairy'], col, row);
  }

  // 8. China Regions
  if (u >= 0.7 && u <= 0.77 && v >= 0.56 && v <= 0.68) {
    return pickFromPool(['shu_tea', 'grain_herbs'], col, row);
  }
  if (u >= 0.77 && u <= 0.85 && v >= 0.56 && v <= 0.7) {
    return pickFromPool(['silk_porcelain', 'jingdezhen_porcelain'], col, row);
  }
  if (u >= 0.73 && u <= 0.84 && v >= 0.42 && v <= 0.56) {
    return terrain === 'hills'
      ? pickFromPool(['iron_weapons', 'fen_liquor_iron'], col, row)
      : pickFromPool(['central_brocade', 'fen_liquor_iron'], col, row);
  }

  // Fallback by terrain
  switch (terrain) {
    case 'steppe':
      return 'warhorses';
    case 'forest':
      return 'furs_dairy';
    case 'desert':
      return 'spices_cotton';
    case 'hills':
      return 'iron_weapons';
    case 'tundra':
      return 'siberian_sable';
    case 'plains':
      return 'grain_herbs';
    default:
      return 'frontier_goods';
  }
}

const SEASONAL_TREND_POOL: MarketTrend[] = [
  {
    title: '寒冬禦寒皮裘暴漲',
    description: '歐亞北風刺骨，各國宮廷大量收購貂皮、羊絨與溫補佳釀。',
    category: 'livestock',
    multiplier: 1.32,
  },
  {
    title: '絲綢與瓷器商潮',
    description: '地中海與波斯貴族競逐東方織錦與青瓷，紡織品市價大漲！',
    category: 'textile',
    multiplier: 1.34,
  },
  {
    title: '列強整軍軍械熱銷',
    description: '東西各國擴充武備，精鐵兵器、大馬士革鋼與東瀛名刀價格看俏。',
    category: 'metal_craft',
    multiplier: 1.3,
  },
  {
    title: '宮廷珍寶香料盛會',
    description: '天竺胡椒、阿拉伯乳香與威尼斯玻璃於絲路各大都市供不應求。',
    category: 'luxury',
    multiplier: 1.33,
  },
  {
    title: '名茶佳釀秋實豐市',
    description: '蜀茶、高麗人蔘與法蘭西葡萄酒於各地酒館熱賣。',
    category: 'agriculture',
    multiplier: 1.28,
  },
  {
    title: '書院典籍求知風氣',
    description: '撒馬爾罕紙張、和田玉卷與古典測繪手稿身價倍增。',
    category: 'knowledge',
    multiplier: 1.3,
  },
];

export const SEASONAL_GRAIN_EVENTS: Record<Season, GrainMarketEvent[]> = {
  spring: [
    {
      id: 'spring_drought',
      title: '春旱缺雨',
      description: '開春久旱未雨，春耕播種受阻，各地糧商趁機抬高穀價。',
      priceMultiplier: 1.28,
      stockMultiplier: 0.78,
      kind: 'disaster',
    },
    {
      id: 'spring_thaw_boom',
      title: '風調雨順',
      description: '冰雪早融、春雨及時，去歲餘糧湧入市集，糧價略見平緩。',
      priceMultiplier: 0.9,
      stockMultiplier: 1.15,
      kind: 'bumper',
    },
  ],
  summer: [
    {
      id: 'summer_flood',
      title: '江河汛澇',
      description: '盛夏暴雨成災，大河沿岸良田被淹、漕運受阻，米價驟升。',
      priceMultiplier: 1.35,
      stockMultiplier: 0.72,
      kind: 'disaster',
    },
    {
      id: 'summer_locust',
      title: '蝗災肆虐',
      description: '蔽日蝗群過境，青苗啃食殆盡，各城糧市供不應求、價格飆漲！',
      priceMultiplier: 1.48,
      stockMultiplier: 0.62,
      kind: 'disaster',
    },
  ],
  autumn: [
    {
      id: 'autumn_bumper',
      title: '歐亞大豐收',
      description: '風調雨順五穀豐登，新穀堆積如山，各地糧市供過於求而大幅回落。',
      priceMultiplier: 0.76,
      stockMultiplier: 1.35,
      kind: 'bumper',
    },
    {
      id: 'autumn_drought',
      title: '秋旱歉收',
      description: '入秋久旱，原本期待的秋收大減，糧倉吃緊、市價逆勢上揚。',
      priceMultiplier: 1.3,
      stockMultiplier: 0.74,
      kind: 'disaster',
    },
  ],
  winter: [
    {
      id: 'winter_blizzard',
      title: '嚴冬雪災',
      description: '大雪封道、朔風凜冽，運糧車隊難以通行，冬季糧價節節攀升。',
      priceMultiplier: 1.4,
      stockMultiplier: 0.68,
      kind: 'disaster',
    },
    {
      id: 'winter_mild',
      title: '暖冬倉實',
      description: '今冬氣候溫和、道途暢通，商販踴躍運糧入市，價格較往年平抑。',
      priceMultiplier: 0.88,
      stockMultiplier: 1.15,
      kind: 'bumper',
    },
  ],
};

function deterministicWave(seed: number): number {
  const s = Math.sin(seed * 12.9898) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * Generates seasonal commodity prices, active market trends, and decays local supply saturation.
 */
export function createMarketState(
  season: Season,
  turn: number,
  prevSupply: Record<string, number> = {}
): MarketState {
  // Decay local supply saturation by 1 each season
  const recentSupply: Record<string, number> = {};
  for (const [key, val] of Object.entries(prevSupply)) {
    if (val > 1) {
      recentSupply[key] = val - 1;
    }
  }

  // Pick 2 active market trends deterministically for this season
  const primaryIdx =
    season === 'winter'
      ? 0
      : season === 'summer'
        ? 3
        : (turn - 1) % SEASONAL_TREND_POOL.length;
  const secondaryIdx = (primaryIdx + 2 + (turn % 2)) % SEASONAL_TREND_POOL.length;
  const trends: MarketTrend[] = [
    SEASONAL_TREND_POOL[primaryIdx],
    SEASONAL_TREND_POOL[secondaryIdx === primaryIdx ? (primaryIdx + 1) % SEASONAL_TREND_POOL.length : secondaryIdx],
  ];

  const priceMultipliers = {} as Record<SpecialtyId, number>;
  SPECIALTY_ORDER.forEach((id, idx) => {
    const spec = SPECIALTIES[id];
    const wave = (deterministicWave(turn * 37 + idx * 13) - 0.5) * 0.2; // -0.10 to +0.10
    let mult = 1.0 + wave;

    if (spec.peakSeason === season) {
      mult += 0.16;
    }

    for (const trend of trends) {
      if (trend.category && trend.category === spec.category) {
        mult *= trend.multiplier;
      } else if (trend.specialtyIds?.includes(id)) {
        mult *= trend.multiplier;
      }
    }

    priceMultipliers[id] = Math.round(Math.max(0.75, Math.min(1.48, mult)) * 100) / 100;
  });

  let grainEvent: GrainMarketEvent | null = null;
  if (turn > 1) {
    const grainRoll = deterministicWave(turn * 71 + 19);
    if (grainRoll < 0.55) {
      const pool = SEASONAL_GRAIN_EVENTS[season];
      const idx = Math.floor(deterministicWave(turn * 113 + 7) * pool.length) % pool.length;
      grainEvent = pool[idx];
    }
  }

  return {
    priceMultipliers,
    trends,
    recentSupply,
    grainEvent,
  };
}

export const CARAVAN_COST = {
  gold: 160,
  food: 80,
  maxPerFaction: 6,
  baseSpeed: 11,
} as const;

export type SpecialImprovementType = Extract<
  ImprovementType,
  'caravanserai' | 'irrigation_canal' | 'horse_breeding' | 'citadel'
>;

export interface SpecialBuildingUnlockDef {
  id: SpecialImprovementType;
  label: string;
  requirements: Partial<CultureLevels>;
  effectSummary: string;
}

export const SPECIAL_BUILDING_UNLOCKS: Record<SpecialImprovementType, SpecialBuildingUnlockDef> = {
  caravanserai: {
    id: 'caravanserai',
    label: '絲路驛站',
    requirements: { commerce: 60 },
    effectSummary: '兼具道路功能（移動 0.5）與商隊加速補給，鄰近都市每季金 +75、商路收益 +15%。',
  },
  irrigation_canal: {
    id: 'irrigation_canal',
    label: '大運河水利',
    requirements: { agriculture: 65 },
    effectSummary: '鄰近都市每季糧 +95（受季節影響）且大幅提升人口成長與農業文化。',
  },
  horse_breeding: {
    id: 'horse_breeding',
    label: '皇家牧馬場',
    requirements: { pasture: 65 },
    effectSummary: '鄰近都市每季糧 +60、金 +45，培育良駒並累積牧畜與戰術文化。',
  },
  citadel: {
    id: 'citadel',
    label: '石造要塞',
    requirements: { architecture: 65 },
    effectSummary: '鞏固邊境治安，鄰近都市每季金 +25、民忠穩定提升並增長建築文化。',
  },
};
