# 蒼狼紀元：歐亞霸業

受《成吉思汗：蒼狼與白鹿 IV》啟發的原創歐亞大陸六角格大戰略 PC 遊戲（繁體中文）。

## 本機開發與試玩指令

```powershell
# 1. 安裝套件（初次執行或跨電腦接手時）
npm install

# 2. 啟動開發伺服器並在瀏覽器試玩
npm run dev

# 3. 執行單元測試
npm test

# 4. 檢查 TypeScript 型別並建置正式版
npm run build
```

---

## 跨電腦開發與 GitHub 同步指南

### 第一次上傳到 GitHub（在主要電腦）
1. 在 GitHub 建立一個新的 **Private（私人）** 倉庫（例如 `eurasia-conquest`），建立時不要勾選 README 或 .gitignore。
2. 若想用個人 GitHub 帳號提交（避免吃到公司全域 Git 設定），可先在專案資料夾內設定本地作者資訊：
   ```powershell
   git config user.name "你的名字"
   git config user.email "你的個人GitHub信箱"
   ```
3. 綁定遠端倉庫並推送：
   ```powershell
   git remote add origin https://github.com/你的帳號/eurasia-conquest.git
   git push -u origin main
   ```

### 在另一台電腦接手開發
1. 確認該電腦已安裝 **Git** 與 **Node.js (LTS)**。
2. 拉取專案並安裝套件：
   ```powershell
   git clone https://github.com/你的帳號/eurasia-conquest.git
   cd eurasia-conquest
   npm install
   ```
3. 用 Antigravity 打開資料夾，請 AI 讀取 `AGENTS.md` 與 `docs/PROGRESS.md` 即可接續開發。

### 日常同步習慣
- **開始寫之前**：`git pull`
- **收工離開前**：更新 `docs/PROGRESS.md` 後執行 `git add .` → `git commit -m "進度說明"` → `git push`
