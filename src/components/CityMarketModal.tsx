import React, { useMemo, useState } from 'react';
import { Package, Store, X } from 'lucide-react';
import { SPECIALTIES } from '../data/trade';
import {
  ensureCityWarehouse,
  estimateSegmentedFoodTrade,
  getCityGrainPriceInfo,
  getCityMarketCatalog,
  MILITARY_STOCK_LABELS,
  type MarketItemEntry,
} from '../engine/militaryLogistics';
import type { GameState, SpecialtyId } from '../types/game';

interface CityMarketModalProps {
  state: GameState;
  cityId: string;
  onTrade: (
    cityId: string,
    params: {
      action: 'buy' | 'sell';
      kind: MarketItemEntry['kind'];
      specialtyId?: SpecialtyId;
      quantity: number;
    }
  ) => void;
  onClose: () => void;
}

const SPECIALTY_PAGE_SIZE = 10;

export const CityMarketModal: React.FC<CityMarketModalProps> = ({
  state,
  cityId,
  onTrade,
  onClose,
}) => {
  const city = state.cities[cityId];
  const faction = state.factions[state.playerFactionId];
  const [tab, setTab] = useState<'goods' | 'specialty'>('goods');
  const [qtyMap, setQtyMap] = useState<Record<string, number>>({});
  const [specPage, setSpecPage] = useState(0);

  const wh = useMemo(() => (city ? ensureCityWarehouse(city) : null), [city]);
  const catalog = useMemo(() => getCityMarketCatalog(state, cityId), [state, cityId]);
  const grainInfo = useMemo(() => getCityGrainPriceInfo(state, cityId), [state, cityId]);
  const grainEvent = state.market?.grainEvent ?? null;

  const formatUnitPrice = (price: number): string =>
    price < 10 && !Number.isInteger(price) ? price.toFixed(2) : String(price);

  if (!city || !faction || !wh) return null;

  const filtered = catalog.filter((entry) =>
    tab === 'specialty' ? entry.kind === 'specialty' : entry.kind !== 'specialty'
  );
  const specTotalPages = Math.max(1, Math.ceil(filtered.length / SPECIALTY_PAGE_SIZE));
  const safeSpecPage = Math.min(specPage, specTotalPages - 1);
  const visibleRows =
    tab === 'specialty'
      ? filtered.slice(safeSpecPage * SPECIALTY_PAGE_SIZE, (safeSpecPage + 1) * SPECIALTY_PAGE_SIZE)
      : filtered;

  const ownedForEntry = (entry: MarketItemEntry): number => {
    if (entry.kind === 'food') return faction.food;
    if (entry.kind === 'specialty' && entry.specialtyId) {
      return wh.specialties[entry.specialtyId] ?? 0;
    }
    if (entry.kind !== 'specialty') return wh[entry.kind];
    return 0;
  };

  const defaultQtyFor = (entry: MarketItemEntry): number => {
    if (entry.kind === 'food') return 200;
    if (entry.kind === 'horses' || entry.kind === 'bows') return 100;
    if (entry.kind === 'elephants') return 10;
    return 1;
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="koei-modal koei-modal-md" onClick={(e) => e.stopPropagation()}>
        {/* 標題與分頁 */}
        <div className="koei-header">
          <div className="koei-header-left">
            <div className="koei-title">
              <Store size={16} color="#f5ce72" />
              {city.name}・商行市集與軍備倉庫
            </div>
            <div className="koei-tab-strip">
              <button
                type="button"
                className={`koei-tab-btn ${tab === 'goods' ? 'active' : ''}`}
                onClick={() => setTab('goods')}
              >
                軍糧與軍備
              </button>
              <button
                type="button"
                className={`koei-tab-btn ${tab === 'specialty' ? 'active' : ''}`}
                onClick={() => {
                  setTab('specialty');
                  setSpecPage(0);
                }}
              >
                特產（加速軍工）
              </button>
            </div>
          </div>
          <div className="koei-header-right">
            <span className="koei-meta-pill" style={{ color: '#ffe375' }}>金 {faction.gold.toLocaleString()}</span>
            <span className="koei-meta-pill" style={{ color: '#9cd177' }}>糧 {faction.food.toLocaleString()}</span>
            <button type="button" className="btn btn-sm" onClick={onClose}>
              <X size={15} />
            </button>
          </div>
        </div>

        {/* 雙欄緊湊摘要條：左倉庫庫存 / 右本季糧市行情 */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1.15fr 1fr',
            gap: 8,
            padding: '7px 12px',
            background: 'rgba(14, 10, 6, 0.78)',
            borderBottom: '1px solid rgba(201, 162, 82, 0.28)',
            flexShrink: 0,
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', fontSize: 11.5 }}>
              <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#f0cf82' }}>
                <Package size={13} /> 庫存：
              </strong>
              {(['soldiers', 'horses', 'elephants', 'bows', 'siegeEngines', 'warships'] as const).map((k) => (
                <span
                  key={k}
                  style={{
                    padding: '1px 6px',
                    borderRadius: 4,
                    background: 'rgba(255,255,255,0.06)',
                    border: '1px solid rgba(201,162,82,0.2)',
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  {MILITARY_STOCK_LABELS[k]} <strong>{wh[k].toLocaleString()}</strong>
                </span>
              ))}
            </div>
            <div style={{ fontSize: 11, color: '#bba98b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              已存特產：
              {Object.keys(wh.specialties).length === 0
                ? '暫無'
                : Object.entries(wh.specialties).map(([sid, qty]) => (
                    <span key={sid} style={{ marginLeft: 6, color: '#ffe5a3' }}>
                      {SPECIALTIES[sid as SpecialtyId]?.name ?? sid}×{qty}
                    </span>
                  ))}
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 3,
              paddingLeft: 10,
              borderLeft: '1px solid rgba(201,162,82,0.24)',
              fontSize: 11.5,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
              <span>
                <strong style={{ color: '#f0c067' }}>本季糧市：</strong>
                <strong
                  style={{
                    color:
                      grainInfo.totalMultiplier > 1.05
                        ? '#ff9e80'
                        : grainInfo.totalMultiplier < 0.95
                          ? '#9cd177'
                          : '#ffe5a3',
                  }}
                >
                  ×{grainInfo.totalMultiplier.toFixed(2)}
                </strong>
              </span>
              <span style={{ fontVariantNumeric: 'tabular-nums' }}>
                買 <strong style={{ color: '#ffe375' }}>{formatUnitPrice(grainInfo.buyPrice)}</strong>
                {' ｜ '}
                賣 <strong style={{ color: '#9cd177' }}>{formatUnitPrice(grainInfo.sellPrice)}</strong> 金/石
              </span>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, alignItems: 'center' }}>
              {grainInfo.factors.map((f, idx) => {
                const isHigh = f.multiplier > 1.01;
                const isLow = f.multiplier < 0.99;
                return (
                  <span
                    key={`${f.label}_${idx}`}
                    style={{
                      fontSize: 10.5,
                      padding: '1px 5px',
                      borderRadius: 3,
                      background: isHigh ? 'rgba(229,115,115,0.18)' : isLow ? 'rgba(156,209,119,0.18)' : 'rgba(255,255,255,0.07)',
                      color: isHigh ? '#ffb3a7' : isLow ? '#b8e896' : '#e0d6c2',
                    }}
                  >
                    {f.label}×{f.multiplier.toFixed(2)}
                  </span>
                );
              })}
              {grainEvent && (
                <span style={{ fontSize: 10.5, color: grainEvent.kind === 'disaster' ? '#ff9e80' : '#9cd177', marginLeft: 4 }}>
                  {grainEvent.kind === 'disaster' ? '天災：' : '豐年：'}{grainEvent.description}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* 主表格區（一頁全覽） */}
        <div className="koei-pane">
          <div className="koei-table-wrap">
            <table className="koei-table">
              <thead>
                <tr>
                  <th>品項</th>
                  <th className="num">市集存貨</th>
                  <th className="num">本城／國庫</th>
                  <th className="num">買入價</th>
                  <th className="num">賣出價</th>
                  <th>數量與預估總價</th>
                  <th className="ctr" style={{ width: 120 }}>交易操作</th>
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((entry) => {
                  const key = `${entry.kind}_${entry.specialtyId ?? ''}`;
                  const qty = qtyMap[key] ?? defaultQtyFor(entry);
                  const owned = ownedForEntry(entry);
                  const foodBuy = entry.kind === 'food' ? estimateSegmentedFoodTrade(state, cityId, 'buy', qty) : null;
                  const foodSell = entry.kind === 'food' ? estimateSegmentedFoodTrade(state, cityId, 'sell', qty) : null;
                  const buyTotal = foodBuy ? foodBuy.total : Math.ceil(entry.buyPrice * qty);
                  const sellTotal = foodSell ? foodSell.total : Math.floor(entry.sellPrice * qty);
                  return (
                    <tr key={key} style={{ cursor: 'default' }}>
                      <td>
                        <strong style={{ fontSize: 12.5 }}>{entry.label}</strong>
                        {entry.reason && (
                          <span style={{ fontSize: 10.5, color: '#f5a599', marginLeft: 6 }}>{entry.reason}</span>
                        )}
                      </td>
                      <td className="num">{entry.stock.toLocaleString()} {entry.unit}</td>
                      <td className="num">{owned.toLocaleString()} {entry.unit}</td>
                      <td className="num" style={{ color: '#ffe375' }}>{formatUnitPrice(entry.buyPrice)} 金</td>
                      <td className="num" style={{ color: '#9cd177' }}>{formatUnitPrice(entry.sellPrice)} 金</td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <input
                            type="number"
                            min={1}
                            className="input-field"
                            style={{ width: 68, padding: '2px 5px', fontSize: 12 }}
                            value={qty}
                            onChange={(e) =>
                              setQtyMap((prev) => ({
                                ...prev,
                                [key]: Math.max(1, Number(e.target.value) || 1),
                              }))
                            }
                          />
                          {entry.kind === 'food' &&
                            [100, 500, 1000].map((preset) => (
                              <button
                                key={preset}
                                type="button"
                                className="koei-seal-btn"
                                style={{ padding: '1px 5px', fontSize: 10 }}
                                onClick={() => setQtyMap((prev) => ({ ...prev, [key]: preset }))}
                              >
                                {preset}
                              </button>
                            ))}
                          <span
                            style={{ fontSize: 11, color: '#c8b693', whiteSpace: 'nowrap' }}
                            title={
                              foodBuy && foodBuy.segments.length > 1
                                ? `大宗分段計價：均價 買 ${foodBuy.avgUnitPrice}／賣 ${foodSell?.avgUnitPrice} 金/石`
                                : undefined
                            }
                          >
                            買{buyTotal.toLocaleString()} / 賣{sellTotal.toLocaleString()}金
                            {foodBuy && foodBuy.segments.length > 1 ? ' (分段)' : ''}
                          </span>
                        </div>
                      </td>
                      <td className="ctr">
                        <div style={{ display: 'inline-flex', gap: 5 }}>
                          <button
                            type="button"
                            className="koei-seal-btn is-gold"
                            style={{ padding: '3px 9px', fontSize: 11 }}
                            disabled={!entry.available || entry.stock < qty || faction.gold < buyTotal}
                            onClick={() =>
                              onTrade(cityId, {
                                action: 'buy',
                                kind: entry.kind,
                                specialtyId: entry.specialtyId,
                                quantity: qty,
                              })
                            }
                          >
                            買入
                          </button>
                          <button
                            type="button"
                            className="koei-seal-btn"
                            style={{ padding: '3px 9px', fontSize: 11 }}
                            disabled={owned < qty || sellTotal <= 0}
                            onClick={() =>
                              onTrade(cityId, {
                                action: 'sell',
                                kind: entry.kind,
                                specialtyId: entry.specialtyId,
                                quantity: qty,
                              })
                            }
                          >
                            賣出
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {tab === 'specialty' && specTotalPages > 1 && (
            <div className="koei-pager">
              <span>第 {safeSpecPage + 1} / {specTotalPages} 頁（共 {filtered.length} 項特產）</span>
              <div className="koei-pager-btns">
                <button type="button" className="koei-seal-btn" style={{ padding: '2px 7px', fontSize: 11 }} disabled={safeSpecPage === 0} onClick={() => setSpecPage((p) => Math.max(0, p - 1))}>上頁</button>
                <button type="button" className="koei-seal-btn" style={{ padding: '2px 7px', fontSize: 11 }} disabled={safeSpecPage >= specTotalPages - 1} onClick={() => setSpecPage((p) => Math.min(specTotalPages - 1, p + 1))}>下頁</button>
              </div>
            </div>
          )}
        </div>

        <div className="koei-footer">
          <span>註：寶物不參與市集買賣，僅能透過歷史事件、低機率尋訪或戰場繳獲取得。糧食每 1,000 石分段計價。</span>
          <button type="button" className="btn btn-sm" onClick={onClose}>
            關閉
          </button>
        </div>
      </div>
    </div>
  );
};
