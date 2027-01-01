import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// GitHub Pages 專案站：https://<user>.github.io/genghis-khan-game/
// GITHUB_PAGES=true 建置時用子路徑 base；本機開發（npm run dev）與本機建置維持 '/'。
// 執行期資源路徑（public/ 下的 '/assets/...' 字串）由 src/utils/assetPath.ts
// 的 assetUrl() 加上 base，Vite 的 base 只處理打包產物與 index.html。
const isPages = process.env.GITHUB_PAGES === 'true'

export default defineConfig({
  plugins: [react()],
  base: isPages ? '/genghis-khan-game/' : '/',
})
