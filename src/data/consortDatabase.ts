import type { ConsortTendency, CultureId } from '../types/game';
import { assetUrl } from '../utils/assetPath';

/** 歐亞后妃資料庫上限（日後可擴充此上限並補齊照片檔）。 */
export const CONSORT_DATABASE_LIMIT = 320;

export interface ConsortDatabaseEntry {
  id: string;
  index: number;
  name: string;
  title: string;
  culture: CultureId;
  tendency: ConsortTendency;
  photoFile: string;
  portraitUrl: string;
  initialFactionId?: string;
  /** 若為 true，代表該名妃專屬歷史事件登場（不由宴會／商人／預設配偶隨機抽走）。 */
  eventOnly?: boolean;
  initialAffection: number;
}

interface OpeningEntryDef {
  name: string;
  title: string;
  culture: CultureId;
  tendency: ConsortTendency;
  initialFactionId?: string;
  eventOnly?: boolean;
  initialAffection: number;
}

/** 開局既有 14 位史實皇后／妃子 ＋ 1 位事件限定名妃「忽蘭」（CONSORT-001 ～ CONSORT-015） */
const OPENING_ENTRIES: readonly OpeningEntryDef[] = [
  { name: '孛兒帖', title: '大皇后', culture: 'mongol', tendency: 'pasture', initialFactionId: 'mongol', initialAffection: 45 },
  { name: '忽蘭', title: '大妃', culture: 'mongol', tendency: 'tactics', eventOnly: true, initialAffection: 65 },
  { name: '徒單皇后', title: '皇后', culture: 'north_chinese', tendency: 'architecture', initialFactionId: 'jin', initialAffection: 40 },
  { name: '李師兒', title: '元妃', culture: 'north_chinese', tendency: 'art', initialFactionId: 'jin', initialAffection: 35 },
  { name: '楊桂枝', title: '恭聖皇后', culture: 'south_chinese', tendency: 'art', initialFactionId: 'song', initialAffection: 40 },
  { name: '羅皇后', title: '西夏皇后', culture: 'north_chinese', tendency: 'scholarship', initialFactionId: 'xia', initialAffection: 35 },
  { name: '坊門信子', title: '御台所', culture: 'japanese', tendency: 'art', initialFactionId: 'kamakura', initialAffection: 40 },
  { name: '安惠王后', title: '高麗王后', culture: 'korean', tendency: 'scholarship', initialFactionId: 'goryeo', initialAffection: 35 },
  { name: '沙阿·圖爾坎', title: '蘇丹王妃', culture: 'indian', tendency: 'medicine', initialFactionId: 'delhi', initialAffection: 35 },
  { name: '圖兒干可敦', title: '可敦王妃', culture: 'islamic', tendency: 'craft', initialFactionId: 'khwarazm', initialAffection: 35 },
  { name: '英格博格', title: '法蘭西王后', culture: 'west_european', tendency: 'architecture', initialFactionId: 'europe', initialAffection: 35 },
  { name: '瑪麗亞', title: '公國王妃', culture: 'east_european', tendency: 'pasture', initialFactionId: 'east_europe', initialAffection: 35 },
  { name: '譚皇后', title: '大越皇后', culture: 'southeast', tendency: 'navigation', initialFactionId: 'southeast', initialAffection: 35 },
  { name: '魯蘇丹', title: '王室貴女', culture: 'byzantine', tendency: 'art', initialFactionId: 'frontier', initialAffection: 35 },
  { name: '埃莉諾', title: '北境王妃', culture: 'north_european', tendency: 'navigation', initialFactionId: 'north_europe', initialAffection: 35 },
];

