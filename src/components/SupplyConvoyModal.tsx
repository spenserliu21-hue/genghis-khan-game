import React, { useMemo, useState } from 'react';
import { Truck, X } from 'lucide-react';
import { SPECIALTIES } from '../data/trade';
import { findIdleGeneralsAtCity } from '../engine/gameEngine';
import {
  ensureCityWarehouse,
  getCargoWeight,
  getConvoyCapacity,
  hasAnyCargo,
} from '../engine/militaryLogistics';
import type { GameState, SpecialtyId, SupplyCargo } from '../types/game';

interface SupplyConvoyModalProps {
  state: GameState;
  originCityId: string;
  onDispatch: (params: {
    originCityId: string;
    targetCityId: string;
    generalId: string;
    cargo: SupplyCargo;
    afterArrival: 'stay' | 'return';
    recurring?: boolean;
  }) => void;
  onCancelConvoy: (convoyId: string) => void;
  onClose: () => void;
}

export const SupplyConvoyModal: React.FC<SupplyConvoyModalProps> = ({
  state,
  originCityId,
  onDispatch,
  onCancelConvoy,
  onClose,
}) => {
  const origin = state.cities[originCityId];
  const faction = state.factions[state.playerFactionId];
  const otherCities = useMemo(
    () =>
      Object.values(state.cities).filter(
        (c) => c.factionId === state.playerFactionId && c.id !== originCityId
      ),
    [state.cities, state.playerFactionId, originCityId]
  );
  const idleGenerals = useMemo(
    () => findIdleGeneralsAtCity(state, originCityId),
    [state, originCityId]
  );
  const wh = useMemo(() => (origin ? ensureCityWarehouse(origin) : null), [origin]);

  const [targetCityId, setTargetCityId] = useState(otherCities[0]?.id ?? '');
  const [generalId, setGeneralId] = useState(idleGenerals[0]?.id ?? '');
  const [afterArrival, setAfterArrival] = useState<'stay' | 'return'>('return');
  const [recurring, setRecurring] = useState(false);
  const [cargo, setCargo] = useState<SupplyCargo>({
    gold: 0,
    food: 0,
    soldiers: 0,
    horses: 0,
    elephants: 0,
    bows: 0,
    siegeEngines: 0,
    warships: 0,
    specialties: {},
  });

  if (!origin || !faction || !wh) return null;

  const capacity = generalId ? getConvoyCapacity(state, generalId) : 0;
  const weight = getCargoWeight(cargo);
  const overWeight = weight > capacity;
  const myConvoys = Object.values(state.supplyConvoys ?? {}).filter(
    (cv) => cv.factionId === state.playerFactionId
  );

  const setNum = (key: keyof Omit<SupplyCargo, 'specialties'>, raw: number) => {
    setCargo((prev) => ({ ...prev, [key]: Math.max(0, Math.floor(raw || 0)) }));
  };

  const canSend =
    Boolean(targetCityId) &&
    Boolean(generalId) &&
    hasAnyCargo(cargo) &&
    !overWeight;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-box modal-lg" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 800 }}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Truck size={18} color="#f0c067" />
            <span>{origin.name}・同勢力輜重運兵輸送</span>
          </div>
          <button type="button" className="btn btn-sm" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="modal-body" style={{ overflowY: 'auto', maxHeight: '72vh' }}>
          {otherCities.length === 0 ? (
            <div style={{ color: '#bba98b', fontSize: 13 }}>
              尚無其他同勢力都市可作為輸送目的地。
            </div>
          ) : (
            <div className="panel-card" style={{ marginBottom: 12 }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 10 }}>
                <label style={{ fontSize: 12.5 }}>
                  目標都市
                  <select
                    className="input-field"
                    style={{ width: '100%', marginTop: 4 }}
                    value={targetCityId}
                    onChange={(e) => setTargetCityId(e.target.value)}
                  >
                    {otherCities.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}（Lv.{c.scale}）
                      </option>
                    ))}
                  </select>
                </label>
                <label style={{ fontSize: 12.5 }}>
                  押運武將（閒置）
                  <select
                    className="input-field"
                    style={{ width: '100%', marginTop: 4 }}
                    value={generalId}
                    onChange={(e) => setGeneralId(e.target.value)}
                  >
                    {idleGenerals.length === 0 && <option value="">無閒置武將</option>}
                    {idleGenerals.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}（載重上限 {getConvoyCapacity(state, g.id).toLocaleString()}）
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8, marginBottom: 10, fontSize: 12 }}>
                <label>
                  金錢（庫 {faction.gold}）
                  <input type="number" min={0} max={faction.gold} className="input-field" style={{ width: '100%' }} value={cargo.gold} onChange={(e) => setNum('gold', Number(e.target.value))} />
                </label>
                <label>
                  軍糧（庫 {faction.food}）
                  <input type="number" min={0} max={faction.food} className="input-field" style={{ width: '100%' }} value={cargo.food} onChange={(e) => setNum('food', Number(e.target.value))} />
                </label>
                <label>
                  常備兵（庫 {wh.soldiers}）
                  <input type="number" min={0} max={wh.soldiers} className="input-field" style={{ width: '100%' }} value={cargo.soldiers} onChange={(e) => setNum('soldiers', Number(e.target.value))} />
                </label>
                <label>
                  戰馬（庫 {wh.horses}）
                  <input type="number" min={0} max={wh.horses} className="input-field" style={{ width: '100%' }} value={cargo.horses} onChange={(e) => setNum('horses', Number(e.target.value))} />
                </label>
                <label>
                  戰象（庫 {wh.elephants}）
                  <input type="number" min={0} max={wh.elephants} className="input-field" style={{ width: '100%' }} value={cargo.elephants} onChange={(e) => setNum('elephants', Number(e.target.value))} />
                </label>
                <label>
                  弓弩（庫 {wh.bows}）
                  <input type="number" min={0} max={wh.bows} className="input-field" style={{ width: '100%' }} value={cargo.bows} onChange={(e) => setNum('bows', Number(e.target.value))} />
                </label>
                <label>
                  攻城器械（庫 {wh.siegeEngines}）
                  <input type="number" min={0} max={wh.siegeEngines} className="input-field" style={{ width: '100%' }} value={cargo.siegeEngines} onChange={(e) => setNum('siegeEngines', Number(e.target.value))} />
                </label>
                <label>
                  戰艦（庫 {wh.warships}）
                  <input type="number" min={0} max={wh.warships} className="input-field" style={{ width: '100%' }} value={cargo.warships} onChange={(e) => setNum('warships', Number(e.target.value))} />
                </label>
              </div>

              {Object.keys(wh.specialties).length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 10, fontSize: 12 }}>
                  {(Object.entries(wh.specialties) as Array<[SpecialtyId, number]>).map(([sid, qty]) => (
                    <label key={sid} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      {SPECIALTIES[sid]?.name ?? sid}（庫{qty}）：
                      <input
                        type="number"
                        min={0}
                        max={qty}
                        className="input-field"
                        style={{ width: 52, padding: '2px 4px' }}
                        value={cargo.specialties?.[sid] ?? 0}
                        onChange={(e) =>
                          setCargo((prev) => ({
                            ...prev,
                            specialties: {
                              ...(prev.specialties ?? {}),
                              [sid]: Math.max(0, Math.min(qty, Math.floor(Number(e.target.value) || 0))),
                            },
                          }))
                        }
                      />
                    </label>
                  ))}
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <div style={{ display: 'flex', gap: 12, fontSize: 12, alignItems: 'center' }}>
                  <span style={{ color: overWeight ? '#ff9d90' : '#ffe375' }}>
                    載重：{weight.toLocaleString()} / {capacity.toLocaleString()}
                  </span>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <input type="radio" checked={afterArrival === 'return'} onChange={() => setAfterArrival('return')} />
                    卸貨後返程
                  </label>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <input type="radio" checked={afterArrival === 'stay'} disabled={recurring} onChange={() => setAfterArrival('stay')} />
                    武將留駐
                  </label>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <input
                      type="checkbox"
                      checked={recurring}
                      onChange={(e) => {
                        setRecurring(e.target.checked);
                        if (e.target.checked) setAfterArrival('return');
                      }}
                    />
                    定期補給線
                  </label>
                </div>
                <button
                  type="button"
                  className="btn san11-confirm-btn"
                  disabled={!canSend}
                  onClick={() =>
                    onDispatch({
                      originCityId,
                      targetCityId,
                      generalId,
                      cargo,
                      afterArrival,
                      recurring,
                    })
                  }
                >
                  決定出隊
                </button>
              </div>
            </div>
          )}

          {/* 在途輸送隊列表 */}
          <div className="panel-card">
            <strong style={{ fontSize: 13.5 }}>在途輜重輸送隊（{myConvoys.length}）</strong>
            {myConvoys.length === 0 ? (
              <div style={{ fontSize: 12, color: '#bba98b', marginTop: 6 }}>
                目前無在途輸送隊。敵軍輕騎攔截輸送隊將劫奪 60% 輜重，行經前線請留意護航。
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 8 }}>
                {myConvoys.map((cv) => (
                  <div
                    key={cv.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      fontSize: 12,
                      padding: '6px 8px',
                      borderRadius: 6,
                      background: 'rgba(255,255,255,0.05)',
                    }}
                  >
                    <span>
                      <strong>{cv.name}</strong>（{state.generals[cv.generalId]?.name ?? '武將'}・
                      {cv.direction === 'outbound' ? '去程' : '返程'}
                      {cv.recurring ? '・定期' : ''}・位置 ({cv.col},{cv.row})）
                    </span>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => onCancelConvoy(cv.id)}
                    >
                      撤銷返還
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
