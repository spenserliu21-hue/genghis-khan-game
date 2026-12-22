export type CultureId = 'mongol' | 'north_chinese' | 'south_chinese' | 'islamic' | 'indian' | 'japanese' | 'southeast' | 'west_european' | 'east_european' | 'byzantine' | 'egyptian' | 'north_european' | 'korean';

export type RegionTag =
  | 'mongol'
  | 'chinese'
  | 'japanese'
  | 'korean'
  | 'indian'
  | 'islamic'
  | 'west_europe'
  | 'east_europe'
  | 'north_europe'
  | 'southeast_asia'
  | 'frontier';

export type LifespanMode = 'historical' | 'immortal';

/** 子嗣成長模式（Phase 4，SPEC §2.4.1）：`normal` 成年 15 歲（預設）、
 * `fast` 快速成長 6 歲出仕（開局可選；歷史父子與新生子嗣皆適用）。 */
export type GrowthMode = 'normal' | 'fast';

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

export type MapStyleId = 'style_a' | 'style_b' | 'style_c' | 'style_d' | 'style_e' | 'style_f' | 'style_g' | 'style_h';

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
  /** 本季是否已執行過尋訪武將（每城每季限 1 次，回合結束時重置） */
  searchedThisTurn?: boolean;
  /** 內應買通到期回合（Phase 3C-2「內應開門」成功後 8 季內有效；
   * 下一次對該城的攻城戰城門初始 HP 由 300 降為 200，用掉後清除） */
  sabotagedUntilTurn?: number;
  /** 城市委任 AI 治理標記（僅接管此城內政／建設／商隊，預設 false）。 */
  delegated?: boolean;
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
  /** 本季剛尋訪到（searchGenerals 找到時設 true）：當季在野流動跳過此人，季末結算後清除 */
  foundThisSeason?: boolean;
  /** 母系文化圈（Phase 4 新生王室子嗣）：混血適性與母方資質的來源 */
  motherCulture?: CultureId;
  /** 導師武將 id（Phase 4 子嗣培養）：未成年王室子嗣的授課重臣，每季扣金 60 */
  mentorGeneralId?: string | null;
  /** 是否為後宮宴飲誕生的王室子嗣（Phase 4）：此類子嗣不佔歷史名冊位置，
   * 出仕走王室分支（王子隨出生勢力出仕、女兒滿 15 歲走雙路線抉擇） */
  isRoyalChild?: boolean;
}

/** 王室妃子（Phase 4，SPEC §2.4.1）：後宮宴飲迎娶的異文化圈妃子。 */
export interface Consort {
  id: string;
  name: string;
  culture: CultureId;
  wedYear: number;
  childrenCount: number;
}

/** 待嫁公主（Phase 4，SPEC §2.4.2 路線 B）：君主女兒滿 15 歲選路線 B 後
 * 保留於王室名單中，不佔部隊欄位；可經「一門聯姻」許配麾下將領，或經
 * 外交「王室聯姻」嫁往外國。 */
export interface Princess {
  id: string;
  name: string;
  birthYear: number;
  fatherId: string;
  motherCulture: CultureId;
  leadership: number;
  combat: number;
  intellect: number;
  politics: number;
  aptitudes: UnitAptitudes;
  traits: string[];
  portraitUrl: string;
}

/** 結局種類（Phase 4，SPEC §4.6）：霸王統一／萬國來朝（絲路商帝、王室千秋已於 2026-12-21 由使用者決定移除）。 */
export type EndingKind = 'unification' | 'tribute';

/** 待玩家抉擇的君主女兒（Phase 4，SPEC §2.4.2）：女兒滿 15 歲時由
 * processYearlyLifecycle 寫入，App 用 effect 消費、彈王室冊封視窗。 */
export interface PendingDaughterChoice {
  childId: string;
  factionId: string;
}

/** 待顯示的結局（Phase 4，SPEC §4.6）：季末結算檢查後寫入，App 用 effect
 * 消費、彈結局畫面；玩家按「繼續遊戲」後清除，遊戲繼續進行。 */
export interface PendingEnding {
  kind: EndingKind;
  year: number;
  season: Season;
}

/** 勢力消滅後對被俘武將（含君主）的處置選項。 */
export type CaptiveDisposalAction = 'recruit' | 'exile' | 'execute';

/** 勢力消滅事件中紀錄的俘虜武將資訊。 */
export interface PendingCaptureGeneral {
  generalId: string;
  name: string;
  isRuler: boolean;
  title: string;
  portraitUrl: string;
  leadership: number;
  combat: number;
  intellect: number;
  politics: number;
  resolved?: CaptiveDisposalAction;
}

