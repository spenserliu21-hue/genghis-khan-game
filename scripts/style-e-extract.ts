/**
 * 風格 E 合成總貼圖：抽取開局地圖資料（一次性離線腳本）。
 *
 * 用遊戲自己的程式碼（buildEurasiaWorld + getCultureAt）算出每一格的
 * 地形與所屬文化圈，輸出 JSON 供 scripts/build-style-e-composite.py
 * 合成 eurasia_style_e.jpg。Voronoi 分區與遊戲內新城文化判定共用
 * 同一份邏輯（最近都市、平手取都市 id 字典序最小者），所以合成圖
 * 的分區邊界與遊戲內文化圈一致。
 *
 * 用法：npx vite-node scripts/style-e-extract.ts
 */
import { writeFileSync } from 'node:fs';
import { buildEurasiaWorld } from '../src/data/eurasiaMap';
import { getCultureAt } from '../src/utils/cultureMap';

const world = buildEurasiaWorld('mongol');
const cells = Object.values(world.tiles).map((t) => ({
  col: t.col,
  row: t.row,
  terrain: t.terrain,
  culture: getCultureAt(world.cities, t.col, t.row),
}));
const cities = Object.values(world.cities).map((c) => ({
  id: c.id,
  name: c.name,
  col: c.col,
  row: c.row,
  culture: c.culture,
}));
writeFileSync(
  'scripts/style-e-cells.json',
  JSON.stringify({ cols: 240, rows: 100, cells, cities }, null, 0),
);
console.log(`cells=${cells.length} cities=${cities.length}`);
const byCulture = new Map<string, number>();
for (const c of cells) byCulture.set(c.culture, (byCulture.get(c.culture) ?? 0) + 1);
console.log('land+ocean hexes per culture:', Object.fromEntries(byCulture));
