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
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ fontSize: 12, color: '#d9c6a3' }}>
        總兵力：<strong style={{ color: accent }}>{totalSoldiers.toLocaleString()}</strong> 人（{entries.length} 支軍團）
      </div>
      <div style={{ fontSize: 11, color: '#bda880', fontWeight: 700, marginTop: 2 }}>
        第 1 回合立即參戰（{immediate.length}）
      </div>
      {immediate.map((e) => (
        <div
          key={e.unitId}
          style={{
            padding: '6px 9px',
            borderRadius: 6,
            background: 'rgba(255,255,255,0.04)',
            border: '1px solid rgba(201,162,82,0.28)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 8,
            fontSize: 12,
          }}
        >
          <div>
            <div style={{ color: '#f5e6c8', fontWeight: 700 }}>
              {e.isPrimary ? '★ ' : ''}
              {e.name}
            </div>
            <div style={{ fontSize: 11, color: '#c4b18d' }}>
              {e.generalName} ・ {e.divisionCount} 部曲 ・ {COMPASS_LABELS[e.entryDir]}方進場
              {e.hasSiege ? ' ・ 攻城' : ''}
              {e.hasNaval ? ' ・ 水軍' : ''}
            </div>
          </div>
          <div style={{ color: accent, fontWeight: 700, whiteSpace: 'nowrap' }}>
            {e.soldiers.toLocaleString()}
          </div>
        </div>
      ))}
      {delayed.length > 0 && (
        <>
          <div style={{ fontSize: 11, color: '#ffd97d', fontWeight: 700, marginTop: 4 }}>
            第 4 回合時間軸馳援（{delayed.length}）
          </div>
          {delayed.map((e) => (
            <div
              key={e.unitId}
              style={{
                padding: '6px 9px',
                borderRadius: 6,
                background: 'rgba(255,217,125,0.07)',
                border: '1px dashed rgba(255,217,125,0.45)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 8,
                fontSize: 12,
              }}
            >
              <div>
                <div style={{ color: '#ffe5a3', fontWeight: 700 }}>⏱ {e.name}</div>
                <div style={{ fontSize: 11, color: '#d7c399' }}>
                  第 {e.arriveRound} 回合自【{COMPASS_LABELS[e.entryDir]}方】抵達（距 {e.distance} 格）
                </div>
              </div>
              <div style={{ color: '#ffd97d', fontWeight: 700, whiteSpace: 'nowrap' }}>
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
      <div
        className="modal-card"
        style={{
          width: 'min(860px, 95vw)',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
          background: 'linear-gradient(180deg, #21180f 0%, #14100b 100%)',
          border: '1px solid rgba(201,162,82,0.55)',
          boxShadow: '0 24px 64px rgba(0,0,0,0.75)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="modal-header"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            borderBottom: '1px solid rgba(201,162,82,0.3)',
          }}
        >
          <div>
            <h2 style={{ margin: 0, color: '#f3d48c', fontSize: 19 }}>
              戰區會戰預覽・{modeLabel}
              {preview.cityName ? `（${preview.cityName} Lv.${preview.cityScale ?? 1}）` : ''}
            </h2>
            <div style={{ fontSize: 12, color: '#cbb58c', marginTop: 3 }}>
              21×15 獨立戰場 ・ {preview.weatherLabel}
              {isNaval ? `（風向：${COMPASS_LABELS[preview.windDir]}風，每 5 回合輪轉）` : ''}
              {' ・ '}單場上限 15 回合
            </div>
          </div>
          <div
            style={{
              padding: '4px 10px',
              borderRadius: 999,
              fontSize: 12,
              fontWeight: 700,
              color: '#1b140d',
              background: preview.estimatedWinPct >= 55 ? '#8be09e' : preview.estimatedWinPct >= 40 ? '#ffd97d' : '#f5a599',
            }}
          >
            預估勝率 {preview.estimatedWinPct}%
          </div>
        </div>

        <div className="modal-body" style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
          {/* 勝率視覺條 */}
          <div
            style={{
              height: 10,
              borderRadius: 999,
              overflow: 'hidden',
              background: '#5e2b26',
              border: '1px solid rgba(255,255,255,0.12)',
            }}
          >
            <div
              style={{
                width: `${preview.estimatedWinPct}%`,
                height: '100%',
                background: 'linear-gradient(90deg, #c9a252 0%, #6dd487 100%)',
                transition: 'width 0.3s ease',
              }}
            />
          </div>

          {preview.ambushFactionId && (
            <div
              style={{
                padding: '7px 10px',
                borderRadius: 6,
                fontSize: 12,
                fontWeight: 700,
                color: '#ffe28a',
                background: 'rgba(255,210,122,0.1)',
                border: '1px solid rgba(255,210,122,0.5)',
              }}
            >
              ⚑ 伏擊觸發！遭伏方開戰全軍士氣 −10、伏兵方先手行動。
            </div>
          )}

          {preview.willAutoDeclareWar && (
            <div
              style={{
                padding: '7px 10px',
                borderRadius: 6,
                fontSize: 12,
                fontWeight: 700,
                color: '#ffb0a6',
                background: 'rgba(245,120,105,0.1)',
                border: '1px solid rgba(245,120,105,0.5)',
              }}
            >
              ⚠ 目前與「{preview.defenderFactionName}」為中立關係，開戰將自動正式宣戰（關係 −30）。
            </div>
          )}

          {preview.siegeSummary && (
            <div
              style={{
                padding: '8px 11px',
                borderRadius: 6,
                fontSize: 12,
                color: '#e6d3ad',
                background: 'rgba(201,162,82,0.08)',
                border: '1px solid rgba(201,162,82,0.32)',
                display: 'flex',
                flexWrap: 'wrap',
                gap: '6px 16px',
              }}
            >
              <span>城牆 HP：{preview.siegeSummary.wallHp}</span>
              <span>城門 HP：{preview.siegeSummary.gateHp}（{preview.siegeSummary.gateCount} 門）</span>
              <span>箭塔：{preview.siegeSummary.towerCount} 座</span>
              <span>{preview.siegeSummary.hasMoat ? '護城河：有' : '護城河：無'}</span>
              <span>{preview.siegeSummary.hasInnerRing ? '雙環內城：有' : '城廓：單環'}</span>
              {preview.siegeSummary.sabotageOpenedGate && (
                <strong style={{ color: '#8be09e' }}>✓ 內應開門生效（西門敞開）</strong>
              )}
            </div>
          )}

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
              gap: 14,
            }}
          >
            <div
              style={{
                padding: 10,
                borderRadius: 8,
                background: 'rgba(109,212,135,0.05)',
                border: '1px solid rgba(109,212,135,0.28)',
              }}
            >
              <div style={{ fontSize: 14, fontWeight: 800, color: '#9de6af', marginBottom: 6 }}>
                攻方：{preview.attackerFactionName}
              </div>
              {renderArmyList(preview.attackerUnits, '#9de6af')}
            </div>
            <div
              style={{
                padding: 10,
                borderRadius: 8,
                background: 'rgba(245,140,125,0.05)',
                border: '1px solid rgba(245,140,125,0.28)',
              }}
            >
              <div style={{ fontSize: 14, fontWeight: 800, color: '#f7a599', marginBottom: 6 }}>
                守方：{preview.defenderFactionName}
              </div>
              {renderArmyList(preview.defenderUnits, '#f7a599')}
            </div>
          </div>
        </div>

        <div
          className="modal-footer"
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 8,
            borderTop: '1px solid rgba(201,162,82,0.3)',
          }}
        >
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <button
              className="btn-secondary"
              disabled={!preview.canForceRetreat}
              title={preview.forceRetreatReason ?? '棄掉 15% 糧草（上限 2000）並降低士氣 -15，強行退避 1–2 格'}
              onClick={onForceRetreat}
            >
              🏃 棄輜重強行撤退
            </button>
            {canCancel && onCancel && (
              <button className="btn-ghost" onClick={onCancel}>
                取消
              </button>
            )}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn-secondary" onClick={onAutoResolve}>
              ⚡ 自動結算
            </button>
            <button className="btn-primary" onClick={onManualCommand}>
              ⚔️ 親自指揮（21×15 戰場）
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
