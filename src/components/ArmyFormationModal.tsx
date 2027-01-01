import React, { useMemo, useState } from 'react';
import { Crown, Ship, Sparkles, Swords, Users, X } from 'lucide-react';
import { CULTURAL_UNIT_ORDER, UNIT_COSTS } from '../data/cultures';
import { isUnitUnlockedForFaction } from '../engine/cultureTree';
import {
  ARMY_SLOT_LABELS,
  formArmyCorps,
  getDivisionMaxSoldiers,
  previewArmyFormation,
  SUB_DIVISION_SLOTS,
  type ArmyDivisionDraft,
  type ArmyFormationDraft,
} from '../engine/armyCorps';
import { findIdleGeneralsAtCity } from '../engine/gameEngine';
import { ensureCityWarehouse, isPortOrRiverCity } from '../engine/militaryLogistics';
import type { ArmySlotRole, GameState, UnitType } from '../types/game';
import { assetUrl } from '../utils/assetPath';

interface ArmyFormationModalProps {
  state: GameState;
  cityId: string;
  onFormed: (nextState: GameState, unitId?: string) => void;
  onClose: () => void;
  onNotify: (text: string, kind?: 'info' | 'error') => void;
}

const COMBAT_TYPES = CULTURAL_UNIT_ORDER.filter((t) => t !== 'worker');

