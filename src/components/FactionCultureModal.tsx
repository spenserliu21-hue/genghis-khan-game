import React, { useMemo, useState } from 'react';
import { Check, Lock, Sparkles, X } from 'lucide-react';
import {
  CULTURE_DOMAIN_ORDER,
  CULTURE_DOMAINS,
  CULTURE_NODES,
  CULTURE_NODE_ORDER,
  CULTURE_TIER_LABELS,
} from '../data/cultureTree';
import {
  CULTURE_DECREE_COST,
  canExecuteCultureDecree,
  canUnlockCultureNode,
  getCultureNodeCost,
  getDomainLevel,
  getDomainNodes,
  getDomainUnlockedCount,
  getFactionCultureBonuses,
  getFactionCulturePoints,
  getFactionUnlockedNodes,
} from '../engine/cultureTree';
import type { CultureDomainId, CultureNodeId, CultureNodeTier, GameState } from '../types/game';

interface FactionCultureModalProps {
  state: GameState;
  onUnlockNode: (nodeId: CultureNodeId) => void;
  onExecuteDecree?: () => void;
  onClose: () => void;
}

const TIER_ORDER: CultureNodeTier[] = ['basic', 'featured', 'ultimate'];

/**
 * 勢力文化典章（Sprint 3）— 帝國金箔風格自由解鎖文化樹視窗
 * - 4 大領域（農牧民生 / 軍武戰術 / 工巧築城 / 商貿學術）
 * - 27 個節點（基礎 60 / 特色 120 / 終極 200 CP），全勢力開放自由解鎖
 * - 領域等級 Lv.1–Lv.5 即時被動增益進度條與終極開啟條件
 */
