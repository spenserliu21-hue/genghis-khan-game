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
import {
  CARAVAN_COST,
  SPECIALTIES,
} from '../data/trade';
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
import {
  canStartCityBanquet,
} from '../engine/banquetEngine';
import {
  ensureCityWarehouse,
  isPortOrRiverCity,
} from '../engine/militaryLogistics';
import {
  findBattleOpponents,
  getBattleKindForTarget,
} from '../engine/tacticalBattleSession';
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

interface InspectorPanelProps {
  state: GameState;
  mode: DrawerMode;
  onChangeMode: (mode: DrawerMode) => void;
  onClose: () => void;
  onSelectUnit: (unitId: string | null) => void;
  onFocusHex: (col: number, row: number) => void;
  onBuildAction: (unitId: string, action: BuildActionType, customCityName?: string) => void;
  /** 工作隊配發運兵船渡海（港口都市、耗倉庫戰艦 1 艘；島上築城用） */
  onIssueWorkerShips?: (unitId: string) => void;
  onRecruitUnit: (cityId: string, unitType: UnitType, executorGeneralId?: string) => void;
  onDisbandUnit?: (unitId: string) => void;
  /** 部隊進城並解散（當部隊站在己方城市格上時顯示快捷按鈕） */
  onEnterFriendlyCity?: (unitId: string, cityId: string) => void;
  /** 更換帶隊武將（有將戰鬥部隊新舊交接，Phase 3B-21；不可單獨卸任） */
  onReplaceUnitLeader?: (unitId: string, generalId: string) => void;
  /** 開啟戰術戰場（對鄰接敵軍開戰，Phase 3B-18） */
  onOpenBattle?: (unitId: string, targetUnitId: string) => void;
  onDemolishImprovement?: (unitId: string) => void;
  /** 都市金 40 拆除（直接拆腹地內最近的一座該類設施，不需派工作隊） */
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
  /** 開啟武將名鑑並切到在野分頁（找到人後「前往登庸」用；可帶入武將名預填搜尋） */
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
  /** 都市金 40 拆除的二次確認鍵（`${cityId}:${improvementType}`） */
  const [confirmCityDemolishKey, setConfirmCityDemolishKey] = useState<string | null>(null);
  const [searchResult, setSearchResult] = useState<
    | { found: true; generalId: string; name: string; title: string; chance: number }
    | { found: false; chance: number }
    | null
  >(null);

  const selectedTile = state.selectedHexKey ? state.tiles[state.selectedHexKey] : null;
  const tileCity = selectedTile?.cityId ? state.cities[selectedTile.cityId] : null;

  // 尋訪／工作隊／戰鬥部隊／內政：換一座城就重設執行武將與上次結果
  useEffect(() => {
    setSearchExecutorId('');
    setWorkerExecutorId('');
    setCombatExecutorId('');
    setInvestExecutorId('');
    setConfirmDisbandUnitId(null);
    setConfirmCityDemolishKey(null);
    setSearchResult(null);
  }, [tileCity?.id]);

  // 尋訪執行武將候選：駐紮於該城的我方現役武將，依有效智謀由高至低；
  // 忙碌武將（太守／軍師／帶隊）不可再指派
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

  // 組工作隊帶隊武將候選：駐紮該城的閒置武將，依有效政治由高至低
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

  // 戰鬥部隊帶隊武將候選：駐紮該城的閒置武將，依有效武勇／統率較高者由高至低
  // （工作隊預設政治最高，戰鬥部隊預設武勇或統率最高，Phase 3B-16）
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

  // 內政投資執行武將候選：本城太守優先（太守本人可直接執行），其後為駐城閒置武將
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
  // 沒有「不指派」：沒武將就不能尋訪；'' 代表尚未選擇，預設智謀最高者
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

  // 更換帶隊武將候選（Phase 3B-21）：只對有將的我方戰鬥部隊，且部隊須駐紮於
  // 我方都市內；候選為駐紮該城的閒置武將（現任帶隊武將除外），依有效武勇／
  // 統率較高者由高至低。工作隊帶隊武將於組隊時指派，不可事後更換。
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

