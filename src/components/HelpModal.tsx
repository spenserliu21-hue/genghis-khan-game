import React from 'react';
import { X } from 'lucide-react';

interface HelpModalProps {
  onClose: () => void;
}

export const HelpModal: React.FC<HelpModalProps> = ({ onClose }) => {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>遊玩與操作指南（Phase 1 MVP）</h2>
          <button type="button" className="btn btn-sm" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="modal-body">
          <div>
            <strong style={{ color: '#f2cb79' }}>1. 地圖瀏覽操作</strong>
            <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
              <li>按住滑鼠左鍵拖曳地圖，或使用鍵盤 <code>WASD</code> / 方向鍵平移視野。</li>
              <li>滑鼠滾輪可縮放歐亞大陸比例，右下角「迷你地圖」可直接點擊跳轉位置。</li>
              <li>點擊任意六角格可於右側面板查看地形、都市或部隊情報。</li>
            </ul>
          </div>

          <div>
            <strong style={{ color: '#f2cb79' }}>2. 部隊移動與工作隊建設</strong>
            <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
              <li>點選我方部隊（或從右側「部隊」分頁選擇），地圖會以亮框標示本季可到達的格位。</li>
              <li>直接點擊亮框格位即可行軍移動（沿街道移動每格僅需 0.5 行動力）。</li>
              <li>選取「工作隊」後，在右側面板可執行：<strong>修築街道、拆除街道、開墾農田、建設牧場、建立村落、建造市場、興建學堂</strong>，或於空地<strong>築造新都市</strong>（須與現有都市間隔 3 格以上）。</li>
            </ul>
          </div>

          <div>
            <strong style={{ color: '#f2cb79' }}>3. 都市內政與季節循環</strong>
            <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
              <li>在己方都市周邊 2 格內建造農田、牧場、村落、市場，會直接反映於每季稅收與糧食預估。</li>
              <li>用街道把兩座都市連通後，會產生額外的商路貿易加成（連通異文化都市加成更高！）。</li>
              <li>秋季農田產量 +40%；冬季行軍消耗提高、農產減緩。點選右上角「進入下一季」推進時間。</li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
};
