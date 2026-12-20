import React, { useMemo, useState } from 'react';
import {
  ArrowUpCircle,
  Compass,
  Hammer,
  MapPin,
  Pickaxe,
  Route,
  Shield,
  Sparkles,
  Trash2,
  Truck,
  Users,
  Waves,
  X,
} from 'lucide-react';
import { CITY_BANNERS, RULER_PORTRAITS } from '../data/assets';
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
  CULTURE_AXIS_LABELS,
  CULTURE_AXIS_ORDER,
  SPECIALTIES,
} from '../data/trade';
import {
  calculateCityPreview,
  canPerformBuildAction,
  canRecruitUnit,
  estimateCaravanTrade,
  getCityAvailableCargos,
  getCityUpgradeRequirement,
  getFactionAvailableTreasures,
  RELIEF_FOOD_COST,
  RELIEF_GOLD_COST,
  REWARD_GOLD_COST,
  WANDERING_RECRUIT_COST,
  type RoadPlanPreview,
} from '../engine/gameEngine';
import type {
  BuildActionType,
  GameState,
  InvestFocus,
  SpecialtyId,
  TaxRate,
  UnitType,
} from '../types/game';

export type DrawerMode = 'inspect' | 'cities' | 'units' | 'caravans';

interface InspectorPanelProps {
  state: GameState;
  mode: DrawerMode;
  onChangeMode: (mode: DrawerMode) => void;
  onClose: () => void;
  onSelectUnit: (unitId: string | null) => void;
  onFocusHex: (col: number, row: number) => void;
  onBuildAction: (unitId: string, action: BuildActionType, customCityName?: string) => void;
  onRecruitUnit: (cityId: string, unitType: UnitType) => void;
  onInvestCity: (cityId: string, focus: InvestFocus) => void;
  onSetTaxRate: (cityId: string, taxRate: TaxRate) => void;
  onUpgradeCity: (cityId: string) => void;
  onDispatchCaravan: (
    homeCityId: string,
    targetCityId: string,
    cargoSpecialtyId?: SpecialtyId
  ) => void;
  onCancelCaravan: (caravanId: string) => void;
  onRecruitWandering?: (generalId: string) => void;
  onOpenTalentDiscovery?: (cityId: string) => void;
  onRewardGold?: (generalId: string) => void;
  onBestowTreasure?: (generalId: string, treasureId: string) => void;
  onTransferGeneral?: (generalId: string, targetCityId: string) => void;
  onAppointGovernor?: (cityId: string, generalId: string | null) => void;
  onReliefCity?: (cityId: string) => void;
  onLevyCityEmergency?: (cityId: string, resource: 'gold' | 'food') => void;
  roadPlanDraft?: {
    unitId: string;
    waypoints: Array<{ col: number; row: number }>;
    generalId: string;
  } | null;
  roadPlanPreview?: RoadPlanPreview | null;
  onStartRoadPlan?: (unitId: string) => void;
  onUndoRoadWaypoint?: () => void;
  onResetRoadWaypoints?: () => void;
  onChangeRoadPlanGeneral?: (generalId: string) => void;
  onConfirmRoadPlan?: () => void;
  onCancelRoadPlanDraft?: () => void;
  onAbortActiveRoadPlan?: (unitId: string) => void;
}

const BASE_BUILD_ACTIONS: BuildActionType[] = [
  'road',
  'demolish_road',
  'farm',
  'pasture',
  'village',
  'market',
  'academy',
  'new_city',
];

