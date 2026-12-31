import type { CultureId, HalfMonth, Season } from '../types/game';

/** 半月制曆法常數：1 回合 = 15 天（上旬／下旬），1 年 = 24 回合。 */
export const TURNS_PER_MONTH = 2;
export const TURNS_PER_SEASON = 6;
export const TURNS_PER_YEAR = 24;

/** 依回合數計算所屬季度編號（每 6 回合為 1 季，用於外交／策略每季限次冷卻）。 */
export function getSeasonBucket(turn: number): number {
  return Math.floor((Math.max(1, Math.floor(turn)) - 1) / TURNS_PER_SEASON);
}

export const HALF_MONTH_LABELS: Record<HalfMonth, string> = {
  early: '上旬',
  late: '下旬',
};

/** 採稻作雙熟（附帶 5 月下旬夏收小糧）的文化圈。 */
export const DOUBLE_HARVEST_CULTURES: ReadonlySet<CultureId> = new Set<CultureId>([
  'south_chinese',
  'southeast',
  'indian',
  'japanese',
]);

export function seasonForMonth(month: number): Season {
  const m = Math.max(1, Math.min(12, Math.floor(month)));
  if (m <= 3) return 'spring';
  if (m <= 6) return 'summer';
  if (m <= 9) return 'autumn';
  return 'winter';
}

export function defaultMonthForSeason(season: Season): number {
  switch (season) {
    case 'spring':
      return 1;
    case 'summer':
      return 4;
    case 'autumn':
      return 7;
    case 'winter':
      return 10;
  }
}

export function normalizeCalendar(
  year: number,
  season: Season,
  month?: number,
  halfMonth?: HalfMonth
): { year: number; month: number; halfMonth: HalfMonth; season: Season } {
  const safeMonth =
    typeof month === 'number' && Number.isFinite(month) && month >= 1 && month <= 12
      ? Math.floor(month)
      : defaultMonthForSeason(season);
  const safeHalf: HalfMonth = halfMonth === 'late' ? 'late' : 'early';
  return {
    year,
    month: safeMonth,
    halfMonth: safeHalf,
    season: seasonForMonth(safeMonth),
  };
}

export function advanceHalfMonth(
  year: number,
  month: number,
  halfMonth: HalfMonth
): {
  year: number;
  month: number;
  halfMonth: HalfMonth;
  season: Season;
  isNewMonth: boolean;
  isNewSeason: boolean;
  isNewYear: boolean;
} {
  const prevSeason = seasonForMonth(month);
  if (halfMonth === 'early') {
    return {
      year,
      month,
      halfMonth: 'late',
      season: prevSeason,
      isNewMonth: false,
      isNewSeason: false,
      isNewYear: false,
    };
  }
  const nextMonth = month >= 12 ? 1 : month + 1;
  const isNewYear = nextMonth === 1;
  const nextYear = isNewYear ? year + 1 : year;
  const nextSeason = seasonForMonth(nextMonth);
  return {
    year: nextYear,
    month: nextMonth,
    halfMonth: 'early',
    season: nextSeason,
    isNewMonth: true,
    isNewSeason: nextSeason !== prevSeason,
    isNewYear,
  };
}

/** 是否為換季首回合（1 / 4 / 7 / 10 月上旬），歷史事件／季節奇遇／商情刷新皆依此判定。 */
export function isSeasonStartTurn(month: number, halfMonth: HalfMonth): boolean {
  return halfMonth === 'early' && (month === 1 || month === 4 || month === 7 || month === 10);
}

/** 是否為秋收大糧回合（9 月上旬與下旬）。 */
export function isAutumnHarvestTurn(month: number, _halfMonth?: HalfMonth): boolean {
  return month === 9;
}

/** 是否為南方／稻作文化圈的夏收小糧回合（5 月下旬）。 */
export function isSummerRiceHarvestTurn(
  month: number,
  halfMonth: HalfMonth,
  culture: CultureId
): boolean {
  return month === 5 && halfMonth === 'late' && DOUBLE_HARVEST_CULTURES.has(culture);
}

const SHORT_SEASON_LABELS: Record<Season, string> = {
  spring: '春',
  summer: '夏',
  autumn: '秋',
  winter: '冬',
};

export function formatGameDate(
  year: number,
  month: number,
  halfMonth: HalfMonth,
  season?: Season
): string {
  const s = season ?? seasonForMonth(month);
  return `${year}年${month}月${HALF_MONTH_LABELS[halfMonth]}（${SHORT_SEASON_LABELS[s]}）`;
}

export function formatCompactDate(
  year: number,
  month: number,
  halfMonth: HalfMonth
): string {
  return `${year}年${month}月${HALF_MONTH_LABELS[halfMonth]}`;
}
