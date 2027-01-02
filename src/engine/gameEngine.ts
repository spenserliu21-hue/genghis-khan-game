import { CUSTOM_PORTRAITS } from '../data/assets';
import {
  BUILD_ACTIONS,
  CULTURAL_UNIT_ORDER,
  CULTURES,
  IMPROVEMENT_LABELS,
  TERRAINS,
  UNIT_COSTS,
} from '../data/cultures';
import { buildEurasiaWorld, MAP_COLS, MAP_ROWS } from '../data/eurasiaMap';
import { NAME_POOLS } from '../data/generals400';
import {
  CARAVAN_COST,
  createMarketState,
  CULTURE_AXIS_LABELS,
  CULTURE_AXIS_ORDER,
  resolveRegionalSpecialty,
  SPECIALTIES,
} from '../data/trade';
import type {
  AptitudeGrade,
  BuildActionType,
  CaptiveDisposalAction,
  Caravan,
  CaravanTradeEstimate,
  City,
  CityConstructionJob,
  CityConstructionTarget,
  CityIncomePreview,
  CityResearchJob,
  CityWarehouse,
  CultureId,
  CultureLevels,
  CustomGeneralDraft,
  FactionRelation,
  GameState,
  General,
  GeneralGender,
  ImprovementType,
  InvestFocus,
  LogEntry,
  MapStyleId,
  NewGameOptions,
  PendingCaptureGeneral,
  PendingCityCapture,
  PendingDaughterChoice,
  RegionTag,
  RelationStatus,
  Season,
  SpecialtyId,
  TalentFocus,
  TaxRate,
  Treasure,
  Unit,
  UnitAptitudes,
  UnitType,
} from '../types/game';
import { clampGeneralLoyalty, DEMOTED_LOYALTY, isLoyaltyExempt } from '../types/game';
import {
  findBestPath,
  findRoadBuildPath,
  getMoveCost,
  getNeighbors,
  getReachableHexes,
  hexDistance,
  hexKey,
  parseHexKey,
} from '../utils/hex';
import {
  advanceHalfMonth,
  defaultMonthForSeason,
  formatGameDate,
  getSeasonBucket,
  isAutumnHarvestTurn,
  isSeasonStartTurn,
  isSummerRiceHarvestTurn,
  TURNS_PER_SEASON,
} from '../utils/calendar';
import { getCultureAt } from '../utils/cultureMap';
import { SIEGE_GATE_MAX_HP } from './tacticalBattle';
import {
  evaluateHistoricalEvents,
  getActiveFactionModifierValue,
  pruneExpiredFactionModifiers,
} from './historicalEvents';
import {
  applyWhiteDisasterApPenalty,
  evaluateSeasonalEncounters,
  maybeTriggerTombTreasure,
  recordMarriageEncounter,
  royalDebutCounterKey,
} from './seasonalEncounters';
import {
  getInitialConsortsForFaction,
  getInitialGeneralSpouses,
} from '../data/initialConsorts';
import {
  collectEliminatedFactionConsorts,
  evaluateIslamicMerchantVisit,
} from './consortAcquisition';
import {
  getFactionCultureBonuses,
  grantFactionCulturePoints,
  INITIAL_CULTURE_POINTS,
  isBuildingUnlockedForFaction,
  isUnitUnlockedForFaction,
  tryAiUnlockCultureNode,
} from './cultureTree';
import { CULTURE_NODE_ORDER, STARTER_CULTURE_NODES_BY_CULTURE, UNIT_TO_CULTURE_NODE } from '../data/cultureTree';
import {
  advanceMilitaryProductionTurn,
  advanceSupplyConvoys,
  createInitialCityWarehouse,
  ensureCityMarketStock,
  ensureCityWarehouse,
  estimateSegmentedFoodTrade,
  executeMilitaryOrder,
  getCityGrainPriceInfo,
  interceptSupplyConvoy,
  isPortOrRiverCity,
  tradeCityMarket,
} from './militaryLogistics';
import {
  calcDivisionEquipmentCost,
  formArmyCorps,
  getAiFoodMinThreshold,
  getDivisionMaxSoldiers,
  issueWorkerTransportShips,
  meetsUnitUnlock,
  processArmyCorpsTurnMaintenance,
  processWorkerSeaRisk,
  returnArmyCorpsToCity,
  tryFormAiArmyCorps,
} from './armyCorps';
import {
  processWarProgressionTurn,
  reconcileNemesisOnRecruit,
  recordGeneralExecutionFeud,
  seedHistoricalNemeses,
} from './warProgression';
import { runAiDiplomacy } from './aiDiplomacy';
import {
  applyMentorTraining,
  checkEndings,
  decideDaughterRoute,
  processConsortDeliveries,
  getDebutAge,
  getFactionCapital,
  resolveDaughterChoice,
  updatePeaceCounters,
  DIPLOMACY_MARRIAGE_PRINCESS_PRESTIGE,
  DIPLOMACY_MARRIAGE_PRINCESS_VALUE,
} from './royalFamily';

export interface ActionResult {
  state: GameState;
  ok: boolean;
  error?: string;
}

let logSeq = 1;
let entitySeq = 100;

function createLog(
  year: number,
  season: Season,
  text: string,
  type: LogEntry['type'] = 'info'
): LogEntry {
  return {
    id: `log_${Date.now()}_${logSeq++}`,
    year,
    season,
    text,
    type,
  };
}

function appendLog(logs: LogEntry[], entry: LogEntry): LogEntry[] {
  return [entry, ...logs].slice(0, 75);
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function customDraftToGeneral(
  draft: CustomGeneralDraft,
  homeCityId: string,
  factionId: string | null,
  status: General['status'],
  isRuler = false
): General {
  return {
    id: draft.id,
    name: draft.name.trim() || '無名豪傑',
    factionId,
    cityId: homeCityId,
    homeCityId,
    regionTag: draft.regionTag,
    gender: draft.gender,
    birthYear: draft.birthYear,
    deathYear: Math.max(draft.birthYear + 20, draft.deathYear),
    fatherId: draft.fatherId || undefined,
    role: isRuler ? 'ruler' : status === 'wandering' ? 'wandering' : 'general',
    status,
    leadership: clamp(Math.round(draft.leadership), 1, 100),
    combat: clamp(Math.round(draft.combat), 1, 100),
    intellect: clamp(Math.round(draft.intellect), 1, 100),
    politics: clamp(Math.round(draft.politics), 1, 100),
    loyalty: isRuler ? 100 : factionId ? 95 : 80,
    isRuler,
    title: draft.title.trim() || (isRuler ? '開國之主' : '自創名將'),
    aptitudes: { ...draft.aptitudes },
    traits: draft.traits.slice(0, 2),
    traitNote: draft.traits.length > 0 ? `自製特技：${draft.traits.join('・')}` : undefined,
    portraitUrl: draft.portraitUrl || CUSTOM_PORTRAITS[0].url,
    treasureIds: [],
    isCustom: true,
  };
}

export function createInitialGameState(
  playerFactionId = 'mongol',
  mapStyle: MapStyleId = 'style_a',
  options?: NewGameOptions
): GameState {
  const lifespanMode = options?.lifespanMode ?? 'historical';
  const growthMode = options?.growthMode ?? 'normal';
  const customFaction = options?.customFaction;
  const effectivePlayerId = customFaction ? 'custom_player' : playerFactionId;

  const world = buildEurasiaWorld(effectivePlayerId);
  const tiles = { ...world.tiles };
  const factions = { ...world.factions };
  const cities = { ...world.cities };
  const generals = { ...world.generals };
  const units = { ...world.units };

  // Phase 4（王室傳承）：各勢力補王室欄位預設值（含開局既有後宮皇后／妃子）。
  for (const [id, f] of Object.entries(factions)) {
    const rulerGen = Object.values(generals).find(
      (g) => g.factionId === id && g.isRuler && g.status === 'active'
    );
    const initialHarem =
      f.harem && f.harem.length > 0
        ? f.harem
        : getInitialConsortsForFaction(id, rulerGen?.id ?? null);
    factions[id] = {
      ...f,
      harem: initialHarem,
      princesses: f.princesses ?? [],
      successionCount: f.successionCount ?? 0,
      crossCultureCaravanTrips: f.crossCultureCaravanTrips ?? 0,
      peaceSeasons: f.peaceSeasons ?? 0,
      culturePoints: f.culturePoints ?? INITIAL_CULTURE_POINTS,
      unlockedCultureNodes:
        f.unlockedCultureNodes ?? [...(STARTER_CULTURE_NODES_BY_CULTURE[f.culture] ?? [])],
    };
  }
  const initialGeneralSpouses = getInitialGeneralSpouses(generals, factions);

  // Inject custom generals saved in creator (unless already wired as custom faction members below)
  const customDrafts = options?.customGenerals ?? [];
  const defaultCapital =
    Object.values(cities).find((c) => c.factionId === playerFactionId)?.id ?? 'karakorum';

  for (const draft of customDrafts) {
    if (generals[draft.id]) continue;
    const isUnderage = 1206 - draft.birthYear < 15;
    const homeId = defaultCapital;
    generals[draft.id] = customDraftToGeneral(
      draft,
      homeId,
      null,
      isUnderage ? 'unborn' : 'wandering',
      false
    );
  }

  // Handle Custom Faction startup
  if (customFaction) {
    const cfId = 'custom_player';
    const cultureInfo = CULTURES[customFaction.culture] ?? CULTURES.mongol;
    const rulerDraft =
      customDrafts.find((d) => d.id === customFaction.rulerId) ?? customDrafts[0];
    const rulerName = rulerDraft?.name?.trim() || '無名霸主';
    const rulerPortraitUrl = rulerDraft?.portraitUrl || CUSTOM_PORTRAITS[0].url;

    let capitalCity: City;
    if (customFaction.startMode === 'replace_city' && customFaction.replaceCityId && cities[customFaction.replaceCityId]) {
      const target = cities[customFaction.replaceCityId];
      capitalCity = {
        ...target,
        factionId: cfId,
        culture: customFaction.culture,
        loyalty: 90,
      };
      cities[capitalCity.id] = capitalCity;
      const capTile = tiles[hexKey(capitalCity.col, capitalCity.row)];
      if (capTile) {
        tiles[hexKey(capitalCity.col, capitalCity.row)] = { ...capTile, ownerFactionId: cfId };
      }
      // Claim radius-2 unowned/former-city border tiles
      for (let r = Math.max(0, capitalCity.row - 2); r <= Math.min(MAP_ROWS - 1, capitalCity.row + 2); r++) {
        for (let c = Math.max(0, capitalCity.col - 2); c <= Math.min(MAP_COLS - 1, capitalCity.col + 2); c++) {
          if (hexDistance({ col: capitalCity.col, row: capitalCity.row }, { col: c, row: r }) <= 2) {
            const nt = tiles[hexKey(c, r)];
            if (nt && TERRAINS[nt.terrain].passable && (nt.ownerFactionId === target.factionId || !nt.ownerFactionId)) {
              tiles[hexKey(c, r)] = { ...nt, ownerFactionId: cfId };
            }
          }
        }
      }
    } else {
      const sc = clamp(Math.round(customFaction.startCol ?? 180), 2, MAP_COLS - 3);
      const sr = clamp(Math.round(customFaction.startRow ?? 77), 2, MAP_ROWS - 3);
      const key = hexKey(sc, sr);
      const existingTile = tiles[key];
      const safeTerrain =
        existingTile && TERRAINS[existingTile.terrain].passable ? existingTile.terrain : 'plains';
      const specId = resolveRegionalSpecialty(sc, sr, safeTerrain, MAP_COLS, MAP_ROWS);
      const specDef = SPECIALTIES[specId] ?? SPECIALTIES.frontier_goods;
      const newCityId = 'custom_capital';
      capitalCity = {
        id: newCityId,
        name: customFaction.capitalName?.trim() || `${customFaction.name}都城`,
        col: sc,
        row: sr,
        factionId: cfId,
        culture: customFaction.culture,
        scale: 3,
        population: 520000,
        gold: 500,
        food: 700,
        loyalty: 92,
        agriculture: Math.max(45, cultureInfo.baseCultureLevels.agriculture),
        pastoral: Math.max(45, cultureInfo.baseCultureLevels.pasture),
        commerce: Math.max(50, cultureInfo.baseCultureLevels.commerce),
        defense: 65,
        taxRate: 'normal',
        specialtyId: specId,
        specialty: specDef.name,
        cultureLevels: { ...cultureInfo.baseCultureLevels },
        investedThisTurn: false,
        searchedThisTurn: false,
      };
      cities[newCityId] = capitalCity;
      tiles[key] = {
        col: sc,
        row: sr,
        terrain: safeTerrain,
        hasRoad: true,
        improvement: 'none',
        ownerFactionId: cfId,
        cityId: newCityId,
        specialty: specDef.name,
        hasRiver: existingTile?.hasRiver ?? false,
      };
      for (let r = Math.max(0, sr - 2); r <= Math.min(MAP_ROWS - 1, sr + 2); r++) {
        for (let c = Math.max(0, sc - 2); c <= Math.min(MAP_COLS - 1, sc + 2); c++) {
          if (hexDistance({ col: sc, row: sr }, { col: c, row: r }) <= 2) {
            const nk = hexKey(c, r);
            const nt = tiles[nk];
            if (nt && TERRAINS[nt.terrain].passable && !nt.ownerFactionId) {
              tiles[nk] = { ...nt, ownerFactionId: cfId };
            }
          }
        }
      }
    }

    // Mark any prior factions as non-player
    for (const fid of Object.keys(factions)) {
      factions[fid] = { ...factions[fid], isPlayer: false };
    }
    factions[cfId] = {
      id: cfId,
      name: customFaction.name.trim() || '新興霸國',
      rulerName,
      culture: customFaction.culture,
      regionTag: customFaction.regionTag,
      rulerPortraitUrl,
      isCustom: true,
      color: customFaction.color || '#d4a13d',
      accentColor: customFaction.accentColor || '#fae19e',
      isPlayer: true,
      gold: 1200,
      food: 1400,
      // Phase 3C-3：聲望開局預設 50。
      prestige: 50,
      // Phase 4（王室傳承）：自創勢力亦補王室欄位預設值。
      harem: [],
      princesses: [],
      successionCount: 0,
      crossCultureCaravanTrips: 0,
      peaceSeasons: 0,
      culturePoints: INITIAL_CULTURE_POINTS,
      unlockedCultureNodes: [...(STARTER_CULTURE_NODES_BY_CULTURE[customFaction.culture] ?? [])],
      description: `由${rulerName}於 1206 年創立的新興勢力，自「${capitalCity.name}」崛起逐鹿歐亞！`,
    };

    // Assign custom ruler
    if (rulerDraft) {
      generals[rulerDraft.id] = customDraftToGeneral(
        rulerDraft,
        capitalCity.id,
        cfId,
        'active',
        true
      );
    }

    // Assign up to 3 custom retainers
    for (const retId of (customFaction.retainerIds ?? []).slice(0, 3)) {
      if (rulerDraft && retId === rulerDraft.id) continue;
      const retDraft = customDrafts.find((d) => d.id === retId);
      if (retDraft) {
        generals[retDraft.id] = customDraftToGeneral(
          retDraft,
          capitalCity.id,
          cfId,
          'active',
          false
        );
      }
    }

    // Spawn the starting Work Corps for the custom faction — led only.
    // The worker is led by a retainer stationed in the capital (highest
    // politics, non-ruler); if no retainer can be assigned, no opening
    // worker is spawned at all — never an unled one. No opening combat
    // units (Phase 3B-21).
    const customLeader = Object.values(generals)
      .filter(
        (g) =>
          g.status === 'active' &&
          g.factionId === cfId &&
          g.cityId === capitalCity.id &&
          !g.isRuler
      )
      .sort((a, b) => b.politics - a.politics)[0];
    if (customLeader) {
      const workerId = `unit_custom_worker_${entitySeq++}`;
      units[workerId] = {
        id: workerId,
        name: `${factions[cfId].name.slice(0, 2)}第一工作隊`,
        type: 'worker',
        factionId: cfId,
        generalId: customLeader.id,
        homeCityId: capitalCity.id,
        col: capitalCity.col,
        row: capitalCity.row,
        ap: 6,
        maxAp: 6,
        strength: 30,
      };
    }
  }

  const playerFaction = factions[effectivePlayerId] ?? Object.values(factions)[0];

  // Phase W1：確保開局每座都市皆配置初始倉庫
  for (const [cid, ct] of Object.entries(cities)) {
    if (!ct.warehouse) {
      cities[cid] = { ...ct, warehouse: createInitialCityWarehouse(ct) };
    }
  }

  // Phase W4：埋設史實宿敵關係
  const seededGenerals = seedHistoricalNemeses(generals, 1206);
  for (const [gid, g] of Object.entries(seededGenerals)) {
    generals[gid] = g;
  }

  return {
    version: 4,
    started: true,
    mapStyle,
    lifespanMode,
    // Phase 4（王室傳承）：子嗣成長模式（預設 15 歲成年）與王室／結局欄位。
    growthMode,
    pendingDaughterChoice: null,
    endingsAchieved: [],
    pendingEnding: null,
    lockedEngagements: {},
    lastTalentDiscoveryYear: 0,
    aiLastTalentDiscoveryYear: {},
    year: 1206,
    month: 1,
    halfMonth: 'early',
    season: 'spring',
    turn: 1,
    mapCols: MAP_COLS,
    mapRows: MAP_ROWS,
    tiles,
    factions,
    cities,
    generals,
    treasures: world.treasures,
    units,
    caravans: world.caravans,
    market: createMarketState('spring', 1),
    // Phase 3C-1：外交關係層——開局全數中立、關係值 0。
    relations: buildDefaultRelations(Object.keys(factions)),
    // Phase 3C-3：歷史事件——開局尚無已觸發事件、無待決事件、無圍困計數。
    triggeredEvents: [],
    pendingEvent: null,
    eventCounters: {},
    // Phase 3C-4：季節奇遇——開局無待決奇遇、無聯姻／出仕記錄。
    pendingEncounter: null,
    encounterCounters: {},
    // Phase 3C-5：AI 外交提示（本季尚無）與玩家宣戰紀錄（開局尚無）。
    aiDiplomacyAlerts: [],
    playerDeclaredWars: {},
    nationDelegated: false,
    pendingCityCaptures: [],
    generalSpouses: initialGeneralSpouses,
    pendingConsortOffers: [],
    lastIslamicMerchantConsortYear: 0,
    supplyConvoys: {},
    banquetAffinitySeed: ((Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0) || 1,
    playerFactionId: playerFaction.id,
    selectedHexKey: null,
    selectedUnitId: null,
    pendingBattle: null,
    logs: [
      createLog(
        1206,
        'spring',
        `1206年1月上旬（春），${playerFaction.rulerName}統率「${playerFaction.name}」於歐亞大陸啟程（${lifespanMode === 'historical' ? '史實壽命' : '架空長壽'}）。已載入 ${Object.keys(generals).length} 位名將、${Object.keys(factions).length} 大勢力與 ${Object.keys(cities).length} 座歷史名城！`,
        'milestone'
      ),
    ],
  };
}

/**
 * Computes a faction's peak knowledge across all owned cities for each culture axis.
 */
/** @deprecated 舊 8 軸文化已由勢力文化典章（28 節點／CP）取代，僅保留供舊測試相容。 */
export function getFactionCultureLevels(state: GameState, factionId: string): CultureLevels {
  const faction = state.factions[factionId];
  const fallback = faction ? CULTURES[faction.culture].baseCultureLevels : CULTURES.mongol.baseCultureLevels;
  const peak: CultureLevels = { ...fallback };

  const ownedCities = Object.values(state.cities).filter((c) => c.factionId === factionId);
  if (ownedCities.length === 0) return peak;

  for (const axis of CULTURE_AXIS_ORDER) {
    peak[axis] = Math.max(...ownedCities.map((c) => c.cultureLevels[axis] ?? 0));
  }
  return peak;
}

/** @deprecated 舊 8 軸文化門檻已由勢力文化典章（28 節點／CP）取代，僅保留供舊測試相容。 */
export function meetsCultureRequirement(
  levels: CultureLevels,
  req?: Partial<CultureLevels>
): { met: boolean; missing: string[] } {
  if (!req) return { met: true, missing: [] };
  const missing: string[] = [];
  for (const axis of CULTURE_AXIS_ORDER) {
    const need = req[axis];
    if (typeof need === 'number' && (levels[axis] ?? 0) < need) {
      missing.push(`${CULTURE_AXIS_LABELS[axis]}${need}`);
    }
  }
  return { met: missing.length === 0, missing };
}

const MAX_CONNECTED_CITY_ROAD_STEPS = 25;
const roadConnectedCitiesCache = new WeakMap<GameState['tiles'], Map<string, City[]>>();
const factionRoadSpecialtiesCache = new WeakMap<
  GameState['tiles'],
  Map<string, Map<string, RoadConnectedSpecialty[]>>
>();

/**
 * Finds cities connected to `startCity` along continuous road/city/caravanserai hexes
 * (bounded to 25 road steps, cached per immutable `state.tiles` reference).
 */
export function findRoadConnectedCities(state: GameState, startCity: City): City[] {
  let tileCache = roadConnectedCitiesCache.get(state.tiles);
  if (!tileCache) {
    tileCache = new Map<string, City[]>();
    roadConnectedCitiesCache.set(state.tiles, tileCache);
  }
  const cacheKey = `${startCity.id}|${startCity.factionId}|${Object.keys(state.cities).length}`;
  const cached = tileCache.get(cacheKey);
  if (cached) return cached;

  const startKey = hexKey(startCity.col, startCity.row);
  const visited = new Set<string>([startKey]);
  const queue: Array<{ key: string; dist: number }> = [{ key: startKey, dist: 0 }];
  const connected: City[] = [];

  for (let head = 0; head < queue.length; head++) {
    const { key: cur, dist } = queue[head];
    const { col, row } = parseHexKey(cur);
    const tile = state.tiles[cur];
    if (tile?.cityId && tile.cityId !== startCity.id) {
      const otherCity = state.cities[tile.cityId];
      if (otherCity) {
        connected.push(otherCity);
      }
    }
    if (dist >= MAX_CONNECTED_CITY_ROAD_STEPS) continue;

    for (const n of getNeighbors(col, row, state.mapCols, state.mapRows)) {
      const nKey = hexKey(n.col, n.row);
      if (visited.has(nKey)) continue;
      const nt = state.tiles[nKey];
      if (!nt) continue;
      if (nt.hasRoad || nt.cityId !== null || nt.improvement === 'caravanserai') {
        visited.add(nKey);
        queue.push({ key: nKey, dist: dist + 1 });
      }
    }
  }

  tileCache.set(cacheKey, connected);
  return connected;
}

/**
 * Phase W1：都市有效腹地半徑隨規模升級：
 * Lv.1–2 → 2 格、Lv.3–4 → 3 格、Lv.5 → 4 格。
 */
export function getCityWorkingRadius(scale: number): number {
  if (scale <= 2) return 2;
  if (scale <= 4) return 3;
  return 4;
}

/**
 * 防止相鄰己方都市重疊腹地重複計稅：回傳該格在有效半徑內距離最近的己方都市
 * （同距離取規模較大者，再依 id 字典序穩定排序）。
 */
export function getPrimaryOwnerCityForTile(
  state: GameState,
  col: number,
  row: number,
  factionId: string
): City | null {
  let best: City | null = null;
  let bestDist = Infinity;
  for (const c of Object.values(state.cities)) {
    if (c.factionId !== factionId) continue;
    const dist = hexDistance({ col: c.col, row: c.row }, { col, row });
    if (dist > getCityWorkingRadius(c.scale)) continue;
    if (
      !best ||
      dist < bestDist ||
      (dist === bestDist && c.scale > best.scale) ||
      (dist === bestDist && c.scale === best.scale && c.id < best.id)
    ) {
      best = c;
      bestDist = dist;
    }
  }
  return best;
}

export interface RoadConnectedSpecialty {
  specialtyId: SpecialtyId;
  col: number;
  row: number;
  dist: number;
}

/**
 * 透過連續道路（≤ 15 格、不經過敵對領土）連通至某都市的野外特產清單。
 * 改採每勢力一次多源 BFS（O(V)）並以不可變 `state.tiles` 為 WeakMap 快取鍵，
 * 每一處野外特產自動歸屬距離最近的連通己方都市（同距取 id 字典序較小者）。
 */
export function getRoadConnectedSpecialties(
  state: GameState,
  cityId: string
): RoadConnectedSpecialty[] {
  const city = state.cities[cityId];
  if (!city) return [];

  const factionId = city.factionId;
  let perTiles = factionRoadSpecialtiesCache.get(state.tiles);
  if (!perTiles) {
    perTiles = new Map<string, Map<string, RoadConnectedSpecialty[]>>();
    factionRoadSpecialtiesCache.set(state.tiles, perTiles);
  }
  const fCacheKey = `${factionId}|${Object.keys(state.cities).length}`;
  let citySpecMap = perTiles.get(fCacheKey);
  if (!citySpecMap) {
    citySpecMap = new Map<string, RoadConnectedSpecialty[]>();
    const MAX_ROAD_STEPS = 15;
    const fCities = Object.values(state.cities)
      .filter((c) => c.factionId === factionId)
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

    const visited = new Set<string>();
    const queue: Array<{ col: number; row: number; dist: number; ownerCityId: string }> = [];
    for (const fc of fCities) {
      const sk = hexKey(fc.col, fc.row);
      if (!state.tiles[sk] || visited.has(sk)) continue;
      visited.add(sk);
      queue.push({ col: fc.col, row: fc.row, dist: 0, ownerCityId: fc.id });
    }

    for (let head = 0; head < queue.length; head++) {
      const cur = queue[head];
      if (cur.dist >= MAX_ROAD_STEPS) continue;
      for (const nb of getNeighbors(cur.col, cur.row, state.mapCols, state.mapRows)) {
        const nk = hexKey(nb.col, nb.row);
        if (visited.has(nk)) continue;
        const nt = state.tiles[nk];
        if (!nt || !TERRAINS[nt.terrain].passable) continue;
        if (nt.ownerFactionId && nt.ownerFactionId !== factionId) continue;
        if (!nt.hasRoad && !nt.cityId) continue;
        const nd = cur.dist + 1;
        visited.add(nk);
        if (nt.resourceSpecialtyId && !nt.cityId && nt.hasRoad) {
          let list = citySpecMap.get(cur.ownerCityId);
          if (!list) {
            list = [];
            citySpecMap.set(cur.ownerCityId, list);
          }
          list.push({
            specialtyId: nt.resourceSpecialtyId,
            col: nb.col,
            row: nb.row,
            dist: nd,
          });
        }
        queue.push({ col: nb.col, row: nb.row, dist: nd, ownerCityId: cur.ownerCityId });
      }
    }
    perTiles.set(fCacheKey, citySpecMap);
  }

  return citySpecMap.get(cityId) ?? [];
}

export function calculateCityPreview(state: GameState, cityId: string): CityIncomePreview {
  const city = state.cities[cityId];
  if (!city) {
    return {
      goldIncome: 0,
      foodIncome: 0,
      popGrowth: 0,
      roadConnected: false,
      connectedCityCount: 0,
      nearbyFarms: 0,
      nearbyPastures: 0,
      nearbyVillages: 0,
      nearbyMarkets: 0,
      nearbyAcademies: 0,
      nearbySpecialCount: 0,
      nearbyCaravanserais: 0,
      nearbyCanals: 0,
      nearbyHorseBreedings: 0,
      nearbyCitadels: 0,
      farmBonus: 0,
      pastureBonus: 0,
      commerceBonus: 0,
      roadBonus: 0,
      specialBonusGold: 0,
      specialBonusFood: 0,
      roadConnectedSpecialties: [],
      roadSpecialtyBonusGold: 0,
    };
  }

  let nearbyFarms = 0;
  let nearbyPastures = 0;
  let nearbyVillages = 0;
  let nearbyMarkets = 0;
  let nearbyAcademies = 0;
  let nearbyCaravanserais = 0;
  let nearbyCanals = 0;
  let nearbyHorseBreedings = 0;
  let nearbyCitadels = 0;
  let nearbyHarvestedResources = 0;
  let nearbyRiverFarms = 0;
  const harvestedKeys = new Set<string>();

  // Scan within city's dynamic working radius (Lv.1-2: 2, Lv.3-4: 3, Lv.5: 4)
  const radius = getCityWorkingRadius(city.scale);
  const scanPad = radius + 1;
  const minRow = Math.max(0, city.row - scanPad);
  const maxRow = Math.min(state.mapRows - 1, city.row + scanPad);
  const minCol = Math.max(0, city.col - scanPad);
  const maxCol = Math.min(state.mapCols - 1, city.col + scanPad);

  for (let r = minRow; r <= maxRow; r++) {
    for (let c = minCol; c <= maxCol; c++) {
      const tile = state.tiles[hexKey(c, r)];
      if (!tile || tile.improvement === 'none') continue;
      if (tile.ownerFactionId && tile.ownerFactionId !== city.factionId) continue;
      const dist = hexDistance({ col: city.col, row: city.row }, { col: tile.col, row: tile.row });
      if (dist <= radius) {
        const primary = getPrimaryOwnerCityForTile(state, tile.col, tile.row, city.factionId);
        if (primary && primary.id !== city.id) continue;
        if (tile.resourceSpecialtyId) {
          nearbyHarvestedResources++;
          harvestedKeys.add(hexKey(tile.col, tile.row));
        }
        if (tile.hasRiver && (tile.improvement === 'farm' || tile.improvement === 'irrigation_canal')) {
          nearbyRiverFarms++;
        }
        switch (tile.improvement) {
          case 'farm':
            nearbyFarms++;
            break;
          case 'pasture':
            nearbyPastures++;
            break;
          case 'village':
            nearbyVillages++;
            break;
          case 'market':
            nearbyMarkets++;
            break;
          case 'academy':
            nearbyAcademies++;
            break;
          case 'caravanserai':
            nearbyCaravanserais++;
            break;
          case 'irrigation_canal':
            nearbyCanals++;
            break;
          case 'horse_breeding':
            nearbyHorseBreedings++;
            break;
          case 'citadel':
            nearbyCitadels++;
            break;
        }
      }
    }
  }

  const nearbySpecialCount =
    nearbyCaravanserais + nearbyCanals + nearbyHorseBreedings + nearbyCitadels;

  const connectedCities = findRoadConnectedCities(state, city);
  const connectedCityCount = connectedCities.length;
  const roadConnected = connectedCityCount > 0;
  const roadSpecs = getRoadConnectedSpecialties(state, city.id);
  const roadOnlySpecs = roadSpecs.filter((s) => !harvestedKeys.has(hexKey(s.col, s.row)));
  const roadSpecialtyBonusGold = roadOnlySpecs.length * 20;
  const roadConnectedSpecialties = Array.from(new Set(roadSpecs.map((s) => s.specialtyId)));
  const cultureBonuses = getFactionCultureBonuses(state, city.factionId);

  const taxMult = city.taxRate === 'high' ? 1.3 : city.taxRate === 'low' ? 0.75 : 1;
  const autumnMult = state.season === 'autumn' ? 1.4 : state.season === 'winter' ? 0.8 : 1;

  const baseGold = Math.round(
    (42 + city.commerce * 0.55 + city.population / 8000 + city.scale * 16) * taxMult
  );
  const commerceBonus =
    nearbyMarkets * 26 +
    nearbyVillages * 14 +
    nearbyPastures * 8 +
    nearbyHarvestedResources * 20 +
    roadSpecialtyBonusGold;
  const roadBonus = Math.min(
    180,
    connectedCities.reduce(
      (sum, other) => sum + (other.culture !== city.culture ? 32 : 20),
      0
    )
  );
  const specialBonusGold =
    nearbyCaravanserais * 42 + nearbyHorseBreedings * 26 + nearbyCitadels * 15;

  const baseFood = Math.round(
    (50 + city.agriculture * 0.6 + city.pastoral * 0.4 + city.scale * 18) * autumnMult
  );
  const farmBonus = Math.round((nearbyFarms * 30 + nearbyRiverFarms * 15) * autumnMult);
  const pastureBonus = Math.round(nearbyPastures * 22 * (state.season === 'winter' ? 0.9 : 1));
  const villageFood = nearbyVillages * 14;
  const specialBonusFood = Math.round(
    nearbyCanals * 55 * autumnMult +
      nearbyHorseBreedings * 34 * (state.season === 'winter' ? 0.95 : 1)
  );

  const goldIncomeRaw = Math.round(baseGold + commerceBonus + roadBonus + specialBonusGold);
  const foodIncomeRaw = Math.round(
    (baseFood + farmBonus + pastureBonus + villageFood + specialBonusFood) * cultureBonuses.foodMult
  );

  // Governor politics bonus (if an active governor is appointed)
  let govBonusPct = 0;
  if (city.governorGeneralId) {
    const gov = state.generals[city.governorGeneralId];
    if (gov && gov.status === 'active' && gov.factionId === city.factionId) {
      const effGov = getEffectiveGeneralStats(state, gov);
      govBonusPct = Math.round(Math.max(0, effGov.politics - 40) * 0.35);
    }
  }
  const govMult = 1 + govBonusPct / 100;
  // Phase W0 半月制：金錢改為半月稅（約原季稅 1/6，保底 15 金）；
  // 糧食改為 9 月秋收大糧（×2.0）與稻作文化圈 5 月下旬夏收小糧（×0.75），
  // 非收成回合僅結算牧場／牧馬場的微幅畜牧產出。
  const halfMonthGoldRaw = Math.max(15, Math.round(goldIncomeRaw / 6));
  // Phase 3C-3（EV-20 A 田稅減收）：事件田稅修正乘在金收入上。
  const taxIncomeMult =
    1 + getActiveFactionModifierValue(state, city.factionId, 'taxIncome');
  const goldIncome = Math.round(Math.round(halfMonthGoldRaw * govMult) * taxIncomeMult);

  const curMonth = state.month ?? defaultMonthForSeason(state.season);
  const curHalfMonth = state.halfMonth ?? 'early';
  const foodIncomeMult =
    1 + getActiveFactionModifierValue(state, city.factionId, 'foodIncome');
  let foodIncome = 0;
  let isHarvestTurn = false;
  let harvestNote = '9月秋收';
  if (isAutumnHarvestTurn(curMonth, curHalfMonth)) {
    foodIncome = Math.round(Math.round(foodIncomeRaw * 2.0 * govMult) * foodIncomeMult);
    isHarvestTurn = true;
    harvestNote = '秋收大糧';
  } else if (isSummerRiceHarvestTurn(curMonth, curHalfMonth, city.culture)) {
    foodIncome = Math.round(Math.round(foodIncomeRaw * 0.75 * govMult) * foodIncomeMult);
    isHarvestTurn = true;
    harvestNote = '稻作夏收';
  } else {
    const pastoralHalfMonth = Math.round(
      (city.pastoral * 0.9 + pastureBonus + nearbyHorseBreedings * 30) / 6
    );
    foodIncome = Math.round(Math.round(pastoralHalfMonth * govMult) * foodIncomeMult);
    harvestNote = '9月秋收';
  }

  const loyaltyFactor = city.loyalty >= 75 ? 1.15 : city.loyalty < 50 ? 0.6 : 1;
  const taxPopMult = city.taxRate === 'low' ? 1.35 : city.taxRate === 'high' ? 0.65 : 1;
  // 加入比例成長項（每季自然約 0.45%），避免百萬大城在百分比天災後長期倒退
  const seasonalPopGrowth =
    (1200 +
      city.scale * 600 +
      nearbyVillages * 1100 +
      nearbyFarms * 450 +
      nearbyCanals * 900 +
      Math.round(city.population * 0.0045)) *
    loyaltyFactor *
    taxPopMult *
    cultureBonuses.popGrowthMult;
  const popGrowth = Math.max(10, Math.round(seasonalPopGrowth / TURNS_PER_SEASON));

  return {
    goldIncome,
    foodIncome,
    popGrowth,
    roadConnected,
    connectedCityCount,
    nearbyFarms,
    nearbyPastures,
    nearbyVillages,
    nearbyMarkets,
    nearbyAcademies,
    nearbySpecialCount,
    nearbyCaravanserais,
    nearbyCanals,
    nearbyHorseBreedings,
    nearbyCitadels,
    farmBonus,
    pastureBonus,
    commerceBonus,
    roadBonus,
    specialBonusGold,
    specialBonusFood,
    isHarvestTurn,
    harvestNote,
    roadConnectedSpecialties,
    roadSpecialtyBonusGold,
  };
}

export function getFactionSummary(state: GameState, factionId: string): {
  goldIncome: number;
  foodIncome: number;
  totalPopulation: number;
  cityCount: number;
  unitCount: number;
  caravanCount: number;
  territoryCount: number;
} {
  let goldIncome = 0;
  let foodIncome = 0;
  let totalPopulation = 0;
  let cityCount = 0;

  for (const city of Object.values(state.cities)) {
    if (city.factionId !== factionId) continue;
    cityCount++;
    totalPopulation += city.population;
    const preview = calculateCityPreview(state, city.id);
    goldIncome += preview.goldIncome;
    foodIncome += preview.foodIncome;
  }

  const unitCount = Object.values(state.units).filter((u) => u.factionId === factionId).length;
  const caravanCount = Object.values(state.caravans).filter(
    (c) => c.factionId === factionId
  ).length;
  // Lightweight estimate avoids scanning all 24,000 hexes on every React render
  const territoryCount = cityCount * 19;

  return {
    goldIncome,
    foodIncome,
    totalPopulation,
    cityCount,
    unitCount,
    caravanCount,
    territoryCount,
  };
}

export function moveUnit(
  state: GameState,
  unitId: string,
  targetCol: number,
  targetRow: number
): ActionResult {
  const unit = state.units[unitId];
  if (!unit) return { state, ok: false, error: '找不到指定部隊。' };
  if (unit.factionId !== state.playerFactionId) {
    return { state, ok: false, error: '無法指揮其他勢力的部隊。' };
  }
  if (unit.col === targetCol && unit.row === targetRow) {
    return { state, ok: true };
  }
  if (
    unit.lockedEngagementId &&
    state.lockedEngagements?.[unit.lockedEngagementId]
  ) {
    return {
      state,
      ok: false,
      error: '部隊正處於對峙交戰狀態，須繼續決戰或撤退方可脫離。',
    };
  }

  const targetKey = hexKey(targetCol, targetRow);
  const reachable = getReachableHexes(state, unit);
  const node = reachable.get(targetKey);
  if (!node) {
    return { state, ok: false, error: '行動力不足或目標地形無法通行。' };
  }

  const newTiles = { ...state.tiles };
  const targetTile = newTiles[targetKey];
  if (!targetTile) return { state, ok: false, error: '無效的目標格位。' };

  if (targetTile.ownerFactionId === null && TERRAINS[targetTile.terrain].passable) {
    newTiles[targetKey] = {
      ...targetTile,
      ownerFactionId: unit.factionId,
    };
  }

  const newAp = Math.max(0, Math.round((unit.ap - node.cost) * 100) / 100);
  const updatedUnit: Unit = {
    ...unit,
    col: targetCol,
    row: targetRow,
    ap: newAp,
    roadPlan: null,
    isSeaTransporting: unit.armyCorps
      ? targetTile.terrain === 'ocean' &&
        unit.armyCorps.divisions.some((d) => d.unitType !== 'warship')
      : unit.isSeaTransporting,
  };

  let nextState: GameState = {
    ...state,
    tiles: newTiles,
    units: {
      ...state.units,
      [unit.id]: updatedUnit,
    },
    selectedHexKey: targetKey,
    selectedUnitId: unit.id,
  };

  // Phase W1：戰鬥部隊踏上敵對勢力輜重輸送隊所在格時，自動攔截劫奪 60% 物資
  if (unit.type !== 'worker' && nextState.supplyConvoys) {
    const hostileConvoys = Object.values(nextState.supplyConvoys).filter(
      (cv) =>
        cv.factionId !== unit.factionId &&
        cv.col === targetCol &&
        cv.row === targetRow &&
        getAttackBlockReason(nextState, unit.factionId, cv.factionId) === null
    );
    for (const cv of hostileConvoys) {
      const raid = interceptSupplyConvoy(nextState, unit.id, cv.id);
      if (raid.ok) nextState = raid.state;
    }
  }

  return { ok: true, state: nextState };
}

/* ------------------------------------------------------------------ */
/* Phase 3B-19：大地圖遭遇觸發與攻城都市歸屬                            */
/* ------------------------------------------------------------------ */

/** 戰鬥部隊（工作隊不參戰，與戰術會話層的 isCombatUnit 同一口徑）。 */
function isCombatUnitLocal(unit: Unit): boolean {
  return unit.type !== 'worker';
}

/**
 * 攻城守軍：先找站在城格上的同勢力戰鬥部隊，再找鄰接城格的同勢力
 * 戰鬥部隊；各取兵力最強者。皆無時回傳 null（空城，可直接佔領）。
 */
export function findSiegeDefender(state: GameState, city: City): Unit | null {
  const defenders = Object.values(state.units).filter(
    (u) => u.factionId === city.factionId && isCombatUnitLocal(u)
  );
  const onCity = defenders
    .filter((u) => u.col === city.col && u.row === city.row)
    .sort((a, b) => b.strength - a.strength);
  if (onCity.length > 0) return onCity[0];
  const adjacent = defenders
    .filter((u) => hexDistance(u, city) <= 1)
    .sort((a, b) => b.strength - a.strength);
  return adjacent[0] ?? null;
}

export interface MoveEncounter {
  kind: 'field' | 'siege';
  /** 目標敵軍 id；null 表示空城（無守軍，可直接佔領，不開戰）。 */
  targetUnitId: string | null;
  /** 攻城目標都市 id；野戰為 null。 */
  targetCityId: string | null;
  /** 目標所屬勢力 id（Phase 3C-1：攻擊守門與自動宣戰用）。 */
  targetFactionId: string | null;
  /** 攻擊被外交守門擋下時的原因（同盟／停戰／附庸）；可攻擊時為 null。 */
  blockedReason: string | null;
  cityName: string | null;
  defenderName: string | null;
  defenderFactionName: string | null;
  attackerName: string;
  /** TR-11 孫子兵法伏擊（Phase 3B-27，(b) 類第 3 項）：守方有參戰部隊的
   * 帶隊武將持有孫子兵法且擲骰命中時為 true，伏擊方為守方勢力。 */
  ambush: boolean;
  ambushFactionId: string | null;
}

/**
 * TR-11 孫子兵法伏擊（Phase 3B-27，(b) 類第 3 項）：
 * - 觸發條件：守方參戰部隊（目標敵軍＋其鄰接同勢力戰鬥部隊，與
 *   createBattleSession 同口徑）中，有帶隊武將持有孫子兵法（TR-11）。
 * - 機率 25%（SPEC §3.2「奇襲／埋伏成功率 +25%」；確定性亂數，同一
 *   種子結果穩定，測試可覆寫種子）。
 * - 效果見 tacticalBattle.applyAmbush：伏兵方先手、首回合 AP +2，
 *   對方全軍士氣 -10。
 */
export const SUN_TZU_TREASURE_ID = 'TR-11';
export const AMBUSH_CHANCE = 0.25;

/** 確定性擲骰：mulberry32 取第一個值（與戰術引擎同一亂數族）。 */
export function ambushRoll(seed: number): boolean {
  let a = seed >>> 0;
  a = (a + 0x6d2b79f5) >>> 0;
  let t = a;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const roll = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return roll < AMBUSH_CHANCE;
}

export function getAmbushForEncounter(
  state: GameState,
  attackerUnitId: string,
  targetUnitId: string,
  seed: number
): { ambushed: boolean; ambushFactionId: string | null } {
  const noAmbush = { ambushed: false, ambushFactionId: null as string | null };
  const attacker = state.units[attackerUnitId];
  const target = state.units[targetUnitId];
  if (!attacker || !target) return noAmbush;
  if (attacker.factionId === target.factionId) return noAmbush;
  const defenderIds = [
    targetUnitId,
    ...Object.values(state.units)
      .filter(
        (u) =>
          u.id !== targetUnitId &&
          u.factionId === target.factionId &&
          isCombatUnitLocal(u) &&
          hexDistance(target, u) <= 1
      )
      .map((u) => u.id),
  ].slice(0, 4);
  const hasSunTzu = defenderIds.some((id) => {
    const unit = state.units[id];
    const general = unit?.generalId ? state.generals[unit.generalId] : undefined;
    return (general?.treasureIds ?? []).includes(SUN_TZU_TREASURE_ID);
  });
  if (!hasSunTzu) return noAmbush;
  if (!ambushRoll(seed)) return noAmbush;
  return { ambushed: true, ambushFactionId: target.factionId };
}

/* ------------------------------------------------------------------ */
/* TR-19 雙龍虎符：遠征糧耗（Phase 3B-27，(b) 類第 4 項）               */
/* ------------------------------------------------------------------ */

/**
 * 遠征糧耗（最小實作）：遊戲原本沒有「部隊每季耗糧」概念，糧食只有勢力
 * 層級的都市歲入。本項新增：部隊停在非自家領土（所在格 ownerFactionId
 * 不是自己勢力，含無主地）時，每季耗糧；自家領土內不耗糧。商隊不走
 * 部隊糧耗（商隊是獨立的 Caravan 紀錄，不在 units 裡）。
 * - 基準：每支部隊每季 20 糧（本項新增數字，寫進 SPEC §3.2）。
 * - TR-19 雙龍虎符：帶隊武將持有時，該部隊遠征糧耗 -15%（每季 17 糧；
 *   SPEC 原有效果數字，使用者 2026-12-20 決定改回 -15%。基準取 20 而
 *   非 10，是為了讓 -15% 落在整數（20 × 0.85 = 17）；10 的 -15% 是
 *   8.5 糧，會出現小數糧食）。
 */
export const TIGER_TALLY_TREASURE_ID = 'TR-19';
export const EXPEDITION_FOOD_PER_UNIT = 20;
export const TIGER_TALLY_DISCOUNT_RATE = 0.15;

export function getUnitExpeditionFoodInfo(
  state: GameState,
  unit: Unit
): { cost: number; abroad: boolean; discounted: boolean } {
  const tile = state.tiles[hexKey(unit.col, unit.row)];
  const abroad = tile?.ownerFactionId !== unit.factionId;
  if (!abroad) return { cost: 0, abroad: false, discounted: false };
  const general = unit.generalId ? state.generals[unit.generalId] : undefined;
  const discounted = (general?.treasureIds ?? []).includes(TIGER_TALLY_TREASURE_ID);
  return {
    cost: discounted
      ? Math.round(EXPEDITION_FOOD_PER_UNIT * (1 - TIGER_TALLY_DISCOUNT_RATE))
      : EXPEDITION_FOOD_PER_UNIT,
    abroad: true,
    discounted,
  };
}

/** 某勢力本季遠征糧耗總額（供 endTurn 扣除與測試用）。 */
export function calcExpeditionFoodCost(
  state: GameState,
  factionId: string
): { total: number; unitCount: number; discountedCount: number } {
  let total = 0;
  let unitCount = 0;
  let discountedCount = 0;
  for (const unit of Object.values(state.units)) {
    if (unit.factionId !== factionId) continue;
    const info = getUnitExpeditionFoodInfo(state, unit);
    if (!info.abroad) continue;
    total += info.cost;
    unitCount += 1;
    if (info.discounted) discountedCount += 1;
  }
  return { total, unitCount, discountedCount };
}

/**
 * 玩家部隊點選目標格時是否觸發遭遇戰（不移動、不改狀態，純判斷）：
 * - 目標格有敵方戰鬥部隊 → 野戰；該敵軍站在己方都市格上 → 攻城戰。
 * - 目標格為敵方都市 → 攻城戰；有守軍時目標為守軍，無守軍時為空城
 *   （targetUnitId 為 null，確認後直接佔領，不開戰）。
 * - 其餘情形（空地、友軍格、工作隊、商隊）回傳 null，走正常移動。
 * 敵方都市格與敵軍格本就被 getReachableHexes 擋下、點了也移不進去，
 * 故此判斷須在 App 的 handleMoveUnit 呼叫 moveUnit 之前先攔截。
 */
export function getMoveEncounter(
  state: GameState,
  unitId: string,
  targetCol: number,
  targetRow: number
): MoveEncounter | null {
  const unit = state.units[unitId];
  if (!unit || unit.factionId !== state.playerFactionId) return null;
  if (!isCombatUnitLocal(unit)) return null;

  const enemyUnit = Object.values(state.units).find(
    (u) =>
      u.factionId !== unit.factionId &&
      isCombatUnitLocal(u) &&
      u.col === targetCol &&
      u.row === targetRow
  );
  if (enemyUnit) {
    const tile = state.tiles[hexKey(targetCol, targetRow)];
    const city = tile?.cityId ? state.cities[tile.cityId] : undefined;
    const isSiege = Boolean(city && city.factionId === enemyUnit.factionId);
    const ambush = getAmbushForEncounter(
      state,
      unit.id,
      enemyUnit.id,
      deriveBattleSeed(state, unit.id)
    );
    return {
      kind: isSiege ? 'siege' : 'field',
      targetUnitId: enemyUnit.id,
      targetCityId: isSiege ? city!.id : null,
      targetFactionId: enemyUnit.factionId,
      blockedReason: getAttackBlockReason(state, unit.factionId, enemyUnit.factionId),
      cityName: isSiege ? city!.name : null,
      defenderName: enemyUnit.name,
      defenderFactionName:
        state.factions[enemyUnit.factionId]?.name ?? enemyUnit.factionId,
      attackerName: unit.name,
      ambush: ambush.ambushed,
      ambushFactionId: ambush.ambushFactionId,
    };
  }

  const city = Object.values(state.cities).find(
    (c) => c.col === targetCol && c.row === targetRow && c.factionId !== unit.factionId
  );
  if (city) {
    const defender = findSiegeDefender(state, city);
    const ambush = defender
      ? getAmbushForEncounter(state, unit.id, defender.id, deriveBattleSeed(state, unit.id))
      : { ambushed: false, ambushFactionId: null as string | null };
    return {
      kind: 'siege',
      targetUnitId: defender?.id ?? null,
      targetCityId: city.id,
      targetFactionId: city.factionId,
      blockedReason: getAttackBlockReason(state, unit.factionId, city.factionId),
      cityName: city.name,
      defenderName: defender?.name ?? null,
      defenderFactionName: state.factions[city.factionId]?.name ?? city.factionId,
      attackerName: unit.name,
      ambush: ambush.ambushed,
      ambushFactionId: ambush.ambushFactionId,
    };
  }

  return null;
}

/** 勢力消滅時非君主武將被俘機率（確定性 FNV-1a 雜湊擲骰；君主必定 100% 被俘）。 */
export const ELIMINATION_CAPTURE_RATE = 0.45;

function hashUnitRoll(seed: number, cityId: string, generalId: string): number {
  const s = `${seed}|${cityId}|${generalId}`;
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return (h >>> 0) / 4294967296;
}

/**
 * 佔領都市（空城直接佔領與攻城戰勝利共用）：
 * - 都市與城格領土改屬新勢力，清除原太守與委任標記。
 * - 若原勢力**仍有其他都市**：城內現役駐將（含太守／軍師／君主）全數撤退至最近的友城，
 *   保留官職、勢力、忠誠與寶物。
 * - 若原勢力**失去最後一座都市（勢力消滅）**：
 *   - 清除該勢力殘留部隊與商隊。
 *   - **君主必定被俘**；其餘現役武將按確定性種子擲骰（45% 被俘、55% 成為在野武將）。
 *   - 若攻佔方為玩家，俘虜留在佇列等候玩家逐一決定「登用／放逐／處決」；
 *     若攻佔方為 AI，俘虜自動放逐為在野武將（寶物歸入城庫）。
 * - 凡涉及玩家攻下／失守都市，或有任何勢力被消滅，皆寫入 `pendingCityCaptures` 彈出提示畫面。
 */
export function captureCity(
  state: GameState,
  cityId: string,
  newFactionId: string,
  opts?: { seed?: number }
): ActionResult & {
  releasedGeneralNames: string[];
  retreatedGeneralNames: string[];
  retreatCityId: string | null;
  capturedGeneralIds: string[];
  factionEliminated: boolean;
} {
  const emptyMeta = {
    releasedGeneralNames: [] as string[],
    retreatedGeneralNames: [] as string[],
    retreatCityId: null as string | null,
    capturedGeneralIds: [] as string[],
    factionEliminated: false,
  };
  const city = state.cities[cityId];
  if (!city) return { state, ok: false, error: '找不到指定都市。', ...emptyMeta };
  if (city.factionId === newFactionId) {
    return { state, ok: false, error: '該都市已屬此勢力。', ...emptyMeta };
  }
  const oldFactionId = city.factionId;
  const newFaction = state.factions[newFactionId];
  const oldFaction = state.factions[oldFactionId];
  if (!newFaction) {
    return { state, ok: false, error: '找不到攻佔勢力。', ...emptyMeta };
  }

  const newGenerals = { ...state.generals };
  const newTreasures = { ...state.treasures };
  const newFactions = { ...state.factions };
  let newUnits = state.units;
  let newCaravans = state.caravans;
  let newSupplyConvoys = state.supplyConvoys ?? {};
  let newLockedEngagements = state.lockedEngagements ?? {};
  let newRelations = state.relations ?? {};
  const releasedGeneralNames: string[] = [];
  const retreatedGeneralNames: string[] = [];
  const capturedGeneralIds: string[] = [];
  const captives: PendingCaptureGeneral[] = [];

  const remainingCities = Object.values(state.cities)
    .filter((c) => c.factionId === oldFactionId && c.id !== cityId)
    .sort((a, b) => hexDistance(a, city) - hexDistance(b, city) || a.id.localeCompare(b.id));

  const factionEliminated = remainingCities.length === 0;
  let retreatCityId: string | null = null;
  let retreatCityName: string | null = null;
  let requiresPlayerDisposal = false;

  const newLogs = [...state.logs];

  if (!factionEliminated) {
    // 分支 A：原勢力仍有其他城市 → 城內駐將（排除野外帶兵者）撤退至最近友城，
    // 並將直接站在陷落城格上的舊勢力部隊撤離至鄰近非敵城格或友城。
    const retreatCity = remainingCities[0];
    retreatCityId = retreatCity.id;
    retreatCityName = retreatCity.name;
    const fieldedGeneralIds = new Set<string>();
    for (const u of Object.values(state.units)) {
      if (u.factionId !== oldFactionId) continue;
      if (u.generalId) fieldedGeneralIds.add(u.generalId);
      if (u.armyCorps) {
        fieldedGeneralIds.add(u.armyCorps.commanderId);
        if (u.armyCorps.strategistId) fieldedGeneralIds.add(u.armyCorps.strategistId);
        for (const div of u.armyCorps.divisions) {
          fieldedGeneralIds.add(div.generalId);
        }
      }
    }
    const stationed = Object.values(state.generals).filter(
      (g) =>
        g.cityId === cityId &&
        g.factionId === oldFactionId &&
        g.status === 'active' &&
        !fieldedGeneralIds.has(g.id)
    );
    for (const gen of stationed) {
      newGenerals[gen.id] = {
        ...gen,
        cityId: retreatCity.id,
      };
      retreatedGeneralNames.push(gen.name);
    }
    for (const u of Object.values(newUnits)) {
      if (u.factionId === oldFactionId && u.col === city.col && u.row === city.row) {
        const isSafeTile = (col: number, row: number): boolean => {
          const nt = state.tiles[hexKey(col, row)];
          if (!nt || nt.terrain === 'ocean' || nt.terrain === 'mountain') return false;
          if (nt.cityId) return false;
          return !Object.values(newUnits).some(
            (other) => other.id !== u.id && other.col === col && other.row === row
          );
        };
        const safeNeighbor = getNeighbors(u.col, u.row, state.mapCols, state.mapRows).find((nb) =>
          isSafeTile(nb.col, nb.row)
        );
        // L13：本城周邊無空格時，先找撤退城周邊的空格，真的都沒有才疊到撤退城格
        // （原直接取撤退城座標未檢查佔位，多支部隊會疊在同一城格）。
        const retreatNeighbor =
          safeNeighbor ??
          getNeighbors(retreatCity.col, retreatCity.row, state.mapCols, state.mapRows).find((nb) =>
            isSafeTile(nb.col, nb.row)
          );
        const dest = retreatNeighbor ?? { col: retreatCity.col, row: retreatCity.row };
        newUnits[u.id] = { ...u, col: dest.col, row: dest.row };
      }
    }
    const logText =
      retreatedGeneralNames.length > 0
        ? `「${city.name}」陷落，改屬「${newFaction.name}」；守城武將 ${retreatedGeneralNames.join('、')} 撤退至「${retreatCity.name}」。`
        : `「${city.name}」陷落，改屬「${newFaction.name}」。`;
    newLogs.unshift(createLog(state.year, state.season, logText, 'info'));
  } else {
    // 分支 B：最後一座都市陷落 → 勢力消滅，繳獲半數殘餘國庫並標記滅亡
    if (oldFaction) {
      const lootGold = Math.round(oldFaction.gold * 0.5);
      const lootFood = Math.round(oldFaction.food * 0.5);
      newFactions[oldFactionId] = {
        ...oldFaction,
        gold: 0,
        food: 0,
        rulerName: '（已滅亡）',
        advisorGeneralId: null,
        modifiers: [],
        princesses: [],
        peaceSeasons: 0,
      };
      newFactions[newFactionId] = {
        ...newFaction,
        gold: newFaction.gold + lootGold,
        food: newFaction.food + lootFood,
      };
    }
    newUnits = Object.fromEntries(
      Object.entries(state.units).filter(([, u]) => u.factionId !== oldFactionId)
    );
    newCaravans = Object.fromEntries(
      Object.entries(state.caravans).filter(([, c]) => c.factionId !== oldFactionId)
    );
    newSupplyConvoys = Object.fromEntries(
      Object.entries(state.supplyConvoys ?? {}).filter(([, cv]) => cv.factionId !== oldFactionId)
    );
    newLockedEngagements = Object.fromEntries(
      Object.entries(state.lockedEngagements ?? {}).filter(
        ([, eng]) =>
          eng.attackerFactionId !== oldFactionId && eng.defenderFactionId !== oldFactionId
      )
    );
    newRelations = { ...(state.relations ?? {}) };
    for (const key of Object.keys(newRelations)) {
      const [a, b] = key.split('|');
      if (a === oldFactionId || b === oldFactionId) {
        newRelations[key] = { value: 0, status: 'neutral' };
      }
    }

    const activeGens = Object.values(state.generals)
      .filter((g) => g.factionId === oldFactionId && g.status === 'active')
      .sort((a, b) => {
        const aR = a.isRuler || a.role === 'ruler' ? 0 : 1;
        const bR = b.isRuler || b.role === 'ruler' ? 0 : 1;
        return aR - bR || a.id.localeCompare(b.id);
      });

    const seed = opts?.seed ?? state.year * 1000 + state.turn * 17;
    const isPlayerConqueror = newFactionId === state.playerFactionId;

    for (const gen of activeGens) {
      const isRulerGen = gen.isRuler || gen.role === 'ruler';
      const isCaptured =
        isRulerGen || hashUnitRoll(seed, cityId, gen.id) < ELIMINATION_CAPTURE_RATE;

      if (isCaptured) {
        capturedGeneralIds.push(gen.id);
        const capInfo: PendingCaptureGeneral = {
          generalId: gen.id,
          name: gen.name,
          isRuler: isRulerGen,
          title: gen.title,
          portraitUrl: gen.portraitUrl,
          leadership: gen.leadership,
          combat: gen.combat,
          intellect: gen.intellect,
          politics: gen.politics,
        };
        if (isPlayerConqueror) {
          // H7：待處置俘虜設為 wandering（非 active），避免被視為現役武將
          newGenerals[gen.id] = {
            ...gen,
            status: 'wandering',
            cityId,
            factionId: null,
            role: 'wandering',
            isRuler: false,
            loyalty: isLoyaltyExempt(gen) ? DEMOTED_LOYALTY : gen.loyalty,
          };
          captives.push(capInfo);
        } else {
          // AI 消滅勢力：自動放逐為在野武將，寶物歸入城庫
          for (const tid of gen.treasureIds) {
            if (newTreasures[tid]) {
              newTreasures[tid] = { ...newTreasures[tid], ownerGeneralId: null, cityId };
            }
          }
          newGenerals[gen.id] = {
            ...gen,
            status: 'wandering',
            factionId: null,
            role: 'wandering',
            isRuler: false,
            cityId,
            treasureIds: [],
            loyalty: isLoyaltyExempt(gen) ? DEMOTED_LOYALTY : gen.loyalty,
          };
          releasedGeneralNames.push(gen.name);
          captives.push({ ...capInfo, resolved: 'exile' });
        }
      } else {
        // 未被俘：成為在野武將，寶物歸入城庫
        for (const tid of gen.treasureIds) {
          if (newTreasures[tid]) {
            newTreasures[tid] = { ...newTreasures[tid], ownerGeneralId: null, cityId };
          }
        }
        newGenerals[gen.id] = {
          ...gen,
          status: 'wandering',
          factionId: null,
          role: 'wandering',
          isRuler: false,
          cityId,
          treasureIds: [],
          loyalty: isLoyaltyExempt(gen) ? DEMOTED_LOYALTY : gen.loyalty,
        };
        releasedGeneralNames.push(gen.name);
      }
    }

    requiresPlayerDisposal = isPlayerConqueror && captives.length > 0;
    const oldFactionName = oldFaction?.name ?? oldFactionId;
    const parts = [`【勢力消滅】「${oldFactionName}」最後一座都市「${city.name}」陷落，勢力覆滅！`];
    if (capturedGeneralIds.length > 0) {
      parts.push(`俘虜 ${captives.map((c) => c.name).join('、')}`);
    }
    if (releasedGeneralNames.length > 0 && !requiresPlayerDisposal) {
      parts.push(`在野 ${releasedGeneralNames.join('、')}`);
    } else if (releasedGeneralNames.length > 0) {
      parts.push(`流落在野 ${releasedGeneralNames.join('、')}`);
    }
    newLogs.unshift(createLog(state.year, state.season, parts.join(' '), 'milestone'));
  }

  const minPopAfterCapture = Math.min(city.population, 5000);
  const nextPopAfterCapture = Math.max(minPopAfterCapture, Math.round(city.population * 0.88));
  const capturePopLoss = city.population - nextPopAfterCapture;
  const nextDefAfterCapture = Math.max(10, city.defense - 30);
  if (capturePopLoss > 0 || nextDefAfterCapture < city.defense) {
    newLogs.unshift(
      createLog(
        state.year,
        state.season,
        `「${city.name}」易主歷經戰火，人口減少 ${capturePopLoss.toLocaleString()}（剩 ${nextPopAfterCapture.toLocaleString()}）、城防降至 ${nextDefAfterCapture}。`,
        'info'
      )
    );
  }

  const newCities = {
    ...state.cities,
    [cityId]: {
      ...city,
      factionId: newFactionId,
      governorGeneralId: null,
      delegated: false,
      population: nextPopAfterCapture,
      defense: nextDefAfterCapture,
      constructionJob: null,
      researchJob: null,
    },
  };
  if (city.constructionJob || city.researchJob) {
    newLogs.unshift(
      createLog(
        state.year,
        state.season,
        `「${city.name}」易主，城內進行中的工程與研鑽毀於戰火。`,
        'info'
      )
    );
  }
  // 城格與腹地領土改屬；若原勢力已滅亡則徹底清除全圖所有殘餘舊勢力色塊
  const cityRadius = getCityWorkingRadius(city.scale);
  const newTiles = { ...state.tiles };
  for (const [key, tile] of Object.entries(state.tiles)) {
    if (tile.ownerFactionId !== oldFactionId) continue;
    const dist = hexDistance(tile, city);
    if (factionEliminated) {
      newTiles[key] = {
        ...tile,
        ownerFactionId: dist <= cityRadius + 1 ? newFactionId : null,
      };
    } else if (dist <= cityRadius) {
      const closerSurviving = remainingCities.some((rc) => hexDistance(tile, rc) < dist);
      if (!closerSurviving) {
        newTiles[key] = { ...tile, ownerFactionId: newFactionId };
      }
    }
  }
  const cityTileKey = hexKey(city.col, city.row);
  if (newTiles[cityTileKey]) {
    newTiles[cityTileKey] = { ...newTiles[cityTileKey], ownerFactionId: newFactionId };
  }

  const shouldNotify =
    newFactionId === state.playerFactionId ||
    oldFactionId === state.playerFactionId ||
    factionEliminated;
  const newPendingCaptures: PendingCityCapture[] = shouldNotify
    ? [
        ...(state.pendingCityCaptures ?? []),
        {
          cityId,
          cityName: city.name,
          cityCulture: city.culture,
          attackerFactionId: newFactionId,
          attackerFactionName: newFaction.name,
          defenderFactionId: oldFactionId,
          defenderFactionName: oldFaction?.name ?? oldFactionId,
          factionEliminated,
          retreatCityId,
          retreatCityName,
          retreatedGeneralNames,
          wanderingGeneralNames: releasedGeneralNames,
          captives,
          requiresPlayerDisposal,
        },
      ]
    : [...(state.pendingCityCaptures ?? [])];

  let newPendingConsortOffers = [...(state.pendingConsortOffers ?? [])];
  if (factionEliminated) {
    const elimResult = collectEliminatedFactionConsorts(
      {
        ...state,
        factions: newFactions,
        generals: newGenerals,
        pendingConsortOffers: newPendingConsortOffers,
      },
      newFactionId,
      oldFactionId
    );
    for (const [fid, fac] of Object.entries(elimResult.state.factions)) {
      newFactions[fid] = fac;
    }
    if (newFactions[oldFactionId]) {
      newFactions[oldFactionId] = { ...newFactions[oldFactionId], harem: [] };
    }
    newPendingConsortOffers = elimResult.state.pendingConsortOffers ?? newPendingConsortOffers;
    for (const note of elimResult.notes) {
      newLogs.unshift(createLog(state.year, state.season, note, 'milestone'));
    }
  }

  const rawCaptureState: GameState = {
    ...state,
    cities: newCities,
    tiles: newTiles,
    generals: newGenerals,
    treasures: newTreasures,
    factions: newFactions,
    units: newUnits,
    caravans: newCaravans,
    supplyConvoys: newSupplyConvoys,
    lockedEngagements: newLockedEngagements,
    relations: newRelations,
    pendingCityCaptures: newPendingCaptures,
    pendingConsortOffers: newPendingConsortOffers,
    logs: newLogs.slice(0, 120),
  };
  const reconciledCapture = reconcileCityScaleOnPopulationDrop(rawCaptureState, cityId).state;

  return {
    ok: true,
    state: reconciledCapture,
    releasedGeneralNames,
    retreatedGeneralNames,
    retreatCityId,
    capturedGeneralIds,
    factionEliminated,
  };
}

/** 處置勢力消滅後待決的單一俘虜武將（登用／放逐／處決）。 */
export function resolveCityCaptureCaptive(
  state: GameState,
  generalId: string,
  action: CaptiveDisposalAction
): ActionResult {
  const queue = state.pendingCityCaptures ?? [];
  const head = queue[0];
  if (!head) return { state, ok: false, error: '目前無待處置的俘虜。' };
  const idx = head.captives.findIndex((c) => c.generalId === generalId);
  if (idx === -1) return { state, ok: false, error: '找不到該俘虜。' };
  const cap = head.captives[idx];
  if (cap.resolved) return { state, ok: false, error: '該俘虜已處置完畢。' };

  const gen = state.generals[generalId];
  if (!gen) return { state, ok: false, error: '找不到武將資料。' };
  if (gen.status === 'deceased') {
    return { state, ok: false, error: '該俘虜已過世，無法處置。' };
  }

  const newGenerals = { ...state.generals };
  const newTreasures = { ...state.treasures };
  let logText = '';

  if (action === 'recruit') {
    newGenerals[generalId] = {
      ...gen,
      status: 'active',
      factionId: head.attackerFactionId,
      cityId: head.cityId,
      homeCityId: head.cityId,
      role: 'general',
      isRuler: false,
      loyalty: DEMOTED_LOYALTY,
    };
    logText = `「${gen.name}」歸降「${head.attackerFactionName}」，駐紮於「${head.cityName}」（忠誠 ${DEMOTED_LOYALTY}）。`;
  } else if (action === 'exile') {
    for (const tid of gen.treasureIds) {
      if (newTreasures[tid]) {
        newTreasures[tid] = { ...newTreasures[tid], ownerGeneralId: null, cityId: head.cityId };
      }
    }
    newGenerals[generalId] = {
      ...gen,
      status: 'wandering',
      factionId: null,
      cityId: head.cityId,
      role: 'wandering',
      isRuler: false,
      treasureIds: [],
      loyalty: DEMOTED_LOYALTY,
    };
    logText = `放逐「${gen.name}」，成為「${head.cityName}」在野人士。`;
  } else {
    for (const tid of gen.treasureIds) {
      if (newTreasures[tid]) {
        newTreasures[tid] = { ...newTreasures[tid], ownerGeneralId: null, cityId: head.cityId };
      }
    }
    newGenerals[generalId] = {
      ...gen,
      status: 'deceased',
      factionId: null,
      role: 'wandering',
      isRuler: false,
      treasureIds: [],
    };
    logText = `處決俘虜「${gen.name}」。`;
  }

  const nextCaptives = head.captives.slice();
  nextCaptives[idx] = { ...cap, resolved: action };
  const nextQueue = [{ ...head, captives: nextCaptives }, ...queue.slice(1)];

  let nextState: GameState = {
    ...state,
    generals: newGenerals,
    treasures: newTreasures,
    pendingCityCaptures: nextQueue,
    logs: appendLog(state.logs, createLog(state.year, state.season, logText, 'milestone')),
  };

  if (action === 'execute') {
    nextState = recordGeneralExecutionFeud(nextState, generalId, head.attackerFactionId);
  } else if (action === 'recruit') {
    const rec = reconcileNemesisOnRecruit(nextState, generalId, head.attackerFactionId);
    nextState = rec.state;
    if (rec.notes.length > 0) {
      nextState = {
        ...nextState,
        logs: appendLog(
          nextState.logs,
          createLog(nextState.year, nextState.season, rec.notes.join('；'), 'milestone')
        ),
      };
    }
  }

  return {
    ok: true,
    state: nextState,
  };
}

/** 一次處置佇列首筆城池攻陷／勢力消滅視窗中所有尚未決斷的俘虜。 */
export function resolveAllCityCaptureCaptives(
  state: GameState,
  action: CaptiveDisposalAction
): ActionResult {
  const head = state.pendingCityCaptures?.[0];
  if (!head) return { state, ok: false, error: '目前無待處置的俘虜。' };
  const unresolvedIds = head.captives
    .filter((c) => !c.resolved)
    .map((c) => c.generalId);
  if (unresolvedIds.length === 0) {
    return { state, ok: false, error: '目前無待處置的俘虜。' };
  }
  let working = state;
  for (const gid of unresolvedIds) {
    const res = resolveCityCaptureCaptive(working, gid, action);
    if (res.ok) working = res.state;
  }
  return { ok: true, state: working };
}

/** 關閉佇列首筆城池攻陷／勢力消滅視窗（仍有未處置俘虜時拒絕關閉）。 */
export function dismissPendingCityCapture(state: GameState): ActionResult {
  const queue = state.pendingCityCaptures ?? [];
  const head = queue[0];
  if (!head) return { state, ok: true };
  if (head.requiresPlayerDisposal && head.captives.some((c) => !c.resolved)) {
    return { state, ok: false, error: '尚有俘虜未處置，請先選擇登用、放逐或處決。' };
  }
  return {
    ok: true,
    state: {
      ...state,
      pendingCityCaptures: queue.slice(1),
    },
  };
}

/**
 * 移入剛佔領的都市（Phase 3B-19）：部隊須在城格鄰格、都市已屬該部隊
 * 勢力。直接寫入城格位置（耗 AP 1），不走尋路——城格上可能還站著
 * 原勢力的非戰鬥單位（如工作隊），尋路會把該格視為敵軍格而擋下，
 * 但佔領後的都市格本就可進入；原勢力殘留單位留在原地，下季自行離開。
 */
export function occupyCapturedCity(
  state: GameState,
  unitId: string,
  cityId: string
): ActionResult {
  const unit = state.units[unitId];
  const city = state.cities[cityId];
  if (!unit) return { state, ok: false, error: '找不到指定部隊。' };
  if (!city) return { state, ok: false, error: '找不到指定都市。' };
  if (city.factionId !== unit.factionId) {
    return { state, ok: false, error: '該都市尚未改屬此勢力。' };
  }
  if (hexDistance(unit, city) > 1) {
    return { state, ok: false, error: '部隊不在該都市鄰格，無法移入。' };
  }
  return {
    ok: true,
    state: {
      ...state,
      units: {
        ...state.units,
        [unitId]: {
          ...unit,
          col: city.col,
          row: city.row,
          ap: Math.max(0, Math.round((unit.ap - 1) * 100) / 100),
        },
      },
    },
  };
}

/**
 * AI 行軍：離該部隊最近的敵方目標（敵方戰鬥部隊或敵方都市）。
 * Phase 3C-1：跳過同盟／停戰期／附庸關係的對象（不得互相攻擊）；
 * 若該勢力有共同出兵焦點（jointWarTarget，且盟友與目標仍交戰中），
 * 優先以該目標勢力為敵。
 */
export function findNearestEnemyTarget(
  state: GameState,
  unit: Unit
): { kind: 'unit'; unit: Unit } | { kind: 'city'; city: City } | null {
  // 共同出兵焦點：此勢力任一關係上記的 jointWarTarget，且行軍方與目標仍交戰中。
  let focusFactionId: string | null = null;
  for (const [key, rel] of Object.entries(state.relations ?? {})) {
    if (!rel.jointWarTarget) continue;
    const [a, b] = key.split('|');
    if (a !== unit.factionId && b !== unit.factionId) continue;
    if (getRelation(state, unit.factionId, rel.jointWarTarget).status !== 'war') continue;
    focusFactionId = rel.jointWarTarget;
    break;
  }
  // 優先鎖定已正式宣戰且仍有城市或戰鬥部隊的交戰國，避免戰爭中分散攻擊中立勢力。
  const activeWarEnemyIds = new Set<string>();
  if (!focusFactionId) {
    for (const otherId of Object.keys(state.factions)) {
      if (otherId === unit.factionId) continue;
      if (getRelation(state, unit.factionId, otherId).status !== 'war') continue;
      const hasTarget =
        Object.values(state.cities).some((c) => c.factionId === otherId) ||
        Object.values(state.units).some((u) => u.factionId === otherId && isCombatUnitLocal(u));
      if (hasTarget) activeWarEnemyIds.add(otherId);
    }
  }
  const scanNearest = (allowed: (factionId: string) => boolean) => {
    let bestUnit: Unit | null = null;
    let bestUnitDist = Infinity;
    for (const other of Object.values(state.units)) {
      if (other.factionId === unit.factionId || !isCombatUnitLocal(other)) continue;
      if (!allowed(other.factionId)) continue;
      const d = hexDistance(unit, other);
      if (d < bestUnitDist) {
        bestUnitDist = d;
        bestUnit = other;
      }
    }
    let bestCity: City | null = null;
    let bestCityDist = Infinity;
    for (const city of Object.values(state.cities)) {
      if (city.factionId === unit.factionId) continue;
      if (!allowed(city.factionId)) continue;
      const d = hexDistance(unit, city);
      if (d < bestCityDist) {
        bestCityDist = d;
        bestCity = city;
      }
    }
    // 等距時先打敵軍再攻城。
    if (bestUnit && bestUnitDist <= bestCityDist) return { kind: 'unit' as const, unit: bestUnit };
    if (bestCity) return { kind: 'city' as const, city: bestCity };
    if (bestUnit) return { kind: 'unit' as const, unit: bestUnit };
    return null;
  };
  if (activeWarEnemyIds.size > 0) {
    const warTarget = scanNearest((fid) => activeWarEnemyIds.has(fid));
    if (warTarget) return warTarget;
  }
  const isAttackable = (factionId: string): boolean => {
    if (focusFactionId && factionId !== focusFactionId) return false;
    return getAttackBlockReason(state, unit.factionId, factionId) === null;
  };
  return scanNearest(isAttackable);
}

/** AI 行軍：可達格中離目標最近且嚴格拉近距離的一格（等距取移動耗費較低者）。 */
function pickStepToward(
  state: GameState,
  unit: Unit,
  target: { col: number; row: number }
): { col: number; row: number } | null {
  const curDist = hexDistance(unit, target);
  const reachable = getReachableHexes(state, unit);
  let best: { col: number; row: number; dist: number; cost: number } | null = null;
  for (const [key, node] of reachable) {
    if (key === hexKey(unit.col, unit.row)) continue;
    const { col, row } = parseHexKey(key);
    const dist = hexDistance({ col, row }, target);
    if (dist >= curDist) continue;
    if (!best || dist < best.dist || (dist === best.dist && node.cost < best.cost)) {
      best = { col, row, dist, cost: node.cost };
    }
  }
  return best ? { col: best.col, row: best.row } : null;
}

/** 待處理遭遇戰的種子：回合數與部隊 id 衍生，同一觸發結果穩定。 */
export function deriveBattleSeed(state: GameState, unitId: string): number {
  let hash = state.turn * 1000003 + 7;
  for (let i = 0; i < unitId.length; i++) {
    hash = (hash * 31 + unitId.charCodeAt(i)) >>> 0;
  }
  return (hash % 2147483646) + 1;
}

export function canPerformBuildAction(
  state: GameState,
  unitId: string,
  action: BuildActionType
): { allowed: boolean; reason?: string } {
  const unit = state.units[unitId];
  if (!unit) return { allowed: false, reason: '找不到部隊' };
  if (unit.type !== 'worker') return { allowed: false, reason: '僅工作隊可執行建設' };

  const def = BUILD_ACTIONS[action];
  const faction = state.factions[unit.factionId];
  if (!faction) return { allowed: false, reason: '找不到所屬勢力' };

  // M5：引擎層封堵即時建造——都市設施只能由「都市」指令指派武將督建
  // （有工期）；道路／拆路／築城仍走即時路徑。舊的文化解鎖檢查（isSpecial）
  // 已無可達路徑，隨之移除（解鎖改由 startCityConstruction 的 slot 檢查把關）。
  if (action !== 'road' && action !== 'demolish_road' && action !== 'new_city') {
    return {
      allowed: false,
      reason: '都市設施請由「都市」指令指派武將督建（依政治力計算工期）。',
    };
  }

  if (unit.ap < def.apCost) {
    return { allowed: false, reason: `需要行動力 ${def.apCost}（剩餘 ${unit.ap}）` };
  }
  if (faction.gold < def.goldCost || faction.food < def.foodCost) {
    return {
      allowed: false,
      reason: `資源不足（需 金${def.goldCost} / 糧${def.foodCost}）`,
    };
  }

  const tile = state.tiles[hexKey(unit.col, unit.row)];
  if (!tile) return { allowed: false, reason: '無效地形' };

  if (!def.allowedTerrains.includes(tile.terrain)) {
    return { allowed: false, reason: `${TERRAINS[tile.terrain].name}無法${def.label}` };
  }

  if (tile.ownerFactionId && tile.ownerFactionId !== unit.factionId) {
    return { allowed: false, reason: '無法在他國領土上進行建設' };
  }

  if (action === 'road') {
    if (tile.hasRoad || tile.cityId) {
      return { allowed: false, reason: '此格已有街道或都市' };
    }
    return { allowed: true };
  }

  if (action === 'demolish_road') {
    if (tile.cityId) {
      return { allowed: false, reason: '無法拆除都市核心街道' };
    }
    if (!tile.hasRoad) {
      return { allowed: false, reason: '此格目前沒有街道可拆除' };
    }
    return { allowed: true };
  }

  if (tile.cityId) {
    return { allowed: false, reason: '都市所在地塊無法重複建造設施' };
  }

  // 一格一種：已有其他設施時，須先拆除才能改建（道路與築城除外——道路
  // 是獨立旗標可與設施共存；築城為消耗性動作，沿用既有行為直接取代該格設施）
  if (
    action !== 'new_city' &&
    tile.improvement !== 'none' &&
    tile.improvement !== action
  ) {
    return {
      allowed: false,
      reason: `此格已有${IMPROVEMENT_LABELS[tile.improvement]}，須先拆除才能改建為${def.label}`,
    };
  }

  if (action === 'new_city') {
    for (const city of Object.values(state.cities)) {
      if (hexDistance({ col: unit.col, row: unit.row }, { col: city.col, row: city.row }) < 3) {
        return { allowed: false, reason: `距離「${city.name}」過近（需間隔至少 3 格）` };
      }
    }
    return { allowed: true };
  }

  if (tile.improvement === action) {
    return { allowed: false, reason: '此格已建有相同設施' };
  }

  return { allowed: true };
}

/**
 * 新城自動命名：名池取自該地所屬文化圈（Phase 3B-11：按地圖劃分文化圈），
 * 不再取自建城勢力的文化圈。玩家自訂城名時直接用玩家輸入的名字。
 */
function pickNewCityName(
  state: GameState,
  culture: CultureId,
  customName?: string,
): string {
  const trimmed = customName?.trim();
  if (trimmed) return trimmed;
  const pool = CULTURES[culture].newCityNames;
  const existingNames = new Set(Object.values(state.cities).map((c) => c.name));
  const candidate = pool.find((n) => !existingNames.has(n));
  if (candidate) return candidate;
  return `${CULTURES[culture].shortName}鎮 ${Object.keys(state.cities).length + 1}`;
}

export function buildImprovement(
  state: GameState,
  unitId: string,
  action: BuildActionType,
  customCityName?: string,
  seedOverride?: number
): ActionResult {
  const check = canPerformBuildAction(state, unitId, action);
  if (!check.allowed) {
    return { state, ok: false, error: check.reason };
  }

  const unit = state.units[unitId];
  const faction = state.factions[unit.factionId];
  const def = BUILD_ACTIONS[action];
  const key = hexKey(unit.col, unit.row);
  const tile = state.tiles[key];

  const newTiles = { ...state.tiles };
  const newCities = { ...state.cities };
  const newUnits = { ...state.units };

  const updatedFaction = {
    ...faction,
    gold: faction.gold - def.goldCost,
    food: faction.food - def.foodCost,
  };

  let logText = '';

  if (action === 'road') {
    newTiles[key] = {
      ...tile,
      hasRoad: true,
      ownerFactionId: tile.ownerFactionId ?? unit.factionId,
    };
    logText = `${faction.name}於 (${unit.col}, ${unit.row}) 修築了街道，交通與貿易更加暢通。`;
  } else if (action === 'demolish_road') {
    newTiles[key] = {
      ...tile,
      hasRoad: false,
    };
    logText = `${faction.name}拆除了 (${unit.col}, ${unit.row}) 的街道。`;
  } else if (action === 'new_city') {
    // Phase 3B-11：新城文化按地點決定——建在哪個文化圈裡，就用那個文化圈的
    // 風格、文化等級與城名池，不再按建城勢力的文化圈。玩家自訂城名時名字用
    // 玩家輸入的，文化風仍按地點決定。AI 築城走同一條路徑，一併適用。
    const placeCulture = getCultureAt(state.cities, unit.col, unit.row);
    const cityName = pickNewCityName(state, placeCulture, customCityName);
    const newCityId = `city_${Date.now()}_${entitySeq++}`;
    const cultureInfo = CULTURES[placeCulture];

    // Inherit local wild specialty node if present on tile or adjacent hex, else resolve by region
    let localSpecId: SpecialtyId =
      tile.resourceSpecialtyId ??
      resolveRegionalSpecialty(unit.col, unit.row, tile.terrain, state.mapCols, state.mapRows);
    if (!tile.resourceSpecialtyId) {
      for (const n of getNeighbors(unit.col, unit.row, state.mapCols, state.mapRows)) {
        const nt = newTiles[hexKey(n.col, n.row)];
        if (nt?.resourceSpecialtyId) {
          localSpecId = nt.resourceSpecialtyId;
          break;
        }
      }
    }
    const localSpecDef = SPECIALTIES[localSpecId] ?? SPECIALTIES.frontier_goods;

    newTiles[key] = {
      ...tile,
      cityId: newCityId,
      hasRoad: true,
      improvement: 'none',
      ownerFactionId: unit.factionId,
      specialty: localSpecDef.name,
    };

    for (const n of getNeighbors(unit.col, unit.row, state.mapCols, state.mapRows)) {
      const nKey = hexKey(n.col, n.row);
      const nt = newTiles[nKey];
      if (nt && TERRAINS[nt.terrain].passable && !nt.ownerFactionId) {
        newTiles[nKey] = { ...nt, ownerFactionId: unit.factionId };
      }
    }

    newCities[newCityId] = {
      id: newCityId,
      name: cityName,
      col: unit.col,
      row: unit.row,
      factionId: unit.factionId,
      culture: placeCulture,
      scale: 1,
      population: 120000,
      gold: 150,
      food: 200,
      loyalty: 85,
      agriculture: Math.max(20, Math.round(cultureInfo.baseCultureLevels.agriculture * 0.6)),
      pastoral: Math.max(20, Math.round(cultureInfo.baseCultureLevels.pasture * 0.6)),
      commerce: Math.max(20, Math.round(cultureInfo.baseCultureLevels.commerce * 0.6)),
      defense: 35,
      taxRate: 'normal',
      specialtyId: localSpecId,
      specialty: localSpecDef.name,
      cultureLevels: { ...cultureInfo.baseCultureLevels },
      investedThisTurn: false,
      searchedThisTurn: false,
    };

    delete newUnits[unit.id];
    logText = `${faction.name}築造了新都市「${cityName}」（${cultureInfo.name}，特產：${localSpecDef.name}），勢力版圖隨之擴張！`;
  }

  if (action !== 'new_city' && newUnits[unit.id]) {
    newUnits[unit.id] = {
      ...unit,
      ap: Math.max(0, Math.round((unit.ap - def.apCost) * 100) / 100),
    };
  }

  const builtState: GameState = {
    ...state,
    tiles: newTiles,
    cities: newCities,
    units: newUnits,
    factions: {
      ...state.factions,
      [faction.id]: updatedFaction,
    },
    selectedUnitId: action === 'new_city' ? null : unit.id,
    logs: appendLog(
      state.logs,
      createLog(
        state.year,
        state.season,
        logText,
        action === 'new_city' ? 'milestone' : 'build'
      )
    ),
  };

  // Phase 3C-4（SE-10 古墓寶物出土）：工作隊完成一處建設時 8% 機率出土寶物；
  // 拆除街道不算建設完成，不觸發。
  if (action === 'demolish_road') {
    return { ok: true, state: builtState };
  }
  const tomb = maybeTriggerTombTreasure(builtState, faction.id, unit, seedOverride);
  return { ok: true, state: tomb.state };
}

/**
 * 築城格的地形層檢查（與 canPerformBuildAction 的 new_city 格位條件一致，
 * 但不檢查工作隊當下位置／行動力／金糧，供 AI 跨海築城選址時對假設格位逐格判斷）。
 */
export function isValidNewCityTile(state: GameState, factionId: string, col: number, row: number): boolean {
  const tile = state.tiles[hexKey(col, row)];
  if (!tile) return false;
  if (!BUILD_ACTIONS.new_city.allowedTerrains.includes(tile.terrain)) return false;
  if (tile.cityId) return false;
  if (tile.ownerFactionId && tile.ownerFactionId !== factionId) return false;
  for (const city of Object.values(state.cities)) {
    if (hexDistance({ col, row }, { col: city.col, row: city.row }) < 3) return false;
  }
  return true;
}

/** AI 跨海築城的財力門檻：築城金 420／糧 240，另留 500 金／300 糧緩衝（與鋪路迴圈同一口徑）。 */
const AI_OVERSEAS_FOUND_GOLD_MIN = 920;
const AI_OVERSEAS_FOUND_FOOD_MIN = 540;
/** AI 跨海築城只考慮 15 格內的海外目標，避免工作隊橫渡半個世界。 */
const AI_OVERSEAS_FOUND_MAX_DIST = 15;

/**
 * AI 工作隊跨海築城（單一工作隊、單一回合的行為；玩家與委任 AI 共用同一函式）。
 * 流程：已在可築城格 → 直接築城；未配船且站在港口城 → 若 15 格內有「假設可渡海才到得了」
 * 的可築城格，配發運兵船後朝最近目標移動；已配船 → 每回合朝最近海外目標貪心移動，抵達即築城。
 * 「海外」以可達集合差分判定：假設可渡海的到達集合（AP 不限）減去陸路到達集合（AP 不限），
 * 剩下的才是非渡海到不了的格；只看這些格，本土築城行為不受影響。
 */
export function aiWorkerOverseasFoundingStep(state: GameState, factionId: string, workerId: string): GameState {
  let working = state;
  const worker = working.units[workerId];
  if (!worker || worker.type !== 'worker' || worker.factionId !== factionId) return working;
  const faction = working.factions[factionId];
  if (!faction || faction.gold < AI_OVERSEAS_FOUND_GOLD_MIN || faction.food < AI_OVERSEAS_FOUND_FOOD_MIN) {
    return working;
  }

  const tryFoundHere = (w: GameState): GameState | null => {
    const cur = w.units[workerId];
    if (!cur) return null;
    if (!canPerformBuildAction(w, cur.id, 'new_city').allowed) return null;
    const res = buildImprovement(w, cur.id, 'new_city');
    return res.ok ? res.state : null;
  };

  // 1. 已站在可築城格：直接築城。
  const founded = tryFoundHere(working);
  if (founded) return founded;

  // 2. 找海外可築城目標（只看 15 格內、渡海才到得了的格）。
  // 可達集合以 ap 40 截斷：15 格內最貴地形（丘陵 2 費）亦只需 30 費，40 費綽綽有餘；
  // 全圖 ap 999 的洪水填充每回合每工作隊跑兩次，會把多季 endTurn 測試拖過 20 秒逾時。
  const hypo = getReachableHexes(working, { ...worker, canCrossOcean: true, ap: 40 });
  const land = getReachableHexes(working, { ...worker, canCrossOcean: false, ap: 40 });
  const targets: Array<{ col: number; row: number }> = [];
  for (const key of hypo.keys()) {
    if (land.has(key)) continue;
    const { col, row } = parseHexKey(key);
    if (hexDistance(worker, { col, row }) > AI_OVERSEAS_FOUND_MAX_DIST) continue;
    if (isValidNewCityTile(working, factionId, col, row)) targets.push({ col, row });
  }
  if (targets.length === 0) return working;
  targets.sort((a, b) => hexDistance(worker, a) - hexDistance(worker, b));
  const target = targets[0];

  // 3. 未配船：須站在港口城才能配發（否則本回合不動，等下回合走到港口再說）。
  if (!worker.canCrossOcean) {
    const tile = working.tiles[hexKey(worker.col, worker.row)];
    const city = tile?.cityId ? working.cities[tile.cityId] : undefined;
    if (!city || !isPortOrRiverCity(working, city.id)) return working;
    const issued = issueWorkerTransportShips(working, worker.id);
    if (!issued.ok) return working;
    working = issued.state;
  }

  // 4. 朝目標移動（貪心：本回合可達格中離目標最近者）；抵達即築城。
  const cur = working.units[workerId];
  if (!cur) return working;
  if (cur.col === target.col && cur.row === target.row) {
    return tryFoundHere(working) ?? working;
  }
  const reachable = getReachableHexes(working, cur);
  let bestKey: string | null = null;
  let bestD = Infinity;
  for (const key of reachable.keys()) {
    if (key === hexKey(cur.col, cur.row)) continue;
    const { col, row } = parseHexKey(key);
    const d = hexDistance({ col, row }, target);
    if (d < bestD) {
      bestD = d;
      bestKey = key;
    }
  }
  if (!bestKey) return working;
  const { col, row } = parseHexKey(bestKey);
  const moved = moveUnitInternal(working, cur.id, col, row);
  if (!moved.ok) return working;
  working = moved.state;
  const after = working.units[workerId];
  if (after && after.col === target.col && after.row === target.row) {
    return tryFoundHere(working) ?? working;
  }
  return working;
}

/**
 * 拆除設施（Demolish Improvement）：一格一種的配套指令——改建前須先拆除。
 * 條件：工作隊在該格、該格有設施（非都市格）、行動力至少 1。
 * 效果：該格 improvement 變 'none'、扣行動力 1，不扣金／糧；
 * 道路是獨立旗標故保留（拆除絲路驛站時其附帶的道路仍在）。
 * 村落拆除後其圈地仍屬我方（領土不收回）。
 */
export function canDemolishImprovement(
  state: GameState,
  unitId: string
): { allowed: boolean; reason?: string } {
  const unit = state.units[unitId];
  if (!unit) return { allowed: false, reason: '找不到部隊' };
  if (unit.type !== 'worker') return { allowed: false, reason: '僅工作隊可拆除設施' };
  const tile = state.tiles[hexKey(unit.col, unit.row)];
  if (!tile) return { allowed: false, reason: '無效地形' };
  if (tile.cityId) return { allowed: false, reason: '都市所在地塊沒有可拆除的設施' };
  if (tile.improvement === 'none') {
    return { allowed: false, reason: '此格目前沒有設施可拆除' };
  }
  if (tile.ownerFactionId && tile.ownerFactionId !== unit.factionId) {
    return { allowed: false, reason: '只能拆除我方設施' };
  }
  if (unit.ap < 1) {
    return { allowed: false, reason: `行動力不足（拆除需 AP 1，剩餘 ${unit.ap}）` };
  }
  return { allowed: true };
}

export function demolishImprovement(state: GameState, unitId: string): ActionResult {
  const check = canDemolishImprovement(state, unitId);
  if (!check.allowed) {
    return { state, ok: false, error: check.reason };
  }
  const unit = state.units[unitId];
  const key = hexKey(unit.col, unit.row);
  const tile = state.tiles[key];
  const label = IMPROVEMENT_LABELS[tile.improvement];
  return {
    ok: true,
    state: {
      ...state,
      tiles: {
        ...state.tiles,
        [key]: { ...tile, improvement: 'none' },
      },
      units: {
        ...state.units,
        [unit.id]: { ...unit, ap: Math.max(0, Math.round((unit.ap - 1) * 100) / 100) },
      },
      logs: appendLog(
        state.logs,
        createLog(
          state.year,
          state.season,
          `${state.factions[unit.factionId]?.name ?? ''}拆除了 (${unit.col}, ${unit.row}) 的${label}，之後可改建其他設施。`,
          'build'
        )
      ),
    },
  };
}

/**
 * 武將忙碌判定：武將若擔任任一都市太守（governorGeneralId）、任一勢力軍師
 * （advisorGeneralId）、或任一部隊帶隊武將（unit.generalId），即為忙碌，
 * 不可再被指派執行尋訪、組工作隊、編組戰鬥部隊或發展內政，也不可再被任命為太守／軍師
 * 或調任他城。唯一例外是內政投資：本城太守本人可直接當執行者（見 investCity）。
 * 修路督造制已於 Phase 3B-6 移除，不再佔用武將（見 getRoadSupervisionParams）。
 * 尋訪、商隊與一般建設不受此限——商隊派遣不需武將。
 */
/** 一次掃描算出全部忙碌武將（太守／軍師／帶隊／督造／督建／研鑽），供批量查詢共用，避免逐人重掃 */
export function getBusyGeneralIds(state: GameState): Set<string> {
  const busy = new Set<string>();
  for (const city of Object.values(state.cities)) {
    if (city.governorGeneralId) busy.add(city.governorGeneralId);
    if (city.constructionJob?.generalId) busy.add(city.constructionJob.generalId);
    if (city.researchJob?.generalId) busy.add(city.researchJob.generalId);
    for (const job of Object.values(city.militaryJobs ?? {})) {
      if (job?.generalId) busy.add(job.generalId);
    }
  }
  for (const faction of Object.values(state.factions)) {
    if (faction.advisorGeneralId) busy.add(faction.advisorGeneralId);
  }
  for (const unit of Object.values(state.units)) {
    if (unit.generalId) busy.add(unit.generalId);
    if (unit.armyCorps) {
      busy.add(unit.armyCorps.commanderId);
      if (unit.armyCorps.strategistId) busy.add(unit.armyCorps.strategistId);
      for (const d of unit.armyCorps.divisions) busy.add(d.generalId);
    }
  }
  for (const cv of Object.values(state.supplyConvoys ?? {})) {
    if (cv.generalId) busy.add(cv.generalId);
  }
  return busy;
}

export function isGeneralBusy(state: GameState, generalId: string): boolean {
  if (!state.generals[generalId]) return false;
  return getBusyGeneralIds(state).has(generalId);
}

/** 武將目前職務：太守／軍師／帶隊／督造／督建／研鑽／押運／閒置 */
export type GeneralDuty =
  | 'governor'
  | 'advisor'
  | 'leader'
  | 'manufacturing'
  | 'constructing'
  | 'researching'
  | 'escort'
  | 'idle';

export const GENERAL_DUTY_LABELS: Record<GeneralDuty, string> = {
  governor: '太守',
  advisor: '軍師',
  leader: '帶隊',
  manufacturing: '督造',
  constructing: '督建',
  researching: '研鑽',
  escort: '押運',
  idle: '閒置',
};

export function getGeneralDuty(state: GameState, generalId: string): GeneralDuty {
  for (const city of Object.values(state.cities)) {
    if (city.constructionJob?.generalId === generalId) return 'constructing';
    if (city.researchJob?.generalId === generalId) return 'researching';
    if (city.governorGeneralId === generalId) return 'governor';
    for (const job of Object.values(city.militaryJobs ?? {})) {
      if (job?.generalId === generalId) return 'manufacturing';
    }
  }
  for (const faction of Object.values(state.factions)) {
    if (faction.advisorGeneralId === generalId) return 'advisor';
  }
  for (const unit of Object.values(state.units)) {
    if (unit.generalId === generalId) return 'leader';
    if (unit.armyCorps) {
      if (
        unit.armyCorps.commanderId === generalId ||
        unit.armyCorps.strategistId === generalId ||
        unit.armyCorps.divisions.some((d) => d.generalId === generalId)
      ) {
        return 'leader';
      }
    }
  }
  for (const cv of Object.values(state.supplyConvoys ?? {})) {
    if (cv.generalId === generalId) return 'escort';
  }
  return 'idle';
}

/** 查詢某城可指派的閒置武將（現役、同一勢力、駐紮該城、且不忙碌），依有效政治由高至低 */
export function findIdleGeneralsAtCity(state: GameState, cityId: string): General[] {
  const city = state.cities[cityId];
  if (!city) return [];
  const busy = getBusyGeneralIds(state);
  return Object.values(state.generals)
    .filter(
      (g) =>
        g.status === 'active' &&
        g.factionId === city.factionId &&
        g.cityId === cityId &&
        !busy.has(g.id)
    )
    .map((g) => ({ general: g, politics: getEffectiveGeneralStats(state, g).politics }))
    .sort((a, b) => b.politics - a.politics)
    .map((entry) => entry.general);
}

/** 驗證一項須指派武將的內政／編組命令之執行武將（現役、同一勢力、駐紮該城、不忙碌） */
function validateExecutor(
  state: GameState,
  city: City,
  executorGeneralId: string | undefined,
  actionLabel: string
): { ok: true; general: General } | { ok: false; error: string } {
  if (!executorGeneralId) {
    return { ok: false, error: `${actionLabel}須指派武將；此城無可指派的武將時不能執行。` };
  }
  const general = state.generals[executorGeneralId];
  if (
    !general ||
    general.status !== 'active' ||
    general.factionId !== city.factionId ||
    general.cityId !== city.id
  ) {
    return { ok: false, error: `執行武將必須是駐紮於「${city.name}」的我方現役武將。` };
  }
  if (isGeneralBusy(state, general.id)) {
    return { ok: false, error: `「${general.name}」已有職務在身（太守／軍師／帶隊），無法再執行${actionLabel}。` };
  }
  return { ok: true, general };
}

export function canRecruitUnit(
  state: GameState,
  cityId: string,
  unitType: UnitType,
  executorGeneralId?: string
): { allowed: boolean; reason?: string } {
  const city = state.cities[cityId];
  if (!city) return { allowed: false, reason: '找不到指定都市' };
  const faction = state.factions[city.factionId];
  if (!faction) return { allowed: false, reason: '找不到所屬勢力' };

  // 編組部隊須指派武將（工作隊與戰鬥部隊皆然，Phase 3B-16；商隊不走此函式、不需武將）：
  // 執行武將須駐紮該城且不忙碌
  const check = validateExecutor(
    state,
    city,
    executorGeneralId,
    unitType === 'worker' ? '組工作隊' : '編組戰鬥部隊'
  );
  if (!check.ok) return { allowed: false, reason: check.error };

  const spec = UNIT_COSTS[unitType];
  // L3：unlockReq 已刪——文化樹有對應節點的兵種（UNIT_TO_CULTURE_NODE）才需
  // 解鎖檢查；16 種皆有對應節點，無缺口。
  if (UNIT_TO_CULTURE_NODE[unitType] !== undefined) {
    if (!isUnitUnlockedForFaction(state, faction.id, unitType)) {
      return { allowed: false, reason: `勢力文化尚未解鎖「${spec.label}」（請至「文化」典章解鎖）` };
    }
  }

  if (faction.gold < spec.gold || faction.food < spec.food) {
    return {
      allowed: false,
      reason: `資源不足（需 金${spec.gold} / 糧${spec.food}）`,
    };
  }
  if (city.population < 2500) {
    return { allowed: false, reason: '都市人口不足' };
  }

  return { allowed: true };
}

/** 斡耳朵（Phase 3B-27，(b) 類第 2 項）：帶隊武將持有斡耳朵特技時，
 * 招募的戰鬥部隊最大兵力 +15%（SPEC §2.3 原有數字，四捨五入）；
 * 工作隊不適用，只影響招募時的新部隊，不追溯既有部隊。 */
export const ORDO_MAX_STRENGTH_BONUS = 0.15;

/**
 * 君主／一門帶兵加成（Phase 3C 使用者追加決定，2026-12-20，補的數字）：
 * 君主帶隊最大兵力 +30%、一門 +15%，與斡耳朵 +15% 乘法疊加；
 * 工作隊不適用，只影響招募時的新部隊，不追溯既有部隊。
 * 與使用者 2026-12-20「維持兵種固定，武將不影響兵力」的決定不衝突：
 * 該決定針對武將四維數值不影響兵力，本項是身分（君主／一門）影響
 * 兵力上限，四維數值本身仍不影響兵力。
 */
export const RULER_MAX_STRENGTH_BONUS = 0.3;
export const ROYAL_MAX_STRENGTH_BONUS = 0.15;

export function getRecruitStrength(
  state: GameState,
  unitType: UnitType,
  executorGeneralId?: string
): number {
  return getRecruitStrengthBreakdown(state, unitType, executorGeneralId).strength;
}

/** 招募兵力與加成來源（供招募介面顯示，如「兵力 150（君主 +30%・斡耳朵 +15%）」）。 */
export function getRecruitStrengthBreakdown(
  state: GameState,
  unitType: UnitType,
  executorGeneralId?: string
): { strength: number; sources: string[] } {
  const spec = UNIT_COSTS[unitType];
  if (unitType === 'worker' || !executorGeneralId) {
    return { strength: spec.strength, sources: [] };
  }
  const leader = state.generals[executorGeneralId];
  if (!leader) return { strength: spec.strength, sources: [] };
  let multiplier = 1;
  const sources: string[] = [];
  if (leader.isRuler) {
    multiplier *= 1 + RULER_MAX_STRENGTH_BONUS;
    sources.push('君主 +30%');
  } else if (leader.role === 'royal') {
    multiplier *= 1 + ROYAL_MAX_STRENGTH_BONUS;
    sources.push('一門 +15%');
  }
  if ((leader.traits ?? []).includes('斡耳朵')) {
    multiplier *= 1 + ORDO_MAX_STRENGTH_BONUS;
    sources.push('斡耳朵 +15%');
  }
  if (sources.length === 0) return { strength: spec.strength, sources: [] };
  return { strength: Math.round(spec.strength * multiplier), sources };
}

export function recruitUnit(
  state: GameState,
  cityId: string,
  unitType: UnitType,
  executorGeneralId?: string
): ActionResult {
  const check = canRecruitUnit(state, cityId, unitType, executorGeneralId);
  if (!check.allowed) {
    return { state, ok: false, error: check.reason };
  }

  const city = state.cities[cityId];
  const faction = state.factions[city.factionId];
  const spec = UNIT_COSTS[unitType];
  // 帶隊武將：成功招募後 unit.generalId 即為執行武將（工作隊與戰鬥部隊皆然，
  // Phase 3B-16），武將 cityId 維持招募都市
  const leader = executorGeneralId ? state.generals[executorGeneralId] : undefined;

  const occupiedKeys = new Set(
    Object.values(state.units).map((u) => hexKey(u.col, u.row))
  );

  let spawn = { col: city.col, row: city.row };
  if (occupiedKeys.has(hexKey(city.col, city.row))) {
    const emptyNeighbor = getNeighbors(city.col, city.row, state.mapCols, state.mapRows).find(
      (n) => {
        const nk = hexKey(n.col, n.row);
        const nt = state.tiles[nk];
        return nt && TERRAINS[nt.terrain].passable && !occupiedKeys.has(nk);
      }
    );
    if (!emptyNeighbor) {
      return { state, ok: false, error: '都市周邊空地已滿，請先移開部隊。' };
    }
    spawn = emptyNeighbor;
  }

  const unitId = `unit_${Date.now()}_${entitySeq++}`;
  const newUnit: Unit = {
    id: unitId,
    name: `${city.name}${spec.label}`,
    type: unitType,
    factionId: faction.id,
    generalId: leader?.id,
    homeCityId: city.id,
    col: spawn.col,
    row: spawn.row,
    ap: spec.maxAp,
    maxAp: spec.maxAp,
    strength: getRecruitStrength(state, unitType, executorGeneralId),
  };

  const spawnKey = hexKey(spawn.col, spawn.row);
  return {
    ok: true,
    state: {
      ...state,
      factions: {
        ...state.factions,
        [faction.id]: {
          ...faction,
          gold: faction.gold - spec.gold,
          food: faction.food - spec.food,
        },
      },
      cities: {
        ...state.cities,
        [city.id]: {
          ...city,
          population: Math.max(1000, city.population - 400),
        },
      },
      units: {
        ...state.units,
        [unitId]: newUnit,
      },
      selectedHexKey: spawnKey,
      selectedUnitId: faction.isPlayer ? unitId : state.selectedUnitId,
      logs: appendLog(
        state.logs,
        createLog(
          state.year,
          state.season,
          `「${city.name}」編組了新部隊：${newUnit.name}${leader ? `（帶隊：${leader.name}）` : ''}。`,
          UNIT_TO_CULTURE_NODE[unitType] !== undefined ? 'milestone' : 'build'
        )
      ),
    },
  };
}

/**
 * 事後指派帶隊武將（Phase 3B-16）：給已有的無將戰鬥部隊指派帶隊武將。
 * 條件：部隊須為我方戰鬥部隊（工作隊的帶隊武將於組隊時指派，不可事後更換）、
 * 尚未有帶隊武將、且部隊當下駐紮於我方都市內；武將須為現役、同一勢力、
 * 駐紮該城且不忙碌（與招募時同一忙碌檢查）。成功後 unit.generalId 即為該武將，
 * 武將 cityId 維持該城。部隊不在都市內、武將駐紮他城、忙碌、已有帶隊武將皆拒絕。
 * 帶隊武將戰死／離開後戰鬥部隊怎麼處理，本次不擴範圍（見 PROGRESS.md 待決事項）。
 */
export function canAssignUnitLeader(
  state: GameState,
  unitId: string,
  generalId: string | undefined
): { allowed: boolean; reason?: string } {
  const unit = state.units[unitId];
  if (!unit) return { allowed: false, reason: '找不到指定部隊。' };
  if (unit.factionId !== state.playerFactionId) {
    return { allowed: false, reason: '無法指派其他勢力的部隊。' };
  }
  if (unit.type === 'worker') {
    return { allowed: false, reason: '工作隊的帶隊武將於組隊時指派，不可事後更換。' };
  }
  if (unit.generalId) {
    return { allowed: false, reason: '該部隊已有帶隊武將。' };
  }
  const city = Object.values(state.cities).find(
    (c) => c.col === unit.col && c.row === unit.row && c.factionId === unit.factionId
  );
  if (!city) {
    return { allowed: false, reason: '部隊須駐紮於我方都市內才能指派帶隊武將。' };
  }
  const general = generalId ? state.generals[generalId] : undefined;
  if (
    !general ||
    general.status !== 'active' ||
    general.factionId !== unit.factionId ||
    general.cityId !== city.id
  ) {
    return { allowed: false, reason: `帶隊武將必須是駐紮於「${city.name}」的我方現役武將。` };
  }
  if (isGeneralBusy(state, general.id)) {
    return { allowed: false, reason: `「${general.name}」已有職務在身（太守／軍師／帶隊），無法帶隊。` };
  }
  return { allowed: true };
}

export function assignUnitLeader(
  state: GameState,
  unitId: string,
  generalId: string | undefined
): ActionResult {
  const check = canAssignUnitLeader(state, unitId, generalId);
  if (!check.allowed) {
    return { state, ok: false, error: check.reason };
  }
  const unit = state.units[unitId];
  const general = state.generals[generalId!];
  const city = Object.values(state.cities).find(
    (c) => c.col === unit.col && c.row === unit.row && c.factionId === unit.factionId
  )!;
  return {
    ok: true,
    state: {
      ...state,
      units: {
        ...state.units,
        [unitId]: { ...unit, generalId: general.id },
      },
      logs: appendLog(
        state.logs,
        createLog(
          state.year,
          state.season,
          `「${unit.name}」指派「${general.name}」為帶隊武將（於「${city.name}」）。`,
          'build'
        )
      ),
    },
  };
}

/**
 * 發展內政投資：須指派武將執行（必填）。執行武將須為現役、同一勢力、駐紮該城、
 * 且不忙碌——但本城太守本人可直接當執行者（太守就是執行者，不算忙碌衝突）。
 * 成長加成改以執行武將計：有效政治 ≥80 或 traits 含「名相」則 +2（太守當執行者時
 * 同樣適用，原本太守加成的邏輯併入此處）。投資是即時命令，執行後武將仍留在該城，
 * 不產生持續佔用。商隊派遣不需武將，不受此限。
 */
/* ------------------------------------------------------------------ */
/* Sprint 3: 都市多回合腹地興建／修繕城防 ＆ 學堂「興學研鑽」引擎       */
/* ------------------------------------------------------------------ */

export const RESEARCH_GOLD_COST = 80;
export const REPAIR_DEFENSE_GOLD_COST = 100;

export const CITY_CONSTRUCTION_TARGETS: CityConstructionTarget[] = [
  'farm',
  'pasture',
  'village',
  'market',
  'academy',
  'irrigation_canal',
  'horse_breeding',
  'caravanserai',
  'citadel',
  'repair_defense',
];

export const SPECIAL_CONSTRUCTION_TARGETS: ReadonlySet<CityConstructionTarget> = new Set([
  'irrigation_canal',
  'horse_breeding',
  'caravanserai',
  'citadel',
]);

export const UPGRADE_FROM_BY_TARGET: Partial<Record<ImprovementType, ImprovementType>> = {
  irrigation_canal: 'farm',
  horse_breeding: 'pasture',
  caravanserai: 'market',
};

export interface BuildableSlotInfo {
  target: CityConstructionTarget;
  label: string;
  availableEmpty: number;
  availableUpgrade: number;
  totalSlots: number;
  goldCost: number;
  foodCost: number;
  unlocked: boolean;
  isSpecial: boolean;
  lockReason?: string;
}

export function getCityConstructionLabel(target: CityConstructionTarget): string {
  if (target === 'repair_defense') return '修繕城防';
  return IMPROVEMENT_LABELS[target] ?? target;
}

export function calcCityConstructionTurns(
  state: GameState,
  generalId: string,
  target: CityConstructionTarget
): number {
  const gen = state.generals[generalId];
  const pol = gen ? getEffectiveGeneralStats(state, gen).politics : 50;
  const hasFastTrait = Boolean(gen?.traits.includes('名相') || gen?.traits.includes('開拓'));
  const tierPol = hasFastTrait ? Math.max(pol, 95) : pol;
  const isSpecial = SPECIAL_CONSTRUCTION_TARGETS.has(target);
  if (isSpecial) {
    if (tierPol >= 95) return 3;
    if (tierPol >= 80) return 4;
    if (tierPol >= 65) return 5;
    return 6;
  }
  if (tierPol >= 95) return 1;
  if (tierPol >= 80) return 2;
  if (tierPol >= 65) return 3;
  return 4;
}

export function getCityBuildableSlotCounts(
  state: GameState,
  cityId: string
): Record<CityConstructionTarget, BuildableSlotInfo> {
  const city = state.cities[cityId];
  const result = {} as Record<CityConstructionTarget, BuildableSlotInfo>;
  for (const target of CITY_CONSTRUCTION_TARGETS) {
    const isSpecial = SPECIAL_CONSTRUCTION_TARGETS.has(target);
    const def = target === 'repair_defense' ? null : BUILD_ACTIONS[target];
    const unlocked =
      !city || target === 'repair_defense'
        ? true
        : isBuildingUnlockedForFaction(state, city.factionId, target);
    result[target] = {
      target,
      label: getCityConstructionLabel(target),
      availableEmpty: 0,
      availableUpgrade: 0,
      totalSlots: 0,
      goldCost: target === 'repair_defense' ? REPAIR_DEFENSE_GOLD_COST : (def?.goldCost ?? 120),
      foodCost: target === 'repair_defense' ? 0 : (def?.foodCost ?? 0),
      unlocked,
      isSpecial,
      lockReason: !unlocked ? '需至「文化」典章解鎖' : undefined,
    };
  }
  if (!city) return result;

  // 修繕城防
  if (city.defense < 100) {
    result.repair_defense.availableEmpty = 1;
    result.repair_defense.totalSlots = 1;
  } else {
    result.repair_defense.lockReason = '城防已達上限 100';
  }

  const radius = getCityWorkingRadius(city.scale);
  const minRow = Math.max(0, city.row - radius);
  const maxRow = Math.min(state.mapRows - 1, city.row + radius);
  const minCol = Math.max(0, city.col - radius);
  const maxCol = Math.min(state.mapCols - 1, city.col + radius);

  for (let r = minRow; r <= maxRow; r++) {
    for (let c = minCol; c <= maxCol; c++) {
      const tile = state.tiles[hexKey(c, r)];
      if (!tile || tile.cityId) continue;
      if (tile.ownerFactionId && tile.ownerFactionId !== city.factionId) continue;
      if (hexDistance({ col: city.col, row: city.row }, { col: c, row: r }) > radius) continue;
      const primary = getPrimaryOwnerCityForTile(state, c, r, city.factionId);
      if (primary && primary.id !== city.id) continue;

      for (const target of CITY_CONSTRUCTION_TARGETS) {
        if (target === 'repair_defense') continue;
        const def = BUILD_ACTIONS[target];
        if (tile.improvement === 'none' && def.allowedTerrains.includes(tile.terrain)) {
          result[target].availableEmpty += 1;
        } else if (UPGRADE_FROM_BY_TARGET[target] === tile.improvement) {
          result[target].availableUpgrade += 1;
        }
      }
    }
  }

  for (const target of CITY_CONSTRUCTION_TARGETS) {
    if (target === 'repair_defense') continue;
    const info = result[target];
    info.totalSlots = info.availableEmpty + info.availableUpgrade;
    if (info.unlocked && info.totalSlots === 0) {
      info.lockReason = '腹地內無可用空地（可先拆除舊設施）';
    }
  }

  return result;
}

export function pickBestConstructionTile(
  state: GameState,
  city: City,
  target: Exclude<ImprovementType, 'none'>
): { tileKey: string; upgradeFrom?: ImprovementType } | null {
  const def = BUILD_ACTIONS[target];
  const radius = getCityWorkingRadius(city.scale);
  const minRow = Math.max(0, city.row - radius);
  const maxRow = Math.min(state.mapRows - 1, city.row + radius);
  const minCol = Math.max(0, city.col - radius);
  const maxCol = Math.min(state.mapCols - 1, city.col + radius);

  const emptyCandidates: Array<{ key: string; score: number }> = [];
  const upgradeFrom = UPGRADE_FROM_BY_TARGET[target];
  const upgradeCandidates: Array<{ key: string; score: number }> = [];

  for (let r = minRow; r <= maxRow; r++) {
    for (let c = minCol; c <= maxCol; c++) {
      const key = hexKey(c, r);
      const tile = state.tiles[key];
      if (!tile || tile.cityId) continue;
      if (tile.ownerFactionId && tile.ownerFactionId !== city.factionId) continue;
      const dist = hexDistance({ col: city.col, row: city.row }, { col: c, row: r });
      if (dist > radius) continue;
      const primary = getPrimaryOwnerCityForTile(state, c, r, city.factionId);
      if (primary && primary.id !== city.id) continue;

      let score = -dist * 5;
      if (target === 'farm' || target === 'irrigation_canal') {
        if (tile.hasRiver) score += 30;
        if (tile.terrain === 'plains') score += 15;
      } else if (target === 'pasture' || target === 'horse_breeding') {
        if (tile.terrain === 'steppe') score += 25;
        if (tile.terrain === 'plains') score += 10;
      } else if (target === 'caravanserai' || target === 'market') {
        if (tile.hasRoad) score += 25;
      } else if (target === 'citadel') {
        if (tile.terrain === 'hills') score += 20;
        score += dist * 8; // 偏外緣防線
      } else {
        if (tile.hasRoad) score += 10;
      }

      if (tile.improvement === 'none' && def.allowedTerrains.includes(tile.terrain)) {
        emptyCandidates.push({ key, score });
      } else if (upgradeFrom && tile.improvement === upgradeFrom) {
        upgradeCandidates.push({ key, score });
      }
    }
  }

  emptyCandidates.sort((a, b) => b.score - a.score || a.key.localeCompare(b.key));
  if (emptyCandidates.length > 0) return { tileKey: emptyCandidates[0].key };

  upgradeCandidates.sort((a, b) => b.score - a.score || a.key.localeCompare(b.key));
  if (upgradeCandidates.length > 0 && upgradeFrom) {
    return { tileKey: upgradeCandidates[0].key, upgradeFrom };
  }
  return null;
}

export function startCityConstruction(
  state: GameState,
  cityId: string,
  target: CityConstructionTarget,
  generalId: string
): ActionResult {
  const city = state.cities[cityId];
  if (!city) return { state, ok: false, error: '找不到都市。' };
  const faction = state.factions[city.factionId];
  if (!faction) return { state, ok: false, error: '找不到所屬勢力。' };
  if (city.constructionJob) {
    return { state, ok: false, error: `本城正在執行「${getCityConstructionLabel(city.constructionJob.target)}」，完工前不可重複指派。` };
  }
  const gen = state.generals[generalId];
  if (!gen || gen.status !== 'active' || gen.factionId !== city.factionId || gen.cityId !== cityId) {
    return { state, ok: false, error: '所選武將無法於此城督建。' };
  }
  const isGovernorHere = city.governorGeneralId === generalId;
  const busyWithOther =
    city.researchJob?.generalId === generalId ||
    Object.values(city.militaryJobs ?? {}).some((j) => j?.generalId === generalId) ||
    (!isGovernorHere && isGeneralBusy(state, generalId));
  if (busyWithOther) {
    return { state, ok: false, error: `「${gen.name}」目前已有其他職務。` };
  }

  const slots = getCityBuildableSlotCounts(state, cityId)[target];
  if (!slots.unlocked) return { state, ok: false, error: slots.lockReason ?? '尚未解鎖此建築。' };
  if (slots.totalSlots <= 0) return { state, ok: false, error: slots.lockReason ?? '腹地無可用空地。' };

  if (faction.gold < slots.goldCost || faction.food < slots.foodCost) {
    return {
      state,
      ok: false,
      error: `資源不足（需金 ${slots.goldCost}${slots.foodCost > 0 ? `、糧 ${slots.foodCost}` : ''}）。`,
    };
  }

  const picked = target === 'repair_defense' ? null : pickBestConstructionTile(state, city, target);
  const turns = calcCityConstructionTurns(state, generalId, target);
  const job: CityConstructionJob = {
    target,
    generalId,
    totalTurns: turns,
    remainingTurns: turns,
    goldCost: slots.goldCost,
    foodCost: slots.foodCost,
    upgradeFrom: picked?.upgradeFrom,
    tileKey: picked?.tileKey,
  };

  const label = getCityConstructionLabel(target);
  const note = picked?.upgradeFrom
    ? `（升級原「${IMPROVEMENT_LABELS[picked.upgradeFrom]}」）`
    : '';
  return {
    ok: true,
    state: {
      ...state,
      factions: {
        ...state.factions,
        [faction.id]: {
          ...faction,
          gold: faction.gold - slots.goldCost,
          food: faction.food - slots.foodCost,
        },
      },
      cities: {
        ...state.cities,
        [cityId]: {
          ...city,
          constructionJob: job,
        },
      },
      logs: appendLog(
        state.logs,
        createLog(
          state.year,
          state.season,
          `「${city.name}」指派「${gen.name}」執行【${label}】${note}，預計 ${turns} 回合完工。`,
          'build'
        )
      ),
    },
  };
}

export function cancelCityConstruction(state: GameState, cityId: string): ActionResult {
  const city = state.cities[cityId];
  if (!city || !city.constructionJob) return { state, ok: false, error: '目前無進行中工程。' };
  const faction = state.factions[city.factionId];
  if (!faction) return { state, ok: false, error: '找不到所屬勢力。' };
  const refundGold = Math.round(city.constructionJob.goldCost * 0.5);
  const refundFood = Math.round(city.constructionJob.foodCost * 0.5);
  const label = getCityConstructionLabel(city.constructionJob.target);
  return {
    ok: true,
    state: {
      ...state,
      factions: {
        ...state.factions,
        [faction.id]: {
          ...faction,
          gold: faction.gold + refundGold,
          food: faction.food + refundFood,
        },
      },
      cities: {
        ...state.cities,
        [cityId]: { ...city, constructionJob: null },
      },
      logs: appendLog(
        state.logs,
        createLog(
          state.year,
          state.season,
          `「${city.name}」已中止【${label}】（退還金 ${refundGold}${refundFood > 0 ? `、糧 ${refundFood}` : ''}）。`,
          'info'
        )
      ),
    },
  };
}

export const DEMOLISH_CITY_IMPROVEMENT_GOLD_COST = 40;

export interface DemolishableImprovementOption {
  type: Exclude<ImprovementType, 'none'>;
  label: string;
  count: number;
}

/**
 * 都市 UI「金 40 拆除」選項：依腹地預覽列出每種現有設施與數量。
 * 只有數量 > 0 的種類才列出；順序固定為農／牧／村／市／學／驛站／運河／牧馬場／要塞。
 * 這裡不含任何費用或規則判斷——費用（金 40）與「無指定格時拆最近的」
 * 都在 demolishCityImprovement。
 */
export function getDemolishableImprovements(
  preview: CityIncomePreview
): DemolishableImprovementOption[] {
  const entries: Array<[Exclude<ImprovementType, 'none'>, number]> = [
    ['farm', preview.nearbyFarms],
    ['pasture', preview.nearbyPastures],
    ['village', preview.nearbyVillages],
    ['market', preview.nearbyMarkets],
    ['academy', preview.nearbyAcademies],
    ['caravanserai', preview.nearbyCaravanserais ?? 0],
    ['irrigation_canal', preview.nearbyCanals ?? 0],
    ['horse_breeding', preview.nearbyHorseBreedings ?? 0],
    ['citadel', preview.nearbyCitadels ?? 0],
  ];
  return entries
    .filter(([, count]) => count > 0)
    .map(([type, count]) => ({ type, label: IMPROVEMENT_LABELS[type], count }));
}

export function demolishCityImprovement(
  state: GameState,
  cityId: string,
  improvementType: Exclude<ImprovementType, 'none'>,
  tileKey?: string
): ActionResult {
  const city = state.cities[cityId];
  if (!city) return { state, ok: false, error: '找不到都市。' };
  const faction = state.factions[city.factionId];
  if (!faction) return { state, ok: false, error: '找不到所屬勢力。' };
  if (faction.gold < DEMOLISH_CITY_IMPROVEMENT_GOLD_COST) {
    return {
      state,
      ok: false,
      error: `資金不足（拆除設施需金 ${DEMOLISH_CITY_IMPROVEMENT_GOLD_COST}）。`,
    };
  }
  const radius = getCityWorkingRadius(city.scale);
  let targetKey: string | null = null;
  if (tileKey) {
    const t = state.tiles[tileKey];
    if (
      t &&
      !t.cityId &&
      t.improvement === improvementType &&
      (!t.ownerFactionId || t.ownerFactionId === city.factionId) &&
      hexDistance(city, { col: t.col, row: t.row }) <= radius
    ) {
      const primary = getPrimaryOwnerCityForTile(state, t.col, t.row, city.factionId);
      if (!primary || primary.id === city.id) {
        targetKey = tileKey;
      }
    }
  }
  if (!targetKey) {
    // L8：無指定格時拆最近的（原拆最遠的——玩家點「拆除農田」時，
    // 預期是拆眼前的那座，而非腹地邊緣的）。
    let nearestDist = Infinity;
    for (let r = Math.max(0, city.row - radius); r <= Math.min(state.mapRows - 1, city.row + radius); r++) {
      for (let c = Math.max(0, city.col - radius); c <= Math.min(state.mapCols - 1, city.col + radius); c++) {
        const k = hexKey(c, r);
        const t = state.tiles[k];
        if (!t || t.cityId || t.improvement !== improvementType) continue;
        if (t.ownerFactionId && t.ownerFactionId !== city.factionId) continue;
        const d = hexDistance(city, { col: c, row: r });
        if (d > radius) continue;
        const primary = getPrimaryOwnerCityForTile(state, c, r, city.factionId);
        if (primary && primary.id !== city.id) continue;
        if (d < nearestDist) {
          nearestDist = d;
          targetKey = k;
        }
      }
    }
  }
  if (!targetKey) {
    return { state, ok: false, error: `腹地內沒有可拆除的「${IMPROVEMENT_LABELS[improvementType]}」。` };
  }
  const tile = state.tiles[targetKey];
  return {
    ok: true,
    state: {
      ...state,
      factions: {
        ...state.factions,
        [faction.id]: {
          ...faction,
          gold: faction.gold - DEMOLISH_CITY_IMPROVEMENT_GOLD_COST,
        },
      },
      tiles: {
        ...state.tiles,
        [targetKey]: { ...tile, improvement: 'none' },
      },
      logs: appendLog(
        state.logs,
        createLog(
          state.year,
          state.season,
          `「${city.name}」已拆除 1 座「${IMPROVEMENT_LABELS[improvementType]}」，騰出腹地空地（金 -${DEMOLISH_CITY_IMPROVEMENT_GOLD_COST}）。`,
          'build'
        )
      ),
    },
  };
}

export function previewCityResearch(
  state: GameState,
  cityId: string,
  generalId: string
): {
  ok: boolean;
  reason?: string;
  academyCount: number;
  turns: number;
  expectedCp: number;
  goldCost: number;
} {
  const city = state.cities[cityId];
  if (!city) {
    return { ok: false, reason: '找不到都市。', academyCount: 0, turns: 0, expectedCp: 0, goldCost: RESEARCH_GOLD_COST };
  }
  const academyCount = calculateCityPreview(state, cityId).nearbyAcademies;
  if (academyCount <= 0) {
    return {
      ok: false,
      reason: '須先於腹地興建至少 1 座「學堂」方可執行興學研鑽。',
      academyCount: 0,
      turns: 0,
      expectedCp: 0,
      goldCost: RESEARCH_GOLD_COST,
    };
  }
  const gen = state.generals[generalId];
  const intel = gen ? getEffectiveGeneralStats(state, gen).intellect : 50;
  const hasScholar = Boolean(gen?.traits.includes('學者') || gen?.traits.includes('博聞'));
  const tierInt = hasScholar ? Math.max(intel, 95) : intel;
  const turns = tierInt >= 95 ? 3 : tierInt >= 80 ? 4 : tierInt >= 65 ? 5 : 6;
  const bonuses = getFactionCultureBonuses(state, city.factionId);
  const expectedCp = Math.max(
    10,
    Math.round(
      (12 + Math.floor(intel / 5)) *
        (1 + 0.35 * (academyCount - 1)) *
        (hasScholar ? 1.25 : 1) *
        bonuses.researchYieldMult
    )
  );
  return { ok: true, academyCount, turns, expectedCp, goldCost: RESEARCH_GOLD_COST };
}

export function startCityResearch(
  state: GameState,
  cityId: string,
  generalId: string
): ActionResult {
  const city = state.cities[cityId];
  if (!city) return { state, ok: false, error: '找不到都市。' };
  const faction = state.factions[city.factionId];
  if (!faction) return { state, ok: false, error: '找不到所屬勢力。' };
  if (city.researchJob) {
    return { state, ok: false, error: `本城正在執行興學研鑽（剩 ${city.researchJob.remainingTurns} 回合）。` };
  }
  const gen = state.generals[generalId];
  if (!gen || gen.status !== 'active' || gen.factionId !== city.factionId || gen.cityId !== cityId) {
    return { state, ok: false, error: '所選武將無法於此城研鑽。' };
  }
  const isGovernorHere = city.governorGeneralId === generalId;
  const busyWithOther =
    city.constructionJob?.generalId === generalId ||
    Object.values(city.militaryJobs ?? {}).some((j) => j?.generalId === generalId) ||
    (!isGovernorHere && isGeneralBusy(state, generalId));
  if (busyWithOther) {
    return { state, ok: false, error: `「${gen.name}」目前已有其他職務。` };
  }
  const preview = previewCityResearch(state, cityId, generalId);
  if (!preview.ok) return { state, ok: false, error: preview.reason ?? '無法執行興學研鑽。' };
  if (faction.gold < RESEARCH_GOLD_COST) {
    return { state, ok: false, error: `國庫資金不足（需金 ${RESEARCH_GOLD_COST}）。` };
  }

  const job: CityResearchJob = {
    generalId,
    totalTurns: preview.turns,
    remainingTurns: preview.turns,
    expectedCp: preview.expectedCp,
    goldCost: RESEARCH_GOLD_COST,
  };

  return {
    ok: true,
    state: {
      ...state,
      factions: {
        ...state.factions,
        [faction.id]: { ...faction, gold: faction.gold - RESEARCH_GOLD_COST },
      },
      cities: {
        ...state.cities,
        [cityId]: { ...city, researchJob: job },
      },
      logs: appendLog(
        state.logs,
        createLog(
          state.year,
          state.season,
          `「${city.name}」指派「${gen.name}」於學堂展開【興學研鑽】，預計 ${preview.turns} 回合完成（+約 ${preview.expectedCp} 文化點）。`,
          'info'
        )
      ),
    },
  };
}

export function cancelCityResearch(state: GameState, cityId: string): ActionResult {
  const city = state.cities[cityId];
  if (!city || !city.researchJob) return { state, ok: false, error: '目前無進行中的興學研鑽。' };
  const faction = state.factions[city.factionId];
  if (!faction) return { state, ok: false, error: '找不到所屬勢力。' };
  const refund = Math.round(city.researchJob.goldCost * 0.5);
  return {
    ok: true,
    state: {
      ...state,
      factions: {
        ...state.factions,
        [faction.id]: { ...faction, gold: faction.gold + refund },
      },
      cities: {
        ...state.cities,
        [cityId]: { ...city, researchJob: null },
      },
      logs: appendLog(
        state.logs,
        createLog(
          state.year,
          state.season,
          `「${city.name}」已中止【興學研鑽】（退還金 ${refund}）。`,
          'info'
        )
      ),
    },
  };
}

/**
 * 督建／研鑽逐回合推進。`seedOverride` 僅供測試固定 SE-10 古墓擲骰，
 * 生產呼叫（endTurn）不傳。
 */
export function tickCityDomesticJobs(state: GameState, seedOverride?: number): GameState {
  let working = state;
  for (const cityId of Object.keys(working.cities)) {
    const city = working.cities[cityId];
    if (!city) continue;

    // 1. 腹地興建／修繕城防
    if (city.constructionJob) {
      const job = city.constructionJob;
      const gen = working.generals[job.generalId];
      const faction = working.factions[city.factionId];
      if (!gen || gen.status !== 'active' || gen.factionId !== city.factionId || gen.cityId !== cityId) {
        const refundGold = Math.round(job.goldCost * 0.5);
        const refundFood = Math.round(job.foodCost * 0.5);
        working = {
          ...working,
          factions: faction
            ? {
                ...working.factions,
                [faction.id]: {
                  ...faction,
                  gold: faction.gold + refundGold,
                  food: faction.food + refundFood,
                },
              }
            : working.factions,
          cities: { ...working.cities, [cityId]: { ...city, constructionJob: null } },
          logs: appendLog(
            working.logs,
            createLog(
              working.year,
              working.season,
              `「${city.name}」【${getCityConstructionLabel(job.target)}】因督建武將不在城中而中止（退還金 ${refundGold}${refundFood > 0 ? `、糧 ${refundFood}` : ''}）。`,
              'info'
            )
          ),
        };
      } else if (job.remainingTurns - 1 <= 0) {
        if (job.target === 'repair_defense') {
          const pol = getEffectiveGeneralStats(working, gen).politics;
          const mult = getFactionCultureBonuses(working, city.factionId).repairDefenseMult;
          const gain = Math.max(4, Math.round((8 + Math.round(pol / 12)) * mult));
          const nextDef = Math.min(100, city.defense + gain);
          working = {
            ...working,
            cities: {
              ...working.cities,
              [cityId]: { ...city, defense: nextDef, constructionJob: null },
            },
            logs: appendLog(
              working.logs,
              createLog(
                working.year,
                working.season,
                `「${city.name}」【修繕城防】完工！（由「${gen.name}」督建，城防 +${nextDef - city.defense} → ${nextDef}）`,
                'build'
              )
            ),
          };
        } else {
          // L17：完工優先用開工時選定的格子（job.tileKey）；該格完工時已不符
          // 條件（被佔用／已改建／歸屬他城／已有都市）才重選。
          const storedTile = job.tileKey ? working.tiles[job.tileKey] : undefined;
          const storedPrimary =
            storedTile && getPrimaryOwnerCityForTile(working, storedTile.col, storedTile.row, city.factionId);
          const storedValid =
            storedTile !== undefined &&
            !storedTile.cityId &&
            (!storedTile.ownerFactionId || storedTile.ownerFactionId === city.factionId) &&
            (storedTile.improvement === 'none' || storedTile.improvement === job.upgradeFrom) &&
            (!storedPrimary || storedPrimary.id === city.id);
          const picked = storedValid
            ? { tileKey: job.tileKey!, upgradeFrom: job.upgradeFrom }
            : pickBestConstructionTile(working, city, job.target);
          if (picked && working.tiles[picked.tileKey]) {
            const tile = working.tiles[picked.tileKey];
            const prevLabel = picked.upgradeFrom ? `（由${IMPROVEMENT_LABELS[picked.upgradeFrom]}升級）` : '';
            working = {
              ...working,
              tiles: {
                ...working.tiles,
                [picked.tileKey]: {
                  ...tile,
                  improvement: job.target,
                  ownerFactionId: city.factionId,
                },
              },
              cities: {
                ...working.cities,
                [cityId]: { ...city, constructionJob: null },
              },
              logs: appendLog(
                working.logs,
                createLog(
                  working.year,
                  working.season,
                  `「${city.name}」腹地完工：建成「${IMPROVEMENT_LABELS[job.target]}」${prevLabel}（由「${gen.name}」督建）。`,
                  'build'
                )
              ),
            };
            // M5：督建完工亦為「完成一處建設」，觸發 SE-10 古墓寶物（原僅
            // buildImprovement 觸發；引擎封堵即時建造後若不補此處，督建將
            // 永遠不出古墓）。修繕城防不算新建，不觸發。
            const tomb = maybeTriggerTombTreasure(
              working,
              city.factionId,
              { id: gen.id, col: tile.col, row: tile.row },
              seedOverride
            );
            working = tomb.state;
          } else {
            const fCur = working.factions[city.factionId];
            working = {
              ...working,
              factions: fCur
                ? {
                    ...working.factions,
                    [fCur.id]: {
                      ...fCur,
                      gold: fCur.gold + job.goldCost,
                      food: fCur.food + job.foodCost,
                    },
                  }
                : working.factions,
              cities: {
                ...working.cities,
                [cityId]: { ...city, constructionJob: null },
              },
              logs: appendLog(
                working.logs,
                createLog(
                  working.year,
                  working.season,
                  `「${city.name}」腹地已無可用空地，「${IMPROVEMENT_LABELS[job.target]}」取消並全額退費（金 ${job.goldCost}${job.foodCost > 0 ? `、糧 ${job.foodCost}` : ''}）。`,
                  'info'
                )
              ),
            };
          }
        }
      } else {
        working = {
          ...working,
          cities: {
            ...working.cities,
            [cityId]: {
              ...city,
              constructionJob: { ...job, remainingTurns: job.remainingTurns - 1 },
            },
          },
        };
      }
    }

    // 2. 學堂興學研鑽
    const cityRef = working.cities[cityId];
    if (cityRef?.researchJob) {
      const rJob = cityRef.researchJob;
      const gen = working.generals[rJob.generalId];
      const faction = working.factions[cityRef.factionId];
      if (!gen || gen.status !== 'active' || gen.factionId !== cityRef.factionId || gen.cityId !== cityId) {
        const refund = Math.round(rJob.goldCost * 0.5);
        working = {
          ...working,
          factions: faction
            ? { ...working.factions, [faction.id]: { ...faction, gold: faction.gold + refund } }
            : working.factions,
          cities: { ...working.cities, [cityId]: { ...cityRef, researchJob: null } },
          logs: appendLog(
            working.logs,
            createLog(
              working.year,
              working.season,
              `「${cityRef.name}」【興學研鑽】因主持武將不在城中而中止（退還金 ${refund}）。`,
              'info'
            )
          ),
        };
      } else if (rJob.remainingTurns - 1 <= 0) {
        working = {
          ...working,
          cities: { ...working.cities, [cityId]: { ...cityRef, researchJob: null } },
        };
        working = grantFactionCulturePoints(
          working,
          cityRef.factionId,
          rJob.expectedCp,
          `「${cityRef.name}」【興學研鑽】圓滿完成！「${gen.name}」為勢力帶來 +${rJob.expectedCp} 文化點！`
        );
      } else {
        working = {
          ...working,
          cities: {
            ...working.cities,
            [cityId]: {
              ...cityRef,
              researchJob: { ...rJob, remainingTurns: rJob.remainingTurns - 1 },
            },
          },
        };
      }
    }
  }
  return working;
}

function pickAiConstructionTarget(state: GameState, city: City): CityConstructionTarget | null {
  const slots = getCityBuildableSlotCounts(state, city.id);
  const preview = calculateCityPreview(state, city.id);
  if (city.defense < 70 && slots.repair_defense.totalSlots > 0) return 'repair_defense';
  if (preview.nearbyAcademies === 0 && slots.academy.unlocked && slots.academy.totalSlots > 0) {
    return 'academy';
  }
  const specials: CityConstructionTarget[] = [
    'irrigation_canal',
    'horse_breeding',
    'caravanserai',
    'citadel',
  ];
  for (const sp of specials) {
    if (slots[sp].unlocked && slots[sp].totalSlots > 0) {
      return sp;
    }
  }
  const basics: CityConstructionTarget[] =
    city.culture === 'mongol'
      ? ['pasture', 'market', 'farm', 'village', 'academy']
      : ['farm', 'market', 'pasture', 'village', 'academy'];
  for (const b of basics) {
    if (slots[b].unlocked && slots[b].totalSlots > 0) {
      return b;
    }
  }
  return null;
}

/** @deprecated 都市內政已改為多回合督建與興學研鑽；此函式僅保留相容，不再修改舊 8 軸，改發 +6 勢力文化點。 */
export function investCity(
  state: GameState,
  cityId: string,
  focus: InvestFocus,
  executorGeneralId?: string
): ActionResult {
  const city = state.cities[cityId];
  if (!city) return { state, ok: false, error: '找不到都市。' };
  const faction = state.factions[city.factionId];
  if (!faction) return { state, ok: false, error: '找不到所屬勢力。' };

  const cost = 120;
  if (city.investedThisTurn) {
    return { state, ok: false, error: '本季此都市已進行過內政投資。' };
  }
  // 執行武將驗證：太守本人例外（太守即執行者，不算忙碌衝突）
  if (!executorGeneralId) {
    return { state, ok: false, error: '發展內政須指派武將；此城無可指派的武將時不能執行。' };
  }
  const executor = state.generals[executorGeneralId];
  if (
    !executor ||
    executor.status !== 'active' ||
    executor.factionId !== city.factionId ||
    executor.cityId !== city.id
  ) {
    return { state, ok: false, error: `執行武將必須是駐紮於「${city.name}」的我方現役武將。` };
  }
  const isGovernorExecutor = city.governorGeneralId === executor.id;
  if (!isGovernorExecutor && isGeneralBusy(state, executor.id)) {
    return { ok: false, state, error: `「${executor.name}」已有職務在身（太守／軍師／帶隊），無法再執行發展內政。` };
  }
  if (faction.gold < cost) {
    return { state, ok: false, error: `資金不足（需要 金${cost}）。` };
  }

  const updatedCity: City = {
    ...city,
    investedThisTurn: true,
    loyalty: clamp(city.loyalty + 2, 0, 100),
  };

  let govBonusGrowth = 0;
  const effExecutor = getEffectiveGeneralStats(state, executor);
  if (executor.traits.includes('名相') || effExecutor.politics >= 80) {
    govBonusGrowth = 2;
  }
  const growth = 6 + govBonusGrowth;

  let focusLabel = '';
  switch (focus) {
    case 'agriculture':
      updatedCity.agriculture = clamp(city.agriculture + growth, 0, 100);
      focusLabel = '開墾水利（農業）';
      break;
    case 'pasture':
      updatedCity.pastoral = clamp(city.pastoral + growth, 0, 100);
      focusLabel = '擴充牧苑（牧畜）';
      break;
    case 'commerce':
      updatedCity.commerce = clamp(city.commerce + growth, 0, 100);
      focusLabel = '振興市集（商業）';
      break;
    case 'defense':
      updatedCity.defense = clamp(city.defense + growth, 0, 100);
      focusLabel = '修繕城防（防禦）';
      break;
  }

  return {
    ok: true,
    state: {
      ...state,
      factions: {
        ...state.factions,
        [faction.id]: {
          ...faction,
          gold: faction.gold - cost,
          culturePoints: (faction.culturePoints ?? 0) + 6,
        },
      },
      cities: {
        ...state.cities,
        [city.id]: updatedCity,
      },
      logs: appendLog(
        state.logs,
        createLog(
          state.year,
          state.season,
          `「${city.name}」投入金 ${cost}，由「${executor.name}」執行${focusLabel}，城市繁榮度提升。`,
          'economy'
        )
      ),
    },
  };
}

export type DisbandUnitResult = ActionResult & {
  /** 解散後返回的帶隊武將（無帶隊武將時為 undefined） */
  returnedGeneral?: General;
  /** 帶隊武將返回的都市（無帶隊武將時為 undefined） */
  returnedCity?: City;
};

/**
 * 解散部隊（主用工作隊，適用所有部隊）：刪除該部隊、取消其道路計畫，不退費。
 * 若部隊有帶隊武將，該武將回到距離部隊當時位置最近的我方都市（六角格距離，
 * 平手時首都優先；若無我方都市則回 homeCityId），狀態維持現役、cityId 改為該城，
 * 並寫編年史。非玩家部隊、不存在的部隊要拒絕。
 */
export function disbandUnit(state: GameState, unitId: string): DisbandUnitResult {
  const unit = state.units[unitId];
  if (!unit) return { state, ok: false, error: '找不到指定部隊。' };
  if (unit.factionId !== state.playerFactionId) {
    return { state, ok: false, error: '無法解散其他勢力的部隊。' };
  }

  const newUnits = { ...state.units };
  delete newUnits[unitId];
  let newCities = state.cities;
  let newGenerals = { ...state.generals };
  let returnedGeneral: General | undefined;
  let returnedCity: City | undefined;
  let logText = `「${unit.name}」已解散。`;

  if (unit.armyCorps) {
    const ownCities = Object.values(state.cities).filter((c) => c.factionId === unit.factionId);
    let target = ownCities[0];
    if (ownCities.length > 0) {
      let bestDistance = Infinity;
      for (const city of ownCities) {
        const d = hexDistance(unit, city);
        if (d < bestDistance) {
          bestDistance = d;
          target = city;
        }
      }
    }
    if (target) {
      const ret = returnArmyCorpsToCity(state, unit, target.id);
      newCities = ret.cities;
      newGenerals = ret.generals;
      returnedCity = target;
      returnedGeneral = newGenerals[unit.armyCorps.commanderId];
      logText = `軍團「${unit.name}」已解散，武將（${ret.returnedNames.join('、')}）與剩餘 ${ret.returnedSoldiers.toLocaleString()} 兵及軍備已返還「${target.name}」。`;
    }
  } else {
    const leader = unit.generalId ? state.generals[unit.generalId] : undefined;
    if (leader && leader.status === 'active' && leader.factionId === unit.factionId) {
      const ownCities = Object.values(state.cities).filter((c) => c.factionId === unit.factionId);
      const capital = ownCities[0];
      let target: City | undefined;
      if (ownCities.length > 0) {
        let bestDistance = Infinity;
        for (const city of ownCities) {
          const distance = hexDistance(
            { col: unit.col, row: unit.row },
            { col: city.col, row: city.row }
          );
          if (distance < bestDistance || (distance === bestDistance && capital && city.id === capital.id)) {
            bestDistance = distance;
            target = city;
          }
        }
      } else {
        target = state.cities[leader.homeCityId];
      }
      if (target) {
        returnedGeneral = { ...leader, cityId: target.id };
        returnedCity = target;
        newGenerals[leader.id] = returnedGeneral;
        logText = `「${unit.name}」已解散，「${leader.name}」返回「${target.name}」。`;
      }
    }
  }

  return {
    ok: true,
    returnedGeneral,
    returnedCity,
    state: {
      ...state,
      cities: newCities,
      units: newUnits,
      generals: newGenerals,
      selectedUnitId: state.selectedUnitId === unitId ? null : state.selectedUnitId,
      logs: appendLog(state.logs, createLog(state.year, state.season, logText, 'info')),
    },
  };
}

/**
 * 部隊進入己方城市並解散：刪除該部隊，帶隊武將直接調入指定己方城市
 * （保留忠誠度、職位、特技與寶物）。允許部隊已位於該城格上，或該城格在
 * 部隊當回合可達移動範圍內。
 */
export function enterFriendlyCity(
  state: GameState,
  unitId: string,
  cityId: string
): DisbandUnitResult {
  const unit = state.units[unitId];
  if (!unit) return { state, ok: false, error: '找不到指定部隊。' };
  if (unit.factionId !== state.playerFactionId) {
    return { state, ok: false, error: '無法操作其他勢力的部隊。' };
  }
  const city = state.cities[cityId];
  if (!city) return { state, ok: false, error: '找不到目標城市。' };
  if (city.factionId !== unit.factionId) {
    return { state, ok: false, error: '只能進入己方城市。' };
  }
  const targetKey = hexKey(city.col, city.row);
  const alreadyOnCity = unit.col === city.col && unit.row === city.row;
  if (!alreadyOnCity && !getReachableHexes(state, unit).has(targetKey)) {
    return { state, ok: false, error: '該城市超出部隊目前移動範圍。' };
  }

  const newUnits = { ...state.units };
  delete newUnits[unitId];
  let newCities = state.cities;
  let newGenerals = { ...state.generals };
  let returnedGeneral: General | undefined;
  let logText = `「${unit.name}」已進入「${city.name}」並解散。`;

  if (unit.armyCorps) {
    const ret = returnArmyCorpsToCity(state, unit, city.id);
    newCities = ret.cities;
    newGenerals = ret.generals;
    returnedGeneral = newGenerals[unit.armyCorps.commanderId];
    logText = `軍團「${unit.name}」進入「${city.name}」，武將（${ret.returnedNames.join('、')}）與剩餘 ${ret.returnedSoldiers.toLocaleString()} 兵及軍備已歸庫。`;
  } else {
    const leader = unit.generalId ? state.generals[unit.generalId] : undefined;
    if (leader && leader.status === 'active' && leader.factionId === unit.factionId) {
      returnedGeneral = { ...leader, cityId: city.id };
      newGenerals[leader.id] = returnedGeneral;
      logText = `「${unit.name}」進入「${city.name}」並解散，「${leader.name}」已進駐該城。`;
    }
  }

  return {
    ok: true,
    returnedGeneral,
    returnedCity: newCities[city.id],
    state: {
      ...state,
      cities: newCities,
      units: newUnits,
      generals: newGenerals,
      selectedUnitId: state.selectedUnitId === unitId ? null : state.selectedUnitId,
      selectedHexKey: targetKey,
      logs: appendLog(state.logs, createLog(state.year, state.season, logText, 'info')),
    },
  };
}

/**
 * 無將部隊統一解散（Phase 3B-21，取代 Phase 3B-15 工作隊自動解散與
 * Phase 3B-16 戰鬥部隊死連結清理——兩套舊規則併為一套）：
 * 除商隊（不在部隊表內，本來就不配武將）外，任何戰鬥部隊或工作隊在
 * 任何時刻都不可以是無將狀態。不變量由季末結算強制執行。
 *
 * 觸發：部隊沒有帶隊武將（generalId 缺失），或帶隊武將不再是「現役且
 * 屬於該部隊勢力」——壽終（年度生命週期）、辭官下野、被挖角／投靠他國、
 * 單挑被俘皆算。只在季末結算（endTurn 武將狀態結算後）全圖掃描；戰鬥
 * 結束回寫時可傳入 unitIds，只處理本場戰鬥的部隊（例如單挑被俘的敗方
 * 部隊），不要全圖掃描。傳入 unitIds 時，那些部隊無條件解散（已知其
 * 帶隊武將在戰鬥中被俘，不論俘虜後續處置為何）。
 * 解散即刪除部隊，其道路計畫一併取消（道路計畫附在部隊上）。
 * 人口流向：招募時每支部隊扣 400 人口，解散時加回 400——出發城市
 * （unit.homeCityId）仍屬該勢力時 +400；已失守／不存在時，改加到離部隊
 * 最近的自家城市（六角格距離，平手時首都優先，與 disbandUnit 同一規則）；
 * 連自家城市都沒有時，人口就此散失。加回的人口不另設上限，下一季歲入
 * 結算時仍按都市規模上限（規模 × 18000）收斂。
 * 手動 disbandUnit 不走這條路、不加人口。AI 的部隊同樣適用。
 */
export const DISBAND_POPULATION_RETURN = 400;

/** 解散時人口返回的都市：出發城市仍屬該勢力者優先，否則最近的自家城市。 */
function resolveDisbandHomeCity(state: GameState, unit: Unit): City | undefined {
  const ownCities = Object.values(state.cities).filter((c) => c.factionId === unit.factionId);
  const home = unit.homeCityId ? state.cities[unit.homeCityId] : undefined;
  if (home && home.factionId === unit.factionId) return home;
  if (ownCities.length === 0) return undefined;
  const capital = ownCities[0];
  let target = capital;
  let bestDistance = Infinity;
  for (const city of ownCities) {
    const distance = hexDistance(
      { col: unit.col, row: unit.row },
      { col: city.col, row: city.row }
    );
    if (distance < bestDistance || (distance === bestDistance && city.id === capital.id)) {
      bestDistance = distance;
      target = city;
    }
  }
  return target;
}

export function disbandLeaderlessUnits(state: GameState, onlyUnitIds?: string[]): GameState {
  const targets = onlyUnitIds
    ? onlyUnitIds
        .map((id) => state.units[id])
        .filter((u): u is Unit => Boolean(u))
    : Object.values(state.units);
  const newUnits = { ...state.units };
  const newCities = { ...state.cities };
  let logs = state.logs;
  let selectedUnitId = state.selectedUnitId;
  let changed = false;

  for (const unit of targets) {
    // 傳入 unitIds 者為已知無將（戰鬥中帶隊武將被俘），無條件解散；
    // 全圖掃描時只解散真正無將的部隊。
    const leader = unit.generalId ? state.generals[unit.generalId] : undefined;
    const hasLeader = Boolean(
      leader && leader.status === 'active' && leader.factionId === unit.factionId
    );
    if (!onlyUnitIds && hasLeader) continue;

    const reason = !unit.generalId
      ? '部隊沒有帶隊武將'
      : !leader
        ? '帶隊武將已不在'
        : leader.status === 'deceased'
          ? `帶隊武將「${leader.name}」已故`
          : `帶隊武將「${leader.name}」已離開「${state.factions[unit.factionId]?.name ?? '本勢力'}」`;

    delete newUnits[unit.id];
    if (selectedUnitId === unit.id) selectedUnitId = null;
    changed = true;

    // 人口加回：以累積中的 newCities 解析，避免同季多支部隊返回同一城時
    // 互相覆寫（只加回一次）。
    const home = resolveDisbandHomeCity({ ...state, cities: newCities }, unit);
    if (home) {
      newCities[home.id] = {
        ...home,
        population: home.population + DISBAND_POPULATION_RETURN,
      };
      logs = appendLog(
        logs,
        createLog(
          state.year,
          state.season,
          `${reason}，「${unit.name}」就地解散，${DISBAND_POPULATION_RETURN} 人口返回「${home.name}」。`,
          'info'
        )
      );
    } else {
      logs = appendLog(
        logs,
        createLog(
          state.year,
          state.season,
          `${reason}，「${unit.name}」就地解散，無我方都市可返回，${DISBAND_POPULATION_RETURN} 人口就此散失。`,
          'info'
        )
      );
    }
  }

  if (!changed) return state;
  return { ...state, units: newUnits, cities: newCities, logs, selectedUnitId };
}

/**
 * 戰鬥部隊指派帶隊武將（Phase 3B-16）：讓武將真的能帶兵上戰場。
 *
 * 背景：此前只有工作隊招募時一定有帶隊武將；戰鬥部隊招募時沒有指派武將的
 * 機制（recruitUnit 只給工作隊設 generalId），所以戰鬥部隊大多是無將之兵，
 * 戰術戰場的帶隊加成（統率影響傷害、武勇影響單挑、兵種適性）都吃不到。本函式補上戰鬥部隊的事後指派；
 * 已有帶隊武將時請用 replaceUnitLeader 更換（Phase 3B-21，不可單獨卸任）。
 *
 * 指派條件：部隊須停在我方都市格上；武將須為現役、同一勢力、駐紮於該城、
 * 且不忙碌（太守／軍師／其他部隊帶隊武將皆算忙碌，與工作隊共用
 * isGeneralBusy 判定）。不符合時拒絕並說明原因，不扣任何資源。
 * 成功後 unit.generalId 即為該武將，武將的 cityId 維持該城市（與工作隊
 * 規則一致），武將即視為忙碌（帶隊），不可再接其他任務。
 * 工作隊亦可用本函式補指派帶隊武將（例如邊疆聯盟開局留空的隊，須先回城）。
 */
function cityAtUnitHex(state: GameState, unit: Unit): City | undefined {
  const tile = state.tiles[hexKey(unit.col, unit.row)];
  if (!tile || !tile.cityId) return undefined;
  const city = state.cities[tile.cityId];
  if (!city || city.factionId !== unit.factionId) return undefined;
  return city;
}

export function canAssignGeneralToUnit(
  state: GameState,
  unitId: string,
  generalId: string
): { allowed: boolean; reason?: string } {
  const unit = state.units[unitId];
  if (!unit) return { allowed: false, reason: '找不到指定部隊' };
  if (unit.type === 'worker') {
    return { allowed: false, reason: '工作隊的帶隊武將於組隊時指派，不可事後更換。' };
  }
  if (unit.generalId) {
    const current = state.generals[unit.generalId];
    return {
      allowed: false,
      reason: `「${unit.name}」已有帶隊武將「${current?.name ?? '？'}」，請更換帶隊武將。`,
    };
  }
  const city = cityAtUnitHex(state, unit);
  if (!city) {
    return { allowed: false, reason: '部隊須停在我方都市格上才能指派帶隊武將。' };
  }
  const general = state.generals[generalId];
  if (
    !general ||
    general.status !== 'active' ||
    general.factionId !== unit.factionId ||
    general.cityId !== city.id
  ) {
    return {
      allowed: false,
      reason: `帶隊武將必須是駐紮於「${city.name}」的我方現役武將。`,
    };
  }
  if (isGeneralBusy(state, general.id)) {
    const duty = getGeneralDuty(state, general.id);
    return {
      allowed: false,
      reason: `「${general.name}」已有職務在身（${GENERAL_DUTY_LABELS[duty]}），無法再帶隊。`,
    };
  }
  return { allowed: true };
}

export function assignGeneralToUnit(
  state: GameState,
  unitId: string,
  generalId: string
): ActionResult {
  const check = canAssignGeneralToUnit(state, unitId, generalId);
  if (!check.allowed) return { state, ok: false, error: check.reason };
  const unit = state.units[unitId]!;
  const general = state.generals[generalId]!;
  const city = cityAtUnitHex(state, unit)!;
  return {
    ok: true,
    state: {
      ...state,
      units: {
        ...state.units,
        [unitId]: { ...unit, generalId: general.id },
      },
      logs: appendLog(
        state.logs,
        createLog(
          state.year,
          state.season,
          `任命「${general.name}」為「${unit.name}」帶隊武將（駐紮「${city.name}」）。`,
          'info'
        )
      ),
    },
  };
}

/**
 * 更換帶隊武將（Phase 3B-21）：不允許單獨卸任留一支無將部隊，改為新舊交接。
 * 條件：戰鬥部隊（工作隊帶隊武將於組隊時指派，不可事後更換）；部隊已有
 * 帶隊武將且現役同勢力；部隊須停在我方都市格上；新武將須為現役、同一勢力、
 * 駐紮該城且不忙碌；新武將不得與現任相同。成功後舊武將回到部隊所在城市
 * 恢復閒置，部隊不解散。帶隊武將已不在時不可更換——該部隊將於季末解散。
 */
export function canReplaceUnitLeader(
  state: GameState,
  unitId: string,
  newGeneralId: string
): { allowed: boolean; reason?: string } {
  const unit = state.units[unitId];
  if (!unit) return { allowed: false, reason: '找不到指定部隊' };
  if (unit.type === 'worker') {
    return { allowed: false, reason: '工作隊的帶隊武將於組隊時指派，不可事後更換。' };
  }
  if (!unit.generalId) {
    return { allowed: false, reason: `「${unit.name}」目前沒有帶隊武將。` };
  }
  const current = state.generals[unit.generalId];
  if (!current || current.status !== 'active' || current.factionId !== unit.factionId) {
    return {
      allowed: false,
      reason: `「${unit.name}」帶隊武將已不在，部隊將於季末解散，無法更換。`,
    };
  }
  if (newGeneralId === unit.generalId) {
    return {
      allowed: false,
      reason: `「${current.name}」已經是「${unit.name}」的帶隊武將。`,
    };
  }
  const city = cityAtUnitHex(state, unit);
  if (!city) {
    return { allowed: false, reason: '部隊須停在我方都市格上才能更換帶隊武將。' };
  }
  const general = state.generals[newGeneralId];
  if (
    !general ||
    general.status !== 'active' ||
    general.factionId !== unit.factionId ||
    general.cityId !== city.id
  ) {
    return {
      allowed: false,
      reason: `接任武將必須是駐紮於「${city.name}」的我方現役武將。`,
    };
  }
  if (isGeneralBusy(state, general.id)) {
    const duty = getGeneralDuty(state, general.id);
    return {
      allowed: false,
      reason: `「${general.name}」已有職務在身（${GENERAL_DUTY_LABELS[duty]}），無法接任帶隊。`,
    };
  }
  return { allowed: true };
}

export function replaceUnitLeader(
  state: GameState,
  unitId: string,
  newGeneralId: string
): ActionResult {
  const check = canReplaceUnitLeader(state, unitId, newGeneralId);
  if (!check.allowed) return { state, ok: false, error: check.reason };
  const unit = state.units[unitId]!;
  const current = state.generals[unit.generalId!]!;
  const incoming = state.generals[newGeneralId]!;
  const city = cityAtUnitHex(state, unit)!;
  return {
    ok: true,
    state: {
      ...state,
      units: {
        ...state.units,
        [unitId]: { ...unit, generalId: incoming.id },
      },
      generals: {
        ...state.generals,
        [current.id]: { ...current, cityId: city.id },
      },
      logs: appendLog(
        state.logs,
        createLog(
          state.year,
          state.season,
          `「${unit.name}」更換帶隊武將：新任「${incoming.name}」，「${current.name}」回到「${city.name}」恢復閒置。`,
          'info'
        )
      ),
    },
  };
}

export function setCityTaxRate(state: GameState, cityId: string, taxRate: TaxRate): ActionResult {
  const city = state.cities[cityId];
  if (!city) return { state, ok: false, error: '找不到都市。' };
  return {
    ok: true,
    state: {
      ...state,
      cities: {
        ...state.cities,
        [cityId]: {
          ...city,
          taxRate,
        },
      },
    },
  };
}

export const CITY_SCALE_POP_MIN = [0, 0, 250000, 500000, 750000, 1000000] as const;

/** 人口降級遲滯門檻（升級門檻 70%，避免臨界點反覆升降）：Lv.2<17.5萬、Lv.3<35萬、Lv.4<52.5萬、Lv.5<70萬 */
export const CITY_SCALE_DOWNGRADE_POP = [0, 0, 175000, 350000, 525000, 700000] as const;

export const CITY_MAX_POP_BY_SCALE = [0, 350000, 620000, 900000, 1250000, 2000000] as const;

/**
 * 人口因戰火、瘟疫或易主跌破遲滯門檻時，自動降低城市規模等級，
 * 並拆除不再位於腹地半徑內（且不被其他同勢力都市涵蓋）的外圈設施（道路保留）。
 */
export function reconcileCityScaleOnPopulationDrop(
  state: GameState,
  cityId: string
): {
  state: GameState;
  downgraded: boolean;
  oldScale: number;
  newScale: number;
  demolishedCount: number;
} {
  const city = state.cities[cityId];
  if (!city) {
    return { state, downgraded: false, oldScale: 0, newScale: 0, demolishedCount: 0 };
  }
  const oldScale = clamp(city.scale, 1, 5);
  let newScale = oldScale;
  while (newScale > 1 && city.population < CITY_SCALE_DOWNGRADE_POP[newScale]) {
    newScale -= 1;
  }
  if (newScale === oldScale) {
    return { state, downgraded: false, oldScale, newScale, demolishedCount: 0 };
  }

  const oldRadius = getCityWorkingRadius(oldScale);
  const newRadius = getCityWorkingRadius(newScale);
  const nextCities = {
    ...state.cities,
    [cityId]: { ...city, scale: newScale },
  };
  let nextTiles = state.tiles;
  let demolishedCount = 0;

  if (newRadius < oldRadius) {
    const otherFriendlyCities = Object.values(nextCities).filter(
      (c) => c.factionId === city.factionId && c.id !== city.id
    );
    const minRow = Math.max(0, city.row - oldRadius);
    const maxRow = Math.min(state.mapRows - 1, city.row + oldRadius);
    const minCol = Math.max(0, city.col - oldRadius);
    const maxCol = Math.min(state.mapCols - 1, city.col + oldRadius);
    let tilesCopied = false;

    for (let r = minRow; r <= maxRow; r++) {
      for (let c = minCol; c <= maxCol; c++) {
        const key = hexKey(c, r);
        const tile = nextTiles[key];
        if (!tile || tile.cityId || tile.improvement === 'none') continue;
        if (tile.ownerFactionId && tile.ownerFactionId !== city.factionId) continue;
        const d = hexDistance(city, { col: c, row: r });
        if (d <= newRadius || d > oldRadius) continue;

        const coveredByOther = otherFriendlyCities.some(
          (oc) => hexDistance(oc, { col: c, row: r }) <= getCityWorkingRadius(oc.scale)
        );
        if (coveredByOther) continue;

        if (!tilesCopied) {
          nextTiles = { ...state.tiles };
          tilesCopied = true;
        }
        nextTiles[key] = { ...tile, improvement: 'none' };
        demolishedCount += 1;
      }
    }
  }

  const note = `「${city.name}」因人口凋敝（${city.population.toLocaleString()} 人），都市規模由 Lv.${oldScale} 降至 Lv.${newScale}${
    demolishedCount > 0 ? `，外圈 ${demolishedCount} 座設施荒廢拆除` : ''
  }！`;

  return {
    state: {
      ...state,
      cities: nextCities,
      tiles: nextTiles,
      logs: appendLog(state.logs, createLog(state.year, state.season, note, 'info')),
    },
    downgraded: true,
    oldScale,
    newScale,
    demolishedCount,
  };
}

export function getExpectedCityScaleForPopulation(population: number): number {
  if (population >= CITY_SCALE_POP_MIN[5]) return 5;
  if (population >= CITY_SCALE_POP_MIN[4]) return 4;
  if (population >= CITY_SCALE_POP_MIN[3]) return 3;
  if (population >= CITY_SCALE_POP_MIN[2]) return 2;
  return 1;
}

export function getCityUpgradeRequirement(city: City): {
  canUpgrade: boolean;
  goldCost: number;
  requiredPop: number;
  reason?: string;
} {
  if (city.scale >= 5) {
    return { canUpgrade: false, goldCost: 0, requiredPop: 0, reason: '已達最高都市規模 Lv.5' };
  }
  const goldCost = city.scale * 260;
  const requiredPop = CITY_SCALE_POP_MIN[city.scale + 1] ?? 1000000;
  if (city.population < requiredPop) {
    return {
      canUpgrade: false,
      goldCost,
      requiredPop,
      reason: `人口需達 ${requiredPop.toLocaleString()} 人`,
    };
  }
  return { canUpgrade: true, goldCost, requiredPop };
}

export function upgradeCityScale(state: GameState, cityId: string): ActionResult {
  const city = state.cities[cityId];
  if (!city) return { state, ok: false, error: '找不到都市。' };
  const faction = state.factions[city.factionId];
  if (!faction) return { state, ok: false, error: '找不到勢力。' };

  const req = getCityUpgradeRequirement(city);
  if (!req.canUpgrade) {
    return { state, ok: false, error: req.reason };
  }
  if (faction.gold < req.goldCost) {
    return { state, ok: false, error: `資金不足（需要 金${req.goldCost}）。` };
  }

  const nextScale = city.scale + 1;
  const oldRadius = getCityWorkingRadius(city.scale);
  const newRadius = getCityWorkingRadius(nextScale);
  let nextTiles = state.tiles;
  if (newRadius > oldRadius) {
    nextTiles = { ...state.tiles };
    const pad = newRadius + 1;
    for (
      let r = Math.max(0, city.row - pad);
      r <= Math.min(state.mapRows - 1, city.row + pad);
      r++
    ) {
      for (
        let c = Math.max(0, city.col - pad);
        c <= Math.min(state.mapCols - 1, city.col + pad);
        c++
      ) {
        if (hexDistance(city, { col: c, row: r }) <= newRadius) {
          const k = hexKey(c, r);
          const t = nextTiles[k];
          if (t && TERRAINS[t.terrain].passable && !t.ownerFactionId) {
            nextTiles[k] = { ...t, ownerFactionId: faction.id };
          }
        }
      }
    }
  }
  const radiusNote =
    newRadius > oldRadius ? `（腹地半徑擴張至 ${newRadius} 格）` : '';
  return {
    ok: true,
    state: {
      ...state,
      tiles: nextTiles,
      factions: {
        ...state.factions,
        [faction.id]: {
          ...faction,
          gold: faction.gold - req.goldCost,
        },
      },
      cities: {
        ...state.cities,
        [city.id]: {
          ...city,
          scale: nextScale,
          defense: clamp(city.defense + 8, 0, 100),
          loyalty: clamp(city.loyalty + 4, 0, 100),
        },
      },
      logs: appendLog(
        state.logs,
        createLog(
          state.year,
          state.season,
          `「${city.name}」擴建為 Lv.${nextScale} 大都市${radiusNote}！`,
          'milestone'
        )
      ),
    },
  };
}

// --- Phase 2: Caravan Trade & Culture Diffusion ---

export function getCityAvailableCargos(state: GameState, cityId: string): SpecialtyId[] {
  const city = state.cities[cityId];
  if (!city) return [];

  const cargos: SpecialtyId[] = [city.specialtyId];
  const minRow = Math.max(0, city.row - 2);
  const maxRow = Math.min(state.mapRows - 1, city.row + 2);
  const minCol = Math.max(0, city.col - 2);
  const maxCol = Math.min(state.mapCols - 1, city.col + 2);

  for (let r = minRow; r <= maxRow; r++) {
    for (let c = minCol; c <= maxCol; c++) {
      const t = state.tiles[hexKey(c, r)];
      if (!t) continue;
      if (t.ownerFactionId && t.ownerFactionId !== city.factionId) continue;
      if (hexDistance({ col: city.col, row: city.row }, { col: c, row: r }) > 2) continue;

      if (t.resourceSpecialtyId && !cargos.includes(t.resourceSpecialtyId)) {
        cargos.push(t.resourceSpecialtyId);
      }
      if (t.improvement === 'horse_breeding' && !cargos.includes('warhorses')) {
        cargos.push('warhorses');
      } else if (t.improvement === 'irrigation_canal' && !cargos.includes('shu_tea')) {
        cargos.push('shu_tea');
      } else if (
        (t.improvement === 'market' || t.improvement === 'caravanserai') &&
        cargos.length < 4
      ) {
        const reg = resolveRegionalSpecialty(c, r, t.terrain, state.mapCols, state.mapRows);
        if (!cargos.includes(reg)) cargos.push(reg);
      }
      if (cargos.length >= 4) break;
    }
    if (cargos.length >= 4) break;
  }

  for (const rs of getRoadConnectedSpecialties(state, cityId)) {
    if (!cargos.includes(rs.specialtyId)) {
      cargos.push(rs.specialtyId);
    }
    if (cargos.length >= 6) break;
  }

  return cargos;
}

export function estimateCaravanTrade(
  state: GameState,
  homeCityId: string,
  targetCityId: string,
  cargoSpecialtyId?: SpecialtyId
): CaravanTradeEstimate {
  const home = state.cities[homeCityId];
  const target = state.cities[targetCityId];
  const availableCargos = home ? getCityAvailableCargos(state, home.id) : [];
  const chosenCargo =
    cargoSpecialtyId && availableCargos.includes(cargoSpecialtyId)
      ? cargoSpecialtyId
      : home?.specialtyId ?? 'frontier_goods';

  if (!home || !target || home.id === target.id) {
    return {
      reachable: false,
      pathLength: 0,
      estimatedOneWayTurns: 0,
      estimatedGoldPerTrip: 0,
      isCrossCulture: false,
      cultureGains: {},
      cargoSpecialtyId: chosenCargo,
      marketMultiplier: 1,
      demandFactor: 1,
      availableCargos,
    };
  }

  const path = findBestPath(state, { col: home.col, row: home.row }, { col: target.col, row: target.row });
  if (path.length === 0) {
    return {
      reachable: false,
      pathLength: 0,
      estimatedOneWayTurns: 0,
      estimatedGoldPerTrip: 0,
      isCrossCulture: false,
      cultureGains: {},
      cargoSpecialtyId: chosenCargo,
      marketMultiplier: 1,
      demandFactor: 1,
      availableCargos,
    };
  }

  let totalPathCost = 0;
  let hasCaravanserai = false;
  for (let i = 1; i < path.length; i++) {
    const t = state.tiles[hexKey(path[i].col, path[i].row)];
    if (!t) continue;
    totalPathCost += getMoveCost(t, 'spring');
    if (t.improvement === 'caravanserai') hasCaravanserai = true;
  }

  const cargoSpec = SPECIALTIES[chosenCargo] ?? SPECIALTIES.frontier_goods;
  const targetSpec = SPECIALTIES[target.specialtyId] ?? SPECIALTIES.frontier_goods;
  const isCrossCulture = home.culture !== target.culture;

  const dist = hexDistance({ col: home.col, row: home.row }, { col: target.col, row: target.row });
  const baseValue = cargoSpec.baseValue + targetSpec.baseValue * 0.6;
  const crossMult = isCrossCulture ? 1.5 : 1.0;
  const distMult = 1 + Math.min(1.4, dist * 0.012);
  const homePreview = calculateCityPreview(state, home.id);
  const commerceMult = 1 + home.scale * 0.05 + Math.min(0.25, homePreview.nearbyMarkets * 0.05);
  const caravanseraiMult = hasCaravanserai ? 1.15 : 1.0;

  const marketMultiplier = state.market?.priceMultipliers[chosenCargo] ?? 1.0;
  const supplyCount = state.market?.recentSupply?.[`${target.id}:${chosenCargo}`] ?? 0;
  const demandFactor = Math.round(Math.max(0.7, 1 - supplyCount * 0.12) * 100) / 100;

  const estimatedGoldPerTrip = Math.round(
    baseValue *
      crossMult *
      distMult *
      commerceMult *
      caravanseraiMult *
      marketMultiplier *
      demandFactor
  );
  const caravanSpeed =
    CARAVAN_COST.baseSpeed * getFactionCultureBonuses(state, home.factionId).caravanSpeedMult;
  const estimatedOneWayTurns = Math.max(1, Math.ceil(totalPathCost / caravanSpeed));
  const estimatedCpReward = isCrossCulture ? 20 : 8;

  return {
    reachable: true,
    pathLength: path.length - 1,
    estimatedOneWayTurns,
    estimatedGoldPerTrip,
    isCrossCulture,
    cultureGains: {},
    estimatedCpReward,
    cargoSpecialtyId: chosenCargo,
    marketMultiplier,
    demandFactor,
    availableCargos,
  };
}

export function getFactionMaxCaravans(state: GameState, factionId: string): number {
  return CARAVAN_COST.maxPerFaction + getFactionCultureBonuses(state, factionId).extraCaravanCap;
}

export function dispatchCaravan(
  state: GameState,
  homeCityId: string,
  targetCityId: string,
  cargoSpecialtyId?: SpecialtyId
): ActionResult {
  const home = state.cities[homeCityId];
  const target = state.cities[targetCityId];
  if (!home || !target) return { state, ok: false, error: '找不到出發或目的都市。' };
  if (home.id === target.id) return { state, ok: false, error: '出發與目的都市不可相同。' };

  const faction = state.factions[home.factionId];
  if (!faction) return { state, ok: false, error: '找不到所屬勢力。' };

  const activeCount = Object.values(state.caravans).filter(
    (c) => c.factionId === faction.id
  ).length;
  const maxCaravans = getFactionMaxCaravans(state, faction.id);
  if (activeCount >= maxCaravans) {
    return {
      state,
      ok: false,
      error: `勢力商隊已達上限（最多 ${maxCaravans} 支）。`,
    };
  }

  if (faction.gold < CARAVAN_COST.gold || faction.food < CARAVAN_COST.food) {
    return {
      state,
      ok: false,
      error: `資源不足（需 金${CARAVAN_COST.gold} / 糧${CARAVAN_COST.food}）。`,
    };
  }

  const availableCargos = getCityAvailableCargos(state, home.id);
  const chosenCargo =
    cargoSpecialtyId && availableCargos.includes(cargoSpecialtyId)
      ? cargoSpecialtyId
      : home.specialtyId;

  const path = findBestPath(
    state,
    { col: home.col, row: home.row },
    { col: target.col, row: target.row }
  );
  if (path.length < 2) {
    return { state, ok: false, error: '兩城之間缺乏可通行的陸路航線。' };
  }

  const caravanId = `caravan_${Date.now()}_${entitySeq++}`;
  const cargoSpec = SPECIALTIES[chosenCargo] ?? SPECIALTIES.frontier_goods;
  const caravan: Caravan = {
    id: caravanId,
    name: `${home.name}—${target.name}商隊`,
    factionId: faction.id,
    homeCityId: home.id,
    targetCityId: target.id,
    col: home.col,
    row: home.row,
    direction: 'outbound',
    cargoSpecialtyId: chosenCargo,
    pendingCultureGain: {},
    path,
    pathIndex: 0,
    speed: CARAVAN_COST.baseSpeed,
    tripsCompleted: 0,
    totalGoldEarned: 0,
  };

  return {
    ok: true,
    state: {
      ...state,
      factions: {
        ...state.factions,
        [faction.id]: {
          ...faction,
          gold: faction.gold - CARAVAN_COST.gold,
          food: faction.food - CARAVAN_COST.food,
        },
      },
      caravans: {
        ...state.caravans,
        [caravanId]: caravan,
      },
      logs: appendLog(
        state.logs,
        createLog(
          state.year,
          state.season,
          `${faction.name}從「${home.name}」派出載運【${cargoSpec.name}】的商隊前往「${target.name}」。`,
          'trade'
        )
      ),
    },
  };
}

export function cancelCaravan(state: GameState, caravanId: string): ActionResult {
  const caravan = state.caravans[caravanId];
  if (!caravan) return { state, ok: false, error: '找不到指定商隊。' };
  if (caravan.factionId !== state.playerFactionId) {
    return { state, ok: false, error: '無法解散其他勢力的商隊。' };
  }

  const newCaravans = { ...state.caravans };
  delete newCaravans[caravanId];

  return {
    ok: true,
    state: {
      ...state,
      caravans: newCaravans,
      logs: appendLog(
        state.logs,
        createLog(state.year, state.season, `已召回並解散「${caravan.name}」。`, 'trade')
      ),
    },
  };
}

function advanceCaravans(state: GameState): GameState {
  const newFactions = { ...state.factions };
  const newCities = { ...state.cities };
  const newCaravans = { ...state.caravans };
  const nextSupply = { ...(state.market?.recentSupply ?? {}) };
  let logs = state.logs;

  for (const caravan of Object.values(state.caravans)) {
    const home = newCities[caravan.homeCityId];
    const target = newCities[caravan.targetCityId];
    const faction = newFactions[caravan.factionId];
    if (!home || !target || !faction || home.factionId !== caravan.factionId || caravan.path.length < 2) {
      delete newCaravans[caravan.id];
      continue;
    }

    const cvSpeedMult = getFactionCultureBonuses(state, caravan.factionId).caravanSpeedMult;
    const effectiveSpeed = Math.min(caravan.speed, CARAVAN_COST.baseSpeed);
    const baseBudget = effectiveSpeed * cvSpeedMult;
    let budget = state.season === 'winter' ? Math.max(2, baseBudget - 1) : baseBudget;
    let idx = caravan.pathIndex;
    let dir = caravan.direction;
    let path = caravan.path;
    let cargoSpecialtyId = caravan.cargoSpecialtyId;
    let pendingCultureGain = { ...caravan.pendingCultureGain };
    let tripsCompleted = caravan.tripsCompleted;
    let totalGoldEarned = caravan.totalGoldEarned;

    while (budget > 0 && idx < path.length - 1) {
      const nextPt = path[idx + 1];
      const nextTile = state.tiles[hexKey(nextPt.col, nextPt.row)];
      const stepCost = nextTile ? getMoveCost(nextTile, state.season) : Infinity;
      if (!Number.isFinite(stepCost)) break;
      if (budget < stepCost && idx > caravan.pathIndex) break;
      budget -= stepCost;
      idx++;
    }

    const pos = path[idx] ?? { col: caravan.col, row: caravan.row };

    // Arrived at end of current leg
    if (idx >= path.length - 1) {
      const estimate = estimateCaravanTrade(state, home.id, target.id, cargoSpecialtyId);
      let legGold = Math.max(
        60,
        dir === 'outbound'
          ? estimate.estimatedGoldPerTrip
          : Math.round(estimate.estimatedGoldPerTrip * 0.85)
      );
      // Phase 3C-1 貿易協定：與目的都市所屬勢力有生效中的貿易協定時，
      // 雙方商隊互相貿易利潤 +15%（雙向皆享，往返兩程皆計）。
      // Phase 3C-2 切斷商路：該勢力商隊被切斷商路時利潤 -50%；與貿易
      // 協定 +15% 同時存在時兩者相乘（1.15 × 0.5）。
      // Phase 3C-3 歷史事件：商隊利潤計時修正（caravanProfit）亦相乘計入。
      const tradeMult = getTradeBonusMultiplier(state, caravan.factionId, target.factionId);
      const blockMult = getTradeBlockMultiplier(state, caravan.factionId);
      const eventMult =
        1 + getActiveFactionModifierValue(state, caravan.factionId, 'caravanProfit');
      const cultureTradeMult = getFactionCultureBonuses(state, caravan.factionId).caravanProfitMult;
      const combinedMult = tradeMult * blockMult * eventMult * cultureTradeMult;
      if (combinedMult !== 1) legGold = Math.round(legGold * combinedMult);

      // Track supply saturation at destination
      const destId = dir === 'outbound' ? target.id : home.id;
      const supplyKey = `${destId}:${cargoSpecialtyId}`;
      nextSupply[supplyKey] = Math.min(4, (nextSupply[supplyKey] ?? 0) + 1);

      newFactions[faction.id] = {
        ...newFactions[faction.id],
        gold: newFactions[faction.id].gold + legGold,
      };
      totalGoldEarned += legGold;

      if (dir === 'outbound') {
        pendingCultureGain = {};
        cargoSpecialtyId = target.specialtyId;
        dir = 'returning';
        const retPath = findBestPath(
          state,
          { col: target.col, row: target.row },
          { col: home.col, row: home.row }
        );
        path = retPath.length >= 2 ? retPath : [...path].reverse();
        idx = 0;

        if (faction.id === state.playerFactionId) {
          const specName = SPECIALTIES[target.specialtyId]?.name ?? '異域特產';
          logs = appendLog(
            logs,
            createLog(
              state.year,
              state.season,
              `商隊抵達「${target.name}」售出貨物（金 +${legGold}），購入【${specName}】返航中！`,
              'trade'
            )
          );
        }
      } else {
        // Returned home: apply culture diffusion, award faction CP & increment trips
        tripsCompleted++;
        const isCrossCultureTrip = home.culture !== target.culture;
        const cpReward = isCrossCultureTrip ? 20 : 8;
        {
          const curFaction = newFactions[faction.id];
          newFactions[faction.id] = {
            ...curFaction,
            culturePoints: (curFaction.culturePoints ?? 0) + cpReward,
            crossCultureCaravanTrips: isCrossCultureTrip
              ? (curFaction.crossCultureCaravanTrips ?? 0) + 1
              : (curFaction.crossCultureCaravanTrips ?? 0),
          };
        }
        newCities[home.id] = {
          ...home,
          commerce: clamp(home.commerce + 1, 0, 100),
        };

        if (faction.id === state.playerFactionId) {
          const diffText = `｜勢力文化點 +${cpReward}`;
          logs = appendLog(
            logs,
            createLog(
              state.year,
              state.season,
              `商隊凱旋返回「${home.name}」（金 +${legGold}${diffText}），隨即整裝再出發！`,
              'trade'
            )
          );
        }

        // Launch next outbound leg with refreshed road path
        dir = 'outbound';
        cargoSpecialtyId = home.specialtyId;
        pendingCultureGain = {};
        const nextOutPath = findBestPath(
          state,
          { col: home.col, row: home.row },
          { col: target.col, row: target.row }
        );
        path = nextOutPath.length >= 2 ? nextOutPath : [...path].reverse();
        idx = 0;
      }
    }

    newCaravans[caravan.id] = {
      ...caravan,
      speed: effectiveSpeed,
      col: pos.col,
      row: pos.row,
      direction: dir,
      cargoSpecialtyId,
      pendingCultureGain,
      path,
      pathIndex: idx,
      tripsCompleted,
      totalGoldEarned,
    };
  }

  return {
    ...state,
    factions: newFactions,
    cities: newCities,
    caravans: newCaravans,
    market: {
      ...(state.market ?? createMarketState(state.season, state.turn)),
      recentSupply: nextSupply,
    },
    logs,
  };
}

/**
 * 全國委任／解除委任：開啟時由 AI 全權代管玩家勢力的內政、建設、商隊、外交與作戰；
 * 關閉時立即回歸玩家手動控制。
 */
export function setNationDelegated(state: GameState, delegated: boolean): ActionResult {
  const faction = state.factions[state.playerFactionId];
  const factionName = faction?.name ?? '我方勢力';
  if (Boolean(state.nationDelegated) === delegated) {
    return { state, ok: true };
  }
  const msg = delegated
    ? `已將「${factionName}」全權委任 AI 接管，隨時可解除委任回歸手動控制。`
    : `已解除全國委任，「${factionName}」回歸玩家親自統治。`;
  return {
    ok: true,
    state: {
      ...state,
      nationDelegated: delegated,
      logs: appendLog(state.logs, createLog(state.year, state.season, msg, 'milestone')),
    },
  };
}

/**
 * 單一城市委任／解除委任：僅將指定我方都市交由 AI 治理（稅率、投資、擴建、
 * 該城專屬工作隊與周邊建設、該城商隊），不影響其他城市與戰鬥部隊。
 */
export function setCityDelegated(
  state: GameState,
  cityId: string,
  delegated: boolean
): ActionResult {
  const city = state.cities[cityId];
  if (!city) return { state, ok: false, error: '找不到指定都市。' };
  if (city.factionId !== state.playerFactionId) {
    return { state, ok: false, error: '只能委任我方控制的都市。' };
  }
  if (Boolean(city.delegated) === delegated) {
    return { state, ok: true };
  }
  const msg = delegated
    ? `已將「${city.name}」委任 AI 治理（僅接管該城內政、周邊建設與商隊）。`
    : `已解除「${city.name}」委任，回歸玩家手動管理。`;
  return {
    ok: true,
    state: {
      ...state,
      cities: {
        ...state.cities,
        [cityId]: { ...city, delegated },
      },
      logs: appendLog(state.logs, createLog(state.year, state.season, msg, 'info')),
    },
  };
}

/** AI 守城警戒半徑（格）：非己方（可攻打：交戰／中立）武裝部隊進入此範圍時，無守軍的 AI 城會立即嘗試徵兵守城。 */
export const AI_GARRISON_THREAT_RADIUS = 10;

function findNearestApproachingThreat(state: GameState, city: City): Unit | null {
  let best: Unit | null = null;
  let bestDist = Infinity;
  for (const u of Object.values(state.units)) {
    if (!isCombatUnitLocal(u) || u.factionId === city.factionId) continue;
    if (getAttackBlockReason(state, u.factionId, city.factionId) !== null) continue;
    const d = hexDistance(u, city);
    if (d <= AI_GARRISON_THREAT_RADIUS && d < bestDist) {
      best = u;
      bestDist = d;
    }
  }
  return best;
}

function hasApproachingThreat(state: GameState, city: City): boolean {
  return findNearestApproachingThreat(state, city) !== null;
}

/** 挑選此城「已文化解鎖且倉庫軍備足以支付」的最強陸戰兵種；無則安全退回 scout。 */
function pickBestUnlockedWarehouseUnitType(
  state: GameState,
  city: City,
  wh: CityWarehouse,
  soldiers: number
): UnitType {
  const candidates = CULTURAL_UNIT_ORDER.filter((t) => {
    if (t === 'warship' || t === 'siege_trebuchet') return false;
    if (!meetsUnitUnlock(city, t, state)) return false;
    const eq = calcDivisionEquipmentCost(t, soldiers);
    return (
      wh.horses >= eq.horses &&
      wh.elephants >= eq.elephants &&
      wh.bows >= eq.bows &&
      wh.siegeEngines >= eq.siegeEngines
    );
  });
  if (candidates.length === 0) return 'scout';
  candidates.sort(
    (a, b) =>
      UNIT_COSTS[b].defense + UNIT_COSTS[b].strength - (UNIT_COSTS[a].defense + UNIT_COSTS[a].strength)
  );
  return candidates[0];
}

function pickBestGarrisonUnitType(
  state: GameState,
  cityId: string,
  generalId: string
): UnitType | null {
  const candidates: UnitType[] = [
    ...CULTURAL_UNIT_ORDER.filter((t) => t !== 'warship' && t !== 'siege_trebuchet'),
    'scout',
  ];
  const allowed = candidates.filter(
    (t) => canRecruitUnit(state, cityId, t, generalId).allowed
  );
  if (allowed.length === 0) return null;
  allowed.sort(
    (a, b) =>
      UNIT_COSTS[b].defense + UNIT_COSTS[b].strength - (UNIT_COSTS[a].defense + UNIT_COSTS[a].strength)
  );
  return allowed[0];
}

export interface CityDefenseEvaluation {
  posture: 'hold_siege' | 'field_sortie';
  siegeScore: number;
  fieldScore: number;
  incomingThreatStrength: number;
  localDefenseStrength: number;
  forceRatio: number;
  enemyHasSiege: boolean;
  reason: string;
}

const SIEGE_CAPABLE_TYPES = new Set<UnitType>([
  'siege_trebuchet',
  'fire_bomb_squad',
  'indian_war_elephant',
]);

/**
 * 評估 AI 都市遭遇威脅時應採取「集中兵力守城（hold_siege）」或「出城野戰迎擊（field_sortie）」。
 * 綜合考量：敵我兵力比、城池規模與城防、敵軍是否攜帶攻城器械、守軍將領是否有築城／鐵壁、以及騎兵文化優勢。
 */
export function evaluateCityDefensePosture(
  state: GameState,
  cityId: string
): CityDefenseEvaluation {
  const city = state.cities[cityId];
  if (!city) {
    return {
      posture: 'hold_siege',
      siegeScore: 1,
      fieldScore: 0,
      incomingThreatStrength: 0,
      localDefenseStrength: 0,
      forceRatio: 1,
      enemyHasSiege: false,
      reason: '找不到都市',
    };
  }

  const threats = Object.values(state.units).filter(
    (u) =>
      u.factionId !== city.factionId &&
      isCombatUnitLocal(u) &&
      u.type !== 'warship' &&
      hexDistance(u, city) <= AI_GARRISON_THREAT_RADIUS &&
      getAttackBlockReason(state, city.factionId, u.factionId) === null
  );
  const incomingThreatStrength = threats.reduce((sum, u) => sum + u.strength, 0);
  const enemyHasSiege = threats.some(
    (u) =>
      SIEGE_CAPABLE_TYPES.has(u.type) ||
      Boolean(u.armyCorps?.divisions.some((d) => SIEGE_CAPABLE_TYPES.has(d.unitType)))
  );

  const nearbyDefenders = Object.values(state.units).filter(
    (u) =>
      u.factionId === city.factionId &&
      isCombatUnitLocal(u) &&
      u.type !== 'warship' &&
      hexDistance(u, city) <= 2
  );
  const idleGens = findIdleGeneralsAtCity(state, cityId);
  const wh = ensureCityWarehouse(city);
  const mobilizableSoldiers = Math.min(wh.soldiers, idleGens.length * 4000);
  const localDefenseStrength =
    nearbyDefenders.reduce((sum, u) => sum + u.strength, 0) + mobilizableSoldiers;
  const forceRatio = localDefenseStrength / Math.max(1, incomingThreatStrength);

  const defenderGeneralIds = new Set<string>(idleGens.map((g) => g.id));
  if (city.governorGeneralId) defenderGeneralIds.add(city.governorGeneralId);
  for (const d of nearbyDefenders) {
    if (d.generalId) defenderGeneralIds.add(d.generalId);
    if (d.armyCorps) {
      defenderGeneralIds.add(d.armyCorps.commanderId);
      if (d.armyCorps.strategistId) defenderGeneralIds.add(d.armyCorps.strategistId);
      for (const div of d.armyCorps.divisions) defenderGeneralIds.add(div.generalId);
    }
  }
  const hasFortifyTrait = Array.from(defenderGeneralIds).some((gid) => {
    const g = state.generals[gid];
    return g && (g.traits.includes('築城') || g.traits.includes('鐵壁'));
  });
  const isCavalryCulture = city.culture === 'mongol' || city.culture === 'islamic';

  let siegeScore = 1.0 + city.scale * 0.12 + city.defense / 200;
  const siegeReasons: string[] = [`城防規模 Lv.${city.scale}/防${city.defense}`];
  if (!enemyHasSiege) {
    siegeScore += 0.2;
    siegeReasons.push('敵無攻城械');
  }
  if (hasFortifyTrait) {
    siegeScore += 0.15;
    siegeReasons.push('有築城／鐵壁名將');
  }
  if (forceRatio < 1.15) {
    siegeScore += 0.15;
    siegeReasons.push('兵力處相當或劣勢');
  }

  let fieldScore = 1.0;
  const fieldReasons: string[] = [];
  if (incomingThreatStrength < 1000 || forceRatio >= 2.5) {
    fieldScore += 1.2;
    fieldReasons.push(incomingThreatStrength < 1000 ? '敵為小股游騎' : '我軍擁壓倒性優勢');
  } else {
    if (forceRatio >= 1.5) {
      fieldScore += 0.3;
      fieldReasons.push('兵力優勢明顯');
    }
    if (isCavalryCulture && wh.horses >= 1500 && forceRatio >= 1.25) {
      fieldScore += 0.25;
      fieldReasons.push('騎兵文化利野戰');
    }
    if (enemyHasSiege && forceRatio >= 1.15) {
      fieldScore += 0.2;
      fieldReasons.push('宜出城先破砲陣');
    }
    if (forceRatio < 1.0) {
      fieldScore -= 0.25;
    }
    if ((city.scale >= 3 || city.defense >= 70) && incomingThreatStrength >= 2000) {
      fieldScore -= 0.15;
    }
  }

  const posture: 'hold_siege' | 'field_sortie' =
    siegeScore >= fieldScore ? 'hold_siege' : 'field_sortie';
  const reason =
    posture === 'hold_siege'
      ? `集中守城（${siegeReasons.join('、')}）`
      : `出城野戰（${fieldReasons.join('、') || '野戰較有利'}）`;

  return {
    posture,
    siegeScore: Math.round(siegeScore * 100) / 100,
    fieldScore: Math.round(fieldScore * 100) / 100,
    incomingThreatStrength,
    localDefenseStrength,
    forceRatio: Math.round(forceRatio * 100) / 100,
    enemyHasSiege,
    reason,
  };
}

interface MusterGarrisonOptions {
  allowExtraUnit?: boolean;
  idleOnly?: boolean;
  concentrateGarrison?: boolean;
  nameSuffix?: string;
  spawnToward?: { col: number; row: number };
}

/**
 * 內部共用：指派城內真實閒置將領（未限定 idleOnly 且無閒置時亦允許非帶隊太守）
 * 優先以城市倉庫兵力編組守軍／迎擊軍團；倉庫兵力不足時才退回舊版徵兵招募。
 * 絕不憑空生成無名民兵。
 */
function musterRealGarrison(
  state: GameState,
  cityId: string,
  opts?: MusterGarrisonOptions
): { state: GameState; unitId: string | null } {
  const city = state.cities[cityId];
  if (!city) return { state, unitId: null };
  if (!opts?.allowExtraUnit && findSiegeDefender(state, city) !== null) {
    return { state, unitId: null };
  }

  const idleGens = findIdleGeneralsAtCity(state, cityId).sort((a, b) => {
    const sa = getEffectiveGeneralStats(state, a);
    const sb = getEffectiveGeneralStats(state, b);
    return Math.max(sb.leadership, sb.combat) - Math.max(sa.leadership, sa.combat);
  });

  // 閒置將領優先；未限定 idleOnly 且完全無閒置將領時，允許在城且未帶隊／督造的太守親自督戰
  let candidates = idleGens;
  let tempState = state;
  if (!opts?.idleOnly && candidates.length === 0 && city.governorGeneralId) {
    const gov = state.generals[city.governorGeneralId];
    if (
      gov &&
      gov.status === 'active' &&
      gov.factionId === city.factionId &&
      gov.cityId === cityId &&
      !Object.values(state.units).some(
        (u) =>
          u.generalId === gov.id ||
          u.armyCorps?.commanderId === gov.id ||
          u.armyCorps?.strategistId === gov.id ||
          u.armyCorps?.divisions.some((d) => d.generalId === gov.id)
      )
    ) {
      tempState = {
        ...state,
        cities: {
          ...state.cities,
          [cityId]: { ...city, governorGeneralId: null },
        },
      };
      candidates = [gov];
    }
  }
  if (candidates.length === 0) return { state, unitId: null };

  const leader = candidates[0];
  const wh = ensureCityWarehouse(city);
  // 1. 優先動用城市倉庫常備兵編組軍團（不因現金一時短缺變空城，亦不硬寫單一文化兵種）
  if (wh.soldiers >= 1000) {
    const maxLead = getDivisionMaxSoldiers(tempState, leader.id, true);
    const cmdSoldiers = Math.min(maxLead, wh.soldiers, 5000);
    if (cmdSoldiers >= 1000) {
      const unitType = pickBestUnlockedWarehouseUnitType(state, city, wh, cmdSoldiers);
      let strategistId: string | null = null;
      const usedGenIds = new Set<string>([leader.id]);
      const divisions: Array<{
        slot: 'vanguard' | 'left';
        generalId: string;
        unitType: UnitType;
        soldiers: number;
      }> = [];
      const shouldAddSubDivs = Boolean(opts?.allowExtraUnit || opts?.concentrateGarrison);
      if (shouldAddSubDivs && candidates.length >= 2) {
        const cmdEq = calcDivisionEquipmentCost(unitType, cmdSoldiers);
        const remWh: CityWarehouse = {
          ...wh,
          soldiers: wh.soldiers - cmdSoldiers,
          horses: Math.max(0, wh.horses - cmdEq.horses),
          elephants: Math.max(0, wh.elephants - cmdEq.elephants),
          bows: Math.max(0, wh.bows - cmdEq.bows),
          siegeEngines: Math.max(0, wh.siegeEngines - cmdEq.siegeEngines),
        };
        if (opts?.concentrateGarrison && candidates.length >= 3) {
          const bestStrat = candidates
            .filter((g) => !usedGenIds.has(g.id))
            .sort(
              (a, b) =>
                getEffectiveGeneralStats(tempState, b).intellect -
                getEffectiveGeneralStats(tempState, a).intellect
            )[0];
          if (bestStrat && getEffectiveGeneralStats(tempState, bestStrat).intellect >= 65) {
            strategistId = bestStrat.id;
            usedGenIds.add(bestStrat.id);
          }
        }
        const slots: Array<'vanguard' | 'left'> = opts?.concentrateGarrison
          ? ['vanguard', 'left']
          : ['vanguard'];
        for (const slot of slots) {
          if (remWh.soldiers < 1000) break;
          const subGen = candidates.find((g) => !usedGenIds.has(g.id));
          if (!subGen) break;
          const subSoldiers = Math.min(
            getDivisionMaxSoldiers(tempState, subGen.id, false),
            remWh.soldiers,
            4000
          );
          if (subSoldiers < 1000) break;
          const subType = pickBestUnlockedWarehouseUnitType(state, city, remWh, subSoldiers);
          const subEq = calcDivisionEquipmentCost(subType, subSoldiers);
          remWh.soldiers -= subSoldiers;
          remWh.horses = Math.max(0, remWh.horses - subEq.horses);
          remWh.elephants = Math.max(0, remWh.elephants - subEq.elephants);
          remWh.bows = Math.max(0, remWh.bows - subEq.bows);
          remWh.siegeEngines = Math.max(0, remWh.siegeEngines - subEq.siegeEngines);
          usedGenIds.add(subGen.id);
          divisions.push({
            slot,
            generalId: subGen.id,
            unitType: subType,
            soldiers: subSoldiers,
          });
        }
      }
      const formed = formArmyCorps(tempState, {
        cityId,
        name: `${city.name}${opts?.nameSuffix ?? '守城軍'}`,
        commander: {
          generalId: leader.id,
          unitType,
          soldiers: cmdSoldiers,
        },
        strategistId,
        divisions,
        freeGarrisonCost: true,
      });
      if (formed.ok && formed.unitId) {
        let nextState = formed.state;
        const unitId = formed.unitId;
        if (opts?.spawnToward) {
          const spawned = nextState.units[unitId];
          const cityOccupied = Object.values(nextState.units).some(
            (u) =>
              u.id !== unitId &&
              u.col === city.col &&
              u.row === city.row &&
              isCombatUnitLocal(u)
          );
          if (spawned && cityOccupied) {
            const openAdj = getNeighbors(city.col, city.row, nextState.mapCols, nextState.mapRows)
              .filter((n) => {
                const t = nextState.tiles[hexKey(n.col, n.row)];
                if (!t || !TERRAINS[t.terrain].passable || t.terrain === 'ocean') return false;
                return !Object.values(nextState.units).some(
                  (u) => u.id !== unitId && u.col === n.col && u.row === n.row
                );
              })
              .sort(
                (a, b) =>
                  hexDistance(a, opts.spawnToward!) - hexDistance(b, opts.spawnToward!)
              )[0];
            if (openAdj) {
              nextState = {
                ...nextState,
                units: {
                  ...nextState.units,
                  [unitId]: { ...spawned, col: openAdj.col, row: openAdj.row },
                },
              };
            }
          }
        }
        return { state: nextState, unitId };
      }
    }
  }

  // 2. 倉庫兵力不足時退回舊版徵兵招募（統一傳 tempState 讓親自出戰的太守通過 validateExecutor）
  const unitType = pickBestGarrisonUnitType(tempState, cityId, leader.id);
  if (!unitType) return { state, unitId: null };
  const beforeIds = new Set(Object.keys(tempState.units));
  const rec = recruitUnit(tempState, cityId, unitType, leader.id);
  if (!rec.ok) return { state, unitId: null };
  const newUnitId = Object.keys(rec.state.units).find((id) => !beforeIds.has(id)) ?? null;
  return { state: rec.state, unitId: newUnitId };
}

/**
 * 當非己方武裝部隊靠近無守軍都市時，AI 嘗試指派城內閒置武將徵兵守城。
 * 不臨時組織城防民兵：若城內完全無閒置武將或資源／兵力不足，則不徵兵（維持空城）。
 */
export function tryRecruitThreatenedGarrison(
  state: GameState,
  cityId: string,
  opts?: { concentrateGarrison?: boolean }
): { state: GameState; unitId: string | null } {
  const city = state.cities[cityId];
  if (!city) return { state, unitId: null };
  if (findSiegeDefender(state, city) !== null) return { state, unitId: null };
  if (!hasApproachingThreat(state, city)) return { state, unitId: null };
  return musterRealGarrison(state, cityId, {
    concentrateGarrison: opts?.concentrateGarrison,
  });
}

/**
 * 玩家或敵軍正式進攻看似無守軍的敵城時，即時檢查城內是否仍有真實武將與可用倉庫兵力／資源迎戰。
 * 若城內完全無可用將領或兵力不足，維持空城直接佔領（絕不憑空生民兵）。
 */
export function musterCityDefendersOnAttack(
  state: GameState,
  cityId: string
): { state: GameState; unitId: string | null } {
  const city = state.cities[cityId];
  if (!city) return { state, unitId: null };
  const existing = findSiegeDefender(state, city);
  if (existing) return { state, unitId: existing.id };
  return musterRealGarrison(state, cityId);
}

/**
 * 執行單一委任城市的 AI 治理（僅限該城及其歸屬工作隊／商隊，不碰其他城市或作戰部隊）。
 */
function runDelegatedCityAi(state: GameState, cityId: string): GameState {
  let working = state;
  const city = working.cities[cityId];
  if (!city || city.factionId !== working.playerFactionId || !city.delegated) {
    return working;
  }
  const faction = working.factions[city.factionId];
  if (!faction) return working;

  // 0. 威脅警戒：若有非己方武裝部隊靠近且城無守軍，優先徵兵守城
  working = tryRecruitThreatenedGarrison(working, cityId).state;

  // 1. 民忠與稅率管理（M7：絕不於低民忠維持高稅）
  if (city.loyalty < 65 && city.taxRate !== 'low') {
    const res = setCityTaxRate(working, cityId, 'low');
    if (res.ok) working = res.state;
  } else if (city.loyalty < 75 && city.taxRate === 'high') {
    const res = setCityTaxRate(working, cityId, 'normal');
    if (res.ok) working = res.state;
  } else if (city.loyalty >= 85 && city.taxRate === 'low') {
    const res = setCityTaxRate(working, cityId, 'normal');
    if (res.ok) working = res.state;
  }

  // 2. 都市腹地督建／修繕城防（Sprint 3 新制）
  const curCityForBuild = working.cities[cityId];
  if (
    curCityForBuild &&
    !curCityForBuild.constructionJob &&
    (working.factions[faction.id]?.gold ?? 0) >= 260
  ) {
    const target = pickAiConstructionTarget(working, curCityForBuild);
    if (target) {
      const gov = curCityForBuild.governorGeneralId
        ? working.generals[curCityForBuild.governorGeneralId]
        : undefined;
      const govUsable =
        gov &&
        gov.status === 'active' &&
        gov.factionId === faction.id &&
        gov.cityId === cityId &&
        curCityForBuild.researchJob?.generalId !== gov.id;
      const idleGens = findIdleGeneralsAtCity(working, cityId).sort(
        (a, b) =>
          getEffectiveGeneralStats(working, b).politics -
          getEffectiveGeneralStats(working, a).politics
      );
      const executor = govUsable ? gov : idleGens[0];
      if (executor) {
        const res = startCityConstruction(working, cityId, target, executor.id);
        if (res.ok) working = res.state;
      }
    }
  }

  // 2b. 學堂興學研鑽（有學堂且有閒置高智武將時）
  const curCityForRes = working.cities[cityId];
  if (
    curCityForRes &&
    !curCityForRes.researchJob &&
    (working.factions[faction.id]?.gold ?? 0) >= 220 &&
    calculateCityPreview(working, cityId).nearbyAcademies >= 1
  ) {
    const idleInt = findIdleGeneralsAtCity(working, cityId).sort(
      (a, b) =>
        getEffectiveGeneralStats(working, b).intellect -
        getEffectiveGeneralStats(working, a).intellect
    )[0];
    if (idleInt) {
      const rRes = startCityResearch(working, cityId, idleInt.id);
      if (rRes.ok) working = rRes.state;
    }
  }

  // 3. 都市擴建（M7：檢查人口與費用需求，財力充裕且未達 Lv.5 時）
  const curCityForUpg = working.cities[cityId];
  if (curCityForUpg && curCityForUpg.scale < 5) {
    const upgReq = getCityUpgradeRequirement(curCityForUpg);
    if (
      upgReq &&
      curCityForUpg.population >= upgReq.requiredPop &&
      (working.factions[faction.id]?.gold ?? 0) >= Math.max(800, upgReq.goldCost)
    ) {
      const upg = upgradeCityScale(working, cityId);
      if (upg.ok) working = upg.state;
    }
  }

  // 4. 該城專屬工作隊與周邊建設（範圍限距該城 3 格內，不覆寫手動道路規劃）
  const cityWorkers = Object.values(working.units).filter(
    (u) => u.factionId === faction.id && u.type === 'worker' && u.homeCityId === cityId
  );
  if (cityWorkers.length === 0 && (working.factions[faction.id]?.gold ?? 0) >= 260) {
    const aiLeader = findIdleGeneralsAtCity(working, cityId).sort(
      (a, b) =>
        getEffectiveGeneralStats(working, b).politics -
        getEffectiveGeneralStats(working, a).politics
    )[0];
    if (aiLeader) {
      const rec = recruitUnit(working, cityId, 'worker', aiLeader.id);
      if (rec.ok) working = rec.state;
    }
  }

  const currentWorkers = Object.values(working.units).filter(
    (u) =>
      u.factionId === faction.id &&
      u.type === 'worker' &&
      u.homeCityId === cityId &&
      !u.roadPlan
  );
  for (const worker of currentWorkers) {
    const fCur = working.factions[faction.id];
    if (!fCur || fCur.gold < 500 || fCur.food < 300) break;
    const cRef = working.cities[cityId];
    if (!cRef) break;
    // 4a. 跨海築城：工作隊配船渡海、在島上築新城（本回合有動作即跳過鋪路）。
    const beforeWorker = working.units[worker.id];
    working = aiWorkerOverseasFoundingStep(working, faction.id, worker.id);
    const afterWorker = working.units[worker.id];
    if (
      !afterWorker ||
      afterWorker.col !== beforeWorker?.col ||
      afterWorker.row !== beforeWorker?.row
    ) {
      continue;
    }
    const needsCityRoad = findRoadConnectedCities(working, cRef).length < 2;
    const curTile = working.tiles[hexKey(worker.col, worker.row)];
    const curTileValuable = Boolean(
      curTile &&
        !curTile.cityId &&
        !curTile.hasRoad &&
        (curTile.resourceSpecialtyId ||
          (needsCityRoad && hexDistance(curTile, cRef) <= 3))
    );
    if (curTileValuable) {
      if (canPerformBuildAction(working, worker.id, 'road').allowed) {
        working = buildImprovement(working, worker.id, 'road').state;
        continue;
      }
    }

    const reachable = getReachableHexes(working, worker);
    const candidates = Array.from(reachable.keys())
      .map((k) => ({ key: k, tile: working.tiles[k] }))
      .filter(
        (item) =>
          item.tile &&
          !item.tile.cityId &&
          !item.tile.hasRoad &&
          hexDistance(item.tile, cRef) <= 3 &&
          (!item.tile.ownerFactionId || item.tile.ownerFactionId === faction.id) &&
          (Boolean(item.tile.resourceSpecialtyId) || needsCityRoad)
      );
    // 優先連通尚未鋪路的野外特產格，已連通後不再無限鋪路
    candidates.sort((a, b) => {
      const sa = a.tile.resourceSpecialtyId ? 0 : 1;
      const sb = b.tile.resourceSpecialtyId ? 0 : 1;
      if (sa !== sb) return sa - sb;
      return hexDistance(a.tile, cRef) - hexDistance(b.tile, cRef);
    });
    if (candidates.length > 0) {
      const pick = candidates[0];
      const moved = moveUnitInternal(working, worker.id, pick.tile.col, pick.tile.row);
      if (moved.ok) {
        working = moved.state;
        const afterWorker = working.units[worker.id];
        if (afterWorker && canPerformBuildAction(working, afterWorker.id, 'road').allowed) {
          working = buildImprovement(working, afterWorker.id, 'road').state;
        }
      }
    }
  }

  // 5. 該城商隊派遣（若此城目前尚無出發商隊）
  const cityCaravans = Object.values(working.caravans).filter(
    (c) => c.factionId === faction.id && c.homeCityId === cityId
  );
  const cForTrade = working.cities[cityId];
  if (
    cForTrade &&
    cityCaravans.length === 0 &&
    (working.factions[faction.id]?.gold ?? 0) >= 450 &&
    (working.factions[faction.id]?.food ?? 0) >= 200
  ) {
    const allMyCaravans = Object.values(working.caravans).filter(
      (c) => c.factionId === faction.id
    );
    const foreignTargets = Object.values(working.cities).filter(
      (c) =>
        c.factionId !== faction.id &&
        c.culture !== faction.culture &&
        !allMyCaravans.some((ac) => ac.targetCityId === c.id)
    );
    if (foreignTargets.length > 0) {
      const target = foreignTargets[(working.turn + cForTrade.col) % foreignTargets.length];
      const disp = dispatchCaravan(working, cityId, target.id);
      if (disp.ok) working = disp.state;
    }
  }

  return working;
}

function runAiTurn(state: GameState): GameState {
  let working = state;

  for (const faction of Object.values(working.factions)) {
    if (faction.id === working.playerFactionId && !working.nationDelegated) continue;

    const myCities = Object.values(working.cities).filter((c) => c.factionId === faction.id);
    if (myCities.length === 0) continue;

    const atWar = Object.keys(working.factions).some(
      (oid) => oid !== faction.id && getRelation(working, faction.id, oid).status === 'war'
    );
    const foodThreshold = getAiFoodMinThreshold(working, faction.id);

    // 0. AI 低糧自動向自家最低價市集買糧救急（解 H9）
    {
      const curF = working.factions[faction.id];
      if (curF && curF.food < foodThreshold && curF.gold >= 600) {
        const buyCandidates = myCities
          .map((c) => {
            const st = ensureCityMarketStock(working, c.id);
            const info = getCityGrainPriceInfo(working, c.id);
            return { cityId: c.id, stock: st.food, price: info.buyPrice };
          })
          .filter((x) => x.stock >= 200)
          .sort((a, b) => a.price - b.price);
        if (buyCandidates.length > 0) {
          const best = buyCandidates[0];
          // M3：買到門檻 +1000（原 +500）；H2 分段計價下以分段總價試算可負擔量。
          const want = foodThreshold + 1000 - curF.food;
          let qty = Math.min(best.stock, Math.max(0, want));
          while (qty >= 100) {
            const est = estimateSegmentedFoodTrade(working, best.cityId, 'buy', qty);
            if (est.total <= curF.gold - 350) break;
            qty = Math.floor((qty * (curF.gold - 350)) / est.total);
          }
          if (qty >= 100) {
            const bought = tradeCityMarket(working, best.cityId, {
              action: 'buy',
              kind: 'food',
              quantity: qty,
            });
            if (bought.ok) working = bought.state;
          }
        }
      }
    }

    // 0a. AI 自動軍備補充：兵力、戰馬、弓弩、攻城器械按需求指派閒置武將補充（M13：四線皆守低糧煞車）
    for (const c of myCities) {
      const curCity = working.cities[c.id];
      if (!curCity) continue;
      const wh = ensureCityWarehouse(curCity);
      const threatened = hasApproachingThreat(working, curCity);
      const foodOkForMilitary = () =>
        threatened || working.factions[faction.id].food >= foodThreshold;
      if (
        !curCity.militaryDoneThisTurn?.conscript &&
        wh.soldiers < (threatened || atWar ? 8000 : 5000) &&
        working.factions[faction.id].gold >= 500 &&
        foodOkForMilitary()
      ) {
        const idle = findIdleGeneralsAtCity(working, c.id)[0];
        if (idle) {
          const con = executeMilitaryOrder(working, c.id, 'conscript', idle.id);
          if (con.ok) working = con.state;
        }
      }
      const c2 = working.cities[c.id];
      if (!c2) continue;
      const wh2 = ensureCityWarehouse(c2);
      const horseTarget = c2.culture === 'mongol' || c2.culture === 'islamic' ? 4000 : 2000;
      if (
        !c2.militaryDoneThisTurn?.horses &&
        wh2.horses < horseTarget &&
        working.factions[faction.id].gold >= 800 &&
        foodOkForMilitary()
      ) {
        const idle = findIdleGeneralsAtCity(working, c.id)[0];
        if (idle) {
          const hRes = executeMilitaryOrder(working, c.id, 'horses', idle.id);
          if (hRes.ok) working = hRes.state;
        }
      }
      const c3 = working.cities[c.id];
      if (!c3) continue;
      const wh3 = ensureCityWarehouse(c3);
      if (
        !c3.militaryJobs?.bows &&
        wh3.bows < 2000 &&
        working.factions[faction.id].gold >= 1200 &&
        foodOkForMilitary()
      ) {
        const idle = findIdleGeneralsAtCity(working, c.id)[0];
        if (idle) {
          const bRes = executeMilitaryOrder(working, c.id, 'bows', idle.id);
          if (bRes.ok) working = bRes.state;
        }
      }
      const c4 = working.cities[c.id];
      if (!c4) continue;
      const wh4 = ensureCityWarehouse(c4);
      if (
        !c4.militaryJobs?.siegeEngines &&
        c4.scale >= 2 &&
        wh4.siegeEngines < 12 &&
        working.factions[faction.id].gold >= 1500 &&
        foodOkForMilitary()
      ) {
        const idle = findIdleGeneralsAtCity(working, c.id)[0];
        if (idle) {
          const sRes = executeMilitaryOrder(working, c.id, 'siegeEngines', idle.id);
          if (sRes.ok) working = sRes.state;
        }
      }
    }

    // 0b. AI 智慧守城態勢判斷（集中兵力守城 vs 出城野戰迎擊）：
    //    - 依 evaluateCityDefensePosture 評估敵我兵力比、城池規模防禦、攻城器械與守將特技。
    //    - hold_siege：集中多部曲守城軍團，鎖定城內及鄰格所有友軍不出擊，避免無謂野戰消耗。
    //    - field_sortie：鎖定守城本陣，若附近兵力不足 2 隊且有閒置武將則另派迎擊軍團出城清剿。
    const garrisonHoldUnitIds = new Set<string>();
    const holdSiegeCities: City[] = [];
    for (const c of myCities) {
      const threat = findNearestApproachingThreat(working, c);
      if (!threat) continue;

      const evalPosture = evaluateCityDefensePosture(working, c.id);
      if (evalPosture.posture === 'hold_siege') {
        holdSiegeCities.push(c);
        const gar = tryRecruitThreatenedGarrison(working, c.id, { concentrateGarrison: true });
        if (gar.unitId) {
          working = gar.state;
          garrisonHoldUnitIds.add(gar.unitId);
        }
        const cityAfter = working.cities[c.id];
        if (!cityAfter) continue;
        const closeDefenders = Object.values(working.units).filter(
          (u) =>
            u.factionId === faction.id &&
            isCombatUnitLocal(u) &&
            u.type !== 'warship' &&
            hexDistance(u, cityAfter) <= 1
        );
        if (
          closeDefenders.length >= 1 &&
          closeDefenders.length < 2 &&
          ensureCityWarehouse(cityAfter).soldiers >= 2500 &&
          findIdleGeneralsAtCity(working, c.id).length >= 1
        ) {
          const reinf = musterRealGarrison(working, c.id, {
            allowExtraUnit: true,
            idleOnly: true,
            concentrateGarrison: true,
            nameSuffix: '守城援軍',
            spawnToward: { col: threat.col, row: threat.row },
          });
          if (reinf.unitId) {
            working = reinf.state;
            garrisonHoldUnitIds.add(reinf.unitId);
          }
        }
        for (const u of Object.values(working.units)) {
          if (
            u.factionId === faction.id &&
            isCombatUnitLocal(u) &&
            u.type !== 'warship' &&
            hexDistance(u, cityAfter) <= 1
          ) {
            garrisonHoldUnitIds.add(u.id);
          }
        }
        continue;
      }

      // field_sortie：保留原本守城本陣＋出城迎擊軍團邏輯
      const gar = tryRecruitThreatenedGarrison(working, c.id);
      if (gar.unitId) {
        working = gar.state;
        garrisonHoldUnitIds.add(gar.unitId);
      }

      const cityAfter = working.cities[c.id];
      if (!cityAfter) continue;
      const isAtWar = getRelation(working, faction.id, threat.factionId).status === 'war';
      const threatDist = hexDistance(threat, cityAfter);
      if (!isAtWar && threatDist > 6) continue;

      const existingDef = findSiegeDefender(working, cityAfter);
      if (!existingDef) continue;

      const nearbyMyCombatCount = Object.values(working.units).filter(
        (u) =>
          u.factionId === faction.id &&
          isCombatUnitLocal(u) &&
          u.type !== 'warship' &&
          hexDistance(u, cityAfter) <= AI_GARRISON_THREAT_RADIUS
      ).length;
      if (nearbyMyCombatCount < 2 && findIdleGeneralsAtCity(working, c.id).length > 0) {
        garrisonHoldUnitIds.add(existingDef.id);
        const sortie = musterRealGarrison(working, c.id, {
          allowExtraUnit: true,
          idleOnly: true,
          nameSuffix: '迎擊軍團',
          spawnToward: { col: threat.col, row: threat.row },
        });
        if (sortie.unitId) {
          working = sortie.state;
        }
      }
    }

    // 0c. M6：AI 主動組建正規軍團（一軍六部），用於攻伐與威懾邊境
    const myCombatCount = Object.values(working.units).filter(
      (u) => u.factionId === faction.id && isCombatUnitLocal(u) && u.type !== 'warship'
    ).length;
    const maxActiveArmies = atWar
      ? Math.min(Math.max(1, myCities.length) + 1, 3)
      : Math.min(Math.max(1, myCities.length), 2);
    const factionHash = Array.from(faction.id).reduce((s, ch) => s + ch.charCodeAt(0), 0);
    const peacetimeCadence =
      working.turn >= 6 &&
      (working.turn + factionHash) % 12 === 0 &&
      working.factions[faction.id].gold >= 2500;
    if (
      myCities.length > 0 &&
      myCombatCount < maxActiveArmies &&
      working.factions[faction.id].gold >= 1200 &&
      working.factions[faction.id].food >= 2000 &&
      (atWar || peacetimeCadence)
    ) {
      const candidates = myCities
        .map((c) => working.cities[c.id])
        .filter(
          (c): c is City =>
            Boolean(c) &&
            ensureCityWarehouse(c).soldiers >= 3000 &&
            findIdleGeneralsAtCity(working, c.id).length >= 2
        )
        .sort(
          (a, b) =>
            ensureCityWarehouse(b).soldiers - ensureCityWarehouse(a).soldiers
        );
      if (candidates.length > 0) {
        working = tryFormAiArmyCorps(working, faction.id, candidates[0].id);
      }
    }

    // 1. AI 文化典章解鎖 + 腹地建設／修繕城防 + 學堂興學研鑽
    if ((working.factions[faction.id]?.culturePoints ?? 0) >= 60) {
      working = tryAiUnlockCultureNode(working, faction.id);
    }
    if (myCities.length > 0 && working.factions[faction.id].gold >= 300) {
      const targetCity = working.cities[myCities[working.turn % myCities.length].id];
      if (targetCity && !targetCity.constructionJob) {
        const aiTarget = pickAiConstructionTarget(working, targetCity);
        if (aiTarget) {
          const governor = targetCity.governorGeneralId
            ? working.generals[targetCity.governorGeneralId]
            : undefined;
          const aiExecutor =
            governor &&
            governor.status === 'active' &&
            governor.factionId === faction.id &&
            governor.cityId === targetCity.id &&
            targetCity.researchJob?.generalId !== governor.id
              ? governor
              : findIdleGeneralsAtCity(working, targetCity.id)[0];
          if (aiExecutor) {
            const conRes = startCityConstruction(working, targetCity.id, aiTarget, aiExecutor.id);
            if (conRes.ok) working = conRes.state;
          }
        }
      }
      if (
        targetCity &&
        !working.cities[targetCity.id]?.researchJob &&
        working.factions[faction.id].gold >= 240 &&
        calculateCityPreview(working, targetCity.id).nearbyAcademies >= 1
      ) {
        const idleInt = findIdleGeneralsAtCity(working, targetCity.id).sort(
          (a, b) =>
            getEffectiveGeneralStats(working, b).intellect -
            getEffectiveGeneralStats(working, a).intellect
        )[0];
        if (idleInt) {
          const resJob = startCityResearch(working, targetCity.id, idleInt.id);
          if (resJob.ok) working = resJob.state;
        }
      }
    }

    // 2. AI dispatches up to 2 cross-culture caravans
    const aiCaravans = Object.values(working.caravans).filter(
      (c) => c.factionId === faction.id
    );
    if (
      aiCaravans.length < 2 &&
      myCities.length > 0 &&
      working.factions[faction.id].gold >= 450 &&
      working.factions[faction.id].food >= 200
    ) {
      const homeCity = myCities[working.turn % myCities.length];
      const foreignTargets = Object.values(working.cities).filter(
        (c) =>
          c.factionId !== faction.id &&
          c.culture !== faction.culture &&
          !aiCaravans.some((ac) => ac.targetCityId === c.id)
      );
      if (foreignTargets.length > 0) {
        const target = foreignTargets[(working.turn + homeCity.col) % foreignTargets.length];
        const disp = dispatchCaravan(working, homeCity.id, target.id);
        if (disp.ok) working = disp.state;
      }
    }

    // 3. Ensure AI has at least 1 worker — same executor rule as the player:
    //    only recruit a worker when an idle general is stationed in the city.
    const myWorkers = Object.values(working.units).filter(
      (u) => u.factionId === faction.id && u.type === 'worker'
    );
    if (myWorkers.length === 0 && myCities.length > 0 && working.factions[faction.id].gold >= 260) {
      const aiLeader = findIdleGeneralsAtCity(working, myCities[0].id)[0];
      if (aiLeader) {
        const rec = recruitUnit(working, myCities[0].id, 'worker', aiLeader.id);
        if (rec.ok) working = rec.state;
      }
    }

    // 4. AI work corps pave roads selectively (wild specialties & under-linked cities only)
    const currentWorkers = Object.values(working.units).filter(
      (u) => u.factionId === faction.id && u.type === 'worker'
    );
    const underLinkedCities = myCities.filter(
      (c) => findRoadConnectedCities(working, c).length < 2
    );
    for (const worker of currentWorkers) {
      const fCur = working.factions[faction.id];
      if (!fCur || fCur.gold < 500 || fCur.food < 300) break;
      // 4a. 跨海築城：工作隊配船渡海、在島上築新城（本回合有動作即跳過鋪路）。
      const beforeWorker = working.units[worker.id];
      working = aiWorkerOverseasFoundingStep(working, faction.id, worker.id);
      const afterWorker = working.units[worker.id];
      if (
        !afterWorker ||
        afterWorker.col !== beforeWorker?.col ||
        afterWorker.row !== beforeWorker?.row
      ) {
        continue;
      }
      const curTile = working.tiles[hexKey(worker.col, worker.row)];
      const nearUnderLinked = underLinkedCities.some((c) => hexDistance(worker, c) <= 3);
      if (
        curTile &&
        !curTile.cityId &&
        !curTile.hasRoad &&
        (Boolean(curTile.resourceSpecialtyId) || nearUnderLinked)
      ) {
        if (canPerformBuildAction(working, worker.id, 'road').allowed) {
          working = buildImprovement(working, worker.id, 'road').state;
          continue;
        }
      }

      const reachable = getReachableHexes(working, worker);
      const candidates = Array.from(reachable.keys())
        .map((k) => ({ key: k, tile: working.tiles[k] }))
        .filter(
          (item) =>
            item.tile &&
            !item.tile.cityId &&
            !item.tile.hasRoad &&
            (!item.tile.ownerFactionId || item.tile.ownerFactionId === faction.id) &&
            (Boolean(item.tile.resourceSpecialtyId) ||
              underLinkedCities.some((c) => hexDistance(item.tile, c) <= 3))
        );
      candidates.sort((a, b) => {
        const sa = a.tile.resourceSpecialtyId ? 0 : 1;
        const sb = b.tile.resourceSpecialtyId ? 0 : 1;
        if (sa !== sb) return sa - sb;
        return 0;
      });

      if (candidates.length > 0) {
        const pick = candidates[0];
        const moved = moveUnitInternal(working, worker.id, pick.tile.col, pick.tile.row);
        if (moved.ok) {
          working = moved.state;
          const afterWorker = working.units[worker.id];
          if (afterWorker && canPerformBuildAction(working, afterWorker.id, 'road').allowed) {
            working = buildImprovement(working, afterWorker.id, 'road').state;
          }
        }
      }
    }

    // 5. （Phase 3B-21 已移除）AI 不再為無將戰鬥部隊指派帶隊武將：
    //    無將部隊於季末統一解散，AI 的部隊一律於招募時即配武將，
    //    不再產生無將部隊；部隊因武將死亡解散後，AI 下季按既有規則重新招募。

    // 6. AI 戰鬥部隊行軍與遭遇（Phase 3B-19）：每支戰鬥部隊（戰船除外，
    //    戰船不走陸路行軍）在 AP 耗盡前朝最近敵方目標（敵軍或敵城）行軍；
    //    鄰接敵軍時記一場待處理遭遇戰（pendingBattle），鄰接敵城時攻城
    //    （有守軍記遭遇戰、空城直接佔領並移入城格）。每季最多一場待處理
    //    遭遇戰：僅在即將寫入新 pendingBattle 前才停下，不再凍結全圖其餘勢力行軍。
    const aiCombatUnits = Object.values(working.units).filter(
      (u) => u.factionId === faction.id && isCombatUnitLocal(u) && u.type !== 'warship'
    );
    for (const unit of aiCombatUnits) {
      if (garrisonHoldUnitIds.has(unit.id)) continue;

      // 若附近（2–5 格）有採取 hold_siege 態勢且守軍未滿 3 隊的友城，優先回防集中兵力守城。
      const initialCur = working.units[unit.id];
      if (initialCur && initialCur.ap > 0 && holdSiegeCities.length > 0) {
        const alreadyGuardingCity = Object.values(working.cities).some(
          (c) =>
            c.factionId === faction.id &&
            hexDistance(initialCur, c) <= 1 &&
            hasApproachingThreat(working, c)
        );
        if (!alreadyGuardingCity) {
          const rallyCity = holdSiegeCities
            .map((c) => working.cities[c.id])
            .filter((c): c is City => {
              if (!c) return false;
              const d = hexDistance(initialCur, c);
              if (d < 2 || d > 5) return false;
              const defenderCount = Object.values(working.units).filter(
                (u) =>
                  u.factionId === faction.id &&
                  isCombatUnitLocal(u) &&
                  u.type !== 'warship' &&
                  hexDistance(u, c) <= 1
              ).length;
              return defenderCount < 3;
            })
            .sort((a, b) => hexDistance(initialCur, a) - hexDistance(initialCur, b))[0];
          if (rallyCity) {
            let rg = 0;
            while (rg++ < 12) {
              const rCur = working.units[unit.id];
              if (!rCur || rCur.ap <= 0 || hexDistance(rCur, rallyCity) <= 1) break;
              const step = pickStepToward(working, rCur, rallyCity);
              if (!step) break;
              const mv = moveUnitInternal(working, rCur.id, step.col, step.row);
              if (!mv.ok) break;
              working = mv.state;
            }
            const afterRally = working.units[unit.id];
            if (afterRally && hexDistance(afterRally, rallyCity) <= 1) {
              garrisonHoldUnitIds.add(afterRally.id);
              continue;
            }
          }
        }
      }

      let guard = 0;
      while (guard++ < 24) {
        const cur = working.units[unit.id];
        if (!cur || cur.ap <= 0) break;
        const target = findNearestEnemyTarget(working, cur);
        if (!target) break;
        // 駐守在受威脅的自家城格正上方且無其他友軍駐守城格時，絕不棄城門追擊。
        const standingOwnCity = Object.values(working.cities).find(
          (c) => c.factionId === faction.id && cur.col === c.col && cur.row === c.row
        );
        if (standingOwnCity && hasApproachingThreat(working, standingOwnCity)) {
          const otherOnGate = Object.values(working.units).some(
            (u) =>
              u.id !== cur.id &&
              u.factionId === faction.id &&
              isCombatUnitLocal(u) &&
              u.col === standingOwnCity.col &&
              u.row === standingOwnCity.row
          );
          if (!otherOnGate) break;
        }
        // 單獨駐守城格或鄰接 1 格的守軍在威脅警戒內不離城追擊遠處敵軍，以免放空城門。
        const onOwnCity = Object.values(working.cities).find(
          (c) => c.factionId === faction.id && hexDistance(cur, c) <= 1
        );
        if (onOwnCity && hasApproachingThreat(working, onOwnCity)) {
          const otherDefenders = Object.values(working.units).some(
            (u) =>
              u.id !== cur.id &&
              u.factionId === faction.id &&
              isCombatUnitLocal(u) &&
              hexDistance(u, onOwnCity) <= 1
          );
          const targetPos = target.kind === 'unit' ? target.unit : target.city;
          if (!otherDefenders && hexDistance(cur, targetPos) > 1) {
            break;
          }
        }
        if (target.kind === 'unit') {
          if (hexDistance(cur, target.unit) <= 1) {
            if (working.pendingBattle) break;
            // Phase 3C-1：攻擊中立對象即自動正式宣戰（同盟／停戰／附庸
            // 對象已被 findNearestEnemyTarget 跳過，不會走到這裡）。
            const decl = applyAttackDeclaration(working, faction.id, target.unit.factionId);
            working = decl.state;
            const defendedCity = Object.values(working.cities).find(
              (c) =>
                c.factionId === target.unit.factionId &&
                ((target.unit.col === c.col && target.unit.row === c.row) ||
                  (hexDistance(target.unit, c) <= 1 && hexDistance(cur, c) <= 1))
            );
            const seed = deriveBattleSeed(working, cur.id);
            const ambush = getAmbushForEncounter(working, cur.id, target.unit.id, seed);
            working = {
              ...working,
              pendingBattle: {
                attackerUnitId: cur.id,
                targetUnitId: target.unit.id,
                targetCityId: defendedCity?.id ?? null,
                seed,
                ambush: ambush.ambushed,
              },
            };
            break;
          }
        } else if (hexDistance(cur, target.city) <= 1) {
          const defender = findSiegeDefender(working, target.city);
          if (!defender) {
            // 空城：直接佔領並移入城格，不開戰。佔領中立勢力的空城同樣
            // 是戰爭行為，先自動正式宣戰（Phase 3C-1）。
            const decl = applyAttackDeclaration(working, faction.id, target.city.factionId);
            working = decl.state;
            const cap = captureCity(working, target.city.id, faction.id);
            if (!cap.ok) break;
            working = cap.state;
            const moved = occupyCapturedCity(working, cur.id, target.city.id);
            if (moved.ok) working = moved.state;
            break;
          }
          if (working.pendingBattle) break;
          const seed = deriveBattleSeed(working, cur.id);
          const ambush = getAmbushForEncounter(working, cur.id, defender.id, seed);
          // Phase 3C-1：攻城同樣先結算自動宣戰（中立對象）。
          const decl = applyAttackDeclaration(working, faction.id, target.city.factionId);
          working = decl.state;
          working = {
            ...working,
            pendingBattle: {
              attackerUnitId: cur.id,
              targetUnitId: defender.id,
              targetCityId: target.city.id,
              seed,
              ambush: ambush.ambushed,
            },
          };
          break;
        }
        const step = pickStepToward(
          working,
          cur,
          target.kind === 'unit' ? target.unit : target.city
        );
        if (!step) break;
        const moved = moveUnitInternal(working, cur.id, step.col, step.row);
        if (!moved.ok) break;
        working = moved.state;
      }
    }
  }

  // 單一城市委任：非全國委任時，僅對標記 delegated 的我方城市執行 AI 治理。
  if (!working.nationDelegated) {
    const delegatedCityIds = Object.values(working.cities)
      .filter((c) => c.factionId === working.playerFactionId && c.delegated)
      .map((c) => c.id)
      .sort();
    for (const cid of delegatedCityIds) {
      working = runDelegatedCityAi(working, cid);
    }
  }

  return working;
}

function moveUnitInternal(
  state: GameState,
  unitId: string,
  targetCol: number,
  targetRow: number
): ActionResult {
  const unit = state.units[unitId];
  if (!unit) return { state, ok: false };
  const targetKey = hexKey(targetCol, targetRow);
  const reachable = getReachableHexes(state, unit);
  const node = reachable.get(targetKey);
  if (!node) return { state, ok: false };

  const newTiles = { ...state.tiles };
  const tile = newTiles[targetKey];
  if (tile && tile.ownerFactionId === null && TERRAINS[tile.terrain].passable) {
    newTiles[targetKey] = { ...tile, ownerFactionId: unit.factionId };
  }

  return {
    ok: true,
    state: {
      ...state,
      tiles: newTiles,
      units: {
        ...state.units,
        [unit.id]: {
          ...unit,
          col: targetCol,
          row: targetRow,
          ap: Math.max(0, Math.round((unit.ap - node.cost) * 100) / 100),
        },
      },
    },
  };
}

// --- Phase 3A: Lifespan, Father-Son Coming-of-Age, Talent Discovery & Recruitment ---

export const TALENT_DISCOVERY_COST = 150;
export const WANDERING_RECRUIT_COST = 80;

const TALENT_TRAIT_POOLS: Record<TalentFocus, string[]> = {
  domestic: ['名相', '善賈', '學者', '築城', '開拓', '外交', '博聞'],
  military: ['突擊', '奔襲', '神射', '鐵壁', '攻城', '無雙', '武士道', '水戰', '沙行', '寒戰'],
  balanced: ['名相', '善賈', '學者', '外交', '突擊', '奔襲', '鐵壁', '攻城'],
};

function seededRandom(seed: number): () => number {
  let s = Math.abs(Math.floor(seed)) || 123456789;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function mulberry32Seed(seed: number): () => number {
  let a = (seed >>> 0) || 123456789;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randRange(rng: () => number, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

export function generateTalentPreview(
  regionTag: RegionTag,
  gender: GeneralGender,
  seed = Date.now()
): { suggestedName: string; suggestedPortraitUrl: string } {
  const rng = seededRandom(seed);
  const pool = NAME_POOLS[regionTag]?.[gender] ?? NAME_POOLS.chinese[gender];
  const suggestedName = pool[Math.floor(rng() * pool.length)] ?? '新秀';

  const matchingPortraits = CUSTOM_PORTRAITS.filter(
    (p) => p.region === regionTag && p.gender === gender
  );
  const genderFallback = CUSTOM_PORTRAITS.filter((p) => p.gender === gender);
  const portraitPool = matchingPortraits.length > 0 ? matchingPortraits : genderFallback;
  const suggestedPortraitUrl =
    portraitPool[Math.floor(rng() * portraitPool.length)]?.url ?? CUSTOM_PORTRAITS[0].url;

  return { suggestedName, suggestedPortraitUrl };
}

function gradeFromStat(stat: number): AptitudeGrade {
  if (stat >= 88) return 'S';
  if (stat >= 74) return 'A';
  if (stat >= 58) return 'B';
  return 'C';
}

export interface DiscoverGeneralParams {
  cityId: string;
  focus: TalentFocus;
  gender: GeneralGender;
  name?: string;
  portraitUrl?: string;
  seed?: number;
}

function buildDiscoveredTalentGeneral(
  state: GameState,
  factionId: string,
  cityId: string,
  focus: TalentFocus,
  gender: GeneralGender,
  seed: number,
  customName?: string,
  customPortrait?: string
): General {
  const faction = state.factions[factionId]!;
  const rng = seededRandom(seed);
  const regionTag: RegionTag = faction.regionTag ?? 'chinese';
  const preview = generateTalentPreview(regionTag, gender, seed);
  const finalName = customName?.trim() || preview.suggestedName;
  const finalPortrait = customPortrait || preview.suggestedPortraitUrl;

  let leadership = 65;
  let combat = 65;
  let intellect = 65;
  let politics = 65;
  const traits: string[] = [];

  if (focus === 'domestic') {
    leadership = randRange(rng, 42, 68);
    combat = randRange(rng, 35, 62);
    intellect = randRange(rng, 70, 92);
    politics = randRange(rng, 74, 94);
    const pool = TALENT_TRAIT_POOLS.domestic;
    traits.push(pool[Math.floor(rng() * pool.length)]);
  } else if (focus === 'military') {
    leadership = randRange(rng, 74, 94);
    combat = randRange(rng, 76, 95);
    intellect = randRange(rng, 42, 70);
    politics = randRange(rng, 35, 62);
    const pool = TALENT_TRAIT_POOLS.military;
    traits.push(pool[Math.floor(rng() * pool.length)]);
  } else {
    const isProdigy = rng() < 0.1;
    const min = isProdigy ? 85 : 65;
    const max = isProdigy ? 96 : 86;
    leadership = randRange(rng, min, max);
    combat = randRange(rng, min, max);
    intellect = randRange(rng, min, max);
    politics = randRange(rng, min, max);
    const milPick = TALENT_TRAIT_POOLS.military[Math.floor(rng() * TALENT_TRAIT_POOLS.military.length)];
    const domPick = TALENT_TRAIT_POOLS.domestic[Math.floor(rng() * TALENT_TRAIT_POOLS.domestic.length)];
    traits.push(milPick, domPick);
  }

  const aptitudes: UnitAptitudes = {
    cavalry: gradeFromStat(Math.round((leadership + combat) / 2)),
    archery: gradeFromStat(Math.round((combat + intellect) / 2)),
    infantry: gradeFromStat(leadership),
    siege: gradeFromStat(intellect),
    naval: gradeFromStat(Math.round((leadership + politics) / 2) - 8),
  };

  return {
    id: `talent_${factionId}_${state.year}_${entitySeq++}`,
    name: finalName,
    factionId,
    cityId,
    homeCityId: cityId,
    regionTag,
    gender,
    birthYear: state.year - 18,
    deathYear: state.year + 42,
    role: focus === 'domestic' ? 'minister' : 'general',
    status: 'active',
    leadership,
    combat,
    intellect,
    politics,
    loyalty: 95,
    isRuler: false,
    title:
      focus === 'domestic'
        ? '舉賢能臣'
        : focus === 'military'
          ? '新銳猛將'
          : '全才奇才',
    aptitudes,
    traits,
    traitNote: `年度舉賢發掘（${traits.join('・')}）`,
    portraitUrl: finalPortrait,
    treasureIds: [],
  };
}

export function discoverNewGeneral(
  state: GameState,
  params: DiscoverGeneralParams
): ActionResult & { general?: General } {
  if (state.lastTalentDiscoveryYear >= state.year) {
    return { state, ok: false, error: '本年度已執行過舉賢，請待明年春季重置。' };
  }
  const city = state.cities[params.cityId];
  if (!city || city.factionId !== state.playerFactionId) {
    return { state, ok: false, error: '請選擇我方所屬都市進行舉賢。' };
  }
  const faction = state.factions[state.playerFactionId];
  if (!faction) return { state, ok: false, error: '找不到玩家勢力。' };
  if (faction.gold < TALENT_DISCOVERY_COST) {
    return { state, ok: false, error: `資金不足（需 金${TALENT_DISCOVERY_COST}）。` };
  }

  const newGeneral = buildDiscoveredTalentGeneral(
    state,
    faction.id,
    city.id,
    params.focus,
    params.gender,
    params.seed ?? Date.now() + state.turn * 997,
    params.name,
    params.portraitUrl
  );

  const focusLabel =
    params.focus === 'domestic' ? '內政專長' : params.focus === 'military' ? '武力打仗' : '能力平衡';

  return {
    ok: true,
    general: newGeneral,
    state: {
      ...state,
      lastTalentDiscoveryYear: state.year,
      factions: {
        ...state.factions,
        [faction.id]: {
          ...faction,
          gold: faction.gold - TALENT_DISCOVERY_COST,
        },
      },
      generals: {
        ...state.generals,
        [newGeneral.id]: newGeneral,
      },
      logs: appendLog(
        state.logs,
        createLog(
          state.year,
          state.season,
          `年度舉賢！${faction.name}於「${city.name}」發掘並培養「${newGeneral.name}」（${focusLabel}：統${newGeneral.leadership}/武${newGeneral.combat}/智${newGeneral.intellect}/政${newGeneral.politics}）。`,
          'milestone'
        )
      ),
    },
  };
}

/**
 * Phase W0：AI 年度舉賢（每年 1 月上旬跨年時執行，每 AI 勢力每年最多 1 次）。
 * 僅在存活、國庫 >= 150 金且現役武將 < 25 或 < 城數×4 時執行，避免後期武將爆炸。
 */
export function runAiAnnualTalentDiscovery(
  state: GameState,
  seedOffset = 0
): GameState {
  const aiYears = { ...(state.aiLastTalentDiscoveryYear ?? {}) };
  let nextFactions = { ...state.factions };
  let nextGenerals = { ...state.generals };
  let nextLogs = state.logs;
  let changed = false;

  for (const faction of Object.values(state.factions)) {
    if (faction.id === state.playerFactionId) continue;
    if ((aiYears[faction.id] ?? 0) >= state.year) continue;
    if (faction.gold < TALENT_DISCOVERY_COST) continue;
    const ownedCities = Object.values(state.cities).filter((c) => c.factionId === faction.id);
    if (ownedCities.length === 0) continue;
    const activeGenerals = Object.values(nextGenerals).filter(
      (g) => g.factionId === faction.id && g.status === 'active'
    );
    if (activeGenerals.length >= 25 && activeGenerals.length >= ownedCities.length * 4) continue;

    const targetCity = ownedCities[0];
    const seed =
      Math.abs(
        state.year * 7919 +
          seedOffset * 131 +
          faction.id.split('').reduce((acc, ch) => acc + ch.charCodeAt(0) * 31, 0)
      ) + 17;
    const rng = seededRandom(seed);
    const focusRoll = rng();
    const focus: TalentFocus =
      focusRoll < 0.45 ? 'military' : focusRoll < 0.78 ? 'domestic' : 'balanced';
    const gender: GeneralGender = rng() < 0.15 ? 'female' : 'male';
    const newGen = buildDiscoveredTalentGeneral(
      { ...state, factions: nextFactions, generals: nextGenerals },
      faction.id,
      targetCity.id,
      focus,
      gender,
      seed + 97
    );

    nextFactions = {
      ...nextFactions,
      [faction.id]: {
        ...nextFactions[faction.id],
        gold: nextFactions[faction.id].gold - TALENT_DISCOVERY_COST,
      },
    };
    nextGenerals = {
      ...nextGenerals,
      [newGen.id]: newGen,
    };
    aiYears[faction.id] = state.year;
    changed = true;
    nextLogs = appendLog(
      nextLogs,
      createLog(
        state.year,
        state.season,
        `「${faction.name}」於「${targetCity.name}」舉賢拔擢新將「${newGen.name}」。`,
        'ai'
      )
    );
  }

  if (!changed) return state;
  return {
    ...state,
    factions: nextFactions,
    generals: nextGenerals,
    aiLastTalentDiscoveryYear: aiYears,
    logs: nextLogs,
  };
}

export function recruitWanderingGeneral(state: GameState, generalId: string): ActionResult {
  const gen = state.generals[generalId];
  if (!gen) return { state, ok: false, error: '找不到指定武將。' };
  if (gen.status !== 'wandering') {
    return { state, ok: false, error: '此武將目前並非在野狀態。' };
  }
  const city = state.cities[gen.cityId];
  if (!city || city.factionId !== state.playerFactionId) {
    return { state, ok: false, error: '此在野武將不在我方領地都市。' };
  }
  const faction = state.factions[state.playerFactionId];
  if (!faction || faction.gold < WANDERING_RECRUIT_COST) {
    return { state, ok: false, error: `登庸資金不足（需 金${WANDERING_RECRUIT_COST}）。` };
  }

  return {
    ok: true,
    state: {
      ...state,
      factions: {
        ...state.factions,
        [faction.id]: {
          ...faction,
          gold: faction.gold - WANDERING_RECRUIT_COST,
        },
      },
      generals: {
        ...state.generals,
        [gen.id]: {
          ...gen,
          status: 'active',
          factionId: faction.id,
          loyalty: 82,
          role: 'general',
          // 在野登庸一律歸為一般家臣，清除歷史頭銜殘留的 role/isRuler，
          // 避免被誤判為本國君主或王室一門而豁免忠誠（顯示「忠 —」）。
          isRuler: false,
          // 已登庸出仕，不再是「本季剛尋訪到」的在野身分，清除標記
          foundThisSeason: false,
        },
      },
      logs: appendLog(
        state.logs,
        createLog(
          state.year,
          state.season,
          `${faction.name}成功於「${city.name}」登庸在野名將「${gen.name}」！`,
          'milestone'
        )
      ),
    },
  };
}

/**
 * --- 尋訪武將（Search）與在野武將流動（Wandering Migration）---
 *
 * 尋訪口徑：尋訪對象是「尚未登場的隱藏人才」，即 status 為 'unborn' 的武將。
 * 1206 年開局時 417 位武將中有 244 位未登場，但其中 243 位未滿 15 歲、
 * 仍在父子血緣出仕規則的排程內（滿 15 歲時由每年春季自動出仕），
 * 若尋訪把他們提前挖出來，會破壞父子出仕劇本；因此尋訪池只收同時
 * 符合以下三個條件者：
 *   1. status === 'unborn'；
 *   2. 當年年齡 >= 12 歲（三年內即將成年，尋訪等於提前發掘）；
 *   3. 無 fatherId（沒有父子出仕劇本）且不是君主（isRuler）。
 * 1206 年開局時符合者共 13 位（例如完顏陳和尚、楊妙真、李治、
 * 腓特烈二世、陳守度、完顏仲德等）；隨年份推進，池子會自然擴大。
 * 找到後該武將變成在野（status 'wandering'、factionId null），登場城
 * 就是尋訪的那座城，身分／數值／生卒年一律不動；登庸仍走既有的
 * recruitWanderingGeneral 流程，尋訪本身不能直接登庸。
 */

export const SEARCH_GENERAL_COST = 80;
export const SEARCH_BASE_CHANCE = 35;
export const SEARCH_MAX_CHANCE = 70;
/** 在野流動：每季每位在野武將留下來的機率（其餘 75% 按權重遷往他城） */
export const WANDERING_STAY_CHANCE = 0.25;

export interface SearchGeneralParams {
  cityId: string;
  /** 執行尋訪的武將（必填，須為駐紮於該城的我方現役武將）；沒有可指派的武將就不能尋訪 */
  executorGeneralId: string;
  seed?: number;
}

/** 尋訪候選池：符合未登場、已達成年出仕年齡（標準 15 歲／快速 6 歲）、無父連結、非君主的武將（依名冊順序回傳，保證確定性） */
export function getSearchableGenerals(state: GameState): General[] {
  const minAge = getDebutAge(state);
  return Object.values(state.generals).filter(
    (g) =>
      g.status === 'unborn' &&
      state.year - g.birthYear >= minAge &&
      !g.fatherId &&
      !g.isRuler
  );
}

/** 他城在野賢士池：當歷史隱藏人才池已空時，尋訪仍可延攬流落他城的成年在野武將前來本城（優先非我方城市者）。 */
export function getSearchableWanderingGenerals(state: GameState, cityId: string): General[] {
  const minAge = getDebutAge(state);
  return Object.values(state.generals)
    .filter(
      (g) =>
        g.status === 'wandering' &&
        !g.isRuler &&
        g.role !== 'ruler' &&
        state.year - g.birthYear >= minAge &&
        g.cityId !== cityId
    )
    .sort((a, b) => {
      const aOwn = state.cities[a.cityId]?.factionId === state.playerFactionId ? 1 : 0;
      const bOwn = state.cities[b.cityId]?.factionId === state.playerFactionId ? 1 : 0;
      if (aOwn !== bOwn) return aOwn - bOwn;
      return a.id.localeCompare(b.id);
    });
}

export interface SearchChanceBreakdown {
  /** 基準 35% */
  base: number;
  /** 執行武將的有效智謀（計寶物加成；未指派為 0） */
  executorIntellect: number;
  /** 智謀加成：每 10 點 +5% */
  intellectBonus: number;
  /** 周邊 2 格內有學堂 +10%，否則 0 */
  academyBonus: number;
  /** 君主駐紮於該城 +5%，否則 0 */
  rulerBonus: number;
  /** 合計（上限 70%） */
  total: number;
}

/**
 * 尋訪成功率明細（%）：基準 35%
 *   + 執行武將智謀每 10 點 +5%（智謀 90 → +45%）
 *   + 都市周邊 2 格內有學堂 +10%
 *   + 君主駐紮於該城 +5%
 * 上限 70%。UI 的預估成功率與此共用同一份公式。
 */
export function getSearchChanceBreakdown(
  state: GameState,
  cityId: string,
  executorGeneralId?: string
): SearchChanceBreakdown {
  const city = state.cities[cityId];
  if (!city) {
    return {
      base: SEARCH_BASE_CHANCE,
      executorIntellect: 0,
      intellectBonus: 0,
      academyBonus: 0,
      rulerBonus: 0,
      total: 0,
    };
  }
  let executorIntellect = 0;
  if (executorGeneralId) {
    const executor = state.generals[executorGeneralId];
    if (executor) executorIntellect = getEffectiveGeneralStats(state, executor).intellect;
  }
  const intellectBonus = Math.floor(executorIntellect / 10) * 5;
  const academyBonus =
    calculateCityPreview(state, cityId).nearbyAcademies > 0 ? 10 : 0;
  const rulerPresent = Object.values(state.generals).some(
    (g) =>
      g.isRuler &&
      g.factionId === state.playerFactionId &&
      g.cityId === cityId &&
      g.status === 'active'
  );
  const rulerBonus = rulerPresent ? 5 : 0;
  const prestige = state.factions[state.playerFactionId]?.prestige ?? 50;
  const prestigeBonus = prestige > 50 ? Math.min(10, Math.floor((prestige - 50) / 10) * 2) : 0;
  const total = clamp(
    SEARCH_BASE_CHANCE + intellectBonus + academyBonus + rulerBonus + prestigeBonus,
    0,
    SEARCH_MAX_CHANCE
  );
  return {
    base: SEARCH_BASE_CHANCE,
    executorIntellect,
    intellectBonus,
    academyBonus,
    rulerBonus,
    total,
  };
}

export function calculateSearchChance(
  state: GameState,
  cityId: string,
  executorGeneralId?: string
): number {
  return getSearchChanceBreakdown(state, cityId, executorGeneralId).total;
}

export const SEARCH_TREASURE_BASE_CHANCE = 4;
export const SEARCH_TREASURE_MAX_CHANCE = 6;

/**
 * Phase W0：取得該城可透過「尋訪人才」低機率尋獲的無主寶物清單。
 * local 為登記於本城的無主寶物，regional 為同文化圈他城的無主寶物（機率減半），
 * world 為其餘文化圈的無主寶物（機率約三分之一，作為跨區兜底）。
 */
export function getSearchableTreasures(
  state: GameState,
  cityId: string
): { local: Treasure[]; regional: Treasure[]; world: Treasure[] } {
  const city = state.cities[cityId];
  if (!city) return { local: [], regional: [], world: [] };
  const local: Treasure[] = [];
  const regional: Treasure[] = [];
  const world: Treasure[] = [];
  for (const t of Object.values(state.treasures)) {
    if (t.ownerGeneralId !== null) continue;
    if (t.cityId === cityId) {
      local.push(t);
    } else if (t.cityId && state.cities[t.cityId]?.culture === city.culture) {
      regional.push(t);
    } else {
      world.push(t);
    }
  }
  return { local, regional, world };
}

export type SearchGeneralsResult = ActionResult & {
  general?: General;
  treasure?: Treasure;
  chance: number;
  treasureChance?: number;
  found: boolean;
};

export function searchGenerals(
  state: GameState,
  params: SearchGeneralParams
): SearchGeneralsResult {
  const city = state.cities[params.cityId];
  if (!city) return { state, ok: false, error: '找不到都市。', chance: 0, found: false };
  if (city.factionId !== state.playerFactionId) {
    return { state, ok: false, error: '請選擇我方所屬都市進行尋訪。', chance: 0, found: false };
  }
  if (city.searchedThisTurn) {
    return { state, ok: false, error: '本回合此都市已執行過尋訪。', chance: 0, found: false };
  }
  if (!params.executorGeneralId) {
    return {
      state,
      ok: false,
      error: '須指派駐紮該城的武將執行尋訪；此城無可指派的武將時不能尋訪。',
      chance: 0,
      found: false,
    };
  }
  const executor = state.generals[params.executorGeneralId];
  if (
    !executor ||
    executor.status !== 'active' ||
    executor.factionId !== state.playerFactionId ||
    executor.cityId !== city.id
  ) {
    return {
      state,
      ok: false,
      error: '執行武將必須是駐紮於該城的我方現役武將。',
      chance: 0,
      found: false,
    };
  }
  if (isGeneralBusy(state, executor.id)) {
    return {
      state,
      ok: false,
      error: `「${executor.name}」已有職務在身（太守／軍師／帶隊），無法執行尋訪。`,
      chance: 0,
      found: false,
    };
  }
  const faction = state.factions[state.playerFactionId];
  if (!faction) return { state, ok: false, error: '找不到玩家勢力。', chance: 0, found: false };
  if (faction.gold < SEARCH_GENERAL_COST) {
    return {
      state,
      ok: false,
      error: `資金不足（需 金${SEARCH_GENERAL_COST}）。`,
      chance: 0,
      found: false,
    };
  }
  const hiddenPool = getSearchableGenerals(state);
  const wanderingPool =
    hiddenPool.length === 0 ? getSearchableWanderingGenerals(state, city.id) : [];
  const isAttractingWandering = hiddenPool.length === 0 && wanderingPool.length > 0;
  const pool = isAttractingWandering ? wanderingPool : hiddenPool;
  const treasurePools = getSearchableTreasures(state, city.id);
  const hasAnyTreasure =
    treasurePools.local.length > 0 ||
    treasurePools.regional.length > 0 ||
    treasurePools.world.length > 0;
  if (pool.length === 0 && !hasAnyTreasure) {
    return {
      state,
      ok: false,
      error: '目前已無可尋訪的隱藏人才、在野賢士或無主寶物。',
      chance: 0,
      found: false,
    };
  }

  const baseSeed = params.seed ?? Date.now() + state.turn * 997;
  const chance = pool.length > 0 ? calculateSearchChance(state, city.id, params.executorGeneralId) : 0;
  const rng = seededRandom(baseSeed);
  const found = pool.length > 0 && rng() * 100 < chance;
  const foundGeneral = found ? pool[Math.floor(rng() * pool.length)] : undefined;

  // 獨立次擲判定低機率順帶尋獲無主寶物（不干擾人才尋訪亂數序列）
  let treasureChance = 0;
  let foundTreasure: Treasure | undefined;
  if (hasAnyTreasure) {
    const rawChance = Math.min(
      SEARCH_TREASURE_MAX_CHANCE,
      SEARCH_TREASURE_BASE_CHANCE +
        (executor.intellect >= 80 ? 1 : 0) +
        (executor.traits.includes('博聞') || executor.traits.includes('學者') ? 1 : 0)
    );
    const activePool =
      treasurePools.local.length > 0
        ? treasurePools.local
        : treasurePools.regional.length > 0
          ? treasurePools.regional
          : treasurePools.world;
    treasureChance =
      treasurePools.local.length > 0
        ? rawChance
        : treasurePools.regional.length > 0
          ? Math.max(2, Math.floor(rawChance / 2))
          : Math.max(1, Math.floor(rawChance / 3));
    const tRng = mulberry32Seed(baseSeed + 7919);
    if (tRng() * 100 < treasureChance) {
      foundTreasure = activePool[Math.floor(tRng() * activePool.length)];
    }
  }

  const newGenerals = { ...state.generals };
  if (foundGeneral) {
    newGenerals[foundGeneral.id] = {
      ...foundGeneral,
      status: 'wandering',
      factionId: null,
      cityId: city.id,
      // 本季剛尋訪到：當季在野流動跳過此人（見 applyWanderingMigration），季末結算時清除
      foundThisSeason: true,
    };
  }

  const newTreasures = { ...state.treasures };
  let recipientName = '';
  if (foundTreasure) {
    const ruler = Object.values(newGenerals).find(
      (g) => g.factionId === faction.id && g.status === 'active' && g.isRuler
    );
    const recipient = ruler ?? newGenerals[executor.id];
    recipientName = recipient.name;
    newTreasures[foundTreasure.id] = {
      ...foundTreasure,
      ownerGeneralId: recipient.id,
      cityId: city.id,
    };
    newGenerals[recipient.id] = {
      ...recipient,
      treasureIds: [...(recipient.treasureIds ?? []), foundTreasure.id],
    };
  }

  const logParts: string[] = [];
  if (found && foundGeneral) {
    logParts.push(
      isAttractingWandering
        ? `慕名而來！${faction.name}於「${city.name}」延攬到流落他地的在野賢士「${foundGeneral.name}」（${foundGeneral.title}），現已前來本城，可前往登庸！`
        : `尋訪有獲！${faction.name}於「${city.name}」尋得隱藏人才「${foundGeneral.name}」（${foundGeneral.title}），現為在野身分，可前往登庸！`
    );
  }
  if (foundTreasure) {
    logParts.push(
      `意外發現！${faction.name}「${executor.name}」於「${city.name}」尋獲無主寶物「${foundTreasure.name}」（${foundTreasure.grade}級），獻予「${recipientName}」！`
    );
  }
  if (logParts.length === 0) {
    logParts.push(`${faction.name}於「${city.name}」尋訪人才，一無所獲。`);
  }

  return {
    ok: true,
    found,
    chance,
    treasureChance,
    general: foundGeneral ? newGenerals[foundGeneral.id] : undefined,
    treasure: foundTreasure ? newTreasures[foundTreasure.id] : undefined,
    state: {
      ...state,
      factions: {
        ...state.factions,
        [faction.id]: { ...faction, gold: faction.gold - SEARCH_GENERAL_COST },
      },
      cities: {
        ...state.cities,
        [city.id]: { ...city, searchedThisTurn: true },
      },
      generals: newGenerals,
      treasures: newTreasures,
      logs: appendLog(
        state.logs,
        createLog(
          state.year,
          state.season,
          logParts.join(' '),
          found || foundTreasure ? 'milestone' : 'info'
        )
      ),
    },
  };
}

/**
 * 在野武將流動：每季結算時，未被登用的在野武將各擲一次——
 * 25% 留在原城，75% 按權重遷往另一座真實存在的都市。
 * 目的地權重：與原城同文化圈 ×3，再乘以鄰近加成 1 / (1 + 六角格距離 / 30)，
 * 因此優先移往同文化圈的鄰近都市，其次才是遠方都市。
 * 不流動者：君主（isRuler 或 role 'ruler'）、現役／未登場／已故武將、
 * 以及已有勢力歸屬者；另跳過本季剛尋訪到者（`foundThisSeason`，見 searchGenerals），
 * 讓玩家當季就能在尋訪城登庸，不會一轉季人就跑掉。流動結果合併為一條編年史摘要，避免每季刷屏。
 * RNG 可注入種子；endTurn 未指定種子時以年份＋回合數衍生，保證同一局
 * 走同一條時間線時結果可重現。
 */
export function applyWanderingMigration(state: GameState, seed?: number): GameState {
  const derivedSeed =
    seed ?? (Math.abs(state.year * 1000 + state.turn * 37 + 11) || 123456789);
  const rng = seededRandom(derivedSeed);
  const cities = Object.values(state.cities);
  if (cities.length < 2) return state;

  const newGenerals: Record<string, General> = { ...state.generals };
  const moved: Array<{ name: string; from: string; to: string }> = [];

  for (const g of Object.values(state.generals)) {
    if (g.status !== 'wandering' || g.factionId !== null) continue;
    if (g.isRuler || g.role === 'ruler') continue;
    // 本季剛尋訪到者當季不流動（標記於季末 endTurn 清除，下一季恢復流動）
    if (g.foundThisSeason) continue;
    const fromCity = state.cities[g.cityId];
    if (!fromCity) continue;
    if (rng() < WANDERING_STAY_CHANCE) continue;

    let totalWeight = 0;
    const weights = cities.map((dest) => {
      if (dest.id === fromCity.id) return 0;
      const dist = hexDistance(
        { col: fromCity.col, row: fromCity.row },
        { col: dest.col, row: dest.row }
      );
      const w =
        (dest.culture === fromCity.culture ? 3 : 1) * (1 / (1 + dist / 30));
      totalWeight += w;
      return w;
    });
    if (totalWeight <= 0) continue;
    let roll = rng() * totalWeight;
    let destCity = cities[cities.length - 1];
    for (let i = 0; i < cities.length; i++) {
      roll -= weights[i];
      if (roll <= 0) {
        destCity = cities[i];
        break;
      }
    }
    if (destCity.id === fromCity.id) continue;
    newGenerals[g.id] = { ...g, cityId: destCity.id };
    moved.push({ name: g.name, from: fromCity.name, to: destCity.name });
  }

  if (moved.length === 0) return { ...state, generals: newGenerals };
  const shown = moved.slice(0, 4).map((m) => `「${m.name}」（${m.from}→${m.to}）`);
  const summary =
    moved.length > 4
      ? `${shown.join('、')}等共 ${moved.length} 位在野人士遷往他城。`
      : `${shown.join('、')}遷往他城。`;
  return {
    ...state,
    generals: newGenerals,
    logs: appendLog(
      state.logs,
      createLog(state.year, state.season, `在野武將流動：${summary}`, 'info')
    ),
  };
}

/* ------------------------------------------------------------------ */
/* Phase 3C-1：外交關係層與外交命令 8 項                              */
/* ------------------------------------------------------------------ */

/**
 * 外交關係層：雙向關係以雙方勢力 id 排序後以 '|' 連接組 key，存於
 * GameState.relations。舊存檔缺此欄位時由 migrateGameState 補預設值
 * （全數中立、關係值 0）；讀取時缺對者亦視為預設中立，不報錯。
 * 同盟／停戰／附庸期間不得互相攻擊；中立可攻擊但攻擊即自動宣戰。
 */

export function relationKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

/** 讀取一對關係；缺對（舊存檔／新勢力）時視為預設中立、關係值 0。 */
export function getRelation(state: GameState, a: string, b: string): FactionRelation {
  if (a === b) return { value: 0, status: 'neutral' };
  return state.relations?.[relationKey(a, b)] ?? { value: 0, status: 'neutral' };
}

/** 全數預設關係（開局／舊存檔遷移用）：每對皆中立、關係值 0。 */
export function buildDefaultRelations(factionIds: string[]): Record<string, FactionRelation> {
  const relations: Record<string, FactionRelation> = {};
  for (let i = 0; i < factionIds.length; i++) {
    for (let j = i + 1; j < factionIds.length; j++) {
      relations[relationKey(factionIds[i], factionIds[j])] = { value: 0, status: 'neutral' };
    }
  }
  return relations;
}

/** 舊存檔遷移用：以預設值為底，疊加存檔內已有的合法關係（數值夾在 -100～100）。 */
export function normalizeRelations(
  relations: Record<string, FactionRelation> | undefined,
  factionIds: string[]
): Record<string, FactionRelation> {
  const base = buildDefaultRelations(factionIds);
  for (const [key, rel] of Object.entries(relations ?? {})) {
    if (!rel || typeof rel.value !== 'number') continue;
    base[key] = {
      value: clamp(Math.round(rel.value), -100, 100),
      status: rel.status ?? 'neutral',
      ...(rel.truceUntilTurn !== undefined ? { truceUntilTurn: rel.truceUntilTurn } : {}),
      ...(rel.vassalOf ? { vassalOf: rel.vassalOf } : {}),
      ...(rel.tradeBonusUntilTurn !== undefined
        ? { tradeBonusUntilTurn: rel.tradeBonusUntilTurn }
        : {}),
      ...(rel.jointWarTarget ? { jointWarTarget: rel.jointWarTarget } : {}),
      ...(rel.lastDiplomacyTurn !== undefined
        ? { lastDiplomacyTurn: rel.lastDiplomacyTurn }
        : {}),
      ...(rel.lastStrategyTurn !== undefined
        ? { lastStrategyTurn: rel.lastStrategyTurn }
        : {}),
      ...(rel.tradeBlockUntilTurn !== undefined
        ? { tradeBlockUntilTurn: rel.tradeBlockUntilTurn }
        : {}),
      ...(rel.tradeBlockTarget ? { tradeBlockTarget: rel.tradeBlockTarget } : {}),
      ...(rel.counterIntelUntilTurn !== undefined
        ? { counterIntelUntilTurn: rel.counterIntelUntilTurn }
        : {}),
      ...(rel.counterIntelDefender
        ? { counterIntelDefender: rel.counterIntelDefender }
        : {}),
    };
  }
  return base;
}

/** 內部用：以 patch 更新一對關係（關係值夾在 -100～100；patch 設為 undefined 的欄位清除）。 */
function withRelation(
  state: GameState,
  a: string,
  b: string,
  patch: Partial<FactionRelation>
): GameState {
  const key = relationKey(a, b);
  const prev = getRelation(state, a, b);
  const next: FactionRelation = { ...prev, ...patch };
  next.value = clamp(next.value, -100, 100);
  for (const k of Object.keys(next) as Array<keyof FactionRelation>) {
    if (next[k] === undefined) delete next[k];
  }
  return { ...state, relations: { ...(state.relations ?? {}), [key]: next } };
}

/** 停戰是否仍在有效期內（到期未清理時視為已結束，不擋攻擊）。 */
export function isTruceActive(state: GameState, a: string, b: string): boolean {
  const rel = getRelation(state, a, b);
  return rel.status === 'truce' && state.turn < (rel.truceUntilTurn ?? 0);
}

/** 貿易協定利潤加成是否仍在有效期內（雙向皆享，商隊結算時讀取）。 */
export function hasActiveTradeBonus(state: GameState, a: string, b: string): boolean {
  const rel = getRelation(state, a, b);
  return state.turn < (rel.tradeBonusUntilTurn ?? 0);
}

export function getTradeBonusMultiplier(state: GameState, a: string, b: string): number {
  return hasActiveTradeBonus(state, a, b) ? 1 + DIPLOMACY_TRADE_BONUS : 1;
}

/**
 * 切斷商路是否對該勢力生效（Phase 3C-2）：任一關係上記的 tradeBlock
 * 以該勢力為受害方（tradeBlockTarget）且仍在有效期內。
 */
export function hasActiveTradeBlock(state: GameState, factionId: string): boolean {
  for (const rel of Object.values(state.relations ?? {})) {
    if (
      rel.tradeBlockTarget === factionId &&
      state.turn < (rel.tradeBlockUntilTurn ?? 0)
    ) {
      return true;
    }
  }
  return false;
}

/** 切斷商路的商隊利潤乘數：生效中為 0.5，否則 1（`advanceCaravans` 結算時讀取）。 */
export function getTradeBlockMultiplier(state: GameState, factionId: string): number {
  return hasActiveTradeBlock(state, factionId) ? 0.5 : 1;
}

/**
 * 反間計防禦是否生效（Phase 3C-2）：關係上記的 counterIntel 以
 * defenderId 為持有方且仍在有效期內時，對其使用策略命令的成功率 -10%。
 */
export function hasActiveCounterIntel(
  state: GameState,
  actingFactionId: string,
  defenderFactionId: string
): boolean {
  const rel = getRelation(state, actingFactionId, defenderFactionId);
  return (
    rel.counterIntelDefender === defenderFactionId &&
    state.turn < (rel.counterIntelUntilTurn ?? 0)
  );
}

/** 該勢力是否為他國附庸：回傳宗主勢力 id，否則 null。 */
export function getVassalSuzerain(state: GameState, factionId: string): string | null {
  for (const [key, rel] of Object.entries(state.relations ?? {})) {
    if (rel.status !== 'vassal' || !rel.vassalOf) continue;
    if (rel.vassalOf === factionId) continue; // 此勢力是宗主，不是附庸
    const [a, b] = key.split('|');
    if (a === factionId || b === factionId) return rel.vassalOf;
  }
  return null;
}

/** 該勢力的附庸清單（宗主視角）。 */
export function getVassalsOf(state: GameState, suzerainId: string): string[] {
  const out: string[] = [];
  for (const [key, rel] of Object.entries(state.relations ?? {})) {
    if (rel.status !== 'vassal' || rel.vassalOf !== suzerainId) continue;
    const [a, b] = key.split('|');
    out.push(a === suzerainId ? b : a);
  }
  return out;
}

/* ---------------- 攻擊守門：同盟／停戰／附庸不可互攻 ---------------- */

/**
 * 攻擊守門：同盟、停戰期內、宗主↔附庸之間不得互相攻擊，回傳拒絕原因；
 * 可以攻擊時回傳 null。到期未清理的停戰視為已結束，不擋。
 */
export function getAttackBlockReason(
  state: GameState,
  attackerFactionId: string,
  targetFactionId: string
): string | null {
  if (attackerFactionId === targetFactionId) return '不能攻擊自己的勢力。';
  const rel = getRelation(state, attackerFactionId, targetFactionId);
  if (rel.status === 'allied') return '同盟期間不得互相攻擊。';
  if (rel.status === 'truce' && state.turn < (rel.truceUntilTurn ?? 0)) {
    return '停戰期間不得互相攻擊。';
  }
  if (rel.status === 'vassal') return '宗主與附庸之間不得互相攻擊。';
  return null;
}

export function canAttackFaction(
  state: GameState,
  attackerFactionId: string,
  targetFactionId: string
): { allowed: boolean; reason?: string; autoDeclareWar: boolean } {
  const reason = getAttackBlockReason(state, attackerFactionId, targetFactionId);
  if (reason) return { allowed: false, reason, autoDeclareWar: false };
  const rel = getRelation(state, attackerFactionId, targetFactionId);
  return { allowed: true, autoDeclareWar: rel.status !== 'war' };
}

/** 攻擊中立對象時自動正式宣戰（關係改 war、關係值 -30、寫編年史）。 */
export const AUTO_DECLARE_WAR_VALUE_DELTA = -30;
/** 正式宣戰的關係值變化（非背盟情形）。 */
export const FORMAL_DECLARE_WAR_VALUE_DELTA = -40;
/** 背盟／毀約宣戰的關係值變化（對同盟／停戰期／附庸對象宣戰）。 */
export const BETRAYAL_WAR_VALUE_DELTA = -60;

/** 將一對關係改為交戰：貿易協定失效、共同出兵焦點清除（不寫編年史，由呼叫方寫）。 */
function setRelationWar(
  state: GameState,
  a: string,
  b: string,
  valueDelta: number
): GameState {
  const prev = getRelation(state, a, b);
  return withRelation(state, a, b, {
    status: 'war',
    value: prev.value + valueDelta,
    truceUntilTurn: undefined,
    vassalOf: undefined,
    tradeBonusUntilTurn: undefined,
    jointWarTarget: null,
  });
}

/**
 * 攻擊前的宣戰結算：中立對象自動正式宣戰（war、-30、編年史）；
 * 已交戰或被守門擋下者不變。由 App 的開戰確認／開戰按鈕與 AI 行軍呼叫。
 */
export function applyAttackDeclaration(
  state: GameState,
  attackerFactionId: string,
  targetFactionId: string
): { state: GameState; declared: boolean } {
  if (attackerFactionId === targetFactionId) return { state, declared: false };
  if (getAttackBlockReason(state, attackerFactionId, targetFactionId)) {
    return { state, declared: false };
  }
  const rel = getRelation(state, attackerFactionId, targetFactionId);
  if (rel.status === 'war') return { state, declared: false };
  const attacker = state.factions[attackerFactionId];
  const target = state.factions[targetFactionId];
  let next = setRelationWar(state, attackerFactionId, targetFactionId, AUTO_DECLARE_WAR_VALUE_DELTA);
  // Phase 3C-5：玩家經攻擊自動宣戰亦記錄（與正式宣戰同口徑，供 AI 下季回應）。
  if (attackerFactionId === state.playerFactionId) {
    next = {
      ...next,
      playerDeclaredWars: {
        ...(next.playerDeclaredWars ?? {}),
        [targetFactionId]: state.turn,
      },
    };
  }
  const logText =
    attacker && target
      ? `「${attacker.name}」向「${target.name}」正式宣戰！`
      : '正式宣戰！';
  return {
    state: { ...next, logs: appendLog(next.logs, createLog(next.year, next.season, logText, 'info')) },
    declared: true,
  };
}

/* ---------------- 外交命令 8 項 ---------------- */

/** 以下數字皆為 Phase 3C-1 補寫（SPEC §4.5 原只有名稱，無數字／公式／代價）。 */
export const DIPLOMACY_GIFT_COST = 150;
export const DIPLOMACY_GIFT_VALUE = 15;
export const DIPLOMACY_ALLY_COST = 200;
export const DIPLOMACY_ALLY_MIN_RELATION = 40;
export const DIPLOMACY_TRUCE_COST = 100;
export const DIPLOMACY_TRUCE_SEASONS = 8;
export const DIPLOMACY_TRUCE_TURNS = DIPLOMACY_TRUCE_SEASONS * TURNS_PER_SEASON;
export const DIPLOMACY_TRADE_COST = 200;
export const DIPLOMACY_TRADE_MIN_RELATION = 0;
export const DIPLOMACY_TRADE_SEASONS = 12;
export const DIPLOMACY_TRADE_TURNS = DIPLOMACY_TRADE_SEASONS * TURNS_PER_SEASON;
export const DIPLOMACY_TRADE_BONUS = 0.15;
export const DIPLOMACY_VASSAL_COST = 300;
export const DIPLOMACY_VASSAL_TRIBUTE = 50;
export const DIPLOMACY_MARRIAGE_COST = 300;
export const DIPLOMACY_MARRIAGE_MIN_RELATION = 30;
export const DIPLOMACY_MARRIAGE_TRUCE_SEASONS = 12;
export const DIPLOMACY_MARRIAGE_TRUCE_TURNS = DIPLOMACY_MARRIAGE_TRUCE_SEASONS * TURNS_PER_SEASON;
export const DIPLOMACY_JOINT_WAR_COST = 100;
/** 共同出兵的實力加成（Phase 3C-5 補的數字）：盟友戰力 ≥ 目標戰力時
 * +15%（盟友敢打），盟友戰力 < 目標戰力 × 0.8 時 -20%（盟友怕打），
 * 其餘 0%。戰力口徑見 getFactionPower（都市×100＋戰鬥部隊 strength）。 */
export const DIPLOMACY_JOINT_WAR_STRONG_ALLY_BONUS = 15;
export const DIPLOMACY_JOINT_WAR_WEAK_ALLY_PENALTY = -20;
export const DIPLOMACY_JOINT_WAR_WEAK_RATIO = 0.8;

export type DiplomacyAction =
  | 'gift'
  | 'ally'
  | 'truce'
  | 'trade'
  | 'vassal'
  | 'marriage'
  | 'joint_war'
  | 'declare_war';

export const DIPLOMACY_ACTION_LABELS: Record<DiplomacyAction, string> = {
  gift: '親善贈禮',
  ally: '締結同盟',
  truce: '議和停戰',
  trade: '貿易協定',
  vassal: '勸降附庸',
  marriage: '王室聯姻',
  joint_war: '請求共同出兵',
  declare_war: '正式宣戰',
};

export const DIPLOMACY_ACTION_COSTS: Record<DiplomacyAction, number> = {
  gift: DIPLOMACY_GIFT_COST,
  ally: DIPLOMACY_ALLY_COST,
  truce: DIPLOMACY_TRUCE_COST,
  trade: DIPLOMACY_TRADE_COST,
  vassal: DIPLOMACY_VASSAL_COST,
  marriage: DIPLOMACY_MARRIAGE_COST,
  joint_war: DIPLOMACY_JOINT_WAR_COST,
  declare_war: 0,
};

export interface DiplomacyParams {
  action: DiplomacyAction;
  targetFactionId: string;
  /** 執行武將（必填）：須為我方現役閒置武將，駐紮於任一我方都市。 */
  executorGeneralId: string;
  /** 共同出兵的目標（僅 joint_war 用）：我方的一個交戰對象。 */
  jointWarTargetId?: string;
  /** 嫁往外國的待嫁公主 id（Phase 4，僅 marriage 用）：有公主時以外交
   * 聯姻嫁出，關係 +50（無公主版 +40）、雙方聲望 +5；不填則為既有
   * 政治聯姻（不需公主）。 */
  princessId?: string;
  /** 擲骰種子（未給時以當下時間＋回合數衍生；測試傳固定種子可重現）。 */
  seed?: number;
}

export type DiplomacyResult = ActionResult & {
  action: DiplomacyAction;
  /** 擲骰成功率 %（贈禮／宣戰必定成功，記 100）。 */
  chance: number;
  /** 0–100 擲骰值（贈禮／宣戰不擲骰，記 null）。 */
  roll: number | null;
  success: boolean;
  relationValue: number;
  status: RelationStatus;
  /** 給 UI／toast 的一句結果說明。 */
  message: string;
};

export interface DiplomacyChanceBreakdown {
  /** 基準成功率 */
  base: number;
  /** 關係加成（依命令而異；不適用者為 0） */
  relationBonus: number;
  /** 執行武將政治加成（有效政治，計寶物加成） */
  politicsBonus: number;
  /** 情勢加成（議和：對方都市少於我方時 +10%；其餘為 0） */
  situationalBonus: number;
  /** 實力加成（僅共同出兵：盟友戰力與目標戰力比較，見
   * DIPLOMACY_JOINT_WAR_STRONG_ALLY_BONUS；其餘命令為 0） */
  strengthBonus: number;
  /** 聲望加成（以 50 為基準，每 ±10 點 ±3%，夾 ±15%；階梯式，與 DESIGN.md 一致） */
  prestigeBonus: number;
  /** 上限 */
  cap: number;
  /** 合計（已夾在 0～上限） */
  total: number;
}

export function countFactionCities(state: GameState, factionId: string): number {
  return Object.values(state.cities).filter((c) => c.factionId === factionId).length;
}

/** 該勢力戰鬥部隊 strength 總和（工作隊不參戰，與 isCombatUnitLocal 同一口徑）。 */
export function getFactionCombatStrength(state: GameState, factionId: string): number {
  return Object.values(state.units)
    .filter((u) => u.factionId === factionId && u.type !== 'worker')
    .reduce((sum, u) => sum + u.strength, 0);
}

/** 勢力戰力（Phase 3C-5 補的口徑）：每座都市計 100 戰力＋戰鬥部隊
 * strength 總和。開局尚無戰鬥部隊時，都市數即為戰力，便於 AI 比較強弱；
 * 共同出兵的實力加成與 AI 戰敗／弱鄰判定共用此口徑。 */
export const FACTION_POWER_PER_CITY = 100;
export function getFactionPower(state: GameState, factionId: string): number {
  return (
    countFactionCities(state, factionId) * FACTION_POWER_PER_CITY +
    getFactionCombatStrength(state, factionId)
  );
}

/**
 * 外交成功率明細（%）：外交成功率吃執行武將政治（有效政治，計寶物加成），
 * 智謀只用於策略命令。贈禮／宣戰不擲骰（total 記 100）。
 * - 同盟：50% ＋（關係−40）＋ 政治×0.3%，上限 90%
 * - 議和：50% ＋ 政治×0.5% ＋ 對方都市少於我方時 +10%，上限 90%
 * - 貿易：60% ＋ 政治×0.3%，上限 90%
 * - 勸降：30% ＋ 關係×0.3 ＋ 政治×0.4%，上限 85%
 * - 聯姻：60% ＋ 政治×0.3%，上限 90%
 * - 共同出兵：50% ＋（關係−40）×0.5 ＋ 政治×0.3% ＋ 實力加成（Phase 3C-5：
 *   盟友戰力 ≥ 目標時 +15%、盟友戰力 < 目標×0.8 時 -20%，其餘 0%），上限 90%
 * 另加聲望加成（所有命令皆適用）：以 50 為基準，每 ±10 點 ±3%（夾 ±15%），
 * 階梯式（55→0、65→+3、45→−3），明細分開列示，不併入情勢加成。
 */
export function getDiplomacyChanceBreakdown(
  state: GameState,
  action: DiplomacyAction,
  targetFactionId: string,
  executorGeneralId?: string,
  jointWarTargetId?: string
): DiplomacyChanceBreakdown {
  const noRoll: DiplomacyChanceBreakdown = {
    base: 100,
    relationBonus: 0,
    politicsBonus: 0,
    situationalBonus: 0,
    strengthBonus: 0,
    prestigeBonus: 0,
    cap: 100,
    total: 100,
  };
  if (action === 'gift' || action === 'declare_war') return noRoll;
  const executor = executorGeneralId ? state.generals[executorGeneralId] : undefined;
  const politics = executor ? getEffectiveGeneralStats(state, executor).politics : 0;
  const actingFactionId = executor?.factionId ?? state.playerFactionId;
  const rel = getRelation(state, actingFactionId, targetFactionId);
  let base = 0;
  let relationBonus = 0;
  let politicsBonus = 0;
  let situationalBonus = 0;
  let strengthBonus = 0;
  let cap = 90;
  switch (action) {
    case 'ally':
      base = 50;
      relationBonus = rel.value - DIPLOMACY_ALLY_MIN_RELATION;
      politicsBonus = politics * 0.3;
      break;
    case 'truce':
      base = 50;
      politicsBonus = politics * 0.5;
      situationalBonus =
        countFactionCities(state, targetFactionId) < countFactionCities(state, actingFactionId)
          ? 10
          : 0;
      break;
    case 'trade':
      base = 60;
      politicsBonus = politics * 0.3;
      break;
    case 'vassal':
      base = 30;
      relationBonus = rel.value * 0.3;
      politicsBonus = politics * 0.4;
      cap = 85;
      break;
    case 'marriage':
      base = 60;
      politicsBonus = politics * 0.3;
      break;
    case 'joint_war':
      base = 50;
      relationBonus = (rel.value - DIPLOMACY_ALLY_MIN_RELATION) * 0.5;
      politicsBonus = politics * 0.3;
      // Phase 3C-5：AI 收到共同出兵請求時，按盟友與目標的實力決定接受意願。
      if (jointWarTargetId) {
        const allyPower = getFactionPower(state, targetFactionId);
        const targetPower = getFactionPower(state, jointWarTargetId);
        strengthBonus =
          allyPower >= targetPower
            ? DIPLOMACY_JOINT_WAR_STRONG_ALLY_BONUS
            : allyPower < targetPower * DIPLOMACY_JOINT_WAR_WEAK_RATIO
              ? DIPLOMACY_JOINT_WAR_WEAK_ALLY_PENALTY
              : 0;
      }
      break;
  }
  const actingPrestige = state.factions[actingFactionId]?.prestige ?? 50;
  // M7（2027-01-01 使用者定案）：階梯式，每 ±10 點 ±3%，夾 ±15%。
  // Math.floor 向下取整：55→0、65→+3；低於 50 同理，45→−3、39→−6。
  const prestigeBonus = Math.max(-15, Math.min(15, Math.floor((actingPrestige - 50) / 10) * 3));
  const total = clamp(
    base + relationBonus + politicsBonus + situationalBonus + strengthBonus + prestigeBonus,
    0,
    cap
  );
  return {
    base,
    relationBonus,
    politicsBonus,
    situationalBonus,
    strengthBonus,
    prestigeBonus,
    cap,
    total,
  };
}

export function calculateDiplomacyChance(
  state: GameState,
  action: DiplomacyAction,
  targetFactionId: string,
  executorGeneralId?: string,
  jointWarTargetId?: string
): number {
  return getDiplomacyChanceBreakdown(
    state,
    action,
    targetFactionId,
    executorGeneralId,
    jointWarTargetId
  ).total;
}

/** 外交／策略執行武將檢查（與尋訪／投資同一模式）：現役、同一勢力、駐紮任一我方都市、閒置。 */
function validateDiplomacyExecutor(
  state: GameState,
  executorGeneralId: string,
  label = '外交'
): { ok: boolean; error?: string; executor?: General } {
  const executor = state.generals[executorGeneralId];
  if (!executor) return { ok: false, error: '找不到執行武將。' };
  if (executor.status !== 'active' || !executor.factionId) {
    return { ok: false, error: `執行武將必須是我方現役武將。` };
  }
  const stationedCity = state.cities[executor.cityId];
  if (!stationedCity || stationedCity.factionId !== executor.factionId) {
    return {
      ok: false,
      error: `「${executor.name}」須駐紮於我方都市才能執行${label}。`,
    };
  }
  if (isGeneralBusy(state, executor.id)) {
    return {
      ok: false,
      error: `「${executor.name}」已有職務在身（太守／軍師／帶隊），無法執行${label}。`,
    };
  }
  return { ok: true, executor };
}

/**
 * 外交命令可用性檢查（供 UI 顯示不可用原因；performDiplomacy 共用同一份檢查）。
 * 不含擲骰：只檢查執行武將、每季限制、資金與各命令的前提條件。
 */
export function canPerformDiplomacy(
  state: GameState,
  action: DiplomacyAction,
  targetFactionId: string,
  executorGeneralId?: string,
  jointWarTargetId?: string
): { allowed: boolean; reason?: string; chance?: number } {
  if (!executorGeneralId) {
    return { allowed: false, reason: '須指派執行武將（駐紮我方都市的閒置武將）。' };
  }
  const execCheck = validateDiplomacyExecutor(state, executorGeneralId);
  if (!execCheck.ok || !execCheck.executor) {
    return { allowed: false, reason: execCheck.error };
  }
  const actingFactionId = execCheck.executor.factionId!;
  const target = state.factions[targetFactionId];
  if (!target) return { allowed: false, reason: '找不到目標勢力。' };
  if (targetFactionId === actingFactionId) {
    return { allowed: false, reason: '不能對自己的勢力使用外交命令。' };
  }
  const rel = getRelation(state, actingFactionId, targetFactionId);
  if (
    rel.lastDiplomacyTurn !== undefined &&
    getSeasonBucket(rel.lastDiplomacyTurn) === getSeasonBucket(state.turn)
  ) {
    return { allowed: false, reason: `本季已對「${target.name}」用過外交命令，請下一季再來。` };
  }
  const cost = DIPLOMACY_ACTION_COSTS[action];
  const actingFaction = state.factions[actingFactionId];
  if (actingFaction && actingFaction.gold < cost) {
    return { allowed: false, reason: `資金不足（需要 金${cost}）。` };
  }
  const chance = calculateDiplomacyChance(
    state,
    action,
    targetFactionId,
    executorGeneralId,
    jointWarTargetId
  );
  switch (action) {
    case 'gift':
      break;
    case 'ally': {
      if (rel.status === 'allied') return { allowed: false, reason: '雙方已是同盟。' };
      if (rel.status === 'war') return { allowed: false, reason: '交戰中無法締結同盟，請先議和。' };
      if (getVassalSuzerain(state, targetFactionId) !== null) {
        return { allowed: false, reason: '對方為他國附庸，無法締結同盟。' };
      }
      if (rel.value < DIPLOMACY_ALLY_MIN_RELATION) {
        return {
          allowed: false,
          reason: `關係不足（需 ≥${DIPLOMACY_ALLY_MIN_RELATION}，目前 ${rel.value}）。`,
        };
      }
      break;
    }
    case 'truce':
      if (rel.status !== 'war') return { allowed: false, reason: '須處於交戰狀態才能議和停戰。' };
      break;
    case 'trade':
      if (rel.status === 'war') return { allowed: false, reason: '交戰中無法簽訂貿易協定。' };
      if (rel.value < DIPLOMACY_TRADE_MIN_RELATION) {
        return {
          allowed: false,
          reason: `關係不足（需 ≥${DIPLOMACY_TRADE_MIN_RELATION}，目前 ${rel.value}）。`,
        };
      }
      break;
    case 'vassal': {
      if (rel.status === 'vassal') return { allowed: false, reason: '對方已是你的附庸。' };
      if (getVassalSuzerain(state, targetFactionId) !== null) {
        return { allowed: false, reason: '對方已是他國附庸。' };
      }
      const targetCities = countFactionCities(state, targetFactionId);
      const myCities = countFactionCities(state, actingFactionId);
      if (targetCities === 0) return { allowed: false, reason: '對方已無都市可言，無從勸降。' };
      if (targetCities > 2) {
        return {
          allowed: false,
          reason: `對方都市過多（須 ≤2 座，目前 ${targetCities} 座）。`,
        };
      }
      if (myCities < targetCities * 2) {
        return {
          allowed: false,
          reason: `我方都市不足（須為對方 2 倍，目前 ${myCities} 城對 ${targetCities} 城）。`,
        };
      }
      break;
    }
    case 'marriage':
      if (rel.value < DIPLOMACY_MARRIAGE_MIN_RELATION) {
        return {
          allowed: false,
          reason: `關係不足（需 ≥${DIPLOMACY_MARRIAGE_MIN_RELATION}，目前 ${rel.value}）。`,
        };
      }
      break;
    case 'joint_war': {
      if (rel.status !== 'allied') {
        return { allowed: false, reason: '須為同盟才能請求共同出兵。' };
      }
      if (!jointWarTargetId) return { allowed: false, reason: '須指定一個我方交戰對象為目標。' };
      const warTarget = state.factions[jointWarTargetId];
      if (!warTarget) return { allowed: false, reason: '找不到共同出兵的目標勢力。' };
      if (jointWarTargetId === actingFactionId || jointWarTargetId === targetFactionId) {
        return { allowed: false, reason: '共同出兵的目標不能是自己或盟友本身。' };
      }
      const myWarRel = getRelation(state, actingFactionId, jointWarTargetId);
      if (myWarRel.status !== 'war') {
        return { allowed: false, reason: `我方須先與「${warTarget.name}」交戰才能請求盟友出兵。` };
      }
      const allyWarRel = getRelation(state, targetFactionId, jointWarTargetId);
      if (allyWarRel.status === 'war') {
        return { allowed: false, reason: `盟友已與「${warTarget.name}」交戰。` };
      }
      const block = getAttackBlockReason(state, targetFactionId, jointWarTargetId);
      if (block) return { allowed: false, reason: `盟友無法攻擊「${warTarget.name}」：${block}` };
      break;
    }
    case 'declare_war':
      if (rel.status === 'war') return { allowed: false, reason: '雙方已處於交戰狀態。' };
      break;
  }
  return { allowed: true, chance };
}

/**
 * 執行外交命令（8 項）。費用無論成敗皆扣除（錢已花在使節團身上）；
 * 每對對象每季限 1 次（成功與失敗皆計次）。擲骰走既有種子 RNG，
 * 不用 Math.random；未傳 seed 時以當下時間＋回合數衍生。
 */
export function performDiplomacy(state: GameState, params: DiplomacyParams): DiplomacyResult {
  const { action, targetFactionId } = params;
  const fail = (
    error: string,
    chance = 0
  ): DiplomacyResult => ({
    state,
    ok: false,
    error,
    action,
    chance,
    roll: null,
    success: false,
    relationValue: 0,
    status: 'neutral',
    message: error,
  });

  if (!params.executorGeneralId) {
    return fail('須指派執行武將（駐紮我方都市的閒置武將）。');
  }
  const execCheck = validateDiplomacyExecutor(state, params.executorGeneralId);
  if (!execCheck.ok || !execCheck.executor) {
    return fail(execCheck.error ?? '執行武將不符合條件。');
  }
  const executor = execCheck.executor;
  const actingFactionId = executor.factionId!;
  const actingFaction = state.factions[actingFactionId];
  const target = state.factions[targetFactionId];
  if (!actingFaction) return fail('找不到我方勢力。');
  if (!target) return fail('找不到目標勢力。');
  if (targetFactionId === actingFactionId) return fail('不能對自己的勢力使用外交命令。');

  const availability = canPerformDiplomacy(
    state,
    action,
    targetFactionId,
    params.executorGeneralId,
    params.jointWarTargetId
  );
  if (!availability.allowed) {
    return fail(availability.reason ?? '無法執行此外交命令。', availability.chance ?? 0);
  }

  // Phase 4：外交聯姻嫁出公主——指定的公主須確為我方待嫁公主，否則拒絕且不扣費。
  const marriagePrincess =
    action === 'marriage' && params.princessId
      ? (state.factions[actingFactionId]?.princesses ?? []).find(
          (p) => p.id === params.princessId
        )
      : undefined;
  if (action === 'marriage' && params.princessId && !marriagePrincess) {
    return fail('找不到指定的待嫁公主。');
  }

  const rel = getRelation(state, actingFactionId, targetFactionId);
  const cost = DIPLOMACY_ACTION_COSTS[action];
  const chance = calculateDiplomacyChance(
    state,
    action,
    targetFactionId,
    params.executorGeneralId,
    params.jointWarTargetId
  );

  // 擲骰（贈禮／宣戰不擲骰，必定成功）
  let roll: number | null = null;
  let success = true;
  if (action !== 'gift' && action !== 'declare_war') {
    const rng = seededRandom(params.seed ?? Date.now() + state.turn * 997);
    roll = Math.round(rng() * 1000) / 10;
    success = roll < chance;
  }

  // 先扣費、記下本季已用（成敗皆計次）
  let working: GameState = {
    ...state,
    factions: {
      ...state.factions,
      [actingFactionId]: { ...actingFaction, gold: actingFaction.gold - cost },
    },
  };
  working = withRelation(working, actingFactionId, targetFactionId, {
    lastDiplomacyTurn: state.turn,
  });

  let logText = '';
  let message = '';

  const applyValue = (delta: number) => {
    const cur = getRelation(working, actingFactionId, targetFactionId);
    working = withRelation(working, actingFactionId, targetFactionId, {
      value: cur.value + delta,
    });
  };

  switch (action) {
    case 'gift': {
      applyValue(DIPLOMACY_GIFT_VALUE);
      const v = getRelation(working, actingFactionId, targetFactionId).value;
      logText = `「${actingFaction.name}」向「${target.name}」親善贈禮（金 ${cost}），關係 +${DIPLOMACY_GIFT_VALUE}（目前 ${v}）。`;
      message = `贈禮成功！與「${target.name}」的關係 +${DIPLOMACY_GIFT_VALUE}（目前 ${v}）。`;
      break;
    }
    case 'ally': {
      if (success) {
        working = withRelation(working, actingFactionId, targetFactionId, {
          status: 'allied',
          value: rel.value + 10,
        });
        const v = getRelation(working, actingFactionId, targetFactionId).value;
        logText = `「${actingFaction.name}」與「${target.name}」締結同盟（金 ${cost}），關係 +10（目前 ${v}）。`;
        message = `同盟締結成功！「${target.name}」成為盟友（關係 ${v}）。`;
      } else {
        applyValue(-5);
        logText = `「${actingFaction.name}」與「${target.name}」締結同盟失敗（金 ${cost}），關係 −5。`;
        message = `締結同盟失敗，「${target.name}」拒絕了盟約（關係 −5）。`;
      }
      break;
    }
    case 'truce': {
      if (success) {
        working = withRelation(working, actingFactionId, targetFactionId, {
          status: 'truce',
          truceUntilTurn: state.turn + DIPLOMACY_TRUCE_TURNS,
          value: rel.value + 10,
        });
        logText = `「${actingFaction.name}」與「${target.name}」議和停戰 ${DIPLOMACY_TRUCE_SEASONS} 季（金 ${cost}），關係 +10。`;
        message = `議和成功！與「${target.name}」停戰 ${DIPLOMACY_TRUCE_SEASONS} 季（關係 +10）。`;
      } else {
        applyValue(-5);
        logText = `「${actingFaction.name}」向「${target.name}」議和被拒（金 ${cost}），關係 −5。`;
        message = `議和失敗，「${target.name}」拒絕停戰（關係 −5）。`;
      }
      break;
    }
    case 'trade': {
      if (success) {
        working = withRelation(working, actingFactionId, targetFactionId, {
          tradeBonusUntilTurn: state.turn + DIPLOMACY_TRADE_TURNS,
        });
        logText = `「${actingFaction.name}」與「${target.name}」簽訂貿易協定（金 ${cost}），雙方商隊利潤 +15%、持續 ${DIPLOMACY_TRADE_SEASONS} 季。`;
        message = `貿易協定簽訂成功！雙方商隊利潤 +15%（${DIPLOMACY_TRADE_SEASONS} 季）。`;
      } else {
        applyValue(-5);
        logText = `「${actingFaction.name}」與「${target.name}」貿易協定談判破裂（金 ${cost}），關係 −5。`;
        message = `貿易協定談判破裂（關係 −5）。`;
      }
      break;
    }
    case 'vassal': {
      if (success) {
        working = withRelation(working, actingFactionId, targetFactionId, {
          status: 'vassal',
          vassalOf: actingFactionId,
          value: rel.value + 40,
        });
        const v = getRelation(working, actingFactionId, targetFactionId).value;
        logText = `「${actingFaction.name}」勸降「${target.name}」成功（金 ${cost}），對方成為附庸，每季納貢金 ${DIPLOMACY_VASSAL_TRIBUTE}，關係 +40（目前 ${v}）。`;
        message = `勸降成功！「${target.name}」成為附庸，每季納貢金 ${DIPLOMACY_VASSAL_TRIBUTE}。`;
      } else {
        applyValue(-15);
        logText = `「${actingFaction.name}」勸降「${target.name}」被拒（金 ${cost}），關係 −15。`;
        message = `勸降失敗，「${target.name}」拒絕成為附庸（關係 −15）。`;
      }
      break;
    }
    case 'marriage': {
      if (success) {
        const wasWar = rel.status === 'war';
        // Phase 4：嫁出公主時關係 +50（無公主版 +40）、雙方聲望 +5，公主離開名單。
        const relationGain = marriagePrincess ? DIPLOMACY_MARRIAGE_PRINCESS_VALUE : 40;
        working = withRelation(working, actingFactionId, targetFactionId, {
          value: rel.value + relationGain,
          ...(wasWar
            ? { status: 'truce', truceUntilTurn: state.turn + DIPLOMACY_MARRIAGE_TRUCE_TURNS }
            : {}),
        });
        if (marriagePrincess) {
          const acting = working.factions[actingFactionId];
          const targetF = working.factions[targetFactionId];
          const targetRuler = Object.values(working.generals).find(
            (g) => g.factionId === targetFactionId && g.isRuler && g.status === 'active'
          );
          const marriedConsort = {
            id: `consort_marriage_${marriagePrincess.id}`,
            name: marriagePrincess.name,
            title: '和親王妃',
            culture: marriagePrincess.motherCulture,
            wedYear: state.year,
            childrenCount: 0,
            source: 'marriage' as const,
            spouseGeneralId: targetRuler?.id ?? null,
            fatherGeneralId: marriagePrincess.fatherId || null,
            originFactionId: actingFactionId,
            lineageRootId: marriagePrincess.fatherId || null,
            affection: 35,
            tendency: 'art' as const,
            portraitUrl: marriagePrincess.portraitUrl,
          };
          working = {
            ...working,
            factions: {
              ...working.factions,
              [actingFactionId]: {
                ...acting,
                princesses: (acting.princesses ?? []).filter((p) => p.id !== marriagePrincess.id),
                prestige: clamp(
                  (acting.prestige ?? 50) + DIPLOMACY_MARRIAGE_PRINCESS_PRESTIGE,
                  0,
                  100
                ),
              },
              [targetFactionId]: {
                ...targetF,
                harem: [...(targetF.harem ?? []), marriedConsort],
                prestige: clamp(
                  (targetF.prestige ?? 50) + DIPLOMACY_MARRIAGE_PRINCESS_PRESTIGE,
                  0,
                  100
                ),
              },
            },
          };
        }
        // Phase 3C-4（SE-12 王室大婚）：聯姻成功記一筆，雙方下季可能觸發慶典奇遇。
        working = recordMarriageEncounter(
          working,
          actingFactionId,
          targetFactionId,
          state.turn
        );
        const brideText = marriagePrincess
          ? `，公主「${marriagePrincess.name}」嫁往「${target.name}」`
          : '';
        const prestigeText = marriagePrincess ? '，雙方聲望 +5' : '';
        logText = wasWar
          ? `「${actingFaction.name}」與「${target.name}」王室聯姻（金 ${cost}）${brideText}，關係 +${relationGain}，雙方同時停戰 ${DIPLOMACY_MARRIAGE_TRUCE_SEASONS} 季${prestigeText}。`
          : `「${actingFaction.name}」與「${target.name}」王室聯姻（金 ${cost}）${brideText}，關係 +${relationGain}${prestigeText}。`;
        message = wasWar
          ? `聯姻成功！與「${target.name}」關係 +${relationGain}，並同時停戰 ${DIPLOMACY_MARRIAGE_TRUCE_SEASONS} 季${prestigeText}。`
          : `聯姻成功！與「${target.name}」關係 +${relationGain}${prestigeText}。`;
      } else {
        applyValue(-5);
        logText = `「${actingFaction.name}」向「${target.name}」求親被拒（金 ${cost}），關係 −5。`;
        message = `聯姻失敗，「${target.name}」拒絕了婚約（關係 −5）。`;
      }
      break;
    }
    case 'joint_war': {
      const warTargetId = params.jointWarTargetId!;
      const warTarget = state.factions[warTargetId];
      if (success) {
        working = setRelationWar(working, targetFactionId, warTargetId, AUTO_DECLARE_WAR_VALUE_DELTA);
        working = withRelation(working, actingFactionId, targetFactionId, {
          jointWarTarget: warTargetId,
        });
        logText = `「${target.name}」應「${actingFaction.name}」請求，對「${warTarget?.name ?? warTargetId}」宣戰（金 ${cost}），共同出兵！`;
        message = `盟友答應出兵！「${target.name}」已對「${warTarget?.name ?? warTargetId}」宣戰。`;
      } else {
        applyValue(-10);
        logText = `「${target.name}」拒絕共同出兵（金 ${cost}），關係 −10。`;
        message = `盟友拒絕共同出兵（關係 −10）。`;
      }
      break;
    }
    case 'declare_war': {
      const betrayal =
        rel.status === 'allied' || rel.status === 'truce' || rel.status === 'vassal';
      if (betrayal) {
        working = setRelationWar(working, actingFactionId, targetFactionId, BETRAYAL_WAR_VALUE_DELTA);
        // 背盟／毀約：其餘對象關係各 −5（失信於歐亞）
        for (const otherId of Object.keys(state.factions)) {
          if (otherId === actingFactionId || otherId === targetFactionId) continue;
          const otherRel = getRelation(working, actingFactionId, otherId);
          working = withRelation(working, actingFactionId, otherId, {
            value: otherRel.value - 5,
          });
        }
        logText = `「${actingFaction.name}」背棄與「${target.name}」的${rel.status === 'allied' ? '同盟' : rel.status === 'truce' ? '停戰協定' : '宗藩關係'}，悍然宣戰！歐亞各國對「${actingFaction.name}」的信任下降（其餘關係 −5），貿易協定立即失效。`;
        message = `已對「${target.name}」宣戰！此舉視為背盟／毀約（關係 −60），歐亞各國的關係各 −5。`;
      } else {
        working = setRelationWar(working, actingFactionId, targetFactionId, FORMAL_DECLARE_WAR_VALUE_DELTA);
        logText = `「${actingFaction.name}」向「${target.name}」正式宣戰！`;
        message = `已對「${target.name}」正式宣戰（關係 −40）。`;
      }
      break;
    }
  }

  // Phase 3C-5：玩家宣戰紀錄——被玩家宣戰的 AI 勢力，下季依實力決定
  // 議和或反擊（見 aiDiplomacy.ts decideAiDiplomacy 的戰敗求和）。
  // 經由攻擊自動宣戰者，由 applyAttackDeclaration 同口徑記錄。
  if (action === 'declare_war' && actingFactionId === state.playerFactionId) {
    working = {
      ...working,
      playerDeclaredWars: {
        ...(working.playerDeclaredWars ?? {}),
        [targetFactionId]: state.turn,
      },
    };
  }

  const finalRel = getRelation(working, actingFactionId, targetFactionId);
  const finalState: GameState = {
    ...working,
    logs: appendLog(working.logs, createLog(working.year, working.season, logText, 'info')),
  };
  return {
    ok: true,
    state: finalState,
    action,
    chance,
    roll,
    success,
    relationValue: finalRel.value,
    status: finalRel.status,
    message,
  };
}

/**
 * 玩家決定是否接受敵對勢力提出的外交停戰請求。
 * - accept = true：雙方停戰 truceTurns 季、關係 +10，玩家收受 offeredGold 賠款。
 * - accept = false：維持交戰狀態，關係 -5。
 */
export function resolveTruceProposal(
  state: GameState,
  proposalId: string,
  accept: boolean
): ActionResult {
  const queue = state.pendingTruceProposals ?? [];
  const proposal = queue.find((p) => p.id === proposalId);
  if (!proposal) return { state, ok: false, error: '找不到指定的停戰請求。' };

  const playerId = state.playerFactionId;
  const playerFaction = state.factions[playerId];
  const proposerFaction = state.factions[proposal.proposerFactionId];
  const remaining = queue.filter((p) => p.id !== proposalId);

  let working: GameState = {
    ...state,
    pendingTruceProposals: remaining,
  };

  if (!playerFaction || !proposerFaction) {
    return { state: working, ok: true };
  }

  const rel = getRelation(working, proposal.proposerFactionId, playerId);
  let logText: string;

  if (accept) {
    working = {
      ...working,
      factions: {
        ...working.factions,
        [playerId]: {
          ...playerFaction,
          gold: playerFaction.gold + proposal.offeredGold,
        },
      },
    };
    working = withRelation(working, proposal.proposerFactionId, playerId, {
      status: 'truce',
      truceUntilTurn: state.turn + proposal.truceTurns,
      value: rel.value + 10,
      lastDiplomacyTurn: state.turn,
    });
    logText = `「${playerFaction.name}」同意「${proposerFaction.name}」的停戰請求，雙方停戰 ${proposal.truceTurns} 季（獲議和金 ${proposal.offeredGold}，關係 +10）。`;
  } else {
    working = withRelation(working, proposal.proposerFactionId, playerId, {
      status: 'war',
      value: rel.value - 5,
      lastDiplomacyTurn: state.turn,
    });
    logText = `「${playerFaction.name}」拒絕了「${proposerFaction.name}」的停戰請求，雙方繼續交戰（關係 −5）。`;
  }

  return {
    ok: true,
    state: {
      ...working,
      logs: appendLog(working.logs, createLog(working.year, working.season, logText, 'info')),
    },
  };
}

/* ---------------- 策略命令 10 項（Phase 3C-2） ---------------- */

/**
 * 以下數字除基準公式外皆為 Phase 3C-2 補寫（SPEC §4.4 原只有 10 個名稱
 * 與一條基準公式，無每項代價／效果）。
 *
 * 基準公式（SPEC 原有，照用）：
 *   clamp(20% + (我方智謀 - 敵方智謀) × 1.8% + 特技加成 - 忠誠防禦, 10%, 92%)
 * 敵方智謀：對武將目標用該武將智謀；對都市目標用該城太守智謀，無太守
 * 用該勢力君主智謀；對勢力目標用該勢力軍師智謀，無軍師用君主智謀。
 * 特技加成（補的數字）：執行武將具「策士」＋10%、「奇謀」＋10%、
 * 「外交」＋5%，可疊加。忠誠防禦（補的數字）：只用於針對武將的命令
 * （離間、暗殺）——目標武將忠誠 ≥90 時 -20%、75–89 時 -10%、其餘 0%。
 * 另：暗殺成功率額外 -15%（補的數字）；斡耳朵目標離間／反間成功率
 * -20%（SPEC §2.3「忠誠不易受離間」的效果接點）；反間計防禦生效中
 * 的對象，對其策略成功率 -10%。
 */
export const STRATEGY_BASE_CHANCE = 20;
export const STRATEGY_MIN_CHANCE = 10;
export const STRATEGY_MAX_CHANCE = 92;
export const STRATEGY_SPY_COST = 80;
export const STRATEGY_RUMOR_COST = 100;
export const STRATEGY_SOW_DISCORD_COST = 150;
export const STRATEGY_INFILTRATE_COST = 200;
export const STRATEGY_BURN_FOOD_COST = 120;
export const STRATEGY_WRECK_CITY_COST = 150;
export const STRATEGY_INCITE_REVOLT_COST = 100;
export const STRATEGY_CUT_TRADE_COST = 150;
export const STRATEGY_ASSASSINATE_COST = 300;
export const STRATEGY_COUNTER_SPY_COST = 120;
/** 內應開門：成功後城門弱化持續季數（8 季內有效）。 */
export const STRATEGY_SABOTAGE_SEASONS = 8;
export const STRATEGY_SABOTAGE_TURNS = STRATEGY_SABOTAGE_SEASONS * TURNS_PER_SEASON;
/** 內應開門：下一次攻城戰的城門初始 HP（基準 300 不動，只改本次初始值）。 */
export const SABOTAGED_GATE_HP = 200;
/** 切斷商路／反間計防禦持續季數。 */
export const STRATEGY_TRADE_BLOCK_SEASONS = 4;
export const STRATEGY_TRADE_BLOCK_TURNS = STRATEGY_TRADE_BLOCK_SEASONS * TURNS_PER_SEASON;
export const STRATEGY_COUNTER_INTEL_SEASONS = 4;
export const STRATEGY_COUNTER_INTEL_TURNS = STRATEGY_COUNTER_INTEL_SEASONS * TURNS_PER_SEASON;
/** 燒糧奇襲成功時扣糧（不扣到負數）。 */
export const STRATEGY_BURN_FOOD_AMOUNT = 400;

export type StrategyAction =
  | 'spy'
  | 'rumor'
  | 'sow_discord'
  | 'infiltrate'
  | 'burn_food'
  | 'wreck_city'
  | 'incite_revolt'
  | 'cut_trade'
  | 'assassinate'
  | 'counter_spy';

export const STRATEGY_ACTION_LABELS: Record<StrategyAction, string> = {
  spy: '密探偵察',
  rumor: '散播流言',
  sow_discord: '離間計',
  infiltrate: '內應開門',
  burn_food: '燒糧奇襲',
  wreck_city: '破城破壞',
  incite_revolt: '煽動民變',
  cut_trade: '切斷商路',
  assassinate: '暗殺行動',
  counter_spy: '反間計',
};

export const STRATEGY_ACTION_COSTS: Record<StrategyAction, number> = {
  spy: STRATEGY_SPY_COST,
  rumor: STRATEGY_RUMOR_COST,
  sow_discord: STRATEGY_SOW_DISCORD_COST,
  infiltrate: STRATEGY_INFILTRATE_COST,
  burn_food: STRATEGY_BURN_FOOD_COST,
  wreck_city: STRATEGY_WRECK_CITY_COST,
  incite_revolt: STRATEGY_INCITE_REVOLT_COST,
  cut_trade: STRATEGY_CUT_TRADE_COST,
  assassinate: STRATEGY_ASSASSINATE_COST,
  counter_spy: STRATEGY_COUNTER_SPY_COST,
};

/** 針對都市的命令。 */
export const STRATEGY_CITY_ACTIONS: StrategyAction[] = [
  'rumor',
  'infiltrate',
  'burn_food',
  'wreck_city',
  'incite_revolt',
];
/** 針對武將的命令。 */
export const STRATEGY_GENERAL_ACTIONS: StrategyAction[] = [
  'sow_discord',
  'assassinate',
  'counter_spy',
];

export interface StrategyParams {
  action: StrategyAction;
  targetFactionId: string;
  /** 執行武將（必填）：須為我方現役閒置武將，駐紮於任一我方都市。 */
  executorGeneralId: string;
  /** 目標都市（針對都市的命令用）：須為目標勢力的都市。 */
  targetCityId?: string;
  /** 目標武將（針對武將的命令用）：須為目標勢力的現役武將。 */
  targetGeneralId?: string;
  /** 擲骰種子（未給時以當下時間＋回合數衍生；測試傳固定種子可重現）。 */
  seed?: number;
}

/** 密探偵察回傳的情報：成功為完整情報，失敗為模糊情報（僅都市數）。 */
export interface StrategyIntel {
  cities: number;
  gold?: number;
  food?: number;
  units?: number;
  relationValue?: number;
  vague: boolean;
}

export type StrategyResult = ActionResult & {
  action: StrategyAction;
  /** 擲骰成功率 %。 */
  chance: number;
  /** 0–100 擲骰值（小數 1 位）。 */
  roll: number | null;
  success: boolean;
  relationValue: number;
  status: RelationStatus;
  /** 給 UI／toast 的一句結果說明（密探成功時含情報摘要）。 */
  message: string;
  /** 密探偵察的情報（其餘命令為 undefined）。 */
  intel?: StrategyIntel;
};

export interface StrategyChanceBreakdown {
  /** 基準成功率 20%（SPEC 原有）。 */
  base: number;
  /** 執行武將智謀（有效智謀，計寶物加成）。 */
  myIntellect: number;
  /** 敵方智謀（依目標種類取太守／軍師／君主／目標武將）。 */
  enemyIntellect: number;
  /** 智謀差加成（我方智謀 − 敵方智謀）× 1.8%（SPEC 原有）。 */
  intellectBonus: number;
  /** 特技加成（補的數字）：策士 +10%、奇謀 +10%、外交 +5%，可疊加。 */
  traitBonus: number;
  /** 忠誠防禦（補的數字）：離間／暗殺專用，忠誠 ≥90 時 -20%、75–89 時 -10%。 */
  loyaltyDefense: number;
  /** 斡耳朵減免（SPEC §2.3 接點）：離間／反間的目標具斡耳朵時 -20%。 */
  ordoPenalty: number;
  /** 暗殺額外難度（補的數字）：暗殺行動 -15%。 */
  assassinPenalty: number;
  /** 反間計防禦（目標勢力 4 季內反間防禦生效中時 -10%）。 */
  counterIntelPenalty: number;
  /** 下限 10%（SPEC 原有）。 */
  floor: number;
  /** 上限 92%（SPEC 原有）。 */
  cap: number;
  /** 合計（已夾在 10%～92%）。 */
  total: number;
}

/** 該勢力的君主武將（isRuler；找不到時回傳 undefined）。 */
function getFactionRulerGeneral(state: GameState, factionId: string): General | undefined {
  return Object.values(state.generals).find(
    (g) => g.factionId === factionId && g.isRuler && g.status === 'active'
  );
}

/**
 * 策略命令的敵方智謀（有效智謀，計寶物加成）：
 * - 對武將目標（離間／暗殺／反間）：該武將智謀；
 * - 對都市目標（流言／內應／燒糧／破城／民變）：該城太守智謀，無太守用該勢力君主智謀；
 * - 對勢力目標（密探／切斷商路）：該勢力軍師智謀，無軍師用君主智謀。
 * 找不到對照武將時以 50 計（不擋住成功率顯示）。
 */
export function getStrategyEnemyIntellect(
  state: GameState,
  action: StrategyAction,
  targetFactionId: string,
  targetCityId?: string,
  targetGeneralId?: string
): number {
  const eff = (g: General | undefined): number | null =>
    g ? getEffectiveGeneralStats(state, g).intellect : null;
  if (STRATEGY_GENERAL_ACTIONS.includes(action)) {
    const target = targetGeneralId ? state.generals[targetGeneralId] : undefined;
    return eff(target) ?? 50;
  }
  if (STRATEGY_CITY_ACTIONS.includes(action)) {
    const city = targetCityId ? state.cities[targetCityId] : undefined;
    const governor =
      city?.governorGeneralId ? state.generals[city.governorGeneralId] : undefined;
    return (
      eff(governor) ??
      eff(getFactionRulerGeneral(state, targetFactionId)) ??
      50
    );
  }
  const faction = state.factions[targetFactionId];
  const advisor =
    faction?.advisorGeneralId ? state.generals[faction.advisorGeneralId] : undefined;
  return (
    eff(advisor) ??
    eff(getFactionRulerGeneral(state, targetFactionId)) ??
    50
  );
}

/** 忠誠防禦（補的數字）：只用於離間／暗殺，目標武將忠誠 ≥90 時 -20%、75–89 時 -10%。 */
function getLoyaltyDefense(action: StrategyAction, targetLoyalty?: number): number {
  if (action !== 'sow_discord' && action !== 'assassinate') return 0;
  if (targetLoyalty === undefined) return 0;
  if (targetLoyalty >= 90) return -20;
  if (targetLoyalty >= 75) return -10;
  return 0;
}

/**
 * 策略成功率明細（%）：基準公式為 SPEC 原有，
 * 特技加成／忠誠防禦／暗殺 -15%／斡耳朵 -20% 為本批補寫的數字。
 */
export function getStrategyChanceBreakdown(
  state: GameState,
  action: StrategyAction,
  targetFactionId: string,
  executorGeneralId?: string,
  targetCityId?: string,
  targetGeneralId?: string
): StrategyChanceBreakdown {
  const executor = executorGeneralId ? state.generals[executorGeneralId] : undefined;
  const myIntellect = executor ? getEffectiveGeneralStats(state, executor).intellect : 0;
  const enemyIntellect = getStrategyEnemyIntellect(
    state,
    action,
    targetFactionId,
    targetCityId,
    targetGeneralId
  );
  const intellectBonus = (myIntellect - enemyIntellect) * 1.8;
  let traitBonus = 0;
  if (executor?.traits.includes('策士')) traitBonus += 10;
  if (executor?.traits.includes('奇謀')) traitBonus += 10;
  if (executor?.traits.includes('外交')) traitBonus += 5;
  const targetGeneral = targetGeneralId ? state.generals[targetGeneralId] : undefined;
  const loyaltyDefense = getLoyaltyDefense(action, targetGeneral?.loyalty);
  const ordoPenalty =
    (action === 'sow_discord' || action === 'counter_spy') &&
    targetGeneral?.traits.includes('斡耳朵')
      ? -20
      : 0;
  const assassinPenalty = action === 'assassinate' ? -15 : 0;
  const actingFactionId = executor?.factionId ?? state.playerFactionId;
  const counterIntelPenalty = hasActiveCounterIntel(state, actingFactionId, targetFactionId)
    ? -10
    : 0;
  const raw =
    STRATEGY_BASE_CHANCE +
    intellectBonus +
    traitBonus +
    loyaltyDefense +
    ordoPenalty +
    assassinPenalty +
    counterIntelPenalty;
  const total =
    Math.round(clamp(raw, STRATEGY_MIN_CHANCE, STRATEGY_MAX_CHANCE) * 10) / 10;
  return {
    base: STRATEGY_BASE_CHANCE,
    myIntellect,
    enemyIntellect,
    intellectBonus: Math.round(intellectBonus * 10) / 10,
    traitBonus,
    loyaltyDefense,
    ordoPenalty,
    assassinPenalty,
    counterIntelPenalty,
    floor: STRATEGY_MIN_CHANCE,
    cap: STRATEGY_MAX_CHANCE,
    total,
  };
}

export function calculateStrategyChance(
  state: GameState,
  action: StrategyAction,
  targetFactionId: string,
  executorGeneralId?: string,
  targetCityId?: string,
  targetGeneralId?: string
): number {
  return getStrategyChanceBreakdown(
    state,
    action,
    targetFactionId,
    executorGeneralId,
    targetCityId,
    targetGeneralId
  ).total;
}

/**
 * 策略命令的目標守門（與攻擊不同：策略永不自動宣戰）：
 * 僅可對非同盟、非停戰期的他勢力使用；同盟／停戰對象拒絕；
 * 附庸對宗主、宗主對附庸亦不可用。交戰中與中立皆可。
 */
export function getStrategyTargetBlockReason(
  state: GameState,
  actingFactionId: string,
  targetFactionId: string
): string | null {
  if (actingFactionId === targetFactionId) return '不能對自己的勢力使用策略命令。';
  const rel = getRelation(state, actingFactionId, targetFactionId);
  if (rel.status === 'allied') return '同盟期間不得對盟友使用策略命令。';
  if (rel.status === 'truce' && state.turn < (rel.truceUntilTurn ?? 0)) {
    return '停戰期間不得對其使用策略命令。';
  }
  if (rel.status === 'vassal') return '宗主與附庸之間不得使用策略命令。';
  return null;
}

/**
 * 策略命令可用性檢查（供 UI 顯示不可用原因；performStrategy 共用同一份檢查）。
 * 不含擲骰：只檢查執行武將、每季限制、資金、目標守門與各命令的目標條件。
 */
export function canPerformStrategy(
  state: GameState,
  action: StrategyAction,
  targetFactionId: string,
  executorGeneralId?: string,
  targetCityId?: string,
  targetGeneralId?: string
): { allowed: boolean; reason?: string; chance?: number } {
  if (!executorGeneralId) {
    return { allowed: false, reason: '須指派執行武將（駐紮我方都市的閒置武將）。' };
  }
  const execCheck = validateDiplomacyExecutor(state, executorGeneralId, '策略');
  if (!execCheck.ok || !execCheck.executor) {
    return { allowed: false, reason: execCheck.error };
  }
  const actingFactionId = execCheck.executor.factionId!;
  const target = state.factions[targetFactionId];
  if (!target) return { allowed: false, reason: '找不到目標勢力。' };
  const block = getStrategyTargetBlockReason(state, actingFactionId, targetFactionId);
  if (block) return { allowed: false, reason: block };
  const rel = getRelation(state, actingFactionId, targetFactionId);
  if (
    rel.lastStrategyTurn !== undefined &&
    getSeasonBucket(rel.lastStrategyTurn) === getSeasonBucket(state.turn)
  ) {
    return { allowed: false, reason: `本季已對「${target.name}」用過策略命令，請下一季再來。` };
  }
  const cost = STRATEGY_ACTION_COSTS[action];
  const actingFaction = state.factions[actingFactionId];
  if (actingFaction && actingFaction.gold < cost) {
    return { allowed: false, reason: `資金不足（需要 金${cost}）。` };
  }
  if (STRATEGY_CITY_ACTIONS.includes(action)) {
    if (!targetCityId) return { allowed: false, reason: '須指定目標勢力的一座都市。' };
    const city = state.cities[targetCityId];
    if (!city) return { allowed: false, reason: '找不到目標都市。' };
    if (city.factionId !== targetFactionId) {
      return { allowed: false, reason: `「${city.name}」不屬於「${target.name}」。` };
    }
  }
  if (STRATEGY_GENERAL_ACTIONS.includes(action)) {
    if (!targetGeneralId) return { allowed: false, reason: '須指定目標勢力的一名武將。' };
    const general = state.generals[targetGeneralId];
    if (!general) return { allowed: false, reason: '找不到目標武將。' };
    if (general.status !== 'active' || general.factionId !== targetFactionId) {
      return {
        allowed: false,
        reason: `「${general.name}」不是「${target.name}」的現役武將。`,
      };
    }
    if (action === 'assassinate' && general.isRuler) {
      return { allowed: false, reason: '君主不可暗殺。' };
    }
    // Phase 3C 使用者追加決定：君主與一門忠誠固定 100，不可離間／反間。
    if ((action === 'sow_discord' || action === 'counter_spy') && isLoyaltyExempt(general)) {
      return {
        allowed: false,
        reason: `「${general.name}」為${general.isRuler ? '君主' : '一門'}，忠誠固定為 100，不可離間。`,
      };
    }
  }
  const chance = calculateStrategyChance(
    state,
    action,
    targetFactionId,
    executorGeneralId,
    targetCityId,
    targetGeneralId
  );
  return { allowed: true, chance };
}

/** 內應開門的城門初始 HP（該城買通有效期內為 200，否則為基準 300）。 */
export function getSiegeGateHp(state: GameState, cityId: string | null): number {
  const city = cityId ? state.cities[cityId] : undefined;
  if (
    city?.sabotagedUntilTurn !== undefined &&
    state.turn < city.sabotagedUntilTurn
  ) {
    return SABOTAGED_GATE_HP;
  }
  return SIEGE_GATE_MAX_HP;
}

/** 內應買通剩餘季數（未買通或已到期為 0）。 */
export function getSabotageTurnsLeft(state: GameState, cityId: string): number {
  const city = state.cities[cityId];
  if (!city?.sabotagedUntilTurn) return 0;
  return Math.max(0, city.sabotagedUntilTurn - state.turn);
}

/**
 * 消耗內應買通標記：對該城開打攻城戰時呼叫（只影響該城下一次攻城戰，
 * 用掉後清除；未買通時回傳原狀態）。由 App 的開戰入口與
 * resolvePendingBattle（AI 對 AI 自動結算）呼叫。
 */
export function consumeCitySabotage(state: GameState, cityId: string | null): GameState {
  if (!cityId) return state;
  const city = state.cities[cityId];
  if (!city?.sabotagedUntilTurn) return state;
  return {
    ...state,
    cities: {
      ...state.cities,
      [cityId]: { ...city, sabotagedUntilTurn: undefined },
    },
  };
}

/**
 * 執行策略命令（10 項）。費用無論成敗皆扣除；每對對象每季限 1 次
 * （成功與失敗皆計次，與外交的 lastDiplomacyTurn 獨立計數）。
 * 擲骰走既有種子 RNG，不用 Math.random；未傳 seed 時以當下時間＋
 * 回合數衍生。策略永不自動宣戰：成功與失敗皆只扣關係值（見各項，
 * 未明寫成功關係變化者成功時扣關係為補的數字），關係值夾在 -100～100。
 */
export function performStrategy(state: GameState, params: StrategyParams): StrategyResult {
  const { action, targetFactionId } = params;
  const fail = (error: string, chance = 0): StrategyResult => ({
    state,
    ok: false,
    error,
    action,
    chance,
    roll: null,
    success: false,
    relationValue: 0,
    status: 'neutral',
    message: error,
  });

  if (!params.executorGeneralId) {
    return fail('須指派執行武將（駐紮我方都市的閒置武將）。');
  }
  const execCheck = validateDiplomacyExecutor(state, params.executorGeneralId, '策略');
  if (!execCheck.ok || !execCheck.executor) {
    return fail(execCheck.error ?? '執行武將不符合條件。');
  }
  const executor = execCheck.executor;
  const actingFactionId = executor.factionId!;
  const actingFaction = state.factions[actingFactionId];
  const target = state.factions[targetFactionId];
  if (!actingFaction) return fail('找不到我方勢力。');
  if (!target) return fail('找不到目標勢力。');

  const availability = canPerformStrategy(
    state,
    action,
    targetFactionId,
    params.executorGeneralId,
    params.targetCityId,
    params.targetGeneralId
  );
  if (!availability.allowed) {
    return fail(availability.reason ?? '無法執行此策略命令。', availability.chance ?? 0);
  }

  const rel = getRelation(state, actingFactionId, targetFactionId);
  const cost = STRATEGY_ACTION_COSTS[action];
  const chance = calculateStrategyChance(
    state,
    action,
    targetFactionId,
    params.executorGeneralId,
    params.targetCityId,
    params.targetGeneralId
  );

  const rng = seededRandom(params.seed ?? Date.now() + state.turn * 997);
  const roll = Math.round(rng() * 1000) / 10;
  const success = roll < chance;

  // 先扣費、記下本季已用（成敗皆計次）
  let working: GameState = {
    ...state,
    factions: {
      ...state.factions,
      [actingFactionId]: { ...actingFaction, gold: actingFaction.gold - cost },
    },
  };
  working = withRelation(working, actingFactionId, targetFactionId, {
    lastStrategyTurn: state.turn,
  });

  let logText = '';
  let message = '';
  let intel: StrategyIntel | undefined;

  const applyValue = (delta: number) => {
    const cur = getRelation(working, actingFactionId, targetFactionId);
    working = withRelation(working, actingFactionId, targetFactionId, {
      value: cur.value + delta,
    });
  };
  const applyCity = (cityId: string, patch: Partial<City>) => {
    const city = working.cities[cityId];
    if (!city) return;
    working = { ...working, cities: { ...working.cities, [cityId]: { ...city, ...patch } } };
  };

  const targetCity = params.targetCityId ? state.cities[params.targetCityId] : undefined;
  const targetGeneral = params.targetGeneralId
    ? state.generals[params.targetGeneralId]
    : undefined;
  // 斡耳朵減免（SPEC §2.3 接點）：目標具斡耳朵時，離間成功忠誠只 -7、
  // 反間成功忠誠只 -6（皆為減半取整）。
  const targetHasOrdo = targetGeneral?.traits.includes('斡耳朵') ?? false;

  switch (action) {
    case 'spy': {
      const cityCount = countFactionCities(state, targetFactionId);
      if (success) {
        const unitCount = Object.values(state.units).filter(
          (u) => u.factionId === targetFactionId
        ).length;
        intel = {
          cities: cityCount,
          gold: target.gold,
          food: target.food,
          units: unitCount,
          relationValue: rel.value,
          vague: false,
        };
        logText = `「${actingFaction.name}」密探偵察「${target.name}」成功（金 ${cost}）：${cityCount} 城、金 ${target.gold}、糧 ${target.food}、部隊 ${unitCount} 支、與我方關係 ${rel.value}。`;
        message = `偵察成功！「${target.name}」：${cityCount} 城、金 ${target.gold}、糧 ${target.food}、部隊 ${unitCount} 支、關係 ${rel.value}。`;
      } else {
        intel = { cities: cityCount, vague: true };
        applyValue(-5);
        logText = `「${actingFaction.name}」密探偵察「${target.name}」失敗，只探得對方約有 ${cityCount} 座都市（金 ${cost}），關係 −5。`;
        message = `偵察失敗，只探得「${target.name}」約有 ${cityCount} 座都市（關係 −5）。`;
      }
      break;
    }
    case 'rumor': {
      const city = targetCity!;
      if (success) {
        applyCity(city.id, { loyalty: clamp(city.loyalty - 8, 0, 100) });
        applyValue(-10);
        logText = `「${actingFaction.name}」在「${city.name}」散播流言得逞（金 ${cost}），該城市民忠 −8，關係 −10。`;
        message = `流言得逞！「${city.name}」民忠 −8（關係 −10）。`;
      } else {
        applyValue(-15);
        logText = `「${actingFaction.name}」在「${city.name}」散播流言敗露（金 ${cost}），關係 −15。`;
        message = `流言敗露！「${target.name}」識破了流言（關係 −15）。`;
      }
      break;
    }
    case 'sow_discord': {
      const general = targetGeneral!;
      if (success) {
        const drop = targetHasOrdo ? 7 : 15;
        working = {
          ...working,
          generals: {
            ...working.generals,
            [general.id]: {
              ...general,
              // clampGeneralLoyalty：君主／一門忠誠固定 100，離間對其無效
              // （可用性已在 canPerformStrategy 擋下，此處為防禦性夾限）。
              loyalty: clampGeneralLoyalty(general, general.loyalty - drop),
            },
          },
        };
        applyValue(-10);
        logText = targetHasOrdo
          ? `「${actingFaction.name}」離間「${general.name}」（${target.name}）得逞，但其具斡耳朵、忠誠只 −7（金 ${cost}），關係 −10。`
          : `「${actingFaction.name}」離間「${general.name}」（${target.name}）得逞（金 ${cost}），其忠誠 −15，關係 −10。`;
        message = targetHasOrdo
          ? `離間得逞！但「${general.name}」具斡耳朵，忠誠只 −7（關係 −10）。`
          : `離間得逞！「${general.name}」忠誠 −15（關係 −10）。`;
      } else {
        applyValue(-15);
        logText = `「${actingFaction.name}」離間「${general.name}」（${target.name}）失敗（金 ${cost}），關係 −15。`;
        message = `離間失敗，「${general.name}」不為所動（關係 −15）。`;
      }
      break;
    }
    case 'infiltrate': {
      const city = targetCity!;
      if (success) {
        applyCity(city.id, {
          defense: clamp(city.defense - 20, 0, 100),
          sabotagedUntilTurn: state.turn + STRATEGY_SABOTAGE_TURNS,
        });
        applyValue(-10);
        logText = `「${actingFaction.name}」買通「${city.name}」內應（金 ${cost}）：該城城防 −20，${STRATEGY_SABOTAGE_SEASONS} 季內下一次攻城戰城門初始 HP 由 300 降為 200；關係 −10。`;
        message = `內應已買通！「${city.name}」城防 −20，下次攻城城門 HP 200（${STRATEGY_SABOTAGE_SEASONS} 季內有效，關係 −10）。`;
      } else {
        applyValue(-20);
        logText = `「${actingFaction.name}」收買「${city.name}」內應失敗（金 ${cost}），關係 −20。`;
        message = `收買內應失敗（關係 −20）。`;
      }
      break;
    }
    case 'burn_food': {
      if (success) {
        const before = target.food;
        const after = Math.max(0, before - STRATEGY_BURN_FOOD_AMOUNT);
        working = {
          ...working,
          factions: {
            ...working.factions,
            [targetFactionId]: { ...target, food: after },
          },
        };
        applyValue(-10);
        logText = `「${actingFaction.name}」燒燬「${target.name}」糧草得逞（金 ${cost}），對方糧 ${before} → ${after}，關係 −10。`;
        message = `燒糧得逞！「${target.name}」糧 −${before - after}（關係 −10）。`;
      } else {
        applyValue(-15);
        logText = `「${actingFaction.name}」燒糧奇襲「${target.name}」失敗（金 ${cost}），關係 −15。`;
        message = `燒糧失敗，奇襲隊無功而返（關係 −15）。`;
      }
      break;
    }
    case 'wreck_city': {
      const city = targetCity!;
      if (success) {
        const popAfter = Math.max(1000, Math.round(city.population * 0.95));
        applyCity(city.id, {
          defense: clamp(city.defense - 15, 0, 100),
          population: popAfter,
        });
        applyValue(-10);
        logText = `「${actingFaction.name}」破壞「${city.name}」得逞（金 ${cost}）：城防 −15、人口 ${city.population} → ${popAfter}，關係 −10。`;
        message = `破壞得逞！「${city.name}」城防 −15、人口 −5%（關係 −10）。`;
      } else {
        applyValue(-15);
        logText = `「${actingFaction.name}」破壞「${city.name}」失敗（金 ${cost}），關係 −15。`;
        message = `破壞失敗，破壞隊被擒（關係 −15）。`;
      }
      break;
    }
    case 'incite_revolt': {
      const city = targetCity!;
      if (success) {
        const loyaltyAfter = clamp(city.loyalty - 12, 0, 100);
        let revolt = false;
        let popAfter = city.population;
        let defenseAfter = city.defense;
        if (loyaltyAfter < 45) {
          revolt = true;
          popAfter = Math.max(1000, Math.round(city.population * 0.92));
          defenseAfter = clamp(city.defense - 5, 0, 100);
        }
        applyCity(city.id, {
          loyalty: loyaltyAfter,
          population: popAfter,
          defense: defenseAfter,
        });
        applyValue(-10);
        logText = revolt
          ? `「${actingFaction.name}」在「${city.name}」煽動民變得逞（金 ${cost}）：民忠 −12 至 ${loyaltyAfter}，觸發民變——人口 −8%、城防再 −5；關係 −10。`
          : `「${actingFaction.name}」在「${city.name}」煽動民變得逞（金 ${cost}）：民忠 −12，關係 −10。`;
        message = revolt
          ? `民變爆發！「${city.name}」民忠 −12（至 ${loyaltyAfter}）、人口 −8%、城防再 −5（關係 −10）。`
          : `煽動得逞！「${city.name}」民忠 −12（關係 −10）。`;
      } else {
        applyValue(-15);
        logText = `「${actingFaction.name}」在「${city.name}」煽動民變失敗（金 ${cost}），關係 −15。`;
        message = `煽動失敗，民變未起（關係 −15）。`;
      }
      break;
    }
    case 'cut_trade': {
      if (success) {
        working = withRelation(working, actingFactionId, targetFactionId, {
          tradeBlockUntilTurn: state.turn + STRATEGY_TRADE_BLOCK_TURNS,
          tradeBlockTarget: targetFactionId,
        });
        applyValue(-10);
        logText = `「${actingFaction.name}」切斷「${target.name}」商路得逞（金 ${cost}）：${STRATEGY_TRADE_BLOCK_SEASONS} 季內對方所有商隊利潤 −50%；關係 −10。`;
        message = `切斷商路得逞！「${target.name}」商隊利潤 −50%（${STRATEGY_TRADE_BLOCK_SEASONS} 季，關係 −10）。`;
      } else {
        applyValue(-15);
        logText = `「${actingFaction.name}」切斷「${target.name}」商路失敗（金 ${cost}），關係 −15。`;
        message = `切斷商路失敗（關係 −15）。`;
      }
      break;
    }
    case 'assassinate': {
      const general = targetGeneral!;
      if (success) {
        // 目標死亡：status 改 deceased、deathYear 改當年（君主已在檢查時拒絕）。
        // 若為太守／軍師，一併撤除其職務（與下野／改屬的既有清理口徑一致）；
        // 若為部隊帶隊武將，不在本函式內直接解散部隊，照既有規則由季末
        // disbandLeaderlessUnits 掃描處理。
        const generalsNext: Record<string, General> = {
          ...working.generals,
          [general.id]: { ...general, status: 'deceased', deathYear: state.year },
        };
        let citiesNext = { ...working.cities };
        for (const c of Object.values(citiesNext)) {
          if (c.governorGeneralId === general.id) {
            citiesNext[c.id] = { ...c, governorGeneralId: null };
          }
        }
        let factionsNext = { ...working.factions };
        const targetFaction = factionsNext[targetFactionId];
        if (targetFaction?.advisorGeneralId === general.id) {
          factionsNext[targetFactionId] = { ...targetFaction, advisorGeneralId: null };
        }
        working = {
          ...working,
          generals: generalsNext,
          cities: citiesNext,
          factions: factionsNext,
        };
        applyValue(-20);
        logText = `「${actingFaction.name}」暗殺「${general.name}」（${target.name}）得逞（金 ${cost}）！關係 −20。`;
        message = `暗殺得逞！「${general.name}」已死（關係 −20）。`;
      } else {
        applyValue(-25);
        logText = `「${actingFaction.name}」暗殺「${general.name}」（${target.name}）敗露（金 ${cost}），關係 −25。`;
        message = `暗殺敗露！「${target.name}」震怒（關係 −25）。`;
      }
      break;
    }
    case 'counter_spy': {
      const general = targetGeneral!;
      if (success) {
        const drop = targetHasOrdo ? 6 : 12;
        working = {
          ...working,
          generals: {
            ...working.generals,
            [general.id]: {
              ...general,
              // clampGeneralLoyalty：君主／一門忠誠固定 100，反間對其無效
              // （可用性已在 canPerformStrategy 擋下，此處為防禦性夾限）。
              loyalty: clampGeneralLoyalty(general, general.loyalty - drop),
            },
          },
        };
        working = withRelation(working, actingFactionId, targetFactionId, {
          counterIntelUntilTurn: state.turn + STRATEGY_COUNTER_INTEL_TURNS,
          counterIntelDefender: targetFactionId,
        });
        applyValue(-10);
        logText = targetHasOrdo
          ? `「${actingFaction.name}」反間「${general.name}」（${target.name}）得逞，但其具斡耳朵、忠誠只 −6（金 ${cost}）；「${target.name}」${STRATEGY_COUNTER_INTEL_SEASONS} 季內對我方策略成功率 −10%；關係 −10。`
          : `「${actingFaction.name}」反間「${general.name}」（${target.name}）得逞（金 ${cost}），其忠誠 −12；「${target.name}」${STRATEGY_COUNTER_INTEL_SEASONS} 季內對我方策略成功率 −10%；關係 −10。`;
        message = targetHasOrdo
          ? `反間得逞！但「${general.name}」具斡耳朵，忠誠只 −6；「${target.name}」4 季內對我方策略 −10%（關係 −10）。`
          : `反間得逞！「${general.name}」忠誠 −12；「${target.name}」4 季內對我方策略 −10%（關係 −10）。`;
      } else {
        applyValue(-15);
        logText = `「${actingFaction.name}」反間「${general.name}」（${target.name}）失敗（金 ${cost}），關係 −15。`;
        message = `反間失敗（關係 −15）。`;
      }
      break;
    }
  }

  const finalRel = getRelation(working, actingFactionId, targetFactionId);
  const finalState: GameState = {
    ...working,
    logs: appendLog(working.logs, createLog(working.year, working.season, logText, 'info')),
  };
  return {
    ok: true,
    state: finalState,
    action,
    chance,
    roll,
    success,
    relationValue: finalRel.value,
    status: finalRel.status,
    message,
    ...(intel ? { intel } : {}),
  };
}

/**
 * Runs every Spring:
 * 1) Father–Son Age-15 Auto-Service Rule
 * 2) Historical Lifespan Aging, Death & Automatic Ruler Succession
 */
function processYearlyLifecycle(state: GameState, nextYear: number): GameState {
  const newGenerals: Record<string, General> = { ...state.generals };
  const newFactions = { ...state.factions };
  let logs = state.logs;
  // Phase 3C-4（SE-12 王室大婚）：本季出仕的王子記錄於此（回合數為新回合）。
  const encounterCounters: Record<string, number> = {
    ...(state.encounterCounters ?? {}),
  };
  // Phase 4（王室傳承）：待玩家抉擇的君主女兒（上一季未決斷者沿用，否則為 null）。
  let pendingDaughterChoice: PendingDaughterChoice | null =
    state.pendingDaughterChoice ?? null;
  // Phase 4：成年年齡（預設 15 歲；開局「快速成長」模式為 6 歲）——
  // 歷史父子與新生王室子嗣皆適用。
  const debutAge = getDebutAge(state);

  // 1. Coming-of-age at 15 years old
  for (const g of Object.values(newGenerals)) {
    if (g.status !== 'unborn') continue;
    if (nextYear - g.birthYear < debutAge) continue;

    // Phase 4（王室傳承）：後宮宴飲誕生的新生子嗣，不佔歷史名冊位置，
    // 出仕走王室分支，不與歷史父子出仕劇本衝突。
    if (g.isRoyalChild) {
      const childFaction = newFactions[g.factionId ?? ''];
      const factionAlive =
        !!childFaction &&
        Object.values(state.cities).some((c) => c.factionId === childFaction.id);
      if (!factionAlive) {
        // 勢力已滅：以在野身分登場（與歷史父子「父不在任則在野」同一口徑）。
        const father = g.fatherId ? newGenerals[g.fatherId] : undefined;
        const targetCityId =
          father?.cityId && state.cities[father.cityId] ? father.cityId : g.homeCityId;
        const cityName = state.cities[targetCityId]?.name ?? '各地';
        newGenerals[g.id] = {
          ...g,
          status: 'wandering',
          factionId: null,
          cityId: targetCityId,
        };
        logs = appendLog(
          logs,
          createLog(
            nextYear,
            'spring',
            `王室子嗣「${g.name}」年滿 ${debutAge} 歲，因所屬勢力已滅，於「${cityName}」在野登場！`,
            'info'
          )
        );
        continue;
      }
      if (g.gender === 'female') {
        // 君主女兒雙路線（SPEC §2.4.2）：玩家女兒留待玩家冊封，AI 女兒按
        // 既定規則自動選（智謀／武勇較高者 ≥78 走路線 A，否則走路線 B）。
        if (childFaction.id === state.playerFactionId) {
          if (!pendingDaughterChoice) {
            pendingDaughterChoice = { childId: g.id, factionId: childFaction.id };
          }
          // 留在 unborn，等玩家冊封；已有待決者時留待 resolveDaughterChoice
          // 鏈式接續（不必等到下一年春季）。
        } else {
          const tmp: GameState = {
            ...state,
            generals: newGenerals,
            factions: newFactions,
            logs,
            encounterCounters,
            pendingDaughterChoice,
          };
          const res = resolveDaughterChoice(tmp, g.id, decideDaughterRoute(g));
          if (res.ok) {
            for (const [id, gen] of Object.entries(res.state.generals)) {
              newGenerals[id] = gen;
            }
            if (!res.state.generals[g.id]) delete newGenerals[g.id];
            Object.assign(newFactions, res.state.factions);
            logs = res.state.logs;
            pendingDaughterChoice = res.state.pendingDaughterChoice ?? null;
          }
        }
        continue;
      }
      // 王子：隨出生勢力出仕（王室血脈屬勢力所有，父在位與否不影響；
      // 與歷史父子「父在野則子在野」不同，此為新生子嗣的王室口徑）。
      const father = g.fatherId ? newGenerals[g.fatherId] : undefined;
      const capital = getFactionCapital(state, childFaction.id);
      const targetCityId =
        father &&
        father.status === 'active' &&
        father.factionId === childFaction.id &&
        state.cities[father.cityId]
          ? father.cityId
          : (capital?.id ?? g.homeCityId);
      newGenerals[g.id] = {
        ...g,
        status: 'active',
        factionId: childFaction.id,
        cityId: targetCityId,
        loyalty: 100,
      };
      logs = appendLog(
        logs,
        createLog(
          nextYear,
          'spring',
          `「${childFaction.name}」王子「${g.name}」年滿 ${debutAge} 歲，出仕於${childFaction.name}！`,
          'milestone'
        )
      );
      encounterCounters[royalDebutCounterKey(childFaction.id)] = state.turn;
      continue;
    }

    if (g.fatherId && newGenerals[g.fatherId]) {
      const father = newGenerals[g.fatherId];
      const fatherFactionAlive =
        Boolean(father.factionId) &&
        Object.values(state.cities).some((c) => c.factionId === father.factionId);
      if (father.status === 'active' && father.factionId && newFactions[father.factionId] && fatherFactionAlive) {
        const targetFaction = newFactions[father.factionId];
        const targetCityId =
          father.cityId && state.cities[father.cityId] ? father.cityId : g.homeCityId;
        newGenerals[g.id] = {
          ...g,
          status: 'active',
          factionId: father.factionId,
          cityId: targetCityId,
          loyalty: g.role === 'royal' ? 100 : 95,
        };
        logs = appendLog(
          logs,
          createLog(
            nextYear,
            'spring',
            `${father.name}之子「${g.name}」年滿 ${debutAge} 歲，隨父出仕於${targetFaction.name}！`,
            'milestone'
          )
        );
      } else {
        const targetCityId =
          father.cityId && state.cities[father.cityId] ? father.cityId : g.homeCityId;
        const cityName = state.cities[targetCityId]?.name ?? '各地';
        newGenerals[g.id] = {
          ...g,
          status: 'wandering',
          factionId: null,
          role: 'wandering',
          isRuler: false,
          cityId: targetCityId,
        };
        logs = appendLog(
          logs,
          createLog(
            nextYear,
            'spring',
            `${father.name}之子「${g.name}」年滿 ${debutAge} 歲，因父不在任，於「${cityName}」在野登場！`,
            'info'
          )
        );
      }
    } else if (g.factionId && newFactions[g.factionId]) {
      const factionCities = Object.values(state.cities).filter((c) => c.factionId === g.factionId);
      if (factionCities.length === 0) {
        const fallbackCityId = state.cities[g.homeCityId]
          ? g.homeCityId
          : Object.keys(state.cities)[0] ?? g.homeCityId;
        newGenerals[g.id] = {
          ...g,
          status: 'wandering',
          factionId: null,
          role: 'wandering',
          isRuler: false,
          cityId: fallbackCityId,
        };
      } else {
        const cityId = state.cities[g.homeCityId]?.factionId === g.factionId
          ? g.homeCityId
          : factionCities[0].id;
        newGenerals[g.id] = {
          ...g,
          status: 'active',
          cityId,
        };
        if (g.factionId === state.playerFactionId) {
          logs = appendLog(
            logs,
            createLog(
              nextYear,
              'spring',
              `青年英才「${g.name}」成年出仕，駐紮於「${state.cities[cityId]?.name ?? '都城'}」。`,
              'milestone'
            )
          );
        }
      }
    } else {
      // 方案 A：無父連結且無固定勢力歸屬的自由歷史人才，成年後維持 unborn 留在隱藏人才池，
      // 必須透過「尋訪人才」發掘現身，避免每年春季自動全部冒出而掏空尋訪池。
      continue;
    }

    // Phase 3C-4（SE-12 王室大婚）：王子（男性王室武將）滿 15 歲出仕
    // （成為現役）記一筆，本季可能觸發慶典奇遇；在野登場不算出仕，不記。
    // state.turn 此時已是新回合（春季的回合數），與下季評估時的 turn 一致。
    const debuted = newGenerals[g.id];
    if (
      debuted.status === 'active' &&
      debuted.factionId &&
      g.role === 'royal' &&
      g.gender === 'male'
    ) {
      encounterCounters[royalDebutCounterKey(debuted.factionId)] = state.turn;
    }
  }

  // 2. Historical lifespan aging & succession
  let pendingCityCaptures = state.pendingCityCaptures;
  if (state.lifespanMode === 'historical') {
    const deceasedRulerFactions: string[] = [];
    const newlyDeceasedIds = new Set<string>();

    for (const g of Object.values(newGenerals)) {
      if (g.status !== 'active' && g.status !== 'wandering') continue;
      const lifespanBonus = g.treasureIds.reduce(
        (sum, tid) => sum + (state.treasures[tid]?.lifespanBonus ?? 0),
        0
      );
      if (nextYear < g.deathYear + lifespanBonus) continue;

      const wasRuler = g.isRuler && g.factionId;
      newlyDeceasedIds.add(g.id);
      newGenerals[g.id] = {
        ...g,
        status: 'deceased',
        isRuler: false,
      };

      if (wasRuler && g.factionId) {
        deceasedRulerFactions.push(g.factionId);
      }
      if (g.factionId === state.playerFactionId || wasRuler) {
        logs = appendLog(
          logs,
          createLog(
            nextYear,
            'spring',
            `${g.name}壽終辭世（享年 ${nextYear - g.birthYear} 歲）。`,
            'milestone'
          )
        );
      }
    }

    if (newlyDeceasedIds.size > 0 && pendingCityCaptures && pendingCityCaptures.length > 0) {
      pendingCityCaptures = pendingCityCaptures.map((cap) => ({
        ...cap,
        captives: cap.captives.map((c) =>
          // L12：待處置期間病故／壽終記為「已故」，不再借用「已放逐」。
          !c.resolved && newlyDeceasedIds.has(c.generalId) ? { ...c, resolved: 'deceased' as const } : c
        ),
      }));
    }

    for (const fid of deceasedRulerFactions) {
      const faction = newFactions[fid];
      if (!faction) continue;
      const candidates = Object.values(newGenerals).filter(
        (g) => g.factionId === fid && g.status === 'active'
      );
      const royals = candidates.filter((g) => g.role === 'royal');
      const pool = royals.length > 0 ? royals : candidates;
      pool.sort((a, b) => b.leadership - a.leadership);
      const heir = pool[0];
      if (heir) {
        newGenerals[heir.id] = {
          ...heir,
          isRuler: true,
          role: 'ruler',
          loyalty: 100,
        };
        newFactions[fid] = {
          ...faction,
          rulerName: heir.name,
          rulerPortraitUrl: heir.portraitUrl,
          // Phase 4（王室傳承）：王室繼承次數 +1。
          successionCount: (faction.successionCount ?? 0) + 1,
        };
        logs = appendLog(
          logs,
          createLog(
            nextYear,
            'spring',
            `「${faction.name}」由「${heir.name}」繼承大位，執掌江山！`,
            'milestone'
          )
        );
      }
    }
  }

  return {
    ...state,
    factions: newFactions,
    generals: newGenerals,
    encounterCounters,
    // Phase 4（王室傳承）：待玩家抉擇的君主女兒（本季新滿成年年齡者，或沿用未決斷者）。
    pendingDaughterChoice,
    ...(pendingCityCaptures ? { pendingCityCaptures } : {}),
    logs,
  };
}

export function endTurn(state: GameState): GameState {
  // 1. Run AI turns for non-player factions
  let working = runAiTurn(state);

  // 2. Advance active trade caravans & apply trade profits / culture diffusion
  working = advanceCaravans(working);

  // 3. Collect seasonal city income, pop growth, loyalty, and special building culture bonuses
  const curMonth = working.month ?? defaultMonthForSeason(working.season);
  const curHalfMonth = working.halfMonth ?? 'early';
  const shouldEvaluateSeasonal = isSeasonStartTurn(curMonth, curHalfMonth);
  const previewCal = advanceHalfMonth(working.year, curMonth, curHalfMonth);

  const newFactions = { ...working.factions };
  const newCities = { ...working.cities };

  let playerGoldDelta = 0;
  let playerFoodDelta = 0;
  const factionGoldIncome: Record<string, number> = {};
  const activeFactionIds = new Set(Object.values(working.cities).map((c) => c.factionId));
  const factionAtWar = new Set<string>();
  for (const fid of activeFactionIds) {
    for (const otherId of activeFactionIds) {
      if (otherId === fid) continue;
      if (getRelation(working, fid, otherId).status === 'war') {
        factionAtWar.add(fid);
        break;
      }
    }
  }
  const combatUnitsForSiegeCheck = Object.values(working.units).filter((u) => u.type !== 'worker');

  for (const city of Object.values(working.cities)) {
    const preview = calculateCityPreview(working, city.id);
    const faction = newFactions[city.factionId];
    if (faction) {
      newFactions[faction.id] = {
        ...faction,
        gold: Math.max(0, faction.gold + preview.goldIncome),
        food: Math.max(0, faction.food + preview.foodIncome),
      };
      factionGoldIncome[faction.id] = (factionGoldIncome[faction.id] ?? 0) + preview.goldIncome;
      if (faction.id === working.playerFactionId) {
        playerGoldDelta += preview.goldIncome;
        playerFoodDelta += preview.foodIncome;
      }
    }

    const loyaltyDelta =
      city.taxRate === 'low' ? 2 : city.taxRate === 'high' ? -3 : 0;
    // Phase 3C-4（SE-08 邊境疫病）：糧食消耗修正（foodIncome）生效期間，
    // 該勢力都市的學堂學術增益減半（取整）；以 foodIncome 修正的存在與否
    // 為準，不另設欄位。民忠回復的學堂 +1 不受影響，只減學術文化增益。
    const plagueHalved =
      getActiveFactionModifierValue(working, city.factionId, 'foodIncome') !== 0;
    const academyBonus = plagueHalved
      ? Math.floor(preview.nearbyAcademies / 2)
      : preview.nearbyAcademies;
    const maxPop = CITY_MAX_POP_BY_SCALE[clamp(city.scale, 1, 5)] ?? 2000000;

    const hasGov =
      city.governorGeneralId &&
      working.generals[city.governorGeneralId]?.status === 'active' &&
      working.generals[city.governorGeneralId]?.factionId === city.factionId;

    // Phase 3C-3（EV-02 B）：民忠回復減半有效期內、稅率非低稅時，
    // 該勢力都市的民忠正向回復（學堂／特產／太守 +1）減半取整。
    const loyaltyHalved =
      faction?.loyaltyRecoveryHalvedUntilTurn !== undefined &&
      working.turn < faction.loyaltyRecoveryHalvedUntilTurn &&
      city.taxRate !== 'low';
    let loyaltyGain =
      (preview.nearbyAcademies > 0 || preview.nearbySpecialCount > 0 ? 1 : 0) +
      (hasGov ? 1 : 0);
    if (loyaltyHalved) loyaltyGain = Math.floor(loyaltyGain / 2);

    let nextLoyalty = clamp(city.loyalty + loyaltyDelta + loyaltyGain, 20, 100);
    let nextDefense = city.defense;
    const enemyNearCity = combatUnitsForSiegeCheck.some((u) => {
      if (u.factionId === city.factionId) return false;
      if (hexDistance(u, city) > 2) return false;
      const relStatus = getRelation(working, city.factionId, u.factionId).status;
      return relStatus !== 'allied' && relStatus !== 'truce' && relStatus !== 'vassal';
    });
    const minWarPop = Math.min(city.population, 5000);
    let nextPop: number;
    if (enemyNearCity) {
      const warLoss = Math.round(city.population * 0.008);
      nextPop = Math.max(minWarPop, city.population - warLoss);
    } else if (factionAtWar.has(city.factionId)) {
      nextPop = clamp(city.population + Math.round(preview.popGrowth * 0.5), 1000, maxPop);
    } else {
      nextPop = clamp(city.population + preview.popGrowth, 1000, maxPop);
    }

    // 季首：學堂被動產出勢力文化點 (+3 / 座，疫病期間減半)
    if (shouldEvaluateSeasonal && academyBonus > 0 && newFactions[city.factionId]) {
      const cf = newFactions[city.factionId];
      newFactions[city.factionId] = {
        ...cf,
        culturePoints: (cf.culturePoints ?? 0) + academyBonus * 3,
      };
    }

    // 季首：低民忠 (< 35) 騷亂與造反判定，會造成城防下降 (-8，下限 10) 與人口略減
    if (shouldEvaluateSeasonal && nextLoyalty < 35) {
      let h = working.turn * 31 + 17;
      for (let i = 0; i < city.id.length; i++) h = (h * 31 + city.id.charCodeAt(i)) >>> 0;
      if ((h % 100) < 40) {
        const defLoss = 8;
        nextDefense = Math.max(10, nextDefense - defLoss);
        nextPop = Math.max(1000, Math.round(nextPop * 0.97));
        working = {
          ...working,
          logs: appendLog(
            working.logs,
            createLog(
              working.year,
              working.season,
              `「${city.name}」民忠低迷（${nextLoyalty}）爆發騷亂！城防 -${city.defense - nextDefense}（剩 ${nextDefense}）、人口略減。`,
              'info'
            )
          ),
        };
      }
    }

    newCities[city.id] = {
      ...city,
      population: nextPop,
      defense: nextDefense,
      loyalty: nextLoyalty,
      investedThisTurn: previewCal.isNewSeason ? false : city.investedThisTurn,
      emergencyLevyThisTurn: previewCal.isNewSeason ? false : city.emergencyLevyThisTurn,
      searchedThisTurn: previewCal.isNewSeason ? false : city.searchedThisTurn,
    };
  }

  // 3a. 半月軍費、城政維持費、軍糧消耗與大型糧倉季節耗損（抑制長期通膨並保護小勢力）
  for (const faction of Object.values(newFactions)) {
    const fCities = Object.values(newCities).filter((c) => c.factionId === faction.id);
    const combatUnits = Object.values(working.units).filter(
      (u) => u.factionId === faction.id && u.type !== 'worker'
    );
    // L7：無城勢力仍有野戰部隊時也要算軍糧消耗與斷糧懲罰；只有既無城
    // 又無野戰部隊（已無任何可耗單位）時才跳過。
    if (fCities.length === 0 && combatUnits.length === 0) continue;
    const unitUpkeep = combatUnits.reduce(
      (sum, u) => sum + Math.max(8, Math.round(u.strength / 140)),
      0
    );
    const totalFieldSoldiers = combatUnits.reduce((sum, u) => sum + Math.max(0, u.strength), 0);
    const totalWarehouseSoldiers = fCities.reduce(
      (sum, c) => sum + ensureCityWarehouse(c).soldiers,
      0
    );
    const whUpkeepMult = getFactionCultureBonuses(working, faction.id).warehouseUpkeepMult;
    const warehouseUpkeep = Math.round((totalWarehouseSoldiers / 750) * whUpkeepMult);
    const cityAdmin =
      fCities.reduce((sum, c) => sum + c.scale * 4, 0) +
      Math.max(0, fCities.length - 4) * 45;
    let totalGoldUpkeep = unitUpkeep + warehouseUpkeep + cityAdmin;
    const curGold = newFactions[faction.id].gold;
    if (curGold < 1200) {
      totalGoldUpkeep = Math.min(
        totalGoldUpkeep,
        Math.floor((factionGoldIncome[faction.id] ?? 0) * 0.4)
      );
    } else if (shouldEvaluateSeasonal && curGold > 30000) {
      // 大型國庫行政稽核與損耗（僅針對 >30,000 金之超額國庫，每季 2%）
      totalGoldUpkeep += Math.round((curGold - 30000) * 0.02);
    }

    const foodUpkeep =
      Math.round(totalFieldSoldiers / 90) + Math.round((totalWarehouseSoldiers / 240) * whUpkeepMult);
    const curFood = newFactions[faction.id].food;
    const spoilage =
      shouldEvaluateSeasonal && curFood > 15000
        ? Math.round((curFood - 15000) * 0.04)
        : 0;
    const totalFoodOut = foodUpkeep + spoilage;

    const nextGold = Math.max(0, curGold - totalGoldUpkeep);
    const nextFood = Math.max(0, curFood - totalFoodOut);
    if (nextGold !== curGold || nextFood !== curFood) {
      newFactions[faction.id] = {
        ...newFactions[faction.id],
        gold: nextGold,
        food: nextFood,
      };
      if (faction.id === working.playerFactionId) {
        playerGoldDelta -= curGold - nextGold;
        playerFoodDelta -= curFood - nextFood;
      }
    }

    // H8：斷糧懲罰（0 糧時野外戰鬥部隊 -6%、都市倉庫常備兵 -6%）
    // L7：無城勢力也適用（倉庫迴圈對空城列表是 no-op）。
    if (nextFood <= 0) {
      let fieldLost = 0;
      let whLost = 0;
      for (const u of combatUnits) {
        if (u.strength <= 1) continue;
        if (u.armyCorps) {
          // M2：軍團按部曲分攤減員——小部曲可能扣 0（不設下限 1），
          // 記帳以部曲實扣總和為準，不再用部隊層級的先算值（舊制會多記）。
          const nextDivs = u.armyCorps.divisions.map((div) => {
            if (div.soldiers <= 1) return div;
            const dLoss = Math.round(div.soldiers * 0.06);
            return { ...div, soldiers: Math.max(1, div.soldiers - dLoss) };
          });
          const divSum = nextDivs.reduce((s, d) => s + d.soldiers, 0);
          const actualLoss = u.strength - divSum;
          if (actualLoss > 0) fieldLost += actualLoss;
          working = {
            ...working,
            units: {
              ...working.units,
              [u.id]: {
                ...u,
                strength: divSum,
                armyCorps: { ...u.armyCorps, divisions: nextDivs },
              },
            },
          };
        } else {
          const loss = Math.max(1, Math.round(u.strength * 0.06));
          const nextStr = Math.max(1, u.strength - loss);
          const actualLoss = u.strength - nextStr;
          if (actualLoss <= 0) continue;
          fieldLost += actualLoss;
          working = {
            ...working,
            units: { ...working.units, [u.id]: { ...u, strength: nextStr } },
          };
        }
      }
      for (const c of fCities) {
        const curCity = newCities[c.id] ?? c;
        const wh = ensureCityWarehouse(curCity);
        if (wh.soldiers <= 0) continue;
        const loss = Math.round(wh.soldiers * 0.06);
        if (loss <= 0) continue;
        whLost += loss;
        newCities[c.id] = {
          ...curCity,
          warehouse: { ...wh, soldiers: Math.max(0, wh.soldiers - loss) },
        };
      }
      if (fieldLost > 0 || whLost > 0) {
        working = {
          ...working,
          logs: appendLog(
            working.logs,
            createLog(
              working.year,
              working.season,
              `⚠ 斷糧逃兵！「${faction.name}」國庫糧盡，野戰兵減員 ${fieldLost.toLocaleString()}、倉庫常備兵逃散 ${whLost.toLocaleString()}！`,
              'milestone'
            )
          ),
        };
      }
    }
  }

  // 3b. 附庸納貢（Phase 3C-1）：每位附庸每季向宗主納貢金 50（H1：僅季首結算一次）
  // （附庸國庫不足時按實有繳納；附庸已無都市時不納貢）。
  let playerTributeDelta = 0;
  if (shouldEvaluateSeasonal) {
    for (const [key, rel] of Object.entries(working.relations ?? {})) {
      if (rel.status !== 'vassal' || !rel.vassalOf) continue;
      const [a, b] = key.split('|');
      const vassalId = a === rel.vassalOf ? b : a;
      const suzerainId = rel.vassalOf;
      const vassalCityCount = Object.values(newCities).filter(
        (c) => c.factionId === vassalId
      ).length;
      if (vassalCityCount === 0) continue;
      const vassal = newFactions[vassalId];
      const suzerain = newFactions[suzerainId];
      if (!vassal || !suzerain) continue;
      const paid = Math.min(DIPLOMACY_VASSAL_TRIBUTE, Math.max(0, vassal.gold));
      if (paid <= 0) continue;
      newFactions[vassalId] = { ...vassal, gold: vassal.gold - paid };
      newFactions[suzerainId] = { ...suzerain, gold: suzerain.gold + paid };
      if (suzerainId === working.playerFactionId) playerTributeDelta += paid;
      if (vassalId === working.playerFactionId) playerTributeDelta -= paid;
    }
  }

  // 3c. 遠征糧耗（Phase 3B-27，TR-19）：部隊在非自家領土每季耗糧（H1：僅季首結算一次）
  // （每支 20 糧，帶隊武將持有雙龍虎符者 -15% 為 17 糧），自都市歲入
  // 扣完後再扣，糧食不扣到負數。
  let playerExpeditionCost = 0;
  let playerExpeditionUnits = 0;
  if (shouldEvaluateSeasonal) {
    for (const faction of Object.values(newFactions)) {
      const cost = calcExpeditionFoodCost(working, faction.id);
      if (cost.total <= 0) continue;
      newFactions[faction.id] = {
        ...faction,
        food: Math.max(0, faction.food - cost.total),
      };
      if (faction.id === working.playerFactionId) {
        playerExpeditionCost = cost.total;
        playerExpeditionUnits = cost.unitCount;
      }
    }
  }

  // 3d. 歷史大事件評估（Phase 3C-3）：季末結算後、季節推進前，以當前
  // 年份／季節判定；每勢力每季最多觸發 1 條，玩家事件寫入 pendingEvent
  // 等候玩家選擇，AI 事件當場選分支套用。EV-01 須在開局第一年內觸發
  // （第一次 endTurn 即評估，1206 年春→夏才跳出，不拖到 1207 年）。
  // 注意：此時 working 的 factions／cities 仍為結算前版本，故先以結算
  // 後的 newFactions／newCities 組出中期狀態再評估，評估結果（勢力／
  // 都市／部隊／關係／編年史／已觸發事件／待決事件／圍困計數）帶入下季狀態。
  // 3e. 計時修正到期清理（Phase 3C-3）：到期的事件修正與民忠減半標記清除。
  // 3f. 季節奇遇評估（Phase 3C-4）：歷史事件評估之後、季節推進之前，以
  // 當前年份／季節判定；每座都市每季最多 1 類、每勢力每季最多 3 類。
  // 玩家選擇型奇遇寫入 pendingEncounter 等候玩家決斷，AI 選擇型當場按
  // 既定規則選分支套用；非選擇型直接套用，季末合併一條奇遇摘要。
  // SE-02 草原白災的野外 AP -1 於步驟 5（AP 回滿）之後扣除（見下方 5a），
  // 否則會被回滿覆蓋。
  // Phase W0 半月制：歷史事件與季節奇遇統一於換季（1/4/7/10 月上旬）評估，避免每半月洗版；
  // 到期修正每回合仍照常清理。
  const prunedState = pruneExpiredFactionModifiers({
    ...working,
    factions: newFactions,
    cities: newCities,
  });
  let encounterState = prunedState;
  let whiteDisasterFactions: string[] = [];
  if (shouldEvaluateSeasonal) {
    const eventEvaluatedState = pruneExpiredFactionModifiers(
      evaluateHistoricalEvents({ ...working, factions: newFactions, cities: newCities })
    );
    const encounterResult = evaluateSeasonalEncounters(eventEvaluatedState);
    encounterState = encounterResult.state;
    whiteDisasterFactions = encounterResult.whiteDisasterFactions;
  }
  for (const cid of Object.keys(encounterState.cities)) {
    encounterState = reconcileCityScaleOnPopulationDrop(encounterState, cid).state;
  }

  // 3g. AI 外交／策略決策（Phase 3C-5，H1：每季一次）：每 AI 勢力至多 1 次外交與 1 次策略行動。
  const aiDiplomacyResult = shouldEvaluateSeasonal
    ? runAiDiplomacy(encounterState)
    : { state: encounterState, alerts: [] as string[] };
  const evaluatedState = aiDiplomacyResult.state;

  // 4. Advance half-month calendar, year & refresh commodity market on season change
  const nextCal = previewCal;
  const nextYear = nextCal.year;
  const nextMonth = nextCal.month;
  const nextHalfMonth = nextCal.halfMonth;
  const nextSeason = nextCal.season;
  const nextTurn = working.turn + 1;
  const nextMarket = nextCal.isNewSeason
    ? createMarketState(nextSeason, nextTurn, working.market?.recentSupply ?? {})
    : (working.market ?? createMarketState(nextSeason, nextTurn));

  // 5. Refresh unit AP（以事件評估後的中期狀態部隊為準，事件可能
  // 增減部隊／調整兵力）
  const newUnits = { ...evaluatedState.units };
  for (const unit of Object.values(evaluatedState.units)) {
    const winterPenalty = nextSeason === 'winter' ? 1 : 0;
    newUnits[unit.id] = {
      ...unit,
      ap: Math.max(2, unit.maxAp - winterPenalty),
    };
  }

  const seasonNote =
    nextCal.isNewSeason && nextSeason === 'autumn'
      ? '（秋季來臨，9月將迎來大秋收）'
      : nextCal.isNewSeason && nextSeason === 'winter'
        ? '（寒冬來臨，行軍與商隊速度減緩）'
        : nextMonth === 9
          ? '（秋收大糧結算期）'
          : '';

  const headlineTrend =
    nextCal.isNewSeason && nextMarket.trends[0]?.title
      ? `｜商情：${nextMarket.trends[0].title}`
      : '';

  const grainEventNote =
    nextCal.isNewSeason && nextMarket.grainEvent
      ? `｜糧市：${nextMarket.grainEvent.title}（糧價 ×${nextMarket.grainEvent.priceMultiplier.toFixed(2)}）`
      : '';

  const expeditionNote =
    playerExpeditionCost > 0
      ? `｜遠征糧耗：糧 -${playerExpeditionCost}（${playerExpeditionUnits} 支遠征部隊）`
      : '';

  const tributeNote =
    playerTributeDelta !== 0
      ? `｜附庸納貢：金 ${playerTributeDelta > 0 ? '+' : ''}${playerTributeDelta}`
      : '';

  const whiteDisasterNote = whiteDisasterFactions.includes(working.playerFactionId)
    ? '｜白災：野外部隊 AP -1'
    : '';

  const logEntry = createLog(
    nextYear,
    nextSeason,
    `進入 ${formatGameDate(nextYear, nextMonth, nextHalfMonth, nextSeason)} ${seasonNote}｜都市半月歲入：金 +${playerGoldDelta}、糧 +${playerFoodDelta}${expeditionNote}${tributeNote}${whiteDisasterNote}${headlineTrend}${grainEventNote}`,
    'economy'
  );

  let nextState: GameState = {
    ...evaluatedState,
    year: nextYear,
    month: nextMonth,
    halfMonth: nextHalfMonth,
    season: nextSeason,
    turn: nextTurn,
    pendingEvent: evaluatedState.pendingEvent ?? null,
    eventCounters: evaluatedState.eventCounters ?? {},
    pendingEncounter: evaluatedState.pendingEncounter ?? null,
    encounterCounters: evaluatedState.encounterCounters ?? {},
    // Phase 3C-5：本季 AI 外交／策略行動中影響玩家的提示（App 消費後清除）。
    aiDiplomacyAlerts: aiDiplomacyResult.alerts,
    playerDeclaredWars: evaluatedState.playerDeclaredWars ?? {},
    units: newUnits,
    market: nextMarket,
    logs: appendLog(evaluatedState.logs, logEntry),
  };

  // 3h. 子嗣導師培養（Phase 4，H1：於季首結算一次，每位有導師之未成年子嗣扣金 60、四維各 +1，20% 機率習得特技；條件不符時解除導師）
  if (shouldEvaluateSeasonal) {
    nextState = applyMentorTraining(nextState);
  }
  nextState = processConsortDeliveries(nextState);
  nextState = evaluateIslamicMerchantVisit(nextState);
  nextState = advanceMilitaryProductionTurn(nextState);
  nextState = tickCityDomesticJobs(nextState);
  nextState = advanceSupplyConvoys(nextState);
  nextState = processArmyCorpsTurnMaintenance(nextState);
  nextState = processWorkerSeaRisk(nextState);
  nextState = processWarProgressionTurn(nextState);

  // 5a. 草原白災（SE-02）：季末 AP 回滿（步驟 5）之後，野外部隊 AP -1
  // （立即扣，扣到 0 為止；自家都市格上的部隊不扣）。評估在步驟 3f、
  // 回滿在步驟 5，故於此扣除，否則會被回滿覆蓋。
  if (whiteDisasterFactions.length > 0) {
    nextState = applyWhiteDisasterApPenalty(nextState, whiteDisasterFactions);
  }

  // 5b. 停戰到期（Phase 3C-1）：停戰到期回合一到，關係自動回中立；
  // 涉及玩家者寫一條編年史摘要。
  {
    let rels = nextState.relations ?? {};
    let changed = false;
    const expiredNotes: string[] = [];
    for (const [key, rel] of Object.entries(rels)) {
      if (rel.status === 'truce' && nextTurn >= (rel.truceUntilTurn ?? 0)) {
        const cleared: FactionRelation = { ...rel, status: 'neutral' };
        delete cleared.truceUntilTurn;
        rels = { ...rels, [key]: cleared };
        changed = true;
        const [a, b] = key.split('|');
        if (a === nextState.playerFactionId || b === nextState.playerFactionId) {
          expiredNotes.push(
            `「${nextState.factions[a]?.name ?? a}」與「${nextState.factions[b]?.name ?? b}」停戰期滿`
          );
        }
      }
    }
    if (changed) {
      nextState = { ...nextState, relations: rels };
      if (expiredNotes.length > 0) {
        nextState = {
          ...nextState,
          logs: appendLog(
            nextState.logs,
            createLog(nextYear, nextSeason, `${expiredNotes.join('；')}，恢復中立。`, 'info')
          ),
        };
      }
    }
  }

  // 6. Auto-advance active Work Corps road-paving plans using fresh seasonal AP
  for (const unit of Object.values(nextState.units)) {
    if (unit.type === 'worker' && unit.roadPlan && unit.roadPlan.path.length > 0) {
      nextState = advanceSingleWorkerRoadPlan(nextState, unit.id);
    }
  }

  // 7. Wandering generals migrate (each season; H1: runs on season change before spring lifecycle)
  if (nextCal.isNewSeason) {
    nextState = applyWanderingMigration(nextState);

    // 8. 本季尋訪標記於流動結算後清除：當季找到的人本季已受保護，下一季恢復流動
    const flagged = Object.values(nextState.generals).filter((g) => g.foundThisSeason);
    if (flagged.length > 0) {
      const clearedGenerals = { ...nextState.generals };
      for (const g of flagged) {
        clearedGenerals[g.id] = { ...g, foundThisSeason: false };
      }
      nextState = { ...nextState, generals: clearedGenerals };
    }
  }

  // 9. 無將部隊統一解散（Phase 3B-21）：在武將狀態結算之後，帶隊武將沒了
  // 的部隊（工作隊與戰鬥部隊皆然）就地解散，400 人口加回出發城市；從未
  // 指派帶隊武將的部隊同樣解散——除商隊外不許無將之兵。春季先跑年度生命
  // 週期（壽命死亡與繼承）再掃描；非春季也掃描（辭官／挖角可能發生在任何
  // 一季）。手動 disbandUnit 不走這條路、不加人口。
  // 10. 王室傳承結局（Phase 4，SPEC §4.6）：和平季數計數與結局檢查——
  // 季末結算後檢查玩家勢力；結局達成寫入 pendingEnding 待 App 彈結局畫面，
  // 結局後遊戲可繼續進行。
  const lifecycleState = nextCal.isNewYear
    ? runAiAnnualTalentDiscovery(processYearlyLifecycle(nextState, nextYear))
    : nextState;
  const disbandedState = disbandLeaderlessUnits(lifecycleState);
  const peaceState = updatePeaceCounters(disbandedState);
  return checkEndings(peaceState, peaceState.playerFactionId).state;
}

export type FastForwardMode = 'month_end' | 'season_start';

export interface FastForwardResult {
  state: GameState;
  turnsAdvanced: number;
  stoppedBy: string | null;
}

function getFastForwardInterruptReason(s: GameState): string | null {
  if (s.pendingBattle) return '遭遇戰觸發';
  if ((s.pendingCityCaptures?.length ?? 0) > 0) return '城池攻陷／俘虜處置';
  if ((s.pendingTruceProposals?.length ?? 0) > 0) return '外交停戰請求';
  if ((s.pendingConsortOffers?.length ?? 0) > 0) return '納妃事件待裁決';
  if (s.pendingEvent) return '歷史大事件待抉擇';
  if (s.pendingEncounter) return '季節奇遇待抉擇';
  if (s.pendingDaughterChoice) return '王室女兒冊封待決定';
  if (s.pendingEnding) return '達成結局';
  return null;
}

/**
 * Phase W0：快進至月底（下個月上旬，最多 2 回合）或下季初（最多 6 回合）。
 * 途中遭遇任何戰事、事件、奇遇、納妃、外交停戰或王室決斷時立即自動暫停。
 */
export function fastForwardTurns(
  state: GameState,
  mode: FastForwardMode
): FastForwardResult {
  const initialReason = getFastForwardInterruptReason(state);
  if (initialReason) {
    return { state, turnsAdvanced: 0, stoppedBy: initialReason };
  }
  const maxSteps = mode === 'month_end' ? 2 : 6;
  let working = state;
  let turnsAdvanced = 0;

  for (let i = 0; i < maxSteps; i++) {
    working = endTurn(working);
    turnsAdvanced++;
    const reason = getFastForwardInterruptReason(working);
    if (reason) {
      return { state: working, turnsAdvanced, stoppedBy: reason };
    }
    const m = working.month ?? defaultMonthForSeason(working.season);
    const hm = working.halfMonth ?? 'early';
    if (mode === 'month_end' && hm === 'early') break;
    if (mode === 'season_start' && isSeasonStartTurn(m, hm)) break;
  }

  return { state: working, turnsAdvanced, stoppedBy: null };
}

// --- Multi-Waypoint Automatic Road Construction (《信長之野望・天道》式規劃鋪設街道) ---
// Phase 3B-6：督造制已移除——不再另選督造武將，修路功能本身保留，工作隊照常自動推進。
// 費用與速度為固定費率（即舊制「無督造」費率：每格 金50／糧15、速度 ×1.0）；
// 唯工作隊帶隊武將（unit.generalId）若具「開拓」特技，自動享有舊制督造優惠
// （每格 金42／糧12、速度 ×0.72），不需另外選人。舊存檔 roadPlan 若殘留
// generalId，由 migrateGameState 剝除，引擎不再讀取。

export const AUTO_ROAD_GOLD_PER_HEX = 150;
export const AUTO_ROAD_FOOD_PER_HEX = 80;

/** 帶「開拓」帶隊武將的修路優惠費率（即舊制督造優惠） */
export const PIONEER_ROAD_GOLD_PER_HEX = 105;
export const PIONEER_ROAD_FOOD_PER_HEX = 55;
export const PIONEER_ROAD_SPEED_MULT = 0.72;

export interface RoadPlanPreview {
  valid: boolean;
  error?: string;
  path: Array<{ col: number; row: number }>;
  newRoadCount: number;
  goldCost: number;
  foodCost: number;
  goldPerHex: number;
  foodPerHex: number;
  speedMult: number;
  estimatedTurns: number;
}

/**
 * 修路費率參數：不再有督造武將。固定費率每格 金50／糧15、速度 ×1.0；
 * 工作隊帶隊武將（leaderGeneralId，即 unit.generalId）若具「開拓」特技，
 * 自動享有舊制督造優惠：每格 金42／糧12、速度 ×0.72。無帶隊武將時用固定費率。
 */
function getRoadSupervisionParams(
  state: GameState,
  factionId: string,
  leaderGeneralId?: string
): { goldPerHex: number; foodPerHex: number; speedMult: number; general: General | null } {
  const gen = leaderGeneralId ? state.generals[leaderGeneralId] : null;
  const validGen =
    gen && gen.status === 'active' && gen.factionId === factionId ? gen : null;
  const hasPioneer = Boolean(validGen?.traits.includes('開拓'));
  const goldPerHex = hasPioneer ? PIONEER_ROAD_GOLD_PER_HEX : AUTO_ROAD_GOLD_PER_HEX;
  const foodPerHex = hasPioneer ? PIONEER_ROAD_FOOD_PER_HEX : AUTO_ROAD_FOOD_PER_HEX;
  const speedMult = hasPioneer ? PIONEER_ROAD_SPEED_MULT : 1.0;
  return { goldPerHex, foodPerHex, speedMult, general: validGen };
}

export function expandRoadWaypoints(
  state: GameState,
  factionId: string,
  waypoints: Array<{ col: number; row: number }>,
  unit?: Unit
): RoadPlanPreview {
  const sup = getRoadSupervisionParams(state, factionId, unit?.generalId);
  if (waypoints.length < 2) {
    return {
      valid: false,
      error: '請於地圖點選至少 1 個途徑或終點地格。',
      path: waypoints.map((p) => ({ col: p.col, row: p.row })),
      newRoadCount: 0,
      goldCost: 0,
      foodCost: 0,
      goldPerHex: sup.goldPerHex,
      foodPerHex: sup.foodPerHex,
      speedMult: sup.speedMult,
      estimatedTurns: 0,
    };
  }

  const fullPath: Array<{ col: number; row: number }> = [];
  for (let i = 0; i < waypoints.length - 1; i++) {
    const seg = findRoadBuildPath(state, waypoints[i], waypoints[i + 1], factionId);
    if (seg.length === 0) {
      return {
        valid: false,
        error: `第 ${i + 1} 段無法連線（街道不可跨海、翻越山脈或進入他國領土）。`,
        path: [],
        newRoadCount: 0,
        goldCost: 0,
        foodCost: 0,
        goldPerHex: sup.goldPerHex,
        foodPerHex: sup.foodPerHex,
        speedMult: sup.speedMult,
        estimatedTurns: 0,
      };
    }
    for (const pt of seg) {
      const prev = fullPath[fullPath.length - 1];
      if (!prev || prev.col !== pt.col || prev.row !== pt.row) {
        fullPath.push({ col: pt.col, row: pt.row });
      }
    }
  }

  const seenNew = new Set<string>();
  let totalAp = 0;
  for (let i = 0; i < fullPath.length; i++) {
    const pt = fullPath[i];
    const key = hexKey(pt.col, pt.row);
    const tile = state.tiles[key];
    if (!tile) continue;
    const needsRoad = !tile.hasRoad && !tile.cityId;
    if (needsRoad && !seenNew.has(key)) {
      seenNew.add(key);
      totalAp += Math.max(
        1.5,
        Math.round((getMoveCost(tile, state.season) * 1.45 + 1.35) * sup.speedMult * 100) / 100
      );
    } else if (i > 0) {
      totalAp += 0.5;
    }
  }

  const newRoadCount = seenNew.size;
  const workerApPerTurn = Math.max(1, unit?.maxAp || 4);
  const estimatedTurns = newRoadCount > 0 ? Math.max(1, Math.ceil(totalAp / workerApPerTurn)) : 0;

  return {
    valid: true,
    path: fullPath,
    newRoadCount,
    goldCost: newRoadCount * sup.goldPerHex,
    foodCost: newRoadCount * sup.foodPerHex,
    goldPerHex: sup.goldPerHex,
    foodPerHex: sup.foodPerHex,
    speedMult: sup.speedMult,
    estimatedTurns,
  };
}

function advanceSingleWorkerRoadPlan(state: GameState, unitId: string): GameState {
  const unit = state.units[unitId];
  if (!unit || unit.type !== 'worker' || !unit.roadPlan || unit.roadPlan.path.length === 0) {
    return state;
  }

  const faction = state.factions[unit.factionId];
  if (!faction) return state;

  const sup = getRoadSupervisionParams(state, unit.factionId, unit.generalId);
  const newTiles = { ...state.tiles };
  const newFactions = { ...state.factions };
  const newUnits = { ...state.units };
  let logs = state.logs;

  let curCol = unit.col;
  let curRow = unit.row;
  let curAp = unit.ap;
  let curGold = faction.gold;
  let curFood = faction.food;
  let nextIndex = unit.roadPlan.nextIndex;
  const path = unit.roadPlan.path;
  let stepsDone = 0;
  let pavedCount = 0;
  let cancelled = false;
  let pausedShortage = false;

  while (curAp >= 0.4 && nextIndex < path.length) {
    const pt = path[nextIndex];
    const tKey = hexKey(pt.col, pt.row);
    const tile = newTiles[tKey];
    const blocked =
      !tile ||
      tile.terrain === 'ocean' ||
      tile.terrain === 'mountain' ||
      (tile.ownerFactionId !== null && tile.ownerFactionId !== unit.factionId) ||
      (tile.cityId !== null && state.cities[tile.cityId]?.factionId !== unit.factionId);

    if (blocked) {
      cancelled = true;
      logs = appendLog(
        logs,
        createLog(
          state.year,
          state.season,
          `「${unit.name}」的自動鋪路工程受阻（${pt.col}, ${pt.row} 無法通行或已屬他國），已中止。`,
          'build'
        )
      );
      break;
    }

    const needsRoad = !tile.hasRoad && !tile.cityId;
    const stepApCost = needsRoad
      ? Math.max(
          1.5,
          Math.round((getMoveCost(tile, state.season) * 1.45 + 1.35) * sup.speedMult * 100) / 100
        )
      : 0.5;

    const canForceFirstStep = stepsDone === 0 && curAp >= 0.5;
    if (!canForceFirstStep && curAp < stepApCost) {
      break;
    }

    if (needsRoad && (curGold < sup.goldPerHex || curFood < sup.foodPerHex)) {
      pausedShortage = true;
      logs = appendLog(
        logs,
        createLog(
          state.year,
          state.season,
          `「${unit.name}」暫停自動鋪路：資源不足（每格需 金${sup.goldPerHex} / 糧${sup.foodPerHex}），補足後將於下季自動續鋪。`,
          'economy'
        )
      );
      break;
    }

    if (needsRoad) {
      curGold -= sup.goldPerHex;
      curFood -= sup.foodPerHex;
      newTiles[tKey] = {
        ...tile,
        hasRoad: true,
        ownerFactionId: tile.ownerFactionId ?? unit.factionId,
      };
      pavedCount++;
    } else if (tile.ownerFactionId === null && TERRAINS[tile.terrain].passable) {
      newTiles[tKey] = { ...tile, ownerFactionId: unit.factionId };
    }

    curCol = pt.col;
    curRow = pt.row;
    curAp = Math.max(0, Math.round((curAp - stepApCost) * 100) / 100);
    nextIndex++;
    stepsDone++;
  }

  newFactions[faction.id] = {
    ...faction,
    gold: curGold,
    food: curFood,
  };

  if (cancelled) {
    newUnits[unit.id] = {
      ...unit,
      col: curCol,
      row: curRow,
      ap: curAp,
      roadPlan: null,
    };
  } else if (nextIndex >= path.length) {
    newUnits[unit.id] = {
      ...unit,
      col: curCol,
      row: curRow,
      ap: curAp,
      roadPlan: null,
    };
    logs = appendLog(
      logs,
      createLog(
        state.year,
        state.season,
        `「${unit.name}」已完成規劃街道鋪設（本季新鋪 ${pavedCount} 格），抵達終點 (${curCol}, ${curRow})！`,
        'milestone'
      )
    );
  } else {
    newUnits[unit.id] = {
      ...unit,
      col: curCol,
      row: curRow,
      ap: curAp,
      roadPlan: {
        ...unit.roadPlan,
        nextIndex,
      },
    };
    if (pavedCount > 0 && !pausedShortage) {
      const rem = path.length - nextIndex;
      logs = appendLog(
        logs,
        createLog(
          state.year,
          state.season,
          `「${unit.name}」本季自動鋪設街道 ${pavedCount} 格（剩餘 ${rem} 格路徑）。`,
          'build'
        )
      );
    }
  }

  return {
    ...state,
    tiles: newTiles,
    factions: newFactions,
    units: newUnits,
    logs,
  };
}

export function assignRoadBuildPlan(
  state: GameState,
  unitId: string,
  waypoints: Array<{ col: number; row: number }>
): ActionResult {
  const unit = state.units[unitId];
  if (!unit) return { state, ok: false, error: '找不到指定部隊。' };
  if (unit.factionId !== state.playerFactionId) {
    return { state, ok: false, error: '無法指揮其他勢力的部隊。' };
  }
  if (unit.type !== 'worker') {
    return { state, ok: false, error: '僅工作隊可規劃鋪設街道。' };
  }

  const fullWaypoints = [{ col: unit.col, row: unit.row }, ...waypoints];
  const expanded = expandRoadWaypoints(state, unit.factionId, fullWaypoints, unit);
  if (!expanded.valid) {
    return { state, ok: false, error: expanded.error ?? '路徑規劃失敗。' };
  }
  if (expanded.newRoadCount === 0) {
    return { state, ok: false, error: '所選路線皆已建有街道或都市，無需重複鋪設。' };
  }

  const startTile = state.tiles[hexKey(unit.col, unit.row)];
  const startNeedsRoad = Boolean(startTile && !startTile.hasRoad && !startTile.cityId);
  const startIdx = startNeedsRoad ? 0 : 1;

  // 費率取自工作隊帶隊武將：具「開拓」者自動享優惠，否則固定費率（無督造可選）
  const sup = getRoadSupervisionParams(state, unit.factionId, unit.generalId);
  const leader = sup.general;
  const supLabel = leader?.traits.includes('開拓')
    ? `（帶隊「${leader.name}」具「開拓」：每格 金${sup.goldPerHex}／糧${sup.foodPerHex}、加速鋪設）`
    : `（固定費率：每格 金${sup.goldPerHex}／糧${sup.foodPerHex}）`;
  const faction = state.factions[unit.factionId];

  const plannedState: GameState = {
    ...state,
    units: {
      ...state.units,
      [unit.id]: {
        ...unit,
        roadPlan: {
          path: expanded.path,
          nextIndex: startIdx,
        },
      },
    },
    logs: appendLog(
      state.logs,
      createLog(
        state.year,
        state.season,
        `${faction?.name ?? '我軍'}下達「${unit.name}」街道鋪設工程${supLabel}：共需新鋪 ${expanded.newRoadCount} 格，預估總費 金${expanded.goldCost} / 糧${expanded.foodCost}（約 ${expanded.estimatedTurns} 回合）。`,
        'milestone'
      )
    ),
  };

  return {
    ok: true,
    state: advanceSingleWorkerRoadPlan(plannedState, unit.id),
  };
}

export function cancelRoadBuildPlan(state: GameState, unitId: string): ActionResult {
  const unit = state.units[unitId];
  if (!unit) return { state, ok: false, error: '找不到指定部隊。' };
  if (unit.factionId !== state.playerFactionId) {
    return { state, ok: false, error: '無法指揮其他勢力的部隊。' };
  }

  return {
    ok: true,
    state: {
      ...state,
      units: {
        ...state.units,
        [unit.id]: {
          ...unit,
          roadPlan: null,
        },
      },
      logs: appendLog(
        state.logs,
        createLog(state.year, state.season, `已中止「${unit.name}」的自動鋪路工程。`, 'info')
      ),
    },
  };
}

// --- Personnel & Domestic Commands (人事指令) ---

export const REWARD_GOLD_COST = 100;
export const RELIEF_GOLD_COST = 60;
export const RELIEF_FOOD_COST = 150;

export function getEffectiveGeneralStats(
  state: GameState,
  general: General
): {
  leadership: number;
  combat: number;
  intellect: number;
  politics: number;
  bonus: { leadership: number; combat: number; intellect: number; politics: number };
  lifespanBonus: number;
} {
  const bonus = { leadership: 0, combat: 0, intellect: 0, politics: 0 };
  let lifespanBonus = 0;

  for (const tid of general.treasureIds ?? []) {
    const tr = state.treasures?.[tid];
    if (!tr) continue;
    bonus.leadership += tr.statBonus.leadership ?? 0;
    bonus.combat += tr.statBonus.combat ?? 0;
    bonus.intellect += tr.statBonus.intellect ?? 0;
    bonus.politics += tr.statBonus.politics ?? 0;
    lifespanBonus += tr.lifespanBonus ?? 0;
  }

  return {
    leadership: Math.min(115, general.leadership + bonus.leadership),
    combat: Math.min(115, general.combat + bonus.combat),
    intellect: Math.min(115, general.intellect + bonus.intellect),
    politics: Math.min(115, general.politics + bonus.politics),
    bonus,
    lifespanBonus,
  };
}

export function getFactionAvailableTreasures(
  state: GameState,
  factionId: string
): Array<{
  id: string;
  name: string;
  category: string;
  grade: 'S' | 'A' | 'B';
  loyaltyBonus: number;
  effectSummary: string;
  holderGeneralId: string | null;
  holderName: string | null;
  cityId: string | null;
}> {
  const result: Array<{
    id: string;
    name: string;
    category: string;
    grade: 'S' | 'A' | 'B';
    loyaltyBonus: number;
    effectSummary: string;
    holderGeneralId: string | null;
    holderName: string | null;
    cityId: string | null;
  }> = [];

  for (const tr of Object.values(state.treasures ?? {})) {
    if (tr.ownerGeneralId) {
      const holder = state.generals[tr.ownerGeneralId];
      if (holder && holder.status === 'active' && holder.factionId === factionId) {
        result.push({
          id: tr.id,
          name: tr.name,
          category: tr.category,
          grade: tr.grade,
          loyaltyBonus: tr.loyaltyBonus,
          effectSummary: tr.effectSummary,
          holderGeneralId: holder.id,
          holderName: holder.name,
          cityId: holder.cityId,
        });
      }
    } else if (tr.cityId && state.cities[tr.cityId]?.factionId === factionId) {
      result.push({
        id: tr.id,
        name: tr.name,
        category: tr.category,
        grade: tr.grade,
        loyaltyBonus: tr.loyaltyBonus,
        effectSummary: tr.effectSummary,
        holderGeneralId: null,
        holderName: null,
        cityId: tr.cityId,
      });
    }
  }

  const gradeRank = { S: 0, A: 1, B: 2 };
  return result.sort((a, b) => gradeRank[a.grade] - gradeRank[b.grade] || b.loyaltyBonus - a.loyaltyBonus);
}

export function rewardGeneralGold(state: GameState, generalId: string): ActionResult {
  const gen = state.generals[generalId];
  if (!gen || gen.status !== 'active' || gen.factionId !== state.playerFactionId) {
    return { state, ok: false, error: '僅能賞賜我方現役武將。' };
  }
  // Phase 3C 使用者追加決定：君主與一門忠誠固定 100，無須賞賜。
  if (isLoyaltyExempt(gen)) {
    return { state, ok: false, error: `「${gen.name}」為${gen.isRuler ? '君主' : '一門'}，忠誠固定為 100，無須賞賜。` };
  }
  const faction = state.factions[state.playerFactionId];
  if (!faction || faction.gold < REWARD_GOLD_COST) {
    return { state, ok: false, error: `資金不足（需 金${REWARD_GOLD_COST}）。` };
  }

  const nextLoyalty = clamp(gen.loyalty + 10, 0, 100);
  return {
    ok: true,
    state: {
      ...state,
      factions: {
        ...state.factions,
        [faction.id]: { ...faction, gold: faction.gold - REWARD_GOLD_COST },
      },
      generals: {
        ...state.generals,
        [gen.id]: { ...gen, loyalty: nextLoyalty },
      },
      logs: appendLog(
        state.logs,
        createLog(
          state.year,
          state.season,
          `賞賜「${gen.name}」黃金 ${REWARD_GOLD_COST}，忠誠提升至 ${nextLoyalty}！`,
          'economy'
        )
      ),
    },
  };
}

export function bestowTreasureToGeneral(
  state: GameState,
  generalId: string,
  treasureId: string
): ActionResult {
  const gen = state.generals[generalId];
  if (!gen || gen.status !== 'active' || gen.factionId !== state.playerFactionId) {
    return { state, ok: false, error: '僅能賜寶予我方現役武將。' };
  }
  const tr = state.treasures[treasureId];
  if (!tr) return { state, ok: false, error: '找不到指定寶物。' };

  if (tr.ownerGeneralId === generalId) {
    return { state, ok: false, error: `「${gen.name}」已持有「${tr.name}」。` };
  }

  const newGenerals = { ...state.generals };
  if (tr.ownerGeneralId) {
    const prevHolder = state.generals[tr.ownerGeneralId];
    if (!prevHolder || prevHolder.factionId !== state.playerFactionId || prevHolder.status !== 'active') {
      return { state, ok: false, error: '此寶物目前由他國武將持有，無法賞賜。' };
    }
    newGenerals[prevHolder.id] = {
      ...prevHolder,
      treasureIds: prevHolder.treasureIds.filter((id) => id !== treasureId),
      loyalty: isLoyaltyExempt(prevHolder) ? prevHolder.loyalty : clamp(prevHolder.loyalty - 6, 0, 100),
    };
  } else if (!tr.cityId || state.cities[tr.cityId]?.factionId !== state.playerFactionId) {
    return { state, ok: false, error: '此寶物不在我方領地都市寶庫中。' };
  }

  const updatedTarget = newGenerals[gen.id];
  // 賜寶的忠誠加成：君主／一門本已固定 100，clampGeneralLoyalty 保持 100。
  const nextLoyalty = clampGeneralLoyalty(updatedTarget, updatedTarget.loyalty + tr.loyaltyBonus);
  newGenerals[gen.id] = {
    ...updatedTarget,
    loyalty: nextLoyalty,
    treasureIds: updatedTarget.treasureIds.includes(treasureId)
      ? updatedTarget.treasureIds
      : [...updatedTarget.treasureIds, treasureId],
  };

  return {
    ok: true,
    state: {
      ...state,
      generals: newGenerals,
      treasures: {
        ...state.treasures,
        [treasureId]: {
          ...tr,
          ownerGeneralId: gen.id,
          cityId: gen.cityId,
        },
      },
      logs: appendLog(
        state.logs,
        createLog(
          state.year,
          state.season,
          `賜予「${gen.name}」珍寶【${tr.name}】（忠誠 +${tr.loyaltyBonus} → ${nextLoyalty}）！`,
          'milestone'
        )
      ),
    },
  };
}

export function unequipTreasure(state: GameState, treasureId: string): ActionResult {
  const tr = state.treasures[treasureId];
  if (!tr || !tr.ownerGeneralId) {
    return { state, ok: false, error: '此寶物目前未裝備於武將身上。' };
  }
  const holder = state.generals[tr.ownerGeneralId];
  if (!holder || holder.factionId !== state.playerFactionId || holder.status !== 'active') {
    return { state, ok: false, error: '僅能收回我方現役武將持有的寶物。' };
  }

  return {
    ok: true,
    state: {
      ...state,
      generals: {
        ...state.generals,
        [holder.id]: {
          ...holder,
          treasureIds: holder.treasureIds.filter((id) => id !== treasureId),
          loyalty: isLoyaltyExempt(holder) ? holder.loyalty : clamp(holder.loyalty - 6, 0, 100),
        },
      },
      treasures: {
        ...state.treasures,
        [treasureId]: {
          ...tr,
          ownerGeneralId: null,
          cityId: holder.cityId,
        },
      },
      logs: appendLog(
        state.logs,
        createLog(
          state.year,
          state.season,
          `自「${holder.name}」處收回寶物【${tr.name}】歸入「${state.cities[holder.cityId]?.name ?? '國庫'}」。`,
          'info'
        )
      ),
    },
  };
}

export function transferGeneral(
  state: GameState,
  generalId: string,
  targetCityId: string
): ActionResult {
  const gen = state.generals[generalId];
  if (!gen || gen.status !== 'active' || gen.factionId !== state.playerFactionId) {
    return { state, ok: false, error: '僅能調任我方現役武將。' };
  }
  const destCity = state.cities[targetCityId];
  if (!destCity || destCity.factionId !== state.playerFactionId) {
    return { state, ok: false, error: '目標必須是我方所屬都市。' };
  }
  if (gen.cityId === targetCityId) {
    return { state, ok: false, error: `「${gen.name}」已在「${destCity.name}」。` };
  }
  // 調任本身是移動：有工作在身的武將（太守／軍師／帶隊）不可調任他城，
  // 須先解除其職務（太守卸任、軍師卸任、或解散／調離其帶隊部隊）。
  if (isGeneralBusy(state, gen.id)) {
    const duty = getGeneralDuty(state, gen.id);
    return {
      state,
      ok: false,
      error: `「${gen.name}」已有職務在身（${GENERAL_DUTY_LABELS[duty]}），無法調任他城；請先解除其職務。`,
    };
  }

  const newCities = { ...state.cities };
  const oldCity = newCities[gen.cityId];
  if (oldCity && oldCity.governorGeneralId === gen.id) {
    newCities[oldCity.id] = { ...oldCity, governorGeneralId: null };
  }

  const newTreasures = { ...state.treasures };
  for (const tid of gen.treasureIds) {
    if (newTreasures[tid]) {
      newTreasures[tid] = { ...newTreasures[tid], cityId: targetCityId };
    }
  }

  return {
    ok: true,
    state: {
      ...state,
      cities: newCities,
      treasures: newTreasures,
      generals: {
        ...state.generals,
        [gen.id]: { ...gen, cityId: targetCityId },
      },
      logs: appendLog(
        state.logs,
        createLog(
          state.year,
          state.season,
          `將「${gen.name}」由「${oldCity?.name ?? '他城'}」調任至「${destCity.name}」。`,
          'info'
        )
      ),
    },
  };
}

export function appointGovernor(
  state: GameState,
  cityId: string,
  generalId: string | null
): ActionResult {
  const city = state.cities[cityId];
  if (!city || city.factionId !== state.playerFactionId) {
    return { state, ok: false, error: '僅能為我方都市任命太守。' };
  }

  if (generalId === null) {
    return {
      ok: true,
      state: {
        ...state,
        cities: { ...state.cities, [cityId]: { ...city, governorGeneralId: null } },
        logs: appendLog(
          state.logs,
          createLog(state.year, state.season, `解除「${city.name}」太守任命。`, 'info')
        ),
      },
    };
  }

  const gen = state.generals[generalId];
  if (!gen || gen.status !== 'active' || gen.factionId !== state.playerFactionId) {
    return { state, ok: false, error: '僅能任命我方現役武將為太守。' };
  }
  if (gen.cityId !== cityId) {
    return { state, ok: false, error: `請先將「${gen.name}」調任至「${city.name}」。` };
  }
  // 有工作在身的武將不可再出任太守；已是本城太守者再次任命視為維持原任，不拒絕
  if (city.governorGeneralId !== generalId && isGeneralBusy(state, generalId)) {
    const duty = getGeneralDuty(state, generalId);
    return {
      state,
      ok: false,
      error: `「${gen.name}」已有職務在身（${GENERAL_DUTY_LABELS[duty]}），無法再出任太守；請先解除其原有職務。`,
    };
  }

  const newCities = { ...state.cities };
  for (const c of Object.values(newCities)) {
    if (c.governorGeneralId === generalId && c.id !== cityId) {
      newCities[c.id] = { ...c, governorGeneralId: null };
    }
  }
  newCities[cityId] = { ...city, governorGeneralId: generalId };

  return {
    ok: true,
    state: {
      ...state,
      cities: newCities,
      logs: appendLog(
        state.logs,
        createLog(
          state.year,
          state.season,
          `任命「${gen.name}」出任「${city.name}」太守（依政治值加成歲入與民忠）。`,
          'milestone'
        )
      ),
    },
  };
}

export function appointAdvisor(state: GameState, generalId: string | null): ActionResult {
  const faction = state.factions[state.playerFactionId];
  if (!faction) return { state, ok: false, error: '找不到玩家勢力。' };

  if (generalId === null) {
    return {
      ok: true,
      state: {
        ...state,
        factions: { ...state.factions, [faction.id]: { ...faction, advisorGeneralId: null } },
        logs: appendLog(state.logs, createLog(state.year, state.season, '解除軍師任命。', 'info')),
      },
    };
  }

  const gen = state.generals[generalId];
  if (!gen || gen.status !== 'active' || gen.factionId !== faction.id) {
    return { state, ok: false, error: '僅能任命我方現役武將為軍師。' };
  }
  // 有工作在身的武將不可再任軍師；已是軍師者再次任命視為維持原任，不拒絕
  if (faction.advisorGeneralId !== generalId && isGeneralBusy(state, generalId)) {
    const duty = getGeneralDuty(state, generalId);
    return {
      state,
      ok: false,
      error: `「${gen.name}」已有職務在身（${GENERAL_DUTY_LABELS[duty]}），無法再擔任軍師；請先解除其原有職務。`,
    };
  }

  return {
    ok: true,
    state: {
      ...state,
      factions: { ...state.factions, [faction.id]: { ...faction, advisorGeneralId: generalId } },
      logs: appendLog(
        state.logs,
        createLog(state.year, state.season, `任命「${gen.name}」擔任${faction.name}軍師！`, 'milestone')
      ),
    },
  };
}

export function dismissGeneral(state: GameState, generalId: string): ActionResult {
  const gen = state.generals[generalId];
  if (!gen || gen.status !== 'active' || gen.factionId !== state.playerFactionId) {
    return { state, ok: false, error: '僅能解除我方現役武將仕官。' };
  }
  if (gen.isRuler) {
    return { state, ok: false, error: '無法讓君主下野。' };
  }

  const newCities = { ...state.cities };
  for (const c of Object.values(newCities)) {
    if (c.governorGeneralId === gen.id) {
      newCities[c.id] = { ...c, governorGeneralId: null };
    }
  }

  const newFactions = { ...state.factions };
  const faction = newFactions[state.playerFactionId];
  if (faction?.advisorGeneralId === gen.id) {
    newFactions[faction.id] = { ...faction, advisorGeneralId: null };
  }

  const newTreasures = { ...state.treasures };
  for (const tid of gen.treasureIds) {
    if (newTreasures[tid]) {
      newTreasures[tid] = { ...newTreasures[tid], ownerGeneralId: null, cityId: gen.cityId };
    }
  }

  return {
    ok: true,
    state: {
      ...state,
      factions: newFactions,
      cities: newCities,
      treasures: newTreasures,
      generals: {
        ...state.generals,
        [gen.id]: {
          ...gen,
          status: 'wandering',
          factionId: null,
          role: 'wandering',
          treasureIds: [],
          // Phase 3C 使用者追加決定：一門辭官下野即失去豁免身分，忠誠降為 70；
          // 一般武將忠誠不變（君主不可下野，已在上方擋下）。
          loyalty: gen.role === 'royal' ? DEMOTED_LOYALTY : gen.loyalty,
        },
      },
      logs: appendLog(
        state.logs,
        createLog(
          state.year,
          state.season,
          `「${gen.name}」已辭官下野，返回「${state.cities[gen.cityId]?.name ?? '民間'}」（寶物歸入城庫）。`,
          'info'
        )
      ),
    },
  };
}

export function reliefCity(state: GameState, cityId: string): ActionResult {
  const city = state.cities[cityId];
  if (!city || city.factionId !== state.playerFactionId) {
    return { state, ok: false, error: '僅能對我方都市賑濟。' };
  }
  const faction = state.factions[state.playerFactionId];
  if (!faction || faction.gold < RELIEF_GOLD_COST || faction.food < RELIEF_FOOD_COST) {
    return {
      state,
      ok: false,
      error: `資源不足（需 金${RELIEF_GOLD_COST} / 糧${RELIEF_FOOD_COST}）。`,
    };
  }
  const nextLoyalty = clamp(city.loyalty + 10, 0, 100);
  return {
    ok: true,
    state: {
      ...state,
      factions: {
        ...state.factions,
        [faction.id]: {
          ...faction,
          gold: faction.gold - RELIEF_GOLD_COST,
          food: faction.food - RELIEF_FOOD_COST,
        },
      },
      cities: {
        ...state.cities,
        [city.id]: { ...city, loyalty: nextLoyalty },
      },
      logs: appendLog(
        state.logs,
        createLog(
          state.year,
          state.season,
          `「${city.name}」開倉安撫賑濟（金-${RELIEF_GOLD_COST}、糧-${RELIEF_FOOD_COST}），民忠提升至 ${nextLoyalty}！`,
          'economy'
        )
      ),
    },
  };
}

export function levyCityEmergency(
  state: GameState,
  cityId: string,
  resource: 'gold' | 'food'
): ActionResult {
  const city = state.cities[cityId];
  if (!city || city.factionId !== state.playerFactionId) {
    return { state, ok: false, error: '僅能對我方都市執行徵收。' };
  }
  if (city.emergencyLevyThisTurn) {
    return { state, ok: false, error: '本季此都市已執行過特別徵收。' };
  }
  if (city.loyalty < 30) {
    return { state, ok: false, error: '民忠過低（需 ≥ 30），強徵將引發民變！' };
  }
  const faction = state.factions[state.playerFactionId];
  if (!faction) return { state, ok: false, error: '找不到玩家勢力。' };

  const goldGain = resource === 'gold' ? 280 : 0;
  const foodGain = resource === 'food' ? 400 : 0;
  const nextLoyalty = clamp(city.loyalty - 8, 0, 100);

  return {
    ok: true,
    state: {
      ...state,
      factions: {
        ...state.factions,
        [faction.id]: {
          ...faction,
          gold: faction.gold + goldGain,
          food: faction.food + foodGain,
        },
      },
      cities: {
        ...state.cities,
        [city.id]: { ...city, loyalty: nextLoyalty, emergencyLevyThisTurn: true },
      },
      logs: appendLog(
        state.logs,
        createLog(
          state.year,
          state.season,
          `「${city.name}」徵收特別${resource === 'gold' ? '稅（金+280）' : '軍糧（糧+400）'}，民忠降至 ${nextLoyalty}。`,
          'economy'
        )
      ),
    },
  };
}

// --- Secret Playtest / Cheat Console Actions ---

export type CheatAction =
  | { type: 'add_resources'; gold: number; food: number }
  | { type: 'max_culture' }
  | { type: 'max_cities' }
  | { type: 'refill_ap' }
  | { type: 'spawn_unit'; unitType: UnitType; cityId?: string }
  | { type: 'reset_talent_quota' }
  | { type: 'recruit_all_wandering' }
  | { type: 'max_generals' }
  | { type: 'grant_all_treasures' }
  | { type: 'toggle_lifespan' }
  | { type: 'fast_forward_year' }
  | { type: 'annex_city'; cityId: string };

export function applyCheatAction(state: GameState, action: CheatAction): ActionResult {
  const faction = state.factions[state.playerFactionId];
  if (!faction) return { state, ok: false, error: '找不到玩家勢力。' };

  switch (action.type) {
    case 'add_resources': {
      return {
        ok: true,
        state: {
          ...state,
          factions: {
            ...state.factions,
            [faction.id]: {
              ...faction,
              gold: faction.gold + action.gold,
              food: faction.food + action.food,
            },
          },
          logs: appendLog(
            state.logs,
            createLog(
              state.year,
              state.season,
              `[測試密技] 國庫獲得金 +${action.gold.toLocaleString()}、糧 +${action.food.toLocaleString()}。`,
              'milestone'
            )
          ),
        },
      };
    }

    case 'max_culture': {
      return {
        ok: true,
        state: {
          ...state,
          factions: {
            ...state.factions,
            [faction.id]: {
              ...faction,
              culturePoints: Math.max(9999, faction.culturePoints ?? 0),
              unlockedCultureNodes: [...CULTURE_NODE_ORDER],
            },
          },
          logs: appendLog(
            state.logs,
            createLog(
              state.year,
              state.season,
              `[測試密技] 已解鎖全部 ${CULTURE_NODE_ORDER.length} 項勢力文化典章並補充文化點至 9,999。`,
              'milestone'
            )
          ),
        },
      };
    }

    case 'max_cities': {
      const newCities = { ...state.cities };
      for (const city of Object.values(state.cities)) {
        if (city.factionId !== faction.id) continue;
        newCities[city.id] = {
          ...city,
          scale: 5,
          population: 1100000,
          agriculture: 100,
          pastoral: 100,
          commerce: 100,
          defense: 100,
          loyalty: 100,
          investedThisTurn: false,
        };
      }
      return {
        ok: true,
        state: {
          ...state,
          cities: newCities,
          logs: appendLog(
            state.logs,
            createLog(
              state.year,
              state.season,
              '[測試密技] 我方所有都市已升至 Lv.5，農牧商防民忠全滿（100）並重置內政次數。',
              'milestone'
            )
          ),
        },
      };
    }

    case 'refill_ap': {
      const newUnits = { ...state.units };
      for (const u of Object.values(state.units)) {
        if (u.factionId !== faction.id) continue;
        newUnits[u.id] = { ...u, ap: u.maxAp };
      }
      return {
        ok: true,
        state: {
          ...state,
          units: newUnits,
          logs: appendLog(
            state.logs,
            createLog(state.year, state.season, '[測試密技] 我方全部隊行動力（AP）已補滿。', 'milestone')
          ),
        },
      };
    }

    case 'spawn_unit': {
      const spec = UNIT_COSTS[action.unitType];
      if (!spec) return { state, ok: false, error: '無效的兵種。' };
      const playerCities = Object.values(state.cities).filter((c) => c.factionId === faction.id);
      const city =
        (action.cityId && state.cities[action.cityId]?.factionId === faction.id
          ? state.cities[action.cityId]
          : undefined) ?? playerCities[0];
      if (!city) return { state, ok: false, error: '找不到我方都市以生成部隊。' };

      const occupied = new Set(Object.values(state.units).map((u) => hexKey(u.col, u.row)));
      let spawn: { col: number; row: number } | undefined;

      if (action.unitType === 'warship') {
        // Prefer an adjacent ocean hex for warships; fallback to nearest coastal ocean hex, then city
        const adjOcean = getNeighbors(city.col, city.row, state.mapCols, state.mapRows).find((n) => {
          const nk = hexKey(n.col, n.row);
          return state.tiles[nk]?.terrain === 'ocean' && !occupied.has(nk);
        });
        if (adjOcean) {
          spawn = adjOcean;
        } else {
          const nearOcean = Object.values(state.tiles).find(
            (t) =>
              t.terrain === 'ocean' &&
              !occupied.has(hexKey(t.col, t.row)) &&
              hexDistance({ col: city.col, row: city.row }, { col: t.col, row: t.row }) <= 6
          );
          if (nearOcean) spawn = { col: nearOcean.col, row: nearOcean.row };
        }
      }

      if (!spawn && !occupied.has(hexKey(city.col, city.row))) {
        spawn = { col: city.col, row: city.row };
      }
      if (!spawn) {
        const nb = getNeighbors(city.col, city.row, state.mapCols, state.mapRows).find((n) => {
          const nk = hexKey(n.col, n.row);
          const nt = state.tiles[nk];
          return nt && TERRAINS[nt.terrain].passable && !occupied.has(nk);
        });
        spawn = nb ?? { col: city.col, row: city.row };
      }

      const busyIds = getBusyGeneralIds(state);
      const cityIdle = findIdleGeneralsAtCity(state, city.id)[0];
      const factionIdle =
        cityIdle ??
        Object.values(state.generals).find(
          (g) => g.status === 'active' && g.factionId === faction.id && !busyIds.has(g.id)
        );
      let nextGenerals = state.generals;
      let leader = factionIdle;
      if (!leader) {
        const cheatGenId = `cheat_gen_${Date.now()}_${entitySeq++}`;
        leader = {
          id: cheatGenId,
          name: `特派校尉${entitySeq}`,
          factionId: faction.id,
          cityId: city.id,
          homeCityId: city.id,
          regionTag: faction.regionTag ?? 'chinese',
          gender: 'male',
          birthYear: state.year - 25,
          deathYear: state.year + 50,
          role: 'general',
          status: 'active',
          leadership: 80,
          combat: 80,
          intellect: 75,
          politics: 75,
          loyalty: 100,
          isRuler: false,
          title: '特派校尉',
          aptitudes: { cavalry: 'A', archery: 'A', infantry: 'A', siege: 'A', naval: 'A' },
          traits: [],
          portraitUrl: CUSTOM_PORTRAITS[0].url,
          treasureIds: [],
        };
        nextGenerals = { ...state.generals, [cheatGenId]: leader };
      }

      const unitId = `unit_cheat_${Date.now()}_${entitySeq++}`;
      const newUnit = {
        id: unitId,
        name: `[密]${city.name}${spec.label}`,
        type: action.unitType,
        factionId: faction.id,
        generalId: leader.id,
        homeCityId: city.id,
        col: spawn.col,
        row: spawn.row,
        ap: spec.maxAp,
        maxAp: spec.maxAp,
        strength: spec.strength,
      };
      return {
        ok: true,
        state: {
          ...state,
          generals: nextGenerals,
          units: { ...state.units, [unitId]: newUnit },
          selectedHexKey: hexKey(spawn.col, spawn.row),
          selectedUnitId: unitId,
          logs: appendLog(
            state.logs,
            createLog(
              state.year,
              state.season,
              `[測試密技] 於「${city.name}」周邊免費生成部隊「${newUnit.name}」（帶隊：${leader.name}）。`,
              'milestone'
            )
          ),
        },
      };
    }

    case 'reset_talent_quota': {
      return {
        ok: true,
        state: {
          ...state,
          lastTalentDiscoveryYear: 0,
          logs: appendLog(
            state.logs,
            createLog(state.year, state.season, '[測試密技] 已重置年度舉賢次數，本年度可立即再次舉賢！', 'milestone')
          ),
        },
      };
    }

    case 'recruit_all_wandering': {
      const playerCityIds = new Set(
        Object.values(state.cities)
          .filter((c) => c.factionId === faction.id)
          .map((c) => c.id)
      );
      const newGenerals = { ...state.generals };
      let count = 0;
      for (const g of Object.values(state.generals)) {
        if (g.status === 'wandering' && playerCityIds.has(g.cityId)) {
          newGenerals[g.id] = {
            ...g,
            status: 'active',
            factionId: faction.id,
            loyalty: 95,
            role: g.role === 'wandering' ? 'general' : g.role,
            isRuler: false,
          };
          count++;
        }
      }
      return {
        ok: true,
        state: {
          ...state,
          generals: newGenerals,
          logs: appendLog(
            state.logs,
            createLog(
              state.year,
              state.season,
              count > 0
                ? `[測試密技] 已免費登庸境內 ${count} 位在野武將！`
                : '[測試密技] 目前我方領地都市內無在野武將可登庸。',
              'milestone'
            )
          ),
        },
      };
    }

    case 'max_generals': {
      const newGenerals = { ...state.generals };
      let count = 0;
      for (const g of Object.values(state.generals)) {
        if (g.status === 'active' && g.factionId === faction.id) {
          newGenerals[g.id] = {
            ...g,
            leadership: 100,
            combat: 100,
            intellect: 100,
            politics: 100,
            loyalty: 100,
          };
          count++;
        }
      }
      return {
        ok: true,
        state: {
          ...state,
          generals: newGenerals,
          logs: appendLog(
            state.logs,
            createLog(
              state.year,
              state.season,
              `[測試密技] 我方 ${count} 位現役武將四維能力與忠誠已全數拉滿（100）。`,
              'milestone'
            )
          ),
        },
      };
    }

    case 'grant_all_treasures': {
      const capital = Object.values(state.cities).find((c) => c.factionId === faction.id);
      if (!capital) return { state, ok: false, error: '找不到我方首都。' };
      const newGenerals = { ...state.generals };
      for (const g of Object.values(state.generals)) {
        if (g.treasureIds.length > 0 && g.factionId !== faction.id) {
          newGenerals[g.id] = { ...g, treasureIds: [] };
        }
      }
      const newTreasures = { ...state.treasures };
      for (const tr of Object.values(newTreasures)) {
        const keptHolder =
          tr.ownerGeneralId && newGenerals[tr.ownerGeneralId]?.factionId === faction.id
            ? tr.ownerGeneralId
            : null;
        newTreasures[tr.id] = {
          ...tr,
          ownerGeneralId: keptHolder,
          cityId: keptHolder ? newGenerals[keptHolder].cityId : capital.id,
        };
      }
      return {
        ok: true,
        state: {
          ...state,
          generals: newGenerals,
          treasures: newTreasures,
          logs: appendLog(
            state.logs,
            createLog(
              state.year,
              state.season,
              `[測試密技] 已將歐亞全部 ${Object.keys(newTreasures).length} 件歷史寶物納入「${capital.name}」國庫！`,
              'milestone'
            )
          ),
        },
      };
    }

    case 'toggle_lifespan': {
      const nextMode = state.lifespanMode === 'historical' ? 'immortal' : 'historical';
      return {
        ok: true,
        state: {
          ...state,
          lifespanMode: nextMode,
          logs: appendLog(
            state.logs,
            createLog(
              state.year,
              state.season,
              `[測試密技] 武將壽命模式已切換為「${nextMode === 'historical' ? '史實壽命' : '架空長壽'}」。`,
              'milestone'
            )
          ),
        },
      };
    }

    case 'fast_forward_year': {
      let working = state;
      for (let i = 0; i < 24; i++) {
        working = endTurn(working);
      }
      return {
        ok: true,
        state: {
          ...working,
          logs: appendLog(
            working.logs,
            createLog(
              working.year,
              working.season,
              `[測試密技] 時間快進 1 年，目前來到 ${formatGameDate(working.year, working.month ?? 1, working.halfMonth ?? 'early', working.season)}。`,
              'milestone'
            )
          ),
        },
      };
    }

    case 'annex_city': {
      const target = state.cities[action.cityId];
      if (!target) return { state, ok: false, error: '找不到指定都市。' };
      if (target.factionId === faction.id) {
        return { state, ok: false, error: '此都市已屬於我方。' };
      }
      const prevOwner = target.factionId;
      const newTiles = { ...state.tiles };
      const key = hexKey(target.col, target.row);
      if (newTiles[key]) {
        newTiles[key] = { ...newTiles[key], ownerFactionId: faction.id };
      }
      for (let r = Math.max(0, target.row - 2); r <= Math.min(state.mapRows - 1, target.row + 2); r++) {
        for (let c = Math.max(0, target.col - 2); c <= Math.min(state.mapCols - 1, target.col + 2); c++) {
          if (hexDistance({ col: target.col, row: target.row }, { col: c, row: r }) <= 2) {
            const nk = hexKey(c, r);
            const nt = newTiles[nk];
            if (nt && TERRAINS[nt.terrain].passable && (nt.ownerFactionId === prevOwner || !nt.ownerFactionId)) {
              newTiles[nk] = { ...nt, ownerFactionId: faction.id };
            }
          }
        }
      }
      return {
        ok: true,
        state: {
          ...state,
          tiles: newTiles,
          cities: {
            ...state.cities,
            [target.id]: {
              ...target,
              factionId: faction.id,
              loyalty: 90,
            },
          },
          logs: appendLog(
            state.logs,
            createLog(
              state.year,
              state.season,
              `[測試密技] 一鍵接管「${target.name}」併入${faction.name}版圖！`,
              'milestone'
            )
          ),
        },
      };
    }
  }
}

export const FACTION_COLOR_PRESETS: Array<{ color: string; accent: string; label: string }> = [
  { color: '#d4a13d', accent: '#fae19e', label: '金戈帝黃' },
  { color: '#b53a2d', accent: '#f5b3aa', label: '赤焰朱紅' },
  { color: '#2b7a78', accent: '#9be8df', label: '青嵐碧玉' },
  { color: '#445e93', accent: '#b7ccf5', label: '滄海靛藍' },
  { color: '#7a4282', accent: '#e4c2eb', label: '紫微玄曜' },
  { color: '#4d7c3f', accent: '#c3e3b8', label: '蒼松翠綠' },
  { color: '#c45b2d', accent: '#ffd0b8', label: '烈陽琥珀' },
  { color: '#c44574', accent: '#f8bdd2', label: '緋櫻玫紅' },
  { color: '#1f8f72', accent: '#9ee8d3', label: '翡翠湖綠' },
  { color: '#2d7cc4', accent: '#b5daf8', label: '湛藍晴空' },
  { color: '#8c5230', accent: '#e8c4ab', label: '焦糖赤銅' },
  { color: '#6e7b8b', accent: '#d2dae3', label: '銀霜玄灰' },
];

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

/** 由勢力主色推算柔和亮邊強調色（與白色以 55% 混合）。 */
export function deriveFactionAccentColor(hex: string): string {
  if (!HEX_COLOR_RE.test(hex)) return '#ffe59c';
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  const mix = (c: number) =>
    Math.min(255, Math.round(c + (255 - c) * 0.55))
      .toString(16)
      .padStart(2, '0');
  return `#${mix(r)}${mix(g)}${mix(b)}`;
}

/** 更改指定勢力的代表色與強調色（即時同步大地圖領土、城環、部隊、商隊與存檔）。 */
export function setFactionColor(
  state: GameState,
  factionId: string,
  color: string,
  accentColor?: string
): GameState {
  const faction = state.factions[factionId];
  if (!faction || !HEX_COLOR_RE.test(color)) return state;
  const normalized = color.toLowerCase();
  const nextAccent =
    accentColor && HEX_COLOR_RE.test(accentColor)
      ? accentColor.toLowerCase()
      : deriveFactionAccentColor(normalized);
  if (faction.color.toLowerCase() === normalized && (faction.accentColor ?? '').toLowerCase() === nextAccent) {
    return state;
  }
  return {
    ...state,
    factions: {
      ...state.factions,
      [factionId]: {
        ...faction,
        color: normalized,
        accentColor: nextAccent,
      },
    },
  };
}
