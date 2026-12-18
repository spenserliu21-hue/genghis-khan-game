import {
  BUILD_ACTIONS,
  CULTURES,
  SEASON_LABELS,
  SEASON_ORDER,
  TERRAINS,
  UNIT_COSTS,
} from '../data/cultures';
import { buildEurasiaWorld, MAP_COLS, MAP_ROWS } from '../data/eurasiaMap';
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
  BuildActionType,
  Caravan,
  CaravanTradeEstimate,
  City,
  CityIncomePreview,
  CultureLevels,
  GameState,
  InvestFocus,
  LogEntry,
  Season,
  SpecialtyId,
  TaxRate,
  UnitType,
} from '../types/game';
import {
  findBestPath,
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

export function createInitialGameState(playerFactionId = 'mongol'): GameState {
  const world = buildEurasiaWorld(playerFactionId);
  const playerFaction = world.factions[playerFactionId] ?? Object.values(world.factions)[0];
  const playerCapital = Object.values(world.cities).find(
    (c) => c.factionId === playerFaction.id
  );
  const playerWorker = Object.values(world.units).find(
    (u) => u.factionId === playerFaction.id && u.type === 'worker'
  );

  const selectedHexKey = playerCapital
    ? hexKey(playerCapital.col, playerCapital.row)
    : null;

  return {
    version: 3,
    started: true,
    year: 1206,
    season: 'spring',
    turn: 1,
    mapCols: MAP_COLS,
    mapRows: MAP_ROWS,
    tiles: world.tiles,
    factions: world.factions,
    cities: world.cities,
    generals: world.generals,
    units: world.units,
    caravans: world.caravans,
    market: createMarketState('spring', 1),
    playerFactionId: playerFaction.id,
    selectedHexKey,
    selectedUnitId: playerWorker?.id ?? null,
    logs: [
      createLog(
        1206,
        'spring',
        `1206年春，${playerFaction.rulerName}統率「${playerFaction.name}」於歐亞大陸啟程。派遣工作隊與跨城商隊，吸納四方文化、解鎖各國精銳與奇觀建設！`,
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

  const goldIncome = Math.round(baseGold + commerceBonus + roadBonus + specialBonusGold);
  const foodIncome = Math.round(baseFood + farmBonus + pastureBonus + villageFood + specialBonusFood);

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
  const territoryCount = Object.values(state.tiles).filter(
    (t) => t.ownerFactionId === factionId
  ).length;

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
      resolveRegionalSpecialty(unit.col, unit.row, tile.terrain);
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

  let focusLabel = '';
  switch (focus) {
    case 'agriculture':
      updatedCity.agriculture = clamp(city.agriculture + 6, 0, 100);
      updatedCity.cultureLevels.agriculture = clamp(city.cultureLevels.agriculture + 3, 0, 100);
      focusLabel = '開墾水利（農業）';
      break;
    case 'pasture':
      updatedCity.pastoral = clamp(city.pastoral + 6, 0, 100);
      updatedCity.cultureLevels.pasture = clamp(city.cultureLevels.pasture + 3, 0, 100);
      focusLabel = '擴充牧苑（牧畜）';
      break;
    case 'commerce':
      updatedCity.commerce = clamp(city.commerce + 6, 0, 100);
      updatedCity.cultureLevels.commerce = clamp(city.cultureLevels.commerce + 3, 0, 100);
      focusLabel = '振興市集（商業）';
      break;
    case 'defense':
      updatedCity.defense = clamp(city.defense + 6, 0, 100);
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
        const reg = resolveRegionalSpecialty(c, r, t.terrain);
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
  const distMult = 1 + Math.min(1.2, dist * 0.025);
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

    newCities[city.id] = {
      ...city,
      population: clamp(city.population + preview.popGrowth, 1000, maxPop),
      loyalty: clamp(
        city.loyalty + loyaltyDelta + (preview.nearbyAcademies > 0 || preview.nearbySpecialCount > 0 ? 1 : 0),
        20,
        100
      ),
      investedThisTurn: false,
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

  return {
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
}
