import React, { useState } from 'react';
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

const CAPTIVE_PAGE_SIZE = 10;

export const CityCaptureModal: React.FC<CityCaptureModalProps> = ({
  capture,
  onResolveCaptive,
  onResolveAllCaptives,
  onClose,
}) => {
  const [page, setPage] = useState(0);
  const unresolvedCaptives = capture.captives.filter((c) => !c.resolved);
  const unresolvedCount = capture.requiresPlayerDisposal ? unresolvedCaptives.length : 0;
  const canClose = unresolvedCount === 0;
  const bannerSrc = CULTURE_ART[capture.cityCulture];
  const orderedCaptives = [
    ...unresolvedCaptives,
    ...capture.captives.filter((c) => Boolean(c.resolved)),
  ];
  const totalPages = Math.max(1, Math.ceil(orderedCaptives.length / CAPTIVE_PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const visibleCaptives = orderedCaptives.slice(
    safePage * CAPTIVE_PAGE_SIZE,
    (safePage + 1) * CAPTIVE_PAGE_SIZE
  );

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
      <div className="koei-modal koei-modal-md" onClick={(e) => e.stopPropagation()}>
        <div className="koei-header">
          <div className="koei-title">
            {capture.factionEliminated ? (
              <Skull size={17} color="#ff8e7a" />
            ) : (
              <Flag size={16} color="#f5c96b" />
            )}
            <span>
              {capture.factionEliminated
                ? `勢力消滅！「${capture.defenderFactionName}」覆滅`
                : `都市攻陷！「${capture.cityName}」易手`}
            </span>
            {capture.factionEliminated && (
              <span className="capture-eliminated-badge" style={{ marginLeft: 4 }}>滅亡</span>
            )}
          </div>
          <span className="koei-meta-pill">
            {capture.attackerFactionName} → {capture.cityName}（原 {capture.defenderFactionName}）
          </span>
        </div>

        <div className="koei-pane" style={{ gap: 8 }}>
          {bannerSrc && (
            <div style={{ position: 'relative', height: 68, borderRadius: 5, overflow: 'hidden', border: '1px solid rgba(201,162,82,0.45)', flexShrink: 0 }}>
              <img
                src={bannerSrc}
                alt={capture.cityName}
                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                onError={(e) => {
                  (e.currentTarget as HTMLImageElement).style.display = 'none';
                }}
              />
              <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(90deg, rgba(14,10,6,0.88) 0%, rgba(14,10,6,0.35) 70%, rgba(14,10,6,0.8) 100%)', display: 'flex', alignItems: 'center', padding: '0 14px', gap: 8 }}>
                <Swords size={16} color="#ffd982" />
                <span style={{ fontSize: 13.5, color: '#fff3d6' }}>
                  <strong>{capture.attackerFactionName}</strong> 攻下「<strong>{capture.cityName}</strong>」（原屬 <strong>{capture.defenderFactionName}</strong>）
                </span>
              </div>
            </div>
          )}

          {!capture.factionEliminated ? (
            <div className="capture-info-box" style={{ padding: '6px 10px', fontSize: 12 }}>
              {capture.retreatedGeneralNames.length > 0 ? (
                <>城內守將 <strong>{capture.retreatedGeneralNames.join('、')}</strong> 已安全撤退至「<strong>{capture.retreatCityName ?? '友城'}</strong>」。</>
              ) : (
                <>此城陷落時城內無留守現役武將。</>
              )}
            </div>
          ) : (
            <div className="capture-info-box is-eliminated" style={{ padding: '6px 10px', fontSize: 12 }}>
              <div>
                <strong>{capture.defenderFactionName}</strong> 失去最後都市「<strong>{capture.cityName}</strong>」，勢力覆滅，殘留部隊與商隊解散。
              </div>
              {capture.wanderingGeneralNames.length > 0 && (
                <div style={{ marginTop: 3, color: '#e6d7b9', fontSize: 11.5 }}>
                  流落在野（{capture.wanderingGeneralNames.length}）：{capture.wanderingGeneralNames.join('、')}
                </div>
              )}
            </div>
          )}

          {capture.captives.length > 0 && (
            <>
              <div className="captive-section-header">
                <div className="captive-section-title">
                  {capture.requiresPlayerDisposal
                    ? `俘虜處置（尚餘 ${unresolvedCount} 人待決斷，未處置置頂）`
                    : `被俘武將（AI 已自動放逐為在野）`}
                </div>
                {capture.requiresPlayerDisposal && unresolvedCount > 0 && (
                  <div className="captive-batch-actions">
                    <button type="button" className="btn btn-sm btn-captive-recruit" onClick={() => handleBatch('recruit')}>
                      <UserPlus size={12} /> 剩餘全部登用
                    </button>
                    <button type="button" className="btn btn-sm btn-captive-exile" onClick={() => handleBatch('exile')}>
                      <Wind size={12} /> 剩餘全部放逐
                    </button>
                    <button type="button" className="btn btn-sm btn-captive-execute" onClick={() => handleBatch('execute')}>
                      <Skull size={12} /> 剩餘全部處決
                    </button>
                  </div>
                )}
              </div>

              <div className="koei-cmd-grid-2" style={{ gap: 6 }}>
                {visibleCaptives.map((cap) => (
                  <div
                    key={cap.generalId}
                    className={`captive-row ${cap.isRuler ? 'is-ruler' : ''} ${cap.resolved ? 'is-resolved' : ''}`}
                    style={{ padding: '5px 8px', gap: 7 }}
                  >
                    <div className="captive-profile" style={{ gap: 7, minWidth: 0 }}>
                      <img
                        className="captive-avatar"
                        style={{ width: 34, height: 34 }}
                        src={cap.portraitUrl}
                        alt={cap.name}
                        onError={(e) => {
                          (e.currentTarget as HTMLImageElement).style.display = 'none';
                        }}
                      />
                      <div style={{ minWidth: 0 }}>
                        <div className="captive-name-line" style={{ fontSize: 12 }}>
                          <strong>{cap.name}</strong>
                          {cap.isRuler && (
                            <span className="captive-ruler-tag" style={{ fontSize: 9.5 }}>
                              <Crown size={10} /> 君
                            </span>
                          )}
                        </div>
                        <div className="captive-stats" style={{ fontSize: 10.5 }}>
                          統{cap.leadership} 武{cap.combat} 智{cap.intellect} 政{cap.politics}
                        </div>
                      </div>
                    </div>

                    <div className="captive-actions" style={{ gap: 4, flexShrink: 0 }}>
                      {cap.resolved ? (
                        <span className={`captive-resolved-badge is-${cap.resolved}`}>
                          {ACTION_LABELS[cap.resolved]}
                        </span>
                      ) : capture.requiresPlayerDisposal ? (
                        <>
                          <button type="button" className="btn btn-sm btn-captive-recruit" style={{ padding: '2px 6px', fontSize: 10.5 }} onClick={() => onResolveCaptive(cap.generalId, 'recruit')}>
                            登用
                          </button>
                          <button type="button" className="btn btn-sm btn-captive-exile" style={{ padding: '2px 6px', fontSize: 10.5 }} onClick={() => onResolveCaptive(cap.generalId, 'exile')}>
                            放逐
                          </button>
                          <button type="button" className="btn btn-sm btn-captive-execute" style={{ padding: '2px 6px', fontSize: 10.5 }} onClick={() => onResolveCaptive(cap.generalId, 'execute')}>
                            處決
                          </button>
                        </>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>

              {totalPages > 1 && (
                <div className="koei-pager">
                  <span>第 {safePage + 1} / {totalPages} 頁（共 {orderedCaptives.length} 人）</span>
                  <div className="koei-pager-btns">
                    <button type="button" className="koei-seal-btn" style={{ padding: '2px 7px', fontSize: 10.5 }} disabled={safePage === 0} onClick={() => setPage((p) => p - 1)}>上頁</button>
                    <button type="button" className="koei-seal-btn" style={{ padding: '2px 7px', fontSize: 10.5 }} disabled={safePage >= totalPages - 1} onClick={() => setPage((p) => p + 1)}>下頁</button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        <div className="san11-picker-footer">
          <span style={{ fontSize: 11.5, color: '#bba98b' }}>處置全部待決斷俘虜後方可返回大地圖。</span>
          <button type="button" className="btn san11-confirm-btn" disabled={!canClose} onClick={onClose}>
            {canClose ? '確認關閉' : `請先處置剩餘 ${unresolvedCount} 位俘虜`}
          </button>
        </div>
      </div>
    </div>
  );
};
