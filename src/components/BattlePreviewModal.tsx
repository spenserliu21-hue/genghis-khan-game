import React from 'react';
import {
  COMPASS_LABELS,
  GRAND_MODE_LABELS,
  type EngagementPreview,
  type PreviewArmyEntry,
} from '../engine/grandBattle';

export interface BattlePreviewModalProps {
  preview: EngagementPreview;
  canCancel?: boolean;
  onManualCommand: () => void;
  onAutoResolve: () => void;
  onForceRetreat: () => void;
  onCancel?: () => void;
}

const renderArmyList = (entries: PreviewArmyEntry[], accent: string) => {
  const immediate = entries.filter((e) => e.arriveRound <= 1);
  const delayed = entries.filter((e) => e.arriveRound > 1);
  const totalSoldiers = entries.reduce((s, e) => s + e.soldiers, 0);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
      <div style={{ fontSize: 11.5, color: '#d9c6a3', display: 'flex', justifyContent: 'space-between' }}>
        <span>總兵力：<strong style={{ color: accent }}>{totalSoldiers.toLocaleString()}</strong> 人</span>
        <span>{entries.length} 支軍團</span>
      </div>
      {immediate.map((e) => (
        <div
          key={e.unitId}
          style={{
            padding: '5px 8px',
            borderRadius: 4,
            background: 'rgba(255,255,255,0.04)',
            border: '1px solid rgba(201,162,82,0.26)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 8,
            fontSize: 11.5,
          }}
        >
          <div style={{ minWidth: 0 }}>
            <div style={{ color: '#f5e6c8', fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {e.isPrimary ? '★ ' : ''}{e.name}
            </div>
            <div style={{ fontSize: 10.5, color: '#c4b18d' }}>
              {e.generalName}・{e.divisionCount}部曲・{COMPASS_LABELS[e.entryDir]}方
              {e.hasSiege ? '・攻城' : ''}
              {e.hasNaval ? '・水軍' : ''}
            </div>
          </div>
          <div style={{ color: accent, fontWeight: 700, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
            {e.soldiers.toLocaleString()}
          </div>
        </div>
      ))}
      {delayed.length > 0 && (
        <>
          <div style={{ fontSize: 10.5, color: '#ffd97d', fontWeight: 700, marginTop: 2 }}>
            第 4 回合馳援（{delayed.length}）
          </div>
          {delayed.map((e) => (
            <div
              key={e.unitId}
              style={{
                padding: '4px 8px',
                borderRadius: 4,
                background: 'rgba(255,217,125,0.07)',
                border: '1px dashed rgba(255,217,125,0.45)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 8,
                fontSize: 11,
              }}
            >
              <div>
                <strong style={{ color: '#ffe5a3' }}>⏱ {e.name}</strong>
                <span style={{ color: '#d7c399', marginLeft: 6 }}>
                  R{e.arriveRound} {COMPASS_LABELS[e.entryDir]}方(距{e.distance})
                </span>
              </div>
              <div style={{ color: '#ffd97d', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                {e.soldiers.toLocaleString()}
              </div>
            </div>
          ))}
        </>
      )}
    </div>
  );
};

export const BattlePreviewModal: React.FC<BattlePreviewModalProps> = ({
  preview,
  canCancel = true,
  onManualCommand,
  onAutoResolve,
  onForceRetreat,
  onCancel,
}) => {
  const modeLabel = GRAND_MODE_LABELS[preview.mode];
  const isNaval =
    preview.mode === 'naval_sea' ||
    preview.mode === 'naval_landing' ||
    preview.mode === 'river_ford';

  return (
    <div
      className="modal-backdrop"
      style={{ zIndex: 950 }}
      onClick={canCancel ? onCancel : undefined}
    >
      <div className="koei-modal koei-modal-md" onClick={(e) => e.stopPropagation()}>
        <div className="koei-header">
          <div className="koei-header-left">
            <div className="koei-title">
              戰區會戰預覽・{modeLabel}
              {preview.cityName ? `（${preview.cityName} Lv.${preview.cityScale ?? 1}）` : ''}
            </div>
            <span className="koei-meta-pill" style={{ fontSize: 10.5 }}>
              21×15 ・ {preview.weatherLabel}{isNaval ? `(${COMPASS_LABELS[preview.windDir]}風)` : ''} ・ 15回上限
            </span>
          </div>
          <span
            style={{
              padding: '3px 10px',
              borderRadius: 999,
              fontSize: 12,
              fontWeight: 800,
              color: '#1b140d',
              background: preview.estimatedWinPct >= 55 ? '#8be09e' : preview.estimatedWinPct >= 40 ? '#ffd97d' : '#f5a599',
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            預估勝率 {preview.estimatedWinPct}%
          </span>
        </div>

        {/* 勝率條與狀態徽章 */}
        <div className="koei-pane" style={{ gap: 7 }}>
          <div style={{ height: 8, borderRadius: 999, overflow: 'hidden', background: '#5e2b26', border: '1px solid rgba(255,255,255,0.12)' }}>
            <div style={{ width: `${preview.estimatedWinPct}%`, height: '100%', background: 'linear-gradient(90deg, #c9a252 0%, #6dd487 100%)' }} />
          </div>

          {(preview.ambushFactionId || preview.willAutoDeclareWar || preview.siegeSummary) && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, fontSize: 11 }}>
              {preview.ambushFactionId && (
                <span className="koei-meta-pill" style={{ color: '#ffe28a', borderColor: 'rgba(255,210,122,0.5)' }}>
                  ⚑ 伏擊觸發（遭伏方士氣 −10、伏兵先手）
                </span>
              )}
              {preview.willAutoDeclareWar && (
                <span className="koei-meta-pill" style={{ color: '#ffb0a6', borderColor: 'rgba(245,120,105,0.5)' }}>
                  ⚠ 中立自動宣戰（關係 −30）
                </span>
              )}
              {preview.siegeSummary && (
                <span className="koei-meta-pill" style={{ color: '#e6d3ad' }}>
                  城牆 {preview.siegeSummary.wallHp} · 城門 {preview.siegeSummary.gateHp}({preview.siegeSummary.gateCount}門) · 箭塔 {preview.siegeSummary.towerCount}
                  {preview.siegeSummary.hasMoat ? ' · 護城河' : ''}
                  {preview.siegeSummary.hasInnerRing ? ' · 雙環內城' : ''}
                  {preview.siegeSummary.sabotageOpenedGate ? ' · ✓內應開門' : ''}
                </span>
              )}
            </div>
          )}

          <div className="koei-cmd-grid-2" style={{ gap: 10 }}>
            <div className="koei-desk-card" style={{ borderColor: 'rgba(109,212,135,0.38)', background: 'rgba(20,42,26,0.35)' }}>
              <div className="koei-section-bar" style={{ borderLeftColor: '#6dd487', color: '#9de6af' }}>
                <span>攻方：{preview.attackerFactionName}</span>
              </div>
              {renderArmyList(preview.attackerUnits, '#9de6af')}
            </div>

            <div className="koei-desk-card" style={{ borderColor: 'rgba(245,140,125,0.38)', background: 'rgba(48,22,18,0.35)' }}>
              <div className="koei-section-bar" style={{ borderLeftColor: '#f58c7d', color: '#f7a599' }}>
                <span>守方：{preview.defenderFactionName}</span>
              </div>
              {renderArmyList(preview.defenderUnits, '#f7a599')}
            </div>
          </div>
        </div>

        <div className="san11-picker-footer">
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <button
              type="button"
              className="koei-seal-btn"
              disabled={!preview.canForceRetreat}
              title={preview.forceRetreatReason ?? '棄掉 15% 糧草（上限 2000）並降低士氣 -15，強行退避 1–2 格'}
              onClick={onForceRetreat}
            >
              🏃 棄輜重強行撤退
            </button>
            {canCancel && onCancel && (
              <button type="button" className="btn btn-sm" onClick={onCancel}>取消</button>
            )}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="koei-seal-btn" onClick={onAutoResolve}>
              ⚡ 自動結算
            </button>
            <button type="button" className="koei-seal-btn is-gold" style={{ padding: '6px 16px', fontSize: 13 }} onClick={onManualCommand}>
              ⚔️ 親自指揮（21×15 戰場）
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
