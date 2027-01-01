import { CUSTOM_PORTRAITS } from '../data/assets';
import { CULTURES, SEASON_LABELS } from '../data/cultures';
import { HISTORICAL_GENERALS_400 } from '../data/generals400';
import { createMarketState, SPECIALTIES } from '../data/trade';
import { buildMigratedCultureNodes, INITIAL_CULTURE_POINTS } from '../engine/cultureTree';
import { normalizeRelations } from '../engine/gameEngine';
import { ensureCityWarehouse } from '../engine/militaryLogistics';
import { defaultMonthForSeason, HALF_MONTH_LABELS } from './calendar';
import { hexDistance } from './hex';
import { assetUrl } from './assetPath';
import type { City, CustomGeneralDraft, GameState, General, Unit } from '../types/game';

export interface SaveSlotMeta {
  slotId: string;
  label: string;
  savedAt: string;
  factionName: string;
  year: number;
  seasonLabel: string;
  cityCount: number;
}

const STORAGE_PREFIX = 'eurasia_conquest_save_v1_';
const CUSTOM_GENERALS_KEY = 'eurasia_conquest_custom_generals_v1';

/**
 * 舊存檔的 portraitUrl 是未加 base 的 '/assets/...'；Pages 部署後的新存檔則帶 base
 *（'/genghis-khan-game/assets/...'）。遷移邏輯一律先還原為 '/assets/...' 形式處理，
 * 最後再由 assetUrl() 加上 base，避免新舊混雜與重複加 base。
 */
