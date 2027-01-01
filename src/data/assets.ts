import type { CultureId, GeneralGender, MapStyleId, RegionTag } from '../types/game';
import { assetUrl } from '../utils/assetPath';

/**
 * 十三大文化圈 3D 等距寫實風格圖（Phase 3B-14 上地圖）。
 * 來源：~/workspace/imagine_media/ 的 3D 預覽圖，經人工逐張辨認後
 * 縮放至 800px、存入 public/assets/cultures/，檔名即文化 id。
 * 城市橫幅（CITY_BANNERS）與 2D／3D 地圖文化主視覺皆取自此表。
 */
export const CULTURE_ART: Record<CultureId, string> = {
  mongol: assetUrl('/assets/cultures/mongol.webp'),
  north_chinese: assetUrl('/assets/cultures/north_chinese.webp'),
  south_chinese: assetUrl('/assets/cultures/south_chinese.webp'),
  islamic: assetUrl('/assets/cultures/islamic.webp'),
  indian: assetUrl('/assets/cultures/indian.webp'),
  japanese: assetUrl('/assets/cultures/japanese.webp'),
  southeast: assetUrl('/assets/cultures/southeast.webp'),
  west_european: assetUrl('/assets/cultures/west_european.webp'),
  east_european: assetUrl('/assets/cultures/east_european.webp'),
  byzantine: assetUrl('/assets/cultures/byzantine.webp'),
  egyptian: assetUrl('/assets/cultures/egyptian.webp'),
  north_european: assetUrl('/assets/cultures/north_european.webp'),
  korean: assetUrl('/assets/cultures/korean.webp'),
  // v11: 西非圈專屬圖（蘇丹—薩赫勒泥磚城、尼日河、金鹽駝隊）。
  west_african: assetUrl('/assets/cultures/west_african.webp'),
};

export const CITY_BANNERS: Record<CultureId, string> = {
  ...CULTURE_ART,
};

/**
 * 9 種可建設施的 3D 等距寫實風格圖（一種一張，先不做每種乘上
 * 13 文化圈的變體）。來源：2026-12-20 生成的設施／建築加道路圖
 *（~/workspace/imagine_media/）人工辨認後裁切、縮放至 800px，
 * 存入 public/assets/improvements/，檔名即設施 id；要塞圖為
 * 2026-12-21 依同一風格新生成。3D 地圖設施看板（見
 * src/utils/improvementBoard.ts）取自此表。
 * 農田取雙格圖左半（麥田）、牧場取雙格圖左半（綿羊）、村落取
 * 單格村落圖、市場取雙格圖左半（攤位）、學堂取雙格圖左半
 *（希臘神殿）、絲路驛站取雙格圖右半（庭院駱駝）、大運河水利
 * 取雙格圖右半（水車運河）、皇家牧馬場取雙格圖右半（馬廄）、
 * 石造要塞取新生成的要塞圖。
 */
export const IMPROVEMENT_ART: Record<
  Exclude<import('../types/game').ImprovementType, 'none'>,
  string
> = {
  farm: assetUrl('/assets/improvements/farm.webp'),
  pasture: assetUrl('/assets/improvements/pasture.webp'),
  village: assetUrl('/assets/improvements/village.webp'),
  market: assetUrl('/assets/improvements/market.webp'),
  academy: assetUrl('/assets/improvements/academy.webp'),
  caravanserai: assetUrl('/assets/improvements/caravanserai.webp'),
  irrigation_canal: assetUrl('/assets/improvements/irrigation_canal.webp'),
  horse_breeding: assetUrl('/assets/improvements/horse_breeding.webp'),
  citadel: assetUrl('/assets/improvements/citadel.webp'),
};

/**
 * 風格 F 專用設施貼圖（第 6 種地圖風格，2026-12-21 v9 追加）：
 * 除農田外的 8 種設施改為「一棟大型建築物代表」的單棟圖
 *（`public/assets/improvements/f/*.webp`，已去背羽化）；
 * 農田維持現有麥田圖，風格 F 的 farm 直接沿用共用的 farm.webp。
 * A–E 風格仍用上方的 IMPROVEMENT_ART（場景式設施圖）；
 * 只有選風格 F 時才用這組圖（見 improvementArt.ts 的 variant）。
 */
