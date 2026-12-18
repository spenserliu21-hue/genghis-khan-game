import {
  BUILD_ACTIONS,
  CULTURES,
  SEASON_LABELS,
  SEASON_ORDER,
  TERRAINS,
  UNIT_COSTS,
} from '../data/cultures';
import { buildEurasiaWorld, MAP_COLS, MAP_ROWS } from '../data/eurasiaMap';
import type {
  BuildActionType,
  City,
  CityIncomePreview,
  GameState,
  InvestFocus,
  LogEntry,
  Season,
  TaxRate,
  UnitType,
} from '../types/game';
import { getNeighbors, getReachableHexes, hexDistance, hexKey, parseHexKey } from '../utils/hex';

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
  return [entry, ...logs].slice(0, 60);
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
    version: 1,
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
    playerFactionId: playerFaction.id,
    selectedHexKey,
    selectedUnitId: playerWorker?.id ?? null,
    logs: [
      createLog(
        1206,
        'spring',
        `1206年春，${playerFaction.rulerName}統率「${playerFaction.name}」於歐亞大陸啟程。派遣工作隊修路、開墾或建城，奠定霸業根基！`,
        'milestone'
      ),
    ],
  };
}

/**
 * Finds cities connected to `startCity` along continuous road/city hexes.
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
      if (nt.hasRoad || nt.cityId !== null) {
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
      farmBonus: 0,
      pastureBonus: 0,
      commerceBonus: 0,
      roadBonus: 0,
    };
  }

  let nearbyFarms = 0;
  let nearbyPastures = 0;
  let nearbyVillages = 0;
  let nearbyMarkets = 0;
  let nearbyAcademies = 0;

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
        }
      }
    }
  }

  const connectedCities = findRoadConnectedCities(state, city);
  const connectedCityCount = connectedCities.length;
  const roadConnected = connectedCityCount > 0;

  const taxMult = city.taxRate === 'high' ? 1.3 : city.taxRate === 'low' ? 0.75 : 1;
  const autumnMult = state.season === 'autumn' ? 1.4 : state.season === 'winter' ? 0.8 : 1;

  const baseGold = Math.round((45 + city.commerce * 1.15 + city.population / 520 + city.scale * 18) * taxMult);
  const commerceBonus = nearbyMarkets * 48 + nearbyVillages * 24 + nearbyPastures * 12;
  const roadBonus = connectedCities.reduce(
    (sum, other) => sum + (other.culture !== city.culture ? 45 : 28),
    0
  );

  const baseFood = Math.round((65 + city.agriculture * 1.4 + city.pastoral * 0.9 + city.scale * 22) * autumnMult);
  const farmBonus = Math.round(nearbyFarms * 55 * autumnMult);
  const pastureBonus = Math.round(nearbyPastures * 38 * (state.season === 'winter' ? 0.9 : 1));
  const villageFood = nearbyVillages * 28;

  const goldIncome = Math.round(baseGold + commerceBonus + roadBonus);
  const foodIncome = Math.round(baseFood + farmBonus + pastureBonus + villageFood);

  const loyaltyFactor = city.loyalty >= 75 ? 1.15 : city.loyalty < 50 ? 0.6 : 1;
  const taxPopMult = city.taxRate === 'low' ? 1.35 : city.taxRate === 'high' ? 0.65 : 1;
  const popGrowth = Math.round(
    (120 + city.scale * 60 + nearbyVillages * 110 + nearbyFarms * 45) * loyaltyFactor * taxPopMult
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
    farmBonus,
    pastureBonus,
    commerceBonus,
    roadBonus,
  };
}

export function getFactionSummary(state: GameState, factionId: string): {
  goldIncome: number;
  foodIncome: number;
  totalPopulation: number;
  cityCount: number;
  unitCount: number;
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
  const territoryCount = Object.values(state.tiles).filter(
    (t) => t.ownerFactionId === factionId
  ).length;

  return { goldIncome, foodIncome, totalPopulation, cityCount, unitCount, territoryCount };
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

  // Claim unowned passable tile when moving onto it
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

    newTiles[key] = {
      ...tile,
      cityId: newCityId,
      hasRoad: true,
      improvement: 'none',
      ownerFactionId: unit.factionId,
    };

    // Claim immediate empty passable neighbors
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
      specialty: '開拓物資',
      cultureLevels: { ...cultureInfo.baseCultureLevels },
      investedThisTurn: false,
    };

    delete newUnits[unit.id];
    logText = `${faction.name}築造了新都市「${cityName}」，勢力版圖隨之擴張！`;
  } else {
    newTiles[key] = {
      ...tile,
      improvement: action,
      ownerFactionId: tile.ownerFactionId ?? unit.factionId,
    };

    // Villages expand surrounding neutral tiles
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
        createLog(state.year, state.season, logText, action === 'new_city' ? 'milestone' : 'build')
      ),
    },
  };
}

export function recruitUnit(
  state: GameState,
  cityId: string,
  unitType: UnitType
): ActionResult {
  const city = state.cities[cityId];
  if (!city) return { state, ok: false, error: '找不到指定都市。' };
  const faction = state.factions[city.factionId];
  if (!faction) return { state, ok: false, error: '找不到所屬勢力。' };

  const spec = UNIT_COSTS[unitType];
  if (faction.gold < spec.gold || faction.food < spec.food) {
    return {
      state,
      ok: false,
      error: `資源不足（需要 金${spec.gold} / 糧${spec.food}）。`,
    };
  }
  if (city.population < 2500) {
    return { state, ok: false, error: '都市人口不足，無法編組新部隊。' };
  }

  // Prefer placing on city tile if no friendly unit occupies it, else nearest empty passable neighbor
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
          'build'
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

    // 2. Ensure AI has at least 1 worker
    const myWorkers = Object.values(working.units).filter(
      (u) => u.factionId === faction.id && u.type === 'worker'
    );
    if (myWorkers.length === 0 && myCities.length > 0 && working.factions[faction.id].gold >= 260) {
      const rec = recruitUnit(working, myCities[0].id, 'worker');
      if (rec.ok) working = rec.state;
    }

    // 3. AI moves each worker toward an unimproved nearby tile and builds road/farm/pasture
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

      // Otherwise move 1 step toward an unimproved neighbor within territory or neutral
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

  // 2. Collect seasonal city income, pop growth, loyalty, and academy culture bonus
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
    const academyBonus = preview.nearbyAcademies * 1;
    const maxPop = city.scale * 18000;

    newCities[city.id] = {
      ...city,
      population: clamp(city.population + preview.popGrowth, 1000, maxPop),
      loyalty: clamp(city.loyalty + loyaltyDelta + (preview.nearbyAcademies > 0 ? 1 : 0), 20, 100),
      investedThisTurn: false,
      cultureLevels: {
        ...city.cultureLevels,
        scholarship: clamp(city.cultureLevels.scholarship + academyBonus, 0, 100),
        commerce: clamp(
          city.cultureLevels.commerce + (preview.roadConnected ? 1 : 0),
          0,
          100
        ),
      },
    };
  }

  // 3. Advance season & year
  const curIdx = SEASON_ORDER.indexOf(working.season);
  const nextIdx = (curIdx + 1) % SEASON_ORDER.length;
  const nextSeason = SEASON_ORDER[nextIdx];
  const nextYear = nextIdx === 0 ? working.year + 1 : working.year;
  const nextTurn = working.turn + 1;

  // 4. Refresh unit AP (winter trims movement slightly to reflect harsh climate)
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
        ? '（寒冬來臨，行軍消耗增加且農產減緩）'
        : '';

  const logEntry = createLog(
    nextYear,
    nextSeason,
    `進入 ${nextYear}年${SEASON_LABELS[nextSeason]} ${seasonNote}｜國庫收入：金 +${playerGoldDelta}、糧 +${playerFoodDelta}`,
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
    logs: appendLog(working.logs, logEntry),
  };
}