/** 城池攻陷／勢力消滅通知與俘虜處置視窗資料。 */
export interface PendingCityCapture {
  cityId: string;
  cityName: string;
  cityCulture: CultureId;
  attackerFactionId: string;
  attackerFactionName: string;
  defenderFactionId: string;
  defenderFactionName: string;
  factionEliminated: boolean;
  retreatCityId: string | null;
  retreatCityName: string | null;
  retreatedGeneralNames: string[];
  wanderingGeneralNames: string[];
  captives: PendingCaptureGeneral[];
  requiresPlayerDisposal: boolean;
}

/**
 * 君主／一門忠誠豁免（Phase 3C 使用者追加決定，2026-12-20）：
 * 判定一律以武將當下的 `role`（`'ruler'` 君主／`'royal'` 一門），不用另外存
 * 的旗標，投降後身分一變、行為自動跟著變。豁免者忠誠固定 100，不顯示
 * 忠誠數字、不可賞賜、不可離間／反間。
 */
export function isLoyaltyExempt(general: General): boolean {
  return general.role === 'ruler' || general.role === 'royal';
}

/** 寫入武將忠誠時的夾限：豁免者一律 100，其餘 0–100。 */
export function clampGeneralLoyalty(general: General, loyalty: number): number {
  if (isLoyaltyExempt(general)) return 100;
  return Math.min(100, Math.max(0, loyalty));
}

/**
 * 身分降級時的忠誠（Phase 3C 使用者追加決定，2026-12-20，補的數字）：
 * 君主／一門失去豁免身分時（城陷下野、辭官下野、被俘登庸），忠誠降為 70——
 * 降將忠誠本就不穩。登庸流程本身另有忠誠值（在野登庸 82、俘虜登庸 70）
 * 時以該流程的值為準，本常數只用於身分改變、流程未另給忠誠值的場合。
 */
export const DEMOTED_LOYALTY = 70;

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
  /** 子嗣成長模式（Phase 4，SPEC §2.4.1）：預設 'normal'（15 歲成年），
   * 'fast' 為快速成長 6 年模式。 */
  growthMode?: GrowthMode;
  customGenerals?: CustomGeneralDraft[];
  customFaction?: CustomFactionDraft;
}

export interface RoadBuildPlan {
  path: Array<{ col: number; row: number }>;
  nextIndex: number;
  /** 舊存檔可能殘留督造武將 id（Phase 3B-6 已移除督造制）：讀檔時由 migrateGameState 剝除，引擎不再讀取 */
  generalId?: never;
}

