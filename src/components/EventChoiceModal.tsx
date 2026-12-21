import { Landmark, ScrollText} from 'lucide-react';
import { EVENT_ART } from '../data/assets';
import { SEASON_LABELS} from '../data/cultures';
import {
getEventBranchAvailability,
type EventBranchId,
type HistoricalEventDef,
} from '../engine/historicalEvents';
import type { GameState} from '../types/game';

interface EventChoiceModalProps {
state: GameState;
event: HistoricalEventDef;
factionId: string;
/** 選擇分支後套用效果（App 呼叫 applyEventChoice、更新狀態並 toast）。 */
onChoose: (branch: EventBranchId) => void;
}

/**
* 歷史事件選擇視窗（Phase 3C-3）。
* 沿用 pendingBattle 的消費模式：事件視窗開啟時阻擋其他操作，直到
* 玩家選完分支（無關閉按鈕、點 backdrop 亦不關閉）；不可用的分支
* 顯示原因（例如 EV-03 A 須統率 ≥ 90）。
*/
export default function EventChoiceModal({
state,
event,
factionId,
onChoose,
}: EventChoiceModalProps) {
const faction = state.factions[factionId];
const availability = getEventBranchAvailability(state, factionId, event);
return (
<div className="modal-backdrop">
<div className="modal-card" onClick={(e) => e.stopPropagation()}>
<div className="modal-header">
<h2>
<Landmark size={18} style={{ verticalAlign: '-3px', marginRight: 6}} />
{event.name}
</h2>
<span style={{ fontSize: 12, color: '#bba98b'}}>
{state.year}年{SEASON_LABELS[state.season]} · {faction?.name?? factionId}
</span>
</div>
<div className="modal-body">
{/* Phase 3C 劇場：事件配圖（緩慢推近），載入失敗時隱藏、只顯示文字。 */}
{EVENT_ART[event.id] && (
<div className="event-art-wrap">
<img
className="event-art-img"
src={EVENT_ART[event.id]}
alt={event.name}
onError={(e) => {
(e.currentTarget as HTMLImageElement).style.display = 'none';
}}
/>
</div>
)}
<p className="event-fade-up" style={{ margin: '0 0 14px', lineHeight: 1.7, animationDelay: '0.15s' }}>{event.narrative}</p>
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
{event.branches.map((branch) => {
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
background: avail.available? '#2a2118': '#241d16',
color: avail.available? '#f3e6c8': '#8a7a63',
cursor: avail.available? 'pointer': 'not-allowed',
opacity: avail.available? 1: 0.65,
}}
>
<div style={{ fontWeight: 700, fontSize: 15, marginBottom: 8}}>
{branch.id === 'A'? '甲': '乙'}・{branch.label}
</div>
<ul style={{ margin: 0, paddingLeft: 18, lineHeight: 1.7, fontSize: 13}}>
{branch.effectText.map((line) => (
<li key={line}>{line}</li>
))}
</ul>
{!avail.available && avail.reason && (
<div style={{ marginTop: 8, fontSize: 12, color: '#f5a599'}}>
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
