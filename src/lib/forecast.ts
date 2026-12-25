function dayNumber(date: string): number {
  return Date.parse(`${date}T00:00:00.000Z`);
}

export interface ForecastPoint {
  date: string;
  value: number;
  dayOffset: number;
}

interface ForecastRevisionAnchor {
  anchorDay: string;
  weightKg: number;
  bodyFatPercent?: number;
}

interface ForecastMeasurementAnchor {
  date: string;
  weightKg: number;
  bodyFatPercent?: number;
}

export function getValidForecastRevision<T extends ForecastRevisionAnchor>(
  revision: T | undefined,
  measurements: readonly ForecastMeasurementAnchor[],
): T | undefined {
  if (!revision) return undefined;
  const anchor = measurements.find((measurement) => measurement.date === revision.anchorDay);
  if (!anchor || Math.abs(anchor.weightKg - revision.weightKg) > 0.05) return undefined;
  if (
    revision.bodyFatPercent !== undefined &&
    (anchor.bodyFatPercent === undefined || Math.abs(anchor.bodyFatPercent - revision.bodyFatPercent) > 0.05)
  ) return undefined;
  return revision;
}

export function generateLogarithmicForecast(input: {
  startValue: number;
  targetValue: number;
  weeklyRate: number;
  startDate: string;
  maxWeeks?: number;
}): ForecastPoint[] {
  const { startValue, targetValue, weeklyRate, startDate, maxWeeks = 78 } = input;
  const diff = startValue - targetValue;
  if (diff === 0 || weeklyRate <= 0) {
    return [{ date: startDate, value: startValue, dayOffset: 0 }];
  }
  const linearWeeks = Math.ceil(Math.abs(diff) / weeklyRate);
  const totalWeeks = Math.min(linearWeeks, maxWeeks);
  if (totalWeeks === 0) {
    return [{ date: startDate, value: startValue, dayOffset: 0 }];
  }
  const k = weeklyRate / Math.abs(diff);
  const denom = 1 - Math.exp(-k * totalWeeks);
  const points: ForecastPoint[] = [];
  const startNum = dayNumber(startDate);
  const useLinearFallback = denom < 0.01;
  for (let week = 0; week <= totalWeeks; week++) {
    let value: number;
    if (useLinearFallback) {
      value = startValue + ((targetValue - startValue) * week) / totalWeeks;
    } else {
      value = targetValue + (diff * (Math.exp(-k * week) - Math.exp(-k * totalWeeks))) / denom;
    }
    const date = new Date(startNum + week * 7 * 86400000).toISOString().slice(0, 10);
    points.push({ date, value, dayOffset: week * 7 });
  }
  return points;
}

export interface BreakRange {
  startDate: string;
  endDate: string;
  startOffset: number;
  endOffset: number;
}

export function generateForecastWithFixedBreaks(input: {
  startValue: number;
  targetValue: number;
  weeklyRate: number;
  startDate: string;
  breakEveryWeeks?: number;
  breakWeeks?: number;
  maxWeeks?: number;
  firstBreakAfterWeeks?: number;
}): { points: ForecastPoint[]; breaks: BreakRange[] } {
  const { breakEveryWeeks = 8, breakWeeks = 2, maxWeeks = 78, firstBreakAfterWeeks, ...rest } = input;
  const base = generateLogarithmicForecast({ ...rest, maxWeeks });
  if (base.length <= 1) return { points: base, breaks: [] };
  const startNum = dayNumber(input.startDate);
  const points: ForecastPoint[] = [];
  const breaks: BreakRange[] = [];
  let calendarWeek = 0;
  let baseIndex = 0;
  let isFirstSegment = true;
  while (baseIndex < base.length) {
    const currentBreakEvery = isFirstSegment && firstBreakAfterWeeks !== undefined ? firstBreakAfterWeeks : breakEveryWeeks;
    const remainingDeficit = base.length - baseIndex;
    const segmentSize = Math.min(currentBreakEvery + 1, remainingDeficit);
    for (let i = 0; i < segmentSize; i++) {
      const b = base[baseIndex + i];
      const date = new Date(startNum + calendarWeek * 7 * 86400000).toISOString().slice(0, 10);
      points.push({ date, value: b.value, dayOffset: calendarWeek * 7 });
      calendarWeek++;
    }
    baseIndex += segmentSize;
    isFirstSegment = false;
    if (baseIndex >= base.length) break;
    const breakStartPoint = points[points.length - 1];
    const breakStartOffset = breakStartPoint.dayOffset;
    const breakStartDate = breakStartPoint.date;
    const lastValue = points[points.length - 1].value;
    for (let b = 0; b < breakWeeks; b++) {
      const date = new Date(startNum + calendarWeek * 7 * 86400000).toISOString().slice(0, 10);
      points.push({ date, value: lastValue, dayOffset: calendarWeek * 7 });
      calendarWeek++;
      if (calendarWeek > maxWeeks) break;
    }
    const breakEndDate = points[points.length - 1].date;
    const breakEndOffset = (calendarWeek - 1) * 7;
    breaks.push({ startDate: breakStartDate, endDate: breakEndDate, startOffset: breakStartOffset, endOffset: breakEndOffset });
    if (calendarWeek >= maxWeeks) break;
  }
  return { points, breaks };
}

