import React, { useState } from 'react';
import { Compass, Lock, Sparkles, Trash2, TrendingUp, Unlock, X } from 'lucide-react';
import { CULTURAL_UNIT_ORDER, CULTURES, SEASON_LABELS, UNIT_COSTS } from '../data/cultures';
import {
  COMMODITY_CATEGORY_LABELS,
  COMMODITY_CATEGORY_ORDER,
  SPECIAL_BUILDING_UNLOCKS,
  SPECIALTIES,
  SPECIALTY_ORDER,
  type SpecialImprovementType,
} from '../data/trade';
import { CULTURE_DOMAIN_ORDER, CULTURE_DOMAINS, CULTURE_NODE_ORDER } from '../data/cultureTree';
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

const SPECIALTY_PAGE_SIZE = 10;

export const CultureTradeModal: React.FC<CultureTradeModalProps> = ({
  state,
  onClose,
  onFocusHex,
  onCancelCaravan,
  onOpenFactionCulture,
}) => {
  const [tab, setTab] = useState<'culture' | 'specialties' | 'caravans'>('culture');
  const [categoryFilter, setCategoryFilter] = useState<CommodityCategory | 'all'>('all');
  const [specPage, setSpecPage] = useState(0);

  const playerFaction = state.factions[state.playerFactionId];
  const factionCp = getFactionCulturePoints(state, state.playerFactionId);
  const unlockedNodes = getFactionUnlockedNodes(state, state.playerFactionId);
  const playerCaravans = Object.values(state.caravans).filter(
    (c) => c.factionId === state.playerFactionId
  );

  const renderPriceBadge = (mult: number) => {
    if (mult >= 1.15) {
      return <span className="status-badge ok">↑ {mult.toFixed(2)}x</span>;
    }
    if (mult <= 0.9) {
      return <span className="status-badge locked">↓ {mult.toFixed(2)}x</span>;
    }
    return <span className="culture-pill" style={{ fontSize: 10 }}>→ {mult.toFixed(2)}x</span>;
  };

  const filteredSpecialties = SPECIALTY_ORDER.filter((id) => {
    if (id === 'frontier_goods') return false;
    if (categoryFilter === 'all') return true;
    return SPECIALTIES[id].category === categoryFilter;
  });
  const specPages = Math.max(1, Math.ceil(filteredSpecialties.length / SPECIALTY_PAGE_SIZE));
  const safeSpecPage = Math.min(specPage, specPages - 1);
  const visibleSpecialties = filteredSpecialties.slice(
    safeSpecPage * SPECIALTY_PAGE_SIZE,
    (safeSpecPage + 1) * SPECIALTY_PAGE_SIZE
  );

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
      <div className="koei-modal" onClick={(e) => e.stopPropagation()}>
        <div className="koei-header">
          <div className="koei-header-left">
            <div className="koei-title">
              <Sparkles size={16} color="#f5ce72" />
              文化圈與商情總覽
            </div>
            <div className="koei-tab-strip">
              <button type="button" className={`koei-tab-btn ${tab === 'culture' ? 'active' : ''}`} onClick={() => setTab('culture')}>
                文化與科技
              </button>
              <button type="button" className={`koei-tab-btn ${tab === 'specialties' ? 'active' : ''}`} onClick={() => setTab('specialties')}>
                歐亞特產({filteredSpecialties.length})
              </button>
              <button type="button" className={`koei-tab-btn ${tab === 'caravans' ? 'active' : ''}`} onClick={() => setTab('caravans')}>
                我方商隊({playerCaravans.length})
              </button>
            </div>
          </div>
          <div className="koei-header-right">
            <span className="koei-meta-pill">{unlockedNodes.size}/{CULTURE_NODE_ORDER.length}・{factionCp.toLocaleString()} CP</span>
            {onOpenFactionCulture && (
              <button
                type="button"
                className="koei-seal-btn is-gold"
                onClick={() => {
                  onClose();
                  onOpenFactionCulture();
                }}
              >
                前往文化典章
              </button>
            )}
            <button type="button" className="btn btn-sm" onClick={onClose}>
              <X size={15} />
            </button>
          </div>
        </div>

        {tab === 'culture' && (
          <div className="koei-pane" style={{ gap: 8 }}>
            {/* 頂部 4 領域進度條 */}
            <div className="fc-domain-strip">
              {CULTURE_DOMAIN_ORDER.map((domId) => {
                const dom = CULTURE_DOMAINS[domId];
                const lv = getDomainLevel(state, state.playerFactionId, domId);
                const unlocked = getDomainUnlockedCount(state, state.playerFactionId, domId);
                const total = getDomainNodes(domId).length;
                const passive = dom.tierPassives.find((p) => p.level === lv)?.label ?? '起步';
                return (
                  <div
                    key={domId}
                    className="fc-domain-chip"
                    style={{ '--fc-accent': dom.accentColor, '--fc-glow': dom.glowColor } as React.CSSProperties}
                  >
                    <span className="fc-domain-glyph">{dom.glyph}</span>
                    <span className="fc-domain-name">{dom.shortName}</span>
                    <span className="fc-lv-seal">Lv.{lv}</span>
                    <span className="fc-domain-count">{unlocked}/{total}</span>
                    <span className="fc-domain-passive">{passive}</span>
                    <span className="fc-domain-track">
                      <span className="fc-domain-fill" style={{ width: `${Math.round((unlocked / Math.max(1, total)) * 100)}%` }} />
                    </span>
                  </div>
                );
              })}
            </div>

            {/* 雙欄：左特色建築 / 右特色兵種 3 欄網格 */}
            <div style={{ display: 'grid', gridTemplateColumns: '0.72fr 1.65fr', gap: 10, flex: 1, minHeight: 0 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div className="koei-section-bar"><span>特色建築（都市督建）</span></div>
                {SPECIAL_BUILDING_ORDER.map((key) => {
                  const def = SPECIAL_BUILDING_UNLOCKS[key];
                  const unlocked = isBuildingUnlockedForFaction(state, state.playerFactionId, key);
                  return (
                    <div key={key} className="koei-cmd-tile" style={{ borderColor: unlocked ? 'rgba(118,204,138,0.55)' : undefined }}>
                      <div className="koei-cmd-tile-head">
                        <strong className="koei-cmd-tile-title">{def.label}</strong>
                        <span className={`status-badge ${unlocked ? 'ok' : 'locked'}`} style={{ fontSize: 10 }}>
                          {unlocked ? <Unlock size={10} /> : <Lock size={10} />}
                          {unlocked ? '已解鎖' : '未解鎖'}
                        </span>
                      </div>
                      <div className="koei-cmd-tile-desc">{def.effectSummary}</div>
                    </div>
                  );
                })}
                <div style={{ fontSize: 11, color: '#bba98b', lineHeight: 1.5, padding: '6px 8px', borderRadius: 4, background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(201,162,82,0.2)' }}>
                  {playerFaction?.name}（{playerFaction ? CULTURES[playerFaction.culture].shortName : ''}文化圈）：
                  透過學堂興學研鑽、異域商隊與宴會啟迪累積文化點，於「文化典章」自由解鎖。
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div className="koei-section-bar"><span>特色兵種（{CULTURAL_UNIT_ORDER.length} 種）</span></div>
                <div className="koei-cmd-grid-3" style={{ gap: 5 }}>
                  {CULTURAL_UNIT_ORDER.map((unitType) => {
                    const spec = UNIT_COSTS[unitType];
                    const unlocked = isUnitUnlockedForFaction(state, state.playerFactionId, unitType);
                    return (
                      <div
                        key={unitType}
                        className="koei-cmd-tile"
                        style={{
                          padding: '5px 7px',
                          gap: 2,
                          borderColor: unlocked ? 'rgba(118,204,138,0.55)' : undefined,
                          opacity: unlocked ? 1 : 0.72,
                        }}
                        title={spec.description}
                      >
                        <div className="koei-cmd-tile-head">
                          <strong style={{ fontSize: 11.5, color: unlocked ? '#f6e3b2' : '#c4b496', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {spec.label}
                          </strong>
                          <span style={{ fontSize: 9.5, color: unlocked ? '#8ee0a3' : '#9a8a6a', flexShrink: 0 }}>
                            {unlocked ? '✓' : '🔒'}
                          </span>
                        </div>
                        <div style={{ fontSize: 10, color: '#a8d5ff', fontVariantNumeric: 'tabular-nums' }}>
                          力{spec.strength} AP{spec.maxAp} 金{spec.gold} 糧{spec.food}
                        </div>
                        <div style={{ fontSize: 9.5, color: '#bba98b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {spec.cultureTag} · {spec.description}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )}

        {tab === 'specialties' && (
          <div className="koei-pane" style={{ gap: 6 }}>
            <div className="koei-topbar" style={{ borderRadius: 4, border: '1px solid rgba(201,162,82,0.24)', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                <TrendingUp size={13} color="#f0c067" />
                {state.market?.trends.map((trend, idx) => (
                  <span key={idx} className="koei-meta-pill" style={{ fontSize: 10.5, padding: '2px 7px' }} title={trend.description}>
                    {trend.title} <strong style={{ color: '#9cd177' }}>{trend.multiplier.toFixed(2)}x</strong>
                  </span>
                ))}
              </div>
              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                <button type="button" className={`koei-seal-btn ${categoryFilter === 'all' ? 'is-gold' : ''}`} style={{ padding: '2px 7px', fontSize: 10.5 }} onClick={() => { setCategoryFilter('all'); setSpecPage(0); }}>
                  全部
                </button>
                {COMMODITY_CATEGORY_ORDER.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    className={`koei-seal-btn ${categoryFilter === cat ? 'is-gold' : ''}`}
                    style={{ padding: '2px 7px', fontSize: 10.5 }}
                    onClick={() => { setCategoryFilter(cat); setSpecPage(0); }}
                  >
                    {COMMODITY_CATEGORY_LABELS[cat]}
                  </button>
                ))}
              </div>
            </div>

            <div className="koei-table-wrap">
              <table className="koei-table">
                <thead>
                  <tr>
                    <th>特產</th>
                    <th>類別</th>
                    <th>旺季</th>
                    <th className="num">基準 / 實價</th>
                    <th className="ctr">行情</th>
                    <th>主要產地</th>
                    <th className="ctr" style={{ width: 64 }}>定位</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleSpecialties.map((specId) => {
                    const spec = SPECIALTIES[specId];
                    const mult = state.market?.priceMultipliers[specId] ?? 1.0;
                    const livePrice = Math.round(spec.baseValue * mult);
                    const producers = citiesBySpecialty.get(specId) ?? [];
                    const wildPos = wildBySpecialty.get(specId);
                    const jumpTarget = producers[0] ?? wildPos;
                    return (
                      <tr key={specId} style={{ cursor: 'default' }}>
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}>
                            <CommodityIcon specialtyId={specId} size={20} />
                            <strong title={spec.description}>{spec.name}</strong>
                          </div>
                        </td>
                        <td style={{ fontSize: 11, color: '#bba98b' }}>{COMMODITY_CATEGORY_LABELS[spec.category]}</td>
                        <td style={{ fontSize: 11, color: '#f7de9c' }}>{spec.peakSeason ? SEASON_LABELS[spec.peakSeason] : '—'}</td>
                        <td className="num">{spec.baseValue} → <strong style={{ color: '#ffe375' }}>{livePrice}</strong></td>
                        <td className="ctr">{renderPriceBadge(mult)}</td>
                        <td style={{ fontSize: 11, color: '#d0be9c', maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {producers.length > 0 ? producers.map((p) => `${p.name}(${p.owner})`).join('、') : '野外物產產區'}
                        </td>
                        <td className="ctr">
                          {jumpTarget ? (
                            <button
                              type="button"
                              className="koei-seal-btn"
                              style={{ padding: '2px 7px', fontSize: 10.5 }}
                              onClick={() => {
                                onFocusHex(jumpTarget.col, jumpTarget.row);
                                onClose();
                              }}
                            >
                              <Compass size={11} /> 定位
                            </button>
                          ) : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="koei-pager">
              <span>第 {safeSpecPage + 1} / {specPages} 頁（共 {filteredSpecialties.length} 項）</span>
              <div className="koei-pager-btns">
                <button type="button" className="koei-seal-btn" style={{ padding: '2px 7px', fontSize: 11 }} disabled={safeSpecPage === 0} onClick={() => setSpecPage(0)}>首頁</button>
                <button type="button" className="koei-seal-btn" style={{ padding: '2px 7px', fontSize: 11 }} disabled={safeSpecPage === 0} onClick={() => setSpecPage((p) => Math.max(0, p - 1))}>上頁</button>
                <button type="button" className="koei-seal-btn" style={{ padding: '2px 7px', fontSize: 11 }} disabled={safeSpecPage >= specPages - 1} onClick={() => setSpecPage((p) => Math.min(specPages - 1, p + 1))}>下頁</button>
                <button type="button" className="koei-seal-btn" style={{ padding: '2px 7px', fontSize: 11 }} disabled={safeSpecPage >= specPages - 1} onClick={() => setSpecPage(specPages - 1)}>末頁</button>
              </div>
            </div>
          </div>
        )}

        {tab === 'caravans' && (
          <div className="koei-pane">
            <div className="koei-table-wrap">
              <table className="koei-table">
                <thead>
                  <tr>
                    <th>商隊名稱</th>
                    <th>狀態與航線</th>
                    <th>載貨</th>
                    <th className="num">往返趟數</th>
                    <th className="num">累計收益</th>
                    <th className="ctr" style={{ width: 120 }}>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {playerCaravans.length === 0 ? (
                    <tr>
                      <td colSpan={6} style={{ textAlign: 'center', padding: 24, color: '#bba98b' }}>
                        目前尚未派出商隊。請點選任一己方都市，於「商隊」分頁派遣。
                      </td>
                    </tr>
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
                        <tr key={caravan.id} style={{ cursor: 'default' }}>
                          <td><strong>{caravan.name}</strong></td>
                          <td>
                            {caravan.direction === 'outbound'
                              ? `前往「${target?.name}」(${progressPct}%)`
                              : `返航「${home?.name}」(${progressPct}%)`}
                          </td>
                          <td>{spec?.name}</td>
                          <td className="num">{caravan.tripsCompleted}</td>
                          <td className="num" style={{ color: '#ffe375' }}>金 {caravan.totalGoldEarned.toLocaleString()}</td>
                          <td className="ctr">
                            <div style={{ display: 'inline-flex', gap: 5 }}>
                              <button
                                type="button"
                                className="koei-seal-btn"
                                style={{ padding: '2px 7px', fontSize: 10.5 }}
                                onClick={() => {
                                  onFocusHex(caravan.col, caravan.row);
                                  onClose();
                                }}
                              >
                                <Compass size={11} /> 追蹤
                              </button>
                              <button
                                type="button"
                                className="koei-seal-btn is-crimson"
                                style={{ padding: '2px 7px', fontSize: 10.5 }}
                                onClick={() => onCancelCaravan(caravan.id)}
                                title="召回解散此商隊"
                              >
                                <Trash2 size={11} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div className="koei-footer">
          <span>特產價格每季隨季節與供需波動；點擊「定位」可直接跳轉至產地。</span>
          <button type="button" className="btn btn-sm" onClick={onClose}>關閉</button>
        </div>
      </div>
    </div>
  );
};
