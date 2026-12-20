import { CUSTOM_PORTRAITS } from '../data/assets';
import {
  BUILD_ACTIONS,
  CULTURES,
  SEASON_LABELS,
  SEASON_ORDER,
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
  SPECIAL_BUILDING_UNLOCKS,
  SPECIALTIES,
  type SpecialImprovementType,
} from '../data/trade';
import type {
  AptitudeGrade,
  BuildActionType,
  Caravan,
  CaravanTradeEstimate,
  City,
  CityIncomePreview,
  CultureLevels,
  CustomGeneralDraft,
  GameState,
  General,
  GeneralGender,
  InvestFocus,
  LogEntry,
  MapStyleId,
  NewGameOptions,
  RegionTag,
  Season,
  SpecialtyId,
  TalentFocus,
  TaxRate,
  UnitAptitudes,
  UnitType,
} from '../types/game';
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
  const customFaction = options?.customFaction;
  const effectivePlayerId = customFaction ? 'custom_player' : playerFactionId;

  const world = buildEurasiaWorld(effectivePlayerId);
  const tiles = { ...world.tiles };
  const factions = { ...world.factions };
  const cities = { ...world.cities };
  const generals = { ...world.generals };
  const units = { ...world.units };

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
        population: 22000,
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

    // Spawn starting Worker & Scout units for custom faction
    const workerId = `unit_custom_worker_${entitySeq++}`;
    units[workerId] = {
      id: workerId,
      name: `${factions[cfId].name.slice(0, 2)}第一工作隊`,
      type: 'worker',
      factionId: cfId,
      col: capitalCity.col,
      row: capitalCity.row,
      ap: 6,
      maxAp: 6,
      strength: 30,
    };
    const neighbor =
      getNeighbors(capitalCity.col, capitalCity.row, MAP_COLS, MAP_ROWS).find((n) => {
        const nt = tiles[hexKey(n.col, n.row)];
        return nt && TERRAINS[nt.terrain].passable;
      }) ?? { col: capitalCity.col, row: capitalCity.row };
    const scoutId = `unit_custom_scout_${entitySeq++}`;
    units[scoutId] = {
      id: scoutId,
      name: `${factions[cfId].name.slice(0, 2)}巡邏騎兵`,
      type: 'scout',
      factionId: cfId,
      col: neighbor.col,
      row: neighbor.row,
      ap: 9,
      maxAp: 9,
      strength: 100,
    };
  }

  const playerFaction = factions[effectivePlayerId] ?? Object.values(factions)[0];

  return {
    version: 4,
    started: true,
    mapStyle,
    lifespanMode,
    lastTalentDiscoveryYear: 0,
    year: 1206,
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
    playerFactionId: playerFaction.id,
    selectedHexKey: null,
    selectedUnitId: null,
    logs: [
      createLog(
        1206,
        'spring',
        `1206年春，${playerFaction.rulerName}統率「${playerFaction.name}」於歐亞大陸啟程（${lifespanMode === 'historical' ? '史實壽命' : '架空長壽'}）。已載入 ${Object.keys(generals).length} 位名將、${Object.keys(factions).length} 大勢力與 ${Object.keys(cities).length} 座歷史名城！`,
        'milestone'
      ),
    ],
  };
}

/**
 * Computes a faction's peak knowledge across all owned cities for each culture axis.
 */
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

/**
 * Finds cities connected to `startCity` along continuous road/city/caravanserai hexes.
 */
