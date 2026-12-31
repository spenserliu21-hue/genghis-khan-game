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
import { CULTURAL_UNIT_ORDER, CULTURES, SEASON_LABELS, UNIT_COSTS } from '../data/cultures';
import {
  COMMODITY_CATEGORY_LABELS,
  COMMODITY_CATEGORY_ORDER,
  SPECIAL_BUILDING_UNLOCKS,
  SPECIALTIES,
  SPECIALTY_ORDER,
  type SpecialImprovementType,
} from '../data/trade';
import {
  CULTURE_DOMAIN_ORDER,
  CULTURE_DOMAINS,
  CULTURE_NODE_ORDER,
} from '../data/cultureTree';
import {
  getDomainLevel,
  getDomainNodes,
  getDomainUnlockedCount,
  getFactionCulturePoints,
  getFactionUnlockedNodes,
  isBuildingUnlockedForFaction,
  isUnitUnlockedForFaction,
} from '../engine/cultureTree';
import type { CommodityCategory, GameState } from '../types/game';
import { CommodityIcon } from './CommodityIcon';

interface CultureTradeModalProps {
  state: GameState;
  onClose: () => void;
  onFocusHex: (col: number, row: number) => void;
  onCancelCaravan: (caravanId: string) => void;
  onOpenFactionCulture?: () => void;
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
  onOpenFactionCulture,
}) => {
  const [tab, setTab] = useState<'culture' | 'specialties' | 'caravans'>('culture');
  const [categoryFilter, setCategoryFilter] = useState<CommodityCategory | 'all'>('all');

  const playerFaction = state.factions[state.playerFactionId];
  const factionCp = getFactionCulturePoints(state, state.playerFactionId);
  const unlockedNodes = getFactionUnlockedNodes(state, state.playerFactionId);
  const playerCaravans = Object.values(state.caravans).filter(
    (c) => c.factionId === state.playerFactionId
  );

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
                    {playerFaction?.name} — 勢力文化典章（{unlockedNodes.size} / {CULTURE_NODE_ORDER.length}・{factionCp.toLocaleString()} CP）
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span className="culture-pill">
                      {playerFaction ? CULTURES[playerFaction.culture].shortName : ''}文化圈
                    </span>
                    {onOpenFactionCulture && (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => {
                          onClose();
                          onOpenFactionCulture();
                        }}
                      >
                        前往文化典章
                      </button>
                    )}
                  </div>
                </div>
                <p style={{ margin: 0, fontSize: 12, color: '#bba98b' }}>
                  透過學堂興學研鑽、異域商隊往返、妃子宴會啟迪與重大事件累積文化點（CP），可於文化典章自由解鎖全歐亞精銳兵種與特殊建築。
                </p>
                <div className="culture-bars">
                  {CULTURE_DOMAIN_ORDER.map((domId) => {
                    const dom = CULTURE_DOMAINS[domId];
                    const lv = getDomainLevel(state, state.playerFactionId, domId);
                    const unlocked = getDomainUnlockedCount(state, state.playerFactionId, domId);
                    const total = getDomainNodes(domId).length;
                    const passive =
                      dom.tierPassives.find((p) => p.level === lv)?.label ?? '起步';
                    return (
                      <div key={domId} className="culture-bar-item">
                        <div className="culture-bar-label">
                          <span>{dom.shortName} Lv.{lv}（{unlocked}/{total}）</span>
                          <strong style={{ fontSize: 11, color: dom.accentColor }}>{passive}</strong>
                        </div>
                        <div className="culture-bar-track">
                          <div
                            className="culture-bar-fill"
                            style={{ width: `${Math.round((unlocked / Math.max(1, total)) * 100)}%`, background: dom.accentColor }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="panel-card">
                <div className="panel-card-title">勢力文化解鎖特色建築（都市督建）</div>
                <div className="unlock-grid">
                  {SPECIAL_BUILDING_ORDER.map((key) => {
                    const def = SPECIAL_BUILDING_UNLOCKS[key];
                    const unlocked = isBuildingUnlockedForFaction(state, state.playerFactionId, key);
                    return (
                      <div key={key} className={`unlock-item ${unlocked ? 'unlocked' : ''}`}>
                        <div className="unlock-item-head">
                          <strong>{def.label}</strong>
                          <span className={`status-badge ${unlocked ? 'ok' : 'locked'}`}>
                            {unlocked ? <Unlock size={11} /> : <Lock size={11} />}
                            {unlocked ? '已解鎖' : '請至文化典章解鎖'}
                          </span>
                        </div>
                        <div style={{ fontSize: 11.5, color: '#bba98b' }}>{def.effectSummary}</div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="panel-card">
                <div className="panel-card-title">勢力文化解鎖特色兵種（都市編組）</div>
                <div className="unlock-grid">
                  {CULTURAL_UNIT_ORDER.map((unitType) => {
                    const spec = UNIT_COSTS[unitType];
                    const unlocked = isUnitUnlockedForFaction(state, state.playerFactionId, unitType);
                    return (
                      <div key={unitType} className={`unlock-item ${unlocked ? 'unlocked' : ''}`}>
                        <div className="unlock-item-head">
                          <strong>
                            {spec.label}（{spec.cultureTag}）
                          </strong>
                          <span className={`status-badge ${unlocked ? 'ok' : 'locked'}`}>
                            {unlocked ? <Unlock size={11} /> : <Lock size={11} />}
                            {unlocked ? '已解鎖' : '請至文化典章解鎖'}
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
                        <CommodityIcon specialtyId={specId} size={24} />
                        <strong style={{ color: '#f5e5c3' }}>{spec.name}</strong>
                        <span className="culture-pill">
                          {COMMODITY_CATEGORY_LABELS[spec.category]}
                        </span>
                        {spec.peakSeason && (
                          <span className="culture-pill" style={{ color: '#f7de9c' }}>
                            旺季：{SEASON_LABELS[spec.peakSeason]}
                          </span>
                        )}
                        {renderPriceBadge(mult)}
                      </div>
                      <div style={{ fontSize: 12, color: '#f0c067', marginTop: 3 }}>
                        <Package size={12} style={{ verticalAlign: '-1px', marginRight: 4 }} />
                        基準 {spec.baseValue} → 本季實價 <strong>{livePrice}</strong> ｜類別：
                        {COMMODITY_CATEGORY_LABELS[spec.category]}
                        {spec.peakSeason ? ` · 旺季 ${SEASON_LABELS[spec.peakSeason]}` : ''}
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
                    目前尚未派出商隊。請點選任一己方都市，於左側面板的「派遣跨城商隊」區塊選擇商品與目的名城即可出發！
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
