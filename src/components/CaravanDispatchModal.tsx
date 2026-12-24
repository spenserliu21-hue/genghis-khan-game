import React, { useMemo, useState } from 'react';
import { Trash2, Truck, X } from 'lucide-react';
import { CULTURES } from '../data/cultures';
import {
  CARAVAN_COST,
  CULTURE_AXIS_LABELS,
  CULTURE_AXIS_ORDER,
  SPECIALTIES,
} from '../data/trade';
import { estimateCaravanTrade, getCityAvailableCargos } from '../engine/gameEngine';
import type { GameState, SpecialtyId } from '../types/game';

interface CaravanDispatchModalProps {
  state: GameState;
  cityId: string;
  onDispatchCaravan: (
    homeCityId: string,
    targetCityId: string,
    cargoSpecialtyId?: SpecialtyId
  ) => void;
  onCancelCaravan: (caravanId: string) => void;
  onClose: () => void;
}

export const CaravanDispatchModal: React.FC<CaravanDispatchModalProps> = ({
  state,
  cityId,
  onDispatchCaravan,
  onCancelCaravan,
  onClose,
}) => {
  const city = state.cities[cityId];
  const faction = state.factions[state.playerFactionId];

  const availableCargos = useMemo(
    () => (city ? getCityAvailableCargos(state, cityId) : []),
    [state, city, cityId]
  );

  const [selectedCargoId, setSelectedCargoId] = useState<SpecialtyId | undefined>(
    () => availableCargos[0] ?? city?.specialtyId
  );

  const effectiveCargoId =
    selectedCargoId && availableCargos.includes(selectedCargoId)
      ? selectedCargoId
      : (availableCargos[0] ?? city?.specialtyId ?? 'frontier_goods');

  const targets = useMemo(() => {
    if (!city) return [];
    return Object.values(state.cities)
      .filter((c) => c.id !== cityId)
      .map((c) => ({
        city: c,
        est: estimateCaravanTrade(state, cityId, c.id, effectiveCargoId),
      }))
      .sort((a, b) => {
        if (a.est.reachable !== b.est.reachable) return a.est.reachable ? -1 : 1;
        return b.est.estimatedGoldPerTrip - a.est.estimatedGoldPerTrip;
      });
  }, [state, city, cityId, effectiveCargoId]);

  const [selectedTargetId, setSelectedTargetId] = useState<string>(
    () => targets.find((t) => t.est.reachable)?.city.id ?? targets[0]?.city.id ?? ''
  );

  if (!city || !faction) return null;

  const effectiveTargetId =
    targets.some((t) => t.city.id === selectedTargetId)
      ? selectedTargetId
      : (targets.find((t) => t.est.reachable)?.city.id ?? '');

  const currentTarget = targets.find((t) => t.city.id === effectiveTargetId);
  const est = currentTarget?.est;

  const factionCaravans = Object.values(state.caravans).filter(
    (c) => c.factionId === state.playerFactionId
  );
  const cityCaravans = factionCaravans.filter((c) => c.homeCityId === cityId);

  const canAfford = faction.gold >= CARAVAN_COST.gold && faction.food >= CARAVAN_COST.food;
  const underCap = factionCaravans.length < CARAVAN_COST.maxPerFaction;
  const canDispatch = Boolean(effectiveTargetId && est?.reachable && canAfford && underCap);

  const blockReason = !underCap
    ? `商隊數量已達上限（${factionCaravans.length}/${CARAVAN_COST.maxPerFaction}）`
    : !canAfford
      ? `資源不足（需要 金 ${CARAVAN_COST.gold}・糧 ${CARAVAN_COST.food}）`
      : !est?.reachable
        ? '目前無可抵達的陸海商路'
        : null;

  const gainsText = est
    ? CULTURE_AXIS_ORDER.filter((ax) => (est.cultureGains[ax] ?? 0) > 0)
        .map((ax) => `${CULTURE_AXIS_LABELS[ax]} +${est.cultureGains[ax]}`)
        .join('・')
    : '';

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        style={{ maxWidth: 680, width: '94vw' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Truck size={18} color="#ffd670" />
            <h2 style={{ margin: 0 }}>{city.name}・商隊組隊與派遣</h2>
          </div>
          <button type="button" className="btn btn-sm btn-icon" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 8,
              padding: '8px 10px',
              borderRadius: 6,
              background: 'rgba(255,255,255,0.04)',
              border: '1px solid rgba(201,162,82,0.28)',
              fontSize: 12,
              color: '#e5d4b2',
            }}
          >
            <span>
              出發地：<strong>{city.name}</strong>（{CULTURES[city.culture]?.shortName}・本產{' '}
              {SPECIALTIES[city.specialtyId]?.name ?? city.specialtyId}）
            </span>
            <span>
              商隊編制：<strong>{factionCaravans.length}</strong> / {CARAVAN_COST.maxPerFaction}
            </span>
            <span>
              費用：金 {CARAVAN_COST.gold}・糧 {CARAVAN_COST.food}
            </span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div>
              <label style={{ display: 'block', fontSize: 12, color: '#cbb58c', marginBottom: 4 }}>
                選擇載運特產貨物
              </label>
              <select
                className="input-field"
                style={{ width: '100%' }}
                value={effectiveCargoId}
                onChange={(e) => setSelectedCargoId(e.target.value as SpecialtyId)}
              >
                {availableCargos.map((cid) => {
                  const sp = SPECIALTIES[cid];
                  const mult = state.market.priceMultipliers[cid] ?? 1;
                  return (
                    <option key={cid} value={cid}>
                      {sp?.name ?? cid}（市價 ×{mult.toFixed(2)}）
                    </option>
                  );
                })}
              </select>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12, color: '#cbb58c', marginBottom: 4 }}>
                選擇目的地都市（依預估利潤排序）
              </label>
              <select
                className="input-field"
                style={{ width: '100%' }}
                value={effectiveTargetId}
                onChange={(e) => setSelectedTargetId(e.target.value)}
              >
                {targets.map(({ city: tc, est: tEst }) => (
                  <option key={tc.id} value={tc.id} disabled={!tEst.reachable}>
                    {tc.name}（{CULTURES[tc.culture]?.shortName}）
                    {tEst.reachable
                      ? `・約 +${tEst.estimatedGoldPerTrip} 金 / ${tEst.estimatedOneWayTurns} 回合${tEst.isCrossCulture ? '・跨文化' : ''}`
                      : '・無法抵達'}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {est && currentTarget && (
            <div
              style={{
                padding: '10px 12px',
                borderRadius: 8,
                background: est.isCrossCulture
                  ? 'rgba(201,162,82,0.1)'
                  : 'rgba(255,255,255,0.035)',
                border: `1px solid ${est.isCrossCulture ? 'rgba(240,198,105,0.5)' : 'rgba(201,162,82,0.28)'}`,
                fontSize: 12.5,
                lineHeight: 1.7,
              }}
            >
              <div style={{ fontWeight: 700, color: '#f3d48c' }}>
                即時貿易試算：{city.name} → {currentTarget.city.name}
                {est.isCrossCulture && (
                  <span style={{ marginLeft: 8, fontSize: 11, color: '#8be09e' }}>
                    ★ 跨文化貿易加成
                  </span>
                )}
              </div>
              <div>
                貨物：<strong>{SPECIALTIES[effectiveCargoId]?.name ?? effectiveCargoId}</strong>
                （市價 ×{est.marketMultiplier.toFixed(2)}）・單程約{' '}
                <strong>{est.estimatedOneWayTurns}</strong> 回合（路徑 {est.pathLength} 格）
              </div>
              <div>
                預估單趟收益：<strong style={{ color: '#ffe078' }}>+{est.estimatedGoldPerTrip} 金</strong>
                {gainsText ? ` ｜ 回程文化傳播：${gainsText}` : ''}
              </div>
            </div>
          )}

          {cityCaravans.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ fontSize: 12, color: '#cbb58c', fontWeight: 700 }}>
                自「{city.name}」出發的現役商隊（{cityCaravans.length}）
              </div>
              {cityCaravans.map((cv) => (
                <div
                  key={cv.id}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '6px 10px',
                    borderRadius: 6,
                    background: 'rgba(255,255,255,0.04)',
                    border: '1px solid rgba(201,162,82,0.22)',
                    fontSize: 12,
                  }}
                >
                  <span>
                    {cv.name}（{SPECIALTIES[cv.cargoSpecialtyId]?.name ?? cv.cargoSpecialtyId} →{' '}
                    {state.cities[cv.targetCityId]?.name ?? cv.targetCityId}）
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => onCancelCaravan(cv.id)}
                  >
                    <Trash2 size={12} /> 召回
                  </button>
                </div>
              ))}
            </div>
          )}

          {blockReason && (
            <div style={{ fontSize: 12, color: '#f5a599', fontWeight: 700 }}>{blockReason}</div>
          )}
        </div>

        <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="btn" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!canDispatch}
            onClick={() => {
              if (!canDispatch) return;
              onDispatchCaravan(cityId, effectiveTargetId, effectiveCargoId);
              onClose();
            }}
          >
            決定派遣商隊
          </button>
        </div>
      </div>
    </div>
  );
};
