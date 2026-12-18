import React, { useState } from 'react';
import {
  Compass,
  Lock,
  Package,
  Sparkles,
  Trash2,
  TrendingUp,
  Unlock,
  X,
} from 'lucide-react';
import { CULTURAL_UNIT_ORDER, CULTURES, UNIT_COSTS } from '../data/cultures';
import {
  COMMODITY_CATEGORY_COLORS,
  COMMODITY_CATEGORY_LABELS,
  COMMODITY_CATEGORY_ORDER,
  CULTURE_AXIS_LABELS,
  CULTURE_AXIS_ORDER,
  SPECIAL_BUILDING_UNLOCKS,
  SPECIALTIES,
  SPECIALTY_ORDER,
  type SpecialImprovementType,
} from '../data/trade';
import { getFactionCultureLevels, meetsCultureRequirement } from '../engine/gameEngine';
import type { CommodityCategory, GameState } from '../types/game';

interface CultureTradeModalProps {
  state: GameState;
  onClose: () => void;
  onFocusHex: (col: number, row: number) => void;
  onCancelCaravan: (caravanId: string) => void;
}

const SPECIAL_BUILDING_ORDER: SpecialImprovementType[] = [
  'caravanserai',
  'irrigation_canal',
  'horse_breeding',
  'citadel',
];

