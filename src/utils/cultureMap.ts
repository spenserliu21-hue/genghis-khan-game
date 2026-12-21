import type { City, CultureId } from '../types/game';
import { hexDistance } from './hex';

/**
 * 地圖文化圈劃分（Phase 3B-11）：Voronoi 劃分。
 *
 * 每一格歸屬離它最近的那座都市的文化圈——建在哪個文化圈裡，
 * 新城就用那個文化圈的風格，不再按建城勢力的文化圈決定。
 *
 * - 中心：當前 `state.cities` 的全部都市；開局即 34 座名城。
 *   之後玩家／AI 築的新城本身已按地點決定文化，也會成為後續劃分的中心。
 * - 平手：多座都市距離相同時，以都市 id 字典序最小者為準，
 *   結果確定性、可重現（不用隨機數）。
 * - 無都市時（理論上不會發生）兜底回傳蒙古文化圈，避免 undefined。
 */
export function getNearestCity(
  cities: Record<string, City> | City[],
  col: number,
  row: number,
): City | undefined {
  const list = (Array.isArray(cities) ? [...cities] : Object.values(cities)).sort((a, b) =>
    a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
  );
  let best: City | undefined;
  let bestDist = Infinity;
  for (const city of list) {
    const d = hexDistance({ col, row }, { col: city.col, row: city.row });
    if (d < bestDist) {
      bestDist = d;
      best = city;
    }
  }
  return best;
}

export function getCultureAt(
  cities: Record<string, City> | City[],
  col: number,
  row: number,
): CultureId {
  return getNearestCity(cities, col, row)?.culture ?? 'mongol';
}
