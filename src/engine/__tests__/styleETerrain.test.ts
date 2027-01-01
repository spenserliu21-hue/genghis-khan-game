import { describe, expect, it } from 'vitest';
import { MAP_STYLES, MAP_STYLE_ORDER } from '../../data/assets';
import { CULTURES } from '../../data/cultures';
import {
  CITY_LABEL_BASE_Y,
  CITY_LABEL_CLEARANCE_ABOVE_BOARD,
  getCityBoardCenterY,
  getCityBoardSize,
  getCityLabelY,
} from '../../utils/cityBoard';
import { IMPROVEMENT_GROUND_LIFT } from '../../utils/improvementBoard';
import {
  CITY_ROAD_END_RADIUS,
  IMPROVEMENT_ROAD_END_RADIUS,
  STYLE_E_COMPOSITE_HEIGHT,
  STYLE_E_COMPOSITE_WIDTH,
  STYLE_E_ZONE_ALPHA,
  STYLE_E_ZONE_TILES,
  roadPullbackPx,
  shortenRoadSegment,
} from '../../utils/styleETerrain';

// 測試環境不用 node:fs（專案未裝 @types/node，tsc 會報錯），
// 改用 Vite 的 import.meta.glob 驗證 public/ 下的圖檔確實存在。
const zoneFiles = import.meta.glob('/public/assets/zones/*.webp', {
  eager: true,
  query: '?url',
  import: 'default',
});
const mapFiles = import.meta.glob('/public/assets/maps/*.jpg', {
  eager: true,
  query: '?url',
  import: 'default',
});

describe('風格 E · 文化分區繪畫地形（方案 b：合成總貼圖）', () => {
  it('registers style_e in MAP_STYLES and MAP_STYLE_ORDER (A–H total 8 styles)', () => {
    expect(MAP_STYLE_ORDER).toEqual(['style_a', 'style_b', 'style_c', 'style_d', 'style_e', 'style_f', 'style_g', 'style_h']);
    expect(Object.keys(MAP_STYLES)).toHaveLength(8);
    const def = MAP_STYLES.style_e;
    expect(def.texturePath).toBe('/assets/maps/eurasia_style_e.jpg');
    expect(def.reliefScale).toBe(1.0);
    expect(def.shortName).toBe('E 分區');
  });

  it('has a zone tile for all 14 cultures, on disk', () => {
    expect(Object.keys(STYLE_E_ZONE_TILES)).toHaveLength(14);
    const keys = Object.keys(zoneFiles);
    // v10：西非圈尚無專屬分區貼圖（暫用伊斯蘭圖佔位），磁碟上只有 13 張
    expect(keys).toHaveLength(13);
    for (const id of Object.keys(CULTURES)) {
      const expected = id === 'west_african' ? '/assets/zones/islamic.webp' : `/assets/zones/${id}.webp`;
      expect(STYLE_E_ZONE_TILES[id as keyof typeof STYLE_E_ZONE_TILES]).toBe(expected);
      if (id === 'west_african') continue;
      expect(
        keys.some((k) => k.endsWith(`/zones/${id}.webp`)),
        `${id} 缺少分區貼圖 /assets/zones/${id}.webp`,
      ).toBe(true);
    }
  });

  it('has the composited style-E total texture on disk', () => {
    expect(STYLE_E_COMPOSITE_WIDTH).toBe(2048);
    expect(STYLE_E_COMPOSITE_HEIGHT).toBe(1152);
    expect(STYLE_E_ZONE_ALPHA).toBeGreaterThan(0);
    expect(STYLE_E_ZONE_ALPHA).toBeLessThanOrEqual(0.5);
    expect(
      Object.keys(mapFiles).some((k) => k.endsWith('/maps/eurasia_style_e.jpg')),
      '缺少合成總貼圖 /assets/maps/eurasia_style_e.jpg',
    ).toBe(true);
  });

  it('keeps the unselected city label above neighbouring improvement boards', () => {
    // 2026-12-21 無縫修正後，鄰格設施已平鋪地面、頂端只剩離地 0.12；
    // 未選取名牌 3.1 遠高於它，不會再被農田等設施圖壓住（2026-12-21 截圖問題）。
    const improvementTop = IMPROVEMENT_GROUND_LIFT;
    expect(CITY_LABEL_BASE_Y).toBeGreaterThan(improvementTop);
    expect(getCityLabelY(0, false)).toBe(CITY_LABEL_BASE_Y);
  });

  it('raises the label above the enlarged board top when a city is selected', () => {
    for (const scale of [1, 3, 5]) {
      const size = getCityBoardSize(scale, true);
      const labelY = getCityLabelY(size, true);
      expect(labelY).toBe(getCityBoardCenterY(size) + size / 2 + CITY_LABEL_CLEARANCE_ABOVE_BOARD);
      expect(labelY).toBeGreaterThan(CITY_LABEL_BASE_Y);
    }
  });
});

describe('道路端點收縮（風格 E 道路接合修正）', () => {
  it('pulls both ends back along the segment', () => {
    const seg = shortenRoadSegment(0, 0, 100, 0, 12, 8);
    expect(seg).toEqual({ ax: 12, ay: 0, bx: 92, by: 0 });
  });

  it('pulls diagonally along the segment direction', () => {
    const seg = shortenRoadSegment(0, 0, 30, 40, 10, 0);
    expect(seg.ax).toBeCloseTo(6);
    expect(seg.ay).toBeCloseTo(8);
    expect(seg.bx).toBe(30);
    expect(seg.by).toBe(40);
  });

  it('never reverses a segment shorter than the total pullback', () => {
    const seg = shortenRoadSegment(0, 0, 10, 0, 12, 12);
    expect(seg.ax).toBeLessThanOrEqual(seg.bx);
    expect(seg.ax).toBeCloseTo(5);
    expect(seg.bx).toBeCloseTo(5);
  });

  it('leaves zero-length segments and zero pullback untouched', () => {
    expect(shortenRoadSegment(7, 7, 7, 7, 12, 12)).toEqual({ ax: 7, ay: 7, bx: 7, by: 7 });
    expect(shortenRoadSegment(0, 0, 100, 0, 0, 0)).toEqual({ ax: 0, ay: 0, bx: 100, by: 0 });
    expect(shortenRoadSegment(0, 0, 100, 0, -5, -5)).toEqual({ ax: 0, ay: 0, bx: 100, by: 0 });
  });

  it('converts world-unit radii to overlay px (4096-wide texture)', () => {
    // 4096 / 568.8889 ≈ 7.2 px 每世界單位：城市底環 1.68 → 約 12.1px，
    // 設施平鋪圖外緣 1.1 → 約 7.9px；道路線寬外框約 8.4px，收進去剛好接邊。
    expect(roadPullbackPx(CITY_ROAD_END_RADIUS, 4096, 568.8889)).toBeCloseTo(12.1, 0);
    expect(roadPullbackPx(IMPROVEMENT_ROAD_END_RADIUS, 4096, 568.8889)).toBeCloseTo(7.9, 0);
    expect(roadPullbackPx(1.68, 4096, 0)).toBe(0);
  });
});