  const effectiveTargetId =
    tradeTargetOptions.some((c) => c.id === selectedTradeTargetId)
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
    if (mode === 'caravans') return `我方商隊（${myCaravans.length}/${CARAVAN_COST.maxPerFaction}）`;
    if (tileCity) return `${tileCity.name}（Lv.${tileCity.scale}）`;
    if (activeUnit) return activeUnit.name;
    if (selectedTile) return `${TERRAINS[selectedTile.terrain].name} (${selectedTile.col}, ${selectedTile.row})`;
    return '目標指令';
  }, [mode, myCities.length, myUnits.length, myCaravans.length, tileCity, activeUnit, selectedTile]);

  const renderUnitCard = () => {
    if (!activeUnit) return null;
    const isPlayerUnit = activeUnit.factionId === state.playerFactionId;
    const isCommanding = state.selectedUnitId === activeUnit.id;

    return (
      <div className="panel-card">
        <div className="panel-card-title">
          <span>
            <Pickaxe size={14} style={{ verticalAlign: '-2px', marginRight: 5 }} />
            {activeUnit.name}
          </span>
          <span style={{ fontSize: 12, color: '#82d1a3' }}>
            AP {activeUnit.ap} / {activeUnit.maxAp}
          </span>
        </div>

        <div className="kv-grid">
          <div className="kv-item">
            <span>兵種</span>
            <strong>{UNIT_COSTS[activeUnit.type].label}</strong>
          </div>
          <div className="kv-item">
            <span>戰力 / 勢力</span>
            <strong>
              {activeUnit.strength} · {state.factions[activeUnit.factionId]?.name}
            </strong>
          </div>
          <div className="kv-item">
            <span>遠征糧耗</span>
            <strong>
              {(() => {
                const info = getUnitExpeditionFoodInfo(state, activeUnit);
                if (!info.abroad) return '0／季（自家領土）';
                return info.discounted
                  ? `${info.cost}／季（雙龍虎符 -15%）`
                  : `${info.cost}／季`;
              })()}
            </strong>
          </div>
        </div>

        {isPlayerUnit && (
          <>
            <div style={{ fontSize: 11.5, color: isCommanding ? '#8ef0b8' : '#bba98b' }}>
              {isCommanding
                ? '已開啟行軍網格：直接點擊地圖上的綠色六角格即可移動部隊。'
                : '點擊下方按鈕開啟行軍六角格範圍。'}
            </div>

            <div style={{ display: 'flex', gap: 6 }}>
              {isCommanding ? (
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{ flex: 1 }}
                  onClick={() => onSelectUnit(null)}
                >
                  隱藏行軍格線
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  style={{ flex: 1 }}
                  onClick={() => onSelectUnit(activeUnit.id)}
                >
                  顯示可移動六角格
                </button>
              )}
            </div>

            {(() => {
              const leader = activeUnit.generalId
                ? state.generals[activeUnit.generalId]
                : undefined;
              return (
                <div style={{ fontSize: 11.5, color: '#bba98b' }}>
                  帶隊武將：
                  {leader ? (
                    <>「{leader.name}」</>
                  ) : (
                    '無（將於季末解散）'
                  )}
                </div>
              );
            })()}

            {isPlayerUnit &&
              activeUnit.type !== 'worker' &&
              activeUnit.generalId &&
              onReplaceUnitLeader &&
              (replaceLeaderCity ? (
                <>
                  <label style={{ fontSize: 11, color: '#d8c298', display: 'flex', flexDirection: 'column', gap: 3 }}>
                    <span>更換帶隊武將（接任者須為駐紮「{replaceLeaderCity.name}」的閒置武將；原帶隊武將回城恢復閒置，不可單獨卸任）</span>
                    <select
                      className="input-field"
                      value={effectiveReplaceLeaderId}
                      disabled={replaceLeaderCandidates.length === 0}
                      onChange={(e) => setReplaceLeaderId(e.target.value)}
                    >
                      {replaceLeaderCandidates.map(({ general, leadership, combat }) => (
                        <option key={general.id} value={general.id}>
                          {general.name}（統{leadership}／武{combat}）
                          {general.isRuler ? ' · 君主' : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                  {replaceLeaderCandidates.length === 0 ? (
                    <div style={{ fontSize: 11, color: '#f5a599' }}>
                      此城無可接任的閒置武將，無法更換帶隊武將。
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      style={{ width: '100%' }}
                      onClick={() => onReplaceUnitLeader(activeUnit.id, effectiveReplaceLeaderId)}
                    >
                      更換為「{state.generals[effectiveReplaceLeaderId]?.name ?? ''}」
                    </button>
                  )}
                </>
              ) : (
                <div style={{ fontSize: 11, color: '#f5a599' }}>
                  部隊須駐紮於我方都市內才能更換帶隊武將。
                </div>
              ))}

            {isPlayerUnit && !activeUnit.generalId && (
              <div style={{ fontSize: 11, color: '#f5a599' }}>
                此部隊沒有帶隊武將，將於季末解散（主將沒了部隊就解散）。
              </div>
            )}

            {isPlayerUnit && activeUnit.type !== 'worker' && onOpenBattle && (() => {
              const opponents = findBattleOpponents(state, activeUnit.id);
              if (opponents.length === 0) return null;
              return (
                <>
                  <div style={{ fontSize: 11.5, color: '#f5a599' }}>
                    鄰接敵軍，可開戰（進入 15×11 戰術戰場）：
                  </div>
                  {opponents.map((enemy) => {
                    const kind = getBattleKindForTarget(state, enemy);
                    return (
                      <button
                        key={enemy.id}
                        type="button"
                        className="btn btn-sm btn-primary"
                        style={{ width: '100%' }}
                        onClick={() => onOpenBattle(activeUnit.id, enemy.id)}
                      >
                        <Swords size={13} /> 開戰：{enemy.name}（
                        {state.factions[enemy.factionId]?.name}，
                        {kind === 'siege' ? '攻城戰' : '野戰'}）
                      </button>
                    );
                  })}
                </>
              );
            })()}

            {activeUnit.armyCorps && (
              <div
                style={{
                  padding: '8px 10px',
                  borderRadius: 8,
                  border: '1px solid rgba(240,192,103,0.45)',
                  background: 'rgba(240,192,103,0.08)',
                  fontSize: 12,
                  lineHeight: 1.65,
                  marginBottom: 8,
                }}
              >
                <strong style={{ color: '#ffe08a' }}>
                  一軍六部編制（CP {activeUnit.armyCorps.cpMax} / +{activeUnit.armyCorps.cpRegen}）
                </strong>
                {activeUnit.isSeaTransporting && (
                  <div style={{ color: '#9ee8ff' }}>⚓ 運兵船渡海狀態（海戰攻防降低）</div>
                )}
                <div>
                  軍師：
                  {activeUnit.armyCorps.strategistId
                    ? state.generals[activeUnit.armyCorps.strategistId]?.name ?? '未知'
                    : '未配置'}
                </div>
                {activeUnit.armyCorps.divisions.map((d) => (
                  <div key={`${d.slot}_${d.generalId}`} style={{ color: '#e8d8ba' }}>
                    {d.slot === 'commander'
                      ? '👑主帥'
                      : d.slot === 'vanguard'
                        ? '⚔前部'
                        : d.slot === 'left'
                          ? '⚔左翼'
                          : d.slot === 'right'
                            ? '⚔右翼'
                            : '🏹後部'}{' '}
                    {state.generals[d.generalId]?.name ?? d.generalId} ·{' '}
                    {UNIT_COSTS[d.unitType]?.label} {d.soldiers.toLocaleString()}人
                  </div>
                ))}
                {activeUnit.armyCorps.synergies.length > 0 && (
                  <div style={{ color: '#ffd975', marginTop: 3 }}>
                    羈絆：
                    {activeUnit.armyCorps.synergies
                      .map((s) => `${s.label}+${s.bonusPct}%`)
                      .join('・')}
                  </div>
                )}
                {(() => {
                  const totalWounded = activeUnit.armyCorps.divisions.reduce(
                    (s, d) => s + (d.wounded ?? 0),
                    0
                  );
                  if (totalWounded <= 0) return null;
                  return (
                    <div style={{ color: '#e6b27e', marginTop: 3 }}>
                      傷兵 {totalWounded.toLocaleString()} 人（鄰近己城休整每半月康復 25%–40%）
                    </div>
                  );
                })()}
              </div>
            )}

            {activeUnit.lockedEngagementId && (
              <div style={{ fontSize: 11, color: '#ffad99', fontWeight: 700, marginTop: 4 }}>
                ⚔ 對峙交戰中（須繼續決戰或撤退方可脫離）
              </div>
            )}
            {activeUnit.shakenUntilTurn && state.turn < activeUnit.shakenUntilTurn && (
              <div style={{ fontSize: 11, color: '#ffd27d', fontWeight: 700, marginTop: 2 }}>
                ⚠ 重創混亂中（至第 {activeUnit.shakenUntilTurn} 回合恢復）
              </div>
            )}

            {isPlayerUnit && onEnterFriendlyCity && (() => {
              const unitTile = state.tiles[`${activeUnit.col},${activeUnit.row}`];
              const friendlyCity = unitTile?.cityId ? state.cities[unitTile.cityId] : undefined;
              if (!friendlyCity || friendlyCity.factionId !== state.playerFactionId) return null;
              return (
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  style={{ width: '100%' }}
                  onClick={() => onEnterFriendlyCity(activeUnit.id, friendlyCity.id)}
                >
                  進城（解散部隊・武將入「{friendlyCity.name}」）
                </button>
              );
            })()}

            {onDisbandUnit && (
              <button
                type="button"
                className="btn btn-sm"
                style={{
                  width: '100%',
                  borderColor:
                    confirmDisbandUnitId === activeUnit.id ? '#e48f82' : undefined,
                  color: confirmDisbandUnitId === activeUnit.id ? '#f5a599' : undefined,
                }}
                onClick={() => {
                  if (confirmDisbandUnitId === activeUnit.id) {
                    setConfirmDisbandUnitId(null);
                    onDisbandUnit(activeUnit.id);
                  } else {
                    setConfirmDisbandUnitId(activeUnit.id);
                  }
                }}
              >
                <Trash2 size={13} />
                {confirmDisbandUnitId === activeUnit.id
                  ? '確認解散？帶隊武將將返回最近的我方都市'
                  : '解散部隊'}
              </button>
            )}

            {activeUnit.type === 'worker' && (() => {
              const isPlanningThis = roadPlanDraft?.unitId === activeUnit.id;
              const activePlan = activeUnit.roadPlan;
              const remainingCount = activePlan
                ? activePlan.path
                    .slice(activePlan.nextIndex)
                    .filter((p) => {
                      const t = state.tiles[`${p.col},${p.row}`];
                      return t && !t.hasRoad && !t.cityId;
                    }).length
                : 0;
              // 修路費率取自工作隊帶隊武將：具「開拓」者自動享 15% 減免與加速（督造制已移除）
              const roadLeader = activeUnit.generalId
                ? state.generals[activeUnit.generalId]
                : null;
              const roadLeaderHasPioneer = Boolean(roadLeader?.traits.includes('開拓'));

              return (
              <>
                {activePlan && !isPlanningThis && (
                  <div className="road-plan-active-box">
                    <div>
                      <div style={{ fontWeight: 700, color: '#ffd86b' }}>
                        自動鋪路工程進行中
                      </div>
                      <div>
                        剩餘 <strong>{remainingCount}</strong> 格待鋪設
                        {roadLeader
                          ? ` · 帶隊：${roadLeader.name}${roadLeaderHasPioneer ? '（開拓：費用 -15%・加速）' : '（固定費率）'}`
                          : ' · 無帶隊武將（固定費率）'}
                      </div>
                    </div>
                    {onAbortActiveRoadPlan && (
                      <button
                        type="button"
                        className="btn btn-sm btn-xs"
                        onClick={() => onAbortActiveRoadPlan(activeUnit.id)}
                      >
                        中止工程
                      </button>
                    )}
                  </div>
                )}

                {!isPlanningThis ? (
                  onStartRoadPlan && (
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      style={{ width: '100%' }}
                      onClick={() => onStartRoadPlan(activeUnit.id)}
                    >
                      <Route size={14} />
                      規劃鋪設街道（連續自動鋪路）
                    </button>
                  )
                ) : (
                  <div className="road-plan-box">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <strong style={{ fontSize: 12.5, color: '#ffe375' }}>
                        <Route size={13} style={{ verticalAlign: '-2px', marginRight: 4 }} />
                        街道連續鋪設規劃（天道式）
                      </strong>
                    </div>
                    <div style={{ fontSize: 11, color: '#e8d7b5', lineHeight: 1.45 }}>
                      依序點擊地圖加入途徑點（可自由轉彎），最後一點為終點。確認後將跨季自動鋪路。
                      費用固定每格 金50／糧15；帶隊武將具「開拓」特技時自動享 15% 減免與加速，無需另派督造。
                    </div>

                    <div style={{ fontSize: 11, color: '#ffe89c' }}>
                      帶隊武將：{roadLeader ? `「${roadLeader.name}」${roadLeaderHasPioneer ? '具「開拓」，本次鋪設享費用 -15% 與加速' : '無「開拓」特技，本次鋪設採固定費率'}` : '無（固定費率）'}
                    </div>

                    <div className="kv-grid">
                      <div className="kv-item">
                        <span>路徑點 / 新鋪格</span>
                        <strong>
                          {roadPlanDraft?.waypoints.length ?? 0} 點 / {roadPlanPreview?.newRoadCount ?? 0} 格
                        </strong>
                      </div>
                      <div className="kv-item">
                        <span>預估工期</span>
                        <strong>
                          {roadPlanPreview?.valid && roadPlanPreview.newRoadCount > 0
                            ? `約 ${roadPlanPreview.estimatedTurns} 季`
                            : '—'}
                        </strong>
                      </div>
                    </div>

                    {roadPlanPreview?.valid && roadPlanPreview.newRoadCount > 0 ? (
                      <div style={{ fontSize: 11.5, color: '#ffe89c' }}>
                        預估總費：金 <strong>{roadPlanPreview.goldCost}</strong>（{roadPlanPreview.goldPerHex}/格） · 糧 <strong>{roadPlanPreview.foodCost}</strong>（{roadPlanPreview.foodPerHex}/格）
                      </div>
                    ) : (
                      <div style={{ fontSize: 11, color: '#f5a599' }}>
                        {roadPlanDraft && roadPlanDraft.waypoints.length === 0
                          ? '請直接左鍵點擊 3D 地圖選擇第一個途徑點或終點。'
                          : roadPlanPreview?.error ?? '所選路徑皆已鋪有街道，無需重複鋪設。'}
                      </div>
                    )}

                    <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="btn btn-sm"
                        style={{ flex: 1 }}
                        disabled={!roadPlanDraft || roadPlanDraft.waypoints.length === 0}
                        onClick={() => onUndoRoadWaypoint?.()}
                      >
                        撤銷一點
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        style={{ flex: 1 }}
                        disabled={!roadPlanDraft || roadPlanDraft.waypoints.length === 0}
                        onClick={() => onResetRoadWaypoints?.()}
                      >
                        重設起點
                      </button>
                    </div>
                    <div style={{ display: 'flex', gap: 5 }}>
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        style={{ flex: 1.5 }}
                        disabled={!roadPlanPreview?.valid || (roadPlanPreview?.newRoadCount ?? 0) === 0}
                        onClick={() => onConfirmRoadPlan?.()}
                      >
                        決定・開始自動鋪設
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        style={{ flex: 0.9 }}
                        onClick={() => onCancelRoadPlanDraft?.()}
                      >
                        取消規劃
                      </button>
                    </div>
                  </div>
                )}

                {onDemolishImprovement && (() => {
                  const unitTile = state.tiles[`${activeUnit.col},${activeUnit.row}`];
                  if (!unitTile || unitTile.improvement === 'none' || unitTile.cityId) return null;
                  const label = IMPROVEMENT_LABELS[unitTile.improvement];
                  const check = canDemolishImprovement(state, activeUnit.id);
                  const confirming = confirmDemolishId === activeUnit.id;
                  return (
                    <div
                      style={{
                        fontSize: 11.5,
                        color: '#e8d7b5',
                        lineHeight: 1.5,
                        marginBottom: 6,
                        padding: '6px 8px',
                        border: '1px solid rgba(199,154,75,0.35)',
                        borderRadius: 6,
                      }}
                    >
                      <div>
                        此格已有<strong style={{ color: '#ffe375' }}>{label}</strong>
                        （一格一種，須先拆除才能改建；拆除不扣金／糧，扣 AP 1
                        {unitTile.improvement === 'caravanserai' ? '，道路會保留' : ''}）。
                      </div>
                      <button
                        type="button"
                        className="btn btn-sm"
                        style={{
                          width: '100%',
                          marginTop: 5,
                          borderColor: confirming ? '#e48f82' : undefined,
                          color: confirming ? '#f5a599' : undefined,
                        }}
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
                        <Trash2 size={13} />
                        {confirming
                          ? `確認拆除${label}？`
                          : `拆除設施（${label}）`}
                      </button>
                      {!check.allowed && check.reason && (
                        <div style={{ color: '#f5a599', marginTop: 4 }}>{check.reason}</div>
                      )}
                    </div>
                  );
                })()}

                <div
                  style={{
                    fontSize: 11,
                    color: '#d8c5a3',
                    background: 'rgba(201,166,75,0.1)',
                    border: '1px solid rgba(201,166,75,0.28)',
                    borderRadius: 6,
                    padding: '6px 8px',
                    marginBottom: 6,
                    lineHeight: 1.45,
                  }}
                >
                  工作隊專司鋪設／拆除街道（連通野外特產）與建立新城市；農田、牧場、市場、學堂等腹地設施請於都市「都市」選單指派武將興建。
                </div>
                <input
                  type="text"
                  className="input-field"
                  placeholder="築造新都市名稱（留空自動命名）"
                  value={newCityName}
                  onChange={(e) => setNewCityName(e.target.value)}
                />
                <div className="action-grid">
                  {(['road', 'demolish_road', 'new_city'] as BuildActionType[]).map((actionKey) => {
                    const def = BUILD_ACTIONS[actionKey];
                    const check = canPerformBuildAction(state, activeUnit.id, actionKey);
                    return (
                      <button
                        key={actionKey}
                        type="button"
                        className="build-btn"
                        disabled={!check.allowed}
                        title={def.summary}
                        onClick={() => {
                          onBuildAction(
                            activeUnit.id,
                            actionKey,
                            actionKey === 'new_city' ? newCityName : undefined
                          );
                          if (actionKey === 'new_city') setNewCityName('');
                        }}
                      >
                        <span className="build-btn-title">{def.label}</span>
                        <span className="build-btn-cost">
                          金{def.goldCost} · 糧{def.foodCost} · AP{def.apCost}
                        </span>
                        {!check.allowed && check.reason && (
                          <span className="build-btn-reason">{check.reason}</span>
                        )}
                      </button>
                    );
                  })}
                </div>
                {onIssueWorkerShips &&
                  activeUnit.factionId === state.playerFactionId &&
                  (() => {
                    if (activeUnit.canCrossOcean) {
                      return (
                        <div style={{ fontSize: 11.5, color: '#a8d5ff', marginTop: 6, lineHeight: 1.5 }}>
                          已配發運兵船，可渡海（7–9 月颱風季航行有葬身大海的風險）。
                        </div>
                      );
                    }
                    const unitTile = state.tiles[`${activeUnit.col},${activeUnit.row}`];
                    const city = unitTile?.cityId ? state.cities[unitTile.cityId] : undefined;
                    const isPort = city ? isPortOrRiverCity(state, city.id) : false;
                    const ships = city ? ensureCityWarehouse(city).warships : 0;
                    const reason = !city
                      ? '須位於都市格上才能配發運兵船'
                      : !isPort
                        ? '僅限港口都市配發運兵船渡海'
                        : ships < 1
                          ? '港口倉庫戰艦不足（需 1 艘）'
                          : undefined;
                    return (
                      <button
                        type="button"
                        className="build-btn"
                        style={{ width: '100%', marginTop: 6 }}
                        disabled={Boolean(reason)}
                        title="在港口都市配發運兵船 1 艘，工作隊即可渡海、前往島上築造新都市；船隻於配發時即耗用。"
                        onClick={() => onIssueWorkerShips(activeUnit.id)}
                      >
                        <span className="build-btn-title">配發運兵船（渡海）</span>
                        <span className="build-btn-cost">戰艦 1 艘</span>
                        {reason && <span className="build-btn-reason">{reason}</span>}
                      </button>
                    );
                  })()}
              </>
              );
            })()}
          </>
        )}
      </div>
    );
  };

  const renderCityCard = () => {
    if (!tileCity) return null;
    const isPlayerCity = tileCity.factionId === state.playerFactionId;
    const cityPreview = calculateCityPreview(state, tileCity.id);
    const upgradeReq = getCityUpgradeRequirement(tileCity);
    const cityGenerals = Object.values(state.generals).filter(
      (g) => g.cityId === tileCity.id && g.status === 'active' && g.factionId === tileCity.factionId
    );
    const idleCityGeneralCount = cityGenerals.filter((g) => !isGeneralBusy(state, g.id)).length;
    const wanderingHere = Object.values(state.generals).filter(
      (g) => g.cityId === tileCity.id && g.status === 'wandering'
    );
    const citySpec = SPECIALTIES[tileCity.specialtyId] ?? SPECIALTIES.frontier_goods;

    return (
      <div className="panel-card">
        <div className="city-banner-box">
          <img
            src={CITY_BANNERS[tileCity.culture]}
            alt={tileCity.name}
            onError={(e) => {
              // 3D 文化貼圖載入失敗時回退到舊佔位橫幅，仍看得到城市圖而非空白
              const el = e.currentTarget as HTMLImageElement;
              const fallback = CULTURE_BANNER_FALLBACK[tileCity.culture];
              if (el.src !== fallback && !el.src.endsWith(fallback)) el.src = fallback;
              else el.style.display = 'none';
            }}
          />
          <div className="city-banner-overlay">
            <div>
              <div style={{ fontSize: 11, color: '#f0d8a8' }}>
                {CULTURES[tileCity.culture].shortName}文化 · {CULTURES[tileCity.culture].architectureStyle}
              </div>
              <strong style={{ fontFamily: 'var(--font-serif)', fontSize: 17, color: '#fff8e8' }}>
                {tileCity.name}（Lv.{tileCity.scale}）
              </strong>
            </div>
            <span className="culture-pill" style={{ background: 'rgba(18,14,10,0.82)' }}>
              {state.factions[tileCity.factionId]?.name}
            </span>
          </div>
        </div>

        <div className="specialty-banner">
          <CommodityIcon specialtyId={citySpec.id} size={20} />
          <span>
            特產：<strong>{citySpec.name}</strong> · 行情{' '}
            {(state.market?.priceMultipliers[citySpec.id] ?? 1).toFixed(2)}x
            {citySpec.peakSeason ? ` (${SEASON_LABELS[citySpec.peakSeason]}旺)` : ''}
          </span>
        </div>

        <div className="kv-grid">
          <div className="kv-item">
            <span>人口 / 民忠</span>
            <strong>
              {tileCity.population.toLocaleString()} / {tileCity.loyalty}
            </strong>
          </div>
          <div className="kv-item">
            <span>每季歲入</span>
            <strong>
              <span style={{ color: '#f3cb6c' }}>金+{cityPreview.goldIncome}</span>{' '}
              <span style={{ color: '#9cd177' }}>糧+{cityPreview.foodIncome}</span>
            </strong>
          </div>
          <div className="kv-item" style={{ gridColumn: '1 / -1' }}>
            <span>駐城武將</span>
            <strong>
              {cityGenerals.length} 人（閒置 {idleCityGeneralCount} 人）
            </strong>
          </div>
        </div>

        {isPlayerCity && (
          <div className="sub-tabs sub-tabs-4">
            <button
              type="button"
              className={`sub-tab ${cityTab === 'domestic' ? 'active' : ''}`}
              onClick={() => setCityTab('domestic')}
            >
              內政
            </button>
            <button
              type="button"
              className={`sub-tab ${cityTab === 'personnel' ? 'active' : ''}`}
              onClick={() => setCityTab('personnel')}
            >
              人事
            </button>
            <button
              type="button"
              className={`sub-tab ${cityTab === 'recruit' ? 'active' : ''}`}
              onClick={() => setCityTab('recruit')}
            >
              編組
            </button>
            <button
              type="button"
              className={`sub-tab ${cityTab === 'trade' ? 'active' : ''}`}
              onClick={() => setCityTab('trade')}
            >
              商隊
            </button>
          </div>
        )}

        {(!isPlayerCity || cityTab === 'domestic') && (
          <>
            <div className="kv-grid">
              <div className="kv-item">
                <span>城防值</span>
                <strong>{tileCity.defense} / 100</strong>
              </div>
              <div className="kv-item">
                <span>駐城武將</span>
                <strong>
                  {cityGenerals.length} 位（閒置 {idleCityGeneralCount}）
                </strong>
              </div>
            </div>

            <div style={{ fontSize: 11.5, color: '#bba98b', lineHeight: 1.5 }}>
              周邊：農 {cityPreview.nearbyFarms} · 牧 {cityPreview.nearbyPastures} · 村{' '}
              {cityPreview.nearbyVillages} · 市 {cityPreview.nearbyMarkets} · 學{' '}
              {cityPreview.nearbyAcademies}
              {cityPreview.nearbySpecialCount > 0 && ` · 奇觀 ${cityPreview.nearbySpecialCount}`}
              <br />
              商路：
              {cityPreview.roadConnected
                ? `聯通 ${cityPreview.connectedCityCount} 城（+${cityPreview.roadBonus}）`
                : '尚未聯通其他都市'}
              {cityPreview.roadConnectedSpecialties && cityPreview.roadConnectedSpecialties.length > 0 && (
                <>
                  <br />
                  道路特產：
                  <span style={{ color: '#f3d485' }}>
                    {cityPreview.roadConnectedSpecialties
                      .map((sid) => SPECIALTIES[sid]?.name ?? sid)
                      .join('、')}
                    （金 +{cityPreview.roadSpecialtyBonusGold ?? 0}）
                  </span>
                </>
              )}
            </div>

            {/* 都市金 40 拆除：直接拆腹地內最近的一座該類設施，不需派工作隊；免費拆除仍走工作隊（扣 AP 1）。 */}
            {isPlayerCity && onDemolishCityImprovement && (() => {
              const options = getDemolishableImprovements(cityPreview);
              if (options.length === 0) return null;
              const playerGold = state.factions[tileCity.factionId]?.gold ?? 0;
              const cannotAfford = playerGold < DEMOLISH_CITY_IMPROVEMENT_GOLD_COST;
              return (
                <div
                  style={{
                    fontSize: 11.5,
                    color: '#d8c298',
                    background: 'rgba(201,166,75,0.08)',
                    border: '1px solid rgba(201,166,75,0.25)',
                    borderRadius: 7,
                    padding: '6px 8px',
                    marginTop: 6,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 4,
                  }}
                >
                  <div style={{ fontSize: 11, color: '#bba98b' }}>
                    拆除設施（金 {DEMOLISH_CITY_IMPROVEMENT_GOLD_COST}／座 · 直接拆最近的一座，不需派工作隊）
                  </div>
                  {options.map((opt) => {
                    const key = `${tileCity.id}:${opt.type}`;
                    const confirming = confirmCityDemolishKey === key;
                    return (
                      <div key={opt.type} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                        <span>
                          {opt.label} × {opt.count}
                        </span>
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled={cannotAfford}
                          title={
                            cannotAfford
                              ? `資金不足（拆除設施需金 ${DEMOLISH_CITY_IMPROVEMENT_GOLD_COST}，現有金 ${playerGold}）`
                              : `拆除最近的一座${opt.label}（金 ${DEMOLISH_CITY_IMPROVEMENT_GOLD_COST}）`
                          }
                          onClick={() => {
                            if (confirming) {
                              setConfirmCityDemolishKey(null);
                              onDemolishCityImprovement(tileCity.id, opt.type);
                            } else {
                              setConfirmCityDemolishKey(key);
                            }
                          }}
                        >
                          {confirming
                            ? `確認拆除${opt.label}？（金 ${DEMOLISH_CITY_IMPROVEMENT_GOLD_COST}）`
                            : `拆除（金 ${DEMOLISH_CITY_IMPROVEMENT_GOLD_COST}）`}
                        </button>
                      </div>
                    );
                  })}
                  {cannotAfford && (
                    <div style={{ fontSize: 11, color: '#f5a599' }}>
                      資金不足：拆除設施需金 {DEMOLISH_CITY_IMPROVEMENT_GOLD_COST}，現有金 {playerGold}。
                    </div>
                  )}
                </div>
              );
            })()}

            {(tileCity.constructionJob || tileCity.researchJob) && (
              <div
                style={{
                  fontSize: 11.5,
                  color: '#ffe192',
                  background: 'rgba(201,166,75,0.12)',
                  border: '1px solid rgba(201,166,75,0.35)',
                  borderRadius: 7,
                  padding: '6px 8px',
                  marginTop: 6,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 4,
                }}
              >
                {tileCity.constructionJob && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span>
                      督建：{getCityConstructionLabel(tileCity.constructionJob.target)}（剩 {tileCity.constructionJob.remainingTurns} 回合）
                    </span>
                    {isPlayerCity && onCancelCityConstruction && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        style={{ padding: '1px 6px', fontSize: 10 }}
                        onClick={() => onCancelCityConstruction(tileCity.id)}
                      >
                        中止
                      </button>
                    )}
                  </div>
                )}
                {tileCity.researchJob && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span>
                      研鑽：剩 {tileCity.researchJob.remainingTurns} 回合（+{tileCity.researchJob.expectedCp}CP）
                    </span>
                    {isPlayerCity && onCancelCityResearch && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        style={{ padding: '1px 6px', fontSize: 10 }}
                        onClick={() => onCancelCityResearch(tileCity.id)}
                      >
                        中止
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Phase 3C-2 內應開門：該城被買通有效期內，標示剩餘季數與下次攻城城門 HP。 */}
            {tileCity.sabotagedUntilTurn !== undefined &&
              state.turn < tileCity.sabotagedUntilTurn && (
                <div
                  style={{
                    fontSize: 12,
                    color: '#f5a599',
                    lineHeight: 1.6,
                    marginTop: 6,
                  }}
                >
                  ⚠ 內應已買通（剩 {tileCity.sabotagedUntilTurn - state.turn}{' '}
                  季）：下一次攻城戰城門初始 HP 由 300 降為 200。
                </div>
              )}

            {isPlayerCity && onOpenFactionCulture && (
              <button
                type="button"
                className="btn btn-sm"
                style={{ width: '100%', marginTop: 6 }}
                onClick={onOpenFactionCulture}
              >
                <Sparkles size={13} color="#ffe078" />
                開啟勢力文化典章（{state.factions[tileCity.factionId]?.culturePoints ?? 0} 文化點）
              </button>
            )}

            {cityGenerals.length > 0 && (
              <div className="inspector-generals-box">
                <div style={{ fontSize: 11, color: '#bba98b', marginBottom: 4 }}>
                  駐城武將（{cityGenerals.length} 位）
                </div>
                <div className="inspector-general-list">
                  {cityGenerals.slice(0, 6).map((g) => {
                    const duty = getGeneralDuty(state, g.id);
                    const dutyClass =
                      duty === 'governor' ? 'role-gov'
                      : duty === 'advisor' ? 'role-adv'
                      : duty === 'leader' ? 'role-leader'
                      : 'role-idle';
                    return (
                    <div key={g.id} className="inspector-gen-chip" title={`${g.title} · 統${g.leadership}/武${g.combat}/智${g.intellect}/政${g.politics}`}>
                      <img
                        src={g.portraitUrl || RULER_PORTRAITS[tileCity.factionId]}
                        alt={g.name}
                        onError={(e) => {
                          (e.currentTarget as HTMLImageElement).src = assetUrl('/assets/portraits/custom/custom_01.svg');
                        }}
                      />
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 11.5, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {g.isRuler ? '👑' : ''}{g.name}
                          <span className={`role-badge ${dutyClass}`}>{GENERAL_DUTY_LABELS[duty]}</span>
                        </div>
                        <div style={{ fontSize: 10, color: '#bba98b' }}>
                          {state.year - g.birthYear}歲 · 統{g.leadership} 武{g.combat}
                        </div>
                      </div>
                    </div>
                    );
                  })}
                </div>
                {cityGenerals.length > 6 && (
                  <div style={{ fontSize: 10.5, color: '#9c8a6e', marginTop: 3 }}>
                    ...另有 {cityGenerals.length - 6} 位（可於上方「武將名鑑」查看全部）
                  </div>
                )}
              </div>
            )}

            {isPlayerCity && wanderingHere.length > 0 && (
              <div className="inspector-generals-box" style={{ borderColor: 'rgba(240,192,103,0.45)' }}>
                <div style={{ fontSize: 11, color: '#f0c067', marginBottom: 4 }}>
                  境內在野名將（{wanderingHere.length} 位 · 可登庸）
                </div>
                <div className="inspector-general-list">
                  {wanderingHere.slice(0, 4).map((g) => (
                    <div key={g.id} className="inspector-gen-chip" style={{ justifyContent: 'space-between' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                        <img
                          src={g.portraitUrl}
                          alt={g.name}
                          onError={(e) => {
                            (e.currentTarget as HTMLImageElement).src = assetUrl('/assets/portraits/custom/custom_01.svg');
                          }}
                        />
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: 11.5, fontWeight: 700 }}>{g.name}</div>
                          <div style={{ fontSize: 10, color: '#bba98b' }}>統{g.leadership} 武{g.combat} 智{g.intellect}</div>
                        </div>
                      </div>
                      {onRecruitWandering && (
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          style={{ padding: '2px 6px', fontSize: 10 }}
                          onClick={() => onRecruitWandering(g.id)}
                        >
                          登庸{WANDERING_RECRUIT_COST}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {isPlayerCity && onOpenBanquet && (() => {
              const banquetCheck = canStartCityBanquet(state, tileCity.id);
              return (
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{ width: '100%', marginTop: 4 }}
                  disabled={!banquetCheck.allowed && !banquetCheck.rulerCityId}
                  title={banquetCheck.allowed ? '邀請最多 8 位將軍／妃子舉辦文化宴會' : banquetCheck.reason}
                  onClick={() => {
                    if (banquetCheck.allowed) {
                      onOpenBanquet(tileCity.id);
                    } else if (banquetCheck.rulerCityId) {
                      const rc = state.cities[banquetCheck.rulerCityId];
                      if (rc) onFocusHex(rc.col, rc.row);
                    }
                  }}
                >
                  <Sparkles size={13} color="#ff9bb3" />
                  {banquetCheck.allowed
                    ? '宴會（將軍100金／妃子500金・最多8人）'
                    : banquetCheck.rulerCityId
                      ? `前往君主所在城舉辦宴會`
                      : '本回合已舉辦過宴會'}
                </button>
              );
            })()}

            {isPlayerCity && onOpenTalentDiscovery && (
              <button
                type="button"
                className="btn btn-sm"
                style={{ width: '100%' }}
                disabled={state.lastTalentDiscoveryYear >= state.year}
                onClick={() => onOpenTalentDiscovery(tileCity.id)}
              >
                <Sparkles size={13} color="#f0c067" />
                {state.lastTalentDiscoveryYear < state.year
                  ? '年度舉賢・發掘新武將（金 150）'
                  : '本年度已舉賢（明年春季重置）'}
              </button>
            )}

            {isPlayerCity && (onToggleCityDelegation || onToggleNationDelegation) && (
              <div className="city-delegation-box">
                {state.nationDelegated ? (
                  <>
                    <div className="city-delegation-status">
                      🤖 目前為「全國 AI 委任中」（全城與全軍皆由 AI 接管）
                    </div>
                    {onToggleNationDelegation && (
                      <button
                        type="button"
                        className="btn btn-sm btn-delegated-active"
                        style={{ width: '100%' }}
                        onClick={() => onToggleNationDelegation(false)}
                      >
                        解除全國委任（回歸手動）
                      </button>
                    )}
                  </>
                ) : tileCity.delegated ? (
                  <>
                    <div className="city-delegation-status">
                      🤖 此城由 AI 委任治理中（僅接管本城內政、周邊建設與商隊）
                    </div>
                    {onToggleCityDelegation && (
                      <button
                        type="button"
                        className="btn btn-sm btn-delegated-active"
                        style={{ width: '100%' }}
                        onClick={() => onToggleCityDelegation(tileCity.id, false)}
                      >
                        解除城市委任（回歸手動）
                      </button>
                    )}
                  </>
                ) : (
                  <>
                    {onToggleCityDelegation && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        style={{ width: '100%' }}
                        onClick={() => onToggleCityDelegation(tileCity.id, true)}
                      >
                        🤖 委任 AI 治理此城
                      </button>
                    )}
                    <div className="city-delegation-hint">
                      僅由 AI 接管本城內政／建設／商隊，不影響其他城市與部隊
                    </div>
                  </>
                )}
              </div>
            )}

            {isPlayerCity && (
              <>
                <div className="tax-group">
                  {(
                    [
                      ['low', '輕稅 (民忠+)'],
                      ['normal', '標準'],
                      ['high', '重稅 (金+)'],
                    ] as const
                  ).map(([rate, label]) => (
                    <button
                      key={rate}
                      type="button"
                      className={`tax-btn ${tileCity.taxRate === rate ? 'active' : ''}`}
                      onClick={() => onSetTaxRate(tileCity.id, rate)}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="action-grid">
                  {onOpenCityConstruction && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={Boolean(tileCity.constructionJob)}
                      onClick={() => onOpenCityConstruction(tileCity.id)}
                    >
                      <Hammer size={13} />
                      {tileCity.constructionJob ? '督建中…' : '修繕城防'}
                    </button>
                  )}
                  {onStartCityResearch && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={Boolean(tileCity.researchJob) || cityPreview.nearbyAcademies === 0}
                      title={cityPreview.nearbyAcademies === 0 ? '須先建學堂' : '產出勢力文化點'}
                      onClick={() => onStartCityResearch(tileCity.id)}
                    >
                      <Sparkles size={13} />
                      {tileCity.researchJob
                        ? '研鑽中…'
                        : cityPreview.nearbyAcademies === 0
                          ? '興學研鑽（需學堂）'
                          : '興學研鑽'}
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  disabled={!upgradeReq.canUpgrade}
                  onClick={() => onUpgradeCity(tileCity.id)}
                >
                  <ArrowUpCircle size={14} />
                  {tileCity.scale >= 5
                    ? '已達最大都市規模'
                    : upgradeReq.canUpgrade
                      ? `擴建為 Lv.${tileCity.scale + 1}（金 ${upgradeReq.goldCost}）`
                      : `擴建鎖定：${upgradeReq.reason}`}
                </button>

                <div className="action-grid" style={{ marginTop: 4 }}>
                  {onReliefCity && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => onReliefCity(tileCity.id)}
                      title={`消耗 金${RELIEF_GOLD_COST} / 糧${RELIEF_FOOD_COST}，民忠 +10`}
                    >
                      安撫賑濟 (忠+10)
                    </button>
                  )}
                  {onLevyCityEmergency && (
                    <>
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={Boolean(tileCity.emergencyLevyThisTurn)}
                        onClick={() => onLevyCityEmergency(tileCity.id, 'gold')}
                        title="特別稅：金 +280，民忠 -8（每季限 1 次）"
                      >
                        特別稅 (金+280)
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={Boolean(tileCity.emergencyLevyThisTurn)}
                        onClick={() => onLevyCityEmergency(tileCity.id, 'food')}
                        title="特別軍糧：糧 +400，民忠 -8（每季限 1 次）"
                      >
                        徵軍糧 (糧+400)
                      </button>
                    </>
                  )}
                </div>
              </>
            )}
          </>
        )}

        {isPlayerCity && cityTab === 'personnel' && (() => {
          const vaultTreasures = getFactionAvailableTreasures(state, state.playerFactionId).filter(
            (t) => !t.holderGeneralId
          );
          const otherCities = myCities.filter((c) => c.id !== tileCity.id);
          const sortedCityGenerals = [...cityGenerals].sort((a, b) =>
            genSort === 'loyalty' ? a.loyalty - b.loyalty : b[genSort] - a[genSort]
          );
          return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {onAppointGovernor && (() => {
                // 太守候選：現任太守（可保留）＋駐城閒置武將；忙碌武將（太守／軍師／帶隊）排除在外
                const gov = tileCity.governorGeneralId
                  ? state.generals[tileCity.governorGeneralId]
                  : undefined;
                const governorCandidates = [
                  ...(gov && gov.status === 'active' && gov.cityId === tileCity.id ? [gov] : []),
                  ...findIdleGeneralsAtCity(state, tileCity.id).filter((g) => g.id !== gov?.id),
                ];
                return (
                <div className="inspector-generals-box">
                  <div style={{ fontSize: 11, color: '#f0c067', marginBottom: 4 }}>
                    太守任命（依政治值提升歲入與民忠）
                  </div>
                  <div style={{ fontSize: 10.5, color: '#bba98b', marginBottom: 4, lineHeight: 1.45 }}>
                    僅列駐城閒置武將；已有職務在身者（太守／軍師／帶隊）不可再任命。
                  </div>
                  <select
                    className="input-field"
                    style={{ width: '100%' }}
                    value={tileCity.governorGeneralId ?? ''}
                    onChange={(e) => onAppointGovernor(tileCity.id, e.target.value || null)}
                  >
                    <option value="">（未任命太守）</option>
                    {governorCandidates.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}（政{g.politics} · 統{g.leadership}）{gov?.id === g.id ? ' · 現任太守' : ''}
                      </option>
                    ))}
                  </select>
                </div>
                );
              })()}

              <div className="inspector-generals-box">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4, flexWrap: 'wrap', gap: 4 }}>
                  <span style={{ fontSize: 11, color: '#bba98b' }}>
                    駐城武將（{cityGenerals.length} 位）· 寶物 {vaultTreasures.length} 件
                  </span>
                  <div style={{ display: 'flex', gap: 3, flexWrap: 'wrap' }}>
                    {([
                      ['loyalty', '忠誠↑'],
                      ['leadership', '統↓'],
                      ['combat', '武↓'],
                      ['intellect', '智↓'],
                      ['politics', '政↓'],
                    ] as const).map(([sk, label]) => (
                      <button
                        key={sk}
                        type="button"
                        className={`btn btn-sm btn-xs ${genSort === sk ? 'btn-primary' : ''}`}
                        onClick={() => setGenSort(sk)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="inspector-general-list" style={{ gap: 7 }}>
                  {sortedCityGenerals.map((g) => {
                    const duty = getGeneralDuty(state, g.id);
                    const dutyClass =
                      duty === 'governor' ? 'role-gov'
                      : duty === 'advisor' ? 'role-adv'
                      : duty === 'leader' ? 'role-leader'
                      : 'role-idle';
                    const pickedTr = selectedTreasureByGen[g.id] ?? vaultTreasures[0]?.id ?? '';
                    const pickedDest = selectedCityByGen[g.id] ?? otherCities[0]?.id ?? '';
                    return (
                      <div key={g.id} style={{ padding: '5px 6px', borderRadius: 6, background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(199,154,75,0.18)' }}>
                        <div className="inspector-gen-chip">
                          <img
                            src={g.portraitUrl || RULER_PORTRAITS[tileCity.factionId]}
                            alt={g.name}
                            onError={(e) => {
                              (e.currentTarget as HTMLImageElement).src = assetUrl('/assets/portraits/custom/custom_01.svg');
                            }}
                          />
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontSize: 12, fontWeight: 700 }}>
                              {g.isRuler ? '👑' : ''}{g.name}
                              <span className={`role-badge ${dutyClass}`}>{GENERAL_DUTY_LABELS[duty]}</span>
                            </div>
                            <div style={{ fontSize: 10, color: '#bba98b' }}>
                              忠{isLoyaltyExempt(g) ? '—' : g.loyalty} · 統{g.leadership} 武{g.combat} 智{g.intellect} 政{g.politics}
                            </div>
                          </div>
                          {/* Phase 3C 使用者追加決定：君主／一門忠誠固定 100，賞金按鈕隱藏。 */}
                          {onRewardGold && !isLoyaltyExempt(g) && (
                            <button
                              type="button"
                              className="btn btn-sm btn-xs"
                              onClick={() => onRewardGold(g.id)}
                            >
                              賞金{REWARD_GOLD_COST}
                            </button>
                          )}
                        </div>
                        {(vaultTreasures.length > 0 && onBestowTreasure) && (
                          <div className="personnel-inline-row" style={{ marginTop: 4 }}>
                            <select
                              className="input-field input-xs"
                              value={pickedTr}
                              onChange={(e) => setSelectedTreasureByGen((p) => ({ ...p, [g.id]: e.target.value }))}
                            >
                              {vaultTreasures.map((tr) => (
                                <option key={tr.id} value={tr.id}>
                                  [{tr.grade}]{tr.name} (+{tr.loyaltyBonus})
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              className="btn btn-sm btn-xs btn-primary"
                              onClick={() => pickedTr && onBestowTreasure(g.id, pickedTr)}
                            >
                              賜寶
                            </button>
                          </div>
                        )}
                        {(otherCities.length > 0 && onTransferGeneral) && (
                          <div className="personnel-inline-row" style={{ marginTop: 3 }}>
                            <select
                              className="input-field input-xs"
                              value={pickedDest}
                              onChange={(e) => setSelectedCityByGen((p) => ({ ...p, [g.id]: e.target.value }))}
                            >
                              {otherCities.map((c) => (
                                <option key={c.id} value={c.id}>調往：{c.name}</option>
                              ))}
                            </select>
                            <button
                              type="button"
                              className="btn btn-sm btn-xs"
                              disabled={isGeneralBusy(state, g.id)}
                              title={isGeneralBusy(state, g.id) ? `「${g.name}」已有職務在身（${GENERAL_DUTY_LABELS[duty]}），請先解除職務再調任` : undefined}
                              onClick={() => pickedDest && onTransferGeneral(g.id, pickedDest)}
                            >
                              調任
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {wanderingHere.length > 0 && (
                <div className="inspector-generals-box" style={{ borderColor: 'rgba(240,192,103,0.45)' }}>
                  <div style={{ fontSize: 11, color: '#f0c067', marginBottom: 4 }}>
                    境內在野名將（{wanderingHere.length} 位）
                  </div>
                  <div style={{ fontSize: 10.5, color: '#bba98b', marginBottom: 4, lineHeight: 1.45 }}>
                    在野武將每季可能流動到其他都市（25% 留在原城），想登庸要趁早；但本季剛尋訪到的人當季不會流動，下一季才恢復流動。流動紀錄見下方編年史。
                  </div>
                  <div className="inspector-general-list">
                    {wanderingHere.map((g) => (
                      <div key={g.id} className="inspector-gen-chip" style={{ justifyContent: 'space-between' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                          <img src={g.portraitUrl} alt={g.name} />
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: 11.5, fontWeight: 700 }}>{g.name}</div>
                            <div style={{ fontSize: 10, color: '#bba98b' }}>統{g.leadership} 武{g.combat} 智{g.intellect}</div>
                          </div>
                        </div>
                        {onRecruitWandering && (
                          <button
                            type="button"
                            className="btn btn-sm btn-primary btn-xs"
                            onClick={() => onRecruitWandering(g.id)}
                          >
                            登庸{WANDERING_RECRUIT_COST}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {onSearchGenerals && searchBreakdown && (() => {
                const playerGold = state.factions[state.playerFactionId]?.gold ?? 0;
                const alreadySearched = Boolean(tileCity.searchedThisTurn);
                const cannotAfford = playerGold < SEARCH_GENERAL_COST;
                const noPool = searchableCount === 0;
                const noExecutor = searchCandidates.length === 0;
                const disabledReason = alreadySearched
                  ? '本季已尋訪'
                  : noPool
                    ? '目前已無可尋訪的隱藏人才'
                    : noExecutor
                      ? '此城無可指派的駐城武將，無法尋訪'
                      : cannotAfford
                        ? `資金不足（需 金${SEARCH_GENERAL_COST}）`
                        : '';
                const executor = searchCandidates.find(
                  (c) => c.general.id === effectiveSearchExecutorId
                );
                return (
                  <div className="inspector-generals-box">
                    <div style={{ fontSize: 11, color: '#f0c067', marginBottom: 4 }}>
                      <Compass size={12} style={{ verticalAlign: '-1px', marginRight: 4 }} />
                      尋訪武將（費用 金{SEARCH_GENERAL_COST} · 每城每季限 1 次）
                    </div>
                    <div style={{ fontSize: 10.5, color: '#bba98b', lineHeight: 1.45, marginBottom: 4 }}>
                      尋訪可發掘尚未登場的隱藏人才；找到後他會變成在野武將、駐於{tileCity.name}，再用登庸請他入仕。
                      目前可尋訪的隱藏人才共 {searchableCount} 位。
                    </div>
                    <label style={{ fontSize: 11, color: '#d8c298', display: 'flex', flexDirection: 'column', gap: 3 }}>
                      <span>執行武將（預設駐城智謀最高者）</span>
                      <select
                        className="input-field"
                        value={effectiveSearchExecutorId}
                        onChange={(e) => setSearchExecutorId(e.target.value)}
                        disabled={searchCandidates.length === 0}
                      >
                        {searchCandidates.map(({ general, intellect }) => (
                          <option key={general.id} value={general.id}>
                            {general.name}（智{intellect}）
                            {general.isRuler ? ' · 君主' : ''}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div style={{ fontSize: 11, color: '#d7c3a0', lineHeight: 1.55, marginTop: 4 }}>
                      預估成功率：<strong style={{ color: '#ffe375' }}>{searchBreakdown.total}%</strong>
                      <br />
                      基準 {searchBreakdown.base}% ＋ 智謀
                      {executor ? ` ${executor.intellect}（+${searchBreakdown.intellectBonus}%）` : ' 未指派（+0%）'}
                      ＋ 學堂 {searchBreakdown.academyBonus > 0 ? `+${searchBreakdown.academyBonus}%` : '無（+0%）'}
                      ＋ 君主駐紮 {searchBreakdown.rulerBonus > 0 ? `+${searchBreakdown.rulerBonus}%` : '無（+0%）'}
                      （上限 70%）
                    </div>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      style={{ width: '100%', marginTop: 6 }}
                      disabled={Boolean(disabledReason)}
                      onClick={() => {
                        const res = onSearchGenerals(
                          tileCity.id,
                          effectiveSearchExecutorId
                        );
                        if (!res) return;
                        if (!res.ok) return;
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
                      <Compass size={13} />
                      {disabledReason || `執行尋訪（金${SEARCH_GENERAL_COST}）`}
                    </button>
                    {searchResult && (
                      <div
                        style={{
                          marginTop: 6,
                          padding: '6px 8px',
                          borderRadius: 6,
                          background: searchResult.found
                            ? 'rgba(142,240,184,0.08)'
                            : 'rgba(255,255,255,0.03)',
                          border: searchResult.found
                            ? '1px solid rgba(142,240,184,0.4)'
                            : '1px solid rgba(199,154,75,0.18)',
                          fontSize: 11.5,
                          lineHeight: 1.5,
                        }}
                      >
                        {searchResult.found ? (
                          <>
                            <div style={{ color: '#8ef0b8', fontWeight: 700 }}>
                              尋訪有獲！尋得「{searchResult.name}」（{searchResult.title}），
                              現為在野武將、駐於{tileCity.name}。
                            </div>
                            <div style={{ color: '#bba98b' }}>
                              成功率 {searchResult.chance}% · 登庸另需 金{WANDERING_RECRUIT_COST}。
                            </div>
                            {onOpenRosterWandering && (
                              <button
                                type="button"
                                className="btn btn-sm btn-primary"
                                style={{ marginTop: 5, width: '100%' }}
                                onClick={() => onOpenRosterWandering(searchResult.name)}
                              >
                                前往登庸（開啟武將名鑑・在野）
                              </button>
                            )}
                          </>
                        ) : (
                          <div style={{ color: '#d7c3a0' }}>
                            一無所獲（成功率 {searchResult.chance}%）。本季此城已無法再次尋訪。
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()}

              {onOpenTalentDiscovery && (
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{ width: '100%' }}
                  disabled={state.lastTalentDiscoveryYear >= state.year}
                  onClick={() => onOpenTalentDiscovery(tileCity.id)}
                >
                  <Sparkles size={13} color="#f0c067" />
                  {state.lastTalentDiscoveryYear < state.year
                    ? '年度舉賢・發掘新武將（金 150）'
                    : '本年度已舉賢（明年春季重置）'}
                </button>
              )}
            </div>
          );
        })()}

        {isPlayerCity && cityTab === 'recruit' && (
          <>
            <label style={{ fontSize: 11, color: '#d8c298', display: 'flex', flexDirection: 'column', gap: 3 }}>
              <span>工作隊帶隊武將（組工作隊必填）</span>
              <select
                className="input-field"
                value={effectiveWorkerExecutorId}
                disabled={workerCandidates.length === 0}
                onChange={(e) => setWorkerExecutorId(e.target.value)}
              >
                {workerCandidates.map(({ general, politics }) => (
                  <option key={general.id} value={general.id}>
                    {general.name}（政{politics}）
                    {general.isRuler ? ' · 君主' : ''}
                  </option>
                ))}
              </select>
            </label>
            {workerCandidates.length === 0 && (
              <div style={{ fontSize: 11, color: '#f5a599' }}>
                此城無可指派的閒置武將，無法組工作隊。
              </div>
            )}

            <label style={{ fontSize: 11, color: '#d8c298', display: 'flex', flexDirection: 'column', gap: 3 }}>
              <span>戰鬥部隊帶隊武將（編組戰鬥部隊必填；預設武勇或統率最高者）</span>
              <select
                className="input-field"
                value={effectiveCombatExecutorId}
                disabled={combatCandidates.length === 0}
                onChange={(e) => setCombatExecutorId(e.target.value)}
              >
                {combatCandidates.map(({ general, leadership, combat }) => (
                  <option key={general.id} value={general.id}>
                    {general.name}（統{leadership}／武{combat}）
                    {general.isRuler ? ' · 君主' : ''}
                  </option>
                ))}
              </select>
            </label>
            {combatCandidates.length === 0 && (
              <div style={{ fontSize: 11, color: '#f5a599' }}>
                此城無可指派的閒置武將，無法編組戰鬥部隊。
              </div>
            )}

          <div className="action-grid">
            {(['worker', 'scout', ...CULTURAL_UNIT_ORDER] as UnitType[]).map((uType) => {
              const spec = UNIT_COSTS[uType];
              const executorId =
                uType === 'worker'
                  ? effectiveWorkerExecutorId || undefined
                  : effectiveCombatExecutorId || undefined;
              const recCheck = canRecruitUnit(
                state,
                tileCity.id,
                uType,
                executorId
              );
              // 招募兵力加成（Phase 3B-27 斡耳朵 +15%；Phase 3C 君主 +30%／一門 +15%，
              // 乘法疊加；工作隊不適用）：顯示提高後的兵力與加成來源。
              const recruit = getRecruitStrengthBreakdown(state, uType, executorId);
              const recruitStrength = recruit.strength;
              const recruitBoostText =
                recruit.sources.length > 0 ? `（${recruit.sources.join('・')}）` : '';
              return (
                <button
                  key={uType}
                  type="button"
                  className="build-btn"
                  disabled={!recCheck.allowed}
                  title={spec.description}
                  onClick={() =>
                    onRecruitUnit(
                      tileCity.id,
                      uType,
                      executorId
                    )
                  }
                >
                  <span className="build-btn-title">{spec.label}</span>
                  <span className="build-btn-cost">
                    金{spec.gold} · 糧{spec.food} · AP{spec.maxAp}
                  </span>
                  <span style={{ fontSize: 10.5, color: '#a8d5ff' }}>
                    戰力 {recruitStrength}
                    {recruitBoostText} · 攻{spec.attack} 防{spec.defense} 射{spec.range} · {spec.cultureTag}
                    {spec.canCrossOcean ? ' · 渡海' : ''}
                  </span>
                  {!recCheck.allowed && recCheck.reason && (
                    <span className="build-btn-reason">{recCheck.reason}</span>
                  )}
                </button>
              );
            })}
          </div>
          </>
        )}

        {isPlayerCity && cityTab === 'trade' && (
          <>
            <div style={{ fontSize: 11.5, color: '#bba98b' }}>
              費用：金{CARAVAN_COST.gold} · 糧{CARAVAN_COST.food}（異文化貿易 +50% 利潤與文化傳播）
            </div>

            {availableCargos.length > 0 && (
              <select
                className="input-field"
                value={effectiveCargoId ?? ''}
                onChange={(e) => setSelectedCargoId(e.target.value as SpecialtyId)}
              >
                {availableCargos.map((cId) => {
                  const sp = SPECIALTIES[cId];
                  const mult = state.market?.priceMultipliers[cId] ?? 1;
                  return (
                    <option key={cId} value={cId}>
                      出口貨品：{sp.name}（{mult.toFixed(2)}x）
                    </option>
                  );
                })}
              </select>
            )}

            <select
              className="input-field"
              value={effectiveTargetId}
              onChange={(e) => setSelectedTradeTargetId(e.target.value)}
            >
              {tradeTargetOptions.map((c) => (
                <option key={c.id} value={c.id}>
                  前往：{c.name}（{CULTURES[c.culture].shortName} · {SPECIALTIES[c.specialtyId]?.name}）
                  {c.culture !== tileCity.culture ? ' [+50%]' : ''}
                </option>
              ))}
            </select>

            {tradeEstimate && (
              <div style={{ fontSize: 11.5, color: '#d7c3a0', lineHeight: 1.5 }}>
                {tradeEstimate.reachable ? (
                  <>
                    單程約 {tradeEstimate.estimatedOneWayTurns} 季（{tradeEstimate.pathLength} 格）
                    <br />
                    預估單趟收益：<strong style={{ color: '#f5cd70' }}>金 +{tradeEstimate.estimatedGoldPerTrip}</strong>
                    （行情 {tradeEstimate.marketMultiplier.toFixed(2)}x · 供需 {tradeEstimate.demandFactor.toFixed(2)}x）
                    <br />
                    回程文化收益：勢力文化點 +{tradeEstimate.estimatedCpReward ?? (tradeEstimate.isCrossCulture ? 20 : 8)}
                  </>
                ) : (
                  <span style={{ color: '#e48f82' }}>兩城之間無可通行陸路</span>
                )}
              </div>
            )}

            <button
              type="button"
              className="btn btn-sm btn-primary"
              disabled={!tradeEstimate?.reachable}
              onClick={() => onDispatchCaravan(tileCity.id, effectiveTargetId, effectiveCargoId)}
            >
              <Truck size={13} />
              派遣跨城商隊
            </button>
          </>
        )}
      </div>
    );
  };

  const renderInspectContent = () => {
    if (!selectedTile) return null;
    const terrainInfo = TERRAINS[selectedTile.terrain];
    const ownerFaction = selectedTile.ownerFactionId
      ? state.factions[selectedTile.ownerFactionId]
      : null;
    const tileResSpec = selectedTile.resourceSpecialtyId
      ? SPECIALTIES[selectedTile.resourceSpecialtyId]
      : null;

    // Compact terrain card for empty land or extra context
    const terrainCard = (
      <div className="panel-card">
        <div className="panel-card-title">
          <span>
            <MapPin size={14} style={{ verticalAlign: '-2px', marginRight: 5 }} />
            {terrainInfo.name}（{selectedTile.col}, {selectedTile.row}）
          </span>
          {ownerFaction && (
            <span className="culture-pill" style={{ borderColor: ownerFaction.color, color: '#fff3d6' }}>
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
          <div style={{ fontSize: 11.5, color: '#8ad4ef', display: 'flex', alignItems: 'center', gap: 5 }}>
            <Waves size={13} />
            大河沿岸：農田／運河額外 +15 糧食
          </div>
        )}

        {tileResSpec && (
          <div className="specialty-banner">
            <CommodityIcon specialtyId={tileResSpec.id} size={20} />
            <span>
              野外特產：<strong>{tileResSpec.name}</strong>（{(state.market?.priceMultipliers[tileResSpec.id] ?? 1).toFixed(2)}x）
            </span>
          </div>
        )}

        {!tileCity && !activeUnit && (
          <div style={{ fontSize: 12, color: '#bba98b' }}>{terrainInfo.description}</div>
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
    <aside className="contextual-drawer" role="dialog" aria-label={drawerTitle}>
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
