import React, { useState } from 'react';
import {
  ArrowUpCircle,
  Building2,
  Hammer,
  MapPin,
  Pickaxe,
  Shield,
  Users,
} from 'lucide-react';
import {
  BUILD_ACTIONS,
  CULTURES,
  IMPROVEMENT_LABELS,
  TERRAINS,
  UNIT_COSTS,
} from '../data/cultures';
import {
  calculateCityPreview,
  canPerformBuildAction,
  getCityUpgradeRequirement,
} from '../engine/gameEngine';
import type {
  BuildActionType,
  GameState,
  InvestFocus,
  TaxRate,
  UnitType,
} from '../types/game';
import { hexKey } from '../utils/hex';

interface InspectorPanelProps {
  state: GameState;
  onSelectUnit: (unitId: string | null) => void;
  onFocusHex: (col: number, row: number) => void;
  onBuildAction: (unitId: string, action: BuildActionType, customCityName?: string) => void;
  onRecruitUnit: (cityId: string, unitType: UnitType) => void;
  onInvestCity: (cityId: string, focus: InvestFocus) => void;
  onSetTaxRate: (cityId: string, taxRate: TaxRate) => void;
  onUpgradeCity: (cityId: string) => void;
}

const BUILD_ACTION_ORDER: BuildActionType[] = [
  'road',
  'demolish_road',
  'farm',
  'pasture',
  'village',
  'market',
  'academy',
  'new_city',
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
}) => {
  const [tab, setTab] = useState<'inspect' | 'cities' | 'units'>('inspect');
  const [newCityName, setNewCityName] = useState('');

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

  const renderInspectTab = () => {
    if (!selectedTile) {
      return (
        <div className="panel-card">
          <div className="panel-card-title">歐亞戰局總覽</div>
          <p style={{ margin: 0, fontSize: 12.5, color: '#bba98b', lineHeight: 1.6 }}>
            點擊地圖上的六角格、都市或部隊，即可在此查看詳細情報與下達建設／內政指令。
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
              <span>特產</span>
              <strong>{selectedTile.specialty ?? '—'}</strong>
            </div>
          </div>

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
                <span>所屬勢力</span>
                <strong>{state.factions[activeUnit.factionId]?.name}</strong>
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
                      {BUILD_ACTION_ORDER.map((actionKey) => {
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
                )}
              </>
            )}
          </div>
        )}

        {/* City Card */}
        {tileCity && cityPreview && (
          <div className="panel-card">
            <div className="panel-card-title">
              <span>
                <Building2 size={14} style={{ verticalAlign: '-2px', marginRight: 5 }} />
                {tileCity.name}（Lv.{tileCity.scale}）
              </span>
              <span className="culture-pill">{CULTURES[tileCity.culture].shortName}文化</span>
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
              <br />
              街道聯網：{cityPreview.roadConnected ? `已連通 ${cityPreview.connectedCityCount} 座都市（商路 +${cityPreview.roadBonus}）` : '尚未與其他都市道路聯通'}
            </div>

            <div className="culture-bars">
              {(
                [
                  ['agriculture', '農耕'],
                  ['pasture', '牧畜'],
                  ['commerce', '商業'],
                  ['architecture', '建築'],
                  ['tactics', '戰術'],
                  ['scholarship', '學術'],
                ] as const
              ).map(([key, label]) => (
                <div key={key} className="culture-bar-item">
                  <div className="culture-bar-label">
                    <span>{label}</span>
                    <span>{tileCity.cultureLevels[key]}</span>
                  </div>
                  <div className="culture-bar-track">
                    <div
                      className="culture-bar-fill"
                      style={{ width: `${tileCity.cultureLevels[key]}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>

            {cityGenerals.length > 0 && (
              <div style={{ fontSize: 12, color: '#d7c3a0' }}>
                駐城將領：{cityGenerals.map((g) => `${g.name}(${g.title})`).join('、')}
              </div>
            )}

            {isPlayerCity && (
              <>
                <div style={{ fontSize: 12, fontWeight: 700, color: '#e6c889', marginTop: 2 }}>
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

                <div style={{ fontSize: 12, fontWeight: 700, color: '#e6c889', marginTop: 2 }}>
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

                <div style={{ fontSize: 12, fontWeight: 700, color: '#e6c889', marginTop: 2 }}>
                  編組部隊與擴建
                </div>
                <div className="action-grid">
                  <button
                    type="button"
                    className="build-btn"
                    onClick={() => onRecruitUnit(tileCity.id, 'worker')}
                  >
                    <span className="build-btn-title">編組工作隊</span>
                    <span className="build-btn-cost">
                      金{UNIT_COSTS.worker.gold} · 糧{UNIT_COSTS.worker.food}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="build-btn"
                    onClick={() => onRecruitUnit(tileCity.id, 'scout')}
                  >
                    <span className="build-btn-title">編組輕騎巡邏隊</span>
                    <span className="build-btn-cost">
                      金{UNIT_COSTS.scout.gold} · 糧{UNIT_COSTS.scout.food}
                    </span>
                  </button>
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
                人口 {city.population.toLocaleString()} · 民忠 {city.loyalty}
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
          目前沒有在外部隊，請點選任一己方都市編組工作隊或輕騎巡邏隊。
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
                位置 ({unit.col}, {unit.row}) · {UNIT_COSTS[unit.type].label}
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

  // Keep selected hex synced when clicking units tab
  void hexKey;

  return (
    <aside className="inspector-panel">
      <div className="inspector-tabs">
        <button
          type="button"
          className={`inspector-tab ${tab === 'inspect' ? 'active' : ''}`}
          onClick={() => setTab('inspect')}
        >
          地格／指令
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
      </div>

      <div className="inspector-body">
        {tab === 'inspect' && renderInspectTab()}
        {tab === 'cities' && renderCitiesTab()}
        {tab === 'units' && renderUnitsTab()}
      </div>
    </aside>
  );
};