export const IMPROVEMENT_ART_STYLE_F: Record<
  Exclude<import('../types/game').ImprovementType, 'none'>,
  string
> = {
  farm: assetUrl('/assets/improvements/farm.webp'),
  pasture: assetUrl('/assets/improvements/f/pasture.webp'),
  village: assetUrl('/assets/improvements/f/village.webp'),
  market: assetUrl('/assets/improvements/f/market.webp'),
  academy: assetUrl('/assets/improvements/f/academy.webp'),
  caravanserai: assetUrl('/assets/improvements/f/caravanserai.webp'),
  irrigation_canal: assetUrl('/assets/improvements/f/irrigation_canal.webp'),
  horse_breeding: assetUrl('/assets/improvements/f/horse_breeding.webp'),
  citadel: assetUrl('/assets/improvements/f/citadel.webp'),
};

/**
 * 37 則事件配圖（Phase 3C 劇場）。
 * 歷史事件 EV-01～EV-24、季節奇遇 SE-01～SE-13 各一張，寫實歷史油畫風、
 * 寬 800px webp，存入 public/assets/events/，檔名即事件 id。
 * 遊戲內事件視窗（EventChoiceModal／EncounterChoiceModal）與標題畫面
 * 事件劇場瀏覽器共用同一份對照表，另見 src/utils/eventArt.ts。
 */
export const EVENT_ART: Record<string, string> = {
  'EV-01': assetUrl('/assets/events/EV-01.webp'),
  'EV-02': assetUrl('/assets/events/EV-02.webp'),
  'EV-03': assetUrl('/assets/events/EV-03.webp'),
  'EV-04': assetUrl('/assets/events/EV-04.webp'),
  'EV-05': assetUrl('/assets/events/EV-05.webp'),
  'EV-06': assetUrl('/assets/events/EV-06.webp'),
  'EV-07': assetUrl('/assets/events/EV-07.webp'),
  'EV-08': assetUrl('/assets/events/EV-08.webp'),
  'EV-09': assetUrl('/assets/events/EV-09.webp'),
  'EV-10': assetUrl('/assets/events/EV-10.webp'),
  'EV-11': assetUrl('/assets/events/EV-11.webp'),
  'EV-12': assetUrl('/assets/events/EV-12.webp'),
  'EV-13': assetUrl('/assets/events/EV-13.webp'),
  'EV-14': assetUrl('/assets/events/EV-14.webp'),
  'EV-15': assetUrl('/assets/events/EV-15.webp'),
  'EV-16': assetUrl('/assets/events/EV-16.webp'),
  'EV-17': assetUrl('/assets/events/EV-17.webp'),
  'EV-18': assetUrl('/assets/events/EV-18.webp'),
  'EV-19': assetUrl('/assets/events/EV-19.webp'),
  'EV-20': assetUrl('/assets/events/EV-20.webp'),
  'EV-21': assetUrl('/assets/events/EV-21.webp'),
  'EV-22': assetUrl('/assets/events/EV-22.webp'),
  'EV-23': assetUrl('/assets/events/EV-23.webp'),
  'EV-24': assetUrl('/assets/events/EV-24.webp'),
  'SE-01': assetUrl('/assets/events/SE-01.webp'),
  'SE-02': assetUrl('/assets/events/SE-02.webp'),
  'SE-03': assetUrl('/assets/events/SE-03.webp'),
  'SE-04': assetUrl('/assets/events/SE-04.webp'),
  'SE-05': assetUrl('/assets/events/SE-05.webp'),
  'SE-06': assetUrl('/assets/events/SE-06.webp'),
  'SE-07': assetUrl('/assets/events/SE-07.webp'),
  'SE-08': assetUrl('/assets/events/SE-08.webp'),
  'SE-09': assetUrl('/assets/events/SE-09.webp'),
  'SE-10': assetUrl('/assets/events/SE-10.webp'),
  'SE-11': assetUrl('/assets/events/SE-11.webp'),
  'SE-12': assetUrl('/assets/events/SE-12.webp'),
  'SE-13': assetUrl('/assets/events/SE-13.webp'),
};

