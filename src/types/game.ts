export type CultureId = 'mongol' | 'chinese' | 'islamic' | 'european';

export type MapStyleId = 'style_a' | 'style_b' | 'style_c' | 'style_d';

export type TerrainType =
  | 'ocean'
  | 'plains'
  | 'steppe'
  | 'forest'
  | 'desert'
  | 'hills'
  | 'mountain'
  | 'tundra';

export type ImprovementType =
  | 'none'
  | 'farm'
  | 'pasture'
  | 'village'
  | 'market'
  | 'academy'
  | 'caravanserai'
  | 'irrigation_canal'
  | 'horse_breeding'
  | 'citadel';

export type BuildActionType =
  | 'road'
  | 'demolish_road'
  | 'farm'
  | 'pasture'
  | 'village'
  | 'market'
  | 'academy'
  | 'caravanserai'
  | 'irrigation_canal'
  | 'horse_breeding'
  | 'citadel'
  | 'new_city';

export type Season = 'spring' | 'summer' | 'autumn' | 'winter';

export type UnitType =
  | 'worker'
  | 'scout'
  | 'mongol_horse_archer'
  | 'chinese_crossbow'
  | 'siege_trebuchet'
  | 'islamic_mamluk'
  | 'european_knight';

export type TaxRate = 'low' | 'normal' | 'high';

export type InvestFocus = 'agriculture' | 'pasture' | 'commerce' | 'defense';

export interface CultureLevels {
  agriculture: number;
  pasture: number;
  weapons: number;
  tactics: number;
  commerce: number;
  architecture: number;
  scholarship: number;
  craft: number;
}

export type CultureAxis = keyof CultureLevels;

export type CommodityCategory =
  | 'livestock'
  | 'textile'
  | 'metal_craft'
  | 'luxury'
  | 'agriculture'
  | 'knowledge';

export type SpecialtyId =
  | 'warhorses'
  | 'furs_dairy'
  | 'iron_weapons'
  | 'fen_liquor_iron'
  | 'central_brocade'
  | 'shu_tea'
  | 'grain_herbs'
  | 'silk_porcelain'
  | 'salt_cashmere'
  | 'jade_scrolls'
  | 'samarkand_paper'
  | 'carpets_books'
  | 'damascus_steel'
  | 'spices_cotton'
  | 'wine_wool'
  | 'venetian_glass'
  | 'marble_relics'
  | 'imperial_purple'
  | 'amber_honey'
  | 'frontier_goods'
  | 'siberian_sable'
  | 'indian_spices_gems'
  | 'arabian_frankincense'
  | 'persian_turquoise'
  | 'japanese_lacquer'
  | 'korean_ginseng'
  | 'iberian_olive_silver'
  | 'southeast_ivory';

export interface MarketTrend {
  title: string;
  description: string;
  category?: CommodityCategory;
  specialtyIds?: SpecialtyId[];
  multiplier: number;
}

export interface MarketState {
  priceMultipliers: Record<SpecialtyId, number>;
  trends: MarketTrend[];
  recentSupply: Record<string, number>;
}

export interface HexTile {
  col: number;
  row: number;
  terrain: TerrainType;
  hasRoad: boolean;
  improvement: ImprovementType;
  ownerFactionId: string | null;
  cityId: string | null;
  specialty?: string;
  resourceSpecialtyId?: SpecialtyId;
  hasRiver?: boolean;
}

export interface MapFloatingEffect {
  id: string;
  col: number;
  row: number;
  text: string;
  color: string;
  createdAt: number;
}

export interface City {
  id: string;
  name: string;
  col: number;
  row: number;
  factionId: string;
  culture: CultureId;
  scale: number; // 1 - 5
  population: number;
  gold: number;
  food: number;
  loyalty: number; // 0 - 100
  agriculture: number; // 0 - 100
  pastoral: number; // 0 - 100
  commerce: number; // 0 - 100
  defense: number; // 0 - 100
  taxRate: TaxRate;
  specialtyId: SpecialtyId;
  specialty?: string;
  cultureLevels: CultureLevels;
  investedThisTurn?: boolean;
}

export interface General {
  id: string;
  name: string;
  factionId: string;
  cityId: string;
  leadership: number;
  combat: number;
  intellect: number;
  politics: number;
  loyalty: number;
  isRuler: boolean;
  title: string;
}

export interface Unit {
  id: string;
  name: string;
  type: UnitType;
  factionId: string;
  generalId?: string;
  col: number;
  row: number;
  ap: number;
  maxAp: number;
  strength: number;
}

export interface Caravan {
  id: string;
  name: string;
  factionId: string;
  homeCityId: string;
  targetCityId: string;
  col: number;
  row: number;
  direction: 'outbound' | 'returning';
  cargoSpecialtyId: SpecialtyId;
  pendingCultureGain: Partial<CultureLevels>;
  path: Array<{ col: number; row: number }>;
  pathIndex: number;
  speed: number;
  tripsCompleted: number;
  totalGoldEarned: number;
}

export interface Faction {
  id: string;
  name: string;
  rulerName: string;
  culture: CultureId;
  color: string;
  accentColor: string;
  isPlayer: boolean;
  gold: number;
  food: number;
  description: string;
}

export interface LogEntry {
  id: string;
  year: number;
  season: Season;
  text: string;
  type: 'info' | 'build' | 'economy' | 'trade' | 'ai' | 'milestone';
}

export interface GameState {
  version: number;
  started: boolean;
  mapStyle: MapStyleId;
  year: number;
  season: Season;
  turn: number;
  mapCols: number;
  mapRows: number;
  tiles: Record<string, HexTile>;
  factions: Record<string, Faction>;
  cities: Record<string, City>;
  generals: Record<string, General>;
  units: Record<string, Unit>;
  caravans: Record<string, Caravan>;
  market: MarketState;
  playerFactionId: string;
  selectedHexKey: string | null;
  selectedUnitId: string | null;
  logs: LogEntry[];
}

export interface CityIncomePreview {
  goldIncome: number;
  foodIncome: number;
  popGrowth: number;
  roadConnected: boolean;
  connectedCityCount: number;
  nearbyFarms: number;
  nearbyPastures: number;
  nearbyVillages: number;
  nearbyMarkets: number;
  nearbyAcademies: number;
  nearbySpecialCount: number;
  farmBonus: number;
  pastureBonus: number;
  commerceBonus: number;
  roadBonus: number;
  specialBonusGold: number;
  specialBonusFood: number;
}

export interface CaravanTradeEstimate {
  reachable: boolean;
  pathLength: number;
  estimatedOneWayTurns: number;
  estimatedGoldPerTrip: number;
  isCrossCulture: boolean;
  cultureGains: Partial<CultureLevels>;
  cargoSpecialtyId: SpecialtyId;
  marketMultiplier: number;
  demandFactor: number;
  availableCargos: SpecialtyId[];
}