type DailyIntakeLike = Array<{ day: string; calories: number }>;

/**
 * A stretch this long with nothing logged is an abandoned phase rather than a
 * gap in one. Anything shorter is ordinary life and must not rewind the diet.
 */
export const PHASE_RESTART_GAP_DAYS = 21;

/**
 * The day the current fat loss phase began: the first logged day of the latest
 * unbroken run of tracking, where a run survives gaps shorter than
 * `PHASE_RESTART_GAP_DAYS`.
 *
 * Deliberately forgiving. Metabolic adaptation is a function of how long the
 * body has been under a deficit, and it does not undo itself because a week was
 * logged three days instead of five. Anchoring to a date rather than to an
 * unbroken streak also keeps diet length monotonic, so a missed week can never
 * claw back calories that were already handed out.
 *
 * `notBefore` clamps the phase forward, which is how a finished diet break
 * restarts the clock.
 *
 * `toDate` is the day being asked about, which may be in the future when the app
 * projects a target forward. `asOf` is the last day anything is actually known
 * about, and it is what decides whether the phase has been abandoned. Judging
 * that against a projected date would declare every forward look dormant.
 */
export function deficitPhaseStartDay(
  dailyIntakes: DailyIntakeLike,
  toDate: string,
  options: { notBefore?: string; asOf?: string } = {},
): string | null {
  const { notBefore, asOf } = options;
  const end = dayNumber(toDate);
  const logged = [...new Set(dailyIntakes.filter((d) => d.calories > 0).map((d) => d.day))]
    .filter((day) => dayNumber(day) <= end)
    .sort();
  if (logged.length === 0) return null;

  // A trailing silence counts the same as a gap in the middle: someone who stopped
  // logging months ago is not still owed the taper their old phase had earned.
  const sinceLastLog = (dayNumber(asOf ?? toDate) - dayNumber(logged[logged.length - 1])) / 86400000;
  if (sinceLastLog >= PHASE_RESTART_GAP_DAYS) return null;

  let start = logged[logged.length - 1];
  for (let i = logged.length - 1; i > 0; i--) {
    const gapDays = (dayNumber(logged[i]) - dayNumber(logged[i - 1])) / 86400000;
    if (gapDays >= PHASE_RESTART_GAP_DAYS) break;
    start = logged[i - 1];
  }

  // A day logged after the clamp still belongs to the new phase; one before it does not.
  if (notBefore && dayNumber(start) < dayNumber(notBefore)) {
    const firstAfter = logged.find((day) => dayNumber(day) >= dayNumber(notBefore));
    return firstAfter ?? null;
  }
  return start;
}

/**
 * Full weeks the current fat loss phase has been running. This is diet *length*,
 * not adherence, so it counts calendar time rather than well logged weeks.
 */
export function countDeficitWeeks(
  dailyIntakes: DailyIntakeLike,
  toDate: string,
  options: { notBefore?: string; asOf?: string } = {},
): number {
  const start = deficitPhaseStartDay(dailyIntakes, toDate, options);
  if (start === null) return 0;
  const days = (dayNumber(toDate) - dayNumber(start)) / 86400000;
  return Math.max(0, Math.floor(days / 7));
}

export function getNextBreakRemaining(phaseWeeks: number, breakEveryWeeks = 8): number {
  return Math.max(0, breakEveryWeeks - Math.max(0, phaseWeeks));
}
