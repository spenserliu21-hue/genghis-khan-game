import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildBanquetActionBeats,
  buildBanquetOpeningBeats,
  buildBedchamberGreetingBeat,
  buildQuizResultBeats,
} from '../data/banquetDialogues';
import {
  createBanquetSession,
  getBanquetCandidates,
  type BanquetActionType,
} from '../engine/banquetEngine';
import { createInitialGameState } from '../engine/gameEngine';
import { getRulerGeneral } from '../engine/royalFamily';
import type { ConsortTendency, CultureId, GameState } from '../types/game';
import {
  BANQUET_BEDCHAMBER_SCENE_URL,
  BANQUET_SCENE_URLS,
  clearBanquetVideoProbeCache,
  getBanquetSceneVideoCandidates,
  getConsortVideoCandidates,
  probeFirstAvailableVideoUrl,
} from '../utils/banquetMedia';

const ALL_CULTURES: CultureId[] = [
  'mongol',
  'north_chinese',
  'south_chinese',
  'islamic',
  'indian',
  'japanese',
  'southeast',
  'west_european',
  'east_european',
  'byzantine',
  'egyptian',
  'north_european',
  'korean',
];

const ALL_TENDENCIES: ConsortTendency[] = [
  'architecture',
  'tactics',
  'scholarship',
  'art',
  'medicine',
  'weapons',
  'craft',
  'navigation',
  'agriculture',
  'pasture',
];

const sceneFiles = import.meta.glob('/public/assets/banquet/scenes/*.webp', {
  eager: true,
  query: '?url',
  import: 'default',
});

describe('宴會 AVG 影像對話劇場（方案 A + B + C）', () => {
  afterEach(() => {
    clearBanquetVideoProbeCache();
    vi.restoreAllMocks();
  });

  it('全部 13 文化圈與寢宮對應的靜態宴會場景圖皆已存在於 public/assets/banquet/scenes/', () => {
    const keys = Object.keys(sceneFiles);
    for (const culture of ALL_CULTURES) {
      expect(BANQUET_SCENE_URLS[culture]).toMatch(/^\/assets\/banquet\/scenes\/.+\.webp$/);
      expect(keys).toContain(`/public${BANQUET_SCENE_URLS[culture]}`);
    }
    expect(keys).toContain(`/public${BANQUET_BEDCHAMBER_SCENE_URL}`);
    expect(keys.length).toBeGreaterThanOrEqual(8);
  });

  it('全部 4 種動作與 10 種妃子傾向皆能產生合法非空 2 段式一來一往對白', () => {
    const base = createInitialGameState('mongol', 'style_a');
    const state: GameState = {
      ...base,
      factions: {
        ...base.factions,
        mongol: { ...base.factions.mongol, gold: 10000 },
      },
    };
    const ruler = getRulerGeneral(state, 'mongol')!;
    const { generals } = getBanquetCandidates(state, ruler.cityId);
    const created = createBanquetSession(
      state,
      ruler.cityId,
      {
        generalIds: [generals[0].id],
        consortIds: [],
        newConsortCultures: ['south_chinese'],
      },
      77
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const consort = created.session.guests.find((g) => g.kind === 'consort')!;
    const general = created.session.guests.find((g) => g.kind === 'general')!;

    const opening = buildBanquetOpeningBeats(created.session, consort);
    expect(opening.length).toBeGreaterThanOrEqual(2);

    const consortActions: BanquetActionType[] = [
      'talk_consort',
      'listen_consort',
      'gift_consort',
    ];
    for (const tendency of ALL_TENDENCIES) {
      for (const action of consortActions) {
        const beats = buildBanquetActionBeats({
          session: created.session,
          action,
          guest: { ...consort, tendency, streakCount: 2 },
          delta: 14,
          afterValue: 64,
          seed: 3,
        });
        expect(beats).toHaveLength(2);
        expect(beats[0].speaker).toBe('ruler');
        expect(beats[1].speaker).toBe('guest');
        expect(beats[0].text.length).toBeGreaterThan(5);
        expect(beats[1].text.length).toBeGreaterThan(5);
        expect(beats[1].statBadge).toContain('+14');
      }
    }

    const genBeats = buildBanquetActionBeats({
      session: created.session,
      action: 'talk_general',
      guest: { ...general, isLoyaltyExempt: false },
      delta: 6,
      afterValue: 92,
      seed: 5,
    });
    expect(genBeats).toHaveLength(2);
    expect(genBeats[1].statBadge).toContain('+6');

    expect(
      buildQuizResultBeats({
        consortName: consort.name,
        rulerName: created.session.rulerName,
        correct: true,
        correctAnswer: '蒙古包',
      })[0].mood
    ).toBe('blush');
    expect(buildBedchamberGreetingBeat(consort.name, 'south_chinese').mood).toBe('night');
  });

  it('影片槽候選順序正確，且 probeFirstAvailableVideoUrl 會過濾非 video/* 的 SPA fallback', async () => {
    expect(getBanquetSceneVideoCandidates('mongol')).toEqual([
      '/assets/banquet/videos/mongol.mp4',
      '/assets/banquet/videos/mongol.webm',
    ]);
    expect(getConsortVideoCandidates('consort_001', 'talk', '孛兒帖')).toEqual([
      '/assets/consorts/videos/consort_001_talk.mp4',
      '/assets/consorts/videos/consort_001_talk.webm',
      '/assets/consorts/videos/consort_001.mp4',
      '/assets/consorts/videos/consort_001.webm',
      '/assets/consorts/videos/孛兒帖_talk.mp4',
      '/assets/consorts/videos/孛兒帖_talk.webm',
      '/assets/consorts/videos/孛兒帖.mp4',
      '/assets/consorts/videos/孛兒帖.webm',
    ]);

    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      if (url.endsWith('consort_001.webm')) {
        return {
          ok: true,
          headers: { get: (k: string) => (k.toLowerCase() === 'content-type' ? 'video/webm' : null) },
        };
      }
      // 模擬 Vite SPA fallback 回傳 200 text/html
      return {
        ok: true,
        headers: { get: (k: string) => (k.toLowerCase() === 'content-type' ? 'text/html' : null) },
      };
    });
    vi.stubGlobal('fetch', fetchMock);

    const htmlOnly = await probeFirstAvailableVideoUrl(['/assets/banquet/videos/mongol.mp4']);
    expect(htmlOnly).toBeNull();

    const found = await probeFirstAvailableVideoUrl(
      getConsortVideoCandidates('consort_001', 'talk')
    );
    expect(found).toBe('/assets/consorts/videos/consort_001.webm');
  });
});
