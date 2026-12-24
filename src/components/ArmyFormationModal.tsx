import React, { useMemo, useState } from 'react';
import { Crown, Ship, Sparkles, Swords, Users, X } from 'lucide-react';
import { CULTURAL_UNIT_ORDER, UNIT_COSTS } from '../data/cultures';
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
      const req = UNIT_COSTS[t]?.unlockReq;
      if (!req) return true;
      return Object.entries(req).every(
        ([axis, need]) =>
          typeof need !== 'number' ||
          (city.cultureLevels[axis as keyof typeof city.cultureLevels] ?? 0) >= need
      );
    });
    return list.length > 0 ? list : ['scout' as UnitType];
  }, [city, isPort]);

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

  const cmdMax = cmdGenId ? getDivisionMaxSoldiers(state, cmdGenId, true) : 1000;
  const totalShipsNeed =
    preview.equipmentCost.warships + preview.equipmentCost.transportShips;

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
      <div
        className="modal-box modal-lg"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: 940, width: '95vw' }}
      >
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Swords size={18} color="#f0c067" />
            <span>{city.name}・一軍六部軍團編組出征</span>
          </div>
          <button type="button" className="btn btn-sm" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="modal-body" style={{ overflowY: 'auto', maxHeight: '76vh' }}>
          {/* 頂部即時預覽列 */}
          <div
            className={`san11-picker-preview ${!preview.allowed ? 'is-warn' : ''}`}
            style={{ borderRadius: 8, marginBottom: 10 }}
          >
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, fontSize: 13 }}>
              <span>
                總兵力：<strong>{preview.totalSoldiers.toLocaleString()} 人</strong>
              </span>
              <span>
                木桶移動力：<strong>{preview.maxAp} AP</strong>（最慢：{UNIT_COSTS[preview.bottleneckUnitType]?.label}）
              </span>
              <span>
                軍師 CP：<strong>{preview.cp.cpMax}（每回合+{preview.cp.cpRegen}）</strong>
              </span>
              <span>
                開拔耗費：金 <strong>{preview.goldCost}</strong>・糧 <strong>{preview.foodCost}</strong>
              </span>
              {preview.canCrossOcean && (
                <span style={{ color: '#8ce6ff' }}>
                  <Ship size={12} style={{ verticalAlign: 'middle' }} /> 可跨海渡航
                </span>
              )}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, fontSize: 11.5, marginTop: 5 }}>
              <span style={{ color: wh.soldiers < preview.totalSoldiers ? '#ff9d90' : '#d8e6c8' }}>
                兵 {preview.totalSoldiers}/{wh.soldiers}
              </span>
              <span style={{ color: wh.horses < preview.equipmentCost.horses ? '#ff9d90' : '#d8e6c8' }}>
                馬 {preview.equipmentCost.horses}/{wh.horses}
              </span>
              <span style={{ color: wh.elephants < preview.equipmentCost.elephants ? '#ff9d90' : '#d8e6c8' }}>
                象 {preview.equipmentCost.elephants}/{wh.elephants}
              </span>
              <span style={{ color: wh.bows < preview.equipmentCost.bows ? '#ff9d90' : '#d8e6c8' }}>
                弓 {preview.equipmentCost.bows}/{wh.bows}
              </span>
              <span style={{ color: wh.siegeEngines < preview.equipmentCost.siegeEngines ? '#ff9d90' : '#d8e6c8' }}>
                械 {preview.equipmentCost.siegeEngines}/{wh.siegeEngines}
              </span>
              <span style={{ color: wh.warships < totalShipsNeed ? '#ff9d90' : '#d8e6c8' }}>
                艦 {totalShipsNeed}/{wh.warships}
              </span>
            </div>
            {preview.synergies.length > 0 && (
              <div style={{ fontSize: 12, color: '#ffe375', marginTop: 4 }}>
                <Sparkles size={12} style={{ verticalAlign: 'middle' }} /> 羈絆連攜：
                {preview.synergies.map((s) => `${s.label}(+${s.bonusPct}%)`).join(' ・ ')}
              </div>
            )}
            {!preview.allowed && preview.reason && (
              <div style={{ fontSize: 12, color: '#ffb4a8', marginTop: 4 }}>{preview.reason}</div>
            )}
          </div>

          <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 10, flexWrap: 'wrap' }}>
            <label style={{ fontSize: 12.5 }}>
              軍團名稱：
              <input
                className="input-field"
                style={{ marginLeft: 6, width: 190 }}
                placeholder="預設為主帥軍團"
                value={corpsName}
                onChange={(e) => setCorpsName(e.target.value)}
              />
            </label>
            {isPort && (
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, color: '#9ee8ff', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={equipTransportShips}
                  onChange={(e) => setEquipTransportShips(e.target.checked)}
                />
                配發運兵船渡海（每 1,000 陸軍需 5 艘戰艦）
              </label>
            )}
          </div>

          {/* 一軍六部槽位 */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(270px, 1fr))', gap: 10 }}>
            {/* 1. 中軍主帥（必填） */}
            <div className="panel-card" style={{ borderColor: 'rgba(240,192,103,0.65)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6, color: '#ffe08a', fontWeight: 700, fontSize: 13.5 }}>
                <Crown size={15} /> {ARMY_SLOT_LABELS.commander}（必填）
              </div>
              <select
                className="input-field"
                style={{ width: '100%', marginBottom: 6 }}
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
                  <option
                    key={g.id}
                    value={g.id}
                    disabled={g.id !== cmdGenId && usedIds.has(g.id)}
                  >
                    {g.name}（統{g.leadership} 武{g.combat} 智{g.intellect}・上限{getDivisionMaxSoldiers(state, g.id, true)}）
                  </option>
                ))}
              </select>
              <div style={{ display: 'flex', gap: 6, marginBottom: 6 }}>
                <select
                  className="input-field"
                  style={{ flex: 1 }}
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
                  style={{ width: 88 }}
                  value={cmdSoldiers}
                  onChange={(e) => setCmdSoldiers(Math.max(500, Math.min(cmdMax, Number(e.target.value) || 500)))}
                />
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

            {/* 2. 隨軍軍師（選配） */}
            <div className="panel-card" style={{ borderColor: 'rgba(130,200,255,0.45)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6, color: '#9ed8ff', fontWeight: 700, fontSize: 13.5 }}>
                <Sparkles size={15} /> 隨軍軍師（選配・提供 CP 與奇謀）
              </div>
              <select
                className="input-field"
                style={{ width: '100%', marginBottom: 8 }}
                value={strategistId}
                onChange={(e) => setStrategistId(e.target.value)}
              >
                <option value="">（不配軍師：CP 上限 3 / 回合+1）</option>
                {idleGenerals.map((g) => (
                  <option
                    key={g.id}
                    value={g.id}
                    disabled={g.id !== strategistId && usedIds.has(g.id)}
                  >
                    {g.name}（智{g.intellect}・{g.traits.slice(0, 2).join('・') || '無特技'}）
                  </option>
                ))}
              </select>
              <div style={{ fontSize: 11.5, color: '#cde2f5', lineHeight: 1.6 }}>
                已解鎖奇謀：{preview.cp.unlockedTactics.join('、')}
                {preview.cp.counterChancePct > 0 && (
                  <div>看破反制率：{preview.cp.counterChancePct}%</div>
                )}
              </div>
            </div>

            {/* 3-6. 四部曲（選配） */}
            {SUB_DIVISION_SLOTS.map((slot) => {
              const cur = subSlots[slot];
              const max = cur.generalId ? getDivisionMaxSoldiers(state, cur.generalId, false) : 1000;
              return (
                <div key={slot} className="panel-card">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6, fontWeight: 700, fontSize: 13 }}>
                    <Users size={14} color="#d8c298" /> {ARMY_SLOT_LABELS[slot]}（選配）
                  </div>
                  <select
                    className="input-field"
                    style={{ width: '100%', marginBottom: 6 }}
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
                      <option
                        key={g.id}
                        value={g.id}
                        disabled={g.id !== cur.generalId && usedIds.has(g.id)}
                      >
                        {g.name}（統{g.leadership} 武{g.combat}・上限{getDivisionMaxSoldiers(state, g.id, false)}）
                      </option>
                    ))}
                  </select>
                  {cur.generalId && (
                    <>
                      <div style={{ display: 'flex', gap: 6, marginBottom: 4 }}>
                        <select
                          className="input-field"
                          style={{ flex: 1 }}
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
                          style={{ width: 84 }}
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
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div className="san11-picker-footer">
          <span style={{ fontSize: 12, color: '#cbb792' }}>
            嚴禁無名偏將／副官補位；軍團移動力取最慢部曲（木桶效應）。
          </span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn" onClick={onClose}>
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
