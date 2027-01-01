import React, { useMemo, useState } from 'react';
import { Check, Handshake, ScrollText, X } from 'lucide-react';
import {
  canPerformDiplomacy,
  canPerformStrategy,
  countFactionCities,
  DIPLOMACY_ACTION_COSTS,
  DIPLOMACY_ACTION_LABELS,
  getDiplomacyChanceBreakdown,
  getEffectiveGeneralStats,
  getRelation,
  getSabotageTurnsLeft,
  getStrategyChanceBreakdown,
  getVassalSuzerain,
  hasActiveCounterIntel,
  hasActiveTradeBlock,
  isGeneralBusy,
  STRATEGY_ACTION_COSTS,
  STRATEGY_ACTION_LABELS,
  STRATEGY_CITY_ACTIONS,
  STRATEGY_GENERAL_ACTIONS,
  type DiplomacyAction,
  type DiplomacyParams,
  type DiplomacyResult,
  type StrategyAction,
  type StrategyParams,
  type StrategyResult,
} from '../engine/gameEngine';
import type { GameState } from '../types/game';
import { isLoyaltyExempt, RELATION_STATUS_LABELS } from '../types/game';

interface DiplomacyModalProps {
  state: GameState;
  onClose: () => void;
  /** 執行外交命令（App 呼叫引擎、更新狀態並 toast），回傳結果供視窗內顯示。 */
  onPerform: (params: DiplomacyParams) => DiplomacyResult | null;
  /** 執行策略命令（Phase 3C-2，App 呼叫引擎、更新狀態並 toast）。 */
  onPerformStrategy?: (params: StrategyParams) => StrategyResult | null;
}

const ACTION_ORDER: DiplomacyAction[] = [
  'gift',
  'ally',
  'truce',
  'trade',
  'vassal',
  'marriage',
  'joint_war',
  'declare_war',
];

const ACTION_EFFECTS: Record<DiplomacyAction, string> = {
  gift: '關係 +15（上限 100），必定成功',
  ally: '締結同盟，關係 +10／敗 −5',
  truce: '停戰 8 季，關係 +10／敗 −5',
  trade: '雙方商隊 +15%（12 季）／敗 −5',
  vassal: '附庸納貢金 50/季，關係 +40／敗 −15',
  marriage: '關係 +40 且停戰 12 季（嫁公主 +50・聲望 +5）',
  joint_war: '邀盟友對我方敵國宣戰／敗 −10',
  declare_war: '立即宣戰 −40；背盟毀約 −60（諸國 −5）',
};

const STRATEGY_ORDER: StrategyAction[] = [
  'spy',
  'rumor',
  'sow_discord',
  'infiltrate',
  'burn_food',
  'wreck_city',
  'incite_revolt',
  'cut_trade',
  'assassinate',
  'counter_spy',
];

const STRATEGY_EFFECTS: Record<StrategyAction, string> = {
  spy: '刺探都市・金糧・部隊・關係／敗 −5',
  rumor: '目標城民忠 −8，關係 −10／敗 −15',
  sow_discord: '目標將忠誠 −15（斡耳朵 −7），關係 −10',
  infiltrate: '城防 −20・攻城門 HP 200（8 季）／敗 −20',
  burn_food: '對方糧 −400，關係 −10／敗 −15',
  wreck_city: '目標城防 −15・人口 −5%，關係 −10',
  incite_revolt: '民忠 −12（<45 觸發民變 −8% 人口）',
  cut_trade: '對方商隊利潤 −50%（4 季），關係 −10',
  assassinate: '目標武將死亡（君主除外），關係 −20／敗 −25',
  counter_spy: '目標將忠誠 −12・對方策略 −10%（4 季）',
};

function relationColor(value: number): string {
  if (value >= 40) return '#9cd177';
  if (value > 0) return '#e5c97a';
  if (value === 0) return '#bba98b';
  if (value >= -40) return '#e8a06a';
  return '#f5a599';
}

