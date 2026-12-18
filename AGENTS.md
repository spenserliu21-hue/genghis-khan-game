# AGENTS.md — 蒼狼紀元：歐亞霸業（開發指南）

本專案是一款受《成吉思汗：蒼狼與白鹿 IV》啟發的原創歐亞大陸六角格大戰略 PC 遊戲（繁體中文版）。

## 1. 技術棧
- **前端框架**：React 19 + TypeScript（Vite 6）
- **地圖渲染**：HTML5 2D Canvas（自繪羊皮紙風格六角格大地圖與迷你地圖）
- **圖示**：`lucide-react`
- **測試**：Vitest
- **未來桌面打包（Phase 4）**：Electron / Tauri（Windows `.exe`）

## 2. 目錄結構
- `src/types/`：核心資料型別（`game.ts`）
- `src/utils/`：六角格數學與尋路（`hex.ts`）、本地存讀檔與 JSON 匯入匯出（`storage.ts`）
- `src/data/`：四大文化圈、地形與設施定義（`cultures.ts`）、歐亞大陸地圖與勢力劇本（`eurasiaMap.ts`）
- `src/engine/`：純函式／不可變狀態遊戲引擎（`gameEngine.ts`）與單元測試（`__tests__/`）
- `src/components/`：React UI 元件（主畫面、Canvas 地圖、頂部列、右側檢視面板、編年史、存讀檔與說明視窗）
- `src/styles/`：古風羊皮紙與胡桃木青銅色調主題（`theme.css`）
- `docs/`：`DESIGN.md`（四階段設計書）與 `PROGRESS.md`（進度與跨電腦接手清單）

## 3. 跨電腦開發交接規則
- 每次在新電腦打開本專案，**先閱讀 `docs/PROGRESS.md` 與 `docs/DESIGN.md`**，確認目前所處階段與待辦事項。
- 遊戲核心邏輯盡量維持在 `src/engine/` 與 `src/utils/` 的純 TypeScript 函式中，與 React UI 解耦，方便單元測試與未來擴充。
- 新增或修改遊戲機制後，請同步更新 `src/engine/__tests__/gameEngine.test.ts` 與 `docs/PROGRESS.md`。
- 執行指令前請確認已安裝 Node.js LTS；於 Windows PowerShell 下若剛安裝完 Node，請確認 `npm test` 與 `npm run build` 通過。
