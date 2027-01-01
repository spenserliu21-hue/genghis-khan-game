import { describe, expect, it } from 'vitest';
import { HISTORICAL_GENERALS_400 } from '../../data/generals400';
import { TRAIT_LIST } from '../../data/treasures';
import type { General } from '../../types/game';
import { GENERALS_417_SNAPSHOT } from './generals417Snapshot';

// TRAIT_LIST is the array of trait objects; names are what the roster stores.
const TRAIT_NAMES = TRAIT_LIST.map((t) => t.name);

// Phase 3B-13 (v9): roster 417 → 500, skill-table alignment.
// 分級制度（傳奇 75／名將 175／一般 250、傳奇專屬技能 signatureTrait、
// 帶隊傷害 ×1.10／×1.03）已於 2026-12-21 由使用者決定整個移除，
// 帶隊傷害一律相同；本檔原有的分級計數與專屬技能測試隨之刪除，
// 其餘名冊驗證（500 位零重複、技能表雙向對齊、分區人數、新增 83 位
// 數值合理、原 417 位零改動）保留。
// Original-417 snapshot: src/engine/__tests__/generals417Snapshot.ts
// (taken before the 3B-13 generation; compared name-keyed, fatherId resolved
// to the father's name so positional gen_NNN renumbering does not count).
const snapshot = GENERALS_417_SNAPSHOT;

const byName = new Map(HISTORICAL_GENERALS_400.map((g) => [g.name, g]));
const oldNames = new Set(snapshot.map((g) => g.name));
const newGenerals = HISTORICAL_GENERALS_400.filter((g) => !oldNames.has(g.name));
const avg = (arr: General[], key: 'leadership' | 'combat' | 'intellect' | 'politics') =>
  arr.reduce((s, g) => s + g[key], 0) / arr.length;

