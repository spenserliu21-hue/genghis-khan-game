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
      <div className="modal-box modal-lg" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 820 }}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Store size={18} color="#f0c067" />
            <span>{city.name}・商行市集與城市倉庫</span>
          </div>
          <button type="button" className="btn btn-sm" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="modal-body" style={{ overflowY: 'auto', maxHeight: '72vh' }}>
          {/* 倉庫概覽 */}
          <div className="panel-card" style={{ marginBottom: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
              <strong style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13.5 }}>
                <Package size={15} color="#f0c067" /> 本城倉庫庫存
              </strong>
              <span style={{ fontSize: 12, color: '#ffe375' }}>
                國庫：金 {faction.gold.toLocaleString()} ｜ 糧 {faction.food.toLocaleString()}
              </span>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, fontSize: 12.5 }}>
              {(['soldiers', 'horses', 'elephants', 'bows', 'siegeEngines', 'warships'] as const).map((k) => (
                <span
                  key={k}
                  style={{
                    padding: '3px 9px',
                    borderRadius: 6,
                    background: 'rgba(255,255,255,0.06)',
                    border: '1px solid rgba(255,255,255,0.1)',
                  }}
                >
                  {MILITARY_STOCK_LABELS[k]}：<strong>{wh[k].toLocaleString()}</strong>
                </span>
              ))}
            </div>
            <div style={{ marginTop: 8, fontSize: 12, color: '#d8c298' }}>
              已存特產：
              {Object.keys(wh.specialties).length === 0
                ? ' 暫無'
                : Object.entries(wh.specialties).map(([sid, qty]) => (
                    <span key={sid} style={{ marginLeft: 8, color: '#ffe5a3' }}>
                      {SPECIALTIES[sid as SpecialtyId]?.name ?? sid} ×{qty}
                    </span>
                  ))}
            </div>
            <div style={{ marginTop: 4, fontSize: 11.5, color: '#a89677' }}>
              註：寶物不參與市集買賣，僅能透過歷史事件、低機率尋訪或戰場繳獲取得。
            </div>
          </div>

          <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
            <button
              type="button"
              className={`btn btn-sm ${tab === 'goods' ? 'btn-primary' : ''}`}
              onClick={() => setTab('goods')}
            >
              軍糧與軍備
            </button>
            <button
              type="button"
              className={`btn btn-sm ${tab === 'specialty' ? 'btn-primary' : ''}`}
              onClick={() => setTab('specialty')}
            >
              特產（加速軍工生產）
            </button>
          </div>

          {tab === 'goods' && (
            <div
              className="panel-card"
              style={{
                marginBottom: 10,
                padding: '8px 12px',
                borderColor:
                  grainEvent?.kind === 'disaster'
                    ? 'rgba(229,115,115,0.45)'
                    : grainEvent?.kind === 'bumper'
                      ? 'rgba(156,209,119,0.45)'
                      : undefined,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  fontSize: 12.5,
                }}
              >
                <span>
                  <strong style={{ color: '#f0c067' }}>本季糧市行情：</strong>
                  綜合倍率{' '}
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
                <span style={{ fontSize: 12 }}>
                  買入 <strong style={{ color: '#ffe375' }}>{formatUnitPrice(grainInfo.buyPrice)} 金/石</strong>
                  {' ｜ '}
                  賣出 <strong style={{ color: '#9cd177' }}>{formatUnitPrice(grainInfo.sellPrice)} 金/石</strong>
                </span>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
                {grainInfo.factors.map((f, idx) => {
                  const isHigh = f.multiplier > 1.01;
                  const isLow = f.multiplier < 0.99;
                  return (
                    <span
                      key={`${f.label}_${idx}`}
                      style={{
                        fontSize: 11,
                        padding: '2px 7px',
                        borderRadius: 4,
                        background: isHigh
                          ? 'rgba(229,115,115,0.18)'
                          : isLow
                            ? 'rgba(156,209,119,0.18)'
                            : 'rgba(255,255,255,0.08)',
                        border: `1px solid ${
                          isHigh
                            ? 'rgba(229,115,115,0.45)'
                            : isLow
                              ? 'rgba(156,209,119,0.45)'
                              : 'rgba(255,255,255,0.16)'
                        }`,
                        color: isHigh ? '#ffb3a7' : isLow ? '#b8e896' : '#e0d6c2',
                      }}
                    >
                      {f.label} ×{f.multiplier.toFixed(2)}
                    </span>
                  );
                })}
              </div>
              {grainEvent && (
                <div style={{ marginTop: 5, fontSize: 11.5, color: '#d8c298' }}>
                  {grainEvent.kind === 'disaster' ? '天災快報：' : '豐年快報：'}
                  {grainEvent.description}
                </div>
              )}
            </div>
          )}

          <table className="san11-picker-table">
            <thead>
              <tr>
                <th>品項</th>
                <th>市集存貨</th>
                <th>本城／國庫</th>
                <th>買入價</th>
                <th>賣出價</th>
                <th>數量</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((entry) => {
                const key = `${entry.kind}_${entry.specialtyId ?? ''}`;
                const qty = qtyMap[key] ?? defaultQtyFor(entry);
                const owned = ownedForEntry(entry);
                // H2：糧食買賣按 1,000 石分段計價，下單前顯示分段後均價與總價；
                // 其他品項價格固定，維持整筆計價。
                const foodBuy =
                  entry.kind === 'food' ? estimateSegmentedFoodTrade(state, cityId, 'buy', qty) : null;
                const foodSell =
                  entry.kind === 'food' ? estimateSegmentedFoodTrade(state, cityId, 'sell', qty) : null;
                const buyTotal = foodBuy ? foodBuy.total : Math.ceil(entry.buyPrice * qty);
                const sellTotal = foodSell ? foodSell.total : Math.floor(entry.sellPrice * qty);
                return (
                  <tr key={key}>
                    <td>
                      <strong>{entry.label}</strong>
                      {entry.reason && (
                        <div style={{ fontSize: 11, color: '#f5a599' }}>{entry.reason}</div>
                      )}
                    </td>
                    <td>{entry.stock.toLocaleString()} {entry.unit}</td>
                    <td>{owned.toLocaleString()} {entry.unit}</td>
                    <td style={{ color: '#ffe375' }}>{formatUnitPrice(entry.buyPrice)} 金</td>
                    <td style={{ color: '#9cd177' }}>{formatUnitPrice(entry.sellPrice)} 金</td>
                    <td>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                        <input
                          type="number"
                          min={1}
                          className="input-field"
                          style={{ width: 76, padding: '2px 6px' }}
                          value={qty}
                          onChange={(e) =>
                            setQtyMap((prev) => ({
                              ...prev,
                              [key]: Math.max(1, Number(e.target.value) || 1),
                            }))
                          }
                        />
                        {entry.kind === 'food' && (
                          <div style={{ display: 'flex', gap: 3 }}>
                            {[100, 500, 1000].map((preset) => (
                              <button
                                key={preset}
                                type="button"
                                className="btn btn-sm"
                                style={{ padding: '1px 4px', fontSize: 10 }}
                                onClick={() => setQtyMap((prev) => ({ ...prev, [key]: preset }))}
                              >
                                {preset}
                              </button>
                            ))}
                          </div>
                        )}
                        <div style={{ fontSize: 10.5, color: '#c8b693', whiteSpace: 'nowrap' }}>
                          買 {buyTotal.toLocaleString()} / 賣 {sellTotal.toLocaleString()} 金
                          {foodBuy && foodBuy.segments.length > 1 && (
                            <div>
                              大宗分段計價：均價 買 {foodBuy.avgUnitPrice}／賣 {foodSell?.avgUnitPrice} 金/石
                            </div>
                          )}
                        </div>
                      </div>
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: 5 }}>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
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
                          className="btn btn-sm"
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
      </div>
    </div>
  );
};