/**
 * 橫幅載入失敗時的備援圖（舊的佔位圖仍保留在 public/assets/cities/，
 * 只做備援，不再是任何文化圈的主視覺）。
 */
export const CULTURE_BANNER_FALLBACK: Record<CultureId, string> = {
  mongol: assetUrl('/assets/cities/mongol.jpg'),
  north_chinese: assetUrl('/assets/cities/chinese.jpg'),
  south_chinese: assetUrl('/assets/cities/chinese.jpg'),
  islamic: assetUrl('/assets/cities/islamic.jpg'),
  west_european: assetUrl('/assets/cities/european.jpg'),
  east_european: assetUrl('/assets/cities/european.jpg'),
  byzantine: assetUrl('/assets/cities/european.jpg'),
  egyptian: assetUrl('/assets/cities/islamic.jpg'),
  indian: assetUrl('/assets/cities/islamic.jpg'),
  japanese: assetUrl('/assets/cities/chinese.jpg'),
  southeast: assetUrl('/assets/cities/chinese.jpg'),
  north_european: assetUrl('/assets/cities/european.jpg'),
  korean: assetUrl('/assets/cities/chinese.jpg'),
  // v11: 西非圈專屬橫幅（尼日河畔泥磚城金色黃昏）。
  west_african: assetUrl('/assets/cities/west_african.jpg'),
};

export const RULER_PORTRAITS: Record<string, string> = {
  mongol: assetUrl('/assets/portraits/mongol.jpg'),
  jin: assetUrl('/assets/portraits/jin.jpg'),
  song: assetUrl('/assets/portraits/song.jpg'),
  xia: assetUrl('/assets/portraits/xia.jpg'),
  kamakura: assetUrl('/assets/portraits/kamakura.jpg'),
  goryeo: assetUrl('/assets/portraits/goryeo.jpg'),
  delhi: assetUrl('/assets/portraits/delhi.jpg'),
  khwarazm: assetUrl('/assets/portraits/khwarazm.jpg'),
  europe: assetUrl('/assets/portraits/europe.jpg'),
  east_europe: assetUrl('/assets/portraits/east_europe.jpg'),
  southeast: assetUrl('/assets/portraits/southeast.jpg'),
  frontier: assetUrl('/assets/portraits/frontier.jpg'),
  north_europe: assetUrl('/assets/portraits/north_europe.jpg'),
  // v11: 穆瓦希德／馬里君主專屬頭像（馬格里布安達盧西亞君主／曼薩金飾）。
  almohad: assetUrl('/assets/portraits/almohad.jpg'),
  mali: assetUrl('/assets/portraits/mali.jpg'),
};

export interface CustomPortraitDef {
  id: string;
  url: string;
  label: string;
  region: RegionTag;
  gender: GeneralGender;
}

