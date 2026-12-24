import React, { useMemo, useState } from 'react';
import { Check, X } from 'lucide-react';
import {
  GENERAL_DUTY_LABELS,
  getEffectiveGeneralStats,
  getGeneralDuty,
} from '../engine/gameEngine';
import type { GameState, General } from '../types/game';

export type GeneralSortKey =
  | 'leadership'
  | 'combat'
  | 'intellect'
  | 'politics'
  | 'leadPol'
  | 'intPol'
  | 'loyalty';

export interface GeneralPickerOptionExtra {
  label: string;
  value: boolean;
  onChange: (checked: boolean) => void;
}

interface GeneralPickerModalProps {
  state: GameState;
  cityId: string;
  title: string;
  subtitle?: string;
  maxSelect?: number;
  minSelect?: number;
  defaultSortKey?: GeneralSortKey;
  confirmLabel?: string;
  /** 自訂篩選條件（預設僅顯示駐紮於該城之我方現役武將）。 */
  candidates?: General[];
  /** 頂部即時試算預覽（每當勾選武將變動即重算）。 */
  renderPreview?: (selectedIds: string[]) => {
    text: string;
    detail?: string;
    canConfirm?: boolean;
    errorText?: string;
  };
  /** 選填附加勾選項（例如常駐自動續辦）。 */
  extraToggle?: GeneralPickerOptionExtra;
  onConfirm: (selectedIds: string[]) => void;
  onClose: () => void;
}

const SORT_LABELS: Record<GeneralSortKey, string> = {
  leadership: '統率',
  combat: '武勇',
  intellect: '智謀',
  politics: '政治',
  leadPol: '統+政',
  intPol: '智+政',
  loyalty: '忠誠',
};

/**
 * 三國志 11 風格共用「武將多選確認視窗」：
 * - 頂部顯示勾選武將後的即時試算結果
 * - 中央為可排序武將清單（忙碌／督造中／押運中反灰不可選）
 * - 底部顯示已選槽位與右下角金色「決定」按鈕
 */
