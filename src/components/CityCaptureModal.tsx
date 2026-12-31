import React from 'react';
import { Crown, Flag, Skull, Swords, UserPlus, Wind } from 'lucide-react';
import { CULTURE_ART } from '../data/assets';
import type { CaptiveDisposalAction, CaptiveDisposalResolution, PendingCityCapture } from '../types/game';

interface CityCaptureModalProps {
  capture: PendingCityCapture;
  onResolveCaptive: (generalId: string, action: CaptiveDisposalAction) => void;
  onResolveAllCaptives?: (action: CaptiveDisposalAction) => void;
  onClose: () => void;
}

const ACTION_LABELS: Record<CaptiveDisposalResolution, string> = {
  recruit: '已登用',
  exile: '已放逐',
  execute: '已處決',
  deceased: '已故',
};

export const CityCaptureModal: React.FC<CityCaptureModalProps> = ({
  capture,
  onResolveCaptive,
  onResolveAllCaptives,
  onClose,
}) => {
  const unresolvedCaptives = capture.captives.filter((c) => !c.resolved);
  const unresolvedCount = capture.requiresPlayerDisposal ? unresolvedCaptives.length : 0;
  const canClose = unresolvedCount === 0;
  const bannerSrc = CULTURE_ART[capture.cityCulture];
  // 未處置俘虜自動置頂，避免已決斷名單占滿上方捲軸而遮住剩餘待決斷者
  const orderedCaptives = [
    ...unresolvedCaptives,
    ...capture.captives.filter((c) => Boolean(c.resolved)),
  ];
  const handleBatch = (action: CaptiveDisposalAction) => {
    if (onResolveAllCaptives) {
      onResolveAllCaptives(action);
      return;
    }
    for (const c of unresolvedCaptives) {
      onResolveCaptive(c.generalId, action);
    }
  };

  return (
    <div className="modal-backdrop">
      <div className="modal-card capture-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {capture.factionEliminated ? (
              <Skull size={19} color="#ff8e7a" />
            ) : (
              <Flag size={18} color="#f5c96b" />
            )}
            <span>
              {capture.factionEliminated
                ? `勢力消滅！「${capture.defenderFactionName}」覆滅`
                : `都市攻陷！「${capture.cityName}」易手`}
            </span>
          </h2>
          {capture.factionEliminated && (
            <span className="capture-eliminated-badge">滅亡</span>
          )}
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {bannerSrc && (
            <div className="capture-modal-banner">
              <img
                src={bannerSrc}
                alt={capture.cityName}
                onError={(e) => {
                  (e.currentTarget as HTMLImageElement).style.display = 'none';
                }}
              />
              <div className="capture-modal-banner-overlay">
                <div className="capture-battle-line">
                  <Swords size={16} color="#ffd982" />
                  <span>
                    <strong>{capture.attackerFactionName}</strong> 攻下「
                    <strong>{capture.cityName}</strong>」（原屬{' '}
                    <strong>{capture.defenderFactionName}</strong>）
                  </span>
                </div>
              </div>
            </div>
          )}

          {!capture.factionEliminated && (
            <div className="capture-info-box">
              {capture.retreatedGeneralNames.length > 0 ? (
                <div>
                  城內守將 <strong>{capture.retreatedGeneralNames.join('、')}</strong>{' '}
                  已安全撤退至「<strong>{capture.retreatCityName ?? '友城'}</strong>」。
                </div>
              ) : (
                <div>此城陷落時城內無留守現役武將。</div>
              )}
            </div>
          )}

          {capture.factionEliminated && (
            <div className="capture-info-box is-eliminated">
              <div>
                <strong>{capture.defenderFactionName}</strong> 已失去最後一座都市「
                <strong>{capture.cityName}</strong>」，勢力宣告覆滅，殘留部隊與商隊解散。
              </div>
              {capture.wanderingGeneralNames.length > 0 && (
                <div style={{ marginTop: 6, color: '#e6d7b9' }}>
                  流落在野（{capture.wanderingGeneralNames.length} 人）：
                  {capture.wanderingGeneralNames.join('、')}
                </div>
              )}
            </div>
          )}

          {capture.captives.length > 0 && (
            <div className="captive-section">
              <div className="captive-section-header">
                <div className="captive-section-title">
                  {capture.requiresPlayerDisposal
                    ? `俘虜處置（君主必定被俘，尚餘 ${unresolvedCount} 人待決斷，未處置優先置頂）`
                    : `被俘武將（AI 已自動放逐為在野）`}
                </div>
                {capture.requiresPlayerDisposal && unresolvedCount > 0 && (
                  <div className="captive-batch-actions">
                    <button
                      type="button"
                      className="btn btn-sm btn-captive-recruit"
                      onClick={() => handleBatch('recruit')}
                    >
                      <UserPlus size={12} /> 剩餘全部登用
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-captive-exile"
                      onClick={() => handleBatch('exile')}
                    >
                      <Wind size={12} /> 剩餘全部放逐
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-captive-execute"
                      onClick={() => handleBatch('execute')}
                    >
                      <Skull size={12} /> 剩餘全部處決
                    </button>
                  </div>
                )}
              </div>
              <div className="captive-list">
                {orderedCaptives.map((cap) => (
                  <div
                    key={cap.generalId}
                    className={`captive-row ${cap.isRuler ? 'is-ruler' : ''} ${cap.resolved ? 'is-resolved' : ''}`}
                  >
                    <div className="captive-profile">
                      <img
                        className="captive-avatar"
                        src={cap.portraitUrl}
                        alt={cap.name}
                        onError={(e) => {
                          (e.currentTarget as HTMLImageElement).style.display = 'none';
                        }}
                      />
                      <div>
                        <div className="captive-name-line">
                          <strong>{cap.name}</strong>
                          {cap.isRuler && (
                            <span className="captive-ruler-tag">
                              <Crown size={11} /> 君主
                            </span>
                          )}
                          <span className="captive-sub">{cap.title}</span>
                        </div>
                        <div className="captive-stats">
                          統 {cap.leadership} · 武 {cap.combat} · 智 {cap.intellect} · 政{' '}
                          {cap.politics}
                        </div>
                      </div>
                    </div>

                    <div className="captive-actions">
                      {cap.resolved ? (
                        <span className={`captive-resolved-badge is-${cap.resolved}`}>
                          {ACTION_LABELS[cap.resolved]}
                        </span>
                      ) : capture.requiresPlayerDisposal ? (
                        <>
                          <button
                            type="button"
                            className="btn btn-sm btn-captive-recruit"
                            onClick={() => onResolveCaptive(cap.generalId, 'recruit')}
                          >
                            <UserPlus size={12} /> 登用
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm btn-captive-exile"
                            onClick={() => onResolveCaptive(cap.generalId, 'exile')}
                          >
                            <Wind size={12} /> 放逐
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm btn-captive-execute"
                            onClick={() => onResolveCaptive(cap.generalId, 'execute')}
                          >
                            <Skull size={12} /> 處決
                          </button>
                        </>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 4 }}>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!canClose}
              onClick={onClose}
            >
              {canClose ? '確認關閉' : `請先處置剩餘 ${unresolvedCount} 位俘虜`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
