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
          <h2>遊玩與操作指南（3D 歐亞寫實沙盤版）</h2>
          <button type="button" className="btn btn-sm" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="modal-body">
          <div>
            <strong style={{ color: '#f2cb79' }}>1. 3D 寫實地形與鏡頭操作（240 × 100）</strong>
            <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
              <li>預設<strong>全螢幕無網格</strong>呈現歐亞 3D 立體起伏地形、雪峰、河流與海岸線。</li>
              <li><strong>左鍵拖曳</strong>或 <code>WASD</code> / 方向鍵平移地圖；<strong>右鍵拖曳</strong>或 <code>Q</code> / <code>E</code> 調整旋轉與俯仰角度。</li>
              <li>滑鼠<strong>滾輪</strong>（或右上 <code>+</code> / <code>-</code>）縮放視角；點擊<strong>重置視角</strong>回到首都；右下迷你地圖可點擊跳轉。</li>
            </ul>
          </div>

          <div>
            <strong style={{ color: '#f2cb79' }}>2. 點選指令選單與行軍網格</strong>
            <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
              <li><strong>點選目標才顯示選單</strong>：點擊都市、部隊或陸地格位，左側會彈出精簡指令卡（可按 <code>×</code>、<code>Esc</code> 或點擊海洋關閉）。</li>
              <li>上方工具列提供 <strong>都市 / 部隊 / 商隊</strong> 快速清單按鈕，隨時可切換焦點。</li>
              <li>選取我方部隊時，3D 地形上會自動投射<strong>可達綠色六角格網格</strong>與路徑預覽光帶，點擊即可行軍。</li>
            </ul>
          </div>

          <div>
            <strong style={{ color: '#f2cb79' }}>3. 工作隊建設、內政與季節循環</strong>
            <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
              <li>選取「工作隊」後可切換「基礎建設 / 文化特色建築」分頁：修築／拆除街道、開墾農田、牧場、村落、市場、學堂或築造新都市。</li>
              <li>己方都市選單分為「<strong>內政 / 編組 / 商隊</strong>」三個分頁，管理稅率、投資、擴建與徵兵。</li>
              <li>河流沿岸農田可享額外 +15 糧食豐收；秋季農產 +40%；冬季降雪且行軍與商隊消耗提高。</li>
            </ul>
          </div>

          <div>
            <strong style={{ color: '#f2cb79' }}>4. 跨城商隊、特產品與文化解鎖</strong>
            <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
              <li>全歐亞擁有 28 種區域特產與動態季節商情，派往<strong>異文化都市</strong>可享 +50% 利潤並帶回文化傳播。</li>
              <li>文化分數達標後可解鎖絲路驛站、大運河水利、皇家牧馬場、石造要塞與 5 種跨文化特色精銳兵種。</li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
};
