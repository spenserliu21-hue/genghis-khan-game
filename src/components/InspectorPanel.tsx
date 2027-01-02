import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpCircle,
  Compass,
  Hammer,
  MapPin,
  Pickaxe,
  Route,
  Shield,
  Sparkles,
  Swords,
  Trash2,
  Truck,
  Users,
  Waves,
  X,
} from 'lucide-react';
import { CITY_BANNERS, CULTURE_BANNER_FALLBACK, RULER_PORTRAITS } from '../data/assets';
import {
  BUILD_ACTIONS,
  CULTURAL_UNIT_ORDER,
  CULTURES,
  IMPROVEMENT_LABELS,
  SEASON_LABELS,
  TERRAINS,
  UNIT_COSTS,
} from '../data/cultures';
import { CommodityIcon } from './CommodityIcon';
import { CARAVAN_COST, SPECIALTIES } from '../data/trade';
import {
  calculateCityPreview,
  canDemolishImprovement,
  canPerformBuildAction,
  canRecruitUnit,
  DEMOLISH_CITY_IMPROVEMENT_GOLD_COST,
  estimateCaravanTrade,
  findIdleGeneralsAtCity,
  getCityAvailableCargos,
  getCityConstructionLabel,
  getCityUpgradeRequirement,
  getDemolishableImprovements,
  getEffectiveGeneralStats,
  getFactionMaxCaravans,
  getGeneralDuty,
  GENERAL_DUTY_LABELS,
  getRecruitStrengthBreakdown,
  getUnitExpeditionFoodInfo,
  isGeneralBusy,
  getFactionAvailableTreasures,
  getSearchableGenerals,
  getSearchChanceBreakdown,
  RELIEF_FOOD_COST,
  RELIEF_GOLD_COST,
  REWARD_GOLD_COST,
  SEARCH_GENERAL_COST,
  WANDERING_RECRUIT_COST,
  type RoadPlanPreview,
  type SearchGeneralsResult,
} from '../engine/gameEngine';
import { isLoyaltyExempt } from '../types/game';
import { canStartCityBanquet } from '../engine/banquetEngine';
import { ensureCityWarehouse, isPortOrRiverCity } from '../engine/militaryLogistics';
import { findBattleOpponents, getBattleKindForTarget } from '../engine/tacticalBattleSession';
import type {
  BuildActionType,
  GameState,
  ImprovementType,
  SpecialtyId,
  TaxRate,
  UnitType,
} from '../types/game';
import { assetUrl } from '../utils/assetPath';

export type DrawerMode = 'inspect' | 'cities' | 'units' | 'caravans';

const PERSONNEL_PAGE_SIZE = 7;