describe('Phase 3B-13: roster 500, skill alignment', () => {
  it('grows the roster to 676 generals with unique names and ids', () => {
    expect(HISTORICAL_GENERALS_400).toHaveLength(676);
    expect(new Set(HISTORICAL_GENERALS_400.map((g) => g.name)).size).toBe(676);
    expect(new Set(HISTORICAL_GENERALS_400.map((g) => g.id)).size).toBe(676);
  });

  it('keeps the highest-total generals at the top (鐵木真 369 / 陳興道 366 / 阿拉丁·卡爾吉 365 / 薩拉丁 362 / 孟珙 361)', () => {
    const total = (g: General) => g.leadership + g.combat + g.intellect + g.politics;
    for (const [name, expected] of [
      ['鐵木真', 369], ['陳興道', 366], ['阿拉丁·卡爾吉', 365], ['薩拉丁', 362], ['孟珙', 361],
    ] as const) {
      expect(total(byName.get(name)!)).toBe(expected);
    }
    // 四維總和前五名即此五人（原分級制度以總和 ≥340 者列傳奇；分級已於
    // 2026-12-21 由使用者決定移除，此處只驗證數值本身未變）
    const sorted = [...HISTORICAL_GENERALS_400].sort((a, b) => total(b) - total(a));
    expect(sorted.slice(0, 5).map((g) => g.name).sort()).toEqual(
      ['孟珙', '薩拉丁', '鐵木真', '陳興道', '阿拉丁·卡爾吉'].sort(),
    );
  });

  it('aligns the skill table with roster traits in both directions (28 items)', () => {
    expect(TRAIT_LIST).toHaveLength(28);
    const used = new Map<string, number>();
    for (const g of HISTORICAL_GENERALS_400) {
      for (const t of g.traits) used.set(t, (used.get(t) ?? 0) + 1);
    }
    // Every roster trait is in the table
    for (const t of used.keys()) expect(TRAIT_NAMES).toContain(t);
    // Every table item is used by at least one general (背水 1 人、死守 10 人、天命可汗 2 人（松迪亞塔·凱塔新增）)
    for (const t of TRAIT_NAMES) expect(used.get(t) ?? 0).toBeGreaterThan(0);
    expect(used.get('背水')).toBe(1);
    expect(used.get('死守')).toBe(10);
    expect(used.get('天命可汗')).toBe(2);
  });

  it('meets the thinnest-region targets: 西夏 34 / 德里 34 / 高麗 35', () => {
    const byFaction = (id: string) => HISTORICAL_GENERALS_400.filter((g) => g.factionId === id).length;
    expect(byFaction('jin')).toBe(38);
    expect(byFaction('song')).toBe(45);
    expect(byFaction('xia')).toBe(39);
    expect(byFaction('delhi')).toBe(41);
    expect(byFaction('goryeo')).toBe(41);
    // Remaining allocations (faction / region) after 600-general expansion
    expect(byFaction('southeast')).toBe(45);
    expect(byFaction('frontier')).toBe(41);
    expect(byFaction('east_europe')).toBe(38);
    expect(byFaction('north_europe')).toBe(39);
    expect(byFaction('europe')).toBe(41);
    const byRegion = (tag: string) => HISTORICAL_GENERALS_400.filter((g) => g.regionTag === tag).length;
    expect(byRegion('southeast_asia')).toBe(46);
    expect(byRegion('frontier')).toBe(41);
    expect(byRegion('east_europe')).toBe(38);
    expect(byRegion('north_europe')).toBe(39);
    expect(byRegion('west_europe')).toBe(46);
    // v10：穆瓦希德 39 位（factionId 計 30 位，1 位開局在野＋8 位（後）在野無 factionId）、
    // 馬里 37 位（v10 補充史詩口傳 16 位：factionId 計 31 位，4 位開局在野＋2 位（後）在野無 factionId）
    expect(byFaction('almohad')).toBe(30);
    expect(byFaction('mali')).toBe(31);
    expect(byRegion('north_africa')).toBe(39);
    expect(byRegion('west_africa')).toBe(37);
  });

  it('adds 259 post-417 generals (83 in 3B-13 + 35 + 65 in 13th-century expansions + 60 in v10 + 16 epic oral-tradition) with valid stats', () => {
    expect(newGenerals).toHaveLength(259);
    for (const g of newGenerals) {
      for (const k of ['leadership', 'combat', 'intellect', 'politics'] as const) {
        expect(g[k]).toBeGreaterThanOrEqual(1);
        expect(g[k]).toBeLessThanOrEqual(100);
      }
      expect(g.leadership + g.combat + g.intellect + g.politics).toBeLessThanOrEqual(360);
    }
    const old = snapshot;
    expect(avg(newGenerals, 'intellect')).toBeLessThanOrEqual(avg(old, 'intellect') + 3);
    expect(avg(newGenerals, 'politics')).toBeLessThanOrEqual(avg(old, 'politics') + 3);
  });

  it('leaves the original 417 generals unchanged (name-keyed, father resolved by name)', () => {
    expect(snapshot).toHaveLength(417);
    const byId = new Map(HISTORICAL_GENERALS_400.map((g) => [g.id, g]));
    const fatherName = (g: General) => (g.fatherId ? byId.get(g.fatherId)?.name ?? null : null);
    const oldById = new Map(snapshot.map((g) => [g.id, g]));
    const oldFatherName = (g: General) => (g.fatherId ? oldById.get(g.fatherId)?.name ?? null : null);
    const fields = [
      'factionId', 'cityId', 'homeCityId', 'regionTag', 'gender',
      'birthYear', 'deathYear', 'role', 'status',
      'leadership', 'combat', 'intellect', 'politics',
      'loyalty', 'isRuler', 'title', 'aptitudes', 'traits', 'traitNote',
    ] as const;
    // 開局現役卻誤駐他國城市的 20 位已知資料錯配，已修正改駐己方都市。
    // 2027-01-01 零現役城補駐城（使用者點頭）：金允侯、趙沖自開城移駐慶州。
    const fixedStation = new Set([
      '嚴實', '張柔',
      '薩迦·班智達',
      '科丹汗', '弗謝沃洛德三世', '斯特凡·尼曼雅二世', '亨利克一世',
      '康拉德一世·馬佐夫舍', '雅羅斯拉夫二世', '聖薩瓦', '萊謝克一世', '鮑里爾',
      '塔瑪爾女王', '喬治四世', '扎卡雷·姆哈爾格爾澤利', '利奧一世',
      '狄奧多爾一世·拉斯卡利斯', '阿萊克修斯一世·科穆寧',
      '狄奧多爾·科穆寧·杜卡斯', '伊凡·扎卡良',
      '金允侯', '趙沖',
    ]);
    // 2026-12-25 13 世紀名將重評：明確核准上調數值／適性者放行數值欄位檢查
    const rebalancedStats = new Set([
      '亨利三世', '西蒙·德·孟福爾', '愛德華一世',
      '威廉·馬歇爾', '休伯特·德·伯格', '斯蒂芬·蘭頓',
      '亞歷山大三世', '哈康四世', '馬格努斯六世',
      '瓦爾德馬二世', '比爾格·雅爾', '赫爾曼·馮·薩爾扎',
      '斯諾里·斯圖魯松', '馬格努斯·拉杜洛斯', '盧埃林大王', '羅伯特·布魯斯',
      '姆斯季斯拉夫', '貝拉四世', '明道加斯', '奧托卡二世',
      '完顏陳和尚', '完顏仲德',
      '察罕', '嵬名令公', '昔里鈐部',
      '朴犀', '金方慶',
      '張世傑',
    ]);
    const statFields = new Set(['leadership', 'combat', 'intellect', 'politics', 'aptitudes']);
    // 2027-01-01 舊 8 軸文案清理：僅對舊快照原含舊軸／內政投資／文化傳播寫法的備註放行，其餘備註與所有數值欄位仍嚴格不變
    const legacy8AxisNote =
      /內政投資|內政成長翻倍|內政 \+2[05]%|學術|工藝 \+20%|工藝與武器|文化傳播/;
    for (const old of snapshot) {
      const now = byName.get(old.name);
      expect(now, `missing general: ${old.name}`).toBeDefined();
      for (const f of fields) {
        if (fixedStation.has(old.name) && (f === 'cityId' || f === 'homeCityId')) continue;
        if (rebalancedStats.has(old.name) && statFields.has(f)) continue;
        if (f === 'traitNote' && legacy8AxisNote.test(old.traitNote ?? '')) continue;
        expect(JSON.stringify(now![f] ?? null), `${old.name}.${f}`).toBe(JSON.stringify(old[f] ?? null));
      }
      expect(fatherName(now!), `${old.name}.fatherId`).toBe(oldFatherName(old));
    }
    // The 4 generals moved into North Europe in 3B-12 stay there (not moved again)
    for (const name of ['亨利三世', '理查·康沃爾', '愛德華一世', '西蒙·德·孟福爾']) {
      expect(byName.get(name)!.factionId).toBe('north_europe');
    }
  });
});
