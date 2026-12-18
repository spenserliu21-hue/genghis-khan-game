# 開發進度與交接紀錄（PROGRESS.md）

## 目前狀態：Phase 1（MVP 可玩版）已完成並通過測試與建置

### Phase 1 檢查清單
- [x] Vite + React + TypeScript + Vitest 專案骨架與依賴安裝
- [x] 繁體中文古風 UI 主題與全螢幕配置
- [x] 六角格座標數學（odd-r offset ↔ pixel ↔ cube）、移動消耗與 Dijkstra 尋路
- [x] 38×18 歐亞大陸精簡地圖、四大文化圈與六大勢力（15 座名城）
- [x] 工作隊系統：修築街道、開墾農田、牧場、村落、市場、學堂、築造新都市
- [x] 都市內政：稅率調整、內政投資、編組部隊、都市規模升級（Lv.1–5）、收入預估明細
- [x] 季節回合推進、冬季／秋季環境影響、輕量 AI 勢力建設行為
- [x] 標題畫面、HTML5 Canvas 地圖＋迷你地圖、編年史紀錄、存讀檔（3 槽＋自動存檔＋JSON 匯出匯入）
- [x] 單元測試（`npm test`）與建置檢查（`npm run build`）通過
- [x] 本地 Git 倉庫初始化與初始提交

---

## 下一步：Phase 2 待辦規劃
1. 在 `src/types/game.ts` 擴充 `Caravan`（商隊）與 `SpecialtyGood`（特產品）資料結構。
2. 實作商隊編組與跨文化都市自動往復貿易邏輯（優先沿道路尋路）。
3. 加入文化傳播計算（商隊抵達異文化都市後提升我方對應文化領域分數，並於 UI 顯示文化解鎖進度）。
4. 新增外來文化等級解鎖表（例如：中華建築達標解鎖石城牆／高階市場、伊斯蘭商業達標提升貿易利潤）。

---

## 跨電腦接手提示
在新電腦 `git pull` 後，請先跑：
```powershell
npm install
npm test
npm run dev
```
並告訴 Antigravity：「請閱讀 `AGENTS.md` 與 `docs/PROGRESS.md`，我們繼續下一階段開發。」