export const CultureTradeModal: React.FC<CultureTradeModalProps> = ({
  state,
  onClose,
  onFocusHex,
  onCancelCaravan,
}) => {
  const [tab, setTab] = useState<'culture' | 'specialties' | 'caravans'>('culture');
  const [categoryFilter, setCategoryFilter] = useState<CommodityCategory | 'all'>('all');

  const playerFaction = state.factions[state.playerFactionId];
  const factionCulture = getFactionCultureLevels(state, state.playerFactionId);
  const playerCaravans = Object.values(state.caravans).filter(
    (c) => c.factionId === state.playerFactionId
  );

  const formatReq = (req?: Partial<Record<keyof typeof factionCulture, number>>) => {
    if (!req) return '無';
    return CULTURE_AXIS_ORDER.filter((axis) => typeof req[axis] === 'number')
      .map((axis) => `${CULTURE_AXIS_LABELS[axis]} ${req[axis]}`)
      .join(' · ');
  };

  const renderPriceBadge = (mult: number) => {
    if (mult >= 1.15) {
      return <span className="status-badge ok">↑ {mult.toFixed(2)}x 熱銷</span>;
    }
    if (mult <= 0.9) {
      return <span className="status-badge locked">↓ {mult.toFixed(2)}x 偏低</span>;
    }
    return <span className="culture-pill">→ {mult.toFixed(2)}x 平穩</span>;
  };

  const filteredSpecialties = SPECIALTY_ORDER.filter((id) => {
    if (id === 'frontier_goods') return false;
    if (categoryFilter === 'all') return true;
    return SPECIALTIES[id].category === categoryFilter;
  });

  // Map specialtyId -> cities or wild resource tiles producing it
  const citiesBySpecialty = new Map<string, Array<{ name: string; col: number; row: number; owner: string }>>();
  for (const city of Object.values(state.cities)) {
    const arr = citiesBySpecialty.get(city.specialtyId) ?? [];
    arr.push({
      name: city.name,
      col: city.col,
      row: city.row,
      owner: state.factions[city.factionId]?.name ?? '',
    });
    citiesBySpecialty.set(city.specialtyId, arr);
  }
  const wildBySpecialty = new Map<string, { col: number; row: number }>();
  for (const tile of Object.values(state.tiles)) {
    if (tile.resourceSpecialtyId && !wildBySpecialty.has(tile.resourceSpecialtyId)) {
      wildBySpecialty.set(tile.resourceSpecialtyId, { col: tile.col, row: tile.row });
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card modal-card-wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>文化圈、各地物產與商情總覽</h2>
          <button type="button" className="btn btn-sm" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="modal-tabs">
          <button
            type="button"
            className={`inspector-tab ${tab === 'culture' ? 'active' : ''}`}
            onClick={() => setTab('culture')}
          >
            文化與解鎖科技
          </button>
          <button
            type="button"
            className={`inspector-tab ${tab === 'specialties' ? 'active' : ''}`}
            onClick={() => setTab('specialties')}
          >
            歐亞特產與行情 ({filteredSpecialties.length})
          </button>
          <button
            type="button"
            className={`inspector-tab ${tab === 'caravans' ? 'active' : ''}`}
            onClick={() => setTab('caravans')}
          >
            我方商隊 ({playerCaravans.length})
          </button>
        </div>

        <div className="modal-body">
          {tab === 'culture' && (
            <>
              <div className="panel-card">
                <div className="panel-card-title">
                  <span>
                    <Sparkles size={14} style={{ verticalAlign: '-2px', marginRight: 5 }} />
                    {playerFaction?.name} — 八大文化領域（勢力最高水準）
                  </span>
                  <span className="culture-pill">
                    {playerFaction ? CULTURES[playerFaction.culture].shortName : ''}文化圈
                  </span>
                </div>
                <p style={{ margin: 0, fontSize: 12, color: '#bba98b' }}>
                  派往異文化都市的商隊返航後，會將對方擅長的技術與文化帶回母港，逐步解鎖其他文化圈的奇觀建築與精銳兵種！
                </p>
                <div className="culture-bars">
                  {CULTURE_AXIS_ORDER.map((axis) => (
                    <div key={axis} className="culture-bar-item">
                      <div className="culture-bar-label">
                        <span>{CULTURE_AXIS_LABELS[axis]}</span>
                        <strong>{factionCulture[axis]}</strong>
                      </div>
                      <div className="culture-bar-track">
                        <div
                          className="culture-bar-fill"
                          style={{ width: `${factionCulture[axis]}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="panel-card">
                <div className="panel-card-title">文化解鎖特色建築（工作隊建造）</div>
                <div className="unlock-grid">
                  {SPECIAL_BUILDING_ORDER.map((key) => {
                    const def = SPECIAL_BUILDING_UNLOCKS[key];
                    const check = meetsCultureRequirement(factionCulture, def.requirements);
                    return (
                      <div key={key} className={`unlock-item ${check.met ? 'unlocked' : ''}`}>
                        <div className="unlock-item-head">
                          <strong>{def.label}</strong>
                          <span className={`status-badge ${check.met ? 'ok' : 'locked'}`}>
                            {check.met ? <Unlock size={11} /> : <Lock size={11} />}
                            {check.met ? '已解鎖' : `需 ${formatReq(def.requirements)}`}
                          </span>
                        </div>
                        <div style={{ fontSize: 11.5, color: '#bba98b' }}>{def.effectSummary}</div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="panel-card">
                <div className="panel-card-title">文化解鎖各國特色兵種（都市編組）</div>
                <div className="unlock-grid">
                  {CULTURAL_UNIT_ORDER.map((unitType) => {
                    const spec = UNIT_COSTS[unitType];
                    const check = meetsCultureRequirement(factionCulture, spec.unlockReq);
                    return (
                      <div key={unitType} className={`unlock-item ${check.met ? 'unlocked' : ''}`}>
                        <div className="unlock-item-head">
                          <strong>
                            {spec.label}（{spec.cultureTag}）
                          </strong>
                          <span className={`status-badge ${check.met ? 'ok' : 'locked'}`}>
                            {check.met ? <Unlock size={11} /> : <Lock size={11} />}
                            {check.met ? '已解鎖' : `需 ${formatReq(spec.unlockReq)}`}
                          </span>
                        </div>
                        <div style={{ fontSize: 11.5, color: '#d7c3a0' }}>
                          戰力 {spec.strength} · AP {spec.maxAp} · 金{spec.gold} · 糧{spec.food}
                        </div>
                        <div style={{ fontSize: 11.5, color: '#bba98b' }}>{spec.description}</div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          {tab === 'specialties' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {/* Seasonal Market Trends */}
              <div className="panel-card">
                <div className="panel-card-title">
                  <span>
                    <TrendingUp size={14} style={{ verticalAlign: '-2px', marginRight: 5 }} />
                    本季歐亞商情快報
                  </span>
                  <span style={{ fontSize: 11.5, color: '#bba98b' }}>價格每季隨季節與供需波動</span>
                </div>
                <div className="unlock-grid">
                  {state.market?.trends.map((trend, idx) => (
                    <div key={idx} className="unlock-item unlocked">
                      <div className="unlock-item-head">
                        <strong style={{ color: '#f7de9c' }}>{trend.title}</strong>
                        <span className="status-badge ok">{trend.multiplier.toFixed(2)}x</span>
                      </div>
                      <div style={{ fontSize: 11.5, color: '#d7c3a0' }}>{trend.description}</div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Category Filter Pills */}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                <button
                  type="button"
                  className={`tax-btn ${categoryFilter === 'all' ? 'active' : ''}`}
                  style={{ padding: '4px 10px' }}
                  onClick={() => setCategoryFilter('all')}
                >
                  全部商品
                </button>
                {COMMODITY_CATEGORY_ORDER.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    className={`tax-btn ${categoryFilter === cat ? 'active' : ''}`}
                    style={{ padding: '4px 10px' }}
                    onClick={() => setCategoryFilter(cat)}
                  >
                    {COMMODITY_CATEGORY_LABELS[cat]}
                  </button>
                ))}
              </div>

              {filteredSpecialties.map((specId) => {
                const spec = SPECIALTIES[specId];
                const mult = state.market?.priceMultipliers[specId] ?? 1.0;
                const livePrice = Math.round(spec.baseValue * mult);
                const producers = citiesBySpecialty.get(specId) ?? [];
                const wildPos = wildBySpecialty.get(specId);
                const jumpTarget = producers[0] ?? wildPos;

                return (
                  <div key={specId} className="save-slot-row">
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 7 }}>
                        <span
                          className="commodity-chip"
                          style={{
                            borderColor: COMMODITY_CATEGORY_COLORS[spec.category],
                            color: spec.color,
                          }}
                        >
                          {spec.shortSymbol}
                        </span>
                        <strong style={{ color: '#f5e5c3' }}>{spec.name}</strong>
                        <span className="culture-pill">
                          {COMMODITY_CATEGORY_LABELS[spec.category]}
                        </span>
                        {renderPriceBadge(mult)}
                      </div>
                      <div style={{ fontSize: 12, color: '#f0c067', marginTop: 3 }}>
                        <Package size={12} style={{ verticalAlign: '-1px', marginRight: 4 }} />
                        基準 {spec.baseValue} → 本季實價 <strong>{livePrice}</strong> ｜傳播：
                        {spec.cultureBoosts.map((b) => CULTURE_AXIS_LABELS[b]).join('、')}
                      </div>
                      <div style={{ fontSize: 11.5, color: '#bba98b' }}>
                        產地：
                        {producers.length > 0
                          ? producers.map((p) => `${p.name}(${p.owner})`).join('、')
                          : '野外物產產區（派遣工作隊築城或建村可採集）'}
                        {' — '}
                        {spec.description}
                      </div>
                    </div>
                    {jumpTarget && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => {
                          onFocusHex(jumpTarget.col, jumpTarget.row);
                          onClose();
                        }}
                      >
                        <Compass size={13} />
                        定位
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {tab === 'caravans' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {playerCaravans.length === 0 ? (
                <div className="panel-card">
                  <p style={{ margin: 0, color: '#bba98b' }}>
                    目前尚未派出商隊。請點選任一己方都市，於右側面板的「派遣跨城商隊」區塊選擇商品與目的名城即可出發！
                  </p>
                </div>
              ) : (
                playerCaravans.map((caravan) => {
                  const home = state.cities[caravan.homeCityId];
                  const target = state.cities[caravan.targetCityId];
                  const spec = SPECIALTIES[caravan.cargoSpecialtyId];
                  const progressPct =
                    caravan.path.length > 1
                      ? Math.round((caravan.pathIndex / (caravan.path.length - 1)) * 100)
                      : 0;
                  return (
                    <div key={caravan.id} className="save-slot-row">
                      <div>
                        <strong style={{ color: '#f5e5c3' }}>{caravan.name}</strong>
                        <div style={{ fontSize: 12, color: '#d7c3a0', marginTop: 2 }}>
                          狀態：
                          {caravan.direction === 'outbound'
                            ? `前往「${target?.name}」(${progressPct}%)`
                            : `返航「${home?.name}」(${progressPct}%)`}
                          {' ｜ '}載貨：{spec?.name}
                        </div>
                        <div style={{ fontSize: 11.5, color: '#bba98b' }}>
                          已完成往返 {caravan.tripsCompleted} 趟 ｜ 累計貿易收入：金{' '}
                          {caravan.totalGoldEarned.toLocaleString()}
                        </div>
                      </div>

                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => {
                            onFocusHex(caravan.col, caravan.row);
                            onClose();
                          }}
                        >
                          <Compass size={13} />
                          追蹤
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => onCancelCaravan(caravan.id)}
                          title="召回解散此商隊"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