export const ArmyFormationModal: React.FC<ArmyFormationModalProps> = ({
  state,
  cityId,
  onFormed,
  onClose,
  onNotify,
}) => {
  const city = state.cities[cityId];
  const faction = state.factions[state.playerFactionId];
  const idleGenerals = useMemo(
    () => findIdleGeneralsAtCity(state, cityId),
    [state, cityId]
  );
  const wh = useMemo(() => (city ? ensureCityWarehouse(city) : null), [city]);
  const isPort = useMemo(() => isPortOrRiverCity(state, cityId), [state, cityId]);

  const unlockedTypes = useMemo(() => {
    if (!city) return ['scout' as UnitType];
    const list = COMBAT_TYPES.filter((t) => {
      if (t === 'warship' && !isPort) return false;
      return isUnitUnlockedForFaction(state, city.factionId, t);
    });
    return list.length > 0 ? list : ['scout' as UnitType];
  }, [state, city, isPort]);

  const defaultUnitType: UnitType = unlockedTypes.includes('mongol_light_cav')
    ? 'mongol_light_cav'
    : unlockedTypes.includes('chinese_heavy_inf')
      ? 'chinese_heavy_inf'
      : unlockedTypes[0];

  const [corpsName, setCorpsName] = useState('');
  const [cmdGenId, setCmdGenId] = useState(idleGenerals[0]?.id ?? '');
  const [cmdType, setCmdType] = useState<UnitType>(defaultUnitType);
  const [cmdSoldiers, setCmdSoldiers] = useState(1000);
  const [strategistId, setStrategistId] = useState('');
  const [equipTransportShips, setEquipTransportShips] = useState(false);

  const [subSlots, setSubSlots] = useState<
    Record<
      Exclude<ArmySlotRole, 'commander'>,
      { generalId: string; unitType: UnitType; soldiers: number }
    >
  >({
    vanguard: { generalId: '', unitType: defaultUnitType, soldiers: 1000 },
    left: { generalId: '', unitType: defaultUnitType, soldiers: 1000 },
    right: { generalId: '', unitType: defaultUnitType, soldiers: 1000 },
    rear: { generalId: '', unitType: defaultUnitType, soldiers: 1000 },
  });

  const usedIds = useMemo(() => {
    const s = new Set<string>();
    if (cmdGenId) s.add(cmdGenId);
    if (strategistId) s.add(strategistId);
    for (const k of SUB_DIVISION_SLOTS) {
      if (subSlots[k].generalId) s.add(subSlots[k].generalId);
    }
    return s;
  }, [cmdGenId, strategistId, subSlots]);

  const draft: ArmyFormationDraft = useMemo(() => {
    const divisions: ArmyDivisionDraft[] = [];
    for (const slot of SUB_DIVISION_SLOTS) {
      const s = subSlots[slot];
      if (!s.generalId) continue;
      divisions.push({
        slot,
        generalId: s.generalId,
        unitType: s.unitType,
        soldiers: s.soldiers,
      });
    }
    return {
      cityId,
      name: corpsName.trim() || undefined,
      commander: { generalId: cmdGenId, unitType: cmdType, soldiers: cmdSoldiers },
      strategistId: strategistId || null,
      divisions,
      equipTransportShips,
    };
  }, [cityId, corpsName, cmdGenId, cmdType, cmdSoldiers, strategistId, subSlots, equipTransportShips]);

  const preview = useMemo(() => previewArmyFormation(state, draft), [state, draft]);

  if (!city || !faction || !wh) return null;

  const cmdGen = cmdGenId ? state.generals[cmdGenId] : null;
  const stratGen = strategistId ? state.generals[strategistId] : null;
  const cmdMax = cmdGenId ? getDivisionMaxSoldiers(state, cmdGenId, true) : 1000;
  const totalShipsNeed = preview.equipmentCost.warships + preview.equipmentCost.transportShips;

  const handleConfirm = () => {
    const res = formArmyCorps(state, draft);
    if (!res.ok) {
      onNotify(res.error ?? '軍團編組失敗', 'error');
      return;
    }
    onFormed(res.state, res.unitId);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="koei-modal" onClick={(e) => e.stopPropagation()}>
        {/* 頂部軍帳列：名稱與渡海直接併入 */}
        <div className="koei-header">
          <div className="koei-header-left">
            <div className="koei-title">
              <Swords size={16} color="#f5ce72" />
              {city.name}・一軍六部編組
            </div>
            <input
              className="input-field"
              style={{ width: 170, padding: '3px 7px', fontSize: 12 }}
              placeholder="軍團名稱（預設主帥）"
              value={corpsName}
              onChange={(e) => setCorpsName(e.target.value)}
            />
            {isPort && (
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11.5, color: '#9ee8ff', cursor: 'pointer', whiteSpace: 'nowrap' }}>
                <input
                  type="checkbox"
                  checked={equipTransportShips}
                  onChange={(e) => setEquipTransportShips(e.target.checked)}
                />
                <Ship size={13} /> 配發運兵船渡海（5艦/千人）
              </label>
            )}
          </div>
          <div className="koei-header-right">
            <span className="koei-meta-pill">閒置武將 {idleGenerals.length}</span>
            <button type="button" className="btn btn-sm" onClick={onClose}>
              <X size={15} />
            </button>
          </div>
        </div>

        {/* 雙欄即時試算與軍庫狀態列 */}
        <div
          className="koei-topbar"
          style={{
            justifyContent: 'space-between',
            background: !preview.allowed ? 'rgba(130, 42, 34, 0.25)' : 'rgba(26, 42, 22, 0.35)',
          }}
        >
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, fontSize: 12, fontVariantNumeric: 'tabular-nums' }}>
            <span>總兵力：<strong style={{ color: '#ffe294' }}>{preview.totalSoldiers.toLocaleString()}</strong></span>
            <span>移動力：<strong>{preview.maxAp} AP</strong> <span style={{ color: '#a89677', fontSize: 11 }}>({UNIT_COSTS[preview.bottleneckUnitType]?.label})</span></span>
            <span>軍師 CP：<strong>{preview.cp.cpMax} (+{preview.cp.cpRegen}/回)</strong></span>
            <span>開拔：<strong style={{ color: '#ffe294' }}>金{preview.goldCost}・糧{preview.foodCost}</strong></span>
            {preview.synergies.length > 0 && (
              <span style={{ color: '#ffe375' }}>
                <Sparkles size={11} style={{ verticalAlign: '-1px' }} /> {preview.synergies.map((s) => `${s.label}+${s.bonusPct}%`).join('・')}
              </span>
            )}
            {preview.canCrossOcean && (
              <span style={{ color: '#8ce6ff' }}>
                <Ship size={11} style={{ verticalAlign: '-1px' }} /> 可渡海
              </span>
            )}
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 11.5, fontVariantNumeric: 'tabular-nums' }}>
            <span style={{ color: wh.soldiers < preview.totalSoldiers ? '#ff9d90' : '#cfe3c0' }}>兵 {preview.totalSoldiers}/{wh.soldiers}</span>
            <span style={{ color: wh.horses < preview.equipmentCost.horses ? '#ff9d90' : '#cfe3c0' }}>馬 {preview.equipmentCost.horses}/{wh.horses}</span>
            <span style={{ color: wh.elephants < preview.equipmentCost.elephants ? '#ff9d90' : '#cfe3c0' }}>象 {preview.equipmentCost.elephants}/{wh.elephants}</span>
            <span style={{ color: wh.bows < preview.equipmentCost.bows ? '#ff9d90' : '#cfe3c0' }}>弓 {preview.equipmentCost.bows}/{wh.bows}</span>
            <span style={{ color: wh.siegeEngines < preview.equipmentCost.siegeEngines ? '#ff9d90' : '#cfe3c0' }}>械 {preview.equipmentCost.siegeEngines}/{wh.siegeEngines}</span>
            <span style={{ color: wh.warships < totalShipsNeed ? '#ff9d90' : '#cfe3c0' }}>艦 {totalShipsNeed}/{wh.warships}</span>
          </div>
        </div>

        {/* 3×2 固定六部陣型格 */}
        <div className="koei-pane">
          {!preview.allowed && preview.reason && (
            <div style={{ padding: '4px 9px', borderRadius: 4, fontSize: 12, color: '#ffb4a8', background: 'rgba(182,66,54,0.2)', border: '1px solid rgba(225,115,100,0.45)', flexShrink: 0 }}>
              {preview.reason}
            </div>
          )}

          <div className="koei-cmd-grid-3">
            {/* 1. 中軍主帥 */}
            <div className="koei-slot-card is-commander">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 5, color: '#ffe08a', fontWeight: 700, fontSize: 12.5 }}>
                  <Crown size={14} /> {ARMY_SLOT_LABELS.commander}（必填）
                </div>
                <span style={{ fontSize: 10.5, color: '#d8c298' }}>上限 {cmdMax.toLocaleString()}</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                {cmdGen && (
                  <img
                    src={cmdGen.portraitUrl}
                    alt={cmdGen.name}
                    style={{ width: 34, height: 34, borderRadius: 4, objectFit: 'cover', border: '1px solid #e4be63', flexShrink: 0 }}
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).src = assetUrl('/assets/portraits/custom/custom_01.svg');
                    }}
                  />
                )}
                <select
                  className="input-field"
                  style={{ flex: 1, minWidth: 0, fontSize: 12, padding: '4px 6px' }}
                  value={cmdGenId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setCmdGenId(id);
                    if (id) {
                      const max = getDivisionMaxSoldiers(state, id, true);
                      setCmdSoldiers((cur) => Math.min(Math.max(500, cur), max));
                    }
                  }}
                >
                  {idleGenerals.length === 0 && <option value="">無閒置武將（禁無名副官）</option>}
                  {idleGenerals.map((g) => (
                    <option key={g.id} value={g.id} disabled={g.id !== cmdGenId && usedIds.has(g.id)}>
                      {g.name}（統{g.leadership} 武{g.combat} 智{g.intellect}・上限{getDivisionMaxSoldiers(state, g.id, true)}）
                    </option>
                  ))}
                </select>
              </div>
              <div style={{ display: 'flex', gap: 5, alignItems: 'center' }}>
                <select
                  className="input-field"
                  style={{ flex: 1, minWidth: 0, fontSize: 11.5, padding: '3px 5px' }}
                  value={cmdType}
                  onChange={(e) => setCmdType(e.target.value as UnitType)}
                >
                  {unlockedTypes.map((t) => (
                    <option key={t} value={t}>
                      {UNIT_COSTS[t].label}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={500}
                  max={cmdMax}
                  step={100}
                  className="input-field"
                  style={{ width: 72, fontSize: 11.5, padding: '3px 5px' }}
                  value={cmdSoldiers}
                  onChange={(e) => setCmdSoldiers(Math.max(500, Math.min(cmdMax, Number(e.target.value) || 500)))}
                />
                <button
                  type="button"
                  className="koei-seal-btn"
                  style={{ padding: '3px 7px', fontSize: 10.5 }}
                  onClick={() => setCmdSoldiers(cmdMax)}
                >
                  滿編
                </button>
              </div>
              <input
                type="range"
                min={500}
                max={cmdMax}
                step={100}
                style={{ width: '100%' }}
                value={cmdSoldiers}
                onChange={(e) => setCmdSoldiers(Number(e.target.value))}
              />
            </div>

            {/* 2. 隨軍軍師 */}
            <div className="koei-slot-card is-strategist">
              <div style={{ display: 'flex', alignItems: 'center', gap: 5, color: '#9ed8ff', fontWeight: 700, fontSize: 12.5 }}>
                <Sparkles size={14} /> 隨軍軍師（選配・CP 與奇謀）
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                {stratGen && (
                  <img
                    src={stratGen.portraitUrl}
                    alt={stratGen.name}
                    style={{ width: 34, height: 34, borderRadius: 4, objectFit: 'cover', border: '1px solid #7ec8f5', flexShrink: 0 }}
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).src = assetUrl('/assets/portraits/custom/custom_01.svg');
                    }}
                  />
                )}
                <select
                  className="input-field"
                  style={{ flex: 1, minWidth: 0, fontSize: 12, padding: '4px 6px' }}
                  value={strategistId}
                  onChange={(e) => setStrategistId(e.target.value)}
                >
                  <option value="">（不配軍師：CP 3 / +1）</option>
                  {idleGenerals.map((g) => (
                    <option key={g.id} value={g.id} disabled={g.id !== strategistId && usedIds.has(g.id)}>
                      {g.name}（智{g.intellect}・{g.traits.slice(0, 2).join('・') || '無特技'}）
                    </option>
                  ))}
                </select>
              </div>
              <div
                style={{
                  fontSize: 11.5,
                  color: '#cde2f5',
                  lineHeight: 1.5,
                  padding: '5px 8px',
                  borderRadius: 4,
                  background: 'rgba(10, 20, 32, 0.45)',
                  border: '1px solid rgba(130, 200, 255, 0.22)',
                  flex: 1,
                }}
              >
                <div>已解鎖奇謀：{preview.cp.unlockedTactics.join('、')}</div>
                {preview.cp.counterChancePct > 0 && (
                  <div style={{ color: '#9ee8ff', marginTop: 2 }}>
                    看破反制率：{preview.cp.counterChancePct}%
                  </div>
                )}
              </div>
            </div>

            {/* 3-6. 四部曲 */}
            {SUB_DIVISION_SLOTS.map((slot) => {
              const cur = subSlots[slot];
              const subGen = cur.generalId ? state.generals[cur.generalId] : null;
              const max = cur.generalId ? getDivisionMaxSoldiers(state, cur.generalId, false) : 1000;
              return (
                <div key={slot} className="koei-slot-card">
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontWeight: 700, fontSize: 12.5, color: '#f0e0bd' }}>
                      <Users size={13} color="#d8c298" /> {ARMY_SLOT_LABELS[slot]}（選配）
                    </div>
                    {cur.generalId && (
                      <span style={{ fontSize: 10.5, color: '#b7a37f' }}>上限 {max.toLocaleString()}</span>
                    )}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                    {subGen && (
                      <img
                        src={subGen.portraitUrl}
                        alt={subGen.name}
                        style={{ width: 34, height: 34, borderRadius: 4, objectFit: 'cover', border: '1px solid rgba(201,162,82,0.55)', flexShrink: 0 }}
                        onError={(e) => {
                          (e.currentTarget as HTMLImageElement).src = assetUrl('/assets/portraits/custom/custom_01.svg');
                        }}
                      />
                    )}
                    <select
                      className="input-field"
                      style={{ flex: 1, minWidth: 0, fontSize: 12, padding: '4px 6px' }}
                      value={cur.generalId}
                      onChange={(e) => {
                        const gid = e.target.value;
                        setSubSlots((prev) => ({
                          ...prev,
                          [slot]: {
                            ...prev[slot],
                            generalId: gid,
                            soldiers: gid
                              ? Math.min(Math.max(500, prev[slot].soldiers), getDivisionMaxSoldiers(state, gid, false))
                              : 1000,
                          },
                        }));
                      }}
                    >
                      <option value="">（空缺）</option>
                      {idleGenerals.map((g) => (
                        <option key={g.id} value={g.id} disabled={g.id !== cur.generalId && usedIds.has(g.id)}>
                          {g.name}（統{g.leadership} 武{g.combat}・上限{getDivisionMaxSoldiers(state, g.id, false)}）
                        </option>
                      ))}
                    </select>
                  </div>
                  {cur.generalId ? (
                    <>
                      <div style={{ display: 'flex', gap: 5, alignItems: 'center' }}>
                        <select
                          className="input-field"
                          style={{ flex: 1, minWidth: 0, fontSize: 11.5, padding: '3px 5px' }}
                          value={cur.unitType}
                          onChange={(e) =>
                            setSubSlots((prev) => ({
                              ...prev,
                              [slot]: { ...prev[slot], unitType: e.target.value as UnitType },
                            }))
                          }
                        >
                          {unlockedTypes.map((t) => (
                            <option key={t} value={t}>
                              {UNIT_COSTS[t].label}
                            </option>
                          ))}
                        </select>
                        <input
                          type="number"
                          min={500}
                          max={max}
                          step={100}
                          className="input-field"
                          style={{ width: 70, fontSize: 11.5, padding: '3px 5px' }}
                          value={cur.soldiers}
                          onChange={(e) =>
                            setSubSlots((prev) => ({
                              ...prev,
                              [slot]: {
                                ...prev[slot],
                                soldiers: Math.max(500, Math.min(max, Number(e.target.value) || 500)),
                              },
                            }))
                          }
                        />
                        <button
                          type="button"
                          className="koei-seal-btn"
                          style={{ padding: '3px 7px', fontSize: 10.5 }}
                          onClick={() =>
                            setSubSlots((prev) => ({
                              ...prev,
                              [slot]: { ...prev[slot], soldiers: max },
                            }))
                          }
                        >
                          滿編
                        </button>
                      </div>
                      <input
                        type="range"
                        min={500}
                        max={max}
                        step={100}
                        style={{ width: '100%' }}
                        value={cur.soldiers}
                        onChange={(e) =>
                          setSubSlots((prev) => ({
                            ...prev,
                            [slot]: { ...prev[slot], soldiers: Number(e.target.value) },
                          }))
                        }
                      />
                    </>
                  ) : (
                    <div style={{ fontSize: 11, color: '#8f7f63', padding: '10px 4px', textAlign: 'center', border: '1px dashed rgba(201,162,82,0.18)', borderRadius: 4 }}>
                      尚未指派部曲武將
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div className="san11-picker-footer">
          <span style={{ fontSize: 11.5, color: '#cbb792' }}>
            嚴禁無名偏將／副官補位；軍團移動力取最慢部曲（木桶效應）。
          </span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-sm" onClick={onClose}>
              取消
            </button>
            <button
              type="button"
              className="btn san11-confirm-btn"
              disabled={!preview.allowed}
              onClick={handleConfirm}
            >
              決定出征
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