const SPECIAL_BUILD_ACTIONS: BuildActionType[] = [
  'caravanserai',
  'irrigation_canal',
  'horse_breeding',
  'citadel',
];

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  state,
  mode,
  onChangeMode,
  onClose,
  onSelectUnit,
  onFocusHex,
  onBuildAction,
  onRecruitUnit,
  onInvestCity,
  onSetTaxRate,
  onUpgradeCity,
  onDispatchCaravan,
  onCancelCaravan,
  onRecruitWandering,
  onOpenTalentDiscovery,
  onRewardGold,
  onBestowTreasure,
  onTransferGeneral,
  onAppointGovernor,
  onReliefCity,
  onLevyCityEmergency,
  roadPlanDraft,
  roadPlanPreview,
  onStartRoadPlan,
  onUndoRoadWaypoint,
  onResetRoadWaypoints,
  onChangeRoadPlanGeneral,
  onConfirmRoadPlan,
  onCancelRoadPlanDraft,
  onAbortActiveRoadPlan,
}) => {
  const [cityTab, setCityTab] = useState<'domestic' | 'personnel' | 'recruit' | 'trade'>('domestic');
  const [genSort, setGenSort] = useState<'loyalty' | 'leadership' | 'combat' | 'intellect' | 'politics'>('loyalty');
  const [selectedTreasureByGen, setSelectedTreasureByGen] = useState<Record<string, string>>({});
  const [selectedCityByGen, setSelectedCityByGen] = useState<Record<string, string>>({});
  const [buildTab, setBuildTab] = useState<'base' | 'special'>('base');
  const [newCityName, setNewCityName] = useState('');
  const [selectedTradeTargetId, setSelectedTradeTargetId] = useState<string>('');
  const [selectedCargoId, setSelectedCargoId] = useState<SpecialtyId | ''>('');

  const selectedTile = state.selectedHexKey ? state.tiles[state.selectedHexKey] : null;
  const tileCity = selectedTile?.cityId ? state.cities[selectedTile.cityId] : null;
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

  const myCities = Object.values(state.cities).filter(
    (c) => c.factionId === state.playerFactionId
  );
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
              const activeSupGen = activePlan?.generalId
                ? state.generals[activePlan.generalId]
                : null;
              const myActiveGenerals = Object.values(state.generals)
                .filter((g) => g.factionId === state.playerFactionId && g.status === 'active')
                .sort((a, b) => {
                  const aP = a.traits.includes('開拓') ? 1 : 0;
                  const bP = b.traits.includes('開拓') ? 1 : 0;
                  return bP - aP || (b.leadership + b.politics) - (a.leadership + a.politics);
                });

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
                        {activeSupGen ? ` · 督造：${activeSupGen.name}` : ' · 無督造武將'}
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
                    </div>

                    <label style={{ fontSize: 11, color: '#d8c298', display: 'flex', flexDirection: 'column', gap: 3 }}>
                      <span>督造武將（可選，統＋政≥150 加速，「開拓」再省 15% 費用）</span>
                      <select
                        className="input-field"
                        value={roadPlanDraft?.generalId ?? ''}
                        onChange={(e) => onChangeRoadPlanGeneral?.(e.target.value)}
                      >
                        <option value="">（不指派武將，照常緩慢鋪設）</option>
                        {myActiveGenerals.map((g) => {
                          const hasPioneer = g.traits.includes('開拓');
                          const isFast = hasPioneer || g.leadership + g.politics >= 150;
                          return (
                            <option key={g.id} value={g.id}>
                              {g.name}（統{g.leadership}/政{g.politics}）
                              {hasPioneer ? ' [開拓·省15%+速]' : isFast ? ' [加速]' : ''}
                            </option>
                          );
                        })}
                      </select>
                    </label>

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

                <div className="sub-tabs">
                  <button
                    type="button"
                    className={`sub-tab ${buildTab === 'base' ? 'active' : ''}`}
                    onClick={() => setBuildTab('base')}
                  >
                    <Hammer size={12} /> 基礎建設
                  </button>
                  <button
                    type="button"
                    className={`sub-tab ${buildTab === 'special' ? 'active' : ''}`}
                    onClick={() => setBuildTab('special')}
                  >
                    <Sparkles size={12} /> 文化特色建築
                  </button>
                </div>

                {buildTab === 'base' ? (
                  <>
                    <input
                      type="text"
                      className="input-field"
                      placeholder="築造新都市名稱（留空自動命名）"
                      value={newCityName}
                      onChange={(e) => setNewCityName(e.target.value)}
                    />
                    <div className="action-grid">
                      {BASE_BUILD_ACTIONS.map((actionKey) => {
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
                  </>
                ) : (
                  <div className="action-grid">
                    {SPECIAL_BUILD_ACTIONS.map((actionKey) => {
                      const def = BUILD_ACTIONS[actionKey];
                      const check = canPerformBuildAction(state, activeUnit.id, actionKey);
                      return (
                        <button
                          key={actionKey}
                          type="button"
                          className="build-btn"
                          disabled={!check.allowed}
                          title={def.summary}
                          onClick={() => onBuildAction(activeUnit.id, actionKey)}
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
                )}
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
      (g) => g.cityId === tileCity.id && g.status === 'active'
    );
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
              (e.currentTarget as HTMLImageElement).style.display = 'none';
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
                <span>農業 / 牧畜</span>
                <strong>
                  {tileCity.agriculture} / {tileCity.pastoral}
                </strong>
              </div>
              <div className="kv-item">
                <span>商業 / 城防</span>
                <strong>
                  {tileCity.commerce} / {tileCity.defense}
                </strong>
              </div>
            </div>

            <div style={{ fontSize: 11.5, color: '#bba98b', lineHeight: 1.45 }}>
              周邊：農 {cityPreview.nearbyFarms} · 牧 {cityPreview.nearbyPastures} · 村{' '}
              {cityPreview.nearbyVillages} · 市 {cityPreview.nearbyMarkets} · 學{' '}
              {cityPreview.nearbyAcademies}
              {cityPreview.nearbySpecialCount > 0 && ` · 奇觀 ${cityPreview.nearbySpecialCount}`}
              <br />
              商路：
              {cityPreview.roadConnected
                ? `聯通 ${cityPreview.connectedCityCount} 城（+${cityPreview.roadBonus}）`
                : '尚未聯通其他都市'}
            </div>

            <div className="culture-bars">
              {CULTURE_AXIS_ORDER.map((axis) => (
                <div key={axis} className="culture-bar-item">
                  <div className="culture-bar-label">
                    <span>{CULTURE_AXIS_LABELS[axis]}</span>
                    <span>{tileCity.cultureLevels[axis]}</span>
                  </div>
                  <div className="culture-bar-track">
                    <div
                      className="culture-bar-fill"
                      style={{ width: `${tileCity.cultureLevels[axis]}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>

            {cityGenerals.length > 0 && (
              <div className="inspector-generals-box">
                <div style={{ fontSize: 11, color: '#bba98b', marginBottom: 4 }}>
                  駐城武將（{cityGenerals.length} 位）
                </div>
                <div className="inspector-general-list">
                  {cityGenerals.slice(0, 6).map((g) => (
                    <div key={g.id} className="inspector-gen-chip" title={`${g.title} · 統${g.leadership}/武${g.combat}/智${g.intellect}/政${g.politics}`}>
                      <img
                        src={g.portraitUrl || RULER_PORTRAITS[tileCity.factionId]}
                        alt={g.name}
                        onError={(e) => {
                          (e.currentTarget as HTMLImageElement).src = '/assets/portraits/custom/custom_01.svg';
                        }}
                      />
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 11.5, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {g.isRuler ? '👑' : ''}{g.name}
                        </div>
                        <div style={{ fontSize: 10, color: '#bba98b' }}>
                          {state.year - g.birthYear}歲 · 統{g.leadership} 武{g.combat}
                        </div>
                      </div>
                    </div>
                  ))}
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
                            (e.currentTarget as HTMLImageElement).src = '/assets/portraits/custom/custom_01.svg';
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
                  {(
                    [
                      ['agriculture', '開墾水利 (農+6)'],
                      ['pasture', '擴充牧苑 (牧+6)'],
                      ['commerce', '振興市集 (商+6)'],
                      ['defense', '修繕城防 (防+6)'],
                    ] as const
                  ).map(([focus, label]) => (
                    <button
                      key={focus}
                      type="button"
                      className="btn btn-sm"
                      disabled={Boolean(tileCity.investedThisTurn)}
                      onClick={() => onInvestCity(tileCity.id, focus)}
                    >
                      {label}
                    </button>
                  ))}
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
              {onAppointGovernor && (
                <div className="inspector-generals-box">
                  <div style={{ fontSize: 11, color: '#f0c067', marginBottom: 4 }}>
                    太守任命（依政治值提升歲入與民忠）
                  </div>
                  <select
                    className="input-field"
                    style={{ width: '100%' }}
                    value={tileCity.governorGeneralId ?? ''}
                    onChange={(e) => onAppointGovernor(tileCity.id, e.target.value || null)}
                  >
                    <option value="">（未任命太守）</option>
                    {cityGenerals.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}（政{g.politics} · 統{g.leadership}）
                      </option>
                    ))}
                  </select>
                </div>
              )}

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
                    const isGov = tileCity.governorGeneralId === g.id;
                    const pickedTr = selectedTreasureByGen[g.id] ?? vaultTreasures[0]?.id ?? '';
                    const pickedDest = selectedCityByGen[g.id] ?? otherCities[0]?.id ?? '';
                    return (
                      <div key={g.id} style={{ padding: '5px 6px', borderRadius: 6, background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(199,154,75,0.18)' }}>
                        <div className="inspector-gen-chip">
                          <img
                            src={g.portraitUrl || RULER_PORTRAITS[tileCity.factionId]}
                            alt={g.name}
                            onError={(e) => {
                              (e.currentTarget as HTMLImageElement).src = '/assets/portraits/custom/custom_01.svg';
                            }}
                          />
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontSize: 12, fontWeight: 700 }}>
                              {g.isRuler ? '👑' : ''}{g.name}
                              {isGov && <span className="role-badge role-gov">太守</span>}
                            </div>
                            <div style={{ fontSize: 10, color: '#bba98b' }}>
                              忠{g.loyalty} · 統{g.leadership} 武{g.combat} 智{g.intellect} 政{g.politics}
                            </div>
                          </div>
                          {onRewardGold && (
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
          <div className="action-grid">
            {(['worker', 'scout', ...CULTURAL_UNIT_ORDER] as UnitType[]).map((uType) => {
              const spec = UNIT_COSTS[uType];
              const recCheck = canRecruitUnit(state, tileCity.id, uType);
              return (
                <button
                  key={uType}
                  type="button"
                  className="build-btn"
                  disabled={!recCheck.allowed}
                  title={spec.description}
                  onClick={() => onRecruitUnit(tileCity.id, uType)}
                >
                  <span className="build-btn-title">{spec.label}</span>
                  <span className="build-btn-cost">
                    金{spec.gold} · 糧{spec.food} · AP{spec.maxAp}
                  </span>
                  <span style={{ fontSize: 10.5, color: '#a8d5ff' }}>
                    攻{spec.attack} 防{spec.defense} 射{spec.range} · {spec.cultureTag}
                    {spec.canCrossOcean ? ' · 渡海' : ''}
                  </span>
                  {!recCheck.allowed && recCheck.reason && (
                    <span className="build-btn-reason">{recCheck.reason}</span>
                  )}
                </button>
              );
            })}
          </div>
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
                    文化傳播：
                    {Object.keys(tradeEstimate.cultureGains).length > 0
                      ? CULTURE_AXIS_ORDER.filter((a) => (tradeEstimate.cultureGains[a] ?? 0) > 0)
                          .map((a) => `${CULTURE_AXIS_LABELS[a]}+${tradeEstimate.cultureGains[a]}`)
                          .join('、')
                      : '無額外文化領先項'}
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
                    <strong>{city.name} (Lv.{city.scale})</strong>
                    <div style={{ fontSize: 11, color: '#bba98b' }}>
                      {SPECIALTIES[city.specialtyId]?.name} · {city.population.toLocaleString()} 人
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
