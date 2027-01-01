/**
 * 靜態資源路徑 helper。
 *
 * public/ 下的檔案在執行期以字串引用（'/assets/...'），Vite 的 base 不會改寫
 * 這些字串；本機開發 base 為 '/'，GitHub Pages 專案站 base 為
 * '/genghis-khan-game/'，故所有執行期資源路徑統一經此函式加上 base。
 * 本機與測試環境（BASE_URL 為 '/'）回傳值與原字串相同。
 */
export function assetUrl(path: string): string {
  const base = import.meta.env.BASE_URL ?? '/';
  const p = path.startsWith('/') ? path.slice(1) : path;
  return `${base}${p}`;
}
