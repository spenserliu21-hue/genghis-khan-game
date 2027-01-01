import { Landmark, ScrollText } from 'lucide-react';
import { EVENT_ART } from '../data/assets';
import { SEASON_LABELS } from '../data/cultures';
import {
  getEncounterBranchAvailability,
  type EncounterBranchId,
  type SeasonalEncounterDef,
} from '../engine/seasonalEncounters';
import type { GameState } from '../types/game';

interface EncounterChoiceModalProps {
  state: GameState;
  encounter: SeasonalEncounterDef;
  factionId: string;
  cityId?: string;
  caravanId?: string;
  /** 選擇分支後套用效果（App 呼叫 applyEncounterChoice、更新狀態並 toast）。 */
  onChoose: (branch: EncounterBranchId) => void;
}

/**
 * 季節奇遇選擇視窗（Phase 3C-4，SE-03／SE-09／SE-13 用）。
 * 沿用 pendingEvent 的消費模式：視窗開啟時阻擋其他操作，直到玩家選完
 * 分支（無關閉按鈕、點 backdrop 亦不關閉）；不可用的分支顯示原因
 * （例如 SE-03 B 國庫不足、SE-09 B 無戰船）。
 */
export default function EncounterChoiceModal({
  state,
  encounter,
  factionId,
  cityId,
  caravanId,
  onChoose,
}: EncounterChoiceModalProps) {
  const faction = state.factions[factionId];
  const targetId = cityId ?? caravanId;
  const targetName =
    (cityId ? state.cities[cityId]?.name : undefined) ??
    (caravanId ? state.caravans[caravanId]?.name : undefined) ??
    '';
  const availability = getEncounterBranchAvailability(state, factionId, encounter);
  return (
    <div className="modal-backdrop">
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>
            <Landmark size={18} style={{ verticalAlign: '-3px', marginRight: 6 }} />
            {encounter.name}
          </h2>
          <span style={{ fontSize: 12, color: '#bba98b' }}>
            {state.year}年{SEASON_LABELS[state.season]} · {faction?.name ?? factionId}
            {targetName ? ` · ${targetName}` : ''}
          </span>
        </div>
        <div className="modal-body">
          {/* Phase 3C 劇場：事件配圖（緩慢推近），載入失敗時隱藏、只顯示文字。 */}
          {EVENT_ART[encounter.id] && (
            <div className="event-art-wrap">
              <img
                className="event-art-img"
                src={EVENT_ART[encounter.id]}
                alt={encounter.name}
                onError={(e) => {
                  (e.currentTarget as HTMLImageElement).style.display = 'none';
                }}
              />
            </div>
          )}
          <p className="event-fade-up" style={{ margin: '0 0 14px', lineHeight: 1.7, animationDelay: '0.15s' }}>{encounter.narrative}</p>
          <p
            style={{
              margin: '0 0 14px',
              fontSize: 12,
              color: '#bba98b',
              display: 'flex',
              alignItems: 'center',
              gap: 4,
            }}
          >
            <ScrollText size={14} />
            君主請決斷：選擇一項方略，效果立即生效並寫入編年史。
          </p>
          <div
            className="event-fade-up"
            style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, animationDelay: '0.3s' }}
          >
            {(encounter.branches ?? []).map((branch) => {
              const avail = availability[branch.id];
              return (
                <button
                  key={branch.id}
                  type="button"
                  disabled={!avail.available}
                  onClick={() => onChoose(branch.id)}
                  style={{
                    textAlign: 'left',
                    padding: '12px 14px',
                    borderRadius: 10,
                    border: '1px solid #8a6d3b',
                    background: avail.available ? '#2a2118' : '#241d16',
                    color: avail.available ? '#f3e6c8' : '#8a7a63',
                    cursor: avail.available ? 'pointer' : 'not-allowed',
                    opacity: avail.available ? 1 : 0.65,
                  }}
                >
                  <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 8 }}>
                    {branch.id === 'A' ? '甲' : '乙'}・{branch.label}
                  </div>
                  <ul style={{ margin: 0, paddingLeft: 18, lineHeight: 1.7, fontSize: 13 }}>
                    {branch.effectText(state, factionId, targetId).map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                  {!avail.available && avail.reason && (
                    <div style={{ marginTop: 8, fontSize: 12, color: '#f5a599' }}>
                      此選項不可用：{avail.reason}
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