export const CUSTOM_PORTRAITS: CustomPortraitDef[] = [
  // Sheet 1: East Asia & Steppe (1-12)
  { id: 'custom_01', url: assetUrl('/assets/portraits/custom/custom_01.jpg'), label: '草原大汗', region: 'mongol', gender: 'male' },
  { id: 'custom_02', url: assetUrl('/assets/portraits/custom/custom_02.jpg'), label: '蒙古少將', region: 'mongol', gender: 'male' },
  { id: 'custom_03', url: assetUrl('/assets/portraits/custom/custom_03.jpg'), label: '草原王妃', region: 'mongol', gender: 'female' },
  { id: 'custom_04', url: assetUrl('/assets/portraits/custom/custom_04.jpg'), label: '草原謀臣', region: 'mongol', gender: 'male' },
  { id: 'custom_05', url: assetUrl('/assets/portraits/custom/custom_05.jpg'), label: '中原鐵將', region: 'chinese', gender: 'male' },
  { id: 'custom_06', url: assetUrl('/assets/portraits/custom/custom_06.jpg'), label: '華夏名相', region: 'chinese', gender: 'male' },
  { id: 'custom_07', url: assetUrl('/assets/portraits/custom/custom_07.jpg'), label: '天朝皇胄', region: 'chinese', gender: 'male' },
  { id: 'custom_08', url: assetUrl('/assets/portraits/custom/custom_08.jpg'), label: '巾幗女將', region: 'chinese', gender: 'female' },
  { id: 'custom_09', url: assetUrl('/assets/portraits/custom/custom_09.jpg'), label: '鎌倉名將', region: 'japanese', gender: 'male' },
  { id: 'custom_10', url: assetUrl('/assets/portraits/custom/custom_10.jpg'), label: '東瀛武士', region: 'japanese', gender: 'male' },
  { id: 'custom_11', url: assetUrl('/assets/portraits/custom/custom_11.jpg'), label: '大和女武', region: 'japanese', gender: 'female' },
  { id: 'custom_12', url: assetUrl('/assets/portraits/custom/custom_12.jpg'), label: '高麗統帥', region: 'korean', gender: 'male' },

  // Sheet 2: South/Central Asia & Islamic World (13-24)
  { id: 'custom_13', url: assetUrl('/assets/portraits/custom/custom_13.jpg'), label: '德里蘇丹', region: 'indian', gender: 'male' },
  { id: 'custom_14', url: assetUrl('/assets/portraits/custom/custom_14.jpg'), label: '拉傑普特', region: 'indian', gender: 'male' },
  { id: 'custom_15', url: assetUrl('/assets/portraits/custom/custom_15.jpg'), label: '天竺女王', region: 'indian', gender: 'female' },
  { id: 'custom_16', url: assetUrl('/assets/portraits/custom/custom_16.jpg'), label: '戰象都督', region: 'indian', gender: 'male' },
  { id: 'custom_17', url: assetUrl('/assets/portraits/custom/custom_17.jpg'), label: '波斯賢相', region: 'islamic', gender: 'male' },
  { id: 'custom_18', url: assetUrl('/assets/portraits/custom/custom_18.jpg'), label: '波斯騎將', region: 'islamic', gender: 'male' },
  { id: 'custom_19', url: assetUrl('/assets/portraits/custom/custom_19.jpg'), label: '沙漠埃米爾', region: 'islamic', gender: 'male' },
  { id: 'custom_20', url: assetUrl('/assets/portraits/custom/custom_20.jpg'), label: '馬穆魯克', region: 'islamic', gender: 'male' },
  { id: 'custom_21', url: assetUrl('/assets/portraits/custom/custom_21.jpg'), label: '新月公主', region: 'islamic', gender: 'female' },
  { id: 'custom_22', url: assetUrl('/assets/portraits/custom/custom_22.jpg'), label: '秘境斥候', region: 'islamic', gender: 'male' },
  { id: 'custom_23', url: assetUrl('/assets/portraits/custom/custom_23.jpg'), label: '絲路巨賈', region: 'islamic', gender: 'male' },
  { id: 'custom_24', url: assetUrl('/assets/portraits/custom/custom_24.jpg'), label: '雪域高僧', region: 'frontier', gender: 'male' },

  // Sheet 3: Western & Eastern Europe (25-35)
  { id: 'custom_25', url: assetUrl('/assets/portraits/custom/custom_25.jpg'), label: '西歐君王', region: 'west_europe', gender: 'male' },
  { id: 'custom_26', url: assetUrl('/assets/portraits/custom/custom_26.jpg'), label: '聖殿騎士', region: 'west_europe', gender: 'male' },
  { id: 'custom_27', url: assetUrl('/assets/portraits/custom/custom_27.jpg'), label: '歐陸王后', region: 'west_europe', gender: 'female' },
  { id: 'custom_28', url: assetUrl('/assets/portraits/custom/custom_28.jpg'), label: '威尼斯總督', region: 'west_europe', gender: 'male' },
  { id: 'custom_29', url: assetUrl('/assets/portraits/custom/custom_29.jpg'), label: '樞機學者', region: 'west_europe', gender: 'male' },
  { id: 'custom_30', url: assetUrl('/assets/portraits/custom/custom_30.jpg'), label: '重步隊長', region: 'west_europe', gender: 'male' },
  { id: 'custom_31', url: assetUrl('/assets/portraits/custom/custom_31.jpg'), label: '紫袍皇帝', region: 'east_europe', gender: 'male' },
  { id: 'custom_32', url: assetUrl('/assets/portraits/custom/custom_32.jpg'), label: '羅斯大公', region: 'east_europe', gender: 'male' },
  { id: 'custom_33', url: assetUrl('/assets/portraits/custom/custom_33.jpg'), label: '東歐波雅爾', region: 'east_europe', gender: 'male' },
  { id: 'custom_34', url: assetUrl('/assets/portraits/custom/custom_34.jpg'), label: '高加索女王', region: 'east_europe', gender: 'female' },
  { id: 'custom_35', url: assetUrl('/assets/portraits/custom/custom_35.jpg'), label: '翡翠公主', region: 'west_europe', gender: 'female' },

  // Sheet 4: West Africa / Mali & Sahel (36-43)
  { id: 'custom_36', url: assetUrl('/assets/portraits/custom/custom_36.jpg'), label: '曼丁戈騎將', region: 'west_africa', gender: 'male' },
  { id: 'custom_37', url: assetUrl('/assets/portraits/custom/custom_37.jpg'), label: '馬里王族', region: 'west_africa', gender: 'male' },
  { id: 'custom_38', url: assetUrl('/assets/portraits/custom/custom_38.jpg'), label: '薩赫勒猛將', region: 'west_africa', gender: 'male' },
  { id: 'custom_39', url: assetUrl('/assets/portraits/custom/custom_39.jpg'), label: '西非史詩賢者', region: 'west_africa', gender: 'male' },
  { id: 'custom_40', url: assetUrl('/assets/portraits/custom/custom_40.jpg'), label: '尼日河巨賈', region: 'west_africa', gender: 'male' },
  { id: 'custom_41', url: assetUrl('/assets/portraits/custom/custom_41.jpg'), label: '曼丁戈弓手', region: 'west_africa', gender: 'male' },
  { id: 'custom_42', url: assetUrl('/assets/portraits/custom/custom_42.jpg'), label: '馬里王太后', region: 'west_africa', gender: 'female' },
  { id: 'custom_43', url: assetUrl('/assets/portraits/custom/custom_43.jpg'), label: '薩赫勒女將', region: 'west_africa', gender: 'female' },
];

