import type { CultureId, MapStyleId } from '../types/game';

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
  khwarazm: '/assets/portraits/khwarazm.jpg',
  europe: '/assets/portraits/europe.jpg',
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
