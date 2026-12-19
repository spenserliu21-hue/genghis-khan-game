import type { CultureId, GeneralGender, MapStyleId, RegionTag } from '../types/game';

export const CITY_BANNERS: Record<CultureId, string> = {
  mongol: '/assets/cities/mongol.jpg',
  chinese: '/assets/cities/chinese.jpg',
  islamic: '/assets/cities/islamic.jpg',
  european: '/assets/cities/european.jpg',
};

export const RULER_PORTRAITS: Record<string, string> = {
  mongol: '/assets/portraits/mongol.jpg',
  jin: '/assets/portraits/jin.jpg',
  song: '/assets/portraits/song.svg',
  xia: '/assets/portraits/xia.jpg',
  kamakura: '/assets/portraits/kamakura.svg',
  goryeo: '/assets/portraits/goryeo.svg',
  delhi: '/assets/portraits/delhi.svg',
  khwarazm: '/assets/portraits/khwarazm.jpg',
  europe: '/assets/portraits/europe.jpg',
  east_europe: '/assets/portraits/east_europe.svg',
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
  { id: 'custom_01', url: '/assets/portraits/custom/custom_01.svg', label: '草原大汗', region: 'mongol', gender: 'male' },
  { id: 'custom_02', url: '/assets/portraits/custom/custom_02.svg', label: '蒙古少將', region: 'mongol', gender: 'male' },
  { id: 'custom_03', url: '/assets/portraits/custom/custom_03.svg', label: '草原王妃', region: 'mongol', gender: 'female' },
  { id: 'custom_04', url: '/assets/portraits/custom/custom_04.svg', label: '草原謀臣', region: 'mongol', gender: 'male' },
  { id: 'custom_05', url: '/assets/portraits/custom/custom_05.svg', label: '中原鐵將', region: 'chinese', gender: 'male' },
  { id: 'custom_06', url: '/assets/portraits/custom/custom_06.svg', label: '華夏名相', region: 'chinese', gender: 'male' },
  { id: 'custom_07', url: '/assets/portraits/custom/custom_07.svg', label: '天朝皇胄', region: 'chinese', gender: 'male' },
  { id: 'custom_08', url: '/assets/portraits/custom/custom_08.svg', label: '巾幗女將', region: 'chinese', gender: 'female' },
  { id: 'custom_09', url: '/assets/portraits/custom/custom_09.svg', label: '鎌倉名將', region: 'japanese', gender: 'male' },
  { id: 'custom_10', url: '/assets/portraits/custom/custom_10.svg', label: '東瀛武士', region: 'japanese', gender: 'male' },
  { id: 'custom_11', url: '/assets/portraits/custom/custom_11.svg', label: '大和女武', region: 'japanese', gender: 'female' },
  { id: 'custom_12', url: '/assets/portraits/custom/custom_12.svg', label: '高麗統帥', region: 'korean', gender: 'male' },

  // Sheet 2: South/Central Asia & Islamic World (13-24)
  { id: 'custom_13', url: '/assets/portraits/custom/custom_13.svg', label: '德里蘇丹', region: 'indian', gender: 'male' },
  { id: 'custom_14', url: '/assets/portraits/custom/custom_14.svg', label: '拉傑普特', region: 'indian', gender: 'male' },
  { id: 'custom_15', url: '/assets/portraits/custom/custom_15.svg', label: '天竺女王', region: 'indian', gender: 'female' },
  { id: 'custom_16', url: '/assets/portraits/custom/custom_16.svg', label: '戰象都督', region: 'indian', gender: 'male' },
  { id: 'custom_17', url: '/assets/portraits/custom/custom_17.svg', label: '波斯賢相', region: 'islamic', gender: 'male' },
  { id: 'custom_18', url: '/assets/portraits/custom/custom_18.svg', label: '波斯騎將', region: 'islamic', gender: 'male' },
  { id: 'custom_19', url: '/assets/portraits/custom/custom_19.svg', label: '沙漠埃米爾', region: 'islamic', gender: 'male' },
  { id: 'custom_20', url: '/assets/portraits/custom/custom_20.svg', label: '馬穆魯克', region: 'islamic', gender: 'male' },
  { id: 'custom_21', url: '/assets/portraits/custom/custom_21.svg', label: '新月公主', region: 'islamic', gender: 'female' },
  { id: 'custom_22', url: '/assets/portraits/custom/custom_22.svg', label: '秘境斥候', region: 'islamic', gender: 'male' },
  { id: 'custom_23', url: '/assets/portraits/custom/custom_23.svg', label: '絲路巨賈', region: 'islamic', gender: 'male' },
  { id: 'custom_24', url: '/assets/portraits/custom/custom_24.svg', label: '雪域高僧', region: 'frontier', gender: 'male' },

  // Sheet 3: Western & Eastern Europe (25-35)
  { id: 'custom_25', url: '/assets/portraits/custom/custom_25.svg', label: '西歐君王', region: 'west_europe', gender: 'male' },
  { id: 'custom_26', url: '/assets/portraits/custom/custom_26.svg', label: '聖殿騎士', region: 'west_europe', gender: 'male' },
  { id: 'custom_27', url: '/assets/portraits/custom/custom_27.svg', label: '歐陸王后', region: 'west_europe', gender: 'female' },
  { id: 'custom_28', url: '/assets/portraits/custom/custom_28.svg', label: '威尼斯總督', region: 'west_europe', gender: 'male' },
  { id: 'custom_29', url: '/assets/portraits/custom/custom_29.svg', label: '樞機學者', region: 'west_europe', gender: 'male' },
  { id: 'custom_30', url: '/assets/portraits/custom/custom_30.svg', label: '重步隊長', region: 'west_europe', gender: 'male' },
  { id: 'custom_31', url: '/assets/portraits/custom/custom_31.svg', label: '紫袍皇帝', region: 'east_europe', gender: 'male' },
  { id: 'custom_32', url: '/assets/portraits/custom/custom_32.svg', label: '羅斯大公', region: 'east_europe', gender: 'male' },
  { id: 'custom_33', url: '/assets/portraits/custom/custom_33.svg', label: '東歐波雅爾', region: 'east_europe', gender: 'male' },
  { id: 'custom_34', url: '/assets/portraits/custom/custom_34.svg', label: '高加索女王', region: 'east_europe', gender: 'female' },
  { id: 'custom_35', url: '/assets/portraits/custom/custom_35.svg', label: '翡翠公主', region: 'west_europe', gender: 'female' },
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
  southeast_asia: '東南亞',
  frontier: '邊疆四方',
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

export const MAP_STYLE_ORDER: MapStyleId[] = ['style_a', 'style_b', 'style_c', 'style_d'];

export const MAP_STYLES: Record<MapStyleId, MapStyleDef> = {
  style_a: {
    id: 'style_a',
    name: '風格 A · 寫實衛星立體地形',
    shortName: 'A 寫實',
    subtitle: '高解析衛星空拍地貌、積雪山稜與湛藍海域',
    texturePath: '/assets/maps/eurasia_style_a.jpg',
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
    texturePath: '/assets/maps/eurasia_style_b.jpg',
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
    texturePath: '/assets/maps/eurasia_style_c.jpg',
    reliefScale: 1.05,
    fogColor: '#a6bab2',
    bgColor: '#7b948b',
    waterTint: '#366873',
  },
  style_d: {
    id: 'style_d',
    name: '風格 D · 帝國兵棋立體沙盤',
    shortName: 'D 沙盤',
    subtitle: '胡桃木與青銅雕刻質感、高聳浮雕與深藍釉彩海域',
    texturePath: '/assets/maps/eurasia_style_d.jpg',
    reliefScale: 1.38,
    fogColor: '#6a5d4a',
    bgColor: '#3f372d',
    waterTint: '#113c59',
  },
};