export const REGION_LABELS: Record<RegionTag, string> = {
  mongol: '蒙古草原',
  chinese: '中華',
  japanese: '日本鎌倉',
  korean: '高麗',
  indian: '印度',
  islamic: '伊斯蘭',
  west_europe: '西歐',
  east_europe: '東歐羅斯',
  north_europe: '北歐',
  southeast_asia: '東南亞',
  frontier: '邊疆四方',
  north_africa: '北非',
  west_africa: '西非',
};

export interface MapStyleDef {
  id: MapStyleId;
  name: string;
  shortName: string;
  subtitle: string;
  texturePath: string;
  reliefScale: number;
  fogColor: string;
  bgColor: string;
  waterTint: string;
}

export const MAP_STYLE_ORDER: MapStyleId[] = ['style_a', 'style_b', 'style_c', 'style_d', 'style_e', 'style_f', 'style_g', 'style_h'];

// 2027-01-01 使用者決定：風格 E／F 從選單隱藏（E／F 地圖範圍與其他風格不同，有城市會落在海上）。
// 選單（標題畫面與遊戲內切換器）只列以下 6 種；MAP_STYLES 定義、地圖圖檔、腳本與測試全部保留，
// 舊存檔用 E／F 仍可正常載入與渲染，新局選不到 E／F。
export const MAP_STYLE_PICKER_ORDER: MapStyleId[] = ['style_a', 'style_b', 'style_c', 'style_d', 'style_g', 'style_h'];