export const GeneralPickerModal: React.FC<GeneralPickerModalProps> = ({
  state,
  cityId,
  title,
  subtitle,
  maxSelect = 1,
  minSelect = 1,
  defaultSortKey = 'politics',
  confirmLabel = '決定',
  candidates,
  renderPreview,
  extraToggle,
  onConfirm,
  onClose,
}) => {
  const [sortKey, setSortKey] = useState<GeneralSortKey>(defaultSortKey);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const pool = useMemo(() => {
    const base =
      candidates ??
      Object.values(state.generals).filter(
        (g) =>
          g.status === 'active' &&
          g.factionId === state.playerFactionId &&
          g.cityId === cityId
      );
    const score = (g: General) => {
      const s = getEffectiveGeneralStats(state, g);
      switch (sortKey) {
        case 'leadership':
          return s.leadership;
        case 'combat':
          return s.combat;
        case 'intellect':
          return s.intellect;
        case 'politics':
          return s.politics;
        case 'leadPol':
          return s.leadership + s.politics;
        case 'intPol':
          return s.intellect + s.politics;
        case 'loyalty':
          return g.loyalty;
      }
    };
    return [...base].sort((a, b) => {
      const aIdle = getGeneralDuty(state, a.id) === 'idle' ? 0 : 1;
      const bIdle = getGeneralDuty(state, b.id) === 'idle' ? 0 : 1;
      if (aIdle !== bIdle) return aIdle - bIdle;
      return score(b) - score(a);
    });
  }, [candidates, state, cityId, sortKey]);

  const toggleGeneral = (id: string) => {
    if (getGeneralDuty(state, id) !== 'idle') return;
    setSelectedIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (maxSelect === 1) return [id];
      if (prev.length >= maxSelect) return prev;
      return [...prev, id];
    });
  };

  const preview = renderPreview ? renderPreview(selectedIds) : null;
  const enoughSelected = selectedIds.length >= minSelect;
  const canConfirm = enoughSelected && (preview?.canConfirm !== false);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-box modal-lg san11-picker-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div>
            <div style={{ fontWeight: 700, fontSize: 16, color: '#f5d996' }}>{title}</div>
            {subtitle && (
              <div style={{ fontSize: 12, color: '#bba98b', marginTop: 2 }}>{subtitle}</div>
            )}
          </div>
          <button type="button" className="btn btn-sm" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        {/* 頂部即時試算列 */}
        {preview && (
          <div className={`san11-picker-preview ${preview.canConfirm === false ? 'is-warn' : ''}`}>
            <div style={{ fontWeight: 600, fontSize: 13 }}>{preview.text}</div>
            {preview.detail && (
              <div style={{ fontSize: 12, color: '#e2cfb0', marginTop: 2 }}>{preview.detail}</div>
            )}
            {preview.errorText && (
              <div style={{ fontSize: 12, color: '#ffb4a8', marginTop: 3 }}>{preview.errorText}</div>
            )}
          </div>
        )}

        {/* 排序條 */}
        <div className="san11-picker-sortbar">
          <span style={{ fontSize: 11.5, color: '#bba98b' }}>排序：</span>
          {(Object.keys(SORT_LABELS) as GeneralSortKey[]).map((key) => (
            <button
              key={key}
              type="button"
              className={`btn btn-sm ${sortKey === key ? 'btn-primary' : ''}`}
              onClick={() => setSortKey(key)}
            >
              {SORT_LABELS[key]}
            </button>
          ))}
        </div>

        {/* 武將清單 */}
        <div className="san11-picker-list">
          {pool.length === 0 ? (
            <div style={{ padding: 20, textAlign: 'center', color: '#bba98b', fontSize: 13 }}>
              此都市目前無可指派武將。
            </div>
          ) : (
            <table className="san11-picker-table">
              <thead>
                <tr>
                  <th style={{ width: 34 }}>選</th>
                  <th>武將</th>
                  <th>統</th>
                  <th>武</th>
                  <th>智</th>
                  <th>政</th>
                  <th>適性</th>
                  <th>特技</th>
                  <th>忠誠</th>
                  <th>狀態</th>
                </tr>
              </thead>
              <tbody>
                {pool.map((g) => {
                  const duty = getGeneralDuty(state, g.id);
                  const disabled = duty !== 'idle';
                  const picked = selectedIds.includes(g.id);
                  const eff = getEffectiveGeneralStats(state, g);
                  return (
                    <tr
                      key={g.id}
                      className={`${picked ? 'is-selected' : ''} ${disabled ? 'is-disabled' : ''}`}
                      onClick={() => !disabled && toggleGeneral(g.id)}
                    >
                      <td style={{ textAlign: 'center' }}>
                        <span className={`san11-check ${picked ? 'checked' : ''}`}>
                          {picked && <Check size={12} />}
                        </span>
                      </td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                          <img
                            src={g.portraitUrl}
                            alt={g.name}
                            className="san11-avatar"
                            onError={(e) => {
                              (e.currentTarget as HTMLImageElement).style.display = 'none';
                            }}
                          />
                          <span style={{ fontWeight: 600 }}>{g.name}</span>
                        </div>
                      </td>
                      <td>{eff.leadership}</td>
                      <td>{eff.combat}</td>
                      <td>{eff.intellect}</td>
                      <td>{eff.politics}</td>
                      <td style={{ fontSize: 11, color: '#d8c298' }}>
                        騎{g.aptitudes.cavalry} 弓{g.aptitudes.archery} 步{g.aptitudes.infantry}{' '}
                        攻{g.aptitudes.siege} 水{g.aptitudes.naval}
                      </td>
                      <td style={{ fontSize: 11, color: '#f3d28c' }}>
                        {g.traits.slice(0, 2).join('・') || '—'}
                      </td>
                      <td>{g.loyalty}</td>
                      <td>
                        <span className={`san11-duty-tag is-${duty}`}>
                          {GENERAL_DUTY_LABELS[duty]}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* 底部已選槽位與右下「決定」鈕 */}
        <div className="san11-picker-footer">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', flex: 1 }}>
            <span style={{ fontSize: 12, color: '#d8c298' }}>
              已選 {selectedIds.length} / {maxSelect}：
              {selectedIds.length > 0
                ? selectedIds.map((id) => state.generals[id]?.name ?? id).join('、')
                : '請左鍵勾選武將'}
            </span>
            {extraToggle && (
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, color: '#e5d4b3', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={extraToggle.value}
                  onChange={(e) => extraToggle.onChange(e.target.checked)}
                />
                {extraToggle.label}
              </label>
            )}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn" onClick={onClose}>
              取消
            </button>
            <button
              type="button"
              className="btn san11-confirm-btn"
              disabled={!canConfirm}
              onClick={() => onConfirm(selectedIds)}
            >
              {confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
