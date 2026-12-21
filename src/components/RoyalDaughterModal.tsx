import { Crown, HeartHandshake } from 'lucide-react';
import { CULTURES } from '../data/cultures';
import { getDebutAge } from '../engine/royalFamily';
import type { GameState, General } from '../types/game';

interface RoyalDaughterModalProps {
  state: GameState;
  child: General;
  /** 玩家選擇路線後套用（App 呼叫 resolveDaughterChoice、更新狀態並 toast）。 */
  onChoose: (route: 'A' | 'B') => void;
}

/**
 * 王室冊封視窗（Phase 4，SPEC §2.4.2）。
 * 君主女兒滿 15 歲（快速成長為 6 歲）時彈出，沿用 EventChoiceModal 的
 * 阻擋式消費模式：無關閉按鈕、點 backdrop 亦不關閉，直到玩家選完路線。
 */
export default function RoyalDaughterModal({ state, child, onChoose }: RoyalDaughterModalProps) {
  const faction = state.factions[child.factionId ?? ''];
  const debutAge = getDebutAge(state);
  return (
    <div className="modal-backdrop">
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>
            <Crown size={18} style={{ verticalAlign: '-3px', marginRight: 6 }} />
            王室冊封：公主「{child.name}」成年
          </h2>
          <span style={{ fontSize: 12, color: '#bba98b' }}>
            {state.year}年 · {faction?.name ?? ''}
          </span>
        </div>
        <div className="modal-body">
          <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginBottom: 12 }}>
            <img
              src={child.portraitUrl}
              alt={child.name}
              style={{ width: 64, height: 64, borderRadius: 8, objectFit: 'cover' }}
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).style.display = 'none';
              }}
            />
            <div style={{ fontSize: 13, lineHeight: 1.8 }}>
              <div>
                公主「{child.name}」年滿 {debutAge} 歲，{child.traitNote ?? '王室血脈'}。
              </div>
              <div style={{ color: '#d7c8ab' }}>
                統 {child.leadership}／武 {child.combat}／智 {child.intellect}／政 {child.politics}
                ｜適性：騎{child.aptitudes.cavalry} 弓{child.aptitudes.archery} 步
                {child.aptitudes.infantry} 攻{child.aptitudes.siege} 水{child.aptitudes.naval}
                ｜特技：{child.traits.join('・') || '無'}
              </div>
              <div style={{ color: '#bba98b', fontSize: 12 }}>
                母系文化圈：{child.motherCulture ? CULTURES[child.motherCulture]?.name : '—'}
              </div>
            </div>
          </div>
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
            <HeartHandshake size={14} />
            君主請決斷：公主的命運，將由您親自冊封。
          </p>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <button
              type="button"
              onClick={() => onChoose('A')}
              style={{
                textAlign: 'left',
                padding: '12px 14px',
                borderRadius: 10,
                border: '1px solid #8a6d3b',
                background: '#2a2118',
                color: '#f3e6c8',
                cursor: 'pointer',
              }}
            >
              <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 8 }}>
                甲・登錄為本國女武將
              </div>
              <ul style={{ margin: 0, paddingLeft: 18, lineHeight: 1.7, fontSize: 13 }}>
                <li>身分「一門・女性」，忠誠鎖定 100</li>
                <li>派駐首都，可統兵出征、任太守</li>
                <li>可參與內政／外交／策略</li>
              </ul>
            </button>
            <button
              type="button"
              onClick={() => onChoose('B')}
              style={{
                textAlign: 'left',
                padding: '12px 14px',
                borderRadius: 10,
                border: '1px solid #8a6d3b',
                background: '#2a2118',
                color: '#f3e6c8',
                cursor: 'pointer',
              }}
            >
              <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 8 }}>
                乙・冊封為公主待嫁
              </div>
              <ul style={{ margin: 0, paddingLeft: 18, lineHeight: 1.7, fontSize: 13 }}>
                <li>保留於「王室後宮／待嫁公主」名單</li>
                <li>不佔部隊欄位</li>
                <li>可許配麾下將領晉升一門，或嫁往外國（外交聯姻關係 +50）</li>
              </ul>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
