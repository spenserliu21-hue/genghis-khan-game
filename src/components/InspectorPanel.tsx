import React, { useMemo, useState } from 'react';
import {
  ArrowUpCircle,
  Compass,
  Hammer,
  MapPin,
  Pickaxe,
  Shield,
  Sparkles,
  Trash2,
  Truck,
  Users,
  Waves,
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
} from '../engine/gameEngine';
import type {
  BuildActionType,
  GameState,
  InvestFocus,
  SpecialtyId,
  TaxRate,
  UnitType,
} from '../types/game';

interface InspectorPanelProps {
  state: GameState;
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
  onSelectUnit,
  onFocusHex,
  onBuildAction,
  onRecruitUnit,
  onInvestCity,
  onSetTaxRate,
  onUpgradeCity,
  onDispatchCaravan,
  onCancelCaravan,
}) => {
  const [tab, setTab] = useState<'inspect' | 'cities' | 'units' | 'caravans'>('inspect');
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

  // Pick a sensible default foreign trade partner for the currently inspected player city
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

  const renderInspectTab = () => {
    if (!selectedTile) {
      return (
        <div className="panel-card">
          <div className="panel-card-title">歐亞戰局總覽</div>
          <p style={{ margin: 0, fontSize: 12.5, color: '#bba98b', lineHeight: 1.6 }}>
            點擊地圖上的六角格、都市或部隊，即可在此查看詳細情報與下達建設、貿易或內政指令。
          </p>
        </div>
      );
    }

    const terrainInfo = TERRAINS[selectedTile.terrain];
    const ownerFaction = selectedTile.ownerFactionId
      ? state.factions[selectedTile.ownerFactionId]
      : null;

    const isPlayerUnit = activeUnit && activeUnit.factionId === state.playerFactionId;
    const isPlayerCity = tileCity && tileCity.factionId === state.playerFactionId;
    const cityPreview = tileCity ? calculateCityPreview(state, tileCity.id) : null;
    const upgradeReq = tileCity ? getCityUpgradeRequirement(tileCity) : null;
    const cityGenerals = tileCity
      ? Object.values(state.generals).filter((g) => g.cityId === tileCity.id)
      : [];
    const citySpec = tileCity
      ? SPECIALTIES[tileCity.specialtyId] ?? SPECIALTIES.frontier_goods
      : null;
    const tileResSpec = selectedTile.resourceSpecialtyId
      ? SPECIALTIES[selectedTile.resourceSpecialtyId]
      : null;
    const tileResMult = tileResSpec
      ? state.market?.priceMultipliers[tileResSpec.id] ?? 1.0
      : 1.0;

    return (
      <>
        {/* Hex Terrain Card */}
        <div className="panel-card">
          <div className="panel-card-title">
            <span>
              <MapPin size={14} style={{ verticalAlign: '-2px', marginRight: 5 }} />
              {terrainInfo.name}（{selectedTile.col}, {selectedTile.row}）
            </span>
            {ownerFaction && (
              <span
                className="culture-pill"
                style={{ borderColor: ownerFaction.color, color: '#fff3d6' }}
              >
                {ownerFaction.name}
              </span>
            )}
          </div>

          <div className="kv-grid">
            <div className="kv-item">
              <span>基礎消耗</span>
              <strong>{terrainInfo.passable ? terrainInfo.baseMoveCost : '無法通行'}</strong>
            </div>
            <div className="kv-item">
              <span>道路</span>
              <strong>{selectedTile.hasRoad || tileCity ? '已鋪設街道' : '無'}</strong>
            </div>
            <div className="kv-item">
              <span>地格設施</span>
              <strong>{IMPROVEMENT_LABELS[selectedTile.improvement]}</strong>
            </div>
            <div className="kv-item">
              <span>地區物產</span>
              <strong>
                {tileResSpec
                  ? `${tileResSpec.name} (${tileResMult.toFixed(2)}x)`
                  : selectedTile.specialty ?? '—'}
              </strong>
            </div>
          </div>

          {selectedTile.hasRiver && (
            <div style={{ fontSize: 12, color: '#8ad4ef', display: 'flex', alignItems: 'center', gap: 5 }}>
              <Waves size={13} />
              歐亞大河沿岸：此格興建農田或大運河可享額外 +15 糧食豐收加成！
            </div>
          )}

          {tileResSpec && (
            <div className="specialty-banner" style={{ marginTop: 2 }}>
              <CommodityIcon specialtyId={tileResSpec.id} size={22} />
              <span>
                野外特產：<strong>{tileResSpec.name}</strong>（基準 {tileResSpec.baseValue} · 行情{' '}
                {tileResMult.toFixed(2)}x
                {tileResSpec.peakSeason ? ` · 旺季 ${SEASON_LABELS[tileResSpec.peakSeason]}` : ''}）
              </span>
              <span style={{ color: '#bba98b', fontSize: 11 }}>
                在此築城將繼承此特產；於鄰近都市範圍內開發可獲金 +30 與商隊貨源
              </span>
            </div>
          )}

          <div style={{ fontSize: 12, color: '#bba98b' }}>{terrainInfo.description}</div>
        </div>

        {/* Unit Card */}
        {activeUnit && (
          <div className="panel-card">
            <div className="panel-card-title">
              <span>
                <Pickaxe size={14} style={{ verticalAlign: '-2px', marginRight: 5 }} />
                {activeUnit.name}
              </span>
              <span style={{ fontSize: 12, color: '#82d1a3' }}>
                行動力 {activeUnit.ap} / {activeUnit.maxAp}
              </span>
            </div>

            <div className="kv-grid">
              <div className="kv-item">
                <span>類型</span>
                <strong>{UNIT_COSTS[activeUnit.type].label}</strong>
              </div>
              <div className="kv-item">
                <span>戰力 / 所屬</span>
                <strong>
                  {activeUnit.strength} · {state.factions[activeUnit.factionId]?.name}
                </strong>
              </div>
            </div>

            {isPlayerUnit && (
              <>
                <div style={{ display: 'flex', gap: 6 }}>
                  {state.selectedUnitId === activeUnit.id ? (
                    <button
                      type="button"
                      className="btn btn-sm"
                      style={{ flex: 1 }}
                      onClick={() => onSelectUnit(null)}
                    >
                      取消選取行軍範圍
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      style={{ flex: 1 }}
                      onClick={() => onSelectUnit(activeUnit.id)}
                    >
                      選取部隊（顯示可移動格）
                    </button>
                  )}
                </div>

                {activeUnit.type === 'worker' && (
                  <>
                    <div
                      style={{
                        fontSize: 12,
                        fontWeight: 700,
                        color: '#e6c889',
                        marginTop: 4,
                      }}
                    >
                      <Hammer size={12} style={{ verticalAlign: '-1px', marginRight: 4 }} />
                      工作隊大地圖建設
                    </div>

                    <input
                      type="text"
                      className="input-field"
                      placeholder="築造新都市名稱（留空則自動命名）"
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

                    <div
                      style={{
                        fontSize: 12,
                        fontWeight: 700,
                        color: '#f0c067',
                        marginTop: 4,
                      }}
                    >
                      <Sparkles size={12} style={{ verticalAlign: '-1px', marginRight: 4 }} />
                      文化解鎖特色建築
                    </div>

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
                  </>
                )}
              </>
            )}
          </div>
        )}

        {/* City Card */}
        {tileCity && cityPreview && citySpec && (
          <div className="panel-card" style={{ paddingTop: 0, overflow: 'hidden' }}>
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
              <CommodityIcon specialtyId={citySpec.id} size={22} />
              <span>
                特產品：<strong>{citySpec.name}</strong>（價 {citySpec.baseValue} · 行情{' '}
                {(state.market?.priceMultipliers[citySpec.id] ?? 1).toFixed(2)}x
                {citySpec.peakSeason ? ` · 旺季 ${SEASON_LABELS[citySpec.peakSeason]}` : ''}）
              </span>
              <span style={{ color: '#bba98b', fontSize: 11 }}>
                傳播 {citySpec.cultureBoosts.map((b) => CULTURE_AXIS_LABELS[b]).join('·')}
              </span>
            </div>

            <div className="kv-grid">
              <div className="kv-item">
                <span>人口</span>
                <strong>{tileCity.population.toLocaleString()}</strong>
              </div>
              <div className="kv-item">
                <span>民忠</span>
                <strong>{tileCity.loyalty}</strong>
              </div>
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
              <div className="kv-item">
                <span>每季金錢</span>
                <strong style={{ color: '#f3cb6c' }}>+{cityPreview.goldIncome}</strong>
              </div>
              <div className="kv-item">
                <span>每季糧食</span>
                <strong style={{ color: '#9cd177' }}>+{cityPreview.foodIncome}</strong>
              </div>
            </div>

            <div style={{ fontSize: 11.5, color: '#bba98b', lineHeight: 1.5 }}>
              周邊建設（2格內）：農田 {cityPreview.nearbyFarms} · 牧場{' '}
              {cityPreview.nearbyPastures} · 村落 {cityPreview.nearbyVillages} · 市場{' '}
              {cityPreview.nearbyMarkets} · 學堂 {cityPreview.nearbyAcademies}
              {cityPreview.nearbySpecialCount > 0 && ` · 奇觀 ${cityPreview.nearbySpecialCount}`}
              <br />
              街道聯網：
              {cityPreview.roadConnected
                ? `已連通 ${cityPreview.connectedCityCount} 座都市（商路 +${cityPreview.roadBonus}）`
                : '尚未與其他都市道路聯通'}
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
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: '#d7c3a0' }}>
                {cityGenerals.some((g) => g.isRuler) && RULER_PORTRAITS[tileCity.factionId] && (
                  <img
                    className="ruler-avatar"
                    src={RULER_PORTRAITS[tileCity.factionId]}
                    alt="君主"
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).style.display = 'none';
                    }}
                  />
                )}
                <span>駐城將領：{cityGenerals.map((g) => `${g.name}(${g.title})`).join('、')}</span>
              </div>
            )}

            {isPlayerCity && (
              <>
                <div style={{ fontSize: 12, fontWeight: 700, color: '#e6c889', marginTop: 4 }}>
                  <Truck size={12} style={{ verticalAlign: '-1px', marginRight: 4 }} />
                  派遣跨城商隊（金{CARAVAN_COST.gold} · 糧{CARAVAN_COST.food}）
                </div>
                {availableCargos.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <span style={{ fontSize: 11, color: '#bba98b' }}>選擇裝載出口貨品：</span>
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
                            {sp.name}（基價 {sp.baseValue} · 本季 {mult.toFixed(2)}x）
                          </option>
                        );
                      })}
                    </select>
                  </div>
                )}
                <select
                  className="input-field"
                  value={effectiveTargetId}
                  onChange={(e) => setSelectedTradeTargetId(e.target.value)}
                >
                  {tradeTargetOptions.map((c) => (
                    <option key={c.id} value={c.id}>
                      前往：{c.name}（{CULTURES[c.culture].shortName} ·{' '}
                      {SPECIALTIES[c.specialtyId]?.name}）
                      {c.culture !== tileCity.culture ? ' [異文化+50%]' : ''}
                    </option>
                  ))}
                </select>
                {tradeEstimate && (
                  <div style={{ fontSize: 11.5, color: '#d7c3a0', lineHeight: 1.5 }}>
                    {tradeEstimate.reachable ? (
                      <>
                        單程約 {tradeEstimate.estimatedOneWayTurns} 季（{tradeEstimate.pathLength}
                        格）｜單趟預估 金 +{tradeEstimate.estimatedGoldPerTrip}
                        <br />
                        行情 {tradeEstimate.marketMultiplier.toFixed(2)}x · 目的供需{' '}
                        {tradeEstimate.demandFactor.toFixed(2)}x
                        {tradeEstimate.isCrossCulture ? ' · 異文化 +50%' : ''}
                        <br />
                        文化傳播：
                        {Object.keys(tradeEstimate.cultureGains).length > 0
                          ? CULTURE_AXIS_ORDER.filter(
                              (a) => (tradeEstimate.cultureGains[a] ?? 0) > 0
                            )
                              .map(
                                (a) =>
                                  `${CULTURE_AXIS_LABELS[a]}+${tradeEstimate.cultureGains[a]}`
                              )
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
                  onClick={() =>
                    onDispatchCaravan(tileCity.id, effectiveTargetId, effectiveCargoId)
                  }
                >
                  <Truck size={13} />
                  出發！派遣貿易商隊
                </button>

                <div style={{ fontSize: 12, fontWeight: 700, color: '#e6c889', marginTop: 4 }}>
                  稅率政策
                </div>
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

                <div style={{ fontSize: 12, fontWeight: 700, color: '#e6c889', marginTop: 4 }}>
                  內政投資（每季 1 次，金 120）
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

                <div style={{ fontSize: 12, fontWeight: 700, color: '#e6c889', marginTop: 4 }}>
                  編組基礎與文化特色兵種
                </div>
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
                          金{spec.gold} · 糧{spec.food} · 戰力{spec.strength}
                        </span>
                        {!recCheck.allowed && recCheck.reason && (
                          <span className="build-btn-reason">{recCheck.reason}</span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {upgradeReq && (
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
                )}
              </>
            )}
          </div>
        )}
      </>
    );
  };

  const renderCitiesTab = () => (
    <div className="panel-card">
      <div className="panel-card-title">
        <span>
          <Users size={14} style={{ verticalAlign: '-2px', marginRight: 5 }} />
          我方都市一覽（{myCities.length}）
        </span>
      </div>
      {myCities.map((city) => {
        const prev = calculateCityPreview(state, city.id);
        return (
          <button
            key={city.id}
            type="button"
            className="list-row-btn"
            onClick={() => {
              onFocusHex(city.col, city.row);
              setTab('inspect');
            }}
          >
            <div>
              <strong>
                {city.name} (Lv.{city.scale})
              </strong>
              <div style={{ fontSize: 11, color: '#bba98b' }}>
                特產 {SPECIALTIES[city.specialtyId]?.name} · 人口 {city.population.toLocaleString()}
              </div>
            </div>
            <div style={{ textAlign: 'right', fontSize: 11.5 }}>
              <div style={{ color: '#f3cb6c' }}>金 +{prev.goldIncome}</div>
              <div style={{ color: '#9cd177' }}>糧 +{prev.foodIncome}</div>
            </div>
          </button>
        );
      })}
    </div>
  );

  const renderUnitsTab = () => (
    <div className="panel-card">
      <div className="panel-card-title">
        <span>
          <Shield size={14} style={{ verticalAlign: '-2px', marginRight: 5 }} />
          我方部隊一覽（{myUnits.length}）
        </span>
      </div>
      {myUnits.length === 0 ? (
        <div style={{ fontSize: 12.5, color: '#bba98b' }}>
          目前沒有在外部隊，請點選任一己方都市編組部隊。
        </div>
      ) : (
        myUnits.map((unit) => (
          <button
            key={unit.id}
            type="button"
            className="list-row-btn"
            onClick={() => {
              onSelectUnit(unit.id);
              onFocusHex(unit.col, unit.row);
              setTab('inspect');
            }}
          >
            <div>
              <strong>{unit.name}</strong>
              <div style={{ fontSize: 11, color: '#bba98b' }}>
                ({unit.col}, {unit.row}) · {UNIT_COSTS[unit.type].label} · 戰力 {unit.strength}
              </div>
            </div>
            <div style={{ fontSize: 12, color: unit.ap >= 1 ? '#82d1a3' : '#999' }}>
              AP {unit.ap}/{unit.maxAp}
            </div>
          </button>
        ))
      )}
    </div>
  );

  const renderCaravansTab = () => (
    <div className="panel-card">
      <div className="panel-card-title">
        <span>
          <Truck size={14} style={{ verticalAlign: '-2px', marginRight: 5 }} />
          我方商隊（{myCaravans.length}/{CARAVAN_COST.maxPerFaction}）
        </span>
      </div>
      {myCaravans.length === 0 ? (
        <div style={{ fontSize: 12.5, color: '#bba98b', lineHeight: 1.5 }}>
          尚未派出商隊。點選我方都市並在面板下方選擇目的名城，即可派出跨城商隊賺取貿易金錢與異域文化！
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
                  {caravan.direction === 'outbound'
                    ? `前往 ${target?.name}`
                    : `返航 ${home?.name}`}
                  {' · '}貨：{SPECIALTIES[caravan.cargoSpecialtyId]?.name}
                  <br />
                  往返 {caravan.tripsCompleted} 趟 · 累計 金{caravan.totalGoldEarned}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 4 }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => onFocusHex(caravan.col, caravan.row)}
                  title="在地圖上追蹤商隊"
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
  );

  return (
    <aside className="inspector-panel">
      <div className="inspector-tabs inspector-tabs-4">
        <button
          type="button"
          className={`inspector-tab ${tab === 'inspect' ? 'active' : ''}`}
          onClick={() => setTab('inspect')}
        >
          檢視
        </button>
        <button
          type="button"
          className={`inspector-tab ${tab === 'cities' ? 'active' : ''}`}
          onClick={() => setTab('cities')}
        >
          都市 ({myCities.length})
        </button>
        <button
          type="button"
          className={`inspector-tab ${tab === 'units' ? 'active' : ''}`}
          onClick={() => setTab('units')}
        >
          部隊 ({myUnits.length})
        </button>
        <button
          type="button"
          className={`inspector-tab ${tab === 'caravans' ? 'active' : ''}`}
          onClick={() => setTab('caravans')}
        >
          商隊 ({myCaravans.length})
        </button>
      </div>

      <div className="inspector-body">
        {tab === 'inspect' && renderInspectTab()}
        {tab === 'cities' && renderCitiesTab()}
        {tab === 'units' && renderUnitsTab()}
        {tab === 'caravans' && renderCaravansTab()}
      </div>
    </aside>
  );
};