/** 各文化圈名妃庫（確保 300 位姓名完全不重複、具文化辨識度） */
const CULTURE_POOL_CONFIG: Array<{
  culture: CultureId;
  count: number;
  titles: string[];
  tendencies: ConsortTendency[];
  prefixes: string[];
  suffixes: string[];
  /** 照片副檔名（預設 svg；西非圈用寫真 webp）。 */
  photoExtension?: 'svg' | 'webp';
}> = [
  {
    culture: 'mongol',
    count: 23,
    titles: ['草原可敦', '斡耳朵妃', '金帳貴女', '長生天女'],
    tendencies: ['pasture', 'tactics', 'weapons', 'craft'],
    prefixes: ['也遂', '也速干', '亦巴合', '唆魯禾', '帖木侖', '朵列格', '察必', '阿剌', '斡兀', '烏蘭', '海迷', '阿拉', '那仁', '薩滿', '托雅', '其其', '巴雅', '烏日', '阿爾', '鄂托', '赫日', '圖婭', '額爾'],
    suffixes: ['帖尼', '格', '罕', '別吉', '倫', '朵', '蘭', '娜', '琴', '花'],
  },
  {
    culture: 'north_chinese',
    count: 22,
    titles: ['中宮貴妃', '北朝淑媛', '尚書才人', '太原名媛'],
    tendencies: ['architecture', 'scholarship', 'agriculture', 'craft'],
    prefixes: ['完顏', '耶律', '宇文', '長孫', '竇', '崔', '盧', '鄭', '王', '趙', '孫', '魏', '韓', '楊', '許', '馮', '董', '沈', '周', '宋', '謝', '劉'],
    suffixes: ['淑華', '婉清', '令儀', '若蘭', '玉容', '明月', '含煙', '靜婉', '素馨', '清照'],
  },
  {
    culture: 'south_chinese',
    count: 23,
    titles: ['江南才女', '臨安昭儀', '巴蜀麗人', '吳越名姝'],
    tendencies: ['art', 'scholarship', 'agriculture', 'medicine'],
    prefixes: ['蘇', '柳', '秦', '陸', '林', '白', '溫', '江', '顧', '葉', '程', '梅', '荷', '雲', '錦', '翠', '曉', '吟', '秋', '春', '霜', '嵐', '汐'],
    suffixes: ['菱歌', '採蓮', '惜花', '知微', '語嫣', '夢溪', '湘靈', '晴雯', '宛君', '如夢'],
  },
  {
    culture: 'islamic',
    count: 23,
    titles: ['星月貴女', '波斯王姬', '綠洲名姝', '巴格達佳麗'],
    tendencies: ['scholarship', 'medicine', 'craft', 'tactics'],
    prefixes: ['法蒂', '阿依', '萊拉', '莎拉', '雅斯', '納迪', '米拉', '紮赫', '薩米', '胡達', '達莉', '哈妮', '蘇菲', '盧娜', '瑪麗', '阿米', '拉妮', '澤娜', '菲露', '希琳', '卡米', '諾拉', '伊曼'],
    suffixes: ['瑪', '莎', '琳', '亞', '娜', '兒', '婭', '拉', '爾', '絲'],
  },
  {
    culture: 'indian',
    count: 22,
    titles: ['拉傑普特妃', '天竺蓮姬', '孔雀王女', '恒河明珠'],
    tendencies: ['art', 'medicine', 'agriculture', 'architecture'],
    prefixes: ['拉', '普', '帕', '米', '安', '薩', '卡', '迪', '塔', '希', '阿', '娜', '伊', '蘇', '瑪', '薇', '嘉', '涅', '杜', '盧', '烏', '凱'],
    suffixes: ['德維', '麗亞', '娜雅', '薇妮', '瑪拉', '莎蒂', '妮亞', '洛塔', '珊蒂', '卡莉'],
  },
  {
    culture: 'japanese',
    count: 22,
    titles: ['公家千金', '平安歌姬', '鎌倉女御', '大和撫子'],
    tendencies: ['art', 'weapons', 'craft', 'scholarship'],
    prefixes: ['藤原', '源氏', '平氏', '橘氏', '清原', '紫式', '和泉', '靜御', '北條', '細川', '近衛', '九條', '一條', '西園', '綾小', '小倉', '宇治', '吉野', '白拍', '櫻井', '葵之', '雪代'],
    suffixes: ['櫻', '楓', '雪', '葵', '椿', '螢', '栞', '琴', '香', '鶴'],
  },
  {
    culture: 'korean',
    count: 22,
    titles: ['開城尚宮', '青瓷美人', '高麗淑妃', '新羅名媛'],
    tendencies: ['scholarship', 'craft', 'medicine', 'art'],
    prefixes: ['朴氏', '金氏', '李氏', '崔氏', '鄭氏', '尹氏', '權氏', '申氏', '韓氏', '姜氏', '宋氏', '徐氏', '柳氏', '洪氏', '趙氏', '張氏', '南氏', '文氏', '高氏', '白氏', '安氏', '梁氏'],
    suffixes: ['淑姬', '明玉', '善德', '恩惠', '秀蓮', '靜雅', '貞淑', '彩雲', '慧琳', '嘉英'],
  },
  {
    culture: 'southeast',
    count: 22,
    titles: ['南海明珠', '椰林王女', '吳哥神妃', '大越昭容'],
    tendencies: ['navigation', 'agriculture', 'craft', 'art'],
    prefixes: ['阮', '黎', '陳', '莫', '丁', '鄭', '潘', '鄧', '黃', '杜', '武', '吳', '張', '蘇', '佩', '達', '拉', '曼', '妮', '娜', '琳', '伊'],
    suffixes: ['蘭香', '玉蓮', '鳳仙', '芳華', '翠芝', '秋水', '明月', '海棠', '金花', '青荷'],
  },
  {
    culture: 'west_european',
    count: 22,
    titles: ['法蘭西伯爵夫人', '香檳貴婦', '城堡淑女', '威尼斯名媛'],
    tendencies: ['architecture', 'tactics', 'craft', 'art'],
    prefixes: ['布蘭', '阿德', '伊莎', '艾莉', '克萊', '瑪格', '夏洛', '露易', '維多', '凱瑟', '海倫', '茱莉', '安妮', '賽琳', '艾蜜', '菲奧', '蘿拉', '潔西', '奧莉', '碧翠', '卡蜜', '瑟蕾'],
    suffixes: ['琪', '貝拉', '諾', '麗特', '妮', '薇亞', '蓮', '絲', '蒂', '娜'],
  },
  {
    culture: 'east_european',
    count: 22,
    titles: ['基輔女公', '羅斯貴族女', '草原波雅爾女', '伏爾加美人'],
    tendencies: ['pasture', 'tactics', 'agriculture', 'weapons'],
    prefixes: ['安', '奧爾', '塔季', '伊琳', '斯韋', '葉卡', '納塔', '維拉', '柳德', '索菲', '娜斯', '阿琳', '卡琳', '達琳', '米拉', '波琳', '加琳', '莉莎', '雅娜', '拉達', '歐克', '尤利'],
    suffixes: ['娜', '嘉', '亞娜', '蓮娜', '妮婭', '絲卡', '米拉', '芙娃', '沙', '琳卡'],
  },
  {
    culture: 'byzantine',
    count: 21,
    titles: ['紫袍貴女', '金角明珠', '聖殿詠者', '愛琴女神'],
    tendencies: ['architecture', 'scholarship', 'art', 'medicine'],
    prefixes: ['狄奧', '佐伊', '艾琳', '安娜', '優多', '索菲', '海倫', '阿歷', '佩拉', '卡薩', '雅典', '克蕾', '賽奧', '瑪麗', '歐菲', '科姆', '尼基', '帕拉', '希帕', '塞拉', '伊麗'],
    suffixes: ['多拉', '妮亞', '娜', '西亞', '蒂', '拉', '莎', '絲', '雅', '琳'],
  },
  {
    culture: 'egyptian',
    count: 21,
    titles: ['尼羅河蓮妃', '開羅貴女', '青金石佳麗', '綠洲女王'],
    tendencies: ['architecture', 'medicine', 'agriculture', 'craft'],
    prefixes: ['奈菲', '莎拉', '哈特', '伊西', '哈比', '阿蒙', '塞赫', '盧克', '卡納', '薩姆', '拉尼', '達麗', '塔瑪', '巴斯', '梅莉', '納迪', '紮拉', '阿雅', '米娜', '希巴', '法拉'],
    suffixes: ['蒂', '亞', '拉', '娜', '赫特', '瑪', '塔', '莎', '妮', '兒'],
  },
  {
    culture: 'north_european',
    count: 20,
    titles: ['北境女戰士', '峽灣公主', '銀盾貴婦', '極光聖女'],
    tendencies: ['navigation', 'weapons', 'craft', 'pasture'],
    prefixes: ['阿絲', '芙蕾', '英格', '西格', '希爾', '斯文', '朗娜', '托娃', '古德', '阿斯', '艾琳', '莉芙', '凱亞', '瑪琳', '尤娜', '索爾', '達格', '赫爾', '溫迪', '瑞雅'],
    suffixes: ['特麗', '雅', '莉德', '倫', '德', '薇', '絲', '妮', '莎', '娜'],
  },
  {
    // 西非圈 20 位：寫真風格備用名（建議名，妃子池用虛構人物，非史實人物）。
    // 照片為 consort_301.webp ～ consort_320.webp。
    culture: 'west_african',
    count: 20,
    titles: ['尼日河貴女', '馬里王妃', '薩赫勒明珠', '金鹽商隊貴女'],
    tendencies: ['navigation', 'craft', 'art', 'agriculture'],
    prefixes: ['阿米娜塔', '法圖瑪塔', '杰內芭', '卡迪迪亞圖', '瑪麗亞姆', '阿瓦', '賓塔', '哈瓦', '西拉', '內內', '庫拉', '芳塔', '薩利瑪塔', '邁穆娜', '艾莎塔', '娜菲薩圖', '拉瑪塔', '阿達瑪', '薩菲亞圖', '卡迪亞圖'],
    suffixes: [''],
    photoExtension: 'webp',
  },
];