export function findRoadConnectedCities(state: GameState, startCity: City): City[] {
  const startKey = hexKey(startCity.col, startCity.row);
  const visited = new Set<string>([startKey]);
  const queue: string[] = [startKey];
  const connected: City[] = [];

  while (queue.length > 0) {
    const cur = queue.shift()!;
    const { col, row } = parseHexKey(cur);
    const tile = state.tiles[cur];
    if (tile?.cityId && tile.cityId !== startCity.id) {
      const otherCity = state.cities[tile.cityId];
      if (otherCity) {
        connected.push(otherCity);
      }
    }

    for (const n of getNeighbors(col, row, state.mapCols, state.mapRows)) {
      const nKey = hexKey(n.col, n.row);
      if (visited.has(nKey)) continue;
      const nt = state.tiles[nKey];
      if (!nt) continue;
      if (nt.hasRoad || nt.cityId !== null || nt.improvement === 'caravanserai') {
        visited.add(nKey);
        queue.push(nKey);
      }
    }
  }

  return connected;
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
      farmBonus: 0,
      pastureBonus: 0,
      commerceBonus: 0,
      roadBonus: 0,
      specialBonusGold: 0,
      specialBonusFood: 0,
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

  // Scan within 2-hex radius around the city for improvements belonging to same faction (or unowned)
  const minRow = Math.max(0, city.row - 3);
  const maxRow = Math.min(state.mapRows - 1, city.row + 3);
  const minCol = Math.max(0, city.col - 3);
  const maxCol = Math.min(state.mapCols - 1, city.col + 3);

  for (let r = minRow; r <= maxRow; r++) {
    for (let c = minCol; c <= maxCol; c++) {
      const tile = state.tiles[hexKey(c, r)];
      if (!tile || tile.improvement === 'none') continue;
      if (tile.ownerFactionId && tile.ownerFactionId !== city.factionId) continue;
      const dist = hexDistance({ col: city.col, row: city.row }, { col: tile.col, row: tile.row });
      if (dist <= 2) {
        if (tile.resourceSpecialtyId) {
          nearbyHarvestedResources++;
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

  const taxMult = city.taxRate === 'high' ? 1.3 : city.taxRate === 'low' ? 0.75 : 1;
  const autumnMult = state.season === 'autumn' ? 1.4 : state.season === 'winter' ? 0.8 : 1;

  const baseGold = Math.round(
    (45 + city.commerce * 1.15 + city.population / 520 + city.scale * 18) * taxMult
  );
  const commerceBonus =
    nearbyMarkets * 48 +
    nearbyVillages * 24 +
    nearbyPastures * 12 +
    nearbyHarvestedResources * 30;
  const roadBonus = connectedCities.reduce(
    (sum, other) => sum + (other.culture !== city.culture ? 45 : 28),
    0
  );
  const specialBonusGold =
    nearbyCaravanserais * 75 + nearbyHorseBreedings * 45 + nearbyCitadels * 25;

  const baseFood = Math.round(
    (65 + city.agriculture * 1.4 + city.pastoral * 0.9 + city.scale * 22) * autumnMult
  );
  const farmBonus = Math.round((nearbyFarms * 55 + nearbyRiverFarms * 15) * autumnMult);
  const pastureBonus = Math.round(nearbyPastures * 38 * (state.season === 'winter' ? 0.9 : 1));
  const villageFood = nearbyVillages * 28;
  const specialBonusFood = Math.round(
    nearbyCanals * 95 * autumnMult +
      nearbyHorseBreedings * 60 * (state.season === 'winter' ? 0.95 : 1)
  );

  const goldIncomeRaw = Math.round(baseGold + commerceBonus + roadBonus + specialBonusGold);
  const foodIncomeRaw = Math.round(baseFood + farmBonus + pastureBonus + villageFood + specialBonusFood);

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
  const goldIncome = Math.round(goldIncomeRaw * govMult);
  const foodIncome = Math.round(foodIncomeRaw * govMult);

  const loyaltyFactor = city.loyalty >= 75 ? 1.15 : city.loyalty < 50 ? 0.6 : 1;
  const taxPopMult = city.taxRate === 'low' ? 1.35 : city.taxRate === 'high' ? 0.65 : 1;
  const popGrowth = Math.round(
    (120 + city.scale * 60 + nearbyVillages * 110 + nearbyFarms * 45 + nearbyCanals * 90) *
      loyaltyFactor *
      taxPopMult
  );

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
    farmBonus,
    pastureBonus,
    commerceBonus,
    roadBonus,
    specialBonusGold,
    specialBonusFood,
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
  const updatedUnit = {
    ...unit,
    col: targetCol,
    row: targetRow,
    ap: newAp,
    roadPlan: null,
  };

  return {
    ok: true,
    state: {
      ...state,
      tiles: newTiles,
      units: {
        ...state.units,
        [unit.id]: updatedUnit,
      },
      selectedHexKey: targetKey,
      selectedUnitId: unit.id,
    },
  };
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

  // Culture-unlocked special buildings check
  if (def.isSpecial && action in SPECIAL_BUILDING_UNLOCKS) {
    const unlockDef = SPECIAL_BUILDING_UNLOCKS[action as SpecialImprovementType];
    const factionCulture = getFactionCultureLevels(state, unit.factionId);
    const reqCheck = meetsCultureRequirement(factionCulture, unlockDef.requirements);
    if (!reqCheck.met) {
      return { allowed: false, reason: `文化未解鎖（需 ${reqCheck.missing.join('、')}）` };
    }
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

function pickNewCityName(state: GameState, factionId: string, customName?: string): string {
  const trimmed = customName?.trim();
  if (trimmed) return trimmed;
  const faction = state.factions[factionId];
  const pool = faction ? CULTURES[faction.culture].newCityNames : [];
  const existingNames = new Set(Object.values(state.cities).map((c) => c.name));
  const candidate = pool.find((n) => !existingNames.has(n));
  if (candidate) return candidate;
  return `${faction?.name.slice(0, 2) ?? '新'}鎮 ${Object.keys(state.cities).length + 1}`;
}

export function buildImprovement(
  state: GameState,
  unitId: string,
  action: BuildActionType,
  customCityName?: string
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
    const cityName = pickNewCityName(state, unit.factionId, customCityName);
    const newCityId = `city_${Date.now()}_${entitySeq++}`;
    const cultureInfo = CULTURES[faction.culture];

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
      culture: faction.culture,
      scale: 1,
      population: 6500,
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
    };

    delete newUnits[unit.id];
    logText = `${faction.name}築造了新都市「${cityName}」（特產：${localSpecDef.name}），勢力版圖隨之擴張！`;
  } else {
    newTiles[key] = {
      ...tile,
      improvement: action,
      hasRoad: action === 'caravanserai' ? true : tile.hasRoad,
      ownerFactionId: tile.ownerFactionId ?? unit.factionId,
    };

    if (action === 'village') {
      for (const n of getNeighbors(unit.col, unit.row, state.mapCols, state.mapRows)) {
        const nKey = hexKey(n.col, n.row);
        const nt = newTiles[nKey];
        if (nt && TERRAINS[nt.terrain].passable && !nt.ownerFactionId) {
          newTiles[nKey] = { ...nt, ownerFactionId: unit.factionId };
        }
      }
    }

    logText = `${faction.name}於 (${unit.col}, ${unit.row}) 完成了「${def.label}」。`;
  }

  if (action !== 'new_city' && newUnits[unit.id]) {
    newUnits[unit.id] = {
      ...unit,
      ap: Math.max(0, Math.round((unit.ap - def.apCost) * 100) / 100),
    };
  }

  return {
    ok: true,
    state: {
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
          action === 'new_city' || def.isSpecial ? 'milestone' : 'build'
        )
      ),
    },
  };
}

export function canRecruitUnit(
  state: GameState,
  cityId: string,
  unitType: UnitType
): { allowed: boolean; reason?: string } {
  const city = state.cities[cityId];
  if (!city) return { allowed: false, reason: '找不到指定都市' };
  const faction = state.factions[city.factionId];
  if (!faction) return { allowed: false, reason: '找不到所屬勢力' };

  const spec = UNIT_COSTS[unitType];
  if (spec.unlockReq) {
    const factionCulture = getFactionCultureLevels(state, faction.id);
    const reqCheck = meetsCultureRequirement(factionCulture, spec.unlockReq);
    if (!reqCheck.met) {
      return { allowed: false, reason: `須先達成 ${reqCheck.missing.join('、')}` };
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

export function recruitUnit(
  state: GameState,
  cityId: string,
  unitType: UnitType
): ActionResult {
  const check = canRecruitUnit(state, cityId, unitType);
  if (!check.allowed) {
    return { state, ok: false, error: check.reason };
  }

  const city = state.cities[cityId];
  const faction = state.factions[city.factionId];
  const spec = UNIT_COSTS[unitType];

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
  const newUnit = {
    id: unitId,
    name: `${city.name}${spec.label}`,
    type: unitType,
    factionId: faction.id,
    col: spawn.col,
    row: spawn.row,
    ap: spec.maxAp,
    maxAp: spec.maxAp,
    strength: spec.strength,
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
          `「${city.name}」編組了新部隊：${newUnit.name}。`,
          spec.unlockReq ? 'milestone' : 'build'
        )
      ),
    },
  };
}

export function investCity(
  state: GameState,
  cityId: string,
  focus: InvestFocus
): ActionResult {
  const city = state.cities[cityId];
  if (!city) return { state, ok: false, error: '找不到都市。' };
  const faction = state.factions[city.factionId];
  if (!faction) return { state, ok: false, error: '找不到所屬勢力。' };

  const cost = 120;
  if (city.investedThisTurn) {
    return { state, ok: false, error: '本季此都市已進行過內政投資。' };
  }
  if (faction.gold < cost) {
    return { state, ok: false, error: `資金不足（需要 金${cost}）。` };
  }

  const updatedCity: City = {
    ...city,
    investedThisTurn: true,
    loyalty: clamp(city.loyalty + 2, 0, 100),
    cultureLevels: { ...city.cultureLevels },
  };

  let govBonusGrowth = 0;
  if (city.governorGeneralId) {
    const gov = state.generals[city.governorGeneralId];
    if (gov && gov.status === 'active' && gov.factionId === city.factionId) {
      const effGov = getEffectiveGeneralStats(state, gov);
      if (gov.traits.includes('名相') || effGov.politics >= 80) {
        govBonusGrowth = 2;
      }
    }
  }
  const growth = 6 + govBonusGrowth;

  let focusLabel = '';
  switch (focus) {
    case 'agriculture':
      updatedCity.agriculture = clamp(city.agriculture + growth, 0, 100);
      updatedCity.cultureLevels.agriculture = clamp(city.cultureLevels.agriculture + 3, 0, 100);
      focusLabel = '開墾水利（農業）';
      break;
    case 'pasture':
      updatedCity.pastoral = clamp(city.pastoral + growth, 0, 100);
      updatedCity.cultureLevels.pasture = clamp(city.cultureLevels.pasture + 3, 0, 100);
      focusLabel = '擴充牧苑（牧畜）';
      break;
    case 'commerce':
      updatedCity.commerce = clamp(city.commerce + growth, 0, 100);
      updatedCity.cultureLevels.commerce = clamp(city.cultureLevels.commerce + 3, 0, 100);
      focusLabel = '振興市集（商業）';
      break;
    case 'defense':
      updatedCity.defense = clamp(city.defense + growth, 0, 100);
      updatedCity.cultureLevels.architecture = clamp(city.cultureLevels.architecture + 3, 0, 100);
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
          `「${city.name}」投入金 ${cost} 執行${focusLabel}，城市繁榮度提升。`,
          'economy'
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
  const requiredPop = city.scale * 11000;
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
  return {
    ok: true,
    state: {
      ...state,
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
          `「${city.name}」擴建為 Lv.${nextScale} 大都市！`,
          'milestone'
        )
      ),
    },
  };
}

// --- Phase 2: Caravan Trade & Culture Diffusion ---

function computeCultureDiffusion(homeCity: City, targetCity: City): Partial<CultureLevels> {
  const gains: Partial<CultureLevels> = {};
  for (const axis of CULTURE_AXIS_ORDER) {
    const diff = targetCity.cultureLevels[axis] - homeCity.cultureLevels[axis];
    if (diff > 0) {
      gains[axis] = clamp(Math.ceil(diff * 0.18), 2, 7);
    }
  }
  const targetSpec = SPECIALTIES[targetCity.specialtyId];
  if (targetSpec) {
    for (const axis of targetSpec.cultureBoosts) {
      gains[axis] = clamp((gains[axis] ?? 0) + 2, 1, 8);
    }
  }
  return gains;
}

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
  const commerceMult = 1 + (home.commerce + home.cultureLevels.commerce) / 400;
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
  const estimatedOneWayTurns = Math.max(1, Math.ceil(totalPathCost / CARAVAN_COST.baseSpeed));
  const cultureGains = computeCultureDiffusion(home, target);

  return {
    reachable: true,
    pathLength: path.length - 1,
    estimatedOneWayTurns,
    estimatedGoldPerTrip,
    isCrossCulture,
    cultureGains,
    cargoSpecialtyId: chosenCargo,
    marketMultiplier,
    demandFactor,
    availableCargos,
  };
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
  if (activeCount >= CARAVAN_COST.maxPerFaction) {
    return {
      state,
      ok: false,
      error: `勢力商隊已達上限（最多 ${CARAVAN_COST.maxPerFaction} 支）。`,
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
    if (!home || !target || !faction || caravan.path.length < 2) {
      delete newCaravans[caravan.id];
      continue;
    }

    let budget = state.season === 'winter' ? Math.max(3, caravan.speed - 1) : caravan.speed;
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
      const legGold = Math.max(
        60,
        dir === 'outbound'
          ? estimate.estimatedGoldPerTrip
          : Math.round(estimate.estimatedGoldPerTrip * 0.85)
      );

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
        pendingCultureGain = computeCultureDiffusion(home, target);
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
        // Returned home: apply culture diffusion & increment trips
        tripsCompleted++;
        const updatedHomeLevels: CultureLevels = { ...home.cultureLevels };
        const gainedSummary: string[] = [];

        for (const axis of CULTURE_AXIS_ORDER) {
          const add = pendingCultureGain[axis] ?? 0;
          if (add > 0) {
            const nextVal = clamp((updatedHomeLevels[axis] ?? 0) + add, 0, 100);
            if (nextVal > updatedHomeLevels[axis]) {
              updatedHomeLevels[axis] = nextVal;
              gainedSummary.push(`${CULTURE_AXIS_LABELS[axis]}+${add}`);
            }
          }
        }

        newCities[home.id] = {
          ...home,
          commerce: clamp(home.commerce + 1, 0, 100),
          cultureLevels: updatedHomeLevels,
        };

        // Subtle +1 knowledge spillover to other cities in the same faction
        for (const otherCity of Object.values(newCities)) {
          if (otherCity.factionId !== faction.id || otherCity.id === home.id) continue;
          const nextLevels = { ...otherCity.cultureLevels };
          for (const axis of CULTURE_AXIS_ORDER) {
            if ((pendingCultureGain[axis] ?? 0) > 0) {
              nextLevels[axis] = clamp((nextLevels[axis] ?? 0) + 1, 0, 100);
            }
          }
          newCities[otherCity.id] = { ...otherCity, cultureLevels: nextLevels };
        }

        if (faction.id === state.playerFactionId) {
          const diffText = gainedSummary.length > 0 ? `｜文化傳播：${gainedSummary.join('、')}` : '';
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

function runAiTurn(state: GameState): GameState {
  let working = state;

  for (const faction of Object.values(working.factions)) {
    if (faction.id === working.playerFactionId) continue;

    // 1. AI invests in one city if wealthy
    const myCities = Object.values(working.cities).filter((c) => c.factionId === faction.id);
    if (myCities.length > 0 && working.factions[faction.id].gold >= 300) {
      const targetCity = myCities[working.turn % myCities.length];
      const focus: InvestFocus =
        faction.culture === 'mongol'
          ? 'pasture'
          : faction.culture === 'islamic'
            ? 'commerce'
            : 'agriculture';
      const inv = investCity(working, targetCity.id, focus);
      if (inv.ok) working = inv.state;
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

    // 3. Ensure AI has at least 1 worker
    const myWorkers = Object.values(working.units).filter(
      (u) => u.factionId === faction.id && u.type === 'worker'
    );
    if (myWorkers.length === 0 && myCities.length > 0 && working.factions[faction.id].gold >= 260) {
      const rec = recruitUnit(working, myCities[0].id, 'worker');
      if (rec.ok) working = rec.state;
    }

    // 4. AI moves each worker toward an unimproved nearby tile and builds road/farm/pasture
    const currentWorkers = Object.values(working.units).filter(
      (u) => u.factionId === faction.id && u.type === 'worker'
    );
    for (const worker of currentWorkers) {
      const curTile = working.tiles[hexKey(worker.col, worker.row)];
      if (curTile && !curTile.cityId && curTile.improvement === 'none') {
        const preferredAction: BuildActionType =
          faction.culture === 'mongol' && (curTile.terrain === 'steppe' || curTile.terrain === 'plains')
            ? 'pasture'
            : curTile.terrain === 'plains' || curTile.terrain === 'forest'
              ? 'farm'
              : !curTile.hasRoad
                ? 'road'
                : 'market';

        const check = canPerformBuildAction(working, worker.id, preferredAction);
        if (check.allowed) {
          working = buildImprovement(working, worker.id, preferredAction).state;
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
            item.tile.improvement === 'none' &&
            (!item.tile.ownerFactionId || item.tile.ownerFactionId === faction.id)
        );

      if (candidates.length > 0) {
        const pick = candidates[(working.turn + worker.col) % candidates.length];
        const moved = moveUnitInternal(working, worker.id, pick.tile.col, pick.tile.row);
        if (moved.ok) {
          working = moved.state;
          const afterWorker = working.units[worker.id];
          if (afterWorker) {
            const action: BuildActionType = !pick.tile.hasRoad
              ? 'road'
              : faction.culture === 'mongol'
                ? 'pasture'
                : 'farm';
            if (canPerformBuildAction(working, afterWorker.id, action).allowed) {
              working = buildImprovement(working, afterWorker.id, action).state;
            }
          }
        }
      }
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

  const rng = seededRandom(params.seed ?? Date.now() + state.turn * 997);
  const regionTag: RegionTag = faction.regionTag ?? 'chinese';
  const preview = generateTalentPreview(regionTag, params.gender, params.seed ?? Date.now());
  const finalName = params.name?.trim() || preview.suggestedName;
  const finalPortrait = params.portraitUrl || preview.suggestedPortraitUrl;

  let leadership = 65;
  let combat = 65;
  let intellect = 65;
  let politics = 65;
  const traits: string[] = [];

  if (params.focus === 'domestic') {
    leadership = randRange(rng, 42, 68);
    combat = randRange(rng, 35, 62);
    intellect = randRange(rng, 70, 92);
    politics = randRange(rng, 74, 94);
    const pool = TALENT_TRAIT_POOLS.domestic;
    traits.push(pool[Math.floor(rng() * pool.length)]);
  } else if (params.focus === 'military') {
    leadership = randRange(rng, 74, 94);
    combat = randRange(rng, 76, 95);
    intellect = randRange(rng, 42, 70);
    politics = randRange(rng, 35, 62);
    const pool = TALENT_TRAIT_POOLS.military;
    traits.push(pool[Math.floor(rng() * pool.length)]);
  } else {
    const isProdigy = rng() < 0.1;
    const min = isProdigy ? 82 : 65;
    const max = isProdigy ? 92 : 86;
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

  const newGeneral: General = {
    id: `talent_${state.year}_${entitySeq++}`,
    name: finalName,
    factionId: faction.id,
    cityId: city.id,
    homeCityId: city.id,
    regionTag,
    gender: params.gender,
    birthYear: state.year - 18,
    deathYear: state.year + 42,
    role: params.focus === 'domestic' ? 'minister' : 'general',
    status: 'active',
    leadership,
    combat,
    intellect,
    politics,
    loyalty: 95,
    isRuler: false,
    title:
      params.focus === 'domestic'
        ? '舉賢能臣'
        : params.focus === 'military'
          ? '新銳猛將'
          : '全才奇才',
    aptitudes,
    traits,
    traitNote: `年度舉賢發掘（${traits.join('・')}）`,
    portraitUrl: finalPortrait,
    treasureIds: [],
  };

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
          `年度舉賢！${faction.name}於「${city.name}」發掘並培養「${newGeneral.name}」（${focusLabel}：統${leadership}/武${combat}/智${intellect}/政${politics}）。`,
          'milestone'
        )
      ),
    },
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
          role: gen.role === 'wandering' ? 'general' : gen.role,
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
 * Runs every Spring:
 * 1) Father–Son Age-15 Auto-Service Rule
 * 2) Historical Lifespan Aging, Death & Automatic Ruler Succession
 */
function processYearlyLifecycle(state: GameState, nextYear: number): GameState {
  const newGenerals: Record<string, General> = { ...state.generals };
  const newFactions = { ...state.factions };
  let logs = state.logs;

  // 1. Coming-of-age at 15 years old
  for (const g of Object.values(newGenerals)) {
    if (g.status !== 'unborn') continue;
    if (nextYear - g.birthYear < 15) continue;

    if (g.fatherId && newGenerals[g.fatherId]) {
      const father = newGenerals[g.fatherId];
      if (father.status === 'active' && father.factionId && newFactions[father.factionId]) {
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
            `${father.name}之子「${g.name}」年滿 15 歲，隨父出仕於${targetFaction.name}！`,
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
          cityId: targetCityId,
        };
        logs = appendLog(
          logs,
          createLog(
            nextYear,
            'spring',
            `${father.name}之子「${g.name}」年滿 15 歲，因父不在任，於「${cityName}」在野登場！`,
            'info'
          )
        );
      }
    } else if (g.factionId && newFactions[g.factionId]) {
      const factionCities = Object.values(state.cities).filter((c) => c.factionId === g.factionId);
      const cityId = state.cities[g.homeCityId]?.factionId === g.factionId
        ? g.homeCityId
        : factionCities[0]?.id ?? g.homeCityId;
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
    } else {
      const cityName = state.cities[g.homeCityId]?.name ?? '各地';
      newGenerals[g.id] = {
        ...g,
        status: 'wandering',
        factionId: null,
        cityId: g.homeCityId,
      };
      if (state.cities[g.homeCityId]?.factionId === state.playerFactionId) {
        logs = appendLog(
          logs,
          createLog(nextYear, 'spring', `在野人士「${g.name}」於「${cityName}」現身，可前往登庸。`, 'info')
        );
      }
    }
  }

  // 2. Historical lifespan aging & succession
  if (state.lifespanMode === 'historical') {
    const deceasedRulerFactions: string[] = [];

    for (const g of Object.values(newGenerals)) {
      if (g.status !== 'active' && g.status !== 'wandering') continue;
      const lifespanBonus = g.treasureIds.reduce(
        (sum, tid) => sum + (state.treasures[tid]?.lifespanBonus ?? 0),
        0
      );
      if (nextYear < g.deathYear + lifespanBonus) continue;

      const wasRuler = g.isRuler && g.factionId;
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
    logs,
  };
}

export function endTurn(state: GameState): GameState {
  // 1. Run AI turns for non-player factions
  let working = runAiTurn(state);

  // 2. Advance active trade caravans & apply trade profits / culture diffusion
  working = advanceCaravans(working);

  // 3. Collect seasonal city income, pop growth, loyalty, and special building culture bonuses
  const newFactions = { ...working.factions };
  const newCities = { ...working.cities };

  let playerGoldDelta = 0;
  let playerFoodDelta = 0;

  for (const city of Object.values(working.cities)) {
    const preview = calculateCityPreview(working, city.id);
    const faction = newFactions[city.factionId];
    if (faction) {
      newFactions[faction.id] = {
        ...faction,
        gold: Math.max(0, faction.gold + preview.goldIncome),
        food: Math.max(0, faction.food + preview.foodIncome),
      };
      if (faction.id === working.playerFactionId) {
        playerGoldDelta += preview.goldIncome;
        playerFoodDelta += preview.foodIncome;
      }
    }

    const loyaltyDelta =
      city.taxRate === 'low' ? 2 : city.taxRate === 'high' ? -3 : 0;
    const academyBonus = preview.nearbyAcademies;
    const maxPop = city.scale * 18000;

    const hasGov =
      city.governorGeneralId &&
      working.generals[city.governorGeneralId]?.status === 'active' &&
      working.generals[city.governorGeneralId]?.factionId === city.factionId;

    newCities[city.id] = {
      ...city,
      population: clamp(city.population + preview.popGrowth, 1000, maxPop),
      loyalty: clamp(
        city.loyalty +
          loyaltyDelta +
          (preview.nearbyAcademies > 0 || preview.nearbySpecialCount > 0 ? 1 : 0) +
          (hasGov ? 1 : 0),
        20,
        100
      ),
      investedThisTurn: false,
      emergencyLevyThisTurn: false,
      cultureLevels: {
        ...city.cultureLevels,
        scholarship: clamp((city.cultureLevels.scholarship ?? 0) + academyBonus, 0, 100),
        commerce: clamp(
          (city.cultureLevels.commerce ?? 0) + (preview.roadConnected ? 1 : 0),
          0,
          100
        ),
      },
    };
  }

  // 4. Advance season, year & dynamic commodity market
  const curIdx = SEASON_ORDER.indexOf(working.season);
  const nextIdx = (curIdx + 1) % SEASON_ORDER.length;
  const nextSeason = SEASON_ORDER[nextIdx];
  const nextYear = nextIdx === 0 ? working.year + 1 : working.year;
  const nextTurn = working.turn + 1;
  const nextMarket = createMarketState(
    nextSeason,
    nextTurn,
    working.market?.recentSupply ?? {}
  );

  // 5. Refresh unit AP
  const newUnits = { ...working.units };
  for (const unit of Object.values(working.units)) {
    const winterPenalty = nextSeason === 'winter' ? 1 : 0;
    newUnits[unit.id] = {
      ...unit,
      ap: Math.max(2, unit.maxAp - winterPenalty),
    };
  }

  const seasonNote =
    nextSeason === 'autumn'
      ? '（秋季農田收成 +40%）'
      : nextSeason === 'winter'
        ? '（寒冬來臨，行軍與商隊速度減緩）'
        : '';

  const headlineTrend = nextMarket.trends[0]?.title
    ? `｜商情：${nextMarket.trends[0].title}`
    : '';

  const logEntry = createLog(
    nextYear,
    nextSeason,
    `進入 ${nextYear}年${SEASON_LABELS[nextSeason]} ${seasonNote}｜都市歲入：金 +${playerGoldDelta}、糧 +${playerFoodDelta}${headlineTrend}`,
    'economy'
  );

  let nextState: GameState = {
    ...working,
    year: nextYear,
    season: nextSeason,
    turn: nextTurn,
    factions: newFactions,
    cities: newCities,
    units: newUnits,
    market: nextMarket,
    logs: appendLog(working.logs, logEntry),
  };

  // 6. Auto-advance active Work Corps road-paving plans using fresh seasonal AP
  for (const unit of Object.values(nextState.units)) {
    if (unit.type === 'worker' && unit.roadPlan && unit.roadPlan.path.length > 0) {
      nextState = advanceSingleWorkerRoadPlan(nextState, unit.id);
    }
  }

  if (nextSeason === 'spring') {
    return processYearlyLifecycle(nextState, nextYear);
  }
  return nextState;
}

// --- Multi-Waypoint Automatic Road Construction (《信長之野望・天道》式規劃鋪設街道) ---

export const AUTO_ROAD_GOLD_PER_HEX = 50;
export const AUTO_ROAD_FOOD_PER_HEX = 15;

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

function getRoadSupervisionParams(
  state: GameState,
  factionId: string,
  generalId?: string
): { goldPerHex: number; foodPerHex: number; speedMult: number; general: General | null } {
  const gen = generalId ? state.generals[generalId] : null;
  const validGen =
    gen && gen.status === 'active' && gen.factionId === factionId ? gen : null;
  const hasPioneer = Boolean(validGen?.traits.includes('開拓'));
  const goldPerHex = hasPioneer ? 42 : AUTO_ROAD_GOLD_PER_HEX;
  const foodPerHex = hasPioneer ? 12 : AUTO_ROAD_FOOD_PER_HEX;
  const isFast =
    Boolean(validGen) &&
    (hasPioneer ||
      (validGen!.leadership + validGen!.politics >= 150));
  const speedMult = isFast ? 0.72 : 1.0;
  return { goldPerHex, foodPerHex, speedMult, general: validGen };
}

export function expandRoadWaypoints(
  state: GameState,
  factionId: string,
  waypoints: Array<{ col: number; row: number }>,
  generalId?: string
): RoadPlanPreview {
  const sup = getRoadSupervisionParams(state, factionId, generalId);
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
        0.5,
        (getMoveCost(tile, state.season) * 0.65 + 0.45) * sup.speedMult
      );
    } else if (i > 0) {
      totalAp += 0.5;
    }
  }

  const newRoadCount = seenNew.size;
  const estimatedTurns = newRoadCount > 0 ? Math.max(1, Math.ceil(totalAp / 6)) : 0;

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

  const sup = getRoadSupervisionParams(state, unit.factionId, unit.roadPlan.generalId);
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
          0.5,
          Math.round((getMoveCost(tile, state.season) * 0.65 + 0.45) * sup.speedMult * 100) / 100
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
  waypoints: Array<{ col: number; row: number }>,
  generalId?: string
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
  const expanded = expandRoadWaypoints(state, unit.factionId, fullWaypoints, generalId);
  if (!expanded.valid) {
    return { state, ok: false, error: expanded.error ?? '路徑規劃失敗。' };
  }
  if (expanded.newRoadCount === 0) {
    return { state, ok: false, error: '所選路線皆已建有街道或都市，無需重複鋪設。' };
  }

  const startTile = state.tiles[hexKey(unit.col, unit.row)];
  const startNeedsRoad = Boolean(startTile && !startTile.hasRoad && !startTile.cityId);
  const startIdx = startNeedsRoad ? 0 : 1;

  const sup = getRoadSupervisionParams(state, unit.factionId, generalId);
  const supLabel = sup.general ? `（督造：${sup.general.name}）` : '（無督造武將，穩步鋪設）';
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
          generalId: sup.general?.id,
        },
      },
    },
    logs: appendLog(
      state.logs,
      createLog(
        state.year,
        state.season,
        `${faction?.name ?? '我軍'}下達「${unit.name}」街道鋪設工程${supLabel}：共需新鋪 ${expanded.newRoadCount} 格，預估總費 金${expanded.goldCost} / 糧${expanded.foodCost}（約 ${expanded.estimatedTurns} 季）。`,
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
      loyalty: prevHolder.isRuler ? prevHolder.loyalty : clamp(prevHolder.loyalty - 6, 0, 100),
    };
  } else if (!tr.cityId || state.cities[tr.cityId]?.factionId !== state.playerFactionId) {
    return { state, ok: false, error: '此寶物不在我方領地都市寶庫中。' };
  }

  const updatedTarget = newGenerals[gen.id];
  const nextLoyalty = clamp(updatedTarget.loyalty + tr.loyaltyBonus, 0, 100);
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
          loyalty: holder.isRuler ? holder.loyalty : clamp(holder.loyalty - 6, 0, 100),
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
      const newCities = { ...state.cities };
      for (const city of Object.values(state.cities)) {
        if (city.factionId !== faction.id) continue;
        newCities[city.id] = {
          ...city,
          cultureLevels: {
            agriculture: 100,
            pasture: 100,
            weapons: 100,
            tactics: 100,
            commerce: 100,
            architecture: 100,
            scholarship: 100,
            craft: 100,
          },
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
              '[測試密技] 我方所有都市八大文化等級已全滿（100），解鎖全部 18 兵種與 4 大特色建築。',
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
          population: 90000,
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

      const unitId = `unit_cheat_${Date.now()}_${entitySeq++}`;
      const newUnit = {
        id: unitId,
        name: `[密]${city.name}${spec.label}`,
        type: action.unitType,
        factionId: faction.id,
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
          units: { ...state.units, [unitId]: newUnit },
          selectedHexKey: hexKey(spawn.col, spawn.row),
          selectedUnitId: unitId,
          logs: appendLog(
            state.logs,
            createLog(
              state.year,
              state.season,
              `[測試密技] 於「${city.name}」周邊免費生成部隊「${newUnit.name}」。`,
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
      for (let i = 0; i < 4; i++) {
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
              `[測試密技] 時間快進 1 年，目前來到 ${working.year} 年${SEASON_LABELS[working.season]}。`,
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