export interface Unit {
  id: string;
  name: string;
  type: UnitType;
  factionId: string;
  generalId?: string;
  /** 出發城市（招募該部隊的都市）。帶隊武將沒了時工作隊就地解散，人口加回此城。 */
  homeCityId: string;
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

/**
 * 待處理的遭遇戰（Phase 3B-19）：AI 回合中觸發、尚未結算的戰鬥。
 * 由 App 消費：玩家參戰時彈出戰術戰場 UI，AI 對 AI 時自動結算。
 * 單一待處理戰鬥：每季最多一場，觸發後其他 AI 部隊該季原地待命。
 */
export interface PendingBattle {
  attackerUnitId: string;
  targetUnitId: string;
  /** 攻城目標都市（攻城戰才有；野戰為 null） */
  targetCityId?: string | null;
  /** 戰術戰場種子（由觸發時的回合數與部隊 id 衍生，測試可覆寫） */
  seed: number;
  /** TR-11 孫子兵法伏擊（Phase 3B-27）：守方觸發伏擊時為 true，
   * 伏擊方為守方（targetUnitId 所屬勢力）。 */
  ambush?: boolean;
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
  /** 開局優勢說明（新勢力專用，舊勢力留空） */
  advantage?: string;
  /** 聲望 0–100（Phase 3C-3 歷史事件）：開局預設 50，舊存檔遷移補 50；
   * 事件與奇遇的聲望增減走此欄位；AI 外交決策暫不用（第 5 批再接）。 */
  prestige: number;
  /** 計時修正（Phase 3C-3 歷史事件）：商隊利潤／全軍攻擊／攻城力／
   * 野戰防禦／田稅收入的百分比修正；untilTurn 為 null 表永久。 */
  modifiers?: FactionModifier[];
  /** 民忠回復減半到期回合（Phase 3C-3，EV-02 B）：有效期內稅率非低稅時，
   * 該勢力都市的民忠正向回復減半（取整）。 */
  loyaltyRecoveryHalvedUntilTurn?: number;
  /** 後宮妃子名單（Phase 4，SPEC §2.4.1）：宴飲迎娶的異文化圈妃子；
   * 舊存檔遷移補 []。 */
  harem?: Consort[];
  /** 待嫁公主名單（Phase 4，SPEC §2.4.2 路線 B）：不佔部隊欄位；
   * 舊存檔遷移補 []。 */
  princesses?: Princess[];
  /** 王室繼承次數（Phase 4，SPEC §4.6 王室千秋）：君主壽終由繼承人繼位
   * 時 +1；舊存檔遷移補 0。 */
  successionCount?: number;
  /** 跨文化商隊完成趟數（Phase 4，SPEC §4.6 絲路商帝）：商隊往返一趟
   * （回到出發城）且出發／目的都市文化圈不同時 +1；舊存檔遷移補 0。 */
  crossCultureCaravanTrips?: number;
  /** 上次舉辦後宮宴飲的回合（Phase 4：每勢力每季限 1 次宴飲）；
   * 舊存檔遷移補 undefined。 */
  lastBanquetTurn?: number;
  /** 連續和平季數（Phase 4，SPEC §4.6 萬國來朝）：以本勢力為中心，所有
   * 存活勢力皆為同盟／附庸且彼此無戰爭時每季 +1，否則歸零；舊存檔遷移補 0。 */
  peaceSeasons?: number;
}

/** 勢力計時修正（Phase 3C-3 歷史事件；Phase 3C-4 增 foodIncome）：value 為小數（+0.15 表 +15%）；
 * attack 只影響對部隊傷害、siegeAttack 只影響對城防結構傷害、defense
 * 為正值時減傷（乘在受傷上），三者分開、不互相疊加到對方。
 * foodIncome（Phase 3C-4，SE-08）：乘在都市糧食收入上（負值表糧食消耗增加），
 * 接進 calculateCityPreview；其存在與否亦為學堂減半的判定依據。 */
export type FactionModifierKind =
  | 'caravanProfit'
  | 'attack'
  | 'siegeAttack'
  | 'defense'
  | 'taxIncome'
  | 'foodIncome';

export interface FactionModifier {
  kind: FactionModifierKind;
  value: number;
  /** 到期回合（turn ≥ 此值即失效）；null 表永久。 */
  untilTurn: number | null;
  /** 來源事件 id（如 'EV-02'），供 UI 與編年史說明。 */
  source: string;
}

export interface LogEntry {
  id: string;
  year: number;
  season: Season;
  text: string;
  type: 'info' | 'build' | 'economy' | 'trade' | 'ai' | 'milestone';
}

/** 外交關係狀態（Phase 3C-1）：雙向關係，以雙方勢力 id 排序組 key 存放於 GameState.relations */
export type RelationStatus = 'neutral' | 'war' | 'allied' | 'truce' | 'vassal';

export const RELATION_STATUS_LABELS: Record<RelationStatus, string> = {
  neutral: '中立',
  war: '交戰',
  allied: '同盟',
  truce: '停戰',
  vassal: '附庸',
};

export interface FactionRelation {
  /** 關係值 -100～100，預設 0 */
  value: number;
  /** 關係狀態，預設 neutral */
  status: RelationStatus;
  /** 停戰到期回合（status 為 truce 時才用） */
  truceUntilTurn?: number;
  /** 附庸的宗主勢力 id（status 為 vassal 時才用；另一方即為附庸） */
  vassalOf?: string;
  /** 貿易協定利潤加成到期回合（貿易協定成功後 12 季，雙向皆享） */
  tradeBonusUntilTurn?: number;
  /** 共同出兵目標勢力 id（盟友應請求對其宣戰的對象，記在請求方與盟友的關係上） */
  jointWarTarget?: string | null;
  /** 上次對該對象使用外交命令的回合（每對對象每季限 1 次外交命令） */
  lastDiplomacyTurn?: number;
  /** 上次對該對象使用策略命令的回合（Phase 3C-2：每對對象每季限 1 次
   * 策略命令，與 lastDiplomacyTurn 獨立計數） */
  lastStrategyTurn?: number;
  /** 切斷商路生效到期回合（Phase 3C-2：tradeBlockTarget 指定的勢力
   * 在此回合前所有商隊利潤 -50%） */
  tradeBlockUntilTurn?: number;
  /** 切斷商路的受害勢力 id（即商隊利潤 -50% 的那一方） */
  tradeBlockTarget?: string;
  /** 反間計防禦生效到期回合（Phase 3C-2：counterIntelDefender 指定的
   * 勢力在此回合前，對其使用策略命令的成功率 -10%） */
  counterIntelUntilTurn?: number;
  /** 反間計防禦的持有勢力 id（即享有 -10% 防禦加成的那一方） */
  counterIntelDefender?: string;
}

export interface GameState {
  version: number;
  started: boolean;
  mapStyle: MapStyleId;
  lifespanMode: LifespanMode;
  /** 子嗣成長模式（Phase 4，SPEC §2.4.1）：'normal' 15 歲成年（預設）、
   * 'fast' 快速成長 6 歲出仕；舊存檔遷移補 'normal'。 */
  growthMode: GrowthMode;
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
  /** 勢力間外交關係（Phase 3C-1）：key 為雙方勢力 id 排序後以 '|' 連接；
   * 舊存檔無此欄位時由 migrateGameState 補預設值（全數中立、關係值 0）。 */
  relations: Record<string, FactionRelation>;
  /** 待處理的遭遇戰（Phase 3B-19，見 PendingBattle）；舊存檔無此欄位視為無。 */
  pendingBattle?: PendingBattle | null;
  /** 已觸發過的歷史事件 id（Phase 3C-3）：事件不重複觸發；舊存檔遷移補 []。 */
  triggeredEvents: string[];
  /** 待玩家選擇分支的歷史事件（Phase 3C-3，沿用 pendingBattle 模式）：
   * 玩家勢力事件由 endTurn 評估後寫入，App 用 effect 消費、彈選擇視窗，
   * 玩家選分支後才套用效果；舊存檔無此欄位視為無。 */
  pendingEvent?: PendingEvent | null;
  /** 事件用計數器（Phase 3C-3）：key 如 `siege:xiangyang:<factionId>`，
   * 記連續圍困季數等跨季狀態；舊存檔遷移補 {}。 */
  eventCounters?: Record<string, number>;
  /** 待玩家選擇分支的季節奇遇（Phase 3C-4，沿用 pendingEvent 模式）：
   * 玩家勢力的選擇型奇遇（SE-03／SE-09）由 endTurn 評估後寫入，App 用
   * effect 消費、彈選擇視窗，玩家選分支後才套用效果；舊存檔無此欄位視為無。 */
  pendingEncounter?: PendingEncounter | null;
  /** 奇遇用計數器（Phase 3C-4）：key 如 `marriage:<factionId>`（王室聯姻
   * 成功當季的回合數）、`royalDebut:<factionId>`（王子出仕當季的回合數），
   * 供 SE-12 王室大婚／慶典判定；舊存檔遷移補 {}。 */
  encounterCounters?: Record<string, number>;
  /** 本季 AI 外交／策略行動中影響玩家的提示（Phase 3C-5，暫存欄位）：
   * 由 endTurn 步驟 3g 寫入，App 以 toast 顯示後清除；舊存檔讀入時
   * 一律清空，不重複提示。 */
  aiDiplomacyAlerts?: string[];
  /** 玩家宣戰紀錄（Phase 3C-5）：被玩家宣戰的勢力 id → 宣戰回合。
   * 正式宣戰（performDiplomacy）與攻擊自動宣戰（applyAttackDeclaration）
   * 皆記錄；供 AI 下季依實力決定議和或反擊。舊存檔遷移補 {}。 */
  playerDeclaredWars?: Record<string, number>;
  /** 待玩家抉擇的君主女兒（Phase 4，SPEC §2.4.2）：女兒滿 15 歲（快速成長
   * 為 6 歲）時由 processYearlyLifecycle 寫入，App 用 effect 消費、彈王室
   * 冊封視窗；玩家選路線後由 resolveDaughterChoice 清除（同春多位女兒時
   * 鏈式接續下一位）；舊存檔遷移補 null。 */
  pendingDaughterChoice?: PendingDaughterChoice | null;
  /** 已達成的結局（Phase 4，SPEC §4.6）：每種結局只觸發一次；舊存檔遷移補 []。 */
  endingsAchieved?: EndingKind[];
  /** 待顯示的結局（Phase 4，SPEC §4.6）：季末結算檢查後寫入，App 用 effect
   * 消費、彈結局畫面；玩家按「繼續遊戲」後清除，遊戲繼續進行；舊存檔遷移補 null。 */
  pendingEnding?: PendingEnding | null;
  /** 全國委任 AI 接管標記（true 時由 AI 全權代管玩家勢力，預設 false）。 */
  nationDelegated?: boolean;
  /** 待顯示的城池攻陷／勢力消滅與俘虜處置佇列（舊存檔遷移補 []）。 */
  pendingCityCaptures?: PendingCityCapture[];
}

/** 待玩家選擇分支的歷史事件（Phase 3C-3）。 */
export interface PendingEvent {
  eventId: string;
  factionId: string;
}

/** 待玩家選擇分支的季節奇遇（Phase 3C-4）：選擇型奇遇（SE-03 絲路商隊遇劫
 * 以商隊為目標、SE-09 海盜侵擾商港以都市為目標）由 endTurn 評估後寫入，
 * App 用 effect 消費、彈選擇視窗，玩家選分支後才套用效果。 */
export interface PendingEncounter {
  encounterId: string;
  factionId: string;
  cityId?: string;
  caravanId?: string;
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
