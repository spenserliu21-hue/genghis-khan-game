export type CultureId = 'mongol' | 'chinese' | 'islamic' | 'european';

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
  | 'academy';

export type BuildActionType =
  | 'road'
  | 'demolish_road'
  | 'farm'
  | 'pasture'
  | 'village'
  | 'market'
  | 'academy'
  | 'new_city';

export type Season = 'spring' | 'summer' | 'autumn' | 'winter';

export type UnitType = 'worker' | 'scout';

export type TaxRate = 'low' | 'normal' | 'high';

export type InvestFocus = 'agriculture' | 'pasture' | 'commerce' | 'defense';

export interface CultureLevels {
  agriculture: number;
  pasture: number;
  commerce: number;
  architecture: number;
  tactics: number;
  scholarship: number;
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
  type: 'info' | 'build' | 'economy' | 'ai' | 'milestone';
}

export interface GameState {
  version: number;
  started: boolean;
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
  farmBonus: number;
  pastureBonus: number;
  commerceBonus: number;
  roadBonus: number;
}