function buildConsortDatabase(): readonly ConsortDatabaseEntry[] {
  const entries: ConsortDatabaseEntry[] = [];
  const usedNames = new Set<string>();

  let index = 1;
  const pushEntry = (
    name: string,
    title: string,
    culture: CultureId,
    tendency: ConsortTendency,
    initialAffection: number,
    initialFactionId?: string,
    eventOnly?: boolean,
    photoExt: 'svg' | 'webp' = 'svg'
  ) => {
    const pad3 = String(index).padStart(3, '0');
    const photoFile = `consort_${pad3}.${photoExt}`;
    entries.push({
      id: `CONSORT-${pad3}`,
      index,
      name,
      title,
      culture,
      tendency,
      photoFile,
      portraitUrl: assetUrl(`/assets/consorts/${photoFile}`),
      ...(initialFactionId ? { initialFactionId } : {}),
      ...(eventOnly ? { eventOnly: true } : {}),
      initialAffection,
    });
    usedNames.add(name);
    index++;
  };

  // 先加入 15 位開局史實皇后／事件名妃
  for (const op of OPENING_ENTRIES) {
    pushEntry(
      op.name,
      op.title,
      op.culture,
      op.tendency,
      op.initialAffection,
      op.initialFactionId,
      op.eventOnly
    );
  }

  // 補齊其餘 285 位＋西非 20 位，總計剛好 320 位
  for (const cfg of CULTURE_POOL_CONFIG) {
    for (let i = 0; i < cfg.count && entries.length < CONSORT_DATABASE_LIMIT; i++) {
      const p = cfg.prefixes[i % cfg.prefixes.length];
      let s = cfg.suffixes[(i + Math.floor(i / cfg.prefixes.length)) % cfg.suffixes.length];
      let name = `${p}${s}`;
      let salt = 1;
      while (usedNames.has(name)) {
        s = cfg.suffixes[(i + salt) % cfg.suffixes.length];
        name = `${p}${s}${salt > cfg.suffixes.length ? salt : ''}`;
        if (usedNames.has(name)) name = `${p}${s}${salt}`;
        salt++;
      }
      const title = cfg.titles[i % cfg.titles.length];
      const tendency = cfg.tendencies[i % cfg.tendencies.length];
      const affection = 20 + (i % 4) * 5;
      pushEntry(name, title, cfg.culture, tendency, affection, undefined, undefined, cfg.photoExtension);
    }
  }

  return entries;
}

/**
 * 歐亞后妃資料庫（固定 320 位，每位對應獨立照片檔 `/assets/consorts/consort_XXX.svg` 或 `consort_3XX.webp`）。
 */
export const CONSORT_DATABASE: readonly ConsortDatabaseEntry[] = buildConsortDatabase();

export const CONSORT_DATABASE_BY_ID: ReadonlyMap<string, ConsortDatabaseEntry> = new Map(
  CONSORT_DATABASE.map((entry) => [entry.id, entry])
);

export function getConsortDatabaseEntry(id: string): ConsortDatabaseEntry | undefined {
  return CONSORT_DATABASE_BY_ID.get(id);
}
