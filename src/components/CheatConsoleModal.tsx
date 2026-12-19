import React, { useMemo, useState } from 'react';
import {
  Coins,
  Crown,
  FastForward,
  Flag,
  HeartPulse,
  Shield,
  Sparkles,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { CULTURAL_UNIT_ORDER, UNIT_COSTS } from '../data/cultures';
import type { CheatAction } from '../engine/gameEngine';
import type { GameState, UnitType } from '../types/game';

interface CheatConsoleModalProps {
  state: GameState;
  onApplyCheat: (action: CheatAction) => void;
  onClose: () => void;
}

export const CheatConsoleModal: React.FC<CheatConsoleModalProps> = ({
  state,
  onApplyCheat,
  onClose,
}) => {
  const playerCities = useMemo(
    () => Object.values(state.cities).filter((c) => c.factionId === state.playerFactionId),
    [state.cities, state.playerFactionId]
  );

  const [unitType, setUnitType] = useState<UnitType>('kheshig_guard');
  const [cityId, setCityId] = useState<string>(playerCities[0]?.id ?? '');

  const selectedTile = state.selectedHexKey ? state.tiles[state.selectedHexKey] : null;
  const selectedCity = selectedTile?.cityId ? state.cities[selectedTile.cityId] : null;
  const selectedForeignCity =
    selectedCity && selectedCity.factionId !== state.playerFactionId ? selectedCity : null;

  const allUnitTypes: UnitType[] = ['worker', 'scout', ...CULTURAL_UNIT_ORDER];

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-box modal-lg" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Crown size={18} color="#f5ce74" />
            <span>帝王測試密技盤（隱藏開發工具）</span>
          </div>
          <button type="button" className="btn btn-sm" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div
            style={{
              padding: '7px 12px',
              borderRadius: 6,
              background: 'rgba(240, 192, 103, 0.12)',
              border: '1px solid rgba(240, 192, 103, 0.4)',
              fontSize: 12,
              color: '#f5d98e',
            }}
          >
            暗鍵：<strong>Ctrl + Shift + G</strong> 或 <strong>連點左上角年份徽章 5 下</strong>（遊戲畫面不會顯示任何提示按鈕）
          </div>

          <section className="cheat-section">
            <div className="cheat-section-title">
              <Coins size={14} color="#f0c067" /> 資源與內政
            </div>
            <div className="cheat-grid">
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => onApplyCheat({ type: 'add_resources', gold: 10000, food: 10000 })}
              >
                +10,000 金糧
              </button>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => onApplyCheat({ type: 'add_resources', gold: 99999, food: 99999 })}
              >
                金糧拉滿 (+99,999)
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => onApplyCheat({ type: 'max_culture' })}
              >
                <Sparkles size={13} color="#f0c067" /> 全都市八大文化全滿 (100)
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => onApplyCheat({ type: 'max_cities' })}
              >
                全都市內政 / Lv.5 全滿
              </button>
            </div>
          </section>

          <section className="cheat-section">
            <div className="cheat-section-title">
              <Shield size={14} color="#82d1a3" /> 部隊與快速編組（免費無視門檻）
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => onApplyCheat({ type: 'refill_ap' })}
              >
                <Zap size={13} color="#82d1a3" /> 全軍 AP 補滿
              </button>
              <select
                className="input-field"
                value={unitType}
                onChange={(e) => setUnitType(e.target.value as UnitType)}
              >
                {allUnitTypes.map((u) => (
                  <option key={u} value={u}>
                    {UNIT_COSTS[u].label}（攻{UNIT_COSTS[u].attack}/防{UNIT_COSTS[u].defense}）
                  </option>
                ))}
              </select>
              <select
                className="input-field"
                value={cityId}
                onChange={(e) => setCityId(e.target.value)}
              >
                {playerCities.map((c) => (
                  <option key={c.id} value={c.id}>
                    生成於：{c.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => onApplyCheat({ type: 'spawn_unit', unitType, cityId })}
              >
                一鍵生成部隊
              </button>
            </div>
          </section>

          <section className="cheat-section">
            <div className="cheat-section-title">
              <Users size={14} color="#a8ccf5" /> 武將、壽命與時間
            </div>
            <div className="cheat-grid">
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => onApplyCheat({ type: 'reset_talent_quota' })}
              >
                重置年度舉賢次數
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => onApplyCheat({ type: 'recruit_all_wandering' })}
              >
                免費登庸境內全在野武將
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => onApplyCheat({ type: 'max_generals' })}
              >
                我方全武將四維 / 忠誠 100
              </button>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => onApplyCheat({ type: 'grant_all_treasures' })}
              >
                <Sparkles size={13} /> 獲得全 28 件歷史寶物至國庫
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => onApplyCheat({ type: 'toggle_lifespan' })}
              >
                <HeartPulse size={13} color="#f5b3aa" /> 切換壽命（目前：
                {state.lifespanMode === 'historical' ? '史實' : '架空'}）
              </button>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => onApplyCheat({ type: 'fast_forward_year' })}
              >
                <FastForward size={13} /> 快進 1 年（推進 4 季）
              </button>
            </div>
          </section>

          {selectedForeignCity && (
            <section className="cheat-section">
              <div className="cheat-section-title">
                <Flag size={14} color="#f5b3aa" /> 地圖領土（目前選取之敵城）
              </div>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => onApplyCheat({ type: 'annex_city', cityId: selectedForeignCity.id })}
              >
                一鍵接管「{selectedForeignCity.name}」（原屬{' '}
                {state.factions[selectedForeignCity.factionId]?.name ?? selectedForeignCity.factionId}）
              </button>
            </section>
          )}
        </div>
      </div>
    </div>
  );
};
