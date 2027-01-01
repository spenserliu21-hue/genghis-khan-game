import { describe, expect, it } from 'vitest';
import { HISTORICAL_GENERALS_400 } from '../../data/generals400';
import { TRAIT_LIST } from '../../data/treasures';
import { createInitialGameState, endTurn } from '../gameEngine';
import type { General } from '../../types/game';

// v10 補充（2027-01-01，使用者定案：口傳人物可以加，推翻 v2 設計稿第九節第 3 點）：
// 《松迪亞塔史詩》與西非口傳人物 16 位，皆屬馬里；穆瓦希德無對應史詩人物，不硬湊。
// 名單皆出自史詩／口傳（非編造），四維與生卒年按史詩活躍期估算，SPEC 備註皆標「口傳人物、年份為估算」。
const EPIC_GENERALS: Array<{
  name: string;
  stats: [number, number, number, number];
  birth: number;
  death: number;
  city: string;
  status: 'active' | 'unborn' | 'wandering';
  gender: 'male' | 'female';
}> = [
  { name: '馬干·孔·法塔', stats: [84, 76, 82, 86], birth: 1175, death: 1225, city: 'niani', status: 'active', gender: 'male' },
  { name: '索戈隆·孔代', stats: [62, 48, 84, 80], birth: 1185, death: 1232, city: 'niani', status: 'active', gender: 'female' },
  { name: '薩蘇瑪·貝雷特', stats: [60, 45, 86, 88], birth: 1180, death: 1245, city: 'niani', status: 'active', gender: 'female' },
  { name: '格納庫曼·杜阿', stats: [60, 40, 90, 82], birth: 1160, death: 1230, city: 'niani', status: 'active', gender: 'male' },
  { name: '多·曼薩·格內莫·迪亞拉', stats: [78, 72, 70, 76], birth: 1170, death: 1240, city: 'niani', status: 'active', gender: 'male' },
  { name: '基塔·曼薩', stats: [80, 78, 72, 74], birth: 1170, death: 1245, city: 'kangaba', status: 'active', gender: 'male' },
  { name: '曼詹·貝雷特', stats: [66, 62, 78, 80], birth: 1180, death: 1245, city: 'niani', status: 'active', gender: 'male' },
  { name: '卡馬迪亞·卡馬拉', stats: [82, 86, 70, 68], birth: 1215, death: 1255, city: 'niani', status: 'unborn', gender: 'male' },
  { name: '庫馬·福法納', stats: [82, 88, 70, 66], birth: 1180, death: 1250, city: 'kangaba', status: 'active', gender: 'male' },
  { name: '蘇魯班達·馬康·卡馬拉', stats: [80, 86, 68, 64], birth: 1180, death: 1250, city: 'kangaba', status: 'active', gender: 'male' },
  { name: '桑卡蘭·馬迪巴·孔特', stats: [84, 90, 72, 68], birth: 1180, death: 1250, city: 'kangaba', status: 'active', gender: 'male' },
  { name: '索拉·穆薩', stats: [78, 84, 70, 66], birth: 1145, death: 1225, city: 'kangaba', status: 'active', gender: 'male' },
  { name: '索戈隆·科隆坎', stats: [64, 55, 88, 76], birth: 1215, death: 1255, city: 'niani', status: 'unborn', gender: 'female' },
  { name: '賈馬魯', stats: [60, 50, 72, 70], birth: 1215, death: 1255, city: 'niani', status: 'unborn', gender: 'female' },
  { name: '曼薩·法林·通卡拉', stats: [84, 76, 78, 84], birth: 1180, death: 1245, city: 'niani', status: 'wandering', gender: 'male' },
  { name: '曼薩·約洛平', stats: [82, 86, 70, 72], birth: 1180, death: 1240, city: 'kangaba', status: 'wandering', gender: 'male' },
];

const customPortraitFiles = import.meta.glob('/public/assets/portraits/custom/*.jpg', {
  eager: true,
  query: '?url',
  import: 'default',
});
const TRAIT_NAMES = TRAIT_LIST.map((t) => t.name);
const byName = new Map(HISTORICAL_GENERALS_400.map((g) => [g.name, g]));

