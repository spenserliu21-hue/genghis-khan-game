import { describe, expect, it } from 'vitest';
import { CITY_BANNERS, CULTURE_ART, CULTURE_BANNER_FALLBACK } from '../../data/assets';
import { CULTURES } from '../../data/cultures';
import { getCultureArtStatus } from '../../utils/cultureArt';

// 測試環境不用 node:fs（專案未裝 @types/node，tsc 會報錯），
// 改用 Vite 的 import.meta.glob 驗證 public/ 下的貼圖檔確實存在。
const artFiles = import.meta.glob('/public/assets/cultures/*.webp', {
  eager: true,
  query: '?url',
  import: 'default',
});
const cityFiles = import.meta.glob('/public/assets/cities/*.jpg', {
  eager: true,
  query: '?url',
  import: 'default',
});

describe('culture art on the map (Phase 3B-14)', () => {
  it('provides a 3D culture art path for all 14 cultures', () => {
    expect(Object.keys(CULTURE_ART)).toHaveLength(14);
    for (const id of Object.keys(CULTURES)) {
      // v10：西非圈尚無專屬圖，暫用伊斯蘭圖佔位（已知缺口，見 SPEC §5.2 第 6 條）
      const expected = id === 'west_african' ? '/assets/cultures/islamic.webp' : `/assets/cultures/${id}.webp`;
      expect(CULTURE_ART[id as keyof typeof CULTURE_ART]).toBe(expected);
    }
  });

  it('has a real art file on disk for every culture', () => {
    const keys = Object.keys(artFiles);
    // v10：西非圈尚無專屬圖（暫用伊斯蘭圖佔位），磁碟上只有 13 張文化貼圖
    expect(keys).toHaveLength(13);
    for (const id of Object.keys(CULTURES)) {
      if (id === 'west_african') continue;
      const hit = keys.find((k) => k.endsWith(`/cultures/${id}.webp`));
      expect(hit, `${id} 缺少貼圖檔 /assets/cultures/${id}.webp`).toBeTruthy();
      expect(typeof artFiles[hit!]).toBe('string');
    }
  });

  it('points every city banner at its culture art, not a retired placeholder', () => {
    expect(Object.keys(CITY_BANNERS)).toHaveLength(14);
    for (const id of Object.keys(CULTURES)) {
      const banner = CITY_BANNERS[id as keyof typeof CITY_BANNERS];
      // v10：西非圈橫幅暫用伊斯蘭圖佔位（已知缺口）
      const expected = id === 'west_african' ? '/assets/cultures/islamic.webp' : `/assets/cultures/${id}.webp`;
      expect(banner).toBe(expected);
      // 已退場的中華／歐洲舊圖不再是任何文化圈的主視覺
      expect(banner).not.toContain('chinese.jpg');
      expect(banner).not.toContain('european.jpg');
    }
    // 過去的佔位對應（北歐→歐洲城堡圖、高麗→舊中華圖）已消除
    expect(CITY_BANNERS.north_european).not.toBe('/assets/cities/european.jpg');
    expect(CITY_BANNERS.korean).not.toBe('/assets/cities/chinese.jpg');
  });

  it('provides a fallback banner for every culture, and the fallback files exist', () => {
    expect(Object.keys(CULTURE_BANNER_FALLBACK)).toHaveLength(14);
    const keys = Object.keys(cityFiles);
    for (const id of Object.keys(CULTURES)) {
      const fallback = CULTURE_BANNER_FALLBACK[id as keyof typeof CULTURE_BANNER_FALLBACK];
      expect(fallback).toMatch(/^\/assets\/cities\/.+\.jpg$/);
      expect(
        keys.some((k) => k.endsWith(fallback.replace('/assets/cities/', '/cities/'))),
        `${id} 備援圖不存在：${fallback}`,
      ).toBe(true);
    }
  });

  it('does not throw in a non-browser (node) environment: art stays unstarted', () => {
    const status = getCultureArtStatus();
    expect(Object.keys(status)).toHaveLength(14);
    for (const id of Object.keys(CULTURES)) {
      // node 測試環境無 Image，查詢只回傳狀態、不拋錯，畫面端回退到程式圖示
      expect(status[id as keyof typeof status]).toBe('unstarted');
    }
  });
});