export const MAP_STYLES: Record<MapStyleId, MapStyleDef> = {
  style_a: {
    id: 'style_a',
    name: '風格 A · 寫實衛星立體地形',
    shortName: 'A 寫實',
    subtitle: '高解析衛星空拍地貌、積雪山稜與湛藍海域',
    texturePath: assetUrl('/assets/maps/eurasia_style_a.jpg'),
    reliefScale: 1.0,
    fogColor: '#8baec2',
    bgColor: '#698fa8',
    waterTint: '#1f7494',
  },
  style_b: {
    id: 'style_b',
    name: '風格 B · 歐亞羊皮紙古卷',
    shortName: 'B 古卷',
    subtitle: '復古手繪羊皮紙色調、雕刻海岸波紋與暖棕山脈',
    texturePath: assetUrl('/assets/maps/eurasia_style_b.jpg'),
    reliefScale: 0.95,
    fogColor: '#b9aa8b',
    bgColor: '#918367',
    waterTint: '#486e75',
  },
  style_c: {
    id: 'style_c',
    name: '風格 C · 青綠山水國畫',
    shortName: 'C 山水',
    subtitle: '宋韻絹本青綠設色、石綠石青層巒與淡雅水墨煙嵐',
    texturePath: assetUrl('/assets/maps/eurasia_style_c.jpg'),
    reliefScale: 1.05,
    fogColor: '#a6bab2',
    bgColor: '#7b948b',
    waterTint: '#366873',
  },
  style_d: {
    id: 'style_d',
    name: '風格 D · 十三文化繪畫與單棟建築',
    shortName: 'D 13區',
    subtitle: '4096×2048 十三文化圈合成總貼圖＋13×9 文化專屬無縫單棟建築',
    texturePath: assetUrl('/assets/maps/eurasia_style_d.jpg'),
    reliefScale: 1.0,
    fogColor: '#9ab3ba',
    bgColor: '#6f92a3',
    waterTint: '#1f6f91',
  },
  style_e: {
    id: 'style_e',
    name: '風格 E · 文化分區繪畫地形',
    shortName: 'E 分區',
    subtitle: '十三文化圈各有地形質感、暖陽繪畫筆觸與柔和分區過渡',
    texturePath: assetUrl('/assets/maps/eurasia_style_e.jpg'),
    reliefScale: 1.0,
    fogColor: '#a8b89a',
    bgColor: '#7d9b7a',
    waterTint: '#2f7d8c',
  },
  style_f: {
    id: 'style_f',
    name: '風格 F · 單棟建築繪畫地形',
    shortName: 'F 單棟',
    subtitle: '地形與風格 E 相同十三文化圈，設施改為一棟大型建築代表',
    texturePath: assetUrl('/assets/maps/eurasia_style_e.jpg'),
    reliefScale: 1.0,
    fogColor: '#a8b89a',
    bgColor: '#7d9b7a',
    waterTint: '#2f7d8c',
  },
  style_g: {
    id: 'style_g',
    name: '風格 G · 256色像素復古地形',
    shortName: 'G 像素',
    subtitle: '4096×2048 AI 手繪像素風 256 色階無損圖＋13×9 文化專屬單棟建築',
    texturePath: assetUrl('/assets/maps/eurasia_style_g.png'),
    reliefScale: 1.0,
    fogColor: '#7eb8cc',
    bgColor: '#2e5b88',
    waterTint: '#2873a8',
  },
  style_h: {
    id: 'style_h',
    name: '風格 H · 256色日光復古色帶',
    shortName: 'H 色帶',
    subtitle: '4096×2048 風格三純地形 256 色階復古色帶無損圖＋13×9 文化專屬單棟建築',
    texturePath: assetUrl('/assets/maps/eurasia_style_h.png'),
    reliefScale: 1.0,
    fogColor: '#82bfd4',
    bgColor: '#33719e',
    waterTint: '#2380b0',
  },
};