describe('史詩口傳人物（v10 補充）：馬里 21 → 37 位', () => {
  it('grows the roster to 676 generals with unique names and ids', () => {
    expect(HISTORICAL_GENERALS_400).toHaveLength(676);
    expect(new Set(HISTORICAL_GENERALS_400.map((g) => g.name)).size).toBe(676);
    expect(new Set(HISTORICAL_GENERALS_400.map((g) => g.id)).size).toBe(676);
  });

  it('adds all 16 epic oral-tradition generals to Mali (Almohad unchanged at 39)', () => {
    expect(HISTORICAL_GENERALS_400.filter((g) => g.regionTag === 'west_africa')).toHaveLength(37);
    expect(HISTORICAL_GENERALS_400.filter((g) => g.regionTag === 'north_africa')).toHaveLength(39);
    for (const want of EPIC_GENERALS) {
      const g = byName.get(want.name);
      expect(g, `${want.name} missing from roster`).toBeDefined();
      expect([g!.leadership, g!.combat, g!.intellect, g!.politics]).toEqual(want.stats);
      expect(g!.birthYear).toBe(want.birth);
      expect(g!.deathYear).toBe(want.death);
      expect(g!.homeCityId).toBe(want.city);
      expect(g!.cityId).toBe(want.city);
      expect(g!.status).toBe(want.status);
      expect(g!.gender).toBe(want.gender);
      expect(g!.regionTag).toBe('west_africa');
    }
    // 狀態分布：現役 11／（後）未登場 3／在野 2
    const epic = EPIC_GENERALS.map((w) => byName.get(w.name)!);
    expect(epic.filter((g) => g.status === 'active')).toHaveLength(11);
    expect(epic.filter((g) => g.status === 'unborn')).toHaveLength(3);
    expect(epic.filter((g) => g.status === 'wandering')).toHaveLength(2);
    // 在野者無 factionId、（後）未登場者保留馬里 factionId
    expect(byName.get('曼薩·法林·通卡拉')!.factionId).toBeNull();
    expect(byName.get('曼薩·約洛平')!.factionId).toBeNull();
    expect(byName.get('卡馬迪亞·卡馬拉')!.factionId).toBe('mali');
    expect(byName.get('索戈隆·科隆坎')!.factionId).toBe('mali');
    expect(byName.get('賈馬魯')!.factionId).toBe('mali');
  });

  it('gives the new generals complete fields and existing portrait files', () => {
    const allPortraitKeys = Object.keys(customPortraitFiles);
    for (const want of EPIC_GENERALS) {
      const g = byName.get(want.name)!;
      for (const k of ['leadership', 'combat', 'intellect', 'politics'] as const) {
        expect(g[k]).toBeGreaterThanOrEqual(1);
        expect(g[k]).toBeLessThanOrEqual(100);
      }
      expect(g.leadership + g.combat + g.intellect + g.politics).toBeLessThanOrEqual(360);
      expect(g.loyalty).toBeGreaterThanOrEqual(90);
      expect(g.traits.length).toBe(2);
      for (const t of g.traits) expect(TRAIT_NAMES).toContain(t);
      for (const a of Object.values(g.aptitudes)) expect(['S', 'A', 'B', 'C']).toContain(a);
      expect(g.traitNote).toContain('口傳人物、年份為估算');
      expect(g.portraitUrl.endsWith('.jpg')).toBe(true);
      expect(
        allPortraitKeys.some((k) => k.endsWith(g.portraitUrl)),
        `missing portrait for ${g.name}: ${g.portraitUrl}`,
      ).toBe(true);
    }
  });

  it('includes two 90+ strong generals by epic deed, not a roster-wide inflation', () => {
    const maxStat = (g: General) => Math.max(g.leadership, g.combat, g.intellect, g.politics);
    // 格納庫曼·杜阿：王室 griot 顧問，智謀 90；桑卡蘭·馬迪巴·孔特：Janjon 名將，武勇 90
    expect(maxStat(byName.get('格納庫曼·杜阿')!)).toBe(90);
    expect(byName.get('格納庫曼·杜阿')!.intellect).toBe(90);
    expect(maxStat(byName.get('桑卡蘭·馬迪巴·孔特')!)).toBe(90);
    expect(byName.get('桑卡蘭·馬迪巴·孔特')!.combat).toBe(90);
    const epic = EPIC_GENERALS.map((w) => byName.get(w.name)!);
    expect(epic.filter((g) => maxStat(g) >= 90)).toHaveLength(2);
    // 其餘 14 位皆無 90+：不全員拉高
    expect(epic.filter((g) => maxStat(g) < 90)).toHaveLength(14);
  });

  it('leaves the original 660 generals unchanged (spot checks on names, stats, station, years)', () => {
    const statsOf = (name: string) => {
      const g = byName.get(name)!;
      return [g.leadership, g.combat, g.intellect, g.politics];
    };
    expect(statsOf('松迪亞塔·凱塔')).toEqual([92, 90, 86, 88]);
    expect(byName.get('松迪亞塔·凱塔')).toMatchObject({
      cityId: 'niani', homeCityId: 'niani', birthYear: 1217, deathYear: 1255, status: 'active',
    });
    expect(statsOf('法科利·科羅馬')).toEqual([86, 88, 74, 70]);
    expect(byName.get('法科利·科羅馬')).toMatchObject({
      cityId: 'niani', birthYear: 1175, deathYear: 1250, status: 'unborn',
    });
    expect(statsOf('蒂拉馬坎·特拉奧雷')).toEqual([84, 86, 76, 72]);
    expect(statsOf('曼薩·瓦利·凱塔')).toEqual([82, 74, 80, 84]);
    expect(statsOf('巴拉·法塞凱')).toEqual([64, 42, 90, 84]);
    // 父子連結維持 99 組（本批不新增）
    expect(HISTORICAL_GENERALS_400.filter((g) => g.fatherId).length).toBe(99);
    // 開局現役馬里武將仍為原 8 位（新增 11 位現役皆在內，總數 19 位）
    const state = createInitialGameState('mali');
    const activeMali = Object.values(state.generals).filter(
      (g) => g.factionId === 'mali' && g.status === 'active',
    );
    expect(activeMali).toHaveLength(19);
    for (const name of ['松迪亞塔·凱塔', '丹卡蘭·圖曼', '索馬奧羅·坎特', '卡曼詹·卡馬拉']) {
      expect(activeMali.some((g) => g.name === name)).toBe(true);
    }
  });

  it('debuts the three unborn epic generals at 15 in 1230 (no father link, faction path)', () => {
    const s = {
      ...createInitialGameState('mali'),
      year: 1229,
      season: 'winter' as const,
      month: 12,
      halfMonth: 'late' as const,
    };
    const after = endTurn(s);
    expect(after.year).toBe(1230);
    for (const name of ['卡馬迪亞·卡馬拉', '索戈隆·科隆坎', '賈馬魯']) {
      const g = Object.values(after.generals).find((x) => x.name === name)!;
      expect(g.status).toBe('active');
      expect(g.factionId).toBe('mali');
    }
  }, 20000);
});
