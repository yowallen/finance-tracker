export function startOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

export function daysInMonth(year: number, month: number): number {
  return new Date(year, month + 1, 0).getDate()
}

/** `month` is 0-based, matching `Date`. */
export function monthKey(year: number, month: number): string {
  return `${year}-${String(month + 1).padStart(2, '0')}`
}

export function dayDiff(later: Date, earlier: Date): number {
  const msPerDay = 24 * 60 * 60 * 1000
  return Math.round((startOfLocalDay(later).getTime() - startOfLocalDay(earlier).getTime()) / msPerDay)
}
