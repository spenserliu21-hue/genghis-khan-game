import { Crown } from 'lucide-react';
import { SEASON_LABELS } from '../data/cultures';
import { ENDING_INFO } from '../engine/royalFamily';
import type { GameState, PendingEnding } from '../types/game';

interface EndingModalProps {
  state: GameState;
  ending: PendingEnding;
  /** 繼續遊戲：只清除待顯示結局，已達成紀錄保留（SPEC §4.6）。 */
  onContinue: () => void;
}

/**
 * 結局畫面（Phase 4，SPEC §4.6）。
 * 季末結算檢查後由 App 彈出；結局後可繼續遊玩（不強制結束遊戲）。
 */
export default function EndingModal({ state, ending, onContinue }: EndingModalProps) {
  const info = ENDING_INFO[ending.kind];
  const faction = state.factions[state.playerFactionId];

  const stats: string[] = [];
  if (ending.kind === 'unification') {
    stats.push('主要敵國皆已滅亡（他國皆無都市）');
  }
  if (ending.kind === 'tribute') {
    stats.push(`歐亞和平已維持 ${faction?.peaceSeasons ?? 0} 季（須 8 季）`);
  }

  return (
    <div className="modal-backdrop">
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>
            <Crown size={18} style={{ verticalAlign: '-3px', marginRight: 6 }} />
            結局・{info.title}
          </h2>
          <span style={{ fontSize: 12, color: '#bba98b' }}>
            {ending.year}年{SEASON_LABELS[ending.season]} · {faction?.name ?? ''}
          </span>
        </div>
        <div className="modal-body">
          <p style={{ margin: '0 0 12px', lineHeight: 1.8, fontSize: 14 }}>{info.description}</p>
          <ul style={{ margin: '0 0 14px', paddingLeft: 18, lineHeight: 1.8, fontSize: 13 }}>
            {stats.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <p style={{ margin: '0 0 14px', fontSize: 12.5, color: '#bba98b', lineHeight: 1.7 }}>
            史官已將此功業載入編年史。霸業未竟之處，仍可繼續經營——結局之後，遊戲繼續進行。
          </p>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-primary" onClick={onContinue}>
              繼續遊戲
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