const stripAssetBase = (url: string): string =>
  url.replace(/^\/(?:[^/]+\/)?assets\//, '/assets/');
export const AUTO_SAVE_SLOT = 'auto';
export const MANUAL_SLOTS = ['slot1', 'slot2', 'slot3'] as const;

interface StoredPayload {
  meta: SaveSlotMeta;
  state: GameState;
}

function buildMeta(slotId: string, label: string, state: GameState): SaveSlotMeta {
  const faction = state.factions[state.playerFactionId];
  const cityCount = Object.values(state.cities).filter(
    (c) => c.factionId === state.playerFactionId
  ).length;
  const safeMonth =
    typeof state.month === 'number' && state.month >= 1 && state.month <= 12
      ? state.month
      : defaultMonthForSeason(state.season);
  const safeHalf = state.halfMonth === 'late' ? 'late' : 'early';
  return {
    slotId,
    label,
    savedAt: new Date().toLocaleString('zh-TW'),
    factionName: faction?.name ?? '未知勢力',
    year: state.year,
    seasonLabel: `${safeMonth}月${HALF_MONTH_LABELS[safeHalf]}（${SEASON_LABELS[state.season]}）`,
    cityCount,
  };
}

export function migrateGameState(raw: GameState): GameState {
  // Phase 3B-10：舊存檔的都市／勢力文化須按 Phase 3B-10 歸屬轉換——
  // 中都／太原／汴京／興慶／敦煌／大金／西夏→華北，
  // 成都／襄陽／臨安／南宋→華南；其餘殘留 'chinese' 者（自訂都市／勢力）
  // 一律→華北。按 id 轉換而非按舊值：十大文化圈時代的舊存檔華北華南
  // 都市都寫 'chinese'，若只認舊值才轉，兩邊會全落在同一圈。
  // （以下沿用 Phase 3B-9 的歐洲／埃及 id 轉換，兩批規則共存。）
  // Phase 3B-12：開城／高麗王朝改屬高麗文化圈——十一大文化圈時代的舊存檔
  // 兩者寫的是 'north_chinese'，須按 id 轉為 'korean'，否則永遠留在華北圈。
  const migrateLegacyCulture = (
    id: string,
    culture: string | undefined,
  ): GameState['cities'][string]['culture'] | undefined => {
    if (
      id === 'zhongdu' ||
      id === 'taiyuan' ||
      id === 'bianjing' ||
      id === 'xingqing' ||
      id === 'dunhuang' ||
      id === 'jin' ||
      id === 'xia'
    ) {
      return 'north_chinese';
    }
    if (id === 'chengdu' || id === 'xiangyang' || id === 'linan' || id === 'song') {
      return 'south_chinese';
    }
    if (id === 'kaesong' || id === 'goryeo') {
      return 'korean';
    }
    if (culture === 'chinese') return 'north_chinese';
    if (id === 'paris' || id === 'venice' || id === 'rome' || id === 'europe') {
      return 'west_european';
    }
    if (id === 'kiev' || id === 'tbilisi' || id === 'east_europe' || id === 'frontier') {
      return 'east_european';
    }
    if (id === 'constantinople') return 'byzantine';
    if (id === 'cairo') return 'egyptian';
    if (culture === 'european') return 'west_european';
    return culture as GameState['cities'][string]['culture'];
  };
  const cities: Record<string, City> = {};
  for (const [id, city] of Object.entries(raw.cities)) {
    const culture = migrateLegacyCulture(id, city.culture) ?? city.culture;
    const baseLevels = CULTURES[culture]?.baseCultureLevels ?? CULTURES.mongol.baseCultureLevels;
    const specialtyId =
      city.specialtyId && SPECIALTIES[city.specialtyId] ? city.specialtyId : 'frontier_goods';
    cities[id] = {
      ...city,
      culture,
      specialtyId,
      specialty: city.specialty ?? SPECIALTIES[specialtyId].name,
      delegated: Boolean(city.delegated),
      warehouse: ensureCityWarehouse({ ...city, culture }),
      militaryJobs: city.militaryJobs ?? {},
      militaryDoneThisTurn: city.militaryDoneThisTurn ?? {},
      constructionJob: city.constructionJob ?? null,
      researchJob: city.researchJob ?? null,
      cultureLevels: {
        ...baseLevels,
        ...city.cultureLevels,
        weapons: city.cultureLevels?.weapons ?? baseLevels.weapons,
        craft: city.cultureLevels?.craft ?? baseLevels.craft,
      },
    };
  }

  const customPortraitByUrl = new Map(CUSTOM_PORTRAITS.map((p) => [stripAssetBase(p.url), p]));
  // v10：歷史武將頭像以姓名對照現行名冊（舊版以 gen_NNN 編號辨認，重生成後編號會位移）。
  const historicalPortraitByName = new Map(
    HISTORICAL_GENERALS_400.map((hg) => [hg.name, stripAssetBase(hg.portraitUrl)])
  );

  const generals: Record<string, General> = {};
  for (const [id, g] of Object.entries(raw.generals ?? {})) {
    // 舊存檔讀入校正：
    // 1. 若現役武將已非現任君主（isRuler=false）卻殘留 role='ruler'（舊版在野登庸遺留），
    //    自動降回 general，避免誤判為君主而豁免忠誠（顯示「忠 —」）。
    //    在野流亡君主（status='wandering'）保留 role='ruler' 以維持原籍不流動設定。
    // 2. 僅現役且有勢力的現任君主或一門忠誠固定校正為 100。
    const status = g.status ?? 'active';
    const rawRole = g.role ?? (g.isRuler ? 'ruler' : 'general');
    const isRuler = Boolean(g.isRuler) && status === 'active' && Boolean(g.factionId);
    const role = rawRole === 'ruler' && !isRuler && status === 'active' ? 'general' : rawRole;
    const exempt = status === 'active' && Boolean(g.factionId) && (isRuler || role === 'royal');
    const gender = g.gender ?? 'male';
    const regionTag = g.regionTag ?? 'chinese';
    let portraitUrl = stripAssetBase(g.portraitUrl ?? CUSTOM_PORTRAITS[0].url);
    // v10：舊版以 gen_416／449／480 編號辨認三位 v8 聯盟君主，重生成後編號會位移，改以姓名辨認。
    if (g.name === '李朝高宗' && portraitUrl.endsWith('.svg')) {
      portraitUrl = '/assets/portraits/southeast.jpg';
    } else if (g.name === '塔瑪爾女王' && portraitUrl.endsWith('.svg')) {
      portraitUrl = '/assets/portraits/frontier.jpg';
    } else if (g.name === '亨利三世' && portraitUrl.endsWith('.svg')) {
      portraitUrl = '/assets/portraits/north_europe.jpg';
    } else {
      portraitUrl = portraitUrl.replace(/^(\/assets\/portraits\/custom\/custom_\d{2})\.svg$/, '$1.jpg');
    }
    const pMeta = customPortraitByUrl.get(portraitUrl);
    // 歷史武將頭像以姓名對照現行名冊校正（玩家不可自選歷史武將頭像，故以名冊為準最穩；
    // 舊版 isLegacyExpanded 以 gen_5xx 編號辨認 v9 擴充武將，重生成後編號會位移，已改為姓名比對）。
    const historicalUrl = historicalPortraitByName.get(g.name);
    if ((pMeta && pMeta.gender !== gender) || (historicalUrl && portraitUrl !== historicalUrl)) {
      if (historicalUrl) {
        portraitUrl = historicalUrl;
      } else {
        const match =
          CUSTOM_PORTRAITS.find((cp) => cp.gender === gender && cp.region === regionTag) ??
          CUSTOM_PORTRAITS.find((cp) => cp.gender === gender);
        if (match) portraitUrl = stripAssetBase(match.url);
      }
    }
    // 遷移在本段結束前統一由 assetUrl() 加上 base（上方沿革轉換皆以 '/assets/...' 形式處理）。
    portraitUrl = assetUrl(portraitUrl);
    generals[id] = {
      ...g,
      homeCityId: g.homeCityId ?? g.cityId,
      regionTag,
      gender,
      birthYear: g.birthYear ?? 1180,
      deathYear: g.deathYear ?? 1245,
      role,
      isRuler,
      status,
      aptitudes: g.aptitudes ?? {
        cavalry: 'B',
        archery: 'B',
        infantry: 'B',
        siege: 'C',
        naval: 'C',
      },
      traits: g.traits ?? [],
      portraitUrl,
      treasureIds: g.treasureIds ?? [],
      loyalty: exempt ? 100 : (g.loyalty ?? 80),
    };
  }

  return {
    ...raw,
    version: Math.max(4, raw.version ?? 1),
    mapStyle: raw.mapStyle ?? 'style_a',
    lifespanMode: raw.lifespanMode ?? 'historical',
    // Phase 4（王室傳承）：子嗣成長模式預設 15 歲成年；待決女兒／已達成
    // 結局／待顯示結局補預設值（舊存檔讀入時不彈出未決斷的視窗）。
    growthMode: raw.growthMode ?? 'normal',
    nationDelegated: Boolean(raw.nationDelegated),
    pendingCityCaptures: Array.isArray(raw.pendingCityCaptures) ? raw.pendingCityCaptures : [],
    pendingTruceProposals: Array.isArray(raw.pendingTruceProposals) ? raw.pendingTruceProposals : [],
    banquetAffinitySeed:
      typeof raw.banquetAffinitySeed === 'number' && raw.banquetAffinitySeed > 0
        ? raw.banquetAffinitySeed
        : 1,
    generalSpouses:
      raw.generalSpouses && typeof raw.generalSpouses === 'object' ? raw.generalSpouses : {},
    pendingConsortOffers: Array.isArray(raw.pendingConsortOffers) ? raw.pendingConsortOffers : [],
    lastIslamicMerchantConsortYear:
      typeof raw.lastIslamicMerchantConsortYear === 'number'
        ? raw.lastIslamicMerchantConsortYear
        : 0,
    supplyConvoys:
      raw.supplyConvoys && typeof raw.supplyConvoys === 'object' ? raw.supplyConvoys : {},
    lockedEngagements:
      raw.lockedEngagements && typeof raw.lockedEngagements === 'object'
        ? raw.lockedEngagements
        : {},
    pendingDaughterChoice: raw.pendingDaughterChoice ?? null,
    endingsAchieved: Array.isArray(raw.endingsAchieved) ? raw.endingsAchieved : [],
    pendingEnding: raw.pendingEnding ?? null,
    lastTalentDiscoveryYear: raw.lastTalentDiscoveryYear ?? 0,
    aiLastTalentDiscoveryYear:
      raw.aiLastTalentDiscoveryYear && typeof raw.aiLastTalentDiscoveryYear === 'object'
        ? raw.aiLastTalentDiscoveryYear
        : {},
    month:
      typeof raw.month === 'number' && raw.month >= 1 && raw.month <= 12
        ? Math.floor(raw.month)
        : defaultMonthForSeason(raw.season ?? 'spring'),
    halfMonth: raw.halfMonth === 'late' ? 'late' : 'early',
    cities,
    generals,
    // Phase 3B-9／3B-10：舊存檔勢力文化同樣可能殘留 'european' 或 'chinese'，按勢力 id 轉為新圈
    // Phase 3C-3：舊存檔勢力補聲望 50（缺欄位時）與計時修正 []。
    // Phase 4（王室傳承）：舊存檔勢力補後宮 []、待嫁公主 []、繼承次數 0、
    // 跨文化商隊趟數 0、和平季數 0。
    factions: Object.fromEntries(
      Object.entries(raw.factions ?? {}).map(([id, f]) => [
        id,
        {
          ...f,
          culture: migrateLegacyCulture(id, f.culture) ?? f.culture,
          rulerPortraitUrl: (() => {
            const rawUrl = stripAssetBase(f.rulerPortraitUrl ?? CUSTOM_PORTRAITS[0].url);
            if (id === 'southeast' && rawUrl.endsWith('.svg'))
              return assetUrl('/assets/portraits/southeast.jpg');
            if (id === 'frontier' && rawUrl.endsWith('.svg'))
              return assetUrl('/assets/portraits/frontier.jpg');
            if (id === 'north_europe' && rawUrl.endsWith('.svg'))
              return assetUrl('/assets/portraits/north_europe.jpg');
            if (
              id === 'almohad' &&
              f.rulerName === '穆罕默德·納賽爾' &&
              rawUrl === '/assets/portraits/khwarazm.jpg'
            )
              return assetUrl('/assets/portraits/almohad.jpg');
            if (
              id === 'mali' &&
              f.rulerName === '松迪亞塔·凱塔' &&
              rawUrl === '/assets/portraits/delhi.jpg'
            )
              return assetUrl('/assets/portraits/mali.jpg');
            return assetUrl(
              rawUrl.replace(/^(\/assets\/portraits\/custom\/custom_\d{2})\.svg$/, '$1.jpg')
            );
          })(),
          prestige: typeof f.prestige === 'number' ? f.prestige : 50,
          modifiers: Array.isArray(f.modifiers) ? f.modifiers : [],
          harem: Array.isArray(f.harem)
            ? f.harem.map((c) => ({
                ...c,
                affection: typeof c.affection === 'number' ? Math.max(0, Math.min(100, c.affection)) : 20,
              }))
            : [],
          princesses: Array.isArray(f.princesses) ? f.princesses : [],
          successionCount: typeof f.successionCount === 'number' ? f.successionCount : 0,
          crossCultureCaravanTrips:
            typeof f.crossCultureCaravanTrips === 'number' ? f.crossCultureCaravanTrips : 0,
          peaceSeasons: typeof f.peaceSeasons === 'number' ? f.peaceSeasons : 0,
          culturePoints:
            typeof f.culturePoints === 'number' ? f.culturePoints : INITIAL_CULTURE_POINTS,
          unlockedCultureNodes: Array.isArray(f.unlockedCultureNodes)
            ? f.unlockedCultureNodes
            : buildMigratedCultureNodes(
                migrateLegacyCulture(id, f.culture) ?? f.culture,
                Object.values(cities).filter((c) => c.factionId === id)
              ),
        },
      ]),
    ),
    // Phase 3B-6：修路督造制已移除，舊存檔 roadPlan 若殘留 generalId（督造武將）
    // 須剝除後忽略，不得報錯；修路本身改以工作隊帶隊武將的「開拓」特技計費
    // Phase 3B-15：舊存檔部隊缺 homeCityId（出發城市）時補填——以帶隊武將的
    // homeCityId 為準，再沒有則以離部隊最近的自家城市為準（平手時首都優先），
    // 連自家城市都沒有時留空字串（引擎解散時再解析，不會壞掉）
    units: Object.fromEntries(
      Object.entries(raw.units ?? {}).map(([id, u]: [string, Unit]) => {
        const base =
          u.roadPlan && Array.isArray(u.roadPlan.path)
            ? { ...u, roadPlan: { path: u.roadPlan.path, nextIndex: u.roadPlan.nextIndex } }
            : u.roadPlan
              ? { ...u, roadPlan: null }
              : u;
        if (base.homeCityId && cities[base.homeCityId]) return [id, base];
        const leader = base.generalId ? generals[base.generalId] : undefined;
        const leaderHome = leader?.homeCityId ? cities[leader.homeCityId] : undefined;
        if (leaderHome) return [id, { ...base, homeCityId: leaderHome.id }];
        const ownCities = Object.values(cities).filter((c) => c.factionId === base.factionId);
        if (ownCities.length === 0) return [id, { ...base, homeCityId: '' }];
        const capital = ownCities[0];
        let target = capital;
        let bestDistance = Infinity;
        for (const city of ownCities) {
          const distance = hexDistance(
            { col: base.col, row: base.row },
            { col: city.col, row: city.row }
          );
          if (distance < bestDistance || (distance === bestDistance && city.id === capital.id)) {
            bestDistance = distance;
            target = city;
          }
        }
        return [id, { ...base, homeCityId: target.id }];
      }),
    ),
    treasures: raw.treasures ?? {},
    caravans: raw.caravans ?? {},
    market: raw.market
      ? { ...raw.market, grainEvent: raw.market.grainEvent ?? null }
      : createMarketState(raw.season, raw.turn),
    // Phase 3C-1：舊存檔缺外交關係層時補預設值（全數中立、關係值 0）；
    // 已有關係者以預設值為底疊加保留（normalizeRelations）。
    relations: normalizeRelations(raw.relations, Object.keys(raw.factions ?? {})),
    // Phase 3C-3：歷史事件——舊存檔補已觸發事件 []、待決事件 null、圍困計數 {}。
    triggeredEvents: Array.isArray(raw.triggeredEvents) ? raw.triggeredEvents : [],
    pendingEvent: raw.pendingEvent ?? null,
    eventCounters:
      raw.eventCounters && typeof raw.eventCounters === 'object' ? raw.eventCounters : {},
    // Phase 3C-4：季節奇遇——舊存檔補待決奇遇 null、聯姻／出仕記錄 {}。
    pendingEncounter: raw.pendingEncounter ?? null,
    encounterCounters:
      raw.encounterCounters && typeof raw.encounterCounters === 'object'
        ? raw.encounterCounters
        : {},
    // Phase 3C-5：AI 外交提示為暫存欄位，舊存檔讀入一律清空（不重複提示）；
    // 玩家宣戰紀錄保留（供 AI 繼續回應），缺欄位補 {}。
    aiDiplomacyAlerts: [],
    playerDeclaredWars:
      raw.playerDeclaredWars && typeof raw.playerDeclaredWars === 'object'
        ? raw.playerDeclaredWars
        : {},
  };
}

export function saveGameToSlot(slotId: string, label: string, state: GameState): boolean {
  try {
    const payload: StoredPayload = {
      meta: buildMeta(slotId, label, state),
      state,
    };
    localStorage.setItem(`${STORAGE_PREFIX}${slotId}`, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

export function loadGameFromSlot(slotId: string): GameState | null {
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${slotId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredPayload;
    if (!isValidGameState(parsed?.state)) return null;
    return migrateGameState(parsed.state);
  } catch {
    return null;
  }
}

export function listSaveSlots(): Array<{ slotId: string; defaultLabel: string; meta: SaveSlotMeta | null }> {
  const defs = [
    { slotId: AUTO_SAVE_SLOT, defaultLabel: '自動存檔（每季更新）' },
    { slotId: 'slot1', defaultLabel: '存檔槽 1' },
    { slotId: 'slot2', defaultLabel: '存檔槽 2' },
    { slotId: 'slot3', defaultLabel: '存檔槽 3' },
  ];

  return defs.map(({ slotId, defaultLabel }) => {
    try {
      const raw = localStorage.getItem(`${STORAGE_PREFIX}${slotId}`);
      if (!raw) return { slotId, defaultLabel, meta: null };
      const parsed = JSON.parse(raw) as StoredPayload;
      return {
        slotId,
        defaultLabel,
        meta: parsed?.meta ?? null,
      };
    } catch {
      return { slotId, defaultLabel, meta: null };
    }
  });
}

export function deleteSaveSlot(slotId: string): void {
  try {
    localStorage.removeItem(`${STORAGE_PREFIX}${slotId}`);
  } catch {
    // Ignore storage unavailability
  }
}

export function exportSaveToJson(state: GameState): string {
  return JSON.stringify(
    {
      meta: buildMeta('export', '匯出存檔', state),
      state,
    },
    null,
    2
  );
}

export function importSaveFromJson(jsonText: string): GameState | null {
  try {
    const parsed = JSON.parse(jsonText) as { state?: unknown };
    const candidate = parsed?.state ?? parsed;
    if (!isValidGameState(candidate)) return null;
    return migrateGameState(candidate as GameState);
  } catch {
    return null;
  }
}

export function isValidGameState(candidate: unknown): candidate is GameState {
  if (!candidate || typeof candidate !== 'object') return false;
  const s = candidate as Partial<GameState>;
  return (
    typeof s.version === 'number' &&
    typeof s.year === 'number' &&
    typeof s.season === 'string' &&
    typeof s.mapCols === 'number' &&
    typeof s.mapRows === 'number' &&
    !!s.tiles &&
    !!s.factions &&
    !!s.cities &&
    !!s.units &&
    typeof s.playerFactionId === 'string'
  );
}

// --- Custom Generals Persistence ---

export function loadCustomGenerals(): CustomGeneralDraft[] {
  try {
    const raw = localStorage.getItem(CUSTOM_GENERALS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CustomGeneralDraft[]) : [];
  } catch {
    return [];
  }
}

export function saveCustomGenerals(list: CustomGeneralDraft[]): boolean {
  try {
    localStorage.setItem(CUSTOM_GENERALS_KEY, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

export function upsertCustomGeneral(draft: CustomGeneralDraft): CustomGeneralDraft[] {
  const existing = loadCustomGenerals();
  const idx = existing.findIndex((d) => d.id === draft.id);
  const next = idx >= 0 ? existing.map((d, i) => (i === idx ? draft : d)) : [...existing, draft];
  saveCustomGenerals(next);
  return next;
}

export function deleteCustomGeneral(id: string): CustomGeneralDraft[] {
  const next = loadCustomGenerals().filter((d) => d.id !== id);
  saveCustomGenerals(next);
  return next;
}