export const FactionCultureModal: React.FC<FactionCultureModalProps> = ({
  state,
  onUnlockNode,
  onExecuteDecree,
  onClose,
}) => {
  const factionId = state.playerFactionId;
  const faction = state.factions[factionId];
  const [activeDomain, setActiveDomain] = useState<CultureDomainId>('war_tactics');

  const unlockedSet = useMemo(
    () => getFactionUnlockedNodes(state, factionId),
    [state, factionId]
  );
  const cp = getFactionCulturePoints(state, factionId);
  const bonuses = useMemo(
    () => getFactionCultureBonuses(state, factionId),
    [state, factionId]
  );

  const domainDef = CULTURE_DOMAINS[activeDomain];
  const domainLv = getDomainLevel(state, factionId, activeDomain);
  const domainUnlockedCount = getDomainUnlockedCount(state, factionId, activeDomain);
  const domainNodeIds = getDomainNodes(activeDomain);

  if (!faction) return null;

  const activeBonusBadges = [
    { label: `糧產 +${Math.round((bonuses.foodMult - 1) * 100)}%`, color: '#9ed478' },
    { label: `徵馬上限 +${Math.round((bonuses.horseCapMult - 1) * 100)}%`, color: '#b4dd8f' },
    { label: `開戰士氣 +${bonuses.startMoraleBonus}`, color: '#f0946d' },
    { label: `戰術傷害 +${Math.round((bonuses.tacticDamageMult - 1) * 100)}%`, color: '#f4aa83' },
    { label: `軍工產量 +${Math.round((bonuses.craftOutputMult - 1) * 100)}%`, color: '#e9c86d' },
    { label: `城牆耐久 +${Math.round((bonuses.siegeWallHpMult - 1) * 100)}%`, color: '#d7b762' },
    { label: `商隊利潤 +${Math.round((bonuses.caravanProfitMult - 1) * 100)}%`, color: '#79c9e4' },
    { label: `傷兵康復 +${bonuses.woundedRecoveryBonusPct}%`, color: '#98daf0' },
  ];

  const domainCurrentPassive =
    domainDef.tierPassives.find((p) => p.level === domainLv)?.label ?? '起步';

  return (
    <div className="modal-backdrop fc-backdrop" onClick={onClose}>
      <div className="modal-card fc-modal" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className="fc-header">
          <div className="fc-header-left">
            <div
              className="fc-crest"
              style={{
                background: `linear-gradient(135deg, ${faction.color} 0%, #241910 100%)`,
                borderColor: faction.accentColor || '#e4be63',
              }}
            >
              <span>{faction.name.slice(0, 1)}</span>
            </div>
            <div>
              <div className="fc-title">
                勢力文化典章
                <span className="fc-faction-tag">{faction.name}</span>
              </div>
              <div className="fc-subtitle">
                全勢力共享 · {CULTURE_NODE_ORDER.length} 項典章自由解鎖｜同領域每多解 1 項費用 +15%｜來源：學堂研鑽、商隊、宴會啟迪與軍工
              </div>
            </div>
          </div>
          <div className="fc-header-right">
            <div className="fc-cp-pill" title="目前可用勢力文化點">
              <Sparkles size={15} color="#ffe078" />
              <span className="fc-cp-label">文化點</span>
              <strong className="fc-cp-value">{cp.toLocaleString()}</strong>
            </div>
            <div className="fc-progress-pill">
              已通曉 <strong>{unlockedSet.size}</strong> / {CULTURE_NODE_ORDER.length}
            </div>
            <button type="button" className="btn btn-sm btn-icon" onClick={onClose} title="關閉">
              <X size={16} />
            </button>
          </div>
        </div>

        {/* 4 Domain Tabs */}
        <div className="fc-tabs">
          {CULTURE_DOMAIN_ORDER.map((domId) => {
            const def = CULTURE_DOMAINS[domId];
            const lv = getDomainLevel(state, factionId, domId);
            const cnt = getDomainUnlockedCount(state, factionId, domId);
            const total = getDomainNodes(domId).length;
            const pct = Math.min(100, Math.round((cnt / Math.max(1, total)) * 100));
            const isSelected = activeDomain === domId;
            const hasAffordable = getDomainNodes(domId).some(
              (nid) => canUnlockCultureNode(state, factionId, nid).ok
            );
            return (
              <button
                key={domId}
                type="button"
                className={`fc-tab ${isSelected ? 'is-active' : ''}`}
                style={
                  {
                    '--fc-accent': def.accentColor,
                    '--fc-glow': def.glowColor,
                  } as React.CSSProperties
                }
                onClick={() => setActiveDomain(domId)}
              >
                <div className="fc-tab-top">
                  <span className="fc-tab-glyph">{def.glyph}</span>
                  <span className="fc-tab-name">{def.name}</span>
                  <span className="fc-lv-seal">Lv.{lv}</span>
                  {hasAffordable && <span className="fc-dot-ready" title="此領域有可解鎖典章" />}
                </div>
                <div className="fc-tab-track">
                  <div className="fc-tab-fill" style={{ width: `${pct}%` }} />
                </div>
                <div className="fc-tab-meta">
                  已解鎖 {cnt} / {total}
                </div>
              </button>
            );
          })}
        </div>

        {/* Scrollable Content */}
        <div className="fc-body">
          {/* Domain Hero Banner */}
          <div
            className="fc-hero"
            style={
              {
                '--fc-accent': domainDef.accentColor,
                '--fc-glow': domainDef.glowColor,
              } as React.CSSProperties
            }
          >
            <div className="fc-hero-top">
              <div>
                <div className="fc-hero-title">
                  <span>{domainDef.glyph}</span>
                  <strong>{domainDef.name}</strong>
                  <span className="fc-hero-lv">Lv.{domainLv}</span>
                  <span className="fc-hero-current">當前加成：{domainCurrentPassive}</span>
                </div>
                <div className="fc-hero-desc">{domainDef.description}</div>
              </div>
              <div className="fc-hero-count">
                {domainUnlockedCount} / {domainNodeIds.length}
              </div>
            </div>

            <div className="fc-milestone-track">
              {domainDef.tierPassives.map((tp) => {
                const reached = domainLv >= tp.level;
                const isUltGate = tp.level === 3;
                return (
                  <div
                    key={tp.level}
                    className={`fc-milestone ${reached ? 'is-reached' : ''} ${
                      isUltGate ? 'is-gate' : ''
                    }`}
                  >
                    <div className="fc-milestone-node">
                      {reached ? <Check size={11} /> : tp.level}
                    </div>
                    <div className="fc-milestone-text">
                      <strong>
                        Lv.{tp.level}
                        {tp.unlockCountNeeded > 0 ? `（${tp.unlockCountNeeded}項）` : ''}
                      </strong>
                      <span>{tp.label}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 3-Tier Node Gallery */}
          {TIER_ORDER.map((tier) => {
            const tierNodes = domainNodeIds
              .map((id) => CULTURE_NODES[id])
              .filter((n) => n.tier === tier);
            if (tierNodes.length === 0) return null;
            return (
              <div key={tier} className="fc-tier-section">
                <div className="fc-tier-header">
                  <span className={`fc-tier-pill tier-${tier}`}>
                    {CULTURE_TIER_LABELS[tier]}
                  </span>
                  <span className="fc-tier-note">
                    {tier === 'basic'
                      ? '基礎 80 文化點起 · 同領域遞增 +15%'
                      : tier === 'featured'
                        ? '特色 150 文化點起 · 同領域遞增 +15%'
                        : '終極 260 文化點起 · 需本領域達 Lv.3（解鎖 2 項）'}
                  </span>
                </div>
                <div className="fc-node-grid">
                  {tierNodes.map((node) => {
                    const isUnlocked = unlockedSet.has(node.id);
                    const cost = getCultureNodeCost(state, factionId, node.id);
                    const check = canUnlockCultureNode(state, factionId, node.id);
                    const canBuy = !isUnlocked && check.ok;
                    return (
                      <div
                        key={node.id}
                        className={`fc-node-card tier-${node.tier} ${
                          isUnlocked ? 'is-unlocked' : canBuy ? 'is-ready' : 'is-locked'
                        }`}
                        style={
                          {
                            '--fc-accent': domainDef.accentColor,
                            '--fc-glow': domainDef.glowColor,
                          } as React.CSSProperties
                        }
                      >
                        <div className="fc-node-top">
                          <div className="fc-node-art">
                            {node.artPath ? (
                              <img
                                src={node.artPath}
                                alt={node.name}
                                onError={(e) => {
                                  (e.currentTarget as HTMLImageElement).style.display = 'none';
                                }}
                              />
                            ) : null}
                            <span className="fc-node-glyph">{node.iconGlyph}</span>
                          </div>
                          <div className="fc-node-head">
                            <div className="fc-node-name">{node.name}</div>
                            <div className="fc-node-short">{node.shortDesc}</div>
                          </div>
                          <div className="fc-node-cost">{cost} CP</div>
                        </div>
                        <div className="fc-node-desc">{node.effectText}</div>
                        <div className="fc-node-footer">
                          {isUnlocked ? (
                            <span className="fc-status-unlocked">
                              <Check size={13} /> 已通曉
                            </span>
                          ) : canBuy ? (
                            <button
                              type="button"
                              className="fc-unlock-btn"
                              onClick={() => onUnlockNode(node.id)}
                            >
                              <Sparkles size={13} />
                              解鎖（{cost} 文化點）
                            </button>
                          ) : (
                            <span className="fc-status-locked" title={check.reason}>
                              <Lock size={12} /> {check.reason}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        {/* Footer */}
        {(() => {
          const decreeCheck = canExecuteCultureDecree(state, factionId);
          return (
            <div
              className="fc-decree-bar"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                padding: '10px 18px',
                borderTop: '1px solid rgba(228,190,99,0.28)',
                background: 'linear-gradient(90deg, rgba(168,125,40,0.16) 0%, rgba(28,20,12,0.5) 100%)',
              }}
            >
              <div style={{ fontSize: 12, color: '#ead8b2' }}>
                <strong style={{ color: '#ffe078', marginRight: 8 }}>興文振武（每季 1 次）</strong>
                <span>消耗 {CULTURE_DECREE_COST} CP：聲望 +4 · 全城民忠 +5 · 武將忠誠 +4 · 全軍攻防 +6%（1 季）· 工程工期 -1 回合</span>
              </div>
              {onExecuteDecree && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={!decreeCheck.ok}
                  title={decreeCheck.ok ? '頒行「興文振武」' : decreeCheck.reason}
                  onClick={onExecuteDecree}
                  style={{ whiteSpace: 'nowrap' }}
                >
                  <Sparkles size={13} style={{ marginRight: 4, verticalAlign: '-2px' }} />
                  {decreeCheck.ok ? `頒行（${CULTURE_DECREE_COST} CP）` : decreeCheck.reason}
                </button>
              )}
            </div>
          );
        })()}
        <div className="fc-footer">
          <div className="fc-passive-strip">
            {activeBonusBadges.map((b) => (
              <span
                key={b.label}
                className="fc-passive-pill"
                style={{ borderColor: `${b.color}55`, color: b.color }}
              >
                {b.label}
              </span>
            ))}
          </div>
          <button type="button" className="btn btn-sm" onClick={onClose}>
            關閉
          </button>
        </div>
      </div>
    </div>
  );
};
