import React, { useMemo, useState } from 'react';
import { Check, Lock, Sparkles, X } from 'lucide-react';
import {
  CULTURE_DOMAIN_ORDER,
  CULTURE_DOMAINS,
  CULTURE_NODES,
  CULTURE_NODE_ORDER,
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
import type { CultureNodeId, CultureNodeTier, GameState } from '../types/game';

interface FactionCultureModalProps {
  state: GameState;
  onUnlockNode: (nodeId: CultureNodeId) => void;
  onExecuteDecree?: () => void;
  onClose: () => void;
}

const TIER_SHORT: Record<CultureNodeTier, string> = {
  basic: '基礎',
  featured: '特色',
  ultimate: '終極',
};

/**
 * 勢力文化典章（設計三 · 拼圖陣列）— 一頁一目了然，不下拉
 * - 29 個節點排成一盤（6 欄 × 5 列），顏色就是領域（綠農牧、紅軍武、藍工巧、金商貿）
 * - 已啟動的按下、點數夠的發光、未達條件的暗色；點選一項，下方顯示效果與解鎖按鈕
 * - 全勢力共享、自由解鎖；馬里開局自帶毒箭弓手（與其他勢力起手一樣，只是預先解鎖）
 */
export const FactionCultureModal: React.FC<FactionCultureModalProps> = ({
  state,
  onUnlockNode,
  onExecuteDecree,
  onClose,
}) => {
  const factionId = state.playerFactionId;
  const faction = state.factions[factionId];
  const [selectedId, setSelectedId] = useState<CultureNodeId | null>(null);

  const unlockedSet = useMemo(
    () => getFactionUnlockedNodes(state, factionId),
    [state, factionId]
  );
  const cp = getFactionCulturePoints(state, factionId);
  const bonuses = useMemo(
    () => getFactionCultureBonuses(state, factionId),
    [state, factionId]
  );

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

  // 預設選取：第一個可解鎖的節點，否則第一個節點。
  const defaultId =
    CULTURE_NODE_ORDER.find(
      (id) => !unlockedSet.has(id) && canUnlockCultureNode(state, factionId, id).ok
    ) ?? CULTURE_NODE_ORDER[0];
  const selected = CULTURE_NODES[selectedId ?? defaultId];
  const selectedDomain = CULTURE_DOMAINS[selected.domain];
  const selectedUnlocked = unlockedSet.has(selected.id);
  const selectedCost = getCultureNodeCost(state, factionId, selected.id);
  const selectedCheck = canUnlockCultureNode(state, factionId, selected.id);
  const selectedCanBuy = !selectedUnlocked && selectedCheck.ok;

  return (
    <div className="modal-backdrop fc-backdrop" onClick={onClose}>
      <div className="fc-modal" onClick={(e) => e.stopPropagation()}>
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
              <div className="fc-subtitle" style={{ margin: 0 }}>
                全勢力共享 · {CULTURE_NODE_ORDER.length} 項典章｜同領域每多解 1 項費用 +15%
              </div>
            </div>
          </div>
          <div className="fc-header-right">
            <div className="fc-cp-pill" style={{ padding: '4px 10px' }} title="目前可用勢力文化點">
              <Sparkles size={13} color="#ffe078" />
              <span className="fc-cp-label">文化點</span>
              <strong className="fc-cp-value" style={{ fontSize: 15 }}>{cp.toLocaleString()}</strong>
            </div>
            <div className="fc-progress-pill" style={{ padding: '4px 9px' }}>
              已通曉 <strong>{unlockedSet.size}</strong> / {CULTURE_NODE_ORDER.length}
            </div>
            <button type="button" className="btn btn-sm btn-icon" onClick={onClose} title="關閉">
              <X size={15} />
            </button>
          </div>
        </div>

        <div className="fc-body">
          {/* Legend: razor-thin color = domain, state */}
          <div className="fc-legend">
            <div className="fc-legend-domains">
              <span className="fc-legend-label">顏色 = 領域：</span>
              {CULTURE_DOMAIN_ORDER.map((domId) => {
                const def = CULTURE_DOMAINS[domId];
                return (
                  <span key={domId} className="fc-legend-domain">
                    <span
                      className="fc-legend-swatch"
                      style={{ background: def.accentColor }}
                    />
                    {def.name}
                  </span>
                );
              })}
            </div>
            <div className="fc-legend-states">
              <span className="fc-legend-state">
                <span className="fc-legend-box is-unlocked" /> 按下 = 已啟動
              </span>
              <span className="fc-legend-state">
                <span className="fc-legend-box is-ready" /> 發光 = 可按
              </span>
              <span className="fc-legend-state">
                <span className="fc-legend-box is-locked" /> 暗色 = 未達條件
              </span>
            </div>
          </div>

          {/* Domain summary strip */}
          <div className="fc-domain-strip">
            {CULTURE_DOMAIN_ORDER.map((domId) => {
              const def = CULTURE_DOMAINS[domId];
              const lv = getDomainLevel(state, factionId, domId);
              const cnt = getDomainUnlockedCount(state, factionId, domId);
              const total = getDomainNodes(domId).length;
              const pct = Math.min(100, Math.round((cnt / Math.max(1, total)) * 100));
              const hasAffordable = getDomainNodes(domId).some(
                (nid) => canUnlockCultureNode(state, factionId, nid).ok
              );
              const passive =
                def.tierPassives.find((p) => p.level === lv)?.label ?? '起步';
              return (
                <div
                  key={domId}
                  className="fc-domain-chip"
                  style={
                    {
                      '--fc-accent': def.accentColor,
                      '--fc-glow': def.glowColor,
                    } as React.CSSProperties
                  }
                >
                  <span className="fc-domain-glyph">{def.glyph}</span>
                  <span className="fc-domain-name">{def.name}</span>
                  <span className="fc-lv-seal">Lv.{lv}</span>
                  <span className="fc-domain-count">
                    {cnt}/{total}
                  </span>
                  <span className="fc-domain-passive">{passive}</span>
                  <span className="fc-domain-track">
                    <span className="fc-domain-fill" style={{ width: `${pct}%` }} />
                  </span>
                  {hasAffordable && <span className="fc-dot-ready" title="此領域有可解鎖典章" />}
                </div>
              );
            })}
          </div>

          {/* Mosaic grid: all nodes on one page */}
          <div className="fc-mosaic">
            {CULTURE_NODE_ORDER.map((id) => {
              const node = CULTURE_NODES[id];
              const domainDef = CULTURE_DOMAINS[node.domain];
              const isUnlocked = unlockedSet.has(id);
              const cost = getCultureNodeCost(state, factionId, id);
              const check = canUnlockCultureNode(state, factionId, id);
              const canBuy = !isUnlocked && check.ok;
              const needLv3 =
                !isUnlocked &&
                node.tier === 'ultimate' &&
                getDomainLevel(state, factionId, node.domain) < 3;
              const isSelected = selected.id === id;
              return (
                <button
                  key={id}
                  type="button"
                  className={`fc-tile tier-${node.tier} ${isUnlocked ? 'is-unlocked' : canBuy ? 'is-ready' : 'is-locked'} ${isSelected ? 'is-selected' : ''}`}
                  style={
                    {
                      '--fc-accent': domainDef.accentColor,
                      '--fc-glow': domainDef.glowColor,
                    } as React.CSSProperties
                  }
                  onClick={() => setSelectedId(id)}
                  title={
                    isUnlocked
                      ? `${node.name}：已通曉`
                      : canBuy
                        ? `${node.name}：可解鎖（${cost} 文化點）`
                        : `${node.name}：${check.reason ?? '未達條件'}`
                  }
                >
                  <span className="fc-tile-bar" />
                  <span className="fc-tile-glyph">{node.iconGlyph}</span>
                  <span className="fc-tile-name">{node.name}</span>
                  <span className="fc-tile-state">
                    {isUnlocked
                      ? '✓ 已通曉'
                      : canBuy
                        ? `${cost} CP · 可按`
                        : `${cost} CP`}
                  </span>
                  <span className="fc-tile-tier">
                    {needLv3 ? (
                      <>
                        <Lock size={10} /> 需 Lv.3
                      </>
                    ) : (
                      TIER_SHORT[node.tier]
                    )}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Selected node detail */}
          <div
            className="fc-detail"
            style={
              {
                '--fc-accent': selectedDomain.accentColor,
                '--fc-glow': selectedDomain.glowColor,
              } as React.CSSProperties
            }
          >
            <div className="fc-detail-art">
              {selected.artPath ? (
                <img
                  src={selected.artPath}
                  alt={selected.name}
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).style.display = 'none';
                  }}
                />
              ) : null}
              <span className="fc-detail-glyph">{selected.iconGlyph}</span>
            </div>
            <div className="fc-detail-main">
              <div className="fc-detail-title">
                <strong>{selected.name}</strong>
                <span className="fc-detail-tier">{TIER_SHORT[selected.tier]}</span>
                <span className="fc-detail-domain">{selectedDomain.name}</span>
                <span className="fc-detail-short">{selected.shortDesc}</span>
              </div>
              <div className="fc-detail-desc">{selected.effectText}</div>
            </div>
            <div className="fc-detail-action">
              {selectedUnlocked ? (
                <span className="fc-status-unlocked">
                  <Check size={13} /> 已通曉
                </span>
              ) : selectedCanBuy ? (
                <button
                  type="button"
                  className="fc-unlock-btn"
                  onClick={() => onUnlockNode(selected.id)}
                >
                  <Sparkles size={13} />
                  解鎖（{selectedCost} 文化點）
                </button>
              ) : (
                <span className="fc-status-locked" title={selectedCheck.reason}>
                  <Lock size={12} /> {selectedCheck.reason}
                </span>
              )}
            </div>
          </div>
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
                gap: 10,
                padding: '6px 14px',
                borderTop: '1px solid rgba(228,190,99,0.28)',
                background: 'linear-gradient(90deg, rgba(168,125,40,0.16) 0%, rgba(28,20,12,0.5) 100%)',
              }}
            >
              <div style={{ fontSize: 11.5, color: '#ead8b2' }}>
                <strong style={{ color: '#ffe078', marginRight: 8 }}>興文振武（每季 1 次）</strong>
                <span>消耗 {CULTURE_DECREE_COST} CP：聲望 +4 · 全城民忠 +5 · 武將忠誠 +4 · 全軍攻防 +6%（1 季）· 工程工期 -1 回合</span>
              </div>
              {onExecuteDecree && (
                <button
                  type="button"
                  className="koei-seal-btn is-gold"
                  disabled={!decreeCheck.ok}
                  title={decreeCheck.ok ? '頒行「興文振武」' : decreeCheck.reason}
                  onClick={onExecuteDecree}
                  style={{ whiteSpace: 'nowrap' }}
                >
                  <Sparkles size={12} />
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
