export type CultureId = 'mongol' | 'chinese' | 'islamic' | 'european';

export type RegionTag =
  | 'mongol'
  | 'chinese'
  | 'japanese'
  | 'korean'
  | 'indian'
  | 'islamic'
  | 'west_europe'
  | 'east_europe'
  | 'southeast_asia'
  | 'frontier';

export type LifespanMode = 'historical' | 'immortal';

export type AptitudeGrade = 'S' | 'A' | 'B' | 'C';

export interface UnitAptitudes {
  cavalry: AptitudeGrade;
  archery: AptitudeGrade;
  infantry: AptitudeGrade;
  siege: AptitudeGrade;
  naval: AptitudeGrade;
}

export type GeneralGender = 'male' | 'female';

export type GeneralRole =
  | 'ruler'
  | 'royal'
  | 'minister'
  | 'general'
  | 'scholar'
  | 'wandering';

export type GeneralStatus = 'active' | 'wandering' | 'unborn' | 'deceased';

export type TalentFocus = 'domestic' | 'military' | 'balanced';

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
  | 'mongol_light_cav'
  | 'mongol_horse_archer'
  | 'kheshig_guard'
  | 'chinese_heavy_inf'
  | 'chinese_crossbow'
  | 'fire_bomb_squad'
  | 'kamakura_samurai'
  | 'indian_war_elephant'
  | 'desert_camel'
  | 'islamic_mamluk'
  | 'assassin_corps'
  | 'european_pikeman'
  | 'genoese_crossbow'
  | 'european_knight'
  | 'siege_trebuchet'
  | 'warship';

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
  governorGeneralId?: string | null;
  emergencyLevyThisTurn?: boolean;
}

export interface General {
  id: string;
  name: string;
  factionId: string | null;
  cityId: string;
  homeCityId: string;
  regionTag: RegionTag;
  gender: GeneralGender;
  birthYear: number;
  deathYear: number;
  fatherId?: string;
  role: GeneralRole;
  status: GeneralStatus;
  leadership: number;
  combat: number;
  intellect: number;
  politics: number;
  loyalty: number;
  isRuler: boolean;
  title: string;
  aptitudes: UnitAptitudes;
  traits: string[];
  traitNote?: string;
  portraitUrl: string;
  treasureIds: string[];
  isCustom?: boolean;
}

export interface Treasure {
  id: string;
  name: string;
  category: string;
  grade: 'S' | 'A' | 'B';
  statBonus: Partial<Record<'leadership' | 'combat' | 'intellect' | 'politics', number>>;
  effectSummary: string;
  loyaltyBonus: number;
  lifespanBonus?: number;
  ownerGeneralId?: string | null;
  cityId?: string | null;
}

export interface CustomGeneralDraft {
  id: string;
  name: string;
  gender: GeneralGender;
  title: string;
  regionTag: RegionTag;
  portraitUrl: string;
  birthYear: number;
  deathYear: number;
  fatherId?: string;
  leadership: number;
  combat: number;
  intellect: number;
  politics: number;
  aptitudes: UnitAptitudes;
  traits: string[];
}

export interface CustomFactionDraft {
  name: string;
  culture: CultureId;
  regionTag: RegionTag;
  color: string;
  accentColor: string;
  rulerId: string;
  retainerIds: string[];
  startMode: 'new_city' | 'replace_city';
  startCol?: number;
  startRow?: number;
  capitalName?: string;
  replaceCityId?: string;
}

export interface NewGameOptions {
  lifespanMode?: LifespanMode;
  customGenerals?: CustomGeneralDraft[];
  customFaction?: CustomFactionDraft;
}

export interface RoadBuildPlan {
  path: Array<{ col: number; row: number }>;
  nextIndex: number;
  generalId?: string;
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
  roadPlan?: RoadBuildPlan | null;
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
  regionTag?: RegionTag;
  rulerPortraitUrl?: string;
  advisorGeneralId?: string | null;
  isCustom?: boolean;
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
  lifespanMode: LifespanMode;
  lastTalentDiscoveryYear: number;
  year: number;
  season: Season;
  turn: number;
  mapCols: number;
  mapRows: number;
  tiles: Record<string, HexTile>;
  factions: Record<string, Faction>;
  cities: Record<string, City>;
  generals: Record<string, General>;
  treasures: Record<string, Treasure>;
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