export const DiplomacyModal: React.FC<DiplomacyModalProps> = ({
  state,
  onClose,
  onPerform,
  onPerformStrategy,
}) => {
  const [tab, setTab] = useState<'diplomacy' | 'strategy'>('diplomacy');
  const [selectedFactionId, setSelectedFactionId] = useState<string>('');
  const [executorId, setExecutorId] = useState<string>('');
  const [strategyExecutorId, setStrategyExecutorId] = useState<string>('');
  const [jointWarTargetByFaction, setJointWarTargetByFaction] = useState<Record<string, string>>({});
  const [targetCityByFaction, setTargetCityByFaction] = useState<Record<string, string>>({});
  const [targetGeneralByFaction, setTargetGeneralByFaction] = useState<Record<string, string>>({});
  const [marriagePrincessId, setMarriagePrincessId] = useState<string>('');
  const [lastResult, setLastResult] = useState<{ text: string; ok: boolean } | null>(null);

  const playerFactionId = state.playerFactionId;
  const playerFaction = state.factions[playerFactionId];
  const myPrincesses = playerFaction?.princesses ?? [];

  const executors = useMemo(
    () =>
      Object.values(state.generals)
        .filter(
          (g) =>
            g.factionId === playerFactionId &&
            g.status === 'active' &&
            !isGeneralBusy(state, g.id) &&
            state.cities[g.cityId]?.factionId === playerFactionId
        )
        .sort(
          (a, b) =>
            getEffectiveGeneralStats(state, b).politics -
            getEffectiveGeneralStats(state, a).politics
        ),
    [state, playerFactionId]
  );
  const effectiveExecutorId = executors.some((e) => e.id === executorId)
    ? executorId
    : executors[0]?.id ?? '';

  const strategyExecutors = useMemo(
    () =>
      [...executors].sort(
        (a, b) =>
          getEffectiveGeneralStats(state, b).intellect -
          getEffectiveGeneralStats(state, a).intellect
      ),
    [executors, state]
  );
  const effectiveStrategyExecutorId = strategyExecutors.some((e) => e.id === strategyExecutorId)
    ? strategyExecutorId
    : strategyExecutors[0]?.id ?? '';

  const warTargets = useMemo(
    () =>
      Object.values(state.factions).filter(
        (f) =>
          f.id !== playerFactionId &&
          countFactionCities(state, f.id) > 0 &&
          getRelation(state, playerFactionId, f.id).status === 'war'
      ),
    [state, playerFactionId]
  );

  const otherFactions = useMemo(
    () =>
      Object.values(state.factions).filter(
        (f) => f.id !== playerFactionId && countFactionCities(state, f.id) > 0
      ),
    [state, playerFactionId]
  );

  const activeTargetId = otherFactions.some((f) => f.id === selectedFactionId)
    ? selectedFactionId
    : otherFactions[0]?.id ?? '';
  const targetFaction = activeTargetId ? state.factions[activeTargetId] : null;
  const targetRel = targetFaction ? getRelation(state, playerFactionId, targetFaction.id) : null;
  const targetSuzerain = targetFaction ? getVassalSuzerain(state, targetFaction.id) : null;

  const targetCities = useMemo(
    () =>
      targetFaction
        ? Object.values(state.cities)
            .filter((c) => c.factionId === targetFaction.id)
            .sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'))
        : [],
    [state.cities, targetFaction]
  );

  const targetGenerals = useMemo(
    () =>
      targetFaction
        ? Object.values(state.generals)
            .filter((g) => g.factionId === targetFaction.id && g.status === 'active')
            .sort(
              (a, b) =>
                getEffectiveGeneralStats(state, b).intellect -
                getEffectiveGeneralStats(state, a).intellect
            )
        : [],
    [state.generals, targetFaction]
  );

  const handlePerform = (action: DiplomacyAction, targetId: string) => {
    if (!effectiveExecutorId) return;
    const res = onPerform({
      action,
      targetFactionId: targetId,
      executorGeneralId: effectiveExecutorId,
      jointWarTargetId: action === 'joint_war' ? jointWarTargetByFaction[targetId] : undefined,
      princessId: action === 'marriage' && marriagePrincessId ? marriagePrincessId : undefined,
    });
    if (res) {
      setLastResult({ text: res.message, ok: res.ok && res.success });
    }
  };

  const handlePerformStrategy = (
    action: StrategyAction,
    targetId: string,
    targetCityId?: string,
    targetGeneralId?: string
  ) => {
    if (!effectiveStrategyExecutorId || !onPerformStrategy) return;
    const res = onPerformStrategy({
      action,
      targetFactionId: targetId,
      executorGeneralId: effectiveStrategyExecutorId,
      targetCityId,
      targetGeneralId,
    });
    if (res) {
      setLastResult({ text: res.message, ok: res.ok && res.success });
    }
  };

  const selectedCityId = targetFaction
    ? targetCityByFaction[targetFaction.id] ?? targetCities[0]?.id
    : undefined;
  const selectedGeneralId = targetFaction
    ? targetGeneralByFaction[targetFaction.id] ?? targetGenerals[0]?.id
    : undefined;
  const nonRulerGenerals = targetGenerals.filter((g) => !g.isRuler);
  const effectiveAssassinGenId =
    selectedGeneralId && nonRulerGenerals.some((g) => g.id === selectedGeneralId)
      ? selectedGeneralId
      : nonRulerGenerals[0]?.id;

  const truceLeft =
    targetRel?.status === 'truce' && targetRel.truceUntilTurn !== undefined
      ? Math.max(0, targetRel.truceUntilTurn - state.turn)
      : null;
  const tradeLeft =
    targetRel?.tradeBonusUntilTurn !== undefined
      ? Math.max(0, targetRel.tradeBonusUntilTurn - state.turn)
      : null;
  const tradeBlockLeft =
    targetFaction && targetRel && hasActiveTradeBlock(state, targetFaction.id) && targetRel.tradeBlockUntilTurn !== undefined
      ? Math.max(0, targetRel.tradeBlockUntilTurn - state.turn)
      : null;
  const counterIntelLeft =
    targetFaction &&
    targetRel &&
    hasActiveCounterIntel(state, playerFactionId, targetFaction.id) &&
    targetRel.counterIntelUntilTurn !== undefined
      ? Math.max(0, targetRel.counterIntelUntilTurn - state.turn)
      : null;
  const sabotageLeft = selectedCityId ? getSabotageTurnsLeft(state, selectedCityId) : 0;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="koei-modal" onClick={(e) => e.stopPropagation()}>
        {/* 頂部軍議標題列 */}
        <div className="koei-header">
          <div className="koei-header-left">
            <div className="koei-title">
              <Handshake size={16} color="#f5ce72" />
              外交・計略軍議帳
            </div>
            <div className="koei-tab-strip">
              <button
                type="button"
                className={`koei-tab-btn ${tab === 'diplomacy' ? 'active' : ''}`}
                onClick={() => setTab('diplomacy')}
              >
                <Handshake size={13} /> 外交（8 式）
              </button>
              <button
                type="button"
                className={`koei-tab-btn ${tab === 'strategy' ? 'active' : ''}`}
                onClick={() => setTab('strategy')}
              >
                <ScrollText size={13} /> 策略（10 式）
              </button>
            </div>
          </div>
          <div className="koei-header-right">
            <span className="koei-meta-pill">國庫 金 {(playerFaction?.gold ?? 0).toLocaleString()}</span>
            <span className="koei-meta-pill">聲望 {playerFaction?.prestige ?? 50}</span>
            <span className="koei-meta-pill">諸國 {otherFactions.length}</span>
            <button type="button" className="btn btn-sm" onClick={onClose}>
              <X size={15} />
            </button>
          </div>
        </div>

        {/* 左右雙欄 Master-Detail */}
        <div className="koei-split" style={{ gridTemplateColumns: '300px 1fr' }}>
          {/* 左欄：諸國一覽（最多 14 勢力，一頁全列） */}
          <div className="koei-pane koei-pane-border">
            <div className="koei-section-bar">
              <span>諸國勢力一覽</span>
              <span style={{ fontSize: 10.5, color: '#bba98b', fontWeight: 500 }}>
                {tab === 'diplomacy' ? '外交' : '策略'}已用 ✓
              </span>
            </div>
            <div className="koei-table-wrap">
              <table className="koei-table">
                <thead>
                  <tr>
                    <th>勢力 / 城</th>
                    <th className="num">關係</th>
                    <th className="ctr">狀態</th>
                    <th className="ctr" style={{ width: 32 }}>季</th>
                  </tr>
                </thead>
                <tbody>
                  {otherFactions.map((f) => {
                    const rel = getRelation(state, playerFactionId, f.id);
                    const cities = countFactionCities(state, f.id);
                    const isSelected = f.id === activeTargetId;
                    const used =
                      tab === 'diplomacy'
                        ? rel.lastDiplomacyTurn === state.turn
                        : rel.lastStrategyTurn === state.turn;
                    return (
                      <tr
                        key={f.id}
                        className={isSelected ? 'is-selected' : ''}
                        onClick={() => setSelectedFactionId(f.id)}
                      >
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 5, whiteSpace: 'nowrap' }}>
                            <span
                              className="faction-dot"
                              style={{ backgroundColor: f.color, width: 8, height: 8, flexShrink: 0 }}
                            />
                            <strong style={{ fontSize: 12 }}>{f.name}</strong>
                            <span style={{ fontSize: 10.5, color: '#a89677' }}>{cities}城</span>
                          </div>
                        </td>
                        <td className="num" style={{ fontWeight: 700, color: relationColor(rel.value) }}>
                          {rel.value > 0 ? `+${rel.value}` : rel.value}
                        </td>
                        <td className="ctr">
                          <span className="culture-pill" style={{ fontSize: 10, padding: '1px 5px' }}>
                            {RELATION_STATUS_LABELS[rel.status]}
                          </span>
                        </td>
                        <td className="ctr" style={{ color: '#9cd177' }}>
                          {used ? <Check size={13} /> : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* 右欄：選定對象 + 執行使者 + 指令矩陣 */}
          <div className="koei-pane">
            {!targetFaction || !targetRel ? (
              <div style={{ color: '#bba98b', fontSize: 13, padding: 20 }}>目前無其他在世勢力。</div>
            ) : (
              <>
                {/* 目標概況 & 執行使者列 */}
                <div
                  className="koei-desk-card"
                  style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, padding: '7px 10px' }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', minWidth: 0 }}>
                    <span
                      className="faction-dot"
                      style={{ backgroundColor: targetFaction.color, width: 12, height: 12 }}
                    />
                    <strong style={{ fontSize: 14.5, color: '#f7dc92' }}>{targetFaction.name}</strong>
                    <span style={{ fontSize: 11.5, color: '#cbb894' }}>
                      {targetFaction.rulerName} · {targetCities.length}城 · 聲望 {targetFaction.prestige ?? 50}
                    </span>
                    <span style={{ fontSize: 12.5, fontWeight: 800, color: relationColor(targetRel.value) }}>
                      關係 {targetRel.value > 0 ? `+${targetRel.value}` : targetRel.value}
                    </span>
                    <span className="culture-pill" style={{ fontSize: 10.5 }}>
                      {RELATION_STATUS_LABELS[targetRel.status]}
                    </span>
                    {truceLeft !== null && truceLeft > 0 && (
                      <span style={{ fontSize: 11, color: '#a8d5ff' }}>停戰{truceLeft}季</span>
                    )}
                    {tradeLeft !== null && tradeLeft > 0 && (
                      <span style={{ fontSize: 11, color: '#ffd670' }}>貿易+15%({tradeLeft}季)</span>
                    )}
                    {targetSuzerain && (
                      <span style={{ fontSize: 11, color: '#e8a06a' }}>
                        {targetSuzerain === playerFactionId ? '我方附庸' : `附庸於${state.factions[targetSuzerain]?.name ?? targetSuzerain}`}
                      </span>
                    )}
                    {tradeBlockLeft !== null && tradeBlockLeft > 0 && (
                      <span style={{ fontSize: 11, color: '#f5a599' }}>斷商{tradeBlockLeft}季</span>
                    )}
                    {counterIntelLeft !== null && counterIntelLeft > 0 && (
                      <span style={{ fontSize: 11, color: '#a8d5ff' }}>反間{counterIntelLeft}季</span>
                    )}
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                    <span style={{ fontSize: 11, color: '#bba98b' }}>
                      {tab === 'diplomacy' ? '使者(政治)' : '策士(智謀)'}
                    </span>
                    {tab === 'diplomacy' ? (
                      executors.length === 0 ? (
                        <span style={{ fontSize: 11.5, color: '#f5a599' }}>無閒置武將</span>
                      ) : (
                        <select
                          className="input-field"
                          style={{ padding: '3px 6px', fontSize: 11.5 }}
                          value={effectiveExecutorId}
                          onChange={(e) => setExecutorId(e.target.value)}
                        >
                          {executors.map((g) => (
                            <option key={g.id} value={g.id}>
                              {g.name}（政{getEffectiveGeneralStats(state, g).politics}·{state.cities[g.cityId]?.name ?? ''}）
                            </option>
                          ))}
                        </select>
                      )
                    ) : strategyExecutors.length === 0 ? (
                      <span style={{ fontSize: 11.5, color: '#f5a599' }}>無閒置武將</span>
                    ) : (
                      <select
                        className="input-field"
                        style={{ padding: '3px 6px', fontSize: 11.5 }}
                        value={effectiveStrategyExecutorId}
                        onChange={(e) => setStrategyExecutorId(e.target.value)}
                      >
                        {strategyExecutors.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.name}（智{getEffectiveGeneralStats(state, g).intellect}·{state.cities[g.cityId]?.name ?? ''}）
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                </div>

                {lastResult && (
                  <div
                    style={{
                      padding: '4px 9px',
                      borderRadius: 4,
                      fontSize: 12,
                      color: lastResult.ok ? '#a8e695' : '#ffb0a4',
                      background: lastResult.ok ? 'rgba(84,158,72,0.16)' : 'rgba(182,66,54,0.18)',
                      border: `1px solid ${lastResult.ok ? 'rgba(130,210,115,0.4)' : 'rgba(225,115,100,0.42)'}`,
                      flexShrink: 0,
                    }}
                  >
                    {lastResult.text}
                  </div>
                )}

                {tab === 'diplomacy' ? (
                  <>
                    <div className="koei-section-bar">
                      <span>外交敕令（每勢力每季限 1 次・費用無論成敗皆扣除）</span>
                      {targetRel.lastDiplomacyTurn === state.turn && (
                        <span style={{ color: '#9cd177', fontSize: 11 }}>本季已執行</span>
                      )}
                    </div>
                    <div className="koei-cmd-grid-4">
                      {ACTION_ORDER.map((action) => {
                        const jointTargetId =
                          jointWarTargetByFaction[targetFaction.id] ?? warTargets[0]?.id;
                        const check = canPerformDiplomacy(
                          state,
                          action,
                          targetFaction.id,
                          effectiveExecutorId || undefined,
                          jointTargetId
                        );
                        const bd = getDiplomacyChanceBreakdown(
                          state,
                          action,
                          targetFaction.id,
                          effectiveExecutorId || undefined,
                          jointTargetId
                        );
                        const isNoRoll = action === 'gift' || action === 'declare_war';
                        const formulaTip = isNoRoll
                          ? '必定成功'
                          : `基準 ${bd.base}% ＋ 關係 ${bd.relationBonus >= 0 ? '+' : ''}${Math.round(bd.relationBonus * 10) / 10}% ＋ 政治 ${Math.round(bd.politicsBonus * 10) / 10}%${bd.situationalBonus ? ` ＋ 情勢 ${bd.situationalBonus}%` : ''}${bd.strengthBonus ? ` ＋ 實力 ${bd.strengthBonus > 0 ? '+' : ''}${bd.strengthBonus}%` : ''}${bd.prestigeBonus ? ` ＋ 聲望 ${bd.prestigeBonus > 0 ? '+' : ''}${bd.prestigeBonus}%` : ''}（上限 ${bd.cap}%）`;
                        return (
                          <div
                            key={action}
                            className={`koei-cmd-tile ${action === 'declare_war' ? 'is-warn' : ''}`}
                            title={formulaTip}
                          >
                            <div className="koei-cmd-tile-head">
                              <span className="koei-cmd-tile-title">{DIPLOMACY_ACTION_LABELS[action]}</span>
                              <span className="koei-cmd-tile-cost">金{DIPLOMACY_ACTION_COSTS[action]}</span>
                            </div>
                            <div className="koei-cmd-tile-rate">
                              {isNoRoll ? '必定成功' : `成功率 ${Math.round(bd.total)}%`}
                            </div>
                            <div className="koei-cmd-tile-desc">{ACTION_EFFECTS[action]}</div>

                            {action === 'marriage' && myPrincesses.length > 0 && (
                              <select
                                className="input-field"
                                style={{ fontSize: 10.5, padding: '2px 4px', width: '100%' }}
                                value={marriagePrincessId}
                                onChange={(e) => setMarriagePrincessId(e.target.value)}
                              >
                                <option value="">政治聯姻（免公主）</option>
                                {myPrincesses.map((p) => (
                                  <option key={p.id} value={p.id}>
                                    公主：{p.name}（+50）
                                  </option>
                                ))}
                              </select>
                            )}
                            {action === 'joint_war' && (
                              <select
                                className="input-field"
                                style={{ fontSize: 10.5, padding: '2px 4px', width: '100%' }}
                                value={jointTargetId ?? ''}
                                onChange={(e) =>
                                  setJointWarTargetByFaction((prev) => ({
                                    ...prev,
                                    [targetFaction.id]: e.target.value,
                                  }))
                                }
                              >
                                {warTargets.length === 0 && <option value="">無交戰對象</option>}
                                {warTargets.map((f) => (
                                  <option key={f.id} value={f.id}>
                                    目標：{f.name}
                                  </option>
                                ))}
                              </select>
                            )}

                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4, marginTop: 'auto' }}>
                              <span
                                style={{
                                  fontSize: 10,
                                  color: '#f5a599',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                  flex: 1,
                                }}
                                title={check.reason}
                              >
                                {!check.allowed ? check.reason : ''}
                              </span>
                              <button
                                type="button"
                                className={`koei-seal-btn ${action === 'declare_war' ? 'is-crimson' : 'is-gold'}`}
                                style={{ padding: '3px 10px', fontSize: 11 }}
                                disabled={!check.allowed}
                                title={check.allowed ? formulaTip : check.reason}
                                onClick={() => handlePerform(action, targetFaction.id)}
                              >
                                執行
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </>
                ) : (
                  <>
                    {/* 共用目標都市 / 武將選擇列 */}
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: '1fr 1fr',
                        gap: 8,
                        padding: '6px 9px',
                        borderRadius: 4,
                        background: 'rgba(12,9,6,0.58)',
                        border: '1px solid rgba(201,162,82,0.28)',
                        flexShrink: 0,
                      }}
                    >
                      <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5, color: '#d8c298' }}>
                        <span style={{ whiteSpace: 'nowrap' }}>目標都市</span>
                        <select
                          className="input-field"
                          style={{ flex: 1, fontSize: 11.5, padding: '2px 6px' }}
                          value={selectedCityId ?? ''}
                          onChange={(e) =>
                            setTargetCityByFaction((prev) => ({
                              ...prev,
                              [targetFaction.id]: e.target.value,
                            }))
                          }
                        >
                          {targetCities.length === 0 && <option value="">（無都市）</option>}
                          {targetCities.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                              {getSabotageTurnsLeft(state, c.id) > 0
                                ? `（內應${getSabotageTurnsLeft(state, c.id)}季）`
                                : ''}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5, color: '#d8c298' }}>
                        <span style={{ whiteSpace: 'nowrap' }}>目標武將</span>
                        <select
                          className="input-field"
                          style={{ flex: 1, fontSize: 11.5, padding: '2px 6px' }}
                          value={selectedGeneralId ?? ''}
                          onChange={(e) =>
                            setTargetGeneralByFaction((prev) => ({
                              ...prev,
                              [targetFaction.id]: e.target.value,
                            }))
                          }
                        >
                          {targetGenerals.length === 0 && <option value="">（無武將）</option>}
                          {targetGenerals.map((g) => (
                            <option key={g.id} value={g.id}>
                              {g.name}（智{getEffectiveGeneralStats(state, g).intellect}·忠{isLoyaltyExempt(g) ? '—' : g.loyalty}{g.isRuler ? '·君' : ''}{g.traits.includes('斡耳朵') ? '·斡' : ''}）
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>

                    <div className="koei-section-bar">
                      <span>秘計策令（每勢力每季限 1 次・永不自動宣戰{sabotageLeft > 0 ? ` · 目標城內應剩 ${sabotageLeft} 季` : ''}）</span>
                      {targetRel.lastStrategyTurn === state.turn && (
                        <span style={{ color: '#9cd177', fontSize: 11 }}>本季已執行</span>
                      )}
                    </div>

                    <div className="koei-cmd-grid-2">
                      {STRATEGY_ORDER.map((action) => {
                        const isCityAction = STRATEGY_CITY_ACTIONS.includes(action);
                        const isGeneralAction = STRATEGY_GENERAL_ACTIONS.includes(action);
                        const genArg =
                          isGeneralAction
                            ? action === 'assassinate'
                              ? effectiveAssassinGenId
                              : selectedGeneralId
                            : undefined;
                        const cityArg = isCityAction ? selectedCityId : undefined;
                        const check = canPerformStrategy(
                          state,
                          action,
                          targetFaction.id,
                          effectiveStrategyExecutorId || undefined,
                          cityArg,
                          genArg
                        );
                        const bd = getStrategyChanceBreakdown(
                          state,
                          action,
                          targetFaction.id,
                          effectiveStrategyExecutorId || undefined,
                          cityArg,
                          genArg
                        );
                        const formulaTip = `基準 ${bd.base}% ＋ 智差 ${bd.intellectBonus >= 0 ? '+' : ''}${bd.intellectBonus}%（我${bd.myIntellect}/敵${bd.enemyIntellect}）${bd.traitBonus ? ` ＋ 特技+${bd.traitBonus}%` : ''}${bd.loyaltyDefense ? ` − 忠防${-bd.loyaltyDefense}%` : ''}${bd.ordoPenalty ? ' − 斡耳朵20%' : ''}${bd.assassinPenalty ? ' − 暗殺15%' : ''}${bd.counterIntelPenalty ? ' − 反間10%' : ''}（夾 ${bd.floor}%～${bd.cap}%）`;
                        return (
                          <div
                            key={action}
                            className={`koei-cmd-tile ${action === 'assassinate' ? 'is-warn' : ''}`}
                            style={{ padding: '5px 8px', gap: 2 }}
                            title={formulaTip}
                          >
                            <div className="koei-cmd-tile-head">
                              <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                                <span className="koei-cmd-tile-title">{STRATEGY_ACTION_LABELS[action]}</span>
                                <span className="koei-cmd-tile-cost">金{STRATEGY_ACTION_COSTS[action]}</span>
                                <span className="koei-cmd-tile-rate" style={{ fontSize: 11 }}>
                                  {bd.total}%
                                </span>
                                <span style={{ fontSize: 10, color: '#9e8f75' }}>
                                  智{bd.myIntellect}/{bd.enemyIntellect}
                                </span>
                              </div>
                              <button
                                type="button"
                                className={`koei-seal-btn ${action === 'assassinate' ? 'is-crimson' : 'is-gold'}`}
                                style={{ padding: '2px 9px', fontSize: 10.5 }}
                                disabled={!check.allowed}
                                title={check.allowed ? formulaTip : check.reason}
                                onClick={() =>
                                  handlePerformStrategy(action, targetFaction.id, cityArg, genArg)
                                }
                              >
                                執行
                              </button>
                            </div>
                            <div
                              className="koei-cmd-tile-desc"
                              style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}
                            >
                              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {STRATEGY_EFFECTS[action]}
                              </span>
                              {!check.allowed && check.reason && (
                                <span style={{ color: '#f5a599', fontSize: 10, whiteSpace: 'nowrap', maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis' }} title={check.reason}>
                                  {check.reason}
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}
              </>
            )}
          </div>
        </div>

        <div className="koei-footer">
          <span>
            {tab === 'diplomacy'
              ? '滑鼠移至指令卡可查看完整成功率公式。攻擊中立勢力會自動宣戰（−30）；背盟宣戰關係 −60 且諸國 −5。'
              : '滑鼠移至策令卡可查看智謀差與特技／忠誠防禦公式。策略僅限非同盟、非停戰、非附庸對象使用。'}
          </span>
          <button type="button" className="btn btn-sm" onClick={onClose}>
            關閉
          </button>
        </div>
      </div>
    </div>
  );
};
