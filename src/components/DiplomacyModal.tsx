import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Handshake, X } from 'lucide-react';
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
  ally: '成功：締結同盟，關係 +10；失敗：關係 −5',
  truce: '成功：停戰 8 季，關係 +10；失敗：關係 −5',
  trade: '成功：雙方商隊利潤 +15%，持續 12 季；失敗：關係 −5',
  vassal: '成功：對方成為附庸，每季納貢金 50，關係 +40；失敗：關係 −15',
  marriage: '成功：關係 +40，交戰中同時停戰 12 季；失敗：關係 −5（嫁出待嫁公主：關係 +50、雙方聲望 +5）',
  joint_war: '成功：盟友對目標宣戰；失敗：與盟友關係 −10',
  declare_war: '立即交戰，關係 −40；對同盟／停戰／附庸宣戰為背盟，關係 −60 且其餘關係各 −5',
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
  spy: '成功：回傳對方都市數、金、糧、部隊數與關係；失敗：僅得都市數，關係 −5',
  rumor: '成功：該城市民忠 −8，關係 −10；失敗：敗露，關係 −15',
  sow_discord: '成功：該武將忠誠 −15（具斡耳朵者只 −7），關係 −10；失敗：關係 −15',
  infiltrate: '成功：該城城防 −20，下次攻城城門 HP 200（8 季內有效）；失敗：關係 −20',
  burn_food: '成功：對方糧 −400，關係 −10；失敗：關係 −15',
  wreck_city: '成功：該城城防 −15、人口 −5%，關係 −10；失敗：關係 −15',
  incite_revolt:
    '成功：該城市民忠 −12，民忠 <45 時觸發民變（人口 −8%、城防再 −5），關係 −10；失敗：關係 −15',
  cut_trade: '成功：對方商隊利潤 −50%（4 季），關係 −10；失敗：關係 −15',
  assassinate: '成功：目標武將死亡，關係 −20；失敗：敗露，關係 −25（君主不可暗殺）',
  counter_spy:
    '成功：該武將忠誠 −12（具斡耳朵者只 −6），對方 4 季內對我方策略 −10%，關係 −10；失敗：關係 −15',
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
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [executorId, setExecutorId] = useState<string>('');
  const [strategyExecutorId, setStrategyExecutorId] = useState<string>('');
  const [jointWarTargetByFaction, setJointWarTargetByFaction] = useState<Record<string, string>>({});
  const [targetCityByFaction, setTargetCityByFaction] = useState<Record<string, string>>({});
  const [targetGeneralByFaction, setTargetGeneralByFaction] = useState<Record<string, string>>({});
  // Phase 4：外交聯姻嫁出的待嫁公主（空字串＝政治聯姻，不需公主）。
  const [marriagePrincessId, setMarriagePrincessId] = useState<string>('');
  const [lastResult, setLastResult] = useState<{ text: string; ok: boolean } | null>(null);

  const playerFactionId = state.playerFactionId;
  const myPrincesses = state.factions[playerFactionId]?.princesses ?? [];

  // 可指派的執行武將：我方現役閒置武將，駐紮於任一我方都市（政治高者優先）。
  const executors = useMemo(
    () =>
      Object.values(state.generals)
        .filter(
          (g) =>
            g.factionId === playerFactionId &&
            g.status === 'active' &&
            !isGeneralBusy(state, g.id) &&
            state.cities[g.cityId]?.factionId === playerFactionId,
        )
        .sort(
          (a, b) =>
            getEffectiveGeneralStats(state, b).politics -
            getEffectiveGeneralStats(state, a).politics,
        ),
    [state, playerFactionId],
  );
  const effectiveExecutorId = executors.some((e) => e.id === executorId)
    ? executorId
    : executors[0]?.id ?? '';

  // 策略執行武將：同一閒置武將池，改以智謀高者優先（策略成功率吃智謀）。
  const strategyExecutors = useMemo(
    () =>
      [...executors].sort(
        (a, b) =>
          getEffectiveGeneralStats(state, b).intellect -
          getEffectiveGeneralStats(state, a).intellect,
      ),
    [executors, state],
  );
  const effectiveStrategyExecutorId = strategyExecutors.some((e) => e.id === strategyExecutorId)
    ? strategyExecutorId
    : strategyExecutors[0]?.id ?? '';

  // 我方交戰對象（共同出兵的目標候選）。
  const warTargets = useMemo(
    () =>
      Object.values(state.factions).filter(
        (f) =>
          f.id !== playerFactionId &&
          countFactionCities(state, f.id) > 0 &&
          getRelation(state, playerFactionId, f.id).status === 'war',
      ),
    [state, playerFactionId],
  );

  const factionRows = useMemo(() => {
    const mine = state.factions[playerFactionId];
    const others = Object.values(state.factions).filter(
      (f) => f.id !== playerFactionId && countFactionCities(state, f.id) > 0
    );
    return mine ? [mine, ...others] : others;
  }, [state.factions, playerFactionId]);

  const handlePerform = (action: DiplomacyAction, targetFactionId: string) => {
    if (!effectiveExecutorId) return;
    const res = onPerform({
      action,
      targetFactionId,
      executorGeneralId: effectiveExecutorId,
      jointWarTargetId:
        action === 'joint_war' ? jointWarTargetByFaction[targetFactionId] : undefined,
      princessId:
        action === 'marriage' && marriagePrincessId ? marriagePrincessId : undefined,
    });
    if (res) {
      setLastResult({ text: res.message, ok: res.ok && res.success });
    }
  };

  const handlePerformStrategy = (
    action: StrategyAction,
    targetFactionId: string,
    targetCityId?: string,
    targetGeneralId?: string,
  ) => {
    if (!effectiveStrategyExecutorId || !onPerformStrategy) return;
    const res = onPerformStrategy({
      action,
      targetFactionId,
      executorGeneralId: effectiveStrategyExecutorId,
      targetCityId,
      targetGeneralId,
    });
    if (res) {
      setLastResult({ text: res.message, ok: res.ok && res.success });
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card modal-card-wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>
            <Handshake size={17} style={{ verticalAlign: '-3px', marginRight: 6 }} />
            外交（{Object.keys(state.factions).length} 大勢力）
          </h2>
          <button type="button" className="btn btn-sm" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="modal-body">
          <div className="sub-tabs" style={{ marginBottom: 10 }}>
            <button
              type="button"
              className={`sub-tab ${tab === 'diplomacy' ? 'active' : ''}`}
              onClick={() => setTab('diplomacy')}
            >
              外交
            </button>
            <button
              type="button"
              className={`sub-tab ${tab === 'strategy' ? 'active' : ''}`}
              onClick={() => setTab('strategy')}
            >
              策略
            </button>
          </div>

          {tab === 'diplomacy' ? (
            <>
              <div className="panel-card" style={{ marginBottom: 10 }}>
                <div
                  style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}
                >
                  <label htmlFor="diplomacy-executor" style={{ fontSize: 12, color: '#bba98b' }}>
                    執行武將（須為駐紮我方都市的閒置武將；成功率吃政治）：
                  </label>
                  {executors.length === 0 ? (
                    <span style={{ fontSize: 12, color: '#f5a599' }}>
                      目前無可指派的閒置武將，無法執行外交命令。
                    </span>
                  ) : (
                    <select
                      id="diplomacy-executor"
                      value={effectiveExecutorId}
                      onChange={(e) => setExecutorId(e.target.value)}
                    >
                      {executors.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name}（政治 {getEffectiveGeneralStats(state, g).politics} · 駐
                          {state.cities[g.cityId]?.name ?? ''}）
                        </option>
                      ))}
                    </select>
                  )}
                  <span style={{ fontSize: 12, color: '#bba98b' }}>
                    每對對象每季限 1 次外交命令；費用無論成敗皆扣除。
                  </span>
                </div>
                {lastResult && (
                  <div
                    style={{
                      marginTop: 8,
                      fontSize: 13,
                      color: lastResult.ok ? '#9cd177' : '#f5a599',
                      lineHeight: 1.6,
                    }}
                  >
                    {lastResult.text}
                  </div>
                )}
              </div>

              {factionRows.map((faction) => {
                const isMine = faction.id === playerFactionId;
                const rel = isMine
                  ? null
                  : getRelation(state, playerFactionId, faction.id);
                const cityCount = countFactionCities(state, faction.id);
                const usedThisTurn = rel?.lastDiplomacyTurn === state.turn;
                const suzerain = getVassalSuzerain(state, faction.id);
                const isExpanded = expandedId === faction.id;
                const truceLeft =
                  rel?.status === 'truce' && rel.truceUntilTurn !== undefined
                    ? Math.max(0, rel.truceUntilTurn - state.turn)
                    : null;
                const tradeLeft =
                  rel?.tradeBonusUntilTurn !== undefined
                    ? Math.max(0, rel.tradeBonusUntilTurn - state.turn)
                    : null;
                return (
                  <div key={faction.id} className="panel-card" style={{ marginBottom: 8 }}>
                    <div
                      style={{
                        display: 'flex',
                        gap: 8,
                        alignItems: 'center',
                        cursor: isMine ? 'default' : 'pointer',
                      }}
                      onClick={() => {
                        if (!isMine) setExpandedId(isExpanded ? null : faction.id);
                      }}
                    >
                      {!isMine &&
                        (isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />)}
                      <span
                        className="faction-dot"
                        style={{ backgroundColor: faction.color, width: 10, height: 10 }}
                      />
                      <strong>{faction.name}</strong>
                      <span style={{ fontSize: 12, color: '#bba98b' }}>
                        {faction.rulerName} · {cityCount} 城
                      </span>
                      <span style={{ fontSize: 12, color: '#e5c97a' }}>
                        聲望 {faction.prestige ?? 50}
                      </span>
                      {isMine ? (
                        <span className="culture-pill">本國</span>
                      ) : (
                        <>
                          <span
                            style={{
                              fontSize: 13,
                              fontWeight: 700,
                              color: relationColor(rel!.value),
                            }}
                          >
                            關係 {rel!.value > 0 ? `+${rel!.value}` : rel!.value}
                          </span>
                          <span className="culture-pill">
                            {RELATION_STATUS_LABELS[rel!.status]}
                          </span>
                          {truceLeft !== null && truceLeft > 0 && (
                            <span style={{ fontSize: 12, color: '#a8d5ff' }}>
                              停戰剩 {truceLeft} 季
                            </span>
                          )}
                          {tradeLeft !== null && tradeLeft > 0 && (
                            <span style={{ fontSize: 12, color: '#ffd670' }}>
                              貿易 +15% 剩 {tradeLeft} 季
                            </span>
                          )}
                          {suzerain && (
                            <span style={{ fontSize: 12, color: '#e8a06a' }}>
                              {suzerain === playerFactionId
                                ? '我方附庸'
                                : `附庸於「${state.factions[suzerain]?.name ?? suzerain}」`}
                            </span>
                          )}
                          {rel!.jointWarTarget && (
                            <span style={{ fontSize: 12, color: '#f5a599' }}>
                              共同出兵目標：「
                              {state.factions[rel!.jointWarTarget]?.name ?? rel!.jointWarTarget}」
                            </span>
                          )}
                          {usedThisTurn && (
                            <span style={{ fontSize: 12, color: '#bba98b' }}>本季已用過</span>
                          )}
                        </>
                      )}
                    </div>

                    {isExpanded && !isMine && (
                      <div style={{ marginTop: 8, borderTop: '1px solid #4a3823', paddingTop: 8 }}>
                        {ACTION_ORDER.map((action) => {
                          const jointTargetId =
                            jointWarTargetByFaction[faction.id] ?? warTargets[0]?.id;
                          const check = canPerformDiplomacy(
                            state,
                            action,
                            faction.id,
                            effectiveExecutorId || undefined,
                            jointTargetId,
                          );
                          const bd = getDiplomacyChanceBreakdown(
                            state,
                            action,
                            faction.id,
                            effectiveExecutorId || undefined,
                            jointTargetId,
                          );
                          const isNoRoll = action === 'gift' || action === 'declare_war';
                          return (
                            <div
                              key={action}
                              style={{
                                display: 'flex',
                                gap: 8,
                                alignItems: 'center',
                                padding: '6px 0',
                                borderBottom: '1px solid rgba(74, 56, 35, 0.5)',
                                flexWrap: 'wrap',
                              }}
                            >
                              <strong style={{ width: 110, fontSize: 13 }}>
                                {DIPLOMACY_ACTION_LABELS[action]}
                              </strong>
                              <span style={{ fontSize: 12, color: '#e5b95c', width: 52 }}>
                                金 {DIPLOMACY_ACTION_COSTS[action]}
                              </span>
                              <span style={{ fontSize: 12, color: '#a8d5ff', width: 150 }}>
                                {isNoRoll
                                  ? '必定成功'
                                  : `成功率 ${Math.round(bd.total)}%（基準 ${bd.base}%${
                                      bd.relationBonus !== 0
                                        ? ` ＋ 關係 ${bd.relationBonus > 0 ? '+' : ''}${Math.round(bd.relationBonus * 10) / 10}%`
                                        : ''
                                    }${
                                      bd.politicsBonus !== 0
                                        ? ` ＋ 政治 ${Math.round(bd.politicsBonus * 10) / 10}%`
                                        : ''
                                    }${
                                      bd.situationalBonus !== 0
                                        ? ` ＋ 情勢 ${bd.situationalBonus}%`
                                        : ''
                                    }${
                                      bd.strengthBonus !== 0
                                        ? ` ＋ 實力 ${bd.strengthBonus > 0 ? '+' : ''}${bd.strengthBonus}%`
                                        : ''
                                    }${
                                      bd.prestigeBonus !== 0
                                        ? ` ＋ 聲望 ${bd.prestigeBonus > 0 ? '+' : ''}${bd.prestigeBonus}%`
                                        : ''
                                    }，上限 ${bd.cap}%）`}
                              </span>
                              <span
                                style={{ fontSize: 12, color: '#bba98b', flex: 1, minWidth: 200 }}
                              >
                                {ACTION_EFFECTS[action]}
                              </span>
                              {action === 'marriage' && myPrincesses.length > 0 && (
                                <select
                                  value={marriagePrincessId}
                                  onChange={(e) => setMarriagePrincessId(e.target.value)}
                                  title="嫁出待嫁公主（關係 +50、雙方聲望 +5）；不選則為政治聯姻（關係 +40）"
                                >
                                  <option value="">政治聯姻（不需公主）</option>
                                  {myPrincesses.map((p) => (
                                    <option key={p.id} value={p.id}>
                                      公主「{p.name}」嫁往外國（關係 +50）
                                    </option>
                                  ))}
                                </select>
                              )}
                              {action === 'joint_war' && (
                                <select
                                  value={jointTargetId ?? ''}
                                  onChange={(e) =>
                                    setJointWarTargetByFaction((prev) => ({
                                      ...prev,
                                      [faction.id]: e.target.value,
                                    }))
                                  }
                                  title="我方交戰對象（共同出兵目標）"
                                >
                                  {warTargets.length === 0 && (
                                    <option value="">（我方目前無交戰對象）</option>
                                  )}
                                  {warTargets.map((f) => (
                                    <option key={f.id} value={f.id}>
                                      目標：{f.name}
                                    </option>
                                  ))}
                                </select>
                              )}
                              <button
                                type="button"
                                className="btn btn-sm btn-primary"
                                disabled={!check.allowed}
                                title={check.allowed ? undefined : check.reason}
                                onClick={() => handlePerform(action, faction.id)}
                              >
                                執行
                              </button>
                              {!check.allowed && check.reason && (
                                <span style={{ fontSize: 12, color: '#f5a599', width: '100%' }}>
                                  {check.reason}
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
              <p style={{ margin: '4px 0 0', fontSize: 12, color: '#bba98b', lineHeight: 1.7 }}>
                同盟／停戰／附庸期間不得互相攻擊；攻擊中立對象會自動正式宣戰（關係 −30）。
                宣戰本身免費，對同盟／停戰／附庸宣戰視為背盟／毀約：關係 −60、貿易協定立即失效、其餘關係各
                −5。王室聯姻可為政治聯姻（不需公主，關係 +40），或嫁出待嫁公主（關係 +50、雙方聲望 +5）。
              </p>
            </>
          ) : (
            <>
              <div className="panel-card" style={{ marginBottom: 10 }}>
                <div
                  style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}
                >
                  <label htmlFor="strategy-executor" style={{ fontSize: 12, color: '#bba98b' }}>
                    執行武將（須為駐紮我方都市的閒置武將；成功率吃智謀）：
                  </label>
                  {strategyExecutors.length === 0 ? (
                    <span style={{ fontSize: 12, color: '#f5a599' }}>
                      目前無可指派的閒置武將，無法執行策略命令。
                    </span>
                  ) : (
                    <select
                      id="strategy-executor"
                      value={effectiveStrategyExecutorId}
                      onChange={(e) => setStrategyExecutorId(e.target.value)}
                    >
                      {strategyExecutors.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name}（智謀 {getEffectiveGeneralStats(state, g).intellect} · 駐
                          {state.cities[g.cityId]?.name ?? ''}）
                        </option>
                      ))}
                    </select>
                  )}
                  <span style={{ fontSize: 12, color: '#bba98b' }}>
                    每對對象每季限 1 次策略命令（與外交分開計）；費用無論成敗皆扣除；策略永不自動宣戰。
                  </span>
                </div>
                {lastResult && (
                  <div
                    style={{
                      marginTop: 8,
                      fontSize: 13,
                      color: lastResult.ok ? '#9cd177' : '#f5a599',
                      lineHeight: 1.6,
                    }}
                  >
                    {lastResult.text}
                  </div>
                )}
              </div>

              {factionRows.map((faction) => {
                const isMine = faction.id === playerFactionId;
                const rel = isMine
                  ? null
                  : getRelation(state, playerFactionId, faction.id);
                const cityCount = countFactionCities(state, faction.id);
                const usedThisTurn = rel?.lastStrategyTurn === state.turn;
                const isExpanded = expandedId === faction.id;
                const tradeBlockLeft =
                  rel && hasActiveTradeBlock(state, faction.id) && rel.tradeBlockUntilTurn !== undefined
                    ? Math.max(0, rel.tradeBlockUntilTurn - state.turn)
                    : null;
                const counterIntelLeft =
                  rel &&
                  hasActiveCounterIntel(state, playerFactionId, faction.id) &&
                  rel.counterIntelUntilTurn !== undefined
                    ? Math.max(0, rel.counterIntelUntilTurn - state.turn)
                    : null;
                const targetCities = Object.values(state.cities)
                  .filter((c) => c.factionId === faction.id)
                  .sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'));
                const targetGenerals = Object.values(state.generals)
                  .filter((g) => g.factionId === faction.id && g.status === 'active')
                  .sort(
                    (a, b) =>
                      getEffectiveGeneralStats(state, b).intellect -
                      getEffectiveGeneralStats(state, a).intellect,
                  );
                return (
                  <div key={faction.id} className="panel-card" style={{ marginBottom: 8 }}>
                    <div
                      style={{
                        display: 'flex',
                        gap: 8,
                        alignItems: 'center',
                        cursor: isMine ? 'default' : 'pointer',
                      }}
                      onClick={() => {
                        if (!isMine) setExpandedId(isExpanded ? null : faction.id);
                      }}
                    >
                      {!isMine &&
                        (isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />)}
                      <span
                        className="faction-dot"
                        style={{ backgroundColor: faction.color, width: 10, height: 10 }}
                      />
                      <strong>{faction.name}</strong>
                      <span style={{ fontSize: 12, color: '#bba98b' }}>
                        {faction.rulerName} · {cityCount} 城
                      </span>
                      <span style={{ fontSize: 12, color: '#e5c97a' }}>
                        聲望 {faction.prestige ?? 50}
                      </span>
                      {isMine ? (
                        <span className="culture-pill">本國</span>
                      ) : (
                        <>
                          <span
                            style={{
                              fontSize: 13,
                              fontWeight: 700,
                              color: relationColor(rel!.value),
                            }}
                          >
                            關係 {rel!.value > 0 ? `+${rel!.value}` : rel!.value}
                          </span>
                          <span className="culture-pill">
                            {RELATION_STATUS_LABELS[rel!.status]}
                          </span>
                          {tradeBlockLeft !== null && tradeBlockLeft > 0 && (
                            <span style={{ fontSize: 12, color: '#f5a599' }}>
                              商路切斷中（商隊利潤 −50%，剩 {tradeBlockLeft} 季）
                            </span>
                          )}
                          {counterIntelLeft !== null && counterIntelLeft > 0 && (
                            <span style={{ fontSize: 12, color: '#a8d5ff' }}>
                              反間防禦（對我方策略 −10%，剩 {counterIntelLeft} 季）
                            </span>
                          )}
                          {usedThisTurn && (
                            <span style={{ fontSize: 12, color: '#bba98b' }}>本季已用過策略</span>
                          )}
                        </>
                      )}
                    </div>

                    {isExpanded && !isMine && (
                      <div style={{ marginTop: 8, borderTop: '1px solid #4a3823', paddingTop: 8 }}>
                        {STRATEGY_ORDER.map((action) => {
                          const isCityAction = STRATEGY_CITY_ACTIONS.includes(action);
                          const isGeneralAction = STRATEGY_GENERAL_ACTIONS.includes(action);
                          const generalOptions = isGeneralAction
                            ? action === 'assassinate'
                              ? targetGenerals.filter((g) => !g.isRuler)
                              : targetGenerals
                            : [];
                          const selectedCityId =
                            targetCityByFaction[faction.id] ?? targetCities[0]?.id;
                          const selectedGeneralId =
                            targetGeneralByFaction[faction.id] ?? generalOptions[0]?.id;
                          const check = canPerformStrategy(
                            state,
                            action,
                            faction.id,
                            effectiveStrategyExecutorId || undefined,
                            isCityAction ? selectedCityId : undefined,
                            isGeneralAction ? selectedGeneralId : undefined,
                          );
                          const bd = getStrategyChanceBreakdown(
                            state,
                            action,
                            faction.id,
                            effectiveStrategyExecutorId || undefined,
                            isCityAction ? selectedCityId : undefined,
                            isGeneralAction ? selectedGeneralId : undefined,
                          );
                          const sabotageLeft =
                            action === 'infiltrate' && selectedCityId
                              ? getSabotageTurnsLeft(state, selectedCityId)
                              : 0;
                          const chanceText = `成功率 ${bd.total}%（基準 ${bd.base}% ＋ 智謀差 ${
                            bd.intellectBonus > 0 ? '+' : ''
                          }${bd.intellectBonus}%${
                            bd.traitBonus !== 0 ? ` ＋ 特技 +${bd.traitBonus}%` : ''
                          }${
                            bd.loyaltyDefense !== 0 ? ` − 忠誠防禦 ${-bd.loyaltyDefense}%` : ''
                          }${bd.ordoPenalty !== 0 ? ' − 斡耳朵 20%' : ''}${
                            bd.assassinPenalty !== 0 ? ' − 暗殺 15%' : ''
                          }${
                            bd.counterIntelPenalty !== 0 ? ' − 反間防禦 10%' : ''
                          }，夾 ${bd.floor}%～${bd.cap}%）`;
                          return (
                            <div
                              key={action}
                              style={{
                                display: 'flex',
                                gap: 8,
                                alignItems: 'center',
                                padding: '6px 0',
                                borderBottom: '1px solid rgba(74, 56, 35, 0.5)',
                                flexWrap: 'wrap',
                              }}
                            >
                              <strong style={{ width: 110, fontSize: 13 }}>
                                {STRATEGY_ACTION_LABELS[action]}
                              </strong>
                              <span style={{ fontSize: 12, color: '#e5b95c', width: 52 }}>
                                金 {STRATEGY_ACTION_COSTS[action]}
                              </span>
                              <span style={{ fontSize: 12, color: '#a8d5ff', width: 340 }}>
                                {chanceText}
                              </span>
                              <span style={{ fontSize: 12, color: '#bba98b', width: '100%' }}>
                                我方智謀 {bd.myIntellect} ／ 敵方智謀 {bd.enemyIntellect} ·{' '}
                                {STRATEGY_EFFECTS[action]}
                                {action === 'assassinate' && '（君主不可暗殺）'}
                                {sabotageLeft > 0 &&
                                  `（該城內應已買通，剩 ${sabotageLeft} 季；再次買通將刷新期限）`}
                              </span>
                              {isCityAction && (
                                <select
                                  value={selectedCityId ?? ''}
                                  onChange={(e) =>
                                    setTargetCityByFaction((prev) => ({
                                      ...prev,
                                      [faction.id]: e.target.value,
                                    }))
                                  }
                                  title="目標都市"
                                >
                                  {targetCities.length === 0 && (
                                    <option value="">（對方無都市）</option>
                                  )}
                                  {targetCities.map((c) => (
                                    <option key={c.id} value={c.id}>
                                      目標都市：{c.name}
                                      {getSabotageTurnsLeft(state, c.id) > 0
                                        ? `（內應已買通，剩 ${getSabotageTurnsLeft(state, c.id)} 季）`
                                        : ''}
                                    </option>
                                  ))}
                                </select>
                              )}
                              {isGeneralAction && (
                                <select
                                  value={selectedGeneralId ?? ''}
                                  onChange={(e) =>
                                    setTargetGeneralByFaction((prev) => ({
                                      ...prev,
                                      [faction.id]: e.target.value,
                                    }))
                                  }
                                  title="目標武將"
                                >
                                  {generalOptions.length === 0 && (
                                    <option value="">（對方無可選武將）</option>
                                  )}
                                  {generalOptions.map((g) => (
                                    <option key={g.id} value={g.id}>
                                      目標武將：{g.name}
                                      （智謀 {getEffectiveGeneralStats(state, g).intellect} · 忠誠{' '}
                                      {isLoyaltyExempt(g) ? '—' : g.loyalty}
                                      {g.traits.includes('斡耳朵') ? ' · 斡耳朵' : ''}）
                                    </option>
                                  ))}
                                </select>
                              )}
                              <button
                                type="button"
                                className="btn btn-sm btn-primary"
                                disabled={!check.allowed}
                                title={check.allowed ? undefined : check.reason}
                                onClick={() =>
                                  handlePerformStrategy(
                                    action,
                                    faction.id,
                                    isCityAction ? selectedCityId : undefined,
                                    isGeneralAction ? selectedGeneralId : undefined,
                                  )
                                }
                              >
                                執行
                              </button>
                              {!check.allowed && check.reason && (
                                <span style={{ fontSize: 12, color: '#f5a599', width: '100%' }}>
                                  {check.reason}
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
              <p style={{ margin: '4px 0 0', fontSize: 12, color: '#bba98b', lineHeight: 1.7 }}>
                策略命令僅可對非同盟、非停戰期的他勢力使用（同盟／停戰／宗主↔附庸皆不可用）；與攻擊不同，策略永不自動宣戰，成功與失敗皆只扣關係值（不低於
                −100）。成功率基準公式：20% ＋（我方智謀 − 敵方智謀）× 1.8% ＋ 特技加成（策士
                +10%、奇謀 +10%、外交 +5%，可疊加）− 忠誠防禦（離間／暗殺：忠誠 ≥90 時 −20%、75–89
                時 −10%），夾在 10%～92%。敵方智謀：武將目標用該武將智謀，都市目標用太守智謀（無太守用君主），勢力目標用軍師智謀（無軍師用君主）。
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
