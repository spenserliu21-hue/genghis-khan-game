import { describe, expect, it } from 'vitest';
import { MAP_STYLE_ORDER, MAP_STYLE_PICKER_ORDER, MAP_STYLES } from '../data/assets';

// 2027-01-01 使用者決定：風格 E／F 從選單隱藏（E／F 地圖範圍與其他風格不同，有城市會落在海上），檔案留著。
describe('地圖風格選單隱藏 E／F', () => {
  it('選單只列 6 種風格，不含 style_e／style_f，順序不變', () => {
    expect(MAP_STYLE_PICKER_ORDER).toEqual([
      'style_a',
      'style_b',
      'style_c',
      'style_d',
      'style_g',
      'style_h',
    ]);
    expect(MAP_STYLE_PICKER_ORDER).not.toContain('style_e');
    expect(MAP_STYLE_PICKER_ORDER).not.toContain('style_f');
  });

  it('選單裡的每一種都在 MAP_STYLES 有定義', () => {
    for (const id of MAP_STYLE_PICKER_ORDER) {
      expect(MAP_STYLES[id]).toBeDefined();
      expect(MAP_STYLES[id].texturePath).toBeTruthy();
    }
  });

  it('MAP_STYLE_ORDER 維持 8 種不動（舊存檔相容）', () => {
    expect(MAP_STYLE_ORDER).toEqual([
      'style_a',
      'style_b',
      'style_c',
      'style_d',
      'style_e',
      'style_f',
      'style_g',
      'style_h',
    ]);
  });

  it('MAP_STYLES 仍保留 style_e／style_f（舊存檔用 E／F 仍可渲染）', () => {
    expect(MAP_STYLES.style_e).toBeDefined();
    expect(MAP_STYLES.style_f).toBeDefined();
    expect(MAP_STYLES.style_e.texturePath).toBe('/assets/maps/eurasia_style_e.jpg');
    expect(MAP_STYLES.style_f.texturePath).toBe('/assets/maps/eurasia_style_e.jpg');
  });
});