interface InspectorPanelProps {
  state: GameState;
  mode: DrawerMode;
  onChangeMode: (mode: DrawerMode) => void;
  onClose: () => void;
  onSelectUnit: (unitId: string | null) => void;
  onFocusHex: (col: number, row: number) => void;
  onBuildAction: (unitId: string, action: BuildActionType, customCityName?: string) => void;
  onIssueWorkerShips?: (unitId: string) => void;
  onRecruitUnit: (cityId: string, unitType: UnitType, executorGeneralId?: string) => void;
  onDisbandUnit?: (unitId: string) => void;
  onEnterFriendlyCity?: (unitId: string, cityId: string) => void;
  onReplaceUnitLeader?: (unitId: string, generalId: string) => void;
  onOpenBattle?: (unitId: string, targetUnitId: string) => void;
  onDemolishImprovement?: (unitId: string) => void;
  onDemolishCityImprovement?: (
    cityId: string,
    improvementType: Exclude<ImprovementType, 'none'>
  ) => void;
  onSetTaxRate: (cityId: string, taxRate: TaxRate) => void;
  onUpgradeCity: (cityId: string) => void;
  onDispatchCaravan: (
    homeCityId: string,
    targetCityId: string,
    cargoSpecialtyId?: SpecialtyId
  ) => void;
  onCancelCaravan: (caravanId: string) => void;
  onRecruitWandering?: (generalId: string) => void;
  onSearchGenerals?: (
    cityId: string,
    executorGeneralId: string
  ) => SearchGeneralsResult | void;
  onOpenRosterWandering?: (generalName?: string) => void;
  onOpenTalentDiscovery?: (cityId: string) => void;
  onOpenBanquet?: (cityId: string) => void;
  onOpenFactionCulture?: () => void;
  onOpenCityConstruction?: (cityId: string) => void;
  onCancelCityConstruction?: (cityId: string) => void;
  onStartCityResearch?: (cityId: string) => void;
  onCancelCityResearch?: (cityId: string) => void;
  onRewardGold?: (generalId: string) => void;
  onBestowTreasure?: (generalId: string, treasureId: string) => void;
  onTransferGeneral?: (generalId: string, targetCityId: string) => void;
  onAppointGovernor?: (cityId: string, generalId: string | null) => void;
  onReliefCity?: (cityId: string) => void;
  onLevyCityEmergency?: (cityId: string, resource: 'gold' | 'food') => void;
  onToggleCityDelegation?: (cityId: string, delegated: boolean) => void;
  onToggleNationDelegation?: (delegated: boolean) => void;
  roadPlanDraft?: {
    unitId: string;
    waypoints: Array<{ col: number; row: number }>;
  } | null;
  roadPlanPreview?: RoadPlanPreview | null;
  onStartRoadPlan?: (unitId: string) => void;
  onUndoRoadWaypoint?: () => void;
  onResetRoadWaypoints?: () => void;
  onConfirmRoadPlan?: () => void;
  onCancelRoadPlanDraft?: () => void;
  onAbortActiveRoadPlan?: (unitId: string) => void;
}

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  state,
  mode,
  onChangeMode,
  onClose,
  onSelectUnit,
  onFocusHex,
  onBuildAction,
  onIssueWorkerShips,
  onDemolishImprovement,
  onDemolishCityImprovement,
  onRecruitUnit,
  onDisbandUnit,
  onEnterFriendlyCity,
  onReplaceUnitLeader,
  onOpenBattle,
  onSetTaxRate,
  onUpgradeCity,
  onDispatchCaravan,
  onCancelCaravan,
  onRecruitWandering,
  onSearchGenerals,
  onOpenRosterWandering,
  onOpenTalentDiscovery,
  onOpenBanquet,
  onOpenFactionCulture,
  onOpenCityConstruction,
  onCancelCityConstruction,
  onStartCityResearch,
  onCancelCityResearch,
  onRewardGold,
  onBestowTreasure,
  onTransferGeneral,
  onAppointGovernor,
  onReliefCity,
  onLevyCityEmergency,
  onToggleCityDelegation,
  onToggleNationDelegation,
  roadPlanDraft,
  roadPlanPreview,
  onStartRoadPlan,
  onUndoRoadWaypoint,
  onResetRoadWaypoints,
  onConfirmRoadPlan,
  onCancelRoadPlanDraft,
  onAbortActiveRoadPlan,
}) => {
  const [cityTab, setCityTab] = useState<'domestic' | 'personnel' | 'recruit' | 'trade'>('domestic');
  const [genSort, setGenSort] = useState<'loyalty' | 'leadership' | 'combat' | 'intellect' | 'politics'>('loyalty');
  const [genPage, setGenPage] = useState(0);
  const [selectedGenId, setSelectedGenId] = useState<string>('');
  const [selectedTreasureByGen, setSelectedTreasureByGen] = useState<Record<string, string>>({});
  const [selectedCityByGen, setSelectedCityByGen] = useState<Record<string, string>>({});
  const [newCityName, setNewCityName] = useState('');
  const [selectedTradeTargetId, setSelectedTradeTargetId] = useState<string>('');
  const [selectedCargoId, setSelectedCargoId] = useState<SpecialtyId | ''>('');
  const [searchExecutorId, setSearchExecutorId] = useState<string>('');
  const [workerExecutorId, setWorkerExecutorId] = useState<string>('');
  const [combatExecutorId, setCombatExecutorId] = useState<string>('');
  const [replaceLeaderId, setReplaceLeaderId] = useState<string>('');
  const [investExecutorId, setInvestExecutorId] = useState<string>('');
  const [confirmDisbandUnitId, setConfirmDisbandUnitId] = useState<string | null>(null);
  const [confirmDemolishId, setConfirmDemolishId] = useState<string | null>(null);
  const [confirmCityDemolishKey, setConfirmCityDemolishKey] = useState<string | null>(null);
  const [searchResult, setSearchResult] = useState<
    | { found: true; generalId: string; name: string; title: string; chance: number }
    | { found: false; chance: number }
    | null
  >(null);

  const selectedTile = state.selectedHexKey ? state.tiles[state.selectedHexKey] : null;
  const tileCity = selectedTile?.cityId ? state.cities[selectedTile.cityId] : null;

  useEffect(() => {
    setSearchExecutorId('');
    setWorkerExecutorId('');
    setCombatExecutorId('');
    setInvestExecutorId('');
    setConfirmDisbandUnitId(null);
    setConfirmCityDemolishKey(null);
    setSearchResult(null);
    setGenPage(0);
    setSelectedGenId('');
  }, [tileCity?.id]);

  const searchCandidates = useMemo(() => {
    if (!tileCity) return [];
    return Object.values(state.generals)
      .filter(
        (g) =>
          g.status === 'active' &&
          g.factionId === state.playerFactionId &&
          g.cityId === tileCity.id &&
          !isGeneralBusy(state, g.id)
      )
      .map((g) => ({ general: g, intellect: getEffectiveGeneralStats(state, g).intellect }))
      .sort((a, b) => b.intellect - a.intellect);
  }, [state, tileCity]);

  const workerCandidates = useMemo(() => {
    if (!tileCity) return [];
    return findIdleGeneralsAtCity(state, tileCity.id).map((g) => ({
      general: g,
      politics: getEffectiveGeneralStats(state, g).politics,
    }));
  }, [state, tileCity]);
  const effectiveWorkerExecutorId = workerCandidates.some(
    (c) => c.general.id === workerExecutorId
  )
    ? workerExecutorId
    : workerCandidates[0]?.general.id ?? '';

  const combatCandidates = useMemo(() => {
    if (!tileCity) return [];
    return findIdleGeneralsAtCity(state, tileCity.id)
      .map((g) => {
        const s = getEffectiveGeneralStats(state, g);
        return {
          general: g,
          leadership: s.leadership,
          combat: s.combat,
          best: Math.max(s.leadership, s.combat),
        };
      })
      .sort((a, b) => b.best - a.best);
  }, [state, tileCity]);
  const effectiveCombatExecutorId = combatCandidates.some(
    (c) => c.general.id === combatExecutorId
  )
    ? combatExecutorId
    : combatCandidates[0]?.general.id ?? '';

  const investCandidates = useMemo(() => {
    if (!tileCity) return [];
    const list: Array<{ general: typeof state.generals[string]; politics: number; isGovernor: boolean }> = [];
    const gov = tileCity.governorGeneralId ? state.generals[tileCity.governorGeneralId] : undefined;
    if (
      gov &&
      gov.status === 'active' &&
      gov.factionId === tileCity.factionId &&
      gov.cityId === tileCity.id
    ) {
      list.push({
        general: gov,
        politics: getEffectiveGeneralStats(state, gov).politics,
        isGovernor: true,
      });
    }
    for (const g of findIdleGeneralsAtCity(state, tileCity.id)) {
      if (g.id === gov?.id) continue;
      list.push({
        general: g,
        politics: getEffectiveGeneralStats(state, g).politics,
        isGovernor: false,
      });
    }
    return list;
  }, [state, tileCity]);
  void investCandidates; void investExecutorId; void setInvestExecutorId;

  const effectiveSearchExecutorId = searchCandidates.some(
    (c) => c.general.id === searchExecutorId
  )
    ? searchExecutorId
    : searchCandidates[0]?.general.id ?? '';
  const searchBreakdown = useMemo(
    () =>
      tileCity
        ? getSearchChanceBreakdown(state, tileCity.id, effectiveSearchExecutorId || undefined)
        : null,
    [state, tileCity, effectiveSearchExecutorId]
  );
  const searchableCount = useMemo(() => getSearchableGenerals(state).length, [state]);
  const unitsOnTile = selectedTile
    ? Object.values(state.units).filter(
        (u) => u.col === selectedTile.col && u.row === selectedTile.row
      )
    : [];

  const activeUnit =
    (state.selectedUnitId ? state.units[state.selectedUnitId] : null) ??
    unitsOnTile.find((u) => u.factionId === state.playerFactionId) ??
    unitsOnTile[0] ??
    null;

  const replaceLeaderCity = useMemo(() => {
    if (!activeUnit || activeUnit.type === 'worker' || !activeUnit.generalId) return null;
    if (activeUnit.factionId !== state.playerFactionId) return null;
    return (
      Object.values(state.cities).find(
        (c) =>
          c.col === activeUnit.col &&
          c.row === activeUnit.row &&
          c.factionId === activeUnit.factionId
      ) ?? null
    );
  }, [state, activeUnit]);
  const replaceLeaderCandidates = useMemo(() => {
    if (!replaceLeaderCity) return [];
    return findIdleGeneralsAtCity(state, replaceLeaderCity.id)
      .filter((g) => g.id !== activeUnit?.generalId)
      .map((g) => {
        const s = getEffectiveGeneralStats(state, g);
        return {
          general: g,
          leadership: s.leadership,
          combat: s.combat,
          best: Math.max(s.leadership, s.combat),
        };
      })
      .sort((a, b) => b.best - a.best);
  }, [state, replaceLeaderCity, activeUnit]);
  const effectiveReplaceLeaderId = replaceLeaderCandidates.some(
    (c) => c.general.id === replaceLeaderId
  )
    ? replaceLeaderId
    : replaceLeaderCandidates[0]?.general.id ?? '';

  const myCities = Object.values(state.cities).filter(
    (c) => c.factionId === state.playerFactionId
  );
  const cityGeneralCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const g of Object.values(state.generals)) {
      if (
        g.status === 'active' &&
        Boolean(g.cityId) &&
        g.factionId === state.cities[g.cityId]?.factionId
      ) {
        counts.set(g.cityId, (counts.get(g.cityId) ?? 0) + 1);
      }
    }
    return counts;
  }, [state.generals, state.cities]);
  const myUnits = Object.values(state.units).filter(
    (u) => u.factionId === state.playerFactionId
  );
  const myCaravans = Object.values(state.caravans).filter(
    (c) => c.factionId === state.playerFactionId
  );

  const tradeTargetOptions = useMemo(() => {
    if (!tileCity) return [];
    return Object.values(state.cities)
      .filter((c) => c.id !== tileCity.id)
      .sort((a, b) => {
        const aCross = a.culture !== tileCity.culture ? 0 : 1;
        const bCross = b.culture !== tileCity.culture ? 0 : 1;
        return aCross - bCross || b.scale - a.scale;
      });
  }, [state.cities, tileCity]);

  const effectiveTargetId = tradeTargetOptions.some((c) => c.id === selectedTradeTargetId)
    ? selectedTradeTargetId
    : tradeTargetOptions[0]?.id ?? '';

  const availableCargos = useMemo(() => {
    if (!tileCity) return [];
    return getCityAvailableCargos(state, tileCity.id);
  }, [state, tileCity]);

  const effectiveCargoId: SpecialtyId | undefined =
    selectedCargoId && availableCargos.includes(selectedCargoId)
      ? selectedCargoId
      : tileCity?.specialtyId;

  const tradeEstimate = useMemo(() => {
    if (!tileCity || !effectiveTargetId) return null;
    return estimateCaravanTrade(state, tileCity.id, effectiveTargetId, effectiveCargoId);
  }, [state, tileCity, effectiveTargetId, effectiveCargoId]);

  const drawerTitle = useMemo(() => {
    if (mode === 'cities') return `我方都市（${myCities.length}）`;
    if (mode === 'units') return `我方部隊（${myUnits.length}）`;
    if (mode === 'caravans') return `我方商隊（${myCaravans.length}/${getFactionMaxCaravans(state, state.playerFactionId)}）`;
    if (tileCity) return `${tileCity.name}（Lv.${tileCity.scale}）`;
    if (activeUnit) return activeUnit.name;
    if (selectedTile) return `${TERRAINS[selectedTile.terrain].name} (${selectedTile.col}, ${selectedTile.row})`;
    return '目標指令';
  }, [mode, myCities.length, myUnits.length, myCaravans.length, tileCity, activeUnit, selectedTile]);

  const isWideKoei = mode === 'inspect' && Boolean(tileCity || activeUnit);

  const renderUnitCard = () => {
    if (!activeUnit) return null;
    const isPlayerUnit = activeUnit.factionId === state.playerFactionId;
    const isCommanding = state.selectedUnitId === activeUnit.id;
    const leader = activeUnit.generalId ? state.generals[activeUnit.generalId] : undefined;
    const foodInfo = getUnitExpeditionFoodInfo(state, activeUnit);
    const opponents =
      isPlayerUnit && activeUnit.type !== 'worker' && onOpenBattle
        ? findBattleOpponents(state, activeUnit.id)
        : [];
    const unitTile = state.tiles[`${activeUnit.col},${activeUnit.row}`];
    const friendlyCity =
      unitTile?.cityId && state.cities[unitTile.cityId]?.factionId === state.playerFactionId
        ? state.cities[unitTile.cityId]
        : undefined;

    return (
      <div className="koei-desk-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 13.5, color: '#f7dc92' }}>
            <Pickaxe size={14} /> {activeUnit.name}
          </strong>
          <span style={{ fontSize: 11.5, color: '#82d1a3', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
            AP {activeUnit.ap}/{activeUnit.maxAp}
            {activeUnit.lockedEngagementId ? ' · ⚔交戰中' : ''}
            {activeUnit.shakenUntilTurn && state.turn < activeUnit.shakenUntilTurn ? ' · ⚠混亂' : ''}
          </span>
        </div>

        <div className="koei-kpi-strip" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
          <div className="koei-kpi-cell">
            <span className="koei-kpi-label">兵種</span>
            <span className="koei-kpi-val" style={{ fontSize: 11.5 }}>{UNIT_COSTS[activeUnit.type].label}</span>
          </div>
          <div className="koei-kpi-cell">
            <span className="koei-kpi-label">戰力</span>
            <span className="koei-kpi-val">{activeUnit.strength}</span>
          </div>
          <div className="koei-kpi-cell">
            <span className="koei-kpi-label">帶隊將</span>
            <span className="koei-kpi-val" style={{ fontSize: 11.5 }}>{leader?.name ?? '無'}</span>
          </div>
          <div className="koei-kpi-cell">
            <span className="koei-kpi-label">遠征糧耗</span>
            <span className="koei-kpi-val" style={{ fontSize: 11 }}>
              {!foodInfo.abroad ? '0(境內)' : `${foodInfo.cost}/季${foodInfo.discounted ? '-15%' : ''}`}
            </span>
          </div>
        </div>

        {isPlayerUnit && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            {/* 左欄：行軍、交戰、換將、解散 */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <div style={{ display: 'flex', gap: 5 }}>
                <button
                  type="button"
                  className={`koei-seal-btn ${isCommanding ? '' : 'is-gold'}`}
                  style={{ flex: 1 }}
                  onClick={() => onSelectUnit(isCommanding ? null : activeUnit.id)}
                >
                  {isCommanding ? '隱藏行軍格' : '顯示行軍格'}
                </button>
                {onEnterFriendlyCity && friendlyCity && (
                  <button
                    type="button"
                    className="koei-seal-btn is-gold"
                    onClick={() => onEnterFriendlyCity(activeUnit.id, friendlyCity.id)}
                  >
                    進城({friendlyCity.name})
                  </button>
                )}
              </div>

              {opponents.length > 0 && onOpenBattle && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {opponents.map((enemy) => {
                    const kind = getBattleKindForTarget(state, enemy);
                    return (
                      <button
                        key={enemy.id}
                        type="button"
                        className="koei-seal-btn is-crimson"
                        style={{ width: '100%' }}
                        onClick={() => onOpenBattle(activeUnit.id, enemy.id)}
                      >
                        <Swords size={12} /> 開戰：{enemy.name}（{kind === 'siege' ? '攻城' : '野戰'}）
                      </button>
                    );
                  })}
                </div>
              )}

              {activeUnit.type !== 'worker' && activeUnit.generalId && onReplaceUnitLeader && (
                replaceLeaderCity ? (
                  <div style={{ display: 'flex', gap: 4 }}>
                    <select
                      className="input-field"
                      style={{ flex: 1, minWidth: 0, fontSize: 11, padding: '2px 4px' }}
                      value={effectiveReplaceLeaderId}
                      disabled={replaceLeaderCandidates.length === 0}
                      onChange={(e) => setReplaceLeaderId(e.target.value)}
                    >
                      {replaceLeaderCandidates.length === 0 && <option value="">無可接任閒置將</option>}
                      {replaceLeaderCandidates.map(({ general, leadership, combat }) => (
                        <option key={general.id} value={general.id}>
                          {general.name}（統{leadership}/武{combat}）
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="koei-seal-btn"
                      disabled={replaceLeaderCandidates.length === 0}
                      onClick={() => onReplaceUnitLeader(activeUnit.id, effectiveReplaceLeaderId)}
                    >
                      換將
                    </button>
                  </div>
                ) : (
                  <div style={{ fontSize: 10.5, color: '#bba98b' }}>駐我方都市可更換帶隊將</div>
                )
              )}

              {!activeUnit.generalId && (
                <div style={{ fontSize: 10.5, color: '#f5a599' }}>無帶隊武將，季末將自動解散。</div>
              )}

              {onDisbandUnit && (
                <button
                  type="button"
                  className={`koei-seal-btn ${confirmDisbandUnitId === activeUnit.id ? 'is-crimson' : ''}`}
                  style={{ width: '100%' }}
                  onClick={() => {
                    if (confirmDisbandUnitId === activeUnit.id) {
                      setConfirmDisbandUnitId(null);
                      onDisbandUnit(activeUnit.id);
                    } else {
                      setConfirmDisbandUnitId(activeUnit.id);
                    }
                  }}
                >
                  <Trash2 size={12} />
                  {confirmDisbandUnitId === activeUnit.id ? '確認解散？將返回最近己城' : '解散部隊'}
                </button>
              )}
            </div>

            {/* 右欄：一軍六部編制 或 工作隊工程 */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              {activeUnit.armyCorps && (
                <div
                  style={{
                    padding: '6px 8px',
                    borderRadius: 4,
                    border: '1px solid rgba(240,192,103,0.45)',
                    background: 'rgba(240,192,103,0.07)',
                    fontSize: 11,
                    lineHeight: 1.5,
                  }}
                >
                  <div style={{ fontWeight: 700, color: '#ffe08a' }}>
                    一軍六部（CP {activeUnit.armyCorps.cpMax}/+{activeUnit.armyCorps.cpRegen}）
                    {activeUnit.isSeaTransporting && <span style={{ color: '#9ee8ff', marginLeft: 5 }}>⚓渡海</span>}
                  </div>
                  <div style={{ color: '#cde2f5' }}>
                    軍師：{activeUnit.armyCorps.strategistId ? state.generals[activeUnit.armyCorps.strategistId]?.name ?? '未知' : '未配置'}
                  </div>
                  {activeUnit.armyCorps.divisions.map((d) => (
                    <div key={`${d.slot}_${d.generalId}`} style={{ color: '#e8d8ba' }}>
                      {d.slot === 'commander' ? '主帥' : d.slot === 'vanguard' ? '前部' : d.slot === 'left' ? '左翼' : d.slot === 'right' ? '右翼' : '後部'}：
                      {state.generals[d.generalId]?.name ?? d.generalId}・{UNIT_COSTS[d.unitType]?.label} {d.soldiers.toLocaleString()}
                    </div>
                  ))}
                  {activeUnit.armyCorps.synergies.length > 0 && (
                    <div style={{ color: '#ffd975' }}>
                      羈絆：{activeUnit.armyCorps.synergies.map((s) => `${s.label}+${s.bonusPct}%`).join('・')}
                    </div>
                  )}
                  {(() => {
                    const totalWounded = activeUnit.armyCorps.divisions.reduce((s, d) => s + (d.wounded ?? 0), 0);
                    return totalWounded > 0 ? (
                      <div style={{ color: '#e6b27e' }}>傷兵 {totalWounded.toLocaleString()}（己城旁休整康復）</div>
                    ) : null;
                  })()}
                </div>
              )}

              {activeUnit.type === 'worker' && (() => {
                const isPlanningThis = roadPlanDraft?.unitId === activeUnit.id;
                const activePlan = activeUnit.roadPlan;
                const remainingCount = activePlan
                  ? activePlan.path.slice(activePlan.nextIndex).filter((p) => {
                      const t = state.tiles[`${p.col},${p.row}`];
                      return t && !t.hasRoad && !t.cityId;
                    }).length
                  : 0;
                const roadLeader = activeUnit.generalId ? state.generals[activeUnit.generalId] : null;
                const hasPioneer = Boolean(roadLeader?.traits.includes('開拓'));

                return (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                    {activePlan && !isPlanningThis && (
                      <div className="road-plan-active-box" style={{ padding: '5px 7px', fontSize: 11 }}>
                        <div>
                          <strong style={{ color: '#ffd86b' }}>自動鋪路剩 {remainingCount} 格</strong>
                          {hasPioneer ? '（開拓-15%）' : ''}
                        </div>
                        {onAbortActiveRoadPlan && (
                          <button type="button" className="koei-seal-btn" style={{ padding: '1px 6px', fontSize: 10 }} onClick={() => onAbortActiveRoadPlan(activeUnit.id)}>
                            中止
                          </button>
                        )}
                      </div>
                    )}

                    {!isPlanningThis ? (
                      onStartRoadPlan && (
                        <button type="button" className="koei-seal-btn is-gold" style={{ width: '100%' }} onClick={() => onStartRoadPlan(activeUnit.id)}>
                          <Route size={12} /> 規劃連續鋪路
                        </button>
                      )
                    ) : (
                      <div className="road-plan-box" style={{ padding: '6px 7px', fontSize: 11 }}>
                        <strong style={{ color: '#ffe375' }}>鋪路規劃（{roadPlanDraft?.waypoints.length ?? 0}點/{roadPlanPreview?.newRoadCount ?? 0}格）</strong>
                        {roadPlanPreview?.valid && roadPlanPreview.newRoadCount > 0 ? (
                          <div style={{ color: '#ffe89c' }}>
                            金{roadPlanPreview.goldCost}・糧{roadPlanPreview.foodCost}・約{roadPlanPreview.estimatedTurns}季
                          </div>
                        ) : (
                          <div style={{ color: '#f5a599' }}>
                            {roadPlanDraft && roadPlanDraft.waypoints.length === 0 ? '點擊地圖加入途徑點' : roadPlanPreview?.error ?? '路徑已鋪街道'}
                          </div>
                        )}
                        <div style={{ display: 'flex', gap: 4 }}>
                          <button type="button" className="koei-seal-btn" style={{ flex: 1, fontSize: 10, padding: '2px 4px' }} disabled={!roadPlanDraft?.waypoints.length} onClick={() => onUndoRoadWaypoint?.()}>撤銷</button>
                          <button type="button" className="koei-seal-btn" style={{ flex: 1, fontSize: 10, padding: '2px 4px' }} disabled={!roadPlanDraft?.waypoints.length} onClick={() => onResetRoadWaypoints?.()}>重設</button>
                          <button type="button" className="koei-seal-btn is-gold" style={{ flex: 1.2, fontSize: 10, padding: '2px 4px' }} disabled={!roadPlanPreview?.valid || (roadPlanPreview?.newRoadCount ?? 0) === 0} onClick={() => onConfirmRoadPlan?.()}>決定</button>
                          <button type="button" className="koei-seal-btn" style={{ fontSize: 10, padding: '2px 4px' }} onClick={() => onCancelRoadPlanDraft?.()}>取消</button>
                        </div>
                      </div>
                    )}

                    {onDemolishImprovement && unitTile && unitTile.improvement !== 'none' && !unitTile.cityId && (() => {
                      const label = IMPROVEMENT_LABELS[unitTile.improvement];
                      const check = canDemolishImprovement(state, activeUnit.id);
                      const confirming = confirmDemolishId === activeUnit.id;
                      return (
                        <button
                          type="button"
                          className={`koei-seal-btn ${confirming ? 'is-crimson' : ''}`}
                          style={{ width: '100%', fontSize: 10.5 }}
                          disabled={!check.allowed && !confirming}
                          title={check.allowed ? undefined : check.reason}
                          onClick={() => {
                            if (confirming) {
                              setConfirmDemolishId(null);
                              onDemolishImprovement(activeUnit.id);
                            } else {
                              setConfirmDemolishId(activeUnit.id);
                            }
                          }}
                        >
                          <Trash2 size={11} /> {confirming ? `確認拆除${label}？` : `拆除格內${label}(AP1)`}
                        </button>
                      );
                    })()}

                    <input
                      type="text"
                      className="input-field"
                      style={{ fontSize: 11, padding: '3px 6px' }}
                      placeholder="新都市名稱（留空自動）"
                      value={newCityName}
                      onChange={(e) => setNewCityName(e.target.value)}
                    />
                    <div className="koei-cmd-grid-3" style={{ gap: 4 }}>
                      {(['road', 'demolish_road', 'new_city'] as BuildActionType[]).map((actionKey) => {
                        const def = BUILD_ACTIONS[actionKey];
                        const check = canPerformBuildAction(state, activeUnit.id, actionKey);
                        return (
                          <button
                            key={actionKey}
                            type="button"
                            className="koei-seal-btn"
                            style={{ flexDirection: 'column', gap: 1, padding: '4px 3px', fontSize: 10.5 }}
                            disabled={!check.allowed}
                            title={check.allowed ? def.summary : check.reason}
                            onClick={() => {
                              onBuildAction(activeUnit.id, actionKey, actionKey === 'new_city' ? newCityName : undefined);
                              if (actionKey === 'new_city') setNewCityName('');
                            }}
                          >
                            <span>{def.label}</span>
                            <span style={{ fontSize: 9.5, color: '#d8bc7e' }}>金{def.goldCost}/糧{def.foodCost}</span>
                          </button>
                        );
                      })}
                    </div>

                    {onIssueWorkerShips && (() => {
                      if (activeUnit.canCrossOcean) {
                        return <div style={{ fontSize: 10.5, color: '#a8d5ff' }}>⚓ 已配發運兵船可渡海</div>;
                      }
                      const city = unitTile?.cityId ? state.cities[unitTile.cityId] : undefined;
                      const isPort = city ? isPortOrRiverCity(state, city.id) : false;
                      const ships = city ? ensureCityWarehouse(city).warships : 0;
                      const reason = !city ? '須在都市格' : !isPort ? '限港口都市' : ships < 1 ? '缺戰艦(需1)' : undefined;
                      return (
                        <button
                          type="button"
                          className="koei-seal-btn"
                          style={{ width: '100%', fontSize: 10.5 }}
                          disabled={Boolean(reason)}
                          title={reason ?? '耗倉庫戰艦 1 艘配發渡海能力'}
                          onClick={() => onIssueWorkerShips(activeUnit.id)}
                        >
                          配發運兵船（1艦）{reason ? ` · ${reason}` : ''}
                        </button>
                      );
                    })()}
                  </div>
                );
              })()}
            </div>
          </div>
        )}
      </div>
    );
  };

  const renderCityCard = () => {
    if (!tileCity) return null;
    const isPlayerCity = tileCity.factionId === state.playerFactionId;
    const cityPreview = calculateCityPreview(state, tileCity.id);
    const wh = ensureCityWarehouse(tileCity);
    const upgradeReq = getCityUpgradeRequirement(tileCity);
    const cityGenerals = Object.values(state.generals).filter(
      (g) => g.cityId === tileCity.id && g.status === 'active' && g.factionId === tileCity.factionId
    );
    const idleCityGeneralCount = cityGenerals.filter((g) => !isGeneralBusy(state, g.id)).length;
    const wanderingHere = Object.values(state.generals).filter(
      (g) => g.cityId === tileCity.id && g.status === 'wandering'
    );
    const citySpec = SPECIALTIES[tileCity.specialtyId] ?? SPECIALTIES.frontier_goods;
    const gov = tileCity.governorGeneralId ? state.generals[tileCity.governorGeneralId] : undefined;

    return (
      <div className="koei-desk-card" style={{ gap: 7, padding: '7px 9px' }}>
        {/* 精簡 52px 城池橫幅 */}
        <div
          style={{
            position: 'relative',
            height: 52,
            borderRadius: 4,
            overflow: 'hidden',
            border: '1px solid rgba(201,162,82,0.45)',
          }}
        >
          <img
            src={CITY_BANNERS[tileCity.culture]}
            alt={tileCity.name}
            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
            onError={(e) => {
              const el = e.currentTarget as HTMLImageElement;
              const fallback = CULTURE_BANNER_FALLBACK[tileCity.culture];
              if (el.src !== fallback && !el.src.endsWith(fallback)) el.src = fallback;
              else el.style.display = 'none';
            }}
          />
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background: 'linear-gradient(90deg, rgba(16,12,8,0.9) 0%, rgba(16,12,8,0.52) 60%, rgba(16,12,8,0.8) 100%)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '0 10px',
              gap: 8,
            }}
          >
            <div style={{ minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <strong style={{ fontFamily: 'var(--font-serif)', fontSize: 16, color: '#fff2cc' }}>
                  {tileCity.name} Lv.{tileCity.scale}
                </strong>
                <span className="culture-pill" style={{ fontSize: 10, padding: '0 5px' }}>
                  {state.factions[tileCity.factionId]?.name}
                </span>
              </div>
              <div style={{ fontSize: 10.5, color: '#e5cf9c' }}>
                {CULTURES[tileCity.culture].shortName}・太守：{gov?.name ?? '未任'}
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11, color: '#f7e7c4', background: 'rgba(18,14,10,0.78)', padding: '3px 7px', borderRadius: 4, border: '1px solid rgba(201,162,82,0.35)' }}>
              <CommodityIcon specialtyId={citySpec.id} size={16} />
              <span>
                {citySpec.name} {(state.market?.priceMultipliers[citySpec.id] ?? 1).toFixed(2)}x
                {citySpec.peakSeason ? `(${SEASON_LABELS[citySpec.peakSeason]})` : ''}
              </span>
            </div>
          </div>
        </div>

        {/* 單排 4 欄 KOEI KPI 條 */}
        <div className="koei-kpi-strip">
          <div className="koei-kpi-cell">
            <span className="koei-kpi-label">人口 / 民忠</span>
            <span className="koei-kpi-val" style={{ fontSize: 12 }}>
              {tileCity.population.toLocaleString()} / {tileCity.loyalty}
            </span>
          </div>
          <div className="koei-kpi-cell">
            <span className="koei-kpi-label">城防值</span>
            <span className="koei-kpi-val">{tileCity.defense} / 100</span>
          </div>
          <div className="koei-kpi-cell">
            <span className="koei-kpi-label">每季歲入</span>
            <span className="koei-kpi-val" style={{ fontSize: 12 }}>
              <span style={{ color: '#f3cb6c' }}>金+{cityPreview.goldIncome}</span>{' '}
              <span style={{ color: '#9cd177' }}>糧+{cityPreview.foodIncome}</span>
            </span>
          </div>
          <div className="koei-kpi-cell">
            <span className="koei-kpi-label">駐城武將</span>
            <span className="koei-kpi-val" style={{ fontSize: 12 }}>
              {cityGenerals.length}人（閒{idleCityGeneralCount}）
            </span>
          </div>
        </div>

        {/* 倉庫軍備單排 6 欄條 */}
        <div
          className="koei-kpi-strip"
          style={{ gridTemplateColumns: 'repeat(6, minmax(0, 1fr))' }}
          title="都市倉庫常備軍備存量"
        >
          {([
            ['兵', wh.soldiers, '#f5e2b8'],
            ['馬', wh.horses, '#f5e2b8'],
            ['弓', wh.bows, '#f5e2b8'],
            ['象', wh.elephants, '#d7c6a4'],
            ['械', wh.siegeEngines, '#d7c6a4'],
            ['艦', wh.warships, '#d7c6a4'],
          ] as const).map(([label, val, color]) => (
            <div key={label} className="koei-kpi-cell" style={{ padding: '3px 4px', textAlign: 'center' }}>
              <span className="koei-kpi-label" style={{ fontSize: 10 }}>{label}</span>
              <span
                className="koei-kpi-val"
                style={{ fontSize: 11.5, color: val > 0 ? color : '#7f6f58', fontVariantNumeric: 'tabular-nums' }}
              >
                {val.toLocaleString()}
              </span>
            </div>
          ))}
        </div>

        {/* 4 分頁切換 */}
        {isPlayerCity && (
          <div className="koei-tab-strip" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)' }}>
            {([
              ['domestic', '內政'],
              ['personnel', '人事'],
              ['recruit', '編組(19)'],
              ['trade', '商隊'],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={`koei-tab-btn ${cityTab === key ? 'active' : ''}`}
                style={{ justifyContent: 'center', padding: '4px 6px' }}
                onClick={() => setCityTab(key)}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        {/* 內政分頁：雙欄 */}
        {(!isPlayerCity || cityTab === 'domestic') && (
          <div style={{ display: 'grid', gridTemplateColumns: isPlayerCity ? '1.05fr 1fr' : '1fr', gap: 8 }}>
            {/* 左欄：周邊與內政指令 */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ fontSize: 11, color: '#d0be9c', lineHeight: 1.45, padding: '5px 7px', borderRadius: 4, background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(201,162,82,0.2)' }}>
                腹地：農{cityPreview.nearbyFarms} 牧{cityPreview.nearbyPastures} 村{cityPreview.nearbyVillages} 市{cityPreview.nearbyMarkets} 學{cityPreview.nearbyAcademies}
                {cityPreview.nearbySpecialCount > 0 ? ` 奇${cityPreview.nearbySpecialCount}` : ''}
                <br />
                商路：{cityPreview.roadConnected ? `聯通 ${cityPreview.connectedCityCount} 城(+${cityPreview.roadBonus})` : '尚未聯通'}
                {cityPreview.roadConnectedSpecialties && cityPreview.roadConnectedSpecialties.length > 0 && (
                  <span style={{ color: '#f3d485' }}>
                    {' · '}特產金+{cityPreview.roadSpecialtyBonusGold ?? 0}
                  </span>
                )}
              </div>

              {isPlayerCity && (
                <>
                  <div className="tax-group" style={{ margin: 0 }}>
                    {([
                      ['low', '輕稅(忠+)'],
                      ['normal', '標準稅'],
                      ['high', '重稅(金+)'],
                    ] as const).map(([rate, label]) => (
                      <button
                        key={rate}
                        type="button"
                        className={`tax-btn ${tileCity.taxRate === rate ? 'active' : ''}`}
                        style={{ padding: '3px 6px', fontSize: 11 }}
                        onClick={() => onSetTaxRate(tileCity.id, rate)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <div className="koei-cmd-grid-2" style={{ gap: 5 }}>
                    {onOpenCityConstruction && (
                      <button
                        type="button"
                        className="koei-seal-btn"
                        disabled={Boolean(tileCity.constructionJob)}
                        onClick={() => onOpenCityConstruction(tileCity.id)}
                      >
                        <Hammer size={12} /> {tileCity.constructionJob ? '督建中…' : '修繕城防'}
                      </button>
                    )}
                    {onStartCityResearch && (
                      <button
                        type="button"
                        className="koei-seal-btn"
                        disabled={Boolean(tileCity.researchJob) || cityPreview.nearbyAcademies === 0}
                        title={cityPreview.nearbyAcademies === 0 ? '須先建學堂' : '產出勢力文化點'}
                        onClick={() => onStartCityResearch(tileCity.id)}
                      >
                        <Sparkles size={12} />
                        {tileCity.researchJob ? '研鑽中…' : cityPreview.nearbyAcademies === 0 ? '研鑽(需學)' : '興學研鑽'}
                      </button>
                    )}
                    <button
                      type="button"
                      className="koei-seal-btn is-gold"
                      disabled={!upgradeReq.canUpgrade}
                      title={tileCity.scale >= 5 ? '已達最大規模' : upgradeReq.reason}
                      onClick={() => onUpgradeCity(tileCity.id)}
                    >
                      <ArrowUpCircle size={12} />
                      {tileCity.scale >= 5 ? '已達Lv.5' : `擴建Lv.${tileCity.scale + 1}(${upgradeReq.goldCost})`}
                    </button>
                    {onReliefCity && (
                      <button
                        type="button"
                        className="koei-seal-btn"
                        title={`金${RELIEF_GOLD_COST}/糧${RELIEF_FOOD_COST}，民忠+10`}
                        onClick={() => onReliefCity(tileCity.id)}
                      >
                        賑濟(忠+10)
                      </button>
                    )}
                    {onLevyCityEmergency && (
                      <>
                        <button
                          type="button"
                          className="koei-seal-btn"
                          disabled={Boolean(tileCity.emergencyLevyThisTurn)}
                          title="特別稅：金+280，民忠-8"
                          onClick={() => onLevyCityEmergency(tileCity.id, 'gold')}
                        >
                          特別稅(+280)
                        </button>
                        <button
                          type="button"
                          className="koei-seal-btn"
                          disabled={Boolean(tileCity.emergencyLevyThisTurn)}
                          title="特別軍糧：糧+400，民忠-8"
                          onClick={() => onLevyCityEmergency(tileCity.id, 'food')}
                        >
                          徵糧(+400)
                        </button>
                      </>
                    )}
                  </div>

                  {onDemolishCityImprovement && (() => {
                    const options = getDemolishableImprovements(cityPreview);
                    if (options.length === 0) return null;
                    const playerGold = state.factions[tileCity.factionId]?.gold ?? 0;
                    const cannotAfford = playerGold < DEMOLISH_CITY_IMPROVEMENT_GOLD_COST;
                    return (
                      <div style={{ padding: '4px 6px', borderRadius: 4, background: 'rgba(201,166,75,0.08)', border: '1px solid rgba(201,166,75,0.25)' }}>
                        <div style={{ fontSize: 10, color: '#bba98b', marginBottom: 3 }}>
                          拆除設施（金{DEMOLISH_CITY_IMPROVEMENT_GOLD_COST}/座）
                        </div>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                          {options.map((opt) => {
                            const key = `${tileCity.id}:${opt.type}`;
                            const confirming = confirmCityDemolishKey === key;
                            return (
                              <button
                                key={opt.type}
                                type="button"
                                className={`koei-seal-btn ${confirming ? 'is-crimson' : ''}`}
                                style={{ fontSize: 10, padding: '2px 6px' }}
                                disabled={cannotAfford}
                                title={cannotAfford ? `需金 ${DEMOLISH_CITY_IMPROVEMENT_GOLD_COST}` : `拆除最近一座${opt.label}`}
                                onClick={() => {
                                  if (confirming) {
                                    setConfirmCityDemolishKey(null);
                                    onDemolishCityImprovement(tileCity.id, opt.type);
                                  } else {
                                    setConfirmCityDemolishKey(key);
                                  }
                                }}
                              >
                                {confirming ? `確認拆${opt.label}` : `拆${opt.label}(${opt.count})`}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })()}
                </>
              )}
            </div>

            {/* 右欄：工程/研鑽進度、快捷功能、委任、駐城將縮圖 */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              {(tileCity.constructionJob || tileCity.researchJob) && (
                <div style={{ fontSize: 11, color: '#ffe192', background: 'rgba(201,166,75,0.12)', border: '1px solid rgba(201,166,75,0.35)', borderRadius: 4, padding: '4px 7px', display: 'flex', flexDirection: 'column', gap: 3 }}>
                  {tileCity.constructionJob && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span>督建：{getCityConstructionLabel(tileCity.constructionJob.target)}({tileCity.constructionJob.remainingTurns}回)</span>
                      {isPlayerCity && onCancelCityConstruction && (
                        <button type="button" className="koei-seal-btn" style={{ padding: '0 5px', fontSize: 9.5 }} onClick={() => onCancelCityConstruction(tileCity.id)}>中止</button>
                      )}
                    </div>
                  )}
                  {tileCity.researchJob && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span>研鑽：{tileCity.researchJob.remainingTurns}回(+{tileCity.researchJob.expectedCp}CP)</span>
                      {isPlayerCity && onCancelCityResearch && (
                        <button type="button" className="koei-seal-btn" style={{ padding: '0 5px', fontSize: 9.5 }} onClick={() => onCancelCityResearch(tileCity.id)}>中止</button>
                      )}
                    </div>
                  )}
                </div>
              )}

              {tileCity.sabotagedUntilTurn !== undefined && state.turn < tileCity.sabotagedUntilTurn && (
                <div style={{ fontSize: 10.5, color: '#f5a599', padding: '3px 6px', borderRadius: 4, background: 'rgba(182,66,54,0.16)', border: '1px solid rgba(225,115,100,0.4)' }}>
                  ⚠ 內應買通（剩{tileCity.sabotagedUntilTurn - state.turn}季・城門HP降200）
                </div>
              )}

              {isPlayerCity && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {onOpenFactionCulture && (
                    <button type="button" className="koei-seal-btn" style={{ width: '100%' }} onClick={onOpenFactionCulture}>
                      <Sparkles size={12} color="#ffe078" /> 勢力文化典章（{state.factions[tileCity.factionId]?.culturePoints ?? 0} CP）
                    </button>
                  )}
                  <div style={{ display: 'flex', gap: 4 }}>
                    {onOpenBanquet && (() => {
                      const banquetCheck = canStartCityBanquet(state, tileCity.id);
                      return (
                        <button
                          type="button"
                          className="koei-seal-btn"
                          style={{ flex: 1, fontSize: 10.5 }}
                          disabled={!banquetCheck.allowed && !banquetCheck.rulerCityId}
                          title={banquetCheck.allowed ? '邀請最多 8 位舉辦宴會' : banquetCheck.reason}
                          onClick={() => {
                            if (banquetCheck.allowed) onOpenBanquet(tileCity.id);
                            else if (banquetCheck.rulerCityId) {
                              const rc = state.cities[banquetCheck.rulerCityId];
                              if (rc) onFocusHex(rc.col, rc.row);
                            }
                          }}
                        >
                          {banquetCheck.allowed ? '舉辦宴會' : banquetCheck.rulerCityId ? '往君主城宴' : '已辦宴會'}
                        </button>
                      );
                    })()}
                    {onOpenTalentDiscovery && (
                      <button
                        type="button"
                        className="koei-seal-btn"
                        style={{ flex: 1, fontSize: 10.5 }}
                        disabled={state.lastTalentDiscoveryYear >= state.year}
                        onClick={() => onOpenTalentDiscovery(tileCity.id)}
                      >
                        {state.lastTalentDiscoveryYear < state.year ? '舉賢(150)' : '已舉賢'}
                      </button>
                    )}
                  </div>
                  {(onToggleCityDelegation || onToggleNationDelegation) && (
                    state.nationDelegated ? (
                      onToggleNationDelegation && (
                        <button type="button" className="btn btn-sm btn-delegated-active" style={{ width: '100%', padding: '3px 6px', fontSize: 10.5 }} onClick={() => onToggleNationDelegation(false)}>
                          解除全國 AI 委任
                        </button>
                      )
                    ) : tileCity.delegated ? (
                      onToggleCityDelegation && (
                        <button type="button" className="btn btn-sm btn-delegated-active" style={{ width: '100%', padding: '3px 6px', fontSize: 10.5 }} onClick={() => onToggleCityDelegation(tileCity.id, false)}>
                          解除本城 AI 委任
                        </button>
                      )
                    ) : (
                      onToggleCityDelegation && (
                        <button type="button" className="koei-seal-btn" style={{ width: '100%', fontSize: 10.5 }} onClick={() => onToggleCityDelegation(tileCity.id, true)}>
                          🤖 委任 AI 治理此城
                        </button>
                      )
                    )
                  )}
                </div>
              )}

              {cityGenerals.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                  {cityGenerals.slice(0, 6).map((g) => (
                    <div
                      key={g.id}
                      title={`${g.name} · 統${g.leadership}/武${g.combat}/智${g.intellect}/政${g.politics}`}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                        padding: '2px 5px',
                        borderRadius: 4,
                        background: 'rgba(255,255,255,0.04)',
                        border: '1px solid rgba(201,162,82,0.2)',
                        fontSize: 10.5,
                      }}
                    >
                      <img
                        src={g.portraitUrl || RULER_PORTRAITS[tileCity.factionId]}
                        alt={g.name}
                        style={{ width: 18, height: 18, borderRadius: 3, objectFit: 'cover' }}
                        onError={(e) => {
                          (e.currentTarget as HTMLImageElement).src = assetUrl('/assets/portraits/custom/custom_01.svg');
                        }}
                      />
                      <span>{g.isRuler ? '👑' : ''}{g.name}</span>
                    </div>
                  ))}
                  {cityGenerals.length > 6 && (
                    <span style={{ fontSize: 10, color: '#9c8a6e', alignSelf: 'center' }}>+{cityGenerals.length - 6}</span>
                  )}
                </div>
              )}

              {isPlayerCity && wanderingHere.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 3, padding: '4px 6px', borderRadius: 4, border: '1px solid rgba(240,192,103,0.4)', background: 'rgba(240,192,103,0.06)' }}>
                  <div style={{ fontSize: 10.5, color: '#f0c067' }}>在野名將（{wanderingHere.length}）</div>
                  {wanderingHere.slice(0, 3).map((g) => (
                    <div key={g.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 10.5 }}>
                      <span>{g.name} (統{g.leadership}/武{g.combat})</span>
                      {onRecruitWandering && (
                        <button type="button" className="koei-seal-btn is-gold" style={{ padding: '1px 6px', fontSize: 10 }} onClick={() => onRecruitWandering(g.id)}>
                          登庸{WANDERING_RECRUIT_COST}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* 人事分頁：雙欄（左太守/尋訪/在野 · 右緊湊駐城武將表 + 單一操作條） */}
        {isPlayerCity && cityTab === 'personnel' && (() => {
          const vaultTreasures = getFactionAvailableTreasures(state, state.playerFactionId).filter(
            (t) => !t.holderGeneralId
          );
          const otherCities = myCities.filter((c) => c.id !== tileCity.id);
          const sortedCityGenerals = [...cityGenerals].sort((a, b) =>
            genSort === 'loyalty' ? a.loyalty - b.loyalty : b[genSort] - a[genSort]
          );
          const gPages = Math.max(1, Math.ceil(sortedCityGenerals.length / PERSONNEL_PAGE_SIZE));
          const safeGenPage = Math.min(genPage, gPages - 1);
          const pageGens = sortedCityGenerals.slice(
            safeGenPage * PERSONNEL_PAGE_SIZE,
            (safeGenPage + 1) * PERSONNEL_PAGE_SIZE
          );
          const pickedGen =
            pageGens.find((g) => g.id === selectedGenId) ??
            sortedCityGenerals.find((g) => g.id === selectedGenId) ??
            pageGens[0] ??
            null;
          const governorCandidates = [
            ...(gov && gov.status === 'active' && gov.cityId === tileCity.id ? [gov] : []),
            ...findIdleGeneralsAtCity(state, tileCity.id).filter((g) => g.id !== gov?.id),
          ];

          return (
            <div style={{ display: 'grid', gridTemplateColumns: '0.92fr 1.25fr', gap: 8 }}>
              {/* 左欄：太守、尋訪、在野 */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {onAppointGovernor && (
                  <div className="inspector-generals-box" style={{ padding: '6px 7px' }}>
                    <div style={{ fontSize: 11, color: '#f0c067', marginBottom: 3 }}>太守任命（僅列閒置將）</div>
                    <select
                      className="input-field"
                      style={{ width: '100%', fontSize: 11, padding: '3px 5px' }}
                      value={tileCity.governorGeneralId ?? ''}
                      onChange={(e) => onAppointGovernor(tileCity.id, e.target.value || null)}
                    >
                      <option value="">（未任命太守）</option>
                      {governorCandidates.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name}（政{g.politics}/統{g.leadership}）{gov?.id === g.id ? '・現任' : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {onSearchGenerals && searchBreakdown && (() => {
                  const playerGold = state.factions[state.playerFactionId]?.gold ?? 0;
                  const alreadySearched = Boolean(tileCity.searchedThisTurn);
                  const disabledReason = alreadySearched
                    ? '本季已尋訪'
                    : searchableCount === 0
                      ? '無隱藏人才'
                      : searchCandidates.length === 0
                        ? '無可指派武將'
                        : playerGold < SEARCH_GENERAL_COST
                          ? `缺金${SEARCH_GENERAL_COST}`
                          : '';
                  const formulaTip = `基準${searchBreakdown.base}% ＋ 智謀+${searchBreakdown.intellectBonus}% ＋ 學堂+${searchBreakdown.academyBonus}% ＋ 君主+${searchBreakdown.rulerBonus}%（上限70%）`;
                  return (
                    <div className="inspector-generals-box" style={{ padding: '6px 7px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: '#f0c067', marginBottom: 3 }}>
                        <span><Compass size={11} style={{ verticalAlign: '-1px' }} /> 尋訪人才（待發掘{searchableCount}）</span>
                        <strong style={{ color: '#ffe375' }} title={formulaTip}>{searchBreakdown.total}%</strong>
                      </div>
                      <select
                        className="input-field"
                        style={{ width: '100%', fontSize: 11, padding: '2px 5px', marginBottom: 4 }}
                        value={effectiveSearchExecutorId}
                        onChange={(e) => setSearchExecutorId(e.target.value)}
                        disabled={searchCandidates.length === 0}
                      >
                        {searchCandidates.map(({ general, intellect }) => (
                          <option key={general.id} value={general.id}>
                            {general.name}（智{intellect}）{general.isRuler ? '·君' : ''}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="koei-seal-btn is-gold"
                        style={{ width: '100%', fontSize: 11 }}
                        disabled={Boolean(disabledReason)}
                        title={formulaTip}
                        onClick={() => {
                          const res = onSearchGenerals(tileCity.id, effectiveSearchExecutorId);
                          if (!res || !res.ok) return;
                          if (res.found && res.general) {
                            setSearchResult({
                              found: true,
                              generalId: res.general.id,
                              name: res.general.name,
                              title: res.general.title,
                              chance: res.chance,
                            });
                          } else {
                            setSearchResult({ found: false, chance: res.chance });
                          }
                        }}
                      >
                        {disabledReason || `執行尋訪（金${SEARCH_GENERAL_COST}）`}
                      </button>
                      {searchResult && (
                        <div style={{ marginTop: 4, fontSize: 10.5, color: searchResult.found ? '#8ef0b8' : '#d7c3a0' }}>
                          {searchResult.found ? (
                            <>
                              尋得「{searchResult.name}」({searchResult.chance}%)
                              {onOpenRosterWandering && (
                                <button
                                  type="button"
                                  className="koei-seal-btn"
                                  style={{ marginLeft: 5, padding: '1px 5px', fontSize: 10 }}
                                  onClick={() => onOpenRosterWandering(searchResult.name)}
                                >
                                  前往登庸
                                </button>
                              )}
                            </>
                          ) : (
                            `一無所獲（${searchResult.chance}%）`
                          )}
                        </div>
                      )}
                    </div>
                  );
                })()}

                {wanderingHere.length > 0 && (
                  <div className="inspector-generals-box" style={{ padding: '6px 7px', borderColor: 'rgba(240,192,103,0.45)' }}>
                    <div style={{ fontSize: 11, color: '#f0c067', marginBottom: 3 }}>境內在野（{wanderingHere.length}）</div>
                    {wanderingHere.slice(0, 4).map((g) => (
                      <div key={g.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 10.5, padding: '2px 0' }}>
                        <span>{g.name} 統{g.leadership}武{g.combat}</span>
                        {onRecruitWandering && (
                          <button type="button" className="koei-seal-btn is-gold" style={{ padding: '1px 6px', fontSize: 10 }} onClick={() => onRecruitWandering(g.id)}>
                            登庸{WANDERING_RECRUIT_COST}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {onOpenTalentDiscovery && (
                  <button
                    type="button"
                    className="koei-seal-btn"
                    style={{ width: '100%' }}
                    disabled={state.lastTalentDiscoveryYear >= state.year}
                    onClick={() => onOpenTalentDiscovery(tileCity.id)}
                  >
                    <Sparkles size={12} color="#f0c067" />
                    {state.lastTalentDiscoveryYear < state.year ? '年度舉賢（金150）' : '本年已舉賢'}
                  </button>
                )}
              </div>

              {/* 右欄：駐城武將表 + 單一操作列 */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5, minWidth: 0 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 11, color: '#f0c067' }}>駐城武將（{cityGenerals.length}）</span>
                  <div style={{ display: 'flex', gap: 2 }}>
                    {([
                      ['loyalty', '忠↑'],
                      ['leadership', '統'],
                      ['combat', '武'],
                      ['intellect', '智'],
                      ['politics', '政'],
                    ] as const).map(([sk, label]) => (
                      <button
                        key={sk}
                        type="button"
                        className={`koei-seal-btn ${genSort === sk ? 'is-gold' : ''}`}
                        style={{ padding: '1px 5px', fontSize: 10 }}
                        onClick={() => {
                          setGenSort(sk);
                          setGenPage(0);
                        }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="koei-table-wrap">
                  <table className="koei-table" style={{ fontSize: 11 }}>
                    <thead>
                      <tr>
                        <th>武將</th>
                        <th className="num">忠</th>
                        <th className="num">統/武/智/政</th>
                        <th className="ctr">賞</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pageGens.map((g) => {
                        const duty = getGeneralDuty(state, g.id);
                        const dutyClass =
                          duty === 'governor' ? 'role-gov'
                            : duty === 'advisor' ? 'role-adv'
                              : duty === 'leader' ? 'role-leader'
                                : 'role-idle';
                        return (
                          <tr
                            key={g.id}
                            className={pickedGen?.id === g.id ? 'is-selected' : ''}
                            onClick={() => setSelectedGenId(g.id)}
                          >
                            <td style={{ padding: '3px 5px', whiteSpace: 'nowrap' }}>
                              <strong style={{ fontSize: 11 }}>{g.isRuler ? '👑' : ''}{g.name}</strong>
                              <span className={`role-badge ${dutyClass}`} style={{ fontSize: 9, padding: '0 3px' }}>{GENERAL_DUTY_LABELS[duty]}</span>
                            </td>
                            <td className="num" style={{ padding: '3px 4px', color: !isLoyaltyExempt(g) && g.loyalty < 80 ? '#ff9d8f' : '#d8e6c8' }}>
                              {isLoyaltyExempt(g) ? '—' : g.loyalty}
                            </td>
                            <td className="num" style={{ padding: '3px 4px', fontSize: 10, color: '#d8c298', whiteSpace: 'nowrap' }}>
                              {g.leadership}/{g.combat}/{g.intellect}/{g.politics}
                            </td>
                            <td className="ctr" style={{ padding: '2px 4px' }}>
                              {onRewardGold && !isLoyaltyExempt(g) ? (
                                <button
                                  type="button"
                                  className="koei-seal-btn"
                                  style={{ padding: '1px 5px', fontSize: 9.5 }}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onRewardGold(g.id);
                                  }}
                                >
                                  賞{REWARD_GOLD_COST}
                                </button>
                              ) : '—'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {gPages > 1 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 10, color: '#bba98b' }}>
                    <span>{safeGenPage + 1}/{gPages} 頁</span>
                    <div style={{ display: 'flex', gap: 3 }}>
                      <button type="button" className="koei-seal-btn" style={{ padding: '1px 5px', fontSize: 10 }} disabled={safeGenPage === 0} onClick={() => setGenPage((p) => Math.max(0, p - 1))}>上頁</button>
                      <button type="button" className="koei-seal-btn" style={{ padding: '1px 5px', fontSize: 10 }} disabled={safeGenPage >= gPages - 1} onClick={() => setGenPage((p) => Math.min(gPages - 1, p + 1))}>下頁</button>
                    </div>
                  </div>
                )}

                {pickedGen && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: '5px 6px', borderRadius: 4, background: 'rgba(12,9,6,0.6)', border: '1px solid rgba(201,162,82,0.28)' }}>
                    <div style={{ fontSize: 10.5, color: '#f5d98e' }}>操作對象：{pickedGen.name}</div>
                    {vaultTreasures.length > 0 && onBestowTreasure && (
                      <div style={{ display: 'flex', gap: 4 }}>
                        <select
                          className="input-field"
                          style={{ flex: 1, minWidth: 0, fontSize: 10.5, padding: '2px 4px' }}
                          value={selectedTreasureByGen[pickedGen.id] ?? vaultTreasures[0]?.id ?? ''}
                          onChange={(e) => setSelectedTreasureByGen((p) => ({ ...p, [pickedGen.id]: e.target.value }))}
                        >
                          {vaultTreasures.map((tr) => (
                            <option key={tr.id} value={tr.id}>[{tr.grade}]{tr.name}(+{tr.loyaltyBonus})</option>
                          ))}
                        </select>
                        <button
                          type="button"
                          className="koei-seal-btn is-gold"
                          style={{ padding: '2px 7px', fontSize: 10.5 }}
                          onClick={() => {
                            const trId = selectedTreasureByGen[pickedGen.id] ?? vaultTreasures[0]?.id ?? '';
                            if (trId) onBestowTreasure(pickedGen.id, trId);
                          }}
                        >
                          賜寶
                        </button>
                      </div>
                    )}
                    {otherCities.length > 0 && onTransferGeneral && (
                      <div style={{ display: 'flex', gap: 4 }}>
                        <select
                          className="input-field"
                          style={{ flex: 1, minWidth: 0, fontSize: 10.5, padding: '2px 4px' }}
                          value={selectedCityByGen[pickedGen.id] ?? otherCities[0]?.id ?? ''}
                          onChange={(e) => setSelectedCityByGen((p) => ({ ...p, [pickedGen.id]: e.target.value }))}
                        >
                          {otherCities.map((c) => (
                            <option key={c.id} value={c.id}>調往：{c.name}</option>
                          ))}
                        </select>
                        <button
                          type="button"
                          className="koei-seal-btn"
                          style={{ padding: '2px 7px', fontSize: 10.5 }}
                          disabled={isGeneralBusy(state, pickedGen.id)}
                          onClick={() => {
                            const dest = selectedCityByGen[pickedGen.id] ?? otherCities[0]?.id ?? '';
                            if (dest) onTransferGeneral(pickedGen.id, dest);
                          }}
                        >
                          調任
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })()}

        {/* 編組分頁：雙欄選將 + 3 欄緊湊兵種格 */}
        {isPlayerCity && cityTab === 'recruit' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
              <label style={{ fontSize: 10.5, color: '#d8c298', display: 'flex', flexDirection: 'column', gap: 2 }}>
                <span>工作隊將領（政治優先）</span>
                <select
                  className="input-field"
                  style={{ fontSize: 11, padding: '3px 5px' }}
                  value={effectiveWorkerExecutorId}
                  disabled={workerCandidates.length === 0}
                  onChange={(e) => setWorkerExecutorId(e.target.value)}
                >
                  {workerCandidates.length === 0 && <option value="">無閒置武將</option>}
                  {workerCandidates.map(({ general, politics }) => (
                    <option key={general.id} value={general.id}>
                      {general.name}（政{politics}）{general.isRuler ? '·君' : ''}
                    </option>
                  ))}
                </select>
              </label>

              <label style={{ fontSize: 10.5, color: '#d8c298', display: 'flex', flexDirection: 'column', gap: 2 }}>
                <span>戰鬥部隊將領（統/武優先）</span>
                <select
                  className="input-field"
                  style={{ fontSize: 11, padding: '3px 5px' }}
                  value={effectiveCombatExecutorId}
                  disabled={combatCandidates.length === 0}
                  onChange={(e) => setCombatExecutorId(e.target.value)}
                >
                  {combatCandidates.length === 0 && <option value="">無閒置武將</option>}
                  {combatCandidates.map(({ general, leadership, combat }) => (
                    <option key={general.id} value={general.id}>
                      {general.name}（統{leadership}/武{combat}）{general.isRuler ? '·君' : ''}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="koei-cmd-grid-3" style={{ gap: 4 }}>
              {(['worker', 'scout', ...CULTURAL_UNIT_ORDER] as UnitType[]).map((uType) => {
                const spec = UNIT_COSTS[uType];
                const executorId =
                  uType === 'worker'
                    ? effectiveWorkerExecutorId || undefined
                    : effectiveCombatExecutorId || undefined;
                const recCheck = canRecruitUnit(state, tileCity.id, uType, executorId);
                const recruit = getRecruitStrengthBreakdown(state, uType, executorId);
                const tip = `${spec.description}${recruit.sources.length ? `｜加成：${recruit.sources.join('・')}` : ''}${!recCheck.allowed && recCheck.reason ? `｜不可招募：${recCheck.reason}` : ''}`;
                return (
                  <button
                    key={uType}
                    type="button"
                    className="koei-cmd-tile"
                    style={{
                      padding: '4px 6px',
                      gap: 1,
                      cursor: recCheck.allowed ? 'pointer' : 'not-allowed',
                      opacity: recCheck.allowed ? 1 : 0.48,
                      textAlign: 'left',
                    }}
                    disabled={!recCheck.allowed}
                    title={tip}
                    onClick={() => onRecruitUnit(tileCity.id, uType, executorId)}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 3 }}>
                      <strong style={{ fontSize: 11, color: '#f6e3b2', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {spec.label}
                      </strong>
                      <span style={{ fontSize: 9.5, color: '#e8bd63', whiteSpace: 'nowrap' }}>
                        {spec.gold}/{spec.food}
                      </span>
                    </div>
                    <div style={{ fontSize: 9.5, color: '#a8d5ff', whiteSpace: 'nowrap' }}>
                      力{recruit.strength} 攻{spec.attack} 防{spec.defense} AP{spec.maxAp}{spec.canCrossOcean ? ' 渡' : ''}
                    </div>
                    {!recCheck.allowed && recCheck.reason && (
                      <div style={{ fontSize: 9, color: '#f5a599', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {recCheck.reason}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* 商隊分頁：雙欄 */}
        {isPlayerCity && cityTab === 'trade' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
              <label style={{ fontSize: 10.5, color: '#d8c298', display: 'flex', flexDirection: 'column', gap: 2 }}>
                <span>出口貨品</span>
                <select
                  className="input-field"
                  style={{ fontSize: 11.5, padding: '3px 5px' }}
                  value={effectiveCargoId ?? ''}
                  onChange={(e) => setSelectedCargoId(e.target.value as SpecialtyId)}
                >
                  {availableCargos.map((cId) => {
                    const sp = SPECIALTIES[cId];
                    const mult = state.market?.priceMultipliers[cId] ?? 1;
                    return (
                      <option key={cId} value={cId}>
                        {sp.name}（{mult.toFixed(2)}x）
                      </option>
                    );
                  })}
                </select>
              </label>

              <label style={{ fontSize: 10.5, color: '#d8c298', display: 'flex', flexDirection: 'column', gap: 2 }}>
                <span>目標名城（異文化 +50%）</span>
                <select
                  className="input-field"
                  style={{ fontSize: 11.5, padding: '3px 5px' }}
                  value={effectiveTargetId}
                  onChange={(e) => setSelectedTradeTargetId(e.target.value)}
                >
                  {tradeTargetOptions.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}（{CULTURES[c.culture].shortName}）{c.culture !== tileCity.culture ? '[+50%]' : ''}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '6px 9px', borderRadius: 4, background: 'rgba(0,0,0,0.34)', border: '1px solid rgba(201,162,82,0.25)', fontSize: 11.5 }}>
              <div>
                {tradeEstimate?.reachable ? (
                  <>
                    單程約 <strong>{tradeEstimate.estimatedOneWayTurns}</strong> 回合（{tradeEstimate.pathLength}格）｜
                    收益 <strong style={{ color: '#f5cd70' }}>金+{tradeEstimate.estimatedGoldPerTrip}</strong>｜
                    文化 <strong style={{ color: '#8be09e' }}>+{tradeEstimate.estimatedCpReward ?? (tradeEstimate.isCrossCulture ? 20 : 8)} CP</strong>
                  </>
                ) : (
                  <span style={{ color: '#e48f82' }}>兩城之間無可通行陸路</span>
                )}
                <div style={{ fontSize: 10.5, color: '#bba98b' }}>
                  派遣費用：金 {CARAVAN_COST.gold} · 糧 {CARAVAN_COST.food}
                </div>
              </div>
              <button
                type="button"
                className="koei-seal-btn is-gold"
                disabled={!tradeEstimate?.reachable}
                onClick={() => onDispatchCaravan(tileCity.id, effectiveTargetId, effectiveCargoId)}
              >
                <Truck size={13} /> 派遣商隊
              </button>
            </div>
          </div>
        )}
      </div>
    );
  };

  const renderInspectContent = () => {
    if (!selectedTile) return null;
    const terrainInfo = TERRAINS[selectedTile.terrain];
    const ownerFaction = selectedTile.ownerFactionId ? state.factions[selectedTile.ownerFactionId] : null;
    const tileResSpec = selectedTile.resourceSpecialtyId ? SPECIALTIES[selectedTile.resourceSpecialtyId] : null;

    const terrainCard = (
      <div className="panel-card" style={{ padding: '7px 9px', gap: 5 }}>
        <div className="panel-card-title" style={{ margin: 0 }}>
          <span>
            <MapPin size={13} style={{ verticalAlign: '-2px', marginRight: 4 }} />
            {terrainInfo.name}（{selectedTile.col}, {selectedTile.row}）
          </span>
          {ownerFaction && (
            <span className="culture-pill" style={{ borderColor: ownerFaction.color, color: '#fff3d6', fontSize: 10 }}>
              {ownerFaction.name}
            </span>
          )}
        </div>
        <div className="kv-grid">
          <div className="kv-item">
            <span>移動消耗</span>
            <strong>{terrainInfo.passable ? (selectedTile.hasRoad ? '0.5 (街道)' : terrainInfo.baseMoveCost) : '無法通行'}</strong>
          </div>
          <div className="kv-item">
            <span>地格設施</span>
            <strong>{IMPROVEMENT_LABELS[selectedTile.improvement]}</strong>
          </div>
        </div>
        {selectedTile.hasRiver && (
          <div style={{ fontSize: 11, color: '#8ad4ef', display: 'flex', alignItems: 'center', gap: 5 }}>
            <Waves size={12} /> 大河沿岸：農田／運河額外 +15 糧食
          </div>
        )}
        {tileResSpec && (
          <div className="specialty-banner" style={{ padding: '4px 6px' }}>
            <CommodityIcon specialtyId={tileResSpec.id} size={18} />
            <span style={{ fontSize: 11 }}>
              野外特產：<strong>{tileResSpec.name}</strong>（{(state.market?.priceMultipliers[tileResSpec.id] ?? 1).toFixed(2)}x）
            </span>
          </div>
        )}
        {!tileCity && !activeUnit && (
          <div style={{ fontSize: 11.5, color: '#bba98b' }}>{terrainInfo.description}</div>
        )}
      </div>
    );

    return (
      <>
        {tileCity && renderCityCard()}
        {activeUnit && renderUnitCard()}
        {(!tileCity && !activeUnit) ? terrainCard : (selectedTile.hasRiver || tileResSpec) ? terrainCard : null}
      </>
    );
  };

  return (
    <aside className={`contextual-drawer ${isWideKoei ? 'is-wide-koei' : ''}`} role="dialog" aria-label={drawerTitle}>
      <div className="contextual-header">
        <div className="contextual-title">
          {mode === 'cities' && <Users size={15} color="#f0c067" />}
          {mode === 'units' && <Shield size={15} color="#82d1a3" />}
          {mode === 'caravans' && <Truck size={15} color="#ffd670" />}
          {mode === 'inspect' && <MapPin size={15} color="#f0c067" />}
          <strong>{drawerTitle}</strong>
        </div>
        <button
          type="button"
          className="contextual-close-btn"
          onClick={onClose}
          title="關閉選單 (Esc)"
          aria-label="關閉選單"
        >
          <X size={16} />
        </button>
      </div>

      <div className="inspector-body">
        {mode === 'inspect' && renderInspectContent()}

        {mode === 'cities' && (
          <div className="panel-card">
            {myCities.map((city) => {
              const prev = calculateCityPreview(state, city.id);
              return (
                <button
                  key={city.id}
                  type="button"
                  className="list-row-btn"
                  onClick={() => {
                    onFocusHex(city.col, city.row);
                    onChangeMode('inspect');
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <strong>{city.name} (Lv.{city.scale})</strong>
                      {state.nationDelegated ? (
                        <span className="city-delegated-badge is-nation">全國委任</span>
                      ) : city.delegated ? (
                        <span className="city-delegated-badge">AI委任</span>
                      ) : null}
                    </div>
                    <div style={{ fontSize: 11, color: '#bba98b' }}>
                      {SPECIALTIES[city.specialtyId]?.name} · {city.population.toLocaleString()} 人 · 武將{' '}
                      {cityGeneralCounts.get(city.id) ?? 0} 人
                    </div>
                  </div>
                  <div style={{ textAlign: 'right', fontSize: 11.5 }}>
                    <div style={{ color: '#f3cb6c' }}>金+{prev.goldIncome}</div>
                    <div style={{ color: '#9cd177' }}>糧+{prev.foodIncome}</div>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {mode === 'units' && (
          <div className="panel-card">
            {myUnits.length === 0 ? (
              <div style={{ fontSize: 12.5, color: '#bba98b' }}>目前無在外部隊。</div>
            ) : (
              myUnits.map((unit) => (
                <button
                  key={unit.id}
                  type="button"
                  className="list-row-btn"
                  onClick={() => {
                    onSelectUnit(unit.id);
                    onFocusHex(unit.col, unit.row);
                    onChangeMode('inspect');
                  }}
                >
                  <div>
                    <strong>{unit.name}</strong>
                    <div style={{ fontSize: 11, color: '#bba98b' }}>
                      ({unit.col}, {unit.row}) · {UNIT_COSTS[unit.type].label}
                    </div>
                  </div>
                  <div style={{ fontSize: 12, color: unit.ap >= 1 ? '#82d1a3' : '#999' }}>
                    AP {unit.ap}/{unit.maxAp}
                  </div>
                </button>
              ))
            )}
          </div>
        )}

        {mode === 'caravans' && (
          <div className="panel-card">
            {myCaravans.length === 0 ? (
              <div style={{ fontSize: 12.5, color: '#bba98b' }}>
                尚未派出商隊。點選任一己方都市並切換至「商隊」分頁即可派遣。
              </div>
            ) : (
              myCaravans.map((caravan) => {
                const target = state.cities[caravan.targetCityId];
                const home = state.cities[caravan.homeCityId];
                return (
                  <div key={caravan.id} className="save-slot-row" style={{ padding: '8px 10px' }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 12.5, fontWeight: 700, color: '#f5e5c3' }}>
                        {caravan.name}
                      </div>
                      <div style={{ fontSize: 11, color: '#bba98b' }}>
                        {caravan.direction === 'outbound' ? `前往 ${target?.name}` : `返航 ${home?.name}`}
                        {' · '}貨：{SPECIALTIES[caravan.cargoSpecialtyId]?.name}
                        <br />
                        往返 {caravan.tripsCompleted} 趟 · 金{caravan.totalGoldEarned}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 4 }}>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => onFocusHex(caravan.col, caravan.row)}
                        title="追蹤商隊"
                      >
                        <Compass size={12} />
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => onCancelCaravan(caravan.id)}
                        title="召回解散商隊"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>
    </aside>
  );
};
