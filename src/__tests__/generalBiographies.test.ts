import { describe, expect, it } from 'vitest';
import { HISTORICAL_GENERALS_400 } from '../data/generals400';
import { buildGeneralBiography, CURATED_GENERAL_BIOGRAPHIES } from '../data/generalBiographies';
import { createInitialGameState } from '../engine/gameEngine';

describe('武將生平列傳資料庫（generalBiographies）', () => {
  it('全部 600 位歷史武將皆有非空、含姓名且長度 ≥ 20 字的完整生平介紹', () => {
    const state = createInitialGameState('mongol', 'style_a');
    expect(HISTORICAL_GENERALS_400.length).toBe(600);
    for (const g of HISTORICAL_GENERALS_400) {
      const bio = buildGeneralBiography(state.generals[g.id] ?? g, state);
      expect(bio.summary.trim().length, `${g.name} 生平過短`).toBeGreaterThanOrEqual(20);
      if (!bio.isCurated) {
        expect(bio.summary, `${g.name} 自動綜述應含姓名`).toContain(g.name);
      }
    }
  });

  it('核心歷史名將與新增 13 世紀代表人物皆命中精撰列傳', () => {
    const state = createInitialGameState('mongol', 'style_a');
    const mustHave = [
      '鐵木真',
      '速不台',
      '哲別',
      '納牙阿',
      '完顏陳和尚',
      '孟珙',
      '威廉·馬歇爾',
      '愛德華一世',
      '威廉·華萊士',
      '瓦爾德馬二世',
      '卡洛揚',
      '陳興道',
      '薩拉丁',
      '拜巴爾斯',
      '阿拉丁·卡爾吉',
      '羅傑·德·勞里亞',
      '老西蒙·德·蒙福爾',
      '曹友聞',
      '劉整',
      '安德魯·莫雷',
      '多夫蒙特',
      '海梅一世',
      '貝爾凱汗',
      '諾海汗',
      '張珏',
      '舒賈爾·杜爾',
      '拉登·維查亞',
      '道元禪師',
    ];
    for (const name of mustHave) {
      expect(CURATED_GENERAL_BIOGRAPHIES[name], `缺少精撰列傳：${name}`).toBeTruthy();
      const g = Object.values(state.generals).find((x) => x.name === name)!;
      expect(g).toBeDefined();
      expect(buildGeneralBiography(g, state).isCurated).toBe(true);
    }
  });

  it('自建武將與新生王室子嗣也能自動生成完整生平列傳', () => {
    const state = createInitialGameState('mongol', 'style_a');
    const customGen = {
      ...state.generals.genghis,
      id: 'custom_test_1',
      name: '斡亦剌蒼狼',
      isCustom: true,
      isRuler: false,
      title: '草原遊俠',
      traitNote: '善於奔襲偵察',
      fatherId: undefined,
    };
    const customBio = buildGeneralBiography(customGen, state);
    expect(customBio.isCurated).toBe(false);
    expect(customBio.summary).toContain('斡亦剌蒼狼');
    expect(customBio.summary).toContain('自建');

    const royalChild = {
      ...state.generals.genghis,
      id: 'royal_child_test_1',
      name: '忽必烈幼弟',
      isRoyalChild: true,
      isRuler: false,
      fatherId: 'genghis',
      birthYear: 1207,
      status: 'unborn' as const,
      traitNote: undefined,
    };
    const royalBio = buildGeneralBiography(royalChild, state);
    expect(royalBio.isCurated).toBe(false);
    expect(royalBio.summary).toContain('忽必烈幼弟');
    expect(royalBio.summary).toContain('王室新生子嗣');
  });
});
